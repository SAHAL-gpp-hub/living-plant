/*
 * living_plant_esp32.ino
 * Living Plant — ESP32 firmware
 *
 * Hardware:
 *   Soil moisture (LM393 AO)  → GPIO 34  (ADC1_CH6)
 *   Soil sensor power          → GPIO 25  (digital OUT, avoids ADC2)
 *   HW-038 tank level signal  → GPIO 35  (ADC1_CH7)
 *   DHT11 data                → GPIO 27
 *   Relay IN (active-LOW)     → GPIO 26
 *   LED Green                 → GPIO 16
 *   LED Yellow                → GPIO 17
 *   LED Red                   → GPIO 18
 *
 * WiFi credentials and server address live in config.h (gitignored).
 * Copy config.h.example → config.h and fill in your values.
 *
 * Libraries required (install via Arduino Library Manager):
 *   - WebSockets by Markus Sattler  (search "WebSockets")
 *   - DHT sensor library by Adafruit
 *   - ArduinoJson by Benoit Blanchon (v6)
 *   - EEPROM  (built-in ESP32 core)
 *
 * Serial baud: 115200
 * Calibration commands (no line ending): d=dry, w=wet, e=empty, f=full
 */

#include "config.h"
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <DHT.h>
#include <EEPROM.h>
#include <ArduinoJson.h>

// ── Pin definitions ─────────────────────────────────────────────────────────
#define PIN_SOIL_AO     34   // ADC1: soil moisture analog output
#define PIN_SOIL_PWR    25   // Digital output: powers soil module (gated to reduce electrolysis)
#define PIN_TANK_AO     35   // ADC1: water tank level analog signal
#define PIN_DHT         27   // DHT11 data
#define PIN_RELAY       26   // Relay IN — active-LOW (LOW = pump on)
#define PIN_LED_GREEN   16
#define PIN_LED_YELLOW  17
#define PIN_LED_RED     18

// ── Thresholds ───────────────────────────────────────────────────────────────
#define SOIL_DRY_PCT      30   // % below which auto-water triggers
#define SOIL_WARN_PCT     45   // % below which yellow LED lights
#define TANK_LOW_PCT      15   // % below which pump is blocked and red LED on
#define TANK_HARD_STOP    5    // % at or below which pump is hard-stopped absolutely
#define PUMP_RUN_MS       4000UL  // 4 seconds per watering cycle
#define PUMP_LOCKOUT_MS   1800000UL  // 30 minutes between auto-water events
#define SEND_INTERVAL_MS  2000UL    // JSON send interval

// ── EEPROM layout ────────────────────────────────────────────────────────────
// Address 0: soilDry (int, 4 bytes)
// Address 4: soilWet (int, 4 bytes)
// Address 8: tankEmpty (int, 4 bytes)
// Address 12: tankFull (int, 4 bytes)
#define EEPROM_SIZE       16
#define ADDR_SOIL_DRY     0
#define ADDR_SOIL_WET     4
#define ADDR_TANK_EMPTY   8
#define ADDR_TANK_FULL    12

// ── Default calibration values (before first calibration) ────────────────────
#define DEFAULT_SOIL_DRY    3200
#define DEFAULT_SOIL_WET    1200
#define DEFAULT_TANK_EMPTY  200
#define DEFAULT_TANK_FULL   2800

// ── Globals ──────────────────────────────────────────────────────────────────
DHT dht(PIN_DHT, DHT11);
WebSocketsClient wsClient;

int soilDry, soilWet, tankEmpty, tankFull;  // calibration values from EEPROM

bool pumpActive = false;
unsigned long pumpStartMs = 0;
unsigned long lastPumpMs  = 0;  // when the last auto-pump event started
unsigned long lastSendMs  = 0;

bool wsConnected = false;
bool manualWaterRequested = false;  // set by incoming WebSocket cmd

// ── EEPROM helpers ───────────────────────────────────────────────────────────
void eepromWriteInt(int addr, int val) {
  EEPROM.put(addr, val);
  EEPROM.commit();
}

int eepromReadInt(int addr) {
  int val;
  EEPROM.get(addr, val);
  return val;
}

void loadCalibration() {
  EEPROM.begin(EEPROM_SIZE);
  soilDry   = eepromReadInt(ADDR_SOIL_DRY);
  soilWet   = eepromReadInt(ADDR_SOIL_WET);
  tankEmpty = eepromReadInt(ADDR_TANK_EMPTY);
  tankFull  = eepromReadInt(ADDR_TANK_FULL);

  // Sanity-check: if values are uninitialised (0 or 0xFFFF), use defaults
  if (soilDry == 0 || soilDry == 0xFFFF || soilWet == 0 || soilWet == 0xFFFF) {
    soilDry   = DEFAULT_SOIL_DRY;
    soilWet   = DEFAULT_SOIL_WET;
    tankEmpty = DEFAULT_TANK_EMPTY;
    tankFull  = DEFAULT_TANK_FULL;
    Serial.println("[cal] EEPROM empty, using defaults");
  } else {
    Serial.printf("[cal] Loaded: soilDry=%d soilWet=%d tankEmpty=%d tankFull=%d\n",
                  soilDry, soilWet, tankEmpty, tankFull);
  }
}

