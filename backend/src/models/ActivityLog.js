const { query } = require("../config/db");
const { toDoc, toDocs } = require("../db/helpers");
const { categoryOf, severityOf, categoryRegexes, CATEGORY_NAMES } = require("../utils/activityMeta");

// Activity Logs (table activity_logs). Rows are only added, read and pruned: they are never edited.
// Every list takes the same filters: { role, ip, company, email, q, category, from, to, type }.
//   category = one of CATEGORY_NAMES, from / to = YYYY-MM-DD (India date, both days included), type = "login" (only successful sign-ins)
const FIELDS = ["actorRole", "actorId", "actorName", "actorEmail", "companyName", "ip", "action", "method", "path", "status", "details", "deviceType", "deviceName"];
// what counts as a "security audit": sign-ins, sign-outs, refused sign-ins and every delete
const SECURITY_ACTIONS = ["USER_LOGIN", "USER_LOGOUT", "LOGIN_FAILED"];

const escapeLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

// WHERE of the filters. Values always go through $n parameters.
function where(f = {}) {
  const parts = [];
  const params = [];
  const add = (sql, value) => { params.push(value); parts.push(sql.replace("?", `$${params.length}`)); };
  if (f.role) add("actor_role = ?", f.role);
  if (f.ip) add("ip = ?", f.ip);
  if (f.company) add("company_name = ?", f.company);
  if (f.email) add("lower(actor_email) = ?", String(f.email).toLowerCase());
  if (f.type === "login") parts.push("action = 'USER_LOGIN'");
  if (f.category) {
    const c = categoryRegexes(f.category);
    if (c) {
      const hits = c.regexes.map((re) => { params.push(re); return `action ~ $${params.length}`; }).join(" OR ");
      parts.push(c.negate ? `NOT (${hits})` : `(${hits})`);
    }
  }
  if (f.from) add("created_at >= ?::date::timestamp AT TIME ZONE 'Asia/Kolkata'", f.from);
  if (f.to) add("created_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'", f.to);
  // exact India date and time (YYYY-MM-DDTHH:mm), the end minute included
  if (f.start) add("created_at >= ?::timestamp AT TIME ZONE 'Asia/Kolkata'", f.start);
  if (f.end) add("created_at < (?::timestamp + interval '1 minute') AT TIME ZONE 'Asia/Kolkata'", f.end);
  if (f.q) {
    params.push(`%${escapeLike(f.q)}%`);
    const n = `$${params.length}`;
    parts.push(`(actor_name ILIKE ${n} OR actor_email ILIKE ${n} OR ip ILIKE ${n} OR action ILIKE ${n} OR details ILIKE ${n} OR company_name ILIKE ${n} OR device_name ILIKE ${n} OR device_type ILIKE ${n})`);
  }
  return { sql: parts.length ? `WHERE ${parts.join(" AND ")}` : "", params };
}

const insert = async (e) => {
  const vals = FIELDS.map((k) => (k === "deviceType" || k === "deviceName") && e[k] === undefined ? "" : e[k]);
  await query(
    `INSERT INTO activity_logs (actor_role, actor_id, actor_name, actor_email, company_name, ip, action, method, path, status, details, device_type, device_name, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, now()))`,
    [...vals, e.createdAt || null],
  );
};

// the four numbers at the top of the page (today = since midnight India time)
const summary = async () => {
  const { rows } = await query(
    `SELECT count(*)::int AS total,
            (count(*) FILTER (WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')))::int AS today,
            (count(*) FILTER (WHERE action = ANY($1) OR action LIKE 'DELETE\\_%'))::int AS audits,
            (SELECT count(*)::int FROM (SELECT ip FROM activity_logs WHERE ip <> '' GROUP BY ip) i) AS ips,   -- faster than count(DISTINCT)
            (count(*) FILTER (WHERE action = 'USER_LOGIN'))::int AS logins
       FROM activity_logs`,
    [SECURITY_ACTIONS],
  );
  return rows[0];
};

// values of the two drop-downs: every IP (with its number of rows) and every company
const filterOptions = async () => {
  const [ips, companies] = await Promise.all([
    query("SELECT ip, count(*)::int AS count FROM activity_logs WHERE ip <> '' GROUP BY ip ORDER BY count DESC, ip LIMIT 500"),
    query("SELECT DISTINCT company_name AS name FROM activity_logs WHERE company_name <> '' ORDER BY company_name LIMIT 500"),
  ]);
  return { ips: ips.rows, companies: companies.rows.map((r) => r.name) };
};

