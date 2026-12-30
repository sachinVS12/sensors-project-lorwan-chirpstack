// Devices and users made in ChirpStack show up in the dashboard. Run: node test/deviceUserSync.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const devices = [{ devEui: '0000000000000001', name: 'pump', applicationId: 'app1', deviceProfileId: 'p1' },
  { devEui: '0000000000000002', name: 'pump', applicationId: 'app1', deviceProfileId: 'p1' }];
const rows = [];
const Node = {
  list: async () => rows.map((r) => ({ ...r })),
  create: async (f) => {
    if (rows.some((r) => r.deviceName === f.deviceName || r.devEui === f.devEui)) throw Object.assign(new Error('dup'), { code: '23505' });
    const r = { _id: `n${rows.length + 1}`, ...f }; rows.push(r); return r;
  },
  update: async (i, f) => Object.assign(rows.find((r) => r._id === i), f),
};
const User = { list: async () => [{ _id: 'u1', email: 'saved@x.com', passwordHash: 'h' }] };
const stubs = {
  '../models/Node': Node,
  '../models/User': User,
  '../models/Company': { list: async () => [{ _id: 'c1', companyName: 'Acme', networkId: TENANT }] },
  './chirpstack.service': null,
  '../services/chirpstack.service': null,
  './deviceRegistry': { deviceNames: {}, setDeviceDisabled: () => {} },
  './mqtt.service': { buildTopic: (a, d) => `application/${a}/device/${d}/event/up`, subscribeTopic: () => {}, unsubscribeTopic: async () => {} },
  './deviceRefs': { followDeviceEdit: async () => ({}) },
  '../services/auth.service': { hashPassword: () => '' },
  '../services/accounts': { forget: () => {} },
};
const fake = {
  isEnabled: () => true,
  listTenantDevices: async () => devices,
  findDevice: async () => ({ joinEui: '', isDisabled: false }),
  findDeviceProfile: async () => ({ supportsOtaa: true }),
  listUsers: async () => ({ tenantId: TENANT, users: [{ id: '1', email: 'SAVED@x.com', tenantId: TENANT }, { id: '2', email: 'new@x.com', tenantId: TENANT }] }),
};
stubs['./chirpstack.service'] = stubs['../services/chirpstack.service'] = fake;
const load = Module._load;
Module._load = function (request, ...rest) { return request in stubs ? stubs[request] : load.call(this, request, ...rest); };

(async () => {
  const { syncDevices } = require(src('services', 'deviceSync'));
  await syncDevices();
  assert.deepStrictEqual(rows.map((r) => r.deviceName), ['pump', 'pump (0000000000000002)']);
  assert.strictEqual(rows[0].mqttTopic, 'application/app1/device/0000000000000001/event/up');

  const { getUsers } = require(src('controllers', 'user.controller'));
  let out;
  const res = { json: (v) => { out = v; }, status: () => res };
  await getUsers({ query: { include: 'chirpstack' } }, res);
  assert.deepStrictEqual(out.map((u) => u.email), ['saved@x.com', 'new@x.com']);
  assert.strictEqual(out[1].companyName, 'Acme');
  await getUsers({ query: {} }, res);
  assert.strictEqual(out.length, 1);
  console.log('device and user sync: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