// ── Sensor reading ───────────────────────────────────────────────────────────
int readSoilRaw() {
  // Power the sensor for a brief moment before sampling.
  // GPIO 25 is used as digital output (NOT as ADC2) so WiFi coexists.
  digitalWrite(PIN_SOIL_PWR, HIGH);
  delay(10);  // settle time: LM393 output stabilises in ~5 ms
  int raw = analogRead(PIN_SOIL_AO);
  digitalWrite(PIN_SOIL_PWR, LOW);  // cut power to slow electrolysis
  return raw;
}

int readTankRaw() {
  return analogRead(PIN_TANK_AO);
}

// Map raw ADC to 0-100%, clamped, with inversion for soil (dry = high ADC)
int toSoilPct(int raw) {
  // soilDry > soilWet, so we invert: pct = 100*(raw - soilDry)/(soilWet - soilDry)
  // which equals map(raw, soilDry, soilWet, 0, 100) with the high/low swapped
  int pct = map(raw, soilDry, soilWet, 0, 100);
  return constrain(pct, 0, 100);
}

int toTankPct(int raw) {
  int pct = map(raw, tankEmpty, tankFull, 0, 100);
  return constrain(pct, 0, 100);
}

// ── LED helpers ──────────────────────────────────────────────────────────────
void setLEDs(bool green, bool yellow, bool red) {
  digitalWrite(PIN_LED_GREEN,  green  ? HIGH : LOW);
  digitalWrite(PIN_LED_YELLOW, yellow ? HIGH : LOW);
  digitalWrite(PIN_LED_RED,    red    ? HIGH : LOW);
}

void updateLEDs(int soilPct, int tankPct) {
  if (tankPct <= TANK_LOW_PCT) {
    setLEDs(false, false, true);   // red: tank critically low
  } else if (soilPct < SOIL_WARN_PCT) {
    setLEDs(false, true, false);   // yellow: soil getting dry
  } else {
    setLEDs(true, false, false);   // green: all good
  }
}

// ── Pump control ─────────────────────────────────────────────────────────────
void startPump() {
  // Relay is active-LOW: driving IN LOW closes COM→NO, completing pump circuit
  digitalWrite(PIN_RELAY, LOW);
  pumpActive   = true;
  pumpStartMs  = millis();
  Serial.println("[pump] ON");
}

void stopPump() {
  digitalWrite(PIN_RELAY, HIGH);  // open relay
  if (pumpActive) {
    lastPumpMs = millis();  // record when we last ran (for lockout timer)
    Serial.println("[pump] OFF");
  }
  pumpActive = false;
}

// ── WebSocket event handler ──────────────────────────────────────────────────
void wsEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED:
      wsConnected = true;
      Serial.printf("[ws] Connected to %s:%d/device\n", SERVER_HOST, SERVER_PORT);
      break;

    case WStype_DISCONNECTED:
      wsConnected = false;
      Serial.println("[ws] Disconnected");
      break;

    case WStype_TEXT: {
      // Incoming command from server (relayed from UI or Telegram /water)
      StaticJsonDocument<128> doc;
      DeserializationError err = deserializeJson(doc, payload, length);
      if (!err && doc["cmd"] == "water") {
        Serial.println("[ws] Received manual water command");
        manualWaterRequested = true;
      }
      break;
    }

    case WStype_ERROR:
      Serial.println("[ws] Error");
      break;

    default:
      break;
  }
}

// ── JSON send ────────────────────────────────────────────────────────────────
void sendData(int soilPct, int tankPct, float temp, float hum, bool pump,
              int soilRaw, int tankRaw) {
  if (!wsConnected) return;

  StaticJsonDocument<256> doc;
  doc["soil"]    = soilPct;
  doc["tank"]    = tankPct;
  doc["temp"]    = serialized(String(temp, 1));
  doc["hum"]     = serialized(String(hum, 1));
  doc["pump"]    = pump;
  doc["soilRaw"] = soilRaw;
  doc["tankRaw"] = tankRaw;

  String out;
  serializeJson(doc, out);
  wsClient.sendTXT(out);
}

