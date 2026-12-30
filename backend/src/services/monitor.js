// Watches the tenant in use: gateway outages (every minute), silent devices and low batteries (every 10 minutes),
// keeps them in alert_events (Network > Alert history), notifies on start and recovery, and sends the scheduled report.
const { query } = require("../config/db");
const chirpstack = require("./chirpstack.service");
const sender = require("./notify");

const num = (k, d) => Number(process.env[k]) || d;
const lasted = (from) => `${Math.max(1, Math.round((Date.now() - new Date(from).getTime()) / 60000))} min`;

async function open(kind, target, message, since) {
  await query(
    `INSERT INTO alert_events (kind, target, message, started_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (kind, target) WHERE ended_at IS NULL AND kind IN ('gateway', 'device', 'battery') DO NOTHING`,
    [kind, target, message, since || new Date()]
  );
  const { rows } = await query("SELECT id, message FROM alert_events WHERE kind = $1 AND target = $2 AND ended_at IS NULL AND NOT sent", [kind, target]);
  // not delivered (or nothing set up): tried again on the next check
  if (rows[0] && (await sender.notify(rows[0].message))) await query("UPDATE alert_events SET sent = true WHERE id = $1", [rows[0].id]);
}

async function close(kind, target, message) {
  const { rows } = await query("UPDATE alert_events SET ended_at = now() WHERE kind = $1 AND target = $2 AND ended_at IS NULL RETURNING started_at, sent", [kind, target]);
  if (rows[0]?.sent) await sender.notify(`${message} after ${lasted(rows[0].started_at)}`);
}

// a gateway / device that was removed (or belongs to another tenant than the one now in use) can never recover: its entry is ended
const forget = (kind, targets) => query("UPDATE alert_events SET ended_at = now() WHERE kind = $1 AND ended_at IS NULL AND NOT (target = ANY($2))", [kind, targets]);

async function checkGateways() {
  const limit = Date.now() - num("GATEWAY_ALERT_MINUTES", 5) * 60000;
  const rows = await chirpstack.listGatewayStatus();
  await forget("gateway", rows.map((g) => g.gatewayEui));
  for (const g of rows) {
    const seen = Date.parse(g.lastSeenAt || "");
    if (!Number.isFinite(seen)) continue;   // never seen: not an outage
    const name = g.name || g.gatewayEui;
    if (seen < limit) await open("gateway", g.gatewayEui, `Gateway ${name} is offline`, new Date(seen));
    else await close("gateway", g.gatewayEui, `Gateway ${name} is back online`);
  }
}

async function checkDevices() {
  const { deviceList } = await chirpstack.getTenantStatus();
  for (const kind of ["device", "battery"]) await forget(kind, deviceList.map((d) => d.id));
  for (const d of deviceList) {
    const name = d.name || d.id;
    let status;
    try {
      status = await chirpstack.getDeviceStatus(d.id);
    } catch (err) {
      console.error(`❌ Status of ${name} could not be read:`, err.message);
      continue;
    }
    // switched off on purpose: no alert, and an open one ends without an e-mail
    if (status?.isDisabled) {
      await query("UPDATE alert_events SET ended_at = now() WHERE kind IN ('device', 'battery') AND target = $1 AND ended_at IS NULL", [d.id]);
      continue;
    }
    if (d.status === "inactive") await open("device", d.id, `Device ${name} stopped sending`, new Date(d.lastSeenAt));
    else if (d.status === "active") await close("device", d.id, `Device ${name} is sending again`);
    const level = status?.batteryLevel;
    if (level == null) continue;
    if (level <= num("LOW_BATTERY_PERCENT", 20)) await open("battery", d.id, `Device ${name} battery is low (${level}%)`);
    else await close("battery", d.id, `Device ${name} battery recovered (${level}%)`);
  }
}

// one CSV cell; text that a spreadsheet would run as a formula is defused
const cell = (v) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const csv = (rows) => rows.map((r) => r.map(cell).join(",")).join("\r\n");

async function sendReport(days) {
  const since = new Date(Date.now() - days * 86400000);
  const { deviceList } = await chirpstack.getTenantStatus();
  const euis = deviceList.map((d) => d.id);
  const readings = (await query(
    `SELECT "timestamp", device_name, dev_eui, rssi, snr, spreading_factor, decoded_payload FROM sensor_data
      WHERE lower(dev_eui) = ANY($1) AND "timestamp" >= $2 ORDER BY "timestamp" DESC LIMIT 20000`, [euis, since])).rows;
  const counts = (await query(`SELECT lower(dev_eui) AS id, count(*)::int AS n FROM sensor_data WHERE lower(dev_eui) = ANY($1) AND "timestamp" >= $2 GROUP BY 1`, [euis, since])).rows;
  const down = (await query(
    `SELECT kind, message, round(sum(extract(epoch FROM coalesce(ended_at, now()) - greatest(started_at, $1))) / 60)::int AS minutes
       FROM alert_events WHERE kind IN ('gateway', 'device') AND coalesce(ended_at, now()) > $1 GROUP BY kind, message`, [since])).rows;
  const byId = new Map(counts.map((c) => [c.id, c.n]));
  await sender.email(`LoRaWAN report: last ${days} day(s)`, "Attached: uplink counts, downtime and readings (newest 20,000).", [
    { filename: "uplinks.csv", content: csv([["Device", "DevEUI", "Uplinks"], ...deviceList.map((d) => [d.name, d.id, byId.get(d.id) || 0])]) },
    { filename: "downtime.csv", content: csv([["Type", "Alert", "Minutes"], ...down.map((r) => [r.kind, r.message, r.minutes])]) },
    { filename: "readings.csv", content: csv([["Time", "Device", "DevEUI", "RSSI", "SNR", "SF", "Data"], ...readings.map((r) => Object.values(r))]) },
  ]);
}

async function checkReport(now = new Date()) {
  const mode = (process.env.REPORT_FREQUENCY || "").trim().toLowerCase();
  if (!["daily", "weekly"].includes(mode) || !sender.emailTo()) return;
  const hour = process.env.REPORT_HOUR ? Number(process.env.REPORT_HOUR) : 8;
  if (now.getHours() !== hour || (mode === "weekly" && now.getDay() !== 1)) return;
  const day = now.toDateString();
  if ((await query("SELECT 1 FROM alert_events WHERE kind = 'report' AND target = $1", [day])).rows.length) return;
  await sendReport(mode === "weekly" ? 7 : 1);
  await query("INSERT INTO alert_events (kind, target, message, ended_at) VALUES ('report', $1, 'Report sent', now())", [day]);
}

function start() {
  const every = (ms, job) => {
    let busy = false;   // a slow run is never started twice
    setInterval(async () => {
      if (busy || !chirpstack.isEnabled()) return;
      busy = true;
      try { await job(); } catch (err) { console.error(`❌ Monitor (${job.name}):`, err.message); }
      busy = false;
    }, ms).unref();
  };
  every(60000, checkGateways);
  every(600000, checkDevices);
  every(60000, checkReport);
}

module.exports = { start, checkGateways, checkDevices, checkReport };
