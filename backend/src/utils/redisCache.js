// Optional Redis cache for slow, read-only lookups. REDIS_URL empty = off.
// If Redis is down or slow, the database is asked directly: the cache never breaks a page.
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const PREFIX = "sensors:v1:";
let client = null;

function getClient() {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (!client) {
    const { createClient } = require("redis");
    client = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 1000 } });
    let warned = false;
    client.on("error", (err) => { if (!warned) console.warn(`⚠️  Redis: ${err.message} (using the database directly)`); warned = true; });
    client.on("ready", () => { warned = false; console.log("✅ Connected to Redis"); });
    client.connect().catch(() => {});
  }
  return client;
}

const quick = (promise) => Promise.race([promise, new Promise((_, no) => setTimeout(no, 500, new Error("Redis timeout")).unref())]);

// dateKeys: fields that must come back as Date objects (JSON turns them into text)
async function cached(key, ttlMs, load, dateKeys = []) {
  const c = ttlMs > 0 ? getClient() : null;
  if (!c?.isReady) return load();
  try {
    const hit = await quick(c.get(PREFIX + key));
    if (hit !== null) return JSON.parse(hit, (k, v) => (dateKeys.includes(k) && DATE.test(v) ? new Date(v) : v));
  } catch { return load(); }
  const value = await load();
  quick(c.set(PREFIX + key, JSON.stringify(value), { PX: ttlMs })).catch(() => {});
  return value;
}

async function closeCache() {
  const c = client;
  client = null;
  if (c?.isOpen) await c.disconnect().catch(() => {});
}

// the client when Redis can take commands now, otherwise null (every feature then falls back to working without it)
function ready() {
  const c = getClient();
  return c?.isReady ? c : null;
}

module.exports = { cached, getClient, closeCache, ready, quick, PREFIX };
