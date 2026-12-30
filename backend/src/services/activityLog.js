const ActivityLog = require("../models/ActivityLog");
const geo = require("./geo.service");
const { clientIp } = geo;
const deviceInfo = require("./deviceInfo");

// Writes the Activity Logs page. record() NEVER throws and never makes a request wait: a failed log write only prints a warning.
//   record(req, action, { actor?, session?, status?, details?, hints? })
//     hints   = { touchPoints, screenW } the login page sends, to tell a tablet from a computer (see services/deviceInfo.js)
//     actor   = { role, id?, name, email } (login: the session does not exist yet); otherwise the signed-in person of req.user / session
//   activityMiddleware  logs every create / update / delete (POST / PUT / PATCH / DELETE) of the API once the answer is sent.
// Passwords and request bodies are never stored: only the method, the path (ids hidden) and the status.
const RETENTION_DAYS = Number(process.env.ACTIVITY_LOG_DAYS) > 0 ? Math.floor(Number(process.env.ACTIVITY_LOG_DAYS)) : 180;
const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;
const UUID_G = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const VERBS = { POST: "CREATE", PUT: "UPDATE", PATCH: "UPDATE", DELETE: "DELETE" };

const cut = (v, n) => String(v === undefined || v === null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);
let lastPrune = 0;
const places = new Map();   // "role:id" -> { name, expires }: the company name of a manager / user

// the company of a manager / user (a short-lived lookup, so a busy person does not cost a query per click)
async function companyOf(role, id) {
  if (!id || (role !== "manager" && role !== "user")) return "";
  const key = `${role}:${id}`;
  const hit = places.get(key);
  if (hit && hit.expires > Date.now()) return hit.name;
  let name = "";
  try {
    const person = await require(role === "manager" ? "../models/Manager" : "../models/User").findById(id);
    if (person && person.companyId) {
      const company = await require("../models/Company").findById(person.companyId);
      name = (company && company.companyName) || "";
    }
  } catch (err) { /* no company known: shown as empty */ }
  if (places.size >= 500) places.delete(places.keys().next().value);
  places.set(key, { name, expires: Date.now() + 60 * 1000 });
  return name;
}

// A visitor on the same network as the server only shows a private address (192.168.x.x, ::1). They share the server's
// internet connection, so its public address (IPv4 or IPv6) is logged. If the lookup fails, the private address stays.
let retryAt = 0;   // after a failed lookup, wait a minute before asking again
async function publicIp(ip) {
  if (!ip || !geo.isPrivateIp(ip) || Date.now() < retryAt) return ip;
  try {
    const found = geo.cleanIp((await geo.ipLocation(ip)).ip);
    if (found && !geo.isPrivateIp(found)) return found;
  } catch (err) { /* no internet: keep what we have */ }
  retryAt = Date.now() + 60 * 1000;
  return ip;
}

// who did it: the given actor, else the session of the request (admin: no id; manager / user: name set by requireAuth)
function whoIs(req, opts) {
  if (opts.actor) return opts.actor;
  const s = opts.session || req.user;
  if (!s) return { role: "admin", name: "Admin", email: "dev" };   // AUTH_DISABLED (development)
  return { role: s.role || "admin", id: s.id || "", name: s.name || (s.role === "admin" || !s.role ? "Admin" : ""), email: s.username || "" };
}

async function write(req, action, opts) {
  const createdAt = new Date();   // when it happened, not when the row is saved (the IP lookup can take seconds)
  const address = clientIp(req);   // read now: the connection may be closed after an await
  const who = whoIs(req, opts);
  const role = ["admin", "manager", "user", "guest"].includes(who.role) ? who.role : "guest";
  if (!who.name && who.id && (role === "manager" || role === "user")) {   // a session carries no name: take it from the account
    try { who.name = ((await require("./accounts").current(role, who.id)) || {}).name || ""; } catch (err) { /* name stays empty */ }
  }
  const device = deviceInfo.detect(req, opts.hints);
  const entry = {
    createdAt,
    actorRole: role,
    actorId: cut(who.id, 64),
    actorName: cut(who.name, 100),
    actorEmail: cut(who.email, 200),
    companyName: role === "admin" ? "System" : cut(await companyOf(role, who.id), 100),
    ip: cut(await publicIp(address), 64),
    action: cut(action, 60),
    method: cut(opts.method || req.method, 10),
    path: cut(opts.path !== undefined ? opts.path : "", 200),
    status: Number.isInteger(opts.status) ? opts.status : null,
    details: cut(opts.details, 300),
    deviceType: device.type,
    deviceName: cut(device.name, 60),
  };
  await ActivityLog.insert(entry);
  if (Date.now() - lastPrune > PRUNE_EVERY_MS) {
    lastPrune = Date.now();
    await ActivityLog.prune(RETENTION_DAYS);
  }
}

function record(req, action, opts = {}) {
  try {
    write(req, action, opts).catch((err) => console.warn(`⚠️  Activity log not saved: ${err && err.message}`));
  } catch (err) {
    console.warn(`⚠️  Activity log not saved: ${err && err.message}`);
  }
}

// "POST /api/companies/<id>" -> CREATE_COMPANIES; the id is hidden in the path
const actionOf = (method, path) => {
  const resource = (path.split("/")[2] || "api").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "API";
  return `${VERBS[method]}_${resource}`;
};

function activityMiddleware(req, res, next) {
  if (!VERBS[req.method]) return next();
  const path = req.originalUrl.split("?")[0].replace(UUID_G, ":id");
  if (/^\/api\/activity(-logs)?(\/|$)/.test(path)) return next();   // reporting a page view is not itself an action
  res.on("finish", () => record(req, actionOf(req.method, path), { path, status: res.statusCode, details: `${req.method} ${path} → HTTP ${res.statusCode}` }));
  next();
}

module.exports = { record, activityMiddleware, actionOf, RETENTION_DAYS };
