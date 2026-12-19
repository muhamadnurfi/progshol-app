const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { renderGasTemplate } = require('../scripts/preview-server');

const ROOT = path.resolve(__dirname, '..');

function createFullSystemEnv() {
  const props = new Map();
  const spreadsheets = new Map();
  const folders = new Map();
  const cacheStore = new Map();
  let idCounter = 1;

  function makeSheet(name) {
    const rows = [];
    let frozenRows = 0;
    return {
      _rows: rows,
      getName: () => name,
      getLastRow: () => {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i] && rows[i].some((v) => v !== '' && v !== null && v !== undefined)) {
            return i + 1;
          }
        }
        return 0;
      },
      getMaxRows: () => Math.max(rows.length, frozenRows + 1),
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      getFrozenRows: () => frozenRows,
      setFrozenRows: (n) => { frozenRows = Number(n) || 0; },
      deleteRow: (rowNum) => {
        const maxRows = Math.max(rows.length, frozenRows + 1);
        if (frozenRows > 0 && maxRows - 1 <= frozenRows) {
          throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
        }
        rows.splice(rowNum - 1, 1);
      },
      getRange: (startRow, startCol, numRows, numCols) => ({
        getValues: () => {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const row = rows[startRow - 1 + r] || [];
            const slice = [];
            for (let c = 0; c < numCols; c++) {
              slice.push(row[startCol - 1 + c] !== undefined ? row[startCol - 1 + c] : '');
            }
            out.push(slice);
          }
          return out;
        },
        setValues: (matrix) => {
          for (let r = 0; r < matrix.length; r++) {
            const targetRowIdx = startRow - 1 + r;
            while (rows.length <= targetRowIdx) rows.push([]);
            for (let c = 0; c < matrix[r].length; c++) {
              rows[targetRowIdx][startCol - 1 + c] = matrix[r][c];
            }
          }
        },
        setFontWeight: () => {},
        setBackground: () => {},
        setFontColor: () => {}
      })
    };
  }

  function makeSpreadsheet(name) {
    const id = 'SS-' + idCounter++;
    const sheetList = [makeSheet('Sheet1')];
    const ss = {
      getId: () => id,
      getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id,
      getSheets: () => sheetList.slice(),
      getSheetByName: (n) => sheetList.find((s) => s.getName() === n) || null,
      insertSheet: (n) => {
        const s = makeSheet(n);
        sheetList.push(s);
        return s;
      },
      deleteSheet: (sheetObj) => {
        const idx = sheetList.indexOf(sheetObj);
        if (idx !== -1) sheetList.splice(idx, 1);
      }
    };
    spreadsheets.set(id, ss);
    return ss;
  }

  function makeFolder(name) {
    const id = 'FLD-' + idCounter++;
    const children = [];
    const files = [];
    const folder = {
      _files: files,
      getId: () => id,
      getName: () => name,
      getUrl: () => 'https://drive.google.com/drive/folders/' + id,
      getFoldersByName: (target) => {
        const matches = children.filter((c) => c.getName() === target);
        let idx = 0;
        return { hasNext: () => idx < matches.length, next: () => matches[idx++] };
      },
      createFolder: (childName) => {
        const child = makeFolder(childName);
        children.push(child);
        return child;
      },
      createFile: (blob) => {
        const fid = 'DRV-' + idCounter++;
        const fileObj = {
          getId: () => fid,
          getName: () => blob._name,
          getUrl: () => 'https://drive.google.com/file/d/' + fid
        };
        files.push(fileObj);
        return fileObj;
      }
    };
    folders.set(id, folder);
    return folder;
  }

  function makeBlob(data, mimeType, name) {
    const bytes = typeof data === 'string' ? Array.from(Buffer.from(data, 'utf8')) : data;
    const blob = {
      _name: name,
      _mime: mimeType,
      _bytes: bytes,
      setName: (n) => { blob._name = n; return blob; },
      getBytes: () => blob._bytes,
      getAs: (targetMime) => makeBlob('%PDF-1.4\n' + String(data), targetMime, blob._name)
    };
    return blob;
  }

  const sandbox = {
    Logger: { log: () => {} },
    Session: {
      getScriptTimeZone: () => 'Asia/Jakarta',
      getEffectiveUser: () => ({ getEmail: () => 'owner.pribadi@gmail.com' })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v))
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => cacheStore.set(k, String(v)),
        remove: (k) => cacheStore.delete(k),
        removeAll: (keys) => keys.forEach((k) => cacheStore.delete(k))
      })
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} })
    },
    SpreadsheetApp: {
      create: (name) => makeSpreadsheet(name),
      openById: (id) => spreadsheets.get(id)
    },
    DriveApp: {
      createFolder: (name) => makeFolder(name),
      getFolderById: (id) => folders.get(id)
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, _tz, fmt) => {
        const iso = new Date(d).toISOString();
        if (fmt === 'yyyy-MM-dd') return iso.substring(0, 10);
        if (fmt === 'yyyyMMdd_HHmmss') return '20261218_162500';
        return iso;
      },
      computeDigest: (_alg, input) => {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Decode: (b64) => Array.from(Buffer.from(b64, 'base64')),
      base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
      newBlob: (data, mimeType, name) => makeBlob(data, mimeType, name)
    },
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    Math,
    Error
  };

  const ctx = vm.createContext(sandbox);
  const allGsFiles = [
    'src/Backend/Config.gs',
    'src/Backend/Response.gs',
    'src/Backend/Utils.gs',
    'src/Backend/Environment.gs',
    'src/Database/Schema.gs',
    'src/Database/Setup.gs',
    'src/Database/Seed.gs',
    'src/Backend/Database.gs',
    'src/Database/DevTools.gs',
    'src/Modules/Users/UserRepository.gs',
    'src/Backend/Authorization.gs',
    'src/Modules/Audit/AuditService.gs',
    'src/Backend/Auth.gs',
    'src/Modules/Users/UserService.gs',
    'src/Modules/Programs/ProgramValidation.gs',
    'src/Modules/Programs/ProgramRepository.gs',
    'src/Modules/Programs/ProgramService.gs',
    'src/Modules/Approvals/ApprovalService.gs',
    'src/Modules/Budgets/BudgetService.gs',
    'src/Modules/Budgets/BudgetRevisionService.gs',
    'src/Modules/Finance/FinanceService.gs',
    'src/Modules/Monitoring/MonitoringService.gs',
    'src/Modules/Evaluations/EvaluationService.gs',
    'src/Modules/Dashboard/DashboardService.gs',
    'src/Modules/Reports/ReportService.gs',
    'src/Backend/Code.gs'
  ];

  for (const rel of allGsFiles) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }

  // Inisialisasi default environment untuk pengujian E2E
  vm.runInContext("initProgsholEnvironment('development')", ctx);

  return { ctx, cacheStore, props };
}

