import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { pageClass, CARD } from '../utils/layout';
import ToggleSwitch from '../components/common/ToggleSwitch';

// Threshold page: parameters grouped by device, each with a range bar that shows the reading against its limits.
const FIELD = 'h-8 px-2.5 box-border font-[inherit] text-[13px] rounded-[999px] border border-[color:var(--c-border)] bg-[color:var(--c-surface)] text-[color:var(--c-text)]';
const INPUT = 'w-full h-8 px-2 box-border font-[inherit] text-[13px] font-semibold rounded-[8px] border-0 bg-[color:var(--c-surface-2)] text-[color:var(--c-text)]';

// one column template for the headings and the rows, so they always line up
const GRID = 'grid grid-cols-[8rem_6rem_minmax(8rem,1fr)_6rem_6rem_3rem_5rem] items-center gap-x-4 px-3 border-l-4';
const HEADINGS = ['Parameter', 'Live reading', 'Range', 'Warning limit', 'Critical limit', 'Email', 'Action'];

const STATUS = {
    critical: { label: 'Critical', dot: 'bg-[#e11d48]', edge: 'border-l-[#e11d48]', value: 'text-[#e11d48]' },
    warning: { label: 'Warning', dot: 'bg-[#d97706]', edge: 'border-l-[#d97706]', value: 'text-[#d97706]' },
    normal: { label: 'Normal', dot: 'bg-[#059669]', edge: 'border-l-[#059669]', value: 'text-[color:var(--c-text)]' },
    unset: { label: 'No limit', dot: 'bg-[color:var(--c-border-strong)]', edge: 'border-l-[color:var(--c-border-strong)]', value: 'text-[color:var(--c-text)]' },
};

const keyOf = (r) => `${r.devEui}|${r.parameter}`;
const num = (v) => (v === '' || v == null ? null : Number(v));
const statusOf = (r) => {
    const crossed = (limit) => limit != null && (r.low ? r.value < limit : r.value > limit);
    if (crossed(r.critical)) return 'critical';
    if (crossed(r.warning)) return 'warning';
    return r.warning == null && r.critical == null ? 'unset' : 'normal';
};

// green = safe, orange = warning, red = critical, dark line = the live reading
function RangeBar({ value, warning, critical, low }) {
    const all = [0, value, warning, critical].filter((v) => v != null && Number.isFinite(v));
    const min = Math.min(...all);
    const max = Math.max(...all);
    const pad = (max - min || 1) * 0.15;
    const from = min < 0 ? min - pad : 0;
    const to = max > 0 ? max + pad : 0;
    const x = (v) => ((v - from) / (to - from || 1)) * 100;
    const zone = (a, b, color) => <rect x={x(a)} width={Math.max(0, x(b) - x(a))} height="8" fill={color} />;
    const start = low ? critical ?? from : warning ?? critical;
    return (
        <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="block w-full h-2 rounded-full" role="img" aria-label={`Reading ${value} against its limits`}>
            {zone(from, to, warning == null && critical == null ? 'var(--c-border)' : '#05966955')}
            {warning != null && (low ? zone(start, warning, '#f59e0b') : zone(warning, critical ?? to, '#f59e0b'))}
            {critical != null && (low ? zone(from, critical, '#e11d48') : zone(critical, to, '#e11d48'))}
            <line x1={x(value)} x2={x(value)} y1="0" y2="8" stroke="var(--c-text)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
        </svg>
    );
}

