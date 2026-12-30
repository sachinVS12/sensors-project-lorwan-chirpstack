import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KIND_ICON, TONE, TenantEditContext, GearIcon, PlusIcon, EyeIcon, CloseIcon, PencilIcon, TrashIcon } from './TopologyBoxes';
import ApplicationModals from './ApplicationModals';
import NodeCreationPage from '../../pages/NodeCreationPage';
import useTopologyDrawing from '../../hooks/useTopologyDrawing';
import { KIND_LABEL, buildTree, kindOf, addBox, renameBox, removeBox, linkBoxes, unlinkBox, updateBoxData } from '../../utils/topology';
import { confirmDialog } from '../../utils/confirm';
import { toast } from '../../utils/toast';
import { randomHex } from '../../utils/keys';

// The Tree view of the Topology page: the same drawing as the Topology view (same saved data), as an indented list,
// Network > Group > Node, with the same actions: add a Group / Node under a box, Edit Name, Remove, Add Application on a Group,
// Add Device on a Node (both in the Settings gear menu), the eye lists them. Every change is saved by the same autosave, so switching design shows the same boxes.

const newId = (prefix) => `${prefix}_${randomHex(4)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const ROW = 'flex items-center gap-2 min-w-0 py-1.5 pr-2 rounded-[8px] text-[14px] text-[color:var(--c-text)] hover:bg-[color:color-mix(in_srgb,var(--k)_8%,var(--c-surface))]';
const CHEVRON = 'grid place-items-center shrink-0 w-6 h-6 p-0 border-none bg-transparent rounded-[6px] text-[color:var(--c-text-2)] cursor-pointer hover:bg-[color:var(--c-surface-2)] focus-visible:[outline:2px_solid_var(--c-accent)]';
const ICON = 'grid place-items-center shrink-0 w-7.5 h-7.5 rounded-[9px] text-white bg-[color:var(--k)] [box-shadow:0_4px_10px_-5px_var(--k)] [&>svg]:w-4.5 [&>svg]:h-4.5';
const BADGE = 'shrink-0 py-0.5 px-2 rounded-[999px] text-[11px] font-semibold text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] whitespace-nowrap max-[480px]:hidden';
const CHILDREN = 'pl-4 border-l border-l-[color:var(--c-border-strong)] ml-[22px] m-0 p-0';
const BTN = 'py-1.5 px-3.5 font-[inherit] text-[13px] font-semibold rounded-full cursor-pointer border [transition:background-color_0.15s,_border-color_0.15s] disabled:opacity-45 disabled:cursor-default focus-visible:[outline:2px_solid_var(--c-accent)] focus-visible:[outline-offset:2px]';
const BTN_PRIMARY = `${BTN} text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-[color:var(--c-accent)] enabled:hover:bg-[color:var(--c-accent-hover)]`;
const BTN_PLAIN = `${BTN} text-[color:var(--c-text)] bg-[color:var(--c-surface)] border-[color:var(--c-border)] enabled:hover:bg-[color:var(--c-surface-2)] enabled:hover:border-[color:var(--c-border-strong)]`;
const ADD = 'shrink-0 flex items-center gap-1 py-0.5 pl-1.5 pr-2.5 font-[inherit] text-[12px] font-semibold text-[color:var(--k)] bg-transparent border border-[color:color-mix(in_srgb,var(--k)_45%,var(--c-border))] rounded-full cursor-pointer hover:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:[outline:2px_solid_var(--k)]';
const ROUND = 'grid place-items-center shrink-0 w-6.5 h-6.5 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer [transition:color_0.15s,_background-color_0.15s] hover:text-white hover:bg-[color:var(--k)] focus-visible:[outline:2px_solid_var(--k)]';
const GEAR = 'grid place-items-center shrink-0 w-6.5 h-6.5 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer [transition:color_0.15s,_transform_0.25s] hover:text-[color:var(--k)] hover:rotate-45 focus-visible:[outline:2px_solid_var(--k)]';
const NAME_INPUT = 'w-44 max-w-full py-0.5 px-1.5 font-[inherit] text-[14px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-surface)] border border-[color:var(--k)] rounded-[6px] outline-none';
const SELECT = 'shrink-0 max-w-40 py-0.5 px-1.5 font-[inherit] text-[12px] text-[color:var(--c-text)] bg-[color:var(--c-surface)] border border-[color:var(--c-border-strong)] rounded-[6px]';
const POPUP = 'fixed z-[60] w-52 top-[var(--pop-top)] left-[var(--pop-left)] flex flex-col p-1.5 bg-[color:var(--c-surface)] border border-[color:var(--c-border)] rounded-[14px] [box-shadow:0_18px_40px_-14px_rgba(20,30,60,0.45)]';
const POP_ITEM = 'flex items-center gap-2.5 w-full py-2 px-2.5 text-left font-[inherit] text-[13px] font-semibold text-[color:var(--c-text)] bg-transparent border-none rounded-[10px] cursor-pointer hover:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:bg-[color:color-mix(in_srgb,var(--k)_14%,var(--c-surface))] focus-visible:outline-none';
const POP_DANGER = 'flex items-center gap-2.5 w-full py-2 px-2.5 text-left font-[inherit] text-[13px] font-semibold text-[color:var(--c-danger)] bg-transparent border-none rounded-[10px] cursor-pointer hover:bg-[color:color-mix(in_srgb,var(--c-danger)_12%,var(--c-surface))] focus-visible:bg-[color:color-mix(in_srgb,var(--c-danger)_12%,var(--c-surface))] focus-visible:outline-none';
const POP_CLOSE = 'grid place-items-center shrink-0 w-6 h-6 p-0 text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-none rounded-[50%] cursor-pointer hover:text-[color:var(--c-danger)] focus-visible:[outline:2px_solid_var(--k)]';
const SMALL = 'text-[11px] font-medium text-[color:var(--c-muted)]';
const STATUS_TEXT = {
    loading: 'Loading', unsaved: 'Unsaved changes', saving: 'Saving', saved: 'All changes saved',
    offline: 'Server offline, changes stay in this tab', error: 'Not saved', failed: 'Not loaded',
};

function Chevron({ open }) {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={open ? 'rotate-90 [transition:transform_0.15s]' : '[transition:transform_0.15s]'}>
            <path d="m9 6 6 6-6 6" />
        </svg>
    );
}

// the pop-up of a row's gear: Add Application / Add Device, Edit Name, Unlink, Remove and the Tenant ID (drawn in <body>, placed under the gear)
function RowMenu({ anchor, kind, name, tenantId, items, onClose }) {
    const popup = useRef(null);
    useLayoutEffect(() => {
        if (!anchor || !popup.current) return;
        const r = anchor.getBoundingClientRect();
        const w = popup.current.offsetWidth || 208;
        const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
        const top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - popup.current.offsetHeight - 8));
        popup.current.style.setProperty('--pop-top', `${Math.round(top)}px`);
        popup.current.style.setProperty('--pop-left', `${Math.round(left)}px`);
    }, [anchor]);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') { onClose(); anchor && anchor.focus(); } };
        const onDown = (e) => { if (!(popup.current && popup.current.contains(e.target)) && !(anchor && anchor.contains(e.target))) onClose(); };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown, true);
        window.addEventListener('resize', onClose);
        window.addEventListener('scroll', onClose, true);
        popup.current && popup.current.querySelector('button')?.focus();
        return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('mousedown', onDown, true);
            window.removeEventListener('resize', onClose);
            window.removeEventListener('scroll', onClose, true);
        };
    }, [anchor, onClose]);
    return createPortal(
        <div ref={popup} role="menu" aria-label={`Settings of ${name}`} className={`${POPUP} ${TONE[kind]}`}>
            <div className="flex items-start justify-between gap-2 py-1.5 px-2.5 mb-1 border-b border-b-[color:var(--c-border)]">
                <div className="min-w-0">
                    <div className={SMALL}>{KIND_LABEL[kind]}</div>
                    <div className="text-[13px] font-semibold text-[color:var(--c-text)] whitespace-nowrap overflow-hidden text-ellipsis">{name}</div>
                </div>
                <button type="button" className={POP_CLOSE} onClick={() => { onClose(); anchor && anchor.focus(); }} title="Close" aria-label="Close"><CloseIcon /></button>
            </div>
            {items.map((it) => (
                <button key={it.label} type="button" role="menuitem" className={it.danger ? POP_DANGER : POP_ITEM} onClick={it.run}>{it.icon}{it.label}</button>
            ))}
            {tenantId && (
                <div className="mt-1 pt-1.5 px-2.5 pb-1 border-t border-t-[color:var(--c-border)]">
                    <div className={SMALL}>Tenant ID</div>
                    <div className="font-mono text-[11px] text-[color:var(--c-text-2)] break-all" title={tenantId}>{tenantId}</div>
                </div>
            )}
        </div>,
        document.body,
    );
}

export default function TopologyTreeView({ tenantId, tenantName, slot }) {
    const d = useTopologyDrawing(tenantId, tenantName);
    const tenantEdit = useContext(TenantEditContext);
    const [closed, setClosed] = useState(() => new Set());   // ids that are folded; everything starts open
    const [editing, setEditing] = useState(null);            // the id of the box whose name is a text field
    const [menu, setMenu] = useState(null);                  // { id, anchor } of the open gear pop-up
    const [appModal, setAppModal] = useState(null);          // { mode: 'create' | 'list', groupId }
    const [devicePopup, setDevicePopup] = useState(null);    // the add / list devices pop-up
    const cancelled = useRef(false);                         // Escape closes the name field; the blur that follows must not save it
    useEffect(() => { setClosed(new Set()); setEditing(null); setMenu(null); }, [tenantId]);

    const { nodes, edges } = d.drawing;
    const tree = useMemo(() => buildTree(nodes, edges), [nodes, edges]);
    const nodeById = useCallback((id) => d.current.current.nodes.find((n) => n.id === id), [d.current]);
    const primaryId = (nodes.find((n) => kindOf(n) === 'network') || {}).id;
    const closeMenu = useCallback(() => setMenu(null), []);
    const toggle = (id) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    const open = (id) => setClosed((c) => { if (!c.has(id)) return c; const n = new Set(c); n.delete(id); return n; });

    /* ---------- adding, naming, removing, linking ---------- */
    const add = (kind, parentId) => {
        if (d.change((dr) => addBox(dr, kind, { id: newId(kind), edgeId: newId('e'), parentId, tenantId, tenantName }))) {
            if (parentId) open(parentId);
        }
    };
    const rename = (id, value) => {
        const box = nodeById(id);
        const label = value.trim();
        setEditing(null);
        if (!box || !label || cancelled.current || label === box.data.label) return;
        if (d.change((dr) => renameBox(dr, id, label, tenantId))) toast.success(`${KIND_LABEL[kindOf(box)]} renamed to "${label}".`);
    };
    const startEdit = (id) => {
        setMenu(null);
        if (id === primaryId && tenantEdit) { tenantEdit.open(); return; }   // the tenant's name is edited in one place (the Edit Tenant pop-up)
        cancelled.current = false;
        setEditing(id);
    };
    const remove = async (id) => {
        setMenu(null);
        const box = nodeById(id);
        if (!box) return;
        if (kindOf(box) === 'network') {
            const groups = edges.filter((e) => e.source === id).length;
            const ok = await confirmDialog({
                title: 'Remove this Network?',
                message: `"${box.data.label || 'Network'}" will be removed from the topology${groups ? ` together with its ${groups} arrow${groups === 1 ? '' : 's'} to Groups` : ''}.`,
                confirmText: 'Remove', cancelText: 'Cancel', variant: 'danger',
            });
            if (!ok) return;
        }
        if (d.change((dr) => removeBox(dr, id))) toast.success(`${box.data.label} was removed.`);
    };
    const link = (parentId, childId) => { if (parentId && d.change((dr) => linkBoxes(dr, parentId, childId, newId('e')))) open(parentId); };
    const unlink = (id) => { setMenu(null); d.change((dr) => unlinkBox(dr, id)); };
    const clearAll = async () => {
        const ok = await confirmDialog({ title: 'Clear the topology?', message: 'Every box and arrow is removed.', confirmText: 'Clear', variant: 'danger' });
        if (ok) d.change(() => ({ drawing: { nodes: [], edges: [] }, error: '' }));
    };

    /* ---------- applications of a Group, devices of a Node (same rules as the Topology view) ---------- */
    const devicesOfNode = (n) => (n && Array.isArray(n.data.deviceIds) ? n.data.deviceIds : []);
    const applicationsOfGroup = (id) => { const g = nodeById(id); return g && Array.isArray(g.data.applicationIds) ? g.data.applicationIds : []; };
    const setGroupApplications = (groupId, change) => d.change((dr) => updateBoxData(dr, groupId, (x) => ({ applicationIds: change(Array.isArray(x.applicationIds) ? x.applicationIds : []) })));
    const addToNode = (nodeId, deviceId) => {
        const id = String(deviceId).toLowerCase();
        d.change((dr) => updateBoxData(dr, nodeId, (x) => ({ deviceIds: (Array.isArray(x.deviceIds) ? x.deviceIds : []).includes(id) ? x.deviceIds : [...(Array.isArray(x.deviceIds) ? x.deviceIds : []), id] })));
    };
    const applicationOfNode = async (nodeId) => {
        const cur = d.current.current;
        const group = cur.edges.filter((e) => e.target === nodeId).map((e) => cur.nodes.find((n) => n.id === e.source)).find((n) => n && kindOf(n) === 'group');
        if (!group) { toast.info('Connect this Node to a Group first.'); return null; }
        const ids = Array.isArray(group.data.applicationIds) ? group.data.applicationIds : [];
        try {
            const r = await fetch('/api/applications', { cache: 'no-store' });
            if (!r.ok) throw new Error();
            const app = (await r.json()).find((a) => ids.includes(String(a.id).toLowerCase()));
            if (!app) { toast.info(`Add an application to ${group.data.label} first (Settings > Add Application).`); return null; }
            return { applicationId: app.id, name: app.name };
        } catch {
            toast.error('Could not load the application. Try again.');
            return null;
        }
    };
    const createApplication = async (groupId) => {
        const ids = applicationsOfGroup(groupId);
        if (ids.length) {
            // the saved one may have been deleted directly in ChirpStack: then this Group is free again
            try {
                const r = await fetch('/api/applications', { cache: 'no-store' });
                if (!r.ok) throw new Error();
                const list = await r.json();
                if (list.some((a) => ids.includes(String(a.id).toLowerCase()))) return toast.success('Application already created.');
            } catch {
                return toast.error('Could not check the application of this Group. Try again.');
            }
            setGroupApplications(groupId, () => []);
        }
        setAppModal({ mode: 'create', groupId });
    };
    const addDevice = async (nodeId) => { const found = await applicationOfNode(nodeId); if (found) setDevicePopup({ applicationId: found.applicationId, nodeId }); };
    const listDevices = async (nodeId) => { const found = await applicationOfNode(nodeId); if (found) setDevicePopup({ list: found.applicationId, name: nodeById(nodeId).data.label, nodeId }); };

    /* ---------- one row ---------- */
    const rowOf = (kind, item, { parentId = null, linkChoices = [] } = {}) => {
        const isGroup = kind === 'group';
        const isNode = kind === 'node';
        const children = isGroup ? item.nodes : kind === 'network' ? item.groups : [];
        const hasKids = children.length > 0;
        const isOpen = !closed.has(item.id);
        const shownName = item.id === primaryId && tenantEdit && tenantEdit.name ? tenantEdit.name : item.label;
        const badges = isNode
            ? (item.devices ? [plural(item.devices, 'device')] : [])
            : [plural(children.length, isGroup ? 'node' : 'group'), ...(isGroup && item.apps ? [plural(item.apps, 'application')] : [])];
        const menuItems = [
            ...(isGroup ? [{ label: 'Add Application', icon: <PlusIcon />, run: () => { setMenu(null); createApplication(item.id); } }] : []),
            ...(isNode ? [{ label: 'Add Device', icon: <PlusIcon />, run: () => { setMenu(null); addDevice(item.id); } }] : []),
            { label: 'Edit Name', icon: <PencilIcon />, run: () => startEdit(item.id) },
            ...(parentId ? [{ label: 'Unlink', icon: <CloseIcon />, run: () => unlink(item.id) }] : []),
            { label: 'Remove', icon: <TrashIcon />, danger: true, run: () => remove(item.id) },
        ];
        return (
            <li key={item.id} className={`${TONE[kind]} list-none m-0 p-0`}>
                <div className={ROW}>
                    {hasKids ? (
                        <button type="button" className={CHEVRON} onClick={() => toggle(item.id)} aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${shownName}`}><Chevron open={isOpen} /></button>
                    ) : <span className="shrink-0 w-6" aria-hidden="true" />}
                    <span className={ICON}>{KIND_ICON[kind]}</span>
                    {editing === item.id ? (
                        <input
                            className={NAME_INPUT}
                            autoFocus
                            maxLength={100}
                            defaultValue={item.label}
                            aria-label={`Name of this ${KIND_LABEL[kind]}`}
                            onFocus={(e) => e.target.select()}
                            onBlur={(e) => rename(item.id, e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                                if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
                            }}
                        />
                    ) : (
                        <span className="min-w-0 truncate font-semibold" title={shownName}>{shownName}</span>
                    )}
                    <span className="flex items-center gap-1.5 min-w-0 max-[480px]:hidden">{badges.map((b) => <span key={b} className={BADGE}>{b}</span>)}</span>

                    <span className="ml-auto flex items-center gap-1.5 shrink-0">
                        {linkChoices.length > 0 && (
                            <select className={SELECT} value="" aria-label={`Link ${shownName} to a ${isGroup ? 'Network' : 'Group'}`} onChange={(e) => link(e.target.value, item.id)}>
                                <option value="">{isGroup ? 'Link to network…' : 'Link to group…'}</option>
                                {linkChoices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                            </select>
                        )}
                        {kind === 'network' && <button type="button" className={ADD} onClick={() => add('group', item.id)} title="Add a Group under this Network"><PlusIcon />Group</button>}
                        {isGroup && <button type="button" className={ADD} onClick={() => add('node', item.id)} title="Add a Node under this Group"><PlusIcon />Node</button>}
                        {isGroup && <button type="button" className={ROUND} aria-label={`View the applications from ${item.label}`} title="View applications" onClick={() => setAppModal({ mode: 'list', groupId: item.id })}><EyeIcon /></button>}
                        {isNode && <button type="button" className={ROUND} aria-label={`View the devices of ${item.label}`} title="View devices" onClick={() => listDevices(item.id)}><EyeIcon /></button>}
                        <button
                            type="button"
                            className={GEAR}
                            aria-label={`Settings of ${item.label}`}
                            aria-haspopup="menu"
                            aria-expanded={menu && menu.id === item.id}
                            title="Settings"
                            onClick={(e) => setMenu(menu && menu.id === item.id ? null : { id: item.id, anchor: e.currentTarget, kind, name: shownName, items: menuItems })}
                        ><GearIcon /></button>
                    </span>
                </div>
                {hasKids && isOpen && (
                    <ul className={CHILDREN}>
                        {isGroup ? children.map((n) => rowOf('node', n, { parentId: item.id })) : children.map((g) => rowOf('group', g, { parentId: item.id }))}
                    </ul>
                )}
            </li>
        );
    };

    /* ---------- the page ---------- */
    const foldable = [...tree.networks, ...tree.networks.flatMap((n) => n.groups), ...tree.looseGroups].filter((x) => (x.groups || x.nodes).length).map((x) => x.id);
    const total = tree.counts.network + tree.counts.group + tree.counts.node;
    const hasNetwork = tree.counts.network > 0;
    const allGroups = [...tree.networks.flatMap((n) => n.groups.map((g) => ({ id: g.id, label: `${g.label} (${n.label})` }))), ...tree.looseGroups.map((g) => ({ id: g.id, label: g.label }))];
    const networkChoices = tree.networks.map((n) => ({ id: n.id, label: n.label }));
    const loose = tree.looseGroups.length + tree.looseNodes.length;

    const toolbar = (
        <>
            <span className="sr-only" role="status">{STATUS_TEXT[d.status]}</span>
            <button type="button" className={BTN_PRIMARY} onClick={d.saveNow} disabled={!d.canSave}>Save</button>
            <button type="button" className={BTN_PLAIN} onClick={clearAll} disabled={!total}>Clear</button>
        </>
    );

    if (d.status === 'loading') return <p className="flex-1 m-0 p-6 text-center text-[color:var(--c-text-2)]" role="status">Loading the tree…</p>;
    if (d.status === 'failed') {
        return (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
                <strong className="text-[16px] font-semibold text-[color:var(--c-text)]">The saved topology could not be loaded</strong>
                <span className="max-w-90 text-[13px] leading-normal text-[color:var(--c-text-2)]">Nothing is changed on the server. Check that the backend is running, then try again.</span>
                <button type="button" className={BTN_PRIMARY} onClick={d.load}>Try again</button>
            </div>
        );
    }

    const appGroup = appModal && nodeById(appModal.groupId);
    return (
        <div className="flex-1 min-h-0 flex flex-col">
            {slot && createPortal(toolbar, slot)}
            <div className="flex items-center flex-wrap gap-x-4 gap-y-2 py-2 px-3 border-b border-b-[color:var(--c-border)]">
                <button type="button" className={`${BTN_PRIMARY} ${TONE.network}`} onClick={() => add('network')} disabled={hasNetwork} title={hasNetwork ? 'This tenant already has a Network. One Tenant ID has one Network only.' : 'Add the Network of this tenant'}>Add network</button>
                <span className="text-[13px] text-[color:var(--c-text-2)]">
                    {plural(tree.counts.network, 'network')}, {plural(tree.counts.group, 'group')}, {plural(tree.counts.node, 'node')}
                </span>
                <div className="ml-auto flex items-center gap-2">
                    <button type="button" className={BTN_PLAIN} onClick={() => setClosed(new Set())} disabled={!closed.size}>Expand all</button>
                    <button type="button" className={BTN_PLAIN} onClick={() => setClosed(new Set(foldable))} disabled={!foldable.length || closed.size >= foldable.length}>Collapse all</button>
                </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto p-4 max-[480px]:p-2.5">
                {!total ? (
                    <div className="h-full flex flex-col items-center justify-center gap-1.5 text-center">
                        <strong className="text-[16px] font-semibold text-[color:var(--c-text)]">Start with a Network</strong>
                        <span className="max-w-80 text-[13px] leading-normal text-[color:var(--c-text-2)]">Use Add network, then add Groups and Nodes beneath it. The same boxes show in the Topology view.</span>
                    </div>
                ) : (
                    <>
                        <ul className="m-0 p-0" aria-label="Topology tree">
                            {tree.networks.map((n) => rowOf('network', n))}
                        </ul>
                        {loose > 0 && (
                            <div className="mt-5">
                                <div className="mb-1 text-[13px] font-bold text-[color:var(--c-text-2)]">Not linked yet</div>
                                <p className="mt-0 mb-2 text-[12px] text-[color:var(--c-muted)]">These boxes have no arrow above them. Pick where each one belongs.</p>
                                <ul className="m-0 p-0">
                                    {tree.looseGroups.map((g) => rowOf('group', g, { linkChoices: networkChoices }))}
                                    {tree.looseNodes.map((n) => rowOf('node', n, { linkChoices: allGroups }))}
                                </ul>
                            </div>
                        )}
                    </>
                )}
            </div>

            {menu && <RowMenu anchor={menu.anchor} kind={menu.kind} name={menu.name} tenantId={tenantId} items={menu.items} onClose={closeMenu} />}
            {appModal && appGroup && (
                <ApplicationModals
                    key={`${appModal.mode}-${appModal.groupId}`}
                    mode={appModal.mode}
                    groupName={appGroup.data.label}
                    applicationIds={applicationsOfGroup(appModal.groupId)}
                    onCreated={(app) => setGroupApplications(appModal.groupId, (ids) => (ids.includes(app.id.toLowerCase()) ? ids : [...ids, app.id.toLowerCase()]))}
                    onDeleted={(appId) => setGroupApplications(appModal.groupId, (ids) => ids.filter((x) => x !== String(appId).toLowerCase()))}
                    onClose={() => setAppModal(null)}
                    onOpenDeviceCreation={setDevicePopup}
                />
            )}
            {devicePopup && (
                <NodeCreationPage
                    preset={devicePopup}
                    onPopupClose={() => setDevicePopup(null)}
                    nodeDeviceIds={devicesOfNode(nodeById(devicePopup.nodeId))}
                    takenDeviceIds={nodes.flatMap(devicesOfNode)}
                    onAssign={(deviceId) => { if (devicePopup.nodeId) addToNode(devicePopup.nodeId, deviceId); }}
                />
            )}
        </div>
    );
}
