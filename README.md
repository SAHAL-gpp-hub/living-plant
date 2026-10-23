# 🌱 Living Plant — IoT Digital Twin

> **ESP32 + Node.js + Three.js**: a real potted plant with a live 3D shadow that droops when thirsty.

[![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](#)
[![license](https://img.shields.io/badge/license-MIT-blue)](#)

---

## Architecture

```mermaid
flowchart LR
    subgraph HW["🔌 Hardware"]
        SOIL[Soil Sensor\nGPIO 34]
        TANK[Tank Sensor\nGPIO 35]
        DHT[DHT11\nGPIO 27]
        RELAY[Relay→Pump\nGPIO 26]
    end

    subgraph ESP["⚙️ ESP32 Firmware"]
        FIRM[living_plant_esp32.ino\nCalibration · Pump Logic · LEDs]
    end

    subgraph SRV["🖥️ Node.js Server"]
        IDX[index.js\nHTTP + WebSocket Hub]
        PRED[predict.js\nLinear Regression]
        STOR[storage.js\nhistory.json 7 days]
        BOT[telegram.js\nLong-Poll Bot]
    end

    subgraph UI["🌐 Browser"]
        THREE[Three.js 3D Twin\nDroop · Tank Level]
    end

    TG[📱 Telegram App]

    SOIL & TANK & DHT --> FIRM --> RELAY
    FIRM -->|JSON /2 s  ws:/device| IDX
    IDX --> STOR --> PRED
    IDX -->|enriched JSON + predictHours  ws:/ui| THREE
    IDX <--> BOT <-->|long-poll| TG
    THREE -->|cmd:water| IDX --> FIRM
```

---

## Hardware

| Component | GPIO | Notes |
|---|---|---|
| Soil moisture (LM393 AO) | 34 | ADC1 only — ADC2 breaks with WiFi |
| Soil sensor power | 25 | Gated to reduce electrolysis |
| HW-038 tank level | 35 | ADC1 |
| DHT11 | 27 | Temp + humidity |
| 5V Relay (active-low) | 26 | Pump isolation |
| LED Green | 16 | Status: good |
| LED Yellow | 17 | Status: soil < 45% |
| LED Red | 18 | Status: tank ≤ 15% |

Full wiring diagram → [`docs/wiring.md`](docs/wiring.md)  
Bill of materials → [`hardware/bom.csv`](hardware/bom.csv) (**total ~₹750**)

---

## Quick Start

### 1 — Clone & configure
```bash
git clone https://github.com/<you>/living-plant.git
cd living-plant
cp .env.example .env
# Edit .env: paste your Telegram bot token from @BotFather
```

### 2 — Start the server
```bash
cd server
npm install
npm start
# → http://localhost:3000
```

### 3 — Run the simulator (no hardware needed)
```bash
# In a new terminal, from the repo root:
node scripts/simulate-device.js
# Open http://localhost:3000 — watch the plant dry and the tank drain
```

### 4 — Upload firmware (real hardware)
```bash
# In Arduino IDE:
# 1. Install libraries: WebSockets (Markus Sattler), DHT sensor (Adafruit), ArduinoJson (Benoit Blanchon)
# 2. Copy firmware/living_plant_esp32/config.h.example → config.h
# 3. Fill in your WiFi credentials and server IP
# 4. Select board: ESP32 Dev Module, upload speed 921600
# 5. Upload living_plant_esp32.ino
# 6. Open Serial Monitor at 115200 baud
# 7. Calibrate: press d (dry), w (wet), e (empty), f (full) — see docs/calibration.md
```

### 5 — Run unit tests
```bash
cd server
npm test
# 5 tests, 0 failures
```

---

## Behaviour Summary

| Trigger | Action |
|---|---|
| Soil < 30% AND tank > 15% AND 30-min lockout expired | Auto-water for 4 s |
| Tank ≤ 5% | Hard stop — pump cannot run regardless of command |
| `{"cmd":"water"}` from UI or Telegram `/water` | Manual water (bypasses soil/lockout, not tank check) |
| Soil < 30% | 🌱 Telegram alert (3-hour cooldown) · Plant droops in 3D |
| Tank < 15% | 🪣 Telegram alert (3-hour cooldown) · Red LED |
| Soil ≥ 45%, tank > 15% | ✅ Green LED |

---

## Repository Structure

```
living-plant/
├── firmware/living_plant_esp32/   ESP32 Arduino sketch + config.h.example
├── server/
│   ├── src/                       index.js · predict.js · storage.js · telegram.js · config.js
│   ├── public/index.html          Three.js 3D twin
│   └── test/predict.test.js       Unit tests (node:test)
├── scripts/simulate-device.js     Fake ESP32 for UI dev
├── docs/                          PRD · architecture · wiring · calibration · test-plan · demo-script
└── hardware/                      bom.csv · pinmap.md
```

---

## Screenshots

> *(Add screenshots of the 3D UI and Telegram conversation here for your submission.)*

---

## Academic Note

This project was built as part of the **GTU Diploma in Information Technology, Semester 5** coursework.  
It demonstrates: embedded C++ (Arduino/ESP32), real-time WebSocket communication, Node.js server design, basic machine-learning prediction (linear regression), bot API integration, and Three.js 3D visualisation.
