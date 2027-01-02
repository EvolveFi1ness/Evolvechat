// Dependency-free regression checks: node scripts/audit/verify.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const shared = read('shared.js');

function functionSource(file, name) {
  const source = read(file);
  const match = new RegExp('^(?:async )?function ' + name + '\\(', 'm').exec(source);
  assert.ok(match, name + ' exists');
  const firstLine = source.slice(match.index, source.indexOf('\n', match.index));
  try { new vm.Script('(' + firstLine + ')'); return firstLine; } catch (_) {}
  for (let end = source.indexOf('\n}', match.index); end !== -1; end = source.indexOf('\n}', end + 2)) {
    const candidate = source.slice(match.index, end + 2);
    try { new vm.Script('(' + candidate + ')'); return candidate; } catch (_) {}
  }
  throw new Error('Cannot extract ' + name);
}
function context(values = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, AbortController, window: {}, ...values });
  vm.runInContext(shared, ctx);
  return ctx;
}
function load(ctx, file, ...names) { names.forEach(name => vm.runInContext(functionSource(file, name), ctx)); }
function runScript(script, env = {}) {
  return execFileSync(process.execPath, [], { input: script, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
}

test('all inline scripts and project JavaScript pass node --check', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'evolve-check-'));
  try {
    for (const file of ['coach.html', 'index.html']) {
      let i = 0;
      for (const m of read(file).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (/\bsrc\s*=/.test(m[1]) || !m[2].trim()) continue;
        const name = path.join(temp, file + '-' + (++i) + '.js');
        fs.writeFileSync(name, m[2]);
        execFileSync(process.execPath, ['--check', name], { stdio: 'pipe' });
      }
    }
    for (const file of ['shared.js', 'sw.js', 'scripts/audit/verify.cjs', 'scripts/audit/browser.cjs', 'scripts/audit/run-browser.cjs', 'scripts/audit/feature-checks.cjs', 'scripts/audit/build-report.cjs', 'scripts/audit/usability-checks.cjs', 'scripts/audit/search-benchmark.cjs', 'scripts/audit/loading-checks.cjs', 'scripts/audit/visual-checks.cjs']) {
      execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' });
    }
  } finally { fs.rmSync(temp, { recursive: true }); }
});

test('flat and incline histories remain separate, including missing variant history', async () => {
  const docs = [
    { data: () => ({ completedAt: { seconds: 3 }, exercises: [{ name: 'Dumbbell Flat Bench Press', sets: [{ weight: 80, reps: 8 }] }] }) },
    { data: () => ({ completedAt: { seconds: 2 }, exercises: [{ name: 'Dumbbell Incline Bench Press', sets: [{ weight: 50, reps: 12 }] }] }) }
  ];
  const ctx = context({ currentUid: 'fixture', _patchPrevSetColumns() {}, _prefillLastNotes() {},
    window: { _buildLoggerToken: 1 }, db: { collection() { return this; }, doc() { return this; }, orderBy() { return this; }, limit() { return this; }, async get() { return { docs }; } } });
  load(ctx, 'index.html', '_prevSetLookup', '_refreshPrevSetMap');
  await ctx._refreshPrevSetMap({ exercises: [] }, 1);
  assert.deepEqual(Array.from(ctx._prevSetLookup('Dumbbell Flat Bench Press')), ['80 kg × 8']);
  assert.deepEqual(Array.from(ctx._prevSetLookup('Dumbbell Incline Bench Press')), ['50 kg × 12']);
  assert.equal(ctx._prevSetLookup('Dumbbell Decline Bench Press').length, 0);
  assert.equal(ctx._prevSetLookup('Dumbbell Bench Press').length, 0);
  assert.deepEqual(Array.from(ctx._prevSetLookup('  DUMBBELL  FLAT BENCH PRESS  ')), ['80 kg × 8']);
});

test('exercise IDs preserve legacy logs and survive renames without crossing IDs', async () => {
  const legacy = { name: 'Flat Bench Press', sets: [{ weight: 60, reps: 8 }] };
  const original = JSON.stringify(legacy);
  const ctx = context({ currentUid: 'fixture', _patchPrevSetColumns() {}, _prefillLastNotes() {}, window: { _buildLoggerToken: 1 },
    db: { collection() { return this; }, doc() { return this; }, orderBy() { return this; }, limit() { return this; },
      async get() { return { docs: [
        { data: () => ({ completedAt: { seconds: 3 }, exercises: [{ name: 'Incline Bench Press', exerciseId: 'incline-id', sets: [{ weight: 40, reps: 10 }] }] }) },
        { data: () => ({ completedAt: { seconds: 2 }, exercises: [legacy] }) }
      ] }; } } });
  load(ctx, 'index.html', '_prevSetLookup', '_refreshPrevSetMap');
  await ctx._refreshPrevSetMap({ exercises: [] }, 1);
  const id = ctx.getExerciseId(legacy);
  assert.equal(id, ctx.getExerciseId({ name: '  FLAT  Bench Press ' }));
  assert.notEqual(id, ctx.getExerciseId({ name: 'Incline Bench Press' }));
  assert.deepEqual(Array.from(ctx._prevSetLookup('Renamed flat press', id)), ['60 kg × 8']);
  assert.deepEqual(Array.from(ctx._prevSetLookup('Flat Bench Press', 'catalog-flat')), ['60 kg × 8']);
  assert.deepEqual(Array.from(ctx._prevSetLookup('Renamed incline', 'incline-id')), ['40 kg × 10']);
  assert.equal(ctx._prevSetLookup('Incline Bench Press', 'different-id').length, 0);
  assert.equal(JSON.stringify(legacy), original, 'reading history never rewrites old logs');
});

