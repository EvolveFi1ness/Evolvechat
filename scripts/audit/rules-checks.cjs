// Firestore rules checks. Run inside the emulator:
//   firebase emulators:exec --only firestore --project demo-evolve "node scripts/audit/rules-checks.cjs"
const assert = require('node:assert/strict');
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'Only a local Firestore emulator is allowed');
const P = 'demo-evolve-rules', DB = `projects/${P}/databases/(default)/documents`, B = `http://${host}/v1/${DB}`;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, email = uid + '@example.test') => b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ sub: uid, user_id: uid, email, aud: P, iss: 'https://securetoken.google.com/' + P, iat: 1, exp: 9999999999, auth_time: 1, firebase: { sign_in_provider: 'password' } }) + '.';
const COACH = tok('coachuid', 'coach@evolvechat-21d6f.app');
const S = v => ({ stringValue: v }), A = a => ({ arrayValue: { values: a.map(S) } });
const req = (t, method, path, body) => fetch(B + path, { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(r => r.status);
const seed = (path, fields) => req('owner', 'PATCH', '/' + path, { fields });
const patch = (uid, path, fields) => req(tok(uid), 'PATCH', `/${path}?` + Object.keys(fields).map(k => 'updateMask.fieldPaths=' + k).join('&'), { fields });

// Client chat send = one batch: message + chat record (same as clientSendMessage).
const chatSend = (uid, { chatWith = uid, role = 'client' } = {}) => {
 const chat = [chatWith, 'evolve_coach_001'].sort().join('_');
 return req(tok(uid), 'POST', ':commit', { writes: [
  { update: { name: `${DB}/chats/${chat}/messages/m-${uid}-${role}`, fields: { text: S('hi'), senderId: S(uid), senderRole: S(role) } }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${DB}/chats/${chat}`, fields: { participants: A(chat.split('_')), lastMessage: S('hi'), lastSenderRole: S('client') } }, updateMask: { fieldPaths: ['participants', 'lastMessage', 'lastSenderRole', 'lastAt'] }, updateTransforms: [{ fieldPath: 'lastAt', setToServerValue: 'REQUEST_TIME' }] }] });
};
const coachChat = () => req(COACH, 'POST', ':commit', { writes: [
 { update: { name: `${DB}/chats/${['ok', 'evolve_coach_001'].sort().join('_')}/messages/c1`, fields: { text: S('hi'), senderId: S('evolve_coach_001'), senderRole: S('coach') } } }] });
// Same fields as the signup form's members/{uid} write.
const signup = (uid, extra = {}) => req(tok(uid), 'PATCH', `/members/${uid}`, { fields: { uid: S(uid), firstName: S('New'), lastName: S('Member'), email: S(uid + '@example.test'), plan: S('free'), attendanceCount: { integerValue: '0' }, profileComplete: { booleanValue: false }, approvalStatus: S('pending'), ...extra } });
// Same request the coach dashboard's firestoreCount() sends: workouts logged since a time.
const countLogsSince = (t, iso) => fetch(B + ':runAggregationQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: 'workoutLogs', allDescendants: true }], where: { compositeFilter: { op: 'AND', filters: [{ fieldFilter: { field: { fieldPath: 'completedAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: iso } } }, { fieldFilter: { field: { fieldPath: 'completedAt' }, op: 'LESS_THAN', value: { timestampValue: '2100-01-01T00:00:00Z' } } }] } } }, aggregations: [{ alias: 'n', count: {} }] } }) })
 .then(async r => r.ok ? Number((await r.json())[0].result.aggregateFields.n.integerValue) : r.status);
const sub = (uid, coll) => req(tok(uid), 'PATCH', `/members/${uid}/${coll}/d1`, { fields: { note: S('x') } });

(async () => {
 const members = { ok: {}, okExplicit: { approvalStatus: S('approved') }, pend: { approvalStatus: S('pending') }, rej: { approvalStatus: S('rejected') }, arch: { status: S('archived') }, del: { status: S('deleted') }, other: {} };
 for (const [uid, f] of Object.entries(members)) await seed(`members/${uid}`, { uid: S(uid), ...f });
 await seed('monitors/site', { name: S('site') });
 await seed('coachConfig/auth', { hash: S('legacy') });
 await seed('members/ok/workoutLogs/recent', { completedAt: { timestampValue: '2026-11-16T02:00:00Z' } });
 await seed('members/other/workoutLogs/old', { completedAt: { timestampValue: '2020-01-01T00:00:00Z' } });

 const checks = [
  // Approval gate (same states the client app blocks)
  ['approved (no field) chat send', await chatSend('ok'), 200],
  ['approved (explicit) chat send', await chatSend('okExplicit'), 200],
  ['approved log write', await sub('ok', 'workoutLogs'), 200],
  ['pending chat send', await chatSend('pend'), 403],
  ['pending log write', await sub('pend', 'workoutLogs'), 403],
  ['rejected chat send', await chatSend('rej'), 403],
  ['rejected log write', await sub('rej', 'workoutLogs'), 403],
  ['archived chat send', await chatSend('arch'), 403],
  ['archived log write', await sub('arch', 'workoutLogs'), 403],
  ['deleted log write', await sub('del', 'workoutLogs'), 403],
  ['no member record chat send', await chatSend('ghost'), 403],
  ['no member record log write', await sub('ghost', 'workoutLogs'), 403],
  ['pending can still update own profile (onboarding)', await patch('pend', 'members/pend', { isOnline: { booleanValue: true } }), 200],
  ['pending cannot approve itself', await patch('pend', 'members/pend', { approvalStatus: S('approved') }), 403],
  // Signup and self-edits: only what the forms write (the coach renders these fields)
  ['signup as the form sends it', await signup('new1', { goal: S('weight_loss') }), 200],
  ['signup cannot pick a paid plan', await signup('new2', { plan: S('premium') }), 403],
  ['signup cannot add coach fields', await signup('new3', { assignedWorkoutPlan: S('x') }), 403],
  ['signup goal must be a known goal', await signup('new4', { goal: S('<img src=x onerror=alert(1)>') }), 403],
  ['client cannot change own plan', await patch('ok', 'members/ok', { plan: S('premium') }), 403],
  ['client can pick a profile goal', await patch('ok', 'members/ok', { goal: S('build_muscle') }), 200],
  ['client goal must be a known goal', await patch('ok', 'members/ok', { goal: S('<b>x</b>') }), 403],
  ['client cannot point own uid at another member', await patch('ok', 'members/ok', { uid: S('other') }), 403],
  ['client may resave own uid', await patch('ok', 'members/ok', { uid: S('ok') }), 200],
  ['client log IDs cannot carry script', await req(tok('ok'), 'PATCH', '/members/ok/mealLogs/' + encodeURIComponent("x');alert(1);('"), { fields: { note: S('x') } }), 403],
  // Chat identity
  ['coach can message', await coachChat(), 200],
  ['client cannot post in another client\'s chat', await chatSend('other', { chatWith: 'ok' }), 403],
  ['client cannot claim the coach role', await chatSend('ok', { role: 'coach' }), 403],
  // Member subcollections
  ['client can save workout templates', await sub('ok', 'workoutTemplates'), 200],
  ['client can save weight logs', await sub('ok', 'weightLogs'), 200],
  ['client cannot write own nutrition plan', await sub('ok', 'nutritionPlans'), 403],
  ['client cannot write another member\'s logs', await req(tok('other'), 'PATCH', '/members/ok/workoutLogs/x', { fields: { note: S('x') } }), 403],
  // Coach-only data
  ['client cannot read monitors', await req(tok('ok'), 'GET', '/monitors/site'), 403],
  ['coach can read monitors', await req(COACH, 'GET', '/monitors/site'), 200],
  ['coach dashboard counts recent workouts across clients', await countLogsSince(COACH, '2026-11-01T00:00:00Z'), 1],
  ['client cannot count all clients\' workouts', await countLogsSince(tok('ok'), '2026-11-01T00:00:00Z'), 403],
  ['legacy coachConfig closed to clients', await req(tok('ok'), 'GET', '/coachConfig/auth'), 403],
  ['legacy coachConfig closed to coach', await req(COACH, 'GET', '/coachConfig/auth'), 403],
 ];
 let bad = 0;
 for (const [name, got, want] of checks) { const ok = got === want; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (${got}, want ${want})`); }
 console.log(`${checks.length - bad}/${checks.length} rules checks passed`);
 process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
