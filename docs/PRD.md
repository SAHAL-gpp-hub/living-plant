# Living Plant — Product Requirements Document

**Version**: 1.0  
**Author**: GTU Diploma IT Semester 5  
**Date**: 2025

---

## 1. Goals

| # | Goal |
|---|---|
| G1 | Prevent plant death from dehydration via automated watering |
| G2 | Give the owner real-time visibility anywhere via Telegram and a 3D browser UI |
| G3 | Predict soil dry-out before it happens so the owner can act proactively |
| G4 | Serve as a complete, self-documented academic project covering embedded, server, and web layers |

## 2. Non-Goals

- Not a commercial product; no multi-user access control
- Not a soil chemistry analyser (no pH / NPK sensing)
- Not a cloud-hosted SaaS; runs on a local Node.js server
- No mobile app; Telegram bot + browser UI are sufficient

---

## 3. User Stories

| ID | As a… | I want to… | So that… |
|---|---|---|---|
| US-01 | Plant owner | Receive a Telegram alert when soil drops below 30% | I never forget to water |
| US-02 | Plant owner | See a live 3D twin of my plant in the browser | I get immediate visual feedback without checking numbers |
| US-03 | Plant owner | Trigger manual watering via Telegram `/water` | I can water remotely without touching the hardware |
| US-04 | Plant owner | Know how many hours until the plant goes dry | I can plan watering around my schedule |
| US-05 | Academic examiner | Read a full wiring guide, PRD, and test plan in the repo | The project demonstrates professional documentation |

---

## 4. Functional Requirements

### FR-01 — Sensor Reading
- The ESP32 reads soil moisture (GPIO 34, ADC1), tank level (GPIO 35, ADC1), temperature and humidity (DHT11, GPIO 27) every 2 seconds.
- Soil sensor power is gated through GPIO 25 (HIGH before read, LOW after) to limit electrolysis.
- Raw ADC values are mapped to 0–100% using EEPROM-stored calibration constants.

### FR-02 — Auto-Watering
- Pump runs for exactly 4 seconds when soil < 30% AND tank > 15%.
- A 30-minute lockout prevents repeated cycling after a pump event.
- Hard stop: pump cannot activate if tank ≤ 5%, regardless of command source.
- Manual `/water` Telegram command or WebSocket `{"cmd":"water"}` bypasses soil threshold and lockout but **not** the tank safety check.

### FR-03 — LED Status
- **Green (GPIO 16)**: soil ≥ 45% AND tank > 15%
- **Yellow (GPIO 17)**: soil < 45% (but tank OK)
- **Red (GPIO 18)**: tank ≤ 15% OR any hardware error condition

### FR-04 — Serial Calibration
- At 115200 baud, pressing a single character triggers:
  - `d` → store current soilRaw as "dry" value in EEPROM
  - `w` → store current soilRaw as "wet" value in EEPROM
  - `e` → store current tankRaw as "empty" value in EEPROM
  - `f` → store current tankRaw as "full" value in EEPROM
- Calibration values persist across power cycles.

### FR-05 — WebSocket Streaming
- ESP32 connects to `/device` path on the server.
- Browser connects to `/ui` path.
- Server relays enriched JSON (adding `predictHours`) from device to all UI clients.
- Server relays `{"cmd":"water"}` from UI to device.

### FR-06 — Prediction Engine
- Server maintains a rolling log of readings.
- Linear regression on the last hour of soil % values extrapolates to when soil will reach 30%.
- Result: hours until dry (float), or `null` if soil is stable/rising or insufficient data.

### FR-07 — Telegram Bot
- Commands: `/status`, `/water`, `/history`
- Alerts: dry soil (<30%), low tank (<15%), pump activated — each with a 3-hour cooldown.
- First chat to message the bot becomes the owner; subsequent unknown chats are rejected.
- Uses long-polling (no webhook required for local deployment).

### FR-08 — 3D Digital Twin
- Three.js scene renders: pot, soil, stem, leaves, water tank.
- Plant droops and turns yellow-brown when soil < 30%.
- Tank visual level tracks real tank %.
- Status overlay shows all sensor values and prediction.

---

## 5. Non-Functional Requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Latency | Sensor → UI update end-to-end ≤ 3 seconds |
| NFR-02 | Uptime | Server and ESP32 both auto-reconnect on failure |
| NFR-03 | Data retention | 7 days of readings stored locally |
| NFR-04 | Security | No secrets committed to repo; .env and config.h gitignored |
| NFR-05 | Cost | Total BOM under ₹800 |
| NFR-06 | Test coverage | Core prediction logic has unit tests passing on CI |
| NFR-07 | Dependencies | Server uses only `ws` npm package; no other third-party libs |