test('workout storage isolates accounts and preserves identified legacy drafts', () => {
  const values = new Map([['evolve_logger_2026-11-17', '{"weight":60}']]);
  const ctx = context({ currentUid: 'account-a', auth: { currentUser: { uid: 'account-a' } }, _legacyWorkoutOwnerUid: 'account-a',
    localStorage: { getItem: key => values.has(key) ? values.get(key) : null, setItem: (key, value) => values.set(key, value) } });
  load(ctx, 'index.html', '_workoutStorageKey', '_readWorkoutStorage');
  const aKey = ctx._workoutStorageKey('evolve_logger_2026-11-17');
  assert.equal(ctx._readWorkoutStorage(aKey), '{"weight":60}');
  assert.equal(values.get(aKey), '{"weight":60}', 'legacy data is copied to its proven owner');
  assert.equal(values.get('evolve_logger_2026-11-17'), '{"weight":60}', 'original legacy data is retained');
  ctx.currentUid = 'account-b'; ctx.auth.currentUser.uid = 'account-b';
  const bKey = ctx._workoutStorageKey('evolve_logger_2026-11-17');
  assert.notEqual(aKey, bKey);
  assert.equal(ctx._readWorkoutStorage(bKey), null);
  values.set(bKey, '{"weight":30}');
  ctx.currentUid = 'account-a'; ctx.auth.currentUser.uid = 'account-a';
  assert.equal(ctx._readWorkoutStorage(aKey), '{"weight":60}');
});

test('previous-set responses from an old account cannot patch the new account', async () => {
  let resolve; let patched = false;
  const ctx = context({ currentUid: 'account-a', auth: { currentUser: { uid: 'account-a' } },
    window: { _buildLoggerToken: 1 }, _patchPrevSetColumns() { patched = true; },
    db: { collection() { return this; }, doc() { return this; }, orderBy() { return this; }, limit() { return this; }, get() { return new Promise(done => { resolve = done; }); } } });
  load(ctx, 'index.html', '_refreshPrevSetMap');
  const pending = ctx._refreshPrevSetMap({}, 1);
  ctx.currentUid = 'account-b'; ctx.auth.currentUser.uid = 'account-b';
  resolve({ docs: [{ data: () => ({ completedAt: { seconds: 3 }, exercises: [{ name: 'Squat', sets: [{ weight: 60, reps: 8 }] }] }) }] });
  await pending;
  assert.equal(patched, false); assert.equal(ctx.window._prevSetMap, undefined);
});

test('calculator profile values use current weight and reject invalid profile fields', () => {
  const ctx = context(); load(ctx, 'coach.html', '_tdeeProfileStats');
  const values = ctx._tdeeProfileStats({ age: '35', heightCm: 175, weightKg: 90, currentWeightKg: 80, sex: 'Female' });
  assert.equal(values.weight, 80); assert.equal(values.age, 35); assert.equal(values.sex, 'female');
  const invalid = ctx._tdeeProfileStats({ age: -1, heightCm: 999, currentWeightKg: -5, weightKg: 75, sex: 'unknown' });
  assert.equal(invalid.age, null); assert.equal(invalid.height, null); assert.equal(invalid.sex, '');
  assert.equal(invalid.weight, 75, 'invalid current weight falls back to a valid baseline');
});

test('food database coalesces reads, separates URLs, validates data, and retries after failure', async () => {
  let calls = [];
  let fail = false;
  const ctx = context({ fetch: async url => {
    calls.push(url);
    if (fail) throw Error('offline');
    return { ok: true, json: async () => [{ food_name: url }, null] };
  }, console: { warn() {} } });
  vm.runInContext('_foodDbLoader._maxRetries = 0', ctx);
  const first = ctx.loadFoodDatabase('foods');
  assert.equal(ctx.isFoodDatabaseLoading(), true);
  assert.equal(ctx.loadFoodDatabase('foods'), first);
  assert.equal((await first).length, 1);
  assert.equal(ctx.isFoodDatabaseLoading(), false);
  await ctx.loadFoodDatabase('foods');
  assert.deepEqual(calls, ['foods']);
  assert.equal((await ctx.loadFoodDatabase('nutrition'))[0].food_name, 'nutrition');
  ctx.resetFoodDatabaseLoader();
  fail = true;
  assert.equal((await ctx.loadFoodDatabase('foods')).length, 0);
  fail = false;
  assert.equal((await ctx.loadFoodDatabase('foods'))[0].food_name, 'foods');
  assert.equal(calls.length, 4);
  ctx.resetFoodDatabaseLoader();
  ctx.fetch = async () => ({ ok: true, json: async () => ({ invalid: true }) });
  assert.equal((await ctx.loadFoodDatabase('bad')).length, 0);
  assert.equal(ctx.getFoodDatabaseSync(), null);
});

