// The Topology page draws a tree: Network > Group > Node (boxes joined by arrows).
// This file holds everything that is not drawing: the connection rules, the box kinds and how a drawing is saved.
// The server checks the same rules (backend/src/services/topology.js), so it never stores a drawing the editor would refuse.
//
//   Network ──▶ Group ──▶ Node
//   * a Network connects to many Groups, a Group to many Nodes
//   * a Group has exactly one Network above it, a Node belongs to exactly one Group

export const KINDS = ['network', 'group', 'node'];
export const KIND_LABEL = { network: 'Network', group: 'Group', node: 'Node' };

// React Flow gives every node of type "group" its own container look (frame, padding), which a Group box must not have,
// so on the canvas a Group is drawn with the type "topologyGroup". Saved drawings always use the plain kind names.
export const VIEW_TYPE = { network: 'network', group: 'topologyGroup', node: 'node' };
const KIND_OF_VIEW = Object.fromEntries(Object.entries(VIEW_TYPE).map(([kind, view]) => [view, kind]));

export const kindOf = (box) => (box && (KIND_OF_VIEW[box.type] || box.type)) || '';
export const toView = (box) => ({ ...box, type: VIEW_TYPE[box.type] || box.type });

// the saved form of a canvas: only what is kept (no selection, size or drag state).
// Every box carries the ID of the tenant whose drawing it is on (data.tenantId); the server checks it against the tenant of the address.
export function toStored(nodes, edges) {
    return {
        nodes: nodes.map((n) => {
            const data = n.data.tenantId ? { label: n.data.label, tenantId: n.data.tenantId } : { label: n.data.label };
            // a Group keeps the applications created from its + button (the eye of that Group lists only these)
            if (kindOf(n) === 'group' && Array.isArray(n.data.applicationIds) && n.data.applicationIds.length) data.applicationIds = n.data.applicationIds;
            if (kindOf(n) === 'node' && Array.isArray(n.data.deviceIds) && n.data.deviceIds.length) data.deviceIds = n.data.deviceIds;
            return { id: n.id, type: kindOf(n), position: { x: n.position.x, y: n.position.y }, data };
        }),
        edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null })),
    };
}
export const serialize = (nodes, edges) => JSON.stringify(toStored(nodes, edges));

// "Group 3": the next free number for this kind (a deleted box never makes two boxes share a name)
export function nextLabel(kind, nodes) {
    const used = new Set(nodes.map((n) => n.data && n.data.label));
    let i = nodes.filter((n) => kindOf(n) === kind).length + 1;
    while (used.has(`${KIND_LABEL[kind]} ${i}`)) i += 1;
    return `${KIND_LABEL[kind]} ${i}`;
}

// Is another box of the same kind already called this (same letters, any case)? Two boxes with one name cannot be told apart in the drop-down.
export function labelTaken(nodes, id, kind, label) {
    const want = String(label || '').trim().toLowerCase();
    return (nodes || []).some((n) => n.id !== id && kindOf(n) === kind && String((n.data && n.data.label) || '').trim().toLowerCase() === want);
}

// A stored or new box gets the tenant of the drawing it is on (boxes saved before this field existed are filled in when the drawing is opened)
export const withTenant = (box, tenantId) => ({ ...box, data: { ...(box.data || {}), tenantId: String(tenantId || '').toLowerCase() } });

// The names shown in the hover menu of each box kind of the panel, sorted by name: { network: [{ id, label, parent }], group: [...], node: [...] }.
// parent is the name of the box above it (the Network of a Group, the Group of a Node), or '' when it is not linked yet.
export function namesByKind(nodes, edges) {
    const out = Object.fromEntries(KINDS.map((k) => [k, []]));
    const label = new Map((nodes || []).map((n) => [n.id, String((n.data && n.data.label) || '')]));
    const parentOf = new Map((edges || []).map((e) => [e.target, e.source]));
    for (const n of nodes || []) {
        const kind = kindOf(n);
        if (!out[kind]) continue;
        out[kind].push({ id: n.id, label: label.get(n.id) || n.id, parent: label.get(parentOf.get(n.id)) || '' });
    }
    for (const k of KINDS) out[k].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
    return out;
}

