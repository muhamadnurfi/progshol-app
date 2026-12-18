/**
 * WorkPlan - Konfigurasi Aplikasi & Konstanta Global
 */
var Config = (function () {
  var APP_NAME = 'WorkPlan';
  var APP_VERSION = '0.1.0';
  var CURRENT_STAGE = 'Stage 1 — Project Setup';
  var TIMEZONE = 'Asia/Jakarta';

  var PROP_KEYS = {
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

  function getProperty(key, fallback) {
    var val = PropertiesService.getScriptProperties().getProperty(key);
    return val !== null && val !== '' ? val : fallback;
  }

  function setProperty(key, value) {
    PropertiesService.getScriptProperties().setProperty(key, String(value));
  }

  function getSpreadsheetId() {
    return getProperty(PROP_KEYS.SPREADSHEET_ID, '');
  }

  function getDriveRootFolderId() {
    return getProperty(PROP_KEYS.DRIVE_ROOT_FOLDER_ID, '');
  }

  function getSessionTtlSeconds() {
    var raw = Number(getProperty(PROP_KEYS.SESSION_TTL_SECONDS, DEFAULT_SESSION_TTL_SECONDS));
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
    PROP_KEYS: PROP_KEYS,
    ROLES: ROLES,
    DIVISIONS: DIVISIONS,
    PROGRAM_STATUS: PROGRAM_STATUS,
    EVALUATION_STATUS: EVALUATION_STATUS,
    REVISION_STATUS: REVISION_STATUS,
    getProperty: getProperty,
    setProperty: setProperty,
    getSpreadsheetId: getSpreadsheetId,
    getDriveRootFolderId: getDriveRootFolderId,
    getSessionTtlSeconds: getSessionTtlSeconds
  };
})();