test('saved recent foods do not crash before the catalog has loaded', () => {
  const ctx = context({ NUTR_FOODS: null, nutrGetRecentNames: () => ['Chicken Breast, Grilled'] });
  load(ctx, 'index.html', 'nutrGetRecentFoods');
  assert.equal(ctx.nutrGetRecentFoods().length, 0);
  ctx.NUTR_FOODS = [{ food_name: 'Chicken Breast, Grilled' }];
  assert.equal(ctx.nutrGetRecentFoods()[0].food_name, 'Chicken Breast, Grilled');
});

test('food search matches words in any order, ranks results, and preserves food objects', () => {
  const ctx = context();
  const foods = [
    { food_name: 'Chicken Rice Bowl', category: 'Meals' },
    { food_name: 'Rice with Chicken', category: 'Meals' },
    { food_name: 'Chicken Breast', category: 'Poultry' },
    { food_name: 'Brown Rice', category: 'Grains' }
  ];
  const results = ctx.searchFoodCatalog(foods, ' rice CHICKEN ');
  assert.equal(results.length, 2);
  assert.equal(results[0], foods[0]);
  assert.equal(results[1], foods[1]);
  assert.equal(ctx.searchFoodCatalog(foods, 'poultry')[0], foods[2]);
  assert.equal(ctx.searchFoodCatalog(foods, 'chicken')[1], foods[2]);
  assert.equal(ctx.searchFoodCatalog(foods, ''), foods);
  foods[0].food_name = 'Tofu Rice Bowl';
  assert.equal(ctx.searchFoodCatalog(foods, 'rice chicken').length, 1);
});

test('a newer toast cancels the previous hide timer and announces status', () => {
  const timers = new Map(); let id = 0;
  const toast = { classList: { remove() {} }, setAttribute(k, v) { this[k] = v; } };
  const ctx = context({ document: { getElementById: () => toast },
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(id) { timers.delete(id); } });
  ctx.showAppToast('First', '', 3000);
  ctx.showAppToast('Second', 'error', 6000);
  assert.equal(timers.size, 1);
  assert.equal(toast.textContent, 'Second');
  assert.equal(toast['aria-live'], 'polite');
});