// Returns a sentence when the arrow is not allowed, or null when it is. Takes canvas boxes (any type name) and the arrows already drawn.
export function explainInvalid(source, target, edges) {
    if (!source || !target) return 'Connection point not found.';
    if (source.id === target.id) return 'A box cannot connect to itself.';
    const from = kindOf(source);
    const to = kindOf(target);

    if (from === 'node') return 'Nodes only receive arrows. Start from a Group.';
    if (from === 'network' && to !== 'group') return 'A Network connects to Groups only.';
    if (from === 'group' && to !== 'node') return 'A Group connects down to Nodes only.';

    if (edges.some((e) => e.target === target.id)) {
        return to === 'node' ? 'This Node already belongs to a Group.' : 'This Group is already linked to a Network.';
    }
    return null;
}

// One line for the toast when the server refuses to save
export const saveErrorText = (body) => (body && ((body.details && body.details[0]) || body.error)) || 'Could not save the topology.';

/* ---------- tenants: every tenant has its own drawing ---------- */

export const sameTenant = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// The tenants of the dropdown: the list of /api/tenants plus the tenant the dashboard works with (a key of one tenant cannot list tenants,
// but that one tenant is still known). Sorted by name, IDs in lowercase, every tenant once. -> [{ id, name }]
export function tenantOptions(list, inUse) {
    const out = [];
    for (const t of [...(Array.isArray(list) ? list : []), ...(inUse && inUse.id ? [inUse] : [])]) {
        const id = String(t && t.id || '').trim().toLowerCase();
        if (!id) continue;
        const found = out.find((o) => o.id === id);
        if (found) { if (!found.name && t.name) found.name = String(t.name); continue; }
        out.push({ id, name: String(t.name || '') });
    }
    return out.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, undefined, { sensitivity: 'base' }));
}

// Which tenant opens first: the one chosen last time (if it still exists), else the tenant the dashboard works with, else the first. -> id or ''
export function pickTenant(options, inUse, stored) {
    const has = (id) => options.some((o) => sameTenant(o.id, id));
    if (stored && has(stored)) return String(stored).toLowerCase();
    if (inUse && inUse.id && has(inUse.id)) return String(inUse.id).toLowerCase();
    return options.length ? options[0].id : '';
}

// "Plant A" or, for a tenant without a name, its ID
export const tenantLabel = (t) => (t && (t.name || t.id)) || '';

/* ---------- tree view: the same drawing as an indented list ---------- */

// Network > Group > Node from the stored boxes and arrows. Boxes that are not linked yet are listed apart
// (looseGroups: no Network above them, looseNodes: no Group above them) so nothing drawn is hidden in the tree.
// -> { networks: [{ id, label, groups: [{ id, label, apps, nodes: [{ id, label, devices }] }] }], looseGroups, looseNodes, counts }
export function buildTree(nodes, edges) {
    const list = Array.isArray(nodes) ? nodes : [];
    const byId = new Map(list.map((n) => [n.id, n]));
    const below = new Map();
    const hasParent = new Set();
    for (const e of Array.isArray(edges) ? edges : []) {
        if (!byId.has(e.source) || !byId.has(e.target)) continue;
        if (!below.has(e.source)) below.set(e.source, []);
        below.get(e.source).push(byId.get(e.target));
        hasParent.add(e.target);
    }
    const label = (n) => String((n.data && n.data.label) || n.id);
    const byName = (a, b) => label(a).localeCompare(label(b), undefined, { numeric: true, sensitivity: 'base' });
    const children = (id, kind) => (below.get(id) || []).filter((n) => kindOf(n) === kind).sort(byName);
    const count = (n, field) => (n.data && Array.isArray(n.data[field]) ? n.data[field].length : 0);
    const nodeItem = (n) => ({ id: n.id, label: label(n), devices: count(n, 'deviceIds') });
    const groupItem = (g) => ({ id: g.id, label: label(g), apps: count(g, 'applicationIds'), nodes: children(g.id, 'node').map(nodeItem) });
    const ofKind = (kind) => list.filter((n) => kindOf(n) === kind).sort(byName);

    const networks = ofKind('network').map((n) => ({ id: n.id, label: label(n), groups: children(n.id, 'group').map(groupItem) }));
    return {
        networks,
        looseGroups: ofKind('group').filter((g) => !hasParent.has(g.id)).map(groupItem),
        looseNodes: ofKind('node').filter((n) => !hasParent.has(n.id)).map(nodeItem),
        counts: { network: ofKind('network').length, group: ofKind('group').length, node: ofKind('node').length },
    };
}

