// Activity Logs: what is recorded, the filters, the page-view endpoint. Run: node test/activityLog.test.js
const Module = require('module'); const assert = require('assert'); const { EventEmitter } = require('events'); const path = require('path');

const calls = [];
let impl = async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; };   // swapped by the steps below
const stubs = { '../config/db': { query: (...a) => impl(...a) } };
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const service = require(src('services', 'activityLog.js'));
const model = require(src('models', 'ActivityLog.js'));
const c = require(src('controllers', 'activityLog.controller.js'));
const tick = () => new Promise((r) => setImmediate(r));
const lastInsert = () => calls.filter((x) => /INSERT INTO activity_logs/.test(x.sql)).pop();
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const COLS = ['actorRole', 'actorId', 'actorName', 'actorEmail', 'companyName', 'ip', 'action', 'method', 'path', 'status', 'details', 'deviceType', 'deviceName'];
const row = () => Object.fromEntries(COLS.map((k, i) => [k, lastInsert().params[i]]));

(async () => {
  // permissions: every role may report a page view, only the admin may read the logs
  const { isAllowed } = require(src('config', 'rolePermissions.js'));
  for (const role of ['manager', 'user']) {
    assert.strictEqual(isAllowed(role, 'POST', '/activity/page-view'), true);
    for (const p of ['/activity-logs', '/activity-logs/summary', '/activity-logs/people']) assert.strictEqual(isAllowed(role, 'GET', p), false, `${role} ${p}`);
  }
  assert.strictEqual(isAllowed('admin', 'GET', '/activity-logs'), true);

  // action names
  assert.strictEqual(service.actionOf('POST', '/api/companies'), 'CREATE_COMPANIES');
  assert.strictEqual(service.actionOf('PUT', '/api/companies/:id'), 'UPDATE_COMPANIES');
  assert.strictEqual(service.actionOf('DELETE', '/api/device-profiles/:id'), 'DELETE_DEVICE_PROFILES');
  assert.strictEqual(service.actionOf('PATCH', '/api/nodes/:id/x'), 'UPDATE_NODES');

  // filters of the query string
  assert.deepStrictEqual(c.filters({}), { role: '', ip: '', company: '', email: '', q: '', category: '', from: '', to: '', type: '' });
  assert.strictEqual(c.filters({ role: 'MANAGER' }).role, 'manager');
  assert.strictEqual(c.filters({ role: 'root' }).role, '', 'unknown role ignored');
  assert.strictEqual(c.filters({ ip: 'all', company: 'All' }).ip, '', '"all" = no filter');
  assert.strictEqual(c.filters({ q: { $ne: 1 } }).q, '', 'a non-string is ignored');
  assert.strictEqual(c.filters({ q: 'x'.repeat(500) }).q.length, 100);

  // SQL of the filters: only $n parameters, % and _ of the search text are escaped
  const w = model.where({ role: 'user', ip: '1.2.3.4', company: 'sarayu', email: 'A@B.com', q: '50%_off' });
  assert.deepStrictEqual(w.params.slice(0, 4), ['user', '1.2.3.4', 'sarayu', 'a@b.com']);
  assert.strictEqual(w.params[4], '%50\\%\\_off%');
  assert.ok(!/user|sarayu|1\.2\.3\.4/.test(w.sql), 'no value inside the SQL text');
  assert.strictEqual(model.where({}).sql, '');

  // category / dates / login-only filters
  const f2 = c.filters({ category: 'security', from: '2026-12-01', to: '2026-02-31', type: 'LOGIN' });
  assert.strictEqual(f2.category, 'Security'); assert.strictEqual(f2.from, '2026-12-01'); assert.strictEqual(f2.to, '', 'an impossible day is ignored'); assert.strictEqual(f2.type, 'login');
  assert.strictEqual(c.filters({ category: 'Nope' }).category, '', 'unknown category ignored');
  assert.strictEqual(c.filters({ from: "2026-12-01'; DROP TABLE x;--" }).from, '');
  const w2 = model.where({ category: 'Security', from: '2026-12-01', to: '2026-12-16', type: 'login' });
  assert.ok(/action ~ \$1/.test(w2.sql) && /action = 'USER_LOGIN'/.test(w2.sql) && /Asia\/Kolkata/.test(w2.sql));
  assert.deepStrictEqual(w2.params.slice(1), ['2026-12-01', '2026-12-16']);
  const w3 = model.where({ category: 'Other' });
  assert.ok(/^WHERE NOT \(action ~ \$1 OR/.test(w3.sql), 'Other = none of the named categories');
  const meta = require(src('utils', 'activityMeta.js'));
  assert.strictEqual(meta.categoryOf('USER_LOGIN'), 'Security'); assert.strictEqual(meta.categoryOf('UPDATE_GATEWAYS'), 'Gateway');
  assert.strictEqual(meta.categoryOf('PAGE_VIEW'), 'Navigation'); assert.strictEqual(meta.categoryOf('CREATE_SOMETHING_NEW'), 'Other');
  assert.strictEqual(meta.severityOf('DELETE_NODES'), 'CRITICAL'); assert.strictEqual(meta.severityOf('UPDATE_NODES'), 'CONFIG CHANGE'); assert.strictEqual(meta.severityOf('LOGIN_FAILED'), 'ALERT'); assert.strictEqual(meta.severityOf('USER_LOGIN'), 'STANDARD');

  // device detection (laptop/desktop, mobile, tablet)
  const dev = require(src('services', 'deviceInfo.js')).detect;
  const UA = { win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', droidTab: 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', droid: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36' };
  assert.deepStrictEqual(dev({ headers: { 'user-agent': UA.win } }), { type: 'desktop', name: 'Windows · Chrome' });
  assert.strictEqual(dev({ headers: { 'user-agent': UA.iphone } }).type, 'mobile'); assert.strictEqual(dev({ headers: { 'user-agent': UA.droid } }).type, 'mobile');
  assert.strictEqual(dev({ headers: { 'user-agent': UA.ipad } }).type, 'tablet'); assert.strictEqual(dev({ headers: { 'user-agent': UA.droidTab } }).type, 'tablet');
  assert.strictEqual(dev({ headers: { 'user-agent': UA.mac } }).type, 'desktop');
  assert.strictEqual(dev({ headers: { 'user-agent': UA.mac } }, { touchPoints: 5 }).type, 'tablet', 'an iPad that calls itself a Mac');
  assert.strictEqual(dev({ headers: { 'user-agent': UA.mac } }, { touchPoints: 'x'.repeat(5) }).type, 'desktop', 'junk hints are ignored');
  assert.deepStrictEqual(dev({ headers: {} }), { type: '', name: '' });

  // a login is recorded with the given actor and the IP of the request
  const req = { ip: '::ffff:117.215.144.220', method: 'POST', headers: {}, socket: {}, originalUrl: '/api/auth/login' };
  service.record(req, 'USER_LOGIN', { actor: { role: 'admin', name: 'Admin', email: 'admin@gmail.com' }, status: 200, details: 'Signed in' });
  await tick(); await tick();
  let r = row();
  assert.strictEqual(r.action, 'USER_LOGIN'); assert.strictEqual(r.actorRole, 'admin'); assert.strictEqual(r.companyName, 'System');
  assert.strictEqual(r.ip, '117.215.144.220', 'IPv4-mapped address is cleaned'); assert.strictEqual(r.status, 200);
  assert.strictEqual(r.deviceType, '', 'no User-Agent: device unknown');
  service.record({ ...req, headers: { 'user-agent': UA.iphone } }, 'USER_LOGIN', { actor: { role: 'manager', id: 'm1', name: 'Manager', email: 'manager@gmail.com' }, status: 200, details: 'Signed in' });
  await tick(); await tick();
  r = row(); assert.strictEqual(r.deviceType, 'mobile'); assert.strictEqual(r.deviceName, 'iOS · Safari'); assert.strictEqual(r.actorRole, 'manager');
  service.record({ ...req, headers: { 'user-agent': UA.mac } }, 'USER_LOGIN', { actor: { role: 'user', name: 'u', email: 'u@x.com' }, status: 200, hints: { touchPoints: 5 } });
  await tick(); await tick();
  assert.strictEqual(row().deviceType, 'tablet', 'hints from the login page reach the row');

  // an unknown role becomes guest; control characters and long text are cut
  service.record(req, 'LOGIN_FAILED', { actor: { role: 'hacker', name: 'n\nx'.repeat(100), email: 'e'.repeat(500) }, status: 401 });
  await tick(); await tick();
  r = row();
  assert.strictEqual(r.actorRole, 'guest'); assert.ok(r.actorName.length <= 100 && !/\n/.test(r.actorName)); assert.ok(r.actorEmail.length <= 200);

  // the middleware: only changes are logged, ids are hidden, no body / password is stored
  const mw = (method, url, body, status = 200, user = { role: 'admin', username: 'admin@gmail.com' }) => {
    const rq = { ...req, method, originalUrl: url, body, user }; const rs = new EventEmitter(); rs.statusCode = status;
    let nexted = 0; service.activityMiddleware(rq, rs, () => { nexted += 1; }); rs.emit('finish');
    assert.strictEqual(nexted, 1, 'the request always goes on');
  };
  const before = calls.length;
  mw('GET', '/api/nodes', undefined); mw('POST', '/api/activity/page-view', { page: 'x' }); mw('GET', '/api/activity-logs', undefined);
  await tick(); await tick();
  assert.strictEqual(calls.length, before, 'GET and the page-view call are not logged');
  mw('DELETE', '/api/companies/11111111-1111-4111-8111-111111111111?x=1', undefined, 200);
  await tick(); await tick();
  r = row();
  assert.strictEqual(r.action, 'DELETE_COMPANIES'); assert.strictEqual(r.path, '/api/companies/:id'); assert.ok(/HTTP 200/.test(r.details));
  mw('POST', '/api/users', { password: 'S3cret-pass', email: 'a@b.c' }, 400);
  await tick(); await tick();
  assert.ok(!JSON.stringify(lastInsert().params).includes('S3cret-pass'), 'a password is never stored');
  assert.strictEqual(row().status, 400);

  // a failing database never breaks the request
  impl = async () => { throw new Error('db down'); };
  mw('POST', '/api/companies', {}, 200);
  await tick(); await tick();

  // page-view endpoint
  impl = async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; };
  for (const body of [undefined, {}, { page: '' }, { page: 'Bad Page' }, { page: '../x' }, { page: 5 }, { page: 'a'.repeat(41) }]) {
    const rs = res(); c.pageView({ ...req, body }, rs); assert.strictEqual(rs.code, 400, JSON.stringify(body));
  }
  const rs = res(); c.pageView({ ...req, body: { page: 'digital-meters' }, user: { role: 'manager', username: 'm@x.com', name: 'Manager' } }, rs);
  assert.strictEqual(rs.code, 200); await tick(); await tick();
  r = row(); assert.strictEqual(r.action, 'PAGE_VIEW'); assert.strictEqual(r.details, 'Opened digital-meters'); assert.strictEqual(r.actorRole, 'manager');

  // the list asks for limit + 1 rows to know if there is more
  impl = async (sql, params) => { calls.push({ sql, params }); return { rows: Array.from({ length: 3 }, (_, i) => ({ id: `i${i}`, action: 'A' })) }; };
  const out = await model.list({}, { limit: 2, offset: 0 });
  assert.strictEqual(out.items.length, 2); assert.strictEqual(out.hasMore, true); assert.strictEqual(out.items[0]._id, 'i0');
  assert.strictEqual(out.total, 0, 'total comes from the count query'); assert.strictEqual(out.items[0].category, 'Other'); assert.strictEqual(out.items[0].severity, 'STANDARD');
  assert.ok(/login_no/.test(calls.at(-1).sql) && /login_total/.test(calls.at(-1).sql), 'a sign-in row is numbered');
  const rq = res(); await c.getLogs({ query: { limit: '9999', offset: '-5' } }, rq);
  assert.strictEqual(calls.at(-1).params.at(-2), 201, 'limit is capped at 200 (+1)'); assert.strictEqual(calls.at(-1).params.at(-1), 0);

  // person head: role + e-mail are required
  const noRole = res(); await c.getPerson({ query: { email: 'a@b.c' } }, noRole); assert.strictEqual(noRole.code, 400);
  impl = async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; };
  const none = res(); await c.getPerson({ query: { role: 'user', email: 'a@b.c' } }, none); assert.strictEqual(none.code, 404);
  impl = async (sql) => ({ rows: /GROUP BY ip/.test(sql) ? [{ ip: '1.1.1.1', count: 4 }] : /GROUP BY device_type/.test(sql) ? [{ device_type: 'mobile', count: 2 }] : [{ actor_role: 'user', email: 'a@b.c', name: 'A', total: 9, logins: 4 }] });
  const ok = res(); await c.getPerson({ query: { role: 'user', email: 'A@B.c' } }, ok);
  assert.strictEqual(ok.code, 200); assert.strictEqual(ok.body.logins, 4); assert.deepStrictEqual(ok.body.ips, [{ ip: '1.1.1.1', count: 4 }]); assert.deepStrictEqual(ok.body.devices, [{ deviceType: 'mobile', count: 2 }]); assert.ok(ok.body.categories.includes('Security'));

  // analytics: the dashboard numbers
  const t0 = Date.parse('2026-12-16T05:00:00Z');   // 10:30 in India, still 16 Dec
  const seen = [];
  impl = async (sql, params) => {
    seen.push({ sql, params });
    if (/AS day, actor_role/.test(sql)) return { rows: [{ day: '2026-12-16', actor_role: 'admin', count: 3 }, { day: '2026-12-14', actor_role: 'user', count: '2' }, { day: '2026-12-14', actor_role: 'guest', count: 1 }] };
    if (/GROUP BY 1 ORDER BY 2 DESC/.test(sql) && /device_type/.test(sql)) return { rows: [{ device_type: 'desktop', count: 4 }, { device_type: 'mobile', count: 2 }] };
    if (/isodow/.test(sql)) return { rows: [{ dow: 2, hour: 10, count: 5 }, { dow: 2, hour: 11, count: 1 }, { dow: 7, hour: 10, count: 2 }, { dow: 9, hour: 3, count: 7 }, { dow: 1, hour: 99, count: 7 }] };
    if (/AS logins, count\(DISTINCT/.test(sql)) return { rows: [{ logins: 6, users: 2, ips: 3 }] };
    if (/GROUP BY ip/.test(sql)) return { rows: [{ ip: '1.1.1.1', count: 4 }] };
    if (/LOGIN_FAILED/.test(sql)) return { rows: [{ failed: 2 }] };
    if (/count\(\*\)::int AS logins FROM/.test(sql)) return { rows: [{ logins: 4 }] };
    if (/GROUP BY 1, 2 ORDER BY logins/.test(sql)) return { rows: [{ actor_role: 'admin', email: 'a@b.c', name: 'A', logins: 3, last_login: 'x' }] };
    if (/GROUP BY 1 ORDER BY 2 DESC/.test(sql)) return { rows: [{ actor_role: 'admin', count: 3 }] };
    return { rows: [] };
  };
  const an = await model.analytics({ role: 'admin', from: '2000-01-01' }, 7, t0);
  assert.strictEqual(an.perDay.length, 7); assert.strictEqual(an.from, '2026-12-10'); assert.strictEqual(an.to, '2026-12-16');
  assert.deepStrictEqual(an.perDay.at(-1), { day: '2026-12-16', admin: 3, manager: 0, user: 0, other: 0, total: 3 });
  assert.deepStrictEqual(an.perDay.find((d) => d.day === '2026-12-14'), { day: '2026-12-14', admin: 0, manager: 0, user: 2, other: 1, total: 3 });
  assert.strictEqual(an.perDay[0].total, 0, 'days without logins are zero, not missing');
  assert.strictEqual(an.heat.length, 7); assert.strictEqual(an.heat[1][10], 5, 'Tuesday 10:00'); assert.strictEqual(an.heat[6][10], 2, 'Sunday is the 7th row');
  assert.strictEqual(an.hours[10], 7, 'hours = the week summed'); assert.strictEqual(an.hours.length, 24); assert.strictEqual(an.hours.reduce((a, b) => a + b), 8, 'an impossible day or hour is dropped');
  assert.deepStrictEqual(an.totals, { logins: 6, users: 2, ips: 3, failed: 2, previous: 4 });
  assert.deepStrictEqual(an.devices, [{ deviceType: 'desktop', count: 4 }, { deviceType: 'mobile', count: 2 }]);
  assert.deepStrictEqual(an.topIps, [{ ip: '1.1.1.1', count: 4 }]); assert.strictEqual(an.topUsers[0].logins, 3);
  const dayQ = seen.find((x) => /AS day, actor_role/.test(x.sql));
  assert.ok(/action = 'USER_LOGIN'/.test(dayQ.sql)); assert.deepStrictEqual(dayQ.params, ['admin', '2026-12-10', '2026-12-16'], 'the range replaces from / to; the role filter stays');
  const prevQ = seen.find((x) => /AS logins FROM activity_logs/.test(x.sql) && !/DISTINCT/.test(x.sql));
  assert.deepStrictEqual(prevQ.params, ['admin', '2026-12-03', '2026-12-09'], 'the 7 days before');
  const anRes = res(); await c.getAnalytics({ query: { days: '5000', role: 'admin' } }, anRes);
  assert.strictEqual(anRes.code, 200); assert.strictEqual(anRes.body.days, 14, 'an unknown range falls back to 14 days');
  const anRes2 = res(); await c.getAnalytics({ query: { days: '90' } }, anRes2); assert.strictEqual(anRes2.body.days, 90);
  impl = async () => { throw new Error('db down'); };
  const anErr = res(); await c.getAnalytics({ query: {} }, anErr); assert.strictEqual(anErr.code, 500);

  // errors become a 500, not a crash
  impl = async () => { throw new Error('db down'); };
  const e = res(); await c.getSummary({ query: {} }, e); assert.strictEqual(e.code, 500);
  console.log('activity logs: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
