const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage4Env() {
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
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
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
  // Sengaja muat Auth/UserService/AuditService SEBELUM Code.gs untuk menguji keamanan urutan load file .gs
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

test('Auth login, verifySession, changePassword, logout, dan proteksi tidak bocorkan hash/salt', () => {
  const { ctx } = createStage4Env();

  // Password salah ditolak
  const badLogin = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'WrongPassword!' })", ctx);
  assert.equal(badLogin.ok, false);
  assert.equal(badLogin.error.code, 'UNAUTHORIZED');

  // Login valid
  const login = vm.runInContext("apiDispatch('auth.login', { email: 'ADMIN@gmail.com', password: 'AdminPassword123!' })", ctx);
  assert.equal(login.ok, true);
  assert.ok(login.data.token.length >= 32);
  assert.equal(login.data.user.role_code, 'ADMIN');
  assert.equal(login.data.user.password_hash, undefined, 'password_hash tidak boleh terekspos');
  assert.equal(login.data.user.password_salt, undefined, 'password_salt tidak boleh terekspos');

  // auth.me dengan token valid
  const me = vm.runInContext(`apiDispatch('auth.me', {}, '${login.data.token}')`, ctx);
  assert.equal(me.ok, true);
  assert.equal(me.data.user.email, 'admin@gmail.com');

  // Ganti password
  const chg = vm.runInContext(
    `apiDispatch('auth.changePassword', { currentPassword: 'AdminPassword123!', newPassword: 'NewStrongPass456!' }, '${login.data.token}')`,
    ctx
  );
  assert.equal(chg.ok, true);

  // Login ulang pakai password lama gagal, pakai password baru berhasil
  const oldPass = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'AdminPassword123!' })", ctx);
  assert.equal(oldPass.ok, false);
  const newPass = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'NewStrongPass456!' })", ctx);
  assert.equal(newPass.ok, true);
  assert.equal(newPass.data.user.must_change_password, false);

  // Logout membatalkan sesi
  const out = vm.runInContext(`apiDispatch('auth.logout', {}, '${login.data.token}')`, ctx);
  assert.equal(out.ok, true);
  const afterLogout = vm.runInContext(`apiDispatch('auth.me', {}, '${login.data.token}')`, ctx);
  assert.equal(afterLogout.ok, false);
  assert.equal(afterLogout.error.code, 'UNAUTHORIZED');
});