/* ---------- editing the drawing from the Tree view ----------
   Each function takes the drawing { nodes, edges } (the stored form) and returns { drawing, error }: error is a sentence for a toast
   (the drawing is returned unchanged), or '' when it worked. The rules are the ones of the Topology view (explainInvalid, labelTaken, one Network). */

const LINK = { sourceHandle: 'out', targetHandle: 'in' };   // the connection points of the boxes, so the arrow also shows in the Topology view
const ok = (drawing) => ({ drawing, error: '' });
const refuse = (drawing, error) => ({ drawing, error });

// where a new box lands in the Topology view: under its parent, next to the boxes already there
export function childPosition(nodes, edges, parentId) {
    const parent = (nodes || []).find((n) => n.id === parentId);
    if (!parent) return { x: 0, y: 0 };
    const taken = (edges || []).filter((e) => e.source === parentId).length;
    return { x: parent.position.x + taken * 260, y: parent.position.y + 150 };
}

// ids: { id, edgeId } are made by the caller (random), so this stays predictable in a test
export function addBox(drawing, kind, { id, edgeId, parentId, tenantId, tenantName }) {
    const { nodes, edges } = drawing;
    if (!KINDS.includes(kind)) return refuse(drawing, 'Unknown box kind.');
    if (kind === 'network' && nodes.some((n) => kindOf(n) === 'network')) {
        return refuse(drawing, 'This tenant already has a Network. One Tenant ID has one Network only.');
    }
    let link = null;
    if (parentId) {
        const parent = nodes.find((n) => n.id === parentId);
        const child = { id, type: kind };
        const why = explainInvalid(parent, child, edges);
        if (why) return refuse(drawing, why);
        link = { id: edgeId, source: parentId, target: id, ...LINK };
    }
    const top = nodes.length ? Math.min(...nodes.map((n) => n.position.y)) : 0;
    const position = parentId ? childPosition(nodes, edges, parentId) : { x: 0, y: kind === 'network' ? top - 170 : top };
    // the first Network of a drawing is the tenant itself and carries its name
    const label = kind === 'network' && tenantName ? tenantName : nextLabel(kind, nodes);
    const box = { id, type: kind, position, data: { label, ...(tenantId ? { tenantId: String(tenantId).toLowerCase() } : {}) } };
    return ok({ nodes: [...nodes, box], edges: link ? [...edges, link] : edges });
}

export function renameBox(drawing, id, label, tenantId) {
    const { nodes } = drawing;
    const box = nodes.find((n) => n.id === id);
    const name = String(label || '').trim();
    if (!box || !name || name === (box.data && box.data.label)) return ok(drawing);
    const kind = kindOf(box);
    if (labelTaken(nodes, id, kind, name)) return refuse(drawing, `There is already a ${KIND_LABEL[kind]} named "${name}". Choose another name.`);
    const data = { ...box.data, label: name, ...(tenantId ? { tenantId: String(tenantId).toLowerCase() } : {}) };
    return ok({ ...drawing, nodes: nodes.map((n) => (n.id === id ? { ...n, data } : n)) });
}

// the box and every arrow on it
export function removeBox(drawing, id) {
    return ok({
        nodes: drawing.nodes.filter((n) => n.id !== id),
        edges: drawing.edges.filter((e) => e.source !== id && e.target !== id),
    });
}

export function linkBoxes(drawing, parentId, childId, edgeId) {
    const { nodes, edges } = drawing;
    const why = explainInvalid(nodes.find((n) => n.id === parentId), nodes.find((n) => n.id === childId), edges);
    if (why) return refuse(drawing, why);
    return ok({ nodes, edges: [...edges, { id: edgeId, source: parentId, target: childId, ...LINK }] });
}

// takes a Group / Node out from under its parent (the box stays, listed as "not linked yet")
export function unlinkBox(drawing, childId) {
    return ok({ nodes: drawing.nodes, edges: drawing.edges.filter((e) => e.target !== childId) });
}

// the applications of a Group and the devices of a Node live in the box's data, saved with the drawing
export function updateBoxData(drawing, id, change) {
    return ok({ ...drawing, nodes: drawing.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...change(n.data || {}) } } : n)) });
}