test('client text cannot break out of an HTML attribute', () => {
  const ctx = context();
  // A client-chosen first name aimed at aria-label="…" on the coach page.
  assert.equal(ctx.escapeHtml(`x" autofocus onfocus="alert(1)`), 'x&quot; autofocus onfocus=&quot;alert(1)');
  assert.equal(ctx.escapeHtml(`O'Neil <b>`), 'O&#39;Neil &lt;b&gt;');
  const handler = `selectNutrClient('u1',${ctx.escapeAttr(JSON.stringify(`a"b'c\\`))},this)`;
  assert.doesNotMatch(handler, /"/, 'no raw double quote inside onclick="…"');
});

test('photo due dates keep their local calendar day in UTC+8', () => {
  const script = shared + '\nif (localDateKey(new Date(2026, 9, 26)) !== "2026-10-26") process.exit(1);';
  runScript(script, { TZ: 'Asia/Singapore' });
  const ctx = context({ phIsoDate: () => '2026-10-26' });
  load(ctx, 'index.html', '_computeNextDue');
  const next = ctx._computeNextDue(1);
  assert.equal(next, '2026-11-09');
});

test('coach week keys start on the local Monday in UTC+8', () => {
  // A Wednesday must group under its Monday, not the UTC Sunday before it.
  const script = shared + '\n' + functionSource('coach.html', 'isoKeyForPeriod')
    + '\nif (isoKeyForPeriod({ isoDate: "2026-11-25" }, "week") !== "2026-11-23") process.exit(1);'
    + '\nif (localDateKey(new Date("2026-11-23T23:30:00Z")) !== "2026-11-24") process.exit(2);';
  runScript(script, { TZ: 'Asia/Manila' });
});

test('nutrition reads deduplicate by account and date without dropping a new day', async () => {
  const waits = [];
  const db = { collection() { return this; }, doc() { return this; }, where(field, op, value) {
    return { get: () => new Promise(resolve => waits.push({ field, value, resolve })) };
  } };
  const ctx = context({ db, currentUid: 'client', nutrFoodLogs: {}, NUTR_MEALS: ['Meal 1'] });
  vm.runInContext('const _nutrDayLoads = new Map();', ctx);
  load(ctx, 'index.html', 'nutrLoadDayLogs');
  const a = ctx.nutrLoadDayLogs('client', '2026-10-25');
  assert.equal(a, ctx.nutrLoadDayLogs('client', '2026-10-25'));
  const b = ctx.nutrLoadDayLogs('client', '2026-10-26');
  assert.equal(waits.length, 4);
  for (const wait of waits.slice(2)) wait.resolve({ docs: [] });
  await b;
  for (const wait of waits.slice(0, 2)) wait.resolve({ docs: [] });
  await a;
  assert.ok(ctx.nutrFoodLogs['2026-10-25']);
  assert.ok(ctx.nutrFoodLogs['2026-10-26']);
  const late = ctx.nutrLoadDayLogs('client', '2026-10-27');
  ctx.currentUid = 'another-client';
  for (const wait of waits.slice(4)) wait.resolve({ docs: [] });
  await late;
  assert.equal(ctx.nutrFoodLogs['2026-10-27'], undefined);
});

test('assigned foods respect the selected day even when it has no specific foods', () => {
  const nodes = { 'nutr-assigned-plan': {}, 'nutr-macro-chips': {} };
  const training = { dayType: 'Training Day', planName: 'Training target', calories: 2300 };
  const rest = { dayType: 'Rest Day', planName: 'Rest target', calories: 1900 };
  const ctx = context({ document: { getElementById: id => nodes[id] },
    nutrDateKey: () => 'today', nutrCurrentDate: new Date(), todayWorkout: null,
    NUTR_MEALS: ['Meal 1'], MEAL_ICONS: {}, nutrAllMacroPlans: [training, rest], nutrPlan: training,
    nutrFoodLogs: { today: { __assigned__: [
      { food_name: 'Training oats', dayType: 'Training Day', servingG: 100 },
      { food_name: 'Daily banana', dayType: '', servingG: 100 }
    ] } }, window: { _nutrDayTypeFilter: 'Rest Day' }
  });
  load(ctx, 'index.html', 'nutrActiveDayType', 'nutrPlanForDayType', 'renderNutrAssignedPlan');
  ctx.renderNutrAssignedPlan();
  assert.doesNotMatch(nodes['nutr-assigned-plan'].innerHTML, /Training oats|Training target/);
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /Daily banana/);
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /Rest target/);
  ctx.window._nutrDayTypeFilter = 'Training Day';
  ctx.renderNutrAssignedPlan();
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /Training oats/);
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /Daily banana/);
  ctx.nutrFoodLogs.today.__assigned__.push({ food_name: 'Rest rice', dayType: 'Rest Day', servingG: 100 });
  ctx.window._nutrDayTypeFilter = 'Rest Day';
  ctx.nutrAllMacroPlans = [training];
  ctx.renderNutrAssignedPlan();
  assert.doesNotMatch(nodes['nutr-assigned-plan'].innerHTML, /Training oats|Training target/);
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /Rest rice/);
  assert.equal(ctx.window._nutrDayTypeFilter, 'Rest Day');
  ctx.nutrFoodLogs.today.__assigned__ = [{ food_name: 'Training oats', dayType: 'Training Day', servingG: 100 }];
  ctx.renderNutrAssignedPlan();
  assert.match(nodes['nutr-assigned-plan'].innerHTML, /No foods assigned for this day type/);
  assert.equal(nodes['nutr-macro-chips'].innerHTML, '');
  ctx.nutrAllMacroPlans.push({ planName: 'Everyday target', dayType: '', calories: 2000 });
  assert.equal(ctx.nutrPlanForDayType('Rest Day').planName, 'Everyday target');
  ctx.nutrFoodLogs.today.__assigned__ = [{ food_name: 'Legacy daily food', servingG: 100 }];
  for (const day of ['Training Day', 'Rest Day']) {
    ctx.window._nutrDayTypeFilter = day;
    ctx.renderNutrAssignedPlan();
    assert.match(nodes['nutr-assigned-plan'].innerHTML, /Legacy daily food/);
  }
});

test('grams edits reject invalid input and scale from the last saved quantity', async () => {
  let writes = []; let exists = true;
  const nodes = { 'afg-food': { value: '-10', focus() {} }, 'afg-save-food': {} };
  const ctx = context({ document: { getElementById: id => nodes[id] }, showToast() {}, loadAssignedFoodsPanel() {},
    db: { collection() { return this; }, doc() { return this; },
      async get() { return { exists, data: () => ({ servingG: 80, calories: 200, protein_g: 20, carbs_g: 10, fat_g: 5 }) }; },
      async update(data) { writes.push(JSON.parse(JSON.stringify(data))); } } });
  load(ctx, 'coach.html', 'coachUpdateAssignedFoodGrams');
  for (const value of ['-10', '', 'Infinity', '0']) {
    nodes['afg-food'].value = value;
    await ctx.coachUpdateAssignedFoodGrams('client', 'food', 100);
  }
  assert.equal(writes.length, 0);
  nodes['afg-food'].value = '160';
  await ctx.coachUpdateAssignedFoodGrams('client', 'food', 100);
  assert.equal(writes[0].calories, 400);
  assert.equal(writes[0].protein_g, 40);
  exists = false;
  await ctx.coachUpdateAssignedFoodGrams('client', 'food', 100);
  assert.equal(nodes['afg-save-food'].disabled, false);
});

