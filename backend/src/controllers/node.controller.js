const Node = require("../models/Node");
const Gateway = require("../models/Gateway");
const FeedData = require("../models/FeedData");
const { deviceNames, setDeviceDisabled } = require("../services/deviceRegistry");
const { buildTopic, subscribeTopic, unsubscribeTopic } = require("../services/mqtt.service");
const { EUI_REGEX } = require("../utils/eui");

// Join EUI is optional: "" = none, otherwise 16 hex characters (returned lower case). null = not valid.
const parseJoinEui = (v) => {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  return t === "" ? "" : EUI_REGEX.test(t) ? t : null;
};
// The enable / disable switch: true / false (also "true" / "false"). undefined = not given. null = not valid.
const parseDisabled = (v) => {
  if (v === undefined) return undefined;
  if (typeof v === "boolean") return v;
  if (v === "true" || v === "false") return v === "true";
  return null;
};
// ABP activation sent with a device: { devAddr (8 hex), nwkSKey (32 hex), appSKey (32 hex), fCntUp?, nFCntDown? }.
// undefined = nothing sent, { error } = not valid, otherwise the cleaned values. The three main fields go together.
const parseActivation = (body) => {
  const b = body || {};
  const given = ["devAddr", "nwkSKey", "appSKey"].filter((k) => typeof b[k] === "string" ? b[k].trim() !== "" : b[k] !== undefined && b[k] !== null && b[k] !== "");
  if (given.length === 0) return undefined;
  const addr = typeof b.devAddr === "string" ? b.devAddr.trim() : "";
  const nwk = typeof b.nwkSKey === "string" ? b.nwkSKey.trim() : "";
  const app = typeof b.appSKey === "string" ? b.appSKey.trim() : "";
  if (!/^[0-9a-f]{8}$/i.test(addr)) return { error: "Device Address must be 8 hex characters" };
  if (!/^[0-9a-f]{32}$/i.test(nwk)) return { error: "Network Session Key must be 32 hex characters" };
  if (!/^[0-9a-f]{32}$/i.test(app)) return { error: "Application Session Key must be 32 hex characters" };
  const counter = (v) => (v === undefined || v === null || v === "" ? undefined : Number(v));
  const up = counter(b.fCntUp);
  const down = counter(b.nFCntDown);
  for (const c of [up, down]) if (c !== undefined && !(Number.isInteger(c) && c >= 0 && c <= 4294967295)) return { error: "Frame counters must be whole numbers from 0 up" };
  return { devAddr: addr.toLowerCase(), nwkSKey: nwk.toLowerCase(), appSKey: app.toLowerCase(), ...(up !== undefined ? { fCntUp: up } : {}), ...(down !== undefined ? { nFCntDown: down } : {}) };
};
const { ENTITY_ID, UUID } = require("../utils/ids");
const { isUniqueViolation } = require("../db/helpers");
const { nodeJson, nodesJson, gatewayNames } = require("../services/nodeView");
const chirpstack = require("../services/chirpstack.service");
const { onlyOwn } = require("../services/companyScope");
const { followDeviceEdit } = require("../services/deviceRefs");
const { withLock } = require("../utils/syncLock");

// a ChirpStack error -> the HTTP status of our answer (400 bad input, 409 conflict there, 502 anything else)
const csStatus = (err) => (err.status === 400 ? 400 : err.alreadyExists || err.status === 409 ? 409 : 502);
const isText = (v) => typeof v === "string" && v.trim() !== ""; // a required text field must be a non-empty string

// A device points to everything else by ID:
//   applicationId    ChirpStack application (UUID)      deviceProfileId  ChirpStack device profile (UUID)
//   gatewayId        gateway of this dashboard (UUID, "" = none)      devEui  the device itself
// The ChirpStack IDs are checked against ChirpStack when sync is on, the gateway ID against the gateways here.

// Checks gatewayId. Returns { gatewayId } (null = none) or { error }.
async function resolveGateway(raw) {
  const id = String(raw || "").trim();
  if (!id) return { gatewayId: null };
  if (!ENTITY_ID.test(id)) return { error: "Invalid gateway id" };
  const g = await Gateway.findById(id);
  if (!g) return { error: "Gateway not found. Choose one from the list." };
  return { gatewayId: g._id };
}

