# Architecture — Living Plant

## 1. Component Diagram

```mermaid
flowchart LR
    subgraph Hardware["Hardware (Breadboard)"]
        SOIL[Soil Moisture\nModule AO→GPIO34]
        TANK[HW-038 Tank\nSensor→GPIO35]
        DHT[DHT11\nGPIO27]
        PUMP[5V Pump\nvia Relay GPIO26]
        LEDS[3× LED\nGPIO 16/17/18]
    end

    subgraph ESP32["ESP32 Firmware"]
        READ[Read + Calibrate\nSensors every 2 s]
        LOGIC[Pump Logic +\nLED Logic]
        WSCLIENT[WebSocket Client\n/device]
    end

    subgraph Server["Node.js Server (index.js)"]
        WSSERVER[WebSocket Server]
        STORE[storage.js\nhistory.json]
        PRED[predict.js\nLinear Regression]
        BOT[telegram.js\nLong-Poll Bot]
        HTTP[HTTP Server\npublic/]
    end

    subgraph Clients["Clients"]
        UI[Browser\nThree.js 3D Twin]
        TG[Telegram\nApp]
    end

    SOIL & TANK & DHT --> READ
    READ --> LOGIC --> LEDS & PUMP
    READ --> WSCLIENT
    WSCLIENT -->|JSON every 2 s| WSSERVER
    WSSERVER --> STORE
    STORE --> PRED
    WSSERVER -->|enriched JSON + predictHours| UI
    WSSERVER --> BOT
    BOT <-->|long-poll| TG
    HTTP --> UI
    UI -->|cmd:water| WSSERVER -->|cmd:water| WSCLIENT --> PUMP
    TG -->|/water| BOT --> WSSERVER --> WSCLIENT
```

---

## 2. Data Flow

1. **Every 2 seconds**: ESP32 powers soil sensor (GPIO 25 HIGH), reads ADC on GPIO 34 and 35, reads DHT11, applies EEPROM calibration, runs pump/LED logic, and sends JSON over WebSocket to `/device`.
2. **Server receives** the JSON, appends to `server/data/history.json`, runs linear regression over the last hour of soil readings, and broadcasts enriched JSON to all `/ui` WebSocket clients.
3. **Browser** receives enriched JSON every 2 s; Three.js scene updates plant droop, tank level, and the status overlay.
4. **Telegram bot** long-polls the Telegram API independently. On threshold crossing (soil <30%, tank <15%, pump ran), `index.js` calls `sendAlert()` in `telegram.js` — which respects a 3-hour per-alert-type cooldown.
5. **Manual water**: UI button or `/water` Telegram command → server relays `{"cmd":"water"}` to the device WebSocket → ESP32 runs pump for 4 s (tank check always enforced).

---

## 3. WebSocket Message Schema

### Device → Server (`/device`)

```json
{
  "soil":    52,       // soil moisture percent (0–100), mapped from ADC
  "tank":    73,       // tank level percent (0–100)
  "temp":    27.4,     // °C from DHT11
  "hum":     61.0,     // % relative humidity from DHT11
  "pump":    false,    // true while pump relay is energised
  "soilRaw": 1842,     // raw 12-bit ADC value (0–4095)
  "tankRaw": 2190      // raw 12-bit ADC value (0–4095)
}
```

### Server → UI (`/ui`)  *(above fields, plus:)*

```json
{
  "predictHours": 2.3   // hours until soil < 30%, or null if stable/rising
}
```

### UI / Telegram → Server → Device

```json
{ "cmd": "water" }
```

---

## 4. Module Responsibilities

| File | Responsibility |
|---|---|
| `firmware/living_plant_esp32/living_plant_esp32.ino` | Sensor reading, calibration, pump/LED logic, WebSocket client |
| `server/src/index.js` | HTTP server, WebSocket routing, alert triggering, message relay |
| `server/src/predict.js` | Pure linear regression function — no I/O, fully unit-tested |
| `server/src/storage.js` | Append/load/prune `history.json`; provides slices for prediction |
| `server/src/telegram.js` | Long-poll Telegram API, handle commands, send alerts with cooldown |
| `server/src/config.js` | Single place to read all env vars |
| `server/public/index.html` | Three.js 3D twin, WebSocket `/ui` client, status overlay |
| `scripts/simulate-device.js` | Fake ESP32 for UI development without hardware |

---

## 5. EEPROM Layout (ESP32)

| Address | Size | Value |
|---|---|---|
| 0 | 4 bytes (int) | soilDry — ADC reading in completely dry soil |
| 4 | 4 bytes (int) | soilWet — ADC reading in fully watered soil |
| 8 | 4 bytes (int) | tankEmpty — ADC reading at minimum water level |
| 12 | 4 bytes (int) | tankFull — ADC reading at maximum water level |

Defaults (before first calibration): soilDry = 3200, soilWet = 1200, tankEmpty = 200, tankFull = 2800.