test('E2E Lengkap (18 Acceptance Criteria PRD Bagian 12): Setup -> Seed -> Siklus Program -> Evaluasi -> Laporan -> Audit', () => {
  const { ctx } = createFullSystemEnv();

  // 1. Setup & Master Seed (otomatis memakai email pribadi pemilik script)
  const setup = vm.runInContext('setupProgsholDatabase()', ctx);
  assert.equal(setup.sheets.createdSheets.length, 19);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);
  assert.equal(seed.adminEmail, 'owner.pribadi@gmail.com');
  assert.ok(seed.generatedAdminPassword);

  // 2. Admin login pertama -> must_change_password === true -> ganti password
  const admLogin = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' })`,
    ctx
  );
  assert.equal(admLogin.ok, true);
  assert.equal(admLogin.data.user.must_change_password, true);
  const admToken = admLogin.data.token;

  const chg = vm.runInContext(
    `apiDispatch('auth.changePassword', { currentPassword: '${seed.generatedAdminPassword}', newPassword: 'AdminBaru2026!' }, '${admToken}')`,
    ctx
  );
  assert.equal(chg.ok, true);

  // 3. Admin membuat akun tiap role (2 Keimaman, 1 Keuangan, 1 Penerobos, 1 PPG) & arsip tahun 2025
  const createAccounts = [
    { full_name: 'Keimaman Satu', email: 'k1@progshol.org', password: 'Password123!', role_code: 'KEIMAMAN' },
    { full_name: 'Keimaman Dua', email: 'k2@progshol.org', password: 'Password123!', role_code: 'KEIMAMAN' },
    { full_name: 'Bendahara', email: 'keu@progshol.org', password: 'Password123!', role_code: 'KEUANGAN' },
    { full_name: 'Ketua Penerobos', email: 'pen@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PENEROBOS' },
    { full_name: 'Ketua PPG', email: 'ppg@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }
  ];
  for (const acc of createAccounts) {
    const r = vm.runInContext(`apiDispatch('users.create', ${JSON.stringify(acc)}, '${admToken}')`, ctx);
    assert.equal(r.ok, true, `Gagal buat user ${acc.email}: ${JSON.stringify(r.error)}`);
  }
  const wy2025 = vm.runInContext(`apiDispatch('workYears.create', { year: 2025, is_active: false }, '${admToken}')`, ctx);
  assert.equal(wy2025.ok, true);

  const k1Token = vm.runInContext("apiDispatch('auth.login', { email: 'k1@progshol.org', password: 'Password123!' }).data.token", ctx);
  const k2Token = vm.runInContext("apiDispatch('auth.login', { email: 'k2@progshol.org', password: 'Password123!' }).data.token", ctx);
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keu@progshol.org', password: 'Password123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'pen@progshol.org', password: 'Password123!' }).data.token", ctx);
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'ppg@progshol.org', password: 'Password123!' }).data.token", ctx);

  // 4. Penerobos buat Draft -> Ajukan -> Keimaman minta Revisi -> Perbaiki -> Ajukan Kembali -> Disetujui
  const prg = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Pengajian Akbar E2E',
      description: 'Pengajian gabungan akhir tahun',
      objective: 'Silaturahmi jamaah',
      start_date: '2026-11-01',
      end_date: '2026-12-20',
      pic_name: 'Ketua Penerobos',
      supporting_division_ids: ['DIV-MUDA-MUDI'],
      members: ['Staf 1', 'Staf 2'],
      budgets: [
        { item_name: 'Konsumsi', description: 'Snack', quantity: 200, unit: 'paket', unit_price: 10000 },
        { item_name: 'Sound System', description: 'Sewa', quantity: 1, unit: 'paket', unit_price: 1000000 }
      ],
      submitNow: true
    }, '${penToken}')
  `, ctx);
  assert.equal(prg.ok, true);
  assert.equal(prg.data.proposed_budget_total, 3000000);
  const prgId = prg.data.id;

  const revReq = vm.runInContext(`apiDispatch('approvals.decide', { program_id: '${prgId}', decision: 'Revisi', note: 'Tambahkan dokumentasi.' }, '${k1Token}')`, ctx);
  assert.equal(revReq.ok, true);

  const resub = vm.runInContext(`
    apiDispatch('programs.update', {
      id: '${prgId}',
      budgets: [
        { item_name: 'Konsumsi', description: 'Snack', quantity: 200, unit: 'paket', unit_price: 10000 },
        { item_name: 'Sound System', description: 'Sewa', quantity: 1, unit: 'paket', unit_price: 1000000 },
        { item_name: 'Dokumentasi', description: 'Foto & spanduk', quantity: 1, unit: 'paket', unit_price: 500000 }
      ],
      submitNow: true
    }, '${penToken}')
  `, ctx);
  assert.equal(resub.ok, true);
  assert.equal(resub.data.proposed_budget_total, 3500000);

  const approved = vm.runInContext(`apiDispatch('approvals.decide', { program_id: '${prgId}', decision: 'Disetujui', note: 'Siap dilaksanakan.' }, '${k1Token}')`, ctx);
  assert.equal(approved.ok, true);
  assert.equal(approved.data.program.approved_budget_total, 3500000);

  // 5. Pengajuan internal Keimaman 1 -> BR-06 blokir k1 -> disetujui k2
  const prgK1 = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Rakor Keimaman',
      description: 'Evaluasi internal',
      start_date: '2026-12-01',
      end_date: '2026-12-10',
      pic_name: 'Keimaman Satu',
      budgets: [{ item_name: 'Konsumsi', quantity: 10, unit: 'paket', unit_price: 50000 }],
      submitNow: true
    }, '${k1Token}')
  `, ctx);
  assert.equal(prgK1.ok, true);
  assert.equal(
    vm.runInContext(`apiDispatch('approvals.decide', { program_id: '${prgK1.data.id}', decision: 'Disetujui', note: 'Self' }, '${k1Token}')`, ctx).error.code,
    'FORBIDDEN'
  );
  assert.equal(
    vm.runInContext(`apiDispatch('approvals.decide', { program_id: '${prgK1.data.id}', decision: 'Disetujui', note: 'Peer OK' }, '${k2Token}')`, ctx).ok,
    true
  );

  // 6. Keuangan memeriksa anggaran & mencatat realisasi
  const finRev = vm.runInContext(`apiDispatch('finance.submitReview', { program_id: '${prgId}', review_status: 'Sudah Diperiksa', note: 'Anggaran wajar.' }, '${keuToken}')`, ctx);
  assert.equal(finRev.ok, true);

  const firstBudgetId = approved.data.program.budgets[0].id;
  const trx = vm.runInContext(`
    apiDispatch('finance.transactions.record', {
      program_id: '${prgId}',
      budget_item_id: '${firstBudgetId}',
      transaction_date: '2026-11-15',
      amount: 1900000,
      description: 'Konsumsi 200 paket'
    }, '${keuToken}')
  `, ctx);
  assert.equal(trx.ok, true);
  assert.equal(trx.data.budget_summary.remaining_budget, 1600000);

  // 7. Revisi anggaran oleh Penerobos -> disetujui Keimaman -> versi 2 aktif (4.000.000) & Keuangan perlu periksa ulang
  const bRev = vm.runInContext(`
    apiDispatch('budgetRevisions.request', {
      program_id: '${prgId}',
      reason: 'Tambahan tenda hujan',
      items: [
        { item_name: 'Konsumsi', quantity: 200, unit: 'paket', unit_price: 10000 },
        { item_name: 'Sound & Tenda', quantity: 1, unit: 'paket', unit_price: 1500000 },
        { item_name: 'Dokumentasi', quantity: 1, unit: 'paket', unit_price: 500000 }
      ]
    }, '${penToken}')
  `, ctx);
  assert.equal(bRev.ok, true);
  const bRevApr = vm.runInContext(`apiDispatch('budgetRevisions.decide', { revision_id: '${bRev.data.id}', decision: 'Disetujui', note: 'Disetujui.' }, '${k1Token}')`, ctx);
  assert.equal(bRevApr.ok, true);
  assert.equal(bRevApr.data.budget.summary.approved_total, 4000000);

  // 8. Monitoring progres 50% -> 100% (Selesai) -> Evaluasi
  assert.equal(
    vm.runInContext(`apiDispatch('monitoring.updateProgress', { program_id: '${prgId}', progress_percent: 50, note: 'Persiapan setengah jalan' }, '${penToken}')`, ctx).ok,
    true
  );
  assert.equal(
    vm.runInContext(`apiDispatch('monitoring.updateProgress', { program_id: '${prgId}', progress_percent: 100, note: 'Selesai terlaksana' }, '${penToken}')`, ctx).data.program.status,
    'Selesai'
  );
  const ev = vm.runInContext(`
    apiDispatch('evaluations.save', {
      program_id: '${prgId}',
      evaluation_status: 'Selesai Dievaluasi',
      execution_result: 'Berjalan lancar dan khidmat.',
      targets_achieved: '200 jamaah hadir.',
      recommendations: 'Pertahankan jadwal pagi.'
    }, '${penToken}')
  `, ctx);
  assert.equal(ev.ok, true);
  assert.equal(ev.data.evaluation.total_realization_snapshot, 1900000);

  // 9. Laporan & Ekspor CSV/PDF + Audit Log
  const expCsv = vm.runInContext(`apiDispatch('reports.export', { report_type: 'budgets', format: 'csv', save_to_drive: true }, '${k1Token}')`, ctx);
  assert.equal(expCsv.ok, true);
  assert.ok(expCsv.data.drive.drive_file_id.startsWith('DRV-'));

  const expPdf = vm.runInContext(`apiDispatch('reports.export', { report_type: 'evaluations', format: 'pdf', save_to_drive: true }, '${k1Token}')`, ctx);
  assert.equal(expPdf.ok, true);
  assert.ok(expPdf.data.base64_data.length > 20);

  const audits = vm.runInContext(`apiDispatch('audit.list', { limit: 100 }, '${admToken}')`, ctx);
  assert.equal(audits.ok, true);
  assert.ok(audits.data.length >= 12);

  // 10. Integrasi app.bootstrap -> Frontend hydrateFromBootstrap & isolasi keamanan PPG!
  const admBoot = vm.runInContext(`apiDispatch('app.bootstrap', {}, '${admToken}')`, ctx);
  const ppgBoot = vm.runInContext(`apiDispatch('app.bootstrap', {}, '${ppgToken}')`, ctx);

  assert.equal(admBoot.ok, true);
  assert.equal(admBoot.data.programs.length, 2);
  assert.equal(admBoot.data.users.length, 6);
  assert.ok(admBoot.data.health.databaseReady);

  // PPG (User Divisi) TIDAK boleh menerima program Penerobos/Keimaman, daftar users, atau auditLogs
  assert.equal(ppgBoot.ok, true);
  assert.equal(ppgBoot.data.programs.length, 0);
  assert.equal(ppgBoot.data.users.length, 0);
  assert.equal(ppgBoot.data.auditLogs.length, 0);
  assert.equal(ppgBoot.data.health, null);

  // Pastikan payload app.bootstrap berhasil di-hydrate oleh kode Frontend Components.html
  const html = renderGasTemplate(path.join(ROOT, 'src', 'Frontend', 'Index.html'), {
    appName: 'Progshol',
    appVersion: '1.0.0-rc1',
    stage: 'Stage 14'
  });
  const feSandbox = {
    window: {},
    document: { readyState: 'loading', addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console, setTimeout: () => 0, Number, String, Array, Object, Date, Math, Promise, Error
  };
  feSandbox.window = feSandbox;
  const feCtx = vm.createContext(feSandbox);
  const regex = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    if (m[1].trim()) vm.runInContext(m[1], feCtx);
  }
  const hydratedUser = vm.runInContext(`window.WorkPlan.mockStore.hydrateFromBootstrap(${JSON.stringify(admBoot.data)})`, feCtx);
  assert.equal(hydratedUser.role, 'ADMIN');
  assert.equal(vm.runInContext('window.WorkPlan.mockStore.data.programs.length', feCtx), 2);
  assert.equal(vm.runInContext('window.WorkPlan.mockStore.data.users.length', feCtx), 6);
});