// With ChirpStack sync on: the application and device profile must exist there.
// Returns { status, error } or null.
async function checkChirpstackRefs(applicationId, deviceProfileId) {
  if (!chirpstack.isEnabled()) return null;
  if (!UUID.test(applicationId)) {
    return { status: 400, error: "Application ID must be a ChirpStack application ID. Choose one from the list." };
  }
  if (deviceProfileId && !UUID.test(deviceProfileId)) {
    return { status: 400, error: "Device profile must be a ChirpStack device profile ID. Choose one from the list." };
  }
  try {
    if (!(await chirpstack.findApplication(applicationId))) {
      return { status: 400, error: "Application not found in ChirpStack. Create it with the + of a Group box on the Topology page, or choose another." };
    }
    if (deviceProfileId && !(await chirpstack.findDeviceProfile(deviceProfileId))) {
      return { status: 400, error: "Device profile not found in ChirpStack. Choose one from the list." };
    }
  } catch (err) {
    return { status: err.status === 400 ? 400 : 502, error: `ChirpStack: ${err.message}` };
  }
  return null;
}

// Body: { deviceName, devEui, applicationId } (+ optional mode, gatewayId, deviceProfileId, appKey)
// mqttTopic is generated automatically.
// When ChirpStack sync is on (CHIRPSTACK_API_URL + CHIRPSTACK_API_TOKEN) the device is created in ChirpStack first.
const createNode = async (req, res) => {
  let createdInChirpstack = false;
  let eui = "";
  try {
    const { deviceName, devEui, joinEui, applicationId, mode, gatewayId, deviceProfileId, appKey } = req.body;

    if (![deviceName, devEui, applicationId].every(isText)) {
      return res.status(400).json({ error: "Device name, DevEUI and Application ID are required" });
    }
    const disabled = parseDisabled(req.body.isDisabled);
    if (disabled === null) return res.status(400).json({ error: "isDisabled must be true or false" });
    eui = devEui.trim().toLowerCase();
    if (!EUI_REGEX.test(eui)) {
      return res.status(400).json({ error: "DevEUI must be 16 hex characters" });
    }
    const join = parseJoinEui(joinEui);
    if (join === null) return res.status(400).json({ error: "Join EUI must be 16 hex characters" });
    const activation = (mode || "OTAA") === "ABP" ? parseActivation(req.body) : undefined;   // only an ABP device has one
    if (activation && activation.error) return res.status(400).json({ error: activation.error });
    const appId = applicationId.trim();

    const gw = await resolveGateway(gatewayId);
    if (gw.error) return res.status(400).json({ error: gw.error });

    // the profile the device ends up with: the chosen one, else the default of the server
    const profileId = (deviceProfileId || "").trim() || (chirpstack.isEnabled() ? chirpstack.defaultDeviceProfileId() || "" : "");
    const refError = await checkChirpstackRefs(appId, profileId);
    if (refError) return res.status(refError.status).json({ error: refError.error });

    // check duplicates first so nothing is created in ChirpStack for a device that cannot be saved here
    const exists = await Node.findByEuiOrName(eui, deviceName.trim());
    if (exists) return res.status(409).json({ error: "Device name or DevEUI already exists" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        const r = await chirpstack.createDevice({
          devEui: eui,
          deviceName: deviceName.trim(),
          applicationId: appId,
          deviceProfileId: profileId,
          mode: mode || "OTAA",
          joinEui: join,
          appKey,
          isDisabled: !!disabled,
          activation,
        });
        createdInChirpstack = r.created;
        cs = { enabled: true, ...r };
        console.log(
          r.created
            ? `✅ Device created in ChirpStack: ${deviceName.trim()} (${eui})`
            : `ℹ️  Device already exists in ChirpStack: ${eui}`
        );
      } catch (err) {
        console.error("❌ ChirpStack device error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
      }
    }

    const newNode = await Node.create({
      deviceName: deviceName.trim(),
      devEui: eui,
      applicationId: appId,
      mqttTopic: buildTopic(appId, eui),
      mode: mode || "OTAA",
      joinEui: join,
      gatewayId: gw.gatewayId,
      deviceProfileId: profileId,
      isDisabled: !!disabled,
    });

    deviceNames[newNode.devEui] = newNode.deviceName;
    setDeviceDisabled(newNode.devEui, newNode.isDisabled);
    subscribeTopic(newNode.mqttTopic);

    console.log(`✅ Node created: ${newNode.deviceName} (${newNode.devEui})`);
    console.log(`📡 MQTT topic: ${newNode.mqttTopic}`);
    res.status(201).json({ message: "Node created successfully", node: nodeJson(newNode, await gatewayNames()), chirpstack: cs });
  } catch (err) {
    // saving failed after the device was created in ChirpStack: undo it there
    if (createdInChirpstack) {
      chirpstack.deleteDevice(eui).catch((e) => console.error("⚠️  Could not undo ChirpStack device:", e.message));
    }
    console.error("❌ Error creating node:", err.message);
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: "Device name or DevEUI already exists" });
    }
    res.status(500).json({ error: "Failed to create node" });
  }
};

