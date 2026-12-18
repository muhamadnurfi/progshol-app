const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function createStage6Env() {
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
        const fid = 'FILE-' + idCounter++;
        const fileObj = {
          getId: () => fid,
          getName: () => blob.name,
          getUrl: () => 'https://drive.google.com/file/d/' + fid
        };
        files.push(fileObj);
        return fileObj;
      }
    };
    folders.set(id, folder);
    return folder;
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
      formatDate: (d) => new Date(d).toISOString(),
      computeDigest: (_alg, input) => {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Decode: (b64) => Array.from(Buffer.from(b64, 'base64')),
      newBlob: (bytes, mimeType, name) => ({ bytes, mimeType, name })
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

test('ProgramService create Draft -> update -> submit, kalkulasi anggaran otomatis (BR-09, BR-10), dan larangan edit setelah Diajukan', () => {
  const { ctx } = createStage6Env();
  const ppgToken = vm.runInContext("apiDispatch('auth.login', { email: 'ppg@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Buat Draft dengan komponen anggaran (total dihitung otomatis backend = 1.800.000 + 700.000 = 2.500.000)
  const created = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Cerdas Cermat Caberawit',
      description: 'Lomba hafalan dan pemahaman agama anak-anak',
      objective: 'Memotivasi belajar anak-anak PPG',
      start_date: '2026-09-10',
      end_date: '2026-09-20',
      pic_name: 'Nurul Aini',
      supporting_division_ids: ['DIV-MUDA-MUDI', 'DIV-PPG'],
      members: ['Ratna Dewi', 'Fajar Sidik'],
      budgets: [
        { item_name: 'Konsumsi', description: 'Snack peserta', quantity: 120, unit: 'kotak', unit_price: 15000 },
        { item_name: 'Hadiah', description: 'Piala & bingkisan', quantity: 1, unit: 'paket', unit_price: 700000 }
      ]
    }, '${ppgToken}')
  `, ctx);

  assert.equal(created.ok, true);
  assert.equal(created.data.status, 'Draft');
  assert.equal(created.data.division_id, 'DIV-PPG');
  assert.equal(created.data.proposed_budget_total, 2500000);
  // Divisi utama (DIV-PPG) otomatis dibersihkan dari supporting_divisions (BR-02)
  assert.equal(created.data.supporting_divisions.length, 1);
  assert.equal(created.data.supporting_divisions[0].division_id, 'DIV-MUDA-MUDI');
  assert.equal(created.data.members.length, 2);
  assert.equal(created.data.budgets.length, 2);

  // Update saat Draft berhasil
  const updated = vm.runInContext(`
    apiDispatch('programs.update', {
      id: '${created.data.id}',
      name: 'Cerdas Cermat Caberawit 2026'
    }, '${ppgToken}')
  `, ctx);
  assert.equal(updated.ok, true);
  assert.equal(updated.data.name, 'Cerdas Cermat Caberawit 2026');

  // Ajukan program (Draft -> Diajukan)
  const submitted = vm.runInContext(`apiDispatch('programs.submit', { id: '${created.data.id}' }, '${ppgToken}')`, ctx);
  assert.equal(submitted.ok, true);
  assert.equal(submitted.data.status, 'Diajukan');
  assert.ok(submitted.data.submitted_at);

  // Setelah Diajukan, tidak boleh diubah langsung maupun dihapus (PRD 4.3)
  const editBlocked = vm.runInContext(`
    apiDispatch('programs.update', { id: '${created.data.id}', name: 'Ubah Paksa' }, '${ppgToken}')
  `, ctx);
  assert.equal(editBlocked.ok, false);
  assert.equal(editBlocked.error.code, 'CONFLICT');

  const deleteBlocked = vm.runInContext(`apiDispatch('programs.deleteDraft', { id: '${created.data.id}' }, '${ppgToken}')`, ctx);
  assert.equal(deleteBlocked.ok, false);
  assert.equal(deleteBlocked.error.code, 'CONFLICT');
});

test('ProgramService menegakkan scope divisi, larangan Keuangan membuat program, hapus draft, arsip, dan upload lampiran', () => {
  const { ctx } = createStage6Env();
  const keuToken = vm.runInContext("apiDispatch('auth.login', { email: 'keuangan@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const penToken = vm.runInContext("apiDispatch('auth.login', { email: 'penerobos@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);
  const keimToken = vm.runInContext("apiDispatch('auth.login', { email: 'keimaman@progshol.org', password: 'DemoPassword123!' }).data.token", ctx);

  // Keuangan tidak boleh membuat program
  const keuCreate = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Program Ilegal',
      description: 'Test',
      start_date: '2026-09-01',
      end_date: '2026-09-05',
      pic_name: 'Siti'
    }, '${keuToken}')
  `, ctx);
  assert.equal(keuCreate.ok, false);
  assert.equal(keuCreate.error.code, 'FORBIDDEN');

  // User Penerobos hanya melihat program divisinya meski memfilter DIV-MUDA-MUDI
  const penList = vm.runInContext(`apiDispatch('programs.list', { division_id: 'DIV-MUDA-MUDI' }, '${penToken}')`, ctx);
  assert.equal(penList.ok, true);
  assert.ok(penList.data.length >= 1);
  assert.ok(penList.data.every((p) => p.division_id === 'DIV-PENEROBOS'));

  // Draft tanpa anggaran ditolak jika langsung submitNow: true (BR-09)
  const noBudgetSubmit = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Draft Tanpa Anggaran',
      description: 'Test BR-09',
      start_date: '2026-10-01',
      end_date: '2026-10-05',
      pic_name: 'Budi Santoso',
      submitNow: true
    }, '${penToken}')
  `, ctx);
  assert.equal(noBudgetSubmit.ok, false);
  assert.equal(noBudgetSubmit.error.code, 'VALIDATION_ERROR');

  // Buat Draft lalu hapus Draft berhasil beserta child records
  const draft = vm.runInContext(`
    apiDispatch('programs.create', {
      name: 'Draft Sementara',
      description: 'Untuk diuji hapus',
      start_date: '2026-10-01',
      end_date: '2026-10-05',
      pic_name: 'Budi Santoso',
      budgets: [{ item_name: 'ATK', quantity: 1, unit: 'paket', unit_price: 50000 }]
    }, '${penToken}')
  `, ctx);
  assert.equal(draft.ok, true);

  // Upload lampiran base64 ke Google Drive
  const attach = vm.runInContext(`
    apiDispatch('programs.uploadAttachment', {
      program_id: '${draft.data.id}',
      file_name: 'proposal.pdf',
      mime_type: 'application/pdf',
      base64_data: 'JVBERi0xLjQ='
    }, '${penToken}')
  `, ctx);
  assert.equal(attach.ok, true);
  assert.ok(attach.data.drive_file_id.startsWith('FILE-'));

  const delRes = vm.runInContext(`apiDispatch('programs.deleteDraft', { id: '${draft.data.id}' }, '${penToken}')`, ctx);
  assert.equal(delRes.ok, true);

  // Arsip: User Divisi ditolak, Keimaman diizinkan
  const penArch = vm.runInContext(`apiDispatch('programs.archive', { id: 'PRG-DEMO-001', is_archived: true }, '${penToken}')`, ctx);
  assert.equal(penArch.ok, false);
  assert.equal(penArch.error.code, 'FORBIDDEN');

  const keimArch = vm.runInContext(`apiDispatch('programs.archive', { id: 'PRG-DEMO-001', is_archived: true }, '${keimToken}')`, ctx);
  assert.equal(keimArch.ok, true);
  assert.equal(keimArch.data.is_archived, true);

  // Program terarsip disembunyikan di list default, muncul saat include_archived: true
  const listDefault = vm.runInContext(`apiDispatch('programs.list', {}, '${keimToken}')`, ctx);
  assert.equal(listDefault.data.some((p) => p.id === 'PRG-DEMO-001'), false);
  const listWithArch = vm.runInContext(`apiDispatch('programs.list', { include_archived: true }, '${keimToken}')`, ctx);
  assert.equal(listWithArch.data.some((p) => p.id === 'PRG-DEMO-001'), true);
});