test('Uji Keamanan: anti role-spoofing, token palsu, dan proteksi append-only audit_logs', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);
  const admToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' }).data.token`,
    ctx
  );
  vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Staf PPG', email: 'staf@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${admToken}')`,
    ctx
  );
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'staf@progshol.org', password: 'Password123!' }).data.token", ctx);

  // 1. Token palsu selalu ditolak UNAUTHORIZED
  const fakeTok = vm.runInContext("apiDispatch('app.bootstrap', {}, 'TOKEN_PALSU_12345')", ctx);
  assert.equal(fakeTok.ok, false);
  assert.equal(fakeTok.error.code, 'UNAUTHORIZED');

  // 2. Role spoofing di payload diabaikan backend (BR-19)
  const spoofAdmin = vm.runInContext(
    `apiDispatch('users.list', { role: 'ADMIN', role_code: 'ADMIN', is_admin: true }, '${ppgToken}')`,
    ctx
  );
  assert.equal(spoofAdmin.ok, false);
  assert.equal(spoofAdmin.error.code, 'FORBIDDEN');

  // 3. Upaya memanipulasi audit_logs ditolak FORBIDDEN
  const firstAuditId = vm.runInContext("Database.getAll('audit_logs')[0].id", ctx);
  assert.throws(
    () => vm.runInContext(`Database.updateById('audit_logs', '${firstAuditId}', { action: 'HAPUS_JEJAK' })`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );
});

