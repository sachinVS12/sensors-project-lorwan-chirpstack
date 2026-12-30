// Logic of the Node status panel (src/utils/nodeStatus.js). Run: node test/nodeStatus.test.js
import assert from 'node:assert/strict';
import { buildView, diffStatus, timeAgo } from '../src/utils/nodeStatus.js';

const st = (o = {}) => ({ kind: 'status', timestamp: '2026-12-18T10:00:00Z', firmware: '1.1', reset_cause: 'software', mode: 'batch', compression: 'DELTA',
    dr: 5, tx_power_index: 0, device_class: 'A', adr: false, last_chunk_confirmed: true, retries: 4, max_payload: 222, led_enabled: true, saved_in_flash: true, battery: null, sleep_s: 60, ...o });

let v = buildView({ status: st(), previousStatus: null, rms: [] });
assert.deepEqual(v.changes, {});
assert.equal(v.rms.length, 0);
assert.equal(v.rmsMax, 1);

v = buildView({ status: st({ sleep_s: 300, led_enabled: false, saved_in_flash: false }), previousStatus: st(),
    rms: [{ timestamp: 't', x: 27, y: 19, z: 1021 }, { timestamp: 't', x: 30, y: 'bad', z: 5 }] });
assert.deepEqual(Object.keys(v.changes).sort(), ['led_enabled', 'saved_in_flash', 'sleep_s']);
assert.deepEqual(v.changes.sleep_s, { from: 60, to: 300 });
assert.equal(v.rms.length, 1);          // a row with a non-number is dropped
assert.equal(v.rmsMax, 1021);

// bad / empty answers never throw
for (const b of [null, undefined, {}, { status: { kind: 'rms' } }, { rms: 'x' }]) assert.equal(buildView(b).status, null);
assert.deepEqual(diffStatus(null, st()), {});

const now = Date.UTC(2026, 11, 18, 12, 0, 0);
assert.equal(timeAgo(now - 5000, now), '5 s ago');
assert.equal(timeAgo(now - 5 * 60000, now), '5 min ago');
assert.equal(timeAgo(now - 3 * 3600000, now), '3 h ago');
assert.equal(timeAgo(now + 9000, now), '0 s ago');
console.log('nodeStatus: all tests passed');
