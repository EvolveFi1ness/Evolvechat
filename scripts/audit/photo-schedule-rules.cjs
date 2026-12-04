const assert = require('node:assert/strict');
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'Only a local Firestore emulator is allowed');
const project = 'demo-evolve-schedule';
const base = `http://${host}/v1/projects/${project}/databases/(default)/documents/`;
const jwt = uid => {
 const now = Math.floor(Date.now() / 1000);
 return [Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: uid, user_id: uid, aud: project, iss: `https://securetoken.google.com/${project}`, iat: now, exp: now + 3600, email: `${uid}@example.test`, firebase: { sign_in_provider: 'custom' } })).toString('base64url'), ''].join('.');
};
const fields = values => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'number' ? { integerValue: String(value) } : { stringValue: value }]));
async function patch(path, values, auth, seed = false) {
 const mask = seed ? '' : '?' + Object.keys(values).map(key => 'updateMask.fieldPaths=' + encodeURIComponent(key)).join('&');
 const response = await fetch(base + path + mask, { method: 'PATCH', headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: fields(values) }) });
 const body = await response.text();
 return { status: response.status, body };
}
(async () => {
 const seed = await patch('members/client-a', { uid: 'client-a', firstName: 'Client', approvalStatus: 'approved' }, 'owner', true);
 assert.equal(seed.status, 200, seed.body);
 const valid = { photoUpdateDay: 3, photoUpdateStartDate: '2026-08-19', nextPhotoDue: '2026-11-25', lastPhotoSubmitted: '2026-11-16' };
 const saved = await patch('members/client-a', valid, jwt('client-a'));
 assert.equal(saved.status, 200, saved.body);
 assert.equal((await patch('members/client-a', { nextPhotoDue: '2026-12-09' }, jwt('client-b'))).status, 403);
 assert.equal((await patch('members/client-a', { photoUpdateDay: 8 }, jwt('client-a'))).status, 403);
 assert.equal((await patch('members/client-a', { nextPhotoDue: 'not-a-date' }, jwt('client-a'))).status, 403);
 assert.equal((await patch('members/client-a', { ...valid, approvalStatus: 'admin' }, jwt('client-a'))).status, 403);
 assert.equal((await patch('members/client-a', { firstName: 'Updated' }, jwt('client-a'))).status, 200);
 console.log('PASS: own schedule fields save; cross-account, invalid schedule, and approval changes are denied; ordinary profile edits still work.');
})().catch(error => { console.error(error); process.exitCode = 1; });
