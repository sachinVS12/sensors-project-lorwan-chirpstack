import { useEffect, useState } from 'react';

// Network > Status: the devices, gateways and data rates of the tenant in use (GET /api/network/status).
const ORANGE = '#fa8c16', RED = '#f5222d', GREEN = '#52c41a';
const SF_COLORS = ['#1677ff', '#13c2c2', '#722ed1', '#eb2f96', '#faad14', '#2f54eb', '#a0d911', '#8c8c8c'];
const R = 75, LENGTH = 2 * Math.PI * R;

function DonutCard({ title, parts, onPick }) {
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    let before = 0;
    return (
        <section className="min-w-0 rounded-[10px] border border-[color:var(--c-border)]">
            <h4 className="m-0 px-5 py-4 text-[16px] border-b border-b-[color:var(--c-border)]">{title}</h4>
            {!total ? <p className="m-0 py-16 text-center text-[14px] text-[color:var(--c-muted)]">No data</p> : (
                <div className="p-5">
                    <ul className="m-0 mb-4 p-0 list-none flex flex-wrap justify-center gap-x-4 gap-y-1.5">
                        {parts.map((p) => (
                            <li key={p.label} className="flex items-center gap-1.5 text-[13px] text-[color:var(--c-text-2)]">
                                <button type="button" disabled={!onPick} onClick={() => onPick(p)} className="flex items-center gap-1.5 p-0 bg-transparent border-none font-[inherit] text-[13px] text-[color:var(--c-text-2)] cursor-pointer disabled:cursor-default">
                                    <svg width="28" height="10" aria-hidden="true"><rect width="28" height="10" fill={p.color} /></svg>
                                    {p.label}: {p.value}
                                </button>
                            </li>
                        ))}
                    </ul>
                    <svg viewBox="0 0 200 200" className="block w-full max-w-[260px] mx-auto" role="img" aria-label={`${title}: ${parts.map((p) => `${p.value} ${p.label}`).join(', ')}`}>
                        <g transform="rotate(-90 100 100)" fill="none" strokeWidth="40">
                            {parts.filter((p) => p.value > 0).map((p) => {
                                const size = (p.value / total) * LENGTH;
                                const offset = -before;
                                before += size;
                                return <circle key={p.label} onClick={onPick && (() => onPick(p))} className={onPick ? 'cursor-pointer' : undefined} cx="100" cy="100" r={R} stroke={p.color} strokeDasharray={`${size} ${LENGTH - size}`} strokeDashoffset={offset}><title>{`${p.label}: ${p.value}`}</title></circle>;
                            })}
                        </g>
                    </svg>
                </div>
            )}
        </section>
    );
}

const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'Never');
const BOX = 'min-w-0 rounded-[10px] border border-[color:var(--c-border)] p-4 mt-4 overflow-x-auto';
const CELL = 'py-2 px-3 text-left text-[13px] border-b border-b-[color:var(--c-border)]';

function Table({ heads, rows, empty }) {
    if (!rows.length) return <p className="m-0 py-4 text-center text-[14px] text-[color:var(--c-muted)]">{empty}</p>;
    return (
        <table className="w-full border-collapse">
            <thead><tr>{heads.map((h) => <th key={h} className={CELL}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i} className={CELL}>{c}</td>)}</tr>)}</tbody>
        </table>
    );
}

function HourBars({ points }) {
    const max = Math.max(1, ...points.map((p) => p.count));
    if (!points.some((p) => p.count)) return <p className="m-0 py-4 text-center text-[14px] text-[color:var(--c-muted)]">No uplinks in the last 24 hours</p>;
    return (
        <svg viewBox="0 0 600 180" className="block w-full" role="img" aria-label="Uplinks per hour, last 24 hours">
            <text x="0" y="12" fontSize="11" fill="var(--c-muted)">max {max}</text>
            {points.map((p, i) => {
                const h = (p.count / max) * 135;
                const hour = new Date(p.hour).getHours();
                return (
                    <g key={p.hour}>
                        <rect x={i * 25 + 3} y={155 - h} width="19" height={h} rx="2" fill="#1677ff"><title>{`${when(p.hour)}: ${p.count}`}</title></rect>
                        {i % 3 === 0 && <text x={i * 25 + 12} y="172" textAnchor="middle" fontSize="11" fill="var(--c-muted)">{hour}:00</text>}
                    </g>
                );
            })}
        </svg>
    );
}

