/**
 * Progshol - Initial Master Seeder & Optional Demo Data Seeder (Stage 2)
 *
 * - seedProgsholData(options): Mengisi data master wajib secara idempoten:
 *   4 roles, 22 permissions, role_permissions (PRD 3.2), 5 divisi utama,
 *   1 tahun kerja aktif, dan 1 akun Admin awal (menggunakan email Google pemilik script).
 * - seedProgsholDemoData(options): Fungsi terpisah untuk mengisi akun contoh tiap role
 *   dan data Program Amal Solih contoh untuk keperluan pengujian / UAT.
 */
var Seed = (function () {
  function openDatabaseSpreadsheet() {
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.requireConfigured === 'function') {
      Environment.requireConfigured();
    }
    var id = Config.getSpreadsheetId();
    if (!id) {
      throw new Error('SPREADSHEET_ID belum dikonfigurasi. Jalankan setupProgsholDatabase() terlebih dahulu.');
    }
    var ss = SpreadsheetApp.openById(id);
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.verifySpreadsheet === 'function') {
      Environment.verifySpreadsheet(ss);
    }
    return ss;
  }

  /**
   * Membaca nilai kolom kunci yang sudah ada di sebuah sheet untuk operasi insert idempoten.
   */
  function getExistingKeySet(sheet, sheetName, keyColumn) {
    var lastRow = sheet.getLastRow();
    var set = {};
    if (lastRow <= 1) return set;

    var cols = Schema.getColumns(sheetName);
    var colIdx = cols.indexOf(keyColumn);
    if (colIdx === -1) return set;

    var values = sheet.getRange(2, colIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < values.length; i++) {
      var val = Utils.cleanString(values[i][0]).toLowerCase();
      if (val) set[val] = true;
    }
    return set;
  }

  /**
   * Menyisipkan baris baru secara batch hanya untuk record yang keyColumn-nya belum ada.
   */
  function insertMissingRows(spreadsheet, sheetName, records, keyColumn) {
    var sheet = spreadsheet.getSheetByName(sheetName);
    if (!sheet) {
      throw new Error('Sheet "' + sheetName + '" tidak ditemukan. Jalankan setupProgsholDatabase() terlebih dahulu.');
    }

    var existing = getExistingKeySet(sheet, sheetName, keyColumn);
    var rowsToAppend = [];

    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var keyVal = Utils.cleanString(rec[keyColumn]).toLowerCase();
      if (keyVal && existing[keyVal]) {
        continue;
      }
      if (keyVal) existing[keyVal] = true;
      rowsToAppend.push(Schema.toRowArray(sheetName, rec));
    }

    if (rowsToAppend.length > 0) {
      var startRow = Math.max(2, sheet.getLastRow() + 1);
      var colCount = Schema.getColumns(sheetName).length;
      sheet.getRange(startRow, 1, rowsToAppend.length, colCount).setValues(rowsToAppend);
    }

    return rowsToAppend.length;
  }

  function resolveAdminEmail(options) {
    var fromOpt = options && Utils.cleanString(options.adminEmail);
    if (fromOpt) return fromOpt.toLowerCase();

    var fromProp = Utils.cleanString(Config.getProperty(Config.PROP_KEYS.ADMIN_EMAIL, ''));
    if (fromProp) return fromProp.toLowerCase();

    if (typeof Session !== 'undefined' && Session && typeof Session.getEffectiveUser === 'function') {
      var effective = Utils.cleanString(Session.getEffectiveUser().getEmail());
      if (effective) return effective.toLowerCase();
    }

    throw new Error(
      'Email Admin awal tidak terdeteksi otomatis. Kirim parameter { adminEmail: "email@anda.com" } atau set ScriptProperty PROGSHOL_ADMIN_EMAIL.'
    );
  }

  function buildMasterRoles(now) {
    return [
      {
        id: Config.ROLE_IDS.ADMIN,
        code: Config.ROLES.ADMIN,
        name: 'Admin',
        description: 'Pengelola sistem penuh (pengguna, divisi, tahun kerja, laporan, audit log). Tidak otomatis menyetujui program.',
        created_at: now
      },
      {
        id: Config.ROLE_IDS.KEIMAMAN,
        code: Config.ROLES.KEIMAMAN,
        name: 'Keimaman',
        description: 'Mengawasi seluruh program amal solih dan berwenang menyetujui, meminta revisi, atau menolak program dan revisi anggaran.',
        created_at: now
      },
      {
        id: Config.ROLE_IDS.KEUANGAN,
        code: Config.ROLES.KEUANGAN,
        name: 'Keuangan',
        description: 'Memeriksa kelayakan anggaran setelah disetujui Keimaman, mencatat realisasi pengeluaran, dan memantau anggaran.',
        created_at: now
      },
      {
        id: Config.ROLE_IDS.USER_DIVISI,
        code: Config.ROLES.USER_DIVISI,
        name: 'User Divisi',
        description: 'Pengguna divisi pelaksana (Penerobos, Pengurus Muda-mudi, PPG) untuk mengajukan, memantau, dan mengevaluasi program divisinya.',
        created_at: now
      }
    ];
  }

  function buildMasterPermissions() {
    return [
      { id: 'PERM-USR-MANAGE', code: 'users.manage', module: 'Users', description: 'Mengelola akun pengguna, role, dan divisi' },
      { id: 'PERM-DIV-MANAGE', code: 'divisions.manage', module: 'Divisions', description: 'Mengelola data master divisi' },
      { id: 'PERM-WY-MANAGE', code: 'work_years.manage', module: 'WorkYears', description: 'Membuat dan mengatur tahun kerja aktif' },
      { id: 'PERM-PRG-VIEW-ALL', code: 'programs.view_all', module: 'Programs', description: 'Melihat seluruh program amal solih semua divisi' },
      { id: 'PERM-PRG-VIEW-OWN', code: 'programs.view_own', module: 'Programs', description: 'Melihat program amal solih milik divisinya' },
      { id: 'PERM-PRG-CREATE', code: 'programs.create', module: 'Programs', description: 'Membuat dan menyimpan draft program amal solih' },
      { id: 'PERM-PRG-EDIT-OWN', code: 'programs.edit_own', module: 'Programs', description: 'Mengubah program draft/revisi milik divisinya' },
      { id: 'PERM-PRG-SUBMIT', code: 'programs.submit', module: 'Programs', description: 'Mengajukan program amal solih ke Keimaman' },
      { id: 'PERM-PRG-APPROVE', code: 'programs.approve', module: 'Approvals', description: 'Menyetujui, meminta revisi, atau menolak pengajuan program' },
      { id: 'PERM-PRG-ARCHIVE', code: 'programs.archive', module: 'Programs', description: 'Mengarsipkan program amal solih sesuai kewenangan' },
      { id: 'PERM-BDG-VIEW-ALL', code: 'budgets.view_all', module: 'Budgets', description: 'Melihat anggaran seluruh program' },
      { id: 'PERM-BDG-VIEW-OWN', code: 'budgets.view_own', module: 'Budgets', description: 'Melihat anggaran program milik divisinya' },
      { id: 'PERM-BDG-REVIEW', code: 'budgets.review', module: 'Finance', description: 'Memeriksa kelayakan dan memberi catatan anggaran' },
      { id: 'PERM-BDG-REV-REQ', code: 'budgets.revise_request', module: 'Budgets', description: 'Mengajukan revisi anggaran program disetujui' },
      { id: 'PERM-BDG-REV-APR', code: 'budgets.revise_approve', module: 'Approvals', description: 'Menyetujui atau menolak revisi anggaran' },
      { id: 'PERM-FIN-REALIZE', code: 'finance.realization_record', module: 'Finance', description: 'Mencatat transaksi realisasi pengeluaran' },
      { id: 'PERM-MON-UPD-OWN', code: 'monitoring.update_own', module: 'Monitoring', description: 'Memperbarui progres program milik divisinya' },
      { id: 'PERM-MON-UPD-ALL', code: 'monitoring.update_all', module: 'Monitoring', description: 'Memperbarui progres seluruh program' },
      { id: 'PERM-EVL-FILL-OWN', code: 'evaluations.fill_own', module: 'Evaluations', description: 'Mengisi evaluasi program selesai milik divisinya' },
      { id: 'PERM-EVL-VIEW-ALL', code: 'evaluations.view_all', module: 'Evaluations', description: 'Melihat dan meninjau evaluasi seluruh program' },
      { id: 'PERM-REP-VIEW-ALL', code: 'reports.view_all', module: 'Reports', description: 'Mengakses dan mengekspor laporan program, anggaran, dan evaluasi' },
      { id: 'PERM-AUD-VIEW', code: 'audit.view', module: 'Audit', description: 'Melihat audit log aktivitas sistem' }
    ];
  }

  function buildRolePermissions(now) {
    // Sesuai Matriks Hak Akses PRD Bagian 3.2
    var matrix = {};
    matrix[Config.ROLE_IDS.ADMIN] = [
      'PERM-USR-MANAGE',
      'PERM-DIV-MANAGE',
      'PERM-WY-MANAGE',
      'PERM-PRG-VIEW-ALL',
      'PERM-PRG-CREATE',
      'PERM-PRG-EDIT-OWN',
      'PERM-PRG-SUBMIT',
      'PERM-PRG-ARCHIVE',
      'PERM-BDG-VIEW-ALL',
      'PERM-BDG-REVIEW',
      'PERM-BDG-REV-REQ',
      'PERM-FIN-REALIZE',
      'PERM-MON-UPD-ALL',
      'PERM-EVL-FILL-OWN',
      'PERM-EVL-VIEW-ALL',
      'PERM-REP-VIEW-ALL',
      'PERM-AUD-VIEW'
    ];
    matrix[Config.ROLE_IDS.KEIMAMAN] = [
      'PERM-PRG-VIEW-ALL',
      'PERM-PRG-CREATE',
      'PERM-PRG-EDIT-OWN',
      'PERM-PRG-SUBMIT',
      'PERM-PRG-APPROVE',
      'PERM-PRG-ARCHIVE',
      'PERM-BDG-VIEW-ALL',
      'PERM-BDG-REV-REQ',
      'PERM-BDG-REV-APR',
      'PERM-MON-UPD-ALL',
      'PERM-EVL-FILL-OWN',
      'PERM-EVL-VIEW-ALL',
      'PERM-REP-VIEW-ALL',
      'PERM-AUD-VIEW'
    ];
    matrix[Config.ROLE_IDS.KEUANGAN] = [
      'PERM-PRG-VIEW-ALL',
      'PERM-BDG-VIEW-ALL',
      'PERM-BDG-REVIEW',
      'PERM-FIN-REALIZE',
      'PERM-EVL-VIEW-ALL',
      'PERM-REP-VIEW-ALL',
      'PERM-AUD-VIEW'
    ];
    matrix[Config.ROLE_IDS.USER_DIVISI] = [
      'PERM-PRG-VIEW-OWN',
      'PERM-PRG-CREATE',
      'PERM-PRG-EDIT-OWN',
      'PERM-PRG-SUBMIT',
      'PERM-BDG-VIEW-OWN',
      'PERM-BDG-REV-REQ',
      'PERM-MON-UPD-OWN',
      'PERM-EVL-FILL-OWN'
    ];

    var rows = [];
    var roleIds = Object.keys(matrix);
    for (var i = 0; i < roleIds.length; i++) {
      var roleId = roleIds[i];
      var perms = matrix[roleId];
      for (var j = 0; j < perms.length; j++) {
        var permId = perms[j];
        rows.push({
          id: 'RP-' + roleId.replace('ROLE-', '') + '-' + permId.replace('PERM-', ''),
          role_id: roleId,
          permission_id: permId,
          created_at: now
        });
      }
    }
    return rows;
  }

  function buildMasterDivisions(now) {
    return [
      {
        id: Config.DIVISIONS.KEIMAMAN,
        code: 'KEIMAMAN',
        name: 'Keimaman',
        description: 'Mengawasi seluruh program dan memberikan persetujuan program amal solih.',
        is_active: true,
        created_at: now,
        updated_at: now
      },
      {
        id: Config.DIVISIONS.KEUANGAN,
        code: 'KEUANGAN',
        name: 'Keuangan',
        description: 'Memeriksa, mengevaluasi, dan memantau anggaran program.',
        is_active: true,
        created_at: now,
        updated_at: now
      },
      {
        id: Config.DIVISIONS.PENEROBOS,
        code: 'PENEROBOS',
        name: 'Penerobos',
        description: 'Mengelola program pengajian dan kegiatan keagamaan.',
        is_active: true,
        created_at: now,
        updated_at: now
      },
      {
        id: Config.DIVISIONS.MUDA_MUDI,
        code: 'MUDA_MUDI',
        name: 'Pengurus Muda-mudi',
        description: 'Mengelola program dan kegiatan kepemudaan.',
        is_active: true,
        created_at: now,
        updated_at: now
      },
      {
        id: Config.DIVISIONS.PPG,
        code: 'PPG',
        name: 'PPG',
        description: 'Mengelola program caberawit dan kegiatan anak-anak sesuai lingkup PPG.',
        is_active: true,
        created_at: now,
        updated_at: now
      }
    ];
  }

  function createUserRecord(params, now, pepper) {
    var salt = Utils.generateSalt();
    var hash = Utils.hashPassword(params.password, salt, pepper);
    return {
      id: params.id,
      full_name: params.full_name,
      email: params.email.toLowerCase(),
      password_hash: hash,
      password_salt: salt,
      role_id: params.role_id,
      division_id: params.division_id || '',
      can_approve_as_keimaman: Boolean(params.can_approve_as_keimaman),
      is_active: params.is_active !== false,
      must_change_password: Boolean(params.must_change_password),
      last_login_at: '',
      created_at: now,
      updated_at: now
    };
  }

  /**
   * Menjalankan seeding data master wajib secara idempoten.
   * @param {Object=} options { adminEmail?: string, adminName?: string, adminPassword?: string, year?: number }
   * @returns {Object}
   */
  function run(options) {
    var opts = options || {};
    var ss = openDatabaseSpreadsheet();
    var now = Utils.nowIso();
    var pepper = Config.ensureAuthPepper();

    var adminEmail = resolveAdminEmail(opts);
    var adminName = Utils.cleanString(opts.adminName) || 'Administrator Progshol';
    var activeYear = Number(opts.year) || new Date().getFullYear();

    var inserted = {};
    inserted.roles = insertMissingRows(ss, Schema.SHEETS.ROLES, buildMasterRoles(now), 'code');
    inserted.permissions = insertMissingRows(ss, Schema.SHEETS.PERMISSIONS, buildMasterPermissions(), 'code');
    inserted.role_permissions = insertMissingRows(ss, Schema.SHEETS.ROLE_PERMISSIONS, buildRolePermissions(now), 'id');
    inserted.divisions = insertMissingRows(ss, Schema.SHEETS.DIVISIONS, buildMasterDivisions(now), 'code');

    // Tahun kerja aktif default (kalender Jan - Des)
    var workYearRecords = [
      {
        id: 'WY-' + activeYear,
        year: activeYear,
        name: 'Tahun Kerja ' + activeYear,
        start_date: activeYear + '-01-01',
        end_date: activeYear + '-12-31',
        is_active: true,
        created_by: 'USR-ADMIN-001',
        created_at: now,
        updated_at: now
      }
    ];
    inserted.work_years = insertMissingRows(ss, Schema.SHEETS.WORK_YEARS, workYearRecords, 'id');

    // Akun Admin awal (hanya dibuat jika email admin belum ada)
    var usersSheet = ss.getSheetByName(Schema.SHEETS.USERS);
    var existingEmails = getExistingKeySet(usersSheet, Schema.SHEETS.USERS, 'email');
    var generatedPassword = null;

    if (!existingEmails[adminEmail]) {
      var rawPassword = Utils.cleanString(opts.adminPassword);
      if (!rawPassword) {
        rawPassword = 'Progshol-' + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
        generatedPassword = rawPassword;
      }
      var adminRecord = createUserRecord(
        {
          id: 'USR-ADMIN-001',
          full_name: adminName,
          email: adminEmail,
          password: rawPassword,
          role_id: Config.ROLE_IDS.ADMIN,
          division_id: '',
          can_approve_as_keimaman: false,
          is_active: true,
          must_change_password: true
        },
        now,
        pepper
      );
      inserted.users = insertMissingRows(ss, Schema.SHEETS.USERS, [adminRecord], 'email');
      Config.setProperty(Config.PROP_KEYS.ADMIN_EMAIL, adminEmail);
    } else {
      inserted.users = 0;
    }

    // Catat audit log inisialisasi seed (idempoten by ID)
    inserted.audit_logs = insertMissingRows(
      ss,
      Schema.SHEETS.AUDIT_LOGS,
      [
        {
          id: 'AUD-SEED-MASTER',
          user_id: 'USR-ADMIN-001',
          user_email: adminEmail,
          user_role: Config.ROLES.ADMIN,
          action: 'SYSTEM_SEED_MASTER',
          entity_type: 'system',
          entity_id: 'master-seed',
          before_json: '',
          after_json: JSON.stringify({ roles: 4, divisions: 5, workYear: activeYear }),
          created_at: now
        }
      ],
      'id'
    );

    var summary = {
      adminEmail: adminEmail,
      generatedAdminPassword: generatedPassword,
      activeYear: activeYear,
      inserted: inserted,
      completedAt: now
    };

    Logger.log('[Seed Master] Selesai: ' + JSON.stringify({
      adminEmail: adminEmail,
      activeYear: activeYear,
      inserted: inserted,
      passwordNotice: generatedPassword ? 'Password sementara dibuat — segera ganti setelah login pertama.' : 'Akun admin sudah ada / memakai password custom.'
    }));
    if (generatedPassword) {
      Logger.log('[Seed Master] Password sementara Admin (' + adminEmail + '): ' + generatedPassword);
    }

    return summary;
  }

  /**
   * Seeder data contoh (Demo / UAT) terpisah dan idempoten.
   * Mengisi contoh pengguna tiap role (termasuk 2 akun Keimaman untuk uji BR-06)
   * serta contoh Program Amal Solih, anggaran, persetujuan, revisi, transaksi, progres, dan evaluasi.
   *
   * @param {Object=} options { demoPassword?: string, year?: number }
   * @returns {Object}
   */
  function runDemo(options) {
    if (typeof Environment !== 'undefined' && Environment && typeof Environment.requireDevelopment === 'function') {
      Environment.requireDevelopment('Seed data demo (seedProgsholDemoData)');
    }
    var opts = options || {};
    var ss = openDatabaseSpreadsheet();
    var now = Utils.nowIso();
    var pepper = Config.ensureAuthPepper();
    var demoPass = Utils.cleanString(opts.demoPassword) || 'ProgsholDemo2026!';
    var year = Number(opts.year) || new Date().getFullYear();
    var prevYear = year - 1;
    var wyActive = 'WY-' + year;
    var wyArchive = 'WY-' + prevYear;

    var inserted = {};

    // Tahun kerja arsip (tahun sebelumnya)
    inserted.work_years = insertMissingRows(
      ss,
      Schema.SHEETS.WORK_YEARS,
      [
        {
          id: wyArchive,
          year: prevYear,
          name: 'Tahun Kerja ' + prevYear,
          start_date: prevYear + '-01-01',
          end_date: prevYear + '-12-31',
          is_active: false,
          created_by: 'USR-ADMIN-001',
          created_at: now,
          updated_at: now
        }
      ],
      'id'
    );

    // Contoh akun untuk semua role (2 akun Keimaman untuk uji BR-06)
    var demoUsers = [
      createUserRecord({ id: 'USR-DEMO-KEIM1', full_name: 'Ust. Abdullah Hakim', email: 'keimaman@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.KEIMAMAN, division_id: Config.DIVISIONS.KEIMAMAN, can_approve_as_keimaman: true, must_change_password: false }, now, pepper),
      createUserRecord({ id: 'USR-DEMO-KEIM2', full_name: 'H. Rahmat Hidayat', email: 'keimaman2@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.KEIMAMAN, division_id: Config.DIVISIONS.KEIMAMAN, can_approve_as_keimaman: true, must_change_password: false }, now, pepper),
      createUserRecord({ id: 'USR-DEMO-KEU', full_name: 'Siti Aminah', email: 'keuangan@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.KEUANGAN, division_id: Config.DIVISIONS.KEUANGAN, can_approve_as_keimaman: false, must_change_password: false }, now, pepper),
      createUserRecord({ id: 'USR-DEMO-PEN', full_name: 'Budi Santoso', email: 'penerobos@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.USER_DIVISI, division_id: Config.DIVISIONS.PENEROBOS, can_approve_as_keimaman: false, must_change_password: false }, now, pepper),
      createUserRecord({ id: 'USR-DEMO-MM', full_name: 'Rizky Pratama', email: 'mudamudi@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.USER_DIVISI, division_id: Config.DIVISIONS.MUDA_MUDI, can_approve_as_keimaman: false, must_change_password: false }, now, pepper),
      createUserRecord({ id: 'USR-DEMO-PPG', full_name: 'Nurul Aini', email: 'ppg@progshol.org', password: demoPass, role_id: Config.ROLE_IDS.USER_DIVISI, division_id: Config.DIVISIONS.PPG, can_approve_as_keimaman: false, must_change_password: false }, now, pepper)
    ];
    inserted.users = insertMissingRows(ss, Schema.SHEETS.USERS, demoUsers, 'email');

    // Contoh Program Amal Solih lintas status
    var demoPrograms = [
      {
        id: 'PRG-DEMO-001',
        work_year_id: wyActive,
        division_id: Config.DIVISIONS.PENEROBOS,
        name: 'Pengajian Akbar Triwulan I & Kajian Tematik',
        description: 'Pengajian gabungan seluruh jamaah untuk penguatan pemahaman keagamaan dan silaturahmi.',
        objective: 'Meningkatkan kehadiran jamaah dan pemahaman materi keagamaan secara terstruktur.',
        start_date: year + '-02-10',
        end_date: year + '-03-15',
        pic_user_id: 'USR-DEMO-PEN',
        pic_name: 'Budi Santoso',
        target_audience: 'Seluruh jamaah (350 peserta)',
        expected_output: 'Terselenggaranya 1 pengajian akbar dengan kehadiran minimal 85%.',
        status: Config.PROGRAM_STATUS.SELESAI,
        progress_percent: 100,
        proposed_budget_total: 7500000,
        approved_budget_total: 7500000,
        active_budget_version: 1,
        is_archived: false,
        created_by: 'USR-DEMO-PEN',
        submitted_at: now,
        created_at: now,
        updated_at: now
      },
      {
        id: 'PRG-DEMO-002',
        work_year_id: wyActive,
        division_id: Config.DIVISIONS.MUDA_MUDI,
        name: 'Kemah Bakti & Leadership Muda-Mudi',
        description: 'Pelatihan kepemimpinan, keakraban, dan bakti sosial bagi generasi muda.',
        objective: 'Membentuk kader muda yang mandiri dan siap berorganisasi.',
        start_date: year + '-05-01',
        end_date: year + '-07-30',
        pic_user_id: 'USR-DEMO-MM',
        pic_name: 'Rizky Pratama',
        target_audience: 'Remaja & pemuda usia 16-25 tahun (80 peserta)',
        expected_output: '80 peserta mengikuti pelatihan penuh dan terbentuk 4 tim proyek sosial.',
        status: Config.PROGRAM_STATUS.BERLANGSUNG,
        progress_percent: 65,
        proposed_budget_total: 8000000,
        approved_budget_total: 8000000,
        active_budget_version: 1,
        is_archived: false,
        created_by: 'USR-DEMO-MM',
        submitted_at: now,
        created_at: now,
        updated_at: now
      },
      {
        id: 'PRG-DEMO-003',
        work_year_id: wyActive,
        division_id: Config.DIVISIONS.PPG,
        name: 'Workshop Kurikulum Pengajar Caberawit',
        description: 'Pelatihan metode pembelajaran interaktif bagi tenaga pengajar PPG.',
        objective: 'Meningkatkan kualitas penyampaian materi kurikulum PPG.',
        start_date: year + '-11-05',
        end_date: year + '-11-28',
        pic_user_id: 'USR-DEMO-PPG',
        pic_name: 'Nurul Aini',
        target_audience: '25 guru & asisten pengajar PPG',
        expected_output: 'Modul ajar baru dan 25 guru tersertifikasi internal.',
        status: Config.PROGRAM_STATUS.DIAJUKAN,
        progress_percent: 0,
        proposed_budget_total: 3250000,
        approved_budget_total: 0,
        active_budget_version: 1,
        is_archived: false,
        created_by: 'USR-DEMO-PPG',
        submitted_at: now,
        created_at: now,
        updated_at: now
      },
      {
        id: 'PRG-DEMO-004',
        work_year_id: wyActive,
        division_id: Config.DIVISIONS.KEIMAMAN,
        name: 'Rapat Koordinasi & Pembinaan Pengurus Inti',
        description: 'Penyelarasan visi dan evaluasi tengah tahun seluruh divisi (uji BR-06 self-approval).',
        objective: 'Memastikan seluruh divisi berjalan sesuai target tahunan.',
        start_date: year + '-10-01',
        end_date: year + '-10-15',
        pic_user_id: 'USR-DEMO-KEIM1',
        pic_name: 'Ust. Abdullah Hakim',
        target_audience: '20 koordinator divisi',
        expected_output: 'Notulensi evaluasi tengah tahun dan daftar tindak lanjut.',
        status: Config.PROGRAM_STATUS.DIAJUKAN,
        progress_percent: 0,
        proposed_budget_total: 1250000,
        approved_budget_total: 0,
        active_budget_version: 1,
        is_archived: false,
        created_by: 'USR-DEMO-KEIM1',
        submitted_at: now,
        created_at: now,
        updated_at: now
      }
    ];
    inserted.programs = insertMissingRows(ss, Schema.SHEETS.PROGRAMS, demoPrograms, 'id');

    inserted.program_supporting_divisions = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_SUPPORTING_DIVISIONS,
      [
        { id: 'PSD-DEMO-001', program_id: 'PRG-DEMO-001', division_id: Config.DIVISIONS.MUDA_MUDI, created_at: now },
        { id: 'PSD-DEMO-002', program_id: 'PRG-DEMO-002', division_id: Config.DIVISIONS.PENEROBOS, created_at: now }
      ],
      'id'
    );

    inserted.program_members = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_MEMBERS,
      [
        { id: 'PMB-DEMO-001', program_id: 'PRG-DEMO-001', user_id: '', member_name: 'Hendra Wijaya', role_in_program: 'Perlengkapan', created_at: now },
        { id: 'PMB-DEMO-002', program_id: 'PRG-DEMO-002', user_id: '', member_name: 'Farhan N.', role_in_program: 'Koordinator Acara', created_at: now }
      ],
      'id'
    );

    inserted.program_budgets = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_BUDGETS,
      [
        { id: 'BDG-DEMO-001', program_id: 'PRG-DEMO-001', budget_version: 1, revision_id: '', item_name: 'Konsumsi', description: 'Snack & makan siang 350 peserta', quantity: 350, unit: 'paket', unit_price: 15000, total_amount: 5250000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-002', program_id: 'PRG-DEMO-001', budget_version: 1, revision_id: '', item_name: 'Perlengkapan', description: 'Sewa sound system & tenda', quantity: 1, unit: 'paket', unit_price: 1750000, total_amount: 1750000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-003', program_id: 'PRG-DEMO-001', budget_version: 1, revision_id: '', item_name: 'Dokumentasi', description: 'Foto, video, dan spanduk', quantity: 1, unit: 'paket', unit_price: 500000, total_amount: 500000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-004', program_id: 'PRG-DEMO-002', budget_version: 1, revision_id: '', item_name: 'Konsumsi', description: 'Konsumsi 2 hari 80 peserta', quantity: 80, unit: 'orang', unit_price: 45000, total_amount: 3600000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-005', program_id: 'PRG-DEMO-002', budget_version: 1, revision_id: '', item_name: 'Transportasi', description: 'Sewa 2 bus pulang-pergi', quantity: 2, unit: 'unit', unit_price: 1200000, total_amount: 2400000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-006', program_id: 'PRG-DEMO-002', budget_version: 1, revision_id: '', item_name: 'Perlengkapan', description: 'Tenda, P3K, dan outbound', quantity: 1, unit: 'paket', unit_price: 2000000, total_amount: 2000000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-007', program_id: 'PRG-DEMO-003', budget_version: 1, revision_id: '', item_name: 'Konsumsi', description: 'Konsumsi 30 peserta', quantity: 30, unit: 'orang', unit_price: 35000, total_amount: 1050000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-008', program_id: 'PRG-DEMO-003', budget_version: 1, revision_id: '', item_name: 'Cetak Modul', description: 'Buku panduan kurikulum PPG', quantity: 30, unit: 'eksemplar', unit_price: 40000, total_amount: 1200000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-009', program_id: 'PRG-DEMO-003', budget_version: 1, revision_id: '', item_name: 'Narasumber', description: 'Transportasi pemateri', quantity: 2, unit: 'orang', unit_price: 500000, total_amount: 1000000, is_active: true, created_at: now, updated_at: now },
        { id: 'BDG-DEMO-010', program_id: 'PRG-DEMO-004', budget_version: 1, revision_id: '', item_name: 'Konsumsi', description: 'Konsumsi rapat pengurus', quantity: 25, unit: 'paket', unit_price: 50000, total_amount: 1250000, is_active: true, created_at: now, updated_at: now }
      ],
      'id'
    );

    inserted.program_approvals = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_APPROVALS,
      [
        { id: 'APR-DEMO-001', program_id: 'PRG-DEMO-001', decider_user_id: 'USR-DEMO-KEIM1', decision: 'Disetujui', note: 'Disetujui penuh untuk pembinaan jamaah.', status_before: 'Diajukan', status_after: 'Disetujui', decided_at: now },
        { id: 'APR-DEMO-002', program_id: 'PRG-DEMO-002', decider_user_id: 'USR-DEMO-KEIM1', decision: 'Disetujui', note: 'Disetujui, perhatikan aspek keselamatan kegiatan.', status_before: 'Diajukan', status_after: 'Disetujui', decided_at: now }
      ],
      'id'
    );

    inserted.budget_reviews = insertMissingRows(
      ss,
      Schema.SHEETS.BUDGET_REVIEWS,
      [
        { id: 'BRV-DEMO-001', program_id: 'PRG-DEMO-001', budget_version: 1, reviewer_user_id: 'USR-DEMO-KEU', review_status: Config.REVIEW_STATUS.SUDAH_DIPERIKSA, note: 'Rincian harga wajar sesuai standar.', reviewed_at: now }
      ],
      'id'
    );

    inserted.budget_revisions = insertMissingRows(
      ss,
      Schema.SHEETS.BUDGET_REVISIONS,
      [
        {
          id: 'REV-DEMO-001',
          program_id: 'PRG-DEMO-002',
          from_version: 1,
          to_version: 2,
          reason: 'Peserta bertambah dari 80 menjadi 100 orang sehingga perlu penyesuaian konsumsi.',
          old_total_amount: 8000000,
          new_total_amount: 8900000,
          proposed_items_json: JSON.stringify([
            { item_name: 'Konsumsi', description: 'Konsumsi 2 hari 100 peserta', quantity: 100, unit: 'orang', unit_price: 45000, total_amount: 4500000 },
            { item_name: 'Transportasi', description: 'Sewa 2 bus pulang-pergi', quantity: 2, unit: 'unit', unit_price: 1200000, total_amount: 2400000 },
            { item_name: 'Perlengkapan', description: 'Tenda, P3K, dan outbound', quantity: 1, unit: 'paket', unit_price: 2000000, total_amount: 2000000 }
          ]),
          status: Config.REVISION_STATUS.MENUNGGU,
          requested_by: 'USR-DEMO-MM',
          requested_at: now,
          updated_at: now
        }
      ],
      'id'
    );

    inserted.budget_transactions = insertMissingRows(
      ss,
      Schema.SHEETS.BUDGET_TRANSACTIONS,
      [
        { id: 'TRX-DEMO-001', program_id: 'PRG-DEMO-001', budget_item_id: 'BDG-DEMO-001', budget_item_name_snapshot: 'Konsumsi', transaction_date: year + '-02-28', amount: 5100000, description: 'Pelunasan katering 340 peserta', attachment_id: '', recorded_by: 'USR-DEMO-KEU', created_at: now, updated_at: now },
        { id: 'TRX-DEMO-002', program_id: 'PRG-DEMO-001', budget_item_id: 'BDG-DEMO-002', budget_item_name_snapshot: 'Perlengkapan', transaction_date: year + '-03-02', amount: 1700000, description: 'Sewa sound system & tenda utama', attachment_id: '', recorded_by: 'USR-DEMO-KEU', created_at: now, updated_at: now },
        { id: 'TRX-DEMO-003', program_id: 'PRG-DEMO-002', budget_item_id: 'BDG-DEMO-005', budget_item_name_snapshot: 'Transportasi', transaction_date: year + '-05-15', amount: 1200000, description: 'DP sewa 2 unit bus pariwisata', attachment_id: '', recorded_by: 'USR-DEMO-KEU', created_at: now, updated_at: now }
      ],
      'id'
    );

    inserted.program_progress = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_PROGRESS,
      [
        { id: 'PRL-DEMO-001', program_id: 'PRG-DEMO-001', status: Config.PROGRAM_STATUS.SELESAI, progress_percent: 100, note: 'Pengajian terlaksana lancar dengan 340 peserta.', obstacle: 'Hujan ringan saat pembukaan namun terkendali.', attachment_id: '', updated_by: 'USR-DEMO-PEN', recorded_at: now },
        { id: 'PRL-DEMO-002', program_id: 'PRG-DEMO-002', status: Config.PROGRAM_STATUS.BERLANGSUNG, progress_percent: 65, note: 'Survei lokasi selesai dan DP bus sudah dibayar.', obstacle: 'Lonjakan peserta — mengajukan revisi anggaran.', attachment_id: '', updated_by: 'USR-DEMO-MM', recorded_at: now }
      ],
      'id'
    );

    inserted.program_evaluations = insertMissingRows(
      ss,
      Schema.SHEETS.PROGRAM_EVALUATIONS,
      [
        {
          id: 'EVL-DEMO-001',
          program_id: 'PRG-DEMO-001',
          evaluation_status: Config.EVALUATION_STATUS.SELESAI,
          execution_result: 'Pengajian berjalan tertib dengan kehadiran 340 jamaah (97%).',
          targets_achieved: 'Kehadiran melampaui 85% dan efisiensi anggaran tercapai.',
          targets_not_achieved: 'Distribusi ringkasan materi cetak terlambat 15 menit.',
          obstacles: 'Antrean parkir singkat karena hujan ringan.',
          recommendations: 'Tambahkan petugas parkir dari Muda-mudi dan materi QR digital.',
          total_realization_snapshot: 6800000,
          attachment_id: '',
          filled_by: 'USR-DEMO-PEN',
          created_at: now,
          updated_at: now
        }
      ],
      'id'
    );

    var summary = {
      demoPasswordNote: 'Password demo untuk 6 akun contoh: ' + demoPass,
      inserted: inserted,
      completedAt: now
    };
    Logger.log('[Seed Demo] Selesai: ' + JSON.stringify(summary));
    return summary;
  }

  return {
    run: run,
    runDemo: runDemo
  };
})();

/**
 * Entry point top-level untuk mengisi data master wajib dari Apps Script Editor.
 * @param {Object=} options
 * @returns {Object}
 */
function seedProgsholData(options) {
  return Seed.run(options);
}

/**
 * Entry point top-level opsional untuk mengisi data contoh (Demo / UAT).
 * @param {Object=} options
 * @returns {Object}
 */
function seedProgsholDemoData(options) {
  return Seed.runDemo(options);
}

/**
 * Alias kompatibilitas dengan nama awal.
 * @param {Object=} options
 * @returns {Object}
 */
function seedWorkPlanData(options) {
  return Seed.run(options);
}