test('Regresi GAS Date Serialization: objek Date dari Google Sheets dinormalisasi ke string agar google.script.run tidak mengembalikan null', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  // Simulasikan Google Sheets mengubah kolom tanggal/timestamp menjadi instance Date saat dibaca
  const normalized = vm.runInContext(`
    var row = Schema.toRowArray('programs', {
      id: 'PRG-DATE-1',
      work_year_id: 'WY-2026',
      division_id: 'DIV-PPG',
      name: 'Uji Tanggal Sheets',
      start_date: new Date('2026-05-10T00:00:00Z'),
      end_date: new Date('2026-05-20T00:00:00Z'),
      pic_name: 'PIC',
      status: 'Draft',
      created_by: 'USR-1',
      created_at: new Date('2026-05-01T08:00:00Z')
    });
    Schema.fromRowArray('programs', row);
  `, ctx);

  assert.equal(typeof normalized.start_date, 'string');
  assert.equal(normalized.start_date, '2026-05-10');
  assert.equal(typeof normalized.end_date, 'string');
  assert.equal(normalized.end_date, '2026-05-20');
  assert.equal(typeof normalized.created_at, 'string');

  // Login + includeBootstrap (1 round-trip) harus langsung mengembalikan bootstrap tanpa Date object
  const login = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}', includeBootstrap: true })`,
    ctx
  );
  assert.equal(login.ok, true);
  assert.ok(login.data.bootstrap);
  assert.equal(typeof login.data.bootstrap.workYears[0].start_date, 'string');
  assert.equal(login.data.bootstrap.divisions.length, 5);
});

test('Regresi 1a: Session login tetap valid saat CacheService ter-evict (reload tidak auto-logout) dan berakhir saat logout', () => {
  const { ctx, cacheStore } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const login = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' })`,
    ctx
  );
  assert.equal(login.ok, true);
  const token = login.data.token;

  // Simulasikan eviction CacheService + cold-start runtime GAS (memorySessions kosong)
  cacheStore.clear();
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'src/Backend/Auth.gs'), 'utf8'),
    ctx,
    { filename: 'src/Backend/Auth.gs' }
  );
  vm.runInContext('Auth.registerRoutes(ApiRouter)', ctx);

  // Sesi harus tetap dipulihkan dari ScriptProperties tanpa auto-logout
  const restored = vm.runInContext(`apiDispatch('app.bootstrap', { fresh: true }, '${token}')`, ctx);
  assert.equal(restored.ok, true);
  assert.equal(restored.data.user.email, 'owner.pribadi@gmail.com');

  // Logout eksplisit harus menghapus sesi di CacheService dan ScriptProperties
  const out = vm.runInContext(`apiDispatch('auth.logout', {}, '${token}')`, ctx);
  assert.equal(out.ok, true);
  const afterOut = vm.runInContext(`apiDispatch('app.bootstrap', { fresh: true }, '${token}')`, ctx);
  assert.equal(afterOut.ok, false);
  assert.equal(afterOut.error.code, 'UNAUTHORIZED');
});

