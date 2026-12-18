/**
 * Progshol - Utilitas Khusus Development (Testing, Pembersihan & Reseed Data Dummy)
 *
 * SELURUH fungsi di file ini dilindungi secara berlapis:
 * 1. Environment.requireDevelopment() — ditolak keras di Production.
 * 2. Environment.verifySpreadsheet() — memastikan Spreadsheet benar-benar bertanda `_env=development`.
 * 3. String konfirmasi eksplisit `{ confirm: 'RESET-DEV' }`.
 * 4. Tidak didaftarkan di ApiRouter (hanya bisa dijalankan langsung dari Apps Script Editor DEV).
 */
var DevTools = (function () {
  var CONFIRM_TOKEN = 'RESET-DEV';

  // Tabel transaksional yang aman dibersihkan saat reset data pengujian DEV.
  // Dievaluasi secara lazy (saat dipanggil) agar aman terhadap urutan load file alfabetis di GAS
  // (Database/DevTools.gs dimuat sebelum Database/Schema.gs).
  function getTransactionalTables() {
    return [
      Schema.SHEETS.PROGRAMS,
      Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS,
      Schema.SHEETS.PROGRAM_MEMBERS,
      Schema.SHEETS.PROGRAM_APPROVALS,
      Schema.SHEETS.PROGRAM_BUDGETS,
      Schema.SHEETS.BUDGET_REVISIONS,
      Schema.SHEETS.BUDGET_REVISION_APPROVALS,
      Schema.SHEETS.BUDGET_TRANSACTIONS,
      Schema.SHEETS.BUDGET_REVIEWS,
      Schema.SHEETS.PROGRAM_PROGRESS,
      Schema.SHEETS.PROGRAM_EVALUATIONS,
      Schema.SHEETS.PROGRAM_ATTACHMENTS,
      Schema.SHEETS.AUDIT_LOGS
    ];
  }

  function clearSheetDataRows(sheet) {
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 1 || lastCol === 0) return 0;

    var removedCount = lastRow - 1;
    var blankMatrix = [];
    for (var r = 0; r < removedCount; r++) {
      var row = [];
      for (var c = 0; c < lastCol; c++) row.push('');
      blankMatrix.push(row);
    }
    sheet.getRange(2, 1, removedCount, lastCol).setValues(blankMatrix);
    return removedCount;
  }

  function removeDemoUsers(ss) {
    var sheet = ss.getSheetByName(Schema.SHEETS.USERS);
    if (!sheet) return 0;
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 1 || lastCol === 0) return 0;

    var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = matrix[0].map(function (h) { return Utils.cleanString(h); });
    var idIdx = headers.indexOf('id');
    if (idIdx === -1) return 0;

    var keptRows = [];
    var removed = 0;
    for (var r = 1; r < matrix.length; r++) {
      var rowId = Utils.cleanString(matrix[r][idIdx]);
      if (!rowId) continue;
      if (rowId.indexOf('USR-DEMO-') === 0) {
        removed++;
      } else {
        keptRows.push(matrix[r]);
      }
    }

    if (removed > 0) {
      clearSheetDataRows(sheet);
      if (keptRows.length > 0) {
        sheet.getRange(2, 1, keptRows.length, lastCol).setValues(keptRows);
      }
    }
    return removed;
  }

  /**
   * Membersihkan seluruh data transaksional di Spreadsheet Development.
   * @param {Object} options { confirm: 'RESET-DEV', includeDemoUsers?: boolean }
   * @returns {Object}
   */
  function resetDevData(options) {
    Environment.requireDevelopment('Pembersihan data pengujian (resetProgsholDevData)');
    var opts = options || {};
    if (Utils.cleanString(opts.confirm) !== CONFIRM_TOKEN) {
      throw Response.createError(
        Response.CODES.VALIDATION_ERROR,
        'Konfirmasi wajib diisi. Panggil resetProgsholDevData({ confirm: "' + CONFIRM_TOKEN + '" }) untuk membersihkan data Development.'
      );
    }

    var ss = Database.getSpreadsheet();
    Environment.verifySpreadsheet(ss);

    var cleared = {};
    var tables = getTransactionalTables();
    Database.withLock(function () {
      for (var i = 0; i < tables.length; i++) {
        var name = tables[i];
        var sheet = ss.getSheetByName(name);
        cleared[name] = sheet ? clearSheetDataRows(sheet) : 0;
      }
      if (opts.includeDemoUsers === true || opts.includeUsers === true) {
        cleared.demo_users_removed = removeDemoUsers(ss);
      }
      try {
        if (typeof SpreadsheetApp !== 'undefined' && typeof SpreadsheetApp.flush === 'function') {
          SpreadsheetApp.flush();
        }
      } catch (e) {}
      Database.clearCache();
    });

    var summary = {
      environment: Environment.getName(),
      cleared: cleared,
      completedAt: Utils.nowIso()
    };
    Logger.log('[DevTools] Reset data DEV selesai: ' + JSON.stringify(summary));
    return summary;
  }

  /**
   * Membersihkan data transaksional DEV lalu mengisi ulang data demo segar.
   * @param {Object} options { confirm: 'RESET-DEV', demoPassword?: string, year?: number }
   * @returns {Object}
   */
  function reseedDevData(options) {
    Environment.requireDevelopment('Reseed data pengujian (reseedProgsholDevData)');
    var resetSummary = resetDevData(options);
    var demoSummary = Seed.runDemo(options);
    return {
      environment: Environment.getName(),
      reset: resetSummary,
      demo: demoSummary
    };
  }

  return {
    CONFIRM_TOKEN: CONFIRM_TOKEN,
    getTransactionalTables: getTransactionalTables,
    resetDevData: resetDevData,
    reseedDevData: reseedDevData
  };
})();

/**
 * Entry point Apps Script Editor (khusus Development): membersihkan data transaksional pengujian.
 * Contoh: resetProgsholDevData({ confirm: 'RESET-DEV' })
 */
function resetProgsholDevData(options) {
  return DevTools.resetDevData(options);
}

/**
 * Entry point Apps Script Editor (khusus Development): reset lalu seed ulang data demo.
 * Contoh: reseedProgsholDevData({ confirm: 'RESET-DEV' })
 */
function reseedProgsholDevData(options) {
  return DevTools.reseedDevData(options);
}
