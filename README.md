# Living Plant

Monitor-only ESP32 soil, tank, and ambient telemetry rig with a Node.js WebSocket hub and a simulated Three.js HUD.

**Status:** `PROTOTYPE` (`SIMULATED` 3D twin) · **Licence:** MIT (`LICENSE@5838175`)

## Overview
Living Plant samples a resistive soil probe, an HW-038 reservoir level sensor, and a DHT11 ambient sensor every 2 seconds on an ESP32 and streams readings over WebSocket to a Node.js server. The server persists a 7-day rolling JSON history, estimates hours to dry using bounded linear regression, and dispatches Telegram alerts with a 3-hour cooldown. Both firmware and server are strictly monitor-only with zero pump hardware or automatic watering routines.

## Key Capabilities
- **Pulsed resistive sensing:** [`living_plant_esp32.ino#L35-L47`](https://github.com/SAHAL-gpp-hub/living-plant/blob/5838175/firmware/living_plant_esp32/living_plant_esp32.ino#L35-L47) wakes `GPIO 25` for `60 ms` every `2 s` and samples Wi-Fi-safe `ADC1` (`GPIO 34`), tank (`GPIO 35`), and DHT11 (`GPIO 27`).
- **Threshold LEDs:** [`living_plant_esp32.ino#L145-L152`](https://github.com/SAHAL-gpp-hub/living-plant/blob/5838175/firmware/living_plant_esp32/living_plant_esp32.ino#L145-L152) illuminates yellow below `45%` soil moisture and red at or below `15%` tank level.
- **Bounded OLS forecast:** [`server/src/predict.js#L22-L72`](https://github.com/SAHAL-gpp-hub/living-plant/blob/5838175/server/src/predict.js#L22-L72) computes `dry in X h` only when `>= 10` readings span `>= 10 min` within `1 h`.
- **Alert cooldown:** [`server/src/telegram.js`](https://github.com/SAHAL-gpp-hub/living-plant/blob/5838175/server/src/telegram.js) enforces a `3 h` alert cooldown.

## Architecture
```mermaid
flowchart LR
  S["Soil ADC1 (GPIO 34) + HW-038 (GPIO 35) + DHT11 (GPIO 27)"] -->|"60 ms GPIO 25 pulse / 2 s"| E["ESP32 Firmware"]
  E -->|"WebSocket"| N["Node.js http + ws + 7d JSON"]
  N --> O["OLS Predict (predict.js) + Three.js HUD (SIMULATED)"]
```
- **Decision:** Pulsed `GPIO 25` excitation on `ADC1` avoids resistive probe corrosion and ESP32 `ADC2`/Wi-Fi contention.

## Stack
- **Firmware:** ESP32 Arduino (`ADC1`, pulsed GPIO, threshold LEDs)
- **Server & Analytics:** Node.js (`http` + `ws`), JSON storage, OLS regression
- **Client & Tests:** Three.js HUD, `node:test` (`7` test cases)

## Visuals & Demo
- **3D Twin Provenance:** `SIMULATED` (uses `scripts/simulate-device.js`; no verified hardware recording linked yet).
- Static Light/Dark circuit schematic available in the portfolio showcase.

## Run It
- **Prerequisites:** Node.js LTS, Arduino IDE / ESP32 board package (optional for hardware).
- **Install & Server:** `cd server && npm install && node src/index.js`
- **Simulator:** `node scripts/simulate-device.js` (streams synthetic frames over WebSocket).
- **Tests:** `cd server && node --test test/predict.test.js` (`7` cases; `0` CI workflows).

## Project Structure
- `firmware/living_plant_esp32/` — ESP32 sketch (`living_plant_esp32.ino`)
- `server/src/` — HTTP + WebSocket hub, JSON storage, OLS predictor, Telegram notifier
- `server/public/` — Browser HUD (`index.html`)
- `scripts/simulate-device.js` — Synthetic WebSocket device simulator

## Status and Known Limitations
- Monitor-only rig: no pump relay or automatic watering exists in firmware or server.
- No verified hardware `session.json` recording or real rig daylight photograph is attached yet; interactive twin ships `SIMULATED`.
- Resistive soil probe drift and DHT11 accuracy tolerances remain uncalibrated for specific soil mixes; 2.4 GHz Wi-Fi only.

## Licence
MIT ([`LICENSE`](https://github.com/SAHAL-gpp-hub/living-plant/blob/5838175/LICENSE))

Last verified: 2026-12-11