test('Regresi 1b: Persetujuan Keimaman langsung tersinkron ke User Divisi melalui app.bootstrap({ fresh: true })', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const admToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' }).data.token`,
    ctx
  );
  vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Keimaman', email: 'k@progshol.org', password: 'Password123!', role_code: 'KEIMAMAN' }, '${admToken}')`,
    ctx
  );
  vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Divisi Penerobos', email: 'p@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PENEROBOS' }, '${admToken}')`,
    ctx
  );

  const kToken = vm.runInContext("apiDispatch('auth.login', { email: 'k@progshol.org', password: 'Password123!' }).data.token", ctx);
  const pToken = vm.runInContext("apiDispatch('auth.login', { email: 'p@progshol.org', password: 'Password123!' }).data.token", ctx);

  // User Divisi mengajukan program
  const created = vm.runInContext(
    `apiDispatch('programs.create', {
      name: 'Kajian Sinkronisasi',
      description: 'Uji sinkronisasi real-time',
      start_date: '2026-07-01',
      end_date: '2026-07-10',
      pic_name: 'Divisi Penerobos',
      budgets: [{ item_name: 'Konsumsi', quantity: 10, unit: 'paket', unit_price: 25000 }],
      submitNow: true
    }, '${pToken}')`,
    ctx
  );
  assert.equal(created.ok, true);
  const prgId = created.data.id;

  // Bootstrap awal User Divisi -> Diajukan
  const beforeSync = vm.runInContext(`apiDispatch('app.bootstrap', { fresh: true }, '${pToken}')`, ctx);
  assert.equal(beforeSync.data.programs.find((p) => p.id === prgId).status, 'Diajukan');

  // Keimaman menyetujui program
  const approved = vm.runInContext(
    `apiDispatch('approvals.decide', { program_id: '${prgId}', decision: 'Disetujui', note: 'Disetujui' }, '${kToken}')`,
    ctx
  );
  assert.equal(approved.ok, true);

  // User Divisi melakukan sinkronisasi bootstrap fresh -> langsung melihat status Disetujui
  const afterSync = vm.runInContext(`apiDispatch('app.bootstrap', { fresh: true }, '${pToken}')`, ctx);
  assert.equal(afterSync.ok, true);
  const syncedPrg = afterSync.data.programs.find((p) => p.id === prgId);
  assert.equal(syncedPrg.status, 'Disetujui');
  assert.equal(syncedPrg.approved_budget_total, 250000);
});

test('Regresi 2: Update Program Draft pada sheet dengan frozen header row berhasil, mempertahankan ID, dan tidak membuat duplikat', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const admToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' }).data.token`,
    ctx
  );
  vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Pengurus PPG', email: 'ppg@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${admToken}')`,
    ctx
  );
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'ppg@progshol.org', password: 'Password123!' }).data.token", ctx);

  // Buat 1 program Draft dengan tepat 1 supporting div, 1 member, 1 budget (menguji batas frozen row = 1, maxRows = 2)
  const draft = vm.runInContext(
    `apiDispatch('programs.create', {
      name: 'Draft Awal PPG',
      description: 'Deskripsi awal',
      start_date: '2026-08-01',
      end_date: '2026-08-15',
      pic_name: 'Pengurus PPG',
      supporting_division_ids: ['DIV-PENEROBOS'],
      members: ['Anggota A'],
      budgets: [{ item_name: 'Snack', description: 'Awal', quantity: 10, unit: 'kotak', unit_price: 10000 }],
      submitNow: false
    }, '${ppgToken}')`,
    ctx
  );
  assert.equal(draft.ok, true);
  const draftId = draft.data.id;
  assert.equal(draft.data.status, 'Draft');

  // Update Draft (termasuk format tanggal ISO & perubahan komponen anggaran)
  const updated = vm.runInContext(
    `apiDispatch('programs.update', {
      id: '${draftId}',
      name: 'Draft PPG Diperbarui',
      description: 'Deskripsi setelah revisi draft',
      start_date: '2026-08-05T00:00:00.000Z',
      end_date: '2026-08-20',
      pic_name: 'Nurul Aini',
      supporting_division_ids: ['DIV-MUDA-MUDI'],
      members: ['Anggota B', 'Anggota C'],
      budgets: [
        { item_name: 'Snack Baru', description: 'Revisi', quantity: 20, unit: 'kotak', unit_price: 15000 },
        { item_name: 'Perlengkapan', description: 'ATK', quantity: 1, unit: 'paket', unit_price: 200000 }
      ],
      submitNow: false
    }, '${ppgToken}')`,
    ctx
  );
  assert.equal(updated.ok, true, updated.error ? updated.error.message : '');
  assert.equal(updated.data.id, draftId, 'ID program tidak boleh berubah saat update Draft');
  assert.equal(updated.data.status, 'Draft');
  assert.equal(updated.data.name, 'Draft PPG Diperbarui');
  assert.equal(updated.data.start_date, '2026-08-05');
  assert.equal(updated.data.proposed_budget_total, 500000);
  assert.equal(updated.data.budgets.length, 2);

  // Verifikasi tidak ada record duplikat di Google Sheets
  const allPrograms = vm.runInContext("Database.getAll('programs', { bypassCache: true })", ctx);
  assert.equal(allPrograms.length, 1);
  assert.equal(allPrograms[0].id, draftId);
  assert.equal(allPrograms[0].name, 'Draft PPG Diperbarui');
});

