import { useState } from 'react';
import { initial, num } from './activityUi';

// The charts of the Activity Logs dashboard, drawn as plain SVG (no chart library). Widths and positions are SVG attributes, never
// inline styles. Roles and devices have fixed accents; text, grid lines and empty cells use the theme tokens.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const shortDay = (ymd) => `${Number(ymd.slice(8, 10))} ${MON[Number(ymd.slice(5, 7)) - 1]}`;
const hh = (h) => String(h).padStart(2, '0');

export const ROLE_COLORS = {
    admin: { fill: 'fill-[#7c3aed]', bg: 'bg-[#7c3aed]', grad: ['#a78bfa', '#7c3aed'], avatar: 'bg-[linear-gradient(135deg,#a78bfa,#7c3aed)]', label: 'Admin' },
    manager: { fill: 'fill-[#2563eb]', bg: 'bg-[#2563eb]', grad: ['#60a5fa', '#2563eb'], avatar: 'bg-[linear-gradient(135deg,#60a5fa,#2563eb)]', label: 'Manager' },
    user: { fill: 'fill-[#10b981]', bg: 'bg-[#10b981]', grad: ['#34d399', '#059669'], avatar: 'bg-[linear-gradient(135deg,#34d399,#059669)]', label: 'User' },
    other: { fill: 'fill-[color:var(--c-muted)]', bg: 'bg-[color:var(--c-muted)]', grad: ['#9ca3af', '#6b7280'], avatar: 'bg-[linear-gradient(135deg,#9ca3af,#6b7280)]', label: 'Other' },
};
export const DEVICE_COLORS = {
    desktop: { stroke: 'stroke-[#2563eb]', bg: 'bg-[#2563eb]' },
    mobile: { stroke: 'stroke-[#f59e0b]', bg: 'bg-[#f59e0b]' },
    tablet: { stroke: 'stroke-[#9333ea]', bg: 'bg-[#9333ea]' },
    '': { stroke: 'stroke-[color:var(--c-muted)]', bg: 'bg-[color:var(--c-muted)]' },
};

const GRID = 'stroke-[color:var(--c-border)]';
const AXIS = 'fill-[color:var(--c-muted)]';
// a round step (1, 2, 5 x 10^k) so that 4 grid lines land on tidy numbers
const niceStep = (max) => {
    const raw = Math.max(1, max) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const f = raw / mag;
    return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag);
};
// a bar with rounded top corners
const roundTop = (x, y, w, h, r) => {
    const k = Math.min(r, h, w / 2);
    return `M${x},${y + h}V${y + k}Q${x},${y} ${x + k},${y}H${x + w - k}Q${x + w},${y} ${x + w},${y + k}V${y + h}Z`;
};

// A card of the dashboard. `icon` + `tone` give it a coloured tile in the corner.
export function Panel({ title, note, right, icon, tone = 'bg-[linear-gradient(135deg,#60a5fa,#2563eb)]', children, className = '' }) {
    return (
        <section className={`min-w-0 p-4 max-[480px]:p-3 rounded-[16px] bg-[color:var(--c-surface)] border border-[color:var(--c-border)] [box-shadow:0_4px_18px_rgba(15,23,42,0.06)] transition-shadow hover:[box-shadow:0_8px_26px_rgba(15,23,42,0.10)] ${className}`}>
            <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0 flex items-center gap-2.5">
                    {icon && <span className={`shrink-0 w-8 h-8 rounded-[10px] text-white flex items-center justify-center [box-shadow:0_4px_10px_rgba(37,99,235,0.25)] ${tone}`}>{icon}</span>}
                    <div className="min-w-0">
                        <h3 className="m-0 text-[14px] leading-5 font-extrabold text-[color:var(--c-text)]">{title}</h3>
                        {note && <div className="text-[11.5px] text-[color:var(--c-muted)]">{note}</div>}
                    </div>
                </div>
                {right}
            </div>
            {children}
        </section>
    );
}