test('Authorization menegakkan BR-05, BR-06 (anti self-approval), BR-07 (Keuangan), PRD 3.1.A (Admin), dan scope divisi', () => {
  const { ctx } = createStage4Env();

  const admin = vm.runInContext("Auth.login('admin@gmail.com', 'AdminPassword123!').user", ctx);
  const keim1 = vm.runInContext("Auth.login('keimaman@progshol.org', 'DemoPassword123!').user", ctx);
  const keim2 = vm.runInContext("Auth.login('keimaman2@progshol.org', 'DemoPassword123!').user", ctx);
  const keu = vm.runInContext("Auth.login('keuangan@progshol.org', 'DemoPassword123!').user", ctx);
  const pen = vm.runInContext("Auth.login('penerobos@progshol.org', 'DemoPassword123!').user", ctx);

  // Program diajukan oleh keim1 (PRG-DEMO-004) dan oleh penerobos (PRG-DEMO-001)
  const prgKeim1 = vm.runInContext("Database.findById('programs', 'PRG-DEMO-004')", ctx);
  const prgPen = vm.runInContext("Database.findById('programs', 'PRG-DEMO-001')", ctx);
  const prgMM = vm.runInContext("Database.findById('programs', 'PRG-DEMO-002')", ctx);

  // BR-06: keim1 TIDAK boleh menyetujui pengajuannya sendiri, tetapi keim2 BOLEH
  assert.throws(
    () => vm.runInContext(`Authorization.requireCanApproveProgram(${JSON.stringify(keim1)}, ${JSON.stringify(prgKeim1)})`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.equal(
    vm.runInContext(`Authorization.requireCanApproveProgram(${JSON.stringify(keim2)}, ${JSON.stringify(prgKeim1)})`, ctx),
    true
  );

  // BR-07: Keuangan TIDAK boleh menyetujui program, tapi boleh memeriksa & mencatat realisasi
  assert.throws(
    () => vm.runInContext(`Authorization.requireCanApproveProgram(${JSON.stringify(keu)}, ${JSON.stringify(prgPen)})`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.equal(vm.runInContext(`Authorization.requireCanReviewBudget(${JSON.stringify(keu)})`, ctx), true);
  assert.equal(vm.runInContext(`Authorization.requireCanRecordRealization(${JSON.stringify(keu)})`, ctx), true);

  // PRD 3.1.A: Admin tidak otomatis berwenang menyetujui program
  assert.throws(
    () => vm.runInContext(`Authorization.requireCanApproveProgram(${JSON.stringify(admin)}, ${JSON.stringify(prgPen)})`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );

  // Scope divisi: User Penerobos boleh akses program Penerobos, tapi ditolak pada program Muda-mudi
  assert.equal(vm.runInContext(`Authorization.canAccessProgram(${JSON.stringify(pen)}, ${JSON.stringify(prgPen)})`, ctx), true);
  assert.equal(vm.runInContext(`Authorization.canAccessProgram(${JSON.stringify(pen)}, ${JSON.stringify(prgMM)})`, ctx), false);
});

test('UserService mengelola pengguna, divisi, tahun kerja aktif, dan membatalkan sesi user nonaktif', () => {
  const { ctx } = createStage4Env();

  const adminToken = vm.runInContext("apiDispatch('auth.login', { email: 'admin@gmail.com', password: 'AdminPassword123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'penerobos@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // User Divisi ditolak mengelola users maupun membaca audit log
  const penUsers = vm.runInContext(`apiDispatch('users.list', {}, '${penToken}')`, ctx);
  assert.equal(penUsers.ok, false);
  assert.equal(penUsers.error.code, 'FORBIDDEN');

  const penAudit = vm.runInContext(`apiDispatch('audit.list', {}, '${penToken}')`, ctx);
  assert.equal(penAudit.ok, false);
  assert.equal(penAudit.error.code, 'FORBIDDEN');

  // Admin membuat user baru PPG
  const created = vm.runInContext(
    `apiDispatch('users.create', { full_name: 'Staf PPG Baru', email: 'ppg2@progshol.org', password: 'PasswordBaru123!', role_code: 'USER_DIVISI', division_id: 'DIV-PPG' }, '${adminToken}')`,
    ctx
  );
  assert.equal(created.ok, true);
  assert.equal(created.data.role_code, 'USER_DIVISI');
  assert.equal(created.data.division_id, 'DIV-PPG');

  // User baru login lalu dinonaktifkan oleh Admin -> sesi langsung ditolak!
  const newUserLogin = vm.runInContext("apiDispatch('auth.login', { email: 'ppg2@progshol.org', password: 'PasswordBaru123!' })", ctx);
  assert.equal(newUserLogin.ok, true);

  const deact = vm.runInContext(
    `apiDispatch('users.update', { id: '${created.data.id}', is_active: false }, '${adminToken}')`,
    ctx
  );
  assert.equal(deact.ok, true);

  const verifyAfterDeact = vm.runInContext(`apiDispatch('auth.me', {}, '${newUserLogin.data.token}')`, ctx);
  assert.equal(verifyAfterDeact.ok, false);
  assert.equal(verifyAfterDeact.error.code, 'UNAUTHORIZED');

  // Admin membuat Tahun Kerja 2027 dan mengaktifkannya -> hanya 1 tahun aktif
  const wyCreate = vm.runInContext(
    `apiDispatch('workYears.create', { year: 2027, is_active: true }, '${adminToken}')`,
    ctx
  );
  assert.equal(wyCreate.ok, true);
  const wyList = vm.runInContext(`apiDispatch('workYears.list', {}, '${adminToken}')`, ctx);
  const activeYears = wyList.data.filter((y) => y.is_active);
  assert.equal(activeYears.length, 1);
  assert.equal(activeYears[0].year, 2027);

  // Admin membaca Audit Log
  const logs = vm.runInContext(`apiDispatch('audit.list', { limit: 20 }, '${adminToken}')`, ctx);
  assert.equal(logs.ok, true);
  assert.ok(logs.data.some((l) => l.action === 'USER_CREATE'));
  assert.ok(logs.data.some((l) => l.action === 'WORK_YEAR_ACTIVATE'));
});
