/**
 * Progshol - Multi-Environment clasp Wrapper (Development vs Production)
 *
 * Karena @google/clasp 2.5.x tidak memiliki opsi CLI `--project`,
 * wrapper ini mengelola binding `.clasp.dev.json` dan `.clasp.prod.json` secara aman:
 * - Memvalidasi scriptId DEV !== PROD sebelum menjalankan perintah apa pun.
 * - Menjalankan `npm run preflight` & `npm test` + konfirmasi ketik "PRODUCTION" sebelum `prod push`/`prod deploy`.
 * - Selalu mengembalikan `.clasp.json` ke target DEV setelah selesai agar perintah clasp polos tidak pernah mengarah ke PROD.
 *
 * Penggunaan:
 *   node scripts/clasp-env.js status
 *   node scripts/clasp-env.js dev push
 *   node scripts/clasp-env.js prod create
 *   node scripts/clasp-env.js prod push
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const VALID_ENVS = ['dev', 'prod'];
const ALLOWED_COMMANDS = ['push', 'pull', 'open', 'deploy', 'status', 'deployments', 'versions', 'create'];

function getPaths(rootDir = ROOT) {
  return {
    rootDir,
    active: path.join(rootDir, '.clasp.json'),
    srcActive: path.join(rootDir, 'src', '.clasp.json'),
    dev: path.join(rootDir, '.clasp.dev.json'),
    prod: path.join(rootDir, '.clasp.prod.json')
  };
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function loadBinding(env, rootDir = ROOT) {
  if (!VALID_ENVS.includes(env)) {
    throw new Error(`Environment tidak valid: "${env}". Gunakan "dev" atau "prod".`);
  }
  const paths = getPaths(rootDir);
  const targetPath = paths[env];
  if (!fs.existsSync(targetPath)) {
    throw new Error(
      `File binding ${path.basename(targetPath)} tidak ditemukan. Salin dari ${path.basename(targetPath)}.example atau jalankan "npm run ${env}:create".`
    );
  }
  const cfg = readJsonIfExists(targetPath);
  const scriptId = String((cfg && cfg.scriptId) || '').trim();
  if (!scriptId || /MASUKKAN_/i.test(scriptId)) {
    throw new Error(`scriptId pada ${path.basename(targetPath)} belum diisi dengan Script ID Apps Script yang valid.`);
  }
  const rootDirVal = String((cfg && cfg.rootDir) || '').trim();
  if (rootDirVal !== './src' && rootDirVal !== 'src') {
    throw new Error(`rootDir pada ${path.basename(targetPath)} harus "./src" (saat ini: "${rootDirVal}").`);
  }
  return { scriptId, rootDir: './src', filePath: targetPath };
}

function validateDistinctBindings(rootDir = ROOT) {
  const paths = getPaths(rootDir);
  const devCfg = readJsonIfExists(paths.dev);
  const prodCfg = readJsonIfExists(paths.prod);
  if (devCfg && prodCfg) {
    const devId = String(devCfg.scriptId || '').trim();
    const prodId = String(prodCfg.scriptId || '').trim();
    if (devId && prodId && devId === prodId) {
      throw new Error(
        `BAHAYA: scriptId pada .clasp.dev.json dan .clasp.prod.json SAMA ("${devId}"). Development dan Production wajib memakai project Apps Script yang berbeda!`
      );
    }
  }
}

function restoreDefaultDevBinding(rootDir = ROOT) {
  const paths = getPaths(rootDir);
  if (fs.existsSync(paths.dev)) {
    const devCfg = readJsonIfExists(paths.dev);
    fs.writeFileSync(paths.active, JSON.stringify({ scriptId: devCfg.scriptId, rootDir: './src' }, null, 2) + '\n', 'utf8');
  }
}

function runProcess(cmd, args, cwd) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: isWin
  });
  if (result.error) throw result.error;
  if (typeof result.status === 'number' && result.status !== 0) {
    throw new Error(`Perintah "${cmd} ${args.join(' ')}" gagal dengan exit code ${result.status}.`);
  }
  return result.status || 0;
}

function askConfirmation(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(promptText, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

function printStatus(rootDir = ROOT) {
  const paths = getPaths(rootDir);
  const devCfg = readJsonIfExists(paths.dev);
  const prodCfg = readJsonIfExists(paths.prod);
  const activeCfg = readJsonIfExists(paths.active);

  const mask = (id) => {
    if (!id) return '(belum dikonfigurasi)';
    if (id.length <= 12) return id;
    return id.slice(0, 8) + '...' + id.slice(-6);
  };

  console.log('=== Status Binding Environment Progshol ===');
  console.log(`  Development (.clasp.dev.json)  : ${devCfg ? mask(devCfg.scriptId) : '(belum ada)'}`);
  console.log(`  Production  (.clasp.prod.json) : ${prodCfg ? mask(prodCfg.scriptId) : '(belum ada)'}`);
  console.log(`  Active      (.clasp.json)      : ${activeCfg ? mask(activeCfg.scriptId) : '(belum ada)'}`);

  validateDistinctBindings(rootDir);
  console.log('  Validasi isolasi scriptId      : OK (DEV dan PROD terpisah)');
}

async function createEnvProject(env, options = {}) {
  const rootDir = options.rootDir || ROOT;
  const execFn = options.execFn || runProcess;
  const paths = getPaths(rootDir);
  const targetPath = paths[env];

  if (fs.existsSync(targetPath)) {
    throw new Error(`${path.basename(targetPath)} sudah ada. Hapus manual hanya jika Anda benar-benar ingin membuat project ${env.toUpperCase()} baru.`);
  }

  const title = env === 'prod' ? 'Progshol' : 'Progshol [DEV]';
  const prevActive = fs.existsSync(paths.active) ? fs.readFileSync(paths.active, 'utf8') : null;

  try {
    if (fs.existsSync(paths.active)) fs.unlinkSync(paths.active);
    if (fs.existsSync(paths.srcActive)) fs.unlinkSync(paths.srcActive);

    console.log(`[clasp-env] Membuat project Apps Script baru "${title}" untuk ${env.toUpperCase()}...`);
    execFn('npx', ['clasp', 'create', '--type', 'webapp', '--title', title, '--rootDir', './src'], rootDir);

    // Tangani quirk clasp 2.5 yang kadang membuat .clasp.json di dalam ./src/
    let createdCfg = readJsonIfExists(paths.active);
    if (!createdCfg && fs.existsSync(paths.srcActive)) {
      createdCfg = readJsonIfExists(paths.srcActive);
      fs.unlinkSync(paths.srcActive);
    }
    if (!createdCfg || !createdCfg.scriptId) {
      throw new Error('clasp create selesai tetapi file .clasp.json baru tidak ditemukan.');
    }

    const normalized = { scriptId: createdCfg.scriptId, rootDir: './src' };
    fs.writeFileSync(targetPath, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
    validateDistinctBindings(rootDir);
    console.log(`[clasp-env] Binding ${env.toUpperCase()} tersimpan ke ${path.basename(targetPath)} (scriptId: ${normalized.scriptId}).`);
    return normalized;
  } finally {
    if (fs.existsSync(paths.dev)) {
      restoreDefaultDevBinding(rootDir);
    } else if (prevActive !== null) {
      fs.writeFileSync(paths.active, prevActive, 'utf8');
    }
  }
}

async function runClaspForEnv(env, command, rawExtraArgs = [], options = {}) {
  const rootDir = options.rootDir || ROOT;
  const execFn = options.execFn || runProcess;
  const confirmFn = options.confirmFn || askConfirmation;

  if (!VALID_ENVS.includes(env)) {
    throw new Error(`Environment tidak valid: "${env}". Gunakan "dev" atau "prod".`);
  }
  if (!ALLOWED_COMMANDS.includes(command)) {
    throw new Error(`Perintah clasp tidak didukung: "${command}". Gunakan salah satu dari: ${ALLOWED_COMMANDS.join(', ')}`);
  }

  if (command === 'create') {
    return createEnvProject(env, { rootDir, execFn });
  }

  const extraArgs = rawExtraArgs.slice();
  const hasYesFlag = extraArgs.includes('--yes');
  const hasForceFlag = extraArgs.includes('--force');
  const claspExtraArgs = extraArgs.filter((a) => a !== '--yes');

  // Cegah menimpa kode lokal dari Production secara tidak sengaja
  if (env === 'prod' && command === 'pull' && !hasForceFlag) {
    throw new Error('Perintah "prod pull" diblokir untuk mencegah kode Production menimpa kode lokal. Gunakan "--force" hanya jika benar-benar diperlukan.');
  }

  validateDistinctBindings(rootDir);
  const binding = loadBinding(env, rootDir);
  const paths = getPaths(rootDir);

  // Gerbang keselamatan Production
  if (env === 'prod' && (command === 'push' || command === 'deploy')) {
    console.log('[clasp-env] Memverifikasi preflight & automated tests sebelum rilis ke PRODUCTION...');
    execFn('npm', ['run', 'preflight'], rootDir);
    execFn('npm', ['test'], rootDir);

    if (!hasYesFlag) {
      const answer = await confirmFn(
        `\n⚠️  KONFIRMASI PRODUCTION\nTarget scriptId : ${binding.scriptId}\nAksi            : clasp ${command}\nKetik "PRODUCTION" untuk melanjutkan: `
      );
      if (answer !== 'PRODUCTION') {
        throw new Error('Dibatalkan oleh pengguna (konfirmasi tidak sesuai "PRODUCTION").');
      }
    }
  }

  const claspArgs = ['clasp', command, ...claspExtraArgs];

  try {
    fs.writeFileSync(
      paths.active,
      JSON.stringify({ scriptId: binding.scriptId, rootDir: './src' }, null, 2) + '\n',
      'utf8'
    );
    console.log(`[clasp-env] Menjalankan [${env.toUpperCase()}] npx ${claspArgs.join(' ')} (scriptId: ${binding.scriptId.slice(0, 8)}...)`);
    execFn('npx', claspArgs, rootDir);
    return { env, command, scriptId: binding.scriptId };
  } finally {
    // Kembalikan .clasp.json ke DEV agar perintah clasp polos tidak pernah menyentuh PROD
    restoreDefaultDevBinding(rootDir);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === 'status') {
    printStatus(ROOT);
    return;
  }
  const [env, command, ...rest] = args;
  await runClaspForEnv(env, command, rest);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[clasp-env ERROR] ' + err.message);
    process.exit(1);
  });
}

module.exports = {
  getPaths,
  loadBinding,
  validateDistinctBindings,
  restoreDefaultDevBinding,
  runClaspForEnv,
  createEnvProject,
  printStatus
};
