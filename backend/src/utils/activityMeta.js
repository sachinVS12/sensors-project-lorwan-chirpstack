// What kind of event an Activity Logs row is: its category (the second badge) and its severity (the first badge).
// One place for both, so the list, the Category drop-down and the SQL filter always agree.
// Actions are USER_LOGIN / USER_LOGOUT / LOGIN_FAILED / PAGE_VIEW or <CREATE|UPDATE|DELETE>_<RESOURCE> (services/activityLog.js).
const CATEGORIES = [
  { name: "Security", re: "^(USER_LOGIN|USER_LOGOUT|LOGIN_FAILED)$" },
  { name: "Navigation", re: "^PAGE_VIEW$" },
  { name: "Gateway", re: "_GATEWAYS$" },
  { name: "Devices", re: "_(NODES|DEVICE_PROFILES|APPLICATIONS|CHIRPSTACK|DOWNLINKS)$" },
  { name: "Telemetry", re: "_(DIGITAL_METERS|METER_ASSIGNMENTS|FEED_DATA|TOPOLOGY|ANALYSIS)$" },
  { name: "Accounts", re: "_(MANAGERS|USERS|COMPANIES|TENANTS)$" },
  { name: "Settings", re: "_(SETTINGS|PREFERENCES|PROFILE|BACKUP)$" },
];
const OTHER = "Other";
const CATEGORY_NAMES = [...CATEGORIES.map((c) => c.name), OTHER];
const COMPILED = CATEGORIES.map((c) => ({ name: c.name, test: new RegExp(c.re) }));

const categoryOf = (action) => {
  const a = String(action || "");
  const hit = COMPILED.find((c) => c.test.test(a));
  return hit ? hit.name : OTHER;
};

// STANDARD = normal use, CONFIG CHANGE = something was created / edited, CRITICAL = something was deleted, ALERT = a refused sign-in
const severityOf = (action) => {
  const a = String(action || "");
  if (a === "LOGIN_FAILED") return "ALERT";
  if (/^DELETE_/.test(a)) return "CRITICAL";
  if (/^(CREATE|UPDATE)_/.test(a)) return "CONFIG CHANGE";
  return "STANDARD";
};

// the regular expressions (PostgreSQL syntax is the same for these) of a category, for `action ~ $n`.
// "Other" = none of the named ones, so it comes back as { regexes: [all others], negate: true }
const categoryRegexes = (name) => {
  if (name === OTHER) return { regexes: CATEGORIES.map((c) => c.re), negate: true };
  const c = CATEGORIES.find((x) => x.name === name);
  return c ? { regexes: [c.re], negate: false } : null;
};

module.exports = { CATEGORY_NAMES, categoryOf, severityOf, categoryRegexes };
