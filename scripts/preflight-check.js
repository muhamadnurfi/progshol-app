/**
 * Progshol - Preflight Deployment & Security Check (Stage 15)
 *
 * Memverifikasi kesiapan repositori sebelum `clasp push` dan `git push`:
 * 1. File rahasia (.clasp.json, .clasprc.json, .env) terlindungi di .gitignore & tidak ter-track Git.
 * 2. Manifest src/appsscript.json valid untuk Web App (V8, Asia/Jakarta, USER_DEPLOYING, ANYONE_ANONYMOUS).
 * 3. Seluruh file di dalam src/ adalah file Apps Script yang sah (.gs, .html, appsscript.json).
 */
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');

function fail(msg) {
  console.error('[PREFLIGHT FAIL] ' + msg);
  process.exit(1);
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

// 1. Cek .gitignore melindungi kredensial & binding environment
const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
for (const secretPattern of ['.clasprc.json', '.clasp.json', '.clasp.*.json', 'node_modules/', '.env']) {
  if (!gitignore.includes(secretPattern)) {
    fail(`.gitignore wajib mencantumkan "${secretPattern}".`);
  }
}

// 2. Cek tidak ada file rahasia yang ter-track oleh Git
const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);

for (const file of tracked) {
  if (/\.example$/i.test(file)) continue;
  if (/(^|\/)(\.clasprc\.json|\.clasp(\.[^/]+)?\.json|\.env(\..*)?)$/.test(file)) {
    fail(`File sensitif "${file}" ter-track oleh Git! Hapus dari index Git sebelum push.`);
  }
}

// 2b. Cek isolasi scriptId jika .clasp.dev.json dan .clasp.prod.json keduanya ada
const devBindingPath = path.join(ROOT, '.clasp.dev.json');
const prodBindingPath = path.join(ROOT, '.clasp.prod.json');
if (fs.existsSync(devBindingPath) && fs.existsSync(prodBindingPath)) {
  const devCfg = JSON.parse(fs.readFileSync(devBindingPath, 'utf8'));
  const prodCfg = JSON.parse(fs.readFileSync(prodBindingPath, 'utf8'));
  if (devCfg.scriptId && prodCfg.scriptId && devCfg.scriptId.trim() === prodCfg.scriptId.trim()) {
    fail('scriptId pada .clasp.dev.json dan .clasp.prod.json sama! DEV dan PROD harus terpisah.');
  }
}

// 2c. Cek modul Environment guard & DevTools tersedia
for (const reqFile of ['src/Backend/Environment.gs', 'src/Database/DevTools.gs']) {
  if (!fs.existsSync(path.join(ROOT, reqFile))) {
    fail(`File pengaman environment wajib tidak ditemukan: ${reqFile}`);
  }
}

// 3. Cek manifest src/appsscript.json
const manifestPath = path.join(SRC_DIR, 'appsscript.json');
if (!fs.existsSync(manifestPath)) {
  fail('src/appsscript.json tidak ditemukan.');
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.runtimeVersion !== 'V8') fail('runtimeVersion harus V8.');
if (manifest.timeZone !== 'Asia/Jakarta') fail('timeZone harus Asia/Jakarta.');
if (!manifest.webapp || manifest.webapp.executeAs !== 'USER_DEPLOYING' || manifest.webapp.access !== 'ANYONE_ANONYMOUS') {
  fail('Konfigurasi webapp pada appsscript.json harus USER_DEPLOYING & ANYONE_ANONYMOUS.');
}
const scopes = manifest.oauthScopes || [];
if (
  !scopes.includes('https://www.googleapis.com/auth/spreadsheets') ||
  !scopes.includes('https://www.googleapis.com/auth/drive') ||
  !scopes.includes('https://www.googleapis.com/auth/userinfo.email')
) {
  fail('oauthScopes harus mencakup spreadsheets, drive, dan userinfo.email.');
}

// 4. Cek seluruh file di src/
const srcFiles = walkFiles(SRC_DIR);
const invalidSrc = srcFiles.filter((f) => {
  const base = path.basename(f);
  return !(base === 'appsscript.json' || f.endsWith('.gs') || f.endsWith('.html'));
});
if (invalidSrc.length > 0) {
  fail('File non-Apps Script ditemukan di src/: ' + invalidSrc.join(', '));
}

const gsCount = srcFiles.filter((f) => f.endsWith('.gs')).length;
const htmlCount = srcFiles.filter((f) => f.endsWith('.html')).length;

console.log('[PREFLIGHT OK] Seluruh pemeriksaan keamanan & struktur rilis v1.0.0 lulus.');
console.log(`  - File sumber GAS di src/ : ${srcFiles.length} total (${gsCount} .gs, ${htmlCount} .html, 1 appsscript.json)`);
console.log(`  - File ter-track Git      : ${tracked.length} (0 file rahasia)`);
console.log(`  - Web App Manifest        : V8 | ${manifest.timeZone} | ${manifest.webapp.executeAs} | ${manifest.webapp.access}`);
