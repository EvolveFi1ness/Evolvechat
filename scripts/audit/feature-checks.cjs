// Independent browser workflows with local Firebase fixtures and screenshot evidence.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { mockFirebase } = require('./browser.cjs');
const base = process.env.AUDIT_URL;
const phase = process.env.AUDIT_PHASE || 'after';
const output = path.join(__dirname, 'evidence', '2026-10-27');
fs.mkdirSync(output, { recursive: true });

// Focus mode folds every exercise but one; tap it open like a client would before typing into it.
async function openExercise(page, i) {
  const toggle = page.locator('.log-ex-card', { has: page.locator('#sets-' + i) }).locator('.log-ex-toggle');
  if (await toggle.isVisible()) await toggle.click();
}
async function client(page) {
  await page.evaluate(() => {
    firebase.auth().currentUser = { uid: 'qa-client' };
    currentUid = 'qa-client';
    showScreen('screen-home');
    setTab('nutrition');
  });
  await page.waitForFunction(() => !!window._nutrAssignedFoodsUnsub);
}
async function coach(page) {
  await page.evaluate(() => {
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('app').classList.add('visible');
    document.body.classList.add('app-ready');
    allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client' }];
    showPage('nutrition');
    openNutritionTools();
    document.getElementById('nutr-assign-client').value = 'qa-client';
  });
}
async function loggedMeal(page, cold = false) {
  await page.evaluate(cold => {
    NUTR_FOODS = cold ? null : [];
    nutrFoodLogs[nutrDateKey(nutrCurrentDate)] = { 'Meal 1': [{
      logId: 'qa-log', food_name: 'QA oat serving', servingG: 50, serving_size_g: 100,
      calories: 100, protein_g: 10, carbs_g: 15, fat_g: 2,
      protein: 10, carbs: 15, fats: 2, dayType: ''
    }] };
    renderNutritionTab();
  }, cold);
  await page.getByText('QA oat serving', { exact: true }).click();
  await page.locator('#nutr-edit-modal').waitFor({ timeout: 2500 });
}

async function coachWorkoutReview(page) {
  await coach(page);
  await page.evaluate(async () => {
    const makeLog = (day, totalVolume) => ({
      completedAt: { toDate: () => new Date(`2026-11-${day}T10:00:00+08:00`) },
      workoutName: 'Lower body · Strength', totalSets: 5, totalReps: 60, totalVolume, weightUnit: 'kg',
      exercises: [
        { name: 'Lever Standing Calf Raise', sets: [{ done: true, weight: 54.43, weightDisplay: 120, weightUnit: 'lbs', reps: 20 }, { done: true, weight: 54.43, weightDisplay: 120, weightUnit: 'lbs', reps: 18 }] },
        { name: 'Lever Seated Leg Curl', note: 'Controlled lowering', sets: [{ done: true, weight: 40, reps: 12 }, { done: false, weight: 40, reps: 10 }] },
        { name: 'Custom exercise without a catalog picture', sets: [{ done: true, weight: 0, reps: 10 }] }
      ]
    });
    window.__reviewLogs = [makeLog('16', 2500), makeLog('13', 2300), makeLog('10', 2000)];
    window.__get = async path => {
      const values = path.endsWith('/workoutLogs') ? window.__reviewLogs : [];
      return { empty: !values.length, docs: values.map((value, index) => ({ id: 'review-' + index, data: () => value })), exists: false, forEach() {} };
    };
    await openClientModal('qa-client');
  });
}

const weeklySwitchProfile = { firstName: 'QA', assignedWorkoutPlan: {
 Monday: { name: 'Flat day', exercises: [{ exerciseId: 'flat-id', name: 'Dumbbell Bench Press', target: '1×8' }] },
 Thursday: { name: 'Incline day', exercises: [{ exerciseId: 'incline-id', name: 'Dumbbell Incline Bench Press', target: '1×10' }] }
} };
async function weeklySwitchSetup(page) {
 await page.clock.setFixedTime(new Date('2026-11-17T04:00:00Z'));
 await client(page);
 await page.evaluate(async profile => { await loadHomeScreen(profile); await startAssignedPlanDay('Monday'); }, weeklySwitchProfile);
}
async function switchWeeklyDay(page, day, cancel = false) {
 await page.evaluate(day => { window.__weeklySwitch = startAssignedPlanDay(day); }, day);
 const dialog = page.getByRole('dialog', { name: 'Switch workout?' });
 await dialog.getByRole('button', { name: cancel ? 'Cancel' : 'Switch', exact: true }).click();
 await page.evaluate(() => window.__weeklySwitch);
}

