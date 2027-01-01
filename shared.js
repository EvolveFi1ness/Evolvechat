/* shared.js — Pure utility functions shared between index.html and coach.html
   Loaded via <script src="shared.js"> before inline scripts in both files. */

function exerciseHistoryKey(name) {
 return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// Deterministic IDs also identify old name-only logs without database rewrites.
function getExerciseId(ex) {
 return ex.exerciseId || 'ex-v1:' + encodeURIComponent(exerciseHistoryKey(ex.name));
}

function escapeHtml(s) {
  // Quotes too: callers put this inside attributes (aria-label="…"). Zero stays "0".
  return String(s === 0 ? 0 : s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/\n/g,'<br>');
}

function escapeAttr(s) {
  return String(s === 0 ? 0 : s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// Both apps use the embedded exercise map only if JSON cannot be loaded.
function _loadWorkoutsEmbeddedFallback() {
 return new Promise((resolve) => {
  if (window._WORKOUTS_EMBEDDED) { resolve(window._WORKOUTS_EMBEDDED); return; }
  const s = document.createElement('script');
  s.src = 'data/workouts.js';
  s.onload = () => resolve(window._WORKOUTS_EMBEDDED || {});
  s.onerror = () => resolve({});
  document.head.appendChild(s);
 });
}

// Reuse normalized search text and rank into buckets instead of cloning and
// sorting the entire catalog on each keystroke. Results retain the food objects.
const _foodSearchIndex = new WeakMap();
function searchFoodCatalog(foods, query) {
 const normalized = String(query || '').trim().toLowerCase();
 if (!normalized) return foods;
 const tokens = normalized.split(/\s+/);
 const ranked = [[], [], []];
 foods.forEach(food => {
  if (!food) return;
  const rawName = food.food_name || '';
  const rawCategory = food.category || '';
  let entry = _foodSearchIndex.get(food);
  if (!entry || entry.rawName !== rawName || entry.rawCategory !== rawCategory) {
   const name = rawName.toLowerCase();
   entry = { rawName, rawCategory, name, text: name + ' ' + rawCategory.toLowerCase(), words: name.split(/[,\s]+/) };
   _foodSearchIndex.set(food, entry);
  }
  if (!tokens.every(token => entry.text.includes(token))) return;
  const bucket = entry.name.startsWith(normalized) ? 0 : tokens.every(token => entry.words.some(word => word.startsWith(token))) ? 1 : 2;
  ranked[bucket].push(food);
 });
 return ranked[0].concat(ranked[1], ranked[2]);
}

function sanitizeInput(raw, maxLen) {
  let s = String(raw ?? '');
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '');
  s = s.trim();
  if (maxLen) s = s.slice(0, maxLen);
  return s;
}

function getSanitizedValue(id, maxLen) {
  const el = document.getElementById(id);
  return el ? sanitizeInput(el.value, maxLen) : '';
}

const _rateLimitState = {};
function rateLimited(key, minIntervalMs, message) {
  const now = Date.now();
  const last = _rateLimitState[key] || 0;
  if (now - last < minIntervalMs) {
    if (message && typeof showToast === 'function') showToast(message, 'error');
    return true;
  }
  _rateLimitState[key] = now;
  return false;
}

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch(e) {
    console.warn('localStorage.setItem failed for "' + key + '":', e.message);
    return false;
  }
}

// Format a calendar Date without converting local midnight to the previous UTC day.
function localDateKey(date) {
 return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

let _appToastTimer = null;
function showAppToast(message, type, duration) {
 const toast = document.getElementById('toast');
 if (!toast) return;
 clearTimeout(_appToastTimer);
 toast.setAttribute('role', 'status');
 toast.setAttribute('aria-live', 'polite');
 toast.setAttribute('aria-atomic', 'true');
 toast.textContent = message;
 toast.className = 'toast' + (type ? ' ' + type : '') + ' show';
 _appToastTimer = setTimeout(() => toast.classList.remove('show'), duration);
}

let _appConfirmPending = false;
function showConfirmDialog(opts) {
 opts = opts || {};
 // A repeated tap must not queue a second destructive operation.
 if (_appConfirmPending) return Promise.resolve(false);
 _appConfirmPending = true;
 let dialog = document.getElementById('app-confirm-dialog');
 if (!dialog) {
  dialog = document.createElement('dialog');
  dialog.id = 'app-confirm-dialog';
  dialog.className = 'ev-confirm';
  dialog.setAttribute('aria-labelledby', 'ev-confirm-title');
  dialog.setAttribute('aria-describedby', 'ev-confirm-message');
  dialog.innerHTML = '<h2 id="ev-confirm-title"></h2><p id="ev-confirm-message"></p><div class="ev-confirm-actions"><button type="button" data-action="cancel">Cancel</button><button type="button" data-action="confirm">Confirm</button></div>';
  document.body.appendChild(dialog);
 }
 const previousFocus = document.activeElement;
 const cancel = dialog.querySelector('[data-action="cancel"]');
 const confirm = dialog.querySelector('[data-action="confirm"]');
 dialog.querySelector('h2').textContent = opts.title || 'Confirm action';
 dialog.querySelector('p').textContent = opts.message || '';
 cancel.textContent = opts.cancelText || 'Cancel';
 confirm.textContent = opts.confirmText || 'Confirm';
 confirm.classList.toggle('ev-confirm-danger', !!opts.danger);
 return new Promise(resolve => {
  function finish(result) {
   dialog.removeEventListener('cancel', onCancel);
   dialog.removeEventListener('close', onClose);
   dialog.removeEventListener('click', onClick);
   dialog.removeEventListener('keydown', onKey);
   dialog.close();
   _appConfirmPending = false;
   if (previousFocus && previousFocus.isConnected) previousFocus.focus();
   resolve(result);
  }
  function onCancel(event) { event.preventDefault(); finish(false); }
  function onClose() { if (!dialog.open) finish(false); }
  function onKey(event) {
   if (event.key !== 'Tab') return;
   if (event.shiftKey && document.activeElement === cancel) {
    event.preventDefault(); confirm.focus();
   } else if (!event.shiftKey && document.activeElement === confirm) {
    event.preventDefault(); cancel.focus();
   }
  }
  function onClick(event) {
   if (event.target === confirm) finish(true);
   else if (event.target === cancel) finish(false);
  }
  dialog.addEventListener('cancel', onCancel);
  dialog.addEventListener('close', onClose);
  dialog.addEventListener('click', onClick);
  dialog.addEventListener('keydown', onKey);
  dialog.showModal();
  cancel.focus();
 });
}

const PORTAL_UPDATE_ID = '2027-01-01';
const PORTAL_UPDATE_STORAGE_PREFIX = 'evolve_portal_update_seen';
const PORTAL_UPDATES = Object.freeze({
 client: {
  title: "What's new for you",
  intro: 'Here is what changed in your portal.',
  items: [
   { title: 'Type your own calories and macros', body: 'In Daily Check-in, enter your own totals. Leave a field blank and your food log still fills it in.' },
   { title: 'Workout focus mode', body: 'Fold each exercise, use the plus and minus buttons for sets, and see what you lifted last time.' },
   { title: 'Check-in history', body: 'Open Progress to see your daily check-in and past entries.' }
  ]
 },
 coach: {
  title: "What's new for coaches",
  intro: 'Here is what changed in your portal.',
  items: [
   { title: 'Daily Tracker', body: "Open a client's Daily Tracker to see check-ins, targets, and 7-day averages." },
   { title: 'Manual entries are marked', body: 'When a client types calories or macros, the tracker shows the values were entered manually.' },
   { title: 'Faster food editing', body: 'Tap an assigned food to change the amount or remove it.' }
  ]
 }
});
let _portalUpdateOpen = false;

function portalUpdateContent(role) {
 const update = PORTAL_UPDATES[role];
 if (!update) return null;
 return {
  title: update.title,
  intro: update.intro,
  items: update.items.map(item => ({ title: item.title, body: item.body }))
 };
}

function _portalUpdateStorageKey(role) {
 return PORTAL_UPDATE_STORAGE_PREFIX + ':' + role;
}

function portalUpdateSeen(role, storage) {
 if (!PORTAL_UPDATES[role]) return true;
 try {
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  return !!store && store.getItem(_portalUpdateStorageKey(role)) === PORTAL_UPDATE_ID;
 } catch(e) { return false; }
}

function markPortalUpdateSeen(role, storage) {
 if (!PORTAL_UPDATES[role]) return;
 try {
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (store) store.setItem(_portalUpdateStorageKey(role), PORTAL_UPDATE_ID);
 } catch(e) {}
}

function maybeShowPortalUpdate(role) {
 const content = portalUpdateContent(role);
 if (!content || _portalUpdateOpen || portalUpdateSeen(role)) return false;
 if (typeof document === 'undefined' || !document.body) return false;
 const appVisible = document.body.classList.contains('app-ready') || !!document.querySelector('#screen-home.active');
 if (!appVisible) return false;
 let dialog = document.getElementById('portal-update-dialog');
 if (!dialog) {
  dialog = document.createElement('dialog');
  dialog.id = 'portal-update-dialog';
  dialog.className = 'ev-update';
  dialog.setAttribute('aria-labelledby', 'portal-update-title');
  dialog.setAttribute('aria-describedby', 'portal-update-intro');
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
   if (event.key !== 'Tab') return;
   const focusables = dialog.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
   if (!focusables.length) { event.preventDefault(); return; }
   const first = focusables[0];
   const last = focusables[focusables.length - 1];
   const active = document.activeElement;
   if (event.shiftKey && (active === first || !dialog.contains(active))) {
    event.preventDefault();
    last.focus();
   } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
    event.preventDefault();
    first.focus();
   }
  });
  dialog.addEventListener('close', () => {
   _portalUpdateOpen = false;
   if (dialog.dataset.role) markPortalUpdateSeen(dialog.dataset.role);
  });
  document.body.appendChild(dialog);
 }
 dialog.dataset.role = role;
 const items = content.items.map(item =>
  '<li class="ev-update-item"><strong class="ev-update-item-title">' + escapeHtml(item.title) +
  '</strong><span class="ev-update-item-body">' + escapeHtml(item.body) + '</span></li>'
 ).join('');
 dialog.innerHTML =
  '<h2 id="portal-update-title" class="ev-update-title">' + escapeHtml(content.title) + '</h2>' +
  '<p id="portal-update-intro" class="ev-update-intro">' + escapeHtml(content.intro) + '</p>' +
  '<ul class="ev-update-list">' + items + '</ul>' +
  '<div class="ev-update-actions"><button type="button" class="ev-update-dismiss">Got it</button></div>';
 const dismiss = dialog.querySelector('.ev-update-dismiss');
 dismiss.addEventListener('click', () => dialog.close());
 const previousFocus = document.activeElement;
 dialog.addEventListener('close', () => {
  if (previousFocus && previousFocus.isConnected && previousFocus.getClientRects().length && typeof previousFocus.focus === 'function') previousFocus.focus();
 }, { once: true });
 _portalUpdateOpen = true;
 if (typeof dialog.showModal === 'function') dialog.showModal();
 else dialog.setAttribute('open', '');
 dismiss.focus();
 return true;
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
   (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function recentlyDismissed(dismissKey, dismissDays) {
  try {
   var t = localStorage.getItem(dismissKey);
   if (!t) return false;
   return (Date.now() - parseInt(t, 10)) < dismissDays * 24 * 60 * 60 * 1000;
  } catch(e) { return false; }
}

function showBanner(dismissKey, dismissDays) {
  if (isStandalone() || recentlyDismissed(dismissKey, dismissDays)) return;
  var b = document.getElementById('a2hs-banner');
  if (b) b.classList.add('show');
}

function a2hsDismiss(dismissKey) {
  var b = document.getElementById('a2hs-banner');
  if (b) b.classList.remove('show');
  try { localStorage.setItem(dismissKey, String(Date.now())); } catch(e) {}
}

function a2hsCloseIosSheet() {
 var sheet = document.getElementById('a2hs-ios-backdrop');
 if (sheet) sheet.classList.remove('show');
}

// ═══════════════════════════════════════════════════════════════
// EXERCISE PRESCRIPTION HELPERS
// Shared by the coach builder (coach.html) and the client logger
// (index.html). Prescriptions are stored as structured fields plus a
// human display string:
//
//   { sets:2, minReps:12, maxReps:15, rir:3, note:'…',
//     target:'2 × 12–15 · RIR 3' }
//
// `target` is what every display renders verbatim, so old and new docs
// look identical everywhere. Structured fields drive logger prefill.
// ═══════════════════════════════════════════════════════════════

/**
 * Parse a legacy prescription string ('4x8', '4×8', '2x12-15', '3×12/leg').
 * Returns { sets, minReps, maxReps } or null when unparseable.
 */
function parsePrescriptionTarget(str) {
  if (!str) return null;
  const m = String(str).match(/(\d+)\s*[×x]\s*(\d+)(?:\s*[–—-]\s*(\d+))?/);
  if (!m) return null;
  const sets = parseInt(m[1], 10);
  const minReps = parseInt(m[2], 10);
  let maxReps = m[3] ? parseInt(m[3], 10) : minReps;
  if (!(sets > 0) || !(minReps > 0)) return null;
  if (!(maxReps >= minReps)) maxReps = minReps;
  return { sets, minReps, maxReps };
}

/**
 * Format a prescription display string: '2 × 12–15 · RIR 3', '3 × 10'.
 */
function formatPrescription(p) {
  p = p || {};
  const sets = Math.min(99, Math.max(1, parseInt(p.sets, 10) || 3));
  const min = Math.min(999, Math.max(1, parseInt(p.minReps, 10) || parseInt(p.reps, 10) || 10));
  let max = parseInt(p.maxReps, 10);
  if (!(max >= min)) max = min;
  max = Math.min(999, max);
  let s = sets + ' × ' + min + (max > min ? '–' + max : '');
  const rir = parseInt(p.rir, 10) || 0;
  if (rir > 0) s += ' · RIR ' + Math.min(10, rir);
  return s;
}

/**
 * Normalize any exercise (new or legacy) to structured prescription
 * values, falling back to parsing `target`, then to defaults.
 * Never throws; always returns { sets, minReps, maxReps, rir, note }.
 */
function normalizeExercisePrescription(ex) {
  ex = ex || {};
  let parsed = null;
  try { parsed = parsePrescriptionTarget(ex.target); } catch (e) { parsed = null; }
  const sets = (ex.sets > 0) ? Math.min(99, ex.sets)
    : (parsed ? parsed.sets : 3);
  const minReps = (ex.minReps > 0) ? Math.min(999, ex.minReps)
    : (parsed ? parsed.minReps : 10);
  const maxReps = (ex.maxReps >= minReps) ? Math.min(999, ex.maxReps)
    : (parsed && parsed.maxReps >= minReps ? parsed.maxReps : minReps);
  const rir = (ex.rir > 0) ? Math.min(10, ex.rir) : 0;
  return { sets, minReps, maxReps, rir, note: ex.note || '' };
}

// ═══════════════════════════════════════════════════════════════
// SHARED FOOD DATABASE LOADER
// Single point of entry for loading food data. Prevents duplicate
// fetches and provides retry capability.
// ═══════════════════════════════════════════════════════════════

const _foodDbLoader = {
 _entries: new Map(),
 _lastUrl: null,
 _maxRetries: 2
};

/**
 * Load the food database. Returns a promise that resolves to the food array.
 * @param {string} url - The URL to fetch the food database from
 * @returns {Promise<Array>}
 */
function loadFoodDatabase(url) {
 _foodDbLoader._lastUrl = url;
 let entry = _foodDbLoader._entries.get(url);
 if (!entry) {
  entry = { cache: null, promise: null };
  _foodDbLoader._entries.set(url, entry);
 }
 if (entry.cache) return Promise.resolve(entry.cache);
 if (entry.promise) return entry.promise;
 entry.promise = (async () => {
  for (let attempt = 0; attempt <= _foodDbLoader._maxRetries; attempt++) {
   const controller = new AbortController();
   const timeout = setTimeout(() => controller.abort(), 10000);
   try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || !data.length) throw new Error('Food database is empty or invalid');
    entry.cache = data.filter(f => f && typeof f.food_name === 'string');
    if (!entry.cache.length) { entry.cache = null; throw new Error('Food database contains no foods'); }
    return entry.cache;
   } catch(err) {
    console.warn(`Food database load attempt ${attempt + 1} failed:`, err.message);
    if (attempt < _foodDbLoader._maxRetries) {
     await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
   } finally {
    clearTimeout(timeout);
   }
  }
  // Do not cache a failed load: reopening search should retry after reconnection.
  return [];
 })().finally(() => { entry.promise = null; });
 return entry.promise;
}

