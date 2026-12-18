/**
 * Progshol - Auto-Setup Google Sheets Database & Google Drive Storage (Stage 2)
 *
 * Idempoten: aman dijalankan berulang kali tanpa menghapus data yang sudah ada.
 * - Membentuk atau membuka Google Spreadsheet "Progshol_Database"
 * - Membentuk 19 sheet sesuai Schema.gs beserta header terformat & freeze row 1
 * - Melakukan migrasi aman (menambah kolom baru di sebelah kanan jika ada)
 * - Membentuk folder Google Drive "Progshol_Storage" beserta 5 subfolder
 * - Menyimpan konfigurasi & AUTH_PEPPER ke ScriptProperties
 */
var Setup = (function () {
  var HEADER_BG = '#123B36';
  var HEADER_FG = '#E4EEEA';

  function getOrCreateSpreadsheet(existingSpreadsheetId, envName, allowCreate) {
    var targetId = Utils.cleanString(existingSpreadsheetId) || Config.getSpreadsheetId();
    var ss;
    var created = false;

    if (targetId) {
      ss = SpreadsheetApp.openById(targetId);
    } else {
      if (envName === 'production' && !allowCreate) {
        throw Response.createError(
          Response.CODES.FORBIDDEN,
          'PROGSHOL_SPREADSHEET_ID kosong pada environment Production. Untuk membuat Spreadsheet Production baru pertama kali secara eksplisit, jalankan setupProgsholDatabase({ allowCreate: true }).'
        );
      }
      var ssName = typeof Config.getSpreadsheetName === 'function' ? Config.getSpreadsheetName() : Config.SPREADSHEET_NAME;
      ss = SpreadsheetApp.create(ssName);
      created = true;
    }

    if (envName && typeof Environment !== 'undefined' && Environment && typeof Environment.stampSpreadsheet === 'function') {
      Environment.stampSpreadsheet(ss, envName);
    }

    Config.setProperty(Config.PROP_KEYS.SPREADSHEET_ID, ss.getId());
    return { spreadsheet: ss, created: created };
  }

  function styleHeaderRow(sheet, columnCount) {
    var range = sheet.getRange(1, 1, 1, columnCount);
    range.setFontWeight('bold');
    range.setBackground(HEADER_BG);
    range.setFontColor(HEADER_FG);
    if (typeof sheet.setFrozenRows === 'function') {
      sheet.setFrozenRows(1);
    }
  }

  function ensureSheets(spreadsheet) {
    var tableNames = Schema.getAllTableNames();
    var createdSheets = [];
    var verifiedSheets = [];
    var migratedSheets = [];

    for (var i = 0; i < tableNames.length; i++) {
      var name = tableNames[i];
      var expectedCols = Schema.getColumns(name);
      var sheet = spreadsheet.getSheetByName(name);

      if (!sheet) {
        sheet = spreadsheet.insertSheet(name);
        sheet.getRange(1, 1, 1, expectedCols.length).setValues([expectedCols]);
        styleHeaderRow(sheet, expectedCols.length);
        createdSheets.push(name);
      } else {
        var lastRow = sheet.getLastRow();
        var lastCol = sheet.getLastColumn();

        if (lastRow === 0 || lastCol === 0) {
          sheet.getRange(1, 1, 1, expectedCols.length).setValues([expectedCols]);
          styleHeaderRow(sheet, expectedCols.length);
          migratedSheets.push({ sheet: name, addedColumns: expectedCols.slice() });
        } else {
          var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
            return Utils.cleanString(h);
          });
          var missingCols = [];
          for (var c = 0; c < expectedCols.length; c++) {
            if (currentHeaders.indexOf(expectedCols[c]) === -1) {
              missingCols.push(expectedCols[c]);
            }
          }
          if (missingCols.length > 0) {
            sheet.getRange(1, lastCol + 1, 1, missingCols.length).setValues([missingCols]);
            styleHeaderRow(sheet, lastCol + missingCols.length);
            migratedSheets.push({ sheet: name, addedColumns: missingCols });
          } else {
            verifiedSheets.push(name);
          }
        }
      }
    }

    // Hapus default Sheet1 jika masih kosong dan bukan bagian dari 19 entitas
    var defaultSheet = spreadsheet.getSheetByName('Sheet1');
    if (defaultSheet && tableNames.indexOf('Sheet1') === -1 && defaultSheet.getLastRow() === 0) {
      if (spreadsheet.getSheets().length > 1) {
        spreadsheet.deleteSheet(defaultSheet);
      }
    }

    return {
      totalEntities: tableNames.length,
      createdSheets: createdSheets,
      verifiedSheets: verifiedSheets,
      migratedSheets: migratedSheets
    };
  }

  function getOrCreateSubfolder(parentFolder, name) {
    var iter = parentFolder.getFoldersByName(name);
    if (iter.hasNext()) {
      return { folder: iter.next(), created: false };
    }
    return { folder: parentFolder.createFolder(name), created: true };
  }

  function ensureDriveStorage(existingFolderId) {
    var targetId = Utils.cleanString(existingFolderId) || Config.getDriveRootFolderId();
    var rootFolder;
    var rootCreated = false;

    if (targetId) {
      rootFolder = DriveApp.getFolderById(targetId);
    } else {
      var folderName = typeof Config.getDriveRootFolderName === 'function' ? Config.getDriveRootFolderName() : Config.DRIVE_ROOT_FOLDER_NAME;
      rootFolder = DriveApp.createFolder(folderName);
      rootCreated = true;
    }

    Config.setProperty(Config.PROP_KEYS.DRIVE_ROOT_FOLDER_ID, rootFolder.getId());

    var subfolders = {};
    for (var i = 0; i < Config.DRIVE_SUBFOLDERS.length; i++) {
      var subName = Config.DRIVE_SUBFOLDERS[i];
      var res = getOrCreateSubfolder(rootFolder, subName);
      subfolders[subName] = {
        id: res.folder.getId(),
        created: res.created
      };
    }

    return {
      rootFolderId: rootFolder.getId(),
      rootFolderUrl: typeof rootFolder.getUrl === 'function' ? rootFolder.getUrl() : '',
      created: rootCreated,
      subfolders: subfolders
    };
  }

  /**
   * Menjalankan setup database Google Sheets dan folder Google Drive secara menyeluruh.
   * Additive-only: hanya membuat sheet/kolom yang belum ada, tidak pernah menghapus/menimpa data.
   * @param {Object=} options { spreadsheetId?: string, driveFolderId?: string, skipDrive?: boolean, allowCreate?: boolean }
   * @returns {Object}
   */
  function run(options) {
    var opts = options || {};
    var envName = '';
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.requireConfigured === 'function') {
      envName = Environment.requireConfigured();
    }
    Config.ensureAuthPepper();

    var ssRes = getOrCreateSpreadsheet(opts.spreadsheetId, envName, Boolean(opts.allowCreate));
    var sheetSummary = ensureSheets(ssRes.spreadsheet);
    var driveSummary = opts.skipDrive ? null : ensureDriveStorage(opts.driveFolderId);

    if (typeof Database !== 'undefined' && Database && typeof Database.resetConnection === 'function') {
      Database.resetConnection();
    }

    var summary = {
      app: Config.APP_NAME,
      environment: envName || 'unconfigured',
      stage: Config.CURRENT_STAGE,
      spreadsheetId: ssRes.spreadsheet.getId(),
      spreadsheetUrl: typeof ssRes.spreadsheet.getUrl === 'function' ? ssRes.spreadsheet.getUrl() : '',
      spreadsheetCreated: ssRes.created,
      sheets: sheetSummary,
      drive: driveSummary,
      completedAt: Utils.nowIso()
    };

    Logger.log('[Setup] Selesai: ' + JSON.stringify(summary));
    return summary;
  }

  return {
    run: run,
    ensureSheets: ensureSheets,
    ensureDriveStorage: ensureDriveStorage
  };
})();

/**
 * Entry point top-level agar mudah dijalankan langsung dari Apps Script Editor.
 * @param {Object=} options
 * @returns {Object}
 */
function setupProgsholDatabase(options) {
  return Setup.run(options);
}

/**
 * Shortcut Apps Script Editor (tanpa parameter) untuk inisialisasi PERTAMA KALI database Production.
 * Hanya berjalan jika environment sudah di-set "production". Jika Spreadsheet Production sudah ada,
 * tidak akan membuat ulang maupun menghapus data (tetap additive-only).
 */
function setupProgsholProdInitialDatabase() {
  if (typeof Environment !== 'undefined' && Environment && !Environment.isProduction()) {
    throw Response.createError(
      Response.CODES.FORBIDDEN,
      'setupProgsholProdInitialDatabase() hanya boleh dijalankan pada project Production (jalankan initProgsholProdEnvironment terlebih dahulu).'
    );
  }
  return Setup.run({ allowCreate: true });
}

/**
 * Alias kompatibilitas dengan nama awal.
 * @param {Object=} options
 * @returns {Object}
 */
function setupWorkPlanDatabase(options) {
  return Setup.run(options);
}
