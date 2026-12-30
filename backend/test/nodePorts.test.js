// Vibration node ports of the port guide (10 RMS, 11/12/13 X/Y/Z, 14 status): node test/nodePorts.test.js
const assert = require('assert');
process.env.CHUNK_PARTIAL_TIMEOUT_SECONDS = '0';
const { decodeRms, decodeStatus, decodeNodePacket, isNodePort } = require('../src/decoders/nodeDecoder.js');
const { decodeAxisPacket, flushAxis, isAxisPort, AXES } = require('../src/decoders/axisDecoder.js');
const { decodeAdcPacket } = require('../src/decoders/adcCodecDecoder.js');

const b64 = (hex) => Buffer.from(hex.replace(/\s/g, ''), 'hex').toString('base64');

{ // port 10: the example of the guide
  const r = decodeRms(Buffer.from('001B001303FD', 'hex'));
  assert.deepStrictEqual([r.kind, r.rms_x_mg, r.rms_y_mg, r.rms_z_mg], ['rms', 27, 19, 1021]);
  assert.ok(decodeRms(Buffer.from('001B', 'hex')).error);
  assert.strictEqual(decodeNodePacket(10, b64('001B001303FD')).rms_z_mg, 1021);
  console.log('ok  port 10 RMS: 00 1B 00 13 03 FD -> X=27 Y=19 Z=1021');
}

{ // port 14: the example of the guide (firmware 1.1, software reset, batch, DELTA, DR5, power 0, class A, ADR off,
  // confirmed, 4 retries, 222 bytes, LED on, saved, sleep 60 s)
  const r = decodeStatus(Buffer.from('01 01 01 03 01 03 05 00 00 00 01 04 DE 01 01 FF 00 3C'.replace(/\s/g, ''), 'hex'));
  assert.strictEqual(r.kind, 'status');
  assert.strictEqual(r.firmware, '1.1');
  assert.strictEqual(r.reset_cause, 'software');
  assert.strictEqual(r.mode, 'batch');
  assert.strictEqual(r.compression, 'DELTA');
  assert.strictEqual(r.dr, 5);
  assert.strictEqual(r.tx_power_index, 0);
  assert.strictEqual(r.device_class, 'A');
  assert.strictEqual(r.adr, false);
  assert.strictEqual(r.last_chunk_confirmed, true);
  assert.strictEqual(r.retries, 4);
  assert.strictEqual(r.max_payload, 222);
  assert.strictEqual(r.led_enabled, true);
  assert.strictEqual(r.saved_in_flash, true);
  assert.strictEqual(r.battery, null);
  assert.strictEqual(r.sleep_s, 60);
  assert.ok(decodeStatus(Buffer.alloc(17)).error);
  console.log('ok  port 14 status: the 18-byte example of the guide decodes to every field');
}

{ // status after the guide's tests: sleep 300 s, LED off, not saved, RAW12, class B, DR4
  const r = decodeStatus(Buffer.from('010101' + '03' + '01' + '01' + '04' + '02' + '01' + '00' + '00' + '08' + '64' + '00' + '00' + '2a' + '012c', 'hex'));
  assert.deepStrictEqual([r.compression, r.dr, r.tx_power_index, r.device_class, r.last_chunk_confirmed, r.retries, r.max_payload, r.led_enabled, r.saved_in_flash, r.battery, r.sleep_s],
    ['RAW12', 4, 2, 'B', false, 8, 100, false, false, 42, 300]);
  console.log('ok  status: RAW12, DR4, power 2, class B, unconfirmed, 8 retries, 100 bytes, LED off, sleep 300 s');
}

assert.ok(isNodePort(10) && isNodePort(14) && !isNodePort(11));

assert.ok(isAxisPort(11) && isAxisPort('12') && isAxisPort(13) && !isAxisPort(10) && !isAxisPort(20));

