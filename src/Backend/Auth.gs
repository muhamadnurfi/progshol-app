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
  var PERSISTENT_SESSIONS_PROP = 'PROGSHOL_SESSIONS_MAP_V1';
  var MAX_PERSISTENT_SESSIONS = 40;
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

  function getScriptPropsSafe() {
    try {
      if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
        return PropertiesService.getScriptProperties();
      }
    } catch (e) {}
    return null;
  }

  function readPersistentMap() {
    var props = getScriptPropsSafe();
    if (!props) return {};
    try {
      var raw = props.getProperty(PERSISTENT_SESSIONS_PROP);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writePersistentMap(map) {
    var props = getScriptPropsSafe();
    if (!props) return;
    var nowMs = Date.now();
    var pruned = {};
    var entries = [];
    var keys = Object.keys(map || {});
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var s = map[k];
      if (!s || !s.userId) continue;
      if (s.expiresAtMs && nowMs > s.expiresAtMs) continue;
      entries.push({ key: k, sess: s });
    }
    // Batasi jumlah entri agar ukuran ScriptProperty tetap jauh di bawah limit 9 KB GAS
    entries.sort(function (a, b) {
      return (b.sess.expiresAtMs || 0) - (a.sess.expiresAtMs || 0);
    });
    if (entries.length > MAX_PERSISTENT_SESSIONS) {
      entries = entries.slice(0, MAX_PERSISTENT_SESSIONS);
    }
    for (var j = 0; j < entries.length; j++) {
      pruned[entries[j].key] = entries[j].sess;
    }
    try {
      props.setProperty(PERSISTENT_SESSIONS_PROP, JSON.stringify(pruned));
    } catch (e) {}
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

    // Simpan juga di ScriptProperties agar sesi tidak hilang jika CacheService melakukan eviction
    Database.withLock(function () {
      var map = readPersistentMap();
      map[token] = {
        userId: sessionObj.userId,
        expiresAtMs: sessionObj.expiresAtMs
      };
      writePersistentMap(map);
    });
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

    var parsed = null;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    }

    // Fallback ke ScriptProperties jika CacheService ter-evict (mencegah auto-logout saat reload!)
    if (!parsed) {
      var map = readPersistentMap();
      if (map[cleanToken]) {
        parsed = map[cleanToken];
        // Re-hydrate kembali ke CacheService agar panggilan berikutnya cepat
        var remainingSec = Math.floor(((parsed.expiresAtMs || 0) - Date.now()) / 1000);
        if (remainingSec > 5) {
          var reSerialized = JSON.stringify(parsed);
          memorySessions[key] = reSerialized;
          if (cache) {
            try { cache.put(key, reSerialized, Math.min(remainingSec, 21600)); } catch (e) {}
          }
        }
      }
    }

    if (!parsed) return null;

    if (parsed.expiresAtMs && Date.now() > parsed.expiresAtMs) {
      removeSession(cleanToken);
      return null;
    }
    return parsed;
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
    try {
      Database.withLock(function () {
        var map = readPersistentMap();
        if (map[cleanToken]) {
          delete map[cleanToken];
          writePersistentMap(map);
        }
      });
    } catch (e) {}
  }

  /**
   * Mencabut seluruh sesi aktif milik userId (kecuali excludeToken bila diberikan).
   * Digunakan saat Admin mereset password / menonaktifkan akun, atau saat user mengganti password.
   * @param {string} userId
   * @param {string=} excludeToken
   * @returns {number} Jumlah sesi yang dicabut
   */
  function revokeUserSessions(userId, excludeToken) {
    var targetId = Utils.cleanString(userId);
    if (!targetId) return 0;
    var keepToken = Utils.cleanString(excludeToken);
    var cache = getSessionCacheSafe();
    var revokedTokens = {};
    var revokedCount = 0;

    // 1. Bersihkan sesi di memori eksekusi saat ini
    var memKeys = Object.keys(memorySessions);
    for (var m = 0; m < memKeys.length; m++) {
      var mk = memKeys[m];
      if (mk.indexOf(SESSION_PREFIX) !== 0) continue;
      var tok = mk.substring(SESSION_PREFIX.length);
      if (keepToken && tok === keepToken) continue;
      try {
        var parsed = JSON.parse(memorySessions[mk]);
        if (parsed && Utils.cleanString(parsed.userId) === targetId) {
          delete memorySessions[mk];
          revokedTokens[tok] = true;
        }
      } catch (e) {}
    }

    // 2. Bersihkan sesi persisten di ScriptProperties & CacheService
    try {
      Database.withLock(function () {
        var map = readPersistentMap();
        var tokens = Object.keys(map);
        var changed = false;
        for (var i = 0; i < tokens.length; i++) {
          var t = tokens[i];
          if (keepToken && t === keepToken) continue;
          var sess = map[t];
          if (sess && Utils.cleanString(sess.userId) === targetId) {
            delete map[t];
            delete memorySessions[SESSION_PREFIX + t];
            revokedTokens[t] = true;
            changed = true;
          }
        }
        if (changed) {
          writePersistentMap(map);
        }
      });
    } catch (e) {}

    var revokedList = Object.keys(revokedTokens);
    revokedCount = revokedList.length;
    if (cache && revokedCount > 0) {
      var cacheKeys = revokedList.map(function (t) { return SESSION_PREFIX + t; });
      try {
        if (typeof cache.removeAll === 'function') {
          cache.removeAll(cacheKeys);
        } else {
          for (var c = 0; c < cacheKeys.length; c++) cache.remove(cacheKeys[c]);
        }
      } catch (e) {}
    }

    return revokedCount;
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
  function changePassword(actor, currentPassword, newPassword, currentToken) {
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

    // Cabut sesi perangkat lain milik user ini (pertahankan sesi perangkat saat ini)
    var revokedOther = revokeUserSessions(actor.id, currentToken);

    AuditService.log(actor, 'AUTH_PASSWORD_CHANGE', Schema.SHEETS.USERS, actor.id, '', {
      changed: true,
      revoked_other_sessions: revokedOther
    });
    return { changed: true, revokedOtherSessions: revokedOther };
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
        return changePassword(ctx.user, payload.currentPassword, payload.newPassword, ctx.token);
      }
    });
  }

  return {
    login: login,
    logout: logout,
    verifySession: verifySession,
    changePassword: changePassword,
    revokeUserSessions: revokeUserSessions,
    registerRoutes: registerRoutes
  };
})();
