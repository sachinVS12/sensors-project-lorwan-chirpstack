const Node = require("../models/Node");
const { buildTopic, subscribeTopic, unsubscribeTopic, isConnected } = require("../services/mqtt.service");
const { MQTT_HOST } = require("../config/env");
const chirpstack = require("../services/chirpstack.service");

// application ID -> name, kept in memory. The page never waits long for ChirpStack: late names show on the next open.
const names = {};
const applicationNames = async (nodes) => {
  if (!chirpstack.isEnabled()) return names;
  const lookups = Promise.all([...new Set(nodes.map((n) => n.applicationId))].map(async (id) => {
    try {
      const name = (await chirpstack.findApplication(id))?.name;
      if (name) names[id] = name;
    } catch { /* ChirpStack not reachable */ }
  }));
  let timer;
  await Promise.race([lookups, new Promise((resolve) => { timer = setTimeout(resolve, 400); })]);
  clearTimeout(timer);
  return names;
};

const view = (n) => {
  const defaultTopic = buildTopic(n.applicationId, n.devEui);
  return { id: n._id, deviceName: n.deviceName, devEui: n.devEui, topic: n.mqttTopic || defaultTopic, defaultTopic };
};

// GET /api/settings/mqtt  -> broker state and the current topic of every device
exports.list = async (req, res) => {
  try {
    const nodes = await Node.list();
    const appNames = await applicationNames(nodes);
    res.json({
      broker: String(MQTT_HOST).replace(/\/\/[^@/]*@/, "//"),   // never send a password that is inside the URL
      connected: isConnected(),
      devices: nodes.map((n) => ({ ...view(n), applicationName: appNames[n.applicationId] || "" })),
    });
  } catch (err) {
    console.error("❌ MQTT topics:", err.message);
    res.status(500).json({ error: "Failed to load MQTT topics" });
  }
};

// PUT /api/settings/mqtt/:id  body { topic }  ("" = back to the default topic)
exports.update = async (req, res) => {
  try {
    const old = await Node.findById(req.params.id);
    if (!old) return res.status(404).json({ error: "Device not found" });
    const topic = String(req.body?.topic ?? "").trim() || buildTopic(old.applicationId, old.devEui);
    if (topic.length > 250 || /[#+\u0000-\u001f]/.test(topic) || topic.startsWith("$")) {
      return res.status(400).json({ error: "Topic cannot contain # or +, start with $, or be longer than 250 characters" });
    }
    if (await Node.topicInUse(topic, old._id)) return res.status(409).json({ error: "Another device already uses this topic" });
    const updated = await Node.update(old._id, { mqttTopic: topic });
    if (old.mqttTopic !== topic) {
      await unsubscribeTopic(old.mqttTopic, old._id);
      subscribeTopic(topic);                    // live: no restart needed
    }
    res.json({ device: view(updated) });
  } catch (err) {
    console.error("❌ MQTT topic update:", err.message);
    res.status(500).json({ error: "Failed to save the topic" });
  }
};
