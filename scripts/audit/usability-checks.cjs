const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { mockFirebase } = require('./browser.cjs');
const base = process.env.AUDIT_URL;
const output = path.join(__dirname, 'evidence', '2026-10-27', 'usability');
fs.mkdirSync(output, { recursive: true });

async function setup(browser, file, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.addInitScript(mockFirebase);
  await page.goto(base + '/' + file, { waitUntil: 'networkidle' });
  if (file === 'index.html') {
    await page.evaluate(() => {
      firebase.auth().currentUser = { uid: 'qa-client' };
      currentUid = 'qa-client';
      showScreen('screen-home'); setTab('nutrition');
    });
    await page.waitForFunction(() => !!window._nutrAssignedFoodsUnsub);
  } else {
    await page.evaluate(() => {
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      showPage('nutrition'); openNutritionTools();
    });
  }
  return page;
}

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.AUDIT_BROWSER || 'chrome' });
  const passed = [];
  try {
    for (const width of [390, 1366]) {
      const page = await setup(browser, 'index.html', width);
      const trigger = page.getByRole('button', { name: 'Add food to Meal 1', exact: true });
      await trigger.click();
      await page.waitForFunction(() => document.querySelector('#nutr-search-results [role="button"]'));
      await page.locator('#nutr-search-input').fill('rice chicken');
      await page.waitForFunction(() => nutrSearchResultsCache.length > 0 && nutrSearchResultsCache.every(food => /rice/i.test(food.food_name) && /chicken/i.test(food.food_name)));
      assert.match(await page.locator('#nutr-search-status').textContent(), /foods? · All foods/);
      assert.ok(await page.locator('#nutr-search-results [role="button"]').count() <= 120, 'rendering remains incremental');
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        await page.screenshot({ path: path.join(output, `client-search-${width}-${theme}.png`), animations: 'disabled' });
      }
      const last = page.locator('#nutr-search-modal button').last();
      await last.focus(); await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement.closest('#nutr-search-modal')), true);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#nutr-search-modal').isVisible(), false);
      assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'closing returns focus to Add');
      await page.evaluate(() => showToast('This message remains readable without covering your navigation.', 'error'));
      if (width === 390) {
        const toast = await page.locator('#toast').boundingBox();
        const nav = await page.locator('.bottom-nav').boundingBox();
        assert.ok(toast.y + toast.height < nav.y, 'toast must not cover navigation');
        await page.screenshot({ path: path.join(output, 'mobile-feedback.png'), animations: 'disabled' });
      }
      assert.deepEqual(page.errors, []);
      passed.push(`Client ${width}px: multiword search, result count, incremental rows, both themes, keyboard focus and Escape, mobile feedback`);
      await page.close();

      const coach = await setup(browser, 'coach.html', width);
      await coach.waitForFunction(() => document.querySelectorAll('.food-db-item').length === 60);
      assert.match(await coach.locator('#food-db-status').textContent(), /Showing 60 of/);
      await coach.locator('#food-db-search-input').fill('rice chicken');
      await coach.waitForFunction(() => foodDbFiltered.length > 0 && foodDbFiltered.every(food => /rice/i.test(food.food_name) && /chicken/i.test(food.food_name)));
      assert.match(await coach.locator('#food-db-status').textContent(), /Showing/);
      await coach.screenshot({ path: path.join(output, `coach-search-${width}.png`), animations: 'disabled' });
      assert.deepEqual(coach.errors, []);
      passed.push(`Coach ${width}px: indexed multiword search, result counts, bounded rendering`);
      await coach.close();
    }
    const retry = await setup(browser, 'index.html', 390);
    let available = false;
    await retry.route('**/data/nutr-foods.json', route => available ? route.continue() : route.fulfill({ status: 503, body: 'Unavailable' }));
    await retry.getByRole('button', { name: 'Add food to Meal 1', exact: true }).click();
    await retry.getByRole('button', { name: 'Retry loading foods' }).waitFor();
    await retry.locator('#nutr-search-input').fill('grilled');
    await retry.waitForFunction(() => document.getElementById('nutr-search-status').textContent === 'Food list unavailable');
    await retry.screenshot({ path: path.join(output, 'catalog-error-retry.png'), animations: 'disabled' });
    available = true;
    await retry.getByRole('button', { name: 'Retry loading foods' }).click();
    await retry.waitForFunction(() => document.querySelector('#nutr-search-results [role="button"]'));
    assert.equal(await retry.locator('#nutr-search-input').inputValue(), 'grilled');
    assert.match(await retry.locator('#nutr-search-status').textContent(), /foods?/);
    assert.deepEqual(retry.errors, []);
    passed.push('Catalog failure and successful retry preserve the query and restore results');
    await retry.close();
    const report = { date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date()), passed, screenshots: output, isolation: 'Local fixtures; external requests blocked; no production writes' };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
