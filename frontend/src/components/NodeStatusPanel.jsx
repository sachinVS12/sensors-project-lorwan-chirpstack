import { useEffect, useState } from 'react';
import { startPolling } from '../utils/polling';
import { euiParam } from '../utils/ids';
import { STATUS_GROUPS, buildView, timeAgo } from '../utils/nodeStatus';

const AXES = [
    { key: 'x', color: '#d1495b' },
    { key: 'y', color: '#2e8b57' },
    { key: 'z', color: '#3b6fd4' },
];

// Latest status (port 14) and RMS (port 10) of one node, so a setting sent from the Queue tab can be compared with what
// the node reports one cycle later. A value that changed since the previous status is marked "was ...".
export default function NodeStatusPanel({ devEui }) {
    const [view, setView] = useState(null);
    const [error, setError] = useState('');
    const [, setNow] = useState(0);

    useEffect(() => {
        setView(null);
        setError('');
        if (!devEui) return undefined;
        let cancelled = false;
        const load = async () => {
            try {
                const res = await fetch(`/api/node-status?devEui=${euiParam(devEui)}`);
                const body = await res.json();
                if (cancelled) return;
                if (!res.ok) throw new Error(body.error || 'Failed to load the node status');
                setView(buildView(body));
                setError('');
            } catch (err) {
                if (!cancelled) setError(err.message);
            }
        };
        load();
        const stop = startPolling(load, 10000);
        return () => { cancelled = true; stop(); };
    }, [devEui]);

    useEffect(() => {
        const id = setInterval(() => setNow(n => n + 1), 15000);   // keeps "x min ago" current
        return () => clearInterval(id);
    }, []);

    if (!devEui) return <p className="text-[color:var(--c-muted)] m-0">Select a device to see its status.</p>;
    if (!view) return <p className="text-[color:var(--c-muted)] m-0">{error || 'Loading...'}</p>;

    const changed = Object.keys(view.changes).length;
    const status = view.status;

    return (
        <div className="tabular-nums">
            {error && <p className="text-[13px] text-[color:var(--c-danger)] mt-0 mb-3">{error} (showing the last values received)</p>}

            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
                <h3 className="m-0">Status</h3>
                <span className="text-[13px] text-[color:var(--c-muted)]">
                    {status ? `received ${timeAgo(view.statusAt)}` : 'no status received yet'}
                </span>
            </div>

            {status && !status.saved_in_flash && (
                <p className="text-[13px] mt-0 mb-3 py-2 px-3 border-l-[3px] border-l-[color:var(--c-warning)] bg-[color:color-mix(in_srgb,var(--c-warning)_12%,var(--c-surface))]">
                    These settings are not saved on the node. After a reset it loads the saved ones, except the sleep time. Send port 7 with 01 to save them.
                </p>
            )}
            {changed > 0 && (
                <p className="text-[13px] text-[color:var(--c-text-2)] mt-0 mb-3">
                    {changed} {changed === 1 ? 'value' : 'values'} changed since the previous status (marked below).
                </p>
            )}

            {status ? (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-x-6 gap-y-4">
                    {STATUS_GROUPS.map(g => (
                        <div key={g.title} className="min-w-0">
                            <div className="font-bold text-[14px] pb-1 mb-1 border-b border-b-[color:var(--c-border)]">{g.title}</div>
                            {g.fields.map(f => {
                                const ch = view.changes[f.key];
                                return (
                                    <div
                                        key={f.key}
                                        className={`flex justify-between gap-3 py-1 px-1.5 rounded-[4px] text-[14px] ${ch ? 'bg-[color:color-mix(in_srgb,var(--c-accent)_14%,var(--c-surface))] [box-shadow:inset_3px_0_0_var(--c-accent)]' : ''}`}
                                    >
                                        <span className="text-[color:var(--c-text-2)]">
                                            {f.label}
                                            {f.port != null && <span className="text-[11px] text-[color:var(--c-muted)]"> port {f.port}</span>}
                                        </span>
                                        <span className="font-bold text-right">
                                            {f.fmt(status[f.key])}
                                            {ch && <span className="block font-normal text-[11px] text-[color:var(--c-muted)]">was {f.fmt(ch.from)}</span>}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
            ) : (
                <p className="text-[color:var(--c-muted)] m-0">
                    Send port 6 with 01 from the Queue tab. The status arrives one cycle later.
                </p>
            )}

            <h3 className="mt-6 mb-2 mx-0">RMS (mg)</h3>
            {view.rms.length === 0 ? (
                <p className="text-[color:var(--c-muted)] m-0">No RMS uplink received yet (port 10, sent every cycle).</p>
            ) : (
                <div>
                    <p className="text-[13px] text-[color:var(--c-muted)] mt-0 mb-2">
                        Last {view.rms.length} {view.rms.length === 1 ? 'cycle' : 'cycles'}, newest {timeAgo(new Date(view.rms[view.rms.length - 1].timestamp).getTime())}
                    </p>
                    {AXES.map(a => {
                        const last = view.rms[view.rms.length - 1][a.key];
                        return (
                            <div key={a.key} className="grid grid-cols-[1.4em_3.6em_minmax(60px,1fr)_96px] max-[480px]:grid-cols-[1.4em_3.6em_1fr] items-center gap-2 py-0.5">
                                <span className="font-bold" style={{ color: a.color }}>{a.key.toUpperCase()}</span>
                                <span className="font-bold text-right">{last}</span>
                                <div className="h-2 rounded-[4px] bg-[color:var(--c-border)] overflow-hidden" aria-hidden="true">
                                    <div className="h-full rounded-[4px]" style={{ width: `${(last / view.rmsMax) * 100}%`, background: a.color }} />
                                </div>
                                <Spark values={view.rms.map(r => r[a.key])} max={view.rmsMax} color={a.color} />
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

function Spark({ values, max, color }) {
    const w = 96, h = 24;
    const pts = values.length < 2 ? '' : values
        .map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`)
        .join(' ');
    return (
        <svg className="max-[480px]:hidden" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
            {pts && <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />}
        </svg>
    );
}
