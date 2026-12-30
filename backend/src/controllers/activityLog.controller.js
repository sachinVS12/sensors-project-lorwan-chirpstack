const ActivityLog = require("../models/ActivityLog");
const activity = require("../services/activityLog");
const { CATEGORY_NAMES } = require("../utils/activityMeta");

// Activity Logs page (admin only: a manager / user is refused by config/rolePermissions.js).
//   GET  /api/activity-logs/summary          { total, today, audits, ips, ipList: [{ ip, count }], companies: [name] }
//   GET  /api/activity-logs/people           one row per person: ?role=&ip=&company=&q=
//   GET  /api/activity-logs/analytics        the dashboard: ?days=7|14|30|90 (+ role, email, ip, company, q) -> { totals, perDay, devices, roles, heat, hours, topUsers, topIps }
//   GET  /api/activity-logs/person           the head of one person's pop-up: ?role=&email= -> { ..., logins, ips: [{ ip, count }], devices }
//   GET  /api/activity-logs                  the rows, newest first: ?role=&email=&ip=&company=&q=&category=&from=&to=&type=login&limit=&offset=
//                                            -> { items, hasMore, total }; a sign-in row has loginNo / loginTotal, every row has category / severity
//   POST /api/activity/page-view  (every role)  body { page }
const ROLES = ["admin", "manager", "user", "guest"];
const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// YYYY-MM-DD that is a real calendar day (2026-02-31 is not), else ""
const day = (v) => {
  const s = str(v, 40);   // not cut to 10: "2026-12-01xyz" must not pass as a day
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : "";
};

// YYYY-MM-DDTHH:mm with a real day and time, else ""
const moment = (v) => {
  const s = str(v, 40);
  return /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(s) && day(s.slice(0, 10)) ? s : "";
};

// the filters of the query string; an unknown role / category / date is ignored, "all" means no filter
function filters(q = {}) {
  const role = str(q.role, 20).toLowerCase();
  const pick = (v, n) => { const s = str(v, n); return s && s.toLowerCase() !== "all" ? s : ""; };
  const category = CATEGORY_NAMES.find((c) => c.toLowerCase() === str(q.category, 30).toLowerCase()) || "";
  const start = moment(q.start), end = moment(q.end);
  return {
    ...(start && end && start <= end ? { start, end } : {}),   // custom range: only as a valid pair
    role: ROLES.includes(role) ? role : "", ip: pick(q.ip, 64), company: pick(q.company, 100), email: pick(q.email, 200), q: str(q.q, 100),
    category, from: day(q.from), to: day(q.to), type: str(q.type, 10).toLowerCase() === "login" ? "login" : "",
  };
}

const guard = (what, fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    console.error(`❌ Error fetching ${what}:`, err.message);
    res.status(500).json({ error: `Failed to fetch ${what}` });
  }
};

const getSummary = guard("activity summary", async () => {
  const [counts, options] = await Promise.all([ActivityLog.summary(), ActivityLog.filterOptions()]);
  return { ...counts, ipList: options.ips, companies: options.companies, categories: CATEGORY_NAMES };
});

// GET /api/activity-logs/analytics?days=14
const RANGES = [7, 14, 30, 90];
const getAnalytics = async (req, res) => {
  const days = RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 14;
  try {
    res.json(await ActivityLog.analytics(filters(req.query), days));
  } catch (err) {
    console.error("❌ Error fetching activity analytics:", err.message);
    res.status(500).json({ error: "Failed to fetch activity analytics" });
  }
};

// GET /api/activity-logs/person?role=&email=  (404 when that person has no rows)
const getPerson = async (req, res) => {
  const f = filters(req.query);
  if (!f.role || !f.email) return res.status(400).json({ error: "role and email are required" });
  try {
    const found = await ActivityLog.person(f.role, f.email);
    if (!found) return res.status(404).json({ error: "No activity for this person" });
    res.json({ ...found, categories: CATEGORY_NAMES });
  } catch (err) {
    console.error("❌ Error fetching activity person:", err.message);
    res.status(500).json({ error: "Failed to fetch activity person" });
  }
};

const getPeople = guard("activity people", (req) => ActivityLog.people(filters(req.query)));

const getLogs = guard("activity logs", (req) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  return ActivityLog.list(filters(req.query), { limit, offset });
});

// POST /api/activity/page-view { page }: the browser says which screen was opened
const PAGE = /^[a-z][a-z0-9-]{0,39}$/;
const pageView = (req, res) => {
  const raw = (req.body || {}).page;
  const page = typeof raw === "string" ? raw.trim() : "";
  if (!PAGE.test(page)) return res.status(400).json({ error: "Invalid page" });
  activity.record(req, "PAGE_VIEW", { method: "GET", path: page, status: 200, details: `Opened ${page}` });
  res.json({ ok: true });
};

module.exports = { getSummary, getPeople, getPerson, getAnalytics, getLogs, pageView, filters };
