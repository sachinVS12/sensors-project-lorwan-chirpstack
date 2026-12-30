// The step between MQTT and the uplink service: drop duplicates, then track who is online.
// Duplicates happen when the broker delivers a message again or two backends share one broker.
const crypto = require("crypto");
const liveState = require("./liveState");
const options = require("../../config/redisOptions");
const { ready, quick, PREFIX } = require("../../utils/redisCache");
const { disabledDevices } = require("../deviceRegistry");

// One key per uplink with its own TTL (the members of a Redis Set cannot expire one by one).
// deduplicationId is ChirpStack's id of the uplink; the fallback includes the time, because fCnt starts again after a rejoin.
function dedupKey(data, devEui) {
  const id = data.deduplicationId || crypto.createHash("sha256").update(`${data.fCnt}|${data.fPort}|${data.data}|${data.time}`).digest("hex");
  return `${PREFIX}dedup:${devEui}:${id}`;
}

function createIngest(handle) {
  let chain = Promise.resolve();   // keeps the order of arrival (chunked datasets depend on it)

  async function process_(topic, message) {
    let data = null;
    if (topic.endsWith("/event/up")) {
      try { data = JSON.parse(message.toString()); } catch { /* the uplink service reports it */ }
    }
    const devEui = String(data?.deviceInfo?.devEui || "").toLowerCase();
    if (!devEui || disabledDevices.has(devEui)) return handle(topic, message);
    const client = ready();
    if (client && options.dedupSeconds) {
      try {
        if (!(await quick(client.set(dedupKey(data, devEui), "1", { NX: true, EX: options.dedupSeconds })))) {
          console.log(`♻️  Duplicate uplink ignored: ${devEui}`);
          return;
        }
      } catch { /* Redis slow or gone: better a duplicate than a lost uplink */ }
    }
    handle(topic, message);
    liveState.trackUplink(data).catch((err) => console.error("❌ Status tracking:", err.message));
  }

  return (topic, message) => {
    chain = chain.then(() => process_(topic, message)).catch((err) => console.error("❌ Ingest error:", err.message));
    return chain;
  };
}

module.exports = { createIngest };