function Parameter({ row, draft, onEdit, onSaved }) {
    const [busy, setBusy] = useState(false);
    const form = draft ?? { warning: row.warning ?? '', critical: row.critical ?? '', emailAlerts: row.emailAlerts };
    const status = STATUS[statusOf(row)];
    const about = `${row.name} on ${row.deviceName}`;

    // Yes only changes the switch; the change is stored when Save is clicked
    const askEmail = async (on) => {
        const ok = await confirmDialog({
            title: `${on ? 'Enable' : 'Disable'} e-mail alerts?`,
            message: `${on ? 'Turn on' : 'Turn off'} e-mail alerts for ${about}. Click Save afterwards to keep the change.`,
            confirmText: 'Yes',
            cancelText: 'No',
            variant: 'primary',
        });
        if (ok) onEdit(row, { ...form, emailAlerts: on });
    };

    const save = async () => {
        const warning = num(form.warning);
        const critical = num(form.critical);
        if (warning != null && critical != null && (row.low ? critical > warning : critical < warning)) {
            toast.error(`The critical limit must be ${row.low ? 'lower' : 'higher'} than or equal to the warning limit.`);
            return;
        }
        setBusy(true);
        try {
            const res = await fetch(`/api/thresholds/${row.devEui}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parameter: row.parameter, ...form }) });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to save the threshold');
            onSaved(row, { warning, critical, emailAlerts: form.emailAlerts }, draft);
            toast.success(`Threshold saved for ${about}.`);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setBusy(false);
        }
    };

    const limit = (field, label) => (
        <input type="number" step="any" value={form[field]} placeholder={row.low ? 'min' : 'max'} aria-label={`${label} limit for ${about}`}
            onChange={(e) => onEdit(row, { ...form, [field]: e.target.value })} className={INPUT} />
    );

    return (
        <li className={`${GRID} py-2 ${status.edge} border-t border-t-[color:var(--c-border)]`}>
            <div className="min-w-0">
                <div className="text-[13px] font-semibold truncate" title={row.name}>{row.name}</div>
                <div className="text-[11px] text-[color:var(--c-muted)]">{status.label}</div>
            </div>
            <div className={`whitespace-nowrap ${status.value}`}>
                <strong className="text-[13px]">{row.value}</strong> <span className="text-[10px]">{row.unit}</span>
            </div>
            <div className="min-w-0"><RangeBar value={row.value} warning={row.warning} critical={row.critical} low={row.low} /></div>
            {limit('warning', 'Warning')}
            {limit('critical', 'Critical')}
            <div className="flex justify-center scale-[0.65]">
                <ToggleSwitch checked={form.emailAlerts} onChange={askEmail} label={`E-mail alerts for ${about}`} />
            </div>
            <button type="button" onClick={save} disabled={!draft || busy}
                className="w-20 h-8 rounded-[999px] border-0 font-[inherit] text-[12px] font-semibold cursor-pointer bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] disabled:cursor-default disabled:bg-[color:var(--c-surface-2)] disabled:text-[color:var(--c-muted)]">
                {busy ? 'Saving' : 'Save'}
            </button>
        </li>
    );
}

export default function ThresholdPage({ isCollapsed }) {
    const [rows, setRows] = useState(null);
    const [drafts, setDrafts] = useState({});   // unsaved input, kept while filtering and refreshing
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [company, setCompany] = useState('');
    const [gateway, setGateway] = useState('');
    const [only, setOnly] = useState('');

    const saves = useRef(0);   // a refresh that started before a save must not bring the old limits back

    useEffect(() => {
        let alive = true;
        const load = () => {
            const before = saves.current;
            return fetch('/api/thresholds')
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Failed to load thresholds'))))
            .then((data) => { if (alive && before === saves.current) { setRows(data); setError(''); } })
            .catch((e) => { if (alive) setError(e.message); });
        };
        let timer;
        const poll = () => load().finally(() => { if (alive) timer = setTimeout(poll, 10000); });
        poll();
        return () => { alive = false; clearTimeout(timer); };
    }, []);

    const edit = (row, form) => setDrafts((d) => ({ ...d, [keyOf(row)]: form }));
    const onSaved = (row, values, sent) => {
        saves.current += 1;
        setRows((list) => list.map((r) => (keyOf(r) === keyOf(row) ? { ...r, ...values } : r)));
        // input typed while the save was running stays unsaved
        setDrafts((d) => (d[keyOf(row)] === sent ? { ...d, [keyOf(row)]: undefined } : d));
    };

    const options = (list) => [...new Set(list.filter(Boolean))].sort();
    const companies = options((rows || []).flatMap((r) => r.companies));
    const gateways = options((rows || []).map((r) => r.gateway));
    const q = search.trim().toLowerCase();
    const found = (rows || []).filter((r) => (!company || r.companies.includes(company))
        && (!gateway || r.gateway === gateway)
        && (!q || [r.name, r.deviceName, r.topic].some((v) => String(v || '').toLowerCase().includes(q))));
    const shown = found.filter((r) => !only || statusOf(r) === only);
    const devices = Object.values(shown.reduce((all, r) => { (all[r.devEui] ||= []).push(r); return all; }, {}));

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h2 className="m-0">Threshold</h2>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Show by status">
                    {Object.entries(STATUS).map(([key, s]) => (
                        <button key={key} type="button" aria-pressed={only === key} onClick={() => setOnly(only === key ? '' : key)}
                            className={`${FIELD} inline-flex items-center gap-2 cursor-pointer aria-pressed:border-[color:var(--c-accent)] aria-pressed:[box-shadow:0_0_0_1px_var(--c-accent)]`}>
                            <span className={`w-2 h-2 rounded-full ${s.dot}`} />{s.label}
                            <strong>{found.filter((r) => statusOf(r) === key).length}</strong>
                        </button>
                    ))}
                </div>
            </div>
            <div className={`${CARD} overflow-hidden`}>
                <div className="flex flex-wrap md:flex-nowrap items-center gap-2 p-2">
                    <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search parameter, device, topic..." aria-label="Search parameter, device or topic" className={`${FIELD} flex-1 min-w-0 basis-full md:basis-0`} />
                    <select value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Company" className={`${FIELD} w-44`}>
                        <option value="">All companies</option>
                        {companies.map((c) => <option key={c}>{c}</option>)}
                    </select>
                    <select value={gateway} onChange={(e) => setGateway(e.target.value)} aria-label="Gateway" className={`${FIELD} w-40`}>
                        <option value="">All gateways</option>
                        {gateways.map((g) => <option key={g}>{g}</option>)}
                    </select>
                </div>
                {error && <p className="px-3 text-[color:var(--c-danger)]">{error}. Trying again in 10 seconds.</p>}
                {!error && !rows && <p className="px-3">Loading...</p>}
                {rows && !rows.length && <p className="px-3 pb-3">No readings yet. Parameters appear here when a device sends its first uplink.</p>}
                {rows && rows.length > 0 && !shown.length && <p className="px-3">No parameter matches these filters.</p>}
                <div className="overflow-x-auto">
                    <div className="min-w-[760px] max-h-[calc(100vh-180px)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {devices.length > 0 && (
                        <div className={`${GRID} sticky top-0 z-20 h-8 border-l-transparent border-t border-t-[color:var(--c-border)] bg-[color:var(--c-surface)] text-[11px] font-bold text-[color:var(--c-text-2)]`}>
                            {HEADINGS.map((h) => <div key={h} className={h === 'Email' || h === 'Action' ? 'text-center' : h === 'Warning limit' ? 'text-[#d97706]' : h === 'Critical limit' ? 'text-[#e11d48]' : ''}>{h}</div>)}
                        </div>
                    )}
                    {devices.map((list) => (
                        <section key={list[0].devEui}>
                            <h3 className="sticky top-8 z-10 m-0 flex items-center gap-2 py-1.5 px-3 text-[13px] bg-[color:var(--c-surface-2)] border-t border-t-[color:var(--c-border)]" title={list[0].topic}>
                                {list[0].deviceName}
                                {list[0].gateway && <span className="py-0.5 px-2 rounded-full border border-[color:var(--c-border-strong)] text-[11px] font-normal">{list[0].gateway}</span>}
                            </h3>
                            <ul className="list-none m-0 p-0">
                                {list.map((r) => <Parameter key={keyOf(r)} row={r} draft={drafts[keyOf(r)]} onEdit={edit} onSaved={onSaved} />)}
                            </ul>
                        </section>
                    ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
