// Actual service-worker requests are counted at the local server, not mocked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { mockFirebase } = require('./browser.cjs');
const root = path.resolve(__dirname, '../..');
const phase = process.env.AUDIT_PHASE || 'after';
const requests = [];
const server = http.createServer((req, res) => {
 const file = new URL(req.url, 'http://localhost').pathname.slice(1);
 if (!/^(index\.html|coach\.html|shared\.js|design-tokens\.css|app-ui\.css|coach-ui\.css|sw\.js|manifest-[\w-]+\.json|(?:data|icons|fonts)\/[\w.-]+)$/.test(file)) {
  res.writeHead(404); res.end(); return;
 }
 try {
  const data = fs.readFileSync(path.join(root, file));
  requests.push({ file, bytes: data.length });
  res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain' })[path.extname(file)]);
  res.end(data);
 } catch (_) { res.writeHead(404); res.end(); }
});
async function main() {
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 const base = 'http://127.0.0.1:' + server.address().port;
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const results = [];
 try {
  for (const file of ['index.html', 'coach.html']) {
   const context = await browser.newContext();
   await context.addInitScript(mockFirebase);
   // Prevent access to real accounts, analytics, and remote media.
   await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
   const page = await context.newPage();
   const errors = []; page.on('pageerror', error => errors.push(error.message));
   requests.length = 0;
   await page.goto(base + '/' + file);
   await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    await window._evolveWorkoutsLoad;
   });
   const cold = requests.filter(r => r.file.startsWith('data/'));
   // Exercise both catalogs, then repeat the reads with the real worker active.
   await page.evaluate(() => Promise.all(['data/foods.json', 'data/nutr-foods.json', 'data/workouts.json'].map(url => fetch(url).then(r => r.json()))));
   requests.length = 0;
   await page.evaluate(() => Promise.all(['data/foods.json', 'data/nutr-foods.json', 'data/workouts.json'].map(url => fetch(url).then(r => r.json()))));
   // Flush background refreshes, which complete after a cached response wins.
   await page.waitForTimeout(250);
   const repeat = requests.filter(r => r.file.startsWith('data/'));
   assert.deepEqual(errors, []);
   if (!phase.includes('before')) {
    assert.ok(!cold.some(r => /foods\.json$/.test(r.file)), 'unused food catalogs are not downloaded at startup');
    assert.ok(!cold.some(r => r.file === 'data/workouts.js'), 'no duplicate exercise catalog');
    assert.equal(repeat.length, 0, 'repeat catalog reads use the cache without network requests');
    await context.setOffline(true);
    const stylesheets = await page.locator('link[rel="stylesheet"]').evaluateAll(links => links.map(link => link.href).filter(href => new URL(href).origin === location.origin));
    assert.ok(await page.evaluate(urls => Promise.all(urls.map(url => fetch(url).then(response => response.ok))).then(results => results.every(Boolean)), stylesheets), 'current release stylesheets are available offline');
    assert.ok(await page.evaluate(() => Promise.all(['fonts/manrope.ttf','fonts/barlow-condensed-semibold.ttf'].map(url => fetch(url).then(r => r.ok))).then(results => results.every(Boolean))), 'both bundled fonts are available offline');
    assert.ok(await page.evaluate(() => fetch('data/foods.json').then(r => r.json()).then(rows => rows.length > 0)), 'catalog still works offline');
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.ok(await page.evaluate(() => typeof loadFoodDatabase === 'function'), 'offline app shell and shared utilities load');
   }
   results.push({ file, coldDataRequests: cold, coldDataBytes: cold.reduce((sum, r) => sum + r.bytes, 0), repeatDataRequests: repeat, repeatDataBytes: repeat.reduce((sum, r) => sum + r.bytes, 0) });
   await context.close();
   if (!phase.includes('before')) {
    const fallbackContext = await browser.newContext({ serviceWorkers: 'block' });
    await fallbackContext.addInitScript(mockFirebase);
    let releaseFonts;
    const fontsReady = new Promise(resolve => { releaseFonts = resolve; });
    let fallbackRequests = 0;
    await fallbackContext.route('**/*', async route => {
     const url = new URL(route.request().url());
     if (url.pathname.startsWith('/fonts/') && url.pathname.endsWith('.ttf')) {
      await fontsReady;
      await route.continue();
     } else if (url.origin !== base) await route.abort();
     else if (url.pathname === '/data/workouts.json') await route.fulfill({ status: 503, body: 'Temporarily unavailable' });
     else {
      if (url.pathname === '/data/workouts.js') fallbackRequests++;
      await route.continue();
     }
    });
    const fallbackPage = await fallbackContext.newPage();
    try {
     await fallbackPage.goto(base + '/' + file, { waitUntil: 'domcontentloaded' });
     await fallbackPage.waitForFunction(() => Object.keys(_getWorkoutsRaw()).length > 0);
     assert.equal(fallbackRequests, 1, 'JSON failure loads the embedded exercise map exactly once');
     assert.equal(await fallbackPage.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.includes('/fonts/')).length), 0, 'app initializes before font responses arrive');
     results.at(-1).exerciseFallbackPassed = true;
     results.at(-1).initializesWhileFontsPending = true;
    } finally {
     releaseFonts();
     await fallbackPage.waitForLoadState('load');
     await fallbackContext.close();
    }
   }
  }
  const output = path.join(__dirname, 'evidence/2026-10-27/loading-' + phase + '.json');
  fs.writeFileSync(output, JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify({ phase, results }, null, 2));
 } finally { await browser.close(); server.close(); }
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
