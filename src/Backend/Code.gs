/**
 * Progshol - Google Apps Script Entry Points & Central API Router (Stage 3)
 *
 * File ini menyediakan:
 * - doGet(e) untuk menyajikan Web App HTML
 * - include(filename) untuk partial template HTML
 * - ApiRouter untuk registrasi route publik & terproteksi secara modular
 * - apiDispatch(action, payload, token) dengan pemetaan error terstruktur
 */

var ApiRouter = (function () {
  var routes = {};

  /**
   * Mendaftarkan endpoint baru ke router terpusat.
   * @param {string} action
   * @param {Object} def { isPublic?: boolean, handler: Function }
   */
  function register(action, def) {
    if (!action || !def || typeof def.handler !== 'function') {
      throw new Error('Definisi route tidak valid untuk action: ' + action);
    }
    routes[action] = {
      isPublic: Boolean(def.isPublic),
      handler: def.handler
    };
  }

  function get(action) {
    return routes[action] || null;
  }

  function listActions() {
    return Object.keys(routes);
  }

  return {
    register: register,
    get: get,
    listActions: listActions
  };
})();

/**
 * Entry point Web App HTTP GET.
 * @param {GoogleAppsScript.Events.DoGet} e
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet(e) {
  var envInfo =
    typeof Environment !== 'undefined' && Environment && typeof Environment.getPublicInfo === 'function'
      ? Environment.getPublicInfo()
      : { name: '', configured: false, isDevelopment: false, isProduction: false, label: '' };

  var template = HtmlService.createTemplateFromFile('Frontend/Index');
  template.appName = Config.APP_NAME;
  template.appVersion = Config.APP_VERSION;
  template.stage = Config.CURRENT_STAGE;
  template.envName = envInfo.name;
  template.envLabel = envInfo.label;

  var pageTitle =
    (envInfo.isDevelopment ? '[DEV] ' : '') +
    Config.APP_NAME +
    ' — Sistem Manajemen Program Amal Solih Tahunan';

  return template
    .evaluate()
    .setTitle(pageTitle)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Menyertakan partial HTML (Styles, Scripts, Components, Pages) ke template utama.
 * @param {string} filename Path relatif terhadap src/ tanpa ekstensi .html
 * @returns {string}
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Health check ringan konektivitas frontend -> Apps Script backend.
 * @returns {Object}
 */
function ping() {
  return Response.ok({
    app: Config.APP_NAME,
    version: Config.APP_VERSION,
    stage: Config.CURRENT_STAGE,
    serverTime: Utils.nowIso(),
    timezone: Session.getScriptTimeZone()
  });
}

/**
 * Pemeriksaan kesiapan database Google Sheets & konfigurasi dasar.
 * @returns {Object}
 */
function checkSystemHealth() {
  var envInfo =
    typeof Environment !== 'undefined' && Environment && typeof Environment.getPublicInfo === 'function'
      ? Environment.getPublicInfo()
      : { name: '', configured: true, isDevelopment: false, isProduction: false, label: '' };
  var spreadsheetId = Config.getSpreadsheetId();
  var driveFolderId = Config.getDriveRootFolderId();
  var dbConnected = false;
  var existingSheets = 0;
  var dbError = '';

  if (spreadsheetId) {
    try {
      var ss = Database.getSpreadsheet();
      var expected = Schema.getAllTableNames();
      for (var i = 0; i < expected.length; i++) {
        if (ss.getSheetByName(expected[i])) existingSheets++;
      }
      dbConnected = existingSheets === expected.length;
    } catch (e) {
      dbConnected = false;
      dbError = (e && e.message) || '';
    }
  }

  return {
    app: Config.APP_NAME,
    version: Config.APP_VERSION,
    stage: Config.CURRENT_STAGE,
    environment: envInfo,
    serverTime: Utils.nowIso(),
    databaseConfigured: Boolean(spreadsheetId),
    databaseReady: dbConnected,
    databaseError: dbError,
    spreadsheetName: typeof Config.getSpreadsheetName === 'function' ? Config.getSpreadsheetName() : Config.SPREADSHEET_NAME,
    driveFolderName: typeof Config.getDriveRootFolderName === 'function' ? Config.getDriveRootFolderName() : Config.DRIVE_ROOT_FOLDER_NAME,
    verifiedSheets: existingSheets,
    expectedSheets: Schema.getAllTableNames().length,
    driveConfigured: Boolean(driveFolderId)
  };
}

/**
 * Mengembalikan snapshot data terotorisasi sesuai role pengguna dalam 1 kali round-trip GAS
 * agar antarmuka Frontend cepat dan selalu sinkron dengan Google Sheets.
 *
 * @param {Object} actor Public user terverifikasi dari Auth.verifySession()
 * @returns {Object}
 */
