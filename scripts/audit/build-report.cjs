const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, 'evidence', '2026-10-27');
const result = JSON.parse(fs.readFileSync(path.join(dir, 'after-results.json'), 'utf8'));
const bugs = [
  ['client-edit-before-search', 'Logged-food editor crashes before food search is opened', 'Opening an existing meal with a cold catalog called .find on null. The editor now scales the stored log directly and works without downloading the catalog.'],
  ['client-edit-scaled-macros', 'Edited food calories and macros are incorrect', 'A 50g meal containing 100 kcal still showed 100 kcal when increased to 100g. Preview and save now share the same calculation, scaling from the last stored serving rather than the catalog serving size.'],
  ['client-edit-invalid-quantity', 'Negative food amounts can be saved', 'The editor accepted a negative number and persisted negative grams/macros. Save now rejects empty, non-finite, zero, negative, and rounded-to-zero quantities; positive decimal grams are retained.'],
  ['client-custom-food-without-catalog', 'Custom food creation reports an error after saving', 'Saving while the catalog was unloaded wrote the food, then failed on .some(null). The existing null-safe catalog merge now handles the local update, avoiding a misleading failure and duplicate retry.'],
  ['coach-close-during-assignment', 'Closing a pending assignment reports a false failure', 'The successful write read the mutable selected-food variable after the coach closed the panel. Assignment now retains the originally selected food and does not close a different food panel opened meanwhile.'],
  ['coach-macro-edit-button-state', 'Macro edit leaves the wrong action on the reset form', 'After updating a plan the form cleared its edit state but the button still said Update Macros. The final label now follows the current edit state.'],
  ['client-workout-prescription-edit', 'Existing exercise set and rep changes are ignored', 'The builder compared only exercise names, so changing sets/reps had no effect. It now compares the full prescription and preserves coach metadata. Logger state is reconciled to the new set count while retaining entered weights and reps.'],
  ['client-workout-fresh-start', 'Unavailable workout thumbnail triggers a script error', 'The generated image error handler contained malformed inline JavaScript and referenced an unavailable variable. It now reveals a pre-rendered fallback safely when the thumbnail cannot load.'],
  ['client-workout-reopen', 'Workout builder disappears after reopening quickly', 'An earlier close-animation timer hid a newly opened builder. Opening and closing now cancel the pending close timer. Reopening and changing reps are included in the workout edit regression.'],
  ['client-exercise-name-quotes', 'Exercise preview breaks for apostrophes in names', 'HTML escaping inside a JavaScript string did not protect names such as Farmer\'s Walk. The preview reads a data attribute instead of interpolating the name into inline JavaScript.']
];
const beforeName = id => id === 'client-exercise-name-quotes' ? `quotes-before-${id}-390.png` : `before-${id}-390.png`;
const afterName = id => `after-${id === 'client-workout-reopen' ? 'client-workout-prescription-edit' : id}-390.png`;
const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
for (const [id] of bugs) {
  for (const name of [beforeName(id), afterName(id)]) if (!fs.existsSync(path.join(dir, name))) throw Error('Missing screenshot: ' + name);
}
const gallery = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evolve Playwright evidence — 27 October 2026</title>
<style>body{margin:0;background:#f4f4f2;color:#202020;font:16px/1.6 system-ui,sans-serif}main{max-width:1050px;margin:auto;padding:32px 20px}h1{line-height:1.2}section{margin:36px 0;padding:24px;background:white;border:1px solid #d5d5d1;border-radius:12px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{display:block;width:100%;max-width:390px;height:auto;border:1px solid #ddd;border-radius:8px}figcaption{font-weight:700;margin:12px 0}a{color:#174ba1}p{max-width:78ch}.status{background:#e6f3e9;border:1px solid #7eaa88;padding:12px 16px;border-radius:8px}code{font-size:14px}@media(max-width:620px){.pair{grid-template-columns:1fr}section{padding:16px}}</style>
<main><h1>Evolve: browser bugs and repairs</h1><p>27 October 2026 · Chrome ${escape(result.browser)} · 390px phone and 1366px desktop layouts.</p><p class="status">${result.passed}/${result.results.length} expanded workflow cases passed after fixes. ${result.failed} failed. Ten distinct bugs repaired.</p>
<p>These are unedited screenshots from real Playwright browser runs against local app files. Firebase reads/writes use isolated fixtures and external traffic is blocked. No real client records were changed. Images open at full size when clicked.</p>
${bugs.map(([id, title, description], i) => `<section><h2>${i + 1}. ${escape(title)}</h2><p>${escape(description)}</p><div class="pair"><figure><figcaption>Before — reproduced bug</figcaption><a href="${beforeName(id)}"><img src="${beforeName(id)}" alt="Before: ${escape(title)}" loading="lazy"></a></figure><figure><figcaption>After — verified repair</figcaption><a href="${afterName(id)}"><img src="${afterName(id)}" alt="After: ${escape(title)}" loading="lazy"></a></figure></div></section>`).join('\n')}
<section><h2>Test boundaries</h2><p>Passing fixtures prove the tested UI behavior and submitted payloads. They do not prove deployed authentication, Firestore permissions, Storage uploads, real media availability, or multi-device synchronization. Checked-in rules currently appear incompatible with client workout-template/calendar writes and photo-schedule fields; no production permissions were changed.</p><p><a href="after-results.json">Expanded results</a> · <a href="before-results.json">Initial failures</a> · <a href="reopen-before-results.json">Reopen failure evidence</a> · <a href="quotes-before-results.json">Apostrophe failure evidence</a></p></section></main></html>`;
fs.writeFileSync(path.join(dir, 'gallery.html'), gallery);

const report = `# Playwright website test and repair report

Date: 27 October 2026. Applications: index.html (client), coach.html (coach).

## Outcome

Ten distinct browser-reproduced bugs were repaired. The expanded suite finished with **${result.passed}/${result.results.length} passing cases** and **${result.failed} failures**, across phone (390px) and desktop (1366px) layouts. Browser: Chrome ${result.browser}.

[Open the before/after screenshot gallery](evidence/2026-10-27/gallery.html).

## Reproduced bugs and repairs

| Bug | Repair and proof | Screenshots |
|---|---|---|
${bugs.map(([id, title, desc]) => `| ${title} | ${desc} | [Before](evidence/2026-10-27/${beforeName(id)}) · [After](evidence/2026-10-27/${afterName(id)}) |`).join('\n')}

The supplemental reopen evidence was captured when stronger testing exposed the close-timer race. The apostrophe case has its own pre-fix results. The original screenshots and JSON failure messages are retained, including the null lookup errors and malformed handler syntax error.

## Verification performed

- Expanded Playwright workflows: cold logged-food edit; proportional calorie/macro preview and saved payload; negative-quantity rejection; failed-save recovery and retry; custom-food save before catalog loading; slow coach assignment followed by closing the panel; macro edit/reset; exercise sets/reps update; retention of entered weight/reps and coach note; rapid workout-builder reopening; delete cancellation; apostrophe-containing exercise preview; fresh custom-workout start and thumbnail failure handling.
- Existing Playwright smoke suite: both apps, all primary pages/tabs, phone/desktop layouts, both themes at login, nutrition day filters and targets, recent-food loading, search/clear, assignment editing, stale reads, sign-out failure and cleanup, keyboard confirmations, reduced motion, and uncaught browser errors.
- Dependency-free regression suite: 10 passing test groups, including node --check for all HTML inline scripts and changed JavaScript/test files.
- The expanded suite captures uncaught JavaScript errors and produces a screenshot for every case. App-level simulated save errors remain visible and recoverable; they are not suppressed.

## Reproduce locally

Expose an installed Playwright package through NODE_PATH and ensure Chrome is installed:

~~~powershell
node scripts/audit/verify.cjs
node scripts/audit/run-browser.cjs
node scripts/audit/run-browser.cjs --features
node scripts/audit/build-report.cjs
~~~

run-browser.cjs starts a loopback static server on an available port and closes it with the test process. The server serves only the known app files, data, and icons, rather than exposing the entire project. AUDIT_BROWSER can select another installed Chromium channel. AUDIT_CASE runs one named expanded case. AUDIT_PHASE selects a results/screenshot prefix; the default is after.

## Limits and remaining integration checks

- Firebase is mocked for authenticated/write workflows and external traffic is blocked. No production credentials, account data, or client records were used. These results do not establish that production Firebase rules, authentication, Storage uploads, video delivery, or cross-device sync work.
- The checked-in rules omit client workoutTemplates/myEvents writes and photo-schedule update fields used by the app. Those features need an emulator-backed permissions test and a deliberate rules change before they can be called operational in production. No security checks or rules were relaxed here.
- Media tests verify safe fallback behavior when images fail, not that every exercise has an available video or thumbnail.
- Real iOS status-bar/safe-area behavior and an installed-PWA upgrade were not verified on a physical phone.
- No deployment, commit, dependency installation, or changes to Firebase configuration were performed.

## Files changed

- index.html: nutrition edit calculations/validation; null-safe custom-food merge; workout prescription/state updates; close-timer cancellation; safe thumbnail fallback and exercise-preview name handling.
- coach.html: snapshot assigned food across async writes and correct the reset macro form action label.
- scripts/audit: reusable isolated browser fixture, standalone local runner, expanded workflow tests, results, screenshot evidence, report builder, and this report.
`;
fs.writeFileSync(path.join(__dirname, 'PLAYWRIGHT-REPORT-2026-10-27.md'), report);
console.log('Screenshot gallery and report generated: ' + dir);
