# Wiring Guide — Living Plant

## Pin Connection Table

| Component | Component Pin | ESP32 GPIO | Notes |
|---|---|---|---|
| Soil Moisture Module | AO (Analog Out) | **34** | ADC1_CH6; input-only pin |
| Soil Moisture Module | VCC | **25** | GPIO output — power-gates the sensor to reduce electrolysis |
| Soil Moisture Module | GND | GND | Common ground |
| HW-038 Water Level | Signal (S) | **35** | ADC1_CH7; input-only pin |
| HW-038 Water Level | + | 3V3 | Can also use GPIO-gated power (optional) |
| HW-038 Water Level | – (GND) | GND | Common ground |
| DHT11 | Data | **27** | 4.7 kΩ pull-up to 3V3 (usually built into module) |
| DHT11 | VCC | 3V3 | |
| DHT11 | GND | GND | |
| Relay Module | IN | **26** | Active-LOW: drive LOW to close relay |
| Relay Module | VCC | 5V (VIN) | Relay coil supply |
| Relay Module | GND | GND | |
| LED Green | Anode (+) | **16** | Through 220 Ω resistor |
| LED Yellow | Anode (+) | **17** | Through 220 Ω resistor |
| LED Red | Anode (+) | **18** | Through 220 Ω resistor |
| All LEDs | Cathode (–) | GND | Common ground |

---

## Step-by-Step Wiring

### Step 1 — Power Rails
1. Connect ESP32 **GND** to the breadboard negative rail.
2. Connect ESP32 **3V3** to the breadboard positive rail (3.3 V).
3. Bring a separate 5 V source (USB power bank or phone charger) to a second positive rail for the relay and pump. Do **not** mix 5 V pump current through the ESP32 VIN pin trace.

### Step 2 — DHT11
1. Place the DHT11 module on the breadboard.
2. DHT11 **VCC** → 3.3 V rail.
3. DHT11 **GND** → GND rail.
4. DHT11 **Data** → GPIO 27 (and a 4.7 kΩ pull-up resistor to 3.3 V if bare sensor, not module).

### Step 3 — Soil Moisture Sensor
1. Place the LM393 comparator module on the breadboard.
2. Module **VCC** → GPIO 25 (the firmware drives this HIGH only while reading, to limit electrolysis).
3. Module **GND** → GND rail.
4. Module **AO** (analog output) → GPIO 34.
5. Insert the two probe pins into the pot soil.

> **Note**: Using GPIO 25 as power means the sensor only has voltage for ~10 ms per 2 s cycle. This dramatically extends probe lifetime. GPIO 25 is a DAC-capable pin; configure it as a digital OUTPUT in firmware.

### Step 4 — Water Level Sensor (HW-038)
1. HW-038 **+** → 3V3 rail (or a gated GPIO output for even longer life).
2. HW-038 **–** → GND rail.
3. HW-038 **S** (Signal) → GPIO 35.
4. Submerge the sensor in the water tank/container at the side, with the exposed contacts facing toward the water level.

### Step 5 — Relay Module
1. Relay **GND** → GND rail.
2. Relay **VCC** → 5 V rail.
3. Relay **IN** → GPIO 26. Active-LOW: the firmware initialises this pin HIGH (relay open). Driving it LOW energises the coil.
4. Connect the pump's positive wire to relay **COM** (common).
5. Connect relay **NO** (normally-open) to the 5 V pump supply positive.
6. Connect the pump's negative wire directly to the pump supply GND.

### Step 6 — LEDs
For each LED (green, yellow, red):
1. Place a 220 Ω resistor from the assigned GPIO pin row.
2. LED **anode (+, longer leg)** → resistor other end.
3. LED **cathode (–, shorter leg)** → GND rail.

---

## Pump Power Circuit

```
[5V Supply +] ──► [Relay COM] ──► [Relay NO] ──► [Pump +]
[5V Supply –] ──────────────────────────────────► [Pump –]
                                  ↑
                         ESP32 GPIO 26 closes this path
                         (active-low: LOW = relay energised)
```

The pump circuit is **completely galvanically isolated** from the ESP32 logic. The relay coil (5 V) is powered from the supply via the relay VCC/GND pins; the contact side switches the pump's own supply.

---

## Safety Notes

1. **Never connect pump directly to ESP32 GPIO** — 200+ mA will destroy the pin or the board.
2. **Flyback protection**: Most relay modules include a flyback diode across the coil. If using a bare relay, add a 1N4007 diode across the coil contacts (cathode to positive rail).
3. **Water and electronics**: Keep all breadboard connections elevated above the water reservoir. Use a waterproof container for the tank.
4. **Pump dry-run**: Do not run the pump without water — mini submersible pumps have no dry-run protection and will burn out in seconds.
5. **Electrolysis**: Resistive soil sensors corrode over time. The firmware gates power (GPIO 25) to minimise this. Plan to replace probes every 1–3 months of continuous use.
6. **ADC2 conflict**: GPIO 25 is also `ADC2_CH8`. The firmware uses it as a **digital output only** — no ADC reads on GPIO 25. All ADC reads use GPIO 34 and 35 (ADC1).