test('service worker serves cached assets offline without an unhandled background rejection', async () => {
  const handlers = {}; let fetched = 0; const puts = [];
  const ctx = vm.createContext({ URL, location: { origin: 'https://evolve.test' },
    self: { addEventListener: (name, fn) => { handlers[name] = fn; } },
    caches: { match: async () => 'cached', open: async () => ({ put: async (...args) => puts.push(args) }) },
    fetch: async () => { fetched++; throw Error('offline'); } });
  vm.runInContext(read('sw.js'), ctx);
  let response; let background;
  handlers.fetch({ request: { url: 'https://evolve.test/shared.js' },
    respondWith(promise) { response = promise; }, waitUntil(promise) { background = promise; } });
  assert.equal(await response, 'cached');
  await background;
  assert.equal(fetched, 1);
  ctx.fetch = async () => ({ ok: false });
  handlers.fetch({ request: { url: 'https://evolve.test/shared.js' },
    respondWith(promise) { response = promise; }, waitUntil(promise) { background = promise; } });
  await response; await background;
  assert.equal(puts.length, 0);
  ctx.fetch = async () => { fetched++; return { ok: true, clone() { return this; } }; };
  ctx.caches.match = async () => null;
  handlers.fetch({ request: { url: 'https://fonts.googleapis.com/css2?family=Inter' }, respondWith(promise) { response = promise; } });
  await response;
  assert.equal(fetched, 2);
});

test('offline coach routes keep the coach shell and activation preserves unrelated caches', async () => {
  const handlers = {}; const deleted = [];
  const ctx = vm.createContext({ URL, Response, location: { origin: 'https://evolve.test' },
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, clients: { claim() {} } },
    caches: { match: async key => key === './index.html' ? 'client-shell' : key === './coach.html' ? 'coach-shell' : null,
      keys: async () => ['evolve-v1', 'another-app-v1'], delete: async key => { deleted.push(key); } },
    fetch: async () => { throw Error('offline'); } });
  vm.runInContext(read('sw.js'), ctx);
  let pending;
  handlers.fetch({ request: { mode: 'navigate', url: 'https://evolve.test/Evolvechat/coach' }, respondWith(promise) { pending = promise; } });
  assert.equal(await pending, 'coach-shell');
  handlers.activate({ waitUntil(promise) { pending = promise; } });
  await pending;
  assert.deepEqual(deleted, ['evolve-v1']);
  ctx.caches.match = async () => null;
  handlers.fetch({ request: { mode: 'navigate', url: 'https://evolve.test/Evolvechat/coach' }, respondWith(promise) { pending = promise; } });
  assert.equal((await pending).status, 503, 'an uncached offline page returns a usable response');
});

test('bundled catalogs are cached on demand and release asset versions stay aligned', async () => {
  const handlers = {}; let fetched = 0; let cached = null; const installed = [];
  const response = { ok: true, clone() { return this; } };
  const ctx = vm.createContext({ URL, location: { origin: 'https://evolve.test' },
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting() {} },
    caches: { match: async () => cached, open: async () => ({
      put: async (_, res) => { cached = res; }, add: async url => { installed.push(url); }
    }) }, fetch: async () => { fetched++; return response; } });
  vm.runInContext(read('sw.js'), ctx);
  let pending;
  handlers.install({ waitUntil(promise) { pending = promise; } });
  await pending;
  assert.ok(!installed.some(url => url.startsWith('./data/')));
  for (const file of ['index.html', 'coach.html']) {
    for (const asset of ['shared.js', 'design-tokens.css', 'app-ui.css', ...(file === 'coach.html' ? ['coach-ui.css'] : [])]) {
      const versioned = read(file).match(new RegExp(asset.replace('.', '\\.') + '\\?v=\\d+'))[0];
      assert.ok(read('sw.js').includes(versioned), 'worker caches the current ' + asset);
    }
  }
  handlers.fetch({ request: { url: 'https://evolve.test/Evolvechat/data/foods.json' }, respondWith(promise) { pending = promise; } });
  assert.equal(await pending, response);
  assert.equal(fetched, 1);
  ctx.fetch = async () => { throw Error('offline'); };
  handlers.fetch({ request: { url: 'https://evolve.test/Evolvechat/data/foods.json' }, respondWith(promise) { pending = promise; } });
  assert.equal(await pending, response);
  assert.equal(fetched, 1);
  cached = null; ctx.fetch = async () => ({ ok: false });
  handlers.fetch({ request: { url: 'https://evolve.test/data/foods.json' }, respondWith(promise) { pending = promise; } });
  assert.equal((await pending).ok, false);
  assert.equal(cached, null, 'failed responses are not cached');
});

test('installed app theme and local entry assets match the current release', () => {
  const light = read('design-tokens.css').match(/--evolve-bg:\s*(#[0-9A-Fa-f]{6})/)[1];
  for (const file of ['manifest-client.json','manifest-coach.json']) {
    const manifest = JSON.parse(read(file));
    assert.equal(manifest.theme_color, light);
    assert.equal(manifest.background_color, light);
    for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, icon.src)));
  }
  for (const file of ['index.html', 'coach.html']) {
    assert.ok(read(file).includes('content="' + light + '"'));
  }
});

