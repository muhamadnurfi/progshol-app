const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createGasMockEnv(ownerEmail = 'pemilik@gmail.com') {
  const props = new Map();
  const spreadsheets = new Map();
  const folders = new Map();
  const logs = [];
  let idCounter = 1;

  function makeSheet(name) {
    const rows = [];
    const styles = { frozenRows: 0, headerBold: false, headerBg: null, headerColor: null };
    return {
      _name: name,
      _rows: rows,
      _styles: styles,
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows: (n) => { styles.frozenRows = n; },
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
        setFontWeight: (w) => { styles.headerBold = w === 'bold'; },
        setBackground: (bg) => { styles.headerBg = bg; },
        setFontColor: (fg) => { styles.headerColor = fg; }
      })
    };
  }

  function makeSpreadsheet(name) {
    const id = 'SS-' + idCounter++;
    const sheetList = [makeSheet('Sheet1')];
    const ss = {
      _name: name,
      _sheets: sheetList,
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
    const folder = {
      _name: name,
      _children: children,
      getId: () => id,
      getName: () => name,
      getUrl: () => 'https://drive.google.com/drive/folders/' + id,
      getFoldersByName: (target) => {
        const matches = children.filter((c) => c.getName() === target);
        let idx = 0;
        return {
          hasNext: () => idx < matches.length,
          next: () => matches[idx++]
        };
      },
      createFolder: (childName) => {
        const child = makeFolder(childName);
        children.push(child);
        return child;
      }
    };
    folders.set(id, folder);
    return folder;
  }

  const sandbox = {
    Logger: { log: (msg) => logs.push(msg) },
    Session: {
      getScriptTimeZone: () => 'Asia/Jakarta',
      getEffectiveUser: () => ({ getEmail: () => ownerEmail })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v))
      })
    },
    SpreadsheetApp: {
      create: (name) => makeSpreadsheet(name),
      openById: (id) => {
        if (!spreadsheets.has(id)) throw new Error('Spreadsheet not found: ' + id);
        return spreadsheets.get(id);
      }
    },
    DriveApp: {
      createFolder: (name) => makeFolder(name),
      getFolderById: (id) => {
        if (!folders.has(id)) throw new Error('Folder not found: ' + id);
        return folders.get(id);
      }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      formatDate: () => '2026-12-18T15:35:00+07:00',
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
    'src/Backend/Utils.gs',
    'src/Database/Schema.gs',
    'src/Database/Setup.gs',
    'src/Database/Seed.gs'
  ];
  for (const rel of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }

  return { ctx, props, spreadsheets, folders, logs };
}

test('Schema mendefinisikan tepat 19 entitas valid dengan kolom unik dan round-trip toRowArray/fromRowArray', () => {
  const { ctx } = createGasMockEnv();
  const tableNames = vm.runInContext('Schema.getAllTableNames()', ctx);
  assert.equal(tableNames.length, 19);

  for (const name of tableNames) {
    const tbl = vm.runInContext(`Schema.getTable('${name}')`, ctx);
    assert.equal(tbl.primaryKey, 'id');
    assert.equal(tbl.columns[0], 'id', `Kolom pertama ${name} harus id`);
    const uniqueCols = new Set(tbl.columns);
    assert.equal(uniqueCols.size, tbl.columns.length, `Kolom duplikat ditemukan di ${name}`);
  }

  const roundTrip = vm.runInContext(`
    var row = Schema.toRowArray('divisions', { id: 'DIV-1', code: 'TEST', name: 'Uji', is_active: true });
    Schema.fromRowArray('divisions', row);
  `, ctx);
  assert.equal(roundTrip.id, 'DIV-1');
  assert.equal(roundTrip.code, 'TEST');
  assert.equal(roundTrip.is_active, true);
});

test('Utils.hashPassword dan verifyPassword bekerja dengan salted SHA-256 stretching', () => {
  const { ctx } = createGasMockEnv();
  const ok = vm.runInContext(`
    var salt = Utils.generateSalt();
    var hash = Utils.hashPassword('Rahasia123!', salt, 'pepper-test');
    var legacyHash = Utils.hashPassword('Rahasia123!', salt, 'pepper-test', 1000);
    ({
      formatOk: hash.indexOf('sha256$50$') === 0 && hash.indexOf('Rahasia123!') === -1,
      valid: Utils.verifyPassword('Rahasia123!', salt, hash, 'pepper-test'),
      legacyValid: Utils.verifyPassword('Rahasia123!', salt, legacyHash, 'pepper-test'),
      legacyNeedsRehash: Utils.needsHashRehash(legacyHash),
      invalidPass: Utils.verifyPassword('Salah123!', salt, hash, 'pepper-test'),
      invalidPepper: Utils.verifyPassword('Rahasia123!', salt, hash, 'pepper-lain')
    })
  `, ctx);

  assert.equal(ok.formatOk, true);
  assert.equal(ok.valid, true);
  assert.equal(ok.legacyValid, true);
  assert.equal(ok.legacyNeedsRehash, true);
  assert.equal(ok.invalidPass, false);
  assert.equal(ok.invalidPepper, false);
});

