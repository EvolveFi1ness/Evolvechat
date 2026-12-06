const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { mockFirebase } = require('./browser.cjs');
const base = process.env.AUDIT_URL;
const phase = process.env.AUDIT_PHASE || 'after';
const output = path.join(__dirname, phase.startsWith('redesign') ? 'evidence/2026-11-12' : 'evidence/2026-11-11');
fs.mkdirSync(output, { recursive: true });
async function main() {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const results = [];
 const navigation = [];
 try {
  for (const width of (process.env.AUDIT_WIDTHS ? process.env.AUDIT_WIDTHS.split(',').map(Number) : [320, 390, 548, 1366])) {
   const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: 'block' });
   await page.emulateMedia({ reducedMotion: 'reduce' });
   const errors = []; page.on('pageerror', e => errors.push(e.message));
   await page.route('**/*', r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
   await page.addInitScript(mockFirebase);
   async function capture(screen) {
    await page.evaluate(() => { window.scrollTo(0,0); document.querySelectorAll('.web-main,.main,#screen-home,#screen-home-inner').forEach(el => el.scrollTop = 0); });
    for (const theme of ['light', 'dark']) {
     await page.evaluate(t => {
      document.documentElement.dataset.theme = t;
      if (typeof applyDarkModeUI === 'function') { document.documentElement.classList.toggle('dark-mode', t === 'dark'); applyDarkModeUI(t === 'dark'); }
     }, theme);
     assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--evolve-bg').trim().toUpperCase()), theme === 'dark' ? '#111820' : '#F5F0E8');
     await page.screenshot({ path: path.join(output, `${phase}-${screen}-${width}-${theme}.png`), animations: 'disabled' });
     assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth), screen + ' has no page overflow');
     if (phase === 'ui-master-refresh' && ['client-home', 'coach-dashboard'].includes(screen)) {
      const contrast = await page.evaluate(screen => {
       const luminance = color => {
        const rgb = color.match(/[\d.]+/g).slice(0,3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
        return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
       };
       const samples = screen === 'client-home' ? [['.stat-box .s-lbl','.stat-box'],['.stat-box .s-val','.stat-box'],['.quick-action-label','.quick-action-btn'],['.home-photo-view-all','body']] : [['.stat-card:not(.dark) .stat-val','.stat-card:not(.dark)'],['.stat-card:not(.dark) .stat-lbl','.stat-card:not(.dark)']];
       return samples.map(([text, surface]) => {
        const foreground = luminance(getComputedStyle(document.querySelector(text)).color);
        const background = luminance(getComputedStyle(document.querySelector(surface)).backgroundColor);
        return { text, ratio: (Math.max(foreground,background) + .05) / (Math.min(foreground,background) + .05) };
       });
      }, screen);
      contrast.forEach(sample => assert.ok(sample.ratio >= 4.5, `${screen}/${theme} ${sample.text} contrast ${sample.ratio.toFixed(2)}:1`));
     }
     if (phase.startsWith('ui-master-') && ['client-home', 'coach-dashboard'].includes(screen)) {
      const selector = screen === 'client-home' ? '#side-nav-main' : '#coach-mobile-tabs';
      navigation.push(await page.locator(selector).evaluate((nav, meta) => {
       const nodes = [nav, ...nav.querySelectorAll('button,a,.nav-item,.cmt-tab,svg')];
       return { ...meta, nodes: nodes.map(el => {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        return { tag: el.tagName, text: el.textContent.trim(), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), position: s.position, padding: s.padding, gap: s.gap, background: s.backgroundColor, color: s.color, radius: s.borderRadius, font: s.font, display: s.display };
       }) };
      }, { screen, theme, width }));
     }

    }
   }
   await page.goto(base + '/index.html', { waitUntil: 'networkidle' });
   await capture('client-signin');
   await page.evaluate(() => {
    currentUid = 'visual-client'; firebase.auth().currentUser = { uid: currentUid };
    showScreen('screen-home'); setTab('nutrition');
   });
   await page.evaluate(() => {
    nutrAllMacroPlans = [{ dayType: '', planName: 'Your daily nutrition plan', calories: 2200, protein: 150, carbs: 265, fats: 60 }];
    nutrFoodLogs[nutrDateKey(nutrCurrentDate)] = {
     'Meal 1': [{ logId: 'breakfast', food_name: 'Quaker Oats Instant Oatmeal Original with Banana and Peanut Butter', servingG: 100, calories: 350, protein_g: 15, carbs_g: 50, fat_g: 10 }],
     __assigned__: [{ food_name: 'Chicken Breast, Grilled with Brown Rice and Steamed Vegetables', mealSlot: 'Meal 2', dayType: '', servingG: 250, calories: 450, protein_g: 40, carbs_g: 45, fat_g: 12 }]
    }; renderNutritionTab();
   });
   for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { document.documentElement.classList.toggle('dark-mode', t === 'dark'); document.documentElement.dataset.theme = t; if (typeof applyDarkModeUI === 'function') applyDarkModeUI(t === 'dark'); }, theme);
    await page.screenshot({ path: path.join(output, `${phase}-nutrition-${width}-${theme}.png`), animations: 'disabled' });
    if (phase !== 'before') {
     assert.equal(await page.locator('.nutr-food-name').evaluate(el => getComputedStyle(el).whiteSpace), 'normal');
     assert.ok((await page.getByRole('button', { name: 'Add food to Meal 1', exact: true }).boundingBox()).height >= 44);
    }
   }
   if (phase.startsWith('ui-')) {
    assert.ok((await page.locator('#nutr-macro-chips > div').first().boundingBox()).height <= 50, 'macro reference stays compact');
    await page.evaluate(() => document.getElementById('a2hs-banner').classList.add('show'));
    if (width <= 768) assert.ok((await page.locator('#a2hs-banner').boundingBox()).height <= 80, 'install prompt stays compact on phones');
    assert.equal(await page.getByRole('button', { name: 'Dismiss install prompt' }).count(), 1);
    assert.equal(await page.locator('#a2hs-banner').evaluate(el => getComputedStyle(el).backgroundColor), await page.locator('.nutr-target-card').evaluate(el => getComputedStyle(el).backgroundColor));
    await page.getByRole('button', { name: 'Dismiss install prompt' }).click();
   }
   if (phase.startsWith('polish-')) {
    const meals = await page.locator('.nutr-meals-group').boundingBox();
    const plan = await page.locator('.nutr-coach-group').boundingBox();
    if (width >= 1000) {
     assert.ok(plan.x >= meals.x + meals.width, 'coach plan sits beside meals on desktop');
     assert.ok(Math.abs(plan.y - meals.y) < 2, 'nutrition groups share a clear reading row');
    } else assert.ok(plan.y >= meals.y + meals.height, 'nutrition keeps its sequence on phones');
   }
   await page.emulateMedia({ reducedMotion: 'no-preference' });
   await page.evaluate(() => { setTab('home'); setTab('nutrition'); });
   assert.equal(await page.locator('#tab-nutrition-panel').evaluate(el => getComputedStyle(el).animationName), 'workspaceReveal');
   assert.equal(await page.locator('.nutr-target-card').evaluate(el => getComputedStyle(el).animationName), 'workspaceCardIn');
   if (phase.startsWith('polish-')) assert.equal(await page.locator('#nutr-meal-sections > div').first().evaluate(el => getComputedStyle(el).animationName), 'workspaceCardIn');
   if (width === 390) {
    for (let frame = 0; frame < 8; frame++) {
     await page.screenshot({ path: path.join(output, `motion-nutrition-${frame}.png`) });
     await page.waitForTimeout(60);
    }
   }
   await page.emulateMedia({ reducedMotion: 'reduce' });
   assert.ok(await page.locator('#tab-nutrition-panel').evaluate(el => parseFloat(getComputedStyle(el).animationDuration) < .002));
   await page.evaluate(async () => {
    todayWorkout = { name: 'Full body strength', dayName: 'Custom', exercises: [{ name: 'Dumbbell Bulgarian Split Squat — Rear Foot Elevated', target: '3×12', note: 'Keep your movement controlled and take a full rest between sets.' }] };
    setTab('log'); await buildWorkoutLogger(todayWorkout);
   });
   for (const theme of ['light', 'dark']) {
    await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
    await page.screenshot({ path: path.join(output, `${phase}-workout-${width}-${theme}.png`), animations: 'disabled' });
    if (phase !== 'before') assert.ok(await page.evaluate(() => [...document.querySelectorAll('.log-set-row .set-input')].every(el => el.getBoundingClientRect().width >= 40)));
   }
   if (phase.startsWith('ui-')) {
    const row = await page.locator('.log-set-row').first().evaluate(el => ({ right: el.getBoundingClientRect().right, children: [...el.children].map(child => child.getBoundingClientRect().right) }));
    assert.ok(row.children.every(right => right <= row.right + 1), 'set controls remain inside their card');
    assert.equal(await page.locator('#log-exercises-container').evaluate(el => getComputedStyle(el).display), width >= 1280 ? 'grid' : 'block');
   }
   await page.evaluate(async () => {
    window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
    const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
    await loadHomeScreen({ firstName: 'Alex', lastName: 'Reyes', heightCm: 175, weightKg: 72, goal: 'muscle_gain', assignedWorkoutPlan: { [day]: { name: 'Full body strength', exercises: [{ name: 'Barbell Back Squat', target: '3×10', detail: 'Legs · Compound' }, { name: 'Dumbbell Bench Press', target: '3×12', detail: 'Chest · Compound' }] } } });
   });
   await capture('client-home');
   if (phase.startsWith('identity-')) {
    assert.notEqual(await page.locator('.workout-card-header').evaluate(el => getComputedStyle(el).backgroundImage), 'none');
    assert.equal(await page.locator('#workout-name').evaluate(el => getComputedStyle(el).webkitTextFillColor), 'rgb(255, 253, 250)', 'training-pass title remains readable in both themes');
   }

   if (width === 1366) {
    assert.equal(await page.locator('#main-web-sidebar').isVisible(), false);
    const nav = await page.locator('#side-nav-main').boundingBox();
    assert.ok(Math.abs(nav.x + nav.width / 2 - width / 2) < 2, 'client desktop navigation is centered');
    assert.ok(nav.y + nav.height <= 1000, 'desktop navigation stays inside the viewport');
    assert.equal(Math.round(nav.width), 660, 'desktop navigation keeps its width');
    assert.equal(Math.round(1000 - nav.y - nav.height), 20, 'desktop navigation keeps its bottom offset');
     await page.locator('#nav-nutrition').click();
    assert.ok(await page.locator('#tab-nutrition-panel').isVisible());
    await page.locator('#nav-home').click();
   }

   assert.equal(await page.locator('.greeting-name').evaluate(el => getComputedStyle(el).webkitTextFillColor), await page.locator('body').evaluate(el => getComputedStyle(el).color));
   assert.ok(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('600 16px Manrope') && document.fonts.check('600 40px "Barlow Condensed"'); }), 'actual bundled font faces loaded');
   assert.equal(await page.locator('#workout-name').evaluate(el => getComputedStyle(el).whiteSpace), 'normal');
   if (width === 1366) {
    await page.locator('#nav-nutrition').click();
    assert.ok(await page.locator('#tab-nutrition-panel').isVisible());
    await page.locator('#nav-profile').focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#tab-profile-panel').isVisible(), 'bottom navigation supports keyboard activation');
   }
   for (const tab of ['progress','profile','chat']) {
    await page.evaluate(tab => setTab(tab), tab);
    await page.evaluate(() => { if (typeof closePoseGuide === 'function') closePoseGuide(); });
    if (tab === 'chat') await page.evaluate(() => {
     const prototype = Object.getPrototypeOf(db.collection('chats'));
     const original = prototype.onSnapshot;
     prototype.onSnapshot = function(next, ...args) {
      if (!this.path.endsWith('/messages')) return original.call(this, next, ...args);
      next({ empty: false, metadata: { hasPendingWrites: false }, docs: [
       { data: () => ({ senderId: currentUid, text: 'The session felt good. I kept the last two reps controlled.' }) },
       { data: () => ({ senderId: 'visual-coach', text: 'Great work on your session. How did the final set feel?' }) }
      ] }); return () => {};
     };
     subscribeClientChat(currentUid, 'visual-coach');
    });
    await capture('client-' + tab);
   }
   assert.deepEqual(errors, []);
   await page.goto(base + '/coach.html', { waitUntil: 'networkidle' });
   await capture('coach-signin');
   await page.evaluate(() => {
    document.getElementById('auth-screen').style.display = 'none'; document.getElementById('boot-loading').style.display = 'none';
    document.getElementById('app').classList.add('visible'); document.body.classList.add('app-ready');
    allClients = [{ uid: 'visual-client', firstName: 'Alex', lastName: 'Reyes', goal: 'muscle_gain', status: 'active', weightKg: 72, attendanceCount: 8 }, { uid: 'visual-client-2', firstName: 'Sam', lastName: 'Rivera', goal: 'general_fitness', status: 'active', weightKg: 68, attendanceCount: 6 }];
    showPage('dashboard'); renderDashSummary(); renderTodaysSessions();
   });
   assert.equal(await page.locator('#mobile-topbar').count(), 0, 'coach top bar is removed');
   if (width <= 768) assert.equal(await page.locator('.main').evaluate(el => getComputedStyle(el).paddingTop), '0px', 'no empty top-bar space remains');
   await capture('coach-dashboard');
   if (phase.startsWith('identity-')) {
    assert.equal(await page.locator('.dash-hero-greeting').evaluate(el => getComputedStyle(el).color), 'rgb(255, 253, 250)');
    assert.notEqual(await page.locator('.dash-hero').evaluate(el => getComputedStyle(el).backgroundImage), 'none');
   }

   if (phase.startsWith('heritage-')) {
    assert.notEqual(await page.locator('.stat-card.dark').evaluate(el => getComputedStyle(el).backgroundImage), 'none', 'featured statistic retains its dark brand treatment');
    assert.equal(await page.locator('.stat-grid').evaluate(el => getComputedStyle(el).columnGap), '12px', 'statistics are separate cards');
    assert.equal(await page.locator('.stat-card.dark .stat-val').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)', 'featured statistic stays readable');
   }

   for (const tab of ['clients','workouts','chat','settings']) {
    await page.evaluate(tab => showPage(tab), tab);
    if (tab === 'clients') await page.evaluate(() => _renderClientGridInner());
    if (tab === 'chat') await page.evaluate(() => renderChatList());
    await capture('coach-' + tab);
   }
   await page.evaluate(async () => {
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('app').classList.add('visible'); document.body.classList.add('app-ready');
    showPage('nutrition'); openNutritionTools();
    allClients = [{ uid: 'visual-client', firstName: 'Alex', lastName: 'Reyes' }];
    const select = document.getElementById('nutr-assign-client');
    select.innerHTML = '<option value="visual-client">Alex Reyes</option>'; select.value = 'visual-client';
    window.__get = async () => ({ empty: false, docs: [{ id: 'visual-food', data: () => ({ food_name: 'Chicken Breast, Grilled with Brown Rice and Steamed Vegetables', mealSlot: 'Meal 1', servingG: 250, calories: 450, protein_g: 40, carbs_g: 45, fat_g: 12, dayType: 'Training Day' }) }] });
    await loadAssignedFoodsPanel();
   });
   for (const theme of ['light', 'dark']) {
    await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
    await page.locator('#assigned-foods-list').scrollIntoViewIfNeeded();
    await page.evaluate(t => { document.documentElement.classList.toggle('dark-mode', t === 'dark'); applyDarkModeUI(t === 'dark'); }, theme);
    await page.screenshot({ path: path.join(output, `${phase}-coach-${width}-${theme}.png`), animations: 'disabled' });
    if (phase !== 'before') {
     const name = await page.locator('.assigned-food-name').first().boundingBox();
     const amount = await page.locator('#assigned-foods-list .afr-stepper').first().boundingBox();
     assert.ok(name.y + name.height <= amount.y + 1, 'amount control does not squeeze the food name');
    }
   }
   await page.locator('#fd-collapse-btn').click();
   const collapsed = await page.locator('.food-db-panel').boundingBox();
   const databaseHeader = await page.locator('.food-db-header').boundingBox();
   assert.ok(collapsed.height <= databaseHeader.height + 3, 'food database collapses without empty space');
   assert.equal(await page.locator('#food-db-content').isVisible(), false);
   for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {
     document.documentElement.dataset.theme = theme;
     document.documentElement.classList.toggle('dark-mode', theme === 'dark');
     if (typeof applyDarkModeUI === 'function') applyDarkModeUI(theme === 'dark');
    }, theme);
    await page.locator('.food-db-panel').screenshot({ path: path.join(output, `${phase}-collapsed-food-database-${width}-${theme}.png`), animations: 'disabled' });
   }
   await page.locator('#fd-collapse-btn').click();
   assert.equal(await page.locator('#food-db-content').isVisible(), true);
   assert.deepEqual(errors, []);
   if (width === 1366) {
    assert.equal(await page.locator('.sidebar').isVisible(), false);
    const nav = await page.locator('#coach-mobile-tabs').boundingBox();
    assert.ok(Math.abs(nav.x + nav.width / 2 - width / 2) < 2, 'coach desktop navigation is centered');
    await page.getByRole('button', { name: 'Clients', exact: true }).filter({ visible: true }).click();
    assert.ok(await page.locator('#page-clients').isVisible());
   }
   await page.emulateMedia({ reducedMotion: 'no-preference' });
   await page.evaluate(() => { showPage('dashboard'); showPage('clients'); });
   assert.equal(await page.locator('#page-clients').evaluate(el => getComputedStyle(el).animationName), 'workspaceReveal');
   await page.emulateMedia({ reducedMotion: 'reduce' });
   assert.equal(await page.locator('#page-clients').evaluate(el => getComputedStyle(el).animationName), 'none');
   results.push({ width, passed: true });
   await page.close();
  }
  if (phase === 'ui-master-baseline') fs.writeFileSync(path.join(output, 'ui-master-navigation-baseline.json'), JSON.stringify(navigation, null, 2));
  if (phase === 'ui-master-refresh') assert.deepEqual(navigation, JSON.parse(fs.readFileSync(path.join(output, 'ui-master-navigation-baseline.json'), 'utf8')), 'navigation appearance, order, and geometry are unchanged');
  fs.writeFileSync(path.join(output, phase + '-results.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results));
 } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
