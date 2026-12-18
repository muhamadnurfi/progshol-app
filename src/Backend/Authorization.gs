/**
 * Progshol - Authorization / RBAC & Business Rule Guard (Stage 4)
 *
 * Seluruh pembatasan hak akses divalidasi di sisi backend (BR-19)
 * berdasarkan objek `actor` hasil Auth.verifySession(token), bukan klaim frontend.
 */
var Authorization = (function () {
  function requireAuth(actor) {
    if (!actor || !actor.id || !actor.is_active) {
      throw Response.createError(Response.CODES.UNAUTHORIZED, 'Autentikasi diperlukan.');
    }
    return actor;
  }

  function requireRole(actor, allowedRoles) {
    requireAuth(actor);
    var list = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    if (list.indexOf(actor.role_code) === -1) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Role "' + actor.role_code + '" tidak memiliki akses ke fitur ini.'
      );
    }
    return true;
  }

  function hasPermission(actor, permissionCode) {
    if (!actor || !Array.isArray(actor.permissions)) return false;
    return actor.permissions.indexOf(permissionCode) !== -1;
  }

  function requirePermission(actor, permissionCode) {
    requireAuth(actor);
    if (!hasPermission(actor, permissionCode)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Anda tidak memiliki hak akses "' + permissionCode + '".'
      );
    }
    return true;
  }

  /**
   * Memeriksa apakah pengguna memiliki kewenangan persetujuan sebagai tim Keimaman.
   * PRD 3.1.A & BR-07: Admin hanya berwenang jika diberi flag can_approve_as_keimaman; Keuangan tidak pernah berwenang.
   */
  function canApproveAsKeimaman(actor) {
    if (!actor || !actor.is_active) return false;
    if (actor.role_code === Config.ROLES.KEIMAMAN) return true;
    if (actor.role_code === Config.ROLES.ADMIN && Utils.toBoolean(actor.can_approve_as_keimaman)) return true;
    return false;
  }

  /**
   * Memeriksa kewenangan menyetujui/menolak/meminta revisi Program Amal Solih (BR-05, BR-06, BR-07).
   * @param {Object} actor
   * @param {Object} program
   */
  function requireCanApproveProgram(actor, program) {
    requireAuth(actor);
    if (!canApproveAsKeimaman(actor)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Persetujuan program hanya menjadi kewenangan tim Keimaman (BR-05 & BR-07).'
      );
    }
    if (program && Utils.cleanString(program.created_by) === Utils.cleanString(actor.id)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Pengaju program tidak diperbolehkan menyetujui atau memutuskan pengajuannya sendiri (BR-06).'
      );
    }
    return true;
  }

  /**
   * Memeriksa kewenangan menyetujui/menolak revisi anggaran (BR-06, BR-11).
   * @param {Object} actor
   * @param {Object} revision
   */
  function requireCanApproveBudgetRevision(actor, revision) {
    requireAuth(actor);
    if (!canApproveAsKeimaman(actor)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Persetujuan revisi anggaran hanya menjadi kewenangan tim Keimaman (BR-11).'
      );
    }
    if (revision && Utils.cleanString(revision.requested_by) === Utils.cleanString(actor.id)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Pengaju revisi anggaran tidak diperbolehkan menyetujui pengajuannya sendiri (BR-06).'
      );
    }
    return true;
  }

  function canAccessProgram(actor, program) {
    if (!actor || !program) return false;
    if (
      actor.role_code === Config.ROLES.ADMIN ||
      actor.role_code === Config.ROLES.KEIMAMAN ||
      actor.role_code === Config.ROLES.KEUANGAN
    ) {
      return true;
    }
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      return Utils.cleanString(program.division_id) === Utils.cleanString(actor.division_id);
    }
    return false;
  }

  function requireCanAccessProgram(actor, program) {
    requireAuth(actor);
    if (!canAccessProgram(actor, program)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Anda hanya dapat mengakses program amal solih milik divisi Anda.'
      );
    }
    return true;
  }

  function requireCanManageProgram(actor, program) {
    requireAuth(actor);
    if (actor.role_code === Config.ROLES.KEUANGAN) {
      throw Response.createError(Response.CODES.FORBIDDEN, 'Divisi Keuangan tidak membuat atau mengubah program.');
    }
    if (actor.role_code === Config.ROLES.ADMIN) return true;
    if (actor.role_code === Config.ROLES.KEIMAMAN) {
      if (Utils.cleanString(program.division_id) !== Config.DIVISIONS.KEIMAMAN) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Keimaman hanya dapat mengubah/mengajukan program milik divisi Keimaman sendiri.'
        );
      }
      return true;
    }
    if (actor.role_code === Config.ROLES.USER_DIVISI) {
      if (Utils.cleanString(program.division_id) !== Utils.cleanString(actor.division_id)) {
        throw Response.createError(Response.CODES.FORBIDDEN, 'Anda hanya dapat mengelola program milik divisi Anda.');
      }
      return true;
    }
    throw Response.createError(Response.CODES.FORBIDDEN, 'Akses ditolak.');
  }

  function requireCanReviewBudget(actor) {
    requireAuth(actor);
    if (actor.role_code !== Config.ROLES.KEUANGAN && actor.role_code !== Config.ROLES.ADMIN) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Pemeriksaan anggaran hanya dapat dilakukan oleh Divisi Keuangan atau Admin.'
      );
    }
    return true;
  }

  function requireCanRecordRealization(actor) {
    requireAuth(actor);
    if (actor.role_code !== Config.ROLES.KEUANGAN && actor.role_code !== Config.ROLES.ADMIN) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Pencatatan realisasi pengeluaran hanya dapat dilakukan oleh Divisi Keuangan atau Admin (BR-14).'
      );
    }
    return true;
  }

  function requireCanUpdateProgress(actor, program) {
    requireAuth(actor);
    if (actor.role_code === Config.ROLES.ADMIN || actor.role_code === Config.ROLES.KEIMAMAN) return true;
    if (
      actor.role_code === Config.ROLES.USER_DIVISI &&
      Utils.cleanString(program.division_id) === Utils.cleanString(actor.division_id)
    ) {
      return true;
    }
    throw Response.createError(
      Response.CODES.FORBIDDEN,
      'Progres hanya dapat diperbarui oleh divisi penanggung jawab, Keimaman, atau Admin (BR-15).'
    );
  }

  function requireCanFillEvaluation(actor, program) {
    requireAuth(actor);
    if (actor.role_code === Config.ROLES.ADMIN || actor.role_code === Config.ROLES.KEIMAMAN) return true;
    if (
      actor.role_code === Config.ROLES.USER_DIVISI &&
      Utils.cleanString(program.division_id) === Utils.cleanString(actor.division_id)
    ) {
      return true;
    }
    throw Response.createError(
      Response.CODES.FORBIDDEN,
      'Evaluasi hanya dapat diisi oleh divisi penanggung jawab, Keimaman, atau Admin (BR-16).'
    );
  }

  return {
    requireAuth: requireAuth,
    requireRole: requireRole,
    hasPermission: hasPermission,
    requirePermission: requirePermission,
    canApproveAsKeimaman: canApproveAsKeimaman,
    requireCanApproveProgram: requireCanApproveProgram,
    requireCanApproveBudgetRevision: requireCanApproveBudgetRevision,
    canAccessProgram: canAccessProgram,
    requireCanAccessProgram: requireCanAccessProgram,
    requireCanManageProgram: requireCanManageProgram,
    requireCanReviewBudget: requireCanReviewBudget,
    requireCanRecordRealization: requireCanRecordRealization,
    requireCanUpdateProgress: requireCanUpdateProgress,
    requireCanFillEvaluation: requireCanFillEvaluation
  };
})();
