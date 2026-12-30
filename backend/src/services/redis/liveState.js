// Short-lived state in Redis. PostgreSQL stays the record; everything here may be lost and rebuilds from new events.
//   status:<device|gateway>:<eui>   Hash with TTL: it exists while the device / gateway is online
//   online:<device|gateway>         Set of those last seen online, so that an expired Hash is noticed
//   downlinks:<devEui>              Hash downlinkId -> delivery status
const alerts = require("./alerts");
const options = require("../../config/redisOptions");
const { ready, quick, PREFIX } = require("../../utils/redisCache");
const { normEui } = require("../../utils/eui");
const { deviceNames, disabledDevices } = require("../deviceRegistry");
const Gateway = require("../../models/Gateway");

const ttl = { device: options.deviceOfflineSeconds, gateway: options.gatewayOfflineSeconds };
const statusKey = (type, eui) => `${PREFIX}status:${type}:${eui}`;
const onlineKey = (type) => `${PREFIX}online:${type}`;
const DOWNLINK_STATUS = { queued: "pending", transmitted: "sent", acknowledged: "acknowledged", failed: "failed" };

// eui -> name of the gateways saved in the dashboard
const savedGateways = async (list = () => Gateway.list()) => new Map((await list()).map((g) => [normEui(g.gatewayEui), g.gatewayName]));

async function seen(type, eui, fields) {
  const client = ready();
  if (!client || !eui) return;
  const key = statusKey(type, eui);
  const [, , added] = await quick(client.multi()
    .hSet(key, { lastSeen: new Date().toISOString(), ...fields })
    .expire(key, ttl[type])
    .sAdd(onlineKey(type), eui)
    .exec());
  // "back online" only after an offline alert, not for every first sighting
  if (added && (await quick(client.getDel(`${PREFIX}offline:${type}:${eui}`)))) {
    const name = type === "device" ? deviceNames[eui] : (await savedGateways().catch(() => new Map())).get(eui);
    await alerts.raise({ kind: `${type}-online`, severity: "info", message: `${type === "device" ? "Device" : "Gateway"} ${name || eui} is online again` });
  }
}

const text = (v) => (v === undefined || v === null ? "" : String(v));

// one uplink as received from ChirpStack: the device and every gateway that heard it are online
async function trackUplink(data) {
  const devEui = String(data.deviceInfo?.devEui || "").toLowerCase();
  const rx = Array.isArray(data.rxInfo) ? data.rxInfo : [];
  await Promise.all([
    seen("device", devEui, { rssi: text(rx[0]?.rssi), snr: text(rx[0]?.snr), fCnt: text(data.fCnt) }),
    ...rx.map((r) => seen("gateway", normEui(r.gatewayId || ""), { rssi: text(r.rssi), snr: text(r.snr) })),
  ]);
}

// Raises one alert for each device / gateway whose status expired. SREM answers 1 for one instance only.
// listeningSeconds = how long uplinks could be received without a gap: after a restart or an outage nothing is declared
// offline until a full timeout has passed, because its messages may simply not have reached us.
async function sweep({ listeningSeconds = Infinity, listGateways } = {}) {
  const client = ready();
  if (!client) return;
  for (const type of ["device", "gateway"]) {
    if (listeningSeconds < ttl[type]) continue;
    const gone = [];
    for (const eui of await client.sMembers(onlineKey(type))) {
      if (!(await client.exists(statusKey(type, eui)))) gone.push(eui);
    }
    if (!gone.length) continue;
    // switched off, deleted or never saved in the dashboard: forgotten without an alert
    const gateways = type === "gateway" ? await savedGateways(listGateways) : null;
    for (const eui of gone) {
      const name = gateways ? gateways.get(eui) : !disabledDevices.has(eui) && deviceNames[eui];
      if (!(await client.sRem(onlineKey(type), eui)) || !name) continue;
      await client.set(`${PREFIX}offline:${type}:${eui}`, "1", { EX: 30 * 86400 });
      await alerts.raise({ kind: `${type}-offline`, severity: "warning", message: `${type === "device" ? "Device" : "Gateway"} ${name} is offline` });
    }
  }
}

async function trackDownlink(downlink, event) {
  const client = ready();
  if (!client || !downlink?.devEui) return;
  const key = `${PREFIX}downlinks:${String(downlink.devEui).toLowerCase()}`;
  if (event === "deleted") return void (await quick(client.hDel(key, String(downlink._id))));
  const entry = { status: DOWNLINK_STATUS[downlink.status] || downlink.status, fPort: downlink.fPort, updatedAt: new Date().toISOString() };
  await quick(client.multi().hSet(key, String(downlink._id), JSON.stringify(entry)).expire(key, 7 * 86400).exec());
}

// everything that is online now: { devices: { eui: {...} }, gateways: { eui: {...} } }, or null without Redis
async function snapshot() {
  const client = ready();
  if (!client) return null;
  const out = {};
  for (const type of ["device", "gateway"]) {
    const euis = await client.sMembers(onlineKey(type));
    const rows = await Promise.all(euis.map((eui) => client.hGetAll(statusKey(type, eui))));
    out[`${type}s`] = Object.fromEntries(euis.map((eui, i) => [eui, rows[i]]).filter(([, row]) => row.lastSeen));
  }
  return out;
}

async function downlinksOf(devEui) {
  const client = ready();
  if (!client) return null;
  const all = await client.hGetAll(`${PREFIX}downlinks:${String(devEui).toLowerCase()}`);
  return Object.entries(all).map(([id, json]) => ({ id, ...JSON.parse(json) }));
}

module.exports = { trackUplink, trackDownlink, sweep, snapshot, downlinksOf };