// ── Serial calibration ───────────────────────────────────────────────────────
void handleCalibration(char cmd, int soilRaw, int tankRaw) {
  switch (cmd) {
    case 'd':
      soilDry = soilRaw;
      eepromWriteInt(ADDR_SOIL_DRY, soilDry);
      Serial.printf("[cal] soilDry = %d (saved)\n", soilDry);
      break;
    case 'w':
      soilWet = soilRaw;
      eepromWriteInt(ADDR_SOIL_WET, soilWet);
      Serial.printf("[cal] soilWet = %d (saved)\n", soilWet);
      break;
    case 'e':
      tankEmpty = tankRaw;
      eepromWriteInt(ADDR_TANK_EMPTY, tankEmpty);
      Serial.printf("[cal] tankEmpty = %d (saved)\n", tankEmpty);
      break;
    case 'f':
      tankFull = tankRaw;
      eepromWriteInt(ADDR_TANK_FULL, tankFull);
      Serial.printf("[cal] tankFull = %d (saved)\n", tankFull);
      break;
  }
}

// ── WiFi connect ─────────────────────────────────────────────────────────────
void connectWiFi() {
  Serial.printf("[wifi] Connecting to %s", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\n[wifi] Connected, IP: %s\n", WiFi.localIP().toString().c_str());
}

// ── Setup ────────────────────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n[boot] Living Plant ESP32 starting...");

  // Outputs
  pinMode(PIN_SOIL_PWR,  OUTPUT);
  pinMode(PIN_RELAY,     OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW,OUTPUT);
  pinMode(PIN_LED_RED,   OUTPUT);

  // Relay default HIGH = open (pump off). Set immediately to avoid spurious activation.
  digitalWrite(PIN_RELAY, HIGH);
  digitalWrite(PIN_SOIL_PWR, LOW);

  loadCalibration();
  dht.begin();

  connectWiFi();

  // WebSocketsClient: host, port, path
  wsClient.begin(SERVER_HOST, SERVER_PORT, "/device");
  wsClient.onEvent(wsEvent);
  // Reconnect automatically every 5 s if disconnected
  wsClient.setReconnectInterval(5000);

  Serial.println("[boot] Ready. Calibration: d=dry w=wet e=empty f=full");
}

// ── Loop ─────────────────────────────────────────────────────────────────────
void loop() {
  wsClient.loop();  // must be called frequently for WebSocket keepalive

  unsigned long now = millis();

  // ── Read sensors ──────────────────────────────────────────────────────────
  int   soilRaw = readSoilRaw();
  int   tankRaw = readTankRaw();
  int   soilPct = toSoilPct(soilRaw);
  int   tankPct = toTankPct(tankRaw);
  float temp    = dht.readTemperature();
  float hum     = dht.readHumidity();

  // DHT11 can return NaN on read failure; fall back to 0.0 to avoid JSON issues
  if (isnan(temp)) temp = 0.0;
  if (isnan(hum))  hum  = 0.0;

  // ── Serial calibration input ──────────────────────────────────────────────
  if (Serial.available()) {
    char cmd = (char)Serial.read();
    handleCalibration(cmd, soilRaw, tankRaw);
  }

  // ── Pump: stop if run duration exceeded ───────────────────────────────────
  if (pumpActive && (now - pumpStartMs >= PUMP_RUN_MS)) {
    stopPump();
  }

  // ── Pump: hard stop if tank critically low ────────────────────────────────
  if (pumpActive && tankPct <= TANK_HARD_STOP) {
    Serial.println("[pump] Hard stop: tank critically low");
    stopPump();
  }

  // ── Manual water command (from WebSocket) ─────────────────────────────────
  if (manualWaterRequested) {
    manualWaterRequested = false;
    if (tankPct > TANK_HARD_STOP) {
      if (!pumpActive) startPump();
    } else {
      Serial.println("[pump] Manual cmd rejected: tank too low");
    }
  }

  // ── Auto-water logic ──────────────────────────────────────────────────────
  if (!pumpActive) {
    bool lockoutExpired = (lastPumpMs == 0) || (now - lastPumpMs >= PUMP_LOCKOUT_MS);
    if (soilPct < SOIL_DRY_PCT && tankPct > TANK_LOW_PCT && lockoutExpired) {
      startPump();
    }
  }

  // ── LED update ────────────────────────────────────────────────────────────
  updateLEDs(soilPct, tankPct);

  // ── Send JSON every SEND_INTERVAL_MS ─────────────────────────────────────
  if (now - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = now;
    sendData(soilPct, tankPct, temp, hum, pumpActive, soilRaw, tankRaw);
    Serial.printf("[data] soil=%d%% (%d) tank=%d%% (%d) temp=%.1f hum=%.1f pump=%s\n",
                  soilPct, soilRaw, tankPct, tankRaw, temp, hum,
                  pumpActive ? "ON" : "off");
  }
}
