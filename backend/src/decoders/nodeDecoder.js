// ─── Batch-mode uplinks of the vibration node (lora_app.c), see the port guide ───
//   port 10  RMS     6 bytes: X, Y, Z in mg, 3 x uint16 big-endian
//   port 14  status  18 bytes (layout in decodeStatus)
// (ports 11 / 12 / 13 = X / Y / Z samples are in axisDecoder.js)
const RMS_FPORT = 10;
const STATUS_FPORT = 14;
const STATUS_SIZE = 18;

const RESET_CAUSES = ["unknown", "power", "pin", "software", "IWDG", "WWDG", "low power"];
const DEVICE_CLASSES = ["A", "B", "C"];
const COMPRESSIONS = { 1: "RAW12", 3: "DELTA" };

function decodeRms(buf) {
  const hex = buf.toString("hex");
  if (buf.length < 6) return { error: `RMS payload too short (${buf.length} bytes, expected 6)`, hex };
  return {
    kind: "rms",
    rms_x_mg: buf.readUInt16BE(0),
    rms_y_mg: buf.readUInt16BE(2),
    rms_z_mg: buf.readUInt16BE(4),
    hex,
  };
}

// byte 0 format (1) | 1-2 firmware major, minor | 3 reset cause | 4 mode (1 batch) | 5 compression (1 RAW12, 3 DELTA) |
// 6 data rate | 7 TX power index | 8 class (0 A, 1 B, 2 C) | 9 ADR | 10 last chunk confirmed | 11 retries |
// 12 max payload | 13 LED | 14 saved in flash | 15 battery (255 unknown) | 16-17 sleep seconds (uint16 BE)
function decodeStatus(buf) {
  const hex = buf.toString("hex");
  if (buf.length < STATUS_SIZE) return { error: `Status payload too short (${buf.length} bytes, expected ${STATUS_SIZE})`, hex };
  const resetCode = buf[3];
  const compCode = buf[5];
  const classCode = buf[8];
  return {
    kind: "status",
    format: buf[0],
    firmware: `${buf[1]}.${buf[2]}`,
    fw_major: buf[1],
    fw_minor: buf[2],
    reset_cause: RESET_CAUSES[resetCode] ?? `unknown (${resetCode})`,
    reset_cause_code: resetCode,
    mode: buf[4] === 1 ? "batch" : "normal",
    compression: COMPRESSIONS[compCode] ?? `unknown (${compCode})`,
    compression_code: compCode,
    dr: buf[6],
    tx_power_index: buf[7],
    device_class: DEVICE_CLASSES[classCode] ?? `unknown (${classCode})`,
    adr: buf[9] === 1,
    last_chunk_confirmed: buf[10] === 1,
    retries: buf[11],
    max_payload: buf[12],
    led_enabled: buf[13] === 1,
    saved_in_flash: buf[14] === 1,
    battery: buf[15] === 255 ? null : buf[15], // 255 = unknown
    sleep_s: buf.readUInt16BE(16),
    hex,
  };
}

function isNodePort(fPort) {
  const p = Number(fPort);
  return p === RMS_FPORT || p === STATUS_FPORT;
}

// b64 = the "data" of the uplink
function decodeNodePacket(fPort, b64) {
  const buf = Buffer.from(b64, "base64");
  return Number(fPort) === RMS_FPORT ? decodeRms(buf) : decodeStatus(buf);
}

function printNodeResult(deviceName, devEui, r) {
  const line = "━".repeat(63);
  if (r.error) {
    console.log(`Decode error  : ${r.error}`);
    return;
  }
  console.log(line);
  if (r.kind === "rms") {
    console.log(`📈 RMS - ${deviceName} (${devEui})`);
    console.log(`RMS mg        : X=${r.rms_x_mg} Y=${r.rms_y_mg} Z=${r.rms_z_mg}`);
  } else {
    console.log(`ℹ️  STATUS - ${deviceName} (${devEui})`);
    console.log(`Firmware      : ${r.firmware} | reset cause: ${r.reset_cause} | mode: ${r.mode} | compression: ${r.compression}`);
    console.log(`Radio         : DR${r.dr} | TX power index ${r.tx_power_index} | class ${r.device_class} | ADR ${r.adr ? "on" : "off"}`);
    console.log(`Last chunk    : ${r.last_chunk_confirmed ? "confirmed" : "unconfirmed"} | retries ${r.retries} | max payload ${r.max_payload} B`);
    console.log(`Settings      : LED ${r.led_enabled ? "on" : "off"} | saved in flash ${r.saved_in_flash} | sleep ${r.sleep_s} s | battery ${r.battery ?? "unknown"}`);
  }
  console.log(line);
}

module.exports = { RMS_FPORT, STATUS_FPORT, isNodePort, decodeRms, decodeStatus, decodeNodePacket, printNodeResult };
