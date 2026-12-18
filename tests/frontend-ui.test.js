const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { renderGasTemplate } = require('../scripts/preview-server');

const INDEX_PATH = path.resolve(__dirname, '..', 'src', 'Frontend', 'Index.html');

test('template GAS Index.html ter-render utuh tanpa sisa tag <? ... ?>', () => {
  const html = renderGasTemplate(INDEX_PATH, {
    appName: 'Progshol',
    appVersion: '0.1.0',
    stage: 'Frontend Preview',
    envName: 'development',
    envLabel: 'DEVELOPMENT'
  });

  assert.equal(html.includes('<?'), false, 'Masih ada tag pembuka GAS template yang belum ter-expand');
  assert.equal(html.includes('?>'), false, 'Masih ada tag penutup GAS template yang belum ter-expand');
  assert.equal(html.includes('Missing include:'), false, 'Ada file include yang tidak ditemukan');
  assert.equal(html.includes('Masuk ke Progshol'), true);
  assert.equal(html.includes('Lexend+Deca'), true);
  assert.equal(html.includes('#E4EEEA'), true);
  assert.equal(html.includes('#A9CDB8'), true);
  assert.equal(html.includes('#3E8E7E'), true);
  assert.equal(html.includes('#123B36'), true);
  assert.equal(html.includes('Program Amal Solih'), true);
  assert.equal(/program kerja/i.test(html), false, 'Masih ada teks "Program Kerja" yang belum diubah');
  assert.equal(html.includes('data-toggle-password="login-password"'), true);
  assert.equal(html.includes('id="view-app"'), true);
  assert.equal(html.includes('name="viewport" content="width=device-width, initial-scale=1"'), true);
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?/i.test(html), false, 'Zoom manual pengguna tidak boleh dinonaktifkan');
  assert.equal(html.includes('id="btn-sync-data"'), true);
  assert.equal(html.includes('id="btn-sidebar-close"'), true);
  assert.equal(html.includes('font-size: 16px;'), true, 'Ukuran font input minimal 16px untuk mencegah auto-zoom iOS');
  assert.equal(html.includes('localStorage.getItem'), true, 'Token sesi harus mendukung persistensi localStorage');
  assert.equal(html.includes('id="wp-env-banner"'), true, 'Banner penanda environment DEV harus tersedia');
  assert.equal(html.includes('id="env-badge-pill"'), true, 'Badge penanda environment DEV harus tersedia');
  assert.equal(html.includes('data-env="development"'), true);
});

test('seluruh script inline frontend valid secara sintaks dan mendaftarkan semua modul halaman', () => {
  const html = renderGasTemplate(INDEX_PATH, {
    appName: 'Progshol',
    appVersion: '0.1.0',
    stage: 'Frontend Preview',
    envName: 'development',
    envLabel: 'DEVELOPMENT'
  });

  const scriptBlocks = [];
  const regex = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const body = match[1].trim();
    if (body) scriptBlocks.push(body);
  }

  assert.ok(scriptBlocks.length >= 9, `Jumlah blok script terlalu sedikit: ${scriptBlocks.length}`);

  const dummyEl = () => ({
    innerHTML: '',
    textContent: '',
    value: '',
    classList: { add: () => {}, remove: () => {} },
    addEventListener: () => {},
    querySelectorAll: () => [],
    querySelector: () => null,
    appendChild: () => {}
  });

  const sandbox = {
    window: {},
    document: {
      readyState: 'loading',
      addEventListener: () => {},
      getElementById: () => dummyEl(),
      querySelectorAll: () => [],
      createElement: () => dummyEl()
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    addEventListener: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    console,
    setTimeout: () => 0,
    Number,
    String,
    Array,
    Object,
    Date,
    Math,
    Promise,
    Error
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);

  scriptBlocks.forEach((code, idx) => {
    vm.runInContext(code, ctx, { filename: `inline-script-${idx + 1}.js` });
  });

  const registeredPages = vm.runInContext('Object.keys(window.WorkPlan.pages)', ctx);
  for (const page of ['dashboard', 'programs', 'approvals', 'budgets', 'monitoring', 'evaluations', 'reports', 'admin']) {
    assert.ok(registeredPages.includes(page), `Modul halaman "${page}" tidak terdaftar`);
  }

  // Verifikasi 5 divisi utama PRD Bagian 2 tersedia di mockStore
  const divisionCount = vm.runInContext('window.WorkPlan.mockStore.data.divisions.length', ctx);
  assert.equal(divisionCount, 5);

  // Verifikasi kalkulasi otomatis anggaran (BR-10)
  const calc = vm.runInContext(
    "window.WorkPlan.mockStore.calcBudgetTotal([{qty:2,unitPrice:150000},{qty:3,unitPrice:50000}])",
    ctx
  );
  assert.equal(calc, 450000);
});