// GET /api/nodes
const getNodes = async (req, res) => {
  try {
    // devices made in ChirpStack are added first
    if (chirpstack.isEnabled()) await require("../services/deviceSync").syncDevices();
    let nodes = await onlyOwn(req, await Node.list());
    // ?scope=tenant (Tabular View, Graph View): the admin gets the devices of the tenant in use only
    if (req.query?.scope === "tenant" && !["manager", "user"].includes(req.user?.role)) nodes = await require("../services/tenantScope").adminDevices(nodes);
    res.json(await nodesJson(nodes));
  } catch (err) {
    console.error("❌ Error fetching nodes:", err.message);
    res.status(500).json({ error: "Failed to fetch nodes" });
  }
};

// GET /api/nodes/:id
const getNode = async (req, res) => {
  try {
    const node = await Node.findById(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });
    res.json(nodeJson(node, await gatewayNames()));
  } catch (err) {
    console.error("❌ Error fetching node:", err.message);
    res.status(500).json({ error: "Failed to fetch node" });
  }
};

// GET /api/nodes/:id/keys - Device EUI, Join EUI and Application Key of one device (admin only).
// The Application Key is kept only in ChirpStack (LoRaWAN 1.0.x: nwk_key), so it is read from there; null when sync is off or no key is saved.
const getNodeKeys = async (req, res) => {
  try {
    const node = await Node.findById(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });
    let appKey = null;
    if (chirpstack.isEnabled()) {
      const keys = await chirpstack.findDeviceKeys(node.devEui);
      const real = (v) => (typeof v === "string" && /[1-9a-f]/i.test(v) ? v.toLowerCase() : null);   // all zeros = no key
      appKey = keys ? real(keys.nwkKey) || real(keys.appKey) : null;
    }
    res.setHeader("Cache-Control", "no-store");   // a key must never sit in a browser or proxy cache
    console.log(`🔑 Device keys shown: ${node.deviceName} by ${(req.user && (req.user.email || req.user.username)) || "unknown"}`);   // who and what, never the key
    res.json({ devEui: node.devEui, joinEui: node.joinEui || "", appKey, chirpstack: chirpstack.isEnabled() });
  } catch (err) {
    console.error("❌ Error reading device keys:", err.message);
    res.status(err.status && err.status < 500 ? err.status : 502).json({ error: "Could not read the device keys from ChirpStack" });
  }
};