test('Regresi P0 & P1: Budget is_active guard, Evaluation preserve attachment_id, Data Version Stamp sync, O(1) audit insert, nested redaction & anti CSV injection', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const admToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' }).data.token`,
    ctx
  );
  vm.runInContext(`apiDispatch('users.create', { full_name: 'Keimaman', email: 'k@progshol.org', password: 'Password123!', role_code: 'KEIMAMAN' }, '${admToken}')`, ctx);
  vm.runInContext(`apiDispatch('users.create', { full_name: 'Keuangan', email: 'f@progshol.org', password: 'Password123!', role_code: 'KEUANGAN' }, '${admToken}')`, ctx);
  vm.runInContext(`apiDispatch('users.create', { full_name: 'Penerobos', email: 'p@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PENEROBOS' }, '${admToken}')`, ctx);

  const kToken = vm.runInContext("apiDispatch('auth.login', { email: 'k@progshol.org', password: 'Password123!' }).data.token", ctx);
  const fToken = vm.runInContext("apiDispatch('auth.login', { email: 'f@progshol.org', password: 'Password123!' }).data.token", ctx);
  const pToken = vm.runInContext("apiDispatch('auth.login', { email: 'p@progshol.org', password: 'Password123!' }).data.token", ctx);

  // 1. Buat & setujui program (nama diawali '=' untuk uji anti CSV formula injection)
  const created = vm.runInContext(
    `apiDispatch('programs.create', {
      name: '=SUM(A1:A2) Kajian Akbar',
      description: 'Uji P0/P1',
      start_date: '2026-07-01',
      end_date: '2026-07-10',
      pic_name: 'Penerobos',
      budgets: [
        { item_name: 'Konsumsi v1', quantity: 10, unit: 'paket', unit_price: 10000 },
        { item_name: 'Spanduk v1', quantity: 1, unit: 'unit', unit_price: 50000 }
      ],
      submitNow: true
    }, '${pToken}')`,
    ctx
  );
  assert.equal(created.ok, true);
  const prgId = created.data.id;
  const oldBudgetId = created.data.budgets[0].id;

  const appr = vm.runInContext(
    `apiDispatch('approvals.decide', { program_id: '${prgId}', decision: 'Disetujui', note: 'OK' }, '${kToken}')`,
    ctx
  );
  assert.equal(appr.ok, true);

  // 2. Ajukan & setujui revisi anggaran (nonaktifkan seluruh item v1 lewat batch updateWhere)
  const revReq = vm.runInContext(
    `apiDispatch('budgetRevisions.request', {
      program_id: '${prgId}',
      reason: 'Penyesuaian peserta',
      items: [{ item_name: 'Konsumsi v2', quantity: 20, unit: 'paket', unit_price: 15000 }]
    }, '${pToken}')`,
    ctx
  );
  assert.equal(revReq.ok, true);
  const revDec = vm.runInContext(
    `apiDispatch('budgetRevisions.decide', { revision_id: '${revReq.data.id}', decision: 'Disetujui', note: 'Disetujui v2' }, '${kToken}')`,
    ctx
  );
  assert.equal(revDec.ok, true);
  const newBudgetId = revDec.data.budget.active_items[0].id;
  assert.notEqual(newBudgetId, oldBudgetId);

  // 3. P0-1: Mencatat realisasi pada komponen v1 yang sudah tidak aktif -> DITOLAK CONFLICT
  const trxOld = vm.runInContext(
    `apiDispatch('finance.transactions.record', {
      program_id: '${prgId}',
      budget_item_id: '${oldBudgetId}',
      transaction_date: '2026-07-02',
      amount: 50000,
      description: 'Coba komponen lama'
    }, '${fToken}')`,
    ctx
  );
  assert.equal(trxOld.ok, false);
  assert.equal(trxOld.error.code, 'CONFLICT');

  // Mencatat realisasi pada komponen v2 (dengan tanggal ISO timestamp) -> BERHASIL
  const trxNew = vm.runInContext(
    `apiDispatch('finance.transactions.record', {
      program_id: '${prgId}',
      budget_item_id: '${newBudgetId}',
      transaction_date: '2026-07-02T00:00:00.000Z',
      amount: 100000,
      description: 'Pembayaran v2'
    }, '${fToken}')`,
    ctx
  );
  assert.equal(trxNew.ok, true);
  assert.equal(trxNew.data.transaction.transaction_date, '2026-07-02');

  // 4. P0-2: Selesaikan program, simpan evaluasi dengan attachment_id, lalu edit teks tanpa attachment_id -> attachment_id tetap terjaga!
  vm.runInContext(
    `apiDispatch('monitoring.updateProgress', { program_id: '${prgId}', status: 'Selesai', progress_percent: 100, note: 'Selesai' }, '${pToken}')`,
    ctx
  );
  const ev1 = vm.runInContext(
    `apiDispatch('evaluations.save', {
      program_id: '${prgId}',
      evaluation_status: 'Dalam Proses',
      execution_result: 'Berjalan baik',
      attachment_id: 'ATT-KEEP-001'
    }, '${pToken}')`,
    ctx
  );
  assert.equal(ev1.ok, true);
  assert.equal(ev1.data.evaluation.attachment_id, 'ATT-KEEP-001');

  const ev2 = vm.runInContext(
    `apiDispatch('evaluations.save', {
      program_id: '${prgId}',
      evaluation_status: 'Selesai Dievaluasi',
      execution_result: 'Berjalan sangat baik (revisi teks)',
      recommendations: 'Pertahankan'
    }, '${pToken}')`,
    ctx
  );
  assert.equal(ev2.ok, true);
  assert.equal(ev2.data.evaluation.attachment_id, 'ATT-KEEP-001');

  // 5. P1-1: Data Version Stamp short-circuit pada app.bootstrap({ knownVersion })
  const boot1 = vm.runInContext(`apiDispatch('app.bootstrap', { fresh: false }, '${pToken}')`, ctx);
  assert.equal(boot1.ok, true);
  assert.ok(boot1.data.dataVersion);
  const ver1 = boot1.data.dataVersion;

  const bootUnchanged = vm.runInContext(
    `apiDispatch('app.bootstrap', { fresh: false, knownVersion: '${ver1}' }, '${pToken}')`,
    ctx
  );
  assert.equal(bootUnchanged.ok, true);
  assert.equal(bootUnchanged.data.unchanged, true);
  assert.equal(bootUnchanged.data.dataVersion, ver1);

  // Setelah ada mutasi baru, knownVersion lama langsung memicu snapshot baru
  vm.runInContext(
    `apiDispatch('finance.submitReview', { program_id: '${prgId}', review_status: 'Sudah Diperiksa', note: 'Sesuai v2' }, '${fToken}')`,
    ctx
  );
  const bootChanged = vm.runInContext(
    `apiDispatch('app.bootstrap', { fresh: false, knownVersion: '${ver1}' }, '${pToken}')`,
    ctx
  );
  assert.equal(bootChanged.ok, true);
  assert.notEqual(bootChanged.data.unchanged, true);
  assert.notEqual(bootChanged.data.dataVersion, ver1);
  assert.ok(Array.isArray(bootChanged.data.programs));

  // 6. P1-5: AuditService redaksi bersarang & ReportService anti CSV formula injection
  vm.runInContext(
    `AuditService.log({ id: 'USR-1', email: 'a@b.c', role_code: 'ADMIN' }, 'TEST_NESTED', 'users', 'U1', '', { safe: 'ok', nested: { password: 'rahasia123', token: 'tok999' } })`,
    ctx
  );
  const latestAudit = vm.runInContext(`AuditService.list({ id: 'USR-1', is_active: true, permissions: ['audit.view'] }, { action: 'TEST_NESTED', limit: 1 })[0]`, ctx);
  assert.equal(latestAudit.after_json.includes('rahasia123'), false);
  assert.equal(latestAudit.after_json.includes('tok999'), false);
  assert.equal(latestAudit.after_json.includes('[REDACTED]'), true);

  const csvExp = vm.runInContext(
    `apiDispatch('reports.export', { report_type: 'programs', format: 'csv' }, '${admToken}')`,
    ctx
  );
  assert.equal(csvExp.ok, true);
  assert.equal(csvExp.data.content.includes("'=SUM(A1:A2)"), true);
});

