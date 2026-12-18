const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage9Env() {
  const props = new Map();
  const spreadsheets = new Map();
  const cacheStore = new Map();
  let idCounter = 1;

  function makeSheet(name) {
    const rows = [];
    return {
      _rows: rows,
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows: () => {},
      deleteRow: (rowNum) => rows.splice(rowNum - 1, 1),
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

  const sandbox = {
    Logger: { log: () => {} },
    Session: {
      getScriptTimeZone: () => 'Asia/Jakarta',
      getEffectiveUser: () => ({ getEmail: () => 'admin@gmail.com' })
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
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      formatDate: (d) => new Date(d).toISOString(),
      computeDigest: (_alg, input) => {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      }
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
  const files = [
    'src/Backend/Config.gs',
    'src/Backend/Response.gs',
    'src/Backend/Utils.gs',
    'src/Database/Schema.gs',
    'src/Database/Setup.gs',
    'src/Database/Seed.gs',
    'src/Backend/Database.gs',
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
    'src/Backend/Code.gs'
  ];

  for (const rel of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }

  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);
  vm.runInContext('seedProgsholData({ adminEmail: "admin@gmail.com", adminPassword: "AdminPassword123!", year: 2026 })', ctx);
  vm.runInContext('seedProgsholDemoData({ demoPassword: "DemoPassword123!", year: 2026 })', ctx);

  return { ctx };
}

test('Pemeriksaan Keuangan menegakkan BR-07, BR-08, dan otomatis perlu periksa ulang setelah revisi disetujui', () => {
  const { ctx } = createStage9Env();
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // BR-08: Tidak boleh memeriksa PRG-DEMO-003 yang masih Diajukan (belum disetujui Keimaman)
  const unapprovedReview = vm.runInContext(`
    apiDispatch('finance.submitReview', { program_id: 'PRG-DEMO-003', review_status: 'Sudah Diperiksa', note: 'Coba periksa sebelum disetujui' }, '${keuToken}')
  `, ctx);
  assert.equal(unapprovedReview.ok, false);
  assert.equal(unapprovedReview.error.code, 'CONFLICT');

  // User Divisi tidak boleh memberi catatan pemeriksaan Keuangan
  const divReview = vm.runInContext(`
    apiDispatch('finance.submitReview', { program_id: 'PRG-DEMO-002', review_status: 'Sudah Diperiksa', note: 'Divisi coba review' }, '${mmToken}')
  `, ctx);
  assert.equal(divReview.ok, false);
  assert.equal(divReview.error.code, 'FORBIDDEN');

  // Keuangan memeriksa PRG-DEMO-002 (versi 1) -> status program tetap Berlangsung (BR-07)
  const revV1 = vm.runInContext(`
    apiDispatch('finance.submitReview', { program_id: 'PRG-DEMO-002', review_status: 'Sudah Diperiksa', note: 'Harga satuan bus dan konsumsi wajar.' }, '${keuToken}')
  `, ctx);
  assert.equal(revV1.ok, true);
  assert.equal(revV1.data.budget_version, 1);

  const prgAfterReview = vm.runInContext(`apiDispatch('programs.detail', { id: 'PRG-DEMO-002' }, '${keuToken}')`, ctx);
  assert.equal(prgAfterReview.data.status, 'Berlangsung');

  // Queue pending sekarang kosong (PRG-DEMO-001 & PRG-DEMO-002 keduanya Sudah Diperiksa di v1)
  const qEmpty = vm.runInContext(`apiDispatch('finance.reviewQueue', { only_pending: true }, '${keuToken}')`, ctx);
  assert.equal(qEmpty.ok, true);
  assert.equal(qEmpty.data.length, 0);

  // Keimaman menyetujui revisi REV-DEMO-001 pada PRG-DEMO-002 (versi naik ke 2)
  const aprRev = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: 'REV-DEMO-001', decision: 'Disetujui', note: 'Disetujui untuk 100 peserta.' }, '${keimToken}')
  `, ctx);
  assert.equal(aprRev.ok, true);

  // Otomatis PRG-DEMO-002 kembali muncul di reviewQueue Keuangan untuk versi 2 (PRD 4.6)
  const qAfterRevision = vm.runInContext(`apiDispatch('finance.reviewQueue', { only_pending: true }, '${keuToken}')`, ctx);
  assert.equal(qAfterRevision.ok, true);
  assert.equal(qAfterRevision.data.length, 1);
  assert.equal(qAfterRevision.data[0].id, 'PRG-DEMO-002');
  assert.equal(qAfterRevision.data[0].current_review_status, 'Belum Diperiksa');
});

test('Realisasi pengeluaran (BR-14): catat, hitung sisa otomatis, ubah, hapus, dan blokir role non-Keuangan', () => {
  const { ctx } = createStage9Env();
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keimaman & User Divisi ditolak mencatat realisasi (BR-14)
  const keimRecord = vm.runInContext(`
    apiDispatch('finance.transactions.record', {
      program_id: 'PRG-DEMO-002',
      budget_item_id: 'BDG-DEMO-004',
      transaction_date: '2026-06-15',
      amount: 1000000,
      description: 'Keimaman coba catat'
    }, '${keimToken}')
  `, ctx);
  assert.equal(keimRecord.ok, false);
  assert.equal(keimRecord.error.code, 'FORBIDDEN');

  // Program belum disetujui (PRG-DEMO-003) ditolak dicatat realisasi
  const unapprovedTrx = vm.runInContext(`
    apiDispatch('finance.transactions.record', {
      program_id: 'PRG-DEMO-003',
      budget_item_id: 'BDG-DEMO-007',
      transaction_date: '2026-06-15',
      amount: 500000,
      description: 'Belum disetujui'
    }, '${keuToken}')
  `, ctx);
  assert.equal(unapprovedTrx.ok, false);
  assert.equal(unapprovedTrx.error.code, 'CONFLICT');

  // Keuangan mencatat realisasi Rp1.800.000 pada PRG-DEMO-002 (sebelumnya sudah ada 1.200.000 -> total 3.000.000, sisa 5.000.000)
  const rec = vm.runInContext(`
    apiDispatch('finance.transactions.record', {
      program_id: 'PRG-DEMO-002',
      budget_item_id: 'BDG-DEMO-004',
      transaction_date: '2026-06-15',
      amount: 1800000,
      description: 'DP Katering 50%'
    }, '${keuToken}')
  `, ctx);
  assert.equal(rec.ok, true);
  assert.equal(rec.data.transaction.budget_item_name_snapshot, 'Konsumsi');
  assert.equal(rec.data.budget_summary.total_realization, 3000000);
  assert.equal(rec.data.budget_summary.remaining_budget, 5000000);
  assert.equal(rec.data.budget_summary.over_budget_warning, false);

  // User Muda-mudi hanya melihat transaksi divisinya
  const mmTrx = vm.runInContext(`apiDispatch('finance.transactions.list', {}, '${mmToken}')`, ctx);
  assert.equal(mmTrx.ok, true);
  assert.ok(mmTrx.data.every((t) => t.division_id === 'DIV-MUDA-MUDI'));

  // Update nominal transaksi -> sisa anggaran diperbarui otomatis
  const upd = vm.runInContext(`
    apiDispatch('finance.transactions.update', { id: '${rec.data.transaction.id}', amount: 2000000 }, '${keuToken}')
  `, ctx);
  assert.equal(upd.ok, true);
  assert.equal(upd.data.budget_summary.total_realization, 3200000);
  assert.equal(upd.data.budget_summary.remaining_budget, 4800000);

  // Hapus transaksi -> total realisasi kembali 1.200.000
  const del = vm.runInContext(`
    apiDispatch('finance.transactions.delete', { id: '${rec.data.transaction.id}' }, '${keuToken}')
  `, ctx);
  assert.equal(del.ok, true);
  assert.equal(del.data.budget_summary.total_realization, 1200000);
});