// When ChirpStack sync is on the device is updated in ChirpStack first. If the DevEUI or the Application ID
// changed, ChirpStack cannot edit it in place, so the device is created again there (see chirpstack.service).
const updateNode = async (req, res) => {
  try {
    const { deviceName, devEui, joinEui, applicationId, mode, gatewayId, deviceProfileId, appKey } = req.body;

    if (![deviceName, devEui, applicationId].every(isText)) {
      return res.status(400).json({ error: "Device name, DevEUI and Application ID are required" });
    }
    const eui = devEui.trim().toLowerCase();
    if (!EUI_REGEX.test(eui)) {
      return res.status(400).json({ error: "DevEUI must be 16 hex characters" });
    }
    const join = parseJoinEui(joinEui);
    if (join === null) return res.status(400).json({ error: "Join EUI must be 16 hex characters" });
    const disabled = parseDisabled(req.body.isDisabled);   // not given = keep the state the device has
    if (disabled === null) return res.status(400).json({ error: "isDisabled must be true or false" });
    const appId = applicationId.trim();

    const old = await Node.findById(req.params.id);
    if (!old) return res.status(404).json({ error: "Node not found" });

    const gw = await resolveGateway(gatewayId);
    if (gw.error) return res.status(400).json({ error: gw.error });

    // no profile chosen = keep the one the device has
    const profileId = (deviceProfileId || "").trim() || old.deviceProfileId || "";
    const refError = await checkChirpstackRefs(appId, profileId);
    if (refError) return res.status(refError.status).json({ error: refError.error });

    const clash = await Node.findByEuiOrName(eui, deviceName.trim(), old._id);
    if (clash) return res.status(409).json({ error: "Device name or DevEUI already exists" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        const args = {
          devEui: eui,
          deviceName: deviceName.trim(),
          applicationId: appId,
          deviceProfileId: profileId,
          mode: mode || "OTAA",
          joinEui: join,
          appKey,
          isDisabled: disabled,
        };
        const moved = old.devEui.toLowerCase() !== eui || old.applicationId.toLowerCase() !== appId.toLowerCase();
        const r = moved
          ? await chirpstack.replaceDevice({ oldDevEui: old.devEui.toLowerCase(), ...args })
          : await chirpstack.updateDevice(args);
        cs = { enabled: true, ...r };
        console.log(`✅ Device synced to ChirpStack: ${eui}`);
      } catch (err) {
        console.error("❌ ChirpStack device error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
      }
    }

    const updated = await Node.update(req.params.id, {
      deviceName: deviceName.trim(),
      devEui: eui,
      applicationId: appId,
      // same application and DevEUI: keep a topic changed in Settings > MQTT
      mqttTopic: old.mqttTopic && old.devEui.toLowerCase() === eui && old.applicationId === appId ? old.mqttTopic : buildTopic(appId, eui),
      mode: mode || "OTAA",
      joinEui: join,
      gatewayId: gw.gatewayId,
      deviceProfileId: profileId,
      isDisabled: disabled === undefined ? !!old.isDisabled : disabled,
    });
    if (!updated) return res.status(404).json({ error: "Node not found" });

    delete deviceNames[old.devEui.toLowerCase()];
    deviceNames[updated.devEui] = updated.deviceName;
    setDeviceDisabled(old.devEui, false);
    setDeviceDisabled(updated.devEui, updated.isDisabled);

    // feed data, downlinks and saved uplinks point to the device by DevEUI: they follow it to the new DevEUI
    try {
      const moved = await followDeviceEdit({ oldEui: old.devEui, newEui: updated.devEui, deviceName: updated.deviceName });
      if (moved.downlinks || moved.sensorData) {
        console.log(`🔗 DevEUI changed ${old.devEui} -> ${updated.devEui}: moved ${moved.feedData} feed data row(s), ${moved.downlinks} downlink(s), ${moved.sensorData} uplink(s)`);
      }
    } catch (err) {
      console.error("⚠️  Device saved, but its feed data / downlinks could not follow the new DevEUI:", err.message);
    }

    if (old.mqttTopic !== updated.mqttTopic) {
      await unsubscribeTopic(old.mqttTopic, old._id);
      subscribeTopic(updated.mqttTopic);
    }

    console.log(`✅ Node updated: ${updated.deviceName} (${updated.devEui})`);
    res.json({ message: "Node updated successfully", node: nodeJson(updated, await gatewayNames()), chirpstack: cs });
  } catch (err) {
    console.error("❌ Error updating node:", err.message);
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: "Device name or DevEUI already exists" });
    }
    res.status(500).json({ error: "Failed to update node" });
  }
};

// PATCH /api/nodes/:id/disabled  body { isDisabled: true | false }
// The switch of the Device Management table. ChirpStack first (its "is_disabled" flag: a disabled device is kept there, but its uplinks are ignored),
// and only when that worked the dashboard saves the new state, so the two never disagree.
const setNodeDisabled = async (req, res) => {
  try {
    const disabled = parseDisabled((req.body || {}).isDisabled);
    if (typeof disabled !== "boolean") return res.status(400).json({ error: "isDisabled must be true or false" });

    const node = await Node.findById(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });

    let cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        // the other values stay as ChirpStack has them (a device that is missing there is created again with the values saved here)
        const r = await chirpstack.updateDevice({
          devEui: node.devEui.toLowerCase(),
          deviceName: node.deviceName,
          applicationId: node.applicationId,
          deviceProfileId: node.deviceProfileId || "",
          mode: node.mode,
          isDisabled: disabled,
        });
        cs = { enabled: true, ...r };
      } catch (err) {
        console.error("❌ ChirpStack device error:", err.message);
        return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}. The device was not changed.` });
      }
    }

    const updated = await Node.update(req.params.id, { isDisabled: disabled });
    if (!updated) return res.status(404).json({ error: "Node not found" });
    setDeviceDisabled(updated.devEui, disabled);
    console.log(`✅ Node ${disabled ? "disabled" : "enabled"}: ${updated.deviceName} (${updated.devEui})`);
    res.json({ message: disabled ? "Device disabled" : "Device enabled", node: nodeJson(updated, await gatewayNames()), chirpstack: cs });
  } catch (err) {
    console.error("❌ Error changing device state:", err.message);
    res.status(500).json({ error: "Failed to change the device state" });
  }
};

// ChirpStack first: if it cannot be removed there, it stays here too (otherwise ChirpStack keeps a device the dashboard no longer shows).
const deleteNode = async (req, res) => {
  try {
    const existing = await Node.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Node not found" });

    // remove it from ChirpStack (a device that is already gone there is fine)
    const cs = { enabled: chirpstack.isEnabled() };
    if (cs.enabled) {
      try {
        await chirpstack.deleteDevice(existing.devEui.toLowerCase());
        cs.deleted = true;
      } catch (err) {
        if (!err.notFound) {
          console.error("❌ Could not delete device in ChirpStack:", err.message);
          return res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}. The device was not deleted.` });
        }
        cs.notFound = true;
      }
    }

    const node = await Node.remove(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });
    delete deviceNames[node.devEui.toLowerCase()];
    setDeviceDisabled(node.devEui, false);
    await unsubscribeTopic(node.mqttTopic, node._id);
    await FeedData.deleteByDevEui(node.devEui);

    console.log(`✅ Node deleted: ${req.params.id}`);
    res.json({ message: "Node deleted successfully", chirpstack: cs });
  } catch (err) {
    console.error("❌ Error deleting node:", err.message);
    res.status(500).json({ error: "Failed to delete node" });
  }
};


