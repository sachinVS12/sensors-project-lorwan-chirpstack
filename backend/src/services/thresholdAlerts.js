const { query } = require("../config/db");
const alerts = require("./redis/alerts");
const { readParameters } = require("./parameters");
const { updateLatest } = require("./latestReadings");

const reached = (p, limit) => limit != null && (p.low ? p.value < limit : p.value > limit);

// Warns when a new uplink crosses a limit of the Threshold page (at most once an hour per device, parameter and level; needs Redis)
module.exports = async function checkThresholds(devEui, deviceName, uplink) {
  await updateLatest(devEui, uplink);
  const { rows } = await query("SELECT parameter, warning, critical, email_alerts FROM parameter_thresholds WHERE dev_eui = $1", [devEui]);
  if (!rows.length) return;
  const limits = new Map(rows.map((r) => [r.parameter, r]));
  for (const p of readParameters(uplink)) {
    const t = limits.get(p.key);
    if (!t) continue;
    const level = reached(p, t.critical) ? "critical" : reached(p, t.warning) ? "warning" : null;
    if (!level) continue;
    const reading = `${p.value} ${p.unit}`.trim();
    const message = `${deviceName}: ${p.name} ${reading} is ${p.low ? "below" : "above"} the ${level} limit ${t[level]} ${p.unit}`.trim();
    const raised = await alerts.raiseOnce(`threshold:${level}:${p.key}:${devEui}`, 3600, {
      kind: "threshold",
      severity: "warning",   // both levels are shown as warnings; the message says which limit
      email: t.email_alerts,
      message,
    });
    if (!raised) continue;
    await query("INSERT INTO alert_events (kind, target, message) VALUES ('threshold', $1, $2)", [`${devEui}:${p.key}`, message]);
  }
};