export const Empty = ({ children = 'No logins in this period.' }) => (
    <div className="py-8 text-center text-[12px] text-[color:var(--c-muted)]">{children}</div>
);

export function Legend({ items }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {items.map((i) => (
                <span key={i.label} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[color:var(--c-text-2)]">
                    <span className={`w-2.5 h-2.5 rounded-full ${i.bg}`} />{i.label}
                </span>
            ))}
        </div>
    );
}

const Gradients = () => (
    <defs>
        {['admin', 'manager', 'user', 'other'].map((k) => (
            <linearGradient key={k} id={`alg-${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ROLE_COLORS[k].grad[0]} />
                <stop offset="100%" stopColor={ROLE_COLORS[k].grad[1]} />
            </linearGradient>
        ))}
    </defs>
);

// logins per day, stacked by role, with a hover card. data = [{ day, admin, manager, user, other, total }]
export function StackedBars({ data }) {
    const [hover, setHover] = useState(null);
    const W = 640, H = 220, L = 30, R = 6, T = 10, B = 24;
    const innerW = W - L - R, innerH = H - T - B;
    const peak = Math.max(0, ...data.map((d) => d.total));
    if (!peak) return <Empty />;
    const step = niceStep(peak);
    const top = step * 4;
    const slot = innerW / data.length;
    const barW = Math.max(3, Math.min(34, slot * 0.64));
    const every = Math.ceil(data.length / 8);
    const y = (v) => T + innerH * (1 - v / top);
    const h = hover === null ? null : data[hover];
    const tipW = 112, tipH = 78;
    const tipX = h ? Math.min(W - R - tipW, Math.max(L, L + slot * (hover + 0.5) - tipW / 2)) : 0;
    const tipY = h ? Math.max(0, y(h.total) - tipH - 8) : 0;
    return (
        <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[480px] h-auto block" role="img" aria-label="Logins per day by role" onMouseLeave={() => setHover(null)}>
                <Gradients />
                {[0, 1, 2, 3, 4].map((i) => (
                    <g key={i}>
                        <line x1={L} x2={W - R} y1={y(step * i)} y2={y(step * i)} className={GRID} strokeWidth="1" strokeDasharray={i ? '3 4' : undefined} />
                        <text x={L - 6} y={y(step * i) + 3} textAnchor="end" fontSize="10" className={AXIS}>{step * i}</text>
                    </g>
                ))}
                {data.map((d, i) => {
                    const x = L + slot * i + (slot - barW) / 2;
                    const keys = ['user', 'manager', 'admin', 'other'].filter((k) => d[k] > 0);
                    let acc = 0;
                    const parts = keys.map((k, n) => {
                        const from = acc; acc += d[k];
                        const yTop = y(acc), height = Math.max(1.5, y(from) - yTop);
                        return n === keys.length - 1
                            ? <path key={k} d={roundTop(x, yTop, barW, height, 4)} fill={`url(#alg-${k})`} />
                            : <rect key={k} x={x} y={yTop} width={barW} height={height} fill={`url(#alg-${k})`} />;
                    });
                    const shown = (i % every === 0 || i === data.length - 1) && (i === data.length - 1 || data.length - 1 - i >= every / 2);
                    return (
                        <g key={d.day} className={hover !== null && hover !== i ? 'opacity-55' : ''}>
                            {hover === i && <rect x={L + slot * i} y={T} width={slot} height={innerH} rx="6" className="fill-[color:var(--c-surface-2)]" />}
                            {parts}
                            {shown && <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="10" className={hover === i ? 'fill-[color:var(--c-text)] font-bold' : AXIS}>{shortDay(d.day)}</text>}
                            <rect x={L + slot * i} y={T} width={slot} height={innerH} className="fill-transparent cursor-pointer" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
                        </g>
                    );
                })}
                {h && (
                    <g transform={`translate(${tipX},${tipY})`} className="pointer-events-none">
                        <rect width={tipW} height={tipH} rx="9" className="fill-[color:var(--c-text)]" opacity="0.94" />
                        <text x="10" y="16" fontSize="10.5" fontWeight="800" className="fill-[color:var(--c-surface)]">{shortDay(h.day)} · {h.total} login{h.total === 1 ? '' : 's'}</text>
                        {['admin', 'manager', 'user'].map((k, n) => (
                            <g key={k} transform={`translate(10,${30 + n * 16})`}>
                                <circle cx="4" cy="-3.5" r="3.5" fill={ROLE_COLORS[k].grad[1]} />
                                <text x="13" y="0" fontSize="10" className="fill-[color:var(--c-surface)]">{ROLE_COLORS[k].label}</text>
                                <text x={tipW - 20} y="0" fontSize="10" fontWeight="800" textAnchor="end" className="fill-[color:var(--c-surface)]">{h[k]}</text>
                            </g>
                        ))}
                    </g>
                )}
            </svg>
        </div>
    );
}

