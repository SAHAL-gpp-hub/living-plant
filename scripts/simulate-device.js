'use strict';
/**
 * simulate-device.js — fake ESP32 for UI / server development without hardware.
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
 *   - When soil hits ≤ 25%, simulates a 4-second pump event:
 *       • pump = true for 4 s
 *       • soil jumps +15% (water absorbed)
 *       • pumpFired flag prevents repeated auto-trigger (mirrors 30-min lockout)
 *   - Reconnects automatically on disconnect
 *   - Listens for {"cmd":"water"} from server and simulates manual pump run
 */

const WebSocket = require('ws');

const WS_URL = process.env.DEVICE_WS_URL || 'ws://localhost:3000/device';

// ── Simulation state ──────────────────────────────────────────────────────────
let soil      = 60.0;
let tank      = 80.0;
let temp      = 26.5;
let hum       = 58.0;
let pump      = false;
let pumpFired = false;   // auto-pump fires only once per simulator run (demo loop)

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ── WebSocket connect / reconnect ─────────────────────────────────────────────
function connect() {
  console.log(`[simulator] Connecting to ${WS_URL}…`);
  const ws = new WebSocket(WS_URL);

  ws.on('open', () => {
    console.log('[simulator] Connected ✓  (Ctrl+C to stop)');
    startSending(ws);
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.cmd === 'water') {
        console.log('[simulator] ← Received manual water command');
        triggerPump(ws, 'manual');
      }
    } catch (_) { /* ignore non-JSON */ }
  });

  ws.on('close', (code) => {
    console.log(`[simulator] Disconnected (code ${code}), reconnecting in 3 s…`);
    setTimeout(connect, 3000);
  });

  ws.on('error', (err) => {
    // Error fires before close; just log it (close handler does the reconnect)
    console.error('[simulator] Error:', err.message);
  });
}

// ── Pump simulation ───────────────────────────────────────────────────────────
let pumpTimer = null;

function triggerPump(ws, reason) {
  if (pump) return;              // already running
  if (tank <= 5) {
    console.log('[simulator] Pump blocked: tank too low');
    return;
  }

  pump = true;
  console.log(`[simulator] Pump ON (${reason}) — soil=${soil.toFixed(1)}%`);

  // Immediately add moisture to soil (simulates water spreading in soil)
  soil = clamp(soil + 15, 0, 100);

  clearTimeout(pumpTimer);
  pumpTimer = setTimeout(() => {
    pump = false;
    console.log('[simulator] Pump OFF');
  }, 4000); // mirrors firmware PUMP_RUN_MS = 4000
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

    // Auto-trigger pump once at ≤ 25% soil (mirrors firmware soil < 30% threshold)
    if (soil <= 25 && !pumpFired && tank > 15) {
      pumpFired = true;
      triggerPump(ws, 'auto (soil≤25%)');
    }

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
      pump,
      soilRaw: clamp(soilRaw, 0, 4095),
      tankRaw: clamp(tankRaw, 0, 4095),
    };

    ws.send(JSON.stringify(payload));
    process.stdout.write(
      `\r[sim] soil=${payload.soil.toString().padStart(5)}%  ` +
      `tank=${payload.tank.toString().padStart(5)}%  ` +
      `temp=${payload.temp}°C  ` +
      `pump=${pump ? 'ON ' : 'off'}  ` +
      `  `
    );
  }, 2000);
}

// ── Entry ─────────────────────────────────────────────────────────────────────
connect();
