import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList } from '../utils/ids';
import Modal from '../components/common/Modal';
import { pageClass } from '../utils/layout';
import { CATEGORIES, METERS, MeterPreview, meterByKey } from '../components/meters/MeterWidgets';
import { fmt, toNum } from '../components/meters/meterMath';

// Meters page (admin) - the meter library (digital / LED widgets and analogue gauges). Click a meter to open its assignment window:
// pick a company, then give the meter to a device parameter (ASSIGN), swap the meter it already has (REPLACE) or take it away (REMOVE).
// API: /api/meter-assignments (the assignments), /api/companies, /api/gateways, /api/nodes, /api/users. Live values come from App (deviceRows).
const TABS = [
    { key: 'all', label: 'All meters' },
    { key: 'digital', label: CATEGORIES.digital.tab },
    { key: 'analogue', label: CATEGORIES.analogue.tab },
];
const SAMPLE_VALUE = 45;
const BADGE = { digital: 'text-[#9400d3] dark:text-[color:color-mix(in_srgb,#9400d3_45%,white)] bg-[#fbf0ff] dark:bg-[color-mix(in_srgb,#af29e0_18%,var(--c-surface))] border-[#ead0fa] dark:border-[color:color-mix(in_srgb,#9a29e0_45%,var(--c-surface))]', analogue: 'text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] bg-[#ecfdf5] dark:bg-[color-mix(in_srgb,#29e08a_18%,var(--c-surface))] border-[#bbf7d0] dark:border-[color:color-mix(in_srgb,#29e069_45%,var(--c-surface))]' };
const FIELD = 'w-full py-2 px-3 text-[14px] font-[inherit] rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] focus:outline-none focus:[box-shadow:0_0_0_3px_rgba(52,152,219,0.3)]';
const LABEL = 'text-[11px] font-extrabold tracking-[1.2px] uppercase text-[color:var(--c-muted)]';
const TH = 'py-3 px-3 text-left text-[11px] font-extrabold tracking-[1.2px] uppercase text-[color:var(--c-muted)] border-b border-b-[color:var(--c-border)] bg-[color:var(--c-surface-2)]';
const TD = 'py-3 px-3 text-[13px] align-middle border-b border-b-[color:var(--c-border)] text-[color:var(--c-text)]';
const CHIP = 'inline-block py-[2px] px-2 rounded-[4px] text-[12px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] text-[color:var(--c-text-2)]';
const STATUS = {
    assigned: 'text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] bg-[#ecfdf5] dark:bg-[color-mix(in_srgb,#29e08a_18%,var(--c-surface))] border-[#86efac] dark:border-[color:color-mix(in_srgb,#29e06b_45%,var(--c-surface))]',
    other: 'text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] bg-[#eff6ff] dark:bg-[color-mix(in_srgb,#2979e0_18%,var(--c-surface))] border-[#93c5fd]',
    free: 'text-[color:var(--c-muted)] bg-[color:var(--c-surface-2)] border-[color:var(--c-border)]',
};
const ACTION = {
    assigned: 'text-[#b91c1c] dark:text-[color:color-mix(in_srgb,#b91c1c_45%,white)] bg-[#fef2f2] dark:bg-[color-mix(in_srgb,#e02929_18%,var(--c-surface))] border-[#fecaca] dark:border-[color:color-mix(in_srgb,#e02929_45%,var(--c-surface))] hover:bg-[#fee2e2] dark:hover:bg-[color-mix(in_srgb,#e02929_18%,var(--c-surface))]',
    other: 'text-[#b45309] dark:text-[color:color-mix(in_srgb,#b45309_45%,white)] bg-[#fffbeb] dark:bg-[color-mix(in_srgb,#e0bc29_18%,var(--c-surface))] border-[#fde68a] dark:border-[color:color-mix(in_srgb,#e0bc29_45%,var(--c-surface))] hover:bg-[#fef3c7] dark:hover:bg-[color-mix(in_srgb,#e0bc29_18%,var(--c-surface))]',
    free: 'text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-[color:var(--c-accent)] hover:bg-[color:var(--c-accent-hover)]',
};

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const SlidersIcon = () => (<svg {...iconProps}><path d="M4 6h10" /><path d="M18 6h2" /><circle cx="16" cy="6" r="2" /><path d="M4 12h2" /><path d="M10 12h10" /><circle cx="8" cy="12" r="2" /><path d="M4 18h10" /><path d="M18 18h2" /><circle cx="16" cy="18" r="2" /></svg>);
const SearchIcon = () => (<svg {...iconProps}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);

