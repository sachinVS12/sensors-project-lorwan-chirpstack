import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../utils/toast';

// Pieces shared by the Activity Logs page and its person pop-up: badges, icons, India-time helpers, the device chip and the
// hook that loads /api/activity-logs page by page.
export const TZ = 'Asia/Kolkata';
export const PAGE_SIZE = 50;

export const ROLE_BADGE = {
    admin: 'text-[#9400d3] dark:text-[color:color-mix(in_srgb,#9400d3_45%,white)] bg-[#fbf0ff] dark:bg-[color-mix(in_srgb,#af29e0_18%,var(--c-surface))] border-[#ead0fa] dark:border-[color:color-mix(in_srgb,#9a29e0_45%,var(--c-surface))]',
    manager: 'text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] bg-[#eff6ff] dark:bg-[color-mix(in_srgb,#2979e0_18%,var(--c-surface))] border-[#bfdbfe] dark:border-[color:color-mix(in_srgb,#297ae0_45%,var(--c-surface))]',
    user: 'text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] bg-[#ecfdf5] dark:bg-[color-mix(in_srgb,#29e08a_18%,var(--c-surface))] border-[#bbf7d0] dark:border-[color:color-mix(in_srgb,#29e069_45%,var(--c-surface))]',
    guest: 'text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-[color:var(--c-border)]',
};
// the first badge of an event (what kind of change) and the second one (which part of the system)
export const SEVERITY_BADGE = {
    STANDARD: { box: 'text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] bg-[#ecfdf5] dark:bg-[color-mix(in_srgb,#29e08a_18%,var(--c-surface))] border-[#a7f3d0] dark:border-[color:color-mix(in_srgb,#29e08c_45%,var(--c-surface))]', dot: 'bg-[#10b981]' },
    'CONFIG CHANGE': { box: 'text-[#b45309] dark:text-[color:color-mix(in_srgb,#b45309_45%,white)] bg-[#fffbeb] dark:bg-[color-mix(in_srgb,#e0bc29_18%,var(--c-surface))] border-[#fde68a] dark:border-[color:color-mix(in_srgb,#e0bc29_45%,var(--c-surface))]', dot: 'bg-[#f59e0b]' },
    CRITICAL: { box: 'text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)] bg-[#fff1f2] dark:bg-[color-mix(in_srgb,#e02936_18%,var(--c-surface))] border-[#fecdd3] dark:border-[color:color-mix(in_srgb,#e0293f_45%,var(--c-surface))]', dot: 'bg-[#e11d48]' },
    ALERT: { box: 'text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)] bg-[#fff1f2] dark:bg-[color-mix(in_srgb,#e02936_18%,var(--c-surface))] border-[#fecdd3] dark:border-[color:color-mix(in_srgb,#e0293f_45%,var(--c-surface))]', dot: 'bg-[#e11d48]' },
};
export const CATEGORY_BADGE = {
    Security: 'text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)] bg-[#fff1f2] dark:bg-[color-mix(in_srgb,#e02936_18%,var(--c-surface))] border-[#fecdd3] dark:border-[color:color-mix(in_srgb,#e0293f_45%,var(--c-surface))]',
    Navigation: 'text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] bg-[#eff6ff] dark:bg-[color-mix(in_srgb,#2979e0_18%,var(--c-surface))] border-[#bfdbfe] dark:border-[color:color-mix(in_srgb,#297ae0_45%,var(--c-surface))]',
    Gateway: 'text-[#047857] dark:text-[color:color-mix(in_srgb,#047857_45%,white)] bg-[#ecfdf5] dark:bg-[color-mix(in_srgb,#29e08a_18%,var(--c-surface))] border-[#a7f3d0] dark:border-[color:color-mix(in_srgb,#29e08c_45%,var(--c-surface))]',
    Devices: 'text-[#0e7490] dark:text-[color:color-mix(in_srgb,#0e7490_45%,white)] bg-[#ecfeff] dark:bg-[color-mix(in_srgb,#29d7e0_18%,var(--c-surface))] border-[#a5f3fc] dark:border-[color:color-mix(in_srgb,#29cde0_45%,var(--c-surface))]',
    Telemetry: 'text-[#b45309] dark:text-[color:color-mix(in_srgb,#b45309_45%,white)] bg-[#fffbeb] dark:bg-[color-mix(in_srgb,#e0bc29_18%,var(--c-surface))] border-[#fde68a] dark:border-[color:color-mix(in_srgb,#e0bc29_45%,var(--c-surface))]',
    Accounts: 'text-[#7e22ce] dark:text-[color:color-mix(in_srgb,#7e22ce_45%,white)] bg-[#faf5ff] dark:bg-[color-mix(in_srgb,#8529e0_18%,var(--c-surface))] border-[#e9d5ff] dark:border-[color:color-mix(in_srgb,#8029e0_45%,var(--c-surface))]',
    Settings: 'text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-[color:var(--c-border)]',
    Other: 'text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)] border-[color:var(--c-border)]',
};
// the round icon of an event on the timeline: [colours, svg key]
export const CATEGORY_ICON = {
    Security: ['text-[#e11d48] dark:text-[color:color-mix(in_srgb,#e11d48_45%,white)] bg-[#ffe4ea] dark:bg-[color-mix(in_srgb,#e02952_18%,var(--c-surface))]', 'shield'],
    Navigation: ['text-[#2563eb] dark:text-[color:color-mix(in_srgb,#2563eb_45%,white)] bg-[#e8f1ff] dark:bg-[color-mix(in_srgb,#2971e0_18%,var(--c-surface))]', 'compass'],
    Gateway: ['text-[#10b981] bg-[#e3f8ee] dark:bg-[color-mix(in_srgb,#29e089_18%,var(--c-surface))]', 'network'],
    Devices: ['text-[#0891b2] dark:text-[color:color-mix(in_srgb,#0891b2_45%,white)] bg-[#e0f7fb] dark:bg-[color-mix(in_srgb,#29c5e0_18%,var(--c-surface))]', 'chip'],
    Telemetry: ['text-[#f59e0b] bg-[#fef3d6] dark:bg-[color-mix(in_srgb,#e0ae29_18%,var(--c-surface))]', 'sliders'],
    Accounts: ['text-[#9333ea] dark:text-[color:color-mix(in_srgb,#9333ea_45%,white)] bg-[#f3e8ff] dark:bg-[color-mix(in_srgb,#8129e0_18%,var(--c-surface))]', 'users'],
    Settings: ['text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)]', 'gear'],
    Other: ['text-[color:var(--c-text-2)] bg-[color:var(--c-surface-2)]', 'dot'],
};
export const DEVICES = {
    desktop: { label: 'Laptop/Desktop', icon: 'laptop' },
    mobile: { label: 'Mobile', icon: 'phone' },
    tablet: { label: 'Tablet', icon: 'tablet' },
};
export const deviceLabel = (type) => (DEVICES[type] ? DEVICES[type].label : 'Unknown');

