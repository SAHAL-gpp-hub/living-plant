# Calibration Guide — Living Plant

Calibration maps the raw 12-bit ADC values (0–4095) from each sensor to a 0–100% percentage. You must calibrate once before the readings are meaningful. Values are stored in EEPROM and survive power cycles.

---

## Equipment Needed

- USB cable connected to the ESP32
- Arduino IDE Serial Monitor (or any serial terminal) set to **115200 baud, no line ending**
- A cup of water (to wet the soil sensor)
- The water tank filled to its normal "full" mark
- A dry container (to simulate empty tank)

---

## Calibration Procedure

Open **Serial Monitor** at **115200 baud**. You will see the live readings print every 2 seconds:

```
soil=52% (raw=1842)  tank=73% (raw=2190)  temp=27.4  hum=61
```

### 1. Soil Sensor — Dry Reading (`d`)

1. Hold the soil moisture probe **in open air**, completely dry.
2. Wait one cycle (2 seconds) and confirm `soilRaw` has settled (e.g., ~3100–3500 for a dry probe in air).
3. Press **`d`** and hit Enter (or just `d` with no line ending, depending on your terminal).
4. The firmware prints: `Calibrated: soilDry = 3184 (saved to EEPROM)`

### 2. Soil Sensor — Wet Reading (`w`)

1. Dip the probe **into the cup of water** (or push it into fully saturated soil).
2. Wait one cycle for the value to settle (e.g., ~800–1400).
3. Press **`w`**.
4. The firmware prints: `Calibrated: soilWet = 1102 (saved to EEPROM)`

> **Important**: soilDry > soilWet because the resistive sensor has high resistance (high ADC value) when dry and low resistance (low ADC value) when wet. The firmware inverts this automatically.

### 3. Tank Sensor — Empty Reading (`e`)

1. Remove the HW-038 sensor from the tank (or empty the tank completely).
2. Hold the sensor in **open air** or an empty container — no water contact.
3. Wait one cycle (the `tankRaw` should be very low, ~100–400).
4. Press **`e`**.
5. The firmware prints: `Calibrated: tankEmpty = 220 (saved to EEPROM)`

### 4. Tank Sensor — Full Reading (`f`)

1. Fill the water tank to the **maximum safe level**.
2. Submerge the HW-038 sensor to the desired "100%" depth.
3. Wait one cycle for the value to settle (e.g., ~2400–3000).
4. Press **`f`**.
5. The firmware prints: `Calibrated: tankFull = 2750 (saved to EEPROM)`

---

## Verification

After all four steps, observe the live output:

```
soil=98% (raw=1102)  tank=100% (raw=2750)  ...
```

- Dip the soil probe partially into the water — soil % should drop toward 0%.
- Remove the sensor from the tank and let it air-dry — tank % should drop toward 0%.

If percentages are inverted or out of range, repeat the relevant calibration step.

---

## Factory Reset

To reset calibration to firmware defaults (soilDry=3200, soilWet=1200, tankEmpty=200, tankFull=2800), flash the firmware with `RESET_EEPROM` defined, or manually set each value by repeating the d/w/e/f steps.

---

## Calibration Values — Example Reference

| Key | Typical Raw Value | Meaning |
|---|---|---|
| soilDry | 3100 – 3500 | Probe in open air |
| soilWet | 800 – 1400 | Probe submerged in water |
| tankEmpty | 100 – 400 | Sensor exposed to air |
| tankFull | 2400 – 3000 | Sensor at maximum depth |

Your exact values depend on your sensor model, supply voltage, and probe condition.