// the dark box every meter is shown in
const Stage = ({ children, className = '' }) => (
    <div className={`bg-[#111827] rounded-[10px] p-3 ${className}`}>{children}</div>
);

export default function DigitalMetersPage({ isCollapsed, deviceRows = {} }) {
    const [tab, setTab] = useState('all');
    const [openKey, setOpenKey] = useState(null);          // the meter whose assignment window is open
    const [companies, setCompanies] = useState([]);
    const [gateways, setGateways] = useState([]);
    const [nodes, setNodes] = useState([]);
    const [users, setUsers] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [loading, setLoading] = useState(true);
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const load = async (url, set, what) => {
        try {
            const r = await fetch(url, { cache: 'no-store' });
            const body = await r.json().catch(() => []);
            if (!alive.current) return;
            if (r.ok) set(asList(body)); else toast.error((body && body.error) || `Failed to load ${what}`);
        } catch (e) {
            console.error(`Error loading ${what}:`, e);
            if (alive.current) toast.error('Failed to connect to server');
        }
    };
    useEffect(() => {
        Promise.all([
            load('/api/companies', setCompanies, 'companies'),
            load('/api/gateways', setGateways, 'gateways'),
            load('/api/nodes', setNodes, 'devices'),
            load('/api/users', setUsers, 'users'),
            load('/api/meter-assignments', setAssignments, 'meter assignments'),
        ]).finally(() => { if (alive.current) setLoading(false); });
    }, []);

    const list = METERS.filter((m) => tab === 'all' || m.category === tab);
    const countOf = (cat) => METERS.filter((m) => cat === 'all' || m.category === cat).length;
    const usedBy = useMemo(() => {
        const out = {};
        assignments.forEach((a) => { out[a.meterKey] = (out[a.meterKey] || 0) + 1; });
        return out;
    }, [assignments]);
    const open = openKey ? meterByKey(openKey) : null;

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-4">Digital Meters</h2>
            <div className="bg-[color:var(--c-surface)] rounded-[12px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.08)] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 border-b border-b-[color:var(--c-border)]">
                    <div className="inline-flex flex-wrap gap-1 p-1 rounded-[10px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)]" role="tablist">
                        {TABS.map((t) => (
                            <button
                                key={t.key}
                                type="button"
                                role="tab"
                                aria-selected={tab === t.key}
                                onClick={() => setTab(t.key)}
                                className={`py-2.5 px-4 rounded-[8px] border-none cursor-pointer font-[inherit] text-[13px] font-extrabold tracking-[0.8px] uppercase [transition:background-color_0.15s,_color_0.15s] ${tab === t.key ? 'bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)]' : 'bg-transparent text-[color:var(--c-text-2)] hover:bg-[color:var(--c-border)]'}`}
                            >
                                {t.label} ({countOf(t.key)})
                            </button>
                        ))}
                    </div>
                    <div className="text-[14px] text-[color:var(--c-text-2)]">Showing <b className="text-[color:var(--c-text)]">{list.length}</b> meters. Click card to assign.</div>
                </div>

                <div className="p-4 max-[480px]:p-3 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(250px,1fr))]">
                    {list.map((m) => (
                        <div
                            key={m.key}
                            role="button"
                            tabIndex={0}
                            onClick={() => setOpenKey(m.key)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenKey(m.key); } }}
                            className="min-w-0 h-[300px] flex flex-col p-3.5 rounded-[12px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] cursor-pointer [transition:box-shadow_0.15s,_transform_0.15s] hover:[box-shadow:0_8px_24px_rgba(15,23,42,0.12)] hover:-translate-y-0.5 focus-visible:[outline:3px_solid_rgba(52,152,219,0.45)]"
                        >
                            <div className="flex items-start justify-between gap-3 pb-2.5 h-[58px] border-b border-b-[color:var(--c-border)]">
                                <div className="min-w-0">
                                    <div className="text-[14px] font-extrabold text-[color:var(--c-text)] truncate" title={m.name}>{m.name}</div>
                                    <div className="mt-0.5 text-[11px] text-[color:var(--c-muted)] truncate" title={m.key}>key: {m.key}</div>
                                </div>
                                <span className={`shrink-0 py-0.5 px-2 rounded-[6px] border text-[10px] font-extrabold tracking-[1px] ${BADGE[m.category]}`}>{CATEGORIES[m.category].label}</span>
                            </div>
                            <Stage className="mt-3 h-[160px] !p-2">
                                <MeterPreview meter={m} value={SAMPLE_VALUE} />
                            </Stage>
                            <div className="mt-auto pt-2.5 flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[12px] font-semibold text-[color:var(--c-text-2)]">{CATEGORIES[m.category].footer}</div>
                                    {usedBy[m.key] > 0 && <div className="text-[11px] text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] font-bold">{usedBy[m.key]} assigned</div>}
                                </div>
                                <span className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-[6px] bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[11px] font-extrabold tracking-[0.8px] uppercase"><SlidersIcon />Assign</span>
                            </div>
                        </div>
                    ))}
                </div>
                {loading && <div className="pb-5 text-center text-[13px] text-[color:var(--c-muted)]">Loading...</div>}
            </div>

            {open && (
                <AssignModal
                    meter={open}
                    onClose={() => setOpenKey(null)}
                    companies={companies}
                    gateways={gateways}
                    nodes={nodes}
                    users={users}
                    assignments={assignments}
                    setAssignments={setAssignments}
                    deviceRows={deviceRows}
                />
            )}
        </div>
    );
}

