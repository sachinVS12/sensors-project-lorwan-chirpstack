const WebSocket = require("ws");
const { ALLOWED_ORIGINS, AUTH_DISABLED } = require("../config/env");
const { auth } = require("./auth.instance");
const bus = require("./redis/bus");
const liveState = require("./redis/liveState");

let wss = null;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Browsers send an Origin header on a WebSocket connection. Accept: no Origin (not a browser), the same host that
// serves the page, localhost (development), or an origin listed in ALLOWED_ORIGINS. Anything else is another website
// trying to read the live data through the visitor's browser.
function isAllowedOrigin(origin, host, allowed = ALLOWED_ORIGINS) {
  if (!origin) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (allowed.includes(origin) || allowed.includes(url.origin)) return true;
  if (LOOPBACK.has(url.hostname)) return true;
  return !!host && url.host.toLowerCase() === String(host).toLowerCase();
}

// A manager / user receives the uplinks of their company's devices only, the admin those of the tenant in use
// (none until the list is loaded). ws.devEuis = null: no tenants to separate.
function loadDevices(ws) {
  const list = ws.role === "admin"
    ? (async () => {
        const chirpstack = require("./chirpstack.service");
        if (!chirpstack.isEnabled()) return null;
        return require("./tenantScope").adminDevices(await require("../models/Node").list());
      })()
    : require("./companyScope").companyNodes(ws.role, ws.accountId);
  list.then(
    (nodes) => { ws.devEuis = nodes && new Set(nodes.map((n) => String(n.devEui).toLowerCase())); },
    () => { ws.devEuis = new Set(); },   // database unreachable: show nothing, the next beat asks again
  );
}

// another tenant was chosen: stop the old tenant's uplinks at once, then load the new list
require("./chirpstackSettings").onChange(() => {
  wss?.clients.forEach((ws) => { ws.devEuis = undefined; loadDevices(ws); });
});

// Every 30 s: a browser that did not answer the last ping (laptop closed, network gone) is dropped, and so is one whose
// login session has ended (expired, logged out, password changed): the live data must stop with the session.
const HEARTBEAT_MS = 30 * 1000;
let heartbeat = null;

// Attach the WebSocket server to the HTTP server (browser connects to /socket)
function initWebSocket(server) {
  wss = new WebSocket.Server({
    server,
    path: "/socket",
    maxPayload: 4 * 1024,   // the browser sends nothing over this socket: a large message only costs memory (default 100 MB)
    verifyClient: (info) => isAllowedOrigin(info.origin, info.req.headers.host) && (AUTH_DISABLED || !!auth.sessionFromHeaders(info.req.headers)),
  });
  // The WebSocket server passes on the errors of the HTTP server (port already in use, ...). Without a listener here that
  // became an "Unhandled 'error' event" crash before server.js could print its own message; server.js handles them.
  wss.on("error", () => {});
  wss.on("connection", (ws, req) => {
    ws.isAlive = true;
    ws.cookieHeaders = { cookie: req.headers.cookie };   // to check the session again later (never sent anywhere)
    // who is on the other end: a manager / user gets the uplinks only, never the server log or the downlinks (see sendToAll)
    const session = AUTH_DISABLED ? null : auth.sessionFromHeaders(req.headers);
    ws.role = session ? session.role : "admin";
    ws.accountId = session && session.role !== "admin" ? session.id : null;
    ws.accountV = session && session.role !== "admin" ? session.v : null;
    ws.on("pong", () => { ws.isAlive = true; });
    loadDevices(ws);
    ws.on("error", (err) => console.error("❌ WebSocket client error:", err.message));
  });
  heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate();
      if (!AUTH_DISABLED && !auth.sessionFromHeaders(ws.cookieHeaders)) return ws.close(4401, "Session ended");
      // a manager / user that was deleted, or whose password was changed, loses the live feed too
      if (ws.accountId) {
        require("./accounts").current(ws.role, ws.accountId).then(
          (a) => { if (!a || a.v !== ws.accountV) ws.close(4401, "Session ended"); },
          () => { /* database unreachable: the next beat asks again */ },
        );
      }
      loadDevices(ws);   // devices, meters or applications may have changed
      ws.isAlive = false;
      try { ws.ping(); } catch { ws.terminate(); }
    });
  }, HEARTBEAT_MS);
  heartbeat.unref();
  wss.on("close", () => clearInterval(heartbeat));
  console.log("🌐 WebSocket server initialized");
  return wss;
}

// shutdown: tell every browser the server is going away (server.close() would otherwise wait for them)
function closeWebSocket() {
  if (!wss) return;
  clearInterval(heartbeat);
  wss.clients.forEach((ws) => { try { ws.close(1001, "Server shutting down"); } catch { ws.terminate(); } });
  wss.close();
}

// adminOnly: the server log and the downlink changes go to the admin's browsers only; a manager / user gets only the uplinks of their company
function sendToAll(message, { adminOnly = false } = {}) {
  if (!wss) return;
  let devEui = null, uplink = false;
  try {
    const data = JSON.parse(message);
    devEui = String(data.devEui || "").toLowerCase();
    uplink = !!devEui && !data.type;
  } catch { /* not JSON: for the admin only */ }
  wss.clients.forEach((c) => {
    if (c.role !== "admin" && (adminOnly || !c.devEuis?.has(devEui))) return;
    if (c.role === "admin" && uplink && c.devEuis !== null && !c.devEuis?.has(devEui)) return;
    if (c.readyState === WebSocket.OPEN) c.send(message);
  });
}

// events from this or another backend instance (Redis Pub/Sub) go to the browsers connected here
bus.on("ws", ({ message, adminOnly }) => sendToAll(message, { adminOnly }));

// Broadcast sensor data to all connected WebSocket clients
function broadcastSensorData(data) {
  const clientCount = wss ? wss.clients.size : 0;
  console.log(`📡 Broadcasting uplink of ${data.devEui || "device"} to ${clientCount} WebSocket clients`); // summary only, never the payload
  bus.publish("ws", { message: JSON.stringify(data) });
}

// Broadcast console logs to all connected WebSocket clients
function broadcastLog(message) {
  sendToAll(JSON.stringify({ type: "log", message }), { adminOnly: true });
}

// Push a downlink change (created / updated / deleted) with the full record to every open page,
// so the Task page shows new Queued / Transmitted / Acknowledged times at once without reloading
function broadcastDownlinkUpdate(downlink, event = "updated") {
  liveState.trackDownlink(downlink, event).catch((err) => console.error("❌ Downlink status:", err.message));
  bus.publish("ws", { message: JSON.stringify({ type: "downlink", event, downlink }), adminOnly: true });
}

// Make every console.log also show up in the browser log panel
function hookConsoleToWebSocket() {
  const originalLog = console.log;
  console.log = function (...args) {
    originalLog.apply(console, args);
    let message;
    try {
      message = args.map((arg) => (typeof arg === "object" ? JSON.stringify(arg) : String(arg))).join(" ");
    } catch {
      message = args.map((arg) => String(arg)).join(" "); // circular object: JSON.stringify throws
    }
    broadcastLog(message);
  };
}

module.exports = {
  isAllowedOrigin,
  initWebSocket,
  closeWebSocket,
  hookConsoleToWebSocket,
  broadcastSensorData,
  broadcastLog,
  broadcastDownlinkUpdate,
};
