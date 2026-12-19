/**
 * Progshol - User, Role, Permission, Division & WorkYear Repository (Stage 4)
 *
 * Bertanggung jawab atas akses data entitas otentikasi dan master organisasi
 * serta memastikan field sensitif (password_hash, password_salt) tidak pernah terekspos ke luar.
 */
var UserRepository = (function () {
  function findById(userId) {
    return Database.findById(Schema.SHEETS.USERS, userId);
  }

  function findByEmail(email) {
    var normalized = Utils.cleanString(email).toLowerCase();
    if (!normalized) return null;
    return Database.findOneWhere(Schema.SHEETS.USERS, function (u) {
      return Utils.cleanString(u.email).toLowerCase() === normalized;
    });
  }

  function findAllUsers() {
    return Database.getAll(Schema.SHEETS.USERS);
  }

  function getAllRoles() {
    return Database.getAll(Schema.SHEETS.ROLES);
  }

  function getRoleById(roleId) {
    return Database.findById(Schema.SHEETS.ROLES, roleId);
  }

  function getRoleByCode(roleCode) {
    var code = Utils.cleanString(roleCode).toUpperCase();
    if (!code) return null;
    return Database.findOneWhere(Schema.SHEETS.ROLES, function (r) {
      return Utils.cleanString(r.code).toUpperCase() === code;
    });
  }

  function getPermissionsForRole(roleId) {
    var mappings = Database.findWhere(Schema.SHEETS.ROLE_PERMISSIONS, { role_id: roleId });
    if (!mappings.length) return [];

    var permMap = {};
    var allPerms = Database.getAll(Schema.SHEETS.PERMISSIONS);
    for (var i = 0; i < allPerms.length; i++) {
      permMap[allPerms[i].id] = allPerms[i].code;
    }

    var codes = [];
    for (var j = 0; j < mappings.length; j++) {
      var code = permMap[mappings[j].permission_id];
      if (code && codes.indexOf(code) === -1) {
        codes.push(code);
      }
    }
    return codes;
  }

  function getAllDivisions() {
    return Database.getAll(Schema.SHEETS.DIVISIONS);
  }

  function getDivisionById(divisionId) {
    if (!Utils.cleanString(divisionId)) return null;
    return Database.findById(Schema.SHEETS.DIVISIONS, divisionId);
  }

  function getAllWorkYears() {
    var years = Database.getAll(Schema.SHEETS.WORK_YEARS);
    years.sort(function (a, b) {
      return Utils.toNumber(b.year) - Utils.toNumber(a.year);
    });
    return years;
  }

  function getActiveWorkYear() {
    return Database.findOneWhere(Schema.SHEETS.WORK_YEARS, function (wy) {
      return Utils.toBoolean(wy.is_active);
    });
  }

  /**
   * Menentukan apakah akun adalah Admin Utama / Pemilik Sistem (Primary Super Admin).
   * Dikunci berdasarkan ID tetap `USR-ADMIN-001` atau email di Script Property `PROGSHOL_ADMIN_EMAIL`.
   * @param {Object|null} userRow
   * @returns {boolean}
   */
  function isPrimaryAdmin(userRow) {
    if (!userRow) return false;
    if (Utils.cleanString(userRow.id) === 'USR-ADMIN-001') return true;
    var ownerEmail = Utils.cleanString(Config.getProperty(Config.PROP_KEYS.ADMIN_EMAIL, '')).toLowerCase();
    if (ownerEmail && Utils.cleanString(userRow.email).toLowerCase() === ownerEmail) return true;
    return false;
  }

  /**
   * Mengonversi record user mentah menjadi objek user publik (tanpa hash/salt)
   * lengkap dengan role_code, role_name, division_name, dan daftar permissions.
   * @param {Object} userRow
   * @returns {Object|null}
   */
  function toPublicUser(userRow) {
    if (!userRow) return null;
    var role = getRoleById(userRow.role_id);
    var div = userRow.division_id ? getDivisionById(userRow.division_id) : null;
    var permissions = role ? getPermissionsForRole(role.id) : [];

    var canApproveAsKeimaman =
      (role && role.code === Config.ROLES.KEIMAMAN) ||
      (role && role.code === Config.ROLES.ADMIN && Utils.toBoolean(userRow.can_approve_as_keimaman));

    // Jika Admin diberi kewenangan Keimaman, tambahkan permission persetujuan secara eksplisit
    if (canApproveAsKeimaman) {
      if (permissions.indexOf('programs.approve') === -1) permissions.push('programs.approve');
      if (permissions.indexOf('budgets.revise_approve') === -1) permissions.push('budgets.revise_approve');
    }

    return {
      id: userRow.id,
      full_name: userRow.full_name,
      email: userRow.email,
      role_id: userRow.role_id,
      role_code: role ? role.code : '',
      role_name: role ? role.name : '',
      division_id: userRow.division_id || '',
      division_name: div ? div.name : '',
      is_primary_admin: isPrimaryAdmin(userRow),
      can_approve_as_keimaman: canApproveAsKeimaman,
      is_active: Utils.toBoolean(userRow.is_active),
      must_change_password: Utils.toBoolean(userRow.must_change_password),
      permissions: permissions,
      last_login_at: userRow.last_login_at || '',
      created_at: userRow.created_at || '',
      updated_at: userRow.updated_at || ''
    };
  }

  return {
    findById: findById,
    findByEmail: findByEmail,
    findAllUsers: findAllUsers,
    getAllRoles: getAllRoles,
    getRoleById: getRoleById,
    getRoleByCode: getRoleByCode,
    getPermissionsForRole: getPermissionsForRole,
    getAllDivisions: getAllDivisions,
    getDivisionById: getDivisionById,
    getAllWorkYears: getAllWorkYears,
    getActiveWorkYear: getActiveWorkYear,
    isPrimaryAdmin: isPrimaryAdmin,
    toPublicUser: toPublicUser
  };
})();