/**
 * Get the food database synchronously if loaded, or null if still loading.
 * @returns {Array|null}
 */
function getFoodDatabaseSync() {
 return _foodDbLoader._entries.get(_foodDbLoader._lastUrl)?.cache || null;
}

/**
 * Check if the food database is currently loading.
 * @returns {boolean}
 */
function isFoodDatabaseLoading() {
 return !!_foodDbLoader._entries.get(_foodDbLoader._lastUrl)?.promise;
}

/**
 * Reset the food database loader (for testing or forced reload).
 */
function resetFoodDatabaseLoader() {
 _foodDbLoader._entries.clear();
 _foodDbLoader._lastUrl = null;
}

// Photo schedules use Philippine calendar days, independent of the device timezone.
function photoScheduleDate(value) {
 if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
 }
 if (!value) return null;
 const date = value.toDate ? value.toDate() : value instanceof Date ? value : new Date(value);
 return Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : null;
}
function firstPhotoScheduleDue(day, today = photoScheduleDate(new Date())) {
 if (!Number.isInteger(day) || day < 0 || day > 6 || !photoScheduleDate(today)) return null;
 const date = new Date(today + 'T00:00:00Z');
 date.setUTCDate(date.getUTCDate() + 14 + (day - date.getUTCDay() + 7) % 7);
 return date.toISOString().slice(0, 10);
}
function photoScheduleStatus(member, latestPhoto, today = photoScheduleDate(new Date())) {
 const day = member.photoUpdateDay;
 if (!Number.isInteger(day) || day < 0 || day > 6 || !photoScheduleDate(today)) return null;
 const start = photoScheduleDate(member.photoUpdateStartDate);
 const stored = photoScheduleDate(member.nextPhotoDue);
 if (!start && !stored) return null;
 const dayNumber = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;
 let due = dayNumber(stored && (!start || stored >= start) ? stored : start);
 const weekday = new Date(due * 86400000).getUTCDay();
 due += (day - weekday + 7) % 7;
 const submitted = [photoScheduleDate(member.lastPhotoSubmitted), photoScheduleDate(latestPhoto)].filter(date => date && date <= today).sort().pop();
 if (submitted && dayNumber(submitted) >= due) due += (Math.floor((dayNumber(submitted) - due) / 14) + 1) * 14;
 const daysLate = Math.max(0, dayNumber(today) - due);
 return { day, nextDue: new Date(due * 86400000).toISOString().slice(0, 10), daysLate, dueToday: due === dayNumber(today) };
}
// ── DAILY TRACKER HELPERS ────────────────────────────────────────
// Shared by the client's daily check-in (index.html) and the coach's
// Daily Tracker table (coach.html). Kept pure so verify.cjs can test them.

