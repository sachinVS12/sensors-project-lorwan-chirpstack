// ChirpStack extras: device status (last seen / battery / margin), device activation (ABP DevAddr + session keys) and gateway online status.
// Real chirpstack.service + controllers, in-memory models, a fake ChirpStack REST API. Run: node test/chirpstackStatus.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');
const src = (...p) => path.join(__dirname, '..', 'src', ...p);

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000001';
const APP = 'bbbbbbbb-0000-4000-8000-000000000001';
const DP = 'cccccccc-0000-4000-8000-000000000001';
const env = { CHIRPSTACK_API_URL: 'http://cs.test:8090', CHIRPSTACK_API_TOKEN: 'tok-0000000000', CHIRPSTACK_TENANT_ID: TENANT, CHIRPSTACK_DEVICE_PROFILE_ID: '', AUTH_SECRET: 'x'.repeat(32), GATEWAY_ACTIVE_MINUTES: 15 };

// ── fake ChirpStack
const cs = { devices: new Map(), extra: new Map(), activation: new Map(), gateways: new Map() };
const fail = { activate: false };
const calls = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url); const method = opts.method || 'GET'; const body = opts.body ? JSON.parse(opts.body) : null; const p = u.pathname;
  calls.push({ method, p, body });
  const send = (b, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(b) });
  const missing = () => send({ code: 5, message: 'object does not exist' }, 404);
  let m;
  if (p === '/api/gateways' && method === 'GET') return send({ totalCount: cs.gateways.size, result: [...cs.gateways.values()] });
  if (p === '/api/devices' && method === 'POST') {
    const d = body.device; cs.devices.set(d.dev_eui, { devEui: d.dev_eui, name: d.name, applicationId: d.application_id, deviceProfileId: d.device_profile_id, isDisabled: !!d.is_disabled }); return send({});
  }
  if ((m = /^\/api\/devices\/([0-9a-f]+)(\/activation|\/activate)?$/.exec(p))) {
    const eui = m[1]; const d = cs.devices.get(eui);
    if (!m[2]) {
      if (method === 'GET') return d ? send({ device: d, ...(cs.extra.get(eui) || {}) }) : missing();
      if (method === 'DELETE') { if (!d) return missing(); cs.devices.delete(eui); cs.activation.delete(eui); return send({}); }
    }
    if (!d) return missing();
    if (m[2] === '/activation' && method === 'GET') return cs.activation.has(eui) ? send({ deviceActivation: cs.activation.get(eui) }) : missing();
    if (m[2] === '/activate' && method === 'POST') {
      if (fail.activate) return send({ code: 13, message: 'database down' }, 500);
      const a = body.device_activation;
      cs.activation.set(eui, { devEui: a.dev_eui, devAddr: a.dev_addr, appSKey: a.app_s_key, nwkSEncKey: a.nwk_s_enc_key, sNwkSIntKey: a.s_nwk_s_int_key, fNwkSIntKey: a.f_nwk_s_int_key, fCntUp: a.f_cnt_up, nFCntDown: a.n_f_cnt_down, aFCntDown: a.a_f_cnt_down });
      return send({});
    }
  }
  if ((m = /^\/api\/applications\/(.+)$/.exec(p)) && method === 'GET') return m[1] === APP ? send({ application: { id: APP, name: 'a1' } }) : missing();
  if ((m = /^\/api\/device-profiles\/(.+)$/.exec(p)) && method === 'GET') return m[1] === DP ? send({ deviceProfile: { id: DP, name: 'p' } }) : missing();
  return send({ result: [] });
};

