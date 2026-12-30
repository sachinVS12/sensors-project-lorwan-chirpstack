const Node = require("../models/Node");
const chirpstack = require("./chirpstack.service");
const { withLock } = require("../utils/syncLock");
const { deviceNames, setDeviceDisabled } = require("./deviceRegistry");
const { buildTopic, subscribeTopic, unsubscribeTopic } = require("./mqtt.service");
const { followDeviceEdit } = require("./deviceRefs");
const { EUI_REGEX } = require("../utils/eui");
const { isUniqueViolation } = require("../db/helpers");

// ChirpStack -> dashboard device sync, for the tenant in use.
//   only in ChirpStack  -> added to the dashboard
//   in both             -> name, application and device profile of ChirpStack are used
//   only in dashboard   -> left alone
// It runs under the same lock as create / edit / delete, so it never sees a half finished change.
const MIN_GAP_MS = 10000;   // the device list is asked for often; do not ask ChirpStack every time
const MAX_WAIT_MS = 5000;   // a slow ChirpStack must not hold up the page

async function addDevice(remote) {
  const full = await chirpstack.findDevice(remote.devEui);
  if (!full) return;
  const profile = remote.deviceProfileId ? await chirpstack.findDeviceProfile(remote.deviceProfileId) : null;
  const fields = {
    deviceName: remote.name || remote.devEui,
    devEui: remote.devEui,
    applicationId: remote.applicationId,
    mqttTopic: buildTopic(remote.applicationId, remote.devEui),
    mode: profile && profile.supportsOtaa === false ? "ABP" : "OTAA",
    joinEui: String(full.joinEui || "").toLowerCase(),
    gatewayId: null,
    deviceProfileId: remote.deviceProfileId,
    isDisabled: !!full.isDisabled,
  };
  let node;
  try {
    node = await Node.create(fields);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;   // two devices with one name: the dashboard needs unique names
    node = await Node.create({ ...fields, deviceName: `${fields.deviceName} (${remote.devEui})` });
  }
  deviceNames[node.devEui] = node.deviceName;
  setDeviceDisabled(node.devEui, node.isDisabled);
  subscribeTopic(node.mqttTopic);
}

async function updateDevice(node, remote, all) {
  const patch = {};
  const taken = (name) => all.some((o) => o._id !== node._id && o.deviceName === name);
  if (remote.name && remote.name !== node.deviceName && !taken(remote.name)) patch.deviceName = remote.name;
  if (remote.deviceProfileId && remote.deviceProfileId !== node.deviceProfileId) patch.deviceProfileId = remote.deviceProfileId;
  if (remote.applicationId !== node.applicationId) {
    patch.applicationId = remote.applicationId;
    // a topic typed by hand (Settings > MQTT Topics) is kept
    if (node.mqttTopic === buildTopic(node.applicationId, node.devEui)) patch.mqttTopic = buildTopic(remote.applicationId, node.devEui);
  }
  if (!Object.keys(patch).length) return;
  const oldTopic = node.mqttTopic;
  const updated = await Node.update(node._id, patch);
  if (!updated) return;
  Object.assign(node, patch);
  deviceNames[node.devEui] = node.deviceName;
  if (patch.deviceName) await followDeviceEdit({ oldEui: node.devEui, newEui: node.devEui, deviceName: node.deviceName });
  if (patch.mqttTopic) {
    await unsubscribeTopic(oldTopic, node._id);
    subscribeTopic(patch.mqttTopic);
  }
}

async function run() {
  const remote = await chirpstack.listTenantDevices();
  const local = await Node.list();
  const byEui = new Map(local.map((n) => [String(n.devEui).toLowerCase(), n]));
  const errors = [];
  for (const r of remote) {
    if (!EUI_REGEX.test(r.devEui)) continue;
    try {
      const node = byEui.get(r.devEui);
      if (node) await updateDevice(node, r, local);
      else await addDevice(r);
    } catch (err) {
      errors.push(`${r.devEui}: ${err.message}`);   // one device that fails must not stop the others
    }
  }
  if (errors.length) console.error("⚠️  Device sync:", errors.join("; "));
}

let running = null;
let doneAt = 0;
// Never throws: when ChirpStack cannot be reached the dashboard still shows its own list.
async function syncDevices() {
  if (!chirpstack.isEnabled()) return;
  if (!running) {
    if (Date.now() - doneAt < MIN_GAP_MS) return;
    running = withLock(run)
      .catch((err) => console.error("⚠️  Device sync failed:", err.message))
      .finally(() => { running = null; doneAt = Date.now(); });
  }
  let timer;
  await Promise.race([running, new Promise((resolve) => { timer = setTimeout(resolve, MAX_WAIT_MS); })]);
  clearTimeout(timer);
}

module.exports = { syncDevices };