function buildAppBootstrap(actor, options) {
  Authorization.requireAuth(actor);
  var opts = options || {};
  if (opts.fresh) {
    // Pastikan data selalu sesuai kondisi terbaru di Google Sheets (termasuk perubahan dari user lain / edit langsung Sheet)
    Database.clearTransactionalCache();
  }

  var workYears = UserService.listWorkYears(actor);
  var divisions = UserService.listDivisions(actor);
  var roles = UserService.listRoles(actor);
  var users = Authorization.hasPermission(actor, 'users.manage') ? UserService.listUsers(actor) : [];

  var userNameMap = {};
  var allUsersRaw = UserRepository.findAllUsers();
  for (var u = 0; u < allUsersRaw.length; u++) {
    userNameMap[allUsersRaw[u].id] = allUsersRaw[u].full_name;
  }

  var programs = ProgramService.list(actor, { include_archived: true });
  var accessibleProgramIds = {};
  for (var p = 0; p < programs.length; p++) {
    accessibleProgramIds[programs[p].id] = true;
  }

  // Batch-read child tables untuk menghindari query N+1
  var allBudgets = Database.getAll(Schema.SHEETS.PROGRAM_BUDGETS);
  var budgetsByPrg = {};
  for (var b = 0; b < allBudgets.length; b++) {
    var bRow = allBudgets[b];
    if (!accessibleProgramIds[bRow.program_id] || !Utils.toBoolean(bRow.is_active)) continue;
    if (!budgetsByPrg[bRow.program_id]) budgetsByPrg[bRow.program_id] = [];
    budgetsByPrg[bRow.program_id].push(bRow);
  }

  var allMembers = Database.getAll(Schema.SHEETS.PROGRAM_MEMBERS);
  var membersByPrg = {};
  for (var m = 0; m < allMembers.length; m++) {
    var mRow = allMembers[m];
    if (!accessibleProgramIds[mRow.program_id]) continue;
    if (!membersByPrg[mRow.program_id]) membersByPrg[mRow.program_id] = [];
    membersByPrg[mRow.program_id].push(mRow.member_name);
  }

  var allAttachments = Database.getAll(Schema.SHEETS.PROGRAM_ATTACHMENTS);
  var attachByPrg = {};
  var attachById = {};
  for (var a = 0; a < allAttachments.length; a++) {
    var aRow = allAttachments[a];
    if (!accessibleProgramIds[aRow.program_id]) continue;
    attachById[aRow.id] = aRow;
    if (!attachByPrg[aRow.program_id]) attachByPrg[aRow.program_id] = [];
    attachByPrg[aRow.program_id].push(aRow.file_name);
  }

  var hydratedPrograms = programs.map(function (prg) {
    return Object.assign({}, prg, {
      supporting_division_ids: (prg.supporting_divisions || []).map(function (s) { return s.division_id; }),
      members: membersByPrg[prg.id] || [],
      attachments: attachByPrg[prg.id] || [],
      budgets: budgetsByPrg[prg.id] || []
    });
  });

  var approvals = ApprovalService.listHistory(actor, {});

  var budgetReviews = Database.getAll(Schema.SHEETS.BUDGET_REVIEWS)
    .filter(function (r) { return accessibleProgramIds[r.program_id]; })
    .map(function (r) {
      return Object.assign({}, r, {
        budget_version: Utils.toNumber(r.budget_version, 1),
        reviewer_name: userNameMap[r.reviewer_user_id] || r.reviewer_user_id
      });
    });

  var budgetRevisions = BudgetRevisionService.list(actor, {});
  var transactions = FinanceService.listTransactions(actor, {}).map(function (t) {
    var att = t.attachment_id ? attachById[t.attachment_id] : null;
    return Object.assign({}, t, {
      attachment_name: att ? att.file_name : ''
    });
  });

  var progressLogs = Database.getAll(Schema.SHEETS.PROGRAM_PROGRESS)
    .filter(function (l) { return accessibleProgramIds[l.program_id]; })
    .map(function (l) {
      var att = l.attachment_id ? attachById[l.attachment_id] : null;
      return Object.assign({}, l, {
        progress_percent: Utils.toNumber(l.progress_percent, 0),
        updated_by_name: userNameMap[l.updated_by] || l.updated_by,
        attachment_name: att ? att.file_name : ''
      });
    });

  var evaluations = Database.getAll(Schema.SHEETS.PROGRAM_EVALUATIONS)
    .filter(function (e) { return accessibleProgramIds[e.program_id]; })
    .map(function (e) {
      var att = e.attachment_id ? attachById[e.attachment_id] : null;
      return Object.assign({}, e, {
        total_realization_snapshot: Utils.toNumber(e.total_realization_snapshot, 0),
        filled_by_name: userNameMap[e.filled_by] || e.filled_by,
        attachment_name: att ? att.file_name : ''
      });
    });

  var auditLogs = Authorization.hasPermission(actor, 'audit.view')
    ? AuditService.list(actor, { limit: 100 })
    : [];

  var health = actor.role_code === Config.ROLES.ADMIN ? checkSystemHealth() : null;
  var envInfo =
    typeof Environment !== 'undefined' && Environment && typeof Environment.getPublicInfo === 'function'
      ? Environment.getPublicInfo()
      : { name: '', configured: false, isDevelopment: false, isProduction: false, label: '' };

  return {
    user: actor,
    environment: envInfo,
    dataVersion: typeof Database.getDataVersion === 'function' ? Database.getDataVersion() : '',
    workYears: workYears,
    divisions: divisions,
    roles: roles,
    users: users,
    programs: hydratedPrograms,
    approvals: approvals,
    budgetReviews: budgetReviews,
    budgetRevisions: budgetRevisions,
    transactions: transactions,
    progressLogs: progressLogs,
    evaluations: evaluations,
    auditLogs: auditLogs,
    health: health,
    syncedAt: Utils.nowIso()
  };
}

