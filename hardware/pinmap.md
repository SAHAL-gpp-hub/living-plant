# Pin Map — Living Plant ESP32

## ESP32 GPIO Assignments

| Signal | GPIO | Direction | Notes |
|---|---|---|---|
| Soil Moisture AO | **34** | INPUT (ADC1_CH6) | ADC1 only — ADC2 unavailable when WiFi active |
| Soil Sensor Power | **25** | OUTPUT | Drive HIGH before reading, LOW after to reduce electrolysis |
| Water Tank Signal | **35** | INPUT (ADC1_CH7) | ADC1 only |
| DHT11 Data | **27** | INPUT | 4.7 kΩ pull-up built into most modules |
| Relay IN | **26** | OUTPUT | Active-LOW: `LOW` energises coil → closes COM-NO → pump on |
| LED Green | **16** | OUTPUT | 220 Ω series resistor to GND |
| LED Yellow | **17** | OUTPUT | 220 Ω series resistor to GND |
| LED Red | **18** | OUTPUT | 220 Ω series resistor to GND |

## Power Rails

| Rail | Source | Consumers |
|---|---|---|
| 3.3 V | ESP32 3V3 pin | Sensors (DHT11, soil module AO, tank sensor signal) |
| 5 V (USB) | USB or external 5 V | ESP32 VIN, relay coil (via JD-VCC) |
| 5 V (pump) | Dedicated 5 V supply or same USB rail if ≥1 A | Pump through relay COM → NO |

> **Warning**: Do not power the pump from the ESP32 5 V pin alone — the ESP32 USB trace fuse trips at ~500 mA and the pump inrush can exceed this.

## ADC Notes

- GPIO 34 and 35 are **input-only** (no internal pull-up/down) — this is correct for ADC use.
- ADC resolution: 12-bit → 0–4095.
- ADC1 is the only ADC usable while WiFi radio is on; ADC2 (GPIO 0, 2, 4, 12–15, 25–27) conflicts with the RF subsystem.
- The ESP32 ADC is non-linear near the rails; calibrate at realistic operating voltages.
