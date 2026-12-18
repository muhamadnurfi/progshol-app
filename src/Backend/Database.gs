/**
 * Progshol - Google Sheets Data Access Layer (Stage 3)
 *
 * Prinsip arsitektur (PRD 9.2, 9.5 & 10):
 * - Operasi batch (getValues / setValues) untuk meminimalkan panggilan Google Sheets API.
 * - Identitas data menggunakan Primary Key `id`, bukan nomor baris spreadsheet.
 * - Proteksi konkurensi operasi tulis menggunakan LockService (re-entrant).
 * - Caching dua lapis: in-memory per eksekusi + CacheService (aman terhadap batas 100 KB GAS).
 * - Proteksi tabel append-only (audit_logs, program_approvals, dst.) agar data historis tidak diubah/dihapus.
 */
var Database = (function () {
  var DEFAULT_LOCK_TIMEOUT_MS = 15000;
  var MAX_CACHE_BYTES = 90000; // Batas aman di bawah limit 100 KB per key CacheService GAS
  var CACHE_PREFIX = 'PROGSHOL_TBL_V1_';

  var MASTER_TABLES = {
    roles: 300,
    permissions: 300,
    role_permissions: 300,
    divisions: 180,
    work_years: 120
  };
  var DEFAULT_CACHE_TTL_SECONDS = 30;

  var ssHandle = null;
  var memoCache = {};
  var lockDepth = 0;

  function getSpreadsheet() {
    if (ssHandle) return ssHandle;
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.requireConfigured === 'function') {
      Environment.requireConfigured();
    }
    var id = Config.getSpreadsheetId();
    if (!id) {
      throw Response.createError(
        Response.CODES.INTERNAL_ERROR,
        'Database belum dikonfigurasi (SPREADSHEET_ID kosong). Jalankan setupProgsholDatabase() terlebih dahulu.'
      );
    }
    var ss = SpreadsheetApp.openById(id);
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.verifySpreadsheet === 'function') {
      Environment.verifySpreadsheet(ss);
    }
    ssHandle = ss;
    return ssHandle;
  }

  function getSheet(sheetName) {
    Schema.getTable(sheetName); // Validasi nama sheet terdaftar di Schema
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      throw Response.createError(
        Response.CODES.INTERNAL_ERROR,
        'Sheet "' + sheetName + '" tidak ditemukan. Jalankan setupProgsholDatabase() terlebih dahulu.'
      );
    }
    return sheet;
  }

  function getCacheKey(sheetName) {
    return CACHE_PREFIX + sheetName;
  }

  function getScriptCacheSafe() {
    try {
      if (typeof CacheService !== 'undefined' && CacheService && typeof CacheService.getScriptCache === 'function') {
        return CacheService.getScriptCache();
      }
    } catch (e) {}
    return null;
  }

  function getCacheTtl(sheetName) {
    return MASTER_TABLES[sheetName] || DEFAULT_CACHE_TTL_SECONDS;
  }

  function cloneRows(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      out.push(Object.assign({}, rows[i]));
    }
    return out;
  }

  function invalidateCache(sheetName) {
    var cache = getScriptCacheSafe();
    if (sheetName) {
      delete memoCache[sheetName];
      if (cache) {
        try { cache.remove(getCacheKey(sheetName)); } catch (e) {}
      }
      return;
    }

    memoCache = {};
    if (cache) {
      var names = Schema.getAllTableNames();
      var keys = names.map(getCacheKey);
      try {
        if (typeof cache.removeAll === 'function') {
          cache.removeAll(keys);
        } else {
          for (var i = 0; i < keys.length; i++) cache.remove(keys[i]);
        }
      } catch (e) {}
    }
  }

  function flushSpreadsheetSafe() {
    try {
      if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp && typeof SpreadsheetApp.flush === 'function') {
        SpreadsheetApp.flush();
      }
    } catch (e) {}
  }

  /**
   * Menghapus baris dengan aman pada Google Sheets yang memiliki frozen header row (baris 1).
   * Google Sheets menolak deleteRow() jika akan menghapus seluruh baris non-frozen;
   * pada kondisi tersebut isi baris dikosongkan agar tidak melempar Exception.
   */
  function safeDeleteSheetRow(sheet, rowNumber, colCount) {
    function clearRowValues() {
      var emptyRow = [];
      for (var i = 0; i < colCount; i++) emptyRow.push('');
      sheet.getRange(rowNumber, 1, 1, colCount).setValues([emptyRow]);
    }

    var canCheckFrozen =
      typeof sheet.getMaxRows === 'function' && typeof sheet.getFrozenRows === 'function';
    if (canCheckFrozen) {
      var maxRows = sheet.getMaxRows();
      var frozenRows = sheet.getFrozenRows();
      if (maxRows - 1 <= frozenRows) {
        clearRowValues();
        return;
      }
    }

    try {
      sheet.deleteRow(rowNumber);
    } catch (err) {
      if (/frozen/i.test(String((err && err.message) || err))) {
        clearRowValues();
        return;
      }
      throw err;
    }
  }

  function invalidateTransactionalCache() {
    var names = Schema.getAllTableNames();
    for (var i = 0; i < names.length; i++) {
      if (!MASTER_TABLES[names[i]]) {
        invalidateCache(names[i]);
      }
    }
  }

  /**
   * Menjalankan callback dengan LockService (re-entrant agar transaksi bertingkat tidak deadlock).
   * @param {Function} fn
   * @param {number=} timeoutMs
   * @returns {*}
   */
  function withLock(fn, timeoutMs) {
    if (lockDepth > 0) {
      return fn();
    }

    var lock = null;
    if (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function') {
      lock = LockService.getScriptLock();
      var acquired = lock.tryLock(timeoutMs || DEFAULT_LOCK_TIMEOUT_MS);
      if (!acquired) {
        throw Response.createError(
          Response.CODES.LOCK_TIMEOUT,
          'Sistem sedang sibuk memproses penyimpanan data lain. Silakan coba beberapa detik lagi.'
        );
      }
    }

    lockDepth++;
    try {
      return fn();
    } finally {
      lockDepth--;
      if (lock) {
        try { lock.releaseLock(); } catch (e) {}
      }
    }
  }

  /**
   * Membaca header & seluruh baris sheet secara batch langsung dari Google Sheets.
   * @param {string} sheetName
   * @returns {{ sheet: Object, headers: string[], rows: Object[] }}
   */
  function readSheetRaw(sheetName) {
    var sheet = getSheet(sheetName);
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    var schemaCols = Schema.getColumns(sheetName);

    if (lastRow <= 1 || lastCol === 0) {
      return { sheet: sheet, headers: schemaCols, rows: [] };
    }

    var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = matrix[0].map(function (h) { return Utils.cleanString(h); });
    var rows = [];

    for (var r = 1; r < matrix.length; r++) {
      var rowArr = matrix[r];
      // Lewati baris kosong total
      var hasValue = false;
      for (var c = 0; c < rowArr.length; c++) {
        if (rowArr[c] !== '' && rowArr[c] !== null && rowArr[c] !== undefined) {
          hasValue = true;
          break;
        }
      }
      if (!hasValue) continue;
      rows.push(Schema.fromRowArray(sheetName, rowArr, headers));
    }

    return { sheet: sheet, headers: headers, rows: rows };
  }

  /**
   * Mengambil seluruh record dari sebuah tabel (dengan dukungan cache 2 lapis).
   * @param {string} sheetName
   * @param {Object=} options { bypassCache?: boolean }
   * @returns {Object[]}
   */
  function getAll(sheetName, options) {
    var bypass = options && options.bypassCache;
    if (!bypass && memoCache[sheetName]) {
      return cloneRows(memoCache[sheetName]);
    }

    var cache = getScriptCacheSafe();
    if (!bypass && cache) {
      try {
        var cachedStr = cache.get(getCacheKey(sheetName));
        if (cachedStr) {
          var parsed = JSON.parse(cachedStr);
          memoCache[sheetName] = parsed;
          return cloneRows(parsed);
        }
      } catch (e) {}
    }

    var raw = readSheetRaw(sheetName);
    memoCache[sheetName] = raw.rows;

    if (cache) {
      try {
        var serialized = JSON.stringify(raw.rows);
        if (serialized.length <= MAX_CACHE_BYTES) {
          cache.put(getCacheKey(sheetName), serialized, getCacheTtl(sheetName));
        }
      } catch (e) {}
    }

    return cloneRows(raw.rows);
  }

  function matchesFilter(row, predicateOrFilter) {
    if (typeof predicateOrFilter === 'function') {
      return Boolean(predicateOrFilter(row));
    }
    if (!predicateOrFilter || typeof predicateOrFilter !== 'object') {
      return true;
    }
    var keys = Object.keys(predicateOrFilter);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (row[k] !== predicateOrFilter[k]) {
        return false;
      }
    }
    return true;
  }

  function findWhere(sheetName, predicateOrFilter, options) {
    var rows = getAll(sheetName, options);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (matchesFilter(rows[i], predicateOrFilter)) {
        out.push(rows[i]);
      }
    }
    return out;
  }

  function findOneWhere(sheetName, predicateOrFilter, options) {
    var rows = getAll(sheetName, options);
    for (var i = 0; i < rows.length; i++) {
      if (matchesFilter(rows[i], predicateOrFilter)) {
        return rows[i];
      }
    }
    return null;
  }

  function findById(sheetName, id, options) {
    var targetId = Utils.cleanString(id);
    if (!targetId) return null;
    var table = Schema.getTable(sheetName);
    var pk = table.primaryKey;
    return findOneWhere(sheetName, function (row) {
      return Utils.cleanString(row[pk]) === targetId;
    }, options);
  }

  function prepareRecordForInsert(sheetName, record, now) {
    var table = Schema.getTable(sheetName);
    var cols = table.columns;
    var prepared = {};

    for (var i = 0; i < cols.length; i++) {
      var col = cols[i];
      if (record[col] !== undefined && record[col] !== null) {
        prepared[col] = record[col];
      } else {
        prepared[col] = '';
      }
    }

    if (!Utils.cleanString(prepared[table.primaryKey])) {
      prepared[table.primaryKey] = Utils.generateId(table.idPrefix);
    }

    if (cols.indexOf('created_at') !== -1 && !Utils.cleanString(prepared.created_at)) {
      prepared.created_at = now;
    }
    if (cols.indexOf('updated_at') !== -1 && !Utils.cleanString(prepared.updated_at)) {
      prepared.updated_at = now;
    }

    validateRequired(table, prepared);
    return prepared;
  }

  function validateRequired(table, record) {
    var req = table.required || [];
    for (var i = 0; i < req.length; i++) {
      var col = req[i];
      var val = record[col];
      if (val === '' || val === null || val === undefined) {
        throw Response.createError(
          Response.CODES.VALIDATION_ERROR,
          'Kolom wajib "' + col + '" pada tabel "' + table.name + '" tidak boleh kosong.'
        );
      }
    }
  }

  function validateUniqueAgainstRows(table, candidate, existingRows, excludeId) {
    var uniqueCols = table.unique || [];
    var pk = table.primaryKey;

    for (var u = 0; u < uniqueCols.length; u++) {
      var col = uniqueCols[u];
      var candVal = Utils.cleanString(candidate[col]).toLowerCase();
      if (!candVal) continue;

      for (var r = 0; r < existingRows.length; r++) {
        var row = existingRows[r];
        if (excludeId && Utils.cleanString(row[pk]) === excludeId) continue;
        var rowVal = Utils.cleanString(row[col]).toLowerCase();
        if (rowVal === candVal) {
          throw Response.createError(
            Response.CODES.CONFLICT,
            'Nilai duplikat untuk kolom unik "' + col + '" ("' + candidate[col] + '") pada tabel "' + table.name + '".'
          );
        }
      }
    }
  }

  function toOrderedRowByHeaders(record, headers) {
    var row = [];
    for (var i = 0; i < headers.length; i++) {
      var val = record[headers[i]];
      row.push(val === undefined || val === null ? '' : val);
    }
    return row;
  }

  /**
   * Menyisipkan banyak record sekaligus dalam 1 batch setValues (atomic dalam LockService).
   * @param {string} sheetName
   * @param {Object[]} records
   * @returns {Object[]}
   */
  function insertMany(sheetName, records) {
    if (!records || !records.length) return [];

    return withLock(function () {
      var table = Schema.getTable(sheetName);
      var raw = readSheetRaw(sheetName);
      var now = Utils.nowIso();
      var preparedList = [];
      var existingAndNew = raw.rows.slice();

      for (var i = 0; i < records.length; i++) {
        var prepared = prepareRecordForInsert(sheetName, records[i], now);
        validateUniqueAgainstRows(table, prepared, existingAndNew, null);
        preparedList.push(prepared);
        existingAndNew.push(prepared);
      }

      var matrix = preparedList.map(function (rec) {
        return toOrderedRowByHeaders(rec, raw.headers);
      });

      var startRow = Math.max(2, raw.sheet.getLastRow() + 1);
      raw.sheet.getRange(startRow, 1, matrix.length, raw.headers.length).setValues(matrix);
      flushSpreadsheetSafe();
      invalidateCache(sheetName);
      return cloneRows(preparedList);
    });
  }

  /**
   * Menyisipkan 1 record baru ke tabel.
   * @param {string} sheetName
   * @param {Object} record
   * @returns {Object}
   */
  function insert(sheetName, record) {
    return insertMany(sheetName, [record])[0];
  }

  /**
   * Memperbarui record berdasarkan Primary Key `id`.
   * Mengembalikan { before, after } untuk memudahkan pencatatan Audit Log.
   *
   * @param {string} sheetName
   * @param {string} id
   * @param {Object} patch
   * @returns {{ before: Object, after: Object }}
   */
  function updateById(sheetName, id, patch) {
    var table = Schema.getTable(sheetName);
    if (table.appendOnly) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Tabel "' + sheetName + '" bersifat append-only dan data historisnya tidak dapat diubah.'
      );
    }

    var targetId = Utils.cleanString(id);
    if (!targetId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID data wajib diisi untuk pembaruan.');
    }

    return withLock(function () {
      var sheet = getSheet(sheetName);
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow <= 1 || lastCol === 0) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Data "' + targetId + '" tidak ditemukan di "' + sheetName + '".');
      }

      var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
      var headers = matrix[0].map(function (h) { return Utils.cleanString(h); });
      var pkIdx = headers.indexOf(table.primaryKey);
      if (pkIdx === -1) {
        throw Response.createError(Response.CODES.INTERNAL_ERROR, 'Kolom primary key "' + table.primaryKey + '" tidak ada di sheet "' + sheetName + '".');
      }

      var allRows = [];
      var targetRowNumber = -1;
      var beforeObj = null;

      for (var r = 1; r < matrix.length; r++) {
        var rowObj = Schema.fromRowArray(sheetName, matrix[r], headers);
        allRows.push(rowObj);
        if (Utils.cleanString(matrix[r][pkIdx]) === targetId) {
          targetRowNumber = r + 1; // 1-based sheet row
          beforeObj = rowObj;
        }
      }

      if (targetRowNumber === -1 || !beforeObj) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Data "' + targetId + '" tidak ditemukan di "' + sheetName + '".');
      }

      var afterObj = Object.assign({}, beforeObj);
      var patchKeys = Object.keys(patch || {});
      for (var k = 0; k < patchKeys.length; k++) {
        var key = patchKeys[k];
        if (key === table.primaryKey || key === 'created_at') continue; // PK & created_at immutable
        if (table.columns.indexOf(key) !== -1) {
          afterObj[key] = patch[key] === undefined || patch[key] === null ? '' : patch[key];
        }
      }

      if (table.columns.indexOf('updated_at') !== -1) {
        afterObj.updated_at = Utils.nowIso();
      }

      validateRequired(table, afterObj);
      validateUniqueAgainstRows(table, afterObj, allRows, targetId);

      var updatedRow = toOrderedRowByHeaders(afterObj, headers);
      sheet.getRange(targetRowNumber, 1, 1, headers.length).setValues([updatedRow]);
      flushSpreadsheetSafe();
      invalidateCache(sheetName);

      return {
        before: Object.assign({}, beforeObj),
        after: Object.assign({}, afterObj)
      };
    });
  }

  /**
   * Menghapus 1 record berdasarkan Primary Key `id` (ditolak untuk tabel append-only).
   * @param {string} sheetName
   * @param {string} id
   * @returns {Object} Record yang dihapus
   */
  function deleteById(sheetName, id) {
    var table = Schema.getTable(sheetName);
    if (table.appendOnly) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Tabel "' + sheetName + '" bersifat append-only dan datanya tidak dapat dihapus.'
      );
    }

    var targetId = Utils.cleanString(id);
    if (!targetId) {
      throw Response.createError(Response.CODES.VALIDATION_ERROR, 'ID data wajib diisi untuk penghapusan.');
    }

    return withLock(function () {
      var sheet = getSheet(sheetName);
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow <= 1 || lastCol === 0) {
        throw Response.createError(Response.CODES.NOT_FOUND, 'Data "' + targetId + '" tidak ditemukan di "' + sheetName + '".');
      }

      var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
      var headers = matrix[0].map(function (h) { return Utils.cleanString(h); });
      var pkIdx = headers.indexOf(table.primaryKey);

      for (var r = 1; r < matrix.length; r++) {
        if (Utils.cleanString(matrix[r][pkIdx]) === targetId) {
          var deleted = Schema.fromRowArray(sheetName, matrix[r], headers);
          safeDeleteSheetRow(sheet, r + 1, headers.length);
          flushSpreadsheetSafe();
          invalidateCache(sheetName);
          return deleted;
        }
      }

      throw Response.createError(Response.CODES.NOT_FOUND, 'Data "' + targetId + '" tidak ditemukan di "' + sheetName + '".');
    });
  }

  /**
   * Menghapus seluruh baris yang cocok dengan filter (menghapus dari bawah ke atas agar indeks tidak bergeser).
   * @param {string} sheetName
   * @param {Object|Function} predicateOrFilter
   * @returns {number} Jumlah baris yang dihapus
   */
  function deleteWhere(sheetName, predicateOrFilter) {
    var table = Schema.getTable(sheetName);
    if (table.appendOnly) {
      throw Response.createError(
        Response.CODES.FORBIDDEN,
        'Tabel "' + sheetName + '" bersifat append-only dan datanya tidak dapat dihapus.'
      );
    }

    return withLock(function () {
      var sheet = getSheet(sheetName);
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow <= 1 || lastCol === 0) return 0;

      var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
      var headers = matrix[0].map(function (h) { return Utils.cleanString(h); });
      var rowsToDelete = [];

      for (var r = 1; r < matrix.length; r++) {
        var obj = Schema.fromRowArray(sheetName, matrix[r], headers);
        if (matchesFilter(obj, predicateOrFilter)) {
          rowsToDelete.push(r + 1);
        }
      }

      // Hapus dari baris terbesar ke terkecil
      for (var i = rowsToDelete.length - 1; i >= 0; i--) {
        safeDeleteSheetRow(sheet, rowsToDelete[i], headers.length);
      }

      if (rowsToDelete.length > 0) {
        flushSpreadsheetSafe();
        invalidateCache(sheetName);
      }
      return rowsToDelete.length;
    });
  }

  /**
   * Reset handle spreadsheet internal (berguna untuk pengujian unit).
   */
  function resetConnection() {
    ssHandle = null;
    memoCache = {};
    lockDepth = 0;
  }

  return {
    getSpreadsheet: getSpreadsheet,
    getSheet: getSheet,
    withLock: withLock,
    getAll: getAll,
    findById: findById,
    findWhere: findWhere,
    findOneWhere: findOneWhere,
    insert: insert,
    insertMany: insertMany,
    updateById: updateById,
    deleteById: deleteById,
    deleteWhere: deleteWhere,
    clearCache: invalidateCache,
    clearTransactionalCache: invalidateTransactionalCache,
    resetConnection: resetConnection
  };
})();