const ip = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const Icons = {
    history: <svg {...ip}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>,
    check: <svg {...ip}><circle cx="12" cy="12" r="9.5" /><path d="m8 12.5 3 3 5-6" /></svg>,
    shield: <svg {...ip}><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6L12 3z" /></svg>,
    globe: <svg {...ip}><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19" /><path d="M12 2.5c2.7 2.6 4 5.8 4 9.5s-1.3 6.9-4 9.5c-2.7-2.6-4-5.8-4-9.5s1.3-6.9 4-9.5z" /></svg>,
    login: <svg {...ip}><path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15" /><path d="m10 8 4 4-4 4" /><path d="M14 12H4" /></svg>,
    search: <svg {...ip} width={18} height={18}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
    users: <svg {...ip} width={16} height={16}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6" /><path d="M18.5 14.8c1.6.7 2.7 2.3 3 4.7" /></svg>,
    list: <svg {...ip} width={16} height={16}><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></svg>,
    arrow: <svg {...ip} width={16} height={16}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
    globeSm: <svg {...ip} width={14} height={14}><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19" /><path d="M12 2.5c2.7 2.6 4 5.8 4 9.5s-1.3 6.9-4 9.5c-2.7-2.6-4-5.8-4-9.5s1.3-6.9 4-9.5z" /></svg>,
    building: <svg {...ip} width={14} height={14}><path d="M4 21V4.5A1.5 1.5 0 0 1 5.5 3h8A1.5 1.5 0 0 1 15 4.5V21" /><path d="M15 9h3.5A1.5 1.5 0 0 1 20 10.5V21" /><path d="M3 21h18M8 7.5h3M8 11.5h3M8 15.5h3" /></svg>,
    clock: <svg {...ip} width={14} height={14}><circle cx="12" cy="13" r="7.5" /><path d="M12 9.5V13l2.5 1.5M9.5 3h5" /></svg>,
    calendar: <svg {...ip} width={20} height={20}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>,
    bolt: <svg {...ip} width={16} height={16}><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8z" /></svg>,
    close: <svg {...ip} width={18} height={18} strokeWidth={2.4}><path d="M5 5l14 14M19 5 5 19" /></svg>,
    compass: <svg {...ip} width={18} height={18}><circle cx="12" cy="12" r="9.5" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2z" /></svg>,
    network: <svg {...ip} width={18} height={18}><rect x="9" y="3" width="6" height="5" rx="1" /><rect x="3" y="16" width="6" height="5" rx="1" /><rect x="15" y="16" width="6" height="5" rx="1" /><path d="M12 8v4M6 16v-4h12v4" /></svg>,
    chip: <svg {...ip} width={18} height={18}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" /></svg>,
    sliders: <svg {...ip} width={18} height={18}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>,
    gear: <svg {...ip} width={18} height={18}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></svg>,
    dot: <svg {...ip} width={18} height={18}><circle cx="12" cy="12" r="3.5" /></svg>,
    laptop: <svg {...ip} width={14} height={14}><rect x="4.5" y="5" width="15" height="10" rx="1.5" /><path d="M2.5 19h19" /></svg>,
    phone: <svg {...ip} width={14} height={14}><rect x="7" y="2.5" width="10" height="19" rx="2.2" /><path d="M11 18.5h2" /></svg>,
    tablet: <svg {...ip} width={14} height={14}><rect x="4.5" y="3" width="15" height="18" rx="2.2" /><path d="M11 18h2" /></svg>,
};

