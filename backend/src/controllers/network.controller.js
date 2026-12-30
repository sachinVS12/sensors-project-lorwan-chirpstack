const chirpstack = require("../services/chirpstack.service");
const settings = require("../services/chirpstackSettings");
const tenantCredentials = require("../services/tenantCredentials");

// GET /api/network/status   the three cards of Network > Status, for the tenant in use
//   -> { enabled, devices, gateways (counts), deviceList, gatewayList, dataRates: [{ sf, count }],
//        uplinksPerHour: [{ hour, count }] (last 24 h), signal: [{ id, name, rssi, snr, uplinks }] (last 24 h, weakest first) }
const getStatus = async (req, res) => {
  if (!chirpstack.isEnabled()) return res.json({ enabled: false });
  try {
    const { devices, gateways, deviceList, gatewayList } = await chirpstack.getTenantStatus();
    const devEuis = deviceList.map((d) => d.id);
    let uplinksPerHour = [], signal = [];
    let dataRates = []; // devices per spreading factor of their newest uplink (from the saved uplinks)
    try {
      const { query } = require("../config/db");
      const r = await query(
        `SELECT sf, count(*)::int AS count FROM (
           SELECT DISTINCT ON (lower(dev_eui)) spreading_factor AS sf FROM sensor_data
           WHERE lower(dev_eui) = ANY($1) AND spreading_factor IS NOT NULL
           ORDER BY lower(dev_eui), "timestamp" DESC
         ) newest GROUP BY sf ORDER BY sf`,
        [devEuis]
      );
      dataRates = r.rows;
      const hourMs = 3600000, current = Math.floor(Date.now() / hourMs) * hourMs;
      const since = new Date(current - 23 * hourMs);
      const { totalsFor } = require("../services/companyScope");
      const perHour = new Map((await totalsFor(devEuis, since)).perHour.map((h) => [h.hour, h.count]));
      uplinksPerHour = Array.from({ length: 24 }, (_, i) => {
        const hour = new Date(since.getTime() + i * hourMs).toISOString();
        return { hour, count: perHour.get(hour) || 0 };
      });
      const s = await query(
        `SELECT lower(dev_eui) AS id, round(avg(rssi)::numeric, 1)::float AS rssi, round(avg(snr)::numeric, 1)::float AS snr, count(*)::int AS uplinks
           FROM sensor_data WHERE lower(dev_eui) = ANY($1) AND "timestamp" >= $2 AND rssi IS NOT NULL
          GROUP BY 1 ORDER BY 2`,
        [devEuis, since]
      );
      const names = new Map(deviceList.map((d) => [d.id, d.name]));
      signal = s.rows.map((row) => ({ ...row, name: names.get(row.id) || row.id }));
    } catch (err) {
      console.error("❌ Uplink figures could not be read:", err.message);
    }
    res.json({ enabled: true, devices, gateways, deviceList, gatewayList, dataRates, uplinksPerHour, signal });
  } catch (err) {
    console.error("❌ ChirpStack status error:", err.message);
    res.status(502).json({ error: `Could not read the status from ChirpStack: ${err.message}` });
  }
};

// Network > ChirpStack: the state of the connection at a glance, and a Test Connection button.
//   GET /api/network   { enabled, apiUrl, connected, error, canManageTenants, tenant: { id, name, source }, counts: { tenants, applications, deviceProfiles } }
//   canManageTenants: true when the API key may list tenants (an admin key), false when it works but may not (a key of one tenant), null when unknown
// The tenant and its token are chosen on the Topology page (activation of a saved Tenant Key); the address is in backend/.env. Of the token only the last 4 characters are part of the answer (token.hint), never the token itself.
const tenantSource = (st) => (st.values.tenantId ? "Settings" : st.env.tenantId ? ".env" : "first tenant");

