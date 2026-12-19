/**
 * Progshol - Program Evaluation Service (Stage 11)
 *
 * Memenuhi PRD 4.8, 5.3 & Aturan Bisnis:
 * - BR-16: Evaluasi wajib diisi oleh divisi penanggung jawab setelah program berstatus Selesai.
 * - BR-17: Keimaman dapat melihat & meninjau evaluasi seluruh program; Keuangan memeriksa realisasi anggaran.
 * - Tidak memerlukan persetujuan berlapis; status langsung: Belum Dievaluasi, Dalam Proses, Selesai Dievaluasi.
 */
var EvaluationService = (function () {
  function getValidEvalStatuses() {
    return [
      Config.EVALUATION_STATUS.BELUM,
      Config.EVALUATION_STATUS.DALAM_PROSES,
      Config.EVALUATION_STATUS.SELESAI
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

  function canFillHelper(actor, program) {
    if (program.status !== Config.PROGRAM_STATUS.SELESAI) return false;
    if (actor.role_code === Config.ROLES.ADMIN || actor.role_code === Config.ROLES.KEIMAMAN) return true;
    if (
      actor.role_code === Config.ROLES.USER_DIVISI &&
      Utils.cleanString(program.division_id) === Utils.cleanString(actor.division_id)
    ) {
      return true;
    }
    return false;
  }

  function computeRealizationTotal(programId) {
    var trx = Database.findWhere(Schema.SHEETS.BUDGET_TRANSACTIONS, { program_id: programId });
    return trx.reduce(function (sum, t) {
      return sum + Utils.toNumber(t.amount, 0);
    }, 0);
  }

  /**
   * Daftar seluruh program berstatus Selesai beserta status & ringkasan evaluasinya.
   * @param {Object} actor
   * @param {Object=} filters { work_year_id?: string, division_id?: string, evaluation_status?: string }
   * @returns {Object[]}
   */
  function list(actor, filters) {
    Authorization.requireAuth(actor);
    var f = Object.assign({}, filters || {});
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      f.division_id = actor.division_id;
    }

    var filterEvalStatus = Utils.cleanString(f.evaluation_status);
    var finishedPrograms = ProgramRepository.enrichProgramList(
      ProgramRepository.findAll({
        work_year_id: f.work_year_id,
        division_id: f.division_id,
        status: Config.PROGRAM_STATUS.SELESAI,
        include_archived: Boolean(f.include_archived)
      })
    );

    var evaluations = Database.getAll(Schema.SHEETS.PROGRAM_EVALUATIONS);
    var userMap = buildUserNameMap();

    var evalByPrg = {};
    for (var i = 0; i < evaluations.length; i++) {
      var ev = evaluations[i];
      evalByPrg[ev.program_id] = Object.assign({}, ev, {
        total_realization_snapshot: Utils.toNumber(ev.total_realization_snapshot, 0),
        filled_by_name: userMap[ev.filled_by] || ev.filled_by
      });
    }

    var result = finishedPrograms.map(function (p) {
      var ev = evalByPrg[p.id] || null;
      var status = ev ? ev.evaluation_status : Config.EVALUATION_STATUS.BELUM;
      return Object.assign({}, p, {
        evaluation_status: status,
        evaluation: ev,
        can_current_user_fill: canFillHelper(actor, p)
      });
    });

    if (filterEvalStatus) {
      return result.filter(function (row) { return row.evaluation_status === filterEvalStatus; });
    }
    return result;
  }

  /**
   * Mengambil detail evaluasi 1 program beserta perbandingan anggaran & realisasi terkini.
   * @param {Object} actor
   * @param {string} programId
   * @returns {Object}
   */
  function getByProgramId(actor, programId) {
    Authorization.requireAuth(actor);
    var id = Utils.cleanString(programId);
    if (!id) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }

    var program = ProgramRepository.findById(id);
    if (!program) {
      throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + id + '" tidak ditemukan.');
    }
    Authorization.requireCanAccessProgram(actor, program);

    var ev = Database.findOneWhere(Schema.SHEETS.PROGRAM_EVALUATIONS, { program_id: id });
    var userMap = buildUserNameMap();
    var liveRealization = computeRealizationTotal(id);
    var approvedBudget = Utils.toNumber(program.approved_budget_total, 0);

    return {
      program_id: id,
      program_name: program.name,
      program_status: program.status,
      division_id: program.division_id,
      approved_budget_total: approvedBudget,
      live_realization_total: liveRealization,
      remaining_budget: approvedBudget - liveRealization,
      evaluation_status: ev ? ev.evaluation_status : Config.EVALUATION_STATUS.BELUM,
      can_current_user_fill: canFillHelper(actor, program),
      evaluation: ev
        ? Object.assign({}, ev, {
            total_realization_snapshot: Utils.toNumber(ev.total_realization_snapshot, 0),
            filled_by_name: userMap[ev.filled_by] || ev.filled_by
          })
        : null
    };
  }

  /**
   * Menyimpan (insert atau update) evaluasi program setelah program berstatus Selesai (BR-16).
   * @param {Object} actor
   * @param {Object} payload
   * @returns {{ evaluation: Object, is_new: boolean }}
   */
  function saveEvaluation(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    var executionResult = Utils.cleanString(data.execution_result);
    var evalStatus = Utils.cleanString(data.evaluation_status) || Config.EVALUATION_STATUS.SELESAI;

    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }
    if (!executionResult) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Hasil pelaksanaan wajib diisi.');
    }
    if (getValidEvalStatuses().indexOf(evalStatus) === -1) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Status evaluasi tidak valid. Pilihan: Belum Dievaluasi, Dalam Proses, atau Selesai Dievaluasi.'
      );
    }

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      Authorization.requireCanFillEvaluation(actor, program);

      if (program.status !== Config.PROGRAM_STATUS.SELESAI) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Evaluasi hanya dapat diisi setelah program berstatus "Selesai" (status saat ini: "' + program.status + '") (BR-16).'
        );
      }

      var liveRealization = computeRealizationTotal(programId);
      var existing = Database.findOneWhere(
        Schema.SHEETS.PROGRAM_EVALUATIONS,
        { program_id: programId },
        { bypassCache: true }
      );

      var nextAttachmentId = Utils.cleanString(data.attachment_id);
      if (!nextAttachmentId && existing) {
        nextAttachmentId = Utils.cleanString(existing.attachment_id);
      }

      var fields = {
        evaluation_status: evalStatus,
        execution_result: executionResult,
        targets_achieved: Utils.cleanString(data.targets_achieved),
        targets_not_achieved: Utils.cleanString(data.targets_not_achieved),
        obstacles: Utils.cleanString(data.obstacles),
        recommendations: Utils.cleanString(data.recommendations),
        total_realization_snapshot: liveRealization,
        attachment_id: nextAttachmentId,
        filled_by: actor.id
      };

      if (existing) {
        var updated = Database.updateById(Schema.SHEETS.PROGRAM_EVALUATIONS, existing.id, fields);
        AuditService.log(
          actor,
          'EVALUATION_UPDATE',
          Schema.SHEETS.PROGRAM_EVALUATIONS,
          existing.id,
          { evaluation_status: updated.before.evaluation_status },
          { program_id: programId, evaluation_status: evalStatus, total_realization_snapshot: liveRealization }
        );
        return { evaluation: updated.after, is_new: false };
      }

      var created = Database.insert(
        Schema.SHEETS.PROGRAM_EVALUATIONS,
        Object.assign({ program_id: programId }, fields)
      );
      AuditService.log(
        actor,
        'EVALUATION_CREATE',
        Schema.SHEETS.PROGRAM_EVALUATIONS,
        created.id,
        '',
        { program_id: programId, evaluation_status: evalStatus, total_realization_snapshot: liveRealization }
      );
      return { evaluation: created, is_new: true };
    });
  }

  function registerRoutes(router) {
    router.register('evaluations.list', {
      isPublic: false,
      handler: function (payload, ctx) { return list(ctx.user, payload); }
    });
    router.register('evaluations.byProgram', {
      isPublic: false,
      handler: function (payload, ctx) { return getByProgramId(ctx.user, payload.program_id || payload.id); }
    });
    router.register('evaluations.save', {
      isPublic: false,
      handler: function (payload, ctx) { return saveEvaluation(ctx.user, payload); }
    });
  }

  return {
    list: list,
    getByProgramId: getByProgramId,
    saveEvaluation: saveEvaluation,
    registerRoutes: registerRoutes
  };
})();