// Registrasi route sistem bawaan + inisialisasi lazy route modul (aman terhadap urutan load file .gs)
var _routesInitialized = false;

function ensureRoutesRegistered() {
  if (_routesInitialized) return;
  _routesInitialized = true;

  ApiRouter.register('system.ping', {
    isPublic: true,
    handler: function () {
      return ping().data;
    }
  });

  ApiRouter.register('system.health', {
    isPublic: true,
    handler: function () {
      return checkSystemHealth();
    }
  });

  ApiRouter.register('app.bootstrap', {
    isPublic: false,
    handler: function (payload, ctx) {
      var opts = payload || {};
      var isFresh = Boolean(opts.fresh);
      var knownVersion = Utils.cleanString(opts.knownVersion);
      if (!isFresh && knownVersion && typeof Database.getDataVersion === 'function') {
        var currentVersion = Database.getDataVersion();
        if (currentVersion && currentVersion === knownVersion) {
          return {
            unchanged: true,
            dataVersion: currentVersion,
            syncedAt: Utils.nowIso()
          };
        }
      }
      return buildAppBootstrap(ctx.user, {
        fresh: isFresh
      });
    }
  });

  var modules = [
    typeof Auth !== 'undefined' ? Auth : null,
    typeof UserService !== 'undefined' ? UserService : null,
    typeof AuditService !== 'undefined' ? AuditService : null,
    typeof DashboardService !== 'undefined' ? DashboardService : null,
    typeof ProgramService !== 'undefined' ? ProgramService : null,
    typeof ApprovalService !== 'undefined' ? ApprovalService : null,
    typeof BudgetService !== 'undefined' ? BudgetService : null,
    typeof BudgetRevisionService !== 'undefined' ? BudgetRevisionService : null,
    typeof FinanceService !== 'undefined' ? FinanceService : null,
    typeof MonitoringService !== 'undefined' ? MonitoringService : null,
    typeof EvaluationService !== 'undefined' ? EvaluationService : null,
    typeof ReportService !== 'undefined' ? ReportService : null
  ];

  for (var i = 0; i < modules.length; i++) {
    if (modules[i] && typeof modules[i].registerRoutes === 'function') {
      modules[i].registerRoutes(ApiRouter);
    }
  }
}

/**
 * Dispatcher API terpusat untuk seluruh panggilan dari frontend via google.script.run.
 * Validasi autentikasi & otorisasi dijalankan di sisi backend (BR-19).
 *
 * @param {string} action Nama aksi (misal: "auth.login", "programs.list")
 * @param {Object=} payload Data permintaan
 * @param {string=} token Token sesi pengguna
 * @returns {Object}
 */
function toGasSafeJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function apiDispatch(action, payload, token) {
  try {
    ensureRoutesRegistered();
    if (!action || typeof action !== 'string') {
      return Response.fail(Response.CODES.VALIDATION_ERROR, 'Action tidak valid.');
    }

    var route = ApiRouter.get(action);
    if (!route) {
      return Response.fail(Response.CODES.NOT_IMPLEMENTED, 'Endpoint "' + action + '" belum diimplementasikan.');
    }

    if (
      action !== 'system.ping' &&
      action !== 'system.health' &&
      typeof Environment !== 'undefined' &&
      Environment &&
      typeof Environment.requireConfigured === 'function'
    ) {
      Environment.requireConfigured();
    }

    var sessionUser = null;
    if (!route.isPublic) {
      sessionUser = Auth.verifySession(token);
      if (!sessionUser) {
        return Response.fail(Response.CODES.UNAUTHORIZED, 'Sesi tidak valid atau telah berakhir. Silakan login kembali.');
      }
    }

    var result = route.handler(payload || {}, {
      user: sessionUser,
      token: token || '',
      action: action
    });

    return toGasSafeJson(Response.ok(result));
  } catch (err) {
    var code = (err && err.code) || Response.CODES.INTERNAL_ERROR;
    var message = (err && err.message) || 'Terjadi kesalahan pada server.';
    var details = (err && err.details) || null;
    Logger.log('[apiDispatch ERROR] action=' + action + ' code=' + code + ' msg=' + message);
    return toGasSafeJson(Response.fail(code, message, details));
  }
}
