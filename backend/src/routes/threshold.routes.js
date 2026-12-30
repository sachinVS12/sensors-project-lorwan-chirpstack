const express = require("express");
const { query } = require("../config/db");
const { fillFromHistory } = require("../services/latestReadings");

// Threshold page (admin and manager): a warning and a critical limit, and an e-mail switch, for each device parameter
const router = express.Router();
const { companyNodes } = require("../services/companyScope");

// a manager only reaches the devices that have a meter of the manager's company
const OWN_NODES = `SELECT m.node_id FROM meter_assignments m JOIN managers mg ON mg.company_id = m.company_id WHERE mg.id = $1`;
const managerId = (req) => (req.user?.role === "manager" ? req.user.id : null);

router.get("/", async (req, res) => {
  try {
    const own = managerId(req);
    const [{ rows: devices }, { rows: saved }] = await Promise.all([
      query(`
        SELECT n.dev_eui AS "devEui", n.device_name AS "deviceName", n.mqtt_topic AS topic, g.gateway_name AS gateway,
               ARRAY(SELECT c.company_name FROM meter_assignments m JOIN companies c ON c.id = m.company_id WHERE m.node_id = n.id
                     ${own ? "AND c.id = (SELECT company_id FROM managers WHERE id = $1)" : ""}) AS companies,
               l.readings
        FROM nodes n
        LEFT JOIN gateways g ON g.id = n.gateway_id
        LEFT JOIN latest_readings l ON l.dev_eui = n.dev_eui
        ${own ? `WHERE n.id IN (${OWN_NODES})` : ""}
        ORDER BY n.device_name`, own ? [own] : []),
      query(`SELECT dev_eui, parameter, warning, critical, email_alerts FROM parameter_thresholds`),
    ]);
    const limits = new Map(saved.map((t) => [`${t.dev_eui}|${t.parameter}`, t]));
    const rows = [];
    // a manager: also only the devices of the company's tenant
    const mine = own ? new Set((await companyNodes("manager", own)).map((n) => n.devEui)) : null;
    for (const { readings, ...device } of devices.filter((d) => !mine || mine.has(String(d.devEui).toLowerCase()))) {
      // measurements first, battery and signal last
      const latest = Object.values(readings || await fillFromHistory(device.devEui))
        .sort((a, b) => a.low - b.low || a.key.localeCompare(b.key));
      for (const p of latest) {
        const t = limits.get(`${device.devEui}|${p.key}`);
        rows.push({
          ...device, parameter: p.key, name: p.name, value: p.value, unit: p.unit, low: p.low,
          warning: t?.warning ?? null, critical: t?.critical ?? null, emailAlerts: t?.email_alerts ?? true,
        });
      }
    }
    res.json(rows);
  } catch (err) {
    console.error("❌ Thresholds:", err.message);
    res.status(500).json({ error: "Failed to load thresholds" });
  }
});

router.put("/:devEui", async (req, res) => {
  const { parameter, emailAlerts } = req.body || {};
  if (typeof parameter !== "string" || !parameter || parameter.length > 100) return res.status(400).json({ error: "Parameter is required" });
  const [warning, critical] = ["warning", "critical"].map((f) => (req.body[f] === "" || req.body[f] == null ? null : Number(req.body[f])));
  if ([warning, critical].some((v) => v !== null && !Number.isFinite(v))) return res.status(400).json({ error: "Enter numbers only" });
  try {
    const own = managerId(req);
    const eui = req.params.devEui.toLowerCase();
    const { rows } = own
      ? await query(`SELECT 1 FROM nodes WHERE dev_eui = $2 AND id IN (${OWN_NODES})`, [own, eui])
      : await query(`SELECT 1 FROM nodes WHERE dev_eui = $1`, [eui]);
    if (own && !(await companyNodes("manager", own)).some((n) => n.devEui === eui)) rows.length = 0;
    if (!rows.length) return own
      ? res.status(403).json({ error: "This device does not belong to your company" })
      : res.status(404).json({ error: "Device not found" });
    await query(`INSERT INTO parameter_thresholds (dev_eui, parameter, warning, critical, email_alerts) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (dev_eui, parameter) DO UPDATE SET warning = $3, critical = $4, email_alerts = $5`,
      [req.params.devEui.toLowerCase(), parameter, warning, critical, emailAlerts !== false]);
    res.json({ ok: true });
  } catch (err) {
    console.error("❌ Threshold save:", err.message);
    res.status(500).json({ error: "Failed to save the threshold" });
  }
});

module.exports = router;
