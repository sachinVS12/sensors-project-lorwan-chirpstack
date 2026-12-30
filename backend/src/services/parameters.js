// The numeric readings of one uplink that can have a warning / critical limit on the Threshold page.
// low: true = the reading is bad when it falls BELOW the limit (battery, signal).
const UNITS = { mm_s: "mm/s", mms: "mm/s", um: "µm", mm: "mm", mg: "mg", g: "g", c: "°C", v: "V", pct: "%", hz: "Hz" };
const title = (k) => k.replace(/[_.]+/g, " ").trim().replace(/^./, (c) => c.toUpperCase());

function readParameters({ decodedPayload: dp, rssi, snr } = {}) {
  const out = [];
  const add = (key, name, value, unit = "", low = false) => {
    if (typeof value === "number" && Number.isFinite(value)) out.push({ key, name, value, unit, low });
  };

  for (const axis of ["x", "y", "z"]) {
    add(`rms_${axis}`, `RMS ${axis.toUpperCase()}`, dp?.[`rms_${axis}_mg`], "mg");
    add(`rms_peak_${axis}`, `RMS peak ${axis.toUpperCase()}`, dp?.accelerometer?.axes?.[axis]?.rmsPeak, "mg");
  }
  add("sample_max", "Sample maximum", dp?.max);
  add("sample_avg", "Sample average", dp?.avg);

  // values decoded by ChirpStack: numbers, { value, unit } pairs, or one level of nesting
  const walk = (obj, prefix, depth) => {
    for (const [k, v] of Object.entries(obj || {})) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "number") {
        const m = /^(.+?)_(mm_s|mms|um|mm|mg|g|c|v|pct|hz)$/i.exec(path);
        add(`object.${path}`, title(m ? m[1] : path), v, m ? UNITS[m[2].toLowerCase()] : "");
      } else if (v && typeof v === "object" && typeof v.value === "number") {
        add(`object.${path}`, title(path), v.value, String(v.unit || ""));
      } else if (v && typeof v === "object" && !Array.isArray(v) && depth < 1) {
        walk(v, path, depth + 1);
      }
    }
  };
  if (dp?.kind === "object") walk(dp.object, "", 0);

  add("battery", "Battery", dp?.batteryV, "V", true);
  add("rssi", "RSSI", rssi, "dBm", true);
  add("snr", "SNR", snr, "dB", true);
  return out;
}

module.exports = { readParameters };
