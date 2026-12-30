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
  execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'Asia/Singapore' } });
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
  execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: 'Asia/Manila' } });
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
  for (const day of ['Training Day', 'Rest Day', 'HIGH Day']) {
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
  execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: timezone } });
 }
});

test('daily check-in keeps only clean in-range values', () => {
 const ctx = context();
 const saved = ctx.buildDailyCheckin({
  date: '2026-12-27', dayType: 'Training Day', weightUnit: 'lb',
  morningWeight: '160.4', steps: '8450', cardioMinutes: '20', sleepHours: '7.5',
  waterLiters: '3', addedSaltG: '1.5', notes: '  Legs felt strong <b>today</b>  '
 });
 assert.equal(saved.ok, true);
 assert.deepEqual(JSON.parse(JSON.stringify(saved.data)), {
  date: '2026-12-27', dayType: 'Training Day', weightUnit: 'lb',
  morningWeight: 160.4, steps: 8450, cardioMinutes: 20, sleepHours: 7.5,
  waterLiters: 3, addedSaltG: 1.5, notes: 'Legs felt strong <b>today</b>'
 });
 assert.ok(saved.data.notes.includes('<b>'), 'notes are stored as written and escaped when rendered');
 const partial = ctx.buildDailyCheckin({ date: '2026-12-27', dayType: 'HIGH', morningWeight: '', steps: '0', notes: '' });
 assert.equal(partial.ok, true);
 assert.deepEqual(JSON.parse(JSON.stringify(partial.data)), { date: '2026-12-27', dayType: '', steps: 0 });
 const highDay = ctx.buildDailyCheckin({ date: '2026-12-27', dayType: 'HIGH Day', steps: '12000' });
 assert.equal(highDay.ok, true);
 assert.equal(highDay.data.dayType, 'HIGH Day', 'HIGH day is a valid day type');
 const restDay = ctx.buildDailyCheckin({ date: '2026-12-27', dayType: 'Rest Day', steps: '100' });
 assert.equal(restDay.data.dayType, 'Rest Day');
 const rounded = ctx.buildDailyCheckin({ date: '2026-12-27', morningWeight: '70', steps: '12.6', sleepHours: '7.25', waterLiters: '2.56', addedSaltG: '0.75', weightUnit: 'stone', notes: 'x'.repeat(700) });
 assert.equal(rounded.data.steps, 13);
 assert.equal(rounded.data.sleepHours, 7.3);
 assert.equal(rounded.data.waterLiters, 2.6);
 assert.equal(rounded.data.addedSaltG, 0.8);
 assert.equal(rounded.data.weightUnit, 'kg', 'unknown weight units fall back to kg');
 assert.equal(rounded.data.notes.length, 500);
 assert.equal(JSON.parse(JSON.stringify(ctx.buildDailyCheckin({ date: '2026-12-27', notes: '<script>\u0000</script>' }).data)).notes, '<script></script>');
 for (const [input, error] of [
  [{ date: '2026-12-27' }, /at least one/i],
  [{ date: '2026-02-30', steps: '100' }, /date/i],
  [{ date: '2026-12-27', steps: 'lots' }, /Steps/i],
  [{ date: '2026-12-27', steps: '-5' }, /Steps/i],
  [{ date: '2026-12-27', steps: '200001' }, /Steps/i],
  [{ date: '2026-12-27', sleepHours: '25' }, /Sleep/i],
  [{ date: '2026-12-27', waterLiters: '21' }, /Water/i],
  [{ date: '2026-12-27', addedSaltG: '101' }, /salt/i],
  [{ date: '2026-12-27', morningWeight: '0' }, /weight/i],
  [{ date: '2026-12-27', cardioMinutes: '1441' }, /Cardio/i]
 ]) {
  const result = ctx.buildDailyCheckin(input);
  assert.equal(result.ok, false, JSON.stringify(input));
  assert.match(result.error, error);
 }
});

