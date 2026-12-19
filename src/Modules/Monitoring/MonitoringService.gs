/**
 * Progshol - Program Monitoring Service (Stage 10)
 *
 * Memenuhi PRD 4.7 & Aturan Bisnis:
 * - BR-05: Hanya program yang telah disetujui Keimaman yang masuk tahap monitoring/pelaksanaan.
 * - BR-15: Progres program diperbarui oleh divisi penanggung jawab (serta Keimaman/Admin).
 * - Menyimpan riwayat perkembangan secara append-only di `program_progress` + Audit Log.
 */
var MonitoringService = (function () {
  function getMonitorableStatuses() {
    return [
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.BERLANGSUNG,
      Config.PROGRAM_STATUS.SELESAI
    ];
  }

  function getUpdatableStatuses() {
    return [
      Config.PROGRAM_STATUS.DISETUJUI,
      Config.PROGRAM_STATUS.BERLANGSUNG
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

  function todayYmd() {
    return Utilities.formatDate(new Date(), Config.TIMEZONE, 'yyyy-MM-dd');
  }

  function isDelayed(program, todayStr) {
    if (!program) return false;
    if (program.status === Config.PROGRAM_STATUS.SELESAI) return false;
    if (Utils.toNumber(program.progress_percent, 0) >= 100) return false;
    var end = Utils.cleanString(program.end_date);
    if (!end) return false;
    return end < todayStr;
  }

  function canUpdateHelper(actor, program) {
    if (getUpdatableStatuses().indexOf(program.status) === -1) return false;
    if (actor.role_code === Config.ROLES.ADMIN || actor.role_code === Config.ROLES.KEIMAMAN) return true;
    if (
      actor.role_code === Config.ROLES.USER_DIVISI &&
      Utils.cleanString(program.division_id) === Utils.cleanString(actor.division_id)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Daftar program pada tahap pelaksanaan & monitoring beserta progres terbaru & indikator keterlambatan.
   * @param {Object} actor
   * @param {Object=} filters { work_year_id?: string, division_id?: string, status?: string, only_delayed?: boolean }
   * @returns {Object[]}
   */
  function list(actor, filters) {
    Authorization.requireAuth(actor);
    var f = Object.assign({}, filters || {});
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      f.division_id = actor.division_id;
    }

    var programs = ProgramRepository.enrichProgramList(ProgramRepository.findAll(f)).filter(function (p) {
      return getMonitorableStatuses().indexOf(p.status) !== -1;
    });

    var allLogs = Database.getAll(Schema.SHEETS.PROGRAM_PROGRESS);
    var userMap = buildUserNameMap();
    var today = todayYmd();

    var logsByPrg = {};
    for (var i = 0; i < allLogs.length; i++) {
      var l = allLogs[i];
      if (!logsByPrg[l.program_id]) logsByPrg[l.program_id] = [];
      logsByPrg[l.program_id].push(
        Object.assign({}, l, {
          progress_percent: Utils.toNumber(l.progress_percent, 0),
          updated_by_name: userMap[l.updated_by] || l.updated_by
        })
      );
    }

    var result = programs.map(function (p) {
      var history = (logsByPrg[p.id] || []).slice().sort(function (a, b) {
        return String(b.recorded_at || '').localeCompare(String(a.recorded_at || ''));
      });
      var delayed = isDelayed(p, today);
      return Object.assign({}, p, {
        is_delayed: delayed,
        latest_progress: history.length ? history[0] : null,
        progress_history_count: history.length,
        can_current_user_update: canUpdateHelper(actor, p)
      });
    });

    if (f.only_delayed) {
      return result.filter(function (item) { return item.is_delayed; });
    }
    return result;
  }

  function getHistory(actor, programId) {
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

    var userMap = buildUserNameMap();
    var logs = Database.findWhere(Schema.SHEETS.PROGRAM_PROGRESS, { program_id: id }).map(function (l) {
      return Object.assign({}, l, {
        progress_percent: Utils.toNumber(l.progress_percent, 0),
        updated_by_name: userMap[l.updated_by] || l.updated_by
      });
    });

    logs.sort(function (a, b) {
      return String(b.recorded_at || '').localeCompare(String(a.recorded_at || ''));
    });
    return logs;
  }

  /**
   * Memperbarui status pelaksanaan & persentase progres program (BR-15).
   * @param {Object} actor
   * @param {Object} payload { program_id, status?, progress_percent, note, obstacle?, attachment_id? }
   * @returns {{ progress_log: Object, program: Object }}
   */
  function updateProgress(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id || data.id);
    var note = Utils.cleanString(data.note);
    var obstacle = Utils.cleanString(data.obstacle);
    var attachmentId = Utils.cleanString(data.attachment_id);
    var rawPercent = data.progress_percent !== undefined ? data.progress_percent : data.percent;

    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }
    if (!note) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Catatan perkembangan wajib diisi.');
    }

    var percent = Utils.toNumber(rawPercent, -1);
    if (percent < 0 || percent > 100) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Persentase progres harus antara 0 hingga 100.');
    }
    percent = Math.round(percent);

    var requestedStatus = Utils.cleanString(data.status);
    if (requestedStatus && getMonitorableStatuses().indexOf(requestedStatus) === -1) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Status pelaksanaan tidak valid. Pilihan: Disetujui, Berlangsung, atau Selesai.'
      );
    }

    return Database.withLock(function () {
      var program = ProgramRepository.findById(programId, { bypassCache: true });
      if (!program) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      Authorization.requireCanUpdateProgress(actor, program);

      if (getUpdatableStatuses().indexOf(program.status) === -1) {
        throw Response.createError(
          Response.CODES.CONFLICT,
          'Progres hanya dapat diperbarui untuk program berstatus Disetujui atau Berlangsung (status saat ini: "' + program.status + '").'
        );
      }

      var nextStatus = requestedStatus || program.status;
      var nextPercent = percent;

      if (nextStatus === Config.PROGRAM_STATUS.SELESAI || nextPercent === 100) {
        nextStatus = Config.PROGRAM_STATUS.SELESAI;
        nextPercent = 100;
      } else if (nextPercent > 0 && nextStatus === Config.PROGRAM_STATUS.DISETUJUI) {
        nextStatus = Config.PROGRAM_STATUS.BERLANGSUNG;
      }

      var beforeState = { status: program.status, progress_percent: Utils.toNumber(program.progress_percent, 0) };
      Database.updateById(Schema.SHEETS.PROGRAMS, programId, {
        status: nextStatus,
        progress_percent: nextPercent
      });

      var logEntry = Database.insert(Schema.SHEETS.PROGRAM_PROGRESS, {
        program_id: programId,
        status: nextStatus,
        progress_percent: nextPercent,
        note: note,
        obstacle: obstacle,
        attachment_id: attachmentId,
        updated_by: actor.id,
        recorded_at: Utils.nowIso()
      });

      AuditService.log(
        actor,
        'PROGRESS_UPDATE',
        Schema.SHEETS.PROGRAMS,
        programId,
        beforeState,
        { status: nextStatus, progress_percent: nextPercent, note: note }
      );

      return {
        progress_log: logEntry,
        program: ProgramRepository.getDetailBundle(programId)
      };
    });
  }

  function registerRoutes(router) {
    router.register('monitoring.list', {
      isPublic: false,
      handler: function (payload, ctx) { return list(ctx.user, payload); }
    });
    router.register('monitoring.history', {
      isPublic: false,
      handler: function (payload, ctx) { return getHistory(ctx.user, payload.program_id || payload.id); }
    });
    router.register('monitoring.updateProgress', {
      isPublic: false,
      handler: function (payload, ctx) { return updateProgress(ctx.user, payload); }
    });
  }

  return {
    list: list,
    getHistory: getHistory,
    updateProgress: updateProgress,
    registerRoutes: registerRoutes
  };
})();