// RAW12 packets of up to `per` samples (same layout as the node): byte 0 = last | raw | seq, start index, S0, then 2 samples per 3 bytes.
// `base` is added to the start index (a node that counts all axes from 0 to 4095).
function rawPackets(samples, per, base = 0) {
  const out = [];
  for (let start = 0, seq = 0; start < samples.length; start += per, seq++) {
    const n = Math.min(per, samples.length - start);
    const last = start + n >= samples.length;
    const s0 = samples[start];
    const idx = start + base;
    const buf = [(last ? 0x80 : 0) | 0x40 | (seq & 0x3f), (idx >> 4) & 0xff, ((idx & 0x0f) << 4) | (s0 >> 8), s0 & 0xff];
    const rest = samples.slice(start + 1, start + n);
    for (let i = 0; i + 1 < rest.length; i += 2) buf.push(rest[i] >> 4, ((rest[i] & 0x0f) << 4) | (rest[i + 1] >> 8), rest[i + 1] & 0xff);
    if (rest.length % 2) buf.push(rest[rest.length - 1] >> 8, rest[rest.length - 1] & 0xff);
    out.push(Buffer.from(buf).toString('base64'));
  }
  return out;
}

const X = Array.from({ length: 1366 }, (_, i) => 2148 + (i % 7));
const Y = Array.from({ length: 1366 }, (_, i) => 1998 - (i % 5));
const Z = Array.from({ length: 1364 }, (_, i) => 2048 + ((i * 13) % 40) - 20);
const mgOf = (a) => a.map((v) => Math.round((v - 2048) * 1.953));

function sendAxes(dev, offsets = [0, 0, 0], per = 99) {
  const last = [];
  [[11, X], [12, Y], [13, Z]].forEach(([port, arr], k) => {
    rawPackets(arr, per, offsets[k]).forEach((p) => last.push(decodeAxisPacket(dev, port, p)));
  });
  return last;
}

{ // X, Y, Z on their own ports -> one dataset after the last Z packet
  const results = sendAxes('n1');
  assert.ok(results.every((r) => !r.error), 'no decode error');
  const done = results.filter((r) => r.kind === 'dataset');
  assert.strictEqual(done.length, 1, 'exactly one dataset');
  assert.strictEqual(results[results.length - 1].kind, 'dataset');
  const d = done[0];
  assert.deepStrictEqual(d.samples, [...X, ...Y, ...Z]);
  assert.strictEqual(d.samples.length, 4096);
  const a = d.accelerometer;
  assert.deepStrictEqual([a.axes.x.count, a.axes.y.count, a.axes.z.count], [1366, 1366, 1364]);
  assert.deepStrictEqual(a.axes.x.mg, mgOf(X));
  assert.deepStrictEqual(a.axes.y.mg, mgOf(Y));
  assert.deepStrictEqual(a.axes.z.mg, mgOf(Z));
  assert.strictEqual(d.chunkCount, d.chunks.length);
  assert.strictEqual(d.chunks.reduce((n, c) => n + c.sampleCount, 0), 4096);
  assert.deepStrictEqual(d.chunks.map((c) => c.index), d.chunks.map((_, i) => i));
  assert.ok(!d.warning);
  console.log('ok  ports 11/12/13 -> one 4096-sample dataset, X 1366 / Y 1366 / Z 1364 in mg');
}

{ // an axis that is finished while the others are not is a chunk, never a dataset: the page must not show 1366 samples as complete
  const xs = rawPackets(X, 99).map((p) => decodeAxisPacket('n2', 11, p));
  const last = xs[xs.length - 1];
  assert.strictEqual(last.kind, 'chunk');
  assert.strictEqual(last.axisComplete, true);
  assert.strictEqual(last.samples, undefined);
  assert.ok(xs.slice(0, -1).every((r) => r.kind === 'chunk' && !r.axisComplete && r.axis === 'x'));
  const ys = rawPackets(Y, 99).map((p) => decodeAxisPacket('n2', 12, p));
  assert.ok(ys.every((r) => r.kind === 'chunk' && r.axis === 'y'));
  console.log('ok  a finished X or Y axis is a chunk (axisComplete), not a dataset');
}

{ // the start of Y does not discard a half-finished X of the same device (this was the bug of a single session per device)
  const xp = rawPackets(X, 99);
  xp.slice(0, 5).forEach((p) => decodeAxisPacket('n3', 11, p));
  const y0 = decodeAxisPacket('n3', 12, rawPackets(Y, 99)[0]);
  assert.strictEqual(y0.previousIncomplete, false);
  assert.strictEqual(y0.discardedPartial, null);
  xp.slice(5).forEach((p) => decodeAxisPacket('n3', 11, p));
  const partial = flushAxis('n3', 12);
  assert.strictEqual(partial.axis, 'y');
  assert.strictEqual(partial.kind, 'partial');
  console.log('ok  axes keep separate sessions; an unfinished axis flushes as its own partial');
}

