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
  var template = HtmlService.createTemplateFromFile('Frontend/Index');
  template.appName = Config.APP_NAME;
  template.appVersion = Config.APP_VERSION;
  template.stage = Config.CURRENT_STAGE;

  return template
    .evaluate()
    .setTitle(Config.APP_NAME + ' — Sistem Manajemen Program Amal Solih Tahunan')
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
  var spreadsheetId = Config.getSpreadsheetId();
  var driveFolderId = Config.getDriveRootFolderId();
  var dbConnected = false;
  var existingSheets = 0;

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
    }
  }

  return {
    app: Config.APP_NAME,
    version: Config.APP_VERSION,
    stage: Config.CURRENT_STAGE,
    serverTime: Utils.nowIso(),
    databaseConfigured: Boolean(spreadsheetId),
    databaseReady: dbConnected,
    verifiedSheets: existingSheets,
    expectedSheets: Schema.getAllTableNames().length,
    driveConfigured: Boolean(driveFolderId)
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

    return Response.ok(result);
  } catch (err) {
    var code = (err && err.code) || Response.CODES.INTERNAL_ERROR;
    var message = (err && err.message) || 'Terjadi kesalahan pada server.';
    var details = (err && err.details) || null;
    Logger.log('[apiDispatch ERROR] action=' + action + ' code=' + code + ' msg=' + message);
    return Response.fail(code, message, details);
  }
}
