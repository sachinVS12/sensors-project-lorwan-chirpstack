const Gateway = require("../models/Gateway");
const Node = require("../models/Node");
const SensorData = require("../models/SensorData");
const Downlink = require("../models/Downlink");
const { GATEWAY_ACTIVE_MINUTES } = require("../config/env");
const { companyNodes, totalsFor } = require("../services/companyScope");
const { normEui } = require("../utils/eui");

// Dashboard summary (gateways active/offline + chart data).
// A gateway is "active" if it forwarded an uplink in the last GATEWAY_ACTIVE_MINUTES
// (matched by gatewayId on the saved uplinks); otherwise it is "offline".
const getDashboard = async (req, res) => {
  try {
    const now = Date.now();
    const activeCutoff = now - GATEWAY_ACTIVE_MINUTES * 60 * 1000;
    const since24h = new Date(now - 24 * 60 * 60 * 1000);

    // a manager / user: only the devices of their company, their uplinks and the gateways they use
    const own = await companyNodes(req?.user?.role, req?.user?.id);
    const scoped = own ? await totalsFor(own.map((n) => n.devEui), since24h) : null;

    const [allGateways, lastSeenRows, perGatewayRows, hourlyRows, deviceCount, downlinkRows] =
      await Promise.all([
        Gateway.list(),
        scoped ? scoped.lastSeen : SensorData.lastSeenPerGateway(),          // [{ gatewayId, lastSeen }] from the index gateway_id + timestamp
        scoped ? scoped.perGateway : SensorData.countPerGateway(since24h),   // [{ gatewayId, count }]
        scoped ? scoped.perHour : SensorData.countPerHour(since24h),         // [{ hour, count }]; a saved partial dataset is not an uplink
        own ? own.length : Node.count(),
        scoped ? scoped.byStatus : Downlink.countByStatus(),                 // { queued, transmitted, acknowledged, failed }
      ]);

    const heard = new Set(lastSeenRows.map((r) => normEui(r.gatewayId)));
    const used = new Set((own || []).map((n) => n.gatewayId));
    const gateways = own ? allGateways.filter((g) => used.has(String(g._id)) || heard.has(normEui(g.gatewayEui))) : allGateways;

    // merge rows whose gatewayId only differs by case / separators
    const lastSeenByEui = new Map();
    for (const r of lastSeenRows) {
      const k = normEui(r.gatewayId);
      const t = r.lastSeen ? new Date(r.lastSeen).getTime() : 0;
      if (t > (lastSeenByEui.get(k) || 0)) lastSeenByEui.set(k, t);
    }
    const countByEui = new Map();
    for (const r of perGatewayRows) {
      const k = normEui(r.gatewayId);
      countByEui.set(k, (countByEui.get(k) || 0) + r.count);
    }

    const gatewayList = gateways.map((g) => {
      const k = normEui(g.gatewayEui);
      const last = lastSeenByEui.get(k) || null;
      return {
        id: String(g._id),
        name: g.gatewayName,
        eui: g.gatewayEui,
        mode: g.mode,
        lastSeen: last ? new Date(last).toISOString() : null,
        status: last && last >= activeCutoff ? "active" : "offline",
        uplinks24h: countByEui.get(k) || 0,
      };
    });

    // uplinks per gateway (registered gateways first, then any unregistered ones that were heard)
    const registered = new Set(gateways.map((g) => normEui(g.gatewayEui)));
    const uplinksPerGateway = gatewayList.map((g) => ({ label: g.name, value: g.uplinks24h }));
    for (const [k, count] of countByEui) {
      if (!registered.has(k)) uplinksPerGateway.push({ label: k, value: count });
    }

    // last 24 hourly buckets (UTC hour starts), zero-filled
    const hourMs = 60 * 60 * 1000;
    const currentHour = Math.floor(now / hourMs) * hourMs;
    const hourlyMap = new Map(hourlyRows.map((r) => [r.hour, r.count]));
    const uplinksPerHour = [];
    for (let i = 23; i >= 0; i--) {
      const iso = new Date(currentHour - i * hourMs).toISOString();
      uplinksPerHour.push({ hour: iso, count: hourlyMap.get(iso) || 0 });
    }

    const downlinkByStatus = downlinkRows;

    res.json({
      generatedAt: new Date(now).toISOString(),
      activeMinutes: GATEWAY_ACTIVE_MINUTES,
      totals: {
        gateways: gatewayList.length,
        active: gatewayList.filter((g) => g.status === "active").length,
        offline: gatewayList.filter((g) => g.status === "offline").length,
        devices: deviceCount,
        uplinks24h: uplinksPerHour.reduce((sum, h) => sum + h.count, 0),
      },
      gateways: gatewayList,
      uplinksPerHour,
      uplinksPerGateway,
      downlinkByStatus,
    });
  } catch (err) {
    console.error("❌ Error building dashboard:", err.message);
    res.status(500).json({ error: "Failed to load dashboard" });
  }
};

module.exports = { getDashboard };
