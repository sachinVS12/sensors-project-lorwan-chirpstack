const Gateway = require("../models/Gateway");
const chirpstack = require("./chirpstack.service");
const { EUI_REGEX, normEui } = require("../utils/eui");
const { isUniqueViolation } = require("../db/helpers");
const { withLock } = require("../utils/syncLock");

// Two-way gateway sync between this dashboard and the ChirpStack tenant in use.
//   only in ChirpStack            -> added to the dashboard (IP and port are unknown to ChirpStack, so they stay empty)
//   only here, never in ChirpStack -> created in ChirpStack
//   only here, was in ChirpStack   -> left alone (it was removed there; it is not created again)
//   in both                       -> the name in ChirpStack is used

// ChirpStack allows two gateways with one name, the dashboard does not
async function insertFromChirpstack(remote, tenantId) {
  const full = await chirpstack.findGateway(remote.gatewayEui);
  if (!full) return;
  const loc = remote.location || {};
  const hasLocation = !!(Number(loc.latitude) || Number(loc.longitude));
  const fields = {
    gatewayName: remote.name || remote.gatewayEui,
    gatewayEui: remote.gatewayEui,
    destinationIp: "",
    port: "",
    mode: "cloud",
    regionId: String((full.tags && full.tags.region_id) || "").toUpperCase(),
    latitude: hasLocation ? Number(loc.latitude) || 0 : null,
    longitude: hasLocation ? Number(loc.longitude) || 0 : null,
    altitude: hasLocation ? Number(loc.altitude) || 0 : null,
    csTenant: tenantId,
  };
  try {
    await Gateway.create(fields);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    await Gateway.create({ ...fields, gatewayName: `${fields.gatewayName} (${remote.gatewayEui})` });
  }
}

async function run() {
  const { tenantId, gateways } = await chirpstack.listTenantGateways();
  const local = await Gateway.list();
  const remote = new Map(gateways.map((g) => [g.gatewayEui, g]));
  const errors = [];
  // one gateway that fails must not stop the others
  const attempt = async (eui, fn) => {
    try {
      await fn();
    } catch (err) {
      errors.push(`${eui}: ${err.message}`);
    }
  };

  for (const gw of local) {
    const eui = normEui(gw.gatewayEui);
    const r = remote.get(eui);
    remote.delete(eui);
    await attempt(eui, async () => {
      if (r) {
        const patch = {};
        if (gw.csTenant !== tenantId) patch.csTenant = tenantId;
        if (r.name && r.name !== gw.gatewayName && !local.some((o) => o.gatewayName === r.name)) patch.gatewayName = r.name;
        if (Object.keys(patch).length) await Gateway.update(gw._id, patch);
      } else if (!gw.csTenant && EUI_REGEX.test(eui)) {
        await chirpstack.createGateway({ gatewayEui: eui, gatewayName: gw.gatewayName, regionId: gw.regionId || undefined });
        await Gateway.update(gw._id, { csTenant: tenantId });
      }
    });
  }
  for (const r of remote.values()) {
    if (EUI_REGEX.test(r.gatewayEui)) await attempt(r.gatewayEui, () => insertFromChirpstack(r, tenantId));
  }
  return errors;
}

// Never throws: when ChirpStack cannot be reached the dashboard still shows its own list.
async function syncGateways() {
  if (!chirpstack.isEnabled()) return;
  try {
    const errors = await withLock(run);
    if (errors.length) console.error("⚠️  Gateway sync:", errors.join("; "));
  } catch (err) {
    console.error("⚠️  Gateway sync failed:", err.message);
  }
}

module.exports = { syncGateways, withLock };
