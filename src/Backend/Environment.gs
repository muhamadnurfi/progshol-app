/**
 * Progshol - Manajemen & Guard Environment (Development vs Production)
 *
 * Memastikan setiap project Apps Script hanya terhubung ke Google Sheets & Google Drive
 * milik environment-nya sendiri secara fail-closed:
 * - Identitas environment disimpan di Script Properties (`PROGSHOL_ENV`) per project GAS.
 * - Setiap Spreadsheet database ditandai dengan sheet metadata tersembunyi `_env`.
 * - Setiap koneksi database memverifikasi `_env` == `PROGSHOL_ENV` sebelum baca/tulis.
 * - Fitur testing, data dummy, dan pembersihan data hanya diizinkan di `development`.
 */
var Environment = (function () {
  var NAMES = {
    DEVELOPMENT: 'development',
    PRODUCTION: 'production'
  };
  var META_SHEET_NAME = '_env';
  var CODE_NOT_CONFIGURED = 'ENV_NOT_CONFIGURED';
  var CODE_MISMATCH = 'ENV_MISMATCH';

  function normalizeEnvName(val) {
    var v = Utils.cleanString(val).toLowerCase();
    if (v === NAMES.DEVELOPMENT || v === NAMES.PRODUCTION) {
      return v;
    }
    return '';
  }

  /**
   * Membaca nama environment aktif dari Script Properties (tidak pernah mempercayai frontend).
   * @returns {'development'|'production'|''}
   */
  function getName() {
    return normalizeEnvName(Config.getProperty(Config.PROP_KEYS.ENV, ''));
  }

  function isDevelopment() {
    return getName() === NAMES.DEVELOPMENT;
  }

  function isProduction() {
    return getName() === NAMES.PRODUCTION;
  }

  /**
   * Memastikan project Apps Script sudah diinisialisasi environment-nya (fail-closed).
   * @returns {'development'|'production'}
   */
  function requireConfigured() {
    var env = getName();
    if (!env) {
      throw Response.createError(
        CODE_NOT_CONFIGURED,
        'Environment belum diinisialisasi pada project ini. Jalankan initProgsholEnvironment("development") atau initProgsholEnvironment("production") di Apps Script Editor.'
      );
    }
    return env;
  }

  /**
   * Memastikan aksi berbahaya / testing / data demo hanya boleh berjalan di Development.
   * @param {string=} featureLabel
   * @returns {'development'}
   */
  function requireDevelopment(featureLabel) {
    var env = requireConfigured();
    if (env !== NAMES.DEVELOPMENT) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        (featureLabel || 'Fitur pengujian ini') + ' hanya boleh dijalankan di environment Development (environment aktif: ' + env + ').'
      );
    }
    return env;
  }

  /**
   * Membaca stempel environment pada sheet metadata `_env` di sebuah Spreadsheet.
   * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
   * @returns {'development'|'production'|''}
   */
  function readSpreadsheetEnv(ss) {
    if (!ss || typeof ss.getSheetByName !== 'function') return '';
    var meta = ss.getSheetByName(META_SHEET_NAME);
    if (!meta) return '';
    var lastRow = meta.getLastRow();
    var lastCol = meta.getLastColumn();
    if (lastRow < 1 || lastCol < 2) return '';
    var row = meta.getRange(1, 1, 1, 2).getValues()[0];
    if (Utils.cleanString(row[0]).toLowerCase() === 'environment') {
      return normalizeEnvName(row[1]);
    }
    return '';
  }

  /**
   * Menulis atau memverifikasi stempel `_env` pada Spreadsheet saat setup.
   * Menolak keras jika Spreadsheet sudah ber-stempel environment lain.
   * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
   * @param {string} envName
   * @returns {'development'|'production'}
   */
  function stampSpreadsheet(ss, envName) {
    var targetEnv = normalizeEnvName(envName);
    if (!targetEnv) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Nama environment tidak valid. Gunakan "development" atau "production".'
      );
    }

    var existing = readSpreadsheetEnv(ss);
    if (existing && existing !== targetEnv) {
      throw Response.createError(
        CODE_MISMATCH,
        'Spreadsheet ini sudah ditandai untuk environment "' + existing + '" dan tidak boleh dihubungkan ke "' + targetEnv + '".'
      );
    }

    var meta = ss.getSheetByName(META_SHEET_NAME);
    if (!meta) {
      meta = ss.insertSheet(META_SHEET_NAME);
    }

    if (!existing) {
      meta.getRange(1, 1, 3, 2).setValues([
        ['environment', targetEnv],
        ['stamped_at', Utils.nowIso()],
        ['app', Config.APP_NAME]
      ]);
      if (typeof meta.hideSheet === 'function') {
        try { meta.hideSheet(); } catch (e) {}
      }
    }

    return targetEnv;
  }

  /**
   * Memverifikasi bahwa Spreadsheet yang dibuka benar-benar milik environment project ini.
   * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
   * @returns {'development'|'production'}
   */
  function verifySpreadsheet(ss) {
    var expected = requireConfigured();
    var stamped = readSpreadsheetEnv(ss);
    if (!stamped) {
      throw Response.createError(
        CODE_MISMATCH,
        'Spreadsheet belum memiliki penanda environment ("_env"). Jalankan setupProgsholDatabase() pada project yang sesuai terlebih dahulu.'
      );
    }
    if (stamped !== expected) {
      throw Response.createError(
        CODE_MISMATCH,
        'Akses ditolak: project ini berjalan di environment "' + expected + '", sedangkan Spreadsheet tujuan ditandai untuk "' + stamped + '".'
      );
    }
    return stamped;
  }

  /**
   * Menginisialisasi PROGSHOL_ENV pada project Apps Script ini (dijalankan sekali saat setup awal).
   * Mengubah environment yang sudah diset memerlukan `{ force: true, confirm: 'SWITCH-TO-DEVELOPMENT' | 'SWITCH-TO-PRODUCTION' }`.
   *
   * @param {string} envName 'development' | 'production'
   * @param {Object=} options { force?: boolean, confirm?: string }
   * @returns {Object}
   */
  function init(envName, options) {
    var opts = options || {};
    var target = normalizeEnvName(envName);
    if (!target) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Parameter envName harus "development" atau "production".'
      );
    }

    var current = getName();
    if (current && current !== target) {
      var requiredConfirm = 'SWITCH-TO-' + target.toUpperCase();
      if (!(opts.force === true && Utils.cleanString(opts.confirm) === requiredConfirm)) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'Project ini sudah diinisialisasi sebagai "' + current + '". Untuk mengganti ke "' + target + '", panggil initProgsholEnvironment("' + target + '", { force: true, confirm: "' + requiredConfirm + '" }).'
        );
      }
    }

    Config.setProperty(Config.PROP_KEYS.ENV, target);
    if (typeof Database !== 'undefined' && Database && typeof Database.resetConnection === 'function') {
      Database.resetConnection();
    }

    var info = {
      environment: target,
      previous: current || null,
      spreadsheetName: Config.getSpreadsheetName(),
      driveFolderName: Config.getDriveRootFolderName(),
      updatedAt: Utils.nowIso()
    };
    Logger.log('[Environment] Diinisialisasi: ' + JSON.stringify(info));
    return info;
  }

  /**
   * Informasi publik aman untuk dikirim ke frontend (tanpa ID rahasia).
   */
  function getPublicInfo() {
    var env = getName();
    return {
      name: env || 'unconfigured',
      configured: Boolean(env),
      isDevelopment: env === NAMES.DEVELOPMENT,
      isProduction: env === NAMES.PRODUCTION,
      label: env === NAMES.DEVELOPMENT ? 'DEVELOPMENT' : ''
    };
  }

  return {
    NAMES: NAMES,
    META_SHEET_NAME: META_SHEET_NAME,
    CODE_NOT_CONFIGURED: CODE_NOT_CONFIGURED,
    CODE_MISMATCH: CODE_MISMATCH,
    getName: getName,
    isDevelopment: isDevelopment,
    isProduction: isProduction,
    requireConfigured: requireConfigured,
    requireDevelopment: requireDevelopment,
    readSpreadsheetEnv: readSpreadsheetEnv,
    stampSpreadsheet: stampSpreadsheet,
    verifySpreadsheet: verifySpreadsheet,
    init: init,
    getPublicInfo: getPublicInfo
  };
})();

