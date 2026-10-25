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
    end

    subgraph ESP["⚙️ ESP32 Firmware"]
        FIRM[living_plant_esp32.ino\nCalibration · Diagnostics · LEDs]
    end

    subgraph SRV["🖥️ Node.js Server"]
        IDX[index.js\nHTTP + WebSocket Hub]
        PRED[predict.js\nLinear Regression]
        STOR[storage.js\nhistory.json 7 days]
        BOT[telegram.js\nLong-Poll Bot]
    end

    subgraph UI["🌐 Browser"]
        THREE[Three.js 3D Twin\nDroop · Tank Level · History Chart]
    end

    TG[📱 Telegram App]

    SOIL & TANK & DHT --> FIRM
    FIRM -->|JSON /2 s  ws:/device| IDX
    IDX --> STOR --> PRED
    IDX -->|enriched JSON + predictHours  ws:/ui| THREE
    IDX <--> BOT <-->|long-poll| TG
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

Follow these steps in exact order to get the system running:

### 1 — Copy `config.h.example` to `config.h`
```bash
cp firmware/living_plant_esp32/config.h.example firmware/living_plant_esp32/config.h
```
Find your computer's local network IP by running:
```bash
node scripts/show-ip.js
# Or on macOS: ipconfig getifaddr en0
```
Edit `firmware/living_plant_esp32/config.h` and configure:
- `WIFI_SSID`: Your 2.4 GHz Wi-Fi network name.
- `WIFI_PASS`: Your Wi-Fi password.
- `SERVER_HOST`: Your machine's LAN IPv4 address (e.g., `192.168.1.50`).
- `SERVER_PORT`: `3000`.

> **Network Note**: Put the ESP32 and your Mac/PC on the same 2.4 GHz Wi-Fi network. If using college or campus Wi-Fi, use your phone's mobile hotspot instead, as enterprise/college networks frequently block device-to-device communication (AP client isolation).

### 2 — Upload Firmware
1. Open `firmware/living_plant_esp32/living_plant_esp32.ino` in Arduino IDE.
2. Ensure required libraries are installed via Library Manager:
   - **WebSockets** by Markus Sattler
   - **DHT sensor library** by Adafruit
   - **ArduinoJson** by Benoit Blanchon (v6)
3. Select board: **ESP32 Dev Module** (upload speed `921600` or `115200`).
4. Connect the ESP32 via USB and click **Upload**.

### 3 — Calibrate
1. Open the Arduino IDE **Serial Monitor** at **115200 baud** (no line ending).
2. The firmware prints: `Calibrate: d=soil dry, w=soil wet, e=tank empty, f=tank full`.
3. Perform the four calibration steps:
   - Press **`d`** with the soil probe in dry air.
   - Press **`w`** with the probe dipped in a glass of water.
   - Press **`e`** with the tank sensor dry.
   - Press **`f`** with the tank sensor submerged to the full line.
4. Record the four printed calibration numbers in [`docs/calibration-results.md`](docs/calibration-results.md).

### 4 — Run Server
```bash
cd server
npm install
npm start
```
*(Optional simulator: If hardware is not connected, run `node scripts/simulate-device.js` in a separate terminal to generate synthetic telemetry.)*

### 5 — Open Page
1. Open `http://localhost:3000` in your browser.
2. **Check the loop**: The page should leave "Waiting for plant" within 5 seconds once telemetry begins arriving.
3. Dip the soil probe in water — the 3D plant perks up and leaves rise.
4. Dip the tank sensor — the 3D water cylinder fills.
5. Watch the live canvas history chart at the bottom of the HUD display soil and tank percentages over time.
6. **Soak test**: Leave it running for an hour. The "Dry in" linear regression prediction appears after about 5 minutes of falling readings.

### 6 — Set Up Telegram
1. Open Telegram and create a bot using `@BotFather`. Copy the HTTP API token.
2. Create or update `.env` in the project root:
   ```env
   TELEGRAM_TOKEN=your_bot_token_here
   ```
3. Restart the server with the token loaded:
   ```bash
   npm start
   ```
