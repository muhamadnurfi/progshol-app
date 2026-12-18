const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

const REQUIRED_FILES = [
  'docs/PRD.md',
  'README.md',
  'package.json',
  '.gitignore',
  '.claspignore',
  '.clasp.json.example',
  '.clasp.dev.json.example',
  '.clasp.prod.json.example',
  'scripts/clasp-env.js',
  'docs/ENVIRONMENTS.md',
  'src/appsscript.json',
  'src/Backend/Code.gs',
  'src/Backend/Config.gs',
  'src/Backend/Environment.gs',
  'src/Backend/Auth.gs',
  'src/Backend/Authorization.gs',
  'src/Backend/Database.gs',
  'src/Backend/Response.gs',
  'src/Backend/Utils.gs',
  'src/Database/Schema.gs',
  'src/Database/Setup.gs',
  'src/Database/Seed.gs',
  'src/Database/DevTools.gs',
  'src/Modules/Dashboard/DashboardService.gs',
  'src/Modules/Programs/ProgramService.gs',
  'src/Modules/Programs/ProgramRepository.gs',
  'src/Modules/Programs/ProgramValidation.gs',
  'src/Modules/Approvals/ApprovalService.gs',
  'src/Modules/Budgets/BudgetService.gs',
  'src/Modules/Budgets/BudgetRevisionService.gs',
  'src/Modules/Finance/FinanceService.gs',
  'src/Modules/Monitoring/MonitoringService.gs',
  'src/Modules/Evaluations/EvaluationService.gs',
  'src/Modules/Reports/ReportService.gs',
  'src/Modules/Users/UserService.gs',
  'src/Modules/Users/UserRepository.gs',
  'src/Modules/Audit/AuditService.gs',
  'src/Frontend/Index.html',
  'src/Frontend/Styles.html',
  'src/Frontend/Scripts.html',
  'src/Frontend/Components.html',
  'src/Frontend/Pages/Dashboard.html',
  'src/Frontend/Pages/Programs.html',
  'src/Frontend/Pages/Approvals.html',
  'src/Frontend/Pages/Budgets.html',
  'src/Frontend/Pages/Monitoring.html',
  'src/Frontend/Pages/Evaluations.html',
  'src/Frontend/Pages/Reports.html'
];

test('seluruh file wajib struktur PRD Bagian 9.3 tersedia', () => {
  for (const rel of REQUIRED_FILES) {
    const full = path.join(ROOT, rel);
    assert.equal(fs.existsSync(full), true, `File tidak ditemukan: ${rel}`);
  }
});

test('file JSON konfigurasi valid (package.json, appsscript.json, .clasp.json.example)', () => {
  for (const rel of ['package.json', 'src/appsscript.json', '.clasp.json.example', '.clasp.dev.json.example', '.clasp.prod.json.example']) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const parsed = JSON.parse(raw);
    assert.equal(typeof parsed, 'object');
  }
});

test('seluruh file .gs dapat dimuat bersama dalam satu global namespace tanpa error', () => {
  const gsFiles = REQUIRED_FILES.filter((f) => f.endsWith('.gs'));
  const sandbox = {
    Logger: { log: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => null,
        setProperty: () => {}
      })
    },
    Utilities: {
      getUuid: () => '12345678-1234-1234-1234-1234567890ab',
      formatDate: () => '2026-12-18T14:40:00+07:00'
    }
  };
  const context = vm.createContext(sandbox);

  for (const rel of gsFiles) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, context, { filename: rel });
  }

  // Verifikasi modul utama & health check
  const pingRes = vm.runInContext("apiDispatch('system.ping')", context);
  assert.equal(pingRes.ok, true);
  assert.equal(pingRes.data.app, 'Progshol');

  // Verifikasi Schema memiliki 19 entitas sesuai PRD Bagian 10
  const sheetCount = vm.runInContext('Object.keys(Schema.SHEETS).length', context);
  assert.equal(sheetCount, 19);

  // Verifikasi helper Utils dasar
  assert.equal(vm.runInContext("Utils.cleanString('  uji  ')", context), 'uji');
  assert.equal(vm.runInContext("Utils.toNumber('250000')", context), 250000);
  assert.equal(vm.runInContext("Utils.toBoolean('true')", context), true);
});

test('seluruh file .gs aman dimuat dalam urutan alfabetis maupun terbalik (anti GAS load-order crash)', () => {
  const gsFiles = REQUIRED_FILES.filter((f) => f.endsWith('.gs'));
  for (const order of [gsFiles.slice().sort(), gsFiles.slice().sort().reverse()]) {
    const sandbox = {
      Logger: { log: () => {} },
      Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: () => null,
          setProperty: () => {}
        })
      },
      Utilities: {
        getUuid: () => '12345678-1234-1234-1234-1234567890ab',
        formatDate: () => '2026-12-18T14:40:00+07:00'
      }
    };
    const ctx = vm.createContext(sandbox);
    for (const rel of order) {
      vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
    }
    const pingRes = vm.runInContext("apiDispatch('system.ping')", ctx);
    assert.equal(pingRes.ok, true);
  }
});
