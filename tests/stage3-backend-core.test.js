const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createBackendTestEnv({ lockShouldFail = false } = {}) {
  const props = new Map();
  const spreadsheets = new Map();
  const folders = new Map();
  const cacheStore = new Map();
  let idCounter = 1;
  let readCalls = 0;
  let lockAcquireCount = 0;
  let lockReleaseCount = 0;

  function makeSheet(name) {
    const rows = [];
    return {
      _name: name,
      _rows: rows,
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows: () => {},
      deleteRow: (rowNum) => {
        rows.splice(rowNum - 1, 1);
      },
      getRange: (startRow, startCol, numRows, numCols) => ({
        getValues: () => {
          readCalls++;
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
    const folder = {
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
      }
    };
    folders.set(id, folder);
    return folder;
  }

  const sandbox = {
    Logger: { log: () => {} },
    Session: {
      getScriptTimeZone: () => 'Asia/Jakarta',
      getEffectiveUser: () => ({ getEmail: () => 'owner@gmail.com' })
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
        tryLock: () => {
          if (lockShouldFail) return false;
          lockAcquireCount++;
          return true;
        },
        releaseLock: () => {
          lockReleaseCount++;
        }
      })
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
      formatDate: () => '2026-12-18T15:45:00+07:00',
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
    'src/Backend/Auth.gs',
    'src/Backend/Code.gs'
  ];
  for (const rel of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }

  return {
    ctx,
    cacheStore,
    getStats: () => ({ readCalls, lockAcquireCount, lockReleaseCount }),
    resetReadCalls: () => { readCalls = 0; }
  };
}

test('Database batch CRUD (insert, insertMany, findWhere, updateById, deleteById, deleteWhere)', () => {
  const { ctx } = createBackendTestEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);

  // insert tunggal dengan auto-ID & timestamps
  const inserted = vm.runInContext(`
    Database.insert('divisions', { code: 'TEST1', name: 'Divisi Uji 1', description: 'Desk 1', is_active: true })
  `, ctx);
  assert.ok(inserted.id.startsWith('DIV-'));
  assert.equal(inserted.code, 'TEST1');
  assert.ok(inserted.created_at);

  // insertMany batch
  const batch = vm.runInContext(`
    Database.insertMany('program_members', [
      { program_id: 'PRG-1', member_name: 'Ali', role_in_program: 'Anggota' },
      { program_id: 'PRG-1', member_name: 'Budi', role_in_program: 'Koordinator' },
      { program_id: 'PRG-2', member_name: 'Citra', role_in_program: 'Anggota' }
    ])
  `, ctx);
  assert.equal(batch.length, 3);

  const prg1Members = vm.runInContext("Database.findWhere('program_members', { program_id: 'PRG-1' })", ctx);
  assert.equal(prg1Members.length, 2);

  // updateById mengembalikan { before, after } dan menjaga PK immutable
  const updated = vm.runInContext(`
    Database.updateById('divisions', '${inserted.id}', { id: 'HACKED', name: 'Divisi Uji 1 Rev' })
  `, ctx);
  assert.equal(updated.before.name, 'Divisi Uji 1');
  assert.equal(updated.after.name, 'Divisi Uji 1 Rev');
  assert.equal(updated.after.id, inserted.id);

  // deleteWhere menghapus hanya baris cocok
  const delCount = vm.runInContext("Database.deleteWhere('program_members', { program_id: 'PRG-1' })", ctx);
  assert.equal(delCount, 2);
  const remaining = vm.runInContext("Database.getAll('program_members')", ctx);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].member_name, 'Citra');

  // deleteById
  const deletedDiv = vm.runInContext(`Database.deleteById('divisions', '${inserted.id}')`, ctx);
  assert.equal(deletedDiv.id, inserted.id);
  assert.equal(vm.runInContext(`Database.findById('divisions', '${inserted.id}')`, ctx), null);
});

