'use strict';
/**
 * simulate-device.js — fake ESP32 for UI / server development without hardware.
 * Monitor-only mode (no pump).
 *
 * Usage:
 *   node scripts/simulate-device.js
 *   DEVICE_WS_URL=ws://192.168.1.5:3000/device node scripts/simulate-device.js
 *
 * Behaviour:
 *   - Connects to ws://localhost:3000/device (override via DEVICE_WS_URL)
 *   - Sends the full JSON schema every 2 seconds
 *   - Soil starts at 60% and slowly dries at 0.3%/tick
 *   - Tank starts at 80% and slowly drains at 0.1%/tick
 *   - Temperature and humidity drift randomly ±0.2 / ±0.5 per tick
 *   - Reconnects automatically on disconnect
 */

let WebSocket;
try {
  WebSocket = require('ws');
} catch (_) {
  WebSocket = require('../server/node_modules/ws');
}

const WS_URL = process.env.DEVICE_WS_URL || 'ws://localhost:3000/device';

// ── Simulation state ──────────────────────────────────────────────────────────
let soil = 60.0;
let tank = 80.0;
let temp = 26.5;
let hum  = 58.0;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ── WebSocket connect / reconnect ─────────────────────────────────────────────
function connect() {
  console.log(`[simulator] Connecting to ${WS_URL}…`);
  const ws = new WebSocket(WS_URL);

  ws.on('open', () => {
    console.log('[simulator] Connected ✓  (Ctrl+C to stop)');
    startSending(ws);
  });

  ws.on('message', () => {});

  ws.on('close', (code) => {
    console.log(`[simulator] Disconnected (code ${code}), reconnecting in 3 s…`);
    setTimeout(connect, 3000);
  });

  ws.on('error', (err) => {
    // Error fires before close; just log it (close handler does the reconnect)
    console.error('[simulator] Error:', err.message);
  });
}

// ── Main send loop ────────────────────────────────────────────────────────────
function startSending(ws) {
  const interval = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      clearInterval(interval);
      return;
    }

    // Tick sensor values
    soil = clamp(soil - 0.3,  0, 100);   // dries 0.3%/tick ≈ 9%/min (fast demo)
    tank = clamp(tank - 0.1,  0, 100);   // drains slowly
    temp = clamp(temp + (Math.random() - 0.5) * 0.2, 18, 40);
    hum  = clamp(hum  + (Math.random() - 0.5) * 0.5, 20, 95);

    // Compute plausible raw ADC values:
    //   Soil: dry = high ADC (~3200), wet = low ADC (~1200) → invert
    const soilRaw = Math.round(3200 - (soil / 100) * 2000 + (Math.random() - 0.5) * 40);
    //   Tank: empty = low ADC (~200), full = high ADC (~2800) → direct
    const tankRaw = Math.round(200  + (tank / 100) * 2600  + (Math.random() - 0.5) * 30);

    const payload = {
      soil:    parseFloat(soil.toFixed(1)),
      tank:    parseFloat(tank.toFixed(1)),
      temp:    parseFloat(temp.toFixed(1)),
      hum:     parseFloat(hum.toFixed(1)),
      pump:    false,
      soilRaw: clamp(soilRaw, 0, 4095),
      tankRaw: clamp(tankRaw, 0, 4095),
    };

    ws.send(JSON.stringify(payload));
    process.stdout.write(
      `\r[sim] soil=${payload.soil.toString().padStart(5)}%  ` +
      `tank=${payload.tank.toString().padStart(5)}%  ` +
      `temp=${payload.temp}°C  ` +
      `  `
    );
  }, 2000);
}

// ── Entry ─────────────────────────────────────────────────────────────────────
connect();
