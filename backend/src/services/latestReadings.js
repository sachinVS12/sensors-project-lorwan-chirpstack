// The latest value of every parameter of a device, kept ready (table latest_readings), so the Threshold page does not
// have to read thousands of stored samples each time it opens. Filled from the history once, then updated by each uplink.
const { query } = require("../config/db");
const { readParameters } = require("./parameters");

const byKey = (params) => Object.fromEntries(params.map((p) => [p.key, p]));

// a new uplink: replaces the values it carries (nothing to do until the device's history was read once)
const updateLatest = (devEui, uplink) =>
  query("UPDATE latest_readings SET readings = readings || $2::jsonb WHERE dev_eui = $1", [devEui, JSON.stringify(byKey(readParameters(uplink)))]);

// first time for a device: the last 40 uplinks (different ports carry different parameters)
async function fillFromHistory(devEui) {
  const { rows } = await query(`SELECT decoded_payload, rssi, snr FROM sensor_data WHERE dev_eui = $1 ORDER BY "timestamp" DESC LIMIT 40`, [devEui]);
  const latest = {};
  for (const r of rows) for (const p of readParameters({ decodedPayload: r.decoded_payload, rssi: r.rssi, snr: r.snr })) latest[p.key] ??= p;   // newest first
  if (rows.length) await query("INSERT INTO latest_readings (dev_eui, readings) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING", [devEui, JSON.stringify(latest)]);
  return latest;
}

module.exports = { updateLatest, fillFromHistory };