test('Database menegakkan validasi required, unique, dan larangan ubah/hapus tabel append-only', () => {
  const { ctx } = createBackendTestEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', ctx);

  // Required check
  assert.throws(
    () => vm.runInContext("Database.insert('divisions', { code: 'NO_NAME' })", ctx),
    (err) => err.code === 'VALIDATION_ERROR'
  );

  // Unique check (case-insensitive)
  vm.runInContext("Database.insert('divisions', { code: 'UNIK', name: 'Divisi Unik' })", ctx);
  assert.throws(
    () => vm.runInContext("Database.insert('divisions', { code: 'unik', name: 'Divisi Duplikat' })", ctx),
    (err) => err.code === 'CONFLICT'
  );

  // Append-only enforcement pada audit_logs
  const audit = vm.runInContext(`
    Database.insert('audit_logs', { action: 'TEST_ACTION', entity_type: 'programs', entity_id: 'PRG-1' })
  `, ctx);
  assert.ok(audit.id.startsWith('AUD-'));

  assert.throws(
    () => vm.runInContext(`Database.updateById('audit_logs', '${audit.id}', { action: 'TAMPERED' })`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => vm.runInContext(`Database.deleteById('audit_logs', '${audit.id}')`, ctx),
    (err) => err.code === 'FORBIDDEN'
  );
});

test('Database caching 2 lapis mengurangi read spreadsheet dan otomatis invalidasi saat tulis', () => {
  const env = createBackendTestEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', env.ctx);
  vm.runInContext('seedProgsholData({ year: 2026 })', env.ctx);

  env.resetReadCalls();
  const first = vm.runInContext("Database.getAll('divisions')", env.ctx);
  assert.equal(first.length, 5);
  assert.equal(env.getStats().readCalls, 1);

  // Panggilan kedua dari memoCache -> 0 tambahan read spreadsheet
  const second = vm.runInContext("Database.getAll('divisions')", env.ctx);
  assert.equal(second.length, 5);
  assert.equal(env.getStats().readCalls, 1);

  // Insert baru menginvalidasi cache -> data baru langsung terbaca
  vm.runInContext("Database.insert('divisions', { code: 'BARU', name: 'Divisi Baru' })", env.ctx);
  const third = vm.runInContext("Database.getAll('divisions')", env.ctx);
  assert.equal(third.length, 6);
});

test('LockService bersifat re-entrant, selalu release saat error, dan melempar LOCK_TIMEOUT jika gagal', () => {
  const env = createBackendTestEnv();
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', env.ctx);

  // Nested withLock hanya acquire & release 1 kali
  vm.runInContext(`
    Database.withLock(function () {
      Database.insert('divisions', { code: 'L1', name: 'Lock 1' });
      Database.insert('divisions', { code: 'L2', name: 'Lock 2' });
    });
  `, env.ctx);
  assert.equal(env.getStats().lockAcquireCount, 1);
  assert.equal(env.getStats().lockReleaseCount, 1);

  // Error di dalam withLock tetap memanggil releaseLock
  assert.throws(() => {
    vm.runInContext("Database.withLock(function () { throw new Error('boom'); })", env.ctx);
  });
  assert.equal(env.getStats().lockAcquireCount, 2);
  assert.equal(env.getStats().lockReleaseCount, 2);

  // Lock timeout
  const busyEnv = createBackendTestEnv({ lockShouldFail: true });
  vm.runInContext('setupProgsholDatabase({ skipDrive: true })', busyEnv.ctx);
  assert.throws(
    () => vm.runInContext("Database.insert('divisions', { code: 'BUSY', name: 'Sibuk' })", busyEnv.ctx),
    (err) => err.code === 'LOCK_TIMEOUT'
  );
});

test('ApiRouter & apiDispatch menangani system.health, route terproteksi, dan error terstruktur', () => {
  const { ctx } = createBackendTestEnv();
  vm.runInContext('setupProgsholDatabase()', ctx);

  const health = vm.runInContext("apiDispatch('system.health')", ctx);
  assert.equal(health.ok, true);
  assert.equal(health.data.app, 'Progshol');
  assert.equal(health.data.databaseReady, true);
  assert.equal(health.data.verifiedSheets, 19);
  assert.equal(health.data.driveConfigured, true);

  const unknown = vm.runInContext("apiDispatch('unknown.endpoint')", ctx);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'NOT_IMPLEMENTED');

  // Custom error dari route dipetakan rapi oleh apiDispatch
  vm.runInContext(`
    ApiRouter.register('test.validation', {
      isPublic: true,
      handler: function () {
        throw Response.createError(Response.CODES.VALIDATION_ERROR, 'Input tidak sah');
      }
    });
  `, ctx);
  const errRes = vm.runInContext("apiDispatch('test.validation')", ctx);
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error.code, 'VALIDATION_ERROR');
  assert.equal(errRes.error.message, 'Input tidak sah');
});
