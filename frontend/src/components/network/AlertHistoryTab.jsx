import { useEffect, useState } from 'react';
import { toast } from '../../utils/toast';

// Network > Alert history: outages and warnings (GET /api/network/alerts), with Acknowledge.
const CELL = 'py-2 px-3 text-left text-[13px] border-b border-b-[color:var(--c-border)]';
const BTN = 'py-1 px-2.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[4px] cursor-pointer text-[12px]';
const when = (iso) => (iso ? new Date(iso).toLocaleString() : '-');

export default function AlertHistoryTab() {
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');
    const [round, setRound] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setRound((n) => n + 1), 30000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch('/api/network/alerts', { cache: 'no-store' });
                const body = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(body.error || 'The alert history could not be loaded.');
                if (alive) { setRows(body); setError(''); }
            } catch (err) {
                if (alive) setError(err.message);
            }
        })();
        return () => { alive = false; };
    }, [round]);

    const acknowledge = async (id) => {
        const res = await fetch(`/api/network/alerts/${id}/ack`, { method: 'POST' }).catch(() => null);
        if (!res?.ok) toast.error('Could not acknowledge the alert.');
        setRound((n) => n + 1);
    };

    return (
        <div className="p-5 max-[480px]:p-3 overflow-x-auto">
            <h3 className="mt-0 mb-4 text-[color:var(--c-text-2)]">Alert history</h3>
            {error && <p role="alert" className="text-[14px] text-[color:var(--c-danger)]">{error}</p>}
            {!rows ? (!error && <p className="text-[14px] text-[color:var(--c-muted)]">Loading...</p>) : !rows.length ? <p className="text-[14px] text-[color:var(--c-muted)]">No alerts yet.</p> : (
                <table className="w-full border-collapse min-w-[640px]">
                    <thead><tr>{['Alert', 'Started', 'Ended', 'Acknowledged by'].map((h) => <th key={h} className={CELL}>{h}</th>)}</tr></thead>
                    <tbody>
                        {rows.map((r) => (
                            <tr key={r.id}>
                                <td className={CELL}>{r.message}</td>
                                <td className={CELL}>{when(r.startedAt)}</td>
                                <td className={CELL}>{r.kind === 'threshold' ? '-' : r.endedAt ? when(r.endedAt) : 'Ongoing'}</td>
                                <td className={CELL}>{r.ackBy ? `${r.ackBy}, ${when(r.ackAt)}` : <button type="button" className={BTN} onClick={() => acknowledge(r.id)}>Acknowledge</button>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}