// the tiny line of the main number. values = numbers, oldest first
export function Sparkline({ values, stroke = 'stroke-[#2563eb]', fill = 'fill-[#2563eb]' }) {
    const max = Math.max(1, ...values);
    if (values.length < 2) return null;
    const W = 100, H = 32;
    const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 3 - (v / max) * (H - 8)]);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    return (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-[84px] h-8 block" aria-hidden="true">
            <path d={`${line}L${W},${H}L0,${H}Z`} className={`${fill} opacity-15`} />
            <path d={line} fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className={stroke} />
        </svg>
    );
}

// share of something, as a ring with the total in the middle (hover a part or a row to read it). items = [{ key, label, value, stroke, bg }]
export function Donut({ items, centre = 'logins' }) {
    const [hover, setHover] = useState(null);
    const total = items.reduce((a, i) => a + i.value, 0);
    if (!total) return <Empty />;
    const R = 38, C = 2 * Math.PI * R;
    const gap = items.filter((i) => i.value > 0).length > 1 ? 1.6 : 0;
    const on = items.find((i) => i.key === hover);
    let acc = 0;
    return (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3" onMouseLeave={() => setHover(null)}>
            <svg viewBox="0 0 100 100" className="w-[132px] h-[132px] shrink-0" role="img" aria-label="Share of logins by device">
                <circle cx="50" cy="50" r={R} fill="none" strokeWidth="12" className={GRID} />
                {items.filter((i) => i.value > 0).map((i) => {
                    const len = (i.value / total) * C;
                    const seg = (
                        <circle key={i.key} cx="50" cy="50" r={R} fill="none" strokeWidth={hover === i.key ? 15 : 12} strokeDasharray={`${Math.max(0.5, len - gap)} ${C - Math.max(0.5, len - gap)}`} strokeDashoffset={-acc} transform="rotate(-90 50 50)" className={`${i.stroke} cursor-pointer transition-all ${hover && hover !== i.key ? 'opacity-40' : ''}`} onMouseEnter={() => setHover(i.key)}>
                            <title>{`${i.label}: ${i.value} (${Math.round((i.value / total) * 100)}%)`}</title>
                        </circle>
                    );
                    acc += len;
                    return seg;
                })}
                <text x="50" y="49" textAnchor="middle" fontSize="17" fontWeight="800" className="fill-[color:var(--c-text)]">{num(on ? on.value : total)}</text>
                <text x="50" y="61" textAnchor="middle" fontSize="7" className={AXIS}>{on ? on.label : centre}</text>
            </svg>
            <ul className="m-0 p-0 list-none flex flex-col gap-1 min-w-[140px]">
                {items.map((i) => (
                    <li key={i.key} onMouseEnter={() => setHover(i.key)} className={`flex items-center gap-2 text-[12px] py-1 px-2 -mx-2 rounded-[8px] cursor-default ${hover === i.key ? 'bg-[color:var(--c-surface-2)]' : ''}`}>
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${i.bg}`} />
                        <span className="font-semibold text-[color:var(--c-text)]">{i.label}</span>
                        <span className="ml-auto font-extrabold text-[color:var(--c-text)]">{num(i.value)}</span>
                        <span className="w-9 text-right text-[11px] text-[color:var(--c-muted)]">{Math.round((i.value / total) * 100)}%</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

// weekday x hour of the day (India time): darker = more logins. heat = 7 rows (Mon..Sun) of 24 numbers
const LEVELS = ['opacity-20', 'opacity-35', 'opacity-55', 'opacity-80', 'opacity-100'];
export function Heatmap({ heat }) {
    const [hover, setHover] = useState(null);   // [day, hour]
    const peak = Math.max(0, ...heat.flat());
    if (!peak) return <Empty />;
    let best = [0, 0];
    heat.forEach((row, d) => row.forEach((v, h) => { if (v > heat[best[0]][best[1]]) best = [d, h]; }));
    const [sd, sh] = hover || best;
    const v = heat[sd][sh];
    const CELL = 15, LEFT = 26, TOP = 4;
    return (
        <div>
            <div className="overflow-x-auto">
                <svg viewBox={`0 0 ${LEFT + 24 * CELL} ${TOP + 7 * CELL + 14}`} className="w-full min-w-[420px] h-auto block" role="img" aria-label="Logins by weekday and hour" onMouseLeave={() => setHover(null)}>
                    {heat.map((row, d) => (
                        <g key={WEEKDAYS[d]}>
                            <text x={LEFT - 6} y={TOP + d * CELL + 10.5} textAnchor="end" fontSize="9" className={AXIS}>{WEEKDAYS[d]}</text>
                            {row.map((val, h) => (
                                <rect key={h} x={LEFT + h * CELL + 1} y={TOP + d * CELL + 1} width={CELL - 2.5} height={CELL - 2.5} rx="3.5"
                                    className={val ? `fill-[#2563eb] ${LEVELS[Math.min(4, Math.ceil((val / peak) * 5) - 1)]}` : 'fill-[color:var(--c-surface-2)]'}
                                    stroke={hover && hover[0] === d && hover[1] === h ? 'currentColor' : 'none'} strokeWidth="1.2" onMouseEnter={() => setHover([d, h])}>
                                    <title>{`${WEEKDAYS[d]} ${hh(h)}:00 - ${hh(h)}:59 · ${val} login${val === 1 ? '' : 's'}`}</title>
                                </rect>
                            ))}
                        </g>
                    ))}
                    {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => <text key={h} x={LEFT + h * CELL + CELL / 2} y={TOP + 7 * CELL + 10} textAnchor="middle" fontSize="8" className={AXIS}>{hh(h)}</text>)}
                </svg>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[color:var(--c-muted)]">
                <span>{hover ? '' : 'Busiest: '}<b className="text-[color:var(--c-text)]">{WEEKDAYS[sd]} {hh(sh)}:00 - {hh(sh)}:59</b> IST · {num(v)} login{v === 1 ? '' : 's'}</span>
                <span className="inline-flex items-center gap-1">Less{LEVELS.map((l) => <span key={l} className={`w-2.5 h-2.5 rounded-[3px] bg-[#2563eb] ${l}`} />)}More</span>
            </div>
        </div>
    );
}