/**
 * Entry point Apps Script Editor: inisialisasi environment project ini (sekali saja).
 * Contoh:
 *   initProgsholEnvironment('development')
 *   initProgsholEnvironment('production')
 */
function initProgsholEnvironment(envName, options) {
  return Environment.init(envName, options);
}

/**
 * Shortcut Apps Script Editor (tanpa parameter) untuk inisialisasi Development.
 */
function initProgsholDevEnvironment() {
  return Environment.init(Environment.NAMES.DEVELOPMENT);
}

/**
 * Shortcut Apps Script Editor (tanpa parameter) untuk inisialisasi Production.
 */
function initProgsholProdEnvironment() {
  return Environment.init(Environment.NAMES.PRODUCTION);
}

/**
 * Entry point Apps Script Editor: memeriksa status environment & binding resource project ini.
 */
function showProgsholEnvironment() {
  var summary = {
    environment: Environment.getName() || '(belum dikonfigurasi)',
    spreadsheetId: Config.getSpreadsheetId() || '(belum dikonfigurasi)',
    spreadsheetName: Config.getSpreadsheetName(),
    driveFolderId: Config.getDriveRootFolderId() || '(belum dikonfigurasi)',
    driveFolderName: Config.getDriveRootFolderName()
  };
  Logger.log('[Environment] Status: ' + JSON.stringify(summary));
  return summary;
}