// one row per person (role + e-mail): totals, last action, last IP, newest first
const people = async (f) => {
  const w = where(f);
  const { rows } = await query(
    `SELECT actor_role, lower(actor_email) AS email,
            (array_agg(actor_name ORDER BY created_at DESC))[1] AS name,
            (array_agg(company_name ORDER BY created_at DESC))[1] AS company,
            (array_agg(action ORDER BY created_at DESC))[1] AS latest_action,
            (array_agg(ip ORDER BY created_at DESC) FILTER (WHERE ip <> ''))[1] AS latest_ip,
            count(DISTINCT ip)::int AS ip_count,
            count(*)::int AS total,
            (count(*) FILTER (WHERE action = 'USER_LOGIN'))::int AS logins,
            max(created_at) FILTER (WHERE action = 'USER_LOGIN') AS last_login,
            (array_agg(device_type ORDER BY created_at DESC) FILTER (WHERE device_type <> ''))[1] AS latest_device_type,
            (array_agg(device_name ORDER BY created_at DESC) FILTER (WHERE device_name <> ''))[1] AS latest_device_name,
            max(created_at) AS last_active
       FROM activity_logs ${w.sql}
      GROUP BY actor_role, lower(actor_email)
      ORDER BY max(created_at) DESC
      LIMIT 500`,
    w.params,
  );
  return rows.map(toDoc);
};

// What the card of a row shows besides its columns: the two badges.
const decorate = (doc) => ({ ...doc, category: categoryOf(doc.action), severity: severityOf(doc.action) });

// A sign-in row also knows "Login #n" (this is the n-th sign-in of that person) and the person's total number of sign-ins.
const LOGIN_COUNT = (cmp) => `(SELECT count(*)::int FROM activity_logs b WHERE b.action = 'USER_LOGIN' AND b.actor_role = l.actor_role AND lower(b.actor_email) = lower(l.actor_email)${cmp})`;

// newest first; asks for one row more than `limit` to know whether there is a next page. `total` = rows that match the filters.
const list = async (f, { limit = 50, offset = 0 } = {}) => {
  const w = where(f);
  const p = [...w.params, limit + 1, offset];
  const counted = query(`SELECT count(*)::int AS total FROM activity_logs ${w.sql}`, w.params);   // started first: the list stays the last query
  counted.catch(() => {});   // if the list fails first, this one must not surface as an unhandled rejection
  const { rows } = await query(
    `SELECT l.*,
            CASE WHEN l.action = 'USER_LOGIN' THEN ${LOGIN_COUNT(" AND (b.created_at, b.id) <= (l.created_at, l.id)")} END AS login_no,
            CASE WHEN l.action = 'USER_LOGIN' THEN ${LOGIN_COUNT("")} END AS login_total
       FROM (SELECT * FROM activity_logs ${w.sql} ORDER BY created_at DESC, id LIMIT $${p.length - 1} OFFSET $${p.length}) l
      ORDER BY l.created_at DESC, l.id`,
    p,
  );
  const counts = await counted;
  return { items: rows.slice(0, limit).map((r) => decorate(toDoc(r))), hasMore: rows.length > limit, total: Number((counts.rows[0] || {}).total) || 0 };
};

// one person (role + e-mail): the head of the pop-up. Every IP they used (with its number of rows) and the devices of their sign-ins.
const person = async (role, email) => {
  const base = { role, email: String(email).toLowerCase() };
  const [head, ips, devices] = await Promise.all([
    people(base),
    query(
      "SELECT ip, count(*)::int AS count FROM activity_logs WHERE actor_role = $1 AND lower(actor_email) = $2 AND ip <> '' GROUP BY ip ORDER BY count DESC, ip LIMIT 500",
      [role, base.email],
    ),
    query(
      "SELECT device_type, count(*)::int AS count FROM activity_logs WHERE actor_role = $1 AND lower(actor_email) = $2 AND action = 'USER_LOGIN' GROUP BY device_type ORDER BY count DESC",
      [role, base.email],
    ),
  ]);
  if (!head.length) return null;
  return { ...head[0], ips: ips.rows, devices: devices.rows.map((r) => ({ deviceType: r.device_type, count: r.count })) };
};

// ── Dashboard numbers ──
const IST_MS = 19800000;   // India is UTC+5:30 all year
const ymd = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 10);   // the India day of a moment
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const ROLE_KEYS = ["admin", "manager", "user"];

