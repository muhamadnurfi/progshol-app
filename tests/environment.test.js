const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const claspEnv = require('../scripts/clasp-env');

const ROOT = path.resolve(__dirname, '..');

/**
 * Shared Google Workspace mock (SpreadsheetApp & DriveApp dipakai bersama oleh 2 project GAS: DEV & PROD)
 * untuk membuktikan bahwa meskipun kedua project berjalan di akun Google yang sama,
 * pengaman Environment menolak keras koneksi silang antar database!
 */
function createSharedGoogleCloud() {
  const spreadsheets = new Map();
  const folders = new Map();
  let idCounter = 1;

  function makeSheet(name) {
    const rows = [];
    let frozenRows = 0;
    let hidden = false;
    return {
      _rows: rows,
      _isHidden: () => hidden,
      getName: () => name,
      hideSheet: () => { hidden = true; },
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
      _name: name,
      getId: () => id,
      getName: () => name,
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
    const folder = {
      _name: name,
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
      createFile: (blob) => ({ getId: () => 'DRV-' + idCounter++, getName: () => blob._name, getUrl: () => '' })
    };
    folders.set(id, folder);
    return folder;
  }

  function createProjectSandbox() {
    const props = new Map();
    const cacheStore = new Map();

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
        openById: (id) => spreadsheets.get(id),
        flush: () => {}
      },
      DriveApp: {
        createFolder: (name) => makeFolder(name),
        getFolderById: (id) => folders.get(id)
      },
      HtmlService: {
        XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
        createTemplateFromFile: () => {
          const tpl = {};
          tpl.evaluate = () => {
            const out = {
              _title: '',
              _tpl: tpl,
              setTitle: (t) => { out._title = t; return out; },
              setXFrameOptionsMode: () => out,
              addMetaTag: () => out
            };
            return out;
          };
          return tpl;
        }
      },
      Utilities: {
        DigestAlgorithm: { SHA_256: 'SHA_256' },
        Charset: { UTF_8: 'UTF_8' },
        getUuid: () => crypto.randomUUID(),
        formatDate: (d, _tz, fmt) => {
          const iso = new Date(d).toISOString();
          if (fmt === 'yyyy-MM-dd') return iso.substring(0, 10);
          return iso;
        },
        computeDigest: (_alg, input) => {
          const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
          return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
        }
      },
      JSON, Object, Array, String, Number, Boolean, Date, Math, Error
    };

    const ctx = vm.createContext(sandbox);
    const gsFiles = [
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
    for (const rel of gsFiles) {
      vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
    }
    return { ctx, props, cacheStore };
  }

  return { createProjectSandbox, spreadsheets, folders };
}

test('Fail-closed: project tanpa PROGSHOL_ENV menolak apiDispatch & setupProgsholDatabase', () => {
  const cloud = createSharedGoogleCloud();
  const unconfigured = cloud.createProjectSandbox();

  const ping = vm.runInContext("apiDispatch('system.ping')", unconfigured.ctx);
  assert.equal(ping.ok, true);

  const loginAttempt = vm.runInContext("apiDispatch('auth.login', { email: 'a@b.com', password: '123' })", unconfigured.ctx);
  assert.equal(loginAttempt.ok, false);
  assert.equal(loginAttempt.error.code, 'ENV_NOT_CONFIGURED');

  assert.throws(
    () => vm.runInContext('setupProgsholDatabase()', unconfigured.ctx),
    (err) => err.code === 'ENV_NOT_CONFIGURED'
  );
});

