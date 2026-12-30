const liveState = require("../services/redis/liveState");

const answer = (load) => async (req, res) => {
  try {
    const data = await load(req);
    res.set("Cache-Control", "no-store");
    res.json(data ? { enabled: true, ...data } : { enabled: false });
  } catch (err) {
    console.error("❌ Error reading live status:", err.message);
    res.status(503).json({ error: "Live status is not available" });
  }
};

// GET /api/live-status                     devices and gateways that are online now
const getStatus = answer(() => liveState.snapshot());
// GET /api/live-status/downlinks/:devEui   delivery status of the device's recent downlinks
const getDownlinkStatus = answer(async (req) => {
  const downlinks = await liveState.downlinksOf(req.params.devEui);
  return downlinks && { downlinks };
});

module.exports = { getStatus, getDownlinkStatus };