test('Setup.run() membentuk Progshol_Database (19 sheet) & Progshol_Storage (5 subfolder) secara idempoten', () => {
  const { ctx, props, spreadsheets, folders } = createGasMockEnv();

  const first = vm.runInContext('setupProgsholDatabase()', ctx);
  assert.equal(first.spreadsheetCreated, true);
  assert.equal(first.sheets.createdSheets.length, 19);
  assert.equal(first.drive.created, true);
  assert.equal(Object.keys(first.drive.subfolders).length, 5);
  assert.ok(props.get('PROGSHOL_SPREADSHEET_ID'));
  assert.ok(props.get('PROGSHOL_DRIVE_ROOT_FOLDER_ID'));
  assert.ok(props.get('PROGSHOL_AUTH_PEPPER'));

  const ss = spreadsheets.get(first.spreadsheetId);
  assert.equal(ss._name, 'Progshol_Database');
  assert.equal(ss.getSheetByName('Sheet1'), null, 'Sheet1 kosong seharusnya terhapus');
  assert.equal(ss.getSheets().length, 19);
  assert.equal(ss.getSheetByName('programs')._styles.frozenRows, 1);
  assert.equal(ss.getSheetByName('programs')._styles.headerBg, '#123B36');

  const rootFolder = folders.get(first.drive.rootFolderId);
  assert.equal(rootFolder.getName(), 'Progshol_Storage');
  assert.equal(rootFolder._children.length, 5);

  // Jalankan ulang: harus idempoten (tidak membuat sheet atau folder baru)
  const second = vm.runInContext('setupProgsholDatabase()', ctx);
  assert.equal(second.spreadsheetCreated, false);
  assert.equal(second.sheets.createdSheets.length, 0);
  assert.equal(second.sheets.verifiedSheets.length, 19);
  assert.equal(second.drive.created, false);
  assert.equal(rootFolder._children.length, 5);
});

test('Seed.run() mengisi data master wajib secara idempoten & memakai email pribadi pemilik script', () => {
  const { ctx, spreadsheets } = createGasMockEnv('muhammadnurfi11@gmail.com');
  const setupRes = vm.runInContext('setupProgsholDatabase()', ctx);
  const seed1 = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  assert.equal(seed1.adminEmail, 'muhammadnurfi11@gmail.com');
  assert.ok(seed1.generatedAdminPassword && seed1.generatedAdminPassword.startsWith('Progshol-'));
  assert.equal(seed1.inserted.roles, 4);
  assert.equal(seed1.inserted.permissions, 22);
  assert.equal(seed1.inserted.divisions, 5);
  assert.equal(seed1.inserted.work_years, 1);
  assert.equal(seed1.inserted.users, 1);
  assert.equal(seed1.inserted.audit_logs, 1);

  const ss = spreadsheets.get(setupRes.spreadsheetId);
  const usersRows = ss.getSheetByName('users')._rows;
  assert.equal(usersRows.length, 2); // header + 1 admin
  const adminObj = vm.runInContext("Schema.fromRowArray('users', SpreadsheetApp.openById(Config.getSpreadsheetId()).getSheetByName('users').getRange(2,1,1,13).getValues()[0])", ctx);
  assert.equal(adminObj.email, 'muhammadnurfi11@gmail.com');
  assert.equal(adminObj.must_change_password, true);
  assert.equal(adminObj.can_approve_as_keimaman, false);
  assert.ok(adminObj.password_hash.startsWith('sha256$50$'));

  // Verifikasi Admin tidak otomatis punya permission programs.approve (PRD 3.1.A)
  const rpRows = ss.getSheetByName('role_permissions')._rows.slice(1);
  const adminHasApprove = rpRows.some((r) => r[1] === 'ROLE-ADMIN' && r[2] === 'PERM-PRG-APPROVE');
  const keimamanHasApprove = rpRows.some((r) => r[1] === 'ROLE-KEIMAMAN' && r[2] === 'PERM-PRG-APPROVE');
  assert.equal(adminHasApprove, false);
  assert.equal(keimamanHasApprove, true);

  // Jalankan ulang Seed.run(): harus idempoten (0 insert baru)
  const seed2 = vm.runInContext('seedProgsholData({ year: 2026 })', ctx);
  assert.equal(seed2.inserted.roles, 0);
  assert.equal(seed2.inserted.permissions, 0);
  assert.equal(seed2.inserted.role_permissions, 0);
  assert.equal(seed2.inserted.divisions, 0);
  assert.equal(seed2.inserted.work_years, 0);
  assert.equal(seed2.inserted.users, 0);
  assert.equal(seed2.inserted.audit_logs, 0);
});

test('Seed.runDemo() mengisi akun & data Program Amal Solih contoh secara idempoten', () => {
  const { ctx } = createGasMockEnv('muhammadnurfi11@gmail.com');
  vm.runInContext('setupProgsholDatabase()', ctx);
  vm.runInContext('seedProgsholData({ year: 2026 })', ctx);

  const demo1 = vm.runInContext('seedProgsholDemoData({ year: 2026 })', ctx);
  assert.equal(demo1.inserted.users, 6);
  assert.equal(demo1.inserted.work_years, 1);
  assert.equal(demo1.inserted.programs, 4);
  assert.equal(demo1.inserted.program_budgets, 10);
  assert.equal(demo1.inserted.program_approvals, 2);
  assert.equal(demo1.inserted.budget_revisions, 1);
  assert.equal(demo1.inserted.budget_transactions, 3);
  assert.equal(demo1.inserted.program_evaluations, 1);

  // Jalankan ulang: harus idempoten (0 duplikasi)
  const demo2 = vm.runInContext('seedProgsholDemoData({ year: 2026 })', ctx);
  assert.equal(demo2.inserted.users, 0);
  assert.equal(demo2.inserted.programs, 0);
  assert.equal(demo2.inserted.program_budgets, 0);
  assert.equal(demo2.inserted.budget_transactions, 0);
});
