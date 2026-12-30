const SensorData = require("../models/SensorData");
const { onlyOwn } = require("../services/companyScope");

// Latest uplink per device (used to fill the tabular view on page load)
const getLatest = async (req, res) => {
  try {
    // One query: the newest uplink of every device that is not a "partial" dataset (a saved partial is a summary of
    // earlier chunks, with no RSSI / SNR of its own). It reads the index dev_eui + timestamp, not every saved uplink.
    let rows = await onlyOwn(req, await SensorData.latestPerDevice());
    if (req.query?.scope === "tenant" && !["manager", "user"].includes(req.user?.role)) {
      const own = await require("../services/tenantScope").adminDevices(await require("../models/Node").list());
      const euis = new Set(own.map((n) => String(n.devEui).toLowerCase()));
      rows = rows.filter((r) => euis.has(String(r.devEui).toLowerCase()));
    }
    res.json(rows);
  } catch (err) {
    console.error("❌ Error fetching latest data:", err.message);
    res.status(500).json({ error: "Failed to fetch latest data" });
  }
};

// Saved payloads of one device, for its graphs: GET /api/history?devEui=
// Only for a device the person may see: the company's (manager / user) or one of the tenant in use (admin).
const getHistory = async (req, res) => {
  const eui = String(req.query.devEui || "").trim().toLowerCase();
  if (!eui) return res.status(400).json({ error: "devEui is required" });
  try {
    const all = await require("../models/Node").list();
    const visible = ["manager", "user"].includes(req.user?.role)
      ? await onlyOwn(req, all)
      : await require("../services/tenantScope").adminDevices(all);
    if (!visible.some((n) => String(n.devEui).toLowerCase() === eui)) return res.status(404).json({ error: "Device not found" });
    res.json(await SensorData.samplesFor(eui));
  } catch (err) {
    console.error("❌ Error fetching payload history:", err.message);
    res.status(500).json({ error: "Failed to fetch payload history" });
  }
};

// Latest status (port 14), the one before it, and the recent RMS values (port 10) of one device: GET /api/node-status?devEui=
const getNodeStatus = async (req, res) => {
  const eui = String(req.query.devEui || "").trim().toLowerCase();
  if (!eui) return res.status(400).json({ error: "devEui is required" });
  try {
    res.json(await SensorData.nodeStatus(eui));
  } catch (err) {
    console.error("❌ Error fetching node status:", err.message);
    res.status(500).json({ error: "Failed to fetch node status" });
  }
};

module.exports = { getLatest, getHistory, getNodeStatus };
