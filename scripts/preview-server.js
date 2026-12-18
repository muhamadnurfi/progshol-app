/**
 * WorkPlan - Local Frontend Preview Server
 *
 * Merender template Google Apps Script (src/Frontend/Index.html beserta <?!= include(...) ?>)
 * secara lokal di browser agar tampilan UI dapat diuji sebelum deployment ke Apps Script.
 *
 * Jalankan: npm run preview
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const SRC_DIR = path.resolve(__dirname, '..', 'src');
const PORT = Number(process.env.PORT || 3000);

function renderGasTemplate(filePath, vars) {
  let content = fs.readFileSync(filePath, 'utf8');

  // Expand <?!= include('Frontend/...') ?>
  content = content.replace(/<\?!=\s*include\(['"]([^'"]+)['"]\);?\s*\?>/g, (_, includeTarget) => {
    const targetPath = path.join(SRC_DIR, includeTarget + '.html');
    if (!fs.existsSync(targetPath)) {
      return `<!-- Missing include: ${includeTarget} -->`;
    }
    return fs.readFileSync(targetPath, 'utf8');
  });

  // Expand <?= varName ?>
  content = content.replace(/<\?=\s*([a-zA-Z0-9_]+)\s*\?>/g, (_, key) => {
    return vars[key] !== undefined ? String(vars[key]) : '';
  });

  return content;
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/?')) {
    try {
      const html = renderGasTemplate(path.join(SRC_DIR, 'Frontend', 'Index.html'), {
        appName: 'Progshol',
        appVersion: '1.0.0',
        stage: 'Frontend Preview',
        envName: '',
        envLabel: ''
      });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Gagal merender template: ' + err.message);
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Progshol Frontend Preview berjalan di http://127.0.0.1:${PORT}`);
  });
}

module.exports = { renderGasTemplate };
