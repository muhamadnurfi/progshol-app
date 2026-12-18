const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage8Env() {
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

test('BudgetService overview, byProgram, dan larangan updateDraft pada program yang sudah Berlangsung', () => {
  const { ctx } = createStage8Env();
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  const overview = vm.runInContext(`apiDispatch('budgets.overview', { work_year_id: 'WY-2026' }, '${keuToken}')`, ctx);
  assert.equal(overview.ok, true);
  assert.equal(overview.data.totals.approved_total, 15500000); // 7.5M + 8.0M
  assert.equal(overview.data.totals.realized_total, 8000000);  // 5.1M + 1.7M + 1.2M
  assert.equal(overview.data.totals.remaining_total, 7500000);

  const prg2Budget = vm.runInContext(`apiDispatch('budgets.byProgram', { program_id: 'PRG-DEMO-002' }, '${mmToken}')`, ctx);
  assert.equal(prg2Budget.ok, true);
  assert.equal(prg2Budget.data.summary.approved_total, 8000000);
  assert.equal(prg2Budget.data.summary.total_realization, 1200000);
  assert.equal(prg2Budget.data.summary.remaining_budget, 6800000);

  // Mencoba updateDraft langsung pada PRG-DEMO-002 (Berlangsung) harus ditolak (wajib lewat revisi BR-11)
  const directEdit = vm.runInContext(`
    apiDispatch('budgets.updateDraft', {
      program_id: 'PRG-DEMO-002',
      items: [{ item_name: 'Konsumsi', quantity: 10, unit: 'paket', unit_price: 50000 }]
    }, '${mmToken}')
  `, ctx);
  assert.equal(directEdit.ok, false);
  assert.equal(directEdit.error.code, 'CONFLICT');
});

test('BudgetRevisionService menegakkan BR-11, BR-12 (anggaran lama berlaku jika ditolak/menunggu) dan BR-13 (riwayat versi)', () => {
  const { ctx } = createStage8Env();
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Tidak boleh ada 2 revisi menunggu sekaligus pada PRG-DEMO-002 (sudah ada REV-DEMO-001)
  const dupPending = vm.runInContext(`
    apiDispatch('budgetRevisions.request', {
      program_id: 'PRG-DEMO-002',
      reason: 'Revisi ganda',
      items: [{ item_name: 'Konsumsi', quantity: 100, unit: 'orang', unit_price: 50000 }]
    }, '${mmToken}')
  `, ctx);
  assert.equal(dupPending.ok, false);
  assert.equal(dupPending.error.code, 'CONFLICT');

  // Keuangan ditolak memutuskan revisi anggaran (BR-11)
  const keuDecide = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: 'REV-DEMO-001', decision: 'Disetujui', note: 'Keuangan coba setuju' }, '${keuToken}')
  `, ctx);
  assert.equal(keuDecide.ok, false);
  assert.equal(keuDecide.error.code, 'FORBIDDEN');

  // 1. Keimaman menolak REV-DEMO-001 -> anggaran lama (8.000.000, versi 1) TETAP berlaku (BR-12)
  const rejected = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: 'REV-DEMO-001', decision: 'Ditolak', note: 'Rincian belum efisien.' }, '${keimToken}')
  `, ctx);
  assert.equal(rejected.ok, true);
  assert.equal(rejected.data.revision.status, 'Ditolak');
  assert.equal(rejected.data.budget.active_budget_version, 1);
  assert.equal(rejected.data.budget.summary.approved_total, 8000000);

  // 2. Muda-mudi mengajukan revisi baru (9.200.000) -> selama menunggu, anggaran lama 8.000.000 tetap berlaku (BR-12)
  const reqNew = vm.runInContext(`
    apiDispatch('budgetRevisions.request', {
      program_id: 'PRG-DEMO-002',
      reason: 'Peserta bertambah 20 orang dengan negosiasi harga lebih efisien.',
      items: [
        { item_name: 'Konsumsi', description: '100 peserta', quantity: 100, unit: 'orang', unit_price: 45000 },
        { item_name: 'Transportasi', description: '2 bus', quantity: 2, unit: 'unit', unit_price: 1200000 },
        { item_name: 'Perlengkapan', description: 'Tenda tambahan & P3K', quantity: 1, unit: 'paket', unit_price: 2300000 }
      ]
    }, '${mmToken}')
  `, ctx);
  assert.equal(reqNew.ok, true);
  assert.equal(reqNew.data.new_total_amount, 9200000);
  assert.equal(reqNew.data.to_version, 2);

  const beforeApprove = vm.runInContext(`apiDispatch('budgets.byProgram', { program_id: 'PRG-DEMO-002' }, '${mmToken}')`, ctx);
  assert.equal(beforeApprove.data.summary.approved_total, 8000000);
  assert.equal(beforeApprove.data.active_budget_version, 1);

  // 3. Keimaman menyetujui revisi -> versi 2 aktif (9.200.000), versi 1 tetap tersimpan sebagai riwayat (BR-13)
  const approved = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: '${reqNew.data.id}', decision: 'Disetujui', note: 'Disetujui untuk 100 peserta.' }, '${keimToken}')
  `, ctx);
  assert.equal(approved.ok, true);
  assert.equal(approved.data.budget.active_budget_version, 2);
  assert.equal(approved.data.budget.summary.approved_total, 9200000);
  assert.equal(approved.data.budget.active_items.length, 3);
  assert.equal(approved.data.budget.versions['1'].length, 3, 'Riwayat versi 1 harus tetap tersimpan');
  assert.ok(approved.data.budget.versions['1'].every((it) => it.is_active === false));
  assert.ok(approved.data.budget.versions['2'].every((it) => it.is_active === true));
});

test('BR-06 pada revisi anggaran: anggota Keimaman tidak boleh menyetujui revisi yang diajukannya sendiri', () => {
  const { ctx } = createStage8Env();
  const keim1Token = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keim2Token = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman2@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keimaman 2 menyetujui dulu PRG-DEMO-004 (milik Keimaman 1) agar statusnya Disetujui
  const aprPrg = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-004', decision: 'Disetujui', note: 'Disetujui Keimaman 2' }, '${keim2Token}')
  `, ctx);
  assert.equal(aprPrg.ok, true);

  // Keimaman 1 mengajukan revisi anggaran untuk PRG-DEMO-004
  const revReq = vm.runInContext(`
    apiDispatch('budgetRevisions.request', {
      program_id: 'PRG-DEMO-004',
      reason: 'Tambahan peserta koordinator divisi',
      items: [{ item_name: 'Konsumsi', quantity: 30, unit: 'paket', unit_price: 50000 }]
    }, '${keim1Token}')
  `, ctx);
  assert.equal(revReq.ok, true);

  // Keimaman 1 ditolak menyetujui revisinya sendiri (BR-06), Keimaman 2 berhasil!
  const selfApprove = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: '${revReq.data.id}', decision: 'Disetujui', note: 'Setuju sendiri' }, '${keim1Token}')
  `, ctx);
  assert.equal(selfApprove.ok, false);
  assert.equal(selfApprove.error.code, 'FORBIDDEN');

  const peerApprove = vm.runInContext(`
    apiDispatch('budgetRevisions.decide', { revision_id: '${revReq.data.id}', decision: 'Disetujui', note: 'Disetujui Keimaman 2' }, '${keim2Token}')
  `, ctx);
  assert.equal(peerApprove.ok, true);
  assert.equal(peerApprove.data.budget.summary.approved_total, 1500000);
});