test('Regresi P2-5: Revokasi sesi otomatis saat ganti password (cabut perangkat lain), reset password Admin, dan penonaktifan akun', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const admToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' }).data.token`,
    ctx
  );
  const createdUser = vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Staf Uji', email: 'staf.p2@progshol.org', password: 'PasswordAwal1!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${admToken}')`,
    ctx
  );
  assert.equal(createdUser.ok, true);
  const userId = createdUser.data.id;

  // Login di 2 perangkat berbeda (tokenA & tokenB)
  const tokenA = vm.runInContext("apiDispatch('auth.login', { email: 'staf.p2@progshol.org', password: 'PasswordAwal1!' }).data.token", ctx);
  const tokenB = vm.runInContext("apiDispatch('auth.login', { email: 'staf.p2@progshol.org', password: 'PasswordAwal1!' }).data.token", ctx);
  assert.equal(vm.runInContext(`apiDispatch('auth.me', {}, '${tokenA}').ok`, ctx), true);
  assert.equal(vm.runInContext(`apiDispatch('auth.me', {}, '${tokenB}').ok`, ctx), true);

  // 1. User mengganti password memakai tokenA -> tokenA tetap aktif, tokenB langsung dicabut!
  const chg = vm.runInContext(
    `apiDispatch('auth.changePassword', { currentPassword: 'PasswordAwal1!', newPassword: 'PasswordBaru2!' }, '${tokenA}')`,
    ctx
  );
  assert.equal(chg.ok, true);
  assert.equal(chg.data.revokedOtherSessions, 1);
  assert.equal(vm.runInContext(`apiDispatch('auth.me', {}, '${tokenA}').ok`, ctx), true);
  const checkB = vm.runInContext(`apiDispatch('auth.me', {}, '${tokenB}')`, ctx);
  assert.equal(checkB.ok, false);
  assert.equal(checkB.error.code, 'UNAUTHORIZED');

  // 2. Admin mereset password user -> seluruh sesi (termasuk tokenA) langsung dicabut!
  const rst = vm.runInContext(
    `apiDispatch('users.resetPassword', { id: '${userId}', newPassword: 'PasswordReset3!' }, '${admToken}')`,
    ctx
  );
  assert.equal(rst.ok, true);
  const checkAAfterReset = vm.runInContext(`apiDispatch('auth.me', {}, '${tokenA}')`, ctx);
  assert.equal(checkAAfterReset.ok, false);
  assert.equal(checkAAfterReset.error.code, 'UNAUTHORIZED');

  // 3. Login dengan password reset, lalu Admin menonaktifkan akun -> sesi langsung dicabut!
  const tokenC = vm.runInContext("apiDispatch('auth.login', { email: 'staf.p2@progshol.org', password: 'PasswordReset3!' }).data.token", ctx);
  assert.equal(vm.runInContext(`apiDispatch('auth.me', {}, '${tokenC}').ok`, ctx), true);
  const deact = vm.runInContext(`apiDispatch('users.update', { id: '${userId}', is_active: false }, '${admToken}')`, ctx);
  assert.equal(deact.ok, true);
  const checkCAfterDeact = vm.runInContext(`apiDispatch('auth.me', {}, '${tokenC}')`, ctx);
  assert.equal(checkCAfterDeact.ok, false);
  assert.equal(checkCAfterDeact.error.code, 'UNAUTHORIZED');
});