function dailyCheckinDate(value) {
 if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
 const date = new Date(value + 'T00:00:00Z');
 return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

const DAILY_CHECKIN_FIELDS = [
 { key: 'morningWeight', label: 'Morning weight', min: 0.1, max: 500, decimals: 1, exclusiveMin: true },
 { key: 'steps', label: 'Steps', min: 0, max: 200000, decimals: 0 },
 { key: 'cardioMinutes', label: 'Cardio minutes', min: 0, max: 1440, decimals: 0 },
 { key: 'sleepHours', label: 'Sleep hours', min: 0, max: 24, decimals: 1 },
 { key: 'waterLiters', label: 'Water liters', min: 0, max: 20, decimals: 1 },
 { key: 'addedSaltG', label: 'Added salt grams', min: 0, max: 100, decimals: 1 },
 { key: 'calories', label: 'Calories', min: 0, max: 20000, decimals: 0 },
 { key: 'protein', label: 'Protein', min: 0, max: 2000, decimals: 0 },
 { key: 'carbs', label: 'Carbs', min: 0, max: 2000, decimals: 0 },
 { key: 'fat', label: 'Fat', min: 0, max: 1000, decimals: 0 }
];

function _dailyNum(value) {
 if (value === '' || value === null || value === undefined) return null;
 const n = typeof value === 'number' ? value : Number(String(value).trim());
 return Number.isFinite(n) ? n : NaN;
}

// Day types a client can pick and a coach can target: TD, NTD and HIGH.
const DAILY_DAY_TYPES = ['Training Day', 'Rest Day', 'HIGH Day'];
function dailyDayType(value) {
 return DAILY_DAY_TYPES.indexOf(value) !== -1 ? value : '';
}

// Validate and clean one client check-in. Blank fields are omitted so the
// coach table can tell "not filled in" apart from a logged zero.
function buildDailyCheckin(input) {
 input = input || {};
 const date = dailyCheckinDate(input.date);
 if (!date) return { ok: false, error: 'Invalid check-in date.' };
 const dayType = dailyDayType(input.dayType);
 const data = { date, dayType };
 let filled = 0;
 for (const field of DAILY_CHECKIN_FIELDS) {
  const n = _dailyNum(input[field.key]);
  if (n === null) continue;
  if (Number.isNaN(n)) return { ok: false, error: field.label + ' must be a number.' };
  if (n < 0 || (field.exclusiveMin && n < field.min)) {
   return { ok: false, error: field.label + (field.exclusiveMin ? ' must be greater than 0.' : ' cannot be negative.') };
  }
  if (n > field.max) return { ok: false, error: field.label + ' must be ' + field.max.toLocaleString('en-US') + ' or less.' };
  if (field.key === 'morningWeight') data.weightUnit = input.weightUnit === 'lb' ? 'lb' : 'kg';
  const factor = Math.pow(10, field.decimals);
  data[field.key] = Math.round(n * factor) / factor;
  filled++;
 }
 const notes = sanitizeInput(input.notes, 500);
 if (notes) { data.notes = notes; filled++; }
 if (!filled) return { ok: false, error: 'Enter at least one check-in value.' };
 return { ok: true, data };
}

// Convert Firestore Timestamp, Date, ISO string, or epoch ms to ms (or null).
function dailyTimestampMs(value) {
 if (value === null || value === undefined || value === '') return null;
 if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
 if (value instanceof Date) {
  const ms = value.getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
 }
 if (typeof value === 'object') {
  if (typeof value.toMillis === 'function') {
   const ms = value.toMillis();
   return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  if (Number.isFinite(Number(value.seconds))) {
   const ms = Number(value.seconds) * 1000 + Math.round((Number(value.nanoseconds) || 0) / 1e6);
   return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
 }
 if (typeof value === 'string') {
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
 }
 return null;
}

// Return human-readable field labels that changed between two check-ins.
function dailyCheckinDiff(prev, next) {
 prev = prev || {};
 next = next || {};
 const changed = [];
 if (dailyDayType(prev.dayType) !== dailyDayType(next.dayType)) changed.push('Day type');
 for (const field of DAILY_CHECKIN_FIELDS) {
  const a = _dailyNum(prev[field.key]);
  const b = _dailyNum(next[field.key]);
  const na = (a !== null && Number.isFinite(a)) ? Math.round(a * Math.pow(10, field.decimals)) / Math.pow(10, field.decimals) : null;
  const nb = (b !== null && Number.isFinite(b)) ? Math.round(b * Math.pow(10, field.decimals)) / Math.pow(10, field.decimals) : null;
  const unitChanged = field.key === 'morningWeight' && na !== null && nb !== null
   && ((prev.weightUnit === 'lb' ? 'lb' : 'kg') !== (next.weightUnit === 'lb' ? 'lb' : 'kg'));
  if (na !== nb || unitChanged) changed.push(field.label);
 }
 if (sanitizeInput(prev.notes, 500) !== sanitizeInput(next.notes, 500)) changed.push('Notes');
 return changed;
}

// Totals for one day's food-log entries. Coach-assigned items the client has
// not eaten yet are skipped, matching nutrGetDayTotals in index.html.
function dailyFoodTotals(entries) {
 let calories = 0, protein = 0, carbs = 0, fat = 0, sodiumMg = 0, count = 0;
 const pick = (item, keys) => {
  for (const key of keys) {
   if (item[key] === undefined || item[key] === null || item[key] === '') continue;
   const n = Number(item[key]);
   if (Number.isFinite(n)) return n;
  }
  return 0;
 };
 (Array.isArray(entries) ? entries : []).forEach(item => {
  if (!item || item.assignedByCoach === true) return;
  calories += pick(item, ['calories', 'totalCalories']);
  protein  += pick(item, ['protein_g', 'protein', 'totalProtein']);
  carbs    += pick(item, ['carbs_g', 'carbs', 'totalCarbs']);
  fat      += pick(item, ['fat_g', 'fats', 'totalFat']);
  sodiumMg += pick(item, ['sodium_mg', 'sodium']);
  count++;
 });
 return { calories: Math.round(calories), protein: Math.round(protein), carbs: Math.round(carbs), fat: Math.round(fat), sodiumMg: Math.round(sodiumMg), count };
}

// Pick the coach's targets for a day type: exact day type, then an all-days
// plan, then whatever plan exists. Missing goals come back as 0.
function dailyTargetsFor(plans, dayType) {
 const list = (Array.isArray(plans) ? plans : []).filter(Boolean);
 const type = dailyDayType(dayType);
 let plan = null;
 if (type) {
  plan = list.find(p => p.dayType === type) || list.find(p => !p.dayType) || null;
 } else {
  plan = list.find(p => !p.dayType) || list[0] || null;
 }
 const n = v => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
 const p = plan || {};
 return {
  calories: n(p.calories), protein: n(p.protein), carbs: n(p.carbs), fats: n(p.fats),
  stepGoal: n(p.stepGoal), sleepGoal: n(p.sleepGoal), waterGoal: n(p.waterGoal), saltGoal: n(p.saltGoal)
 };
}

const DAILY_AVERAGE_METRICS = [
 ['steps', 0], ['cardioMinutes', 0], ['sleepHours', 1],
 ['waterLiters', 1], ['addedSaltG', 1], ['calories', 0, true], ['protein', 0, true], ['carbs', 0, true], ['fat', 0, true]
];

function _dailyShiftDate(dateKey, days) {
 return new Date(Date.parse(dateKey + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

// Rolling seven-day averages (today plus the six days before it). Metrics a
// client did not fill in stay null and are left out of that average. Macro
// totals are averaged only over days that have food-log entries or manually
// entered macros, so a check-in-only day never pulls the average toward zero.
function dailyWeeklyAverages(entries, todayKey) {
 const end = dailyCheckinDate(todayKey);
 if (!end) return null;
 const start = _dailyShiftDate(end, -6);
 const rows = (Array.isArray(entries) ? entries : []).filter(r => r && dailyCheckinDate(r.date) && r.date >= start && r.date <= end);
 const result = { days: rows.length, startDate: start, endDate: end, morningWeight: null, weightUnit: 'kg' };
 for (const [key, decimals, macroOnly] of DAILY_AVERAGE_METRICS) {
  let sum = 0, n = 0;
  rows.forEach(r => {
   if (macroOnly && r.hasFoodLog !== true && r.hasManualMacros !== true) return;
   if (typeof r[key] === 'number' && Number.isFinite(r[key])) { sum += r[key]; n++; }
  });
  const factor = Math.pow(10, decimals);
  result[key] = n ? Math.round(sum / n * factor) / factor : null;
 }
 // Weight is averaged only across rows saved in the same unit as the newest
 // weighed entry, so switching kg/lb never mixes units in one average.
 const weighed = rows.filter(r => typeof r.morningWeight === 'number' && Number.isFinite(r.morningWeight))
  .sort((a, b) => String(b.date).localeCompare(String(a.date)));
 if (weighed.length) {
  result.weightUnit = weighed[0].weightUnit === 'lb' ? 'lb' : 'kg';
  const sameUnit = weighed.filter(r => (r.weightUnit === 'lb' ? 'lb' : 'kg') === result.weightUnit);
  result.morningWeight = Math.round(sameUnit.reduce((sum, r) => sum + r.morningWeight, 0) / sameUnit.length * 10) / 10;
 }
 return result;
}

// Merge check-ins and food-log entries into one row per calendar day,
// newest first. Manual macros on a check-in override the food log field by
// field; any macro left blank on the check-in still comes from the food log.
function dailyTrackerRows(checkins, mealEntries, todayKey) {
 const byDate = {};
 const ensure = date => {
  if (!byDate[date]) byDate[date] = {
   date, dayType: '', weightUnit: 'kg', morningWeight: null, steps: null, cardioMinutes: null,
   sleepHours: null, waterLiters: null, addedSaltG: null, notes: '', checkedIn: false,
   editedAtMs: null, editCount: 0, editedFields: [],
   hasFoodLog: false, hasManualMacros: false, manualMacroFields: [],
   calories: null, protein: null, carbs: null, fat: null, sodiumMg: 0
  };
  return byDate[date];
 };
 (Array.isArray(checkins) ? checkins : []).forEach(entry => {
  if (!entry) return;
  const date = dailyCheckinDate(entry.date) || dailyCheckinDate(entry.id);
  if (!date) return;
  const row = ensure(date);
  row.checkedIn = true;
  row.dayType = dailyDayType(entry.dayType);
  row.weightUnit = entry.weightUnit === 'lb' ? 'lb' : 'kg';
  ['morningWeight', 'steps', 'cardioMinutes', 'sleepHours', 'waterLiters', 'addedSaltG'].forEach(key => {
   const n = _dailyNum(entry[key]);
   if (n !== null && Number.isFinite(n)) row[key] = n;
  });
  ['calories', 'protein', 'carbs', 'fat'].forEach(key => {
   const n = _dailyNum(entry[key]);
   if (n !== null && Number.isFinite(n)) {
    row[key] = n;
    row.hasManualMacros = true;
    if (!row.manualMacroFields.includes(key)) row.manualMacroFields.push(key);
   }
  });
  if (typeof entry.notes === 'string') row.notes = entry.notes;
  const createdMs = dailyTimestampMs(entry.createdAt);
  const updatedMs = dailyTimestampMs(entry.updatedAt);
  const inferredEditedMs = createdMs && updatedMs > createdMs + 1000 ? updatedMs : null;
  const editedMs = dailyTimestampMs(entry.editedAt) || dailyTimestampMs(entry.editedAtMs) || inferredEditedMs;
  const editCount = Number.isFinite(Number(entry.editCount)) && Number(entry.editCount) > 0 ? Math.floor(Number(entry.editCount)) : (editedMs ? 1 : 0);
  row.editedAtMs = editedMs;
  row.editCount = editCount;
  row.editedFields = Array.isArray(entry.editedFields) ? entry.editedFields.filter(s => typeof s === 'string' && s.trim()).slice(0, 10) : [];
 });
 const mealsByDate = {};
 (Array.isArray(mealEntries) ? mealEntries : []).forEach(item => {
  if (!item || item.assignedByCoach === true) return;
  const date = dailyCheckinDate(item.date);
  if (!date) return;
  (mealsByDate[date] = mealsByDate[date] || []).push(item);
 });
 Object.keys(mealsByDate).forEach(date => {
  const totals = dailyFoodTotals(mealsByDate[date]);
  const row = ensure(date);
  row.hasFoodLog = true;
  ['calories', 'protein', 'carbs', 'fat'].forEach(key => {
   if (!row.manualMacroFields.includes(key)) row[key] = totals[key];
  });
  row.sodiumMg = totals.sodiumMg;
 });
 return Object.keys(byDate).sort().reverse().map(date => byDate[date]);
}

// Group tracker rows into seven-day periods counted back from today: the
// latest period is today plus the six days before it, the next is the seven
// days before that, and so on. Every period gets its own average, and periods
// with no entries are left out. Newest period first.
function dailyTrackerWeeks(entries, todayKey) {
 const end = dailyCheckinDate(todayKey);
 if (!end) return [];
 const rows = (Array.isArray(entries) ? entries : []).filter(r => r && dailyCheckinDate(r.date));
 if (!rows.length) return [];
 const endTime = Date.parse(end + 'T00:00:00Z');
 const groups = {};
 rows.forEach(r => {
  const daysAgo = Math.round((endTime - Date.parse(r.date + 'T00:00:00Z')) / 86400000);
  const index = Math.max(0, Math.floor(daysAgo / 7));
  (groups[index] = groups[index] || []).push(r);
 });
 return Object.keys(groups).map(Number).sort((a, b) => a - b).map(index => {
  const blockEnd = _dailyShiftDate(end, -7 * index);
  const blockStart = _dailyShiftDate(blockEnd, -6);
  const blockRows = groups[index].slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { index, startDate: blockStart, endDate: blockEnd, days: blockRows.length, rows: blockRows, average: dailyWeeklyAverages(blockRows, blockEnd) };
 });
}