// the people with the most logins, ranked. items = [{ key, name, sub, role, value, onClick }]
const MEDAL = ['bg-[linear-gradient(135deg,#fde047,#f59e0b)] text-[#78350f]', 'bg-[linear-gradient(135deg,#e5e7eb,#9ca3af)] text-[#374151]', 'bg-[linear-gradient(135deg,#fdba74,#c2410c)] text-white'];
export function Leaderboard({ items, empty }) {
    const max = Math.max(0, ...items.map((i) => i.value));
    if (!max) return <Empty>{empty}</Empty>;
    return (
        <ol className="m-0 p-0 list-none flex flex-col gap-1.5">
            {items.map((i, n) => (
                <li key={i.key}>
                    <button type="button" onClick={i.onClick} title={`Show only ${i.name}`} className="w-full flex items-center gap-2.5 p-1.5 rounded-[10px] border-none bg-transparent text-left cursor-pointer font-[inherit] hover:bg-[color:var(--c-surface-2)]">
                        <span className={`shrink-0 w-5 h-5 rounded-full text-[10.5px] font-extrabold flex items-center justify-center ${MEDAL[n] || 'bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)]'}`}>{n + 1}</span>
                        <span className={`shrink-0 w-8 h-8 rounded-[10px] text-white text-[13px] font-extrabold flex items-center justify-center ${(ROLE_COLORS[i.role] || ROLE_COLORS.other).avatar}`}>{initial({ name: i.name })}</span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-[12.5px] font-bold text-[color:var(--c-text)] truncate">{i.name}</span>
                            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1 block mt-1" aria-hidden="true">
                                <rect width="100" height="4" rx="2" className="fill-[color:var(--c-surface-2)]" />
                                <rect width={Math.max(3, (i.value / max) * 100)} height="4" rx="2" className={(ROLE_COLORS[i.role] || ROLE_COLORS.other).fill} />
                            </svg>
                        </span>
                        <span className="shrink-0 text-right">
                            <span className="block text-[14px] leading-4 font-extrabold text-[color:var(--c-text)]">{num(i.value)}</span>
                            <span className="block text-[10px] text-[color:var(--c-muted)]">logins</span>
                        </span>
                    </button>
                </li>
            ))}
        </ol>
    );
}