test('Regresi Proteksi Admin Utama (Opsi A): Primary Owner kebal dari Admin lain & self-lockout, hierarki Admin Utama > Admin > Role Lain', () => {
  const { ctx } = createFullSystemEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  const seed = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const ownerLogin = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${seed.generatedAdminPassword}' })`,
    ctx
  );
  assert.equal(ownerLogin.ok, true);
  assert.equal(ownerLogin.data.user.is_primary_admin, true);
  const ownerId = ownerLogin.data.user.id;
  const ownerToken = ownerLogin.data.token;

  // 1. Admin Utama tidak bisa menonaktifkan, menurunkan role, atau reset-password dirinya sendiri
  const selfDeact = vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', is_active: false }, '${ownerToken}')`, ctx);
  assert.equal(selfDeact.ok, false);
  assert.equal(selfDeact.error.code, 'FORBIDDEN');

  const selfDemote = vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${ownerToken}')`, ctx);
  assert.equal(selfDemote.ok, false);
  assert.equal(selfDemote.error.code, 'FORBIDDEN');

  const selfReset = vm.runInContext(`apiDispatch('users.resetPassword', { id: '${ownerId}', newPassword: 'SelfReset123!' }, '${ownerToken}')`, ctx);
  assert.equal(selfReset.ok, false);
  assert.equal(selfReset.error.code, 'VALIDATION_ERROR');

  // Admin Utama boleh mengubah nama / flag Keimaman dirinya sendiri
  const selfEdit = vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', full_name: 'Pemilik Progshol', can_approve_as_keimaman: true }, '${ownerToken}')`, ctx);
  assert.equal(selfEdit.ok, true);
  assert.equal(selfEdit.data.full_name, 'Pemilik Progshol');
  assert.equal(selfEdit.data.can_approve_as_keimaman, true);

  // 2. Admin Utama membuat 2 Admin tambahan (admin2 & admin3) + 1 User Divisi (staf)
  const adm2 = vm.runInContext(`apiDispatch('users.create', { full_name: 'Admin Dua', email: 'adm2@progshol.org', password: 'Password123!', role_code: 'ADMIN', division_id: 'DIV-PENEROBOS' }, '${ownerToken}')`, ctx);
  const adm3 = vm.runInContext(`apiDispatch('users.create', { full_name: 'Admin Tiga', email: 'adm3@progshol.org', password: 'Password123!', role_code: 'ADMIN' }, '${ownerToken}')`, ctx);
  const staf = vm.runInContext(`apiDispatch('users.create', { full_name: 'Staf Divisi', email: 'staf.a@progshol.org', password: 'Password123!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${ownerToken}')`, ctx);
  assert.equal(adm2.ok, true);
  assert.equal(adm2.data.is_primary_admin, false);
  assert.equal(adm3.ok, true);
  assert.equal(staf.ok, true);

  const adm2Token = vm.runInContext("apiDispatch('auth.login', { email: 'adm2@progshol.org', password: 'Password123!' }).data.token", ctx);

  // 3. Admin tambahan (adm2) TIDAK BOLEH menyentuh Admin Utama (nonaktif, ubah divisi/nama, turunkan role, reset PW)
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', is_active: false }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', division_id: 'DIV-PPG' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${ownerId}', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.resetPassword', { id: '${ownerId}', newPassword: 'HackPassword1!' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  // Sesi Admin Utama tetap 100% aktif!
  assert.equal(vm.runInContext(`apiDispatch('auth.me', {}, '${ownerToken}').ok`, ctx), true);

  // 4. Opsi A: Admin tambahan (adm2) TIDAK BOLEH mengubah/reset/nonaktifkan Admin tambahan lain (adm3), membuat Admin baru, atau mempromosikan Staf ke Admin
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${adm3.data.id}', is_active: false }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.resetPassword', { id: '${adm3.data.id}', newPassword: 'HackPassword1!' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.create', { full_name: 'Shadow Admin', email: 'shadow@progshol.org', password: 'Password123!', role_code: 'ADMIN' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${staf.data.id}', role_code: 'ADMIN' }, '${adm2Token}').error.code`, ctx), 'FORBIDDEN');

  // 5. Admin tambahan (adm2) TETAP BOLEH mengelola role non-Admin (staf)
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${staf.data.id}', is_active: false }, '${adm2Token}').ok`, ctx), true);
  assert.equal(vm.runInContext(`apiDispatch('users.resetPassword', { id: '${staf.data.id}', newPassword: 'ResetStaf123!' }, '${adm2Token}').ok`, ctx), true);

  // 6. Admin Utama BOLEH menonaktifkan & mereset password Admin tambahan (adm2 & adm3)
  assert.equal(vm.runInContext(`apiDispatch('users.resetPassword', { id: '${adm2.data.id}', newPassword: 'OwnerReset123!' }, '${ownerToken}').ok`, ctx), true);
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${adm2.data.id}', is_active: false }, '${ownerToken}').ok`, ctx), true);
  assert.equal(vm.runInContext(`apiDispatch('users.update', { id: '${adm3.data.id}', is_active: false }, '${ownerToken}').ok`, ctx), true);
});
