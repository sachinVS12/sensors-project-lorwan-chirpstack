const { query, isTimescale } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");
const { cached, ready, quick, PREFIX } = require("../utils/redisCache");
const { createTtlCache } = require("../utils/ttlCache");

// The Dashboard and the Location map ask for these totals every 10-15 seconds from every open browser, and each one scans
// the uplink table. Sharing the answer for 5 seconds keeps them cheap with many tabs open; the screens refresh slower than that.
const SHARE_MS = Number(process.env.AGGREGATE_CACHE_MS) >= 0 ? Number(process.env.AGGREGATE_CACHE_MS) : 5000;
const memory = createTtlCache(SHARE_MS);
// memory first (calls that arrive together share one lookup), then Redis when REDIS_URL is set
const shared = (key, load, dateKeys) => memory(key, () => cached(key, SHARE_MS, load, dateKeys));
const minute = (d) => Math.floor(new Date(d).getTime() / 60000);   // "since" moves every call: round it so calls can share

// Latest uplink per device: cached under a version number that every change raises, so an old answer is never read again
// (also not one that was being loaded while the change happened). The TTL covers changes that Redis missed.
const LATEST_VERSION = `${PREFIX}latest:version`;
const LATEST_MS = 30000;
function latestChanged() {
  const client = ready();
  if (client) quick(client.incr(LATEST_VERSION)).catch(() => {});
}
async function latestCached(load) {
  const client = ready();
  if (!client) return load();
  let version;
  try { version = (await quick(client.get(LATEST_VERSION))) || "0"; } catch { return load(); }
  return cached(`latest:${version}`, LATEST_MS, load);
}

// Uplinks received from the MQTT broker (table sensor_data).
// decodedPayload.kind = "partial" marks a saved unfinished chunk dataset: it is not an uplink of its own (no RSSI / SNR).
const table = defineTable("sensor_data", {
  columns: ["deviceName", "devEui", "timestamp", "rssi", "snr", "fPort", "data", "decodedPayload", "gatewayId", "frequency", "dataRate", "spreadingFactor", "fCnt"],
  json: ["decodedPayload"],
  timestamps: true,
  idType: "bigint",
});

const NOT_PARTIAL = `(decoded_payload->>'kind') IS DISTINCT FROM 'partial'`;   // also true when there is no payload / no kind
const HAS_GATEWAY = `gateway_id IS NOT NULL AND gateway_id <> ''`;