const cases = [
  { id: 'audit-signin-late-response-after-signout', file: 'index.html', run: async page => {
    await page.clock.setFixedTime(new Date('2026-11-17T04:00:00Z'));
    await page.evaluate(() => {
      const load = loadHomeScreen;
      loadHomeScreen = data => { window.__lastHome = load(data); return window.__lastHome; };
      firebase.auth().signInWithEmailAndPassword = async () => { const user = { uid: 'qa-client' }; firebase.auth().currentUser = user; return { user }; };
      window.__get = path => path === '/members/qa-client' ? new Promise(resolve => { window.__resolveMember = resolve; }) : Promise.resolve({ empty: true, docs: [], exists: false, forEach() {} });
    });
    await page.locator('#login-email').fill('qa@example.test'); await page.locator('#login-password').fill('test-only-password');
    await page.locator('#login-btn').click();
    await page.waitForFunction(() => typeof window.__resolveMember === 'function');
    await page.evaluate(async () => {
      firebase.auth().currentUser = null; currentUid = null; showScreen('screen-auth');
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      window.__resolveMember({ exists: true, data: () => ({ firstName: 'Old private profile', profileComplete: true, approvalStatus: 'approved', assignedWorkoutPlan: {} }) });
      await new Promise(requestAnimationFrame); if (window.__lastHome) await window.__lastHome;
    });
    assert.equal(await page.locator('#screen-home').isVisible(), false, 'late profile response cannot reopen a signed-out account');
    await page.evaluate(async () => {
      firebase.auth().currentUser = { uid: 'another-client' }; currentUid = 'another-client';
      const build = buildWorkoutLogger;
      buildWorkoutLogger = () => new Promise(resolve => { window.__resumeHome = resolve; });
      window.__loadingHome = loadHomeScreen({ firstName: 'Another private profile', assignedWorkoutPlan: { Tuesday: { name: 'Plan', exercises: [{ name: 'Squat', target: '1×8' }] } } });
      firebase.auth().currentUser = null; currentUid = null; showScreen('screen-auth');
      window.__resumeHome(); await window.__loadingHome; buildWorkoutLogger = build;
    });
    assert.equal(await page.locator('#screen-home').isVisible(), false, 'shared home initialization respects sign-out during a pending workout build');
  } },
  { id: 'audit-completed-local-fallback', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.locator('.weight-input').first().fill('40'); await page.locator('.reps-input').first().fill('8');
    await page.locator('.set-done-btn').first().click();
    await page.evaluate(async () => { saveLoggerState(); markWorkoutCompletedToday(); await buildWorkoutLogger(todayWorkout); });
    assert.equal(await page.locator('.log-ex-card').count(), 1, 'a pending/offline completed log must restore its local rows instead of leaving the spinner');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '40');
    assert.equal(await page.locator('.weight-input').first().getAttribute('readonly'), '');
    assert.equal(await page.locator('.wkt-loading-block').count(), 0);
    assert.equal(await page.locator('#complete-btn').isVisible(), false, 'cached completion cannot be submitted again');
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-exercise-id'), 'flat-id');
    await page.evaluate(async () => {
      window.__get = async path => path.endsWith('/workoutLogs') ? { empty: false, docs: [{ data: () => ({ dayName: 'Monday', completedAt: { toDate: () => new Date('2026-11-17T01:00:00Z') }, exercises: [{ name: 'Dumbbell Bench Press', exerciseId: 'flat-id', sets: [] }] }) }] } : { exists: true, data: () => ({ workoutAssignedAt: { toDate: () => new Date('2026-11-17T02:00:00Z') } }) };
      todayWorkout = { dayName: 'Monday', name: 'Reassigned', exercises: [{ name: 'Dumbbell Incline Bench Press', exerciseId: 'incline-id', target: '1×8' }] };
      await buildWorkoutLogger(todayWorkout);
    });
    assert.equal(await page.locator('#complete-btn').isVisible(), true, 'a genuinely reassigned workout is not locked by an old completion flag');
    assert.equal(await page.evaluate(() => getTodayCompletionFlag('Monday')), null);
  } },
  { id: 'audit-independent-library-loads', file: 'coach.html', run: async page => {
    await page.evaluate(() => {
      window.Chart = undefined; window.docx = undefined;
      window.__appendScript = document.head.appendChild;
      document.head.appendChild = function(node) {
        if (node.tagName === 'SCRIPT' && node.src.includes('chart.js')) { window.__chartScript = node; return node; }
        if (node.tagName === 'SCRIPT' && node.src.includes('docx')) { window.__docxScript = node; return node; }
        return window.__appendScript.call(this, node);
      };
      window.__chartLoad = ensureLibsLoaded('chart'); window.__docxLoad = ensureLibsLoaded('docx');
    });
    assert.equal(await page.evaluate(() => !!window.__chartScript && !!window.__docxScript), true, 'different libraries cannot share the wrong pending promise');
    await page.evaluate(async () => {
      window.Chart = class {}; window.__chartScript.onload(); await window.__chartLoad;
      window.docx = {}; window.__docxScript.onload(); await window.__docxLoad;
      document.head.appendChild = window.__appendScript;
    });
  } },
  { id: 'audit-food-chart-late-load-and-cache', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      currentModalUid = 'a'; window._foodLogsCache = {}; window.Chart = undefined;
      document.getElementById('client-modal').classList.add('open');
      document.querySelectorAll('.modal-panel').forEach(panel => panel.classList.remove('active'));
      document.getElementById('mp-food').classList.add('active');
      window.__foodReads = 0; window.__charts = [];
      window.__get = async path => { if (!path.endsWith('/mealLogs')) return { empty: true, docs: [], exists: false }; window.__foodReads++; return { empty: false, docs: [{ id: 'food', data: () => ({ food_name: 'QA chart meal <img src=x onerror=window.__mealXss=true>', date: '2026-11-21', mealSlot: 'Meal 1 <img src=x onerror=window.__mealXss=true>', calories: 300 }) }] }; };
      ensureLibsLoaded = () => new Promise(resolve => { window.__finishChartLibrary = resolve; });
      window.__foodLoading = loadClientFoodLogs('a');
    });
    await page.locator('#m-food-body').getByText('QA chart meal', { exact: false }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('#m-food-body img').count(), 0, 'client-entered food and meal names render as text');
    assert.equal(await page.evaluate(() => !!window.__mealXss), false);
    await page.evaluate(async () => {
      window.Chart = class { constructor(canvas) { window.__charts.push(canvas); } destroy() {} };
      window.__finishChartLibrary(); await window.__foodLoading;
    });
    assert.equal(await page.evaluate(() => __charts.length), 1, 'chart renders when its lazy library finishes');
    await page.evaluate(async () => {
      ensureLibsLoaded = async () => {};
      currentModalUid = 'b'; await loadClientFoodLogs('b');
      currentModalUid = 'a'; await loadClientFoodLogs('a');
    });
    assert.equal(await page.evaluate(() => __charts.length), 3, 'reopening cached data reconstructs a chart for the new canvas');
    assert.equal(await page.evaluate(() => __charts.at(-1) === document.getElementById('fl-chart-canvas')), true);
    assert.equal(await page.evaluate(() => __foodReads), 2, 'data cache still avoids redundant reads');
    await page.clock.setFixedTime(new Date(Date.now() + 61000));
    await page.evaluate(() => loadClientFoodLogs('a'));
    assert.equal(await page.evaluate(() => __foodReads), 3, 'expired cached data is refreshed');
    await page.evaluate(async () => {
      window.Chart = undefined; ensureLibsLoaded = async () => { throw new Error('CDN unavailable'); };
      await loadClientFoodLogs('a');
    });
    assert.equal(await page.getByRole('button', { name: 'Retry chart', exact: true }).count(), 1);
    assert.match(await page.locator('#m-food-body').textContent(), /QA chart meal/, 'chart failure does not hide food data');
  } },
  { id: 'audit-completed-units-and-draft', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => {
      todayWorkout = { dayName: 'Monday', name: 'Saved session', exercises: [{ name: 'Bench Press', exerciseId: 'bench-stable' }] };
      window.__savedDraft = JSON.stringify({ marker: 'Keep original draft' });
      localStorage.setItem(_loggerStorageKey(), window.__savedDraft);
      showCompletedWorkoutView(todayWorkout, { exercises: [{ name: 'Bench Press', exerciseId: 'bench-stable', note: 'Keep this saved note', weightUnit: 'lbs', sets: [
        { weight: 45.36, weightDisplay: 100, weightUnit: 'lbs', reps: 8, done: true },
        { weight: 40.82, weightDisplay: 90, weightUnit: 'lbs', reps: 10, done: true }
      ] }] });
      setTab('log');
    });
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-exercise-id'), 'bench-stable');
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-weight-unit'), 'lbs');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '100');
    assert.match(await page.locator('.wku-col-header').first().textContent(), /LBS/i);
    assert.equal(await page.evaluate(() => localStorage.getItem(_loggerStorageKey()) === window.__savedDraft), true, 'displaying a completed log cannot overwrite the active draft');
    assert.equal(await page.locator('.weight-input').first().getAttribute('readonly'), '');
    assert.match(await page.locator('#log-exercises-container').textContent(), /Keep this saved note/);
  } },
  { id: 'audit-coach-modal-response-order', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(async () => {
      currentModalUid = 'a'; window._foodLogsCache = {};
      window.__get = path => path.includes('/members/a/') ? new Promise(resolve => { window.__finishA = resolve; }) : Promise.resolve({ empty: false, docs: [{ id: 'b-food', data: () => ({ food_name: 'Client B meal', date: '2026-11-21', mealSlot: 'Meal 1', calories: 300 }) }] });
      window.__oldFood = loadClientFoodLogs('a');
      currentModalUid = 'b'; await loadClientFoodLogs('b');
      window.__finishA({ empty: true, docs: [] }); await window.__oldFood;
    });
    assert.match(await page.locator('#m-food-body').textContent(), /Client B meal/, 'late client A food response cannot overwrite B');
    for (const tab of ['logs', 'checkin']) {
      const current = await page.evaluate(async tab => {
        currentModalUid = 'a';
        window.__get = () => new Promise((resolve, reject) => { window.__rejectOld = reject; });
        const pending = tab === 'logs' ? loadClientLogs('a') : loadClientCheckins('a');
        currentModalUid = 'b';
        const node = document.getElementById(tab === 'logs' ? 'm-log-body' : 'm-checkin-summary');
        node.innerHTML = tab === 'logs' ? '<tr><td>Client B workout history</td></tr>' : '<p>Client B summary</p>';
        window.__rejectOld(new Error('Client A failed')); await pending;
        return node.textContent;
      }, tab);
      assert.match(current, /Client B/, 'late error cannot replace another client view');
    }
  } },
  { id: 'audit-weekly-resume-storage-rollback', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.locator('.weight-input').first().fill('40'); await page.locator('.reps-input').first().fill('8');
    await switchWeeklyDay(page, 'Thursday');
    await page.locator('.weight-input').first().fill('25'); await page.locator('.reps-input').first().fill('10');
    await page.evaluate(() => {
      window.__storageSet = Storage.prototype.setItem;
      const key = _loggerStorageKey();
      Storage.prototype.setItem = function(k, v) {
        if (k === key && JSON.parse(v).dayName === 'Monday') throw new DOMException('Full', 'QuotaExceededError');
        return window.__storageSet.call(this, k, v);
      };
    });
    await switchWeeklyDay(page, 'Monday');
    assert.equal(await page.evaluate(() => todayWorkout.dayName), 'Thursday', 'failed restoration must leave the current workout active');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '25');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(_workoutStorageKey('evolve_custom_wkt_' + phIsoDate()))).dayName), 'Thursday', 'refresh definition must roll back with the logger');
    await page.evaluate(() => Storage.prototype.setItem = window.__storageSet);
  } },
  { id: 'audit-custom-draft-return', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.evaluate(async () => {
      clearLoggerState();
      todayWorkout = { dayName: 'Custom', name: 'My extra session', isCustom: true, sourceAssignedPlan: _stableStringify(window._lastHomeData.assignedWorkoutPlan), exercises: [{ name: 'Lunge', exerciseId: 'custom-lunge', target: '1×8' }] };
      await buildWorkoutLogger(todayWorkout);
    });
    await page.locator('.weight-input').first().fill('15'); await page.locator('.reps-input').first().fill('8');
    await switchWeeklyDay(page, 'Monday');
    await page.evaluate(() => openAssignedPlanModal());
    const resume = page.getByRole('button', { name: 'Resume My extra session', exact: true });
    await resume.click();
    const dialog = page.getByRole('dialog', { name: 'Switch workout?' });
    await dialog.getByRole('button', { name: 'Switch', exact: true }).click();
    await page.waitForFunction(() => todayWorkout.dayName === 'Custom');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '15');
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-exercise-id'), 'custom-lunge');
  } },
  { id: 'audit-signin-presence-does-not-block', file: 'index.html', run: async page => {
    await page.evaluate(() => {
      firebase.auth().signInWithEmailAndPassword = async () => { const user = { uid: 'qa-client' }; firebase.auth().currentUser = user; return { user }; };
      window.__mutate = (op, path, data) => path === '/members/qa-client' && data.isOnline ? new Promise(() => {}) : Promise.resolve();
      window.__get = async path => path === '/members/qa-client' ? { exists: true, data: () => ({ firstName: 'QA', profileComplete: true, approvalStatus: 'approved', assignedWorkoutPlan: {} }) } : { empty: true, docs: [], exists: false, forEach() {} };
    });
    await page.locator('#login-email').fill('qa@example.test'); await page.locator('#login-password').fill('test-only-password');
    await page.locator('#login-btn').click();
    await page.locator('#screen-home.active').waitFor();
    assert.equal(await page.locator('#login-btn').isDisabled(), false, 'background presence cannot hang authentication');
  } },
  { id: 'client-signin-rest-day', file: 'index.html', run: async page => {
    await page.clock.setFixedTime(new Date('2026-11-18T04:00:00Z'));
    if (phase.includes('signin-before')) {
      const html = fs.readFileSync(path.join(__dirname, '../../website-upload/index.html'), 'utf8');
      const source = html.match(/async function buildWorkoutLogger\(workout\) \{[\s\S]*?\n\}/)[0];
      await page.evaluate(source => { window.eval('buildWorkoutLogger = ' + source); }, source);
    }
    await page.evaluate(() => {
      firebase.auth().signInWithEmailAndPassword = async () => {
        const user = { uid: 'qa-client', email: 'qa@example.test' }; firebase.auth().currentUser = user; return { user };
      };
      window.__get = async path => path === '/members/qa-client'
        ? { exists: true, data: () => ({ firstName: 'QA', profileComplete: true, approvalStatus: 'approved', assignedWorkoutPlan: {} }) }
        : { empty: true, docs: [], exists: false, forEach() {} };
    });
    await page.locator('#login-email').fill('qa@example.test');
    await page.locator('#login-password').fill('test-only-password');
    await page.locator('#login-btn').click();
    await page.locator('#screen-home.active').waitFor();
    assert.equal(await page.locator('#screen-auth').isVisible(), false);
    await page.evaluate(() => setTab('log'));
    assert.equal(await page.locator('.wkt-empty-title').isVisible(), true, 'rest-day sign-in opens an empty logger rather than crashing');
    assert.equal(await page.locator('#login-btn').isDisabled(), false);
  } },
  { id: 'client-signin-training-and-rejections', file: 'index.html', run: async page => {
    await page.clock.setFixedTime(new Date('2026-11-18T04:00:00Z'));
    await page.evaluate(() => {
      window.__authBehavior = 'invalid';
      firebase.auth().signInWithEmailAndPassword = async () => {
        if (window.__authBehavior === 'invalid') throw Object.assign(new Error('fixture invalid credentials'), { code: 'auth/invalid-credential' });
        const user = { uid: 'qa-client', email: 'qa@example.test' }; firebase.auth().currentUser = user; return { user };
      };
      window.__get = async path => path === '/members/qa-client'
        ? { exists: true, data: () => ({ firstName: 'QA', profileComplete: true, approvalStatus: window.__authBehavior === 'pending' ? 'pending' : 'approved', assignedWorkoutPlan: { Wednesday: { name: 'QA Wednesday', exercises: [{ exerciseId: 'qa-squat', name: 'Squat', target: '1×8' }] } } }) }
        : { empty: true, docs: [], exists: false, forEach() {} };
    });
    await page.locator('#login-email').fill('qa@example.test');
    await page.locator('#login-password').fill('test-only-password');
    await page.locator('#login-btn').click();
    await page.waitForFunction(() => !document.getElementById('login-btn').disabled);
    assert.equal(await page.locator('#screen-home').isVisible(), false, 'invalid credentials cannot open the app');
    assert.ok(await page.locator('#auth-status').textContent());
    await page.evaluate(() => window.__authBehavior = 'pending');
    await page.locator('#login-btn').click();
    await page.locator('#screen-pending-approval.active').waitFor();
    assert.equal(await page.locator('#screen-home').isVisible(), false, 'pending accounts stay behind approval');
    await page.evaluate(() => { window.__authBehavior = 'approved'; showScreen('screen-auth'); });
    await page.locator('#login-btn').click();
    await page.locator('#screen-home.active').waitFor();
    await page.evaluate(() => setTab('log'));
    assert.equal(await page.locator('.log-ex-card').count(), 1);
    assert.equal(await page.locator('.log-ex-card').getAttribute('data-exercise-id'), 'qa-squat');
  } },
  { id: 'client-weekly-switch-resume-and-refresh', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.locator('.weight-input').first().fill('40');
    await page.locator('.reps-input').first().fill('8');
    await page.evaluate(() => startAssignedPlanDay('Monday'));
    assert.equal(await page.locator('.weight-input').first().inputValue(), '40', 'same-day selection resumes rather than resetting');
    await switchWeeklyDay(page, 'Thursday');
    assert.notEqual(await page.locator('.weight-input').first().inputValue(), '40', 'sets do not cross between days');
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-exercise-id'), 'incline-id');
    await page.locator('.weight-input').first().fill('20');
    await page.locator('.reps-input').first().fill('10');
    await switchWeeklyDay(page, 'Monday');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '40');
    assert.equal(await page.locator('.log-ex-card').first().getAttribute('data-exercise-id'), 'flat-id');
    await page.reload({ waitUntil: 'networkidle' }); await client(page);
    await page.evaluate(async profile => { await loadHomeScreen(profile); setTab('log'); }, weeklySwitchProfile);
    assert.equal(await page.evaluate(() => todayWorkout.dayName), 'Monday', 'selected workout survives refresh on a Tuesday rest day');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '40');
    await switchWeeklyDay(page, 'Thursday');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '20', 'the other day draft also survives refresh');
    assert.equal(await page.locator('.reps-input').first().inputValue(), '10');
    assert.equal(await page.evaluate(() => __writes.length), 0, 'switching does not rewrite workout history or the coach plan');
  } },
  { id: 'client-missed-workout-save-and-completed-view', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.locator('.weight-input').first().fill('40');
    await page.locator('.reps-input').first().fill('8');
    await page.locator('.set-done-btn').first().click();
    await page.evaluate(async () => { const confirm = showConfirmDialog; showConfirmDialog = async () => true; try { await completeWorkout(); } finally { showConfirmDialog = confirm; } });
    const saved = await page.evaluate(() => __writes.find(write => write.path.includes('/workoutLogs/')).data);
    assert.equal(saved.dayName, 'Monday', 'missed session retains the selected plan day');
    assert.equal(saved.exercises[0].exerciseId, 'flat-id');
    assert.ok(Object.hasOwn(saved, 'completedAt'), 'completion uses the actual server timestamp');
    await page.evaluate(async () => {
      const saved = __writes.find(write => write.path.includes('/workoutLogs/')).data;
      window.__get = async (path, filters = []) => path.endsWith('/workoutLogs') && !filters.some(([field, , value]) => field === 'dayName' && value !== 'Monday') ? {
        empty: false, docs: [{ id: 'saved-monday', data: () => ({ ...saved, completedAt: { toDate: () => new Date('2026-11-17T04:00:00Z') } }) }], forEach() {}
      } : { empty: true, docs: [], exists: false, data: () => ({}), forEach() {} };
      document.getElementById('done-overlay').classList.remove('open');
      await startAssignedPlanDay('Thursday');
    });
    assert.equal(await page.locator('#complete-btn').isVisible(), true, 'a completed workout cannot lock another assigned day');
    await switchWeeklyDay(page, 'Monday');
    assert.equal(await page.locator('.wkt-done-inline-banner').isVisible(), true);
    assert.equal(await page.locator('.weight-input').first().inputValue(), '40');
    assert.equal(await page.locator('.weight-input').first().getAttribute('readonly'), '');
    assert.equal(await page.evaluate(() => __writes.filter(write => write.path.includes('/workoutLogs/')).length), 1, 'viewing a completed workout does not duplicate the saved log');
  } },
  { id: 'client-done-today-after-many-weeks', file: 'index.html', run: async page => {
    // Firestore returns unordered results by random doc id: a dayName query capped at 20 can miss today's log.
    await page.evaluate(async () => {
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      const ex = [{ name: 'Squat', sets: [{ weight: 60, reps: 5, done: true }] }];
      const old = Array.from({ length: 20 }, (_, i) => ({ id: 'old' + i, data: () => ({ dayName: day, exercises: ex, completedAt: { toDate: () => new Date(Date.UTC(2026, 0, 1 + i)) } }) }));
      const today = { id: 'today', data: () => ({ dayName: day, exercises: ex, completedAt: { toDate: () => new Date() } }) };
      window.__get = async (path, filters = []) => {
        if (!path.endsWith('/workoutLogs')) return { empty: true, docs: [], exists: true, data: () => ({}), forEach() {} };
        const docs = filters.some(([f]) => f === 'dayName') ? old : filters.some(([f]) => f === 'completedAt') ? [today] : [...old, today];
        return { empty: !docs.length, docs, forEach: fn => docs.forEach(fn) };
      };
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'QA', exercises: [{ name: 'Squat', target: '1×5' }] } } });
      setTab('log');
    });
    await page.locator('.wkt-done-inline-banner').waitFor({ timeout: 4000 });
    assert.equal(await page.locator('#complete-btn').isVisible(), false, 'today\'s finished workout cannot be logged again');
  } },
  { id: 'client-weekly-switch-cancel-and-storage', file: 'index.html', run: async page => {
    await weeklySwitchSetup(page);
    await page.locator('.weight-input').first().fill('55');
    await page.locator('.reps-input').first().fill('9');
    await switchWeeklyDay(page, 'Thursday', true);
    assert.equal(await page.evaluate(() => todayWorkout.dayName), 'Monday');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '55');
    await page.evaluate(() => {
      window.__originalStorageSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.includes('evolve_weekly_drafts_')) throw new DOMException('Full', 'QuotaExceededError');
        return window.__originalStorageSet.call(this, key, value);
      };
    });
    await switchWeeklyDay(page, 'Thursday');
    assert.equal(await page.evaluate(() => todayWorkout.dayName), 'Monday', 'storage failure cannot discard the current workout');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '55');
    await page.evaluate(() => Storage.prototype.setItem = window.__originalStorageSet);
    assert.equal(await page.evaluate(() => __writes.length), 0);
  } },
  { id: 'coach-photo-schedule-accuracy', file: 'coach.html', run: async page => {
    await page.clock.setFixedTime(new Date('2026-11-17T04:00:00Z'));
    await coach(page);
    await page.evaluate(async () => {
      allClients = [
        { uid: 'recent', firstName: 'Recent', lastName: 'Upload', photoUpdateDay: 3, photoUpdateStartDate: '2026-08-19', nextPhotoDue: '2026-08-19' },
        { uid: 'missed', firstName: 'Actually', lastName: 'Missed', photoUpdateDay: 3, photoUpdateStartDate: '2026-11-11', nextPhotoDue: '2026-11-11' },
        { uid: 'today', firstName: 'Due', lastName: 'Today', photoUpdateDay: 2, nextPhotoDue: '2026-11-17' }
      ];
      window.__scheduleReads = 0;
      window.__get = async path => {
        if (path.endsWith('/progressPhotos')) window.__scheduleReads++;
        const docs = path.endsWith('recent/progressPhotos') ? [{ data: () => ({ uploadedAt: { toDate: () => new Date('2026-11-16T10:00:00+08:00') } }) }] : [];
        return { docs, empty: !docs.length };
      };
      currentModalUid = 'recent';
      await Promise.all([loadMissedUpdates(), renderTodaysSessions(), loadClientScheduleInfo('recent')]);
    });
    assert.equal(await page.locator('#missed-updates-count').textContent(), '1 client');
    assert.match(await page.locator('#missed-updates-list').textContent(), /Actually Missed/);
    assert.match(await page.locator('#missed-updates-list').textContent(), /6 days overdue/);
    assert.doesNotMatch(await page.locator('#missed-updates-list').textContent(), /Recent Upload/);
    assert.match(await page.locator('#todays-sessions-list').textContent(), /Due Today/);
    assert.equal(await page.locator('#m-schedule-next').textContent(), 'Nov 25, 2026');
    assert.equal(await page.locator('#m-schedule-status').textContent(), 'On track');
    assert.equal(await page.evaluate(() => __scheduleReads), 3, 'schedule views share one latest-photo read per client');
    assert.equal(await page.evaluate(() => __writes.length), 0, 'historical schedules are reconciled without rewriting records');
    await page.evaluate(async () => {
      _coachSchedulePhotos.delete('recent');
      const get = window.__get;
      window.__get = path => path.endsWith('recent/progressPhotos') ? Promise.reject(new Error('offline')) : get(path);
      await loadMissedUpdates();
    });
    assert.match(await page.locator('#missed-updates-list').textContent(), /Could not verify 1 photo schedule/);
    assert.doesNotMatch(await page.locator('#missed-updates-list').textContent(), /Recent Upload/);
    await page.evaluate(() => { showPage('dashboard'); });
  } },
  { id: 'client-photo-schedule-accuracy', file: 'index.html', run: async page => {
    await page.clock.setFixedTime(new Date('2026-11-17T04:00:00Z'));
    await client(page);
    await page.evaluate(() => {
      window.__scheduleMember = { photoUpdateDay: 3, photoUpdateStartDate: '2026-08-19', nextPhotoDue: '2026-08-19' };
      window.__get = async path => {
        if (path === '/members/qa-client') return { exists: true, data: () => window.__scheduleMember };
        const docs = path.endsWith('/progressPhotos') ? [{ id: 'photo', data: () => ({ angle: 'front', url: 'https://example.test/photo.jpg', uploadedAt: { toDate: () => new Date('2026-11-16T10:00:00+08:00') } }) }] : [];
        return { docs, empty: !docs.length, forEach(fn) { docs.forEach(fn); } };
      };
      setTab('progress');
    });
    await page.waitForFunction(() => document.getElementById('psc-next').textContent.includes('Nov 25, 2026'));
    await page.locator('#pose-guide-overlay button').last().click();
    assert.equal(await page.locator('.psc-day.selected').getAttribute('data-day'), '3');
    await page.locator('#psc-save-btn').click();
    await page.waitForFunction(() => !document.getElementById('psc-save-btn').disabled);
    const same = await page.evaluate(() => __writes[0].data);
    assert.equal(same.photoUpdateStartDate, '2026-08-19', 'saving the same weekday preserves the cycle anchor');
    assert.equal(same.nextPhotoDue, '2026-11-25');
    await page.locator('.psc-day[data-day="2"]').click();
    assert.match(await page.locator('#psc-next').textContent(), /Dec 1, 2026/);
    await page.evaluate(() => { window.__mutate = async () => { throw new Error('offline'); }; });
    await page.locator('#psc-save-btn').click();
    await page.waitForFunction(() => !document.getElementById('psc-save-btn').disabled);
    assert.equal(await page.evaluate(() => __writes.length), 1, 'failed schedule save does not pretend to persist');
    await page.evaluate(() => { window.__mutate = null; });
    await page.locator('#psc-save-btn').click();
    await page.waitForFunction(() => __writes.length === 2);
    assert.equal(await page.evaluate(() => __writes[1].data.nextPhotoDue), '2026-12-01');
  } },
  { id: 'coach-settings-centered', file: 'coach.html', run: async page => {
    await coach(page); await page.evaluate(() => showPage('settings'));
    const original = page.viewportSize();
    for (const width of [...new Set([original.width, 1920])]) {
      await page.setViewportSize({ width, height: original.height });
      const wrap = await page.locator('.settings-wrap').boundingBox();
      assert.ok(Math.abs(wrap.x + wrap.width / 2 - width / 2) <= 1, 'Settings is centered in the viewport');
      assert.ok(wrap.width <= 720, 'Settings keeps its readable maximum width');
      assert.ok(wrap.x >= 0 && wrap.x + wrap.width <= width, 'Settings fits on mobile');
      const nav = await page.locator('#coach-mobile-tabs').boundingBox();
      assert.ok(Math.abs(nav.x + nav.width / 2 - width / 2) <= 1, 'bottom navigation remains centered');
      await page.screenshot({ path: path.join(output, `${phase}-settings-${width}.png`) });
    }
    await page.setViewportSize(original);
  } },
  { id: 'coach-review-consistent-colors', file: 'coach.html', run: async page => {
    await coachWorkoutReview(page);
    const colors = async () => page.evaluate(() => {
      const resolve = token => {
        const probe = document.createElement('span'); probe.style.color = `var(${token})`; document.body.append(probe);
        const color = getComputedStyle(probe).color; probe.remove(); return color;
      };
      const style = selector => getComputedStyle(document.querySelector(selector));
      return {
        raised: resolve('--evolve-bg-raised'), sunken: resolve('--evolve-bg-sunken'), accent: resolve('--evolve-orange'),
        secondary: resolve('--evolve-text-secondary'), success: resolve('--evolve-success'),
        card: style('.coach-exercise-card').backgroundColor,
        chips: Array.from(document.querySelectorAll('.coach-exercise-stats>div')).map(el => getComputedStyle(el).backgroundColor),
        status: style('.coach-set-status.is-complete').color,
        label: style('.coach-exercise-stats>div>div:first-child').color,
        active: style('#log-view-table-btn').backgroundColor
      };
    });
    for (const dark of [false, true]) {
      await page.evaluate(dark => { document.documentElement.classList.toggle('dark-mode', dark); applyDarkModeUI(dark); switchModalTab('logs'); }, dark);
      await page.locator('#log-view-table-btn').click();
      await page.locator('.coach-exercise-card').first().waitFor();
      await page.locator('#log-view-table-btn').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
      const c = await colors();
      assert.equal(c.card, c.raised, 'exercise cards use the raised surface');
      assert.ok(c.chips.every(color => color === c.sunken), 'all exercise chips share one surface');
      assert.equal(c.label, c.secondary, 'stat labels use readable theme text');
      assert.equal(c.status, c.success, 'completion uses the semantic success token');
      assert.equal(c.active, c.accent, 'log control uses the brand accent');
      assert.equal(await page.locator('#m-log-body>.log-summary-row>td').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', 'session cells do not create mismatched square backgrounds');
      await page.locator('#log-detail-0 .coach-exercise-card').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(output, `${phase}-logs-${dark ? 'dark' : 'light'}-${page.viewportSize().width}.png`) });
      await page.locator('#log-view-chart-btn').click();
      // Switching themes redraws a visible canvas with the new token value.
      const canvasHasAccent = async () => page.locator('#log-chart-canvas').evaluate(canvas => {
        const probe = document.createElement('span'); probe.style.color = 'var(--evolve-orange)'; document.body.append(probe);
        const rgb = getComputedStyle(probe).color.match(/[\d.]+/g).slice(0, 3).map(Number); probe.remove();
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < pixels.length; i += 4) if (rgb.every((v, j) => pixels[i + j] === v) && pixels[i + 3] === 255) return true;
        return false;
      });
      assert.equal(await canvasHasAccent(), true, 'canvas line uses the current theme accent');
      await page.evaluate(dark => { document.documentElement.classList.toggle('dark-mode', !dark); applyDarkModeUI(!dark); }, dark);
      assert.equal(await canvasHasAccent(), true, 'visible graph redraws on theme change');
      await page.evaluate(dark => { document.documentElement.classList.toggle('dark-mode', dark); applyDarkModeUI(dark); switchModalTab('checkin'); }, dark);
      await page.locator('.coach-summary-stats').waitFor();
      await page.locator('#wc_qa-client_viewtab_chart').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
      const summaryActive = await page.locator('#wc_qa-client_viewtab_chart').evaluate(el => getComputedStyle(el).backgroundColor);
      assert.equal(summaryActive, c.accent, 'Summary and Logs controls use the same accent');
      await page.locator('#wc_qa-client_tab_reps').click();
      await page.locator('#wc_qa-client_ptab_week').click();
      assert.equal(await page.locator('#wc_qa-client_canvas').isVisible(), true);
      await page.locator('#wc_qa-client_ptab_week').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
      await page.evaluate(() => document.querySelector('#client-modal .modal-body').scrollTop = 0);
      await page.screenshot({ path: path.join(output, `${phase}-summary-${dark ? 'dark' : 'light'}-${page.viewportSize().width}.png`) });
    }
    assert.equal(await page.evaluate(() => __writes.length), 0);
  } },
  { id: 'coach-readable-workout-review', file: 'coach.html', run: async page => {
    await coachWorkoutReview(page);
    // Keep test images deterministic; production uses the existing exercise CDN thumbnails.
    await page.route('https://res.cloudinary.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="112" height="84"><rect width="112" height="84" fill="#eee8df"/><path d="M25 42h62M30 28v28M39 24v36M73 24v36M82 28v28" stroke="#6b5545" stroke-width="5"/><text x="56" y="76" text-anchor="middle" font-size="8">Test exercise image</text></svg>' }));
    await page.evaluate(() => switchModalTab('logs'));
    await page.locator('.coach-exercise-card').first().waitFor();
    assert.equal(await page.locator('#log-btn-0').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#log-detail-0 .coach-exercise-card').count(), 3);
    assert.equal(await page.locator('#log-detail-0 .coach-exercise-picture img').count(), 2);
    await page.waitForFunction(() => document.querySelector('#log-detail-0 img')?.naturalWidth > 0);
    assert.match(await page.locator('#log-detail-0 .coach-set-table').first().textContent(), /120 lbs/);
    assert.match(await page.locator('#log-detail-0').textContent(), /Skipped/);
    assert.match(await page.locator('#log-detail-0').textContent(), /No preview/);
    const picture = page.locator('#log-detail-0 img').first();
    await picture.evaluate(img => img.dispatchEvent(new Event('error')));
    assert.equal(await picture.isVisible(), false, 'unavailable image reveals the fallback');
    await picture.evaluate(img => img.hidden = false);
    await page.locator('#log-btn-0').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#log-detail-0').isVisible(), false);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#log-detail-0').isVisible(), true);
    await page.locator('#log-view-chart-btn').click();
    assert.equal(await page.locator('#log-chart-canvas').isVisible(), true);
    await page.locator('#log-metric-reps').click();
    await page.locator('#log-period-week').click();
    assert.equal(await page.evaluate(() => _logMetric + '/' + _logPeriod), 'reps/week');
    await page.locator('#log-view-table-btn').click();
    const card = await page.locator('#log-detail-0 .coach-exercise-card').first().boundingBox();
    assert.ok(card.x >= 0 && card.x + card.width <= page.viewportSize().width, 'exercise card fits viewport');
    await page.locator('#log-detail-0 .coach-exercise-card').first().scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => __writes.length), 0, 'review never changes saved logs');
  } },
  { id: 'coach-summary-checkins-and-safe-details', file: 'coach.html', run: async page => {
    await coachWorkoutReview(page);
    await page.evaluate(() => {
      window.__reviewLogs = [];
      window.__get = async path => {
        const values = path.endsWith('/checkIns') ? [{ date: '2026-11-16', weight: 75, energy: 4, sleep: 8, notes: '<img src=x onerror=alert(1)>', source: 'client' }] : [];
        return { empty: !values.length, docs: values.map(value => ({ data: () => value })), exists: false, forEach() {} };
      };
      switchModalTab('checkin');
    });
    await page.locator('.coach-summary-stats').waitFor();
    assert.deepEqual(await page.locator('.coach-summary-stats strong').allTextContents(), ['0', '0', '0', '1']);
    assert.match(await page.locator('.sum-head-meta').textContent(), /No workouts yet/);
    assert.match(await page.locator('#m-checkin-summary').textContent(), /Body measurements/);
    assert.match(await page.locator('#m-checkin-summary').textContent(), /Recovery & wellness/);
    assert.equal(await page.locator('#m-checkin-summary img').count(), 0, 'check-in notes render as text');
    const check = await page.evaluate(() => {
      const html = buildSumExDetail({ exercises: [{ name: '<img src=x>', note: '<script>bad()</script>', sets: [
        { done: true, weight: 10, weightDisplay: 22.046, weightUnit: 'lbs', reps: 10 },
        { done: true, weight: 10, weightUnit: 'kg', reps: 10 }
      ] }] });
      const el = document.createElement('div'); el.innerHTML = html;
      return { images: el.querySelectorAll('img').length, scripts: el.querySelectorAll('script').length, text: el.textContent };
    });
    assert.equal(check.images, 0); assert.equal(check.scripts, 0);
    assert.match(check.text, /200 kg/, 'exercise volume is normalized across display units');
    assert.equal(await page.evaluate(() => __writes.length), 0);
  } },
  { id: 'coach-summary-overview-and-graphs', file: 'coach.html', run: async page => {
    await coachWorkoutReview(page);
    await page.evaluate(() => switchModalTab('checkin'));
    await page.locator('.coach-summary-stats').waitFor();
    assert.deepEqual(await page.locator('.coach-summary-stats strong').allTextContents(), ['3', '15', '0', '0']);
    assert.match(await page.locator('.sum-head-meta').textContent(), /Nov 16, 2026/);
    assert.equal(await page.locator('.sum-head-date').textContent(), 'Training overview');
    const graph = page.locator('#wc_qa-client_canvas');
    assert.equal(await graph.isVisible(), true, 'main summary graph retained');
    await page.locator('#wc_qa-client_tab_reps').click();
    await page.locator('#wc_qa-client_ptab_week').click();
    assert.equal(await page.evaluate(() => window['__chartData_wc_qa-client'].currentMetric), 'reps');
    assert.equal(await page.evaluate(() => window['__chartData_wc_qa-client'].currentPeriod), 'week');
    assert.equal(await page.locator('#wc_qa-client_hint').textContent(), "Total reps per week. Each bar is one week's total. Hover for details.");
    // Alternating upper/lower days must not read as a trend: compare averages, not two single sessions.
    const trend = await page.evaluate(() => { const st = window['__chartData_wc_qa-client']; const saved = st.sumData;
      st.sumData = Array.from({ length: 8 }, (_, i) => ({ volume: i % 2 ? 50 : 100, reps: 1, sets: 1, name: 'W', isoDate: '2026-11-0' + (i + 1), shortDate: 'Nov ' + (i + 1), count: 1 }));
      st.currentMetric = 'volume'; st.currentPeriod = 'day'; drawSumWLChart('wc_qa-client');
      const text = document.querySelector('#wc_qa-client_stats > div:last-child').textContent.replace(/\s+/g, ' ').trim();
      st.sumData = saved; st.currentMetric = 'reps'; st.currentPeriod = 'week'; drawSumWLChart('wc_qa-client'); return text; });
    assert.equal(trend, 'Trend ↑ 0% Last 4 workouts vs first 4 workouts');
    await page.locator('#wc_qa-client_viewtab_table').click();
    await page.locator('#wc_qa-client_body tbody tr').first().click();
    assert.equal(await page.locator('#wc_qa-client_exrow_0 .coach-exercise-card').count(), 3);
    await page.locator('#wc_qa-client_viewtab_chart').click();
    assert.equal(await page.locator('#wc_qa-client_body canvas, #wc_qa-client_body svg').first().isVisible(), true, 'chart remains after a table roundtrip');
    const overview = await page.locator('.coach-summary-stats').boundingBox();
    assert.ok(overview.x + overview.width <= page.viewportSize().width);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.querySelector('#client-modal .modal-body').scrollTop = 0; });
    assert.equal(await page.evaluate(() => __writes.length), 0);
  } },
  { id: 'coach-client-details-measurements-and-switch', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(async () => {
      allClients = [
        { uid: 'qa-client', firstName: 'QA', lastName: 'Client', heightCm: 175, weightKg: 80, currentWeightKg: 77, email: 'qa@example.test' },
        { uid: 'other-client', firstName: 'Other', lastName: 'Client' }
      ];
      await openClientModal('qa-client'); switchModalTab('profile');
    });
    await page.locator('#client-details-edit').click();
    await page.locator('#client-detail-heightCm').fill('180');
    await page.locator('#client-detail-weightKg').fill('81');
    await page.locator('#client-detail-currentWeightKg').fill('');
    await page.locator('#client-detail-firstName').fill('<img src=x onerror=alert(1)>');
    await page.locator('#client-details-save').click();
    await page.locator('#client-details-form').waitFor({ state: 'hidden' });
    const patch = await page.evaluate(() => __writes[0].data);
    assert.equal(patch.bmi, 25);
    assert.equal(patch.weightDisplay, '81 kg');
    assert.equal(patch.currentWeightKg, null);
    assert.equal(patch.currentWeightDate, null);
    assert.equal(patch.currentWeightDisplay, '');
    assert.equal(await page.locator('#m-info-grid img').count(), 0, 'profile names render as text');
    await page.locator('#client-details-edit').click();
    await page.locator('#client-detail-age').fill('32');
    await page.evaluate(() => switchModalTab('photos'));
    await page.evaluate(() => switchModalTab('profile'));
    assert.equal(await page.locator('#client-detail-age').inputValue(), '32', 'tab changes preserve the draft');
    await page.evaluate(() => { window.__switchClient = openClientModal('other-client'); });
    const dialog = page.getByRole('dialog', { name: 'Discard profile changes?' });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await page.evaluate(() => currentModalUid), 'qa-client');
    await page.evaluate(() => { window.__switchClient = openClientModal('other-client'); });
    await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.evaluate(() => window.__switchClient);
    assert.equal(await page.evaluate(() => currentModalUid), 'other-client');
    await page.evaluate(() => switchModalTab('profile'));
    await page.locator('#client-details-edit').click();
    assert.equal(await page.locator('#client-detail-firstName').inputValue(), 'Other');
    assert.equal(await page.locator('#client-detail-age').inputValue(), '');
    assert.equal(await page.evaluate(() => __writes.length), 1, 'discard never writes another client');
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  } },
  { id: 'coach-client-details-edit', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(async () => {
      allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client', email: 'qa@example.test', age: 30, heightCm: 175, weightKg: 80, weightDisplay: '80 kg', goal: 'legacy_goal', sex: 'Male', allergies: ['Peanuts'], emergencyContact: { name: 'Family', phone: '123', relationship: 'Sibling' }, assignedWorkoutPlan: { days: ['keep'] }, attendanceCount: 12 }];
      await openClientModal('qa-client'); switchModalTab('profile');
    });
    await page.locator('#client-details-edit').click();
    assert.equal(await page.locator('#client-detail-goal').inputValue(), 'legacy_goal');
    assert.equal(await page.locator('#client-detail-sex').inputValue(), 'Male');
    assert.equal(await page.locator('#client-details-form [name=email]').count(), 0);
    await page.locator('#client-detail-firstName').fill('  ');
    await page.locator('#client-details-save').click();
    assert.match(await page.locator('#client-details-error').textContent(), /first name/);
    assert.equal(await page.evaluate(() => __writes.length), 0);
    await page.locator('#client-detail-firstName').fill('Updated');
    await page.locator('#client-detail-age').fill('130');
    await page.locator('#client-details-save').click();
    assert.match(await page.locator('#client-details-error').textContent(), /Age/);
    await page.locator('#client-detail-age').fill('30');
    await page.locator('#client-detail-currentWeightKg').fill('76.5');
    await page.locator('#client-detail-allergies').fill('Peanuts, Shellfish');
    await page.locator('#client-detail-emergencyContact-phone').fill('456');
    await page.evaluate(() => { window.__mutate = async () => { throw new Error('offline'); }; });
    await page.locator('#client-details-save').click();
    await page.getByText('Could not save client details.', { exact: false }).waitFor();
    assert.equal(await page.locator('#client-detail-firstName').inputValue(), 'Updated');
    assert.equal(await page.evaluate(() => allClients[0].firstName), 'QA');
    await page.evaluate(() => { window.__mutate = () => new Promise(resolve => { window.__finishSave = resolve; }); });
    await page.locator('#client-details-save').click();
    assert.equal(await page.locator('#client-details-save').isDisabled(), true);
    await page.evaluate(async () => { await closeModal(); });
    assert.equal(await page.locator('#client-modal').evaluate(el => el.classList.contains('open')), true);
    await page.evaluate(() => window.__finishSave());
    await page.locator('#client-details-form').waitFor({ state: 'hidden' });
    const writes = await page.evaluate(() => __writes);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, '/members/qa-client');
    assert.deepEqual(Object.keys(writes[0].data).sort(), ['allergies', 'currentWeightDate', 'currentWeightDisplay', 'currentWeightKg', 'emergencyContact.phone', 'firstName'].sort());
    assert.equal(writes[0].data.currentWeightKg, 76.5);
    assert.deepEqual(writes[0].data.allergies, ['Peanuts', 'Shellfish']);
    assert.equal(await page.evaluate(() => allClients[0].emergencyContact.relationship), 'Sibling');
    assert.equal(await page.evaluate(() => allClients[0].attendanceCount), 12);
    assert.deepEqual(await page.evaluate(() => allClients[0].assignedWorkoutPlan), { days: ['keep'] });
    assert.equal(await page.locator('#m-name').textContent(), 'Updated Client');
    assert.equal(await page.locator('#mp-profile').evaluate(el => el.classList.contains('active')), true);
    await page.locator('#client-details-edit').click();
    await page.locator('#client-detail-lastName').fill('Discard me');
    await page.locator('#client-details-form button').filter({ hasText: 'Cancel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Discard profile changes?' });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await page.locator('#client-detail-lastName').inputValue(), 'Discard me');
    await page.locator('#client-details-form button').filter({ hasText: 'Cancel' }).click();
    await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click();
    assert.equal(await page.locator('#client-details-form').isVisible(), false);
    await page.locator('#client-details-edit').click();
    assert.equal(await page.locator('#client-detail-lastName').inputValue(), 'Client');
    await page.locator('#client-details-save').click();
    assert.equal(await page.evaluate(() => __writes.length), 1, 'unchanged profile does not write');
    await page.locator('#client-details-edit').click();
    const form = await page.locator('#client-details-form').boundingBox();
    assert.ok(form.width <= page.viewportSize().width, 'editor fits mobile and desktop');
  } },
  { id: 'coach-food-database-collapse', file: 'coach.html', run: async page => {
    await coach(page); await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(async () => {
      await loadFoodDbPanel();
      foodDbAll = Array.from({ length: 11 }, (_, i) => ({ food_name: 'QA oats ' + i, category: 'Grains', calories: 100, protein_g: 5, carbs_g: 20, fat_g: 2 }));
      foodDbCat = 'all'; foodDbQuery = ''; filterFoodDb(); setFdCollapsed(false);
    });
    await page.locator('#food-db-search-input').fill('QA oats');
    await page.waitForFunction(() => foodDbQuery === 'qa oats');
    await page.locator('#fd-collapse-btn').click();
    const panel = await page.locator('.food-db-panel').boundingBox();
    const header = await page.locator('.food-db-header').boundingBox();
    assert.ok(panel.height <= header.height + 3, 'collapsed database must shrink to the header');
    assert.equal(await page.locator('#food-db-status').isVisible(), false, 'collapsed count is hidden');
    assert.equal(await page.locator('#food-db-search-input').isVisible(), false, 'collapsed search leaves the keyboard path');
    await page.evaluate(() => renderFoodDbList());
    assert.equal(await page.locator('#food-db-list').isVisible(), false, 're-render respects collapse');
    await page.locator('#fd-collapse-btn').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#food-db-search-input').inputValue(), 'QA oats');
    assert.equal(await page.locator('.food-db-item').count(), 11);
    await page.evaluate(() => { setFdCollapsed(true); setFoodDbTarget(1); });
    assert.equal(await page.locator('#fd-collapse-btn').getAttribute('aria-expanded'), 'true', 'Add from Food DB opens the database');
  } },
  { id: 'coach-tdee-first-open-and-review', file: 'coach.html', run: async page => {
    await coach(page);
    await page.locator('.tdee-head').click();
    assert.equal(await page.locator('#tdee-body').isVisible(), true, 'calculator opens on the first click');
    await page.locator('#tdee-age').fill('35'); await page.locator('#tdee-height').fill('175');
    await page.locator('#tdee-weight').fill('80'); await page.locator('#tdee-sex').selectOption('male');
    await page.locator('#tdee-activity').selectOption('1.55');
    assert.equal(await page.locator('#tdee-result').textContent(), '2,672');
    await page.locator('#tdee-age').fill('-1');
    assert.equal(await page.locator('#tdee-use-btn').isDisabled(), true, 'invalid age cannot produce an assignable target');
    await page.locator('#tdee-age').fill('35');
    await page.locator('#tdee-use-btn').click();
    assert.equal(await page.locator('#tdee-review').isVisible(), true);
    await page.locator('#tdee-review button').filter({ hasText: 'Apply to Nutrition Target' }).click();
    assert.equal(await page.locator('#mt-calories').inputValue(), '2672');
    assert.equal(await page.locator('#tdee-review').isVisible(), false);
    await page.locator('.tdee-head').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#tdee-body').isVisible(), false, 'keyboard collapse matches the visual state');
  } },
  { id: 'coach-panel-controls-roundtrip', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      _macroPlanMap = { qa: { planName: 'Cancel check', protein: 100, carbs: 100, fats: 50 } }; editMacroPlan('qa');
    });
    await page.locator('#mt-cancel-edit-btn').click();
    assert.equal(await page.evaluate(() => _editingMacroPlanId), null);
    assert.equal(await page.locator('#mt-cancel-edit-btn').isVisible(), false);
    assert.equal(await page.locator('#mt-calories').inputValue(), '0');
    assert.equal(await page.evaluate(() => window.__writes.length), 0, 'cancel does not save');
    await page.evaluate(() => { showPage('workouts'); wkShowBuilder(); populateClientSelect(); toggleAxpPanel(true); });
    await page.locator('#add-exercise-panel .axp-close').click();
    assert.equal(await page.locator('#add-exercise-panel').isVisible(), false);
    assert.equal(await page.locator('#axp-reopen').isVisible(), true);
    await page.locator('#axp-reopen').click();
    assert.equal(await page.locator('#add-exercise-panel').isVisible(), true);
    assert.equal(await page.locator('#axp-reopen').isVisible(), false);
    await page.locator('#ccs-trigger').click();
    assert.equal(await page.locator('#ccs-dropdown').isVisible(), true);
    await page.locator('#ccs-search').fill('QA');
    await page.locator('#ccs-trigger').click();
    assert.equal(await page.locator('#ccs-dropdown').isVisible(), false);
    await page.locator('#ccs-trigger').click();
    assert.equal(await page.locator('#ccs-search').inputValue(), '');
    await page.locator('#ccs-trigger').click();

  } },
  { id: 'client-weekly-plan-disclosure', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => {
      WORKOUTS = { Monday: { name: 'QA Monday', exercises: [{ name: 'Squat', target: '1×8' }] } };
      openAssignedPlanModal();
    });
    const day = page.locator('[onclick="toggleAssignedPlanDay(1)"]');
    await day.click(); assert.equal(await page.locator('#assigned-plan-day-body-1').isVisible(), true);
    await day.click(); assert.equal(await page.locator('#assigned-plan-day-body-1').isVisible(), false);
    await day.focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#assigned-plan-day-body-1').isVisible(), true, 'weekly day opens by keyboard');
    await page.locator('#assigned-plan-day-body-1 button').click();
    await page.waitForFunction(() => todayWorkout?.name === 'QA Monday');
    assert.equal(await page.locator('.log-ex-card').count(), 1);
  } },
  { id: 'coach-tdee-client-switch', file: 'coach.html', run: async page => {
    await coach(page);
    const result = await page.evaluate(() => {
      allClients = [{ uid: 'a', firstName: 'A', age: 40, heightCm: 180, weightKg: 90, currentWeightKg: 80, sex: 'male' },
        { uid: 'b', firstName: 'B', age: 22, heightCm: 160, weightKg: 55, sex: 'female' }];
      const select = document.getElementById('nutr-assign-client');
      select.innerHTML = '<option value="a">A</option><option value="b">B</option>';
      select.value = 'a'; openTdeeCalculator(); const a = tdeeGetValues();
      select.value = 'b'; openTdeeCalculator(); return { a, b: tdeeGetValues() };
    });
    assert.equal(result.a.weight, 80);
    assert.equal(result.b.weight, 55, 'new client never uses the previous client weight');
    assert.equal(result.b.age, 22); assert.equal(result.b.height, 160); assert.equal(result.b.sex, 'female');
    assert.equal(await page.locator('#tdee-f-weight').isVisible(), false, 'known profile weight is read-only');
    assert.equal(await page.locator('#tdee-body').isVisible(), true, 'selecting a client opens the calculator');
  } },

  { id: 'coach-comparison-older-dates', file: 'coach.html', run: async page => {
    await page.evaluate(async () => {
      document.getElementById('auth-screen').style.display = 'none'; document.getElementById('boot-loading').style.display = 'none';
      document.getElementById('app').classList.add('visible'); document.body.classList.add('app-ready');
      currentModalUid = 'qa-photos'; document.getElementById('client-modal').classList.add('open');
      const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="#dce2e9"/></svg>');
      const docs = Array.from({ length: 24 }, (_, i) => {
        const date = new Date(Date.UTC(2026, 10, 9 - Math.floor(i / 4) * 7, 4));
        return { id: 'photo-' + i, data: () => ({ uploadedAt: { toDate: () => date }, angle: ['front','back','left','right'][i % 4], weight: 73 + Math.floor(i / 4), url: svg }) };
      });
      let reads = 0; window.__get = async () => ({ empty: false, docs: reads++ < 2 ? docs.slice(0,20) : docs.slice(20) });
      await loadClientPhotos(currentModalUid, true); setCoachPhotoView('compare');
    });
    await page.waitForFunction(() => document.querySelectorAll('#coach-ba-before-select option').length === 6);
    await page.locator('#coach-ba-before-select').selectOption('5');
    assert.equal(await page.locator('#coach-ba-before-select').inputValue(), '5');
    await page.evaluate(() => setCoachPhotoView('grid'));
    await page.evaluate(() => setCoachPhotoView('compare'));
    assert.equal(await page.locator('#coach-ba-before-select option').count(), 6);
  } },
  { id: 'coach-comparison-dates-before-images', file: 'coach.html', run: async page => {
    // 6 weekly check-ins x 4 angles; the date list comes from one field-masked REST query.
    const dateOf = i => new Date(Date.UTC(2026, 10, 9 - Math.floor(i / 4) * 7, 4));
    const rows = Array.from({ length: 24 }, (_, i) => ({ document: {
      name: 'projects/p/databases/(default)/documents/members/qa-photos/progressPhotos/photo-' + i,
      fields: { uploadedAt: { timestampValue: dateOf(i).toISOString() }, angle: { stringValue: ['front','back','left','right'][i % 4] }, weight: { integerValue: String(73 + Math.floor(i / 4)) } } } }));
    await page.route('**/documents/members/qa-photos:runQuery', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(rows) }));
    const oldSvg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="#9aa"/></svg>');
    await page.evaluate(async ([rows, oldSvg]) => {
      document.getElementById('auth-screen').style.display = 'none'; document.getElementById('boot-loading').style.display = 'none';
      document.getElementById('app').classList.add('visible'); document.body.classList.add('app-ready');
      currentModalUid = 'qa-photos'; document.getElementById('client-modal').classList.add('open');
      auth.currentUser = { getIdToken: async () => 'test-token' };
      const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="#dce2e9"/></svg>');
      const full = i => { const date = new Date(rows[i].document.fields.uploadedAt.timestampValue);
        return { uploadedAt: { toDate: () => date }, angle: rows[i].document.fields.angle.stringValue, weight: 73 + Math.floor(i / 4), url: i >= 20 ? oldSvg : svg }; };
      window.__reads = [];
      window.__get = async path => { window.__reads.push(path);
        const m = path.match(/photo-(\d+)$/);
        return m ? { exists: true, data: () => full(+m[1]) } : { empty: false, docs: Array.from({ length: 20 }, (_, i) => ({ id: 'photo-' + i, data: () => full(i) })) }; };
      await loadClientPhotos(currentModalUid, true); setCoachPhotoView('compare'); await coachEnsureAllBaSessions();
    }, [rows, oldSvg]);
    assert.equal(await page.locator('#coach-ba-before-select option').count(), 6, 'every check-in date is listed');
    await page.locator('#coach-ba-before-select').selectOption('5');
    await page.waitForFunction(src => document.getElementById('coach-ba-img-before').src === src, oldSvg);
    const reads = await page.evaluate(() => window.__reads);
    assert.equal(reads.filter(p => p.endsWith('/progressPhotos')).length, 1, 'no paging through photo docs for the dates');
    assert.deepEqual(reads.filter(p => /photo-\d+$/.test(p)), ['/members/qa-photos/progressPhotos/photo-20'], 'only the picked photo is fetched');
    assert.equal(await page.locator('#coach-ba-img-before').evaluate(img => getComputedStyle(img).objectFit), 'contain', 'whole photo is shown');
  } },
  { id: 'client-exercise-variant-history', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(async () => {
      const names = ['Dumbbell Flat Bench Press', 'Dumbbell Incline Bench Press', 'Dumbbell Decline Bench Press'];
      window.__get = async path => ({ empty: false, docs: path.endsWith('workoutLogs') ? names.slice(0,2).map((name, i) => ({
        data: () => ({ completedAt: { seconds: 30 - i }, exercises: [{ name, sets: [{ weight: i ? 50 : 80, reps: 8 }] }] })
      })) : [], exists: false, forEach() {} });
      todayWorkout = { name: 'Variant history check', exercises: names.map(name => ({ name, sets: 1, reps: 8 })) };
      setTab('log');
      await buildWorkoutLogger(todayWorkout);
    });
    await page.waitForFunction(() => document.querySelector('#sets-1 .log-set-row')?.children[1]?.textContent.includes('50 kg'));
    const previous = async i => page.locator('#sets-' + i + ' .log-set-row').first().evaluate(row => row.children[1].textContent);
    assert.match(await previous(0), /80 kg/);
    assert.match(await previous(1), /50 kg/);
    assert.equal((await previous(2)).trim(), '—');
    for (let i = 0; i < 3; i++) {
      await openExercise(page, i);
      await page.locator('#sets-' + i + ' .weight-input').first().fill(String(30 + i));
      await page.locator('#sets-' + i + ' .reps-input').first().fill('8');
    }
    await page.evaluate(async () => { showConfirmDialog = async () => true; await completeWorkout(); });
    const logged = await page.evaluate(() => window.__writes.find(write => /\/workoutLogs\//.test(write.path))?.data.exercises);
    assert.equal(logged.length, 3);
    assert.equal(new Set(logged.map(ex => ex.exerciseId)).size, 3, 'new flat, incline and decline logs save distinct IDs');

  } },
  { id: 'client-exercise-id-compatibility', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => {
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      _wdrCurrentData = { _id: 'legacy-log', workoutName: 'Old workout', dayName: 'Monday', weightUnit: 'kg',
        exercises: [{ name: 'Flat Bench Press', note: 'Original note', sets: [{ weight: 60, reps: 8, done: true }] }] };
      editWorkoutFromHistory();
    });
    await page.waitForFunction(() => document.querySelector('#sets-0 .weight-input')?.value === '60');
    assert.equal(await page.locator('#sets-0 .reps-input').first().inputValue(), '8');
    assert.equal(await page.locator('#note-0').inputValue(), 'Original note');
    const id = await page.locator('.log-ex-card').first().getAttribute('data-exercise-id');
    assert.ok(id.startsWith('ex-v1:'));
    await page.evaluate(() => saveLoggerState());
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(_loggerStorageKey())).exercises[0].exerciseId), id);
    await page.locator('#sets-0 .weight-input').first().fill('65');
    await page.evaluate(async () => { await completeWorkout(); });
    const writes = await page.evaluate(() => window.__writes.filter(write => write.path.endsWith('/workoutLogs/legacy-log')));
    assert.equal(writes.length, 1, 'editing updates the original log without duplicating it');
    const saved = writes[0].data;
    assert.equal(saved.exercises[0].exerciseId, id);
    assert.equal(saved.exercises[0].sets[0].weight, 65);
    assert.equal(saved.exercises[0].sets[0].reps, 8);
    assert.equal(saved.exercises[0].note, 'Original note');
    assert.ok(!('completedAt' in saved), 'original completion date is preserved');
    assert.ok(!await page.evaluate(() => window.__writes.some(write => write.deleted)));
  } },
  { id: 'coach-workout-exercise-ids', file: 'coach.html', run: async page => {
    await page.evaluate(async () => {
      coachUid = 'qa-coach';
      const select = document.getElementById('assign-client-select');
      select.innerHTML = '<option value="qa-client">QA Client</option>'; select.value = 'qa-client';
      workoutPlan = { Monday: { name: 'Bench', exercises: [
        { name: 'Flat Bench Press', target: '3×8' }, { name: 'Incline Bench Press', target: '3×8', exerciseId: 'existing-incline' }
      ] } };
      await _autoSavePlanToFirebaseImpl('', true);
    });
    const plan = await page.evaluate(() => window.__writes.find(write => write.data?.assignedWorkoutPlan?.Monday)?.data.assignedWorkoutPlan.Monday);
    assert.ok(plan.exercises[0].exerciseId.startsWith('ex-v1:'));
    assert.equal(plan.exercises[1].exerciseId, 'existing-incline');
    assert.notEqual(plan.exercises[0].exerciseId, plan.exercises[1].exerciseId);
  } },
  { id: 'client-workout-save-atomic', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(async () => {
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      todayWorkout = { name: 'Atomic session', dayName: 'Custom', exercises: [{ name: 'Squat', target: '1×8' }] };
      setTab('log'); await buildWorkoutLogger(todayWorkout);
    });
    await page.locator('.weight-input').fill('60'); await page.locator('.reps-input').fill('8');
    await page.locator('.set-done-btn').click();
    await page.evaluate(async () => {
      window.__writes = []; showConfirmDialog = async () => true;
      window.__mutate = async (op, path) => { if (path === '/members/qa-client') throw Error('fixture member update failure'); };
      await completeWorkout();
    });
    assert.equal(await page.evaluate(() => window.__writes.filter(write => /\/workoutLogs(?:\/|$)/.test(write.path)).length), 0, 'member failure cannot leave a partially saved log');
    assert.equal(await page.locator('.weight-input').inputValue(), '60', 'failed save retains entered sets');
    assert.equal(await page.locator('#complete-btn').isEnabled(), true);
    await page.evaluate(async () => { window.__mutate = null; await completeWorkout(); });
    assert.equal(await page.evaluate(() => window.__writes.filter(write => /\/workoutLogs(?:\/|$)/.test(write.path)).length), 1, 'retry creates one log');
    assert.equal(await page.evaluate(() => window.__writes.filter(write => write.path === '/members/qa-client').length), 1, 'attendance updates with the log');
  } },
  { id: 'client-workout-demo-button', file: 'index.html', run: async page => {
    await page.evaluate(async () => {
      currentUid = 'qa-client'; firebase.auth().currentUser = { uid: currentUid };
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      const name = 'Coach\'s "Bench" Press <incline>';
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'Demo check', exercises: [{ name, target: '1×8' }] } } });
      showScreen('screen-home'); setTab('home');
      openWorkoutVidModal = name => { window.__demoOpened = name; };
    });
    await page.locator('.exrow-vid-btn').first().click();
    assert.equal(await page.evaluate(() => window.__demoOpened), 'Coach\'s "Bench" Press <incline>');
    assert.equal(await page.locator('.ex-name incline').count(), 0, 'exercise name is text');
  } },
  { id: 'client-duplicate-workout-refresh', file: 'index.html', run: async page => {
    async function home() {
      await page.evaluate(async () => {
        currentUid = 'qa-client'; firebase.auth().currentUser = { uid: currentUid };
        window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
        const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
        await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'Duplicate check', exercises: [{ name: 'Squat', target: '1×8' }] } } });
        setTab('log');
      });
    }
    await home();
    await page.locator('#sets-0 .weight-input').fill('60');
    await page.locator('#sets-0 .reps-input').fill('8');
    await page.locator('.ex-dup-btn').click();
    await openExercise(page, 1);
    await page.locator('#sets-1 .weight-input').fill('30');
    await page.evaluate(() => saveLoggerState());
    await page.reload({ waitUntil: 'networkidle' }); await home();
    assert.equal(await page.locator('.log-ex-card').count(), 2, 'duplicate exercise survives refresh');
    assert.equal(await page.locator('#sets-0 .weight-input').inputValue(), '60');
    assert.equal(await page.locator('#sets-1 .weight-input').inputValue(), '30', 'duplicate keeps its own sets');
    await page.evaluate(() => moveExercise(1, -1));
    await page.reload({ waitUntil: 'networkidle' }); await home();
    assert.equal(await page.locator('#sets-0 .weight-input').inputValue(), '30', 'exercise order survives refresh');
    assert.equal(await page.locator('#sets-1 .weight-input').inputValue(), '60');
  } },
  { id: 'coach-client-name-is-text', file: 'coach.html', run: async page => {
    await page.evaluate(async () => {
      coachUid = 'qa-coach';
      const firstName = '<img src="x" data-audit-name="injected">';
      allClients = [{ uid: 'qa-client', firstName, lastName: 'QA', email: 'qa@example.test' }];
      populateClientSelect(); document.getElementById('assign-client-select').value = 'qa-client';
      workoutPlan = { Monday: { name: 'Safe plan', exercises: [{ name: 'Squat', target: '3×8' }] } };
      await _autoSavePlanToFirebaseImpl('', true);
    });
    assert.equal(await page.locator('#assigned-plan-banner-text img, #ccs-options-list [data-audit-name="injected"]').count(), 0, 'names must never become HTML');
    assert.match(await page.locator('#assigned-plan-banner-text').textContent(), /<img/);
  } },
  { id: 'client-workout-account-isolation', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(async () => {
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      todayWorkout = { name: 'Shared exercise', dayName: 'Custom', exercises: [{ name: 'Squat', target: '1×8' }] };
      setTab('log'); await buildWorkoutLogger(todayWorkout);
    });
    await page.locator('.weight-input').first().fill('60');
    await page.locator('.reps-input').first().fill('8');
    await page.locator('#note-0').fill('Account A note');
    const aKey = await page.evaluate(() => { saveLoggerState(); return _loggerStorageKey(); });
    const bKey = await page.evaluate(async () => {
      currentUid = 'account-b'; firebase.auth().currentUser = { uid: currentUid };
      await buildWorkoutLogger(todayWorkout); return _loggerStorageKey();
    });
    assert.notEqual(aKey, bKey, 'accounts must not share the same draft key');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '');
    await page.locator('.weight-input').first().fill('30');
    await page.locator('#note-0').fill('Account B note');
    await page.evaluate(async () => {
      saveLoggerState(); currentUid = 'qa-client'; firebase.auth().currentUser = { uid: currentUid };
      await buildWorkoutLogger(todayWorkout);
    });
    assert.equal(await page.locator('.weight-input').first().inputValue(), '60');
    assert.equal(await page.locator('#note-0').inputValue(), 'Account A note');
    const otherFlag = await page.evaluate(() => {
      markWorkoutCompletedToday(); currentUid = 'account-b'; firebase.auth().currentUser = { uid: currentUid };
      return getTodayCompletionFlag('Custom');
    });
    assert.equal(otherFlag, null, 'completion flags stay private to the account');
  } },
  { id: 'coach-atomic-workout-save', file: 'coach.html', run: async page => {
    await page.evaluate(async () => {
      coachUid = 'qa-coach';
      document.getElementById('assign-client-select').innerHTML = '<option value="qa-client">QA</option>';
      workoutPlan = { Monday: { name: 'New plan', exercises: [{ name: 'Squat', target: '3×8' }] } };
      window.__writes = [];
      await _autoSavePlanToFirebaseImpl('', true);
    });
    const writes = await page.evaluate(() => window.__writes.filter(write => write.path === '/members/qa-client'));
    assert.equal(writes.length, 1, 'saving must never clear the plan in a separate write');
    assert.equal(writes[0].data.assignedWorkoutPlan.Monday.name, 'New plan');
    await page.evaluate(async () => {
      window.__mutate = async () => { throw Error('fixture offline'); };
      workoutPlan.Monday.name = 'Unsynced change';
      await _autoSavePlanToFirebaseImpl('', true);
    });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(_PENDING_SAVE_KEY)).plan.Monday.name), 'Unsynced change', 'failed writes retain recovery data');
    await page.evaluate(async () => {
      window.__mutate = null; window.__writes = [];
      window.__get = async path => { if (path.startsWith('/chats/')) throw Error('fixture notification failure'); return { empty: true, docs: [], exists: false }; };
      await assignWorkoutToClient();
    });
    assert.match(await page.locator('#toast').textContent(), /Plan saved/, 'notification failure must not report the plan as unsaved');
    assert.equal(await page.evaluate(() => window.__writes.filter(write => write.path === '/members/qa-client').length), 1, 'explicit assignment is atomic');
    await page.evaluate(() => { window.__writes = []; _persistPendingSave('qa-client', workoutPlan); _recoverPendingSave(); });
    await page.waitForFunction(() => localStorage.getItem(_PENDING_SAVE_KEY) === null);
    assert.equal(await page.evaluate(() => window.__writes.filter(write => write.path === '/members/qa-client').length), 1, 'recovery is atomic');
    await page.evaluate(async () => {
      window.__writes = []; _persistPendingSave('qa-client', workoutPlan);
      showConfirmDialog = async () => true; await clearClientWorkoutPlan();
    });
    const cleared = await page.evaluate(() => window.__writes.filter(write => write.path === '/members/qa-client'));
    assert.equal(cleared.length, 1, 'clear-plan is atomic');
    assert.deepEqual(cleared[0].data.assignedWorkoutPlan, {});
    assert.equal(await page.evaluate(() => localStorage.getItem(_PENDING_SAVE_KEY)), null, 'clearing cannot recover the old plan later');

  } },
  { id: 'client-workout-focus-steppers', file: 'index.html', run: async page => {
    await page.evaluate(async () => {
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'QA', exercises: [{ name: 'Squat', target: '2×5' }, { name: 'Lunge', target: '2×10' }] } } });
      setTab('log');
    });
    const collapsed = () => page.locator('.log-ex-card').evaluateAll(cards => cards.map(c => c.classList.contains('is-collapsed')));
    assert.deepEqual(await collapsed(), [false, true], 'only the first exercise is open');
    const step = (row, field, dir) => row.locator(`.set-field-${field} .set-step`).nth(dir > 0 ? 1 : 0).click();
    const row1 = page.locator('#sets-0 .log-set-row').nth(0), row2 = page.locator('#sets-0 .log-set-row').nth(1);
    await step(row1, 'r', 1);
    assert.equal(await row1.locator('.reps-input').inputValue(), '6', '+ on empty reps counts up from the faded target');
    await step(row1, 'w', 1); await step(row1, 'w', 1); await step(row1, 'w', -1);
    assert.equal(await row1.locator('.weight-input').inputValue(), '2.5', 'weight steps by 2.5 kg');
    await row1.locator('.set-done-btn').click();
    await step(row2, 'w', 1); await step(row2, 'r', 1);
    assert.equal(await row2.locator('.weight-input').inputValue(), '2.5', 'next set starts from the set above');
    await row2.locator('.set-done-btn').click();
    await page.waitForFunction(() => !document.querySelectorAll('.log-ex-card')[1].classList.contains('is-collapsed'));
    assert.deepEqual(await collapsed(), [true, false], 'finishing an exercise opens the next one');
    assert.equal(await page.locator('.log-ex-card').first().locator('.log-ex-progress-text').textContent(), '2 of 2 sets');
    assert.equal(await page.locator('.log-ex-card').first().locator('.log-ex-dots i.on').count(), 2);
    await page.locator('.log-ex-card').first().locator('.log-ex-toggle').click();
    assert.deepEqual(await collapsed(), [false, true], 'tapping a folded exercise opens it');
  } },
  { id: 'client-last-time-hints', file: 'index.html', run: async page => {
    await page.evaluate(async () => {
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      window.__get = async p => p.endsWith('/workoutLogs')
        ? { empty: false, docs: [{ metadata: {}, data: () => ({ completedAt: { seconds: 1900000000 }, exercises: [{ name: 'Goblet Squat', sets: [{ weight: 20, reps: 9, done: true }, { weight: 22.5, reps: 7, done: true }] }] }) }] }
        : { empty: true, docs: [], exists: false, forEach() {} };
      const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'QA', exercises: [{ name: 'Goblet Squat', target: '3×8' }] } } });
      setTab('log');
    });
    await page.waitForFunction(() => document.querySelector('#sets-0 .weight-input')?.placeholder === '20');
    const rows = page.locator('#sets-0 .log-set-row');
    assert.equal(await rows.nth(0).locator('.reps-input').getAttribute('placeholder'), '9', 'reps hint is last time, not the target');
    assert.equal(await rows.nth(1).locator('.weight-input').getAttribute('placeholder'), '22.5');
    await rows.nth(1).locator('.set-field-w .set-step').nth(1).click();
    assert.equal(await rows.nth(1).locator('.weight-input').inputValue(), '25', '+ counts from last time');
    await rows.nth(0).locator('.set-done-btn').click();
    assert.deepEqual([await rows.nth(0).locator('.weight-input').inputValue(), await rows.nth(0).locator('.reps-input').inputValue(), await rows.nth(0).getAttribute('data-done')], ['20', '9', '1'], '✓ on an empty set logs last time');
  } },
  { id: 'client-coach-note-live', file: 'index.html', run: async page => {
    // Capture the client's plan listener so the test can play the coach's edits into it.
    await page.evaluate(async () => {
      const proto = Object.getPrototypeOf(firebase.firestore());
      proto.onSnapshot = function (cb) { if (this.path === '/members/qa-client') window.__planSnap = cb; return () => {}; };
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      window.__day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      window.__plan = (note, extra = []) => ({ firstName: 'QA', assignedWorkoutPlan: { [__day]: { name: 'QA', exercises: [{ name: 'Squat', target: '3×10', note }, ...extra] } } });
      window.__push = data => __planSnap({ exists: true, metadata: { hasPendingWrites: false }, data: () => data });
      await loadHomeScreen(__plan('Old cue')); setTab('log');
    });
    const coachNote = page.locator('.log-ex-card .log-ex-coach-note').first();
    assert.match(await coachNote.textContent(), /Old cue/);
    // Logger open but nothing logged: the coach's change lands straight away and the client stays on the tab.
    await page.evaluate(() => __push(__plan('New cue')));
    await page.waitForFunction(() => /New cue/.test(document.querySelector('.log-ex-coach-note')?.textContent || ''));
    assert.equal(await page.evaluate(() => window._currentClientTab), 'log', 'live update keeps the client on the workout tab');
    // Mid-workout: sets are kept and the exercise list waits, but the new note still shows.
    await page.locator('.weight-input').first().fill('60');
    await page.evaluate(() => __push(__plan('Mid cue', [{ name: 'Lunge', target: '2×12' }])));
    assert.match(await coachNote.textContent(), /Mid cue/);
    assert.equal(await page.locator('.weight-input').first().inputValue(), '60', 'logged sets survive a coach edit');
    assert.equal(await page.locator('.log-ex-card').count(), 1, 'exercise changes wait until the session ends');
    assert.ok(await page.evaluate(() => !!window._pendingPlanUpdate));
  } },
  { id: 'client-last-note-carries', file: 'index.html', run: async page => {
    const start = async logs => page.evaluate(async logs => {
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      window.__get = async p => p.endsWith('/workoutLogs')
        ? { empty: false, docs: logs.map(l => ({ metadata: {}, data: () => ({ completedAt: { seconds: l.at }, exercises: [{ name: 'Squat', note: l.note, sets: [{ weight: 50, reps: 8, done: true }] }] }) })) }
        : { empty: true, docs: [], exists: false, forEach() {} };
      window._prevNoteMap = null;
      const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'QA', exercises: [{ name: 'Squat', target: '3×10' }] } } });
      setTab('log');
    }, logs);
    await start([{ at: 1900000000, note: 'Seat at hole 4' }]);
    await page.waitForFunction(() => document.getElementById('note-0')?.value === 'Seat at hole 4');
    // The newest session wins: a note the client cleared last time stays cleared.
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await start([{ at: 1900000500, note: '' }, { at: 1900000000, note: 'Seat at hole 4' }]);
    await page.waitForFunction(() => !!window._prevNoteMap);
    assert.equal(await page.locator('#note-0').inputValue(), '');
  } },
  { id: 'client-workout-refresh', file: 'index.html', run: async page => {
    async function home() {
      await page.evaluate(async () => {
        firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
        window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
        const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][phNow().getDay()];
        await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: { [day]: { name: 'QA assigned workout', exercises: [{ name: 'Squat', target: '3×10' }] } } });
        setTab('log');
      });
    }
    await home();
    await page.locator('.weight-input').first().fill('60');
    await page.locator('.reps-input').first().fill('10');
    await page.locator('.set-done-btn').first().click();
    await page.locator('#note-0').fill('Keep this note');
    await page.reload({ waitUntil: 'networkidle' });
    await home();
    assert.equal(await page.locator('.weight-input').first().inputValue(), '60', 'assigned weight survives refresh');
    assert.equal(await page.locator('#note-0').inputValue(), 'Keep this note');
    await page.evaluate(() => {
      openCustomWorkoutBuilder();
      _cwktExercises.push({ name: 'QA Added Row', sets: 2, reps: 8 });
      _renderCwktList(); _updateCwktStartBtn();
    });
    await page.locator('#custom-wkt-start-btn').click();
    await page.waitForFunction(() => document.querySelectorAll('.log-ex-card').length === 2);
    await page.evaluate(() => setExerciseUnit(1, 'lbs'));
    await openExercise(page, 1);
    await page.locator('#sets-1 .weight-input').first().fill('45');
    await page.locator('#sets-1 .reps-input').first().fill('8');
    await page.reload({ waitUntil: 'networkidle' });
    await home();
    assert.equal(await page.locator('.log-ex-card').count(), 2, 'personal changes to assigned workout survive refresh');
    assert.equal(await page.locator('#sets-0 .weight-input').first().inputValue(), '60');
    assert.equal(await page.locator('#sets-1 .weight-input').first().inputValue(), '45');
    assert.equal(await page.locator('#sets-1 .reps-input').first().inputValue(), '8');
    assert.equal(await page.locator('.log-ex-card').nth(1).getAttribute('data-weight-unit'), 'lbs');
    assert.equal(await page.locator('#sets-0 .log-set-row').first().getAttribute('data-done'), '1');
    assert.equal(await page.locator('#note-0').inputValue(), 'Keep this note');
    // A fresh profile arriving after the cached profile must not reset the draft.
    await home();
    assert.equal(await page.locator('#sets-1 .weight-input').first().inputValue(), '45');
    await page.evaluate(async () => {
      const data = JSON.parse(JSON.stringify(window._lastHomeData));
      const day = Object.keys(data.assignedWorkoutPlan)[0];
      data.assignedWorkoutPlan[day].exercises = [{ name: 'Lunge', target: '2×12' }];
      await loadHomeScreen(data); setTab('log');
    });
    assert.equal(await page.locator('.log-ex-name').first().textContent(), 'Lunge', 'new coach plan still takes effect');
  } },
  { id: 'client-edit-before-search', file: 'index.html', run: async page => {
    await client(page); await loggedMeal(page, true);
    assert.equal(await page.locator('#em-cal').textContent(), '100');
  } },
  { id: 'client-edit-scaled-macros', file: 'index.html', run: async page => {
    await client(page); await loggedMeal(page);
    await page.locator('#nutr-edit-serving-input').fill('1'); // 1 x 100g
    assert.equal(await page.locator('#em-cal').textContent(), '200', 'doubling a 50g meal must double its stored calories');
    await page.locator('#nutr-edit-save-btn').click();
    await page.waitForFunction(() => window.__writes.some(w => w.path.endsWith('/qa-log')));
    const write = await page.evaluate(() => window.__writes.find(w => w.path.endsWith('/qa-log')).data);
    assert.equal(write.calories, 200); assert.equal(write.protein_g, 20);
  } },
  { id: 'client-edit-invalid-quantity', file: 'index.html', run: async page => {
    await client(page); await loggedMeal(page);
    await page.locator('#nutr-edit-serving-input').fill('-1');
    await page.locator('#nutr-edit-save-btn').click();
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.__writes.filter(w => w.path.endsWith('/qa-log')).length), 0, 'negative quantities must not be saved');
    assert.equal(await page.locator('#nutr-edit-modal').count(), 1);
  } },
  { id: 'client-edit-failure-retry', file: 'index.html', run: async page => {
    await client(page); await loggedMeal(page);
    await page.evaluate(() => { __mutate = async () => { throw Error('QA simulated save failure'); }; });
    await page.locator('#nutr-edit-save-btn').click();
    await page.waitForFunction(() => document.getElementById('toast').textContent.includes('QA simulated save failure'));
    assert.equal(await page.locator('#nutr-edit-save-btn').isEnabled(), true);
    assert.equal(await page.locator('#nutr-edit-serving-input').inputValue(), '0.5');
    await page.evaluate(() => { __mutate = null; });
    await page.locator('#nutr-edit-save-btn').click();
    await page.locator('#nutr-edit-modal').waitFor({ state: 'hidden' });
  } },
  { id: 'client-custom-food-without-catalog', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => { NUTR_FOODS = null; openAddCustomFoodModal(); });
    await page.locator('#cf-name').fill('QA custom meal');
    await page.locator('#cf-serving-g').fill('100');
    await page.locator('#cf-calories').fill('200');
    await page.locator('#cf-save-btn').click();
    await page.waitForTimeout(150);
    assert.doesNotMatch(await page.locator('#toast').textContent(), /Error:|null/);
    assert.equal(await page.evaluate(() => (NUTR_FOODS || []).some(f => f.food_name === 'QA custom meal')), true);
  } },
  { id: 'coach-close-during-assignment', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      foodDbSelected = { food_name: 'QA assigned oats', serving_size_g: 100, calories: 200, protein_g: 20 };
      showFoodDetail(foodDbSelected);
      __mutate = () => new Promise(resolve => { window.__finishAssignment = resolve; });
    });
    await page.locator('#fd-add-btn').click();
    await page.waitForFunction(() => !!window.__finishAssignment);
    await page.locator('#food-detail-panel').getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => window.__finishAssignment());
    await page.waitForFunction(() => document.getElementById('fd-add-btn').disabled === false);
    assert.equal(await page.evaluate(() => window.__writes.filter(w => w.data?.food_name === 'QA assigned oats').length), 1);
    assert.doesNotMatch(await page.locator('#toast').textContent(), /Error:|null/, 'closing a panel must not make a successful assignment report failure');
  } },
  { id: 'coach-client-text-is-not-code', file: 'coach.html', run: async page => {
    // Clients (and anyone who signs up) choose these fields; the coach page must show them as text.
    const ran = await page.evaluate(async () => {
      const ran = [];
      window.__ran = k => ran.push(k);
      const bad = k => '<img src=x alt=' + k + ' onerror=__ran(this.alt)>';
      // Same code as HTML number codes: survives the goal/plan word capitalising.
      const coded = k => '<img src=x onerror=' + [...`__ran('${k}')`].map(c => '&#' + c.charCodeAt(0) + ';').join('') + '>';
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {}, size: 0 });
      const c = { uid: 'qa-client', firstName: bad('name'), lastName: 'X', email: bad('email'), plan: coded('plan'), goal: coded('goal') };
      allClients = [c]; showPage('nutrition'); openNutritionTools(); nutrSearchClient('');
      document.body.insertAdjacentHTML('beforeend', _clientCardHTML(c, false, null, null));
      pendingClients = [{ ...c, approvalStatus: 'pending' }]; renderPendingGrid();
      archivedClients = [{ ...c, status: 'archived' }]; renderArchivedGrid();
      const sel = document.getElementById('nutr-assign-client'); sel.innerHTML = '<option value="qa-client">QA</option>'; sel.value = 'qa-client';
      const docs = [{ id: 'm1', data: () => ({ food_name: 'Oats', assignedByCoach: true, completed: true, loggedAt: 1, mealSlot: 'Meal 1', dayType: bad('dayType') }) },
                    { id: 'm2', data: () => ({ food_name: 'Rice', assignedByCoach: true, mealSlot: 'Meal 1', dayType: '' }) }];
      window.__get = async () => ({ empty: false, size: 2, docs, forEach: fn => docs.forEach(fn) });
      await loadAssignedFoodsPanel();
      await new Promise(r => setTimeout(r, 300));
      return ran;
    });
    assert.deepEqual(ran, [], 'client text ran as code in: ' + ran.join(', '));
    assert.equal(await page.locator('.client-name', { hasText: '<img src=x alt=name' }).count() > 0, true, 'the name still shows, as text');
  } },
  { id: 'coach-assign-food-late-roster', file: 'coach.html', run: async page => {
    // Nutrition page opened before the roster loaded: the client row's "Assign food" must still pick that client.
    const out = await page.evaluate(async () => {
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {}, size: 0 });
      allClients = []; showPage('nutrition');
      allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client' }];
      quickActionAssignFood('qa-client');
      foodDbSelected = { food_name: 'QA late oats', serving_size_g: 100, calories: 200, protein_g: 20 };
      showFoodDetail(foodDbSelected);
      await assignFoodToClient();
      return { picked: document.getElementById('nutr-assign-client').value, writes: __writes.filter(w => w.path === '/members/qa-client/mealLogs' && w.data?.food_name === 'QA late oats').length };
    });
    assert.deepEqual(out, { picked: 'qa-client', writes: 1 });
  } },
  { id: 'coach-escapes-client-data', file: 'coach.html', run: async page => {
    // Clients write these records themselves; markup in any field must stay text on the coach page.
    await page.evaluate(async () => {
      const P = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
      const when = { toDate: () => new Date('2026-11-16T10:00:00+08:00'), toMillis: () => 0, seconds: 1 };
      const member = { uid: "x');window.__xss=1;('", firstName: P, lastName: P, email: P, age: P, heightCm: P, weightKg: P, currentWeightKg: P, currentWeightDate: P, weightDisplay: P, sex: P, medications: P, attendanceCount: P, goal: P, plan: 'free' };
      const log = { completedAt: when, date: P, workoutName: P, totalSets: P, totalReps: P, totalVolume: P, totalVolumeDisplay: P, weightUnit: P,
        exercises: [{ name: P, note: P, sets: [{ done: true, weight: 40, reps: P }] }] };
      const checkIn = { date: P, weight: P, bodyFat: P, waist: P, chest: P, hips: P, arm: P, thigh: P, energy: 3, sleep: P, nutrition: 3, workout: 3, notes: P };
      const meal = { assignedByCoach: true, food_name: P, mealSlot: 'Meal 1', dayType: '', calories: P, protein_g: P, carbs_g: P, fat_g: P, servingG: P, serving_label: P, srvUnitLabel: P, notes: P };
      const goal = { steps: P, label: P, notes: P };
      const docs = values => ({ empty: !values.length, size: values.length, exists: false, docs: values.map((v, i) => ({ id: 'd' + i, data: () => v })), forEach(fn) { this.docs.forEach(fn); } });
      window.__get = async path => path.endsWith('/goals/steps') ? { exists: true, data: () => goal }
        : docs(path.endsWith('/workoutLogs') ? [log] : path.endsWith('/checkIns') ? [checkIn] : path.endsWith('/mealLogs') ? [meal] : []);
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      // The live member list feeds one poisoned record through the real listener.
      const proto = Object.getPrototypeOf(db.collection('members'));
      proto.collectionGroup = proto.collection; // dashboard stats run when the list arrives
      const listen = proto.onSnapshot;
      proto.onSnapshot = function (cb) { if (this.path === '/members') cb({ docs: [{ id: 'qa-client', data: () => member }], docChanges: () => [] }); return () => {}; };
      try { loadAllClients(); } finally { proto.onSnapshot = listen; }
      showPage('clients'); renderClientGrid();
      await openClientModal('qa-client');
      for (const tab of ['logs', 'food', 'tracker', 'checkin']) switchModalTab(tab);
      await new Promise(r => setTimeout(r, 600));
      showPage('nutrition'); openNutritionTools();
      const sel = document.getElementById('nutr-assign-client'); sel.innerHTML = '<option value="qa-client">QA</option>'; sel.value = 'qa-client';
      await loadAssignedFoodsPanel();
      await new Promise(r => setTimeout(r, 400));
    });
    const out = await page.evaluate(() => ({ uid: allClients[0]?.uid, ran: window.__xss || 0, injected: document.querySelectorAll('img[src="x"]').length }));
    assert.deepEqual(out, { uid: 'qa-client', ran: 0, injected: 0 });
  } },
  { id: 'coach-edit-assigned-servings', file: 'coach.html', run: async page => {
    // A food assigned as "2 mediums" must be editable in servings, not dead text.
    const egg = { food_name: 'Whole Egg, Medium', assignedByCoach: true, mealSlot: 'Meal 1', dayType: '', unitMode: 'srv', srvQty: 2, srvUnitLabel: 'medium', servingG: 88, serving_size_g: 44, calories: 126, protein_g: 11, carbs_g: 0.8, fat_g: 8.8 };
    await page.evaluate(async egg => {
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      showPage('nutrition'); openNutritionTools();
      const sel = document.getElementById('nutr-assign-client'); sel.innerHTML = '<option value="qa-client">QA</option>'; sel.value = 'qa-client';
      window.__get = async path => path.endsWith('/mealLogs/egg') ? { exists: true, data: () => egg } : { empty: false, size: 1, docs: [{ id: 'egg', data: () => egg }], forEach() {} };
      await loadAssignedFoodsPanel();
    }, egg);
    const box = page.locator('#afg-egg');
    assert.equal(await box.inputValue(), '2', 'shows the serving count');
    assert.equal(await box.getAttribute('step'), '0.5');
    await box.fill('3');
    await box.dispatchEvent('input');
    assert.equal(await page.locator('#afg-kcal-egg').textContent(), '189 kcal', 'preview scales by servings');
    await page.locator('#afg-save-egg').click();
    await page.waitForFunction(() => __writes.some(w => w.path === '/members/qa-client/mealLogs/egg'));
    const saved = await page.evaluate(() => __writes.find(w => w.path === '/members/qa-client/mealLogs/egg').data);
    assert.deepEqual(saved, { srvQty: 3, servingG: 132, calories: 189, protein_g: 16.5, carbs_g: 1.2, fat_g: 13.2 });
    // The row keeps a quick stepper and remove; meal and day live in the tap-to-edit popup.
    await page.getByRole('button', { name: 'More Whole Egg, Medium' }).click();
    assert.equal(await box.inputValue(), '2.5', 'one tap adds half a serving');
    assert.equal(await page.locator('#assigned-foods-list select').count(), 0, 'no pickers on the row');
    assert.equal(await page.getByRole('button', { name: 'Remove Whole Egg, Medium' }).count(), 1, 'quick remove stays on the row');
  } },
  { id: 'coach-assigned-food-editor', file: 'coach.html', run: async page => {
    // Tapping a food opens one editor for amount, unit, meal and day; Save writes them together.
    const egg = { food_name: 'Whole Egg, Medium', assignedByCoach: true, mealSlot: 'Meal 1', dayType: '', unitMode: 'srv', srvQty: 2, srvUnitLabel: 'medium', servingG: 88, serving_size_g: 44, calories: 126, protein_g: 11, carbs_g: 0.8, fat_g: 8.8 };
    await page.evaluate(async egg => {
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      showPage('nutrition'); openNutritionTools();
      const sel = document.getElementById('nutr-assign-client'); sel.innerHTML = '<option value="qa-client">QA</option>'; sel.value = 'qa-client';
      window.__get = async () => ({ empty: false, size: 1, docs: [{ id: 'egg', data: () => egg }], forEach() {} });
      await loadAssignedFoodsPanel();
    }, egg);
    await page.getByRole('button', { name: 'Edit Whole Egg, Medium' }).click();
    const dialog = page.getByRole('dialog', { name: 'Whole Egg, Medium' });
    await dialog.waitFor();
    assert.equal(await dialog.locator('#af-edit-kcal').textContent(), '126');
    const amount = dialog.locator('#af-edit-amount');
    await amount.fill('3');
    assert.equal(await dialog.locator('#af-edit-kcal').textContent(), '189', 'nutrition follows the amount');
    await dialog.getByRole('button', { name: 'Grams' }).click();
    assert.equal(await amount.inputValue(), '132', 'switching unit keeps the same food amount');
    await dialog.getByRole('button', { name: 'Servings' }).click();
    assert.equal(await amount.inputValue(), '3');
    await dialog.getByRole('button', { name: '3', exact: true }).click();
    await dialog.getByRole('button', { name: 'HIGH Day' }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await page.waitForFunction(() => __writes.some(w => w.path === '/members/qa-client/mealLogs/egg'));
    const saved = await page.evaluate(() => __writes.find(w => w.path === '/members/qa-client/mealLogs/egg').data);
    assert.deepEqual(saved, { calories: 189, protein_g: 16.5, carbs_g: 1.2, fat_g: 13.2, servingG: 132, unitMode: 'srv', srvQty: 3, srvUnitLabel: 'medium', mealSlot: 'Meal 3', dayType: 'HIGH Day' });
    assert.equal(await dialog.isVisible(), false, 'editor closes after saving');
  } },
  { id: 'coach-nutrition-facts-editor', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      _macroPlanMap = { 'qa-facts': { planName: 'Macro Target', dayType: 'Rest Day', calories: 2645, protein: 165, carbs: 350, fats: 65, stepGoal: 12000 } };
      editMacroPlan('qa-facts');
    });
    assert.equal(await page.locator('#mt-calories').inputValue(), '2645');
    await page.locator('#mt-protein').fill('170');
    assert.equal(await page.locator('#mt-calories').inputValue(), '2665', 'calories still recalculate');
    const card = page.locator('#macro-target-card');
    assert.equal(await card.locator('.nt-divider.thick').first().evaluate(el => getComputedStyle(el).height), '2px');
    const rows = await card.locator('.nt-macro-num').evaluateAll(els => els.map(el => el.getBoundingClientRect().right));
    assert.ok(rows.every(right => Math.abs(right - rows[0]) < 1), 'gram values align');
    await page.locator('#macro-target-card .nt-title').click();
    await page.setViewportSize({ width: page.viewportSize().width, height: 1400 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await card.screenshot({ path: path.join(output, `${phase}-nutrition-facts-${page.viewportSize().width}-${theme}.png`), animations: 'disabled' });
    }
    await page.locator('#mt-assign-btn').click();
    await page.waitForFunction(() => window.__writes.some(write => write.path.endsWith('/qa-facts')));
    const saved = await page.evaluate(() => window.__writes.find(write => write.path.endsWith('/qa-facts')).data);
    assert.equal(saved.protein, 170);
    assert.equal(saved.calories, 2665);
    assert.equal(saved.dayType, 'Rest Day');
  } },
  { id: 'coach-macro-edit-button-state', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      _macroPlanMap = { 'qa-plan': { planName: 'QA training target', dayType: 'Training Day', calories: 2000, protein: 150, carbs: 200, fats: 60 } };
      editMacroPlan('qa-plan');
    });
    await page.locator('#mt-protein').fill('160');
    await page.locator('#mt-assign-btn').click();
    await page.waitForFunction(() => window.__writes.some(w => w.path.endsWith('/qa-plan')));
    await page.waitForFunction(() => document.getElementById('mt-assign-btn').disabled === false);
    assert.equal(await page.evaluate(() => _editingMacroPlanId), null);
    assert.match(await page.locator('#mt-assign-btn').textContent(), /Assign Macros/, 'reset form must show the create action');
  } },
  { id: 'client-workout-prescription-edit', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(async () => {
      todayWorkout = { name: 'QA strength workout', dayName: 'Custom', isCustom: true, exercises: [{ name: 'Squat', target: '3×10', detail: 'Legs', note: 'Keep depth controlled' }] };
      setTab('log');
      await buildWorkoutLogger(todayWorkout);
    });
    await page.locator('.weight-input').first().fill('60');
    await page.locator('.reps-input').first().fill('10');
    await page.evaluate(() => openCustomWorkoutBuilder());
    await page.locator('button[onclick="cwktChangeSets(0,1)"]').click();
    await page.screenshot({ path: path.join(output, `${phase}-client-workout-builder-input-${page.viewportSize().width}.png`) });
    await page.locator('#custom-wkt-start-btn').click();
    assert.match(await page.evaluate(() => todayWorkout.exercises[0].target), /4\s*[×x]\s*10/, 'existing exercise set changes must be applied');
    await page.waitForFunction(() => document.querySelectorAll('.log-set-row').length === 4);
    assert.equal(await page.locator('.weight-input').first().inputValue(), '60', 'entered weights survive prescription edits');
    assert.equal(await page.locator('.reps-input').first().inputValue(), '10');
    assert.equal(await page.evaluate(() => todayWorkout.exercises[0].note), 'Keep depth controlled');
    await page.evaluate(() => openCustomWorkoutBuilder());
    await page.locator('button[onclick="cwktChangeReps(0,1)"]').click();
    await page.locator('#custom-wkt-start-btn').click();
    assert.match(await page.evaluate(() => todayWorkout.exercises[0].target), /4\s*[×x]\s*11/);
  } },
  { id: 'coach-delete-cancel', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => { window.__deleteDone = coachDeleteAssignedFood('qa-client', 'qa-food'); });
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.evaluate(() => window.__deleteDone);
    assert.equal(await page.evaluate(() => window.__writes.filter(w => w.deleted).length), 0);
  } },
  { id: 'client-exercise-name-quotes', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(async () => {
      todayWorkout = { name: 'QA exercise preview', dayName: 'Custom', exercises: [{ name: "Farmer's Walk", target: '3×10' }] };
      setTab('log');
      await buildWorkoutLogger(todayWorkout);
    });
    await page.locator('.log-ex-thumb-wrap').click();
    await page.locator('#wvm-overlay').waitFor({ timeout: 2500 });
    assert.equal(await page.locator('#wvm-title').textContent(), "Farmer's Walk");
  } },
  { id: 'client-workout-fresh-start', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => { todayWorkout = null; setTab('log'); openCustomWorkoutBuilder(); });
    await page.locator('#custom-wkt-name').fill('QA new session');
    await page.evaluate(() => { _cwktExercises = [{ name: 'Squat', sets: 3, reps: 10 }]; _renderCwktList(); _updateCwktStartBtn(); });
    await page.locator('#custom-wkt-start-btn').click();
    await page.waitForFunction(() => document.querySelectorAll('.log-ex-card').length > 0);
    assert.equal(await page.evaluate(() => todayWorkout.name), 'QA new session');
    await page.locator('.weight-input').first().fill('30');
    await page.locator('.reps-input').first().fill('12');
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      firebase.auth().currentUser = { uid: 'qa-client' }; currentUid = 'qa-client';
      window.__get = async () => ({ empty: true, docs: [], exists: false, forEach() {} });
      await loadHomeScreen({ firstName: 'QA', assignedWorkoutPlan: {} }); setTab('log');
    });
    assert.equal(await page.evaluate(() => todayWorkout.name), 'QA new session');
    assert.equal(await page.locator('.weight-input').first().inputValue(), '30');
    assert.equal(await page.locator('.reps-input').first().inputValue(), '12');
  } }
];