test('daily targets follow the selected day type and food totals match the food log', () => {
 const ctx = context();
 const plans = [
  { dayType: '', calories: 2000, protein: 150, carbs: 200, fats: 60, stepGoal: 8000 },
  { dayType: 'Training Day', calories: 2300, protein: 170, carbs: 260, fats: 60, stepGoal: 10000, sleepGoal: 7.5, waterGoal: 3.5, saltGoal: 2 },
  { dayType: 'Rest Day', calories: 1900, protein: 160, carbs: 170, fats: 60, sleepGoal: 8 },
  { dayType: 'HIGH Day', calories: 2700, protein: 190, carbs: 300, fats: 65, stepGoal: 12000 }
 ];
 const train = ctx.dailyTargetsFor(plans, 'Training Day');
 assert.equal(train.calories, 2300); assert.equal(train.protein, 170); assert.equal(train.stepGoal, 10000);
 assert.equal(train.sleepGoal, 7.5); assert.equal(train.waterGoal, 3.5); assert.equal(train.saltGoal, 2);
 const rest = ctx.dailyTargetsFor(plans, 'Rest Day');
 assert.equal(rest.calories, 1900); assert.equal(rest.sleepGoal, 8);
 assert.equal(rest.waterGoal, 0); assert.equal(rest.saltGoal, 0); assert.equal(rest.stepGoal, 0);
 const high = ctx.dailyTargetsFor(plans, 'HIGH Day');
 assert.equal(high.calories, 2700); assert.equal(high.protein, 190); assert.equal(high.stepGoal, 12000);
 assert.equal(high.sleepGoal, 0);
 assert.equal(ctx.dailyTargetsFor([{ calories: 2000, protein: 150 }], 'Training Day').calories, 2000, 'a plan with no day type covers both days');
 assert.equal(ctx.dailyTargetsFor([{ calories: 2000, protein: 150 }], 'HIGH Day').calories, 2000, 'an all-days plan also covers HIGH day');
 assert.equal(ctx.dailyTargetsFor([{ dayType: 'HIGH Day', calories: 2700 }, { calories: 2000 }], 'HIGH Day').calories, 2700, 'exact HIGH day plan wins over all-days');
 assert.equal(ctx.dailyTargetsFor([{ dayType: 'HIGH Day', calories: 2700 }], 'Cardio').calories, 2700, 'unknown day type falls back to the first plan');
 assert.equal(ctx.dailyTargetsFor([{ dayType: 'HIGH Day', calories: 2700 }], 'Rest Day').calories, 0, 'a missing exact and all-days plan returns empty targets');
 assert.equal(ctx.dailyTargetsFor([{ dayType: 'Rest Day', calories: 1800 }, { dayType: 'Training Day', calories: 2200 }], 'Training Day').calories, 2200);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.dailyTargetsFor([], 'Training Day'))),
  { calories: 0, protein: 0, carbs: 0, fats: 0, stepGoal: 0, sleepGoal: 0, waterGoal: 0, saltGoal: 0 });
 const totals = ctx.dailyFoodTotals([
  { calories: 500, protein_g: 40, carbs_g: 50, fat_g: 12, sodium_mg: 800 },
  { calories: 300, protein: 20, carbs: 30, fats: 8 },
  { assignedByCoach: true, calories: 999, protein_g: 99, carbs_g: 99, fat_g: 99 },
  { totalCalories: 100, totalProtein: 5, totalCarbs: 10, totalFat: 2, sodium: 200 }
 ]);
 assert.deepEqual(JSON.parse(JSON.stringify(totals)), { calories: 900, protein: 65, carbs: 90, fat: 22, sodiumMg: 1000, count: 3 });
});