{ // start indexes counted over the whole dataset (Y from 1366, Z from 2732)
  const results = sendAxes('n4', [0, 1366, 2732]);
  const d = results[results.length - 1];
  assert.strictEqual(d.kind, 'dataset');
  assert.deepStrictEqual(d.samples, [...X, ...Y, ...Z]);
  console.log('ok  global start indexes (Y 1366.., Z 2732..) are accepted too');
}

{ // axes of different cycles are never joined: cycle 1 loses Z, cycle 2 starts with a new X
  rawPackets(X, 99).forEach((p) => decodeAxisPacket('n5', 11, p));
  rawPackets(Y, 99).forEach((p) => decodeAxisPacket('n5', 12, p));
  const X2 = X.map((v) => v + 1);
  rawPackets(X2, 99).forEach((p) => decodeAxisPacket('n5', 11, p));
  // the Y of cycle 1 was forgotten when the new X finished: Z now must not complete a dataset
  const zAlone = rawPackets(Z, 99).map((p) => decodeAxisPacket('n5', 13, p));
  assert.ok(zAlone.every((r) => r.kind === 'chunk'), 'Z with only the new X is not a dataset');
  // cycle 2 continues normally
  rawPackets(X2, 99).forEach((p) => decodeAxisPacket('n5', 11, p));
  rawPackets(Y, 99).forEach((p) => decodeAxisPacket('n5', 12, p));
  const z2 = rawPackets(Z, 99).map((p) => decodeAxisPacket('n5', 13, p));
  const d = z2[z2.length - 1];
  assert.strictEqual(d.kind, 'dataset');
  assert.deepStrictEqual(d.samples, [...X2, ...Y, ...Z]);
  console.log('ok  axes of different cycles are not mixed');
}

{ // DELTA packets and packets in any order inside an axis
  const pk = rawPackets(X, 99);
  const shuffled = [...pk].reverse();
  let r;
  shuffled.forEach((p) => { r = decodeAxisPacket('n6', 11, p); });
  assert.strictEqual(r.axisComplete, true);
  console.log('ok  packets of an axis in any order');
}

{ // the old single-port behaviour of adcCodecDecoder is unchanged: default key = devEui, 4096 expected
  let r;
  rawPackets([...X, ...Y, ...Z], 99).forEach((p) => { r = decodeAdcPacket('old', Buffer.from(p, 'base64')); });
  assert.strictEqual(r.kind, 'dataset');
  assert.strictEqual(r.samples.length, 4096);
  console.log('ok  single-port decoding (FPort 20) is unchanged');
}

{ // short and bad packets
  assert.ok(decodeAxisPacket('n7', 11, b64('80')).error);
  console.log('ok  a short axis packet is an error, not a crash');
}
console.log('All nodePorts tests passed');

{ // lost packets must never join axes of different cycles
  const send = (port, arr, lose) => {
    const p = rawPackets(arr, 195);
    return (lose ? p.slice(0, -1) : p).map((x) => decodeAxisPacket('lost', port, x)).pop();
  };
  send(11, X); send(12, Y); send(13, Z, true);          // cycle 1: Z incomplete
  send(11, X, true); send(12, Y);                       // cycle 2: X incomplete
  assert.strictEqual(send(13, Z).kind, 'chunk');
  console.log('ok  an X axis of an older cycle is not joined to newer Y and Z');
}

{ // a lost first packet must not fill the gap of the older, unfinished burst
  const old = rawPackets(X, 195);
  old.filter((_, i) => i !== 3).forEach((p) => decodeAxisPacket('gap', 11, p));
  const results = rawPackets(X.map((v) => v + 100), 195).slice(1).map((p) => decodeAxisPacket('gap', 11, p));
  assert.ok(results.every((r) => !r.axisComplete));
  console.log('ok  an unfinished burst is not completed with packets of the next one');
}
