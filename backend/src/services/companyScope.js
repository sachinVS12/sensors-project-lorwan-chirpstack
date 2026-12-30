// What a manager / user may see: only the devices that have a meter of their company (Meters page) AND that are in the
// company's ChirpStack tenant (the company's Tenant ID).
// The admin is not limited. A manager / user without a company, or without such a device, sees nothing.
const { query } = require("../config/db");

const TABLES = { manager: "managers", user: "users" };

// -> null for the admin, otherwise [{ id, devEui, gatewayId }] of the company's devices
async function companyNodes(role, id) {
  if (role !== "manager" && role !== "user") return null;
  const { rows: all } = await query(
    `SELECT n.id, n.dev_eui, n.gateway_id, n.application_id, c.network_id FROM nodes n
       JOIN meter_assignments m ON m.node_id = n.id JOIN ${TABLES[role]} p ON p.company_id = m.company_id
       JOIN companies c ON c.id = p.company_id WHERE p.id = $1`, [id]);
  if (!all.length) return [];
  const apps = await require("./tenantScope").applicationsOf(all[0].network_id);
  const unique = new Map(all.filter((r) => apps.has(String(r.application_id).toLowerCase())).map((r) => [r.id, r]));
  const rows = [...unique.values()];
  return rows.map((r) => ({ id: String(r.id), devEui: String(r.dev_eui).toLowerCase(), gatewayId: r.gateway_id ? String(r.gateway_id) : "" }));
}

// keeps the rows (devices, uplinks) of the signed-in person's company
async function onlyOwn(req, rows) {
  const own = await companyNodes(req?.user?.role, req?.user?.id);
  if (!own) return rows;
  const euis = new Set(own.map((n) => n.devEui));
  return rows.filter((r) => euis.has(String(r.devEui).toLowerCase()));
}

// the Dashboard totals of some devices only (same shapes as the SensorData / Downlink functions)
async function totalsFor(devEuis, since) {
  const [lastSeen, perGateway, perHour, downlinks] = await Promise.all([
    query(`SELECT gateway_id, max("timestamp") AS last_seen FROM sensor_data WHERE dev_eui = ANY($1) AND gateway_id > '' GROUP BY gateway_id`, [devEuis]),
    query(`SELECT gateway_id, count(*) AS n FROM sensor_data WHERE dev_eui = ANY($1) AND "timestamp" >= $2 AND gateway_id > '' GROUP BY gateway_id`, [devEuis, since]),
    query(`SELECT to_char(date_trunc('hour', "timestamp" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS".000Z"') AS hour, count(*) AS n
             FROM sensor_data WHERE dev_eui = ANY($1) AND "timestamp" >= $2 AND (decoded_payload->>'kind') IS DISTINCT FROM 'partial' GROUP BY 1`, [devEuis, since]),
    query(`SELECT status, count(*) AS n FROM downlinks WHERE lower(dev_eui) = ANY($1) GROUP BY status`, [devEuis]),
  ]);
  const byStatus = { queued: 0, transmitted: 0, acknowledged: 0, failed: 0 };
  for (const r of downlinks.rows) if (r.status in byStatus) byStatus[r.status] = Number(r.n);
  return {
    lastSeen: lastSeen.rows.map((r) => ({ gatewayId: r.gateway_id, lastSeen: r.last_seen })),
    perGateway: perGateway.rows.map((r) => ({ gatewayId: r.gateway_id, count: Number(r.n) })),
    perHour: perHour.rows.map((r) => ({ hour: r.hour, count: Number(r.n) })),
    byStatus,
  };
}

module.exports = { companyNodes, onlyOwn, totalsFor };
