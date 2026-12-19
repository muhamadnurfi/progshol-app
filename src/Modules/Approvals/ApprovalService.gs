/**
 * Progshol - Program Approval Service (Stage 7)
 *
 * Memenuhi PRD 4.4 & Aturan Bisnis:
 * - BR-05: Program harus melalui persetujuan Keimaman sebelum dilaksanakan.
 * - BR-06: Pengaju dari Keimaman tidak boleh menyetujui pengajuannya sendiri.
 * - BR-07: Keuangan tidak memiliki kewenangan menyetujui atau menolak program.
 * - Setiap keputusan menyimpan pemberi keputusan, waktu, jenis keputusan, dan catatan.
 */
var ApprovalService = (function () {
  function getValidDecisions() {
    return [
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.REVISI,
      Config.PROGRAM_STATUS.DITOLAK
    ];
  }

  function buildUserNameMap() {
    var map = {};
    var users = UserRepository.findAllUsers();
    for (var i = 0; i < users.length; i++) {
      map[users[i].id] = users[i].full_name;
    }
    return map;
  }

  /**
   * Mengambil antrean program berstatus `Diajukan` yang menunggu keputusan Keimaman.
   * @param {Object} actor
   * @param {Object=} filters { work_year_id?: string, division_id?: string }
   * @returns {Object[]}
   */
  function listPending(actor, filters) {
    Authorization.requireAuth(actor);
    if (actor.role_code !== Config.ROLES.KEIMAMAN && actor.role_code !== Config.ROLES.ADMIN) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Antrean persetujuan program hanya dapat diakses oleh tim Keimaman atau Admin.'
      );
    }

    var f = Object.assign({}, filters || {}, { status: Config.PROGRAM_STATUS.DIAJUKAN });
    var rows = ProgramRepository.findAll(f);
    var enriched = ProgramRepository.enrichProgramList(rows);
    var canActAsKeimaman = Authorization.canApproveAsKeimaman(actor);

    return enriched.map(function (p) {
      var isOwnSubmission = Utils.cleanString(p.created_by) === Utils.cleanString(actor.id);
      return Object.assign({}, p, {
        is_own_submission: isOwnSubmission,
        can_current_user_decide: canActAsKeimaman && !isOwnSubmission
      });
    });
  }

  /**
   * Mengambil riwayat keputusan persetujuan program.
   * @param {Object} actor
   * @param {Object=} filters { program_id?: string, work_year_id?: string }
   * @returns {Object[]}
   */
  function listHistory(actor, filters) {
    Authorization.requireAuth(actor);
    var f = filters || {};
    var approvals = Database.getAll(Schema.SHEETS.PROGRAM_APPROVALS);
    var programs = Database.getAll(Schema.SHEETS.PROGRAMS);
    var userMap = buildUserNameMap();

    var prgMap = {};
    for (var i = 0; i < programs.length; i++) {
      prgMap[programs[i].id] = programs[i];
    }

    var filtered = approvals.filter(function (a) {
      var prg = prgMap[a.program_id];
      if (!prg) return false;
      if (f.program_id && a.program_id !== f.program_id) return false;
      if (f.work_year_id && prg.work_year_id !== f.work_year_id) return false;
      if (!Authorization.canAccessProgram(actor, prg)) return false;
      return true;
    });

    filtered.sort(function (a, b) {
      return String(b.decided_at || '').localeCompare(String(a.decided_at || ''));
    });

    return filtered.map(function (a) {
      var prg = prgMap[a.program_id];
      return Object.assign({}, a, {
        program_name: prg ? prg.name : a.program_id,
        division_id: prg ? prg.division_id : '',
        decider_name: userMap[a.decider_user_id] || a.decider_user_id
      });
    });
  }

  /**
   * Memberikan keputusan Keimaman: Disetujui, Revisi, atau Ditolak.
   * @param {Object} actor
   * @param {Object} payload { program_id: string, decision: string, note: string }
   * @returns {{ approval: Object, program: Object }}
   */
  function decide(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    var decision = Utils.cleanString(data.decision);
    var note = Utils.cleanString(data.note);

    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }
    if (getValidDecisions().indexOf(decision) === -1) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Keputusan tidak valid. Pilihan: Disetujui, Revisi, atau Ditolak.'
      );
    }
    if (!note) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Catatan atau alasan keputusan wajib diisi.'
      );
    }

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      // Validasi kewenangan Keimaman & larangan self-approval (BR-05, BR-06, BR-07)
      Authorization.requireCanApproveProgram(actor, program);

      if (program.status !== Config.PROGRAM_STATUS.DIAJUKAN) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Keputusan hanya dapat diberikan untuk program berstatus "Diajukan" (status saat ini: "' + program.status + '").'
        );
      }

      var statusBefore = program.status;
      var patch = { status: decision };

      if (decision === Config.PROGRAM_STATUS.DISETUJUI) {
        var activeBudgets = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, function (b) {
          return b.program_id === programId && Utils.toBoolean(b.is_active);
        }, { bypassCache: true });
        if (!activeBudgets.length) {
          throw Response.createError(
            Response.CODES.VALIDATION_ERROR,
            'Program tidak memiliki rincian anggaran aktif sehingga tidak dapat disetujui (BR-09).'
          );
        }
        var totalBudget = activeBudgets.reduce(function (sum, b) {
          return sum + Utils.toNumber(b.total_amount, 0);
        }, 0);
        patch.proposed_budget_total = totalBudget;
        patch.approved_budget_total = totalBudget;
      }

      Database.updateById(Schema.SHEETS.PROGRAMS, programId, patch);

      var approval = Database.insert(Schema.SHEETS.PROGRAM_APPROVALS, {
        program_id: programId,
        decider_user_id: actor.id,
        decision: decision,
        note: note,
        status_before: statusBefore,
        status_after: decision,
        decided_at: Utils.nowIso()
      });

      var auditAction =
        decision === Config.PROGRAM_STATUS.DISETUJUI
          ? 'PROGRAM_APPROVE'
          : (decision === Config.PROGRAM_STATUS.REVISI ? 'PROGRAM_REVISION_REQUEST' : 'PROGRAM_REJECT');

      AuditService.log(
        actor,
        auditAction,
        Schema.SHEETS.PROGRAMS,
        programId,
        { status: statusBefore },
        { status: decision, approved_budget_total: patch.approved_budget_total || 0, note: note }
      );

      return {
        approval: approval,
        program: ProgramRepository.getDetailBundle(programId)
      };
    });
  }

  function registerRoutes(router) {
    router.register('approvals.pending', {
      isPublic: false,
      handler: function (payload, ctx) { return listPending(ctx.user, payload); }
    });
    router.register('approvals.history', {
      isPublic: false,
      handler: function (payload, ctx) { return listHistory(ctx.user, payload); }
    });
    router.register('approvals.decide', {
      isPublic: false,
      handler: function (payload, ctx) { return decide(ctx.user, payload); }
    });
  }

  return {
    listPending: listPending,
    listHistory: listHistory,
    decide: decide,
    registerRoutes: registerRoutes
  };
})();