test('Isolasi penuh DEV & PROD: DB/Drive terpisah, anti cross-connect, anti demo/reset di PROD, dan re-setup PROD non-destruktif', () => {
  const cloud = createSharedGoogleCloud();
  const dev = cloud.createProjectSandbox();
  const prod = cloud.createProjectSandbox();

  // 1. Setup DEV
  vm.runInContext('initProgsholDevEnvironment()', dev.ctx);
  const devSetup = vm.runInContext('setupProgsholDatabase()', dev.ctx);
  assert.equal(devSetup.environment, 'development');
  assert.equal(cloud.spreadsheets.get(devSetup.spreadsheetId).getName(), 'Progshol_Database_DEV');
  assert.equal(cloud.folders.get(devSetup.drive.rootFolderId).getName(), 'Progshol_Storage_DEV');
  assert.equal(cloud.spreadsheets.get(devSetup.spreadsheetId).getSheetByName('_env')._isHidden(), true);

  const devMaster = vm.runInContext('seedProgsholData({ year: 2026 })', dev.ctx);
  const devDemo = vm.runInContext('seedProgsholDemoData({ year: 2026 })', dev.ctx);
  assert.ok(devDemo.inserted.programs > 0);

  // 2. Setup PROD: tanpa allowCreate ketika SPREADSHEET_ID kosong -> DITOLAK (tidak membuat DB kosong diam-diam)
  vm.runInContext('initProgsholProdEnvironment()', prod.ctx);
  assert.throws(
    () => vm.runInContext('setupProgsholDatabase()', prod.ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.equal(cloud.spreadsheets.size, 1, 'PROD tidak boleh diam-diam membuat Spreadsheet tanpa allowCreate');

  // Inisialisasi pertama PROD eksplisit via setupProgsholProdInitialDatabase()
  const prodSetup = vm.runInContext('setupProgsholProdInitialDatabase()', prod.ctx);
  assert.equal(prodSetup.environment, 'production');
  assert.notEqual(prodSetup.spreadsheetId, devSetup.spreadsheetId);
  assert.equal(cloud.spreadsheets.get(prodSetup.spreadsheetId).getName(), 'Progshol_Database');
  assert.equal(cloud.folders.get(prodSetup.drive.rootFolderId).getName(), 'Progshol_Storage');

  const prodMaster = vm.runInContext('seedProgsholData({ year: 2026 })', prod.ctx);
  const prodAdminToken = vm.runInContext(
    `apiDispatch('auth.login', { email: 'owner.pribadi@gmail.com', password: '${prodMaster.generatedAdminPassword}' }).data.token`,
    prod.ctx
  );

  // Buat 1 program nyata organisasi di PROD
  const prodPrg = vm.runInContext(
    `apiDispatch('programs.create', {
      division_id: 'DIV-PENEROBOS',
      name: 'Program Resmi Organisasi 2026',
      description: 'Data asli organisasi',
      start_date: '2026-06-01',
      end_date: '2026-06-15',
      pic_name: 'Pengurus Resmi',
      budgets: [{ item_name: 'Konsumsi', quantity: 50, unit: 'paket', unit_price: 20000 }],
      submitNow: false
    }, '${prodAdminToken}')`,
    prod.ctx
  );
  assert.equal(prodPrg.ok, true);

  // 3. Data DEV tidak pernah muncul di PROD & sebaliknya
  const prodPrograms = vm.runInContext("Database.getAll('programs', { bypassCache: true })", prod.ctx);
  const devPrograms = vm.runInContext("Database.getAll('programs', { bypassCache: true })", dev.ctx);
  assert.equal(prodPrograms.length, 1);
  assert.equal(prodPrograms[0].name, 'Program Resmi Organisasi 2026');
  assert.ok(devPrograms.every((p) => p.name !== 'Program Resmi Organisasi 2026'));

  // 4. Demo seeder & DevTools reset/reseed DITOLAK di PROD
  assert.throws(
    () => vm.runInContext('seedProgsholDemoData()', prod.ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => vm.runInContext("resetProgsholDevData({ confirm: 'RESET-DEV' })", prod.ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => vm.runInContext("reseedProgsholDevData({ confirm: 'RESET-DEV' })", prod.ctx),
    (err) => err.code === 'FORBIDDEN'
  );

  // 5. Re-setup & re-seed PROD berulang kali bersifat non-destruktif (data asli tetap utuh)
  vm.runInContext('setupProgsholDatabase()', prod.ctx);
  vm.runInContext('seedProgsholData({ year: 2026 })', prod.ctx);
  const prodProgramsAfter = vm.runInContext("Database.getAll('programs', { bypassCache: true })", prod.ctx);
  assert.equal(prodProgramsAfter.length, 1);
  assert.equal(prodProgramsAfter[0].id, prodPrg.data.id);

  // 6. Anti cross-connect: mengarahkan DEV ke Spreadsheet PROD ditolak ENV_MISMATCH
  assert.throws(
    () => vm.runInContext(`setupProgsholDatabase({ spreadsheetId: '${prodSetup.spreadsheetId}' })`, dev.ctx),
    (err) => err.code === 'ENV_MISMATCH'
  );
  dev.props.set('PROGSHOL_SPREADSHEET_ID', prodSetup.spreadsheetId);
  vm.runInContext('Database.resetConnection()', dev.ctx);
  assert.throws(
    () => vm.runInContext("Database.getAll('programs', { bypassCache: true })", dev.ctx),
    (err) => err.code === 'ENV_MISMATCH'
  );
  // Kembalikan DEV ke Spreadsheet DEV miliknya
  dev.props.set('PROGSHOL_SPREADSHEET_ID', devSetup.spreadsheetId);
  vm.runInContext('Database.resetConnection()', dev.ctx);

  // 7. Reset & Reseed di DEV: wajib konfirmasi 'RESET-DEV', hapus data transaksional, pertahankan master
  assert.throws(
    () => vm.runInContext('resetProgsholDevData({})', dev.ctx),
    (err) => err.code === 'VALIDATION_ERROR'
  );
  const resetRes = vm.runInContext("resetProgsholDevData({ confirm: 'RESET-DEV' })", dev.ctx);
  assert.ok(resetRes.cleared.programs > 0);
  assert.equal(vm.runInContext("Database.getAll('programs', { bypassCache: true }).length", dev.ctx), 0);
  assert.equal(vm.runInContext("Database.getAll('divisions', { bypassCache: true }).length", dev.ctx), 5);
  assert.ok(vm.runInContext("Database.getAll('users', { bypassCache: true }).length", dev.ctx) >= 1);

  const reseedRes = vm.runInContext("reseedProgsholDevData({ confirm: 'RESET-DEV' })", dev.ctx);
  assert.ok(reseedRes.demo.inserted.programs > 0);
  // Pastikan data PROD tetap 100% tidak terpengaruh reset/reseed DEV
  assert.equal(vm.runInContext("Database.getAll('programs', { bypassCache: true }).length", prod.ctx), 1);

  // 8. Guard ganti environment tanpa konfirmasi eksplisit
  assert.throws(
    () => vm.runInContext("initProgsholEnvironment('development')", prod.ctx),
    (err) => err.code === 'FORBIDDEN'
  );

  // 9. Penanda visual doGet: DEV ada [DEV] & label DEVELOPMENT, PROD bersih
  const devOut = vm.runInContext('doGet({})', dev.ctx);
  const prodOut = vm.runInContext('doGet({})', prod.ctx);
  assert.equal(devOut._tpl.envName, 'development');
  assert.equal(devOut._tpl.envLabel, 'DEVELOPMENT');
  assert.ok(devOut._title.startsWith('[DEV] '));
  assert.equal(prodOut._tpl.envName, 'production');
  assert.equal(prodOut._tpl.envLabel, '');
  assert.equal(prodOut._title.includes('[DEV]'), false);
});

test('clasp-env wrapper: validasi scriptId berbeda, konfirmasi PROD, blokir prod pull, dan pulihkan .clasp.json ke DEV', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'progshol-clasp-env-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });

    // 1. Jika scriptId DEV == PROD -> ditolak keras
    fs.writeFileSync(path.join(tmpDir, '.clasp.dev.json'), JSON.stringify({ scriptId: 'SAME_ID', rootDir: './src' }));
    fs.writeFileSync(path.join(tmpDir, '.clasp.prod.json'), JSON.stringify({ scriptId: 'SAME_ID', rootDir: './src' }));
    assert.throws(() => claspEnv.validateDistinctBindings(tmpDir), /SAMA/);

    // 2. Pisahkan scriptId DEV dan PROD
    fs.writeFileSync(path.join(tmpDir, '.clasp.dev.json'), JSON.stringify({ scriptId: 'DEV_SCRIPT_111', rootDir: './src' }));
    fs.writeFileSync(path.join(tmpDir, '.clasp.prod.json'), JSON.stringify({ scriptId: 'PROD_SCRIPT_222', rootDir: './src' }));

    const calls = [];
    let observedActiveDuringClasp = null;
    const mockExec = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (cmd === 'npx' && args[0] === 'clasp') {
        observedActiveDuringClasp = JSON.parse(fs.readFileSync(path.join(tmpDir, '.clasp.json'), 'utf8'));
      }
      return 0;
    };

    // 3. prod pull tanpa --force ditolak
    await assert.rejects(
      () => claspEnv.runClaspForEnv('prod', 'pull', [], { rootDir: tmpDir, execFn: mockExec }),
      /diblokir/
    );

    // 4. prod push dibatalkan jika konfirmasi salah
    await assert.rejects(
      () => claspEnv.runClaspForEnv('prod', 'push', [], {
        rootDir: tmpDir,
        execFn: mockExec,
        confirmFn: async () => 'SALAH'
      }),
      /Dibatalkan/
    );

    // 5. prod push berhasil dengan konfirmasi "PRODUCTION", menjalankan preflight + test, dan memulihkan .clasp.json ke DEV
    calls.length = 0;
    await claspEnv.runClaspForEnv('prod', 'push', [], {
      rootDir: tmpDir,
      execFn: mockExec,
      confirmFn: async () => 'PRODUCTION'
    });
    assert.deepEqual(calls[0], ['npm', 'run', 'preflight']);
    assert.deepEqual(calls[1], ['npm', 'test']);
    assert.deepEqual(calls[2], ['npx', 'clasp', 'push']);
    assert.equal(observedActiveDuringClasp.scriptId, 'PROD_SCRIPT_222');

    // Setelah prod push selesai, .clasp.json HARUS kembali menunjuk DEV
    const restoredActive = JSON.parse(fs.readFileSync(path.join(tmpDir, '.clasp.json'), 'utf8'));
    assert.equal(restoredActive.scriptId, 'DEV_SCRIPT_111');

    // 6. prod create menangani quirk src/.clasp.json dan memulihkan .clasp.json ke DEV
    fs.unlinkSync(path.join(tmpDir, '.clasp.prod.json'));
    await claspEnv.createEnvProject('prod', {
      rootDir: tmpDir,
      execFn: () => {
        fs.writeFileSync(path.join(tmpDir, 'src', '.clasp.json'), JSON.stringify({ scriptId: 'NEW_PROD_333', rootDir: './src' }));
        return 0;
      }
    });
    const newProd = JSON.parse(fs.readFileSync(path.join(tmpDir, '.clasp.prod.json'), 'utf8'));
    assert.equal(newProd.scriptId, 'NEW_PROD_333');
    assert.equal(fs.existsSync(path.join(tmpDir, 'src', '.clasp.json')), false);
    const activeAfterCreate = JSON.parse(fs.readFileSync(path.join(tmpDir, '.clasp.json'), 'utf8'));
    assert.equal(activeAfterCreate.scriptId, 'DEV_SCRIPT_111');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
