/**
 * Progshol - Budget Revision Service (Stage 8)
 *
 * Memenuhi PRD 4.6, 5.2 & Aturan Bisnis:
 * - BR-11: Revisi anggaran wajib mendapatkan persetujuan Keimaman kembali.
 * - BR-12: Anggaran lama tetap berlaku selama revisi belum disetujui (atau jika ditolak).
 * - BR-13: Seluruh perubahan anggaran memiliki riwayat versi (tidak menimpa data lama).
 * - BR-06: Pengaju revisi tidak boleh menyetujui pengajuannya sendiri.
 */
var BudgetRevisionService = (function () {
  function getRevisableStatuses() {
    return [
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.BERLANGSUNG
    ];
  }

  function getValidDecisions() {
    return [
      Config.REVISION_STATUS.DISETUJUI,
      Config.REVISION_STATUS.DITOLAK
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

  function safeParseJsonArray(str) {
    if (!str) return [];
    try {
      var parsed = JSON.parse(str);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  /**
   * Mengambil daftar revisi anggaran sesuai hak akses dan filter.
   * @param {Object} actor
   * @param {Object=} filters { program_id?: string, work_year_id?: string, status?: string }
   * @returns {Object[]}
   */
  function list(actor, filters) {
    Authorization.requireAuth(actor);
    var f = filters || {};

    var revisions = Database.getAll(Schema.SHEETS.BUDGET_REVISIONS);
    var programs = Database.getAll(Schema.SHEETS.PROGRAMS);
    var approvals = Database.getAll(Schema.SHEETS.BUDGET_REVISION_APPROVALS);
    var userMap = buildUserNameMap();
    var canActAsKeimaman = Authorization.canApproveAsKeimaman(actor);

    var prgMap = {};
    for (var i = 0; i < programs.length; i++) {
      prgMap[programs[i].id] = programs[i];
    }

    var aprByRev = {};
    for (var a = 0; a < approvals.length; a++) {
      var rid = approvals[a].revision_id;
      if (!aprByRev[rid]) aprByRev[rid] = [];
      aprByRev[rid].push(
        Object.assign({}, approvals[a], {
          decider_name: userMap[approvals[a].decider_user_id] || approvals[a].decider_user_id
        })
      );
    }

    var filtered = revisions.filter(function (rev) {
      var prg = prgMap[rev.program_id];
      if (!prg) return false;
      if (f.program_id && rev.program_id !== f.program_id) return false;
      if (f.work_year_id && prg.work_year_id !== f.work_year_id) return false;
      if (f.status && rev.status !== f.status) return false;
      if (!Authorization.canAccessProgram(actor, prg)) return false;
      return true;
    });

    filtered.sort(function (a, b) {
      return String(b.requested_at || '').localeCompare(String(a.requested_at || ''));
    });

    return filtered.map(function (rev) {
      var prg = prgMap[rev.program_id];
      var isOwn = Utils.cleanString(rev.requested_by) === Utils.cleanString(actor.id);
      return Object.assign({}, rev, {
        from_version: Utils.toNumber(rev.from_version, 1),
        to_version: Utils.toNumber(rev.to_version, 2),
        old_total_amount: Utils.toNumber(rev.old_total_amount, 0),
        new_total_amount: Utils.toNumber(rev.new_total_amount, 0),
        proposed_items: safeParseJsonArray(rev.proposed_items_json),
        program_name: prg ? prg.name : rev.program_id,
        division_id: prg ? prg.division_id : '',
        requested_by_name: userMap[rev.requested_by] || rev.requested_by,
        approvals: aprByRev[rev.id] || [],
        is_own_request: isOwn,
        can_current_user_decide:
          canActAsKeimaman && !isOwn && rev.status === Config.REVISION_STATUS.MENUNGGU
      });
    });
  }

  /**
   * Mengajukan revisi anggaran untuk program yang sudah Disetujui / Berlangsung.
   * Anggaran lama tetap aktif sampai Keimaman menyetujui revisi ini (BR-11, BR-12).
   *
   * @param {Object} actor
   * @param {Object} payload { program_id: string, reason: string, items: Array }
   * @returns {Object}
   */
  function requestRevision(actor, payload) {
    Authorization.requirePermission(actor, 'budgets.revise_request');
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    var reason = Utils.cleanString(data.reason);

    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }
    if (!reason) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Alasan pengajuan revisi anggaran wajib diisi.');
    }

    var validated = ProgramValidation.validateBudgetItems(data.items || data.budgets, true);

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId);
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      Authorization.requireCanManageProgram(actor, program);

      if (getRevisableStatuses().indexOf(program.status) === -1) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Revisi anggaran hanya dapat diajukan untuk program berstatus Disetujui atau Berlangsung (status saat ini: "' + program.status + '").'
        );
      }

      var existingPending = Database.findOneWhere(Schema.SHEETS.BUDGET_REVISIONS, function (r) {
        return r.program_id === programId && r.status === Config.REVISION_STATUS.MENUNGGU;
      }, { bypassCache: true });

      if (existingPending) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Masih ada pengajuan revisi anggaran (' + existingPending.id + ') yang menunggu persetujuan Keimaman.'
        );
      }

      var currentVer = Utils.toNumber(program.active_budget_version, 1);
      var nextVer = currentVer + 1;
      var oldTotal = Utils.toNumber(program.approved_budget_total, 0);
      var now = Utils.nowIso();

      var revision = Database.insert(Schema.SHEETS.BUDGET_REVISIONS, {
        program_id: programId,
        from_version: currentVer,
        to_version: nextVer,
        reason: reason,
        old_total_amount: oldTotal,
        new_total_amount: validated.total,
        proposed_items_json: JSON.stringify(validated.items),
        status: Config.REVISION_STATUS.MENUNGGU,
        requested_by: actor.id,
        requested_at: now,
        updated_at: now
      });

      AuditService.log(
        actor,
        'BUDGET_REVISION_REQUEST',
        Schema.SHEETS.BUDGET_REVISIONS,
        revision.id,
        { program_id: programId, budget_version: currentVer, approved_total: oldTotal },
        { program_id: programId, target_version: nextVer, proposed_total: validated.total, reason: reason }
      );

      return Object.assign({}, revision, {
        proposed_items: validated.items
      });
    });
  }

  /**
   * Keputusan Keimaman atas revisi anggaran (Disetujui / Ditolak).
   * Jika Disetujui: versi lama ditandai is_active=false (tersimpan sebagai riwayat),
   * versi baru dipromosikan ke program_budgets & programs.approved_budget_total diperbarui (BR-12, BR-13).
   * Jika Ditolak: anggaran lama tetap berlaku.
   *
   * @param {Object} actor
   * @param {Object} payload { revision_id: string, decision: string, note: string }
   * @returns {{ revision: Object, approval: Object, budget: Object }}
   */
  function decideRevision(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var revisionId = Utils.cleanString(data.revision_id || data.id);
    var decision = Utils.cleanString(data.decision);
    var note = Utils.cleanString(data.note);

    if (!revisionId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID revisi anggaran wajib diisi.');
    }
    if (getValidDecisions().indexOf(decision) === -1) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Keputusan revisi tidak valid. Pilihan: Disetujui atau Ditolak.'
      );
    }
    if (!note) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Catatan keputusan revisi wajib diisi.');
    }

    return Database.withLock(function () {
      var revision = Database.findById(Schema.SHEETS.BUDGET_REVISIONS, revisionId, { bypassCache: true });
      if (!revision) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Revisi anggaran "' + revisionId + '" tidak ditemukan.');
      }

      // Validasi kewenangan Keimaman & anti self-approval (BR-06, BR-11)
      Authorization.requireCanApproveBudgetRevision(actor, revision);

      if (revision.status !== Config.REVISION_STATUS.MENUNGGU) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Revisi anggaran "' + revisionId + '" sudah diputuskan sebelumnya (' + revision.status + ').'
        );
      }

      var program = ProgramRepository.findById(revision.program_id);
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program terkait revisi tidak ditemukan.');
      }

      var updatedRev = Database.updateById(Schema.SHEETS.BUDGET_REVISIONS, revisionId, {
        status: decision
      }).after;

      var approval = Database.insert(Schema.SHEETS.BUDGET_REVISION_APPROVALS, {
        revision_id: revisionId,
        decider_user_id: actor.id,
        decision: decision,
        note: note,
        decided_at: Utils.nowIso()
      });

      if (decision === Config.REVISION_STATUS.DISETUJUI) {
        var newItems = safeParseJsonArray(revision.proposed_items_json);
        var validated = ProgramValidation.validateBudgetItems(newItems, true);
        var newVer = Utils.toNumber(revision.to_version, Utils.toNumber(program.active_budget_version, 1) + 1);

        // Nonaktifkan komponen versi sebelumnya tanpa menghapusnya (BR-13)
        var oldActiveRows = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, function (b) {
          return b.program_id === revision.program_id && Utils.toBoolean(b.is_active);
        }, { bypassCache: true });

        for (var i = 0; i < oldActiveRows.length; i++) {
          Database.updateById(Schema.SHEETS.PROGRAM_BUDGETS, oldActiveRows[i].id, { is_active: false });
        }

        // Batch-insert komponen versi baru sebagai anggaran aktif
        var newRows = validated.items.map(function (it) {
          return {
            program_id: revision.program_id,
            budget_version: newVer,
            revision_id: revisionId,
            item_name: it.item_name,
            description: it.description || '',
            quantity: it.quantity,
            unit: it.unit || 'paket',
            unit_price: it.unit_price,
            total_amount: it.total_amount,
            is_active: true
          };
        });
        Database.insertMany(Schema.SHEETS.PROGRAM_BUDGETS, newRows);

        // Perbarui total & versi aktif pada tabel programs
        Database.updateById(Schema.SHEETS.PROGRAMS, revision.program_id, {
          active_budget_version: newVer,
          proposed_budget_total: validated.total,
          approved_budget_total: validated.total
        });

        AuditService.log(
          actor,
          'BUDGET_REVISION_APPROVE',
          Schema.SHEETS.BUDGET_REVISIONS,
          revisionId,
          { version: revision.from_version, approved_total: revision.old_total_amount },
          { version: newVer, approved_total: validated.total, note: note }
        );
      } else {
        AuditService.log(
          actor,
          'BUDGET_REVISION_REJECT',
          Schema.SHEETS.BUDGET_REVISIONS,
          revisionId,
          { status: Config.REVISION_STATUS.MENUNGGU },
          { status: Config.REVISION_STATUS.DITOLAK, kept_approved_total: program.approved_budget_total, note: note }
        );
      }

      return {
        revision: updatedRev,
        approval: approval,
        budget: BudgetService.getByProgramId(actor, revision.program_id)
      };
    });
  }

  function registerRoutes(router) {
    router.register('budgetRevisions.list', {
      isPublic: false,
      handler: function (payload, ctx) { return list(ctx.user, payload); }
    });
    router.register('budgetRevisions.request', {
      isPublic: false,
      handler: function (payload, ctx) { return requestRevision(ctx.user, payload); }
    });
    router.register('budgetRevisions.decide', {
      isPublic: false,
      handler: function (payload, ctx) { return decideRevision(ctx.user, payload); }
    });
  }

  return {
    list: list,
    requestRevision: requestRevision,
    decideRevision: decideRevision,
    registerRoutes: registerRoutes
  };
})();