test('photo schedule reconciles real uploads without hiding missed cycles', () => {
 const ctx = context();
 const member = { photoUpdateDay: 3, photoUpdateStartDate: '2026-08-19', nextPhotoDue: '2026-08-19' };
 const status = (extra, latest = null, today = '2026-11-17') => ctx.photoScheduleStatus({ ...member, ...extra }, latest, today);
 assert.equal(status({}, '2026-11-16').nextDue, '2026-11-25');
 assert.equal(status({ lastPhotoSubmitted: '2026-11-16' }).daysLate, 0);
 assert.equal(status({}).daysLate, 90, 'genuinely missing photos remain overdue');
 assert.equal(status({}, '2026-11-05').daysLate, 6);
 assert.equal(status({}, '2026-11-11').nextDue, '2026-11-25', 'on-time upload advances one cycle');
 assert.equal(status({}, '2026-11-16', '2026-11-25').dueToday, true);
 assert.equal(status({}, '2027-01-01').daysLate, 90, 'future photo evidence is ignored');
 assert.equal(ctx.photoScheduleStatus({ photoUpdateDay: 3 }), null);
 assert.equal(ctx.photoScheduleStatus({ ...member, photoUpdateDay: 7 }), null);
 assert.equal(ctx.photoScheduleDate('2026-02-30'), null);
 assert.equal(ctx.firstPhotoScheduleDue(2, '2026-11-17'), '2026-12-01');
 assert.equal(ctx.firstPhotoScheduleDue(3, '2026-11-17'), '2026-12-02');
 for (const timezone of ['UTC', 'America/Los_Angeles', 'Asia/Manila']) {
  const script = shared + `\nconst s = photoScheduleStatus(${JSON.stringify(member)}, '2026-11-16', photoScheduleDate(new Date('2026-11-16T16:05:00Z'))); if (s.nextDue !== '2026-11-25' || s.daysLate !== 0) process.exit(1);`;
  runScript(script, { TZ: timezone });
 }
});

test('daily check-in accepts manual calories and macros and omits blank fields', () => {
 const ctx = context();
 const manual = ctx.buildDailyCheckin({
  date: '2026-11-17', calories: '2100', protein: '150', carbs: '240', fat: '70'
 });
 assert.equal(manual.ok, true);
 assert.deepEqual(JSON.parse(JSON.stringify(manual.data)), {
  date: '2026-11-17', dayType: '', calories: 2100, protein: 150, carbs: 240, fat: 70
 });
 assert.equal(ctx.buildDailyCheckin({ date: '2026-11-17', calories: '-1' }).ok, false);
 assert.equal(ctx.buildDailyCheckin({ date: '2026-11-17', protein: 'abc' }).ok, false);
 assert.equal(ctx.buildDailyCheckin({ date: '2026-11-17', steps: '8000', calories: '', protein: '' }).ok, true);
 const logOnly = ctx.buildDailyCheckin({ date: '2026-11-17', steps: '8000', calories: '', protein: '' });
 assert.deepEqual(JSON.parse(JSON.stringify(logOnly.data)), { date: '2026-11-17', dayType: '', steps: 8000 });
});

test('daily tracker lets manual macros override food logs field by field', () => {
 const ctx = context();
 const rows = ctx.dailyTrackerRows([
  { date: '2026-11-17', calories: 2100, protein: 150, carbs: 240, fat: 70, sleepHours: 7 },
  { date: '2026-11-16', calories: 1900 },
  { date: '2026-11-15', steps: 5000 }
 ], [
  { date: '2026-11-17', calories: 500, protein: 20, carbs: 60, fats: 10, sodium: 800 },
  { date: '2026-11-16', calories: 800, protein: 40, carbs: 80, fats: 20, sodium: 600 },
  { date: '2026-11-15', calories: 1000, protein: 50, carbs: 100, fats: 30, sodium: 500 }
 ], '2026-11-17');
 const full = rows.find(r => r.date === '2026-11-17');
 assert.equal(full.hasManualMacros, true);
 assert.equal(full.hasFoodLog, true);
 assert.deepEqual([full.calories, full.protein, full.carbs, full.fat], [2100, 150, 240, 70]);
 const partial = rows.find(r => r.date === '2026-11-16');
 assert.equal(partial.hasManualMacros, true);
 assert.deepEqual([partial.calories, partial.protein, partial.carbs, partial.fat], [1900, 40, 80, 20]);
 const logOnly = rows.find(r => r.date === '2026-11-15');
 assert.equal(logOnly.hasManualMacros, false);
 assert.deepEqual([logOnly.calories, logOnly.protein, logOnly.carbs, logOnly.fat], [1000, 50, 100, 30]);
});

