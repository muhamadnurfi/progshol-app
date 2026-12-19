/**
 * Progshol - User, Division & Work Year Management Service (Stage 4)
 *
 * Memenuhi PRD 4.1 (Manajemen Pengguna), PRD 2 (Divisi), dan PRD 7 (Periode Tahun Kerja).
 * Seluruh operasi tulis divalidasi di backend dan dicatat ke AuditService.
 */
var UserService = (function () {
  var MIN_PASSWORD_LENGTH = 8;

  /* ==================== USERS ==================== */

  function listUsers(actor) {
    Authorization.requirePermission(actor, 'users.manage');
    var rows = UserRepository.findAllUsers();
    return rows.map(function (u) {
      return UserRepository.toPublicUser(u);
    });
  }

  function listRoles(actor) {
    Authorization.requireAuth(actor);
    return UserRepository.getAllRoles();
  }

  function resolveRole(payload) {
    if (payload.role_id) {
      var byId = UserRepository.getRoleById(payload.role_id);
      if (byId) return byId;
    }
    if (payload.role_code || payload.role) {
      var byCode = UserRepository.getRoleByCode(payload.role_code || payload.role);
      if (byCode) return byCode;
    }
    throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Role pengguna tidak valid.');
  }

  function validateDivisionForRole(role, divisionId) {
    var cleanDivId = Utils.cleanString(divisionId);
    if (role.code === Config.ROLES.USER_DIVISI) {
      if (!cleanDivId) {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'User Divisi wajib memilih satu divisi.');
      }
      var div = UserRepository.getDivisionById(cleanDivId);
      if (!div || !Utils.toBoolean(div.is_active)) {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Divisi yang dipilih tidak ditemukan atau nonaktif.');
      }
      if (div.id === Config.DIVISIONS.KEIMAMAN || div.id === Config.DIVISIONS.KEUANGAN) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'User Divisi hanya untuk divisi pelaksana (Penerobos, Pengurus Muda-mudi, PPG).'
        );
      }
      return div.id;
    }

    if (role.code === Config.ROLES.KEIMAMAN) {
      return cleanDivId || Config.DIVISIONS.KEIMAMAN;
    }
    if (role.code === Config.ROLES.KEUANGAN) {
      return cleanDivId || Config.DIVISIONS.KEUANGAN;
    }

    // ADMIN: divisi opsional
    if (cleanDivId) {
      var adminDiv = UserRepository.getDivisionById(cleanDivId);
      if (!adminDiv) {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Divisi tidak ditemukan.');
      }
      return adminDiv.id;
    }
    return '';
  }

  function createUser(actor, payload) {
    Authorization.requirePermission(actor, 'users.manage');
    var data = payload || {};

    var fullName = Utils.cleanString(data.full_name || data.name);
    var email = Utils.cleanString(data.email).toLowerCase();
    var password = String(data.password || '');

    if (!fullName) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nama lengkap pengguna wajib diisi.');
    }
    if (!email || email.indexOf('@') === -1) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Format email tidak valid.');
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Password awal minimal ' + MIN_PASSWORD_LENGTH + ' karakter.'
      );
    }

    var role = resolveRole(data);
    // Opsi A: hanya Admin Utama yang berwenang membuat akun baru ber-role ADMIN
    if (role.code === Config.ROLES.ADMIN && !UserRepository.isPrimaryAdmin(actor)) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Hanya Admin Utama yang berwenang membuat akun baru dengan role Admin.'
      );
    }
    var divisionId = validateDivisionForRole(role, data.division_id);
    var canApprove =
      role.code === Config.ROLES.KEIMAMAN
        ? true
        : (role.code === Config.ROLES.ADMIN ? Utils.toBoolean(data.can_approve_as_keimaman) : false);

    var salt = Utils.generateSalt();
    var hash = Utils.hashPassword(password, salt);

    var inserted = Database.insert(Schema.SHEETS.USERS, {
      full_name: fullName,
      email: email,
      password_hash: hash,
      password_salt: salt,
      role_id: role.id,
      division_id: divisionId,
      can_approve_as_keimaman: canApprove,
      is_active: data.is_active !== false,
      must_change_password: data.must_change_password !== false,
      last_login_at: ''
    });

    var pub = UserRepository.toPublicUser(inserted);
    AuditService.log(actor, 'USER_CREATE', Schema.SHEETS.USERS, pub.id, '', {
      email: pub.email,
      role: pub.role_code,
      division_id: pub.division_id
    });

    return pub;
  }

  function countOtherActiveAdmins(excludeUserId) {
    var allUsers = Database.getAll(Schema.SHEETS.USERS, { bypassCache: true });
    var count = 0;
    for (var i = 0; i < allUsers.length; i++) {
      var u = allUsers[i];
      if (Utils.cleanString(u.id) === excludeUserId) continue;
      if (!Utils.toBoolean(u.is_active)) continue;
      var r = UserRepository.getRoleById(u.role_id);
      if (r && r.code === Config.ROLES.ADMIN) count++;
    }
    return count;
  }

  function updateUser(actor, payload) {
    Authorization.requirePermission(actor, 'users.manage');
    var data = payload || {};
    var targetId = Utils.cleanString(data.id || data.user_id);
    if (!targetId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID pengguna wajib diisi.');
    }

    return Database.withLock(function () {
      var existing = Database.findById(Schema.SHEETS.USERS, targetId, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Pengguna tidak ditemukan.');
      }

      var existingRole = UserRepository.getRoleById(existing.role_id);
      var actorIsPrimary = UserRepository.isPrimaryAdmin(actor);
      var targetIsPrimary = UserRepository.isPrimaryAdmin(existing);
      var targetIsAdmin = Boolean(existingRole && existingRole.code === Config.ROLES.ADMIN);
      var isSelf = targetId === Utils.cleanString(actor.id);

      // 1. Proteksi Admin Utama: Admin lain tidak boleh mengubah/menonaktifkan Admin Utama
      if (targetIsPrimary && !isSelf) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Akun Admin Utama dilindungi dan tidak dapat diubah atau dinonaktifkan oleh pengguna lain.'
        );
      }

      // 2. Opsi A (Hierarki): Admin tambahan tidak boleh mengelola akun Admin lain
      if (!actorIsPrimary && targetIsAdmin && !isSelf) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Hanya Admin Utama yang berwenang mengubah atau menonaktifkan akun Admin lain.'
        );
      }

      var patch = {};
      if (data.full_name !== undefined || data.name !== undefined) {
        var nm = Utils.cleanString(data.full_name !== undefined ? data.full_name : data.name);
        if (!nm) throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nama lengkap tidak boleh kosong.');
        patch.full_name = nm;
      }

      var nextRole = (data.role_id || data.role_code || data.role)
        ? resolveRole(data)
        : existingRole;

      // 3. Cegah penurunan role Admin Utama atau self-demotion Admin
      if (targetIsPrimary && nextRole.code !== Config.ROLES.ADMIN) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Role akun Admin Utama tidak dapat diturunkan dari Admin.'
        );
      }
      if (isSelf && targetIsAdmin && nextRole.code !== Config.ROLES.ADMIN) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Anda tidak dapat menurunkan role akun Admin Anda sendiri.'
        );
      }
      // Opsi A: hanya Admin Utama yang boleh mempromosikan pengguna menjadi Admin
      if (!actorIsPrimary && !targetIsAdmin && nextRole.code === Config.ROLES.ADMIN) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Hanya Admin Utama yang berwenang menetapkan role Admin.'
        );
      }

      patch.role_id = nextRole.id;

      var requestedDiv = data.division_id !== undefined ? data.division_id : existing.division_id;
      patch.division_id = validateDivisionForRole(nextRole, requestedDiv);

      if (nextRole.code === Config.ROLES.KEIMAMAN) {
        patch.can_approve_as_keimaman = true;
      } else if (nextRole.code === Config.ROLES.ADMIN) {
        patch.can_approve_as_keimaman =
          data.can_approve_as_keimaman !== undefined
            ? Utils.toBoolean(data.can_approve_as_keimaman)
            : Utils.toBoolean(existing.can_approve_as_keimaman);
      } else {
        patch.can_approve_as_keimaman = false;
      }

      if (data.is_active !== undefined) {
        var nextActive = Utils.toBoolean(data.is_active);
        if (targetIsPrimary && !nextActive) {
          throw Response.createError(
            Response.CODES.FORBIDDEN,
            'Akun Admin Utama tidak dapat dinonaktifkan.'
          );
        }
        if (isSelf && !nextActive) {
          throw Response.createError(
            Response.CODES.VALIDATION_ERROR,
            'Anda tidak dapat menonaktifkan akun Anda sendiri.'
          );
        }
        patch.is_active = nextActive;
      }

      // 4. Last Active Admin Guard: pastikan selalu tersisa minimal 1 Admin aktif
      var willLoseAdmin =
        targetIsAdmin &&
        Utils.toBoolean(existing.is_active) &&
        (patch.is_active === false || nextRole.code !== Config.ROLES.ADMIN);
      if (willLoseAdmin && countOtherActiveAdmins(targetId) === 0) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Tidak dapat menonaktifkan atau menurunkan satu-satunya akun Admin aktif yang tersisa.'
        );
      }

      var res = Database.updateById(Schema.SHEETS.USERS, targetId, patch);
      var pubAfter = UserRepository.toPublicUser(res.after);

      if (patch.is_active === false && typeof Auth !== 'undefined' && typeof Auth.revokeUserSessions === 'function') {
        Auth.revokeUserSessions(targetId);
      }

      var roleOrDivChanged =
        res.before.role_id !== res.after.role_id ||
        res.before.division_id !== res.after.division_id ||
        Utils.toBoolean(res.before.can_approve_as_keimaman) !== Utils.toBoolean(res.after.can_approve_as_keimaman);

      AuditService.log(
        actor,
        roleOrDivChanged ? 'USER_ROLE_DIVISION_CHANGE' : 'USER_UPDATE',
        Schema.SHEETS.USERS,
        targetId,
        {
          full_name: res.before.full_name,
          role_id: res.before.role_id,
          division_id: res.before.division_id,
          is_active: Utils.toBoolean(res.before.is_active)
        },
        {
          full_name: res.after.full_name,
          role_id: res.after.role_id,
          division_id: res.after.division_id,
          is_active: Utils.toBoolean(res.after.is_active)
        }
      );

      return pubAfter;
    });
  }

  function resetPassword(actor, payload) {
    Authorization.requirePermission(actor, 'users.manage');
    var data = payload || {};
    var targetId = Utils.cleanString(data.id || data.user_id);
    var newPassword = String(data.newPassword || '');

    if (!targetId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID pengguna wajib diisi.');
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Password baru minimal ' + MIN_PASSWORD_LENGTH + ' karakter.'
      );
    }

    return Database.withLock(function () {
      var existing = Database.findById(Schema.SHEETS.USERS, targetId, { bypassCache: true });
      if (!existing) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Pengguna tidak ditemukan.');
      }

      var existingRole = UserRepository.getRoleById(existing.role_id);
      var actorIsPrimary = UserRepository.isPrimaryAdmin(actor);
      var targetIsPrimary = UserRepository.isPrimaryAdmin(existing);
      var targetIsAdmin = Boolean(existingRole && existingRole.code === Config.ROLES.ADMIN);
      var isSelf = targetId === Utils.cleanString(actor.id);

      if (isSelf) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Gunakan menu Password di sidebar untuk mengganti password akun Anda sendiri.'
        );
      }
      if (targetIsPrimary) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Password akun Admin Utama dilindungi dan tidak dapat direset oleh pengguna lain.'
        );
      }
      if (!actorIsPrimary && targetIsAdmin) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Hanya Admin Utama yang berwenang mereset password akun Admin lain.'
        );
      }

      var salt = Utils.generateSalt();
      var hash = Utils.hashPassword(newPassword, salt);
      var res = Database.updateById(Schema.SHEETS.USERS, targetId, {
        password_salt: salt,
        password_hash: hash,
        must_change_password: true
      });

      if (typeof Auth !== 'undefined' && typeof Auth.revokeUserSessions === 'function') {
        Auth.revokeUserSessions(targetId);
      }

      AuditService.log(actor, 'USER_PASSWORD_RESET', Schema.SHEETS.USERS, targetId, '', {
        email: res.after.email,
        must_change_password: true
      });

      return { reset: true, userId: targetId };
    });
  }

  /* ==================== DIVISIONS ==================== */

  function listDivisions(actor) {
    Authorization.requireAuth(actor);
    return UserRepository.getAllDivisions().map(function (d) {
      return Object.assign({}, d, { is_active: Utils.toBoolean(d.is_active) });
    });
  }

  function createDivision(actor, payload) {
    Authorization.requirePermission(actor, 'divisions.manage');
    var data = payload || {};
    var code = Utils.cleanString(data.code).toUpperCase().replace(/\s+/g, '_');
    var name = Utils.cleanString(data.name);

    if (!code || !name) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Kode dan nama divisi wajib diisi.');
    }

    var created = Database.insert(Schema.SHEETS.DIVISIONS, {
      code: code,
      name: name,
      description: Utils.cleanString(data.description),
      is_active: data.is_active !== false
    });

    AuditService.log(actor, 'DIVISION_CREATE', Schema.SHEETS.DIVISIONS, created.id, '', {
      code: created.code,
      name: created.name
    });
    return created;
  }

  function updateDivision(actor, payload) {
    Authorization.requirePermission(actor, 'divisions.manage');
    var data = payload || {};
    var id = Utils.cleanString(data.id);
    if (!id) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID divisi wajib diisi.');
    }

    var patch = {};
    if (data.name !== undefined) {
      var nm = Utils.cleanString(data.name);
      if (!nm) throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Nama divisi tidak boleh kosong.');
      patch.name = nm;
    }
    if (data.description !== undefined) patch.description = Utils.cleanString(data.description);
    if (data.is_active !== undefined) patch.is_active = Utils.toBoolean(data.is_active);

    var res = Database.updateById(Schema.SHEETS.DIVISIONS, id, patch);
    AuditService.log(actor, 'DIVISION_UPDATE', Schema.SHEETS.DIVISIONS, id, res.before, res.after);
    return res.after;
  }

  /* ==================== WORK YEARS (PRD BAGIAN 7) ==================== */

  function listWorkYears(actor) {
    Authorization.requireAuth(actor);
    return UserRepository.getAllWorkYears().map(function (wy) {
      return Object.assign({}, wy, {
        year: Utils.toNumber(wy.year),
        is_active: Utils.toBoolean(wy.is_active)
      });
    });
  }

  function createWorkYear(actor, payload) {
    Authorization.requirePermission(actor, 'work_years.manage');
    var data = payload || {};
    var year = Utils.toNumber(data.year, 0);

    if (!year || year < 2000 || year > 2100) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Tahun kerja harus berupa angka tahun valid (2000-2100).');
    }

    var makeActive = Utils.toBoolean(data.is_active);

    return Database.withLock(function () {
      var created = Database.insert(Schema.SHEETS.WORK_YEARS, {
        id: 'WY-' + year,
        year: year,
        name: Utils.cleanString(data.name) || 'Tahun Kerja ' + year,
        start_date: year + '-01-01',
        end_date: year + '-12-31',
        is_active: false,
        created_by: actor.id
      });

      AuditService.log(actor, 'WORK_YEAR_CREATE', Schema.SHEETS.WORK_YEARS, created.id, '', {
        year: year,
        name: created.name
      });

      if (makeActive) {
        return setActiveWorkYear(actor, { id: created.id });
      }
      return created;
    });
  }

  function setActiveWorkYear(actor, payload) {
    Authorization.requirePermission(actor, 'work_years.manage');
    var targetId = Utils.cleanString((payload && payload.id) || '');
    if (!targetId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID tahun kerja wajib diisi.');
    }

    return Database.withLock(function () {
      var all = Database.getAll(Schema.SHEETS.WORK_YEARS, { bypassCache: true });
      var target = null;
      var previousActiveId = '';

      for (var i = 0; i < all.length; i++) {
        if (all[i].id === targetId) target = all[i];
        if (Utils.toBoolean(all[i].is_active)) previousActiveId = all[i].id;
      }

      if (!target) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Tahun kerja "' + targetId + '" tidak ditemukan.');
      }

      for (var j = 0; j < all.length; j++) {
        var isTarget = all[j].id === targetId;
        var currentlyActive = Utils.toBoolean(all[j].is_active);
        if (currentlyActive !== isTarget) {
          Database.updateById(Schema.SHEETS.WORK_YEARS, all[j].id, { is_active: isTarget });
        }
      }

      AuditService.log(actor, 'WORK_YEAR_ACTIVATE', Schema.SHEETS.WORK_YEARS, targetId, previousActiveId || '-', targetId);
      return Database.findById(Schema.SHEETS.WORK_YEARS, targetId);
    });
  }

  function registerRoutes(router) {
    router.register('users.list', {
      isPublic: false,
      handler: function (_payload, ctx) { return listUsers(ctx.user); }
    });
    router.register('users.roles', {
      isPublic: false,
      handler: function (_payload, ctx) { return listRoles(ctx.user); }
    });
    router.register('users.create', {
      isPublic: false,
      handler: function (payload, ctx) { return createUser(ctx.user, payload); }
    });
    router.register('users.update', {
      isPublic: false,
      handler: function (payload, ctx) { return updateUser(ctx.user, payload); }
    });
    router.register('users.resetPassword', {
      isPublic: false,
      handler: function (payload, ctx) { return resetPassword(ctx.user, payload); }
    });

    router.register('divisions.list', {
      isPublic: false,
      handler: function (_payload, ctx) { return listDivisions(ctx.user); }
    });
    router.register('divisions.create', {
      isPublic: false,
      handler: function (payload, ctx) { return createDivision(ctx.user, payload); }
    });
    router.register('divisions.update', {
      isPublic: false,
      handler: function (payload, ctx) { return updateDivision(ctx.user, payload); }
    });

    router.register('workYears.list', {
      isPublic: false,
      handler: function (_payload, ctx) { return listWorkYears(ctx.user); }
    });
    router.register('workYears.create', {
      isPublic: false,
      handler: function (payload, ctx) { return createWorkYear(ctx.user, payload); }
    });
    router.register('workYears.setActive', {
      isPublic: false,
      handler: function (payload, ctx) { return setActiveWorkYear(ctx.user, payload); }
    });
  }

  return {
    listUsers: listUsers,
    listRoles: listRoles,
    createUser: createUser,
    updateUser: updateUser,
    resetPassword: resetPassword,
    listDivisions: listDivisions,
    createDivision: createDivision,
    updateDivision: updateDivision,
    listWorkYears: listWorkYears,
    createWorkYear: createWorkYear,
    setActiveWorkYear: setActiveWorkYear,
    registerRoutes: registerRoutes
  };
})();
