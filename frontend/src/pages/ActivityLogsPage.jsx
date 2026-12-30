import { useEffect, useRef, useState } from 'react';
import { toast } from '../utils/toast';
import { pageClass } from '../utils/layout';
import ListPager from '../components/common/ListPager';
import { DEVICE_COLORS, Donut, HBars, Heatmap, Leaderboard, Legend, Panel, RingGauge, ROLE_COLORS, Sparkline, StackedBars } from '../components/activity/ActivityCharts';
import {
    DeviceChip, Icons, TZ, IpChip, RoleBadge, clockTime, dateOnly, deviceLabel, initial, loginType, num, rangeStart, relative, roleName, useLogRows, when,
} from '../components/activity/activityUi';

// Activity Logs (admin): a login analytics dashboard.
//   Header   range (7 / 14 / 30 / 90 days) and a live dot.   Filters: search, IP, company, role (+ the picked person).
//   Numbers  logins (with the trend and a sparkline), people who logged in, IP addresses, refused sign-ins.
//   Widgets  the cards of the dashboard are the entries of the `widgets` list inside the page component: to add a card, add an entry
//            ({ id, span: 1 | 2, node }); a row holds 3 columns. A click on a person, role or IP filters the whole page by it.
//   Tables   Recent Logins (date and time, user, Admin / Manager / User login, device, IP, login no., total logins), All Actions, People.
// API (admin only): /api/activity-logs/analytics, /summary (IP and company lists), /people and /.
const RANGES = [7, 14, 30, 90];
const ROLE_TABS = [
    { key: 'all', label: 'All Roles' },
    { key: 'admin', label: 'Admins' },
    { key: 'manager', label: 'Managers' },
    { key: 'user', label: 'Users' },
];
const FIELD = 'w-full py-2 px-3 text-[13px] font-[inherit] rounded-[8px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] focus:outline-none focus:[box-shadow:0_0_0_3px_rgba(52,152,219,0.3)]';
const TH = 'py-2 px-3 text-left text-[10.5px] font-extrabold tracking-[1px] uppercase text-[color:var(--c-muted)] border-b border-b-[color:var(--c-border)] bg-[color:var(--c-surface-2)] whitespace-nowrap';
const TD = 'py-2 px-3 text-[12px] align-middle border-b border-b-[color:var(--c-border)] text-[color:var(--c-text)]';
const SEG = 'inline-flex items-center gap-1.5 py-1.5 px-3 rounded-[8px] border-none cursor-pointer font-[inherit] text-[12.5px] font-bold';

// one of the four numbers on top. `delta` = percent change to the time before; `spark` = values for the little line.
function Kpi({ label, value, icon, grad, delta, hint, spark, bad }) {
    const good = delta !== null && delta !== undefined && (bad ? delta <= 0 : delta >= 0);
    return (
        <div className="min-w-0 p-3.5 max-[560px]:p-3 rounded-[16px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_4px_18px_rgba(15,23,42,0.06)]">
            <div className="flex items-center gap-2.5">
                <span className={`shrink-0 w-9 h-9 max-[560px]:w-8 max-[560px]:h-8 rounded-[11px] text-white flex items-center justify-center [box-shadow:0_4px_10px_rgba(15,23,42,0.18)] ${grad}`}>{icon}</span>
                <span className="min-w-0 text-[12px] leading-4 font-bold text-[color:var(--c-text-2)]">{label}</span>
            </div>
            <div className="mt-2 flex items-end justify-between gap-2">
                <div className="min-w-0">
                    <div className="text-[26px] max-[560px]:text-[22px] leading-8 font-extrabold text-[color:var(--c-text)]">{value === null ? '—' : num(value)}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        {delta !== null && delta !== undefined && (
                            <span title="Compared with the same number of days before" className={`inline-flex items-center py-0.5 px-1.5 rounded-[999px] text-[11px] font-extrabold ${good ? 'bg-[#e3f8ee] dark:bg-[color-mix(in_srgb,#29e089_18%,var(--c-surface))] text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)]' : 'bg-[#ffe4ea] dark:bg-[color-mix(in_srgb,#e02952_18%,var(--c-surface))] text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)]'}`}>
                                {delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} {Math.abs(delta)}%
                            </span>
                        )}
                        {hint && <span className="text-[11px] text-[color:var(--c-muted)]">{hint}</span>}
                    </div>
                </div>
                {spark && <Sparkline values={spark} />}
            </div>
        </div>
    );
}