// The page never waits longer than this for ChirpStack: what is not there by then is shown as unknown, the answer is marked
// "X-Stale: 1" and the calls go on in the background (their result is cached), so the page asks again a moment later and gets it.
// Normally everything is already in memory (the server keeps it warm), so this budget only matters right after a start or a
// settings change: then the page gets what is there after a moment and fills in the rest by asking again.
const OVERVIEW_BUDGET_MS = 400;
const PENDING = Symbol("pending");
const within = (p, ms) => {
  let timer;
  const t = new Promise((resolve) => { timer = setTimeout(() => resolve(PENDING), ms); });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
};
// Promise.allSettled, but a call still running after the budget counts as { status: "pending" }
const settleWithin = (promises, ms) =>
  Promise.all(promises.map((p) => within(Promise.resolve(p).then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason })), ms)
    .then((r) => (r === PENDING ? { status: "pending" } : r))));

// GET /api/network[?fresh=1]   fresh = Refresh / Test Connection: check the connection now instead of using the cached check
// Also answers tenants: [{ id, name }] (or null when this key may not list them), so the Tenants tab needs no second request.
const getNetwork = async (req, res) => {
  const eff = settings.get();
  const base = { enabled: chirpstack.isEnabled(), apiUrl: eff.apiUrl, connected: false, error: "", canManageTenants: null, token: { set: !!eff.apiToken, hint: eff.apiToken && eff.apiToken.length >= 12 ? `…${eff.apiToken.slice(-4)}` : "" }, tenant: null, counts: { tenants: null, applications: null, deviceProfiles: null } };
  if (!base.enabled) return res.json(base);

  const started = Date.now();
  const st = settings.status();
  const fresh = req.query && (req.query.fresh === "1" || req.query.fresh === "true");
  // every call on its own (a key limited to one tenant cannot list tenants but can still read its applications), all at once,
  // and every one of them answered from the cache when it can (the connection check too, unless fresh)
  const [probe, tenantId, tenants, apps, profiles] = await settleWithin([
    chirpstack.probeConnection({ fresh }),
    chirpstack.tenantInUse(),
    chirpstack.listTenants(),
    chirpstack.listApplications(),
    chirpstack.listDeviceProfiles(),
  ], OVERVIEW_BUDGET_MS);

  let pending = [probe, tenantId, tenants, apps, profiles].some((r) => r.status === "pending");
  const stale = (r) => r.status === "fulfilled" && chirpstack.isStaleResult(r.value);
  if (stale(tenants) || stale(apps) || stale(profiles) || (probe.status === "fulfilled" && probe.value.stale)) pending = true;

  const out = { ...base, tenants: null };
  if (tenants.status === "fulfilled") {
    out.counts.tenants = tenants.value.length;
    out.tenants = tenants.value.map((t) => ({ id: t.id, name: t.name }));
  }
  if (apps.status === "fulfilled") out.counts.applications = apps.value.length;
  if (profiles.status === "fulfilled") out.counts.deviceProfiles = profiles.value.length;
  if (tenantId.status === "fulfilled") {
    const found = tenants.status === "fulfilled" ? tenants.value.find((t) => String(t.id).toLowerCase() === String(tenantId.value).toLowerCase()) : null;
    out.tenant = { id: tenantId.value, name: found ? found.name : "", source: tenantSource(st) };
    // a key of one tenant cannot list tenants, but may read its own tenant by ID: then the name and the row of the Tenants tab still show
    // (cached, so this is no extra wait on the next loads)
    if (!found && tenants.status === "rejected") {
      try {
        const t = await within(chirpstack.getTenantCached(tenantId.value), OVERVIEW_BUDGET_MS);
        if (t === PENDING) pending = true;
        else if (t) {
          out.tenant.name = t.name || "";
          out.tenantDetail = {
            id: t.id || tenantId.value,
            name: t.name || "",
            description: t.description || "",
            canHaveGateways: !!t.canHaveGateways,
            maxGatewayCount: Number(t.maxGatewayCount) || 0,
            maxDeviceCount: Number(t.maxDeviceCount) || 0,
          };
        }
      } catch {
        // refused too: the page then shows only the ID
      }
    }
  }
  const check = probe.status === "fulfilled" ? probe.value.value : null;
  if (check) {
    out.connected = check.ok;
    if (!check.ok) out.error = check.error;
  } else if (apps.status === "fulfilled" && !stale(apps)) {
    out.connected = true;   // the check is still running, but ChirpStack just answered with the applications
  } else {
    out.error = probe.status === "pending" ? "Still checking the connection..." : "Cannot reach ChirpStack";
  }
  // the tenant list is the one call only an admin key may make: connected, but refused there = a key of one tenant
  if (out.connected) {
    if (tenants.status === "fulfilled") out.canManageTenants = true;
    else if (tenants.status === "rejected" && (tenants.reason.status === 401 || tenants.reason.status === 403)) out.canManageTenants = false;
  }
  if (pending) res.set("X-Stale", "1");
  const took = Date.now() - started;
  res.set("Server-Timing", `overview;dur=${took}`);
  if (took > 1000) console.warn(`⏱️  GET /api/network took ${took} ms (ChirpStack slow?)`);
  res.json(out);
};

