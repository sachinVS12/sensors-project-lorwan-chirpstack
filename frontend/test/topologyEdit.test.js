// Editing the drawing from the Tree view (utils/topology.js). Run: node test/topologyEdit.test.js
import assert from 'node:assert/strict';
import { addBox, renameBox, removeBox, linkBoxes, unlinkBox, updateBoxData, buildTree } from '../src/utils/topology.js';

let d = { nodes: [], edges: [] };
const step = (r) => { d = r.drawing; return r.error; };

// one Network per tenant, named like the tenant
assert.equal(step(addBox(d, 'network', { id: 'n1', tenantId: 'ABC', tenantName: 'Plant A' })), '');
assert.equal(d.nodes[0].data.label, 'Plant A');
assert.equal(d.nodes[0].data.tenantId, 'abc');
assert.match(step(addBox(d, 'network', { id: 'n2', tenantId: 'abc' })), /already has a Network/);
assert.equal(d.nodes.length, 1);

// a Group under the Network, a Node under the Group: box and arrow together, arrows use the handles the Topology view draws
assert.equal(step(addBox(d, 'group', { id: 'g1', edgeId: 'e1', parentId: 'n1', tenantId: 'abc' })), '');
assert.equal(step(addBox(d, 'group', { id: 'g2', edgeId: 'e2', parentId: 'n1', tenantId: 'abc' })), '');
assert.deepEqual(d.nodes.map((n) => n.data.label), ['Plant A', 'Group 1', 'Group 2']);
assert.equal(d.edges[0].sourceHandle, 'out'); assert.equal(d.edges[0].targetHandle, 'in');
assert.ok(d.nodes[2].position.x > d.nodes[1].position.x);   // the second child sits next to the first
assert.equal(step(addBox(d, 'node', { id: 'd1', edgeId: 'e3', parentId: 'g1', tenantId: 'abc' })), '');

// rules of the Topology view
assert.match(step(addBox(d, 'node', { id: 'dx', edgeId: 'ex', parentId: 'n1' })), /Network connects to Groups only/);
assert.match(step(addBox(d, 'group', { id: 'gx', edgeId: 'ex', parentId: 'd1' })), /Nodes only receive arrows/);
assert.equal(d.nodes.length, 4);

// rename: trimmed, duplicate refused (same kind, any case), same name is not a change
assert.equal(step(renameBox(d, 'g1', '  Pumps  ', 'abc')), '');
assert.match(step(renameBox(d, 'g2', 'pumps')), /already a Group named "pumps"/);
assert.equal(step(renameBox(d, 'd1', 'Pumps')), '');   // another kind may share the name
assert.equal(step(renameBox(d, 'g1', '   ')), '');
assert.equal(d.nodes.find((n) => n.id === 'g1').data.label, 'Pumps');

// unlink / link
assert.equal(step(unlinkBox(d, 'd1')), '');
assert.deepEqual(buildTree(d.nodes, d.edges).looseNodes.map((n) => n.label), ['Pumps']);
assert.match(step(linkBoxes(d, 'g1', 'g2', 'e9')), /Group connects down to Nodes only/);
assert.equal(step(linkBoxes(d, 'g2', 'd1', 'e9')), '');
assert.match(step(linkBoxes(d, 'g1', 'd1', 'e10')), /already belongs to a Group/);

// apps / devices live in the box data
assert.equal(step(updateBoxData(d, 'g2', (x) => ({ applicationIds: [...(x.applicationIds || []), 'app1'] }))), '');
assert.deepEqual(d.nodes.find((n) => n.id === 'g2').data.applicationIds, ['app1']);
assert.equal(buildTree(d.nodes, d.edges).networks[0].groups.find((g) => g.id === 'g2').apps, 1);

// remove: the box and its arrows, children stay as loose boxes
assert.equal(step(removeBox(d, 'g2')), '');
assert.equal(d.nodes.some((n) => n.id === 'g2'), false);
assert.equal(d.edges.some((e) => e.source === 'g2' || e.target === 'g2'), false);
assert.deepEqual(buildTree(d.nodes, d.edges).looseNodes.map((n) => n.id), ['d1']);
console.log('topologyEdit: all checks passed');
