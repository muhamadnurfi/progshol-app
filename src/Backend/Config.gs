/**
 * Progshol - Konfigurasi Aplikasi & Konstanta Global
 */
var Config = (function () {
  var APP_NAME = 'Progshol';
  var APP_VERSION = '1.0.0';
  var CURRENT_STAGE = 'Stage 15 — Production Ready';
  var TIMEZONE = 'Asia/Jakarta';

  var SPREADSHEET_NAME = 'Progshol_Database';
  var DRIVE_ROOT_FOLDER_NAME = 'Progshol_Storage';
  var DRIVE_SUBFOLDERS = ['Programs', 'Transactions', 'Progress', 'Evaluations', 'Exports'];

  var PROP_KEYS = {
    ENV: 'PROGSHOL_ENV',
    SPREADSHEET_ID: 'PROGSHOL_SPREADSHEET_ID',
    DRIVE_ROOT_FOLDER_ID: 'PROGSHOL_DRIVE_ROOT_FOLDER_ID',
    AUTH_PEPPER: 'PROGSHOL_AUTH_PEPPER',
    SESSION_TTL_SECONDS: 'PROGSHOL_SESSION_TTL_SECONDS',
    ADMIN_EMAIL: 'PROGSHOL_ADMIN_EMAIL'
  };

  var LEGACY_PROP_KEYS = {
    SPREADSHEET_ID: 'WORKPLAN_SPREADSHEET_ID',
    DRIVE_ROOT_FOLDER_ID: 'WORKPLAN_DRIVE_ROOT_FOLDER_ID',
    AUTH_PEPPER: 'WORKPLAN_AUTH_PEPPER',
    SESSION_TTL_SECONDS: 'WORKPLAN_SESSION_TTL_SECONDS'
  };

  var DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 6; // 6 jam (batas maksimum CacheService GAS)

  var ROLES = {
    ADMIN: 'ADMIN',
    KEIMAMAN: 'KEIMAMAN',
    KEUANGAN: 'KEUANGAN',
    USER_DIVISI: 'USER_DIVISI'
  };

  var ROLE_IDS = {
    ADMIN: 'ROLE-ADMIN',
    KEIMAMAN: 'ROLE-KEIMAMAN',
    KEUANGAN: 'ROLE-KEUANGAN',
    USER_DIVISI: 'ROLE-USER-DIVISI'
  };

  var DIVISIONS = {
    KEIMAMAN: 'DIV-KEIMAMAN',
    KEUANGAN: 'DIV-KEUANGAN',
    PENEROBOS: 'DIV-PENEROBOS',
    MUDA_MUDI: 'DIV-MUDA-MUDI',
    PPG: 'DIV-PPG'
  };

  var PROGRAM_STATUS = {
    DRAFT: 'Draft',
    DIAJUKAN: 'Diajukan',
    REVISI: 'Revisi',
    DITOLAK: 'Ditolak',
    DISETUJUI: 'Disetujui',
    BERLANGSUNG: 'Berlangsung',
    SELESAI: 'Selesai'
  };

  var EVALUATION_STATUS = {
    BELUM: 'Belum Dievaluasi',
    DALAM_PROSES: 'Dalam Proses',
    SELESAI: 'Selesai Dievaluasi'
  };

  var REVISION_STATUS = {
    MENUNGGU: 'Menunggu Persetujuan',
    DISETUJUI: 'Disetujui',
    DITOLAK: 'Ditolak'
  };

  var REVIEW_STATUS = {
    SUDAH_DIPERIKSA: 'Sudah Diperiksa',
    PERLU_KLARIFIKASI: 'Perlu Klarifikasi'
  };

  function getProperty(key, fallback) {
    var val = PropertiesService.getScriptProperties().getProperty(key);
    return val !== null && val !== '' ? val : fallback;
  }

  function getPropertyWithLegacy(key, legacyKey, fallback) {
    var primary = getProperty(key, null);
    if (primary !== null) return primary;
    if (legacyKey) {
      var legacy = getProperty(legacyKey, null);
      if (legacy !== null) return legacy;
    }
    return fallback;
  }

  function setProperty(key, value) {
    PropertiesService.getScriptProperties().setProperty(key, String(value));
  }

  function getEnvironmentName() {
    var v = String(getProperty(PROP_KEYS.ENV, '') || '').trim().toLowerCase();
    return (v === 'development' || v === 'production') ? v : '';
  }

  function getSpreadsheetName() {
    return getEnvironmentName() === 'development' ? SPREADSHEET_NAME + '_DEV' : SPREADSHEET_NAME;
  }

  function getDriveRootFolderName() {
    return getEnvironmentName() === 'development' ? DRIVE_ROOT_FOLDER_NAME + '_DEV' : DRIVE_ROOT_FOLDER_NAME;
  }

  function getSpreadsheetId() {
    return getPropertyWithLegacy(PROP_KEYS.SPREADSHEET_ID, LEGACY_PROP_KEYS.SPREADSHEET_ID, '');
  }

  function getDriveRootFolderId() {
    return getPropertyWithLegacy(PROP_KEYS.DRIVE_ROOT_FOLDER_ID, LEGACY_PROP_KEYS.DRIVE_ROOT_FOLDER_ID, '');
  }

  function getAuthPepper() {
    return getPropertyWithLegacy(PROP_KEYS.AUTH_PEPPER, LEGACY_PROP_KEYS.AUTH_PEPPER, '');
  }

  function ensureAuthPepper() {
    var existing = getAuthPepper();
    if (existing) return existing;
    var generated = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    setProperty(PROP_KEYS.AUTH_PEPPER, generated);
    return generated;
  }

  function getSessionTtlSeconds() {
    var raw = Number(
      getPropertyWithLegacy(
        PROP_KEYS.SESSION_TTL_SECONDS,
        LEGACY_PROP_KEYS.SESSION_TTL_SECONDS,
        DEFAULT_SESSION_TTL_SECONDS
      )
    );
    if (isNaN(raw) || raw <= 0) {
      return DEFAULT_SESSION_TTL_SECONDS;
    }
    return Math.min(raw, 21600);
  }

  return {
    APP_NAME: APP_NAME,
    APP_VERSION: APP_VERSION,
    CURRENT_STAGE: CURRENT_STAGE,
    TIMEZONE: TIMEZONE,
    SPREADSHEET_NAME: SPREADSHEET_NAME,
    DRIVE_ROOT_FOLDER_NAME: DRIVE_ROOT_FOLDER_NAME,
    DRIVE_SUBFOLDERS: DRIVE_SUBFOLDERS,
    PROP_KEYS: PROP_KEYS,
    ROLES: ROLES,
    ROLE_IDS: ROLE_IDS,
    DIVISIONS: DIVISIONS,
    PROGRAM_STATUS: PROGRAM_STATUS,
    EVALUATION_STATUS: EVALUATION_STATUS,
    REVISION_STATUS: REVISION_STATUS,
    REVIEW_STATUS: REVIEW_STATUS,
    getProperty: getProperty,
    setProperty: setProperty,
    getEnvironmentName: getEnvironmentName,
    getSpreadsheetName: getSpreadsheetName,
    getDriveRootFolderName: getDriveRootFolderName,
    getSpreadsheetId: getSpreadsheetId,
    getDriveRootFolderId: getDriveRootFolderId,
    getAuthPepper: getAuthPepper,
    ensureAuthPepper: ensureAuthPepper,
    getSessionTtlSeconds: getSessionTtlSeconds
  };
})();
