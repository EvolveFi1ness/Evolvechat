// NODE_PATH must expose an installed Playwright package. No live account is used.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const suite = process.argv.includes('--visual') ? 'visual-checks.cjs' : process.argv.includes('--usability') ? 'usability-checks.cjs' : process.argv.includes('--features') ? 'feature-checks.cjs' : 'browser.cjs';
const server = http.createServer((req, res) => {
  const file = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1);
  if (!['index.html', 'coach.html', 'shared.js', 'design-tokens.css', 'app-ui.css', 'coach-ui.css', 'sw.js', 'manifest-client.json', 'manifest-coach.json'].includes(file)
      && !/^(data|icons|fonts)\/[\w.-]+$/.test(file)) { res.writeHead(404); res.end(); return; }
  try {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain' };
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(path.join(root, file)));
  } catch (_) { res.writeHead(404); res.end(); }
});
server.listen(0, '127.0.0.1', () => {
  const child = spawn(process.execPath, [path.join(__dirname, suite)], {
    cwd: root, stdio: 'inherit', env: { ...process.env, AUDIT_URL: 'http://127.0.0.1:' + server.address().port }
  });
  child.on('error', error => { console.error(error.message); server.close(); process.exitCode = 1; });
  child.on('exit', code => { server.close(); process.exitCode = code || 0; });
});
