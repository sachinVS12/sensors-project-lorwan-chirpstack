// MQTT uplinks of the vibration node through handleMqttMessage (database and websocket replaced): node test/uplinkNodePorts.test.js
const assert = require('assert');
const path = require('path');
process.env.CHUNK_PARTIAL_TIMEOUT_SECONDS = '0';

const saved = [];
const sent = [];
const stub = (rel, exports) => { const f = require.resolve(path.join('../src', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('models/SensorData.js', { create: async (row) => { saved.push(row); return row; } });
stub('services/websocket.service.js', { broadcastSensorData: (m) => sent.push(m), broadcastDownlinkUpdate: () => {} });
stub('services/deviceRegistry.js', { deviceNames: { '50c6c10d19c40cce': 'mohan', aaaaaaaaaaaaaaaa: 'other' } });
stub('services/downlink.service.js', { handleDownlinkEvent: () => {} });

const { handleMqttMessage } = require('../src/services/uplink.service.js');
const log = console.log; console.log = () => {}; // the service is chatty

const topic = 'application/app1/device/x/event/up';
const up = (devEui, fPort, hex) => handleMqttMessage(topic, Buffer.from(JSON.stringify({ deviceInfo: { devEui }, fPort, data: Buffer.from(hex, 'hex').toString('base64'), time: new Date().toISOString() })));
const upB64 = (devEui, fPort, b64) => handleMqttMessage(topic, Buffer.from(JSON.stringify({ deviceInfo: { devEui }, fPort, data: b64, time: new Date().toISOString() })));
const D = '50c6c10d19c40cce';

up(D, 10, '001B001303FD');
up(D, 14, '010101030103050000000104DE0101FF003C');
const rms = sent[0].decodedPayload, st = sent[1].decodedPayload;
assert.deepStrictEqual([rms.kind, rms.rms_x_mg, rms.rms_y_mg, rms.rms_z_mg], ['rms', 27, 19, 1021]);
assert.deepStrictEqual([st.kind, st.firmware, st.reset_cause, st.sleep_s], ['status', '1.1', 'software', 60]);

// a device that is NOT a chunk device keeps its old handling on these ports (no new decoder)
up('aaaaaaaaaaaaaaaa', 10, '001B001303FD');
assert.notStrictEqual(sent[2].decodedPayload && sent[2].decodedPayload.kind, 'rms');

// X / Y / Z batch
function raw(samples, per) {
  const out = [];
  for (let start = 0, seq = 0; start < samples.length; start += per, seq++) {
    const n = Math.min(per, samples.length - start), last = start + n >= samples.length, s0 = samples[start];
    const b = [(last ? 0x80 : 0) | 0x40 | (seq & 0x3f), (start >> 4) & 0xff, ((start & 0x0f) << 4) | (s0 >> 8), s0 & 0xff];
    const rest = samples.slice(start + 1, start + n);
    for (let i = 0; i + 1 < rest.length; i += 2) b.push(rest[i] >> 4, ((rest[i] & 0x0f) << 4) | (rest[i + 1] >> 8), rest[i + 1] & 0xff);
    if (rest.length % 2) b.push(rest[rest.length - 1] >> 8, rest[rest.length - 1] & 0xff);
    out.push(Buffer.from(b).toString('base64'));
  }
  return out;
}
const X = Array.from({ length: 1366 }, (_, i) => 2100 + (i % 9));
const Y = Array.from({ length: 1366 }, (_, i) => 2000 + (i % 4));
const Z = Array.from({ length: 1364 }, (_, i) => 2050 + (i % 6));
const before = sent.length;
[[11, X], [12, Y], [13, Z]].forEach(([port, a]) => raw(a, 99).forEach((p) => upB64(D, port, p)));
const batch = sent.slice(before).map((m) => m.decodedPayload);
assert.ok(batch.every((p) => !p.error));
assert.strictEqual(batch.filter((p) => p.kind === 'dataset').length, 1);
const ds = batch[batch.length - 1];
assert.strictEqual(ds.kind, 'dataset');
assert.strictEqual(ds.samples.length, 4096);
assert.ok(ds.accelerometer && ds.accelerometer.axes.z.count === 1364);
assert.ok(sent.slice(before).every((m) => m.fPort >= 11 && m.fPort <= 13));

setImmediate(() => {
  console.log = log;
  assert.ok(saved.length >= sent.length);
  console.log('ok  MQTT uplinks on ports 10, 14 and 11/12/13 are decoded, saved and broadcast');
  console.log('All uplinkNodePorts tests passed');
});
