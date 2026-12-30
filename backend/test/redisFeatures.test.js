// Redis features against a real server: REDIS_TEST_URL=redis://127.0.0.1:6379 node test/redisFeatures.test.js
// Skipped when REDIS_TEST_URL is not set. Use a scratch Redis: it is flushed.
const assert = require('assert');
if (!process.env.REDIS_TEST_URL) { console.log('redisFeatures: skipped (set REDIS_TEST_URL)'); process.exit(0); }
process.env.REDIS_URL = process.env.REDIS_TEST_URL;
process.env.DEVICE_OFFLINE_MINUTES = '60';

const { getClient, closeCache, PREFIX } = require('../src/utils/redisCache');
const bus = require('../src/services/redis/bus');
const alerts = require('../src/services/redis/alerts');
const liveState = require('../src/services/redis/liveState');
const writeBuffer = require('../src/services/redis/writeBuffer');
const { createIngest } = require('../src/services/redis/ingest');
const { deviceNames } = require('../src/services/deviceRegistry');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await wait(50); } assert.fail('timed out'); };

(async () => {
  const client = getClient();
  await until(() => client.isReady);
  await client.flushDb();
  const events = [];
  bus.on('ws', (e) => events.push(JSON.parse(e.message)));
  await bus.startBus(client);
  await alerts.startAlerts(process.env.REDIS_URL);

  // duplicates are dropped, order is kept
  const got = [];
  const ingest = createIngest((topic, m) => got.push(JSON.parse(m).fCnt));
  const up = (fCnt) => ingest('application/a/device/d1/event/up', Buffer.from(JSON.stringify({ deduplicationId: `id${fCnt}`, deviceInfo: { devEui: 'd1' }, fCnt, rxInfo: [{ gatewayId: 'AA01', rssi: -50 }] })));
  deviceNames.d1 = 'sensor-1';
  await Promise.all([up(1), up(1), up(2)]);
  assert.deepStrictEqual(got, [1, 2]);

  // online, then offline once when the TTL ends, then online again
  await until(async () => (await liveState.snapshot()).devices.d1);
  assert.ok((await liveState.snapshot()).gateways.aa01);
  assert.ok((await client.ttl(`${PREFIX}status:device:d1`)) > 3500);
  await client.del(`${PREFIX}status:device:d1`);
  await liveState.sweep({ listeningSeconds: 10 });   // just started: too early to call anything offline
  assert.strictEqual(await client.sIsMember(`${PREFIX}online:device`, 'd1'), true);
  await client.del(`${PREFIX}status:gateway:aa01`);   // not a saved gateway: forgotten without an alert
  const listGateways = async () => [];
  await Promise.all([liveState.sweep({ listGateways }), liveState.sweep({ listGateways })]);
  await until(() => events.some((e) => e.alert?.kind === 'device-offline'));
  assert.ok(!events.some((e) => e.alert?.kind === 'gateway-offline'));
  await up(3);
  await until(() => events.some((e) => e.alert?.kind === 'device-online'));
  assert.strictEqual(events.filter((e) => e.alert?.kind === 'device-offline').length, 1);

  // downlink status
  await liveState.trackDownlink({ _id: '7', devEui: 'd1', status: 'transmitted', fPort: 2 });
  assert.strictEqual((await liveState.downlinksOf('d1'))[0].status, 'sent');

  // buffered uplinks: kept while the database is down, saved afterwards; bad rows are not retried
  assert.strictEqual(await writeBuffer.keep({ n: 1 }, new Error('connection refused')), true);
  assert.strictEqual(await writeBuffer.keep({ n: 2 }, Object.assign(new Error('bad'), { code: '22P02' })), false);
  assert.strictEqual(await writeBuffer.drain(async () => { throw new Error('still down'); }), 0);
  const saved = [];
  assert.strictEqual(await writeBuffer.drain(async (r) => saved.push(r)), 1);
  assert.deepStrictEqual(saved, [{ n: 1 }]);
  assert.strictEqual(await writeBuffer.drain(async () => {}), 0);

  await alerts.stopAlerts();
  await bus.stopBus();
  await closeCache();
  console.log('redisFeatures: all checks passed');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
