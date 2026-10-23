'use strict';
/**
 * index.js — HTTP + WebSocket server entry point.
 *
 * HTTP: serves server/public/ (index.html)
 * WebSocket paths:
 *   /device — ESP32 connects here; sends sensor JSON, receives {"cmd":"water"}
 *   /ui     — browsers connect here; receive enriched JSON + prediction
 *
 * Data flow:
 *   device → appendReading → predictDryTime → broadcast to all /ui clients
 *   /ui or Telegram /water → relay {"cmd":"water"} to /device
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const { PORT }                              = require('./config');
const { predictDryTime }                    = require('./predict');
const { appendReading, getRecentReadings }  = require('./storage');
const { pollLoop, sendAlert,
        setDeviceSendFn, updateLatestReading } = require('./telegram');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// ── HTTP server ──────────────────────────────────────────────────────────────
const httpServer = http.createServer((req, res) => {
  // Only serve the single-page app; everything else is 404
  if (req.url === '/' || req.url === '/index.html') {
    fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err, data) => {
      if (err) {
        res.writeHead(500);
        res.end('Internal error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

// ── WebSocket server ─────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server: httpServer });

/** The single connected device (ESP32). Only one device is expected. */
let deviceClient = null;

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
    console.log('[ws] Device connected');

    // Let the telegram module relay /water commands to the device
    setDeviceSendFn((msg) => {
      if (deviceClient && deviceClient.readyState === 1) {
        deviceClient.send(msg);
      }
    });

    ws.on('message', async (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch (err) {
        console.warn('[ws] Bad JSON from device:', raw.toString().slice(0, 80));
        return;
      }

      // Persist reading
      appendReading(data);

      // Run prediction on the last hour of soil readings
      const recentReadings = getRecentReadings(1);
      const predictHours   = predictDryTime(recentReadings);

      // Enrich the payload with the prediction before forwarding to browsers
      const enriched = { ...data, predictHours };
      updateLatestReading(enriched);
      broadcastToUI(JSON.stringify(enriched));

      // Trigger Telegram alerts (each has its own 3-hour cooldown inside telegram.js)
      if (data.soil < 30)  await sendAlert('dry_soil', `Soil is dry! ${data.soil}% 💀 Check on your plant.`);
      if (data.tank < 15)  await sendAlert('low_tank',  `Tank level is low: ${data.tank}% 🪣 Refill soon.`);
      if (data.pump === true) await sendAlert('pump_ran', `Pump activated. Soil was ${data.soil}% 💧`);
    });

    ws.on('close', () => {
      console.log('[ws] Device disconnected');
      deviceClient = null;
      setDeviceSendFn(null);
    });

    ws.on('error', (err) => {
      console.error('[ws] Device error:', err.message);
    });

  // ── /ui — Browser ─────────────────────────────────────────────────────────
  } else if (urlPath === '/ui') {
    uiClients.add(ws);
    console.log(`[ws] UI client connected (total: ${uiClients.size})`);

    ws.on('message', (raw) => {
      // Browser can send {"cmd":"water"} from the manual button
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.cmd === 'water') {
          if (deviceClient && deviceClient.readyState === 1) {
            deviceClient.send(JSON.stringify({ cmd: 'water' }));
            console.log('[ws] Manual water command relayed from UI to device');
          } else {
            console.warn('[ws] Water command received but device not connected');
          }
        }
      } catch (_) { /* ignore malformed UI messages */ }
    });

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