test('daily tracker rows merge food totals and average the last seven days', () => {
 const ctx = context();
 const checkins = [
  { id: '2026-12-27', date: '2026-12-27', dayType: 'Training Day', morningWeight: 72, steps: 8000, sleepHours: 7, waterLiters: 3, addedSaltG: 1, cardioMinutes: 20, notes: '<img src=x onerror=alert(1)>' },
  { id: '2026-12-26', dayType: 'Rest Day', morningWeight: 72.4, steps: 4000, sleepHours: 8, waterLiters: 2 },
  { id: '2026-12-20', date: '2026-12-20', steps: 99999, sleepHours: 1 },
  { id: '2026-12-10', date: '2026-12-10', steps: 50000 },
  { id: 'bad-id', date: 'not-a-date', steps: 1 }
 ];
 const meals = [
  { date: '2026-12-27', calories: 1000, protein_g: 80, carbs_g: 100, fat_g: 30 },
  { date: '2026-12-27', calories: 900, protein_g: 70, carbs_g: 90, fat_g: 25, sodium_mg: 600 },
  { date: '2026-12-27', assignedByCoach: true, calories: 5000 },
  { date: '2026-12-25', calories: 1800, protein: 140, carbs: 180, fats: 55 },
  { date: 'not-a-date', calories: 5000 }
 ];
 const rows = ctx.dailyTrackerRows(checkins, meals, '2026-12-27');
 assert.deepEqual(Array.from(rows, r => r.date), ['2026-12-27', '2026-12-26', '2026-12-25', '2026-12-20', '2026-12-10']);
 const today = rows[0];
 assert.equal(today.checkedIn, true);
 assert.equal(today.calories, 1900); assert.equal(today.protein, 150); assert.equal(today.carbs, 190); assert.equal(today.fat, 55); assert.equal(today.sodiumMg, 600);
 assert.equal(today.morningWeight, 72); assert.equal(today.cardioMinutes, 20); assert.equal(today.notes, '<img src=x onerror=alert(1)>');
 const restDay = rows[1];
 assert.equal(restDay.dayType, 'Rest Day'); assert.equal(restDay.checkedIn, true);
 const highRows = ctx.dailyTrackerRows([
  { date: '2026-12-27', dayType: 'HIGH Day', steps: 12000 },
  { date: '2026-12-26', dayType: 'HIGH', steps: 100 }
 ], [], '2026-12-27');
 assert.equal(highRows[0].dayType, 'HIGH Day', 'tracker rows keep HIGH day');
 assert.equal(highRows[1].dayType, '', 'unknown day types are cleared');
 assert.equal(restDay.calories, 0, 'a check-in without meals counts as zero logged food');
 assert.equal(restDay.cardioMinutes, null, 'unfilled metrics stay empty instead of becoming zero');
 assert.equal(restDay.hasFoodLog, false, 'a check-in without meals is not a food-log day');
 assert.equal(rows[0].hasFoodLog, true);
 const foodOnly = rows[2];
 assert.equal(foodOnly.checkedIn, false); assert.equal(foodOnly.calories, 1800); assert.equal(foodOnly.morningWeight, null); assert.equal(foodOnly.steps, null);
 assert.equal(foodOnly.hasFoodLog, true);
 const avg = ctx.dailyWeeklyAverages(rows, '2026-12-27');
 assert.equal(avg.days, 3, 'rolling window is today plus the six days before it');
 assert.equal(avg.morningWeight, 72.2);
 assert.equal(avg.steps, 6000);
 assert.equal(avg.sleepHours, 7.5);
 assert.equal(avg.waterLiters, 2.5);
 assert.equal(avg.addedSaltG, 1);
 assert.equal(avg.cardioMinutes, 20);
 assert.equal(avg.calories, 1850);
 assert.equal(avg.protein, 145);
 assert.equal(avg.carbs, 185);
 assert.equal(avg.fat, 55);
 const empty = ctx.dailyWeeklyAverages([], '2026-12-27');
 assert.equal(empty.days, 0);
 assert.equal(empty.morningWeight, null);
 assert.equal(empty.calories, null);
 assert.equal(ctx.dailyWeeklyAverages(rows, 'invalid'), null);
 const checkinsOnly = ctx.dailyTrackerRows([
  { date: '2026-12-27', steps: 10000, sleepHours: 7 },
  { date: '2026-12-26', steps: 8000 }
 ], [], '2026-12-27');
 const noFood = ctx.dailyWeeklyAverages(checkinsOnly, '2026-12-27');
 assert.equal(noFood.steps, 9000);
 assert.equal(noFood.days, 2);
 ['calories', 'protein', 'carbs', 'fat'].forEach(key => assert.equal(noFood[key], null, 'food averages stay empty when no food was logged'));
 const zeroFood = ctx.dailyWeeklyAverages(ctx.dailyTrackerRows(
  [{ date: '2026-12-27', steps: 5000 }],
  [{ date: '2026-12-27', calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }],
  '2026-12-27'
 ), '2026-12-27');
 assert.equal(zeroFood.calories, 0, 'a logged zero-calorie day still counts as a food-log day');
 assert.equal(zeroFood.protein, 0);
});

