# Calibration Results Record — Living Plant

Use this document to record the raw ADC calibration values for your hardware setup.

## How to Calibrate
1. Open Arduino IDE Serial Monitor (or serial terminal) at **115200 baud** (no line ending).
2. Press **`d`** with the soil probe in dry air.
3. Press **`w`** with the soil probe in a glass of water.
4. Press **`e`** with the water tank sensor dry (in air).
5. Press **`f`** with the tank sensor submerged to the full line.
6. The values are automatically saved to EEPROM on the ESP32.

---

## Calibration Records Table

| Date | soilDry (d) | soilWet (w) | tankEmpty (e) | tankFull (f) | Notes |
|:---:|:---:|:---:|:---:|:---:|:---|
| | | | | | |
| | | | | | |
| | | | | | |

---

## Reference Ranges (12-bit ADC, 0–4095)

| Parameter | Key | Typical Range | Description |
|:---|:---:|:---:|:---|
| `soilDry` | `d` | 3000 – 3500 | Soil probe in open dry air |
| `soilWet` | `w` | 800 – 1400 | Soil probe submerged in water |
| `tankEmpty` | `e` | 100 – 400 | HW-038 sensor completely dry |
| `tankFull` | `f` | 2200 – 3000 | HW-038 sensor submerged to full mark |

> **Note**: For resistive soil probes, resistance is highest when dry (higher ADC value) and lowest when wet (lower ADC value). The firmware inverts this mapping to calculate 0–100% moisture.
