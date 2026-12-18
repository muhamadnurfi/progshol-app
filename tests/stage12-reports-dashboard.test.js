const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage12Env() {
  const props = new Map();
  const spreadsheets = new Map();
  const folders = new Map();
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
        const fid = 'EXP-' + idCounter++;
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
        if (fmt === 'yyyyMMdd_HHmmss') return '20261218_161000';
        return iso;
      },
      computeDigest: (_alg, input) => {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
      newBlob: (data, mimeType, name) => makeBlob(data, mimeType, name),
      base64Encode: (bytes) => Buffer.from(bytes).toString('base64')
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
    'src/Modules/Dashboard/DashboardService.gs',
    'src/Modules/Reports/ReportService.gs',
    'src/Backend/Code.gs'
  ];

  for (const rel of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }

  vm.runInContext('setupProgsholDatabase()', ctx);
  vm.runInContext('seedProgsholData({ adminEmail: "admin@gmail.com", adminPassword: "AdminPassword123!", year: 2026 })', ctx);
  vm.runInContext('seedProgsholDemoData({ demoPassword: "DemoPassword123!", year: 2026 })', ctx);

  return { ctx };
}

test('DashboardService menyajikan metrik akurat sesuai role (Admin, Keimaman, Keuangan, User Divisi)', () => {
  const { ctx } = createStage12Env();
  const adminToken = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'AdminPassword123!' }).data.token", ctx);
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'penerobos@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Admin melihat seluruh 4 program, 5 divisi, dan recent_activities
  const adminDash = vm.runInContext(`apiDispatch('dashboard.summary', { work_year_id: 'WY-2026' }, '${adminToken}')`, ctx);
  assert.equal(adminDash.ok, true);
  assert.equal(adminDash.data.counts.total_programs, 4);
  assert.equal(adminDash.data.counts.pending_approvals, 2);
  assert.equal(adminDash.data.counts.pending_budget_revisions, 1);
  assert.equal(adminDash.data.counts.evaluated_programs, 1);
  assert.equal(adminDash.data.by_division.length, 5);
  assert.ok(adminDash.data.recent_activities.length >= 1);

  // Keuangan melihat total anggaran & antrean pemeriksaan (PRG-DEMO-002 belum diperiksa)
  const keuDash = vm.runInContext(`apiDispatch('dashboard.summary', { work_year_id: 'WY-2026' }, '${keuToken}')`, ctx);
  assert.equal(keuDash.ok, true);
  assert.equal(keuDash.data.financials.approved_total, 15500000);
  assert.equal(keuDash.data.financials.realized_total, 8000000);
  assert.equal(keuDash.data.counts.pending_budget_reviews, 1);

  // User Penerobos hanya melihat program divisinya (1 program) dan TIDAK menerima audit log
  const penDash = vm.runInContext(`apiDispatch('dashboard.summary', { work_year_id: 'WY-2026' }, '${penToken}')`, ctx);
  assert.equal(penDash.ok, true);
  assert.equal(penDash.data.counts.total_programs, 1);
  assert.equal(penDash.data.by_division.length, 1);
  assert.equal(penDash.data.recent_activities.length, 0);
});

test('ReportService menghasilkan laporan program, anggaran, evaluasi, ekspor CSV/PDF + Drive, dan blokir User Divisi', () => {
  const { ctx } = createStage12Env();
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'penerobos@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // User Divisi ditolak akses laporan organisasi
  const penRep = vm.runInContext(`apiDispatch('reports.programs', {}, '${penToken}')`, ctx);
  assert.equal(penRep.ok, false);
  assert.equal(penRep.error.code, 'FORBIDDEN');

  // Laporan Program
  const prgRep = vm.runInContext(`apiDispatch('reports.programs', { work_year_id: 'WY-2026' }, '${keimToken}')`, ctx);
  assert.equal(prgRep.ok, true);
  assert.equal(prgRep.data.summary.total_programs, 4);
  assert.equal(prgRep.data.summary.completed_programs, 1);
  assert.equal(prgRep.data.summary.unfinished_programs, 3);

  // Laporan Anggaran
  const bdgRep = vm.runInContext(`apiDispatch('reports.budgets', { work_year_id: 'WY-2026' }, '${keimToken}')`, ctx);
  assert.equal(bdgRep.ok, true);
  assert.equal(bdgRep.data.totals.approved_total, 15500000);
  assert.equal(bdgRep.data.totals.realized_total, 8000000);
  assert.equal(bdgRep.data.totals.remaining_total, 7500000);

  // Laporan Evaluasi
  const evlRep = vm.runInContext(`apiDispatch('reports.evaluations', { work_year_id: 'WY-2026' }, '${keimToken}')`, ctx);
  assert.equal(evlRep.ok, true);
  assert.equal(evlRep.data.summary.total_finished, 1);
  assert.equal(evlRep.data.summary.evaluated_count, 1);

  // Ekspor CSV + simpan ke Drive Exports/
  const csvExp = vm.runInContext(`
    apiDispatch('reports.export', { report_type: 'budgets', format: 'csv', save_to_drive: true, filters: { work_year_id: 'WY-2026' } }, '${keimToken}')
  `, ctx);
  assert.equal(csvExp.ok, true);
  assert.ok(csvExp.data.file_name.endsWith('.csv'));
  assert.ok(csvExp.data.content.startsWith('\uFEFFID Program,'));
  assert.ok(csvExp.data.drive.drive_file_id.startsWith('EXP-'));

  // Ekspor PDF + simpan ke Drive Exports/
  const pdfExp = vm.runInContext(`
    apiDispatch('reports.export', { report_type: 'programs', format: 'pdf', save_to_drive: true, filters: { work_year_id: 'WY-2026' } }, '${keimToken}')
  `, ctx);
  assert.equal(pdfExp.ok, true);
  assert.ok(pdfExp.data.file_name.endsWith('.pdf'));
  assert.ok(pdfExp.data.base64_data.length > 20);
  assert.ok(pdfExp.data.drive.drive_file_id.startsWith('EXP-'));
});
