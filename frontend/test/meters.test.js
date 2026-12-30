// Meter helpers of the Meters page. Run: node test/meters.test.js
import assert from 'node:assert';
import { arcPath, fmt, fraction, polar, scaleLabels, toNum } from '../src/components/meters/meterMath.js';

assert.strictEqual(toNum('12.5'), 12.5); assert.strictEqual(toNum(''), null); assert.strictEqual(toNum(null), null); assert.strictEqual(toNum('abc'), null); assert.strictEqual(toNum(undefined), null);
assert.strictEqual(fraction(45, 0, 100), 0.45); assert.strictEqual(fraction(-5, 0, 100), 0); assert.strictEqual(fraction(500, 0, 100), 1);
assert.strictEqual(fraction(45, 10, 10), 0, 'a broken scale never divides by zero'); assert.strictEqual(fraction(null, 0, 100), 0); assert.strictEqual(fraction(0, -60, 60), 0.5);
assert.strictEqual(fmt(45), '45.00'); assert.strictEqual(fmt(45, 0), '45'); assert.strictEqual(fmt(null), '--'); assert.strictEqual(fmt('x'), '--');
assert.deepStrictEqual(polar(100, 100, 50, 0), [100, 50], '0 degrees is straight up');
assert.deepStrictEqual(polar(100, 100, 50, 90), [150, 100], '90 degrees is to the right');
assert.ok(/^M100 50A50 50 0 0 1 150 100$/.test(arcPath(100, 100, 50, 0, 90)), 'quarter arc');
assert.ok(/ 0 1 1 /.test(arcPath(100, 100, 50, 0, 270)), 'a big arc sets the large-arc flag');
assert.ok(!arcPath(100, 100, 50, 0, 360).includes('NaN'), 'a full circle is a valid path');
assert.deepStrictEqual(scaleLabels(-60, 60, 7), [-60, -40, -20, 0, 20, 40, 60]);
assert.deepStrictEqual(scaleLabels(0, 180, 10), [0, 20, 40, 60, 80, 100, 120, 140, 160, 180]);
assert.deepStrictEqual(scaleLabels(0, 600, 7), [0, 100, 200, 300, 400, 500, 600]);
console.log('meters: all checks passed');
