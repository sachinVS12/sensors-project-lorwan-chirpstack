// Which devices belong to which ChirpStack tenant: a device is in an application, and an application is in one tenant.
// The answer of ChirpStack is kept in the table tenant_applications, so it still works while ChirpStack is down.
// A tenant whose applications are unknown has no devices: nothing of another tenant is ever shown by mistake.
const { query } = require("../config/db");
const settings = require("./chirpstackSettings");
const chirpstack = require("./chirpstack.service");

const KEEP_MS = 30 * 1000;
const kept = new Map();   // tenantId -> { at, ids: Promise<Set> }
settings.onChange(() => kept.clear());

// the key saved for this tenant (Settings > Tenant Keys), else the connection in use
async function tokenFor(tenantId) {
  const row = await require("../models/TenantCredential").findByTenantId(tenantId);
  return row ? require("./credentialCrypto").decrypt(row.apiTokenEnc, row._id) : settings.get().apiToken;
}

async function load(tenantId) {
  try {
    const ids = (await chirpstack.listApplicationIds(tenantId, await tokenFor(tenantId))).map((id) => String(id).toLowerCase());
    await query(`DELETE FROM tenant_applications WHERE tenant_id = $1 AND NOT (application_id = ANY($2))`, [tenantId, ids]);
    await query(`INSERT INTO tenant_applications (application_id, tenant_id) SELECT unnest($2::text[]), $1
                 ON CONFLICT (application_id) DO UPDATE SET tenant_id = $1`, [tenantId, ids]);
    return new Set(ids);
  } catch (err) {
    console.error(`⚠️  Could not read the applications of tenant ${tenantId}, using the saved list: ${err.message}`);
    const { rows } = await query(`SELECT application_id FROM tenant_applications WHERE tenant_id = $1`, [tenantId]);
    return new Set(rows.map((r) => r.application_id));
  }
}

// -> Set of the application IDs (lower case) of one tenant
function applicationsOf(tenantId) {
  const id = String(tenantId || "").trim().toLowerCase();
  if (!id) return Promise.resolve(new Set());
  let hit = kept.get(id);
  if (!hit || Date.now() - hit.at >= KEEP_MS) {
    hit = { at: Date.now(), ids: load(id) };
    kept.set(id, hit);
    hit.ids.catch(() => kept.delete(id));
  }
  return hit.ids;
}

// The admin looks at the tenant chosen on the Topology page. null = no ChirpStack connection, so no tenants to separate.
async function adminDevices(nodes) {
  if (!chirpstack.isEnabled()) return nodes;
  let apps;
  try {
    apps = await applicationsOf(await chirpstack.getTenantId());
  } catch (err) {
    console.error("⚠️  The tenant in use is unknown:", err.message);
    return [];
  }
  return nodes.filter((n) => apps.has(String(n.applicationId).toLowerCase()));
}

module.exports = { applicationsOf, adminDevices };