// ── India time ──
const fmt = (opts) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...opts });
const valid = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d; };
// the day (YYYY-MM-DD) of a moment in India
export const istDay = (iso) => { const d = valid(iso); return d ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d) : ''; };
// the first India day of a range of `days` days that ends today (YYYY-MM-DD)
export const rangeStart = (days, now = Date.now()) => new Date(Date.parse(`${istDay(new Date(now).toISOString())}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
// "16 Dec 2026"
export const dateOnly = (iso) => { const d = valid(iso); return d ? fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '—'; };
// "10:34:20 am"
export const clockTime = (iso) => { const d = valid(iso); return d ? fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(d) : '—'; };
// "16 Dec, 10:19 am"
export const when = (iso) => { const d = valid(iso); return d ? fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(d) : '—'; };
// "TODAY" / "YESTERDAY" / "FRI, 4 DEC, 2026"
export function dayLabel(day, now = Date.now()) {
    if (day === istDay(new Date(now).toISOString())) return 'Today';
    if (day === istDay(new Date(now - 86400000).toISOString())) return 'Yesterday';
    const parts = Object.fromEntries(fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(new Date(`${day}T12:00:00+05:30`)).map((p) => [p.type, p.value]));
    return `${parts.weekday}, ${parts.day} ${parts.month}, ${parts.year}`;
}
// "4m ago" / "21h ago" for the last day, else "4 Dec 2026"
export function relative(iso, now = Date.now()) {
    const d = valid(iso);
    if (!d) return '—';
    const s = Math.max(0, Math.floor((now - d.getTime()) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return dateOnly(iso);
}

export const roleName = (r) => (r ? r.charAt(0).toUpperCase() + r.slice(1) : '');
export const loginType = (r) => `${roleName(r)} Login`;
export const initial = (p) => (String(p.name || p.email || '?').trim().charAt(0) || '?').toUpperCase();
export const num = (n) => Number(n || 0).toLocaleString('en-IN');

export const RoleBadge = ({ role, label }) => (
    <span className={`shrink-0 py-0.5 px-2.5 rounded-[999px] border text-[11px] font-extrabold tracking-[0.6px] uppercase whitespace-nowrap ${ROLE_BADGE[role] || ROLE_BADGE.guest}`}>{label || role}</span>
);

export const IpChip = ({ children, title }) => (
    <span title={title} className="inline-flex items-center gap-1.5 py-0.5 px-2 rounded-[6px] bg-[#eaf4ff] dark:bg-[color-mix(in_srgb,#2980e0_18%,var(--c-surface))] border border-[#bcdcff] dark:border-[color:color-mix(in_srgb,#2980e0_45%,var(--c-surface))] text-[#1d4ed8] dark:text-[color:color-mix(in_srgb,#1d4ed8_45%,white)] text-[12px] font-bold">{Icons.globeSm}{children}</span>
);

// Laptop/Desktop | Mobile | Tablet (+ "Windows · Chrome" as the tooltip). Nothing is shown when the device is not known.
export function DeviceChip({ type, name }) {
    const d = DEVICES[type];
    if (!d) return null;
    return (
        <span title={name || d.label} className="inline-flex items-center gap-1.5 py-0.5 px-2 rounded-[6px] bg-[color:var(--c-surface-2)] border border-[color:var(--c-border)] text-[color:var(--c-text-2)] text-[11px] font-bold whitespace-nowrap">
            {Icons[d.icon]}{d.label}
        </span>
    );
}

// Loads /api/activity-logs page by page for the given filters. { rows, total, more, busy, loadMore }
export function useLogRows(params, enabled = true) {
    const [rows, setRows] = useState([]);
    const [total, setTotal] = useState(null);
    const [more, setMore] = useState(false);
    const [busy, setBusy] = useState(false);
    const seq = useRef(0);
    const key = JSON.stringify(params);
    const load = useCallback(async (offset) => {
        const mine = ++seq.current;
        setBusy(true);
        try {
            const qs = new URLSearchParams({ ...params, limit: String(PAGE_SIZE), offset: String(offset) });
            const r = await fetch(`/api/activity-logs?${qs}`, { cache: 'no-store' });
            const body = await r.json().catch(() => ({}));
            if (mine !== seq.current) return;   // an older answer: ignore
            if (!r.ok) { toast.error(body.error || 'Failed to load activity'); return; }
            setRows((old) => (offset === 0 ? body.items : [...old, ...body.items]));
            setMore(!!body.hasMore);
            if (typeof body.total === 'number') setTotal(body.total);
        } catch (e) {
            console.error('Activity load error:', e);
            if (mine === seq.current) toast.error('Failed to connect to server');
        } finally {
            if (mine === seq.current) setBusy(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    useEffect(() => {
        if (!enabled) return undefined;
        setRows([]);
        setTotal(null);
        setMore(false);
        load(0);
        return () => { seq.current += 1; };
    }, [load, enabled]);
    return { rows, total, more, busy, loadMore: () => load(rows.length) };
}
