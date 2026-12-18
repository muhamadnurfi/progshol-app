/**
 * Progshol - Authentication Service (Stage 4)
 *
 * Model autentikasi: Login email & password + session token
 * untuk deployment Web App "Execute as: Me" & "Who has access: Anyone".
 * - Password diverifikasi via salted SHA-256 stretching (Utils.verifyPassword)
 * - Session token disimpan di CacheService (TTL maks 6 jam)
 * - verifySession() selalu memuat ulang data user & role terbaru dari database (BR-19)
 */
var Auth = (function () {
  var SESSION_PREFIX = 'PROGSHOL_SESS_V1_';
  var MIN_PASSWORD_LENGTH = 8;
  var memorySessions = {};

  function getSessionCacheSafe() {
    try {
      if (typeof CacheService !== 'undefined' && CacheService && typeof CacheService.getScriptCache === 'function') {
        return CacheService.getScriptCache();
      }
    } catch (e) {}
    return null;
  }

  function generateSessionToken() {
    return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  }

  function storeSession(token, sessionObj, ttlSeconds) {
    var key = SESSION_PREFIX + token;
    var serialized = JSON.stringify(sessionObj);
    memorySessions[key] = serialized;
    var cache = getSessionCacheSafe();
    if (cache) {
      try { cache.put(key, serialized, ttlSeconds); } catch (e) {}
    }
  }

  function readSession(token) {
    var cleanToken = Utils.cleanString(token);
    if (!cleanToken) return null;
    var key = SESSION_PREFIX + cleanToken;

    var raw = null;
    var cache = getSessionCacheSafe();
    if (cache) {
      try { raw = cache.get(key); } catch (e) {}
    }
    if (!raw && memorySessions[key]) {
      raw = memorySessions[key];
    }
    if (!raw) return null;

    try {
      var parsed = JSON.parse(raw);
      if (parsed.expiresAtMs && Date.now() > parsed.expiresAtMs) {
        removeSession(cleanToken);
        return null;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function removeSession(token) {
    var cleanToken = Utils.cleanString(token);
    if (!cleanToken) return;
    var key = SESSION_PREFIX + cleanToken;
    delete memorySessions[key];
    var cache = getSessionCacheSafe();
    if (cache) {
      try { cache.remove(key); } catch (e) {}
    }
  }

  /**
   * Login menggunakan email dan password.
   * Mendukung opsi `includeBootstrap: true` agar login + sinkronisasi awal selesai dalam 1 round-trip GAS.
   * @param {string} email
   * @param {string} password
   * @param {Object=} options { includeBootstrap?: boolean }
   * @returns {{ token: string, expiresAt: string, user: Object, bootstrap?: Object }}
   */
  function login(email, password, options) {
    var opts = options || {};
    var cleanEmail = Utils.cleanString(email).toLowerCase();
    var rawPass = String(password || '');

    if (!cleanEmail || !rawPass) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Email dan password wajib diisi.');
    }

    var userRow = UserRepository.findByEmail(cleanEmail);
    if (!userRow) {
      throw Response.createError(Response.CODES.UNAUTHORIZED, 'Email atau password tidak valid.');
    }

    if (!Utils.toBoolean(userRow.is_active)) {
      throw Response.createError(Response.CODES.FORBIDDEN, 'Akun Anda sedang dinonaktifkan. Hubungi Admin.');
    }

    var valid = Utils.verifyPassword(rawPass, userRow.password_salt, userRow.password_hash);
    if (!valid) {
      throw Response.createError(Response.CODES.UNAUTHORIZED, 'Email atau password tidak valid.');
    }

    var ttl = Config.getSessionTtlSeconds();
    var token = generateSessionToken();
    var nowMs = Date.now();
    var expiresAtMs = nowMs + ttl * 1000;
    var expiresAtIso = Utilities.formatDate(new Date(expiresAtMs), Config.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");

    storeSession(token, {
      userId: userRow.id,
      issuedAt: Utils.nowIso(),
      expiresAt: expiresAtIso,
      expiresAtMs: expiresAtMs
    }, ttl);

    // Perbarui last_login_at + otomatis upgrade hash lama (mis. 1000 putaran) ke format cepat tanpa mengganggu user
    var userPatch = { last_login_at: Utils.nowIso() };
    if (Utils.needsHashRehash(userRow.password_hash)) {
      var fastSalt = Utils.generateSalt();
      userPatch.password_salt = fastSalt;
      userPatch.password_hash = Utils.hashPassword(rawPass, fastSalt);
    }

    var updated = Database.updateById(Schema.SHEETS.USERS, userRow.id, userPatch);

    var publicUser = UserRepository.toPublicUser(updated.after);
    AuditService.log(publicUser, 'AUTH_LOGIN', Schema.SHEETS.USERS, publicUser.id, '', { email: publicUser.email });

    var result = {
      token: token,
      expiresAt: expiresAtIso,
      user: publicUser
    };

    if (opts.includeBootstrap && typeof buildAppBootstrap === 'function') {
      result.bootstrap = buildAppBootstrap(publicUser);
    }

    return result;
  }

  /**
   * Memvalidasi session token dan memuat data user + role/permission terbaru dari database.
   * @param {string} token
   * @returns {Object|null} Public user object atau null jika tidak valid
   */
  function verifySession(token) {
    var sess = readSession(token);
    if (!sess || !sess.userId) return null;

    var userRow = UserRepository.findById(sess.userId);
    if (!userRow || !Utils.toBoolean(userRow.is_active)) {
      removeSession(token);
      return null;
    }

    return UserRepository.toPublicUser(userRow);
  }

  /**
   * Menghapus sesi aktif (logout).
   * @param {string} token
   * @param {Object=} actor
   * @returns {{ loggedOut: boolean }}
   */
  function logout(token, actor) {
    removeSession(token);
    if (actor) {
      AuditService.log(actor, 'AUTH_LOGOUT', Schema.SHEETS.USERS, actor.id, '', { email: actor.email });
    }
    return { loggedOut: true };
  }

  /**
   * Mengganti password akun sendiri.
   * @param {Object} actor
   * @param {string} currentPassword
   * @param {string} newPassword
   * @returns {{ changed: boolean }}
   */
  function changePassword(actor, currentPassword, newPassword) {
    Authorization.requireAuth(actor);
    var cur = String(currentPassword || '');
    var next = String(newPassword || '');

    if (!cur || !next) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Password saat ini dan password baru wajib diisi.');
    }
    if (next.length < MIN_PASSWORD_LENGTH) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Password baru minimal ' + MIN_PASSWORD_LENGTH + ' karakter.'
      );
    }
    if (cur === next) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Password baru harus berbeda dari password saat ini.');
    }

    var userRow = UserRepository.findById(actor.id);
    if (!userRow) {
      throw Response.createError(Response.CODES.NOT_FOUND, 'Akun pengguna tidak ditemukan.');
    }

    if (!Utils.verifyPassword(cur, userRow.password_salt, userRow.password_hash)) {
      throw Response.createError(Response.CODES.UNAUTHORIZED, 'Password saat ini tidak sesuai.');
    }

    var newSalt = Utils.generateSalt();
    var newHash = Utils.hashPassword(next, newSalt);

    Database.updateById(Schema.SHEETS.USERS, actor.id, {
      password_salt: newSalt,
      password_hash: newHash,
      must_change_password: false
    });

    AuditService.log(actor, 'AUTH_PASSWORD_CHANGE', Schema.SHEETS.USERS, actor.id, '', { changed: true });
    return { changed: true };
  }

  function registerRoutes(router) {
    router.register('auth.login', {
      isPublic: true,
      handler: function (payload) {
        return login(payload.email, payload.password, {
          includeBootstrap: Boolean(payload && payload.includeBootstrap)
        });
      }
    });
    router.register('auth.logout', {
      isPublic: false,
      handler: function (_payload, ctx) {
        return logout(ctx.token, ctx.user);
      }
    });
    router.register('auth.me', {
      isPublic: false,
      handler: function (_payload, ctx) {
        return { user: ctx.user };
      }
    });
    router.register('auth.changePassword', {
      isPublic: false,
      handler: function (payload, ctx) {
        return changePassword(ctx.user, payload.currentPassword, payload.newPassword);
      }
    });
  }

  return {
    login: login,
    logout: logout,
    verifySession: verifySession,
    changePassword: changePassword,
    registerRoutes: registerRoutes
  };
})();
