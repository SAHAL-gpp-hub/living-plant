'use strict';
/**
 * predict.test.js — unit tests for predict.js using node:test (built-in, Node 18+)
 *
 * Run: npm test  (from the server/ directory)
 *      node --test test/predict.test.js
 *
 * Test cases:
 *   1. Too few readings → null
 *   2. Falling soil → positive hours
 *   3. Flat/stable soil → null
 *   4. Rising soil → null
 *   5. All readings older than 1 hour → null
 */

const { test } = require('node:test');
const assert   = require('node:assert/strict');
const { predictDryTime } = require('../src/predict.js');

/**
 * Build a synthetic readings array.
 * @param {number} startSoil     — soil % at the first reading
 * @param {number} slopePerMin   — % change per minute (negative = drying)
 * @param {number} count         — number of data points
 * @param {number} intervalMin   — minutes between each reading
 * @param {number} [endOffsetMs] — how many ms ago the LAST reading is (default: 0 = now)
 */
function makeReadings(startSoil, slopePerMin, count, intervalMin = 2, endOffsetMs = 0) {
  const now = Date.now() - endOffsetMs;
  return Array.from({ length: count }, (_, i) => ({
    // Build from last reading backwards so index 0 is oldest
    ts:   now - (count - 1 - i) * intervalMin * 60000,
    soil: startSoil + slopePerMin * (i * intervalMin),
  }));
}

// ── Test 1: too few data points ──────────────────────────────────────────────
test('returns null for null, empty, or fewer than 3 readings', () => {
  assert.strictEqual(predictDryTime(null),  null, 'null input');
  assert.strictEqual(predictDryTime([]),    null, 'empty array');

  const one = [{ ts: Date.now(), soil: 50 }];
  assert.strictEqual(predictDryTime(one),  null, 'single reading');

  const two = [
    { ts: Date.now() - 60000, soil: 55 },
    { ts: Date.now(),          soil: 54 },
  ];
  assert.strictEqual(predictDryTime(two),  null, 'two readings');
});

// ── Test 2: falling soil returns a positive hours estimate ───────────────────
test('returns positive hours when soil is falling toward 30%', () => {
  // Starting at 80%, falling 0.5%/min → soil hits 30% in 100 min ≈ 1.67 h.
  // Use 15 readings spaced 2 min apart (28 min span — well within 1-hour window).
  // At the last reading: soil = 80 - 0.5*28 = 66% (plenty of headroom to 30%).
  const readings = makeReadings(80, -0.5, 15, 2);
  const result   = predictDryTime(readings);

  assert.ok(result !== null,      'should return a number, not null');
  assert.ok(typeof result === 'number', 'result should be a number');
  assert.ok(result > 0,           `hours should be positive, got ${result}`);
  // At 0.5%/min from ~66%, we need ~72 min more = ~1.2 h. Allow generous margin.
  assert.ok(result > 0.5 && result < 3.5, `expected ~1-2 h, got ${result} h`);
});

// ── Test 3: stable / flat soil ───────────────────────────────────────────────
test('returns null for stable (flat) soil', () => {
  // Slope = 0, no dry event possible
  const readings = makeReadings(55, 0, 20, 3);
  assert.strictEqual(predictDryTime(readings), null, 'flat slope should yield null');
});

// ── Test 4: rising soil ──────────────────────────────────────────────────────
test('returns null for rising soil (pump just ran)', () => {
  // Slope = +0.3%/min — soil is being replenished
  const readings = makeReadings(40, 0.3, 20, 3);
  assert.strictEqual(predictDryTime(readings), null, 'rising slope should yield null');
});

// ── Test 5: all readings older than 1 hour ───────────────────────────────────
test('returns null when all readings are older than 1 hour', () => {
  // End of the synthetic series is 2 h ago → all readings outside the 1-h window
  const readings = makeReadings(60, -0.5, 20, 3, 2 * 60 * 60 * 1000);
  assert.strictEqual(predictDryTime(readings), null, 'stale data should yield null');
});

// ── Test 6: enough points but spanning under 10 minutes returns null ─────────
test('enough points but spanning under 10 minutes returns null', () => {
  // 15 readings spaced 30 seconds (0.5 min) apart → span = 14 * 0.5 = 7 minutes (< 10 min)
  const readings = makeReadings(70, -0.5, 15, 0.5);
  assert.strictEqual(predictDryTime(readings), null, '15 readings spanning 7 min (< 10 min) should yield null');
});

// ── Test 7: 10+ points over 30 minutes falling gives a sensible hours value ───
test('10+ points over 30 minutes falling gives a sensible hours value', () => {
  // 16 readings spaced 2 minutes apart → span = 15 * 2 = 30 minutes
  // Starting at 75%, falling 0.5%/min.
  // At the 16th reading (30 min in): soil is at 75 - 0.5*30 = 60%.
  // Crossing 30% needs (60 - 30) / 0.5 = 60 minutes = 1.0 hour.
  const readings = makeReadings(75, -0.5, 16, 2);
  const result   = predictDryTime(readings);

  assert.ok(result !== null,            'should return a number, not null');
  assert.ok(typeof result === 'number', 'result should be a number');
  assert.ok(result > 0,                 `hours should be positive, got ${result}`);
  assert.ok(result >= 0.8 && result <= 1.2, `expected ~1.0 h, got ${result} h`);
});
