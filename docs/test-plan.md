# Test Plan — Living Plant

**Version**: 1.0 | **Tester**: Developer | **Environment**: Local machine + hardware

---

## TC-01 Sensor Reading — Soil Moisture

| Field | Value |
|---|---|
| **Objective** | Verify soil % maps correctly from raw ADC |
| **Precondition** | Calibration done; soilDry=3200, soilWet=1200 stored |
| **Steps** | 1. Insert probe into dry soil. 2. Observe Serial output. 3. Immerse probe in water. 4. Observe again. |
| **Expected** | Dry soil → soil ≥ 80%; submerged → soil ≤ 10% |
| **Pass Criteria** | % changes direction correctly and stays within 0–100 |
| **Status** | ☐ |

---

## TC-02 Sensor Reading — Water Tank

| Field | Value |
|---|---|
| **Objective** | Verify tank % tracks real water level |
| **Precondition** | Calibration done; tankEmpty=200, tankFull=2800 |
| **Steps** | 1. Empty tank — observe `tank`. 2. Fill to half — observe. 3. Fill to full — observe. |
| **Expected** | Empty→~0%, half→~50%, full→~100% (±10%) |
| **Pass Criteria** | % increases monotonically as water rises |
| **Status** | ☐ |

---

## TC-03 Auto-Watering — Normal Trigger

| Field | Value |
|---|---|
| **Objective** | Pump activates when soil <30% AND tank >15% |
| **Precondition** | Tank >15%; lockout not active |
| **Steps** | 1. Pull probe from soil (dry). 2. Wait for soil to read <30%. 3. Observe relay click and pump. 4. Time pump run. |
| **Expected** | Pump runs for exactly 4 seconds, then stops |
| **Pass Criteria** | Relay clicks ON, pump runs, relay clicks OFF after 4 s |
| **Status** | ☐ |

---

## TC-04 Auto-Watering — 30-Minute Lockout

| Field | Value |
|---|---|
| **Objective** | Pump does not trigger again within 30 minutes of last run |
| **Steps** | 1. Trigger auto-water (TC-03). 2. Immediately dry the probe again. 3. Observe for 2 minutes. |
| **Expected** | Pump stays off; Serial/log shows "lockout active" |
| **Pass Criteria** | No second pump run within 30 minutes |
| **Status** | ☐ |

---

## TC-05 Auto-Watering — Tank Safety Hard Stop

| Field | Value |
|---|---|
| **Objective** | Pump never runs when tank ≤ 5% |
| **Steps** | 1. Calibrate tankFull to a low raw value so tank reads ≤5%. 2. Dry the probe so soil <30%. 3. Observe. |
| **Expected** | Pump does NOT activate; red LED lights |
| **Pass Criteria** | Pump output stays LOW, red LED ON |
| **Status** | ☐ |

---

## TC-06 Manual Watering — WebSocket Command

| Field | Value |
|---|---|
| **Objective** | `{"cmd":"water"}` from UI triggers pump regardless of soil % and lockout |
| **Steps** | 1. Keep soil wet (>45%). 2. Open browser UI. 3. Click "Water Now" button. 4. Observe. |
| **Expected** | Pump runs 4 s; tank check still applies |
| **Pass Criteria** | Pump activates and stops after 4 s |
| **Status** | ☐ |

---

## TC-07 LED Status Indicators

| Field | Value |
|---|---|
| **Objective** | Correct LED lights for each state |
| **Steps** | 1. Healthy plant (soil≥45%, tank>15%) → Green. 2. Dry soil (soil<45%, tank OK) → Yellow. 3. Low tank (tank≤15%) → Red. |
| **Expected** | One LED active at a time, correct colour per state |
| **Pass Criteria** | All three states visually confirmed |
| **Status** | ☐ |

---

## TC-08 Serial Calibration

| Field | Value |
|---|---|
| **Objective** | d/w/e/f commands save values to EEPROM and persist |
| **Steps** | 1. Calibrate all four values. 2. Note the raw values printed. 3. Power-cycle the ESP32. 4. Confirm same % readings without recalibrating. |
| **Expected** | Readings match pre-power-cycle values after reboot |
| **Pass Criteria** | EEPROM read matches what was written |
| **Status** | ☐ |

---

## TC-09 Prediction — Falling Soil

| Field | Value |
|---|---|
| **Objective** | `predictHours` is a positive number when soil is falling |
| **Steps** | 1. Run simulator with soil falling at 0.5%/min. 2. After 5+ readings, observe `predictHours` in UI overlay. |
| **Expected** | `predictHours` ≈ 1.0 for soil at 60% falling at 0.5%/min |
| **Pass Criteria** | Value is numeric, > 0, and roughly matches manual calculation |
| **Status** | ☐ |

---

## TC-10 Prediction — Stable Soil

| Field | Value |
|---|---|
| **Objective** | `predictHours` is null when soil is not falling |
| **Steps** | 1. Keep soil stable at 60%. 2. Observe `predictHours` in UI overlay. |
| **Expected** | `predictHours` = null; UI shows "—" or "Stable" |
| **Pass Criteria** | No false-positive prediction |
| **Status** | ☐ |

---

## TC-11 Unit Tests — predict.js

| Field | Value |
|---|---|
| **Objective** | All unit tests pass with `npm test` |
| **Steps** | `cd server && npm test` |
| **Expected** | 5 tests pass, 0 failures |
| **Pass Criteria** | Exit code 0, all assertions green |
| **Status** | ☐ |

---

## TC-12 Telegram — /status Command

| Field | Value |
|---|---|
| **Objective** | Bot replies with current sensor values |
| **Steps** | 1. Start server with valid TELEGRAM_TOKEN. 2. Send `/status` to bot. |
| **Expected** | Reply contains soil%, tank%, temp, hum, pump state |
| **Pass Criteria** | All fields present in reply |
| **Status** | ☐ |

---

## TC-13 Telegram — Alert Cooldown

| Field | Value |
|---|---|
| **Objective** | Same alert type not sent more than once per 3 hours |
| **Steps** | 1. Trigger dry-soil alert. 2. Trigger again within 3 hours. 3. Observe Telegram. |
| **Expected** | Second alert not sent |
| **Pass Criteria** | Only one message received for two events within 3 h |
| **Status** | ☐ |

---

## TC-14 3D UI — Plant Droops When Dry

| Field | Value |
|---|---|
| **Objective** | Three.js plant droops and changes colour at soil <30% |
| **Steps** | 1. Run simulator. 2. Wait for soil to drop to 25%. 3. Observe browser. |
| **Expected** | Leaves/stem rotate downward; colour shifts to yellow-brown |
| **Pass Criteria** | Visual change is clearly noticeable |
| **Status** | ☐ |

---

## TC-15 3D UI — Tank Level Visual

| Field | Value |
|---|---|
| **Objective** | Tank mesh height tracks tank % |
| **Steps** | 1. Simulator starts at tank=80%. 2. Watch tank drain to 30%. |
| **Expected** | Blue tank fill mesh shrinks continuously |
| **Pass Criteria** | Visual tank level correlates with reported % |
| **Status** | ☐ |

---

## TC-16 WebSocket Reconnect

| Field | Value |
|---|---|
| **Objective** | ESP32 reconnects automatically if server restarts |
| **Steps** | 1. Firmware running, connected. 2. Kill and restart Node server. 3. Wait 10 s. |
| **Expected** | ESP32 reconnects; data resumes |
| **Pass Criteria** | Data visible in UI within 15 s of server restart |
| **Status** | ☐ |