// ── in-memory models
let seq = 0; const id = () => `dddddddd-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const table = () => { const rows = new Map(); return { rows,
  findById: async (i) => rows.get(i) || null,
  create: async (f) => { const r = { _id: id(), ...f }; rows.set(r._id, r); return r; },
  update: async (i, f) => { const r = rows.get(i); if (!r) return null; Object.assign(r, f); return r; },
  remove: async (i) => { const r = rows.get(i); rows.delete(i); return r || null; },
  list: async () => [...rows.values()] }; };
const Gateway = table(); const Node = table();
Node.findByEuiOrName = async (eui, name) => [...Node.rows.values()].find((n) => n.devEui === eui || n.deviceName === name) || null;
const doc = { v: null };
const stubs = {
  '../config/env': env,
  '../models/ChirpstackSettings': { findByKey: async () => doc.v, save: async (k, f) => (doc.v = { key: k, ...f }) },
  '../models/Gateway': Gateway, '../models/Node': Node,
  '../models/FeedData': { deleteByDevEui: async () => 0 },
  '../services/deviceRefs': { followDeviceEdit: async () => ({}) },
  '../services/deviceRegistry': { setDeviceDisabled: () => {}, deviceNames: {} },
  '../services/mqtt.service': { buildTopic: (a, e) => `application/${a}/device/${e}/event/up`, subscribeTopic() {}, unsubscribeTopic: async () => {}, publish: async () => {} },
  '../services/nodeView': { nodeJson: (n) => n, nodesJson: async (n) => n, gatewayNames: async () => new Map() },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const mkRes = () => { const r = { code: 200, headers: {} }; r.setHeader = r.set = (k, v) => { r.headers[k] = v; return r; }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const quiet = [console.log, console.error];
const call = async (fn, req) => { const r = mkRes(); console.log = console.error = () => {}; try { await fn({ params: {}, query: {}, body: {}, ...req }, r); } finally { [console.log, console.error] = quiet; } return r; };

const NWK = '0123456789abcdef0123456789abcdef'; const APPS = 'fedcba9876543210fedcba9876543210';

(async () => {
  const node = require(src('controllers', 'node.controller.js'));
  const gw = require(src('controllers', 'gateway.controller.js'));
  const base = { deviceName: 'abp one', devEui: '50C6C10D19C40CC1', applicationId: APP, deviceProfileId: DP, mode: 'ABP' };

  // ── ABP device created WITH an activation: saved in ChirpStack, session key stored three times, counters start at 0
  let r = await call(node.createNode, { body: { ...base, devAddr: '26011BDA', nwkSKey: NWK.toUpperCase(), appSKey: APPS } });
  assert.strictEqual(r.code, 201, JSON.stringify(r.body)); assert.strictEqual(r.body.chirpstack.activated, true); assert.ok(!r.body.chirpstack.warning);
  const act = cs.activation.get('50c6c10d19c40cc1');
  assert.deepStrictEqual([act.devAddr, act.appSKey, act.nwkSEncKey, act.sNwkSIntKey, act.fNwkSIntKey, act.fCntUp], ['26011bda', APPS, NWK, NWK, NWK, 0]);
  const nodeId = [...Node.rows.values()][0]._id;

  // ── not valid activation: nothing is created anywhere
  for (const [body, re] of [[{ devAddr: '26011BD', nwkSKey: NWK, appSKey: APPS }, /Device Address/], [{ devAddr: '26011BDA', nwkSKey: 'zz', appSKey: APPS }, /Network Session Key/], [{ devAddr: '26011BDA', nwkSKey: NWK }, /Application Session Key/], [{ devAddr: '26011BDA', nwkSKey: NWK, appSKey: APPS, fCntUp: -1 }, /counters/]]) {
    const before = cs.devices.size;
    r = await call(node.createNode, { body: { ...base, deviceName: 'bad', devEui: '50C6C10D19C40CC2', ...body } });
    assert.strictEqual(r.code, 400); assert.match(r.body.error, re); assert.strictEqual(cs.devices.size, before);
  }

  // ── ChirpStack cannot save the activation: the half-made device is removed again
  fail.activate = true;
  r = await call(node.createNode, { body: { ...base, deviceName: 'abp two', devEui: '50C6C10D19C40CC3', devAddr: '26011BDB', nwkSKey: NWK, appSKey: APPS } });
  assert.ok(r.code >= 400, 'create is refused'); assert.ok(!cs.devices.has('50c6c10d19c40cc3'), 'no half-made device left in ChirpStack'); assert.ok(![...Node.rows.values()].some((n) => n.deviceName === 'abp two'));
  fail.activate = false;

  // ── ABP without any activation: still created, with a note
  r = await call(node.createNode, { body: { ...base, deviceName: 'abp three', devEui: '50C6C10D19C40CC4' } });
  assert.strictEqual(r.code, 201); assert.match(r.body.chirpstack.warning, /without activation/);

  // ── OTAA ignores activation fields
  r = await call(node.createNode, { body: { ...base, mode: 'OTAA', deviceName: 'otaa one', devEui: '50C6C10D19C40CC5', appKey: NWK, devAddr: '26011BDC', nwkSKey: NWK, appSKey: APPS } });
  assert.strictEqual(r.code, 201); assert.ok(!cs.activation.has('50c6c10d19c40cc5'));

  // ── info of a device: last seen, battery, margin, activation (the session keys are NOT in the answer)
  cs.extra.set('50c6c10d19c40cc1', { lastSeenAt: '2026-12-19T05:00:00Z', deviceProfileName: 'p', deviceStatus: { margin: 9, batteryLevel: 87.26, externalPowerSource: false, batteryLevelUnavailable: false } });
  r = await call(node.getNodeChirpstack, { params: { id: nodeId } });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.enabled, true); assert.strictEqual(r.body.found, true);
  assert.deepStrictEqual([r.body.status.lastSeenAt, r.body.status.batteryLevel, r.body.status.margin, r.body.status.hasStatus], ['2026-12-19T05:00:00Z', 87.3, 9, true]);
  assert.deepStrictEqual([r.body.activation.devAddr, r.body.activation.hasKeys, r.body.activation.fCntUp], ['26011bda', true, 0]);
  assert.ok(!JSON.stringify(r.body).includes(NWK) && !JSON.stringify(r.body).includes(APPS), 'session keys never leave the server');
  // a device that never reported: no battery / margin, but still answered; external power / unavailable battery give no percentage
  const idThree = [...Node.rows.values()].find((n) => n.deviceName === 'abp three')._id;
  r = await call(node.getNodeChirpstack, { params: { id: idThree } });
  assert.deepStrictEqual([r.body.status.hasStatus, r.body.status.batteryLevel, r.body.status.margin, r.body.status.lastSeenAt, r.body.activation], [false, null, null, null, null]);
  cs.extra.set('50c6c10d19c40cc1', { deviceStatus: { externalPowerSource: true } });
  r = await call(node.getNodeChirpstack, { params: { id: nodeId } });
  assert.deepStrictEqual([r.body.status.externalPower, r.body.status.batteryLevel, r.body.status.margin], [true, null, 0]);
  r = await call(node.getNodeChirpstack, { params: { id: 'nope' } }); assert.strictEqual(r.code, 404);

  // ── set the activation of an existing ABP device: counters of ChirpStack are kept unless given
  cs.activation.get('50c6c10d19c40cc1').fCntUp = 500; cs.activation.get('50c6c10d19c40cc1').nFCntDown = 7;
  r = await call(node.setNodeActivation, { params: { id: nodeId }, body: { devAddr: '26011BEE', nwkSKey: APPS, appSKey: NWK } });
  assert.strictEqual(r.code, 200, JSON.stringify(r.body));
  let a2 = cs.activation.get('50c6c10d19c40cc1'); assert.deepStrictEqual([a2.devAddr, a2.nwkSEncKey, a2.appSKey, a2.fCntUp, a2.nFCntDown], ['26011bee', APPS, NWK, 500, 7]);
  r = await call(node.setNodeActivation, { params: { id: nodeId }, body: { devAddr: '26011BEE', nwkSKey: NWK, appSKey: APPS, fCntUp: 0, nFCntDown: 0 } });
  a2 = cs.activation.get('50c6c10d19c40cc1'); assert.deepStrictEqual([r.code, a2.fCntUp, a2.nFCntDown], [200, 0, 0]);
  r = await call(node.setNodeActivation, { params: { id: nodeId }, body: {} }); assert.strictEqual(r.code, 400);
  r = await call(node.setNodeActivation, { params: { id: nodeId }, body: { devAddr: 'x', nwkSKey: NWK, appSKey: APPS } }); assert.strictEqual(r.code, 400);
  const otaaId = [...Node.rows.values()].find((n) => n.deviceName === 'otaa one')._id;
  r = await call(node.setNodeActivation, { params: { id: otaaId }, body: { devAddr: '26011BEE', nwkSKey: NWK, appSKey: APPS } }); assert.strictEqual(r.code, 400); assert.match(r.body.error, /ABP/);
  fail.activate = true; r = await call(node.setNodeActivation, { params: { id: nodeId }, body: { devAddr: '26011BEE', nwkSKey: NWK, appSKey: APPS } }); assert.ok(r.code >= 400); fail.activate = false;

  // ── gateway status: online = heard within GATEWAY_ACTIVE_MINUTES
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  cs.gateways.set('aa00000000000001', { gatewayId: 'AA00000000000001', name: 'near', lastSeenAt: ago(1) });
  cs.gateways.set('aa00000000000002', { gatewayId: 'aa00000000000002', name: 'far', lastSeenAt: ago(60) });
  cs.gateways.set('aa00000000000003', { gatewayId: 'aa00000000000003', name: 'never' });
  r = await call(gw.getGatewayStatus, {});
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.enabled, true);
  assert.deepStrictEqual(Object.keys(r.body.gateways).sort(), ['aa00000000000001', 'aa00000000000002', 'aa00000000000003']);
  assert.deepStrictEqual([r.body.gateways.aa00000000000001.online, r.body.gateways.aa00000000000002.online, r.body.gateways.aa00000000000003.online, r.body.gateways.aa00000000000003.lastSeenAt], [true, false, false, null]);
  const listCalls = calls.filter((c) => c.method === 'GET' && c.p === '/api/gateways').length;
  await call(gw.getGatewayStatus, {}); assert.strictEqual(calls.filter((c) => c.method === 'GET' && c.p === '/api/gateways').length, listCalls, 'answered from the short cache, one ChirpStack call');

  console.log('chirpstackStatus tests passed');
})().catch((e) => { [console.log, console.error] = quiet; console.error(e); process.exit(1); });