// Explicit opt-in checks for the real pinned browser libraries; Firebase stays mocked.
if (process.env.AUDIT_CASE === 'audit-real-libraries') cases.push({ id: 'audit-real-libraries', file: 'coach.html', run: async page => {
  await page.route('https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js', route => route.continue());
  await page.route('https://unpkg.com/docx@7.8.2/build/index.js', route => route.continue());
  await coach(page);
  await page.evaluate(async () => {
    currentModalUid = 'qa-client';
    document.getElementById('client-modal').classList.add('open');
    document.querySelectorAll('.modal-panel').forEach(panel => panel.classList.remove('active'));
    document.getElementById('mp-food').classList.add('active');
    window.__get = async p => p.endsWith('/mealLogs') ? { empty: false, docs: [{ id: 'meal', data: () => ({ date: '2026-11-21', food_name: 'QA oats', mealSlot: 'Meal 1', calories: 200, protein: 10, carbs: 30, fats: 4 }) }] } : { empty: true, docs: [], exists: false, forEach() {} };
    await Promise.all([ensureLibsLoaded('chart'), ensureLibsLoaded('docx')]);
    await loadClientFoodLogs('qa-client');
  });
  assert.equal(await page.evaluate(() => Chart.version), '4.4.0');
  assert.equal(await page.evaluate(() => _foodLogChart instanceof Chart), true, 'real Chart.js renders the food graph');
  const downloaded = page.waitForEvent('download', { timeout: 20000 });
  await page.locator('#modal-export-docx-btn').click();
  const download = await downloaded;
  const file = path.join(output, `${phase}-qa-report-${page.viewportSize().width}.docx`);
  await download.saveAs(file);
  require('node:child_process').execFileSync('python', ['-c', "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert 'word/document.xml' in z.namelist(); assert 'QA Client' in z.read('word/document.xml').decode('utf-8')", file]);
  assert.equal(await page.evaluate(() => __writes.length), 0, 'export does not change client records');
} });

