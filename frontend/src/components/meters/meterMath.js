// Small pure helpers shared by the meter widgets (no React, so they are easy to test).

// a value as a finite number, or null when there is none (empty, text, NaN)
export const toNum = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

// where the value sits between min and max: 0 .. 1 (0 for no value or a broken scale)
export const fraction = (v, min, max) => {
    const n = toNum(v);
    const lo = toNum(min);
    const hi = toNum(max);
    if (n === null || lo === null || hi === null || hi <= lo) return 0;
    return Math.min(1, Math.max(0, (n - lo) / (hi - lo)));
};

// the number as text with d decimals; "--" when there is no value
export const fmt = (v, d = 2) => {
    const n = toNum(v);
    return n === null ? '--' : n.toFixed(d);
};

// point on a circle: angle in degrees, 0 = top, clockwise
export const polar = (cx, cy, r, deg) => {
    const t = ((deg - 90) * Math.PI) / 180;
    return [+(cx + r * Math.cos(t)).toFixed(2), +(cy + r * Math.sin(t)).toFixed(2)];
};

// SVG path of an arc between two angles (degrees, 0 = top, clockwise)
export const arcPath = (cx, cy, r, a0, a1) => {
    const end = Math.abs(a1 - a0) >= 360 ? a0 + (a1 >= a0 ? 359.99 : -359.99) : a1;
    const [x0, y0] = polar(cx, cy, r, a0);
    const [x1, y1] = polar(cx, cy, r, end);
    return `M${x0} ${y0}A${r} ${r} 0 ${Math.abs(end - a0) > 180 ? 1 : 0} ${end >= a0 ? 1 : 0} ${x1} ${y1}`;
};

// n evenly spaced numbers from lo to hi (both included), rounded for a scale label
export const scaleLabels = (lo, hi, n) =>
    Array.from({ length: n }, (_, i) => {
        const v = lo + ((hi - lo) * i) / Math.max(1, n - 1);
        return Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v) : +v.toFixed(1);
    });