// GET /api/nodes/:id/chirpstack - what ChirpStack knows about one device: last seen, battery, link margin, DevAddr and frame counters (admin only).
// The session keys are never sent. A part ChirpStack cannot answer is null, the others are still shown.
const getNodeChirpstack = async (req, res) => {
  try {
    const node = await Node.findById(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });
    res.setHeader("Cache-Control", "no-store");
    if (!chirpstack.isEnabled()) return res.json({ enabled: false, mode: node.mode });
    const [status, activation] = await Promise.allSettled([chirpstack.getDeviceStatus(node.devEui), chirpstack.getDeviceActivation(node.devEui)]);
    if (status.status === "rejected" && activation.status === "rejected") throw status.reason;
    res.json({
      enabled: true,
      mode: node.mode,
      found: status.status === "fulfilled" ? !!status.value : null,   // false = not in ChirpStack, null = could not ask
      status: status.status === "fulfilled" ? status.value : null,
      activation: activation.status === "fulfilled" ? activation.value : null,
      activationFailed: activation.status === "rejected",
    });
  } catch (err) {
    console.error("❌ Error reading device info from ChirpStack:", err.message);
    res.status(err.status && err.status < 500 ? err.status : 502).json({ error: "Could not read the device from ChirpStack" });
  }
};

// PUT /api/nodes/:id/activation - sets the ABP activation (DevAddr + session keys) of a device in ChirpStack (admin only).
// Body: { devAddr, nwkSKey, appSKey } (+ optional fCntUp, nFCntDown; ChirpStack's counters are kept when they are left out).
const setNodeActivation = async (req, res) => {
  try {
    const node = await Node.findById(req.params.id);
    if (!node) return res.status(404).json({ error: "Node not found" });
    if (node.mode !== "ABP") return res.status(400).json({ error: "Only an ABP device is activated by hand. An OTAA device gets its session when it joins." });
    if (!chirpstack.isEnabled()) return res.status(400).json({ error: "ChirpStack sync is off, so there is nothing to activate." });
    const activation = parseActivation(req.body);
    if (!activation) return res.status(400).json({ error: "Device Address, Network Session Key and Application Session Key are required" });
    if (activation.error) return res.status(400).json({ error: activation.error });
    if (!(await chirpstack.getDeviceStatus(node.devEui))) return res.status(404).json({ error: "The device is not in ChirpStack. Save it again from the device form first." });
    await chirpstack.activateDevice({ devEui: node.devEui, ...activation });
    console.log(`🔑 Device activation saved: ${node.deviceName} by ${(req.user && (req.user.email || req.user.username)) || "unknown"}`);   // who and what, never the keys
    res.setHeader("Cache-Control", "no-store");
    res.json({ message: "Activation saved in ChirpStack", chirpstack: { enabled: true, activated: true } });
  } catch (err) {
    console.error("❌ Error saving device activation:", err.message);
    res.status(csStatus(err)).json({ error: `ChirpStack: ${err.message}` });
  }
};

// create / edit / delete wait for a running sync (and the other way round)
const locked = (handler) => (req, res) => withLock(() => handler(req, res));

module.exports = { createNode: locked(createNode), getNodes, getNode, getNodeKeys, getNodeChirpstack, setNodeActivation, updateNode: locked(updateNode), setNodeDisabled: locked(setNodeDisabled), deleteNode: locked(deleteNode) };
