// GET /api/node-status: validation, shape and error answer. The model is stubbed (no database needed).
// Run: node test/nodeStatus.controller.test.js
process.env.MQTT_HOST = 'mqtt://x'; process.env.DATABASE_URL = 'postgresql://x';
const assert = require('assert');
const SensorData = require('../src/models/SensorData');
const { getNodeStatus } = require('../src/controllers/sensorData.controller');
const { isAllowed } = require('../src/config/rolePermissions');

const call = async (query) => {
  const out = {};
  await getNodeStatus({ query }, { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } });
  return out;
};
(async () => {
  let asked;
  SensorData.nodeStatus = async (eui) => { asked = eui; return { status: { sleep_s: 60 }, previousStatus: null, rms: [] }; };
  assert.strictEqual((await call({})).code, 400);
  const ok = await call({ devEui: ' 0011AABBCCDDEEFF ' });
  assert.strictEqual(asked, '0011aabbccddeeff');
  assert.strictEqual(ok.body.status.sleep_s, 60);
  SensorData.nodeStatus = async () => { throw new Error('db down'); };
  const origErr = console.error; console.error = () => {};
  assert.strictEqual((await call({ devEui: 'aa' })).code, 500);
  console.error = origErr;
  // admin only
  assert.strictEqual(isAllowed('admin', 'GET', '/node-status'), true);
  assert.strictEqual(isAllowed('manager', 'GET', '/node-status'), false);
  assert.strictEqual(isAllowed('user', 'GET', '/node-status'), false);
  console.log('nodeStatus.controller: all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
