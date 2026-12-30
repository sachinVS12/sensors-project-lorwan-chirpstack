// Pure logic for the node status / RMS panel (no React), so it can be tested on its own.
// Input events are what the backend broadcasts: { devEui, deviceName, fPort, timestamp, decodedPayload }
// decodedPayload.kind is "rms" (port 10) or "status" (port 14).

export const STATUS_GROUPS = [
  {
    title: "Settings you can send",
    fields: [
      { key: "sleep_s", label: "Sleep time", port: 1, fmt: (v) => `${v} s` },
      { key: "led_enabled", label: "LED", port: 3, fmt: (v) => (v ? "on" : "off") },
      { key: "saved_in_flash", label: "Saved in flash", port: 7, fmt: (v) => (v ? "yes" : "no") },
    ],
  },
  {
    title: "Capture",
    fields: [
      { key: "mode", label: "Mode", port: 9, fmt: String },
      { key: "compression", label: "Compression", port: 101, fmt: String },
      { key: "max_payload", label: "Chunk size", port: 102, fmt: (v) => `${v} B` },
    ],
  },
  {
    title: "Radio",
    fields: [
      { key: "dr", label: "Data rate", port: 51, fmt: (v) => `DR${v}` },
      { key: "tx_power_index", label: "TX power index", port: 52, fmt: String },
      { key: "last_chunk_confirmed", label: "Last chunk", port: 53, fmt: (v) => (v ? "confirmed" : "unconfirmed") },
      { key: "device_class", label: "Class", port: 54, fmt: String },
      { key: "retries", label: "Retries", port: 55, fmt: String },
      { key: "adr", label: "ADR", port: null, fmt: (v) => (v ? "on" : "off") },
    ],
  },
  {
    title: "Node",
    fields: [
      { key: "firmware", label: "Firmware", port: null, fmt: String },
      { key: "reset_cause", label: "Last reset", port: null, fmt: String },
      { key: "battery", label: "Battery", port: null, fmt: (v) => (v == null ? "unknown" : String(v)) },
    ],
  },
];

const ALL_KEYS = STATUS_GROUPS.flatMap((g) => g.fields.map((f) => f.key));

// { key: { from, to } } for every field that differs between two statuses
export function diffStatus(prev, next) {
  const out = {};
  if (!prev || !next) return out;
  for (const k of ALL_KEYS) {
    if (prev[k] !== next[k]) out[k] = { from: prev[k], to: next[k] };
  }
  return out;
}

// The /api/node-status answer -> what the panel draws.
//   { status, previousStatus, rms: [{timestamp, x, y, z}] }  (status / previousStatus = decoded port 14 + timestamp)
export function buildView(body) {
    const b = body && typeof body === 'object' ? body : {};
    const status = b.status && b.status.kind === 'status' ? b.status : null;
    const prev = b.previousStatus && b.previousStatus.kind === 'status' ? b.previousStatus : null;
    const rms = (Array.isArray(b.rms) ? b.rms : []).filter(r => [r.x, r.y, r.z].every(Number.isFinite));
    return {
        status,
        statusAt: status ? new Date(status.timestamp).getTime() : null,
        changes: diffStatus(prev, status),
        rms,
        rmsMax: Math.max(1, ...rms.flatMap(r => [r.x, r.y, r.z])),
    };
}

export function timeAgo(t, now = Date.now()) {
    const s = Math.max(0, Math.round((now - t) / 1000));
    if (s < 60) return `${s} s ago`;
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
}
