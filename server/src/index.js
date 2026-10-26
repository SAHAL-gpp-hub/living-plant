'use strict';
/**
 * index.js — HTTP + WebSocket server entry point (monitor-only, no pump).
 *
 * HTTP: serves server/public/ (index.html)
 * WebSocket paths:
 *   /device — ESP32 connects here; sends sensor JSON
 *   /ui     — browsers connect here; receive enriched JSON + prediction
 *
 * Data flow:
 *   device → appendReading → predictDryTime → broadcast to all /ui clients
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const { PORT }                                        = require('./config');
const { predictDryTime }                              = require('./predict');
const { appendReading, getRecentReadings, getHistoryMinutes } = require('./storage');
const { pollLoop, sendAlert, updateLatestReading }   = require('./telegram');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// ── HTTP server ──────────────────────────────────────────────────────────────
const httpServer = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  // History API endpoint
  if (req.method === 'GET' && pathname === '/api/history') {
    const minutesParam = parseInt(parsedUrl.searchParams.get('minutes') || '60', 10);
    const minutes = Number.isNaN(minutesParam) || minutesParam <= 0 ? 60 : minutesParam;
    const history = getHistoryMinutes(minutes);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(JSON.stringify(history));
    return;
  }

  // Static file serving from server/public/
  const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  const targetPath = safePath === '/' ? 'index.html' : safePath;
  const filePath = path.join(PUBLIC_DIR, targetPath);

  if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.js':   'application/javascript; charset=utf-8',
      '.css':  'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg':  'image/svg+xml',
      '.png':  'image/png',
    };
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

// ── WebSocket server ─────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: httpServer });

/** The single connected device (ESP32). Only one device is expected. */
let deviceClient = null;
let deviceOnline = false;
let deviceWatchdogTimer = null;
let latestEnriched = null;

function resetDeviceWatchdog() {
  if (deviceWatchdogTimer) {
    clearTimeout(deviceWatchdogTimer);
  }
  deviceWatchdogTimer = setTimeout(() => {
    if (deviceOnline) {
      deviceOnline = false;
      console.log(`[${new Date().toISOString()}] device offline (no data for 10 s)`);
      broadcastToUI(JSON.stringify({ online: false }));
    }
  }, 10000);
}

/** All connected browser UI clients */
const uiClients = new Set();

/**
 * Helper: broadcast a string to every live UI client.
 */
function broadcastToUI(message) {
  for (const client of uiClients) {
    if (client.readyState === 1 /* OPEN */) {
      client.send(message);
    }
  }
}

wss.on('connection', (ws, req) => {
  const urlPath = req.url;

  // ── /device — ESP32 ───────────────────────────────────────────────────────
  if (urlPath === '/device') {
    deviceClient = ws;
    console.log(`[${new Date().toISOString()}] device connected`);
    resetDeviceWatchdog();

    ws.on('message', async (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch (err) {
        console.warn('[ws] Bad JSON from device:', raw.toString().slice(0, 80));
        return;
      }

      deviceOnline = true;
      resetDeviceWatchdog();

      // Persist reading (throttled to at most once every 30 s)
      appendReading(data);

      // Run prediction on the last hour of soil readings
      const recentReadings = getRecentReadings(1);
      const predictHours   = predictDryTime(recentReadings);

      // Enrich the payload with the prediction before forwarding to browsers
      const enriched = { ...data, online: true, predictHours };
      latestEnriched = enriched;
      updateLatestReading(enriched);
      broadcastToUI(JSON.stringify(enriched));

      // Trigger Telegram alerts (each has its own 3-hour cooldown inside telegram.js)
      if (data.soil < 30)  await sendAlert('dry_soil', `I'm thirsty! Soil is down to ${data.soil}%. Please water me.`);
      if (data.tank < 15)  await sendAlert('low_tank',  `Tank level is low: ${data.tank}% 🪣 Refill soon.`);
    });

    ws.on('close', () => {
      console.log(`[${new Date().toISOString()}] device disconnected`);
      deviceClient = null;
      if (deviceOnline) {
        deviceOnline = false;
        broadcastToUI(JSON.stringify({ online: false }));
      }
      if (deviceWatchdogTimer) {
        clearTimeout(deviceWatchdogTimer);
        deviceWatchdogTimer = null;
      }
    });

    ws.on('error', (err) => {
      console.error('[ws] Device error:', err.message);
    });

  // ── /ui — Browser ─────────────────────────────────────────────────────────
  } else if (urlPath === '/ui') {
    uiClients.add(ws);
    console.log(`[ws] UI client connected (total: ${uiClients.size})`);

    // Immediately push latest known device state to newly connected client
    if (latestEnriched && ws.readyState === 1) {
      ws.send(JSON.stringify(latestEnriched));
    }

    ws.on('close', () => {
      uiClients.delete(ws);
      console.log(`[ws] UI client disconnected (total: ${uiClients.size})`);
    });

    ws.on('error', (err) => {
      console.error('[ws] UI client error:', err.message);
    });

  } else {
    // Unknown path — reject
    ws.close(1008, 'Unknown path');
  }
});

// ── Start listening ──────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`[server] Running on http://localhost:${PORT}`);
  console.log(`[server] WebSocket /device (ESP32) and /ui (browser) ready`);
});

// Start Telegram long-poll in background — errors are caught inside pollLoop
pollLoop().catch(console.error);

// ── Graceful shutdown ────────────────────────────────────────────────────────
process.on('SIGINT', () => {
  console.log('\n[server] Shutting down gracefully...');
  wss.close();
  httpServer.close(() => {
    console.log('[server] Stopped.');
    process.exit(0);
  });
});
