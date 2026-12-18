/**
 * WorkPlan - Google Apps Script Entry Points
 *
 * File ini menyediakan entry point Web App (doGet), template include helper,
 * health-check (ping), dan dispatcher terpusat untuk panggilan google.script.run.
 */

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
 * Health check sederhana untuk memastikan konektivitas frontend -> Apps Script backend.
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
 * Dispatcher API terpusat untuk seluruh panggilan dari frontend via google.script.run.
 * Validasi autentikasi dan otorisasi dilakukan di sisi backend (BR-19).
 *
 * @param {string} action Nama aksi (misal: "auth.login", "programs.list")
 * @param {Object=} payload Data permintaan
 * @param {string=} token Token sesi pengguna
 * @returns {Object}
 */
function apiDispatch(action, payload, token) {
  try {
    if (!action || typeof action !== 'string') {
      return Response.fail('VALIDATION_ERROR', 'Action tidak valid.');
    }

    // Route publik & terproteksi akan didaftarkan bertahap pada Stage 3 - Stage 13.
    switch (action) {
      case 'system.ping':
        return ping();
      default:
        return Response.fail('NOT_IMPLEMENTED', 'Endpoint "' + action + '" belum diimplementasikan.');
    }
  } catch (err) {
    Logger.log('[apiDispatch ERROR] action=' + action + ' err=' + (err && err.stack ? err.stack : err));
    return Response.fail('INTERNAL_ERROR', err && err.message ? err.message : 'Terjadi kesalahan pada server.');
  }
}
