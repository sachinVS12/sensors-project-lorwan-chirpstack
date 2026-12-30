// Real-time events between backend instances (Redis Pub/Sub). Without Redis an event is delivered in this process only.
// Pub/Sub does not store messages: use it only for things a screen can reload from PostgreSQL.
const { EventEmitter } = require("events");
const { ready, quick, PREFIX } = require("../../utils/redisCache");

const CHANNEL = `${PREFIX}events`;
const local = new EventEmitter();
let subscriber = null;
let subscribed = false;

const deliver = (topic, payload) => local.emit(topic, payload);

async function startBus(client) {
  if (subscriber) return;
  subscriber = client.duplicate({ disableOfflineQueue: false });   // a subscribing connection can do nothing else
  subscriber.on("error", () => {});                                // the main client already reports Redis errors
  await subscriber.connect();
  await subscriber.subscribe(CHANNEL, (raw) => {
    try {
      const { topic, payload } = JSON.parse(raw);
      deliver(topic, payload);
    } catch (err) {
      console.error("❌ Bad event from Redis:", err.message);
    }
  });
  subscribed = true;
}

function publish(topic, payload) {
  const client = subscribed && subscriber.isReady ? ready() : null;
  if (!client) return deliver(topic, payload);
  quick(client.publish(CHANNEL, JSON.stringify({ topic, payload }))).catch(() => deliver(topic, payload));
}

async function stopBus() {
  const s = subscriber;
  subscriber = null;
  subscribed = false;
  if (s?.isOpen) await s.disconnect().catch(() => {});
}

module.exports = { publish, on: (topic, fn) => local.on(topic, fn), startBus, stopBus };
