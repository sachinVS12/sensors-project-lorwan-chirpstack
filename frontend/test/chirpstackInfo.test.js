// Texts of the ChirpStack status in the device pop-up and the gateway table. Run: node test/chirpstackInfo.test.js
import assert from 'node:assert';
import { timeAgo, deviceInfoRows } from '../src/utils/chirpstack.js';

const now = Date.parse('2026-12-19T12:00:00Z');
const ago = (sec) => new Date(now - sec * 1000).toISOString();
assert.strictEqual(timeAgo(null, now), 'Never');
assert.strictEqual(timeAgo('not a date', now), 'Never');
assert.strictEqual(timeAgo(ago(5), now), 'Just now');
assert.strictEqual(timeAgo(ago(60), now), '1 minute ago');
assert.strictEqual(timeAgo(ago(5 * 60), now), '5 minutes ago');
assert.strictEqual(timeAgo(ago(3600), now), '1 hour ago');
assert.strictEqual(timeAgo(ago(7 * 3600), now), '7 hours ago');
assert.strictEqual(timeAgo(ago(3 * 86400), now), '3 days ago');
assert.strictEqual(timeAgo(new Date(now + 60000).toISOString(), now), 'Just now', 'a clock a little ahead is not "in the future"');

// off / not found / nothing read
assert.deepStrictEqual(deviceInfoRows(null), []);
assert.deepStrictEqual(deviceInfoRows({ enabled: false }), []);
assert.deepStrictEqual(deviceInfoRows({ enabled: true, found: false }), [['Status', 'Not found in ChirpStack']]);

const row = (rows, label) => (rows.find((r) => r[0] === label) || [])[1];
// an ABP device that reports and is activated
let rows = deviceInfoRows({ enabled: true, found: true, mode: 'ABP', status: { lastSeenAt: ago(120), hasStatus: true, batteryLevel: 87.3, margin: 9, externalPower: false, batteryUnavailable: false }, activation: { devAddr: '26011bda', fCntUp: 12, nFCntDown: 3, hasKeys: true } }, now);
assert.match(row(rows, 'Last seen'), /^2 minutes ago/);
assert.deepStrictEqual([row(rows, 'Battery'), row(rows, 'Link margin'), row(rows, 'Device Address'), row(rows, 'Uplink counter'), row(rows, 'Downlink counter'), row(rows, 'Session keys')], ['87.3 %', '9 dB', '26011bda', '12', '3', 'Set']);
// never reported: honest texts, never "0 %" or "0 dB"
rows = deviceInfoRows({ enabled: true, found: true, mode: 'OTAA', status: { lastSeenAt: null, hasStatus: false, batteryLevel: null, margin: null }, activation: null }, now);
assert.deepStrictEqual([row(rows, 'Last seen'), row(rows, 'Battery'), row(rows, 'Link margin'), row(rows, 'Activation')], ['Never', 'Not reported yet', 'Not reported yet', 'Not joined yet']);
// battery special cases, and a 0 % battery is a real value
assert.strictEqual(row(deviceInfoRows({ enabled: true, found: true, status: { externalPower: true } }, now), 'Battery'), 'External power');
assert.strictEqual(row(deviceInfoRows({ enabled: true, found: true, status: { batteryUnavailable: true } }, now), 'Battery'), 'Not available');
assert.strictEqual(row(deviceInfoRows({ enabled: true, found: true, status: { batteryLevel: 0 } }, now), 'Battery'), '0 %');
// ABP without activation tells where to add it; a failed activation read says nothing instead of "not activated"
assert.match(row(deviceInfoRows({ enabled: true, found: true, mode: 'ABP', status: null, activation: null }, now), 'Activation'), /Edit/);
assert.strictEqual(row(deviceInfoRows({ enabled: true, found: true, mode: 'ABP', status: null, activation: null, activationFailed: true }, now), 'Activation'), undefined);
console.log('chirpstackInfo: all checks passed');
