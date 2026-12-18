const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage11Env() {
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
    'src/Modules/Evaluations/EvaluationService.gs',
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

test('EvaluationService menegakkan BR-16 (hanya setelah Selesai), snapshot realisasi otomatis, dan upsert evaluasi', () => {
  const { ctx } = createStage11Env();
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // BR-16: PRG-DEMO-002 masih Berlangsung -> tidak boleh dievaluasi
  const tooEarly = vm.runInContext(`
    apiDispatch('evaluations.save', {
      program_id: 'PRG-DEMO-002',
      execution_result: 'Belum selesai tapi coba evaluasi'
    }, '${mmToken}')
  `, ctx);
  assert.equal(tooEarly.ok, false);
  assert.equal(tooEarly.error.code, 'CONFLICT');

  // Selesaikan PRG-DEMO-002 lewat Monitoring (100% -> Selesai)
  const finish = vm.runInContext(`
    apiDispatch('monitoring.updateProgress', { program_id: 'PRG-DEMO-002', progress_percent: 100, note: 'Kegiatan selesai.' }, '${mmToken}')
  `, ctx);
  assert.equal(finish.ok, true);

  // Sekarang PRG-DEMO-002 muncul di evaluations.list dengan status Belum Dievaluasi
  const listBefore = vm.runInContext(`apiDispatch('evaluations.list', {}, '${mmToken}')`, ctx);
  assert.equal(listBefore.ok, true);
  assert.equal(listBefore.data.length, 1);
  assert.equal(listBefore.data[0].evaluation_status, 'Belum Dievaluasi');

  // Simpan evaluasi tahap 1 (Dalam Proses)
  const saved1 = vm.runInContext(`
    apiDispatch('evaluations.save', {
      program_id: 'PRG-DEMO-002',
      evaluation_status: 'Dalam Proses',
      execution_result: 'Kemah Bakti diikuti 95 peserta dengan baik.',
      targets_achieved: 'Melampaui target 80 peserta.',
      obstacles: 'Hujan malam hari.'
    }, '${mmToken}')
  `, ctx);
  assert.equal(saved1.ok, true);
  assert.equal(saved1.data.is_new, true);
  assert.equal(saved1.data.evaluation.total_realization_snapshot, 1200000);

  // Perbarui evaluasi yang sama menjadi Selesai Dievaluasi (upsert, bukan duplikat)
  const saved2 = vm.runInContext(`
    apiDispatch('evaluations.save', {
      program_id: 'PRG-DEMO-002',
      evaluation_status: 'Selesai Dievaluasi',
      execution_result: 'Kemah Bakti diikuti 95 peserta dan 4 tim proyek sosial terbentuk.',
      targets_achieved: '100% target tercapai.',
      recommendations: 'Siapkan tenda cadangan untuk kegiatan luar ruang.'
    }, '${mmToken}')
  `, ctx);
  assert.equal(saved2.ok, true);
  assert.equal(saved2.data.is_new, false);
  assert.equal(saved2.data.evaluation.evaluation_status, 'Selesai Dievaluasi');
});

test('EvaluationService menegakkan BR-17 (Keimaman & Keuangan tinjau semua) dan blokir Keuangan/lintas divisi mengisi', () => {
  const { ctx } = createStage11Env();
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const mmToken = vm.runInContext("apiDispatch('auth.login', { email: 'mudamudi@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keimaman dapat melihat evaluasi seluruh program selesai (BR-17)
  const keimList = vm.runInContext(`apiDispatch('evaluations.list', {}, '${keimToken}')`, ctx);
  assert.equal(keimList.ok, true);
  assert.equal(keimList.data.length, 1);
  assert.equal(keimList.data[0].id, 'PRG-DEMO-001');

  // Keuangan dapat melihat detail evaluasi + realisasi, tetapi dilarang mengubah evaluasi
  const keuView = vm.runInContext(`apiDispatch('evaluations.byProgram', { program_id: 'PRG-DEMO-001' }, '${keuToken}')`, ctx);
  assert.equal(keuView.ok, true);
  assert.equal(keuView.data.live_realization_total, 6800000);
  assert.equal(keuView.data.can_current_user_fill, false);

  const keuSave = vm.runInContext(`
    apiDispatch('evaluations.save', { program_id: 'PRG-DEMO-001', execution_result: 'Keuangan coba ubah' }, '${keuToken}')
  `, ctx);
  assert.equal(keuSave.ok, false);
  assert.equal(keuSave.error.code, 'FORBIDDEN');

  // Muda-mudi tidak boleh mengakses evaluasi Penerobos (PRG-DEMO-001)
  const crossView = vm.runInContext(`apiDispatch('evaluations.byProgram', { program_id: 'PRG-DEMO-001' }, '${mmToken}')`, ctx);
  assert.equal(crossView.ok, false);
  assert.equal(crossView.error.code, 'FORBIDDEN');
});