test('weekly macro averages include manual check-in days without food logs', () => {
 const ctx = context();
 const rows = ctx.dailyTrackerRows([
  { date: '2026-11-17', calories: 2100, protein: 150, carbs: 240, fat: 70 },
  { date: '2026-11-16', steps: 9000 }
 ], [
  { date: '2026-11-15', calories: 1800, protein: 120, carbs: 200, fats: 60 }
 ], '2026-11-17');
 const avg = ctx.dailyWeeklyAverages(rows, '2026-11-17');
 assert.equal(avg.days, 3);
 assert.equal(avg.calories, 1950);
 assert.equal(avg.protein, 135);
 assert.equal(avg.carbs, 220);
 assert.equal(avg.fat, 65);
 const partialRows = ctx.dailyTrackerRows([{ date: '2026-11-17', calories: 1500 }], [], '2026-11-17');
 assert.equal(partialRows[0].calories, 1500);
 assert.equal(partialRows[0].protein, null, 'missing manual macros stay blank, not zero');
 assert.equal(partialRows[0].carbs, null);
 assert.equal(partialRows[0].fat, null);
 const partialAvg = ctx.dailyWeeklyAverages(partialRows, '2026-11-17');
 assert.equal(partialAvg.calories, 1500);
 assert.equal(partialAvg.protein, null, 'missing manual macros do not pull averages toward zero');
 assert.equal(partialAvg.carbs, null);
 assert.equal(partialAvg.fat, null);
});

