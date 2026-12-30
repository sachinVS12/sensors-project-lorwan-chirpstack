// Starts and stops the Redis features. Without REDIS_URL nothing starts and the app behaves as before.
const { getClient, ready } = require("../../utils/redisCache");
const bus = require("./bus");
const alerts = require("./alerts");
const liveState = require("./liveState");
const writeBuffer = require("./writeBuffer");

let timers = [];
let stopped = false;

// a background task that never overlaps with itself and never crashes the server
function every(ms, name, task) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try { await task(); } catch (err) { console.error(`❌ ${name}:`, err.message); }
    running = false;
  }, ms);
  timer.unref();
  timers.push(timer);
}

function startRedisFeatures({ mailer, isMqttConnected }) {
  const client = getClient();
  if (!client) return;
  stopped = false;
  alerts.startAlerts(process.env.REDIS_URL, mailer).catch((err) => console.error("❌ Alert queue:", err.message));
  // not awaited: the server must start even while Redis is down (the subscriber connects when it is back)
  bus.startBus(client).catch((err) => { if (!stopped) console.error("❌ Redis Pub/Sub:", err.message); });
  // without MQTT nothing can be heard, so nothing is declared offline
  let listeningSince = null;
  every(30000, "Offline check", async () => {
    if (!isMqttConnected() || !ready()) { listeningSince = null; return; }
    listeningSince ??= Date.now();
    await liveState.sweep({ listeningSeconds: (Date.now() - listeningSince) / 1000 });
  });
  every(10000, "Uplink retry", async () => {
    const n = await writeBuffer.drain((row) => require("../../models/SensorData").create(row));
    if (n) console.log(`💾 Saved ${n} buffered uplink(s)`);
  });
}

async function stopRedisFeatures() {
  stopped = true;
  timers.forEach(clearInterval);
  timers = [];
  await Promise.allSettled([alerts.stopAlerts(), bus.stopBus()]);
}

module.exports = { startRedisFeatures, stopRedisFeatures };
