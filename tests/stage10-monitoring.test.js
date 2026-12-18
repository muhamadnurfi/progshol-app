const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage10Env() {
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
      formatDate: (d, _tz, fmt) => {
        const iso = new Date(d).toISOString();
        return fmt === 'yyyy-MM-dd' ? iso.substring(0, 10) : iso;
      },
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
    'src/Modules/Monitoring/MonitoringService.gs',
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

test('MonitoringService list, deteksi terlambat, update progres bertahap hingga Selesai, dan riwayat append-only', () => {
  const { ctx } = createStage10Env();
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keimaman melihat seluruh program monitorable (PRG-DEMO-001 Selesai, PRG-DEMO-002 Berlangsung terlambat)
  const monList = vm.runInContext(`apiDispatch('monitoring.list', {}, '${keimToken}')`, ctx);
  assert.equal(monList.ok, true);
  assert.equal(monList.data.length, 2);

  const prg2 = monList.data.find((p) => p.id === 'PRG-DEMO-002');
  assert.equal(prg2.is_delayed, true);

  // Muda-mudi memperbarui progres PRG-DEMO-002 ke 85%
  const upd1 = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', {
      program_id: 'PRG-DEMO-002',
      progress_percent: 85,
      note: 'Seluruh perlengkapan & lokasi siap, tinggal pelaksanaan hari-H.',
      obstacle: 'Cuaca mendung, disiapkan tenda cadangan.'
    }, '${mmToken}')
  `, ctx);
  assert.equal(upd1.ok, true);
  assert.equal(upd1.data.program.status, 'Berlangsung');
  assert.equal(upd1.data.program.progress_percent, 85);

  // Pembaruan ke 100% otomatis mengubah status menjadi Selesai
  const upd2 = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', {
      program_id: 'PRG-DEMO-002',
      progress_percent: 100,
      note: 'Kemah Bakti terlaksana penuh dengan 95 peserta.'
    }, '${mmToken}')
  `, ctx);
  assert.equal(upd2.ok, true);
  assert.equal(upd2.data.program.status, 'Selesai');
  assert.equal(upd2.data.program.progress_percent, 100);

  // Riwayat progres menyimpan seluruh 3 entri (1 seed + 2 update baru)
  const history = vm.runInContext(`apiDispatch('monitoring.history', { program_id: 'PRG-DEMO-002' }, '${mmToken}')`, ctx);
  assert.equal(history.ok, true);
  assert.equal(history.data.length, 3);
});

test('MonitoringService menegakkan BR-15 (hak akses update) & larangan update program belum disetujui/sudah selesai', () => {
  const { ctx } = createStage10Env();
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'penerobos@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'ppg@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keuangan tidak boleh memperbarui progres
  const keuUpd = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', { program_id: 'PRG-DEMO-002', progress_percent: 70, note: 'Keuangan coba update' }, '${keuToken}')
  `, ctx);
  assert.equal(keuUpd.ok, false);
  assert.equal(keuUpd.error.code, 'FORBIDDEN');

  // Penerobos tidak boleh memperbarui progres milik Muda-mudi (BR-15)
  const crossDiv = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', { program_id: 'PRG-DEMO-002', progress_percent: 70, note: 'Divisi lain coba update' }, '${penToken}')
  `, ctx);
  assert.equal(crossDiv.ok, false);
  assert.equal(crossDiv.error.code, 'FORBIDDEN');

  // Program masih Diajukan (PRG-DEMO-003) ditolak update progres (BR-05)
  const unapproved = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', { program_id: 'PRG-DEMO-003', progress_percent: 10, note: 'Belum disetujui' }, '${ppgToken}')
  `, ctx);
  assert.equal(unapproved.ok, false);
  assert.equal(unapproved.error.code, 'CONFLICT');

  // Program sudah Selesai (PRG-DEMO-001) ditolak update progres
  const alreadyDone = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', { program_id: 'PRG-DEMO-001', progress_percent: 90, note: 'Coba ubah selesai' }, '${penToken}')
  `, ctx);
  assert.equal(alreadyDone.ok, false);
  assert.equal(alreadyDone.error.code, 'CONFLICT');
});
