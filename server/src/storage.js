'use strict';
/**
 * storage.js — persists sensor readings to server/data/history.json.
 *
 * Design decisions:
 *   - Synchronous file I/O is used intentionally: writes happen at most
 *     once every 2 s (device send interval), so blocking is negligible.
 *   - The file is pruned on every write to stay under 7 days of history.
 *   - The data directory is created on demand so the repo ships with no
 *     empty folders (server/data/ is gitignored).
 */

const fs   = require('fs');
const path = require('path');
const { DATA_DIR } = require('./config');

const HISTORY_FILE  = path.join(DATA_DIR, 'history.json');
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Create DATA_DIR if it doesn't already exist */
function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/** Load full history array from disk; returns [] on any error */
function loadHistory() {
  ensureDir();
  if (!fs.existsSync(HISTORY_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch (_) {
    return [];
  }
}

/** Write history array to disk safely: write to a temp file, then rename */
function saveHistory(history) {
  ensureDir();
  const tmpFile = path.join(DATA_DIR, 'history.json.tmp');
  fs.writeFileSync(tmpFile, JSON.stringify(history), 'utf8');
  fs.renameSync(tmpFile, HISTORY_FILE);
}

let lastAppendTime = 0;
const MIN_LOG_INTERVAL_MS = 30 * 1000; // Log history at most once every 30 seconds

/**
 * Append a new sensor reading.
 * Writes to disk at most once every 30 seconds (unless force=true).
 * Prunes entries older than 7 days before writing.
 *
 * @param {object} data  — raw device JSON (soil, tank, temp, hum, pump, ...)
 * @param {boolean} [force=false] — bypass interval check
 * @returns {object|null} — the stored entry (with ts added), or null if throttled
 */
function appendReading(data, force = false) {
  const now = Date.now();
  if (!force && (now - lastAppendTime < MIN_LOG_INTERVAL_MS)) {
    return null;
  }
  lastAppendTime = now;

  const history = loadHistory();
  const entry   = { ts: now, ...data };
  history.push(entry);

  const cutoff = now - SEVEN_DAYS_MS;
  const pruned = history.filter(r => r.ts >= cutoff);
  saveHistory(pruned);
  return entry;
}

/**
 * Return all readings within the last `hours` hours.
 *
 * @param {number} hours
 * @returns {Array<object>}
 */
function getHistory(hours = 24) {
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  return loadHistory().filter(r => r.ts >= cutoff);
}

/**
 * Return all readings within the last `minutes` minutes.
 *
 * @param {number} minutes
 * @returns {Array<object>}
 */
function getHistoryMinutes(minutes = 60) {
  const cutoff = Date.now() - minutes * 60 * 1000;
  return loadHistory().filter(r => r.ts >= cutoff);
}

/**
 * Return [{ts, soil}] slices for use by predict.js.
 *
 * @param {number} hours  — how far back to look (default 1 h for regression)
 * @returns {Array<{ts: number, soil: number}>}
 */
function getRecentReadings(hours = 1) {
  return getHistory(hours).map(r => ({ ts: r.ts, soil: r.soil }));
}

module.exports = { appendReading, getHistory, getHistoryMinutes, getRecentReadings };
