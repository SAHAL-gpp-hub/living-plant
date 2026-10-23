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
// A magic number is stored first; if it doesn't match we know EEPROM is blank
// or corrupted and we fall back to safe defaults.
// Address 0:  magic   (uint32_t, 4 bytes) = 0xB10C
// Address 4:  soilDry (int16_t,  2 bytes)
// Address 6:  soilWet (int16_t,  2 bytes)
// Address 8:  tankEmpty (int16_t, 2 bytes)
// Address 10: tankFull  (int16_t, 2 bytes)
#define EEPROM_SIZE       16
#define CAL_MAGIC         0xB10CUL

// ── Default calibration values (before first calibration) ────────────────────
#define DEFAULT_SOIL_DRY    3000
#define DEFAULT_SOIL_WET    1300
#define DEFAULT_TANK_EMPTY  200
#define DEFAULT_TANK_FULL   2200

// ── Globals ──────────────────────────────────────────────────────────────────
DHT dht(PIN_DHT, DHT11);
WebSocketsClient wsClient;

// Calibration struct — mirrors your original's layout with magic-number safety
struct Cal {
  uint32_t magic;    // must equal CAL_MAGIC; detects blank/corrupt EEPROM
  int16_t  soilDry;
  int16_t  soilWet;
  int16_t  tankEmpty;
  int16_t  tankFull;
} cal;

bool pumpActive = false;
unsigned long pumpStartMs = 0;
unsigned long lastPumpMs  = 0;  // when the last auto-pump event started
unsigned long lastSendMs  = 0;

bool wsConnected = false;
bool manualWaterRequested = false;  // set by incoming WebSocket cmd

// ── EEPROM helpers ───────────────────────────────────────────────────────────
void saveCal() {
  EEPROM.put(0, cal);
  EEPROM.commit();
}

void loadCalibration() {
  EEPROM.begin(EEPROM_SIZE);
  EEPROM.get(0, cal);
  // Magic number check: if blank or corrupted, load safe defaults
  if (cal.magic != CAL_MAGIC) {
    cal = { CAL_MAGIC, DEFAULT_SOIL_DRY, DEFAULT_SOIL_WET,
                       DEFAULT_TANK_EMPTY, DEFAULT_TANK_FULL };
    saveCal();
    Serial.println("[cal] EEPROM blank/corrupt — loaded defaults, please calibrate");
  } else {
    Serial.printf("[cal] Loaded: soilDry=%d soilWet=%d tankEmpty=%d tankFull=%d\n",
                  cal.soilDry, cal.soilWet, cal.tankEmpty, cal.tankFull);
  }
}

// ── Sensor reading ───────────────────────────────────────────────────────────
/**
 * Average 16 ADC reads to fight the ESP32's notoriously noisy ADC.
 * Your original used this technique — it's genuinely better than a single read.
 */
int avgRead(int pin) {
  long sum = 0;
  for (int i = 0; i < 16; i++) { sum += analogRead(pin); delay(2); }
  return (int)(sum / 16);
}

int readSoilRaw() {
  // Power the sensor, wait 60 ms for LM393 output to fully stabilise, then sample.
  // 60 ms (from your original) is safer than 10 ms — the comparator can be slow.
  digitalWrite(PIN_SOIL_PWR, HIGH);
  delay(60);
  int raw = avgRead(PIN_SOIL_AO);
  digitalWrite(PIN_SOIL_PWR, LOW);  // cut power to slow electrolysis
  return raw;
}

int readTankRaw() {
  return avgRead(PIN_TANK_AO);
}

// Map raw ADC to 0-100%, clamped, with inversion for soil (dry = high ADC)
int toSoilPct(int raw) {
  int pct = map(raw, cal.soilDry, cal.soilWet, 0, 100);
  return constrain(pct, 0, 100);
}

int toTankPct(int raw) {
  int pct = map(raw, cal.tankEmpty, cal.tankFull, 0, 100);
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
    case 'd': cal.soilDry   = soilRaw;  break;
    case 'w': cal.soilWet   = soilRaw;  break;
    case 'e': cal.tankEmpty = tankRaw;  break;
    case 'f': cal.tankFull  = tankRaw;  break;
    default:  return;  // ignore other keys
  }
  saveCal();
  Serial.printf("[cal] Saved '%c'. dry=%d wet=%d empty=%d full=%d\n",
                cmd, cal.soilDry, cal.soilWet, cal.tankEmpty, cal.tankFull);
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
