// Meters page API: assign / replace / remove a meter view. Run: node test/meterAssignment.controller.test.js
const Module = require('module'); const assert = require('assert');

let rows = [];
let seq = 0;
const stubs = {
  '../models/MeterAssignment': {
    list: async (companyId = null) => rows.filter((r) => !companyId || r.companyId === companyId).map((r) => ({ ...r })),
    upsert: async (f) => {
      const old = rows.find((r) => r.companyId === f.companyId && r.nodeId === f.nodeId);
      if (old) { Object.assign(old, f); return { ...old }; }
      const r = { _id: `a${++seq}`, ...f }; rows.push(r); return { ...r };
    },
    remove: async (id) => { const i = rows.findIndex((x) => x._id === id); return i < 0 ? null : rows.splice(i, 1)[0]; },
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return stubs[req] || orig.call(this, req, ...rest); };
const c = require(require('path').join(__dirname, '..', 'src', 'controllers', 'meterAssignment.controller.js'));
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

const CO = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';
const N1 = '33333333-3333-4333-8333-333333333333';
const good = { companyId: CO, nodeId: N1, meterKey: 'DIGITAL_HORIZONTAL_BAR', unit: '°C', minValue: 0, maxValue: 180 };

(async () => {
  const bad = [
    {}, { ...good, companyId: 'x' }, { ...good, nodeId: '' }, { ...good, meterKey: 'lower_case' }, { ...good, meterKey: 'A' }, { ...good, meterKey: { $ne: '' } },
    { ...good, unit: 'x'.repeat(21) }, { ...good, unit: 5 }, { ...good, minValue: 'abc' }, { ...good, minValue: 10, maxValue: 10 }, { ...good, minValue: 50, maxValue: 5 },
    { ...good, minValue: {} },
  ];
  for (const body of bad) { const r = res(); await c.assignMeter({ body }, r); assert.strictEqual(r.code, 400, JSON.stringify(body)); }
  assert.strictEqual(rows.length, 0, 'nothing saved for a bad body');

  let r = res(); await c.assignMeter({ body: good }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(rows.length, 1); assert.strictEqual(r.body.meterKey, 'DIGITAL_HORIZONTAL_BAR');

  // another meter for the same device and company replaces the first one
  r = res(); await c.assignMeter({ body: { ...good, meterKey: 'MINI_GAUGE' } }, r);
  assert.strictEqual(rows.length, 1, 'replaced, not added'); assert.strictEqual(rows[0].meterKey, 'MINI_GAUGE');

  // defaults: no unit / scale -> '' and 0..100
  r = res(); await c.assignMeter({ body: { companyId: CO2, nodeId: N1, meterKey: 'COMPASS_X' } }, r);
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.unit, ''); assert.strictEqual(r.body.minValue, 0); assert.strictEqual(r.body.maxValue, 100);
  assert.strictEqual(rows.length, 2, 'the same device in another company is a separate assignment');

  // list: all / one company / bad company id
  r = res(); await c.getAssignments({ query: {} }, r); assert.strictEqual(r.body.length, 2);
  r = res(); await c.getAssignments({ query: { companyId: CO2 } }, r); assert.strictEqual(r.body.length, 1);
  r = res(); await c.getAssignments({ query: { companyId: 'nope' } }, r); assert.strictEqual(r.code, 400);

  // foreign key (company or device deleted meanwhile) -> 404, not 500
  const realUpsert = stubs['../models/MeterAssignment'].upsert;
  stubs['../models/MeterAssignment'].upsert = async () => { const e = new Error('fk'); e.code = '23503'; throw e; };
  r = res(); await c.assignMeter({ body: good }, r); assert.strictEqual(r.code, 404);
  stubs['../models/MeterAssignment'].upsert = realUpsert;

  // remove
  const id = rows[0]._id;
  r = res(); await c.removeAssignment({ params: { id } }, r); assert.strictEqual(r.code, 200); assert.strictEqual(rows.length, 1);
  r = res(); await c.removeAssignment({ params: { id } }, r); assert.strictEqual(r.code, 404);

  // database down -> 500
  stubs['../models/MeterAssignment'].list = async () => { throw new Error('db down'); };
  r = res(); await c.getAssignments({ query: {} }, r); assert.strictEqual(r.code, 500);
  console.log('meter assignments: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