test('daily tracker groups entries into seven-day weeks with their own averages', () => {
 const ctx = context();
 const today = '2026-12-27';
 const checkins = [
  { date: '2026-12-27', morningWeight: 70, steps: 7000, sleepHours: 8 },
  { date: '2026-12-21', morningWeight: 71, steps: 3000, sleepHours: 6 },
  { date: '2026-12-20', morningWeight: 72, steps: 1000, sleepHours: 5 },
  { date: '2026-12-14', morningWeight: 73, steps: 2000, sleepHours: 7 },
  { date: '2026-12-13', morningWeight: 74, steps: 500 },
  { date: '2026-11-30', morningWeight: 75, steps: 9000, sleepHours: 4 },
  { date: '2026-11-20', steps: 100 }
 ];
 const meals = [
  { date: '2026-12-27', calories: 2000, protein_g: 150 },
  { date: '2026-12-21', calories: 2500, protein_g: 180 },
  { date: '2026-12-14', calories: 1500, protein_g: 120 }
 ];
 const rows = ctx.dailyTrackerRows(checkins, meals, today);
 const weeks = ctx.dailyTrackerWeeks(rows, today);
 assert.deepEqual(Array.from(weeks, w => w.index), [0, 1, 2, 3, 5], 'empty seven-day stretches are left out');
 assert.deepEqual(Array.from(weeks, w => [w.startDate, w.endDate, w.days]), [
  ['2026-12-21', '2026-12-27', 2],
  ['2026-12-14', '2026-12-20', 2],
  ['2026-12-07', '2026-12-13', 1],
  ['2026-11-30', '2026-12-06', 1],
  ['2026-11-16', '2026-11-22', 1]
 ]);
 assert.deepEqual(Array.from(weeks[0].rows, r => r.date), ['2026-12-27', '2026-12-21'], 'a block boundary stays in its own week');
 const first = JSON.parse(JSON.stringify(weeks[0].average));
 const top = JSON.parse(JSON.stringify(ctx.dailyWeeklyAverages(rows, today)));
 assert.deepEqual(first, top, 'the newest block matches the rolling 7-day average');
 assert.equal(first.morningWeight, 70.5);
 assert.equal(first.steps, 5000);
 assert.equal(first.sleepHours, 7);
 assert.equal(first.calories, 2250, 'food averages include only days with food logs inside that week');
 assert.equal(first.protein, 165);
 const second = weeks[1].average;
 assert.equal(second.morningWeight, 72.5); assert.equal(second.steps, 1500); assert.equal(second.sleepHours, 6);
 assert.equal(second.calories, 1500, 'each week averages its own food days'); assert.equal(second.protein, 120);
 const third = weeks[2].average;
 assert.equal(third.steps, 500); assert.equal(third.sleepHours, null); assert.equal(third.calories, null, 'a week with no food logs shows no food average');
 const fourth = weeks[3].average;
 assert.equal(fourth.steps, 9000); assert.equal(fourth.sleepHours, 4); assert.equal(fourth.morningWeight, 75);
 const last = weeks[4].average;
 assert.equal(last.steps, 100); assert.equal(last.morningWeight, null);
 assert.equal(weeks[4].startDate, '2026-11-16');
 assert.deepEqual(Array.from(ctx.dailyTrackerWeeks([], today)), []);
 assert.deepEqual(Array.from(ctx.dailyTrackerWeeks(rows, 'invalid')), []);
 const withBad = rows.concat([{ date: 'not-a-date', steps: 999 }]);
 assert.equal(ctx.dailyTrackerWeeks(withBad, today).length, 5, 'rows with invalid dates are ignored');
});
