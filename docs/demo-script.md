# Demo Script — 5-Minute Examiner Walkthrough

**Living Plant — GTU Diploma IT Semester 5**
**Presenter**: [Your Name] | **Duration**: 5 minutes

---

## Minute 0:00 – Introduction (30 s)

> "This project is called Living Plant. It's a real-time IoT digital twin of a potted plant. The ESP32 on the breadboard reads soil moisture, water level, and temperature every 2 seconds and sends that data over WebSocket to a Node.js server. The server predicts when the plant will go dry, alerts me on Telegram, and renders a live 3D model you can see in this browser tab."

Point to:
- The breadboard with ESP32 wired up
- The browser tab with the 3D plant open
- Your phone showing the Telegram bot

---

## Minute 0:30 – Hardware Walkthrough (60 s)

Walk through each component:

1. **ESP32** → "Brain of the system. Runs Arduino firmware. Connects to WiFi and streams JSON."
2. **Soil moisture probe** → "Resistive sensor powered through GPIO 25 to reduce electrolysis. Reads analog voltage on GPIO 34 — ADC1 only, because ADC2 breaks when WiFi is active."
3. **HW-038 tank sensor** → "Measures water depth by conductivity. Reads on GPIO 35."
4. **DHT11** → "Temperature and humidity on GPIO 27."
5. **Relay + pump** → "Active-low relay on GPIO 26. When the relay coil energises, it bridges COM to NO, completing the pump circuit on its own 5 V supply — safely isolated from the ESP32 logic rail."
6. **Three LEDs** → "Green = good, yellow = soil below 45%, red = tank low or error."

---

## Minute 1:30 – Live Data Feed (60 s)

Open Serial Monitor at 115200 baud (or show server log):

> "Every 2 seconds the ESP32 sends JSON like this:"

```json
{"soil":52,"tank":73,"temp":27.4,"hum":61,"pump":false,"soilRaw":1842,"tankRaw":2190}
```

- Point out `soilRaw` and `tankRaw` as the raw 12-bit ADC values before mapping.
- Show the 3D browser tab updating in real time — the plant is healthy, tank is blue-full.

---

## Minute 2:30 – Auto-Watering Demo (60 s)

Lift the soil probe out of the soil (or press it between dry fingers) to drive soil % below 30%:

> "Soil is now below 30% — watch the plant droop and change colour."

- Red LED lights up (if tank also low) or yellow LED
- After 4 seconds, pump activates → pump runs, water appears in tube
- Show Telegram alert arriving: "🌱 Soil is dry! 28% 💀"

Explain lockout:

> "After watering there's a 30-minute lockout so the pump doesn't cycle endlessly while the moisture propagates. If the tank is below 5% the pump is hard-stopped regardless of any command."

---

## Minute 3:30 – Prediction & Telegram Bot (60 s)

In Telegram, send `/status`:

> "The bot replies with current soil, tank, temperature, humidity, pump state, and a prediction: 'Dry in ~2.3 hours' — that's linear regression over the last hour of soil readings."

Send `/history`:

> "Last 10 readings with timestamps, so the examiner can verify the data is actually being logged."

Send `/water`:

> "Manual water command. Bypasses the soil threshold and the 30-minute lockout, but the tank check is always enforced for safety."

---

## Minute 4:30 – Code Tour (30 s)

Quickly show in your editor or README:

- `firmware/living_plant_esp32/living_plant_esp32.ino` — Arduino sketch
- `server/src/index.js` — WebSocket routing
- `server/src/predict.js` — pure regression function
- `server/src/telegram.js` — bot polling loop
- `server/public/index.html` — Three.js twin
- `npm test` → show all 5 unit tests passing

---

## Minute 5:00 – Close

> "The full source is on GitHub, documented with a PRD, wiring guide, calibration steps, and a test plan. Total component cost under ₹750. Thank you."

---

## Backup Questions & Answers

| Question | Answer |
|---|---|
| Why ADC1 only? | ADC2 shares the RF switch with the WiFi radio; simultaneous use causes garbage readings |
| Why active-low relay? | Standard relay modules pull IN to GND to energise; saves a transistor |
| Why 30-min lockout? | Moisture takes time to spread through soil; prevents pump chattering |
| How does prediction work? | Linear regression (least squares) on last hour of soil %, extrapolates to 30% threshold |
| What if WiFi drops? | ESP32 reconnects automatically; pump auto-logic continues locally |
| Why DHT11 not DHT22? | Cost; ±2°C is acceptable for plant monitoring |
