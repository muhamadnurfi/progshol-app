/**
 * Progshol - Audit Log Service (BR-18, PRD 4.10)
 *
 * Mencatat aktivitas penting secara append-only ke sheet `audit_logs`
 * dan menyaring data sensitif (password/token) sebelum diserialisasi.
 */
var AuditService = (function () {
  var SENSITIVE_KEYS = {
    password: true,
    password_hash: true,
    password_salt: true,
    newPassword: true,
    currentPassword: true,
    token: true
  };

  var MAX_AUDIT_CELL_CHARS = 10000;

  function sanitizeDeep(val, depth) {
    if (val === null || val === undefined) return '';
    if (typeof val !== 'object') return val;
    if (depth > 5) return '[TRUNCATED]';
    if (Array.isArray(val)) {
      return val.map(function (item) { return sanitizeDeep(item, depth + 1); });
    }
    var clean = {};
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (SENSITIVE_KEYS[k]) {
        clean[k] = '[REDACTED]';
      } else {
        clean[k] = sanitizeDeep(val[k], depth + 1);
      }
    }
    return clean;
  }

  function sanitizeValue(val) {
    if (val === null || val === undefined || val === '') return '';
    var out;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out = String(val);
    } else if (typeof val === 'object') {
      out = JSON.stringify(sanitizeDeep(val, 0));
    } else {
      out = String(val);
    }
    if (out.length > MAX_AUDIT_CELL_CHARS) {
      return out.substring(0, MAX_AUDIT_CELL_CHARS) + '...[TRUNCATED]';
    }
    return out;
  }

  /**
   * Mencatat 1 entri audit log (append-only).
   * @param {Object|null} actor User publik hasil Auth.verifySession()
   * @param {string} action Nama aksi (misal: PROGRAM_APPROVE, USER_UPDATE)
   * @param {string} entityType Nama entitas/tabel
   * @param {string=} entityId ID data terpengaruh
   * @param {*=} beforeVal Nilai sebelum perubahan
   * @param {*=} afterVal Nilai setelah perubahan
   * @returns {Object}
   */
  function log(actor, action, entityType, entityId, beforeVal, afterVal) {
    var record = {
      user_id: actor && actor.id ? actor.id : 'SYSTEM',
      user_email: actor && actor.email ? actor.email : 'system@progshol',
      user_role: actor && (actor.role_code || actor.role) ? (actor.role_code || actor.role) : 'SYSTEM',
      action: Utils.cleanString(action) || 'UNKNOWN_ACTION',
      entity_type: Utils.cleanString(entityType) || 'system',
      entity_id: Utils.cleanString(entityId),
      before_json: sanitizeValue(beforeVal),
      after_json: sanitizeValue(afterVal),
      created_at: Utils.nowIso()
    };

    return Database.insert(Schema.SHEETS.AUDIT_LOGS, record);
  }

  /**
   * Membaca daftar audit log terbaru (hanya untuk role berwenang: Admin, Keimaman, Keuangan).
   * @param {Object} actor
   * @param {Object=} filters { entityType?: string, action?: string, userId?: string, limit?: number }
   * @returns {Object[]}
   */
  function list(actor, filters) {
    Authorization.requirePermission(actor, 'audit.view');
    var opts = filters || {};
    var rows = Database.getAll(Schema.SHEETS.AUDIT_LOGS);

    var filtered = rows.filter(function (row) {
      if (opts.entityType && row.entity_type !== opts.entityType) return false;
      if (opts.action && row.action !== opts.action) return false;
      if (opts.userId && row.user_id !== opts.userId) return false;
      return true;
    });

    // Urutkan terbaru terlebih dahulu berdasarkan created_at descending
    filtered.sort(function (a, b) {
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

    var limit = Utils.toNumber(opts.limit, 100);
    if (limit > 0 && filtered.length > limit) {
      return filtered.slice(0, limit);
    }
    return filtered;
  }

  function registerRoutes(router) {
    router.register('audit.list', {
      isPublic: false,
      handler: function (payload, ctx) {
        return list(ctx.user, payload);
      }
    });
  }

  return {
    log: log,
    list: list,
    registerRoutes: registerRoutes
  };
})();
