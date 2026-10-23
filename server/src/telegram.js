'use strict';
/**
 * telegram.js — Telegram bot via long-polling (no webhook needed).
 *
 * Uses Node's built-in fetch (Node 18+) — no third-party HTTP library.
 *
 * Features:
 *   - /start, /status, /water, /history commands
 *   - Dry-soil, low-tank, pump-ran alerts with 3-hour per-type cooldown
 *   - Auto-discovers owner: first chat to message the bot becomes owner
 *   - Owner persisted in server/data/owner.json across restarts
 */

const fs   = require('fs');
const path = require('path');
const { TELEGRAM_TOKEN, TELEGRAM_CHAT_ID, DATA_DIR } = require('./config');
const { getHistory } = require('./storage');

const API_BASE   = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;
const OWNER_FILE = path.join(DATA_DIR, 'owner.json');

// 3-hour cooldown (ms) per alert type to avoid spamming the owner
const ALERT_COOLDOWN_MS = 3 * 60 * 60 * 1000;

let offset        = 0;             // Telegram getUpdates offset
let ownerChatId   = TELEGRAM_CHAT_ID || null;  // pre-seeded from .env or auto-discovered
const alertTimers = {};            // { [type]: lastSentMs }
let deviceSendFn  = null;          // injected by index.js so bot can relay /water
let latestReading = null;          // updated by index.js on every device message

// ── Persistence helpers ──────────────────────────────────────────────────────

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadOwner() {
  ensureDataDir();
  if (!TELEGRAM_CHAT_ID && fs.existsSync(OWNER_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf8'));
      ownerChatId = saved.chatId || null;
    } catch (_) { /* ignore parse error */ }
  }
}

function saveOwner(chatId) {
  ensureDataDir();
  ownerChatId = String(chatId);
  fs.writeFileSync(OWNER_FILE, JSON.stringify({ chatId: ownerChatId }), 'utf8');
  console.log(`[telegram] Owner registered: chatId ${ownerChatId}`);
}

// ── Telegram API wrapper ─────────────────────────────────────────────────────

async function apiCall(method, body = {}) {
  if (!TELEGRAM_TOKEN) return null;
  try {
    const res = await fetch(`${API_BASE}/${method}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
      // 35 s timeout so long-poll requests (30 s) can complete
      signal:  AbortSignal.timeout(35000),
    });
    if (!res.ok) {
      const txt = await res.text();
      console.error(`[telegram] ${method} HTTP ${res.status}: ${txt.slice(0, 200)}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    // AbortError is normal when the process shuts down mid-poll
    if (err.name !== 'AbortError') {
      console.error(`[telegram] ${method} error: ${err.message}`);
    }
    return null;
  }
}

async function sendMessage(chatId, text) {
  return apiCall('sendMessage', { chat_id: chatId, text });
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Send an alert to the owner, subject to a per-type 3-hour cooldown.
 * Called by index.js when thresholds are crossed.
 *
 * @param {string} type     — e.g. 'dry_soil', 'low_tank', 'pump_ran'
 * @param {string} message  — human-readable alert text
 */
async function sendAlert(type, message) {
  if (!ownerChatId) return;
  const now = Date.now();
  if (alertTimers[type] && (now - alertTimers[type]) < ALERT_COOLDOWN_MS) return;
  alertTimers[type] = now;
  await sendMessage(ownerChatId, `🌱 ${message}`);
}

/**
 * Inject the function that sends a string to the device WebSocket.
 * Called from index.js when a device connects/disconnects.
 */
function setDeviceSendFn(fn) {
  deviceSendFn = fn;
}

/**
 * Keep the latest reading in memory so /status can respond instantly.
 * Called from index.js on every device message.
 */
function updateLatestReading(data) {
  latestReading = data;
}

// ── Command handlers ─────────────────────────────────────────────────────────

async function handleUpdate(update) {
  const msg = update.message;
  if (!msg || !msg.text) return;

  const chatId = String(msg.chat.id);
  const text   = msg.text.trim();

  // Auto-register first ever user as owner
  if (!ownerChatId) {
    saveOwner(chatId);
    await sendMessage(chatId, '👋 I\'ve registered you as my owner! Use /status, /water, or /history.');
    return;
  }

  // Reject non-owners
  if (chatId !== ownerChatId) {
    await sendMessage(chatId, '🚫 Sorry, I only respond to my owner.');
    return;
  }

  if (text === '/start' || text.startsWith('/start ')) {
    await sendMessage(chatId, '🌱 Living Plant bot is running!\nCommands:\n  /status — current readings\n  /water — trigger pump\n  /history — last 10 readings');

  } else if (text === '/status') {
    if (!latestReading) {
      await sendMessage(chatId, '⚠️ No data yet — is the device connected?');
    } else {
      const r = latestReading;
      const predLine = r.predictHours != null
        ? `\n⏱ Dry in ~${r.predictHours} h`
        : '\n⏱ Stable / rising';
      await sendMessage(chatId,
        `🌱 *Plant Status*\n` +
        `Soil:  ${r.soil}%\n` +
        `Tank:  ${r.tank}%\n` +
        `Temp:  ${r.temp}°C\n` +
        `Hum:   ${r.hum}%\n` +
        `Pump:  ${r.pump ? '💧 ON' : 'off'}` +
        predLine
      );
    }

  } else if (text === '/water') {
    if (deviceSendFn) {
      deviceSendFn(JSON.stringify({ cmd: 'water' }));
      await sendMessage(chatId, '💧 Water command sent to device!');
    } else {
      await sendMessage(chatId, '⚠️ Device not connected — cannot water remotely.');
    }

  } else if (text === '/history') {
    const hist = getHistory(24).slice(-10);
    if (!hist.length) {
      await sendMessage(chatId, '📊 No history yet.');
      return;
    }
    const lines = hist.map(r => {
      const t = new Date(r.ts).toLocaleTimeString('en-IN', { hour12: false });
      return `${t}  soil:${r.soil}%  tank:${r.tank}%  ${r.temp}°C`;
    });
    await sendMessage(chatId, '📊 Last readings:\n' + lines.join('\n'));

  } else {
    await sendMessage(chatId, '❓ Unknown command. Try /status /water /history');
  }
}

// ── Long-poll loop ───────────────────────────────────────────────────────────

/**
 * Start the Telegram long-poll loop. Runs forever; never throws.
 * Should be called once at server startup (not awaited).
 */
async function pollLoop() {
  if (!TELEGRAM_TOKEN) {
    console.log('[telegram] TELEGRAM_TOKEN not set — bot disabled.');
    return;
  }

  loadOwner();
  console.log('[telegram] Bot polling started');

  while (true) {
    try {
      const result = await apiCall('getUpdates', {
        offset,
        timeout:         30,
        allowed_updates: ['message'],
      });

      if (result && Array.isArray(result.result) && result.result.length > 0) {
        for (const update of result.result) {
          await handleUpdate(update);
          offset = update.update_id + 1;
        }
      }
    } catch (err) {
      console.error('[telegram] Poll loop error:', err.message);
      // Back off briefly on unexpected errors to avoid tight error loops
      await new Promise(r => setTimeout(r, 5000));
    }
  }
}

module.exports = { pollLoop, sendAlert, setDeviceSendFn, updateLatestReading };