// Daily Tracker: client check-in form, coach goals, and the coach's tracker tab.
cases.push({ id: 'client-daily-checkin-saves-and-reloads', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => {
      NUTR_FOODS = [];
      nutrFoodLogs[nutrDateKey(nutrCurrentDate)] = { 'Meal 1': [{ logId: 'qa-log', food_name: 'QA oats', servingG: 50, calories: 300, protein_g: 20, carbs_g: 40, fat_g: 8, dayType: '' }] };
      renderNutritionTab();
    });
    const key = await page.evaluate(() => nutrDateKey(nutrCurrentDate));
    assert.equal(await page.locator('#nutr-checkin-cal').textContent(), '300');
    assert.equal(await page.locator('#nutr-checkin-p').textContent(), '20g');
    assert.equal(await page.locator('#nutr-checkin-c').textContent(), '40g');
    assert.equal(await page.locator('#nutr-checkin-f').textContent(), '8g');
    // Bad input is rejected before anything is written.
    await page.locator('#ci-steps').fill('-5');
    await page.locator('#ci-weight').fill('72.4');
    await page.locator('#ci-save-btn').click();
    await page.waitForFunction(() => /Steps/.test(document.getElementById('toast')?.textContent || document.body.textContent));
    assert.equal(await page.evaluate(() => window.__writes.filter(w => w.path.includes('/dailyCheckins/')).length), 0);
    // Typing, then logging more food (which re-renders), must not wipe the form.
    await page.locator('#ci-steps').fill('8450');
    await page.locator('#ci-cardio').fill('20');
    await page.locator('#ci-sleep').fill('7.5');
    await page.locator('#ci-water').fill('3');
    await page.locator('#ci-salt').fill('1.5');
    await page.locator('#ci-notes').fill('Legs felt strong');
    await page.evaluate(() => renderNutritionTab());
    assert.equal(await page.locator('#ci-weight').inputValue(), '72.4');
    assert.equal(await page.locator('#ci-notes').inputValue(), 'Legs felt strong');
    await page.locator('#ci-save-btn').click();
    await page.waitForFunction(k => window.__writes.some(w => w.path.endsWith('/members/qa-client/dailyCheckins/' + k)), key);
    const write = await page.evaluate(k => window.__writes.find(w => w.path.endsWith('/members/qa-client/dailyCheckins/' + k)), key);
    assert.equal(write.data.date, key);
    assert.equal(write.data.morningWeight, 72.4);
    assert.equal(write.data.weightUnit, 'kg');
    assert.equal(write.data.steps, 8450);
    assert.equal(write.data.cardioMinutes, 20);
    assert.equal(write.data.sleepHours, 7.5);
    assert.equal(write.data.waterLiters, 3);
    assert.equal(write.data.addedSaltG, 1.5);
    assert.equal(write.data.notes, 'Legs felt strong');
    assert.ok(['', 'Training Day', 'Rest Day', 'HIGH Day'].includes(write.data.dayType), 'day type is training/rest/HIGH only');
    assert.equal(write.data.calories, undefined, 'calories are never stored on the check-in');
    assert.equal(write.data.protein, undefined, 'macros are never stored on the check-in');
    await page.waitForFunction(() => document.getElementById('nutr-checkin-saved').textContent === 'Saved');
    // Simulate coming back later: the saved doc fills the form again.
    await page.evaluate(async stored => {
      window.__get = async path => path.endsWith('/dailyCheckins/' + stored.date) ? { exists: true, data: () => stored } : { empty: true, docs: [], exists: false };
      nutrCheckins = {}; _nutrCheckinRenderedKey = null;
      await nutrLoadCheckin('qa-client', stored.date);
      renderNutritionTab();
    }, { date: key, dayType: write.data.dayType, morningWeight: 72.4, weightUnit: 'kg', steps: 8450, sleepHours: 7.5, waterLiters: 3, addedSaltG: 1.5, cardioMinutes: 20, notes: 'Legs felt strong' });
    assert.equal(await page.locator('#ci-weight').inputValue(), '72.4');
    assert.equal(await page.locator('#ci-steps').inputValue(), '8450');
    assert.equal(await page.locator('#ci-notes').inputValue(), 'Legs felt strong');
    assert.equal(await page.locator('#nutr-checkin-saved').textContent(), 'Saved');
  } },
  { id: 'coach-macro-goal-fields-save-and-clear', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      _macroPlanMap = { 'qa-plan': { planName: 'QA training target', dayType: 'Training Day', calories: 2000, protein: 150, carbs: 200, fats: 60, stepGoal: 9000, sleepGoal: 7.5, waterGoal: 3 } };
      editMacroPlan('qa-plan');
      renderMacroPlanCards();
    });
    assert.equal(await page.locator('#mt-sleep-goal').inputValue(), '7.5');
    assert.equal(await page.locator('#mt-water-goal').inputValue(), '3');
    assert.equal(await page.locator('#mt-salt-goal').inputValue(), '');
    assert.match(await page.locator('#nutr-assigned-macro-plans').textContent(), /7\.5h sleep/);
    assert.match(await page.locator('#nutr-assigned-macro-plans').textContent(), /3L water/);
    await page.locator('#mt-sleep-goal').fill('8');
    await page.locator('#mt-water-goal').fill('');
    await page.locator('#mt-salt-goal').fill('2');
    await page.locator('#mt-assign-btn').click();
    await page.waitForFunction(() => window.__writes.some(w => w.path.endsWith('/qa-plan')));
    await page.waitForFunction(() => document.getElementById('mt-assign-btn').disabled === false);
    const update = await page.evaluate(() => window.__writes.find(w => w.path.endsWith('/qa-plan')).data);
    assert.equal(update.sleepGoal, 8);
    assert.equal(update.saltGoal, 2);
    assert.equal(update.waterGoal, null, 'a cleared goal is sent as a field delete');
    assert.equal(update.stepGoal, 9000, 'an untouched goal keeps its value');
    const plan = await page.evaluate(() => _macroPlanMap['qa-plan']);
    assert.equal(plan.sleepGoal, 8); assert.equal(plan.saltGoal, 2); assert.equal(plan.stepGoal, 9000);
    assert.equal('waterGoal' in plan, false, 'a cleared goal is removed from the cached plan');
    const cards = await page.locator('#nutr-assigned-macro-plans').textContent();
    assert.match(cards, /8h sleep/); assert.match(cards, /2g added salt/); assert.doesNotMatch(cards, /water/);
  } },
  { id: 'coach-daily-tracker-renders-and-escapes-notes', file: 'coach.html', run: async page => {
    await page.evaluate(() => {
      const P = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
      const docs = values => ({ empty: !values.length, size: values.length, exists: false, docs: values.map(v => ({ id: v.__id || ('d' + Math.random()), data: () => v })), forEach(fn) { this.docs.forEach(fn); } });
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
      const day = offset => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
      window.__trackerFixtures = {
        '/members/qa-client/dailyCheckins': [
          { __id: today, date: today, dayType: 'Training Day', weightUnit: 'kg', morningWeight: 72, steps: 8000, cardioMinutes: 20, sleepHours: 7, waterLiters: 3, addedSaltG: 1, notes: P },
          { __id: day(-1), date: day(-1), dayType: 'Rest Day', weightUnit: 'kg', morningWeight: 72.4, steps: 4000, sleepHours: 8, waterLiters: 2, notes: P },
          { __id: day(-8), date: day(-8), dayType: 'Training Day', weightUnit: 'kg', morningWeight: 75, steps: 2000, cardioMinutes: 10, sleepHours: 6, waterLiters: 1.5, addedSaltG: 0.5 },
          { __id: day(-20), date: day(-20), dayType: 'Rest Day', weightUnit: 'kg', morningWeight: 76, steps: 1000 }
        ],
        '/members/qa-client/nutritionPlans': [
          { dayType: 'Training Day', calories: 2300, protein: 170, carbs: 260, fats: 60, stepGoal: 10000, sleepGoal: 7.5, waterGoal: 3.5, saltGoal: 2, meals: [] },
          { dayType: 'Rest Day', calories: 1900, protein: 160, carbs: 170, fats: 60, meals: [] },
          { dayType: 'HIGH Day', calories: 2700, protein: 190, carbs: 300, fats: 65, stepGoal: 12000, meals: [] }
        ],
        '/members/qa-client/mealLogs': [
          { date: today, calories: 1000, protein_g: 80, carbs_g: 100, fat_g: 30 },
          { date: today, calories: 900, protein_g: 70, carbs_g: 90, fat_g: 25 },
          { date: today, assignedByCoach: true, calories: 5000 },
          { date: day(-2), calories: 1800, protein: 140, carbs: 180, fats: 55 },
          { date: day(-20), calories: 1500, protein_g: 100, carbs_g: 150, fat_g: 40 }
        ]
      };
      window.__trackerGets = 0;
      window.__get = async path => { window.__trackerGets++; return docs(window.__trackerFixtures[path] || []); };
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client' }];
      currentModalUid = 'qa-client';
      document.getElementById('client-modal').classList.add('open');
      window._clientTrackerLoadedFor = null; window._clientTrackerCache = null;
      switchModalTab('tracker');
    });
    await page.waitForSelector('.trk-day-row');
    const body = await page.locator('#m-tracker-body').innerText();
    // Targets at the top. The switcher starts on today's day type (Training) and swaps the card in place.
    assert.match(body, /DAILY TARGETS/i);
    const DASH = '\u2212';
    const targetsNow = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#trk-target-card .trk-metric')].map(el => [el.querySelector('.trk-metric-label').textContent, el.querySelector('.trk-metric-val').textContent.replace(/\s+/g, ' ').trim()])));
    const trainingTargets = { Calories: '2,300 kcal', Protein: '170 g', Carbs: '260 g', Fat: '60 g', Steps: '10,000', Sleep: '7.5 h', Water: '3.5 L', 'Added salt': '2 g' };
    const restTargets = { Calories: '1,900 kcal', Protein: '160 g', Carbs: '170 g', Fat: '60 g', Steps: DASH, Sleep: DASH, Water: DASH, 'Added salt': DASH };
    const highTargets = { Calories: '2,700 kcal', Protein: '190 g', Carbs: '300 g', Fat: '65 g', Steps: '12,000', Sleep: DASH, Water: DASH, 'Added salt': DASH };
    assert.deepEqual(await targetsNow(), trainingTargets);
    const hint = () => page.locator('#trk-target-hint').innerText();
    assert.equal(await hint(), 'Training day');
    const seg = page.locator('#m-tracker-body .trk-seg-btn');
    assert.deepEqual(await seg.allInnerTexts(), ['Training', 'Rest', 'HIGH']);
    const pressed = async () => page.evaluate(() => [...document.querySelectorAll('#m-tracker-body .trk-seg-btn')].map(b => b.getAttribute('aria-pressed')));
    assert.deepEqual(await pressed(), ['true', 'false', 'false']);
    await seg.nth(1).click();
    assert.deepEqual(await pressed(), ['false', 'true', 'false']);
    assert.deepEqual(await targetsNow(), restTargets);
    assert.equal(await hint(), 'Rest day');
    await seg.nth(2).click();
    assert.deepEqual(await pressed(), ['false', 'false', 'true']);
    assert.deepEqual(await targetsNow(), highTargets);
    assert.equal(await hint(), 'HIGH day');
    await seg.nth(0).click();
    assert.deepEqual(await pressed(), ['true', 'false', 'false']);
    assert.deepEqual(await targetsNow(), trainingTargets);
    // Featured card for today: checked in, goal values next to their targets and the escaped note.
    const today = await page.locator('.trk-day-today').innerText();
    assert.match(today, /Today, /); assert.match(today, /Training/); assert.match(today, /Checked in/);
    assert.match(today, /1,900[\s\S]*kcal[\s\S]*Target 2,300 kcal/);
    assert.match(today, /150[\s\S]*g[\s\S]*Target 170 g/);
    assert.match(today, /8,000[\s\S]*Target 10,000/);
    assert.match(today, /7\.0[\s\S]*h[\s\S]*Target 7\.5 h/);
    assert.match(today, /72 kg/); assert.match(today, /20 min/); assert.match(today, /3\.0 L/); assert.match(today, /1 g/);
    assert.match(today, /Client note/i);
    assert.ok(today.includes('<img src=x onerror='), 'notes show as text');
    // Older days are collapsed rows: four of them, newest first, opening in place.
    const older = page.locator('.trk-day-row');
    assert.equal(await older.count(), 4);
    const yesterday = await older.nth(0).innerText();
    assert.match(yesterday, /Rest/); assert.match(yesterday, /4,000[\s\S]*steps/); assert.match(yesterday, /8[\s\S]*sleep/);
    const twoDaysAgo = await older.nth(1).innerText();
    assert.match(twoDaysAgo, /Food log only/); assert.match(twoDaysAgo, /1,800[\s\S]*kcal/); assert.match(twoDaysAgo, /140[\s\S]*g protein/);
    const toggle = older.nth(0).locator('.trk-day-toggle');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    const panelId = await toggle.getAttribute('aria-controls');
    assert.equal(await page.locator('#' + panelId).isVisible(), false, 'older day detail starts closed');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await older.nth(0).evaluate(el => el.classList.contains('open')), true);
    const detail = page.locator('#' + panelId);
    assert.equal(await detail.isVisible(), true);
    const detailText = await detail.innerText();
    assert.match(detailText, /72\.4 kg/); assert.match(detailText, /8\.0[\s\S]*h/); assert.match(detailText, /Target 1,900 kcal/); assert.match(detailText, /No target set/);
    assert.ok(detailText.includes('<img src=x onerror='), 'older notes show as text');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await detail.isVisible(), false);
    // Daily entries are grouped into seven-day periods, each with its own average.
    const weeks = page.locator('.trk-week');
    assert.equal(await weeks.count(), 3, 'five days across three seven-day periods make three week blocks');
    assert.equal(await page.locator('.trk-entries .trk-count').innerText(), '5 days \u00b7 3 weeks');
    const weekAvg = w => w.locator('.trk-avg-row').evaluateAll(rows => Object.fromEntries(rows.map(r => [r.querySelector('.trk-avg-label').textContent, r.querySelector('.trk-avg-val').textContent.trim()])));
    assert.equal(await weeks.nth(0).locator('.trk-week-title').innerText(), 'Last 7 days');
    assert.match(await weeks.nth(0).locator('.trk-week-range').innerText(), / - /);
    assert.equal(await weeks.nth(0).locator('.trk-week-hint').innerText(), '3 days with entries');
    assert.equal(await weeks.nth(0).locator('.trk-day-today').count(), 1, 'today stays the featured day inside the newest period');
    assert.equal(await weeks.nth(0).locator('.trk-day-row').count(), 2, 'the other days of the newest period sit under its average');
    assert.deepEqual(await weekAvg(weeks.nth(0)), {
      Weight: '72.2 kg', Steps: '6,000', Cardio: '20 min', Sleep: '7.5 h', Water: '2.5 L',
      Calories: '1,850 kcal', Protein: '145 g', Carbs: '185 g', Fat: '55 g', 'Added salt': '1 g'
    });
    // The two older periods each get their own dates and their own average.
    assert.notEqual(await weeks.nth(1).locator('.trk-week-title').innerText(), 'Last 7 days');
    assert.match(await weeks.nth(1).locator('.trk-week-title').innerText(), / - /);
    assert.equal(await weeks.nth(1).locator('.trk-week-range').count(), 0, 'older periods use their date range as the title');
    assert.equal(await weeks.nth(1).locator('.trk-week-hint').innerText(), '1 day with entries');
    assert.equal(await weeks.nth(1).locator('.trk-day-row').count(), 1);
    assert.deepEqual(await weekAvg(weeks.nth(1)), {
      Weight: '75 kg', Steps: '2,000', Cardio: '10 min', Sleep: '6.0 h', Water: '1.5 L',
      Calories: DASH, Protein: DASH, Carbs: DASH, Fat: DASH, 'Added salt': '0.5 g'
    });
    assert.equal(await weeks.nth(2).locator('.trk-week-hint').innerText(), '1 day with entries');
    assert.deepEqual(await weekAvg(weeks.nth(2)), {
      Weight: '76 kg', Steps: '1,000', Cardio: DASH, Sleep: DASH, Water: DASH,
      Calories: '1,500 kcal', Protein: '100 g', Carbs: '150 g', Fat: '40 g', 'Added salt': DASH
    });
    // Wide layout engages for the tracker and unescaped markup never ran.
    assert.equal(await page.evaluate(() => document.querySelector('#client-modal .modal').classList.contains('modal-wide')), true);
    assert.deepEqual(await page.evaluate(() => ({ ran: window.__xss || 0, imgs: document.querySelectorAll('#m-tracker-body img').length })), { ran: 0, imgs: 0 });
    // Refresh re-fetches and keeps the current view.
    const getsBefore = await page.evaluate(() => window.__trackerGets);
    await page.locator('.trk-refresh').click();
    await page.waitForFunction(n => window.__trackerGets > n, getsBefore);
    await page.waitForSelector('.trk-day-row');
    assert.equal(await page.locator('.trk-day-row').count(), 4);
    assert.equal(await page.locator('.trk-week').count(), 3);
    await page.waitForTimeout(450); // let the modal open transition settle for the evidence shot
    await page.screenshot({ path: path.join(output, `${phase}-coach-daily-tracker-table-${page.viewportSize().width}.png`), fullPage: true });
    // Empty state for a client with no entries still shows the targets section.
    await page.evaluate(() => {
      window.__trackerFixtures = {};
      window._clientTrackerLoadedFor = null;
      switchModalTab('tracker');
    });
    await page.waitForFunction(() => /No daily entries yet/.test(document.getElementById('m-tracker-body').innerText));
    assert.match(await page.locator('#m-tracker-body').innerText(), /DAILY TARGETS/i);
    assert.equal(await page.locator('#m-tracker-body .trk-seg-btn').count(), 3);
  } },
  { id: 'coach-daily-tracker-average-skips-missing-days', file: 'coach.html', run: async page => {
    await page.evaluate(() => {
      const docs = values => ({ empty: !values.length, size: values.length, exists: false, docs: values.map(v => ({ id: v.__id || ('d' + Math.random()), data: () => v })), forEach(fn) { this.docs.forEach(fn); } });
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
      const day = offset => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
      window.__trackerFixtures = {
        '/members/qa-client/dailyCheckins': [
          { __id: today, date: today, dayType: 'Training Day', weightUnit: 'kg', morningWeight: 80, steps: 12000 },
          { __id: day(-1), date: day(-1), dayType: 'Rest Day', weightUnit: 'kg', morningWeight: 79.5, steps: 9000 },
          { __id: day(-2), date: day(-2), dayType: 'Rest Day', weightUnit: 'kg', morningWeight: 79, steps: 6000 }
        ],
        '/members/qa-client/nutritionPlans': [],
        '/members/qa-client/mealLogs': [
          { date: day(-1), calories: 1800, protein_g: 140, carbs_g: 180, fat_g: 55 }
        ]
      };
      window.__get = async path => docs(window.__trackerFixtures[path] || []);
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client' }];
      currentModalUid = 'qa-client';
      document.getElementById('client-modal').classList.add('open');
      window._clientTrackerLoadedFor = null; window._clientTrackerCache = null;
      switchModalTab('tracker');
    });
    await page.waitForSelector('.trk-week');
    const week = page.locator('.trk-week');
    const avgNow = () => page.locator('.trk-week .trk-avg-row').evaluateAll(rows => Object.fromEntries(rows.map(r => [r.querySelector('.trk-avg-label').textContent, r.querySelector('.trk-avg-val').textContent.trim()])));
    assert.equal(await page.locator('.trk-week').count(), 1, 'three days inside one period make one week block');
    assert.equal(await page.locator('.trk-week .trk-week-title').innerText(), 'Last 7 days');
    assert.equal(await page.locator('.trk-week .trk-week-hint').innerText(), '3 days with entries');
    let avgs = await avgNow();
    assert.equal(avgs['Weight'], '79.5 kg');
    assert.equal(avgs['Steps'], '9,000');
    assert.equal(avgs['Calories'], '1,800 kcal', 'food average ignores the two check-in-only days');
    assert.equal(avgs['Protein'], '140 g');
    assert.equal(avgs['Carbs'], '180 g');
    assert.equal(avgs['Fat'], '55 g');
    // With no food logged, food rows are empty instead of showing zero.
    await page.evaluate(() => { window.__trackerFixtures['/members/qa-client/mealLogs'] = []; });
    await page.locator('.trk-refresh').click();
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('.trk-week .trk-avg-row')];
      const val = label => { const row = rows.find(r => r.querySelector('.trk-avg-label')?.textContent === label); return row && row.querySelector('.trk-avg-val') ? row.querySelector('.trk-avg-val').textContent.trim() : ''; };
      return val('Calories') === '\u2212';
    });
    avgs = await avgNow();
    ['Calories', 'Protein', 'Carbs', 'Fat'].forEach(label => assert.equal(avgs[label], '\u2212', label + ' stays blank without food logs'));
    assert.equal(avgs['Steps'], '9,000');
  } },
  { id: 'coach-daily-tracker-load-error-retries', file: 'coach.html', run: async page => {
    await page.evaluate(() => {
      window.__failTracker = true;
      window.__get = async path => {
        if (path.includes('/dailyCheckins') && window.__failTracker) throw new Error('Network unavailable');
        return { empty: true, size: 0, exists: false, docs: [], forEach() {} };
      };
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      currentModalUid = 'qa-client';
      document.getElementById('client-modal').classList.add('open');
      window._clientTrackerLoadedFor = null; window._clientTrackerCache = null;
      switchModalTab('tracker');
    });
    await page.waitForFunction(() => /Could not load the daily tracker/.test(document.getElementById('m-tracker-body').innerText));
    assert.match(await page.locator('#m-tracker-body').innerText(), /Network unavailable/);
    await page.evaluate(() => { window.__failTracker = false; });
    await page.locator('#m-tracker-body .coach-empty-btn').click();
    await page.waitForFunction(() => /No daily entries yet/.test(document.getElementById('m-tracker-body').innerText));
  } });

