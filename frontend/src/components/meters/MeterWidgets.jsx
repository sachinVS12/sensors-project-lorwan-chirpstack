import { useId } from 'react';
import { arcPath, fmt, fraction, polar, scaleLabels, toNum } from './meterMath';

// The meter library of the Meters page: 12 digital / LED widgets and 10 analogue gauges, all drawn as SVG (no images).
// Every widget gets { value, min, max, unit } and fills the box it is put in (keeps its own proportions).
// METERS at the bottom is the catalogue: key (saved with an assignment), name, category, default scale and the widget.

const SVG = 'w-full h-full';
const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif";
const MONO = "'Consolas', 'Courier New', monospace";

// blur filter that makes the lit parts glow (own id per widget, so two copies on one page do not clash)
function Glow({ id, std = 2.2 }) {
    return (
        <filter id={id} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation={std} result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
    );
}
const useGlowId = () => `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

// ticks on a circle / arc: the first `lit` of `count` ticks are on
function Ticks({ cx, cy, r1, r2, count, a0, a1, lit, onColor, offColor, width = 4, filter }) {
    const off = [];
    const on = [];
    for (let i = 0; i < count; i += 1) {
        const a = count === 1 ? a0 : a0 + ((a1 - a0) * i) / (count - 1);
        const [x1, y1] = polar(cx, cy, r1, a);
        const [x2, y2] = polar(cx, cy, r2, a);
        (i < lit ? on : off).push(<line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={width} strokeLinecap="round" stroke={i < lit ? onColor : offColor} />);
    }
    return <g>{off}<g filter={filter}>{on}</g></g>;
}

// horizontal / vertical LED segments: `lit` of `count` are on
function Segments({ x, y, w, h, count, lit, vertical, gap = 3, onColor, offColor, filter }) {
    const out = [];
    const size = ((vertical ? h : w) - gap * (count - 1)) / count;
    for (let i = 0; i < count; i += 1) {
        const on = i < lit;
        out.push(vertical
            ? <rect key={i} x={x} y={y + h - (i + 1) * size - i * gap} width={w} height={size} rx="1" fill={on ? onColor : offColor} filter={on ? filter : undefined} />
            : <rect key={i} x={x + i * (size + gap)} y={y} width={size} height={h} rx="1" fill={on ? onColor : offColor} filter={on ? filter : undefined} />);
    }
    return <g>{out}</g>;
}

// ───────────────────────── Digital / LED ─────────────────────────

function MiniGauge({ value, min, max, unit }) {
    const p = fraction(value, min, max);
    return (
        <svg viewBox="0 0 200 200" className={SVG}>
            <rect x="8" y="8" width="184" height="184" rx="12" fill="#020617" />
            <circle cx="100" cy="100" r="70" fill="none" stroke="#1e293b" strokeWidth="20" />
            {p > 0 && <path d={arcPath(100, 100, 70, 0, Math.max(2, p * 360))} fill="none" stroke="#84cc16" strokeWidth="20" strokeLinecap="round" />}
            <text x="100" y="108" textAnchor="middle" fontSize="30" fontWeight="800" fill="#84cc16" fontFamily={FONT}>{fmt(value, 0)}</text>
            <text x="100" y="126" textAnchor="middle" fontSize="12" fontWeight="700" fill="#84cc16" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

function DigitalThermometer({ value, min, max, unit }) {
    const glow = useGlowId();
    const n = 48;
    return (
        <svg viewBox="0 0 200 200" className={SVG}>
            <defs><Glow id={glow} /></defs>
            <rect x="8" y="8" width="184" height="184" rx="12" fill="#000" />
            <Ticks cx={100} cy={100} r1={70} r2={86} count={n} a0={0} a1={(360 * (n - 1)) / n} lit={Math.round(fraction(value, min, max) * n)} onColor="#ff2d95" offColor="#1e293b" width={4} filter={`url(#${glow})`} />
            <text x="100" y="108" textAnchor="middle" fontSize="28" fontWeight="800" fill="#22d3ee" fontFamily={MONO}>{fmt(value)}</text>
            <text x="100" y="126" textAnchor="middle" fontSize="11" fontWeight="700" fill="#22d3ee" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

function DigitalSpeedometer({ value, min, max, unit }) {
    return (
        <svg viewBox="0 0 300 150" className={SVG}>
            <rect x="10" y="10" width="280" height="130" rx="16" fill="#000" stroke="#1e293b" />
            <text x="150" y="70" textAnchor="middle" fontSize="46" fontWeight="800" fill="#22d3ee" fontFamily={MONO}>{fmt(value)}</text>
            <text x="150" y="92" textAnchor="middle" fontSize="13" fontWeight="700" fill="#22d3ee" fontFamily={FONT}>{unit}</text>
            <text x="30" y="122" fontSize="14" fontWeight="700" fill="#64748b" fontFamily={FONT}>{fmt(min, 0)}</text>
            <text x="270" y="122" textAnchor="end" fontSize="14" fontWeight="700" fill="#64748b" fontFamily={FONT}>{fmt(max, 0)}</text>
        </svg>
    );
}

function DigitalVerticalBar({ value, min, max, unit }) {
    const glow = useGlowId();
    const lit = Math.round(fraction(value, min, max) * 14);
    return (
        <svg viewBox="0 0 240 200" className={SVG}>
            <defs><Glow id={glow} std={1.6} /></defs>
            <rect x="8" y="8" width="224" height="184" rx="16" fill="#000" stroke="#1e293b" />
            <text x="120" y="40" textAnchor="middle" fontSize="26" fontWeight="800" fill="#22d3ee" fontFamily={MONO}>{fmt(value)}</text>
            <rect x="52" y="50" width="92" height="112" fill="#050816" stroke="#1e293b" />
            <Segments x={57} y={55} w={82} h={102} count={14} lit={lit} vertical gap={3} onColor="#ff2d95" offColor="#0f172a" filter={`url(#${glow})`} />
            <g fontSize="13" fontWeight="700" fill="#94a3b8" fontFamily={FONT}>
                <text x="162" y="68">{fmt(max, 0)}</text>
                <text x="162" y="112">{fmt((toNum(min) + toNum(max)) / 2, 0)}</text>
                <text x="162" y="158">{fmt(min, 0)}</text>
            </g>
            <text x="98" y="180" textAnchor="middle" fontSize="12" fontWeight="700" fill="#22d3ee" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

function DigitalHorizontalBar({ value, min, max, unit }) {
    const glow = useGlowId();
    const lit = Math.round(fraction(value, min, max) * 30);
    return (
        <svg viewBox="0 0 300 170" className={SVG}>
            <defs><Glow id={glow} std={1.6} /></defs>
            <rect x="8" y="8" width="284" height="154" rx="18" fill="#000" stroke="#1e293b" />
            <text x="150" y="58" textAnchor="middle" fontSize="38" fontWeight="800" fill="#22d3ee" fontFamily={MONO}>{fmt(value)}</text>
            <rect x="22" y="78" width="256" height="40" rx="4" fill="#050816" stroke="#1e293b" />
            <Segments x={27} y={83} w={246} h={30} count={30} lit={lit} gap={2} onColor="#ffb300" offColor="#0f172a" filter={`url(#${glow})`} />
            <g fontSize="13" fontWeight="700" fontFamily={FONT}>
                <text x="26" y="146" fill="#64748b">{fmt(min, 0)}</text>
                <text x="150" y="146" textAnchor="middle" fill="#22d3ee">{unit}</text>
                <text x="274" y="146" textAnchor="end" fill="#64748b">{fmt(max, 0)}</text>
            </g>
        </svg>
    );
}

function SimpleNeonGauge({ value, min, max, unit }) {
    const glow = useGlowId();
    const n = 40;
    return (
        <svg viewBox="0 0 200 200" className={SVG}>
            <defs><Glow id={glow} /></defs>
            <rect x="8" y="8" width="184" height="184" rx="12" fill="#000" />
            <Ticks cx={100} cy={100} r1={66} r2={84} count={n} a0={0} a1={(360 * (n - 1)) / n} lit={Math.round(fraction(value, min, max) * n)} onColor="#10e08a" offColor="#1e293b" width={5} filter={`url(#${glow})`} />
            <text x="100" y="108" textAnchor="middle" fontSize="26" fontWeight="800" fill="#10e08a" fontFamily={MONO}>{fmt(value)}</text>
            <text x="100" y="126" textAnchor="middle" fontSize="11" fontWeight="700" fill="#10e08a" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

function NeonGauge({ value, min, max, unit }) {
    const glow = useGlowId();
    const n = 30;
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <defs><Glow id={glow} /></defs>
            <rect x="8" y="8" width="284" height="184" rx="18" fill="#000" stroke="#1e293b" />
            <Ticks cx={150} cy={118} r1={78} r2={98} count={n} a0={-90} a1={90} lit={Math.round(fraction(value, min, max) * n)} onColor="#22d3ee" offColor="#1e293b" width={5} filter={`url(#${glow})`} />
            <text x="150" y="150" textAnchor="middle" fontSize="40" fontWeight="800" fill="#22d3ee" fontFamily={MONO}>{fmt(value)}</text>
            <text x="150" y="168" textAnchor="middle" fontSize="11" fontWeight="700" fill="#22d3ee" fontFamily={FONT}>{unit}</text>
            <text x="30" y="178" fontSize="13" fontWeight="700" fill="#64748b" fontFamily={FONT}>{fmt(min, 0)}</text>
            <text x="270" y="178" textAnchor="end" fontSize="13" fontWeight="700" fill="#64748b" fontFamily={FONT}>{fmt(max, 0)}</text>
        </svg>
    );
}

function LcdGauge({ value, min, max, unit }) {
    const n = 30;
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <rect x="8" y="8" width="284" height="184" rx="18" fill="#bab6a6" stroke="#8d8a7c" />
            <Ticks cx={150} cy={118} r1={72} r2={98} count={n} a0={-90} a1={90} lit={Math.round(fraction(value, min, max) * n)} onColor="#26261f" offColor="#a29f90" width={4} />
            <text x="150" y="146" textAnchor="middle" fontSize="42" fontWeight="800" fill="#26261f" fontFamily={MONO}>{fmt(value, 0)}</text>
            <text x="150" y="164" textAnchor="middle" fontSize="11" fontWeight="700" fill="#26261f" fontFamily={FONT}>{unit}</text>
            <text x="30" y="178" fontSize="13" fontWeight="700" fill="#3f3d33" fontFamily={FONT}>{fmt(min, 0)}</text>
            <text x="270" y="178" textAnchor="end" fontSize="13" fontWeight="700" fill="#3f3d33" fontFamily={FONT}>{fmt(max, 0)}</text>
        </svg>
    );
}

function CyberpunkHex({ value, min, max, unit }) {
    const glow = useGlowId();
    const p = fraction(value, min, max);
    return (
        <svg viewBox="0 0 260 270" className={SVG}>
            <defs><Glow id={glow} std={3} /></defs>
            <rect x="12" y="12" width="236" height="246" fill="#050518" stroke="#4a1d6b" />
            <g stroke="#d946ef" strokeWidth="3" fill="none">
                <path d="M12 34V12H34" /><path d="M226 12H248V34" /><path d="M12 236V258H34" /><path d="M226 258H248V236" />
            </g>
            <text x="28" y="48" fontSize="12" fontWeight="800" fill="#e879f9" fontFamily={MONO}>CYBERPUNK HEX CORE</text>
            <rect x="170" y="34" width="62" height="20" fill="#4a0d57" stroke="#d946ef" strokeWidth="0.8" />
            <text x="201" y="48" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff" fontFamily={MONO}>HEX-HUD</text>
            <line x1="28" y1="62" x2="232" y2="62" stroke="#4a1d6b" />
            <circle cx="130" cy="148" r="52" fill="none" stroke="#1e1b4b" strokeWidth="12" />
            {p > 0 && <path d={arcPath(130, 148, 52, 0, Math.max(2, p * 360))} fill="none" stroke="#d946ef" strokeWidth="12" strokeLinecap="round" filter={`url(#${glow})`} />}
            <text x="130" y="158" textAnchor="middle" fontSize="34" fontWeight="800" fill="#fff" fontFamily={FONT}>{fmt(value, 1)}</text>
            <text x="130" y="176" textAnchor="middle" fontSize="11" fontWeight="700" fill="#e879f9" fontFamily={FONT}>{unit}</text>
            <line x1="28" y1="226" x2="232" y2="226" stroke="#4a1d6b" />
            <g fontSize="10" fontWeight="700" fontFamily={MONO}>
                <text x="28" y="244" fill="#e879f9">MIN: {fmt(min, 0)}</text>
                <text x="130" y="244" textAnchor="middle" fill="#fff">{Math.round(p * 100)}%</text>
                <text x="232" y="244" textAnchor="end" fill="#e879f9">MAX: {fmt(max, 0)}</text>
            </g>
        </svg>
    );
}

function SciFiPlasmaCore({ value, min, max, unit }) {
    const glow = useGlowId();
    const p = fraction(value, min, max);
    const state = p > 0.9 ? 'CRITICAL' : p > 0.7 ? 'HIGH' : 'NORMAL';
    return (
        <svg viewBox="0 0 260 270" className={SVG}>
            <defs><Glow id={glow} std={4} /></defs>
            <rect x="12" y="12" width="236" height="246" fill="#05051a" stroke="#3b2a8f" />
            <text x="28" y="48" fontSize="12" fontWeight="800" fill="#c4b5fd" fontFamily={MONO}>SCI-FI PLASMA CORE</text>
            <rect x="172" y="34" width="58" height="20" fill="#241a5c" stroke="#6d4ce0" strokeWidth="0.8" />
            <text x="201" y="48" textAnchor="middle" fontSize="9" fontWeight="800" fill="#e9e5ff" fontFamily={MONO}>CORE-V9</text>
            <line x1="28" y1="62" x2="232" y2="62" stroke="#2a2170" />
            <circle cx="130" cy="146" r="60" fill="none" stroke="#3b1d80" strokeWidth="14" />
            {p > 0 && <path d={arcPath(130, 146, 60, 0, Math.max(2, p * 360))} fill="none" stroke="#a855f7" strokeWidth="14" strokeLinecap="round" filter={`url(#${glow})`} />}
            <circle cx="130" cy="146" r="44" fill="#2a1065" stroke="#5b34c4" strokeWidth="2" />
            <text x="130" y="154" textAnchor="middle" fontSize="30" fontWeight="800" fill="#d4d0ee" fontFamily={FONT}>{fmt(value, 0)}</text>
            <text x="130" y="171" textAnchor="middle" fontSize="11" fontWeight="700" fill="#a99ce6" fontFamily={FONT}>{unit}</text>
            <line x1="28" y1="226" x2="232" y2="226" stroke="#2a2170" />
            <text x="28" y="244" fontSize="10" fontWeight="700" fill="#7c5cf0" fontFamily={FONT}>STABILITY: {state}</text>
            <text x="232" y="244" textAnchor="end" fontSize="10" fontWeight="800" fill="#fff" fontFamily={FONT}>{Math.round(p * 100)}% CORE</text>
        </svg>
    );
}

// Vertical bar with a marker: the three scale lines are max / middle / min (`labels`), the marker line moves with the value
function MarkerBar({ value, min, max, unit, labels }) {
    const p = fraction(value, min, max);
    const mid = (toNum(min) + toNum(max)) / 2;
    const midName = labels[1];
    return (
        <svg viewBox="0 0 300 190" className={SVG}>
            <rect x="8" y="8" width="284" height="174" rx="16" fill="#111827" />
            <text x="150" y="50" textAnchor="middle" fontSize="32" fontWeight="800" fill="#22c55e" fontFamily={FONT}>{fmt(value)} {unit}</text>
            <line x1="22" y1="68" x2="278" y2="68" stroke="#1f2a3d" />
            <rect x="92" y="78" width="116" height="92" rx="18" fill="#0b1220" stroke="#1f2a3d" />
            <line x1="182" y1={150 - p * 62} x2="198" y2={150 - p * 62} stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
            <g fontSize="13" fontWeight="800" fontFamily={FONT}>
                <text x="124" y="102" textAnchor="end" fill="#e2e8f0">{fmt(max, 0)}</text>
                <text x="124" y="125" textAnchor="end" fill={midName === 'IDLE' ? '#38bdf8' : '#e2e8f0'}>{fmt(mid, 0)}</text>
                <text x="124" y="148" textAnchor="end" fill="#e2e8f0">{fmt(min, 0)}</text>
            </g>
            <g fontSize="11" fontWeight="800" fontFamily={FONT}>
                <text x="140" y="101" fill="#64748b">{labels[0]}</text>
                <text x="140" y="124" fill={midName === 'IDLE' ? '#fbbf24' : '#64748b'}>{midName}</text>
                <text x="140" y="147" fill="#64748b">{labels[2]}</text>
            </g>
        </svg>
    );
}
const VerticalBarIdle = (props) => <MarkerBar {...props} labels={['MAX', 'IDLE', 'MIN']} />;
const VerticalBarNormal = (props) => <MarkerBar {...props} labels={['MAX', 'MID', 'MIN']} />;

// ───────────────────────── Analogue gauges ─────────────────────────

// Round dial with a bezel: scale arc from `start` to `end` degrees (0 = up), coloured bands, ticks, labels, needle and a read-out box.
function Radial({ value, min, max, unit, dark, bezel, bands, count, needle, hub, hubStroke, tick, text, boxText, boxDark, title, start = -135, end = 135 }) {
    const cx = 150;
    const cy = 100;
    const ang = (f) => start + (end - start) * f;
    const p = fraction(value, min, max);
    const labels = scaleLabels(toNum(min), toNum(max), count);
    const ticks = [];
    const names = [];
    const steps = count - 1;
    for (let i = 0; i <= steps; i += 1) {
        const a = ang(i / steps);
        const [x1, y1] = polar(cx, cy, 70, a);
        const [x2, y2] = polar(cx, cy, 82, a);
        ticks.push(<line key={`M${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={tick} strokeWidth="2" />);
        const [tx, ty] = polar(cx, cy, 58, a);
        names.push(<text key={`L${i}`} x={tx} y={ty + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill={text} fontFamily={FONT}>{labels[i]}</text>);
        if (i < steps) {
            for (let k = 1; k < 5; k += 1) {
                const am = ang((i + k / 5) / steps);
                const [mx1, my1] = polar(cx, cy, 76, am);
                const [mx2, my2] = polar(cx, cy, 82, am);
                ticks.push(<line key={`m${i}-${k}`} x1={mx1} y1={my1} x2={mx2} y2={my2} stroke={tick} strokeWidth="0.8" />);
            }
        }
    }
    const needleAngle = ang(p);
    const [nx, ny] = polar(cx, cy, 60, needleAngle);
    const [tx, ty] = polar(cx, cy, 12, needleAngle + 180);
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <circle cx={cx} cy={cy} r="96" fill={bezel.fill} stroke={bezel.stroke} strokeWidth={bezel.width} />
            <circle cx={cx} cy={cy} r="86" fill={dark ? '#0b1224' : '#fff'} stroke={dark ? '#1e293b' : '#e2e8f0'} />
            {bands.filter((b) => b.to > b.from).map((b, i) => (
                <path key={i} d={arcPath(cx, cy, b.r || 74, ang(b.from), ang(b.to))} fill="none" stroke={b.color} strokeWidth={b.width || 12} />
            ))}
            {ticks}
            {names}
            {title && <text x={cx} y={cy - 30} textAnchor="middle" fontSize="8" fontWeight="800" fill={text} fontFamily={FONT}>{title}</text>}
            <text x={cx} y={cy + 26} textAnchor="middle" fontSize="7" fontWeight="700" fill={text} fontFamily={FONT}>{unit}</text>
            <line x1={tx} y1={ty} x2={nx} y2={ny} stroke={needle} strokeWidth="5" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r="7" fill={hub} stroke={hubStroke} strokeWidth="2" />
            <rect x={cx - 24} y={cy + 38} width="48" height="22" rx="2" fill={boxDark ? '#0b1224' : '#f1f5f9'} stroke={boxDark ? '#f59e0b' : '#cbd5e1'} />
            <text x={cx} y={cy + 54} textAnchor="middle" fontSize="13" fontWeight="800" fill={boxDark ? '#f59e0b' : '#1e293b'} fontFamily={FONT}>{boxText}</text>
        </svg>
    );
}
const LIGHT_BEZEL = { fill: '#e5e9f0', stroke: '#cbd5e1', width: 2 };
const pad3 = (v) => (toNum(v) === null ? '---' : String(Math.round(Math.abs(toNum(v)))).padStart(3, '0'));

function TempRadialGauge(props) {
    const zero = fraction(0, props.min, props.max);
    const bands = [{ from: 0, to: zero, color: '#bfdbfe', width: 16 }, { from: zero, to: 1, color: '#fecaca', width: 16 }];
    return <Radial {...props} bezel={LIGHT_BEZEL} bands={bands} count={7} needle="#dc2626" hub="#dc2626" hubStroke="#fff" tick="#334155" text="#334155" boxText={fmt(props.value, 1)} />;
}

function SpeedGauge(props) {
    const bands = [{ from: 0, to: 0.55, color: '#fde68a', r: 50, width: 16 }, { from: 0.55, to: 1, color: '#fb923c', r: 76, width: 8 }];
    return <Radial {...props} bezel={LIGHT_BEZEL} bands={bands} count={10} needle="#ea580c" hub="#fff" hubStroke="#f97316" tick="#334155" text="#334155" boxText={pad3(props.value)} />;
}

function RadialGauge(props) {
    const bands = [{ from: 0.6, to: 1, color: '#fb923c', r: 76, width: 10 }];
    return <Radial {...props} bezel={LIGHT_BEZEL} bands={bands} count={6} needle="#ff4d00" hub="#ff4d00" hubStroke="#fff" tick="#334155" text="#334155" boxText={pad3(props.value)} />;
}

function SubmarineDepth(props) {
    const bands = [{ from: 0.83, to: 1, color: '#dc2626', r: 76, width: 10 }];
    return (
        <Radial {...props} dark bezel={{ fill: '#0b1224', stroke: '#c2610c', width: 7 }} bands={bands} count={7} needle="#fbbf24" hub="#f97316" hubStroke="#0b1224"
            tick="#f59e0b" text="#f59e0b" title="DEPTH" boxDark boxText={`${fmt(props.value, 0)}${props.unit || ''}`} />
    );
}

function HalfDial(props) {
    const bands = [{ from: 0, to: 0.6, color: '#16a34a', r: 74, width: 8 }, { from: 0.6, to: 0.85, color: '#f59e0b', r: 74, width: 8 }, { from: 0.85, to: 1, color: '#dc2626', r: 74, width: 8 }];
    return (
        <Radial {...props} dark start={-90} end={90} bezel={{ fill: '#1f2937', stroke: '#334155', width: 3 }} bands={bands} count={6} needle="#38bdf8" hub="#38bdf8" hubStroke="#0b1224"
            tick="#94a3b8" text="#cbd5e1" boxDark={false} boxText={fmt(props.value, 1)} />
    );
}

function ThermometerScale({ value, min, max, unit }) {
    const p = fraction(value, min, max);
    const zero = fraction(0, min, max);
    const grad = useGlowId();
    const labels = scaleLabels(toNum(min), toNum(max), 9);
    const x0 = 30;
    const w = 240;
    const row = (y) => (
        <g>
            {labels.map((l, i) => <text key={i} x={x0 + (w * i) / 8} y={y} textAnchor="middle" fontSize="11" fontWeight="800" fill="#e2e8f0" fontFamily={FONT}>{l}</text>)}
        </g>
    );
    return (
        <svg viewBox="0 0 300 180" className={SVG}>
            <defs>
                <linearGradient id={grad} x1="0" x2="1" y1="0" y2="0">
                    <stop offset="0" stopColor="#00b8ff" /><stop offset={Math.max(0.01, zero)} stopColor="#c9d4e0" /><stop offset="1" stopColor="#ff4d6d" />
                </linearGradient>
            </defs>
            <rect x="8" y="8" width="284" height="164" rx="14" fill="#0f172a" />
            <text x="150" y="28" textAnchor="middle" fontSize="12" fontWeight="700" fill="#e2e8f0" fontFamily={FONT}>Temperature, {unit}</text>
            {row(50)}
            <rect x={x0} y="58" width={w} height="14" rx="4" fill={`url(#${grad})`} />
            <rect x={x0} y="82" width={w} height="26" rx="4" fill="#0b1220" stroke="#1e293b" />
            <rect x={x0} y="82" width={Math.max(2, w * p)} height="26" rx="4" fill="#ff2457" />
            <rect x={x0 + w * p - 1} y="80" width="3" height="30" fill="#fff" />
            <circle cx={x0 + 4} cy="95" r="14" fill="#0f172a" stroke="#0ea5e9" strokeWidth="3" />
            <circle cx={x0 + 4} cy="95" r="9" fill="#0ea5e9" />
            <rect x={x0} y="118" width={w} height="14" rx="4" fill={`url(#${grad})`} />
            {row(152)}
        </svg>
    );
}

function Compass({ value }) {
    const cx = 150;
    const cy = 100;
    const heading = toNum(value) === null ? 0 : toNum(value);
    const marks = [];
    for (let a = 0; a < 360; a += 10) {
        const major = a % 45 === 0;
        const [x1, y1] = polar(cx, cy, major ? 74 : 80, a);
        const [x2, y2] = polar(cx, cy, 86, a);
        marks.push(<line key={a} x1={x1} y1={y1} x2={x2} y2={y2} stroke={major ? '#e2e8f0' : '#475569'} strokeWidth={major ? 2.4 : 1} />);
    }
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const [nx, ny] = polar(cx, cy, 64, heading);
    const [tx, ty] = polar(cx, cy, 56, heading + 180);
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <circle cx={cx} cy={cy} r="96" fill="#0a1020" stroke="#1e293b" strokeWidth="5" />
            <circle cx={cx} cy={cy} r="88" fill="#050816" />
            {marks}
            {names.map((n, i) => {
                const [x, y] = polar(cx, cy, 62, i * 45);
                return <text key={n} x={x} y={y + 3} textAnchor="middle" fontSize={i % 2 === 0 ? 11 : 8} fontWeight="800" fill={i % 2 === 0 ? '#fff' : '#64748b'} fontFamily={FONT}>{n}</text>;
            })}
            <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" />
            <line x1={cx} y1={cy} x2={tx} y2={ty} stroke="#f43f5e" strokeWidth="6" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r="7" fill="#fff" />
        </svg>
    );
}

function VintageVuMeter({ value, min, max, unit }) {
    const px = 150;
    const py = 170;
    const a = (f) => -48 + 96 * f;
    const p = fraction(value, min, max);
    const marks = [['-20', 0], ['-10', 0.3], ['-5', 0.52], ['0', 0.72], ['+1', 0.8], ['+2', 0.88], ['+3', 0.96]];
    const [nx, ny] = polar(px, py, 112, a(p));
    const v = toNum(value);
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <rect x="8" y="8" width="284" height="184" rx="10" fill="#fef9e1" stroke="#d6c98a" />
            <path d={arcPath(px, py, 100, a(0), a(0.72))} fill="none" stroke="#111827" strokeWidth="2.4" />
            <path d={arcPath(px, py, 100, a(0.72), a(1))} fill="none" stroke="#dc2626" strokeWidth="6" />
            {marks.map(([t, f]) => {
                const [x1, y1] = polar(px, py, 96, a(f));
                const [x2, y2] = polar(px, py, 106, a(f));
                const [lx, ly] = polar(px, py, 117, a(f));
                return (
                    <g key={t}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={f >= 0.72 ? '#dc2626' : '#111827'} strokeWidth="2" />
                        <text x={lx} y={ly} textAnchor="middle" fontSize="9" fontWeight="800" fill={f >= 0.72 ? '#dc2626' : '#111827'} fontFamily={FONT}>{t}</text>
                    </g>
                );
            })}
            <text x={px} y="112" textAnchor="middle" fontSize="15" fontWeight="500" fill="#374151" fontFamily={FONT}>VU</text>
            <text x={px} y="128" textAnchor="middle" fontSize="9" fontWeight="800" fill="#b45309" fontFamily={FONT}>{unit}</text>
            <line x1={px} y1={py} x2={nx} y2={ny} stroke="#111827" strokeWidth="2" />
            <circle cx={px} cy={py} r="14" fill="#111827" stroke="#c2610c" strokeWidth="3" />
            <rect x="196" y="150" width="84" height="22" fill="#fef08a" stroke="#eab308" />
            <text x="238" y="165" textAnchor="middle" fontSize="12" fontWeight="800" fill="#111827" fontFamily={FONT}>{v === null ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`} {unit}</text>
        </svg>
    );
}

function BatteryCell({ value, min, max, unit }) {
    const glow = useGlowId();
    const lit = Math.ceil(fraction(value, min, max) * 5 - 1e-9);
    const cells = [0, 1, 2, 3, 4];
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <defs><Glow id={glow} std={3} /></defs>
            <rect x="8" y="8" width="284" height="184" rx="16" fill="#020617" stroke="#1e293b" />
            <rect x="128" y="44" width="44" height="9" rx="3" fill="#475569" />
            <rect x="58" y="54" width="184" height="78" rx="9" fill="#0f172a" stroke="#334155" strokeWidth="3" />
            {cells.map((i) => (
                <rect key={i} x={68 + i * 34} y="64" width="28" height="58" rx="3" fill={i < lit ? '#ff9f0a' : '#17202f'} filter={i < lit ? `url(#${glow})` : undefined} />
            ))}
            <text x="140" y="172" textAnchor="middle" fontSize="34" fontWeight="800" fill="#fff" fontFamily={FONT}>{fmt(value, 0)}</text>
            <text x="172" y="172" fontSize="14" fontWeight="700" fill="#94a3b8" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

function GlassThermometer({ value, min, max, unit }) {
    const p = fraction(value, min, max);
    const labels = scaleLabels(toNum(min), toNum(max), 7).reverse();
    const top = 22;
    const bottom = 146;
    return (
        <svg viewBox="0 0 300 200" className={SVG}>
            <rect x="8" y="8" width="284" height="184" rx="14" fill="#111827" />
            {labels.map((l, i) => <text key={i} x="92" y={top + 4 + ((bottom - top) * i) / 6} textAnchor="end" fontSize="11" fontWeight="700" fill="#94a3b8" fontFamily={FONT}>{l}°</text>)}
            <rect x="102" y="16" width="24" height="140" rx="12" fill="#0b1220" stroke="#334155" strokeWidth="2" />
            <rect x="108" y={bottom - (bottom - top) * p} width="12" height={(bottom - top) * p + 8} fill="#f43f5e" />
            <circle cx="114" cy="166" r="20" fill="#e11d48" stroke="#334155" strokeWidth="3" />
            <circle cx="108" cy="160" r="5" fill="#fda4af" />
            <text x="156" y="104" fontSize="32" fontWeight="800" fill="#fff" fontFamily={FONT}>{fmt(value, 1)}</text>
            <text x="156" y="124" fontSize="13" fontWeight="800" fill="#fb7185" fontFamily={FONT}>{unit}</text>
        </svg>
    );
}

// ───────────────────────── Catalogue ─────────────────────────

export const CATEGORIES = {
    digital: { label: 'DIGITAL', footer: 'Digital / LED', tab: 'Digital & LED', description: 'Industrial IoT visualization component for real-time telemetry parameters.' },
    analogue: { label: 'ANALOGUE', footer: 'Analogue Gauge', tab: 'Analogue Gauges', description: 'Analogue-style gauge for real-time telemetry parameters.' },
};

const d = (min, max, unit) => ({ min, max, unit });
export const METERS = [
    { key: 'MINI_GAUGE', name: 'Mini gauge', category: 'digital', Component: MiniGauge, defaults: d(0, 100, '°C') },
    { key: 'DIGITAL_THERMOMETER_360', name: 'Digital thermometer', category: 'digital', Component: DigitalThermometer, defaults: d(0, 100, '°C') },
    { key: 'DIGITAL_SPEEDOMETER_ARC', name: 'Digital speedometer', category: 'digital', Component: DigitalSpeedometer, defaults: d(0, 100, '°C') },
    { key: 'DIGITAL_VERTICAL_BAR', name: 'Digital vertical bar', category: 'digital', Component: DigitalVerticalBar, defaults: d(-60, 60, '°C') },
    { key: 'DIGITAL_HORIZONTAL_BAR', name: 'Digital horizontal bar', category: 'digital', Component: DigitalHorizontalBar, defaults: d(0, 180, '°C') },
    { key: 'SIMPLE_NEON_GAUGE', name: 'Simple neon gauge', category: 'digital', Component: SimpleNeonGauge, defaults: d(0, 100, '°C') },
    { key: 'NEON_GAUGE_ARC', name: 'Neon gauge', category: 'digital', Component: NeonGauge, defaults: d(0, 100, '°C') },
    { key: 'LCD_GAUGE_ARC', name: 'LCD gauge', category: 'digital', Component: LcdGauge, defaults: d(0, 180, '°C') },
    { key: 'CYBERPUNK_HEX', name: 'Cyberpunk Hex Core', category: 'digital', Component: CyberpunkHex, defaults: d(0, 100, '°C') },
    { key: 'SCIFI_ENERGY_CORE', name: 'Sci-Fi Plasma Core', category: 'digital', Component: SciFiPlasmaCore, defaults: d(0, 100, '°C') },
    { key: 'VERTICAL_BAR_IDLE', name: 'Vertical Bar (Min / Max / Idle)', category: 'digital', Component: VerticalBarIdle, defaults: d(-140, 140, '°C') },
    { key: 'VERTICAL_BAR_NORMAL', name: 'Vertical Bar (Min / Max)', category: 'digital', Component: VerticalBarNormal, defaults: d(0, 100, '°C') },
    { key: 'ANALOGUE_TEMP_GAUGE', name: 'Temperature radial gauge', category: 'analogue', Component: TempRadialGauge, defaults: d(-60, 60, '°C') },
    { key: 'ANALOGUE_THERMOMETER_SCALE', name: 'Thermometer scale', category: 'analogue', Component: ThermometerScale, defaults: d(-60, 100, '°C') },
    { key: 'ANALOGUE_SPEED_GAUGE', name: 'Speed gauge', category: 'analogue', Component: SpeedGauge, defaults: d(0, 180, '°C') },
    { key: 'ANALOGUE_RADIAL_GAUGE', name: 'Radial gauge', category: 'analogue', Component: RadialGauge, defaults: d(-100, 100, '°C') },
    { key: 'ANALOGUE_COMPASS', name: 'Compass', category: 'analogue', Component: Compass, defaults: d(0, 360, '°') },
    { key: 'RETRO_VU_METER', name: 'Vintage Stereo VU Meter', category: 'analogue', Component: VintageVuMeter, defaults: d(0, 100, '°C') },
    { key: 'SUBMARINE_DEPTH', name: 'Submarine Depth Gauge', category: 'analogue', Component: SubmarineDepth, defaults: d(0, 600, 'm') },
    { key: 'BATTERY_LEVEL', name: 'Battery Power Cell', category: 'analogue', Component: BatteryCell, defaults: d(0, 100, '%') },
    { key: 'LINEAR_THERMOMETER_V', name: 'Vertical Glass Thermometer', category: 'analogue', Component: GlassThermometer, defaults: d(-20, 100, '°C') },
    { key: 'ANALOGUE_HALF_DIAL', name: 'Half dial gauge', category: 'analogue', Component: HalfDial, defaults: d(0, 100, '°C') },
];

export const meterByKey = (key) => METERS.find((m) => m.key === key) || null;

// one meter drawn with a value (the box that holds it decides the size)
export function MeterPreview({ meter, value, min, max, unit }) {
    const { Component } = meter;
    const sc = meter.defaults;
    return <Component value={value} min={min ?? sc.min} max={max ?? sc.max} unit={unit ?? sc.unit} />;
}
