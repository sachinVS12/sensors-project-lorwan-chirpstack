// Settings of the Redis features (see README "Redis"). All of them need REDIS_URL.
const num = (name, fallback) => {
  const raw = process.env[name];
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

module.exports = {
  // a device is offline when it sent nothing for this long: set it longer than your slowest reporting interval
  deviceOfflineSeconds: num("DEVICE_OFFLINE_MINUTES", 60) * 60 || 3600,
  gatewayOfflineSeconds: num("GATEWAY_ACTIVE_MINUTES", 15) * 60 || 900,
  dedupSeconds: num("UPLINK_DEDUP_SECONDS", 600),              // 0 = off
  ackTimeoutMinutes: num("DOWNLINK_ACK_TIMEOUT_MINUTES", 60),  // 0 = off
  lowBatteryVolts: num("ALERT_BATTERY_VOLTS", 0),              // 0 = off
  alertEmail: (process.env.ALERT_EMAIL || "").trim(),          // empty = no alert e-mails
};
