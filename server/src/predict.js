'use strict';
/**
 * predict.js — linear regression over recent soil readings.
 *
 * Exported as a pure function (no I/O, no side-effects) so it can be
 * unit-tested without any server infrastructure.
 *
 * Algorithm:
 *   1. Filter readings to the last hour only.
 *   2. Fit a least-squares line: soil% = slope * time + intercept
 *   3. If slope >= 0 (stable or rising), return null.
 *   4. Solve for time when soil = 30%; return hours from now.
 *
 * @param {Array<{ts: number, soil: number}>} readings
 *   Array of objects with `ts` (Unix ms epoch) and `soil` (0-100 percent).
 * @returns {number|null}
 *   Hours until soil drops below 30%, or null if soil is stable/rising,
 *   insufficient data, or already below 30%.
 */
function predictDryTime(readings) {
  // Need at least 3 points for a meaningful regression
  if (!readings || readings.length < 3) return null;

  const now = Date.now();
  const ONE_HOUR_MS = 60 * 60 * 1000;

  // Only consider readings from the last hour (older data is too stale)
  const recent = readings.filter(r => (now - r.ts) <= ONE_HOUR_MS);
  if (recent.length < 3) return null;

  // Express time as minutes from the first reading in the window.
  // This keeps numbers small and avoids floating-point precision issues.
  const t0 = recent[0].ts;
  const xs = recent.map(r => (r.ts - t0) / 60000); // minutes
  const ys = recent.map(r => r.soil);
  const n  = xs.length;

  const sumX  = xs.reduce((a, b) => a + b, 0);
  const sumY  = ys.reduce((a, b) => a + b, 0);
  const sumXY = xs.reduce((s, x, i) => s + x * ys[i], 0);
  const sumX2 = xs.reduce((s, x) => s + x * x, 0);

  const denom = n * sumX2 - sumX * sumX;
  // Degenerate case: all readings at the same timestamp
  if (Math.abs(denom) < 1e-9) return null;

  // Least-squares slope (% per minute) and intercept
  const slope     = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // Stable or rising soil — no dry event predicted
  if (slope >= 0) return null;

  // Project the line to the current moment to get current estimated soil %
  const xNow    = (now - t0) / 60000;
  const soilNow = slope * xNow + intercept;

  // Find x (minutes from t0) when the line crosses 30%
  // 30 = slope * xDry + intercept  →  xDry = (30 - intercept) / slope
  const xDry       = (30 - intercept) / slope;
  const minutesLeft = xDry - xNow;

  // If we're already past the dry threshold (in regression terms), return null
  if (minutesLeft <= 0 || soilNow <= 30) return null;

  return parseFloat((minutesLeft / 60).toFixed(2)); // convert to hours
}

module.exports = { predictDryTime };