// HIGH day: a third day type alongside Training and Rest.
cases.push({ id: 'client-high-day-pill-and-selector', file: 'index.html', run: async page => {
    await client(page);
    await page.evaluate(() => {
      const training = { dayType: 'Training Day', planName: 'Training target', calories: 2300 };
      const rest = { dayType: 'Rest Day', planName: 'Rest target', calories: 1900 };
      const high = { dayType: 'HIGH Day', planName: 'HIGH target', calories: 2700 };
      nutrPlan = training;
      nutrAllMacroPlans = [training, rest, high];
      nutrFoodLogs[nutrDateKey(nutrCurrentDate)] = { __assigned__: [
        { food_name: 'Training oats', dayType: 'Training Day', servingG: 100 },
        { food_name: 'Daily banana', dayType: '', servingG: 100 },
        { food_name: 'HIGH rice', dayType: 'HIGH Day', servingG: 100 }
      ] };
      window._nutrDayTypeFilter = 'Training Day';
      renderNutritionTab();
    });
    const pills = page.locator('#nutr-daytype-pills');
    assert.equal(await pills.getByRole('button').count(), 3, 'Training, Rest and HIGH pills are shown');
    await pills.getByRole('button', { name: 'HIGH day', exact: true }).click();
    const assigned = page.locator('#nutr-assigned-plan');
    assert.match(await assigned.innerText(), /HIGH rice/);
    assert.doesNotMatch(await assigned.innerText(), /Training oats|Training target/);
    assert.match(await assigned.innerText(), /HIGH target/);
    assert.equal(await page.locator('#nutr-target-cals').textContent(), '2700');
    assert.equal(await pills.getByRole('button', { name: 'HIGH day', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await pills.getByRole('button', { name: 'Training', exact: true }).getAttribute('aria-pressed'), 'false');
    assert.equal(await pills.getByRole('button', { name: 'Rest day', exact: true }).getAttribute('aria-pressed'), 'false');
    // Saving a check-in while HIGH is active stores the HIGH day type.
    await page.locator('#ci-steps').fill('12000');
    await page.locator('#ci-save-btn').click();
    await page.waitForFunction(() => window.__writes.some(w => w.path.includes('/dailyCheckins/')));
    const checkin = await page.evaluate(() => window.__writes.find(w => w.path.includes('/dailyCheckins/')).data);
    assert.equal(checkin.dayType, 'HIGH Day');
    assert.equal(checkin.steps, 12000);
    // The logging detail selector lists HIGH day and starts on the active filter.
    await page.evaluate(() => { nutrDetailDayType = ''; openNutrDetail({ food_name: 'QA food', serving_size_g: 100, calories: 100, protein_g: 10, carbs_g: 10, fat_g: 2 }); });
    await page.locator('#nutr-detail-modal').waitFor({ state: 'visible' });
    const dayRow = page.locator('#nutr-day-type-btns');
    assert.equal(await dayRow.getByRole('button', { name: 'HIGH day', exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => nutrDetailDayType), 'HIGH Day', 'detail starts on the active HIGH filter');
    await dayRow.getByRole('button', { name: 'Training day', exact: true }).click();
    assert.equal(await page.evaluate(() => nutrDetailDayType), 'Training Day');
    await page.evaluate(() => closeNutrDetail());
  } });

cases.push({ id: 'coach-daily-tracker-high-day', file: 'coach.html', run: async page => {
    await page.evaluate(() => {
      const docs = values => ({ empty: !values.length, size: values.length, exists: false, docs: values.map(v => ({ id: v.__id, data: () => v })), forEach(fn) { this.docs.forEach(fn); } });
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
      window.__trackerFixtures = {
        '/members/qa-client/dailyCheckins': [
          { __id: today, date: today, dayType: 'HIGH Day', weightUnit: 'kg', steps: 12000 }
        ],
        '/members/qa-client/nutritionPlans': [
          { dayType: 'Training Day', calories: 2300, protein: 170, carbs: 260, fats: 60, meals: [] },
          { dayType: 'Rest Day', calories: 1900, protein: 160, carbs: 170, fats: 60, meals: [] },
          { dayType: 'HIGH Day', calories: 2700, protein: 190, carbs: 300, fats: 65, stepGoal: 12000, meals: [] }
        ],
        '/members/qa-client/mealLogs': []
      };
      window.__get = async path => docs(window.__trackerFixtures[path] || []);
      document.getElementById('auth-screen').style.display = 'none';
      document.getElementById('app').classList.add('visible');
      document.body.classList.add('app-ready');
      allClients = [{ uid: 'qa-client', firstName: 'QA', lastName: 'Client' }];
      currentModalUid = 'qa-client';
      document.getElementById('client-modal').classList.add('open');
      window._clientTrackerLoadedFor = null; window._clientTrackerCache = null;
      switchModalTab('tracker');
    });
    await page.waitForSelector('.trk-day-today');
    // The target switcher opens on HIGH because today's entry is a HIGH day.
    const pressed = await page.evaluate(() => [...document.querySelectorAll('#m-tracker-body .trk-seg-btn')].map(b => [b.textContent, b.getAttribute('aria-pressed')]));
    assert.deepEqual(pressed, [['Training', 'false'], ['Rest', 'false'], ['HIGH', 'true']]);
    assert.equal(await page.locator('#trk-target-hint').innerText(), 'HIGH day');
    const card = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#trk-target-card .trk-metric')].map(el => [el.querySelector('.trk-metric-label').textContent, el.querySelector('.trk-metric-val').textContent.replace(/\s+/g, ' ').trim()])));
    assert.deepEqual(card, { Calories: '2,700 kcal', Protein: '190 g', Carbs: '300 g', Fat: '65 g', Steps: '12,000', Sleep: '\u2212', Water: '\u2212', 'Added salt': '\u2212' });
    const today = await page.locator('.trk-day-today').innerText();
    assert.match(today, /HIGH/); assert.match(today, /Checked in/); assert.match(today, /12,000[\s\S]*Target 12,000/); assert.match(today, /Target 2,700 kcal/); assert.match(today, /Target 190 g/);
    assert.equal((today.match(/No target set/g) || []).length, 1, 'only sleep has no target on the HIGH plan');
    assert.equal(await page.locator('#m-tracker-body .trk-badge.high').count(), 1, 'only the entry badge says HIGH');
    assert.equal(await page.locator('#m-tracker-body .trk-badge.high').innerText(), 'HIGH');
    assert.equal(await page.locator('.trk-day-today .trk-badge').innerText(), 'HIGH');
    assert.equal(await page.locator('.trk-day-row').count(), 0, 'no older days in this fixture');
    assert.equal(await page.locator('.trk-week').count(), 1, 'a single day makes one week block');
    assert.equal(await page.locator('.trk-week .trk-week-title').innerText(), 'Last 7 days');
    assert.equal(await page.locator('.trk-week .trk-week-hint').innerText(), '1 day with entries');
    assert.match(await page.locator('.trk-week .trk-avg-card').innerText(), /12,000/);
  } });

cases.push({ id: 'coach-macro-high-day-plan', file: 'coach.html', run: async page => {
    await coach(page);
    await page.evaluate(() => {
      _macroPlanMap = { 'qa-high': { planName: 'QA HIGH target', dayType: 'HIGH Day', calories: 2700, protein: 190, carbs: 300, fats: 65, stepGoal: 12000 } };
      renderMacroPlanCards();
    });
    assert.equal(await page.locator('#mt-day-type option[value="HIGH Day"]').count(), 1, 'HIGH day is in the day type list');
    assert.match(await page.locator('#nutr-assigned-macro-plans').textContent(), /QA HIGH target/);
    assert.match(await page.locator('#nutr-assigned-macro-plans').textContent(), /HIGH Day/);
    await page.locator('#mt-day-type').selectOption('HIGH Day');
    await page.waitForFunction(() => document.getElementById('mt-plan-name').value === 'QA HIGH target');
    await page.locator('#mt-protein').fill('195');
    await page.locator('#mt-assign-btn').click();
    await page.waitForFunction(() => window.__writes.some(w => w.path.endsWith('/qa-high')));
    await page.waitForFunction(() => document.getElementById('mt-assign-btn').disabled === false);
    const saved = await page.evaluate(() => window.__writes.find(w => w.path.endsWith('/qa-high')).data);
    assert.equal(saved.dayType, 'HIGH Day');
    assert.equal(saved.protein, 195);
  } });

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.AUDIT_BROWSER || 'chrome', timeout: 20000 });
  const results = [];
  try {
    for (const width of (phase.includes('before') ? [390] : [390, 1366])) {
      for (const item of cases.filter(item => !process.env.AUDIT_CASE || process.env.AUDIT_CASE.split(',').includes(item.id))) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
        page.setDefaultTimeout(6000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        await page.addInitScript(mockFirebase);
        let error = null;
        try {
          await page.goto(base + '/' + item.file, { waitUntil: 'networkidle' });
          await item.run(page);
          assert.deepEqual(errors, [], 'uncaught browser errors');
        } catch (caught) { error = caught.message; }
        const screenshot = `${phase}-${item.id}-${width}.png`;
        await page.screenshot({ path: path.join(output, screenshot), fullPage: false });
        results.push({ id: item.id, file: item.file, width, status: error ? 'failed' : 'passed', error, consoleErrors: errors, screenshot });
        console.log(`${error ? 'FAIL' : 'PASS'} ${item.id} ${width}${error ? ': ' + error.split('\n')[0] : ''}`);
        await page.close();
      }
    }
    const report = { date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date()), phase, browser: browser.version(), isolation: process.env.AUDIT_CASE === 'audit-real-libraries' ? 'Firebase mocked; only pinned Chart.js/DOCX CDN scripts allowed; no production records accessed' : 'External requests blocked; Firebase mocked; no production records accessed', passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length, results };
    fs.writeFileSync(path.join(output, `${phase}-results.json`), JSON.stringify(report, null, 2) + '\n');
    process.exitCode = report.failed ? 1 : 0;
    console.log(`Evidence: ${output}`);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