// a list of labelled bars; each row can be clicked to filter by it. items = [{ key, label, value, fill, onClick? }]
export function HBars({ items, empty }) {
    const max = Math.max(0, ...items.map((i) => i.value));
    if (!max) return <Empty>{empty}</Empty>;
    return (
        <div className="flex flex-col gap-2.5">
            {items.map((i) => {
                const inner = (
                    <>
                        <span className="flex items-baseline justify-between gap-2 mb-1">
                            <span className="min-w-0 truncate text-[12px] font-semibold text-[color:var(--c-text)]">{i.label}</span>
                            <span className="text-[12px] font-extrabold text-[color:var(--c-text)]">{num(i.value)}</span>
                        </span>
                        <svg viewBox="0 0 100 5" preserveAspectRatio="none" className="w-full h-1.5 block" aria-hidden="true">
                            <rect width="100" height="5" rx="2.5" className="fill-[color:var(--c-surface-2)]" />
                            <rect width={Math.max(2.5, (i.value / max) * 100)} height="5" rx="2.5" className={i.fill} />
                        </svg>
                    </>
                );
                return i.onClick ? (
                    <button key={i.key} type="button" onClick={i.onClick} title={`Filter by ${i.label}`} className="block w-full p-1 -m-1 rounded-[8px] border-none bg-transparent text-left cursor-pointer font-[inherit] hover:bg-[color:var(--c-surface-2)]">{inner}</button>
                ) : <div key={i.key}>{inner}</div>;
            })}
        </div>
    );
}

// a single percentage as a ring (the success rate of sign-ins). good = true paints it green
export function RingGauge({ percent, label, sub, tone = 'stroke-[#10b981]' }) {
    const R = 40, C = 2 * Math.PI * R;
    const p = Math.max(0, Math.min(100, percent));
    return (
        <div className="flex items-center gap-4">
            <svg viewBox="0 0 100 100" className="w-[104px] h-[104px] shrink-0" role="img" aria-label={`${label}: ${p}%`}>
                <circle cx="50" cy="50" r={R} fill="none" strokeWidth="10" className={GRID} />
                <circle cx="50" cy="50" r={R} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(p / 100) * C} ${C}`} transform="rotate(-90 50 50)" className={tone} />
                <text x="50" y="55" textAnchor="middle" fontSize="20" fontWeight="800" className="fill-[color:var(--c-text)]">{p}%</text>
            </svg>
            <div className="min-w-0">
                <div className="text-[13px] font-extrabold text-[color:var(--c-text)]">{label}</div>
                <div className="mt-1 text-[12px] leading-5 text-[color:var(--c-muted)]">{sub}</div>
            </div>
        </div>
    );
}