// GET /api/network/active   { enabled, tenant: { id, name, source } | null }   only the tenant the dashboard works with, for the Topology page.
// Unlike GET /api/network it makes no ChirpStack call of its own: the ID comes from the settings (only when no tenant is set anywhere is the
// first tenant looked up, once). The name is filled in when the tenant list is already in memory, otherwise it is empty.
const getActiveTenant = async (req, res) => {
  if (!chirpstack.isEnabled()) return res.json({ enabled: false, tenant: null });
  try {
    const id = await chirpstack.tenantInUse();
    const cached = chirpstack.peekTenants();
    const found = cached ? cached.find((t) => String(t.id).toLowerCase() === String(id).toLowerCase()) : null;
    res.json({ enabled: true, tenant: { id, name: found ? found.name : "", source: tenantSource(settings.status()) } });
  } catch {
    res.json({ enabled: true, tenant: null });   // the tenant could not be found: the page then offers the saved tenants only
  }
};

// POST /api/network/test   tries the saved connection (address, token, tenant: the activated tenant or .env), like the Test Connection
// button of Settings. Needs no password because it sends nothing in and never returns the token. -> { ok, message | error }
const testNetwork = async (req, res, next) => {
  try {
    // fresh check, and it becomes the cached check of the overview (so the reload after Test Connection shows the same result)
    const { value } = await chirpstack.probeConnection({ fresh: true });
    res.json(value);
  } catch (err) {
    next(err);
  }
};

// GET /api/network/saved-tenants   the tenants saved in Settings > Tenant Keys, as [{ id, name, credentialId }] - the name, the Tenant ID and the id of the saved entry (used by Activate).
// Needs the login like every /api route but not the Settings unlock: a name and an ID are what the Network page shows anyway.
// The API token, the API Key ID and the check state never leave the server here. If the table cannot be read, the answer is an empty list.
const getSavedTenants = async (req, res) => {
  try {
    const rows = await tenantCredentials.list();
    res.json(rows.map((r) => ({ id: String(r.tenantId || "").toLowerCase(), name: r.tenantName || "", credentialId: r._id })).filter((r) => r.id));
  } catch (err) {
    console.error("❌ Saved tenants list error:", err.message);
    res.json([]);
  }
};

// GET /api/network/alerts   the newest 200 entries of the alert history
const getAlerts = async (req, res, next) => {
  try {
    const { query } = require("../config/db");
    const r = await query(
      `SELECT id, kind, message, started_at AS "startedAt", ended_at AS "endedAt", ack_by AS "ackBy", ack_at AS "ackAt"
         FROM alert_events WHERE kind <> 'report' ORDER BY started_at DESC LIMIT 200`
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
};

// POST /api/network/alerts/:id/ack   the first person to acknowledge stays on the entry
const ackAlert = async (req, res, next) => {
  if (!/^\d{1,15}$/.test(req.params.id)) return res.status(400).json({ error: "Invalid alert id" });
  try {
    const { query } = require("../config/db");
    await query("UPDATE alert_events SET ack_by = $2, ack_at = now() WHERE id = $1 AND ack_by IS NULL", [req.params.id, req.user?.name || req.user?.username || req.user?.email || "admin"]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAlerts, ackAlert, getStatus, getNetwork, getActiveTenant, testNetwork, getSavedTenants };
