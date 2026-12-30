// The Tree view of the Topology page: buildTree (utils/topology.js). Run: node test/topologyTree.test.js
import assert from 'node:assert/strict';
import { buildTree } from '../src/utils/topology.js';

const box = (id, type, label, data = {}) => ({ id, type, position: { x: 0, y: 0 }, data: { label, ...data } });
const edge = (source, target) => ({ id: `${source}-${target}`, source, target });

const nodes = [
    box('n1', 'network', 'Network 1'), box('n2', 'network', 'Network 2'),
    box('g10', 'topologyGroup', 'Group 10'), box('g2', 'group', 'Group 2', { applicationIds: ['a', 'b'] }), box('g3', 'group', 'Group 3'),
    box('d1', 'node', 'Node 1', { deviceIds: ['x'] }), box('d2', 'node', 'Node 2'), box('d3', 'node', 'Node 3'),
];
const edges = [edge('n1', 'g10'), edge('n1', 'g2'), edge('g2', 'd2'), edge('g2', 'd1'), edge('ghost', 'd1')];
const t = buildTree(nodes, edges);

assert.deepEqual(t.counts, { network: 2, group: 3, node: 3 });
assert.deepEqual(t.networks.map((n) => n.label), ['Network 1', 'Network 2']);
assert.deepEqual(t.networks[0].groups.map((g) => g.label), ['Group 2', 'Group 10']);   // numbers sort as numbers, both stored and canvas type names work
assert.equal(t.networks[0].groups[0].apps, 2);
assert.deepEqual(t.networks[0].groups[0].nodes.map((n) => [n.label, n.devices]), [['Node 1', 1], ['Node 2', 0]]);
assert.deepEqual(t.networks[1].groups, []);
assert.deepEqual(t.looseGroups.map((g) => g.label), ['Group 3']);   // no Network above it
assert.deepEqual(t.looseNodes.map((n) => n.label), ['Node 3']);     // no Group above it

for (const bad of [null, undefined, [], 'x']) assert.deepEqual(buildTree(bad, bad).counts, { network: 0, group: 0, node: 0 });
console.log('topologyTree: all checks passed');