// Everything the Activity Logs dashboard draws, for the last `days` India days (today included), over successful sign-ins:
// totals (+ the same length of time before, to show the change), logins per day by role, devices, roles, weekday x hour of day, top people, top IPs.
// The page filters (role, ip, company, email, q) apply; from / to / type / category do not (the range is `days`).
const analytics = async (f = {}, days = 14, now = Date.now()) => {
  const custom = f.start && f.end ? { start: f.start, end: f.end } : null;
  const today = custom ? custom.end.slice(0, 10) : ymd(now);
  if (custom) days = Math.min(366, Math.round((Date.parse(today) - Date.parse(custom.start.slice(0, 10))) / 86400000) + 1);
  const start = shiftDay(today, -(days - 1));
  const base = { role: f.role, ip: f.ip, company: f.company, email: f.email, q: f.q };
  const w = where({ ...base, ...custom, type: "login", from: start, to: today });
  const prev = where({ ...base, type: "login", from: shiftDay(start, -days), to: shiftDay(start, -1) });
  const bad = where({ ...base, ...custom, from: start, to: today });
  const from = `FROM activity_logs ${w.sql}`;
  const [perDay, devices, roles, beat, users, ips, totals, before, failed] = await Promise.all([
    query(`SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, actor_role, count(*)::int AS count ${from} GROUP BY 1, 2`, w.params),
    query(`SELECT device_type, count(*)::int AS count ${from} GROUP BY 1 ORDER BY 2 DESC`, w.params),
    query(`SELECT actor_role, count(*)::int AS count ${from} GROUP BY 1 ORDER BY 2 DESC`, w.params),
    query(`SELECT extract(isodow FROM created_at AT TIME ZONE 'Asia/Kolkata')::int AS dow, extract(hour FROM created_at AT TIME ZONE 'Asia/Kolkata')::int AS hour, count(*)::int AS count ${from} GROUP BY 1, 2`, w.params),
    query(`SELECT actor_role, lower(actor_email) AS email, max(actor_name) AS name, count(*)::int AS logins, max(created_at) AS last_login ${from} GROUP BY 1, 2 ORDER BY logins DESC, email LIMIT 5`, w.params),
    query(`SELECT ip, count(*)::int AS count ${from} AND ip <> '' GROUP BY ip ORDER BY count DESC, ip LIMIT 5`, w.params),
    query(`SELECT count(*)::int AS logins, count(DISTINCT actor_role || ':' || lower(actor_email))::int AS users, (count(DISTINCT ip) FILTER (WHERE ip <> ''))::int AS ips ${from}`, w.params),
    query(`SELECT count(*)::int AS logins FROM activity_logs ${prev.sql}`, prev.params),
    query(`SELECT count(*)::int AS failed FROM activity_logs ${bad.sql} AND action = 'LOGIN_FAILED'`, bad.params),
  ]);
  const one = (r, k) => Number((r.rows[0] || {})[k]) || 0;

  const byDay = new Map();
  for (const r of perDay.rows) {
    const e = byDay.get(r.day) || { admin: 0, manager: 0, user: 0, other: 0 };
    e[ROLE_KEYS.includes(r.actor_role) ? r.actor_role : "other"] += Number(r.count) || 0;
    byDay.set(r.day, e);
  }
  const series = [];
  for (let i = 0; i < days; i++) {
    const day = shiftDay(start, i);
    const e = byDay.get(day) || { admin: 0, manager: 0, user: 0, other: 0 };
    series.push({ day, ...e, total: e.admin + e.manager + e.user + e.other });
  }
  // heat[0..6] = Monday..Sunday, each 24 hours (India time); hours = the same summed over the week
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const hourly = Array(24).fill(0);
  for (const r of beat.rows) {
    if (r.dow >= 1 && r.dow <= 7 && r.hour >= 0 && r.hour < 24) { heat[r.dow - 1][r.hour] += Number(r.count) || 0; hourly[r.hour] += Number(r.count) || 0; }
  }

  return {
    days, from: start, to: today,
    totals: { logins: one(totals, "logins"), users: one(totals, "users"), ips: one(totals, "ips"), failed: one(failed, "failed"), previous: one(before, "logins") },
    perDay: series,
    devices: devices.rows.map((r) => ({ deviceType: r.device_type, count: Number(r.count) || 0 })),
    roles: roles.rows.map((r) => ({ role: r.actor_role, count: Number(r.count) || 0 })),
    heat,
    hours: hourly,
    topUsers: users.rows.map((r) => ({ role: r.actor_role, email: r.email, name: r.name, logins: Number(r.logins) || 0, lastLogin: r.last_login })),
    topIps: ips.rows.map((r) => ({ ip: r.ip, count: Number(r.count) || 0 })),
  };
};

const prune = (days) => query("DELETE FROM activity_logs WHERE created_at < now() - ($1::int * interval '1 day')", [days]);

module.exports = { insert, summary, filterOptions, people, person, analytics, list, prune, where, SECURITY_ACTIONS, CATEGORY_NAMES, toDocs };