export default function TenantStatusTab() {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [round, setRound] = useState(0);   // Refresh
    const [updated, setUpdated] = useState(null);
    const [picked, setPicked] = useState(null);   // { list: 'deviceList' | 'gatewayList', status, label }

    useEffect(() => {
        const timer = setInterval(() => setRound((n) => n + 1), 30000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        let alive = true;
        setLoading(true);
        (async () => {
            try {
                const res = await fetch('/api/network/status', { cache: 'no-store' });
                const body = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(body.error || 'The status could not be loaded.');
                if (alive) { setData(body); setError(''); setUpdated(new Date()); }
            } catch (err) {
                if (alive) setError(err.message);
            }
            if (alive) setLoading(false);
        })();
        return () => { alive = false; };
    }, [round]);

    const d = data?.devices, g = data?.gateways;
    const offline = (data?.gatewayList || []).filter((x) => x.status === 'offline');
    const pick = (list, statuses) => (p) => setPicked({ list, status: statuses[p.label], label: `${p.label} ${list === 'deviceList' ? 'devices' : 'gateways'}` });
    const shown = picked ? (data?.[picked.list] || []).filter((x) => x.status === picked.status) : [];
    return (
        <div className="p-5 max-[480px]:p-3">
            <div className="flex justify-between items-center gap-3 mb-4">
                <h3 className="m-0 text-[color:var(--c-text-2)]">Tenant Status</h3>
                {updated && <span className="ml-auto text-[12px] text-[color:var(--c-muted)]">Last updated {updated.toLocaleTimeString()}</span>}
                <button type="button" disabled={loading} onClick={() => setRound((n) => n + 1)} className="h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] cursor-pointer disabled:cursor-default">{loading ? 'Loading...' : 'Refresh'}</button>
            </div>
            {error && <p role="alert" className="mt-0 text-[14px] text-[color:var(--c-danger)]">{error}</p>}
            {data && !data.enabled && <p className="m-0 text-[14px] text-[color:var(--c-muted)]">ChirpStack sync is off.</p>}
            {offline.length > 0 && <p role="alert" className="mt-0 py-3 px-4 rounded-[8px] border border-[color:var(--c-danger)] text-[14px] text-[color:var(--c-danger)]">{offline.length} gateway{offline.length === 1 ? ' is' : 's are'} offline: {offline.map((x) => x.name || x.id).join(', ')}</p>}
            {d && g && (
                <div className="grid [grid-template-columns:repeat(auto-fit,_minmax(min(260px,_100%),_1fr))] gap-4 items-start">
                    <DonutCard title="Active devices" onPick={pick('deviceList', { 'Never seen': 'neverSeen', Inactive: 'inactive', Active: 'active' })} parts={[{ label: 'Never seen', value: d.neverSeen, color: ORANGE }, { label: 'Inactive', value: d.inactive, color: RED }, { label: 'Active', value: d.active, color: GREEN }]} />
                    <DonutCard title="Active gateways" onPick={pick('gatewayList', { 'Never seen': 'neverSeen', Offline: 'offline', Online: 'online' })} parts={[{ label: 'Never seen', value: g.neverSeen, color: ORANGE }, { label: 'Offline', value: g.offline, color: RED }, { label: 'Online', value: g.online, color: GREEN }]} />
                    <DonutCard title="Device data-rate usage" parts={data.dataRates.map((r, i) => ({ label: `SF${r.sf}`, value: r.count, color: SF_COLORS[i % SF_COLORS.length] }))} />
                </div>
            )}
            {picked && (
                <div className={BOX}>
                    <div className="flex justify-between gap-3 mb-2">
                        <h4 className="m-0 text-[16px]">{picked.label}</h4>
                        <button type="button" onClick={() => setPicked(null)} className="bg-transparent border-none cursor-pointer font-[inherit] text-[13px] text-[color:var(--c-accent2)]">Close</button>
                    </div>
                    <Table heads={['Name', 'ID', 'Last seen']} empty="None" rows={shown.map((x) => ({ key: x.id, cells: [x.name || '-', x.id, when(x.lastSeenAt)] }))} />
                </div>
            )}
            {data?.uplinksPerHour && (
                <>
                    <div className={BOX}>
                        <h4 className="mt-0 mb-3 text-[16px]">Uplinks per hour (last 24 hours)</h4>
                        <HourBars points={data.uplinksPerHour} />
                    </div>
                    <div className={BOX}>
                        <h4 className="mt-0 mb-2 text-[16px]">Signal quality (24 hour average, weakest first)</h4>
                        <Table heads={['Device', 'RSSI (dBm)', 'SNR (dB)', 'Uplinks']} empty="No uplinks in the last 24 hours" rows={data.signal.map((x) => ({ key: x.id, cells: [x.name, x.rssi, x.snr ?? '-', x.uplinks] }))} />
                    </div>
                </>
            )}
        </div>
    );
}