module.exports = {
  ...table,
  // a hypertable's own statistics / size live in TimescaleDB functions: the parent table alone reports almost nothing
  async estimatedCount() {
    if (!isTimescale()) return table.estimatedCount();
    const est = Number((await query("SELECT approximate_row_count('sensor_data') AS n")).rows[0]?.n);
    if (Number.isFinite(est) && est >= 100000) return est;
    return Number((await query("SELECT count(*) AS n FROM sensor_data")).rows[0].n);
  },
  async dataSize() {
    if (!isTimescale()) return table.dataSize();
    return Number((await query("SELECT hypertable_size('sensor_data') AS n")).rows[0].n);
  },

  // TimescaleDB only: drop chunks older than `days` automatically (days <= 0 removes the policy). Whole chunks go, so the oldest
  // data can stay up to one chunk (7 days) longer than the setting.
  async applyRetentionPolicy(days) {
    await query("SELECT remove_retention_policy('sensor_data', if_exists => true)");
    if (days > 0) await query("SELECT add_retention_policy('sensor_data', make_interval(secs => $1::double precision))", [days * 86400]);
  },

  async create(fields) {
    const when = new Date(fields.timestamp);
    if (Number.isNaN(when.getTime())) throw new Error(`Invalid uplink time: ${fields.timestamp}`);
    const saved = await table.insert({ ...fields, timestamp: when });
    latestChanged();
    return saved;
  },

  // the newest uplink of every device that is not a "partial" dataset (fills the tabular view on page load)
  latestPerDevice() {
    return latestCached(async () => toDocs(await query(
      // jumps from device to device in the (dev_eui, timestamp) index instead of reading every saved uplink
      `WITH RECURSIVE d AS (
         (SELECT dev_eui FROM sensor_data ORDER BY dev_eui LIMIT 1)
         UNION ALL
         SELECT (SELECT s.dev_eui FROM sensor_data s WHERE s.dev_eui > d.dev_eui ORDER BY s.dev_eui LIMIT 1) FROM d WHERE d.dev_eui IS NOT NULL
       )
       SELECT l.* FROM d CROSS JOIN LATERAL (
         SELECT * FROM sensor_data WHERE dev_eui = d.dev_eui AND ${NOT_PARTIAL} ORDER BY "timestamp" DESC LIMIT 1
       ) l ORDER BY d.dev_eui`,
    )));
  },

  // The newest saved uplinks of one device that carry samples, oldest first (Payload History / Latest graphs).
  // "partial" summaries are left out: the pages never received them live either.
  async samplesFor(devEui, limit = 300) {
    return toDocs(await query(
      `SELECT "timestamp", decoded_payload FROM sensor_data
        WHERE dev_eui = $1 AND decoded_payload ?| array['samples', 'chunkSamples'] AND ${NOT_PARTIAL}
        ORDER BY "timestamp" DESC LIMIT $2`, [devEui, limit])).reverse();
  },

  // The newest two status uplinks (port 14) and the newest RMS uplinks (port 10) of one device, for the Node status panel.
  // Reads the (dev_eui, timestamp) index, so it stays cheap however many uplinks are saved.
  async nodeStatus(devEui, rmsLimit = 30) {
    const eui = String(devEui || "").trim().toLowerCase();
    const one = (kind, limit) => query(
      `SELECT "timestamp", decoded_payload FROM sensor_data
        WHERE dev_eui = $1 AND (decoded_payload->>'kind') = $2 ORDER BY "timestamp" DESC LIMIT $3`,
      [eui, kind, limit],
    );
    const [st, rms] = await Promise.all([one("status", 2), one("rms", rmsLimit)]);
    return {
      status: st.rows[0] ? { timestamp: st.rows[0].timestamp, ...st.rows[0].decoded_payload } : null,
      previousStatus: st.rows[1] ? { timestamp: st.rows[1].timestamp, ...st.rows[1].decoded_payload } : null,
      rms: rms.rows.reverse().map((r) => ({ timestamp: r.timestamp, x: r.decoded_payload.rms_x_mg, y: r.decoded_payload.rms_y_mg, z: r.decoded_payload.rms_z_mg })),
    };
  },

  // [{ gatewayId, lastSeen: Date }]  when each gateway was last heard (index gateway_id + timestamp)
  lastSeenPerGateway() {
    return shared("lastSeen", async () => {
    // one index jump per gateway (index gateway_id + timestamp), however many uplinks are saved
    const res = await query(
      `WITH RECURSIVE g AS (
         (SELECT gateway_id FROM sensor_data WHERE gateway_id > '' ORDER BY gateway_id LIMIT 1)
         UNION ALL
         SELECT (SELECT s.gateway_id FROM sensor_data s WHERE s.gateway_id > g.gateway_id ORDER BY s.gateway_id LIMIT 1) FROM g WHERE g.gateway_id IS NOT NULL
       )
       SELECT g.gateway_id, (SELECT max("timestamp") FROM sensor_data s WHERE s.gateway_id = g.gateway_id) AS last_seen
         FROM g WHERE g.gateway_id IS NOT NULL`,
    );
    return res.rows.map((r) => ({ gatewayId: r.gateway_id, lastSeen: r.last_seen }));
    }, ["lastSeen"]);
  },

  // [{ gatewayId, count }]  uplinks per gateway since a time
  countPerGateway(since) {
    return shared(`perGateway:${minute(since)}`, async () => {
      const res = await query(`SELECT gateway_id, count(*) AS n FROM sensor_data WHERE "timestamp" >= $1 AND ${HAS_GATEWAY} GROUP BY gateway_id`, [since]);
      return res.rows.map((r) => ({ gatewayId: r.gateway_id, count: Number(r.n) }));
    });
  },

  // [{ hour: "2026-12-09T05:00:00.000Z", count }]  uplinks per UTC hour since a time (partial datasets are not uplinks)
  countPerHour(since) {
    return shared(`perHour:${minute(since)}`, async () => {
    const res = await query(
      `SELECT to_char(date_trunc('hour', "timestamp" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') AS hour, count(*) AS n
         FROM sensor_data WHERE "timestamp" >= $1 AND ${NOT_PARTIAL} GROUP BY 1`,
      [since],
    );
    return res.rows.map((r) => ({ hour: r.hour, count: Number(r.n) }));
    });
  },

  // [{ day: "2026-12-09", count }]  uplinks per UTC day since a time
  async countPerDay(since) {
    const res = await query(
      `SELECT to_char("timestamp" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n FROM sensor_data WHERE "timestamp" >= $1 GROUP BY 1`,
      [since],
    );
    return res.rows.map((r) => ({ day: r.day, count: Number(r.n) }));
  },

  // [{ devEui, name, count }]  the devices with the most uplinks since a time (name = the newest name saved for that DevEUI)
  async topDevices(since, limit) {
    const res = await query(
      `SELECT dev_eui, (array_agg(device_name ORDER BY "timestamp" DESC))[1] AS name, count(*) AS n
         FROM sensor_data WHERE "timestamp" >= $1 GROUP BY dev_eui ORDER BY n DESC, dev_eui LIMIT $2`,
      [since, limit],
    );
    return res.rows.map((r) => ({ devEui: r.dev_eui, name: r.name, count: Number(r.n) }));
  },

  // the saved uplinks of a device follow it to its new DevEUI; returns how many
  moveDevice: async (oldEui, newEui) => {
    const { rowCount } = await query("UPDATE sensor_data SET dev_eui = $2, updated_at = now() WHERE dev_eui = $1", [oldEui, newEui]);
    latestChanged();
    return rowCount;
  },

  // SENSOR_DATA_RETENTION_DAYS: deletes uplinks older than this many days, 10 000 at a time (a first run on a big table never holds one
  // huge transaction); returns how many were deleted
  async deleteOlderThanDays(days, batch = 10000) {
    let total = 0;
    for (;;) {
      const res = await query(
        `DELETE FROM sensor_data WHERE id IN (
           SELECT id FROM sensor_data WHERE "timestamp" < now() - make_interval(secs => $1::double precision) ORDER BY "timestamp" LIMIT $2)`,
        [days * 86400, batch],
      );
      total += res.rowCount;
      if (res.rowCount < batch) return total;
    }
  },
};