function ActionsTable({ rows, showWho }) {
    return (
        <div className="rounded-[10px] border border-[color:var(--c-border)] overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
                <thead>
                    <tr>
                        <th className={TH}>Time (IST)</th>
                        {showWho && <th className={TH}>Person</th>}
                        {showWho && <th className={TH}>Role</th>}
                        <th className={TH}>Action</th>
                        <th className={TH}>Device</th>
                        <th className={TH}>IP address</th>
                        <th className={TH}>Details</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((l) => (
                        <tr key={l._id}>
                            <td className={`${TD} whitespace-nowrap`}>{when(l.createdAt)}</td>
                            {showWho && (
                                <td className={TD}>
                                    <div className="font-bold">{l.actorName || '—'}</div>
                                    <div className="text-[12px] text-[color:var(--c-muted)] break-all">{l.actorEmail}</div>
                                </td>
                            )}
                            {showWho && <td className={TD}><RoleBadge role={l.actorRole} /></td>}
                            <td className={`${TD} whitespace-nowrap`}><span className="font-extrabold text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)]">{l.action}</span></td>
                            <td className={`${TD} whitespace-nowrap`}>{l.deviceType ? <DeviceChip type={l.deviceType} name={l.deviceName} /> : '—'}</td>
                            <td className={`${TD} whitespace-nowrap`}>{l.ip || '—'}</td>
                            <td className={`${TD} text-[color:var(--c-text-2)] break-words max-w-[320px]`}>{l.details || '—'}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function LoadMore({ rows, total, more, busy, onMore, noun = 'actions' }) {
    if (!rows.length) return <div className="p-6 text-center text-[color:var(--c-muted)]">{busy ? 'Loading...' : 'No activity found.'}</div>;
    return (
        <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-[color:var(--c-text-2)]">
            <span>Showing {num(rows.length)}{total !== null && total !== undefined ? ` of ${num(total)}` : ''} {noun}</span>
            {(more || busy) && (
                <button type="button" disabled={busy} onClick={onMore} className="py-2 px-4 rounded-[6px] border border-[color:var(--c-border-strong)] bg-[color:var(--c-surface)] text-[color:var(--c-text)] font-bold cursor-pointer font-[inherit] disabled:opacity-60">{busy ? 'Loading...' : 'Load more'}</button>
            )}
        </div>
    );
}

// every successful sign-in: date and time, person, Admin / Manager / User login, device, IP address, "#n" of that person and their total sign-ins
const ROLE_EDGE = { admin: 'border-l-[#7c3aed]', manager: 'border-l-[#2563eb]', user: 'border-l-[#10b981]' };
function LoginTable({ rows }) {
    return (
        <div className="rounded-[12px] border border-[color:var(--c-border)] overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
                <thead>
                    <tr>
                        <th className={TH}>Date &amp; time (IST)</th>
                        <th className={TH}>User</th>
                        <th className={TH}>Login type</th>
                        <th className={TH}>Device</th>
                        <th className={TH}>IP address</th>
                        <th className={`${TH} text-right`}>Total logins</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((l) => (
                        <tr key={l._id} className="hover:bg-[color:var(--c-surface-2)]">
                            <td className={`${TD} whitespace-nowrap border-l-[3px] ${ROLE_EDGE[l.actorRole] || 'border-l-[color:var(--c-border)]'}`}>
                                <div className="font-bold">{dateOnly(l.createdAt)}</div>
                                <div className="text-[11px] text-[color:var(--c-muted)]">{clockTime(l.createdAt)} · {relative(l.createdAt)}</div>
                            </td>
                            <td className={TD}>
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span className={`shrink-0 w-8 h-8 rounded-[10px] text-white text-[13px] font-extrabold flex items-center justify-center ${(ROLE_COLORS[l.actorRole] || ROLE_COLORS.other).avatar}`}>{initial({ name: l.actorName, email: l.actorEmail })}</span>
                                    <span className="min-w-0">
                                        <span className="block font-bold truncate max-w-[200px]">{l.actorName || '—'}</span>
                                        <span className="block text-[11px] text-[color:var(--c-muted)] truncate max-w-[200px]">{l.actorEmail}</span>
                                    </span>
                                </div>
                            </td>
                            <td className={TD}><RoleBadge role={l.actorRole} label={loginType(l.actorRole)} /></td>
                            <td className={TD}>
                                {l.deviceType ? <DeviceChip type={l.deviceType} name={l.deviceName} /> : '—'}
                                {l.deviceName && <div className="mt-1 text-[11px] text-[color:var(--c-muted)] whitespace-nowrap">{l.deviceName}</div>}
                            </td>
                            <td className={`${TD} whitespace-nowrap`}>{l.ip ? <IpChip>{l.ip}</IpChip> : '—'}</td>
                            <td className={`${TD} text-right whitespace-nowrap`}>
                                <span className="inline-block min-w-8 py-0.5 px-2 rounded-[999px] bg-[#eff6ff] dark:bg-[color-mix(in_srgb,#2979e0_18%,var(--c-surface))] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] font-extrabold text-center">{num(l.loginTotal)}</span>
                                <div className="mt-0.5 text-[11px] text-[color:var(--c-muted)]">login #{num(l.loginNo)}</div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

// one page of All Actions at a time; a change of the filters goes back to page 1
function usePagedActions(params, enabled) {
    const key = JSON.stringify(params);
    const [at, setAt] = useState({ key, page: 1 });
    const [pageSize, setPageSize] = useState(10);
    const [res, setRes] = useState({ rows: [], total: 0 });
    const [busy, setBusy] = useState(false);
    const page = at.key === key ? at.page : 1;
    const setPage = (n) => setAt({ key, page: n });

    useEffect(() => {
        if (!enabled) return undefined;
        let alive = true;
        setBusy(true);
        (async () => {
            try {
                const qs = new URLSearchParams({ ...params, limit: String(pageSize), offset: String((page - 1) * pageSize) });
                const r = await fetch(`/api/activity-logs?${qs}`, { cache: 'no-store' });
                const body = await r.json().catch(() => ({}));
                if (!alive) return;
                if (r.ok) setRes({ rows: body.items, total: body.total });
                else { setRes({ rows: [], total: 0 }); toast.error(body.error || 'Failed to load activity'); }
            } catch (e) {
                console.error('Activity load error:', e);
                if (alive) toast.error('Failed to connect to server');
            } finally {
                if (alive) setBusy(false);
            }
        })();
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, page, pageSize, enabled]);

    const pageCount = Math.max(1, Math.ceil(res.total / pageSize));
    // fewer rows than before (old ones were deleted): step back instead of showing an empty page
    useEffect(() => { if (!busy && page > pageCount) setAt({ key, page: pageCount }); }, [busy, page, pageCount, key]);
    return { ...res, busy, paging: { rows: res.rows, first: (page - 1) * pageSize, current: page, pageCount, pageSize, setPage, setPageSize } };
}

// "16 Dec 2026, 10:30 am" for a value of the date-time boxes (India time)
const rangeText = (v) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(`${v}:00+05:30`));

// everybody who did something in the range: click a row to filter the page by that person
function PeopleTable({ rows, busy, onPick }) {
    if (!rows.length) return <div className="p-6 text-center text-[color:var(--c-muted)]">{busy ? 'Loading...' : 'No activity found.'}</div>;
    return (
        <div className="rounded-[10px] border border-[color:var(--c-border)] overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
                <thead>
                    <tr>
                        <th className={TH}>Person</th>
                        <th className={TH}>Role</th>
                        <th className={`${TH} text-right`}>Logins</th>
                        <th className={`${TH} text-right`}>Actions</th>
                        <th className={TH}>Last login</th>
                        <th className={TH}>Device</th>
                        <th className={`${TH} text-right`}>IPs</th>
                        <th className={TH} />
                    </tr>
                </thead>
                <tbody>
                    {rows.map((p) => (
                        <tr key={`${p.actorRole}:${p.email}`} className="cursor-pointer hover:bg-[color:var(--c-surface-2)]" onClick={() => onPick(p)}>
                            <td className={TD}>
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="shrink-0 w-7 h-7 rounded-[8px] bg-[#1a5cff] text-white text-[12px] font-extrabold flex items-center justify-center">{initial(p)}</span>
                                    <span className="min-w-0">
                                        <span className="block font-bold truncate">{p.name || '—'}</span>
                                        <span className="block text-[11px] text-[color:var(--c-muted)] truncate">{p.email}</span>
                                    </span>
                                </div>
                            </td>
                            <td className={TD}><RoleBadge role={p.actorRole} label={roleName(p.actorRole)} /></td>
                            <td className={`${TD} text-right font-extrabold text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)]`}>{num(p.logins)}</td>
                            <td className={`${TD} text-right font-bold`}>{num(p.total)}</td>
                            <td className={`${TD} whitespace-nowrap`}>{p.lastLogin ? when(p.lastLogin) : '—'}</td>
                            <td className={`${TD} whitespace-nowrap`}>{p.latestDeviceType ? <DeviceChip type={p.latestDeviceType} name={p.latestDeviceName} /> : '—'}</td>
                            <td className={`${TD} text-right`}>{num(p.ipCount)}</td>
                            <td className={`${TD} text-right whitespace-nowrap`}><span className="inline-flex items-center gap-1 font-extrabold text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)]">Filter{Icons.arrow}</span></td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export default function ActivityLogsPage({ isCollapsed }) {
    const [summary, setSummary] = useState(null);       // only for the IP / company lists
    const [data, setData] = useState(null);             // the dashboard numbers
    const [days, setDays] = useState(14);
    const [role, setRole] = useState('all');
    const [ipFilter, setIpFilter] = useState('all');
    const [company, setCompany] = useState('all');
    const [person, setPerson] = useState(null);         // { role, email, name } picked in a chart or the People table
    const [text, setText] = useState('');
    const [q, setQ] = useState('');                     // the search text after a short pause
    const [view, setView] = useState('logins');         // 'logins' | 'actions' | 'people'
    const [people, setPeople] = useState([]);
    const [busy, setBusy] = useState(true);
    const [refresh, setRefresh] = useState(0);
    const seq = useRef(0);
    const [draft, setDraft] = useState({ start: '', end: '' });   // what is typed in the two boxes
    const [range, setRange] = useState(null);                     // the applied custom range
    const span = draft.start && draft.end ? (Date.parse(draft.end) - Date.parse(draft.start)) / 86400000 : null;
    const rangeError = span === null ? '' : span < 0 ? 'End must be after start.' : span > 365 ? 'Choose one year or less.' : '';
    const clearRange = () => { setRange(null); setDraft({ start: '', end: '' }); };

    useEffect(() => {
        const t = setTimeout(() => setQ(text.trim()), 300);
        return () => clearTimeout(t);
    }, [text]);

    // a picked person narrows the role too (their e-mail is only unique inside a role)
    const filters = {
        role: person ? person.role : role === 'all' ? '' : role,
        email: person ? person.email : '',
        ip: ipFilter === 'all' ? '' : ipFilter,
        company: company === 'all' ? '' : company,
        q,
        ...range,
    };
    const query = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
    const queryKey = JSON.stringify(query);
    const tableQuery = range ? query : { ...query, from: rangeStart(days) };   // the tables show the same days as the charts
    const anyFilter = Object.keys(query).length > 0;

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const r = await fetch('/api/activity-logs/summary', { cache: 'no-store' });
                const body = await r.json().catch(() => ({}));
                if (!alive) return;
                if (r.ok) setSummary(body); else toast.error(body.error || 'Failed to load activity summary');
            } catch (e) {
                console.error('Activity summary error:', e);
                if (alive) toast.error('Failed to connect to server');
            }
        })();
        return () => { alive = false; };
    }, [refresh]);

    useEffect(() => {
        const mine = ++seq.current;
        setBusy(true);
        (async () => {
            try {
                const qs = new URLSearchParams({ ...query, days: String(days) });
                const [a, p] = await Promise.all([
                    fetch(`/api/activity-logs/analytics?${qs}`, { cache: 'no-store' }),
                    fetch(`/api/activity-logs/people?${new URLSearchParams(tableQuery)}`, { cache: 'no-store' }),
                ]);
                const ab = await a.json().catch(() => ({}));
                const pb = await p.json().catch(() => []);
                if (mine !== seq.current) return;
                if (a.ok) setData(ab); else toast.error(ab.error || 'Failed to load activity');
                if (p.ok) setPeople(Array.isArray(pb) ? pb : []);
            } catch (e) {
                console.error('Activity dashboard error:', e);
                if (mine === seq.current) toast.error('Failed to connect to server');
            } finally {
                if (mine === seq.current) setBusy(false);
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queryKey, days, refresh]);

    const recent = useLogRows({ ...tableQuery, type: 'login', r: String(refresh) }, view === 'logins');
    const actions = usePagedActions({ ...tableQuery, r: String(refresh) }, view === 'actions');
    const ips = (summary && summary.ipList) || [];
    const companies = (summary && summary.companies) || [];
    const t = data && data.totals;
    const delta = !range && t && t.previous > 0 ? Math.round(((t.logins - t.previous) / t.previous) * 100) : null;

    const clearAll = () => { setRole('all'); setIpFilter('all'); setCompany('all'); setPerson(null); setText(''); setQ(''); clearRange(); };
    const pickPerson = (p) => setPerson({ role: p.actorRole || p.role, email: p.email, name: p.name });

    const deviceItems = data ? data.devices.map((d) => ({ key: d.deviceType || 'unknown', label: deviceLabel(d.deviceType), value: d.count, ...(DEVICE_COLORS[d.deviceType] || DEVICE_COLORS['']) })) : [];
    const roleItems = data ? data.roles.map((r) => ({
        key: r.role, label: loginType(r.role), value: r.count, fill: (ROLE_COLORS[r.role] || ROLE_COLORS.other).fill,
        onClick: ['admin', 'manager', 'user'].includes(r.role) && !person ? () => setRole(r.role) : undefined,
    })) : [];
    const userItems = data ? data.topUsers.map((u) => ({ key: `${u.role}:${u.email}`, name: u.name || u.email, role: u.role, value: u.logins, onClick: () => pickPerson(u) })) : [];
    const ipItems = data ? data.topIps.map((i) => ({ key: i.ip, label: i.ip, value: i.count, fill: 'fill-[#0891b2]', onClick: () => setIpFilter(i.ip) })) : [];
    const ipOptions = ipFilter !== 'all' && !ips.some((i) => i.ip === ipFilter) ? [{ ip: ipFilter, count: 0 }, ...ips] : ips;

    const attempts = t ? t.logins + t.failed : 0;
    const success = attempts ? Math.round((t.logins / attempts) * 100) : null;
    const spark = data ? data.perDay.map((d) => d.total) : null;
    const dim = 'py-10 text-center text-[12px] text-[color:var(--c-muted)]';

    // the cards under the numbers: one entry per card (span 2 = two of the three columns)
    const widgets = [
        {
            id: 'daily', span: 2,
            node: (
                <Panel className="h-full" title="Logins per day" note="Successful sign-ins by role, India time" icon={Icons.login}
                    right={<Legend items={['admin', 'manager', 'user'].map((k) => ({ label: ROLE_COLORS[k].label, bg: ROLE_COLORS[k].bg }))} />}>
                    {data ? <StackedBars data={data.perDay} /> : <div className={dim}>Loading...</div>}
                </Panel>
            ),
        },
        {
            id: 'roles', span: 1,
            node: <Panel className="h-full" title="Who logs in" note="Logins by role (click to filter)" icon={Icons.users} tone="bg-[linear-gradient(135deg,#a78bfa,#7c3aed)]"><HBars items={roleItems} /></Panel>,
        },
        {
            id: 'heat', span: 2,
            node: (
                <Panel className="h-full" title="When people log in" note="Weekday and hour of the day (IST)" icon={Icons.calendar} tone="bg-[linear-gradient(135deg,#38bdf8,#2563eb)]">
                    {data ? <Heatmap heat={data.heat} /> : <div className={dim}>Loading...</div>}
                </Panel>
            ),
        },
        {
            id: 'devices', span: 1,
            node: (
                <Panel className="h-full" title="Devices" note="What people signed in with" icon={Icons.laptop} tone="bg-[linear-gradient(135deg,#fbbf24,#f59e0b)]">
                    {data ? <Donut items={deviceItems} /> : <div className={dim}>Loading...</div>}
                </Panel>
            ),
        },
        {
            id: 'people', span: 1,
            node: <Panel className="h-full" title="Most active people" note="By logins (click to show only them)" icon={Icons.bolt} tone="bg-[linear-gradient(135deg,#34d399,#059669)]"><Leaderboard items={userItems} /></Panel>,
        },
        {
            id: 'ips', span: 1,
            node: <Panel className="h-full" title="Top IP addresses" note="By logins (click to filter)" icon={Icons.globe} tone="bg-[linear-gradient(135deg,#22d3ee,#0891b2)]"><HBars items={ipItems} /></Panel>,
        },
        {
            id: 'health', span: 1,
            node: (
                <Panel className="h-full" title="Sign-in health" note="Successful against refused sign-ins" icon={Icons.shield} tone="bg-[linear-gradient(135deg,#fb7185,#e11d48)]">
                    {success === null ? <div className={dim}>{data ? 'No sign-in attempts in this period.' : 'Loading...'}</div> : (
                        <RingGauge percent={success} label="Success rate" tone={success >= 95 ? 'stroke-[#10b981]' : success >= 80 ? 'stroke-[#f59e0b]' : 'stroke-[#e11d48]'}
                            sub={<>{num(t.logins)} successful<br />{num(t.failed)} refused (wrong password or blocked)</>} />
                    )}
                </Panel>
            ),
        },
    ];

    return (
        <div className={pageClass(isCollapsed)}>
            <div className="relative overflow-hidden rounded-[18px] py-4 px-5 max-[480px]:px-3.5 mb-4 text-[color:var(--c-on-header)] [background:radial-gradient(circle_at_88%_0%,rgba(96,165,250,0.42),transparent_46%),radial-gradient(circle_at_0%_115%,rgba(168,85,247,0.30),transparent_45%),var(--c-header)] [box-shadow:0_8px_24px_rgba(15,23,42,0.18)]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0">
                        <div className="inline-flex items-center gap-2 py-0.5 px-2.5 rounded-[999px] bg-[rgba(255,255,255,0.14)] text-[11px] font-extrabold tracking-[1px] uppercase">
                            <span className="w-2 h-2 rounded-full bg-[#34d399] ring-4 ring-[rgba(52,211,153,0.35)]" />
                            Live
                        </div>
                        <h2 className="m-0 mt-1.5 text-[24px] leading-8 font-extrabold text-inherit">Activity Logs</h2>
                        <div className="text-[12.5px] opacity-80">
                            Who signed in, from where and on what{range ? ` · ${rangeText(range.start)} to ${rangeText(range.end)} (IST)` : data ? ` · ${dateOnly(`${data.from}T12:00:00+05:30`)} to ${dateOnly(`${data.to}T12:00:00+05:30`)} (IST)` : ''}{summary ? ` · ${num(summary.total)} events recorded` : ''}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex p-0.5 rounded-[10px] bg-[rgba(255,255,255,0.12)]" role="group" aria-label="Date range">
                            {RANGES.map((d) => (
                                <button key={d} type="button" onClick={() => { setDays(d); clearRange(); }} aria-pressed={!range && days === d} className={`${SEG} ${!range && days === d ? 'bg-[color:var(--c-surface)] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] [box-shadow:0_1px_4px_rgba(0,0,0,0.25)]' : 'bg-transparent text-inherit opacity-85 hover:opacity-100'}`}>{d} days</button>
                            ))}
                        </div>
                        <button type="button" onClick={() => setRefresh((n) => n + 1)} className="py-1.5 px-3 rounded-[8px] border border-[rgba(255,255,255,0.35)] bg-transparent text-inherit font-bold text-[12.5px] cursor-pointer font-[inherit] hover:bg-[rgba(255,255,255,0.12)]">Refresh</button>
                    </div>
                </div>
            </div>

            <div className="grid gap-3 mb-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))] max-[560px]:grid-cols-2 max-[560px]:gap-2">
                <Kpi label={range ? 'Logins in selected range' : `Logins in ${days} days`} value={t ? t.logins : null} icon={Icons.login} grad="bg-[linear-gradient(135deg,#60a5fa,#2563eb)]" delta={delta} hint={range ? '' : delta === null ? (t ? 'no earlier data' : '') : 'vs earlier'} spark={spark} />
                <Kpi label="People who logged in" value={t ? t.users : null} icon={Icons.users} grad="bg-[linear-gradient(135deg,#34d399,#059669)]" hint="different accounts" />
                <Kpi label="Unique IP addresses" value={t ? t.ips : null} icon={Icons.globe} grad="bg-[linear-gradient(135deg,#a78bfa,#7c3aed)]" hint="different networks" />
                <Kpi label="Refused sign-ins" value={t ? t.failed : null} icon={Icons.shield} grad="bg-[linear-gradient(135deg,#fb7185,#e11d48)]" hint={t && t.failed ? 'check the Actions tab' : 'all clear'} bad />
            </div>

            <div className="p-3 rounded-[16px] mb-3 bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_4px_18px_rgba(15,23,42,0.06)]">
                <div className="grid gap-2.5 [grid-template-columns:minmax(0,1fr)_minmax(0,230px)_minmax(0,200px)] max-[900px]:grid-cols-1">
                    <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--c-muted)] pointer-events-none">{Icons.search}</span>
                        <input className={`${FIELD} pl-10`} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by user name, email, IP address or action..." aria-label="Search activity" />
                    </div>
                    <select className={FIELD} value={ipFilter} onChange={(e) => setIpFilter(e.target.value)} aria-label="Filter by IP address">
                        <option value="all">All IP addresses ({summary ? summary.ips : 0})</option>
                        {ipOptions.map((i) => <option key={i.ip} value={i.ip}>{i.count ? `${i.ip} (${i.count})` : i.ip}</option>)}
                    </select>
                    <select className={FIELD} value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Filter by company">
                        <option value="all">All companies</option>
                        {companies.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                </div>
                <div className="mt-2.5 flex flex-wrap items-end gap-2">
                    {[['start', 'Start date and time (IST)'], ['end', 'End date and time (IST)']].map(([k, label]) => (
                        <label key={k} className="flex flex-col gap-1 text-[12px] font-bold text-[color:var(--c-text-2)] max-[560px]:w-full">
                            {label}
                            <input type="datetime-local" className={FIELD} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
                        </label>
                    ))}
                    <button type="button" disabled={span === null || !!rangeError} onClick={() => setRange({ ...draft })} className={`${SEG} py-2 bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] disabled:opacity-40 disabled:cursor-default`}>Apply</button>
                    {range && <button type="button" onClick={clearRange} className={`${SEG} py-2 bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)]`}>Reset dates</button>}
                    {rangeError && <span role="alert" className="text-[12px] font-bold text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)]">{rangeError}</span>}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {ROLE_TABS.map((tab) => (
                        <button key={tab.key} type="button" disabled={!!person} onClick={() => setRole(tab.key)} aria-pressed={!person && role === tab.key} className={`py-1 px-3 rounded-[999px] border-none cursor-pointer font-[inherit] text-[12.5px] font-bold disabled:opacity-40 disabled:cursor-default ${!person && role === tab.key ? 'bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)]' : 'bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)]'}`}>{tab.label}</button>
                    ))}
                    {person && (
                        <span className="inline-flex items-center gap-2 py-1 pl-3 pr-1.5 rounded-[999px] bg-[#eff6ff] dark:bg-[color-mix(in_srgb,#2979e0_18%,var(--c-surface))] border border-[#bfdbfe] dark:border-[color:color-mix(in_srgb,#297ae0_45%,var(--c-surface))] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] text-[12px] font-bold">
                            Showing only {person.name || person.email} ({roleName(person.role)})
                            <button type="button" onClick={() => setPerson(null)} aria-label="Show everybody again" className="w-5 h-5 rounded-full border-none bg-transparent text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] flex items-center justify-center cursor-pointer hover:bg-[#dbeafe] dark:hover:bg-[color-mix(in_srgb,#2977e0_18%,var(--c-surface))]">{Icons.close}</button>
                        </span>
                    )}
                    {anyFilter && <button type="button" onClick={clearAll} className="ml-auto border-none bg-transparent p-0 text-[12.5px] font-bold text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] cursor-pointer font-[inherit] hover:underline">Clear filters</button>}
                </div>
            </div>

            <div className="grid gap-3 mb-4 [grid-template-columns:repeat(3,minmax(0,1fr))] max-[900px]:grid-cols-1">
                {widgets.map((w) => <div key={w.id} className={`min-w-0 ${w.span === 2 ? 'col-span-2 max-[900px]:col-span-1' : ''}`}>{w.node}</div>)}
            </div>

            <div className="p-3 max-[480px]:p-2.5 rounded-[16px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_4px_18px_rgba(15,23,42,0.06)]">
                <div className="inline-flex p-0.5 rounded-[10px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] max-w-full overflow-x-auto mb-3" role="tablist">
                    {[['logins', Icons.login, 'Recent Logins'], ['actions', Icons.list, 'All Actions'], ['people', Icons.users, `People (${people.length})`]].map(([key, icon, label]) => (
                        <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={`${SEG} whitespace-nowrap ${view === key ? 'bg-[color:var(--c-surface)] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] [box-shadow:0_1px_4px_rgba(15,23,42,0.12)]' : 'bg-transparent text-[color:var(--c-text-2)]'}`}>{icon}{label}</button>
                    ))}
                </div>
                {view === 'logins' && (<><LoginTable rows={recent.rows} /><LoadMore rows={recent.rows} total={recent.total} more={recent.more} busy={recent.busy} onMore={recent.loadMore} noun="logins" /></>)}
                {view === 'actions' && (<><ActionsTable rows={actions.rows} showWho />{actions.rows.length ? <ListPager paging={actions.paging} total={actions.total} /> : <div className="p-6 text-center text-[color:var(--c-muted)]">{actions.busy ? 'Loading...' : 'No activity found.'}</div>}</>)}
                {view === 'people' && <PeopleTable rows={people} busy={busy} onPick={(p) => { pickPerson(p); setView('logins'); }} />}
            </div>
        </div>
    );
}
