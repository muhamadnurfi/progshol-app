/**
 * Progshol - Program Amal Solih Management Service (Stage 6)
 *
 * Memenuhi PRD 4.3:
 * - Membuat, mengubah (Draft/Revisi), menghapus Draft, mengajukan, mengarsipkan,
 *   memfilter, melihat detail lengkap, dan mengunggah lampiran ke Google Drive.
 * - Validasi hak akses & aturan bisnis sepenuhnya di backend (BR-01..04, BR-09, BR-10, BR-18..20).
 */
var ProgramService = (function () {
  function list(actor, filters) {
    Authorization.requireAuth(actor);
    var f = Object.assign({}, filters || {});

    // User Divisi hanya boleh melihat program milik divisinya sendiri (PRD 3.2)
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      f.division_id = actor.division_id;
    }

    var rows = ProgramRepository.findAll(f);
    var enriched = ProgramRepository.enrichProgramList(rows);
    enriched.sort(function (a, b) {
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    return enriched;
  }

  function getDetail(actor, programId) {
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
    return ProgramRepository.getDetailBundle(id);
  }

  function create(actor, payload) {
    Authorization.requirePermission(actor, 'programs.create');
    var data = payload || {};
    var submitNow = Boolean(data.submitNow);

    if (submitNow) {
      Authorization.requirePermission(actor, 'programs.submit');
    }

    var validated = ProgramValidation.validateProgramInput(data, actor, { requireBudgets: submitNow });
    var now = Utils.nowIso();
    var targetStatus = submitNow ? Config.PROGRAM_STATUS.DIAJUKAN : Config.PROGRAM_STATUS.DRAFT;

    var createdProgram = Database.withLock(function () {
      var programRecord = Object.assign({}, validated.program, {
        status: targetStatus,
        progress_percent: 0,
        approved_budget_total: 0,
        active_budget_version: 1,
        is_archived: false,
        created_by: actor.id,
        submitted_at: submitNow ? now : ''
      });

      var inserted = Database.insert(Schema.SHEETS.PROGRAMS, programRecord);
      ProgramRepository.replaceSupportingDivisions(inserted.id, validated.supportingDivisions);
      ProgramRepository.replaceMembers(inserted.id, validated.members);
      ProgramRepository.replaceInitialBudgets(inserted.id, validated.budgets);

      AuditService.log(
        actor,
        submitNow ? 'PROGRAM_CREATE_SUBMIT' : 'PROGRAM_CREATE_DRAFT',
        Schema.SHEETS.PROGRAMS,
        inserted.id,
        '',
        {
          name: inserted.name,
          division_id: inserted.division_id,
          status: inserted.status,
          proposed_budget_total: inserted.proposed_budget_total
        }
      );

      return inserted;
    });

    return ProgramRepository.getDetailBundle(createdProgram.id);
  }

  function update(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.id || data.program_id);
    if (!programId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID program wajib diisi.');
    }

    var submitNow = Boolean(data.submitNow);
    if (submitNow) {
      Authorization.requirePermission(actor, 'programs.submit');
    }

    Database.withLock(function () {
      // Baca langsung dari Google Sheets (bypassCache) agar validasi & update selalu memakai data terkini
      var existing = Database.findById(Schema.SHEETS.PROGRAMS, programId, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + programId + '" tidak ditemukan.');
      }

      Authorization.requireCanManageProgram(actor, existing);
      ProgramValidation.requireEditableStatus(existing);

      // Gabungkan field yang tidak dikirim dengan data eksisting agar update parsial tetap aman
      var mergedPayload = {
        work_year_id: data.work_year_id !== undefined ? data.work_year_id : existing.work_year_id,
        division_id: data.division_id !== undefined ? data.division_id : existing.division_id,
        name: data.name !== undefined ? data.name : existing.name,
        description: data.description !== undefined ? data.description : existing.description,
        objective: data.objective !== undefined ? data.objective : existing.objective,
        start_date: data.start_date !== undefined ? data.start_date : (data.startDate !== undefined ? data.startDate : existing.start_date),
        end_date: data.end_date !== undefined ? data.end_date : (data.endDate !== undefined ? data.endDate : existing.end_date),
        pic_user_id: data.pic_user_id !== undefined ? data.pic_user_id : existing.pic_user_id,
        pic_name: data.pic_name !== undefined ? data.pic_name : (data.picName !== undefined ? data.picName : existing.pic_name),
        target_audience: data.target_audience !== undefined ? data.target_audience : existing.target_audience,
        expected_output: data.expected_output !== undefined ? data.expected_output : existing.expected_output,
        supporting_division_ids: data.supporting_division_ids !== undefined ? data.supporting_division_ids : data.supportingDivisionIds,
        members: data.members,
        budgets: data.budgets,
        submitNow: submitNow
      };

      // Jika budgets tidak dikirim saat update, gunakan komponen anggaran eksisting untuk validasi & total
      if (mergedPayload.budgets === undefined) {
        mergedPayload.budgets = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, function (b) {
          return b.program_id === programId && Utils.toBoolean(b.is_active);
        }, { bypassCache: true });
      }

      var validated = ProgramValidation.validateProgramInput(mergedPayload, actor, { requireBudgets: submitNow });
      var nextStatus = submitNow ? Config.PROGRAM_STATUS.DIAJUKAN : existing.status;
      var now = Utils.nowIso();

      var patch = Object.assign({}, validated.program, {
        status: nextStatus
      });
      if (submitNow) {
        patch.submitted_at = now;
      }

      var updated = Database.updateById(Schema.SHEETS.PROGRAMS, programId, patch);

      if (data.supporting_division_ids !== undefined || data.supportingDivisionIds !== undefined) {
        ProgramRepository.replaceSupportingDivisions(programId, validated.supportingDivisions);
      }
      if (data.members !== undefined) {
        ProgramRepository.replaceMembers(programId, validated.members);
      }
      if (data.budgets !== undefined) {
        ProgramRepository.replaceInitialBudgets(programId, validated.budgets);
      }

      AuditService.log(
        actor,
        submitNow ? 'PROGRAM_RESUBMIT' : 'PROGRAM_UPDATE',
        Schema.SHEETS.PROGRAMS,
        programId,
        {
          name: updated.before.name,
          status: updated.before.status,
          proposed_budget_total: updated.before.proposed_budget_total
        },
        {
          name: updated.after.name,
          status: updated.after.status,
          proposed_budget_total: updated.after.proposed_budget_total
        }
      );
    });

    return ProgramRepository.getDetailBundle(programId);
  }

  function submit(actor, programId) {
    Authorization.requirePermission(actor, 'programs.submit');
    var id = Utils.cleanString(programId);

    Database.withLock(function () {
      var existing = ProgramRepository.findById(id, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + id + '" tidak ditemukan.');
      }

      Authorization.requireCanManageProgram(actor, existing);
      ProgramValidation.requireEditableStatus(existing);

      var budgets = Database.findWhere(Schema.SHEETS.PROGRAM_BUDGETS, function (b) {
        return b.program_id === id && Utils.toBoolean(b.is_active);
      }, { bypassCache: true });
      if (!budgets.length) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Program wajib memiliki minimal 1 komponen rincian anggaran sebelum diajukan (BR-09).'
        );
      }

      var total = budgets.reduce(function (sum, b) {
        return sum + Utils.toNumber(b.total_amount, 0);
      }, 0);

      var res = Database.updateById(Schema.SHEETS.PROGRAMS, id, {
        status: Config.PROGRAM_STATUS.DIAJUKAN,
        proposed_budget_total: total,
        submitted_at: Utils.nowIso()
      });

      AuditService.log(actor, 'PROGRAM_SUBMIT', Schema.SHEETS.PROGRAMS, id, res.before.status, res.after.status);
    });

    return ProgramRepository.getDetailBundle(id);
  }

  function deleteDraft(actor, programId) {
    Authorization.requireAuth(actor);
    var id = Utils.cleanString(programId);

    Database.withLock(function () {
      var existing = ProgramRepository.findById(id, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + id + '" tidak ditemukan.');
      }

      Authorization.requireCanManageProgram(actor, existing);
      ProgramValidation.requireDeletableStatus(existing);

      ProgramRepository.deleteAllDraftChildren(id);
      Database.deleteById(Schema.SHEETS.PROGRAMS, id);
      AuditService.log(actor, 'PROGRAM_DELETE_DRAFT', Schema.SHEETS.PROGRAMS, id, { name: existing.name, status: existing.status }, '');
    });

    return { deleted: true, id: id };
  }

  function archive(actor, programId, isArchived) {
    Authorization.requirePermission(actor, 'programs.archive');
    var id = Utils.cleanString(programId);
    var nextFlag = isArchived !== undefined ? Utils.toBoolean(isArchived) : true;

    Database.withLock(function () {
      var existing = ProgramRepository.findById(id, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Program "' + id + '" tidak ditemukan.');
      }

      var res = Database.updateById(Schema.SHEETS.PROGRAMS, id, { is_archived: nextFlag });

      AuditService.log(
        actor,
        nextFlag ? 'PROGRAM_ARCHIVE' : 'PROGRAM_UNARCHIVE',
        Schema.SHEETS.PROGRAMS,
        id,
        { is_archived: Utils.toBoolean(res.before.is_archived) },
        { is_archived: nextFlag }
      );
    });

    return ProgramRepository.getDetailBundle(id);
  }

  /**
   * Mengunggah lampiran file (base64) ke folder Google Drive `Progshol_Storage/<Subfolder>`
   * dan menyimpan metadatanya di sheet `program_attachments`.
   * @param {Object} actor
   * @param {Object} payload { program_id, entity_type?, entity_id?, file_name, mime_type, base64_data }
   * @returns {Object}
   */
  function uploadAttachment(actor, payload) {
    Authorization.requireAuth(actor);
    var data = payload || {};
    var programId = Utils.cleanString(data.program_id);
    var fileName = Utils.cleanString(data.file_name);
    var mimeType = Utils.cleanString(data.mime_type) || 'application/octet-stream';
    var base64Data = Utils.cleanString(data.base64_data);
    var entityType = Utils.cleanString(data.entity_type) || 'program';
    var entityId = Utils.cleanString(data.entity_id) || programId;

    if (!programId || !fileName || !base64Data) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'program_id, file_name, dan base64_data wajib diisi.');
    }

    var program = ProgramRepository.findById(programId);
    if (!program) {
      throw Response.createError(Response.CODES.NOT_FOUND, 'Program tidak ditemukan.');
    }
    Authorization.requireCanAccessProgram(actor, program);

    var rootFolderId = Config.getDriveRootFolderId();
    if (!rootFolderId) {
      throw Response.createError(Response.CODES.INTERNAL_ERROR, 'Google Drive root folder belum dikonfigurasi.');
    }

    var folderNameMap = {
      program: 'Programs',
      transaction: 'Transactions',
      progress: 'Progress',
      evaluation: 'Evaluations'
    };
    var subName = folderNameMap[entityType] || 'Programs';

    var rootFolder = DriveApp.getFolderById(rootFolderId);
    var iter = rootFolder.getFoldersByName(subName);
    var targetFolder = iter.hasNext() ? iter.next() : rootFolder.createFolder(subName);

    var bytes = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(bytes, mimeType, programId + '_' + fileName);
    var driveFile = targetFolder.createFile(blob);

    var inserted = Database.insert(Schema.SHEETS.PROGRAM_ATTACHMENTS, {
      program_id: programId,
      entity_type: entityType,
      entity_id: entityId,
      file_name: fileName,
      mime_type: mimeType,
      file_size_bytes: bytes.length,
      drive_file_id: driveFile.getId(),
      drive_url: typeof driveFile.getUrl === 'function' ? driveFile.getUrl() : '',
      uploaded_by: actor.id,
      uploaded_at: Utils.nowIso()
    });

    AuditService.log(actor, 'ATTACHMENT_UPLOAD', Schema.SHEETS.PROGRAM_ATTACHMENTS, inserted.id, '', {
      program_id: programId,
      entity_type: entityType,
      file_name: fileName
    });

    return inserted;
  }

  function registerRoutes(router) {
    router.register('programs.list', {
      isPublic: false,
      handler: function (payload, ctx) { return list(ctx.user, payload); }
    });
    router.register('programs.detail', {
      isPublic: false,
      handler: function (payload, ctx) { return getDetail(ctx.user, payload.id || payload.program_id); }
    });
    router.register('programs.create', {
      isPublic: false,
      handler: function (payload, ctx) { return create(ctx.user, payload); }
    });
    router.register('programs.update', {
      isPublic: false,
      handler: function (payload, ctx) { return update(ctx.user, payload); }
    });
    router.register('programs.submit', {
      isPublic: false,
      handler: function (payload, ctx) { return submit(ctx.user, payload.id || payload.program_id); }
    });
    router.register('programs.deleteDraft', {
      isPublic: false,
      handler: function (payload, ctx) { return deleteDraft(ctx.user, payload.id || payload.program_id); }
    });
    router.register('programs.archive', {
      isPublic: false,
      handler: function (payload, ctx) { return archive(ctx.user, payload.id || payload.program_id, payload.is_archived); }
    });
    router.register('programs.uploadAttachment', {
      isPublic: false,
      handler: function (payload, ctx) { return uploadAttachment(ctx.user, payload); }
    });
  }

  return {
    list: list,
    getDetail: getDetail,
    create: create,
    update: update,
    submit: submit,
    deleteDraft: deleteDraft,
    archive: archive,
    uploadAttachment: uploadAttachment,
    registerRoutes: registerRoutes
  };
})();