test('daily check-in and history open first on Home, not Progress', () => {
 const html = read('index.html');
 const homeStart = html.indexOf('<div id="tab-home-panel"');
 const progressStart = html.indexOf('<div id="tab-progress-panel"');
 const nutritionStart = html.indexOf('<div id="tab-nutrition-panel"');
 assert.ok(homeStart > 0 && progressStart > homeStart && nutritionStart > progressStart, 'main client panels exist in order');
 const homeMarkup = html.slice(homeStart, progressStart);
 const progressMarkup = html.slice(progressStart, nutritionStart);
 assert.match(homeMarkup, /^<div id="tab-home-panel"[^>]*>\s*<div class="greeting-section">/, 'Home opens with the greeting');
 const homeOrder = ['class="quick-actions"', 'class="stat-strip"', '<div id="home-daily-checkin">', '<div class="home-training">'].map(marker => homeMarkup.indexOf(marker));
 assert.ok(homeOrder.every((idx, i) => idx > 0 && (i === 0 || idx > homeOrder[i - 1])), 'check-in wrapper sits below the greeting, quick actions and stats');
 assert.ok(homeMarkup.includes('id="nutr-daily-checkin"'), 'check-in card lives on Home');
 assert.ok(homeMarkup.includes('id="nutr-checkin-history"'), 'check-in history lives on Home');
 assert.ok(!progressMarkup.includes('id="nutr-daily-checkin"'), 'Progress no longer owns the check-in card');
 assert.ok(!progressMarkup.includes('id="nutr-checkin-history"'), 'Progress no longer owns check-in history');
 assert.match(homeMarkup, /class="quick-action-btn" onclick="setTab\('home'\)" aria-label="Check in"/, 'Home check-in shortcut stays on Home');
 const setTab = functionSource('index.html', 'setTab');
 assert.match(setTab, /if \(tab==='home'\)\s*\{[^}]*loadDailyCheckinProgress\(\)/, 'Home loads the daily check-in');
 assert.doesNotMatch(setTab, /if \(tab==='progress'\)[^\n]*loadDailyCheckinProgress/, 'Progress does not load the daily check-in');
 assert.match(functionSource('index.html', 'loadDailyCheckinProgress'), /_currentClientTab === 'home'/, 'the check-in renders on Home');
 assert.match(functionSource('index.html', 'openDailyCheckinHistoryDate'), /setTab\('home'\)/, 'opening history keeps the client on Home');
 assert.match(html, /onclick="setTab\('home'\)"[^>]*>Daily check-in on Home/, 'the Nutrition shortcut points to Home');
 assert.doesNotMatch(html, /Daily check-in in Progress/, 'stale Progress wording is gone');
 assert.match(read('app-ui.css'), /#tab-home-panel > #home-daily-checkin \{[^}]*grid-column: 1 \/ -1/, 'check-in spans the Home layout');
});

test('portal update content is role-specific, plain, and remembered per version', () => {
 const ctx = context();
 const client = ctx.portalUpdateContent('client');
 const coach = ctx.portalUpdateContent('coach');
 assert.ok(client && coach, 'both roles have update content');
 assert.match(client.title, /what's new/i);
 assert.match(coach.title, /what's new/i);
 assert.ok(client.items.some(item => /calories and macros/i.test(item.title) && /Daily Check-in/.test(item.body) && /food log/i.test(item.body)), 'clients are told they can type their own calories and macros');
 assert.ok(client.items.some(item => /Check-in history/i.test(item.title) && /Open Home/.test(item.body) && !/Progress/.test(item.body)), 'clients are told the check-in is on Home');
 assert.ok(coach.items.some(item => /Daily Tracker/i.test(item.title) && /7-day averages/i.test(item.body)), 'coaches are told about the Daily Tracker');
 assert.ok(coach.items.some(item => /manually/i.test(item.body)), 'coaches are told manual entries are marked');
 assert.doesNotMatch(JSON.stringify({ client, coach }), /[\u2013\u2014]/, 'update copy uses plain punctuation');
 assert.equal(ctx.portalUpdateContent('unknown'), null, 'unknown roles get no popup');
 const store = {
  value: {},
  getItem(key) { return Object.prototype.hasOwnProperty.call(this.value, key) ? this.value[key] : null; },
  setItem(key, value) { this.value[key] = value; }
 };
 assert.equal(ctx.portalUpdateSeen('client', store), false, 'fresh browsers see the update');
 ctx.markPortalUpdateSeen('client', store);
 assert.equal(ctx.portalUpdateSeen('client', store), true, 'dismissing remembers the current update');
 assert.equal(ctx.portalUpdateSeen('coach', store), false, 'dismissing the client update does not hide the coach update');
 ctx.markPortalUpdateSeen('coach', store);
 assert.equal(ctx.portalUpdateSeen('coach', store), true);
 store.value = {};
 store.value['evolve_portal_update_seen:client'] = '2026-12-01';
 assert.equal(ctx.portalUpdateSeen('client', store), false, 'a new update shows again after the version changes');
 const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
 assert.equal(ctx.portalUpdateSeen('client', blocked), false, 'blocked storage does not hide the update or crash');
 ctx.markPortalUpdateSeen('client', blocked);
});

test('coach exercise compare matches safely, computes deltas, and escapes client text', () => {
 const classes = new Set();
 const attrs = { 'data-compare-id': 'ex-cmp-1', 'data-ex-name': '<img src=x onerror=alert(1)>', 'data-ex-id': 'ex-flat', 'data-log-ms': '2000' };
 const panel = { hidden: true, innerHTML: '' };
 const btn = {
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
  setAttribute(k, v) { attrs[k] = String(v); },
  classList: { add(c) { classes.add(c); }, remove(c) { classes.delete(c); }, contains(c) { return classes.has(c); } }
 };
 const ctx = context({
  currentModalUid: 'client-1',
  _getWorkoutsRaw: () => ({}),
  _normalizeExName: s => String(s || '').toLowerCase().trim(),
  document: { getElementById(id) { return id === 'ex-cmp-1' ? panel : null; } },
  _checkinWlCache: {
   'client-1': [
    { completedAt: { seconds: 2 }, exercises: [{ exerciseId: 'ex-flat', name: '<img src=x onerror=alert(1)>', sets: [{ done: true, weight: 80, reps: 8, weightUnit: 'kg' }] }] },
    { completedAt: { seconds: 1 }, exercises: [{ exerciseId: 'ex-flat', name: 'Renamed Flat Press', sets: [{ done: true, weight: 70, reps: 8, weightUnit: 'kg' }] }] },
    { completedAt: { seconds: 1 }, exercises: [{ exerciseId: 'ex-incline', name: '<img src=x onerror=alert(1)>', sets: [{ done: true, weight: 50, reps: 10, weightUnit: 'kg' }] }] }
   ]
  }
 });
 ctx.window = ctx;
 load(ctx, 'coach.html', 'fmtDate', '_coachLogTimeMs', '_coachExerciseMatches', 'coachLogExerciseHeading', 'buildSumExDetail');
 const toggleMatch = read('coach.html').match(/window\.toggleExerciseCompare\s*=\s*function\([\s\S]*?\n\};/);
 assert.ok(toggleMatch, 'toggleExerciseCompare exists');
 vm.runInContext(toggleMatch[0], ctx);
 assert.equal(ctx._coachExerciseMatches({ exerciseId: 'ex-flat', name: 'A' }, { exerciseId: 'ex-flat', name: 'B' }), true);
 assert.equal(ctx._coachExerciseMatches({ exerciseId: 'ex-flat', name: 'Flat' }, { exerciseId: 'ex-incline', name: 'Flat' }), false);
 assert.equal(ctx._coachExerciseMatches({ name: '  Flat  Press ' }, { name: 'flat press' }), true);
 ctx.toggleExerciseCompare(btn);
 assert.equal(panel.hidden, false);
 assert.equal(attrs['aria-expanded'], 'true');
 assert.equal(classes.has('is-active'), true);
 assert.match(panel.innerHTML, /Previous sessions \(2\)/, 'only the 2 matching ex-flat sessions are compared');
 assert.match(panel.innerHTML, /Best: \+10 kg vs prev<\/span>/);
 assert.match(panel.innerHTML, /Volume: \+80 kg vs prev<\/span>/);
 assert.doesNotMatch(panel.innerHTML, /50 kg/, 'different exerciseId with same name is excluded');
 assert.doesNotMatch(panel.innerHTML, /<img/i, 'client text is escaped');
 ctx.toggleExerciseCompare(btn);
 assert.equal(panel.hidden, true);
 assert.equal(attrs['aria-expanded'], 'false');
 assert.equal(classes.has('is-active'), false);
});
