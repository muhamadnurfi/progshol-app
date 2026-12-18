const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage7Env() {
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

test('ApprovalService menegakkan BR-06 (anti self-approval) dan BR-07 (Keuangan/Admin biasa ditolak)', () => {
  const { ctx } = createStage7Env();

  const adminToken = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'AdminPassword123!' }).data.token", ctx);
  const keim1Token = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keim2Token = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman2@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Pending list untuk Keimaman 1 menandai PRG-DEMO-004 sebagai pengajuan sendiri (BR-06)
  const pending1 = vm.runInContext(`apiDispatch('approvals.pending', {}, '${keim1Token}')`, ctx);
  assert.equal(pending1.ok, true);
  const ownRow = pending1.data.find((p) => p.id === 'PRG-DEMO-004');
  assert.equal(ownRow.is_own_submission, true);
  assert.equal(ownRow.can_current_user_decide, false);

  // Keimaman 1 ditolak menyetujui PRG-DEMO-004 miliknya sendiri
  const selfApprove = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-004', decision: 'Disetujui', note: 'Setuju sendiri' }, '${keim1Token}')
  `, ctx);
  assert.equal(selfApprove.ok, false);
  assert.equal(selfApprove.error.code, 'FORBIDDEN');

  // Keuangan & Admin (tanpa flag Keimaman) ditolak memutuskan program
  const keuApprove = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-004', decision: 'Disetujui', note: 'Keuangan coba setuju' }, '${keuToken}')
  `, ctx);
  assert.equal(keuApprove.ok, false);
  assert.equal(keuApprove.error.code, 'FORBIDDEN');

  const adminApprove = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-004', decision: 'Disetujui', note: 'Admin coba setuju' }, '${adminToken}')
  `, ctx);
  assert.equal(adminApprove.ok, false);
  assert.equal(adminApprove.error.code, 'FORBIDDEN');

  // Keimaman 2 berhasil menyetujui PRG-DEMO-004 milik Keimaman 1!
  const keim2Approve = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-004', decision: 'Disetujui', note: 'Disetujui oleh anggota Keimaman lain.' }, '${keim2Token}')
  `, ctx);
  assert.equal(keim2Approve.ok, true);
  assert.equal(keim2Approve.data.program.status, 'Disetujui');
  assert.equal(keim2Approve.data.program.approved_budget_total, 1250000);
});

test('Alur penuh: Diajukan -> Revisi -> Perbaikan Divisi -> Ajukan Kembali -> Disetujui, serta tolak catatan kosong & re-decide', () => {
  const { ctx } = createStage7Env();

  const keim1Token = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'ppg@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Catatan kosong ditolak
  const emptyNote = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-003', decision: 'Revisi', note: '   ' }, '${keim1Token}')
  `, ctx);
  assert.equal(emptyNote.ok, false);
  assert.equal(emptyNote.error.code, 'VALIDATION_ERROR');

  // 1. Keimaman minta Revisi atas PRG-DEMO-003 (PPG)
  const reqRev = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-003', decision: 'Revisi', note: 'Sesuaikan biaya cetak modul.' }, '${keim1Token}')
  `, ctx);
  assert.equal(reqRev.ok, true);
  assert.equal(reqRev.data.program.status, 'Revisi');
  assert.equal(reqRev.data.program.approved_budget_total, 0);

  // 2. PPG memperbaiki program & anggaran, lalu ajukan kembali (submitNow: true)
  const resub = vm.runInContext(`
    apiDispatch('programs.update', {
      id: 'PRG-DEMO-003',
      budgets: [
        { item_name: 'Konsumsi', description: 'Konsumsi 30 peserta', quantity: 30, unit: 'orang', unit_price: 35000 },
        { item_name: 'Cetak Modul', description: 'Harga cetak disesuaikan', quantity: 30, unit: 'eksemplar', unit_price: 30000 },
        { item_name: 'Narasumber', description: 'Transportasi pemateri', quantity: 2, unit: 'orang', unit_price: 500000 }
      ],
      submitNow: true
    }, '${ppgToken}')
  `, ctx);
  assert.equal(resub.ok, true);
  assert.equal(resub.data.status, 'Diajukan');
  assert.equal(resub.data.proposed_budget_total, 2950000);

  // 3. Keimaman menyetujui pengajuan hasil revisi
  const approved = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-003', decision: 'Disetujui', note: 'Revisi sudah sesuai.' }, '${keim1Token}')
  `, ctx);
  assert.equal(approved.ok, true);
  assert.equal(approved.data.program.status, 'Disetujui');
  assert.equal(approved.data.program.approved_budget_total, 2950000);
  assert.equal(approved.data.program.approvals.length, 2);

  // 4. Mencoba memutuskan lagi program yang sudah Disetujui -> CONFLICT
  const redecide = vm.runInContext(`
    apiDispatch('approvals.decide', { program_id: 'PRG-DEMO-003', decision: 'Ditolak', note: 'Coba ubah' }, '${keim1Token}')
  `, ctx);
  assert.equal(redecide.ok, false);
  assert.equal(redecide.error.code, 'CONFLICT');

  // 5. Riwayat persetujuan untuk PPG hanya menampilkan program divisinya (PRG-DEMO-003)
  const ppgHistory = vm.runInContext(`apiDispatch('approvals.history', {}, '${ppgToken}')`, ctx);
  assert.equal(ppgHistory.ok, true);
  assert.equal(ppgHistory.data.length, 2);
  assert.ok(ppgHistory.data.every((h) => h.division_id === 'DIV-PPG'));
});