function AssignModal({ meter, onClose, companies, gateways, nodes, users, assignments, setAssignments, deviceRows }) {
    const def = meter.defaults;
    const cat = CATEGORIES[meter.category];
    const [companyId, setCompanyId] = useState(companies[0]?._id || '');
    const [gatewayId, setGatewayId] = useState('all');
    const [search, setSearch] = useState('');
    const [cfg, setCfg] = useState({ unit: def.unit, min: String(def.min), max: String(def.max) });   // the scale the meter is drawn with
    const [busy, setBusy] = useState('');                                                              // node id being saved
    // the company list may arrive after the window opened (or the chosen company was deleted): fall back to the first one
    useEffect(() => {
        if (!companies.some((c) => c._id === companyId)) setCompanyId(companies[0]?._id || '');
    }, [companies, companyId]);
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; }, []);

    const min = toNum(cfg.min);
    const max = toNum(cfg.max);
    const scaleOk = min !== null && max !== null && max > min;
    const sample = scaleOk ? Math.min(max, Math.max(min, SAMPLE_VALUE)) : SAMPLE_VALUE;
    const gatewayName = useMemo(() => Object.fromEntries(gateways.map((g) => [g._id, g.gatewayName])), [gateways]);
    const companyUsers = useMemo(() => users.filter((u) => u.companyId === companyId), [users, companyId]);
    // the meter of every device in the chosen company: nodeId -> assignment
    const byNode = useMemo(() => {
        const out = {};
        assignments.filter((a) => a.companyId === companyId).forEach((a) => { out[a.nodeId] = a; });
        return out;
    }, [assignments, companyId]);

    const rows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return nodes
            .map((n, i) => ({ node: n, tag: `P${i + 1}` }))
            .filter(({ node, tag }) => (gatewayId === 'all' || node.gatewayId === gatewayId)
                && (!q || [node.deviceName, node.devEui, node.mqttTopic, tag, gatewayName[node.gatewayId]].some((s) => String(s || '').toLowerCase().includes(q))));
    }, [nodes, gatewayId, search, gatewayName]);

    const act = async (node, status) => {
        if (busy || !companyId) return;
        const current = byNode[node._id];
        if (status !== 'assigned' && !scaleOk) { toast.warning('Max must be greater than min'); return; }
        if (status === 'other') {
            const ok = await confirmDialog({
                title: 'Replace meter?',
                message: `"${node.deviceName}" already shows ${meterByKey(current.meterKey)?.name || current.meterKey}. It will show ${meter.name} instead.`,
                confirmText: 'Replace',
                variant: 'primary',
            });
            if (!ok) return;
        }
        setBusy(node._id);
        try {
            if (status === 'assigned') {
                const r = await fetch(`/api/meter-assignments/${current._id}`, { method: 'DELETE' });
                const body = await r.json().catch(() => ({}));
                if (!r.ok) { toast.error(body.error || 'Failed to remove meter'); return; }
                setAssignments((list) => list.filter((a) => a._id !== current._id));
                toast.success('Meter removed');
            } else {
                const r = await fetch('/api/meter-assignments', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ companyId, nodeId: node._id, meterKey: meter.key, unit: cfg.unit.trim(), minValue: min, maxValue: max }),
                });
                const body = await r.json().catch(() => ({}));
                if (!r.ok) { toast.error(body.error || 'Failed to assign meter'); return; }
                setAssignments((list) => [...list.filter((a) => !(a.companyId === body.companyId && a.nodeId === body.nodeId)), body]);
                toast.success(status === 'other' ? 'Meter replaced' : 'Meter assigned');
            }
        } catch (e) {
            console.error('Meter assignment error:', e);
            toast.error('Failed to connect to server');
        } finally {
            if (alive.current) setBusy('');
        }
    };

    return (
        <Modal title={meter.name} subtitle={`Key: ${meter.key}`} onClose={onClose} maxWidth="1120px">
            <div className="flex justify-end mb-4 -mt-1">
                <span className="py-1.5 px-4 rounded-[4px] bg-[#e8f1ff] dark:bg-[color-mix(in_srgb,#2971e0_18%,var(--c-surface))] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] text-[13px] font-extrabold tracking-[1px] uppercase">{cat.label} meter assignment</span>
            </div>
            <div className="grid gap-6 grid-cols-[minmax(0,380px)_minmax(0,1fr)] max-[960px]:grid-cols-1">
                <div className="min-w-0">
                    <Stage className="h-[230px]">
                        <MeterPreview meter={meter} value={sample} min={min ?? def.min} max={max ?? def.max} unit={cfg.unit} />
                    </Stage>
                    <div className="mt-3 p-4 rounded-[10px] bg-[#111827] text-white">
                        <div className="flex items-center justify-between gap-3 text-[14px]">
                            <span className="font-semibold">{meter.name}</span>
                            <span className="font-extrabold text-[#22c55e]">{fmt(sample, 0)} {cfg.unit}</span>
                        </div>
                        <div className="mt-2 h-2 rounded-full bg-[#1f2a3d] overflow-hidden">
                            <div className="h-full bg-[#22c55e] rounded-full" style={{ width: `${scaleOk ? ((sample - min) / (max - min)) * 100 : 0}%` }} />
                        </div>
                        <div className="mt-1 flex justify-between text-[11px] text-[#9ca3af]"><span>{cfg.min}</span><span>{scaleOk ? fmt((min + max) / 2, 0) : ''}</span><span>{cfg.max}</span></div>
                    </div>
                    <div className="mt-3 p-4 rounded-[10px] border border-[color:var(--c-border)] bg-[color:var(--c-surface)]">
                        <div className="text-[16px] font-extrabold text-[color:var(--c-text)]">{meter.name}</div>
                        <p className="mt-1.5 mb-3 text-[14px] text-[color:var(--c-text-2)]">{cat.description}</p>
                        <div className="text-[11px] font-extrabold tracking-[1.2px] uppercase text-[color:var(--c-muted)]">Category</div>
                        <div className="mb-3 text-[13px] font-bold text-[color:var(--c-text)] uppercase">{cat.footer}</div>
                        <div className="grid grid-cols-3 gap-2">
                            <label className="min-w-0"><span className={LABEL}>Min</span><input className={`${FIELD} mt-1`} type="number" value={cfg.min} onChange={(e) => setCfg((c) => ({ ...c, min: e.target.value }))} aria-label="Scale minimum" /></label>
                            <label className="min-w-0"><span className={LABEL}>Max</span><input className={`${FIELD} mt-1`} type="number" value={cfg.max} onChange={(e) => setCfg((c) => ({ ...c, max: e.target.value }))} aria-label="Scale maximum" /></label>
                            <label className="min-w-0"><span className={LABEL}>Unit</span><input className={`${FIELD} mt-1`} type="text" maxLength={20} value={cfg.unit} onChange={(e) => setCfg((c) => ({ ...c, unit: e.target.value }))} aria-label="Unit" /></label>
                        </div>
                        {!scaleOk && <div className="mt-2 text-[12px] text-[color:var(--c-danger)]">Max must be greater than min.</div>}
                    </div>
                </div>

                <div className="min-w-0">
                    <div className="grid grid-cols-2 gap-4 p-4 rounded-[10px] border border-[color:var(--c-border)] bg-[color:var(--c-surface-2)] max-[640px]:grid-cols-1">
                        <label className="min-w-0 flex flex-col gap-1.5">
                            <span className={LABEL}>Select company</span>
                            <select className={FIELD} value={companyId} onChange={(e) => setCompanyId(e.target.value)} aria-label="Select company">
                                {companies.length === 0 && <option value="">No companies yet</option>}
                                {companies.map((c) => <option key={c._id} value={c._id}>{c.companyName}</option>)}
                            </select>
                        </label>
                        <label className="min-w-0 flex flex-col gap-1.5">
                            <span className={LABEL}>Filter gateway</span>
                            <select className={FIELD} value={gatewayId} onChange={(e) => setGatewayId(e.target.value)} aria-label="Filter gateway">
                                <option value="all">All Gateways ({gateways.length})</option>
                                {gateways.map((g) => <option key={g._id} value={g._id}>{g.gatewayName}</option>)}
                            </select>
                        </label>
                    </div>

                    <div className="relative mt-4">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--c-muted)] pointer-events-none"><SearchIcon /></span>
                        <input className={`${FIELD} pl-10 py-3`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search parameter by name, device, tag, or topic..." aria-label="Search parameters" />
                    </div>

                    {companies.length === 0 ? (
                        <div className="mt-4 p-6 text-center rounded-[10px] border border-dashed border-[color:var(--c-border-strong)] text-[color:var(--c-text-2)]">Create a company on the Companies page first, then assign meters to its devices.</div>
                    ) : (
                        <div className="mt-4 rounded-[10px] border border-[color:var(--c-border)] overflow-x-auto">
                            <table className="w-full min-w-[640px] border-collapse">
                                <thead>
                                    <tr>
                                        <th className={TH}>Parameter / Device</th>
                                        <th className={TH}>Gateway</th>
                                        <th className={TH}>Assigned users</th>
                                        <th className={TH}>Live value</th>
                                        <th className={TH}>Status</th>
                                        <th className={`${TH} text-right`}>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.length === 0 && (
                                        <tr><td colSpan={6} className={`${TD} text-center text-[color:var(--c-muted)]`}>{nodes.length === 0 ? 'No devices yet. Create one on the Device Creation page.' : 'No parameter matches.'}</td></tr>
                                    )}
                                    {rows.map(({ node, tag }) => {
                                        const a = byNode[node._id];
                                        const status = !a ? 'free' : a.meterKey === meter.key ? 'assigned' : 'other';
                                        const live = deviceRows[String(node.devEui || '').toLowerCase()]?.realtime;
                                        const unit = (a && a.unit) || cfg.unit;
                                        return (
                                            <tr key={node._id}>
                                                <td className={TD}>
                                                    <div className="font-extrabold">{node.deviceName}</div>
                                                    <div className="text-[12px] text-[color:var(--c-muted)]">EUI: {node.devEui} | Tag: {tag}</div>
                                                </td>
                                                <td className={TD}>{gatewayName[node.gatewayId] || '—'}</td>
                                                <td className={TD}>
                                                    {companyUsers.length === 0 ? '—' : (
                                                        <div className="flex flex-wrap gap-1">
                                                            {companyUsers.slice(0, 2).map((u) => <span key={u._id} className={CHIP} title={u.email}>{u.fullName}</span>)}
                                                            {companyUsers.length > 2 && <span className={CHIP}>+{companyUsers.length - 2}</span>}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className={`${TD} font-extrabold whitespace-nowrap`}>{toNum(live) === null ? 'N/A' : `${fmt(live, 2)} ${unit}`}</td>
                                                <td className={TD}>
                                                    <span className={`inline-block py-1 px-2.5 rounded-[4px] border text-[12px] font-extrabold tracking-[0.8px] uppercase whitespace-nowrap ${STATUS[status]}`} title={status === 'other' ? meterByKey(a.meterKey)?.name : undefined}>
                                                        {status === 'assigned' ? 'Assigned' : status === 'other' ? 'Other view' : 'Available'}
                                                    </span>
                                                </td>
                                                <td className={`${TD} text-right`}>
                                                    <button
                                                        type="button"
                                                        disabled={!!busy}
                                                        onClick={() => act(node, status)}
                                                        className={`py-2 px-4 rounded-[4px] border text-[12px] font-extrabold tracking-[0.8px] uppercase cursor-pointer font-[inherit] disabled:opacity-60 disabled:cursor-not-allowed ${ACTION[status]}`}
                                                    >
                                                        {busy === node._id ? '...' : status === 'assigned' ? 'Remove' : status === 'other' ? 'Replace' : 'Assign'}
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    );
}