4. Open your bot in Telegram and send `/status` (or `/start`). The bot registers you as owner and returns current sensor values.

---

## Troubleshooting

### Page stuck on "Waiting for plant"
- **Web UI connection**: Check the top-left status dot (`#conn-dot`). If it is red, the browser has not connected to the Node.js server at `http://localhost:3000`.
- **Device data**: Look at the server terminal. You should see `[<timestamp>] device connected` when the ESP32 connects. If no data arrives for 10 seconds, the server broadcasts `{online:false}` to the UI.
- **LAN IP mismatch**: Verify the IP in `firmware/living_plant_esp32/config.h` matches your computer's current IP. IP addresses can change on DHCP lease renewal; verify with `node scripts/show-ip.js`.
- **Client isolation**: If using college, dorm, or public Wi-Fi, the router prevents Wi-Fi clients from talking to each other. Switch both the ESP32 and your computer to a mobile hotspot.
- **Firewall**: Ensure your operating system's firewall allows incoming connections on port 3000.

### Wi-Fi won't connect
- **2.4 GHz only**: ESP32 hardware only supports 2.4 GHz Wi-Fi. It cannot connect to 5 GHz-only SSIDs.
- **Serial Monitor feedback**: Open Serial Monitor at 115200 baud to check startup output. The firmware prints `[wifi] Connecting to <SSID>...`.
- **Automatic reconnect**: If Wi-Fi is disconnected for 15 seconds, the firmware prints `[wifi] Disconnected for 15 s, calling WiFi.reconnect()` and attempts reconnection.
- **Credentials**: Double-check `WIFI_SSID` and `WIFI_PASS` in `config.h` for typos, spaces, or unsupported characters.

### Telegram silent
- **Token**: Ensure `TELEGRAM_TOKEN` is set in `.env` without extra quotation marks or whitespace.
- **Bot owner registration**: The bot only sends proactive alerts to the registered owner. Send `/start` or `/status` to the bot once from your account to register your `chat_id` (stored in `server/data/owner.json`).
- **Alert cooldowns**: Alerts for dry soil (< 30%) and low tank (< 15%) have a 3-hour cooldown per alert type to prevent spamming notifications.
- **Manual check**: Send `/status` in chat to test if the long-polling loop is responding.

### Values stuck at 0 or 4095
- **Floating or shorted pin**: A reading of 0 (0 V) or 4095 (3.3 V rail) indicates an open circuit, disconnected wire, or pin short.
- **ADC channel check**: Only ADC1 pins can be read while Wi-Fi is active. Ensure soil sensor AO is connected to **GPIO 34** (ADC1_CH6) and tank sensor AO is connected to **GPIO 35** (ADC1_CH7).
- **Soil sensor power pin**: The soil module VCC must be connected to **GPIO 25**. The firmware turns GPIO 25 HIGH for 60 ms to sample and then turns it LOW to prevent probe electrolysis.
- **Calibration check**: Inspect the raw values printed in Serial Monitor:
  ```
  [data] soil=...% (raw=...) tank=...% (raw=...)
  ```
  If the raw values change but percentages stay at 0% or 100%, repeat the `d`, `w`, `e`, `f` calibration procedure to update EEPROM.

---

## Behaviour Summary

| Trigger | Action |
|---|---|
| Soil < 30% | 🌱 Telegram alert (3-hour cooldown) · 3D plant droops · Yellow LED if tank ok |
| Soil < 45% | ⚠️ Yellow LED lights up · Plant begins slight droop |
| Tank ≤ 15% | 🪣 Telegram alert (3-hour cooldown) · Red LED lights up · 3D tank turns red |
| Soil ≥ 45%, Tank > 15% | ✅ Green LED lights up · Plant upright and healthy |
| Device silent for 10 s | ⚠️ Server broadcasts `{online:false}` to web UI |
| Telegram `/status` | Returns latest soil %, tank %, temp, humidity, and dry prediction |
| Telegram `/history` | Returns the last 10 logged readings with timestamps |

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
