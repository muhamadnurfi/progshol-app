/**
 * Progshol - Definisi Skema 19 Entitas Database Google Sheets (Stage 2)
 *
 * Merujuk PRD Bagian 10 & Rencana Stage 2:
 * - Setiap entitas disimpan pada sheet terpisah dengan primary ID unik (bukan nomor baris).
 * - Relasi antarentitas menggunakan ID.
 * - Timestamp dikelola di backend dalam format ISO-8601 (Asia/Jakarta).
 * - Data historis penting bersifat append-only / versioned.
 */
var Schema = (function () {
  var SHEETS = {
    USERS: 'users',
    ROLES: 'roles',
    PERMISSIONS: 'permissions',
    ROLE_PERMISSIONS: 'role_permissions',
    DIVISIONS: 'divisions',
    WORK_YEARS: 'work_years',
    PROGRAMS: 'programs',
    PROGRAM_SUPPORTING_DIVISIONS: 'program_supporting_divisions',
    PROGRAM_MEMBERS: 'program_members',
    PROGRAM_APPROVALS: 'program_approvals',
    PROGRAM_BUDGETS: 'program_budgets',
    BUDGET_REVISIONS: 'budget_revisions',
    BUDGET_REVISION_APPROVALS: 'budget_revision_approvals',
    BUDGET_TRANSACTIONS: 'budget_transactions',
    BUDGET_REVIEWS: 'budget_reviews',
    PROGRAM_PROGRESS: 'program_progress',
    PROGRAM_EVALUATIONS: 'program_evaluations',
    PROGRAM_ATTACHMENTS: 'program_attachments',
    AUDIT_LOGS: 'audit_logs'
  };

  var TABLES = {};

  /* ==================== A. AUTENTIKASI, RBAC & MASTER ORGANISASI ==================== */

  TABLES[SHEETS.ROLES] = {
    name: SHEETS.ROLES,
    primaryKey: 'id',
    idPrefix: 'ROLE',
    columns: ['id', 'code', 'name', 'description', 'created_at'],
    required: ['id', 'code', 'name'],
    unique: ['id', 'code'],
    appendOnly: false
  };

  TABLES[SHEETS.PERMISSIONS] = {
    name: SHEETS.PERMISSIONS,
    primaryKey: 'id',
    idPrefix: 'PERM',
    columns: ['id', 'code', 'module', 'description'],
    required: ['id', 'code', 'module'],
    unique: ['id', 'code'],
    appendOnly: false
  };

  TABLES[SHEETS.ROLE_PERMISSIONS] = {
    name: SHEETS.ROLE_PERMISSIONS,
    primaryKey: 'id',
    idPrefix: 'RP',
    columns: ['id', 'role_id', 'permission_id', 'created_at'],
    required: ['id', 'role_id', 'permission_id'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.DIVISIONS] = {
    name: SHEETS.DIVISIONS,
    primaryKey: 'id',
    idPrefix: 'DIV',
    columns: ['id', 'code', 'name', 'description', 'is_active', 'created_at', 'updated_at'],
    required: ['id', 'code', 'name'],
    unique: ['id', 'code'],
    appendOnly: false
  };

  TABLES[SHEETS.USERS] = {
    name: SHEETS.USERS,
    primaryKey: 'id',
    idPrefix: 'USR',
    columns: [
      'id',
      'full_name',
      'email',
      'password_hash',
      'password_salt',
      'role_id',
      'division_id',
      'can_approve_as_keimaman',
      'is_active',
      'must_change_password',
      'last_login_at',
      'created_at',
      'updated_at'
    ],
    required: ['id', 'full_name', 'email', 'password_hash', 'password_salt', 'role_id'],
    unique: ['id', 'email'],
    appendOnly: false
  };

  TABLES[SHEETS.WORK_YEARS] = {
    name: SHEETS.WORK_YEARS,
    primaryKey: 'id',
    idPrefix: 'WY',
    columns: ['id', 'year', 'name', 'start_date', 'end_date', 'is_active', 'created_by', 'created_at', 'updated_at'],
    required: ['id', 'year', 'name', 'start_date', 'end_date'],
    unique: ['id', 'year'],
    appendOnly: false
  };

  /* ==================== B. PROGRAM AMAL SOLIH & PERSETUJUAN ==================== */

  TABLES[SHEETS.PROGRAMS] = {
    name: SHEETS.PROGRAMS,
    primaryKey: 'id',
    idPrefix: 'PRG',
    columns: [
      'id',
      'work_year_id',
      'division_id',
      'name',
      'description',
      'objective',
      'start_date',
      'end_date',
      'pic_user_id',
      'pic_name',
      'target_audience',
      'expected_output',
      'status',
      'progress_percent',
      'proposed_budget_total',
      'approved_budget_total',
      'active_budget_version',
      'is_archived',
      'created_by',
      'submitted_at',
      'created_at',
      'updated_at'
    ],
    required: ['id', 'work_year_id', 'division_id', 'name', 'pic_name', 'status', 'created_by'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.PROGRAM_SUPPORTING_DIVISIONS] = {
    name: SHEETS.PROGRAM_SUPPORTING_DIVISIONS,
    primaryKey: 'id',
    idPrefix: 'PSD',
    columns: ['id', 'program_id', 'division_id', 'created_at'],
    required: ['id', 'program_id', 'division_id'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.PROGRAM_MEMBERS] = {
    name: SHEETS.PROGRAM_MEMBERS,
    primaryKey: 'id',
    idPrefix: 'PMB',
    columns: ['id', 'program_id', 'user_id', 'member_name', 'role_in_program', 'created_at'],
    required: ['id', 'program_id', 'member_name'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.PROGRAM_APPROVALS] = {
    name: SHEETS.PROGRAM_APPROVALS,
    primaryKey: 'id',
    idPrefix: 'APR',
    columns: ['id', 'program_id', 'decider_user_id', 'decision', 'note', 'status_before', 'status_after', 'decided_at'],
    required: ['id', 'program_id', 'decider_user_id', 'decision', 'note'],
    unique: ['id'],
    appendOnly: true
  };

  /* ==================== C. ANGGARAN, REVISI & KEUANGAN ==================== */

  TABLES[SHEETS.PROGRAM_BUDGETS] = {
    name: SHEETS.PROGRAM_BUDGETS,
    primaryKey: 'id',
    idPrefix: 'BDG',
    columns: [
      'id',
      'program_id',
      'budget_version',
      'revision_id',
      'item_name',
      'description',
      'quantity',
      'unit',
      'unit_price',
      'total_amount',
      'is_active',
      'created_at',
      'updated_at'
    ],
    required: ['id', 'program_id', 'budget_version', 'item_name', 'quantity', 'unit_price', 'total_amount'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.BUDGET_REVISIONS] = {
    name: SHEETS.BUDGET_REVISIONS,
    primaryKey: 'id',
    idPrefix: 'REV',
    columns: [
      'id',
      'program_id',
      'from_version',
      'to_version',
      'reason',
      'old_total_amount',
      'new_total_amount',
      'proposed_items_json',
      'status',
      'requested_by',
      'requested_at',
      'updated_at'
    ],
    required: ['id', 'program_id', 'from_version', 'to_version', 'reason', 'status', 'requested_by'],
    unique: ['id'],
    appendOnly: false
  };

  TABLES[SHEETS.BUDGET_REVISION_APPROVALS] = {
    name: SHEETS.BUDGET_REVISION_APPROVALS,
    primaryKey: 'id',
    idPrefix: 'BRA',
    columns: ['id', 'revision_id', 'decider_user_id', 'decision', 'note', 'decided_at'],
    required: ['id', 'revision_id', 'decider_user_id', 'decision', 'note'],
    unique: ['id'],
    appendOnly: true
  };

  TABLES[SHEETS.BUDGET_REVIEWS] = {
    name: SHEETS.BUDGET_REVIEWS,
    primaryKey: 'id',
    idPrefix: 'BRV',
    columns: ['id', 'program_id', 'budget_version', 'reviewer_user_id', 'review_status', 'note', 'reviewed_at'],
    required: ['id', 'program_id', 'budget_version', 'reviewer_user_id', 'review_status', 'note'],
    unique: ['id'],
    appendOnly: true
  };

  TABLES[SHEETS.BUDGET_TRANSACTIONS] = {
    name: SHEETS.BUDGET_TRANSACTIONS,
    primaryKey: 'id',
    idPrefix: 'TRX',
    columns: [
      'id',
      'program_id',
      'budget_item_id',
      'budget_item_name_snapshot',
      'transaction_date',
      'amount',
      'description',
      'attachment_id',
      'recorded_by',
      'created_at',
      'updated_at'
    ],
    required: ['id', 'program_id', 'budget_item_id', 'transaction_date', 'amount', 'description', 'recorded_by'],
    unique: ['id'],
    appendOnly: false
  };

  /* ==================== D. MONITORING, EVALUASI, LAMPIRAN & AUDIT LOG ==================== */

  TABLES[SHEETS.PROGRAM_PROGRESS] = {
    name: SHEETS.PROGRAM_PROGRESS,
    primaryKey: 'id',
    idPrefix: 'PRL',
    columns: [
      'id',
      'program_id',
      'status',
      'progress_percent',
      'note',
      'obstacle',
      'attachment_id',
      'updated_by',
      'recorded_at'
    ],
    required: ['id', 'program_id', 'status', 'progress_percent', 'note', 'updated_by'],
    unique: ['id'],
    appendOnly: true
  };

  TABLES[SHEETS.PROGRAM_EVALUATIONS] = {
    name: SHEETS.PROGRAM_EVALUATIONS,
    primaryKey: 'id',
    idPrefix: 'EVL',
    columns: [
      'id',
      'program_id',
      'evaluation_status',
      'execution_result',
      'targets_achieved',
      'targets_not_achieved',
      'obstacles',
      'recommendations',
      'total_realization_snapshot',
      'attachment_id',
      'filled_by',
      'created_at',
      'updated_at'
    ],
    required: ['id', 'program_id', 'evaluation_status', 'execution_result', 'filled_by'],
    unique: ['id', 'program_id'],
    appendOnly: false
  };

  TABLES[SHEETS.PROGRAM_ATTACHMENTS] = {
    name: SHEETS.PROGRAM_ATTACHMENTS,
    primaryKey: 'id',
    idPrefix: 'ATT',
    columns: [
      'id',
      'program_id',
      'entity_type',
      'entity_id',
      'file_name',
      'mime_type',
      'file_size_bytes',
      'drive_file_id',
      'drive_url',
      'uploaded_by',
      'uploaded_at'
    ],
    required: ['id', 'program_id', 'entity_type', 'file_name', 'drive_file_id', 'uploaded_by'],
    unique: ['id', 'drive_file_id'],
    appendOnly: false
  };

  TABLES[SHEETS.AUDIT_LOGS] = {
    name: SHEETS.AUDIT_LOGS,
    primaryKey: 'id',
    idPrefix: 'AUD',
    columns: [
      'id',
      'user_id',
      'user_email',
      'user_role',
      'action',
      'entity_type',
      'entity_id',
      'before_json',
      'after_json',
      'created_at'
    ],
    required: ['id', 'action', 'entity_type', 'created_at'],
    unique: ['id'],
    appendOnly: true
  };

  /**
   * Mengambil definisi tabel berdasarkan nama sheet.
   * @param {string} sheetName
   * @returns {Object}
   */
  function getTable(sheetName) {
    var table = TABLES[sheetName];
    if (!table) {
      throw new Error('Skema tabel tidak ditemukan untuk sheet: ' + sheetName);
    }
    return table;
  }

  /**
   * Mengambil daftar nama kolom sesuai urutan skema.
   * @param {string} sheetName
   * @returns {string[]}
   */
  function getColumns(sheetName) {
    return getTable(sheetName).columns.slice();
  }

  /**
   * Mengambil seluruh daftar nama sheet dalam urutan logis.
   * @returns {string[]}
   */
  function getAllTableNames() {
    return [
      SHEETS.ROLES,
      SHEETS.PERMISSIONS,
      SHEETS.ROLE_PERMISSIONS,
      SHEETS.DIVISIONS,
      SHEETS.USERS,
      SHEETS.WORK_YEARS,
      SHEETS.PROGRAMS,
      SHEETS.PROGRAM_SUPPORTING_DIVISIONS,
      SHEETS.PROGRAM_MEMBERS,
      SHEETS.PROGRAM_APPROVALS,
      SHEETS.PROGRAM_BUDGETS,
      SHEETS.BUDGET_REVISIONS,
      SHEETS.BUDGET_REVISION_APPROVALS,
      SHEETS.BUDGET_REVIEWS,
      SHEETS.BUDGET_TRANSACTIONS,
      SHEETS.PROGRAM_PROGRESS,
      SHEETS.PROGRAM_EVALUATIONS,
      SHEETS.PROGRAM_ATTACHMENTS,
      SHEETS.AUDIT_LOGS
    ];
  }

  /**
   * Mengonversi objek record ke array baris sesuai urutan kolom skema.
   * @param {string} sheetName
   * @param {Object} record
   * @returns {Array}
   */
  function toRowArray(sheetName, record) {
    var cols = getColumns(sheetName);
    var row = [];
    for (var i = 0; i < cols.length; i++) {
      var val = record[cols[i]];
      row.push(val === undefined || val === null ? '' : val);
    }
    return row;
  }

  var DATE_ONLY_COLUMNS = {
    start_date: true,
    end_date: true,
    transaction_date: true
  };

  function normalizeCellValue(colName, val) {
    if (val === undefined || val === null) return '';
    if (Object.prototype.toString.call(val) === '[object Date]') {
      if (isNaN(val.getTime())) return '';
      var fmt = DATE_ONLY_COLUMNS[colName] ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ssXXX";
      return Utilities.formatDate(val, Config.TIMEZONE, fmt);
    }
    return val;
  }

  /**
   * Mengonversi array baris spreadsheet ke objek berdasarkan header aktual atau skema.
   * Otomatis menormalisasi objek Date dari Google Sheets ke string ISO/YYYY-MM-DD
   * agar selalu aman diserialisasi oleh google.script.run.
   * @param {string} sheetName
   * @param {Array} rowArray
   * @param {string[]=} headers
   * @returns {Object}
   */
  function fromRowArray(sheetName, rowArray, headers) {
    var cols = headers && headers.length ? headers : getColumns(sheetName);
    var obj = {};
    for (var i = 0; i < cols.length; i++) {
      obj[cols[i]] = normalizeCellValue(cols[i], rowArray[i]);
    }
    return obj;
  }

  return {
    SHEETS: SHEETS,
    TABLES: TABLES,
    getTable: getTable,
    getColumns: getColumns,
    getAllTableNames: getAllTableNames,
    toRowArray: toRowArray,
    fromRowArray: fromRowArray
  };
})();
