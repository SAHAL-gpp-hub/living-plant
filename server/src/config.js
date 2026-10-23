'use strict';
// config.js — single source of truth for all env-based configuration.
// All other modules import from here; never read process.env directly elsewhere.

const path = require('path');

/** TCP port the HTTP + WebSocket server binds to */
const PORT = parseInt(process.env.PORT || '3000', 10);

/** Telegram Bot API token — obtained from @BotFather */
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN || '';

/** Optional: pre-seed the owner chat ID (the bot also auto-discovers it) */
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

/**
 * Directory where history.json and owner.json are stored.
 * Resolves to server/data/ relative to the server/ package root.
 * This path is gitignored.
 */
const DATA_DIR = path.join(__dirname, '..', 'data');

module.exports = { PORT, TELEGRAM_TOKEN, TELEGRAM_CHAT_ID, DATA_DIR };
