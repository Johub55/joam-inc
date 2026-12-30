/**
 * Flash-Once Firmware Sjablonen (v1 Raspberry Pi Pico W & v2 ESP32-2432S024 CYD)
 *
 * VEILIGHEID:
 * - Bevat GEEN Firebase API-sleutels, Firestore-URL's, wachtwoorden of pas-UID's.
 * - Authenticatie loopt via een per-terminal Device Token (X-Terminal-Id / X-Terminal-Token)
 *   of lokaal geconfigureerde secrets in LittleFS (/secrets.json) / ESP32 NVS Preferences.
 * - Ondersteunt een vaste lijst met max. 4 Wi-Fi/hotspot-netwerken + automatisch
 *   Captive Portal ("WerkPay-Setup" op 192.168.4.1) als backup + draadloze OTA-updates.
 */

export interface TerminalSecretsGeneratorInput {
  terminalId: string;
  serverUrl: string;
  deviceToken: string;
  wifiNetworks?: Array<{ ssid: string; password: string }>;
  firestoreDocBase?: string;
  firebaseApiKey?: string;
}

function escapeCString(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]/g, ' ');
}

export function buildTerminalSecretsHeader(input: TerminalSecretsGeneratorInput): string {
  const nets = (input.wifiNetworks || []).slice(0, 4);
  while (nets.length < 4) {
    nets.push({ ssid: '', password: '' });
  }
  const fsBase = String(input.firestoreDocBase || '').trim().replace(/\/+$/, '');
  const fsKey = String(input.firebaseApiKey || '').trim();

  return `#pragma once
// WerkPay Hardware Terminal Secrets (niet in openbare GitHub repo plaatsen!)
#define SECRET_TERMINAL_ID "${escapeCString(input.terminalId.trim())}"
#define SECRET_SERVER_URL "${escapeCString(input.serverUrl.trim().replace(/\/+$/, ''))}"
#define SECRET_DEVICE_TOKEN "${escapeCString(input.deviceToken.trim())}"

// Vaste lijst met max. 4 Wi-Fi / mobiele hotspot netwerken (op sterkte gesorteerd)
#define SECRET_WIFI_1_SSID "${escapeCString(nets[0].ssid.trim())}"
#define SECRET_WIFI_1_PASS "${escapeCString(nets[0].password)}"
#define SECRET_WIFI_2_SSID "${escapeCString(nets[1].ssid.trim())}"
#define SECRET_WIFI_2_PASS "${escapeCString(nets[1].password)}"
#define SECRET_WIFI_3_SSID "${escapeCString(nets[2].ssid.trim())}"
#define SECRET_WIFI_3_PASS "${escapeCString(nets[2].password)}"
#define SECRET_WIFI_4_SSID "${escapeCString(nets[3].ssid.trim())}"
#define SECRET_WIFI_4_PASS "${escapeCString(nets[3].password)}"

// Optioneel (voor statische GitHub Pages zonder WerkPay server -> direct via Firestore)
#define SECRET_FIRESTORE_DOC_BASE "${escapeCString(fsBase)}"
#define SECRET_FIRESTORE_API_KEY "${escapeCString(fsKey)}"
`;
}

export function buildTerminalSecretsJson(input: TerminalSecretsGeneratorInput): string {
  const nets = (input.wifiNetworks || [])
    .filter((w) => w.ssid.trim().length > 0)
    .slice(0, 4)
    .map((w) => ({ ssid: w.ssid.trim(), password: w.password }));
  const fsBase = String(input.firestoreDocBase || '').trim().replace(/\/+$/, '');
  const fsKey = String(input.firebaseApiKey || '').trim();

  return JSON.stringify(
    {
      terminalId: input.terminalId.trim(),
      serverUrl: input.serverUrl.trim().replace(/\/+$/, ''),
      deviceToken: input.deviceToken.trim(),
      ssid: nets[0]?.ssid || '',
      password: nets[0]?.password || '',
      wifiList: nets,
      firestoreDocBase: fsBase,
      firebaseApiKey: fsKey,
    },
    null,
    2
  );
}

// ============================================================================
// FIRMWARE v1: RASPBERRY PI PICO W (Flash-Once + OTA + Multi-WiFi + Captive Portal)
// ============================================================================
export const PICO_W_V4_SKETCH_CODE = `/*
 * ==============================================================================
 *  WERKPAY v4.0 - FLASH-ONCE PINAPPARAAT (RASPBERRY PI PICO W)
 * ==============================================================================
 *  - Eenmalig flashen via USB: nieuwe functies komen draadloos via OTA!
 *  - Geen Firebase API-sleutels of pas-UID's in de code (veilig voor GitHub).
 *  - Vaste lijst met max. 4 Wi-Fi/hotspot netwerken + 'WerkPay-Setup' (192.168.4.1)
 *    Captive Portal als backup (of houd '#' ingedrukt tijdens opstarten).
 *  - Vereiste Arduino Libraries (Library Manager):
 *      1. LiquidCrystal I2C (Frank de Brabander / Marco Schwartz)
 *      2. ArduinoJson (Benoit Blanchon - versie 7+)
 *      (Wire, WiFi, HTTPClient, HTTPUpdate, DNSServer, LittleFS zitten in RP2040 core)
 *  - Hardware Pinout (Raspberry Pi Pico W):
 *      LCD (0x27) & PN532 (0x24): SDA = GP4, SCL = GP5 (Switch 1=ON/1, Switch 2=OFF/0)
 *      4x4 Matrix Keypad        : Rijen = {13, 12, 11, 10}, Kolommen = {9, 8, 7, 6}
 *      Buzzer                   : GP14
 * ==============================================================================
 */

#include <Arduino.h>
#if __has_include("secrets.h")
  #include "secrets.h"
#endif
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <EEPROM.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

// --- DEFAULT PLACEHOLDERS (GEEN GEHEIMEN IN OPENBARE CODE) ---
#ifndef SECRET_TERMINAL_ID
  #define SECRET_TERMINAL_ID ""
#endif
#ifndef SECRET_SERVER_URL
  #define SECRET_SERVER_URL ""
#endif
#ifndef SECRET_DEVICE_TOKEN
  #define SECRET_DEVICE_TOKEN ""
#endif
#ifndef SECRET_WIFI_1_SSID
  #define SECRET_WIFI_1_SSID ""
#endif
#ifndef SECRET_WIFI_1_PASS
  #define SECRET_WIFI_1_PASS ""
#endif
#ifndef SECRET_WIFI_2_SSID
  #define SECRET_WIFI_2_SSID ""
#endif
#ifndef SECRET_WIFI_2_PASS
  #define SECRET_WIFI_2_PASS ""
#endif
#ifndef SECRET_WIFI_3_SSID
  #define SECRET_WIFI_3_SSID ""
#endif
#ifndef SECRET_WIFI_3_PASS
  #define SECRET_WIFI_3_PASS ""
#endif
#ifndef SECRET_WIFI_4_SSID
  #define SECRET_WIFI_4_SSID ""
#endif
#ifndef SECRET_WIFI_4_PASS
  #define SECRET_WIFI_4_PASS ""
#endif
#ifndef SECRET_FIRESTORE_DOC_BASE
  #define SECRET_FIRESTORE_DOC_BASE ""
#endif
#ifndef SECRET_FIRESTORE_API_KEY
  #define SECRET_FIRESTORE_API_KEY ""
#endif

// --- HARDWARE PINOUT (RASPBERRY PI PICO W) ---
#define I2C_SDA_PIN 4
#define I2C_SCL_PIN 5
#define BUZZER_PIN  14
#define PN532_I2C_ADDR 0x24

#define FIRMWARE_VERSION "4.0.2"
#define HW_TYPE "v1_picow"
#define MAX_WIFI_SLOTS 4

LiquidCrystal_I2C lcd(0x27, 16, 2);
WebServer setupPortalServer(80);
DNSServer dnsServer;

struct WifiSlot {
  char ssid[64];
  char pass[64];
};

struct WifiPrefsV3 {
  char magic[4];
  char ssid[64];
  char pass[64];
  char terminalId[32];
  char firestoreDocBase[192];
  char firebaseApiKey[64];
};

struct WifiPrefsV4 {
  char magic[4]; // "WPW4"
  char terminalId[32];
  char serverUrl[160];
  char deviceToken[96];
  WifiSlot wifi[MAX_WIFI_SLOTS];
  char firestoreDocBase[192];
  char firebaseApiKey[64];
};

WifiSlot wifiSlots[MAX_WIFI_SLOTS];
String activeSsid = "";
String activePass = "";
String activeTerminalId = "";
String activeServerUrl = "";
String activeDeviceToken = "";
String activeFirestoreDocBase = "";
String activeFirestoreApiKey = "";
bool littleFsReady = false;
bool apPortalActive = false;
String serialRxBuffer = "";

// --- GHOST-VRIJE 4x4 KEYPAD ---
const byte ROWS = 4;
const byte COLS = 4;
char hexaKeys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[ROWS] = {13, 12, 11, 10};
byte colPins[COLS] = {9, 8, 7, 6};

unsigned long laatsteToetsTijd = 0;
unsigned long lastKeyActivityMs = 0;
const unsigned long KEY_RELEASE_DEBOUNCE_MS = 25;
bool keyArmed = true;
char lastRawKey = 0;
unsigned long keyZeroSinceMs = 0;

unsigned long buzzerOffAt = 0;
bool buzzerActive = false;
bool nfcReady = false;
bool useSoftI2cNfc = false;
String nfcFirmwareText = "";
String nfcDiagNote = "Controleren...";
String lastBbDiag = "";
byte lastNfcWriteErr = 0;

enum NfcPollPhase { NFC_IDLE, NFC_WAIT_ACK, NFC_WAIT_TAG };
NfcPollPhase nfcPhase = NFC_IDLE;
unsigned long nfcPhaseAtMs = 0;
unsigned long lastNfcScanMs = 0;
unsigned long lastNfcReadyCheckMs = 0;
unsigned long lastNfcRecoverMs = 0;
unsigned long lastScanUiTickMs = 0;
bool scanUiDotOn = false;
byte nfcConsecutiveErrors = 0;
const unsigned long NFC_SCAN_INTERVAL_MS = 140;

bool webServerStarted = false;
bool needsBootOnlinePatch = false;
int lastCloudHttpCode = 0;
String lastCloudNote = "Nog niet verbonden";
String lastUidSeen = "";
char lastKeySeen = 0;
String availableOtaVersion = "";
String availableOtaUrl = "";
String dismissedOtaVersion = "";
int lastOtaLcdPct = -1;

// --- KLOK & HEARTBEAT ---
bool hasServerEpoch = false;
int64_t serverEpochOffsetSec = 0;
unsigned long lastHeartbeatMs = 0;
bool sentInitialHeartbeat = false;
const unsigned long HEARTBEAT_INTERVAL_MS = 120000;
unsigned long localWakeFastUntilMs = 0;
unsigned long lastActiveStateMs = 0;

// --- LIVE DB CONFIGURATIE ---
String cfgCustomLine1 = "";
String cfgCustomLine2 = "";
String cfgTempLine1 = "";
String cfgTempLine2 = "";
unsigned long cfgTempDurationSec = 0;
String cfgTempMsgId = "";
String dismissedTempMsgId = "";
unsigned long tempMsgStartedMs = 0;
bool tempMsgActive = false;

String cfgBellReplyId = "";
String dismissedBellReplyId = "";
String cfgBellReplyLine1 = "";
String cfgBellReplyLine2 = "";
unsigned long cfgBellReplyDurationSec = 0;
unsigned long bellReplyStartedMs = 0;
bool bellReplyActive = false;

bool cfgNfcEnabled = true;
bool cfgKeypadEnabled = true;
bool cfgScreenEnabled = true;
bool cfgDisplayTextEnabled = true;
bool cfgBacklightEnabled = true;
bool hasAppliedInitialDisplayPower = false;
bool localScreenState = true;
bool localDisplayTextState = true;
bool localBacklightState = true;

String cfgKeyActionA = "cancel";
String cfgKeyActionB = "balance_check";
String cfgKeyActionC = "clear";
String cfgKeyActionD = "beep";
String cfgKeyActionStar = "clear";
String cfgKeyActionHash = "none";

String cfgScanKeyA = "cancel";
String cfgScanKeyB = "none";
String cfgScanKeyC = "none";
String cfgScanKeyD = "none";

String cfgPinKeyA = "cancel";
String cfgPinKeyB = "none";
String cfgPinKeyC = "clear";
String cfgPinKeyD = "confirm";

String cfgTextIdle1 = "";
String cfgTextIdle2 = "";
String cfgTextPayCard1 = "";
String cfgTextPayCard2 = "";
String cfgTextPayPin1 = "";
String cfgTextPayPin2 = "";
String cfgTextLink1 = "";
String cfgTextLink2 = "";
String cfgTextCheck1 = "";
String cfgTextCheck2 = "";
String cfgTextApproved1 = "";
String cfgTextApproved2 = "";
String cfgTextDeclined1 = "";
String cfgTextDeclined2 = "";
bool scanLine2IsCustom = false;

enum TerminalState {
  STATE_IDLE,
  STATE_LINKING,
  STATE_WAITING_CARD,
  STATE_WAITING_PIN,
  STATE_CHECK_CARD,
  STATE_WAITING_RESULT,
  STATE_SHOW_RESULT
};

TerminalState currentState = STATE_IDLE;
String activeUsername = "";
String pendingAmount = "0.00";
String pendingOrderNo = "0";
bool isLoginSession = false;
String scannedUid = "";
String enteredPin = "";
String lastReceiptCard = "";
String lastReceiptAmount = "";
bool betalingGeslaagd = false;

unsigned long stateTimer = 0;
unsigned long resultDurationMs = 2400;
unsigned long lastPollMs = 0;
WiFiClientSecure secureClient;

// --- FORWARD DECLARATIONS ---
bool isServerRelayMode();
String sanitizeTerminalId(const String& raw);
String escapeHtmlAttr(const String& raw);
String escapeJsonStr(const String& raw);
String getStateName();
void beep(int freq, int ms);
void beepAsync(int freq, int ms);
void updateBuzzer();
String pad16(const String& s);
void lcdShow(const String& line1, const String& line2);
String formatShortReason(const String& rawReason);
void setWifiSlot(int idx, const String& s, const String& p);
void saveAllSecrets();
void loadWifiConfig();
void handleWebRoot();
void handleApiStatus();
void handleApiAction();
void handleSecretsDownload();
void handlePortalSave();
void handleCaptiveRedirect();
void registerWebRoutes();
void startLocalWebServer();
void startApSetupPortal();
bool connectWifiSingle(const String& s, const String& p, int maxTries);
bool connectWifiMultiBlocking();
bool isHashKeyPressedBoot();
void handleSerialCommands();
void applyScreenPowerState();
String renderTextTemplate(const String& tpl, const String& amtStr, const String& ordStr, const String& userStr, const String& reasonStr);
void setIdleScreen();
String getPinLine2Prefix();
void toonPincodeScherm();
void updatePinDisplay();
void resetKeypadState();
char readRawKeypadOnce();
char readRawKeypadStable();
char scanKeypad();
bool isI2CDevicePresent(uint8_t addr);
String scanI2CAddresses();
bool bbSclHighWait(unsigned long maxMs);
bool bbStart();
void bbStop();
bool bbWriteByte(uint8_t b, bool& ack);
bool bbReadByte(bool sendAck, uint8_t& outByte);
bool bbI2cWrite(uint8_t addr7, const uint8_t* data, uint8_t len);
byte bbI2cRead(uint8_t addr7, uint8_t* outBuf, uint8_t len);
bool pn532WriteFrame(const uint8_t* frame, uint8_t frameLen);
byte pn532ReadRawBytes(uint8_t* outBuf, uint8_t count);
bool pn532WriteCommand(const uint8_t* payload, uint8_t payloadLen);
bool pn532WaitAck(unsigned long timeoutMs, String& debugHex);
bool pn532ReadResponse(uint8_t* outPayload, uint8_t maxPayload, uint8_t& outLen, unsigned long timeoutMs, String& debugHex);
bool pn532SendCommand(const uint8_t* cmd, uint8_t cmdLen, uint8_t* resp, uint8_t maxResp, uint8_t& respLen, unsigned long timeoutMs);
bool pn532InitRaw();
void recoverI2CAndNfc();
bool pollNfcCardNonBlocking(String& outUid);
bool httpRequestEx(const String& method, const String& url, const String& body, bool attachRelayHeaders, int& outCode, String& outPayload, int maxAttempts, unsigned long timeoutMs);
bool sendTerminalEvent(const String& evType, const String& statusStr, const String& uid, const String& pin, const String& reason, bool bellActive, const String& otaStatus);
bool patchFirestore(const String& maskQuery, const JsonDocument& doc);
bool patchStatusIdle(const String& reason = "");
bool patchCardScanned(const String& uid);
bool patchCheckCard(const String& uid);
bool patchPaymentSubmitted(const String& uid, const String& pin);
bool patchBalieBel();
void annuleerDirect();
void simuleerBonPrinten();
void submitPinCode();
String getKeyActionForCharInState(char key, TerminalState st);
void handleConfiguredKeyAction(const String& action);
void updateEpochFromHttpDateHeader(const String& dateHdr);
int64_t getCurrentUtcEpoch();
String formatIsoUtc(int64_t epochSec);
bool patchHeartbeat();
void applyConfigFromRelayJson(JsonObject cfg);
void applyCustomizationFromFields(JsonObject fields);
void showCheckResultOnLcd(const String& holder, double bal, long coins, const String& tier);
void startBalanceCheckState();
void startLinkingState(const String& user);
void startPayState(double amt, const String& ordNo, const String& payUser);
void handleIncomingTerminalState(const String& status, const String& username, double amt, const String& ordNo, const String& reason);
void pollServerRelay();
void pollFirestore();
void performOtaUpdate(const String& relUrl, const String& targetVer);

bool isServerRelayMode() {
  return (activeServerUrl.length() > 8 && activeTerminalId.length() > 0 && activeDeviceToken.length() > 8);
}

String getFirestoreDocUrl() {
  if (activeTerminalId.length() == 0 || activeFirestoreDocBase.length() == 0) return String("");
  String base = activeFirestoreDocBase;
  if (!base.endsWith("/")) base += "/";
  return base + activeTerminalId + (activeFirestoreApiKey.length() > 0 ? ("?key=" + activeFirestoreApiKey) : String(""));
}

String sanitizeTerminalId(const String& raw) {
  String out = "";
  for (unsigned int i = 0; i < raw.length() && out.length() < 30; i++) {
    char c = raw.charAt(i);
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') {
      out += c;
    } else if (c == ' ') {
      out += '_';
    }
  }
  return out;
}

String escapeHtmlAttr(const String& raw) {
  String out = raw;
  out.replace("&", "&amp;");
  out.replace("'", "&#39;");
  out.replace("\\"", "&quot;");
  out.replace("<", "&lt;");
  out.replace(">", "&gt;");
  return out;
}

String escapeJsonStr(const String& raw) {
  String out = raw;
  out.replace("\\\\", "\\\\\\\\");
  out.replace("\\"", "\\\\\\"");
  out.replace("\\n", " ");
  out.replace("\\r", " ");
  return out;
}

String getStateName() {
  switch (currentState) {
    case STATE_IDLE: return "IDLE (Klaar)";
    case STATE_LINKING: return "LINKING (Pas koppelen/login)";
    case STATE_WAITING_CARD: return "WAITING_CARD (Wacht op pas)";
    case STATE_WAITING_PIN: return "WAITING_PIN (Wacht op pincode)";
    case STATE_CHECK_CARD: return "CHECK_CARD (Saldo check)";
    case STATE_WAITING_RESULT: return "WAITING_RESULT (Wacht op kassa)";
    case STATE_SHOW_RESULT: return "SHOW_RESULT";
  }
  return "ONBEKEND";
}

void beep(int freq, int ms) {
  buzzerActive = false;
  tone(BUZZER_PIN, freq, ms);
  delay(ms);
  noTone(BUZZER_PIN);
}

void beepAsync(int freq, int ms) {
  tone(BUZZER_PIN, freq);
  buzzerOffAt = millis() + (unsigned long)ms;
  buzzerActive = true;
}

void updateBuzzer() {
  if (buzzerActive && (long)(millis() - buzzerOffAt) >= 0) {
    noTone(BUZZER_PIN);
    buzzerActive = false;
  }
}

String pad16(const String& s) {
  String clean = s;
  clean.replace("\\xC3\\xAB", "e");
  clean.replace("\\xC3\\xA9", "e");
  clean.replace("\\xC3\\xAF", "i");
  clean.replace("\\xE2\\x82\\xAC", "EUR");
  if (clean.length() > 16) clean = clean.substring(0, 16);
  while (clean.length() < 16) clean += ' ';
  return clean;
}

void lcdShow(const String& line1, const String& line2) {
  lcd.setCursor(0, 0);
  lcd.print(pad16(line1));
  lcd.setCursor(0, 1);
  lcd.print(pad16(line2));
}

String formatShortReason(const String& rawReason) {
  String low = rawReason;
  low.toLowerCase();
  if (low.indexOf("saldo") >= 0) return "Te weinig saldo!";
  if (low.indexOf("pin") >= 0 || low.indexOf("wachtwoord") >= 0) return "Foute pincode!";
  if (low.indexOf("kaart") >= 0 || low.indexOf("pas") >= 0 || low.indexOf("uid") >= 0 || low.indexOf("autorisatie") >= 0) return "Pas onbekend!";
  if (low.indexOf("geblokkeerd") >= 0 || low.indexOf("ban") >= 0) return "Pas geblokkeerd";
  if (rawReason.length() == 0) return "Mislukt";
  return rawReason.substring(0, 16);
}

void setWifiSlot(int idx, const String& s, const String& p) {
  if (idx < 0 || idx >= MAX_WIFI_SLOTS) return;
  memset(&wifiSlots[idx], 0, sizeof(WifiSlot));
  String cleanS = s;
  cleanS.trim();
  cleanS.substring(0, 63).toCharArray(wifiSlots[idx].ssid, 64);
  p.substring(0, 63).toCharArray(wifiSlots[idx].pass, 64);
}

void saveAllSecrets() {
  String cleanServer = activeServerUrl;
  cleanServer.trim();
  while (cleanServer.endsWith("/")) cleanServer.remove(cleanServer.length() - 1);
  activeServerUrl = cleanServer.substring(0, 159);
  activeTerminalId = sanitizeTerminalId(activeTerminalId);
  activeDeviceToken.trim();
  activeDeviceToken = activeDeviceToken.substring(0, 95);

  WifiPrefsV4 prefs;
  memset(&prefs, 0, sizeof(prefs));
  memcpy(prefs.magic, "WPW4", 4);
  activeTerminalId.substring(0, 31).toCharArray(prefs.terminalId, sizeof(prefs.terminalId));
  activeServerUrl.substring(0, 159).toCharArray(prefs.serverUrl, sizeof(prefs.serverUrl));
  activeDeviceToken.substring(0, 95).toCharArray(prefs.deviceToken, sizeof(prefs.deviceToken));
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    memcpy(&prefs.wifi[i], &wifiSlots[i], sizeof(WifiSlot));
  }
  activeFirestoreDocBase.substring(0, 191).toCharArray(prefs.firestoreDocBase, sizeof(prefs.firestoreDocBase));
  activeFirestoreApiKey.substring(0, 63).toCharArray(prefs.firebaseApiKey, sizeof(prefs.firebaseApiKey));
  EEPROM.put(0, prefs);
  EEPROM.commit();

  if (littleFsReady) {
    File f = LittleFS.open("/secrets.json", "w");
    if (f) {
      JsonDocument doc;
      doc["terminalId"] = activeTerminalId;
      doc["serverUrl"] = activeServerUrl;
      doc["deviceToken"] = activeDeviceToken;
      doc["ssid"] = String(wifiSlots[0].ssid);
      doc["password"] = String(wifiSlots[0].pass);
      JsonArray arr = doc["wifiList"].to<JsonArray>();
      for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
        if (strlen(wifiSlots[i].ssid) > 0) {
          JsonObject o = arr.add<JsonObject>();
          o["ssid"] = String(wifiSlots[i].ssid);
          o["password"] = String(wifiSlots[i].pass);
        }
      }
      doc["firestoreDocBase"] = activeFirestoreDocBase;
      doc["firebaseApiKey"] = activeFirestoreApiKey;
      doc["userSaved"] = true;
      serializeJsonPretty(doc, f);
      f.close();
    }
  }
}

void loadWifiConfig() {
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) memset(&wifiSlots[i], 0, sizeof(WifiSlot));

  const char* compiledSsids[4] = { SECRET_WIFI_1_SSID, SECRET_WIFI_2_SSID, SECRET_WIFI_3_SSID, SECRET_WIFI_4_SSID };
  const char* compiledPasses[4] = { SECRET_WIFI_1_PASS, SECRET_WIFI_2_PASS, SECRET_WIFI_3_PASS, SECRET_WIFI_4_PASS };
  int slotIdx = 0;
  for (int i = 0; i < 4; i++) {
    String cs = String(compiledSsids[i]);
    cs.trim();
    if (cs.length() > 0 && cs != "JOUW_WIFI_NAAM") {
      setWifiSlot(slotIdx++, cs, String(compiledPasses[i]));
    }
  }

  String cTid = sanitizeTerminalId(String(SECRET_TERMINAL_ID));
  String cSrv = String(SECRET_SERVER_URL); cSrv.trim();
  String cTok = String(SECRET_DEVICE_TOKEN); cTok.trim();
  String cBase = String(SECRET_FIRESTORE_DOC_BASE); cBase.trim();
  String cKey = String(SECRET_FIRESTORE_API_KEY); cKey.trim();

  if (cTid.length() > 0) activeTerminalId = cTid;
  if (cSrv.length() > 0) activeServerUrl = cSrv;
  if (cTok.length() > 0) activeDeviceToken = cTok;
  if (cBase.length() > 0) activeFirestoreDocBase = cBase;
  if (cKey.length() > 0) activeFirestoreApiKey = cKey;

  // 1. LittleFS (/secrets.json)
  if (littleFsReady && LittleFS.exists("/secrets.json")) {
    File f = LittleFS.open("/secrets.json", "r");
    if (f) {
      JsonDocument doc;
      if (!deserializeJson(doc, f)) {
        bool fsUserSaved = doc["userSaved"] | false;
        String fsTid = sanitizeTerminalId(doc["terminalId"] | "");
        String fsSrv = doc["serverUrl"] | "";
        String fsTok = doc["deviceToken"] | "";
        String fsBase = doc["firestoreDocBase"] | "";
        String fsKey = doc["firebaseApiKey"] | "";
        if (fsUserSaved) {
          if (fsTid.length() > 0) activeTerminalId = fsTid;
          activeServerUrl = fsSrv;
          activeDeviceToken = fsTok;
          activeFirestoreDocBase = fsBase;
          activeFirestoreApiKey = fsKey;
        } else {
          if (fsTid.length() > 0 && activeTerminalId.length() == 0) activeTerminalId = fsTid;
          if (fsSrv.length() > 0 && activeServerUrl.length() == 0) activeServerUrl = fsSrv;
          if (fsTok.length() > 0 && activeDeviceToken.length() == 0) activeDeviceToken = fsTok;
          if (fsBase.length() > 0 && activeFirestoreDocBase.length() == 0) activeFirestoreDocBase = fsBase;
          if (fsKey.length() > 0 && activeFirestoreApiKey.length() == 0) activeFirestoreApiKey = fsKey;
        }

        if (doc["wifiList"].is<JsonArray>()) {
          JsonArray arr = doc["wifiList"].as<JsonArray>();
          if (fsUserSaved) {
            for (int i = 0; i < MAX_WIFI_SLOTS; i++) memset(&wifiSlots[i], 0, sizeof(WifiSlot));
          }
          int idx = 0;
          for (JsonObject item : arr) {
            if (idx >= MAX_WIFI_SLOTS) break;
            String s = item["ssid"] | "";
            String p = item["password"] | "";
            s.trim();
            if (s.length() > 0) setWifiSlot(idx++, s, p);
          }
        } else {
          String fsSsid = doc["ssid"] | "";
          String fsPass = doc["password"] | "";
          fsSsid.trim();
          if (fsSsid.length() > 0 && (fsUserSaved || strlen(wifiSlots[0].ssid) == 0)) {
            setWifiSlot(0, fsSsid, fsPass);
          }
        }
      }
      f.close();
    }
  }

  // 2. EEPROM WPW4 -> WPW3
  WifiPrefsV4 v4;
  EEPROM.get(0, v4);
  if (memcmp(v4.magic, "WPW4", 4) == 0) {
    v4.terminalId[31] = '\\0';
    v4.serverUrl[159] = '\\0';
    v4.deviceToken[95] = '\\0';
    v4.firestoreDocBase[191] = '\\0';
    v4.firebaseApiKey[63] = '\\0';
    if (activeTerminalId.length() == 0 && strlen(v4.terminalId) > 0) activeTerminalId = sanitizeTerminalId(String(v4.terminalId));
    if (activeServerUrl.length() == 0 && strlen(v4.serverUrl) > 0) activeServerUrl = String(v4.serverUrl);
    if (activeDeviceToken.length() == 0 && strlen(v4.deviceToken) > 0) activeDeviceToken = String(v4.deviceToken);
    if (activeFirestoreDocBase.length() == 0 && strlen(v4.firestoreDocBase) > 0) activeFirestoreDocBase = String(v4.firestoreDocBase);
    if (activeFirestoreApiKey.length() == 0 && strlen(v4.firebaseApiKey) > 0) activeFirestoreApiKey = String(v4.firebaseApiKey);
    if (strlen(wifiSlots[0].ssid) == 0) {
      for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
        v4.wifi[i].ssid[63] = '\\0';
        v4.wifi[i].pass[63] = '\\0';
        if (strlen(v4.wifi[i].ssid) > 0) {
          setWifiSlot(i, String(v4.wifi[i].ssid), String(v4.wifi[i].pass));
        }
      }
    }
  } else {
    WifiPrefsV3 v3;
    EEPROM.get(0, v3);
    if (memcmp(v3.magic, "WPW3", 4) == 0) {
      v3.ssid[63] = '\\0'; v3.pass[63] = '\\0'; v3.terminalId[31] = '\\0';
      if (activeTerminalId.length() == 0 && strlen(v3.terminalId) > 0) activeTerminalId = sanitizeTerminalId(String(v3.terminalId));
      if (strlen(wifiSlots[0].ssid) == 0 && strlen(v3.ssid) > 0) setWifiSlot(0, String(v3.ssid), String(v3.pass));
    }
  }
}

void handleCaptiveRedirect() {
  setupPortalServer.sendHeader("Location", "http://192.168.4.1/", true);
  setupPortalServer.send(302, "text/plain", "");
}

void handleWebRoot() {
  int n = WiFi.scanNetworks();
  String options = "";
  for (int i = 0; i < n; i++) {
    String net = WiFi.SSID(i);
    if (net.length() > 0) {
      String safeNet = escapeHtmlAttr(net);
      options += "<option value='" + safeNet + "'>" + safeNet + " (" + String(WiFi.RSSI(i)) + " dBm)</option>";
    }
  }

  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("192.168.4.1");
  String html =
    "<!DOCTYPE html><html lang='nl'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>WerkPay v1 (" + escapeHtmlAttr(activeTerminalId.length() ? activeTerminalId : String("Setup")) + ")</title>"
    "<style>*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:#020617;color:#f8fafc;margin:0;padding:16px}"
    ".wrap{max-width:520px;margin:auto}.card{background:#0f172a;border:1px solid #1e293b;border-radius:14px;padding:16px;margin-bottom:14px}"
    "h1{font-size:18px;margin:0 0 6px;display:flex;justify-content:space-between;align-items:center}.sub{font-size:12px;color:#94a3b8;margin:0 0 12px}"
    ".badge{font-size:11px;padding:3px 8px;border-radius:6px;background:#083344;color:#22d3ee;border:1px solid #155e75}"
    ".grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px}.kv{background:#020617;border:1px solid #1e293b;border-radius:10px;padding:8px 10px}"
    ".k{color:#94a3b8;font-size:10px;text-transform:uppercase;display:block;margin-bottom:2px}.v{font-weight:700;word-break:break-word}"
    ".ok{color:#34d399}.err{color:#fb7185}.warn{color:#fbbf24}.btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}"
    "button{width:100%;padding:10px;border-radius:10px;border:none;font-weight:700;font-size:12px;cursor:pointer}"
    ".b-pri{background:#06b6d4;color:#020617;margin-top:10px}.b-sec{background:#1e293b;color:#e2e8f0;border:1px solid #334155}"
    "input,select{width:100%;padding:9px;margin:4px 0 9px;border-radius:9px;border:1px solid #334155;background:#020617;color:#fff;font-size:13px}"
    "label{font-size:11px;color:#cbd5e1;font-weight:600;display:block}#msg{font-size:12px;margin-top:8px;color:#38bdf8}</style></head><body><div class='wrap'>"
    "<div class='card'><h1><span>WerkPay v1 (Pico W)</span><span class='badge'>v" + String(FIRMWARE_VERSION) + "</span></h1>"
    "<p class='sub'>IP: <b>" + ipStr + "</b> &middot; Terminal: <b id='tid'>" + escapeHtmlAttr(activeTerminalId.length() ? activeTerminalId : String("(geen)")) + "</b></p>"
    "<div class='grid'>"
    "<div class='kv'><span class='k'>Status</span><span class='v' id='st'>...</span></div>"
    "<div class='kv'><span class='k'>NFC (0x24)</span><span class='v' id='nfc'>...</span></div>"
    "<div class='kv'><span class='k'>WiFi</span><span class='v' id='wifi'>...</span></div>"
    "<div class='kv'><span class='k'>Server / OTA</span><span class='v' id='cloud'>...</span></div>"
    "<div class='kv' style='grid-column:span 2'><span class='k'>I2C Scan (GP4/GP5)</span><span class='v' id='i2c'>...</span></div>"
    "</div><div class='btns'>"
    "<button class='b-sec' type='button' onclick=\\"act('beep')\\">Test Pieper</button>"
    "<button class='b-sec' type='button' onclick=\\"act('nfc_recover')\\">Herstel NFC</button>"
    "<button class='b-sec' type='button' onclick=\\"act('ota_check')\\">Check OTA Update</button>"
    "<button class='b-sec' type='button' onclick=\\"act('reset')\\">Reset Status</button>"
    "</div><div id='msg'></div></div>"
    "<div class='card'><h1 style='font-size:15px'>Flash-Once Configuratie &amp; Wi-Fi Lijst</h1>"
    "<p class='sub'>Blijft bewaard bij OTA-updates &middot; <a href='/secrets.json' style='color:#38bdf8'>Download secrets.json</a></p>"
    "<form method='POST' action='/save'>"
    "<label>Gevonden Wi-Fi netwerken (zet keuze in slot 1)</label>"
    "<select onchange=\\"if(this.value)document.getElementById('s0').value=this.value\\"><option value=''>-- Kies netwerk --</option>" + options + "</select>"
    "<label>Wi-Fi / Hotspot 1 (Primair)</label><input id='s0' name='s0' value='" + escapeHtmlAttr(String(wifiSlots[0].ssid)) + "' placeholder='SSID 1'>"
    "<input name='p0' type='password' placeholder='Wachtwoord 1 (leeg = behouden)'>"
    "<label>Hotspot / Wi-Fi 2 (Backup)</label><input name='s1' value='" + escapeHtmlAttr(String(wifiSlots[1].ssid)) + "' placeholder='SSID 2 (bijv. telefoon hotspot)'>"
    "<input name='p1' type='password' placeholder='Wachtwoord 2 (leeg = behouden)'>"
    "<label>Wi-Fi 3 &amp; 4 (Optioneel)</label>"
    "<input name='s2' value='" + escapeHtmlAttr(String(wifiSlots[2].ssid)) + "' placeholder='SSID 3'>"
    "<input name='p2' type='password' placeholder='Wachtwoord 3'>"
    "<input name='s3' value='" + escapeHtmlAttr(String(wifiSlots[3].ssid)) + "' placeholder='SSID 4'>"
    "<input name='p3' type='password' placeholder='Wachtwoord 4'>"
    "<label>Terminal ID</label><input name='termid' required value='" + escapeHtmlAttr(activeTerminalId) + "' placeholder='bijv. pin01'>"
    "<label>WerkPay Server URL</label><input name='srvurl' value='" + escapeHtmlAttr(activeServerUrl) + "' placeholder='https://...'>"
    "<label>Device Token (uit WerkPay kassa -> Terminal koppelen)</label><input name='devtok' type='password' placeholder='" + (activeDeviceToken.length() > 0 ? String("(ingesteld - leeg = behouden)") : String("wptok_...")) + "'>"
    "<button class='b-pri' type='submit'>Opslaan &amp; Herstarten</button></form></div></div>"
    "<script>function rf(){fetch('/api/status').then(r=>r.json()).then(d=>{"
    "document.getElementById('st').textContent=d.state;"
    "document.getElementById('nfc').textContent=d.nfcReady?('OK '+d.nfcFw):d.nfcDiag;"
    "document.getElementById('wifi').textContent=d.wifiConnected?(d.ssid+' '+d.rssi+'dBm'):'Offline';"
    "document.getElementById('cloud').textContent=d.cloudNote+(d.otaAvail?(' | OTA: '+d.otaAvail):'');"
    "document.getElementById('i2c').textContent=d.i2cAddrs;"
    "}).catch(()=>{});}function act(c){fetch('/api/action?cmd='+encodeURIComponent(c),{method:'POST'}).then(r=>r.text()).then(t=>{document.getElementById('msg').textContent=t;rf();});}rf();setInterval(rf,2500);</script></body></html>";
  setupPortalServer.send(200, "text/html", html);
}

void handleApiStatus() {
  bool wifiOk = (WiFi.status() == WL_CONNECTED);
  String json = "{";
  json += "\\"fw\\":\\"" + String(FIRMWARE_VERSION) + "\\",";
  json += "\\"hw\\":\\"" + String(HW_TYPE) + "\\",";
  json += "\\"state\\":\\"" + escapeJsonStr(getStateName()) + "\\",";
  json += "\\"terminalId\\":\\"" + escapeJsonStr(activeTerminalId) + "\\",";
  json += "\\"ssid\\":\\"" + escapeJsonStr(activeSsid) + "\\",";
  json += "\\"wifiConnected\\":" + String(wifiOk ? "true" : "false") + ",";
  json += "\\"rssi\\":" + String(wifiOk ? WiFi.RSSI() : 0) + ",";
  json += "\\"nfcReady\\":" + String(nfcReady ? "true" : "false") + ",";
  json += "\\"nfcFw\\":\\"" + escapeJsonStr(nfcFirmwareText) + "\\",";
  json += "\\"nfcDiag\\":\\"" + escapeJsonStr(nfcDiagNote) + "\\",";
  json += "\\"i2cAddrs\\":\\"" + escapeJsonStr(scanI2CAddresses()) + "\\",";
  json += "\\"lastHttp\\":" + String(lastCloudHttpCode) + ",";
  json += "\\"cloudNote\\":\\"" + escapeJsonStr(lastCloudNote) + "\\",";
  json += "\\"otaAvail\\":\\"" + escapeJsonStr(availableOtaVersion) + "\\"}";
  setupPortalServer.send(200, "application/json", json);
}

void handleApiAction() {
  String cmd = setupPortalServer.arg("cmd");
  if (cmd == "beep") {
    beepAsync(2400, 140);
    setupPortalServer.send(200, "text/plain", "Pieper getest!");
  } else if (cmd == "nfc_recover") {
    lastNfcRecoverMs = 0;
    recoverI2CAndNfc();
    setupPortalServer.send(200, "text/plain", nfcReady ? ("PN532 OK (" + nfcFirmwareText + ")") : nfcDiagNote);
  } else if (cmd == "ota_check") {
    if (isServerRelayMode()) {
      pollServerRelay();
      if (availableOtaVersion.length() > 0 && availableOtaVersion != String(FIRMWARE_VERSION) && availableOtaUrl.length() > 0) {
        setupPortalServer.send(200, "text/plain", "Nieuwe OTA v" + availableOtaVersion + " wordt geinstalleerd...");
        performOtaUpdate(availableOtaUrl, availableOtaVersion);
        return;
      }
      setupPortalServer.send(200, "text/plain", "Firmware is up-to-date (v" + String(FIRMWARE_VERSION) + ")");
    } else {
      setupPortalServer.send(200, "text/plain", "Stel eerst Server URL + Device Token in voor OTA.");
    }
  } else if (cmd == "reset") {
    nfcPhase = NFC_IDLE;
    setIdleScreen();
    patchStatusIdle("Reset via web");
    setupPortalServer.send(200, "text/plain", "Reset naar IDLE.");
  } else {
    setupPortalServer.send(400, "text/plain", "Onbekend commando");
  }
}

void handleSecretsDownload() {
  JsonDocument doc;
  doc["terminalId"] = activeTerminalId;
  doc["serverUrl"] = activeServerUrl;
  doc["hasToken"] = activeDeviceToken.length() > 0;
  JsonArray arr = doc["wifiList"].to<JsonArray>();
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    if (strlen(wifiSlots[i].ssid) > 0) arr.add(String(wifiSlots[i].ssid));
  }
  String out;
  serializeJsonPretty(doc, out);
  setupPortalServer.send(200, "application/json", out);
}

void handlePortalSave() {
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    String s = setupPortalServer.arg("s" + String(i));
    String p = setupPortalServer.arg("p" + String(i));
    s.trim();
    if (s.length() > 0) {
      String keepPass = p.length() > 0 ? p : String(wifiSlots[i].pass);
      setWifiSlot(i, s, keepPass);
    } else {
      setWifiSlot(i, "", "");
    }
  }
  String tid = sanitizeTerminalId(setupPortalServer.arg("termid"));
  String srv = setupPortalServer.arg("srvurl"); srv.trim();
  String tok = setupPortalServer.arg("devtok"); tok.trim();
  if (tid.length() > 0) activeTerminalId = tid;
  if (srv.length() > 0) activeServerUrl = srv;
  if (tok.length() > 0) activeDeviceToken = tok;

  saveAllSecrets();
  setupPortalServer.send(200, "text/html", "<html><body style='background:#020617;color:#10b981;font-family:sans-serif;padding:24px'><h2>Opgeslagen!</h2><p>Terminal herstart...</p></body></html>");
  lcdShow("Secrets bewaard", activeTerminalId);
  delay(800);
  rp2040.reboot();
}

void sendWakeCorsHeaders() {
  setupPortalServer.sendHeader("Access-Control-Allow-Origin", "*");
  setupPortalServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  setupPortalServer.sendHeader("Access-Control-Allow-Headers", "Content-Type");
  setupPortalServer.sendHeader("Access-Control-Allow-Private-Network", "true");
  setupPortalServer.sendHeader("Cache-Control", "no-store");
}

void handleLocalWake() {
  sendWakeCorsHeaders();
  if (setupPortalServer.method() == HTTP_OPTIONS) {
    setupPortalServer.send(204, "text/plain", "");
    return;
  }
  unsigned long now = millis();
  localWakeFastUntilMs = now + 45000UL;
  lastActiveStateMs = now;
  lastPollMs = 0;
  String json = "{\\"ok\\":true,\\"ack\\":true,\\"terminalId\\":\\"" + escapeJsonStr(activeTerminalId) + "\\",\\"state\\":\\"" + escapeJsonStr(getStateName()) + "\\",\\"fw\\":\\"" + String(FIRMWARE_VERSION) + "\\"}";
  setupPortalServer.send(200, "application/json", json);
}

void registerWebRoutes() {
  static bool done = false;
  if (done) return;
  done = true;
  setupPortalServer.on("/", HTTP_GET, handleWebRoot);
  setupPortalServer.on("/api/status", HTTP_GET, handleApiStatus);
  setupPortalServer.on("/api/action", HTTP_POST, handleApiAction);
  setupPortalServer.on("/wake", HTTP_ANY, handleLocalWake);
  setupPortalServer.on("/secrets.json", HTTP_GET, handleSecretsDownload);
  setupPortalServer.on("/save", HTTP_POST, handlePortalSave);
  setupPortalServer.onNotFound(handleCaptiveRedirect);
}

void startLocalWebServer() {
  if (webServerStarted) return;
  registerWebRoutes();
  setupPortalServer.begin();
  webServerStarted = true;
}

void startApSetupPortal() {
  if (!apPortalActive) {
    apPortalActive = true;
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP("WerkPay-Setup");
    dnsServer.start(53, "*", IPAddress(192, 168, 4, 1));
    Serial.println("[SETUP] Captive Portal: 'WerkPay-Setup' -> http://192.168.4.1");
  }
  startLocalWebServer();
  lcdShow("WiFi:WerkPay-Set", "IP: 192.168.4.1");
}

bool connectWifiSingle(const String& s, const String& p, int maxTries) {
  if (s.length() == 0) return false;
  WiFi.disconnect();
  delay(100);
  WiFi.mode(WIFI_STA);
  if (p.length() == 0) WiFi.begin(s.c_str());
  else WiFi.begin(s.c_str(), p.c_str());

  for (int i = 0; i < maxTries; i++) {
    if (WiFi.status() == WL_CONNECTED) {
      activeSsid = s;
      activePass = p;
      Serial.println("[WIFI] Verbonden met " + s + " (" + WiFi.localIP().toString() + ")");
      return true;
    }
    delay(320);
  }
  return false;
}

bool connectWifiMultiBlocking() {
  int n = WiFi.scanNetworks();
  int order[MAX_WIFI_SLOTS] = { -1, -1, -1, -1 };
  int rssiBest[MAX_WIFI_SLOTS] = { -999, -999, -999, -999 };
  bool matchedAny = false;

  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    String s = String(wifiSlots[i].ssid);
    if (s.length() == 0) continue;
    for (int k = 0; k < n; k++) {
      if (WiFi.SSID(k) == s) {
        order[i] = i;
        rssiBest[i] = WiFi.RSSI(k);
        matchedAny = true;
      }
    }
  }

  // Eerst gevonden bekende netwerken proberen (sterkste signaal eerst)
  for (int pass = 0; pass < MAX_WIFI_SLOTS; pass++) {
    int bestSlot = -1;
    int bestRssi = -999;
    for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
      if (order[i] >= 0 && rssiBest[i] > bestRssi) {
        bestRssi = rssiBest[i];
        bestSlot = i;
      }
    }
    if (bestSlot < 0) break;
    order[bestSlot] = -1;
    lcdShow("WiFi verbinden", String(wifiSlots[bestSlot].ssid));
    if (connectWifiSingle(String(wifiSlots[bestSlot].ssid), String(wifiSlots[bestSlot].pass), 28)) {
      return true;
    }
  }

  // Fallback voor verborgen SSID's
  if (!matchedAny) {
    for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
      String s = String(wifiSlots[i].ssid);
      if (s.length() > 0) {
        lcdShow("WiFi proberen", s);
        if (connectWifiSingle(s, String(wifiSlots[i].pass), 24)) return true;
      }
    }
  }
  return false;
}

bool isHashKeyPressedBoot() {
  // Kolom 2 = colPins[2] (GP7), Rij 3 = rowPins[3] (GP10) -> toets '#'
  pinMode(colPins[2], OUTPUT);
  digitalWrite(colPins[2], LOW);
  delayMicroseconds(50);
  bool pressed = (digitalRead(rowPins[3]) == LOW);
  pinMode(colPins[2], INPUT);
  return pressed;
}

void handleSerialCommands() {
  while (Serial.available() > 0) {
    char ch = (char)Serial.read();
    if (ch == '\\r') continue;
    if (ch == '\\n') {
      String cmd = serialRxBuffer;
      serialRxBuffer = "";
      cmd.trim();
      if (cmd == "PING") {
        Serial.println("PONG:WERKPAY_V4:" + activeTerminalId + ":" + String(FIRMWARE_VERSION));
      } else if (cmd == "CLEAR_WIFI") {
        for (int i = 0; i < MAX_WIFI_SLOTS; i++) memset(&wifiSlots[i], 0, sizeof(WifiSlot));
        activeTerminalId = ""; activeServerUrl = ""; activeDeviceToken = "";
        activeFirestoreDocBase = ""; activeFirestoreApiKey = "";
        if (littleFsReady && LittleFS.exists("/secrets.json")) LittleFS.remove("/secrets.json");
        EEPROM.write(0, 0); EEPROM.commit();
        Serial.println("SECRETS_CLEARED");
      } else if (cmd.startsWith("SET_SERVER:")) {
        // SET_SERVER:url|token|termId
        String rest = cmd.substring(11);
        int p1 = rest.indexOf('|');
        int p2 = (p1 > 0) ? rest.indexOf('|', p1 + 1) : -1;
        if (p1 > 0) {
          activeServerUrl = rest.substring(0, p1);
          activeDeviceToken = (p2 > p1) ? rest.substring(p1 + 1, p2) : rest.substring(p1 + 1);
          if (p2 > p1) activeTerminalId = sanitizeTerminalId(rest.substring(p2 + 1));
          saveAllSecrets();
          Serial.println("SERVER_SAVED:" + activeTerminalId);
          setIdleScreen();
        }
      } else if (cmd.startsWith("SET_CONFIG:")) {
        String jsonStr = cmd.substring(11);
        JsonDocument doc;
        if (!deserializeJson(doc, jsonStr)) {
          String tid = sanitizeTerminalId(doc["terminalId"] | "");
          if (tid.length() > 0) activeTerminalId = tid;
          if (!doc["serverUrl"].isNull()) activeServerUrl = String(doc["serverUrl"] | "");
          if (!doc["deviceToken"].isNull()) activeDeviceToken = String(doc["deviceToken"] | "");
          if (!doc["firestoreDocBase"].isNull()) activeFirestoreDocBase = String(doc["firestoreDocBase"] | "");
          if (!doc["firebaseApiKey"].isNull()) activeFirestoreApiKey = String(doc["firebaseApiKey"] | "");
          activeServerUrl.trim();
          while (activeServerUrl.endsWith("/")) activeServerUrl.remove(activeServerUrl.length() - 1);
          activeDeviceToken.trim();
          activeFirestoreDocBase.trim();
          while (activeFirestoreDocBase.endsWith("/")) activeFirestoreDocBase.remove(activeFirestoreDocBase.length() - 1);
          activeFirestoreApiKey.trim();

          if (doc["wifiList"].is<JsonArray>()) {
            for (int i = 0; i < MAX_WIFI_SLOTS; i++) memset(&wifiSlots[i], 0, sizeof(WifiSlot));
            int idx = 0;
            for (JsonObject item : doc["wifiList"].as<JsonArray>()) {
              if (idx >= MAX_WIFI_SLOTS) break;
              String s = item["ssid"] | "";
              String p = item["password"] | "";
              s.trim();
              if (s.length() > 0) setWifiSlot(idx++, s, p);
            }
          }
          saveAllSecrets();
          Serial.println("CONFIG_SAVED:" + activeTerminalId);
          lcdShow("USB Config OK!", activeTerminalId.length() ? activeTerminalId : String("Herstarten..."));
          delay(450);
          rp2040.reboot();
        } else {
          Serial.println("ERR:CONFIG_JSON");
        }
      }
    } else if (serialRxBuffer.length() < 1024) {
      serialRxBuffer += ch;
    }
  }
}

void applyScreenPowerState() {
  if (!localScreenState) { lcd.noDisplay(); lcd.noBacklight(); }
  else {
    if (localDisplayTextState) lcd.display(); else lcd.noDisplay();
    if (localBacklightState) lcd.backlight(); else lcd.noBacklight();
  }
}

String renderTextTemplate(const String& tpl, const String& amtStr, const String& ordStr, const String& userStr, const String& reasonStr) {
  String out = tpl;
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("Offline");
  out.replace("{id}", activeTerminalId);
  out.replace("{ip}", ipStr);
  out.replace("{bedrag}", amtStr);
  out.replace("{order}", ordStr);
  out.replace("{naam}", userStr);
  out.replace("{reden}", reasonStr);
  return out.substring(0, 16);
}

void setIdleScreen() {
  currentState = STATE_IDLE;
  nfcPhase = NFC_IDLE;
  scanLine2IsCustom = false;
  activeUsername = "";
  pendingAmount = "0.00";
  pendingOrderNo = "0";
  isLoginSession = false;
  scannedUid = "";
  enteredPin = "";
  if (apPortalActive && WiFi.status() != WL_CONNECTED) {
    lcdShow("WiFi:WerkPay-Set", "IP: 192.168.4.1");
  } else if (activeTerminalId.length() == 0) {
    lcdShow("Geen Terminal-ID", WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : String("AP: 192.168.4.1"));
  } else if (bellReplyActive && (cfgBellReplyLine1.length() > 0 || cfgBellReplyLine2.length() > 0)) {
    lcdShow(cfgBellReplyLine1, cfgBellReplyLine2);
  } else if (tempMsgActive && (cfgTempLine1.length() > 0 || cfgTempLine2.length() > 0)) {
    lcdShow(cfgTempLine1, cfgTempLine2);
  } else if (cfgCustomLine1.length() > 0 || cfgCustomLine2.length() > 0) {
    lcdShow(renderTextTemplate(cfgCustomLine1, "", "", "", ""), renderTextTemplate(cfgCustomLine2, "", "", "", ""));
  } else if (cfgTextIdle1.length() > 0 || cfgTextIdle2.length() > 0) {
    lcdShow(renderTextTemplate(cfgTextIdle1, "", "", "", ""), renderTextTemplate(cfgTextIdle2, "", "", "", ""));
  } else {
    String top = "WerkPay " + (activeTerminalId.length() <= 7 ? activeTerminalId : String(FIRMWARE_VERSION));
    String bot = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("Offline");
    lcdShow(top, bot);
  }
}

String getPinLine2Prefix() {
  String prefix = cfgTextPayPin2;
  if (prefix.length() == 0) return String("PIN: ");
  return prefix.substring(0, min((unsigned int)10, prefix.length()));
}

void toonPincodeScherm() {
  String l1 = cfgTextPayPin1.length() > 0
    ? renderTextTemplate(cfgTextPayPin1, pendingAmount, pendingOrderNo, activeUsername, "")
    : String("#OK *Wis  A=Stop");
  lcdShow(l1, getPinLine2Prefix());
}

void updatePinDisplay() {
  String prefix = getPinLine2Prefix();
  uint8_t startCol = (uint8_t)min((unsigned int)10, prefix.length());
  uint8_t maxStars = (uint8_t)(16 - startCol);
  lcd.setCursor(startCol, 1);
  String stars = "";
  for (unsigned int i = 0; i < enteredPin.length() && i < maxStars; i++) stars += "*";
  while (stars.length() < maxStars) stars += " ";
  lcd.print(stars);
}

void resetKeypadState() {
  keyArmed = true;
  lastRawKey = 0;
  keyZeroSinceMs = millis();
  lastKeyActivityMs = millis();
}

char readRawKeypadOnce() {
  char gevonden = 0;
  byte aantal = 0;
  for (int c = 0; c < COLS; c++) {
    pinMode(colPins[c], OUTPUT);
    digitalWrite(colPins[c], LOW);
    delayMicroseconds(80);
    for (int r = 0; r < ROWS; r++) {
      if (digitalRead(rowPins[r]) == LOW) {
        gevonden = hexaKeys[r][c];
        aantal++;
      }
    }
    digitalWrite(colPins[c], HIGH);
    delayMicroseconds(12);
    pinMode(colPins[c], INPUT);
  }
  return (aantal == 1) ? gevonden : 0;
}

char readRawKeypadStable() {
  char r1 = readRawKeypadOnce();
  if (r1 == 0) return 0;
  delay(3);
  return (r1 == readRawKeypadOnce()) ? r1 : 0;
}

char scanKeypad() {
  if (!cfgKeypadEnabled) return 0;
  char raw = readRawKeypadStable();
  unsigned long now = millis();
  if (raw != 0) {
    lastKeyActivityMs = now;
    if (keyArmed) {
      keyArmed = false; lastRawKey = raw; lastKeySeen = raw; laatsteToetsTijd = now;
      return raw;
    }
    return 0;
  }
  if (!keyArmed) {
    if (lastRawKey != 0) { lastRawKey = 0; keyZeroSinceMs = now; }
    else if (now - keyZeroSinceMs >= KEY_RELEASE_DEBOUNCE_MS) keyArmed = true;
  }
  return 0;
}

bool isI2CDevicePresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return (Wire.endTransmission() == 0);
}

String scanI2CAddresses() {
  String found = "";
  for (uint8_t addr = 0x08; addr <= 0x77; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      if (found.length() > 0) found += ", ";
      found += "0x";
      if (addr < 16) found += "0";
      found += String(addr, HEX);
    }
  }
  return found.length() > 0 ? found : String("Geen");
}

bool bbSclHighWait(unsigned long maxMs) {
  pinMode(I2C_SCL_PIN, INPUT_PULLUP);
  unsigned long t0 = millis();
  while (digitalRead(I2C_SCL_PIN) == LOW) { if (millis() - t0 >= maxMs) return false; delayMicroseconds(20); }
  return true;
}
bool bbStart() {
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); pinMode(I2C_SCL_PIN, INPUT_PULLUP); delayMicroseconds(10);
  if (digitalRead(I2C_SCL_PIN) == LOW || digitalRead(I2C_SDA_PIN) == LOW) return false;
  pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); delayMicroseconds(8);
  pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(8);
  return true;
}
void bbStop() {
  pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); delayMicroseconds(8);
  bbSclHighWait(40); delayMicroseconds(8);
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(10);
}
bool bbWriteByte(uint8_t b, bool& ack) {
  for (int i = 7; i >= 0; i--) {
    if ((b >> i) & 0x01) pinMode(I2C_SDA_PIN, INPUT_PULLUP);
    else { pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); }
    delayMicroseconds(6);
    if (!bbSclHighWait(80)) return false;
    delayMicroseconds(8); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  }
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(6);
  if (!bbSclHighWait(80)) return false;
  delayMicroseconds(6); ack = (digitalRead(I2C_SDA_PIN) == LOW);
  pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  return true;
}
bool bbReadByte(bool sendAck, uint8_t& outByte) {
  uint8_t val = 0; pinMode(I2C_SDA_PIN, INPUT_PULLUP);
  for (int i = 7; i >= 0; i--) {
    delayMicroseconds(6); if (!bbSclHighWait(80)) return false;
    if (digitalRead(I2C_SDA_PIN) == HIGH) val |= (1 << i);
    delayMicroseconds(6); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  }
  if (sendAck) { pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); } else pinMode(I2C_SDA_PIN, INPUT_PULLUP);
  delayMicroseconds(6); if (!bbSclHighWait(80)) return false;
  delayMicroseconds(6); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW);
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(6); outByte = val;
  return true;
}
bool bbI2cWrite(uint8_t addr7, const uint8_t* data, uint8_t len) {
  Wire.end(); delayMicroseconds(40);
  bool ok = false;
  if (bbStart()) {
    bool ack = false;
    if (bbWriteByte((uint8_t)(addr7 << 1), ack) && ack) {
      ok = true;
      for (uint8_t i = 0; i < len; i++) {
        bool bAck = false;
        if (!bbWriteByte(data[i], bAck) || !bAck) { ok = false; break; }
      }
    }
    bbStop();
  }
  Wire.setSDA(I2C_SDA_PIN); Wire.setSCL(I2C_SCL_PIN); Wire.begin();
  return ok;
}
byte bbI2cRead(uint8_t addr7, uint8_t* outBuf, uint8_t len) {
  Wire.end(); delayMicroseconds(40); byte got = 0;
  if (bbStart()) {
    bool ack = false;
    if (bbWriteByte((uint8_t)((addr7 << 1) | 0x01), ack) && ack) {
      for (uint8_t i = 0; i < len; i++) {
        uint8_t b = 0;
        if (!bbReadByte(i + 1 < len, b)) break;
        outBuf[got++] = b;
      }
    }
    bbStop();
  }
  Wire.setSDA(I2C_SDA_PIN); Wire.setSCL(I2C_SCL_PIN); Wire.begin();
  return got;
}

bool pn532WriteFrame(const uint8_t* frame, uint8_t frameLen) {
  if (!useSoftI2cNfc) {
    Wire.beginTransmission((uint8_t)PN532_I2C_ADDR);
    Wire.write(frame, frameLen);
    lastNfcWriteErr = Wire.endTransmission();
    if (lastNfcWriteErr == 0) return true;
    bool bbOk = bbI2cWrite(PN532_I2C_ADDR, frame, frameLen);
    if (!bbOk) { delay(12); bbOk = bbI2cWrite(PN532_I2C_ADDR, frame, frameLen); }
    if (bbOk) { useSoftI2cNfc = true; return true; }
    return false;
  }
  if (bbI2cWrite(PN532_I2C_ADDR, frame, frameLen)) return true;
  delay(8);
  return bbI2cWrite(PN532_I2C_ADDR, frame, frameLen);
}

byte pn532ReadRawBytes(uint8_t* outBuf, uint8_t count) {
  if (useSoftI2cNfc) return bbI2cRead(PN532_I2C_ADDR, outBuf, count);
  byte got = Wire.requestFrom((uint8_t)PN532_I2C_ADDR, count);
  byte idx = 0;
  while (Wire.available() && idx < count) outBuf[idx++] = Wire.read();
  while (Wire.available()) Wire.read();
  return idx;
}

bool pn532WriteCommand(const uint8_t* payload, uint8_t payloadLen) {
  if (payloadLen == 0 || payloadLen > 32) return false;
  uint8_t frame[40]; uint8_t len = payloadLen + 1; uint8_t sum = 0xD4;
  for (uint8_t i = 0; i < payloadLen; i++) sum += payload[i];
  frame[0] = 0x00; frame[1] = 0x00; frame[2] = 0xFF; frame[3] = len; frame[4] = (uint8_t)(0x100 - len);
  frame[5] = 0xD4; memcpy(&frame[6], payload, payloadLen);
  frame[6 + payloadLen] = (uint8_t)(0x100 - sum); frame[7 + payloadLen] = 0x00;
  return pn532WriteFrame(frame, (uint8_t)(8 + payloadLen));
}

bool pn532WaitAck(unsigned long timeoutMs, String& debugHex) {
  unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    uint8_t buf[8] = {0}; byte idx = pn532ReadRawBytes(buf, 7);
    if (idx >= 6 && (buf[0] & 0x01) == 0x01) {
      for (byte off = 1; off + 4 < idx; off++) {
        if (buf[off] == 0x00 && buf[off+1] == 0x00 && buf[off+2] == 0xFF && buf[off+3] == 0x00 && buf[off+4] == 0xFF) return true;
      }
    }
    delay(4);
  }
  debugHex = "NACK";
  return false;
}

bool pn532ReadResponse(uint8_t* outPayload, uint8_t maxPayload, uint8_t& outLen, unsigned long timeoutMs, String& debugHex) {
  outLen = 0; unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    uint8_t buf[32] = {0}; uint8_t reqLen = (uint8_t)min((int)(maxPayload + 10), 32);
    byte idx = pn532ReadRawBytes(buf, reqLen);
    if (idx >= 9 && (buf[0] & 0x01) == 0x01) {
      for (byte off = 1; off + 6 < idx; off++) {
        if (buf[off] == 0x00 && buf[off+1] == 0x00 && buf[off+2] == 0xFF) {
          uint8_t len = buf[off+3];
          if (len >= 2 && ((uint8_t)(len + buf[off+4]) == 0x00) && (off + 5 + len) <= idx && buf[off+5] == 0xD5) {
            uint8_t pb = len - 1;
            if (pb <= maxPayload) { memcpy(outPayload, &buf[off+6], pb); outLen = pb; return true; }
          }
        }
      }
    }
    delay(5);
  }
  debugHex = "timeout";
  return false;
}

bool pn532SendCommand(const uint8_t* cmd, uint8_t cmdLen, uint8_t* resp, uint8_t maxResp, uint8_t& respLen, unsigned long timeoutMs) {
  String dbg;
  if (!pn532WriteCommand(cmd, cmdLen)) { nfcDiagNote = "Write err=" + String(lastNfcWriteErr); return false; }
  if (!pn532WaitAck(180, dbg)) { nfcDiagNote = "Geen ACK"; return false; }
  if (!pn532ReadResponse(resp, maxResp, respLen, timeoutMs, dbg)) { nfcDiagNote = "Timeout"; return false; }
  return true;
}

bool pn532InitRaw() {
  nfcFirmwareText = ""; useSoftI2cNfc = false;
  uint8_t resp[24] = {0}; uint8_t respLen = 0;
  for (int attempt = 0; attempt < 2; attempt++) {
    const uint8_t cmdFw[1] = {0x02};
    if (pn532SendCommand(cmdFw, 1, resp, sizeof(resp), respLen, 220) && respLen >= 5 && resp[0] == 0x03) {
      nfcFirmwareText = "v" + String(resp[2]) + "." + String(resp[3]);
      const uint8_t cmdSam[4] = {0x14, 0x01, 0x14, 0x01};
      if (pn532SendCommand(cmdSam, 4, resp, sizeof(resp), respLen, 220) && respLen >= 1 && resp[0] == 0x15) {
        const uint8_t cmdRet[5] = {0x32, 0x05, 0xFF, 0x01, 0x01};
        pn532SendCommand(cmdRet, 5, resp, sizeof(resp), respLen, 160);
        nfcReady = true; nfcConsecutiveErrors = 0; nfcDiagNote = "OK (" + nfcFirmwareText + ")";
        return true;
      }
    }
    delay(25);
  }
  nfcReady = false;
  return false;
}

void recoverI2CAndNfc() {
  unsigned long now = millis();
  if (now - lastNfcRecoverMs < 2500) return;
  lastNfcRecoverMs = now; nfcPhase = NFC_IDLE;
  Wire.end();
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); pinMode(I2C_SCL_PIN, OUTPUT);
  for (int i = 0; i < 9; i++) {
    digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(10);
    digitalWrite(I2C_SCL_PIN, HIGH); delayMicroseconds(10);
  }
  Wire.setSDA(I2C_SDA_PIN); Wire.setSCL(I2C_SCL_PIN); Wire.begin();
  delay(25);
  if (isI2CDevicePresent(0x27)) { lcd.init(); applyScreenPowerState(); }
  pn532InitRaw();
}

bool pollNfcCardNonBlocking(String& outUid) {
  unsigned long now = millis();
  if (!nfcReady) { if (now - lastNfcRecoverMs >= 3000) recoverI2CAndNfc(); return false; }
  if (nfcPhase == NFC_IDLE) {
    if (now - lastNfcScanMs < NFC_SCAN_INTERVAL_MS) return false;
    lastNfcScanMs = now;
    const uint8_t cmdInList[11] = { 0x00, 0x00, 0xFF, 0x04, 0xFC, 0xD4, 0x4A, 0x01, 0x00, 0xE1, 0x00 };
    if (pn532WriteFrame(cmdInList, sizeof(cmdInList))) {
      nfcPhase = NFC_WAIT_ACK; nfcPhaseAtMs = now; lastNfcReadyCheckMs = now; nfcConsecutiveErrors = 0;
    } else if (++nfcConsecutiveErrors >= 3) recoverI2CAndNfc();
    return false;
  }
  if (nfcPhase == NFC_WAIT_ACK) {
    if (now - lastNfcReadyCheckMs >= 5) {
      lastNfcReadyCheckMs = now;
      uint8_t ackBuf[8] = {0}; byte idx = pn532ReadRawBytes(ackBuf, 7);
      if (idx >= 6 && (ackBuf[0] & 0x01) == 0x01) {
        for (byte off = 1; off + 4 < idx; off++) {
          if (ackBuf[off] == 0x00 && ackBuf[off+1] == 0x00 && ackBuf[off+2] == 0xFF && ackBuf[off+3] == 0x00 && ackBuf[off+4] == 0xFF) {
            nfcPhase = NFC_WAIT_TAG; nfcPhaseAtMs = now; lastNfcReadyCheckMs = now; return false;
          }
        }
        nfcPhase = NFC_IDLE; lastNfcScanMs = now; return false;
      }
    }
    if (now - nfcPhaseAtMs >= 70) { nfcPhase = NFC_IDLE; lastNfcScanMs = now; if (++nfcConsecutiveErrors >= 3) recoverI2CAndNfc(); }
    return false;
  }
  if (now - lastNfcReadyCheckMs >= 16) {
    lastNfcReadyCheckMs = now;
    uint8_t buf[28] = {0}; byte idx = pn532ReadRawBytes(buf, 28);
    if (idx >= 10 && (buf[0] & 0x01) == 0x01) {
      nfcPhase = NFC_IDLE; lastNfcScanMs = now;
      for (byte off = 1; off + 8 < idx; off++) {
        if (buf[off] == 0x00 && buf[off+1] == 0x00 && buf[off+2] == 0xFF && buf[off+5] == 0xD5 && buf[off+6] == 0x4B) {
          if (buf[off+7] >= 1 && (off + 13) < idx) {
            uint8_t uidLen = buf[off+12];
            if (uidLen > 0 && uidLen <= 10 && (off + 13 + uidLen) <= idx) {
              outUid = "";
              for (uint8_t i = 0; i < uidLen; i++) {
                if (buf[off+13+i] < 0x10) outUid += "0";
                outUid += String(buf[off+13+i], HEX);
              }
              outUid.toUpperCase();
              lastUidSeen = outUid;
              return true;
            }
          }
          return false;
        }
      }
      return false;
    }
  }
  if (now - nfcPhaseAtMs >= 450) { nfcPhase = NFC_IDLE; lastNfcScanMs = now; }
  return false;
}

bool httpRequestEx(const String& method, const String& url, const String& body, bool attachRelayHeaders, int& outCode, String& outPayload, int maxAttempts, unsigned long timeoutMs) {
  if (WiFi.status() != WL_CONNECTED) { outCode = -99; return false; }
  for (int attempt = 0; attempt < maxAttempts; attempt++) {
    secureClient.stop(); yield();
    HTTPClient http;
    secureClient.setInsecure();
    secureClient.setTimeout(timeoutMs);
    http.setReuse(false);
    http.setTimeout(timeoutMs);

    bool begun = url.startsWith("https://") ? http.begin(secureClient, url) : http.begin(url);
    if (!begun) { outCode = -100; delay(25); continue; }
    if (attachRelayHeaders) {
      http.addHeader("X-Terminal-Id", activeTerminalId);
      http.addHeader("X-Terminal-Token", activeDeviceToken);
    }
    if (method == "POST" || method == "PATCH") http.addHeader("Content-Type", "application/json");
    http.addHeader("Connection", "close");
    const char* headerKeys[] = {"Date"};
    http.collectHeaders(headerKeys, 1);

    outCode = (method == "GET") ? http.GET() : http.sendRequest(method.c_str(), body);
    yield();
    if (outCode > 0) {
      String dateHdr = http.header("Date");
      if (dateHdr.length() >= 20) updateEpochFromHttpDateHeader(dateHdr);
      outPayload = http.getString();
      http.end(); secureClient.stop(); yield();
      return true;
    }
    http.end(); secureClient.stop(); delay(30); yield();
  }
  return false;
}

bool sendTerminalEvent(const String& evType, const String& statusStr, const String& uid, const String& pin, const String& reason, bool bellActive, const String& otaStatus) {
  if (!isServerRelayMode() || WiFi.status() != WL_CONNECTED) return false;
  JsonDocument doc;
  if (evType.length() > 0) doc["type"] = evType;
  if (statusStr.length() > 0) doc["status"] = statusStr;
  if (uid.length() > 0) doc["scannedUid"] = uid;
  if (pin.length() > 0) doc["enteredPin"] = pin;
  if (reason.length() > 0) doc["reason"] = reason;
  doc["bellActive"] = bellActive;
  if (otaStatus.length() > 0) doc["otaStatus"] = otaStatus;
  String body; serializeJson(doc, body);
  int code = 0; String resp;
  String url = activeServerUrl + "/api/terminal/event";
  if (httpRequestEx("POST", url, body, true, code, resp, 2, 2400)) {
    lastCloudHttpCode = code;
    lastCloudNote = (code >= 200 && code < 300) ? "OK (Relay)" : ("HTTP " + String(code));
    return (code >= 200 && code < 300);
  }
  return false;
}

bool patchFirestore(const String& maskQuery, const JsonDocument& doc) {
  String url = getFirestoreDocUrl();
  if (url.length() == 0) return false;
  url += (url.indexOf('?') >= 0 ? maskQuery : ("?" + maskQuery.substring(1)));
  String body; serializeJson(doc, body);
  int code = 0; String resp;
  return httpRequestEx("PATCH", url, body, false, code, resp, 2, 2400) && code >= 200 && code < 300;
}

bool patchStatusIdle(const String& reason) {
  if (isServerRelayMode()) return sendTerminalEvent("IDLE", "IDLE", "", "", reason, false, "");
  JsonDocument doc; JsonObject f = doc["fields"].to<JsonObject>();
  f["status"]["stringValue"] = "IDLE"; f["reason"]["stringValue"] = reason;
  f["scannedUid"]["stringValue"] = ""; f["enteredPin"]["stringValue"] = "";
  f["updatedAt"]["stringValue"] = hasServerEpoch ? formatIsoUtc(getCurrentUtcEpoch()) : ("pico-" + String(millis()));
  return patchFirestore("&updateMask.fieldPaths=status&updateMask.fieldPaths=reason&updateMask.fieldPaths=scannedUid&updateMask.fieldPaths=enteredPin&updateMask.fieldPaths=updatedAt", doc);
}

bool patchHeartbeat() {
  if (isServerRelayMode()) { lastHeartbeatMs = millis(); sentInitialHeartbeat = true; return true; }
  if (!hasServerEpoch || activeFirestoreDocBase.length() == 0) return false;
  JsonDocument doc; JsonObject f = doc["fields"].to<JsonObject>();
  f["picoLastSeen"]["stringValue"] = formatIsoUtc(getCurrentUtcEpoch());
  f["picoFw"]["stringValue"] = String(FIRMWARE_VERSION);
  f["picoIp"]["stringValue"] = WiFi.localIP().toString();
  f["picoNfcReady"]["booleanValue"] = nfcReady;
  bool ok = patchFirestore("&updateMask.fieldPaths=picoLastSeen&updateMask.fieldPaths=picoFw&updateMask.fieldPaths=picoIp&updateMask.fieldPaths=picoNfcReady", doc);
  if (ok) { lastHeartbeatMs = millis(); sentInitialHeartbeat = true; }
  return ok;
}

bool patchCardScanned(const String& uid) {
  if (isServerRelayMode()) return sendTerminalEvent("CARD_SCANNED", "CARD_SCANNED", uid, "", "", false, "");
  JsonDocument doc; JsonObject f = doc["fields"].to<JsonObject>();
  f["status"]["stringValue"] = "CARD_SCANNED"; f["scannedUid"]["stringValue"] = uid;
  f["updatedAt"]["stringValue"] = hasServerEpoch ? formatIsoUtc(getCurrentUtcEpoch()) : ("pico-" + String(millis()));
  return patchFirestore("&updateMask.fieldPaths=status&updateMask.fieldPaths=scannedUid&updateMask.fieldPaths=updatedAt", doc);
}

bool patchCheckCard(const String& uid) {
  if (isServerRelayMode()) return sendTerminalEvent("CHECK_CARD", "CHECK_CARD", uid, "", "Saldo check", false, "");
  JsonDocument doc; JsonObject f = doc["fields"].to<JsonObject>();
  f["status"]["stringValue"] = "CHECK_CARD"; f["scannedUid"]["stringValue"] = uid; f["enteredPin"]["stringValue"] = "";
  f["updatedAt"]["stringValue"] = hasServerEpoch ? formatIsoUtc(getCurrentUtcEpoch()) : ("pico-" + String(millis()));
  return patchFirestore("&updateMask.fieldPaths=status&updateMask.fieldPaths=scannedUid&updateMask.fieldPaths=enteredPin&updateMask.fieldPaths=updatedAt", doc);
}

bool patchPaymentSubmitted(const String& uid, const String& pin) {
  if (isServerRelayMode()) return sendTerminalEvent("SUBMITTED", "SUBMITTED", uid, pin, "", false, "");
  JsonDocument doc; JsonObject f = doc["fields"].to<JsonObject>();
  f["status"]["stringValue"] = "SUBMITTED"; f["scannedUid"]["stringValue"] = uid; f["enteredPin"]["stringValue"] = pin;
  f["updatedAt"]["stringValue"] = hasServerEpoch ? formatIsoUtc(getCurrentUtcEpoch()) : ("pico-" + String(millis()));
  return patchFirestore("&updateMask.fieldPaths=status&updateMask.fieldPaths=scannedUid&updateMask.fieldPaths=enteredPin&updateMask.fieldPaths=updatedAt", doc);
}

bool patchBalieBel() {
  if (isServerRelayMode()) return sendTerminalEvent("BELL", "", "", "", "Balie Bel", true, "");
  if (activeTerminalId.length() == 0 || WiFi.status() != WL_CONNECTED) return false;
  JsonDocument doc;
  JsonObject fields = doc["fields"].to<JsonObject>();
  String nowIso = hasServerEpoch ? formatIsoUtc(getCurrentUtcEpoch()) : ("pico-" + String(millis()));
  String bId = hasServerEpoch
    ? ("bell_" + String((unsigned long)getCurrentUtcEpoch()) + "_" + String(millis() % 1000UL))
    : ("bell_" + String(millis()));
  fields["bellActive"]["booleanValue"] = true;
  fields["bellId"]["stringValue"] = bId;
  fields["bellAt"]["stringValue"] = nowIso;
  fields["updatedAt"]["stringValue"] = nowIso;
  String mask = "&updateMask.fieldPaths=bellActive&updateMask.fieldPaths=bellId&updateMask.fieldPaths=bellAt&updateMask.fieldPaths=updatedAt";
  if (hasServerEpoch) {
    fields["picoLastSeen"]["stringValue"] = nowIso;
    fields["picoFw"]["stringValue"] = String(FIRMWARE_VERSION);
    fields["picoIp"]["stringValue"] = WiFi.localIP().toString();
    fields["picoNfcReady"]["booleanValue"] = nfcReady;
    mask += "&updateMask.fieldPaths=picoLastSeen&updateMask.fieldPaths=picoFw&updateMask.fieldPaths=picoIp&updateMask.fieldPaths=picoNfcReady";
  }
  return patchFirestore(mask, doc);
}

void annuleerDirect() {
  nfcPhase = NFC_IDLE; beep(800, 120);
  lcdShow("Geannuleerd!", "Terug naar start");
  patchStatusIdle("Geannuleerd door gebruiker");
  currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 900;
}

void simuleerBonPrinten() {
  if (!betalingGeslaagd || lastReceiptAmount.length() == 0) {
    beepAsync(900, 110); lcdShow("Geen recente bon", "Nog niet betaald");
    currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1600; return;
  }
  beepAsync(2200, 80); lcdShow("Bon: EUR " + lastReceiptAmount, "Zie USB / Klaar");
  currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2200;
}

void submitPinCode() {
  if (enteredPin.length() >= 4) {
    beep(2800, 120); lcdShow("Controleren...", "Even geduld...");
    if (patchPaymentSubmitted(scannedUid, enteredPin)) { currentState = STATE_WAITING_RESULT; stateTimer = millis(); }
    else { beep(600, 220); lcdShow("Verbindingsfout", "Probeer opnieuw"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1800; }
  } else { beepAsync(600, 180); }
}

String getKeyActionForCharInState(char key, TerminalState st) {
  if (st == STATE_WAITING_PIN) {
    if (key == 'A') return cfgPinKeyA; if (key == 'B') return cfgPinKeyB;
    if (key == 'C') return cfgPinKeyC; if (key == 'D') return cfgPinKeyD;
    return "none";
  }
  if (st == STATE_WAITING_CARD || st == STATE_LINKING || st == STATE_CHECK_CARD) {
    if (key == 'A') return cfgScanKeyA; if (key == 'B') return cfgScanKeyB;
    if (key == 'C') return cfgScanKeyC; if (key == 'D') return cfgScanKeyD;
    return "none";
  }
  if (key == 'A') return cfgKeyActionA; if (key == 'B') return cfgKeyActionB;
  if (key == 'C') return cfgKeyActionC; if (key == 'D') return cfgKeyActionD;
  if (key == '*') return cfgKeyActionStar; if (key == '#') return cfgKeyActionHash;
  return "none";
}

void handleConfiguredKeyAction(const String& action) {
  if (action == "none") return;
  if (action == "backlight") { localBacklightState = !localBacklightState; applyScreenPowerState(); beepAsync(2100, 40); return; }
  if (action == "cancel") {
    if (currentState == STATE_CHECK_CARD) { nfcPhase = NFC_IDLE; beepAsync(800, 100); setIdleScreen(); }
    else if (currentState != STATE_IDLE && currentState != STATE_SHOW_RESULT) annuleerDirect();
    return;
  }
  if (action == "clear") {
    if (currentState == STATE_WAITING_PIN && enteredPin.length() > 0) {
      enteredPin.remove(enteredPin.length() - 1); beepAsync(1500, 45); updatePinDisplay();
    } else if (currentState == STATE_IDLE && (bellReplyActive || tempMsgActive)) {
      bellReplyActive = false; tempMsgActive = false; dismissedBellReplyId = cfgBellReplyId; dismissedTempMsgId = cfgTempMsgId;
      beepAsync(1600, 40); setIdleScreen();
    }
    return;
  }
  if (action == "confirm" && currentState == STATE_WAITING_PIN) { submitPinCode(); return; }
  if (action == "beep") {
    beep(2400, 80); delay(40); beep(2800, 110);
    bool sentBell = patchBalieBel();
    if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT) {
      lcdShow("Balie Bel!", sentBell ? "Hulp onderweg..." : "Signaal actief");
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2200;
    }
    return;
  }
  if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT) {
    if (action == "balance_check") startBalanceCheckState();
    else if (action == "receipt") simuleerBonPrinten();
    else if (action == "wifi_info") {
      lcdShow("ID:" + activeTerminalId + " v" + String(FIRMWARE_VERSION), (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("Offline"));
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 3200;
    } else if (action == "custom_msg") {
      lcdShow(renderTextTemplate(cfgCustomLine1.length() ? cfgCustomLine1 : String("WerkPay POS"), "", "", "", ""),
              renderTextTemplate(cfgCustomLine2.length() ? cfgCustomLine2 : String("Klaar"), "", "", "", ""));
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 3000;
    }
  }
}

void updateEpochFromHttpDateHeader(const String& dateHdr) {
  int comma = dateHdr.indexOf(',');
  if (comma < 0) return;
  String rest = dateHdr.substring(comma + 1); rest.trim();
  int sp1 = rest.indexOf(' '), sp2 = (sp1 > 0) ? rest.indexOf(' ', sp1+1) : -1, sp3 = (sp2 > 0) ? rest.indexOf(' ', sp2+1) : -1, sp4 = (sp3 > 0) ? rest.indexOf(' ', sp3+1) : -1;
  if (sp1 <= 0 || sp2 <= sp1 || sp3 <= sp2 || sp4 <= sp3) return;
  int d = rest.substring(0, sp1).toInt(); String monStr = rest.substring(sp1+1, sp2); int y = rest.substring(sp2+1, sp3).toInt();
  String hms = rest.substring(sp3+1, sp4); if (hms.length() < 8) return;
  int hh = hms.substring(0,2).toInt(), mm = hms.substring(3,5).toInt(), ss = hms.substring(6,8).toInt(), m = 0;
  if (monStr=="Jan") m=1; else if (monStr=="Feb") m=2; else if (monStr=="Mar") m=3; else if (monStr=="Apr") m=4;
  else if (monStr=="May") m=5; else if (monStr=="Jun") m=6; else if (monStr=="Jul") m=7; else if (monStr=="Aug") m=8;
  else if (monStr=="Sep") m=9; else if (monStr=="Oct") m=10; else if (monStr=="Nov") m=11; else if (monStr=="Dec") m=12;
  if (m==0 || y<2020) return;
  int64_t yy = y - (m <= 2 ? 1 : 0); int64_t era = (yy >= 0 ? yy : yy - 399) / 400; uint64_t yoe = (uint64_t)(yy - era * 400);
  uint64_t doy = (153 * (uint64_t)(m + (m > 2 ? -3 : 9)) + 2) / 5 + (uint64_t)d - 1;
  uint64_t doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  int64_t epoch = (era * 146097 + (int64_t)doe - 719468) * 86400LL + (int64_t)hh * 3600LL + (int64_t)mm * 60LL + (int64_t)ss;
  serverEpochOffsetSec = epoch - (int64_t)(millis() / 1000UL);
  hasServerEpoch = true;
}

int64_t getCurrentUtcEpoch() { return hasServerEpoch ? (serverEpochOffsetSec + (int64_t)(millis() / 1000UL)) : 0; }
String formatIsoUtc(int64_t epochSec) {
  int64_t z = epochSec / 86400LL + 719468LL, secOfDay = epochSec % 86400LL;
  if (secOfDay < 0) { secOfDay += 86400LL; z -= 1; }
  int64_t era = (z >= 0 ? z : z - 146096LL) / 146097LL; uint64_t doe = (uint64_t)(z - era * 146097LL);
  uint64_t yoe = (doe - doe/1460 + doe/36524 - doe/146096) / 365; int64_t y = (int64_t)yoe + era * 400;
  uint64_t doy = doe - (365*yoe + yoe/4 - yoe/100), mp = (5*doy + 2) / 153;
  uint64_t d = doy - (153*mp + 2)/5 + 1, m = mp + (mp < 10 ? 3 : (uint64_t)-9); y += (m <= 2 ? 1 : 0);
  char buf[32]; snprintf(buf, sizeof(buf), "%04ld-%02u-%02uT%02d:%02d:%02dZ", (long)y, (unsigned)m, (unsigned)d, (int)(secOfDay/3600LL), (int)((secOfDay%3600LL)/60LL), (int)(secOfDay%60LL));
  return String(buf);
}

void startBalanceCheckState() {
  currentState = STATE_CHECK_CARD; nfcPhase = NFC_IDLE; lastNfcScanMs = millis(); stateTimer = millis(); lastScanUiTickMs = millis(); resetKeypadState();
  beep(2200, 75);
  String l1 = cfgTextCheck1.length() > 0 ? renderTextTemplate(cfgTextCheck1, "", "", "", "") : String("Scan pas: Saldo");
  scanLine2IsCustom = (cfgNfcEnabled && cfgTextCheck2.length() > 0);
  lcdShow(l1, !cfgNfcEnabled ? String("NFC UIT!  A=Stop") : (scanLine2IsCustom ? renderTextTemplate(cfgTextCheck2, "", "", "", "") : String("Houd pas  A=Stop")));
}

void startLinkingState(const String& user) {
  activeUsername = user; String lowUser = user; lowUser.toLowerCase();
  isLoginSession = (lowUser.indexOf("inlog") >= 0 || lowUser.indexOf("login") >= 0 || lowUser == "werkpay");
  currentState = STATE_LINKING; nfcPhase = NFC_IDLE; lastNfcScanMs = millis(); stateTimer = millis(); lastScanUiTickMs = millis(); resetKeypadState();
  beep(2400, 90);
  String l1 = (!isLoginSession && cfgTextLink1.length() > 0) ? renderTextTemplate(cfgTextLink1, "", "", activeUsername, "") : (isLoginSession ? String("WerkPay Login") : ("Koppel: " + activeUsername));
  scanLine2IsCustom = (cfgNfcEnabled && cfgTextLink2.length() > 0);
  lcdShow(l1, !cfgNfcEnabled ? String("NFC UIT!  A=Stop") : (scanLine2IsCustom ? renderTextTemplate(cfgTextLink2, "", "", activeUsername, "") : String("Houd pas  A=Stop")));
}

void startPayState(double amt, const String& ordNo, const String& payUser) {
  pendingAmount = String(amt, 2); pendingOrderNo = ordNo; isLoginSession = (amt <= 0.001);
  currentState = STATE_WAITING_CARD; nfcPhase = NFC_IDLE; lastNfcScanMs = millis(); stateTimer = millis(); lastScanUiTickMs = millis(); resetKeypadState();
  beep(2400, 90);
  String topLine = isLoginSession ? (payUser.length() > 0 ? payUser : String("WerkPay Login")) : ("EUR " + pendingAmount + (pendingOrderNo != "0" ? (" #" + pendingOrderNo) : ""));
  String l1 = (!isLoginSession && cfgTextPayCard1.length() > 0) ? renderTextTemplate(cfgTextPayCard1, pendingAmount, pendingOrderNo, payUser, "") : topLine;
  scanLine2IsCustom = (cfgNfcEnabled && !isLoginSession && cfgTextPayCard2.length() > 0);
  lcdShow(l1, !cfgNfcEnabled ? String("NFC UIT!  A=Stop") : (scanLine2IsCustom ? renderTextTemplate(cfgTextPayCard2, pendingAmount, pendingOrderNo, payUser, "") : String("Houd pas  A=Stop")));
}

void showCheckResultOnLcd(const String& holder, double bal, long coins, const String& tier) {
  String l1 = holder;
  if (tier.length() > 0 && (l1.length() + tier.length() + 3) <= 16) l1 += " [" + tier + "]";
  String l2 = "EUR " + String(bal, 2) + " " + String(coins) + "C";
  beep(2400, 80); beep(3000, 140);
  lcdShow(l1, l2); patchStatusIdle("Klaar");
  currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 4500;
}

void applyConfigFromRelayJson(JsonObject c) {
  String nextCustom1 = c["customLine1"] | "";
  String nextCustom2 = c["customLine2"] | "";
  cfgNfcEnabled = c["nfcEnabled"] | true;
  cfgKeypadEnabled = c["keypadEnabled"] | true;
  bool nextScreen = c["screenEnabled"] | true;
  bool nextDisplayText = c["displayTextEnabled"] | true;
  bool nextBacklight = c["backlightEnabled"] | true;
  cfgKeyActionA = c["keyActionA"] | "cancel";
  cfgKeyActionB = c["keyActionB"] | "balance_check";
  cfgKeyActionC = c["keyActionC"] | "clear";
  cfgKeyActionD = c["keyActionD"] | "beep";
  cfgKeyActionStar = c["keyActionStar"] | "clear";
  cfgKeyActionHash = c["keyActionHash"] | "none";

  JsonObject ska = c["statusKeyActions"];
  cfgScanKeyA = ska["scan"]["A"] | "cancel"; cfgScanKeyB = ska["scan"]["B"] | "none";
  cfgScanKeyC = ska["scan"]["C"] | "none";   cfgScanKeyD = ska["scan"]["D"] | "none";
  cfgPinKeyA = ska["pin"]["A"] | "cancel";   cfgPinKeyB = ska["pin"]["B"] | "none";
  cfgPinKeyC = ska["pin"]["C"] | "clear";    cfgPinKeyD = ska["pin"]["D"] | "confirm";

  JsonObject st = c["statusTexts"];
  String nextIdle1 = st["idle"]["line1"] | "";
  String nextIdle2 = st["idle"]["line2"] | "";
  cfgTextPayCard1 = st["payCard"]["line1"] | ""; cfgTextPayCard2 = st["payCard"]["line2"] | "";
  cfgTextPayPin1 = st["payPin"]["line1"] | "";   cfgTextPayPin2 = st["payPin"]["line2"] | "";
  cfgTextLink1 = st["link"]["line1"] | "";       cfgTextLink2 = st["link"]["line2"] | "";
  cfgTextCheck1 = st["check"]["line1"] | "";     cfgTextCheck2 = st["check"]["line2"] | "";
  cfgTextApproved1 = st["approved"]["line1"] | ""; cfgTextApproved2 = st["approved"]["line2"] | "";
  cfgTextDeclined1 = st["declined"]["line1"] | ""; cfgTextDeclined2 = st["declined"]["line2"] | "";

  bool idleNeedsRedraw = (nextCustom1 != cfgCustomLine1 || nextCustom2 != cfgCustomLine2 || nextIdle1 != cfgTextIdle1 || nextIdle2 != cfgTextIdle2);
  cfgCustomLine1 = nextCustom1.substring(0, 16); cfgCustomLine2 = nextCustom2.substring(0, 16);
  cfgTextIdle1 = nextIdle1.substring(0, 16); cfgTextIdle2 = nextIdle2.substring(0, 16);

  if (!hasAppliedInitialDisplayPower || nextScreen != cfgScreenEnabled || nextDisplayText != cfgDisplayTextEnabled || nextBacklight != cfgBacklightEnabled) {
    hasAppliedInitialDisplayPower = true;
    cfgScreenEnabled = nextScreen; cfgDisplayTextEnabled = nextDisplayText; cfgBacklightEnabled = nextBacklight;
    localScreenState = nextScreen; localDisplayTextState = nextDisplayText; localBacklightState = nextBacklight;
    applyScreenPowerState();
  }

  String nextTempId = c["tempMsgId"] | "";
  if (nextTempId.length() > 0 && nextTempId != cfgTempMsgId && nextTempId != dismissedTempMsgId) {
    cfgTempMsgId = nextTempId;
    cfgTempLine1 = String(c["tempLine1"] | "").substring(0, 16);
    cfgTempLine2 = String(c["tempLine2"] | "").substring(0, 16);
    cfgTempDurationSec = c["tempDurationSec"] | 0;
    tempMsgActive = true; tempMsgStartedMs = millis(); idleNeedsRedraw = true; beepAsync(2200, 50);
  } else if (nextTempId.length() == 0 && tempMsgActive) {
    tempMsgActive = false; cfgTempMsgId = ""; idleNeedsRedraw = true;
  }

  String nextBellId = c["bellReplyId"] | "";
  if (nextBellId.length() > 0 && nextBellId != cfgBellReplyId && nextBellId != dismissedBellReplyId) {
    cfgBellReplyId = nextBellId;
    cfgBellReplyLine1 = String(c["bellReplyLine1"] | "").substring(0, 16);
    cfgBellReplyLine2 = String(c["bellReplyLine2"] | "").substring(0, 16);
    cfgBellReplyDurationSec = c["bellReplyDurationSec"] | 8;
    bellReplyActive = true; bellReplyStartedMs = millis(); idleNeedsRedraw = true;
    beep(2400, 70); delay(40); beep(3000, 100);
  }
  if (idleNeedsRedraw && currentState == STATE_IDLE) setIdleScreen();
}

void applyCustomizationFromFields(JsonObject fields) {
  String nextCustom1 = fields["customLine1"]["stringValue"] | "";
  String nextCustom2 = fields["customLine2"]["stringValue"] | "";
  bool nextNfc = fields["nfcEnabled"]["booleanValue"].is<bool>() ? fields["nfcEnabled"]["booleanValue"].as<bool>() : true;
  bool nextKeypad = fields["keypadEnabled"]["booleanValue"].is<bool>() ? fields["keypadEnabled"]["booleanValue"].as<bool>() : true;
  bool nextScreen = fields["screenEnabled"]["booleanValue"].is<bool>() ? fields["screenEnabled"]["booleanValue"].as<bool>() : true;
  bool nextDisplayText = fields["displayTextEnabled"]["booleanValue"].is<bool>() ? fields["displayTextEnabled"]["booleanValue"].as<bool>() : true;
  bool nextBacklight = fields["backlightEnabled"]["booleanValue"].is<bool>() ? fields["backlightEnabled"]["booleanValue"].as<bool>() : true;

  String nextA = fields["keyActionA"]["stringValue"] | "cancel";
  String nextB = fields["keyActionB"]["stringValue"] | "balance_check";
  String nextC = fields["keyActionC"]["stringValue"] | "clear";
  String nextD = fields["keyActionD"]["stringValue"] | "beep";
  String nextStar = fields["keyActionStar"]["stringValue"] | "clear";
  String nextHash = fields["keyActionHash"]["stringValue"] | "none";

  JsonObject skaFields = fields["statusKeyActions"]["mapValue"]["fields"];
  JsonObject scanKeys = skaFields["scan"]["mapValue"]["fields"];
  JsonObject pinKeys = skaFields["pin"]["mapValue"]["fields"];
  cfgScanKeyA = scanKeys["A"]["stringValue"] | "cancel";
  cfgScanKeyB = scanKeys["B"]["stringValue"] | "none";
  cfgScanKeyC = scanKeys["C"]["stringValue"] | "none";
  cfgScanKeyD = scanKeys["D"]["stringValue"] | "none";
  cfgPinKeyA = pinKeys["A"]["stringValue"] | "cancel";
  cfgPinKeyB = pinKeys["B"]["stringValue"] | "none";
  cfgPinKeyC = pinKeys["C"]["stringValue"] | "clear";
  cfgPinKeyD = pinKeys["D"]["stringValue"] | "confirm";

  JsonObject stFields = fields["statusTexts"]["mapValue"]["fields"];
  String nextIdle1 = stFields["idle"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  String nextIdle2 = stFields["idle"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextPayCard1 = stFields["payCard"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextPayCard2 = stFields["payCard"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextPayPin1 = stFields["payPin"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextPayPin2 = stFields["payPin"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextLink1 = stFields["link"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextLink2 = stFields["link"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextCheck1 = stFields["check"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextCheck2 = stFields["check"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextApproved1 = stFields["approved"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextApproved2 = stFields["approved"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextDeclined1 = stFields["declined"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextDeclined2 = stFields["declined"]["mapValue"]["fields"]["line2"]["stringValue"] | "";

  String nextTemp1 = fields["tempLine1"]["stringValue"] | "";
  String nextTemp2 = fields["tempLine2"]["stringValue"] | "";
  String nextTempId = fields["tempMsgId"]["stringValue"] | "";
  unsigned long nextTempDur = 0;
  if (fields["tempDurationSec"]["integerValue"].is<const char*>()) {
    long dVal = atol(fields["tempDurationSec"]["integerValue"].as<const char*>());
    if (dVal > 0) nextTempDur = (unsigned long)dVal;
  } else if (fields["tempDurationSec"]["doubleValue"].is<double>()) {
    double dVal = fields["tempDurationSec"]["doubleValue"].as<double>();
    if (dVal > 0) nextTempDur = (unsigned long)dVal;
  }

  String nextBellReplyId = fields["bellReplyId"]["stringValue"] | "";
  String nextBellReply1 = fields["bellReplyLine1"]["stringValue"] | "";
  String nextBellReply2 = fields["bellReplyLine2"]["stringValue"] | "";
  unsigned long nextBellReplyDur = 8;
  if (fields["bellReplyDurationSec"]["integerValue"].is<const char*>()) {
    long dVal = atol(fields["bellReplyDurationSec"]["integerValue"].as<const char*>());
    if (dVal >= 0) nextBellReplyDur = (unsigned long)dVal;
  } else if (fields["bellReplyDurationSec"]["doubleValue"].is<double>()) {
    double dVal = fields["bellReplyDurationSec"]["doubleValue"].as<double>();
    if (dVal >= 0) nextBellReplyDur = (unsigned long)dVal;
  }

  bool idleNeedsRedraw = (
    nextCustom1 != cfgCustomLine1 ||
    nextCustom2 != cfgCustomLine2 ||
    nextIdle1 != cfgTextIdle1 ||
    nextIdle2 != cfgTextIdle2
  );

  cfgCustomLine1 = nextCustom1.substring(0, 16);
  cfgCustomLine2 = nextCustom2.substring(0, 16);
  cfgTextIdle1 = nextIdle1.substring(0, 16);
  cfgTextIdle2 = nextIdle2.substring(0, 16);
  cfgNfcEnabled = nextNfc;
  cfgKeypadEnabled = nextKeypad;

  if (!hasAppliedInitialDisplayPower || nextScreen != cfgScreenEnabled || nextDisplayText != cfgDisplayTextEnabled || nextBacklight != cfgBacklightEnabled) {
    hasAppliedInitialDisplayPower = true;
    cfgScreenEnabled = nextScreen;
    cfgDisplayTextEnabled = nextDisplayText;
    cfgBacklightEnabled = nextBacklight;
    localScreenState = nextScreen;
    localDisplayTextState = nextDisplayText;
    localBacklightState = nextBacklight;
    applyScreenPowerState();
  }

  cfgKeyActionA = nextA;
  cfgKeyActionB = nextB;
  cfgKeyActionC = nextC;
  cfgKeyActionD = nextD;
  cfgKeyActionStar = nextStar;
  cfgKeyActionHash = nextHash;

  if (nextTempId.length() == 0) {
    if (tempMsgActive || cfgTempMsgId.length() > 0) {
      tempMsgActive = false; cfgTempMsgId = ""; dismissedTempMsgId = "";
      cfgTempLine1 = ""; cfgTempLine2 = ""; cfgTempDurationSec = 0;
      idleNeedsRedraw = true;
    }
  } else if (nextTempId != cfgTempMsgId && nextTempId != dismissedTempMsgId) {
    bool expiredAlready = false;
    if (nextTempDur > 0 && nextTempId.startsWith("tm_") && hasServerEpoch) {
      int64_t msgEpochSec = atoll(nextTempId.substring(3).c_str()) / 1000LL;
      int64_t nowSec = getCurrentUtcEpoch();
      if (msgEpochSec > 1700000000LL && nowSec > msgEpochSec + (int64_t)nextTempDur + 5LL) expiredAlready = true;
    }
    cfgTempMsgId = nextTempId;
    cfgTempLine1 = nextTemp1.substring(0, 16);
    cfgTempLine2 = nextTemp2.substring(0, 16);
    cfgTempDurationSec = nextTempDur;
    if (expiredAlready) {
      tempMsgActive = false; dismissedTempMsgId = nextTempId;
    } else if (cfgTempLine1.length() > 0 || cfgTempLine2.length() > 0) {
      tempMsgActive = true; tempMsgStartedMs = millis(); idleNeedsRedraw = true; beepAsync(2200, 50);
    }
  } else if (tempMsgActive && (nextTemp1 != cfgTempLine1 || nextTemp2 != cfgTempLine2)) {
    cfgTempLine1 = nextTemp1.substring(0, 16); cfgTempLine2 = nextTemp2.substring(0, 16); idleNeedsRedraw = true;
  }

  if (nextBellReplyId.length() == 0) {
    if (bellReplyActive || cfgBellReplyId.length() > 0) {
      bellReplyActive = false; cfgBellReplyId = ""; dismissedBellReplyId = "";
      cfgBellReplyLine1 = ""; cfgBellReplyLine2 = ""; cfgBellReplyDurationSec = 0;
      idleNeedsRedraw = true;
    }
  } else if (nextBellReplyId != cfgBellReplyId && nextBellReplyId != dismissedBellReplyId) {
    bool expiredAlready = false;
    if (nextBellReplyDur > 0 && nextBellReplyId.startsWith("br_") && hasServerEpoch) {
      int64_t msgEpochSec = atoll(nextBellReplyId.substring(3).c_str()) / 1000LL;
      int64_t nowSec = getCurrentUtcEpoch();
      if (msgEpochSec > 1700000000LL && nowSec > msgEpochSec + (int64_t)nextBellReplyDur + 5LL) expiredAlready = true;
    }
    cfgBellReplyId = nextBellReplyId;
    cfgBellReplyLine1 = nextBellReply1.substring(0, 16);
    cfgBellReplyLine2 = nextBellReply2.substring(0, 16);
    cfgBellReplyDurationSec = nextBellReplyDur;
    if (expiredAlready) {
      bellReplyActive = false; dismissedBellReplyId = nextBellReplyId;
    } else if (cfgBellReplyLine1.length() > 0 || cfgBellReplyLine2.length() > 0) {
      bellReplyActive = true; bellReplyStartedMs = millis(); idleNeedsRedraw = true;
      beep(2400, 70); delay(40); beep(3000, 100);
    }
  } else if (bellReplyActive && (nextBellReply1 != cfgBellReplyLine1 || nextBellReply2 != cfgBellReplyLine2)) {
    cfgBellReplyLine1 = nextBellReply1.substring(0, 16); cfgBellReplyLine2 = nextBellReply2.substring(0, 16); idleNeedsRedraw = true;
  }

  if (idleNeedsRedraw && currentState == STATE_IDLE) setIdleScreen();
}

void handleIncomingTerminalState(const String& status, const String& username, double amt, const String& ordNo, const String& reason) {
  if (status == "CHECK_RESULT" && (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT || currentState == STATE_CHECK_CARD || currentState == STATE_WAITING_RESULT)) {
    String tier = "";
    int p = reason.indexOf('|'); if (p >= 0) { tier = reason.substring(p + 1); tier.trim(); }
    showCheckResultOnLcd(username.length() ? username : String("WerkPay"), amt, ordNo.toInt(), tier);
    return;
  }
  if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT || currentState == STATE_CHECK_CARD) {
    if (status == "LINK") startLinkingState(username.length() ? username : String("gebruiker"));
    else if (status == "PAY") startPayState(amt, ordNo, username);
  } else if (currentState == STATE_LINKING || currentState == STATE_WAITING_CARD || currentState == STATE_WAITING_PIN) {
    if (status == "IDLE") {
      beep(700, 100); lcdShow("Geannuleerd!", "Door kassa");
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 900;
    }
  } else if (currentState == STATE_WAITING_RESULT) {
    if (status == "LINKED") {
      beep(2200, 100); beep(2800, 180);
      lcdShow("Pas gekoppeld!", username.length() ? username : activeUsername);
      patchStatusIdle("Klaar"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2000;
    } else if (status == "APPROVED") {
      beep(2000, 100); beep(2500, 100); beep(3000, 200);
      if (isLoginSession) lcdShow("Ingelogd!", "Welkom!");
      else {
        lastReceiptCard = scannedUid; lastReceiptAmount = pendingAmount; betalingGeslaagd = true;
        lcdShow(cfgTextApproved1.length() ? renderTextTemplate(cfgTextApproved1, pendingAmount, pendingOrderNo, "", "") : String("Betaald! Bedankt"),
                cfgTextApproved2.length() ? renderTextTemplate(cfgTextApproved2, pendingAmount, pendingOrderNo, "", "") : ("EUR " + pendingAmount + " OK"));
      }
      patchStatusIdle("Klaar"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2500;
    } else if (status == "DECLINED") {
      betalingGeslaagd = false; String shortR = formatShortReason(reason);
      beep(700, 220); beep(500, 320);
      lcdShow(cfgTextDeclined1.length() ? renderTextTemplate(cfgTextDeclined1, pendingAmount, pendingOrderNo, "", shortR) : String("Geweigerd!"),
              cfgTextDeclined2.length() ? renderTextTemplate(cfgTextDeclined2, pendingAmount, pendingOrderNo, "", shortR) : shortR);
      patchStatusIdle("Klaar"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2600;
    } else if (status == "IDLE") {
      setIdleScreen();
    }
  }
}

void performOtaUpdate(const String& relUrl, const String& targetVer) {
  if (WiFi.status() != WL_CONNECTED || !isServerRelayMode()) return;
  String fullUrl = relUrl.startsWith("http") ? relUrl : (activeServerUrl + relUrl);
  Serial.println("[OTA] Downloaden v" + targetVer + " van " + fullUrl);
  lcdShow("OTA Update v" + targetVer.substring(0, 4), "Downloaden...");
  sendTerminalEvent("OTA", "", "", "", "", false, "DOWNLOADING_" + targetVer);

  WiFiClientSecure otaClient;
  otaClient.setInsecure();
  httpUpdate.rebootOnUpdate(false);
  httpUpdate.setAuthorization(activeTerminalId.c_str(), activeDeviceToken.c_str());
  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  lastOtaLcdPct = -1;
  httpUpdate.onProgress([](int cur, int total) {
    if (total <= 0) return;
    int pct = (cur * 100) / total;
    if (pct - lastOtaLcdPct >= 10 || pct == 100) {
      lastOtaLcdPct = pct;
      lcdShow("OTA Update...", "Voortgang: " + String(pct) + "%");
    }
  });

  t_httpUpdate_return ret = httpUpdate.update(otaClient, fullUrl);
  if (ret == HTTP_UPDATE_OK) {
    lcdShow("OTA Geslaagd!", "Herstarten...");
    sendTerminalEvent("OTA", "", "", "", "", false, "OK_" + targetVer);
    delay(600);
    rp2040.reboot();
  } else {
    dismissedOtaVersion = targetVer;
    String errMsg = httpUpdate.getLastErrorString();
    Serial.println("[OTA] Mislukt: " + errMsg);
    sendTerminalEvent("OTA", "", "", "", "", false, "ERR:" + errMsg.substring(0, 48));
    lcdShow("OTA Mislukt", errMsg.substring(0, 16));
    delay(1600);
    setIdleScreen();
  }
}

void pollServerRelay() {
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("offline");
  String url = activeServerUrl + "/api/terminal/poll?hw=" + String(HW_TYPE) + "&fw=" + String(FIRMWARE_VERSION) + "&ip=" + ipStr + "&nfc=" + String(nfcReady ? "1" : "0");
  int code = 0; String payload;
  if (!httpRequestEx("GET", url, "", true, code, payload, 1, 1800)) {
    lastCloudHttpCode = code; lastCloudNote = "Netwerkfout (" + String(code) + ")"; return;
  }
  lastCloudHttpCode = code;
  if (code != 200) { lastCloudNote = "HTTP " + String(code); return; }
  lastCloudNote = "Online (Relay)";

  JsonDocument doc;
  if (deserializeJson(doc, payload)) return;
  if (doc["config"].is<JsonObject>()) applyConfigFromRelayJson(doc["config"].as<JsonObject>());

  if (doc["ota"].is<JsonObject>()) {
    availableOtaVersion = doc["ota"]["version"] | "";
    availableOtaUrl = doc["ota"]["url"] | "";
    if (currentState == STATE_IDLE && availableOtaVersion.length() > 0 && availableOtaVersion != String(FIRMWARE_VERSION) && availableOtaVersion != dismissedOtaVersion && availableOtaUrl.length() > 0) {
      performOtaUpdate(availableOtaUrl, availableOtaVersion);
      return;
    }
  }

  JsonObject st = doc["state"];
  String status = st["status"] | "IDLE";
  String username = st["username"] | "";
  double amt = st["amount"] | 0.0;
  String ordNo = String((long)(st["orderNo"] | 0));
  String reason = st["reason"] | "";
  handleIncomingTerminalState(status, username, amt, ordNo, reason);
}

void pollFirestore() {
  String url = getFirestoreDocUrl();
  if (url.length() == 0) return;
  int code = 0; String payload;
  if (!httpRequestEx("GET", url, "", false, code, payload, 1, 1600)) {
    lastCloudHttpCode = code; lastCloudNote = "Fout " + String(code); return;
  }
  lastCloudHttpCode = code;
  if (code != 200) { lastCloudNote = "HTTP " + String(code); return; }
  lastCloudNote = "Online (Firestore)";
  JsonDocument doc;
  if (deserializeJson(doc, payload)) return;
  JsonObject fields = doc["fields"];
  applyCustomizationFromFields(fields);
  String status = fields["status"]["stringValue"] | "IDLE";
  String username = fields["username"]["stringValue"] | "";
  double amt = fields["amount"]["doubleValue"].is<double>() ? fields["amount"]["doubleValue"].as<double>() : atof(fields["amount"]["integerValue"] | "0");
  String ordNo = fields["orderNo"]["integerValue"] | (fields["orderNo"]["stringValue"] | "0");
  String reason = fields["reason"]["stringValue"] | "";
  handleIncomingTerminalState(status, username, amt, ordNo, reason);
}

void setup() {
  Serial.begin(115200);
  delay(350);
  EEPROM.begin(1024);
  littleFsReady = LittleFS.begin();
  pinMode(BUZZER_PIN, OUTPUT);
  for (int i = 0; i < ROWS; i++) pinMode(rowPins[i], INPUT_PULLUP);
  for (int i = 0; i < COLS; i++) pinMode(colPins[i], INPUT);

  Wire.setSDA(I2C_SDA_PIN); Wire.setSCL(I2C_SCL_PIN); Wire.begin();
  delay(80);
  lcd.init(); lcd.backlight(); lcd.clear();
  lcdShow("WerkPay v" + String(FIRMWARE_VERSION), "NFC & WiFi...");
  pn532InitRaw();
  loadWifiConfig();

  bool forcePortal = isHashKeyPressedBoot();
  if (!forcePortal && connectWifiMultiBlocking()) {
    lcdShow("WiFi Verbonden!", WiFi.localIP().toString());
    startLocalWebServer();
    delay(650);
    if (activeTerminalId.length() == 0) { startApSetupPortal(); delay(800); }
  } else {
    startApSetupPortal();
    delay(1200);
  }

  secureClient.setInsecure();
  needsBootOnlinePatch = (WiFi.status() == WL_CONNECTED && activeTerminalId.length() > 0);
  beep(2000, 90); beep(3000, 130);
  setIdleScreen();
}

void loop() {
  unsigned long now = millis();
  updateBuzzer();
  handleSerialCommands();
  if (apPortalActive) dnsServer.processNextRequest();
  if (webServerStarted) setupPortalServer.handleClient();

  if (needsBootOnlinePatch && WiFi.status() == WL_CONNECTED && activeTerminalId.length() > 0) {
    needsBootOnlinePatch = false;
    patchStatusIdle("Boot v" + String(FIRMWARE_VERSION));
  }
  if (bellReplyActive && cfgBellReplyDurationSec > 0 && (now - bellReplyStartedMs >= cfgBellReplyDurationSec * 1000UL)) {
    bellReplyActive = false; dismissedBellReplyId = cfgBellReplyId; if (currentState == STATE_IDLE) setIdleScreen();
  }
  if (tempMsgActive && cfgTempDurationSec > 0 && (now - tempMsgStartedMs >= cfgTempDurationSec * 1000UL)) {
    tempMsgActive = false; dismissedTempMsgId = cfgTempMsgId; if (currentState == STATE_IDLE) setIdleScreen();
  }

  char key = scanKeypad();
  if (key != 0) {
    if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT) {
      if (key == 'A' || key == 'B' || key == 'C' || key == 'D' || key == '*' || key == '#') {
        handleConfiguredKeyAction(getKeyActionForCharInState(key, currentState));
        return;
      }
    } else if (currentState == STATE_CHECK_CARD || currentState == STATE_LINKING || currentState == STATE_WAITING_CARD) {
      if (key == 'A' || key == 'B' || key == 'C' || key == 'D') {
        String mapped = getKeyActionForCharInState(key, currentState);
        handleConfiguredKeyAction(mapped);
        if (currentState == STATE_IDLE || mapped == "cancel" || mapped == "backlight") return;
      }
    } else if (currentState == STATE_WAITING_PIN) {
      if (key == 'A' || key == 'B' || key == 'C' || key == 'D') {
        stateTimer = now;
        String mapped = getKeyActionForCharInState(key, currentState);
        handleConfiguredKeyAction(mapped);
        if (currentState == STATE_IDLE || currentState == STATE_WAITING_RESULT || mapped == "cancel" || mapped == "confirm" || mapped == "clear") return;
      }
    }
  }

  if (currentState == STATE_SHOW_RESULT && (now - stateTimer >= resultDurationMs)) { setIdleScreen(); return; }
  else if (currentState == STATE_CHECK_CARD) {
    String foundUid;
    if (cfgNfcEnabled && pollNfcCardNonBlocking(foundUid)) {
      scannedUid = foundUid; beep(2500, 100); lcdShow("Pas checken...", "Even geduld...");
      if (patchCheckCard(scannedUid)) { currentState = STATE_WAITING_RESULT; stateTimer = millis(); }
      else { beep(600, 220); lcdShow("Verbindingsfout", "Probeer opnieuw"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1800; }
      return;
    }
    if (now - stateTimer > 25000) { setIdleScreen(); return; }
  } else if (currentState == STATE_LINKING || currentState == STATE_WAITING_CARD) {
    String foundUid;
    if (cfgNfcEnabled && pollNfcCardNonBlocking(foundUid)) {
      scannedUid = foundUid; beep(2500, 100);
      if (currentState == STATE_LINKING) {
        lcdShow("Pas gescand!", isLoginSession ? "Inloggen..." : "Koppelen...");
        if (patchCardScanned(scannedUid)) { currentState = STATE_WAITING_RESULT; stateTimer = millis(); }
        else { beep(600, 220); lcdShow("Verbindingsfout", "Probeer opnieuw"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1800; }
      } else {
        currentState = STATE_WAITING_PIN; enteredPin = ""; stateTimer = millis(); resetKeypadState(); toonPincodeScherm();
      }
      return;
    }
    if (now - lastScanUiTickMs >= 550) {
      lastScanUiTickMs = now; scanUiDotOn = !scanUiDotOn;
      lcd.setCursor(scanLine2IsCustom ? 15 : 8, 1);
      lcd.print(!cfgNfcEnabled ? "X" : (!nfcReady ? "!" : (scanUiDotOn ? "." : " ")));
    }
    if (now - stateTimer > 90000) { lcdShow("Tijd verstreken", "Terug naar start"); patchStatusIdle("Timeout"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1500; return; }
  } else if (currentState == STATE_WAITING_PIN) {
    if (key == '*' && enteredPin.length() > 0) { enteredPin.remove(enteredPin.length() - 1); beepAsync(1500, 45); updatePinDisplay(); stateTimer = now; }
    else if (key == '#') { submitPinCode(); return; }
    else if (key >= '0' && key <= '9' && enteredPin.length() < 6) { enteredPin += key; beepAsync(2000, 35); updatePinDisplay(); stateTimer = now; }
    if (now - stateTimer > 45000) { lcdShow("Tijd verstreken", "Opnieuw scannen"); patchStatusIdle("PIN timeout"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1500; return; }
  } else if (currentState == STATE_WAITING_RESULT && (now - stateTimer > 25000)) {
    lcdShow("Geen reactie", "Terug naar start"); patchStatusIdle("Timeout"); currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 1500; return;
  }

  if (currentState != STATE_IDLE) {
    lastActiveStateMs = now;
  }
  bool wakeBoost = (now < localWakeFastUntilMs);
  bool warmIdle = (lastActiveStateMs > 0 && (now - lastActiveStateMs < 120000UL));
  unsigned long pollInterval;
  if (isServerRelayMode()) {
    pollInterval = (currentState == STATE_IDLE && !wakeBoost) ? 2500 : 1500;
  } else if (currentState != STATE_IDLE || wakeBoost) {
    pollInterval = 2000;
  } else if (warmIdle) {
    pollInterval = 10000;
  } else {
    pollInterval = 30000;
  }
  bool magPollen = (now - lastKeyActivityMs > ((currentState == STATE_WAITING_PIN) ? 2000 : 300));
  if (WiFi.status() == WL_CONNECTED && magPollen && (lastPollMs == 0 || (now - lastPollMs >= pollInterval))) {
    lastPollMs = now;
    if (isServerRelayMode()) pollServerRelay();
    else if (activeFirestoreDocBase.length() > 0) pollFirestore();
  }
  if (!isServerRelayMode() && WiFi.status() == WL_CONNECTED && activeFirestoreDocBase.length() > 0 && hasServerEpoch && magPollen && (!sentInitialHeartbeat || (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS))) {
    patchHeartbeat();
  }
}
`;

// ============================================================================
// FIRMWARE v2: ESP32-2432S024 CYD 2.4" TFT (Flash-Once + OTA + Dark POS UI)
// ============================================================================
export const ESP32_CYD_V2_SKETCH_CODE = `/*
 * ==============================================================================
 *  WERKPAY v4.0 - PINAPPARAAT v2 (ESP32-2432S024 CYD 2.4" 320x240 TFT)
 * ==============================================================================
 *  - Eenmalig flashen via USB: nieuwe functies & thema's komen via OTA & Server!
 *  - Volledig donker POS UI (#090D16) met dynamisch kleurenthema uit de database.
 *  - Vaste lijst met max. 4 Wi-Fi/hotspot netwerken + 'WerkPay-Setup' (192.168.4.1)
 *    Captive Portal als backup (opgeslagen in ESP32 NVS Preferences).
 *  - Vereiste Arduino Libraries:
 *      1. TFT_eSPI (Bodmer) - stel User_Setup in voor ESP32-2432S024 (240x320)
 *      2. ArduinoJson (Benoit Blanchon - versie 7+)
 *      (WiFi, HTTPClient, HTTPUpdate, WebServer, DNSServer, Preferences zitten in ESP32 core)
 *  - Aansluiting ESP32-2432S024 (CYD 2.4"):
 *      P3 (4-pin JST)   : IO21 (SDA), IO22 (SCL), IO35, GND  (+ 3V3 van CN1/3V3)
 *      CN1 (4-pin JST)  : 3V3, IO22, IO27, GND (IO27 wordt vaak gebruikt voor TFT_BL)
 *      P4 (2-pin JST)   : Speaker / Buzzer -> GPIO 26
 *      PN532 NFC (0x24) : Aangesloten op I2C (SDA=GPIO 21, SCL=GPIO 22, 3.3V, GND)
 *      4x4 Keypad       : Keuze via V2_KEYPAD_MODE (PCF8574 I2C 0x20 / Touch / GPIO)
 * ==============================================================================
 */

#include <Arduino.h>
#if __has_include("secrets.h")
  #include "secrets.h"
#endif
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <TFT_eSPI.h>

// --- KEYPAD MODUS (KIES HOE JOUW 4x4 KEYPAD IS AANGESLOTEN) ---
// 1 = I2C PCF8574 expander (0x20) samen met PN532 (0x24) op de 4-pins JST poort (Aanbevolen!)
// 2 = Touchscreen keypad op het 2.4" TFT scherm (indien TOUCH_CS in TFT_eSPI is ingesteld)
// 3 = Directe 8-pins matrix op vrije GPIO's
#define V2_KEYPAD_MODE_PCF8574 1
#define V2_KEYPAD_MODE_TOUCH   2
#define V2_KEYPAD_MODE_GPIO    3
#ifndef V2_KEYPAD_MODE
  #define V2_KEYPAD_MODE V2_KEYPAD_MODE_PCF8574
#endif

// --- HARDWARE PINOUT (ESP32-2432S024 CYD) ---
#define I2C_SDA_PIN    21
#define I2C_SCL_PIN    22
#define TFT_BL_PIN     27
#define BUZZER_PIN     26
#define PN532_I2C_ADDR 0x24
#define PCF8574_ADDR   0x20

#ifndef SECRET_TERMINAL_ID
  #define SECRET_TERMINAL_ID ""
#endif
#ifndef SECRET_SERVER_URL
  #define SECRET_SERVER_URL ""
#endif
#ifndef SECRET_DEVICE_TOKEN
  #define SECRET_DEVICE_TOKEN ""
#endif
#ifndef SECRET_WIFI_1_SSID
  #define SECRET_WIFI_1_SSID ""
#endif
#ifndef SECRET_WIFI_1_PASS
  #define SECRET_WIFI_1_PASS ""
#endif
#ifndef SECRET_WIFI_2_SSID
  #define SECRET_WIFI_2_SSID ""
#endif
#ifndef SECRET_WIFI_2_PASS
  #define SECRET_WIFI_2_PASS ""
#endif
#ifndef SECRET_WIFI_3_SSID
  #define SECRET_WIFI_3_SSID ""
#endif
#ifndef SECRET_WIFI_3_PASS
  #define SECRET_WIFI_3_PASS ""
#endif
#ifndef SECRET_WIFI_4_SSID
  #define SECRET_WIFI_4_SSID ""
#endif
#ifndef SECRET_WIFI_4_PASS
  #define SECRET_WIFI_4_PASS ""
#endif
#ifndef SECRET_FIRESTORE_DOC_BASE
  #define SECRET_FIRESTORE_DOC_BASE ""
#endif
#ifndef SECRET_FIRESTORE_API_KEY
  #define SECRET_FIRESTORE_API_KEY ""
#endif

#define FIRMWARE_VERSION "4.0.2"
#define HW_TYPE "v2_esp32_cyd"
#define MAX_WIFI_SLOTS 4

// Donkere POS kleuren (RGB565)
#define COL_BG      0x0842 // #090D16
#define COL_CARD    0x08A4 // #0F172A
#define COL_BORDER  0x1947 // #1E293B
#define COL_TEXT    0xF7BE // #F8FAFC
#define COL_MUTED   0x94B2 // #94A3B8
#define COL_EMERALD 0x15F0 // #10B981
#define COL_ROSE    0xF20B // #F43F5E
#define COL_AMBER   0xFCF0 // #F59E0B

TFT_eSPI tft = TFT_eSPI();
Preferences prefs;
WebServer setupPortalServer(80);
DNSServer dnsServer;
WiFiClientSecure secureClient;

struct WifiEntry {
  String ssid;
  String pass;
};
WifiEntry wifiList[MAX_WIFI_SLOTS];

String activeSsid = "";
String activeTerminalId = "";
String activeServerUrl = "";
String activeDeviceToken = "";
String activeFirestoreDocBase = "";
String activeFirestoreApiKey = "";
bool apPortalActive = false;
bool webServerStarted = false;
String serialRxBuffer = "";

// PCF8574 / Matrix Keypad 4x4 layout
const byte ROWS = 4;
const byte COLS = 4;
char hexaKeys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
#if V2_KEYPAD_MODE == V2_KEYPAD_MODE_GPIO
byte rowPins[ROWS] = {16, 17, 18, 19};
byte colPins[COLS] = {25, 32, 33, 23};
#endif

bool pcf8574Found = false;
bool keyArmed = true;
char lastRawKey = 0;
unsigned long keyZeroSinceMs = 0;
unsigned long lastKeyActivityMs = 0;
char lastKeySeen = 0;

unsigned long buzzerOffAt = 0;
bool buzzerActive = false;
bool nfcReady = false;
bool useSoftI2cNfc = false;
String nfcFirmwareText = "";
String nfcDiagNote = "Controleren...";
byte lastNfcWriteErr = 0;
enum NfcPollPhase { NFC_IDLE, NFC_WAIT_ACK, NFC_WAIT_TAG };
NfcPollPhase nfcPhase = NFC_IDLE;
unsigned long nfcPhaseAtMs = 0;
unsigned long lastNfcScanMs = 0;
unsigned long lastNfcReadyCheckMs = 0;
unsigned long lastNfcRecoverMs = 0;
byte nfcConsecutiveErrors = 0;
String lastUidSeen = "";

int lastCloudHttpCode = 0;
String lastCloudNote = "Verbinden...";
String availableOtaVersion = "";
String availableOtaUrl = "";
String dismissedOtaVersion = "";
int lastOtaPctDrawn = -1;

// DB configuratie
String cfgThemeColor = "cyan";
uint16_t accentColor565 = 0x05BA; // Cyan #06B6D4
String cfgCustomLine1 = "";
String cfgCustomLine2 = "";
String cfgTempLine1 = "";
String cfgTempLine2 = "";
String cfgTempMsgId = "";
String dismissedTempMsgId = "";
unsigned long cfgTempDurationSec = 0;
unsigned long tempMsgStartedMs = 0;
bool tempMsgActive = false;

String cfgBellReplyId = "";
String dismissedBellReplyId = "";
String cfgBellReplyLine1 = "";
String cfgBellReplyLine2 = "";
unsigned long cfgBellReplyDurationSec = 0;
unsigned long bellReplyStartedMs = 0;
bool bellReplyActive = false;

bool cfgNfcEnabled = true;
bool cfgKeypadEnabled = true;
bool cfgScreenEnabled = true;
bool cfgBacklightEnabled = true;

String cfgKeyActionA = "cancel";
String cfgKeyActionB = "balance_check";
String cfgKeyActionC = "clear";
String cfgKeyActionD = "beep";
String cfgKeyActionStar = "clear";
String cfgKeyActionHash = "none";

String cfgScanKeyA = "cancel"; String cfgScanKeyB = "none"; String cfgScanKeyC = "none"; String cfgScanKeyD = "none";
String cfgPinKeyA = "cancel";  String cfgPinKeyB = "none";  String cfgPinKeyC = "clear"; String cfgPinKeyD = "confirm";

String cfgTextIdle1 = ""; String cfgTextIdle2 = "";
String cfgTextPayCard1 = ""; String cfgTextPayCard2 = "";
String cfgTextPayPin1 = ""; String cfgTextPayPin2 = "";
String cfgTextApproved1 = ""; String cfgTextApproved2 = "";
String cfgTextDeclined1 = ""; String cfgTextDeclined2 = "";

enum TerminalState {
  STATE_IDLE,
  STATE_LINKING,
  STATE_WAITING_CARD,
  STATE_WAITING_PIN,
  STATE_CHECK_CARD,
  STATE_WAITING_RESULT,
  STATE_SHOW_RESULT
};

TerminalState currentState = STATE_IDLE;
String activeUsername = "";
String pendingAmount = "0.00";
String pendingOrderNo = "0";
bool isLoginSession = false;
String scannedUid = "";
String enteredPin = "";
String lastReceiptAmount = "";
bool betalingGeslaagd = false;

// Resultaat overlay data voor TFT
String resultTitle = "";
String resultSubtitle = "";
uint16_t resultColor565 = COL_EMERALD;

unsigned long stateTimer = 0;
unsigned long resultDurationMs = 2400;
unsigned long lastPollMs = 0;
unsigned long localWakeFastUntilMs = 0;
unsigned long lastActiveStateMs = 0;
unsigned long lastUiPulseMs = 0;
bool uiPulseOn = false;

// Forward declarations
void drawPosScreen();
void performOtaUpdate(const String& relUrl, const String& targetVer);
void pollServerRelay();
void pollFirestore();

bool isServerRelayMode() {
  return (activeServerUrl.length() > 8 && activeTerminalId.length() > 0 && activeDeviceToken.length() > 8);
}

String getFirestoreDocUrl() {
  if (activeTerminalId.length() == 0 || activeFirestoreDocBase.length() == 0) return String("");
  String base = activeFirestoreDocBase;
  if (!base.endsWith("/")) base += "/";
  return base + activeTerminalId + (activeFirestoreApiKey.length() > 0 ? ("?key=" + activeFirestoreApiKey) : String(""));
}

uint16_t resolveThemeColor565(const String& name) {
  if (name == "emerald") return 0x15F0;
  if (name == "amber") return 0xFCF0;
  if (name == "rose") return 0xF20B;
  if (name == "violet") return 0x8AFD;
  if (name == "blue") return 0x3C1E;
  return 0x05BA; // cyan
}

String sanitizeTerminalId(const String& raw) {
  String out = "";
  for (unsigned int i = 0; i < raw.length() && out.length() < 30; i++) {
    char c = raw.charAt(i);
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') out += c;
    else if (c == ' ') out += '_';
  }
  return out;
}

String escapeHtmlAttr(const String& raw) {
  String out = raw;
  out.replace("&", "&amp;"); out.replace("'", "&#39;"); out.replace("\\"", "&quot;"); out.replace("<", "&lt;"); out.replace(">", "&gt;");
  return out;
}

String escapeJsonStr(const String& raw) {
  String out = raw;
  out.replace("\\\\", "\\\\\\\\"); out.replace("\\"", "\\\\\\""); out.replace("\\n", " "); out.replace("\\r", " ");
  return out;
}

void beep(int freq, int ms) {
  buzzerActive = false;
  tone(BUZZER_PIN, freq, ms);
  delay(ms);
  noTone(BUZZER_PIN);
}

void beepAsync(int freq, int ms) {
  tone(BUZZER_PIN, freq);
  buzzerOffAt = millis() + (unsigned long)ms;
  buzzerActive = true;
}

void updateBuzzer() {
  if (buzzerActive && (long)(millis() - buzzerOffAt) >= 0) {
    noTone(BUZZER_PIN);
    buzzerActive = false;
  }
}

void applyBacklight() {
  pinMode(TFT_BL_PIN, OUTPUT);
  digitalWrite(TFT_BL_PIN, (cfgScreenEnabled && cfgBacklightEnabled) ? HIGH : LOW);
}

void loadNvsSecrets() {
  prefs.begin("werkpay", true);
  activeTerminalId = sanitizeTerminalId(prefs.getString("termId", String(SECRET_TERMINAL_ID)));
  activeServerUrl = prefs.getString("srvUrl", String(SECRET_SERVER_URL));
  activeDeviceToken = prefs.getString("devTok", String(SECRET_DEVICE_TOKEN));
  activeFirestoreDocBase = prefs.getString("fsBase", String(SECRET_FIRESTORE_DOC_BASE));
  activeFirestoreApiKey = prefs.getString("fsKey", String(SECRET_FIRESTORE_API_KEY));
  activeServerUrl.trim();
  while (activeServerUrl.endsWith("/")) activeServerUrl.remove(activeServerUrl.length() - 1);
  activeDeviceToken.trim();
  activeFirestoreDocBase.trim();
  while (activeFirestoreDocBase.endsWith("/")) activeFirestoreDocBase.remove(activeFirestoreDocBase.length() - 1);
  activeFirestoreApiKey.trim();

  bool userSaved = prefs.getBool("userSaved", false);
  if (!userSaved) {
    if (String(SECRET_TERMINAL_ID).length() > 0) activeTerminalId = sanitizeTerminalId(String(SECRET_TERMINAL_ID));
    if (String(SECRET_SERVER_URL).length() > 0) activeServerUrl = String(SECRET_SERVER_URL);
    if (String(SECRET_DEVICE_TOKEN).length() > 0) activeDeviceToken = String(SECRET_DEVICE_TOKEN);
    if (String(SECRET_FIRESTORE_DOC_BASE).length() > 0 && activeFirestoreDocBase.length() == 0) activeFirestoreDocBase = String(SECRET_FIRESTORE_DOC_BASE);
    if (String(SECRET_FIRESTORE_API_KEY).length() > 0 && activeFirestoreApiKey.length() == 0) activeFirestoreApiKey = String(SECRET_FIRESTORE_API_KEY);
  }

  const char* compSsids[4] = { SECRET_WIFI_1_SSID, SECRET_WIFI_2_SSID, SECRET_WIFI_3_SSID, SECRET_WIFI_4_SSID };
  const char* compPass[4]  = { SECRET_WIFI_1_PASS, SECRET_WIFI_2_PASS, SECRET_WIFI_3_PASS, SECRET_WIFI_4_PASS };
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    wifiList[i].ssid = prefs.getString(("ws" + String(i)).c_str(), String(compSsids[i]));
    wifiList[i].pass = prefs.getString(("wp" + String(i)).c_str(), String(compPass[i]));
    wifiList[i].ssid.trim();
  }
  prefs.end();
}

void saveNvsSecrets() {
  activeTerminalId = sanitizeTerminalId(activeTerminalId);
  activeServerUrl.trim();
  while (activeServerUrl.endsWith("/")) activeServerUrl.remove(activeServerUrl.length() - 1);
  activeDeviceToken.trim();
  activeFirestoreDocBase.trim();
  while (activeFirestoreDocBase.endsWith("/")) activeFirestoreDocBase.remove(activeFirestoreDocBase.length() - 1);
  activeFirestoreApiKey.trim();

  prefs.begin("werkpay", false);
  prefs.putBool("userSaved", true);
  prefs.putString("termId", activeTerminalId);
  prefs.putString("srvUrl", activeServerUrl);
  prefs.putString("devTok", activeDeviceToken);
  prefs.putString("fsBase", activeFirestoreDocBase);
  prefs.putString("fsKey", activeFirestoreApiKey);
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    prefs.putString(("ws" + String(i)).c_str(), wifiList[i].ssid);
    prefs.putString(("wp" + String(i)).c_str(), wifiList[i].pass);
  }
  prefs.end();
}

void handleSerialCommands() {
  while (Serial.available() > 0) {
    char ch = (char)Serial.read();
    if (ch == '\\r') continue;
    if (ch == '\\n') {
      String cmd = serialRxBuffer;
      serialRxBuffer = "";
      cmd.trim();
      if (cmd == "PING") {
        Serial.println("PONG:WERKPAY_V2:" + activeTerminalId + ":" + String(FIRMWARE_VERSION));
      } else if (cmd == "CLEAR_WIFI") {
        prefs.begin("werkpay", false); prefs.clear(); prefs.end();
        Serial.println("SECRETS_CLEARED");
        delay(300); ESP.restart();
      } else if (cmd.startsWith("SET_CONFIG:")) {
        String jsonStr = cmd.substring(11);
        JsonDocument doc;
        if (!deserializeJson(doc, jsonStr)) {
          String tid = sanitizeTerminalId(doc["terminalId"] | "");
          if (tid.length() > 0) activeTerminalId = tid;
          if (!doc["serverUrl"].isNull()) activeServerUrl = String(doc["serverUrl"] | "");
          if (!doc["deviceToken"].isNull()) activeDeviceToken = String(doc["deviceToken"] | "");
          if (!doc["firestoreDocBase"].isNull()) activeFirestoreDocBase = String(doc["firestoreDocBase"] | "");
          if (!doc["firebaseApiKey"].isNull()) activeFirestoreApiKey = String(doc["firebaseApiKey"] | "");
          if (doc["wifiList"].is<JsonArray>()) {
            for (int i = 0; i < MAX_WIFI_SLOTS; i++) { wifiList[i].ssid = ""; wifiList[i].pass = ""; }
            int idx = 0;
            for (JsonObject item : doc["wifiList"].as<JsonArray>()) {
              if (idx >= MAX_WIFI_SLOTS) break;
              String s = item["ssid"] | "";
              String p = item["password"] | "";
              s.trim();
              if (s.length() > 0) { wifiList[idx].ssid = s; wifiList[idx].pass = p; idx++; }
            }
          }
          saveNvsSecrets();
          Serial.println("CONFIG_SAVED:" + activeTerminalId);
          resultTitle = "USB Config OK!"; resultSubtitle = activeTerminalId; resultColor565 = COL_EMERALD;
          currentState = STATE_SHOW_RESULT; drawPosScreen();
          delay(450); ESP.restart();
        } else {
          Serial.println("ERR:CONFIG_JSON");
        }
      }
    } else if (serialRxBuffer.length() < 1024) {
      serialRxBuffer += ch;
    }
  }
}

String renderTpl(const String& tpl, const String& fallback) {
  String out = tpl.length() > 0 ? tpl : fallback;
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("192.168.4.1");
  out.replace("{id}", activeTerminalId);
  out.replace("{ip}", ipStr);
  out.replace("{bedrag}", pendingAmount);
  out.replace("{order}", pendingOrderNo);
  out.replace("{naam}", activeUsername);
  out.replace("{reden}", resultSubtitle);
  return out;
}

void drawHeaderBar() {
  tft.fillRect(0, 0, 320, 36, COL_CARD);
  tft.drawFastHLine(0, 36, 320, accentColor565);

  // Badge links
  tft.fillRoundRect(8, 6, 98, 24, 6, accentColor565);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(COL_BG, accentColor565);
  tft.drawString("WERKPAY v2", 57, 18, 2);

  // Terminal ID midden
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(COL_TEXT, COL_CARD);
  tft.drawString(activeTerminalId.length() ? activeTerminalId : String("SETUP"), 114, 18, 2);

  // NFC & WiFi pills rechts
  uint16_t nfcCol = nfcReady ? COL_EMERALD : COL_ROSE;
  tft.fillCircle(236, 18, 5, nfcCol);
  tft.setTextColor(COL_MUTED, COL_CARD);
  tft.drawString("NFC", 246, 18, 1);

  uint16_t wifiCol = (WiFi.status() == WL_CONNECTED) ? COL_EMERALD : COL_AMBER;
  tft.fillCircle(280, 18, 5, wifiCol);
  tft.drawString("WIFI", 289, 18, 1);
}

void drawFooterBar(const String& hint) {
  tft.fillRect(0, 210, 320, 30, COL_BG);
  tft.drawFastHLine(0, 210, 320, COL_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(COL_MUTED, COL_BG);
  tft.drawString(hint, 160, 225, 2);
}

void drawPosScreen() {
  tft.fillScreen(COL_BG);
  drawHeaderBar();

  // Centrale kaart
  tft.fillRoundRect(10, 46, 300, 156, 12, COL_CARD);
  tft.drawRoundRect(10, 46, 300, 156, 12, accentColor565);
  tft.setTextDatum(MC_DATUM);

  if (apPortalActive && WiFi.status() != WL_CONNECTED) {
    tft.setTextColor(COL_AMBER, COL_CARD);
    tft.drawString("INSTELPORTAAL ACTIEF", 160, 82, 2);
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString("WiFi: WerkPay-Setup", 160, 118, 4);
    tft.setTextColor(accentColor565, COL_CARD);
    tft.drawString("Open http://192.168.4.1", 160, 154, 2);
    drawFooterBar("Verbind om Wi-Fi & token in te stellen");
    return;
  }

  if (currentState == STATE_IDLE) {
    String l1 = bellReplyActive ? cfgBellReplyLine1 : (tempMsgActive ? cfgTempLine1 : renderTpl(cfgCustomLine1.length() ? cfgCustomLine1 : cfgTextIdle1, "Welkom bij WerkPay"));
    String l2 = bellReplyActive ? cfgBellReplyLine2 : (tempMsgActive ? cfgTempLine2 : renderTpl(cfgCustomLine2.length() ? cfgCustomLine2 : cfgTextIdle2, "Klaar voor betaling"));
    tft.setTextColor(accentColor565, COL_CARD);
    tft.drawString(l1, 160, 96, 4);
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString(l2, 160, 134, 2);
    tft.setTextColor(COL_MUTED, COL_CARD);
    tft.drawString("v" + String(FIRMWARE_VERSION) + "  |  " + ((WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("Offline")), 160, 174, 1);
    String bLbl = (cfgKeyActionB == "balance_check") ? "Saldo" : (cfgKeyActionB == "beep" ? "Bel" : (cfgKeyActionB == "receipt" ? "Bon" : "Actie"));
    String dLbl = (cfgKeyActionD == "beep") ? "Bel" : (cfgKeyActionD == "receipt" ? "Bon" : (cfgKeyActionD == "balance_check" ? "Saldo" : "Actie"));
    drawFooterBar("[B] " + bLbl + "   [D] " + dLbl + "   [A] Reset");
  } else if (currentState == STATE_WAITING_CARD || currentState == STATE_LINKING || currentState == STATE_CHECK_CARD) {
    String top = (currentState == STATE_CHECK_CARD) ? String("SALDO & COINS CHECK")
      : (currentState == STATE_LINKING ? (isLoginSession ? String("WERKPAY LOGIN") : ("KOPPEL: " + activeUsername))
      : ("EUR " + pendingAmount));
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString(top, 160, 84, 4);
    if (pendingOrderNo != "0" && currentState == STATE_WAITING_CARD) {
      tft.setTextColor(COL_MUTED, COL_CARD);
      tft.drawString("Bestelling #" + pendingOrderNo, 160, 112, 2);
    }
    tft.drawCircle(160, 148, 18, accentColor565);
    tft.fillCircle(160, 148, 8, nfcReady ? accentColor565 : COL_ROSE);
    tft.setTextColor(accentColor565, COL_CARD);
    tft.drawString(cfgNfcEnabled ? "Houd WerkPay pas tegen lezer" : "NFC uitgeschakeld", 160, 182, 2);
    drawFooterBar("Druk op A om te annuleren");
  } else if (currentState == STATE_WAITING_PIN) {
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString("EUR " + pendingAmount + " - Voer PIN in", 160, 74, 2);
    int totalBoxes = 6;
    int boxW = 36, gap = 8, startX = 160 - ((totalBoxes * boxW + (totalBoxes - 1) * gap) / 2);
    for (int i = 0; i < totalBoxes; i++) {
      int x = startX + i * (boxW + gap);
      bool filled = (i < (int)enteredPin.length());
      tft.fillRoundRect(x, 102, boxW, 48, 8, COL_BG);
      tft.drawRoundRect(x, 102, boxW, 48, 8, filled ? accentColor565 : COL_BORDER);
      if (filled) {
        tft.setTextColor(accentColor565, COL_BG);
        tft.drawString("*", x + boxW / 2, 128, 4);
      }
    }
    drawFooterBar("# Bevestig   * Wis   A Annuleren");
  } else if (currentState == STATE_WAITING_RESULT) {
    tft.setTextColor(accentColor565, COL_CARD);
    tft.drawString("Verwerken...", 160, 114, 4);
    tft.setTextColor(COL_MUTED, COL_CARD);
    tft.drawString("Even geduld alstublieft", 160, 152, 2);
    drawFooterBar("Contact met WerkPay kassa...");
  } else if (currentState == STATE_SHOW_RESULT) {
    tft.drawRoundRect(10, 46, 300, 156, 12, resultColor565);
    tft.setTextColor(resultColor565, COL_CARD);
    tft.drawString(resultTitle, 160, 104, 4);
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString(resultSubtitle, 160, 146, 2);
    drawFooterBar("WerkPay POS Terminal");
  }
}

void drawOtaProgressScreen(const String& targetVer, int pct) {
  if (pct == lastOtaPctDrawn) return;
  lastOtaPctDrawn = pct;
  if (pct <= 0) {
    tft.fillScreen(COL_BG);
    drawHeaderBar();
    tft.fillRoundRect(10, 46, 300, 156, 12, COL_CARD);
    tft.drawRoundRect(10, 46, 300, 156, 12, accentColor565);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(accentColor565, COL_CARD);
    tft.drawString("DRAADLOZE OTA UPDATE", 160, 82, 2);
    tft.setTextColor(COL_TEXT, COL_CARD);
    tft.drawString("Nieuwe versie v" + targetVer, 160, 110, 4);
    drawFooterBar("Zet het pinapparaat NIET uit...");
  }
  tft.fillRoundRect(34, 138, 252, 22, 6, COL_BG);
  tft.drawRoundRect(34, 138, 252, 22, 6, COL_BORDER);
  int fillW = constrain((248 * pct) / 100, 4, 248);
  tft.fillRoundRect(36, 140, fillW, 18, 5, accentColor565);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(COL_TEXT, COL_CARD);
  tft.drawString("Voortgang: " + String(pct) + "%  ", 160, 178, 2);
}

// --- I2C + BIT-BANG FALLBACK PN532 DRIVER + OPTIONEEL PCF8574 KEYPAD ---
bool isI2CDevicePresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return (Wire.endTransmission() == 0);
}

String scanI2CAddresses() {
  String found = "";
  for (uint8_t a = 0x08; a <= 0x77; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      if (found.length()) found += ", ";
      found += "0x"; if (a < 16) found += "0"; found += String(a, HEX);
    }
  }
  return found.length() ? found : String("Geen");
}

bool bbSclHighWait(unsigned long maxMs) {
  pinMode(I2C_SCL_PIN, INPUT_PULLUP);
  unsigned long t0 = millis();
  while (digitalRead(I2C_SCL_PIN) == LOW) { if (millis() - t0 >= maxMs) return false; delayMicroseconds(20); }
  return true;
}
bool bbStart() {
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); pinMode(I2C_SCL_PIN, INPUT_PULLUP); delayMicroseconds(10);
  if (digitalRead(I2C_SCL_PIN) == LOW || digitalRead(I2C_SDA_PIN) == LOW) return false;
  pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); delayMicroseconds(8);
  pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(8);
  return true;
}
void bbStop() {
  pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); delayMicroseconds(8);
  bbSclHighWait(40); delayMicroseconds(8); pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(10);
}
bool bbWriteByte(uint8_t b, bool& ack) {
  for (int i = 7; i >= 0; i--) {
    if ((b >> i) & 0x01) pinMode(I2C_SDA_PIN, INPUT_PULLUP);
    else { pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); }
    delayMicroseconds(6); if (!bbSclHighWait(80)) return false;
    delayMicroseconds(8); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  }
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(6);
  if (!bbSclHighWait(80)) return false;
  delayMicroseconds(6); ack = (digitalRead(I2C_SDA_PIN) == LOW);
  pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  return true;
}
bool bbReadByte(bool sendAck, uint8_t& outByte) {
  uint8_t val = 0; pinMode(I2C_SDA_PIN, INPUT_PULLUP);
  for (int i = 7; i >= 0; i--) {
    delayMicroseconds(6); if (!bbSclHighWait(80)) return false;
    if (digitalRead(I2C_SDA_PIN) == HIGH) val |= (1 << i);
    delayMicroseconds(6); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(6);
  }
  if (sendAck) { pinMode(I2C_SDA_PIN, OUTPUT); digitalWrite(I2C_SDA_PIN, LOW); } else pinMode(I2C_SDA_PIN, INPUT_PULLUP);
  delayMicroseconds(6); if (!bbSclHighWait(80)) return false;
  delayMicroseconds(6); pinMode(I2C_SCL_PIN, OUTPUT); digitalWrite(I2C_SCL_PIN, LOW);
  pinMode(I2C_SDA_PIN, INPUT_PULLUP); delayMicroseconds(6); outByte = val;
  return true;
}
bool bbI2cWrite(uint8_t addr7, const uint8_t* data, uint8_t len) {
  Wire.end(); delayMicroseconds(40); bool ok = false;
  if (bbStart()) {
    bool ack = false;
    if (bbWriteByte((uint8_t)(addr7 << 1), ack) && ack) {
      ok = true;
      for (uint8_t i = 0; i < len; i++) { bool ba = false; if (!bbWriteByte(data[i], ba) || !ba) { ok = false; break; } }
    }
    bbStop();
  }
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN); Wire.setClock(100000);
  return ok;
}
byte bbI2cRead(uint8_t addr7, uint8_t* outBuf, uint8_t len) {
  Wire.end(); delayMicroseconds(40); byte got = 0;
  if (bbStart()) {
    bool ack = false;
    if (bbWriteByte((uint8_t)((addr7 << 1) | 0x01), ack) && ack) {
      for (uint8_t i = 0; i < len; i++) { uint8_t b = 0; if (!bbReadByte(i + 1 < len, b)) break; outBuf[got++] = b; }
    }
    bbStop();
  }
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN); Wire.setClock(100000);
  return got;
}

bool pn532WriteFrame(const uint8_t* frame, uint8_t frameLen) {
  if (!useSoftI2cNfc) {
    Wire.beginTransmission((uint8_t)PN532_I2C_ADDR);
    Wire.write(frame, frameLen);
    lastNfcWriteErr = Wire.endTransmission();
    if (lastNfcWriteErr == 0) return true;
    bool bbOk = bbI2cWrite(PN532_I2C_ADDR, frame, frameLen);
    if (bbOk) { useSoftI2cNfc = true; return true; }
    return false;
  }
  return bbI2cWrite(PN532_I2C_ADDR, frame, frameLen);
}

byte pn532ReadRawBytes(uint8_t* outBuf, uint8_t count) {
  if (useSoftI2cNfc) return bbI2cRead(PN532_I2C_ADDR, outBuf, count);
  byte got = Wire.requestFrom((uint8_t)PN532_I2C_ADDR, count);
  byte idx = 0;
  while (Wire.available() && idx < count) outBuf[idx++] = Wire.read();
  while (Wire.available()) Wire.read();
  return idx;
}

bool pn532SendCommand(const uint8_t* cmd, uint8_t cmdLen, uint8_t* resp, uint8_t maxResp, uint8_t& respLen, unsigned long timeoutMs) {
  if (cmdLen == 0 || cmdLen > 32) return false;
  uint8_t frame[40]; uint8_t len = cmdLen + 1; uint8_t sum = 0xD4;
  for (uint8_t i = 0; i < cmdLen; i++) sum += cmd[i];
  frame[0]=0x00; frame[1]=0x00; frame[2]=0xFF; frame[3]=len; frame[4]=(uint8_t)(0x100-len);
  frame[5]=0xD4; memcpy(&frame[6], cmd, cmdLen); frame[6+cmdLen]=(uint8_t)(0x100-sum); frame[7+cmdLen]=0x00;
  if (!pn532WriteFrame(frame, (uint8_t)(8 + cmdLen))) { nfcDiagNote = "Write err=" + String(lastNfcWriteErr); return false; }

  unsigned long start = millis(); bool acked = false;
  while (millis() - start < 180) {
    uint8_t b[8] = {0}; byte idx = pn532ReadRawBytes(b, 7);
    if (idx >= 6 && (b[0] & 0x01) == 0x01) {
      for (byte o = 1; o + 4 < idx; o++) if (b[o]==0x00 && b[o+1]==0x00 && b[o+2]==0xFF && b[o+3]==0x00 && b[o+4]==0xFF) { acked = true; break; }
      if (acked) break;
    }
    delay(4);
  }
  if (!acked) { nfcDiagNote = "Geen ACK"; return false; }

  start = millis(); respLen = 0;
  while (millis() - start < timeoutMs) {
    uint8_t b[32] = {0}; byte idx = pn532ReadRawBytes(b, min((int)(maxResp + 10), 32));
    if (idx >= 9 && (b[0] & 0x01) == 0x01) {
      for (byte o = 1; o + 6 < idx; o++) {
        if (b[o]==0x00 && b[o+1]==0x00 && b[o+2]==0xFF && ((uint8_t)(b[o+3]+b[o+4])==0x00) && b[o+5]==0xD5) {
          uint8_t pb = b[o+3] - 1;
          if (pb <= maxResp && (o + 5 + b[o+3]) <= idx) { memcpy(resp, &b[o+6], pb); respLen = pb; return true; }
        }
      }
    }
    delay(5);
  }
  nfcDiagNote = "Timeout";
  return false;
}

bool pn532InitRaw() {
  nfcFirmwareText = ""; useSoftI2cNfc = false;
  uint8_t resp[24] = {0}; uint8_t respLen = 0;
  for (int attempt = 0; attempt < 2; attempt++) {
    const uint8_t cmdFw[1] = {0x02};
    if (pn532SendCommand(cmdFw, 1, resp, sizeof(resp), respLen, 220) && respLen >= 5 && resp[0] == 0x03) {
      nfcFirmwareText = "v" + String(resp[2]) + "." + String(resp[3]);
      const uint8_t cmdSam[4] = {0x14, 0x01, 0x14, 0x01};
      if (pn532SendCommand(cmdSam, 4, resp, sizeof(resp), respLen, 220) && respLen >= 1 && resp[0] == 0x15) {
        const uint8_t cmdRet[5] = {0x32, 0x05, 0xFF, 0x01, 0x01};
        pn532SendCommand(cmdRet, 5, resp, sizeof(resp), respLen, 160);
        nfcReady = true; nfcConsecutiveErrors = 0; nfcDiagNote = "OK (" + nfcFirmwareText + ")";
        return true;
      }
    }
    delay(25);
  }
  nfcReady = false;
  return false;
}

void recoverI2CAndNfc() {
  unsigned long now = millis();
  if (now - lastNfcRecoverMs < 2500) return;
  lastNfcRecoverMs = now; nfcPhase = NFC_IDLE;
  Wire.end(); pinMode(I2C_SDA_PIN, INPUT_PULLUP); pinMode(I2C_SCL_PIN, OUTPUT);
  for (int i = 0; i < 9; i++) { digitalWrite(I2C_SCL_PIN, LOW); delayMicroseconds(10); digitalWrite(I2C_SCL_PIN, HIGH); delayMicroseconds(10); }
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN); Wire.setClock(100000); delay(25);
  pcf8574Found = isI2CDevicePresent(PCF8574_ADDR);
  pn532InitRaw();
}

bool pollNfcCardNonBlocking(String& outUid) {
  unsigned long now = millis();
  if (!nfcReady) { if (now - lastNfcRecoverMs >= 3000) recoverI2CAndNfc(); return false; }
  if (nfcPhase == NFC_IDLE) {
    if (now - lastNfcScanMs < 140) return false;
    lastNfcScanMs = now;
    const uint8_t cmdInList[11] = {0x00,0x00,0xFF,0x04,0xFC,0xD4,0x4A,0x01,0x00,0xE1,0x00};
    if (pn532WriteFrame(cmdInList, sizeof(cmdInList))) { nfcPhase = NFC_WAIT_ACK; nfcPhaseAtMs = now; lastNfcReadyCheckMs = now; nfcConsecutiveErrors = 0; }
    else if (++nfcConsecutiveErrors >= 3) recoverI2CAndNfc();
    return false;
  }
  if (nfcPhase == NFC_WAIT_ACK) {
    if (now - lastNfcReadyCheckMs >= 5) {
      lastNfcReadyCheckMs = now; uint8_t b[8] = {0}; byte idx = pn532ReadRawBytes(b, 7);
      if (idx >= 6 && (b[0] & 0x01) == 0x01) {
        for (byte o=1; o+4<idx; o++) if (b[o]==0x00 && b[o+1]==0x00 && b[o+2]==0xFF && b[o+3]==0x00 && b[o+4]==0xFF) { nfcPhase = NFC_WAIT_TAG; nfcPhaseAtMs = now; lastNfcReadyCheckMs = now; return false; }
        nfcPhase = NFC_IDLE; return false;
      }
    }
    if (now - nfcPhaseAtMs >= 70) { nfcPhase = NFC_IDLE; if (++nfcConsecutiveErrors >= 3) recoverI2CAndNfc(); }
    return false;
  }
  if (now - lastNfcReadyCheckMs >= 16) {
    lastNfcReadyCheckMs = now; uint8_t b[28] = {0}; byte idx = pn532ReadRawBytes(b, 28);
    if (idx >= 10 && (b[0] & 0x01) == 0x01) {
      nfcPhase = NFC_IDLE;
      for (byte o=1; o+8<idx; o++) {
        if (b[o]==0x00 && b[o+1]==0x00 && b[o+2]==0xFF && b[o+5]==0xD5 && b[o+6]==0x4B && b[o+7]>=1 && (o+13)<idx) {
          uint8_t ul = b[o+12];
          if (ul>0 && ul<=10 && (o+13+ul)<=idx) {
            outUid = ""; for (uint8_t i=0; i<ul; i++) { if (b[o+13+i]<0x10) outUid+="0"; outUid += String(b[o+13+i], HEX); }
            outUid.toUpperCase(); lastUidSeen = outUid; return true;
          }
        }
      }
    }
  }
  if (now - nfcPhaseAtMs >= 450) nfcPhase = NFC_IDLE;
  return false;
}

// --- KEYPAD LEZER (PCF8574 I2C 0x20 / GPIO MATRIX / OPTIONELE TFT TOUCH) ---
char readRawKeypadOnce() {
#if V2_KEYPAD_MODE == V2_KEYPAD_MODE_PCF8574
  if (pcf8574Found) {
    for (int c = 0; c < COLS; c++) {
      uint8_t outByte = (uint8_t)(0xFF & ~(1 << (4 + c))); // P4..P7 = kolommen laag, P0..P3 = rijen hoog (pullup)
      Wire.beginTransmission(PCF8574_ADDR);
      Wire.write(outByte);
      if (Wire.endTransmission() != 0) return 0;
      delayMicroseconds(60);
      if (Wire.requestFrom((uint8_t)PCF8574_ADDR, (uint8_t)1) == 1) {
        uint8_t inByte = Wire.read();
        for (int r = 0; r < ROWS; r++) {
          if ((inByte & (1 << r)) == 0) {
            Wire.beginTransmission(PCF8574_ADDR); Wire.write((uint8_t)0xFF); Wire.endTransmission();
            return hexaKeys[r][c];
          }
        }
      }
    }
    Wire.beginTransmission(PCF8574_ADDR); Wire.write((uint8_t)0xFF); Wire.endTransmission();
  }
#elif V2_KEYPAD_MODE == V2_KEYPAD_MODE_GPIO
  for (int c = 0; c < COLS; c++) {
    pinMode(colPins[c], OUTPUT); digitalWrite(colPins[c], LOW); delayMicroseconds(60);
    for (int r = 0; r < ROWS; r++) { if (digitalRead(rowPins[r]) == LOW) { pinMode(colPins[c], INPUT); return hexaKeys[r][c]; } }
    pinMode(colPins[c], INPUT);
  }
#endif
  return 0;
}

char scanKeypad() {
  if (!cfgKeypadEnabled) return 0;
  char raw = readRawKeypadOnce();
  unsigned long now = millis();
  if (raw != 0) {
    lastKeyActivityMs = now;
    if (keyArmed) { keyArmed = false; lastRawKey = raw; lastKeySeen = raw; return raw; }
    return 0;
  }
  if (!keyArmed) {
    if (lastRawKey != 0) { lastRawKey = 0; keyZeroSinceMs = now; }
    else if (now - keyZeroSinceMs >= 30) keyArmed = true;
  }
  return 0;
}

bool httpRequestEx(const String& method, const String& url, const String& body, bool attachRelayHeaders, int& outCode, String& outPayload, unsigned long timeoutMs) {
  if (WiFi.status() != WL_CONNECTED) { outCode = -99; return false; }
  secureClient.stop(); yield();
  HTTPClient http;
  secureClient.setInsecure();
  secureClient.setTimeout(timeoutMs);
  http.setReuse(false); http.setTimeout(timeoutMs);
  bool begun = url.startsWith("https://") ? http.begin(secureClient, url) : http.begin(url);
  if (!begun) { outCode = -100; return false; }
  if (attachRelayHeaders) {
    http.addHeader("X-Terminal-Id", activeTerminalId);
    http.addHeader("X-Terminal-Token", activeDeviceToken);
  }
  if (method == "POST" || method == "PATCH") http.addHeader("Content-Type", "application/json");
  http.addHeader("Connection", "close");
  outCode = (method == "GET") ? http.GET() : http.sendRequest(method.c_str(), body);
  if (outCode > 0) outPayload = http.getString();
  http.end(); secureClient.stop();
  return (outCode > 0);
}

bool patchFirestoreFallback(const String& statusStr, const String& uid, const String& pin, const String& reason) {
  String url = getFirestoreDocUrl();
  if (url.length() == 0) return false;
  String mask = "&updateMask.fieldPaths=status&updateMask.fieldPaths=scannedUid&updateMask.fieldPaths=enteredPin&updateMask.fieldPaths=reason&updateMask.fieldPaths=updatedAt";
  url += (url.indexOf('?') >= 0 ? mask : ("?" + mask.substring(1)));
  JsonDocument doc;
  JsonObject f = doc["fields"].to<JsonObject>();
  f["status"]["stringValue"] = statusStr.length() ? statusStr : String("IDLE");
  f["scannedUid"]["stringValue"] = uid;
  f["enteredPin"]["stringValue"] = pin;
  f["reason"]["stringValue"] = reason;
  f["updatedAt"]["stringValue"] = String("cyd-") + String(millis());
  String body; serializeJson(doc, body);
  int code = 0; String resp;
  return httpRequestEx("PATCH", url, body, false, code, resp, 2400) && code >= 200 && code < 300;
}

bool patchFirestoreBell() {
  String url = getFirestoreDocUrl();
  if (url.length() == 0 || WiFi.status() != WL_CONNECTED) return false;
  String mask = "&updateMask.fieldPaths=bellActive&updateMask.fieldPaths=bellId&updateMask.fieldPaths=bellAt&updateMask.fieldPaths=updatedAt";
  url += (url.indexOf('?') >= 0 ? mask : ("?" + mask.substring(1)));
  JsonDocument doc;
  JsonObject f = doc["fields"].to<JsonObject>();
  String bId = String("bell_") + String(millis());
  String nowIso = String("cyd-") + String(millis());
  f["bellActive"]["booleanValue"] = true;
  f["bellId"]["stringValue"] = bId;
  f["bellAt"]["stringValue"] = nowIso;
  f["updatedAt"]["stringValue"] = nowIso;
  String body; serializeJson(doc, body);
  int code = 0; String resp;
  return httpRequestEx("PATCH", url, body, false, code, resp, 2400) && code >= 200 && code < 300;
}

bool sendTerminalEvent(const String& evType, const String& statusStr, const String& uid, const String& pin, const String& reason, bool bellActive, const String& otaStatus) {
  if (!isServerRelayMode()) {
    if (evType == "BELL" || bellActive) return patchFirestoreBell();
    return patchFirestoreFallback(statusStr.length() ? statusStr : evType, uid, pin, reason);
  }
  JsonDocument doc;
  if (evType.length()) doc["type"] = evType;
  if (statusStr.length()) doc["status"] = statusStr;
  if (uid.length()) doc["scannedUid"] = uid;
  if (pin.length()) doc["enteredPin"] = pin;
  if (reason.length()) doc["reason"] = reason;
  doc["bellActive"] = bellActive;
  if (otaStatus.length()) doc["otaStatus"] = otaStatus;
  String body; serializeJson(doc, body);
  int code = 0; String resp;
  return httpRequestEx("POST", activeServerUrl + "/api/terminal/event", body, true, code, resp, 2400) && code >= 200 && code < 300;
}

void performOtaUpdate(const String& relUrl, const String& targetVer) {
  if (WiFi.status() != WL_CONNECTED || activeServerUrl.length() < 8 || activeDeviceToken.length() < 8) return;
  String fullUrl = relUrl.startsWith("http") ? relUrl : (activeServerUrl + relUrl);
  lastOtaPctDrawn = -1;
  drawOtaProgressScreen(targetVer, 0);
  sendTerminalEvent("OTA", "", "", "", "", false, "DOWNLOADING_" + targetVer);

  WiFiClientSecure otaClient;
  otaClient.setInsecure();
  httpUpdate.rebootOnUpdate(false);
  httpUpdate.setAuthorization(activeTerminalId.c_str(), activeDeviceToken.c_str());
  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  httpUpdate.onProgress([targetVer](int cur, int total) {
    if (total > 0) drawOtaProgressScreen(targetVer, (cur * 100) / total);
  });

  t_httpUpdate_return ret = httpUpdate.update(otaClient, fullUrl);
  if (ret == HTTP_UPDATE_OK) {
    drawOtaProgressScreen(targetVer, 100);
    sendTerminalEvent("OTA", "", "", "", "", false, "OK_" + targetVer);
    delay(600);
    ESP.restart();
  } else {
    dismissedOtaVersion = targetVer;
    String err = httpUpdate.getLastErrorString();
    sendTerminalEvent("OTA", "", "", "", "", false, "ERR:" + err.substring(0, 48));
    resultTitle = "OTA Mislukt"; resultSubtitle = err.substring(0, 30); resultColor565 = COL_ROSE;
    currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2400; drawPosScreen();
  }
}

void handleIncomingTerminalState(const String& status, const String& username, double amt, const String& ordNo, const String& reason) {
  if (status == "CHECK_RESULT" && (currentState == STATE_IDLE || currentState == STATE_CHECK_CARD || currentState == STATE_WAITING_RESULT)) {
    beep(2400, 80); beep(3000, 140);
    resultTitle = username.length() ? username : String("WerkPay");
    resultSubtitle = "Saldo: EUR " + String(amt, 2) + " | " + ordNo + " Coins";
    resultColor565 = COL_EMERALD;
    sendTerminalEvent("IDLE", "IDLE", "", "", "Klaar", false, "");
    currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 4500; drawPosScreen(); return;
  }

  if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT || currentState == STATE_CHECK_CARD) {
    if (status == "LINK") {
      activeUsername = username; isLoginSession = (username.indexOf("login") >= 0 || username.indexOf("inlog") >= 0);
      currentState = STATE_LINKING; nfcPhase = NFC_IDLE; stateTimer = millis(); beep(2400, 90); drawPosScreen(); return;
    } else if (status == "PAY") {
      pendingAmount = String(amt, 2); pendingOrderNo = ordNo; activeUsername = username; isLoginSession = (amt <= 0.001);
      currentState = STATE_WAITING_CARD; nfcPhase = NFC_IDLE; stateTimer = millis(); beep(2400, 90); drawPosScreen(); return;
    }
  } else if (currentState == STATE_WAITING_RESULT) {
    if (status == "APPROVED" || status == "LINKED") {
      beep(2000, 90); beep(2600, 100); beep(3100, 180);
      lastReceiptAmount = pendingAmount; betalingGeslaagd = true;
      resultTitle = (status == "LINKED") ? "PAS GEKOPPELD!" : "BETAALD! BEDANKT";
      resultSubtitle = (status == "LINKED") ? activeUsername : ("EUR " + pendingAmount + " geaccepteerd");
      resultColor565 = COL_EMERALD;
      sendTerminalEvent("IDLE", "IDLE", "", "", "Klaar", false, "");
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2600; drawPosScreen(); return;
    } else if (status == "DECLINED") {
      betalingGeslaagd = false; beep(600, 220); beep(460, 300);
      resultTitle = "GEWEIGERD"; resultSubtitle = reason.length() ? reason : String("Transactie afgewezen"); resultColor565 = COL_ROSE;
      sendTerminalEvent("IDLE", "IDLE", "", "", "Klaar", false, "");
      currentState = STATE_SHOW_RESULT; stateTimer = millis(); resultDurationMs = 2600; drawPosScreen(); return;
    } else if (status == "IDLE") {
      currentState = STATE_IDLE; drawPosScreen(); return;
    }
  }
}

void pollServerRelay() {
  if (!isServerRelayMode()) return;
  String ipStr = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("offline");
  String url = activeServerUrl + "/api/terminal/poll?hw=" + String(HW_TYPE) + "&fw=" + String(FIRMWARE_VERSION) + "&ip=" + ipStr + "&nfc=" + String(nfcReady ? "1" : "0");
  int code = 0; String payload;
  if (!httpRequestEx("GET", url, "", true, code, payload, 1800)) { lastCloudHttpCode = code; lastCloudNote = "Netwerkfout"; return; }
  lastCloudHttpCode = code;
  if (code != 200) { lastCloudNote = "HTTP " + String(code); return; }
  lastCloudNote = "Online (v2 CYD)";

  JsonDocument doc;
  if (deserializeJson(doc, payload)) return;

  bool needRedraw = false;
  if (doc["config"].is<JsonObject>()) {
    JsonObject c = doc["config"];
    String nextTheme = c["themeColor"] | "cyan";
    if (nextTheme != cfgThemeColor) { cfgThemeColor = nextTheme; accentColor565 = resolveThemeColor565(cfgThemeColor); needRedraw = true; }
    String nc1 = c["customLine1"] | ""; String nc2 = c["customLine2"] | "";
    if (nc1 != cfgCustomLine1 || nc2 != cfgCustomLine2) { cfgCustomLine1 = nc1; cfgCustomLine2 = nc2; if (currentState == STATE_IDLE) needRedraw = true; }
    cfgNfcEnabled = c["nfcEnabled"] | true;
    cfgKeypadEnabled = c["keypadEnabled"] | true;
    bool ns = c["screenEnabled"] | true; bool nb = c["backlightEnabled"] | true;
    if (ns != cfgScreenEnabled || nb != cfgBacklightEnabled) { cfgScreenEnabled = ns; cfgBacklightEnabled = nb; applyBacklight(); }
    cfgKeyActionA = c["keyActionA"] | "cancel"; cfgKeyActionB = c["keyActionB"] | "balance_check";
    cfgKeyActionC = c["keyActionC"] | "clear";  cfgKeyActionD = c["keyActionD"] | "beep";
    cfgKeyActionStar = c["keyActionStar"] | "clear"; cfgKeyActionHash = c["keyActionHash"] | "none";
    JsonObject ska = c["statusKeyActions"];
    cfgScanKeyA = ska["scan"]["A"] | "cancel"; cfgScanKeyB = ska["scan"]["B"] | "none";
    cfgScanKeyC = ska["scan"]["C"] | "none";   cfgScanKeyD = ska["scan"]["D"] | "none";
    cfgPinKeyA = ska["pin"]["A"] | "cancel";   cfgPinKeyB = ska["pin"]["B"] | "none";
    cfgPinKeyC = ska["pin"]["C"] | "clear";    cfgPinKeyD = ska["pin"]["D"] | "confirm";
    if (currentState == STATE_IDLE) needRedraw = true;
    JsonObject st = c["statusTexts"];
    String i1 = st["idle"]["line1"] | ""; String i2 = st["idle"]["line2"] | "";
    if (i1 != cfgTextIdle1 || i2 != cfgTextIdle2) { cfgTextIdle1 = i1; cfgTextIdle2 = i2; if (currentState == STATE_IDLE) needRedraw = true; }
    cfgTextApproved1 = st["approved"]["line1"] | ""; cfgTextApproved2 = st["approved"]["line2"] | "";
    cfgTextDeclined1 = st["declined"]["line1"] | ""; cfgTextDeclined2 = st["declined"]["line2"] | "";

    String nextTempId = c["tempMsgId"] | "";
    if (nextTempId.length() > 0 && nextTempId != cfgTempMsgId && nextTempId != dismissedTempMsgId) {
      cfgTempMsgId = nextTempId; cfgTempLine1 = c["tempLine1"] | ""; cfgTempLine2 = c["tempLine2"] | "";
      cfgTempDurationSec = c["tempDurationSec"] | 0; tempMsgActive = true; tempMsgStartedMs = millis(); needRedraw = true; beepAsync(2200, 50);
    } else if (nextTempId.length() == 0 && tempMsgActive) { tempMsgActive = false; cfgTempMsgId = ""; needRedraw = true; }

    String nextBellId = c["bellReplyId"] | "";
    if (nextBellId.length() > 0 && nextBellId != cfgBellReplyId && nextBellId != dismissedBellReplyId) {
      cfgBellReplyId = nextBellId; cfgBellReplyLine1 = c["bellReplyLine1"] | ""; cfgBellReplyLine2 = c["bellReplyLine2"] | "";
      cfgBellReplyDurationSec = c["bellReplyDurationSec"] | 8; bellReplyActive = true; bellReplyStartedMs = millis(); needRedraw = true;
      beep(2400, 70); delay(40); beep(3000, 100);
    }
  }

  if (doc["ota"].is<JsonObject>()) {
    availableOtaVersion = doc["ota"]["version"] | "";
    availableOtaUrl = doc["ota"]["url"] | "";
    if (currentState == STATE_IDLE && availableOtaVersion.length() > 0 && availableOtaVersion != String(FIRMWARE_VERSION) && availableOtaVersion != dismissedOtaVersion && availableOtaUrl.length() > 0) {
      performOtaUpdate(availableOtaUrl, availableOtaVersion);
      return;
    }
  }

  JsonObject st = doc["state"];
  String status = st["status"] | "IDLE";
  String username = st["username"] | "";
  double amt = st["amount"] | 0.0;
  String ordNo = String((long)(st["orderNo"] | 0));
  String reason = st["reason"] | "";

  TerminalState prevState = currentState;
  handleIncomingTerminalState(status, username, amt, ordNo, reason);
  if (needRedraw && currentState == prevState) drawPosScreen();
}

void pollFirestore() {
  String url = getFirestoreDocUrl();
  if (url.length() == 0) return;
  int code = 0; String payload;
  if (!httpRequestEx("GET", url, "", false, code, payload, 1800)) { lastCloudHttpCode = code; lastCloudNote = "Netwerkfout"; return; }
  lastCloudHttpCode = code;
  if (code != 200) { lastCloudNote = "HTTP " + String(code); return; }
  lastCloudNote = "Online (Firestore)";

  JsonDocument doc;
  if (deserializeJson(doc, payload)) return;
  JsonObject fields = doc["fields"];
  String nextTheme = fields["themeColor"]["stringValue"] | "cyan";
  bool needRedraw = false;
  if (nextTheme != cfgThemeColor) { cfgThemeColor = nextTheme; accentColor565 = resolveThemeColor565(cfgThemeColor); needRedraw = true; }
  String nc1 = fields["customLine1"]["stringValue"] | "";
  String nc2 = fields["customLine2"]["stringValue"] | "";
  if (nc1 != cfgCustomLine1 || nc2 != cfgCustomLine2) { cfgCustomLine1 = nc1; cfgCustomLine2 = nc2; if (currentState == STATE_IDLE) needRedraw = true; }

  cfgNfcEnabled = fields["nfcEnabled"]["booleanValue"].is<bool>() ? fields["nfcEnabled"]["booleanValue"].as<bool>() : true;
  cfgKeypadEnabled = fields["keypadEnabled"]["booleanValue"].is<bool>() ? fields["keypadEnabled"]["booleanValue"].as<bool>() : true;
  bool ns = fields["screenEnabled"]["booleanValue"].is<bool>() ? fields["screenEnabled"]["booleanValue"].as<bool>() : true;
  bool nb = fields["backlightEnabled"]["booleanValue"].is<bool>() ? fields["backlightEnabled"]["booleanValue"].as<bool>() : true;
  if (ns != cfgScreenEnabled || nb != cfgBacklightEnabled) { cfgScreenEnabled = ns; cfgBacklightEnabled = nb; applyBacklight(); }

  String nextA = fields["keyActionA"]["stringValue"] | "cancel";
  String nextB = fields["keyActionB"]["stringValue"] | "balance_check";
  String nextC = fields["keyActionC"]["stringValue"] | "clear";
  String nextD = fields["keyActionD"]["stringValue"] | "beep";
  String nextStar = fields["keyActionStar"]["stringValue"] | "clear";
  String nextHash = fields["keyActionHash"]["stringValue"] | "none";
  if (nextA != cfgKeyActionA || nextB != cfgKeyActionB || nextC != cfgKeyActionC || nextD != cfgKeyActionD || nextStar != cfgKeyActionStar || nextHash != cfgKeyActionHash) {
    cfgKeyActionA = nextA; cfgKeyActionB = nextB; cfgKeyActionC = nextC; cfgKeyActionD = nextD; cfgKeyActionStar = nextStar; cfgKeyActionHash = nextHash;
    if (currentState == STATE_IDLE) needRedraw = true;
  }

  JsonObject skaFields = fields["statusKeyActions"]["mapValue"]["fields"];
  JsonObject scanKeys = skaFields["scan"]["mapValue"]["fields"];
  JsonObject pinKeys = skaFields["pin"]["mapValue"]["fields"];
  cfgScanKeyA = scanKeys["A"]["stringValue"] | "cancel"; cfgScanKeyB = scanKeys["B"]["stringValue"] | "none";
  cfgScanKeyC = scanKeys["C"]["stringValue"] | "none";   cfgScanKeyD = scanKeys["D"]["stringValue"] | "none";
  cfgPinKeyA = pinKeys["A"]["stringValue"] | "cancel";   cfgPinKeyB = pinKeys["B"]["stringValue"] | "none";
  cfgPinKeyC = pinKeys["C"]["stringValue"] | "clear";    cfgPinKeyD = pinKeys["D"]["stringValue"] | "confirm";

  JsonObject stFields = fields["statusTexts"]["mapValue"]["fields"];
  String i1 = stFields["idle"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  String i2 = stFields["idle"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  if (i1 != cfgTextIdle1 || i2 != cfgTextIdle2) { cfgTextIdle1 = i1; cfgTextIdle2 = i2; if (currentState == STATE_IDLE) needRedraw = true; }
  cfgTextApproved1 = stFields["approved"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextApproved2 = stFields["approved"]["mapValue"]["fields"]["line2"]["stringValue"] | "";
  cfgTextDeclined1 = stFields["declined"]["mapValue"]["fields"]["line1"]["stringValue"] | "";
  cfgTextDeclined2 = stFields["declined"]["mapValue"]["fields"]["line2"]["stringValue"] | "";

  String nextTempId = fields["tempMsgId"]["stringValue"] | "";
  unsigned long nextTempDur = 0;
  if (fields["tempDurationSec"]["integerValue"].is<const char*>()) nextTempDur = (unsigned long)max(0L, atol(fields["tempDurationSec"]["integerValue"].as<const char*>()));
  if (nextTempId.length() > 0 && nextTempId != cfgTempMsgId && nextTempId != dismissedTempMsgId) {
    cfgTempMsgId = nextTempId;
    cfgTempLine1 = fields["tempLine1"]["stringValue"] | "";
    cfgTempLine2 = fields["tempLine2"]["stringValue"] | "";
    cfgTempDurationSec = nextTempDur; tempMsgActive = true; tempMsgStartedMs = millis(); needRedraw = true; beepAsync(2200, 50);
  } else if (nextTempId.length() == 0 && tempMsgActive) { tempMsgActive = false; cfgTempMsgId = ""; needRedraw = true; }

  String nextBellId = fields["bellReplyId"]["stringValue"] | "";
  unsigned long nextBellDur = 8;
  if (fields["bellReplyDurationSec"]["integerValue"].is<const char*>()) nextBellDur = (unsigned long)max(0L, atol(fields["bellReplyDurationSec"]["integerValue"].as<const char*>()));
  if (nextBellId.length() > 0 && nextBellId != cfgBellReplyId && nextBellId != dismissedBellReplyId) {
    cfgBellReplyId = nextBellId;
    cfgBellReplyLine1 = fields["bellReplyLine1"]["stringValue"] | "";
    cfgBellReplyLine2 = fields["bellReplyLine2"]["stringValue"] | "";
    cfgBellReplyDurationSec = nextBellDur; bellReplyActive = true; bellReplyStartedMs = millis(); needRedraw = true;
    beep(2400, 70); delay(40); beep(3000, 100);
  } else if (nextBellId.length() == 0 && bellReplyActive) { bellReplyActive = false; cfgBellReplyId = ""; needRedraw = true; }

  String status = fields["status"]["stringValue"] | "IDLE";
  String username = fields["username"]["stringValue"] | "";
  double amt = fields["amount"]["doubleValue"].is<double>() ? fields["amount"]["doubleValue"].as<double>() : atof(fields["amount"]["integerValue"] | "0");
  String ordNo = fields["orderNo"]["integerValue"] | (fields["orderNo"]["stringValue"] | "0");
  String reason = fields["reason"]["stringValue"] | "";
  TerminalState prevState = currentState;
  handleIncomingTerminalState(status, username, amt, ordNo, reason);
  if (needRedraw && currentState == prevState) drawPosScreen();
}

// --- CAPTIVE PORTAL WEB DASHBOARD ---
void handleWebRoot() {
  int n = WiFi.scanNetworks();
  String opts = "";
  for (int i = 0; i < n; i++) {
    String net = WiFi.SSID(i);
    if (net.length()) opts += "<option value='" + escapeHtmlAttr(net) + "'>" + escapeHtmlAttr(net) + " (" + String(WiFi.RSSI(i)) + " dBm)</option>";
  }
  String html =
    "<!DOCTYPE html><html lang='nl'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>WerkPay v2 (CYD)</title><style>*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:#090d16;color:#f8fafc;margin:0;padding:16px}"
    ".w{max-width:500px;margin:auto}.c{background:#0f172a;border:1px solid #1e293b;border-radius:14px;padding:16px;margin-bottom:14px}"
    "input,select,button{width:100%;padding:9px;margin:4px 0 9px;border-radius:9px;border:1px solid #334155;background:#020617;color:#fff;font-size:13px}"
    "button{background:#06b6d4;color:#090d16;font-weight:700;border:none;cursor:pointer}.sec{background:#1e293b;color:#e2e8f0;border:1px solid #334155}"
    "label{font-size:11px;color:#cbd5e1;font-weight:600;display:block}</style></head><body><div class='w'>"
    "<div class='c'><h3>WerkPay v2 (ESP32-2432S024 CYD) &middot; v" + String(FIRMWARE_VERSION) + "</h3>"
    "<p style='font-size:12px;color:#94a3b8'>NFC: " + (nfcReady ? String("OK ") + nfcFirmwareText : nfcDiagNote) + " &middot; I2C: " + scanI2CAddresses() + " &middot; PCF8574 Keypad: " + String(pcf8574Found ? "OK (0x20)" : "Niet gevonden") + "</p>"
    "<button class='sec' onclick=\\"fetch('/api/action?cmd=ota_check',{method:'POST'}).then(r=>r.text()).then(alert)\\">Check Draadloze OTA Update</button></div>"
    "<div class='c'><form method='POST' action='/save'>"
    "<label>Gescande Wi-Fi Netwerken</label><select onchange=\\"if(this.value)document.getElementById('s0').value=this.value\\"><option value=''>-- Kies --</option>" + opts + "</select>"
    "<label>Wi-Fi / Hotspot 1</label><input id='s0' name='s0' value='" + escapeHtmlAttr(wifiList[0].ssid) + "'><input name='p0' type='password' placeholder='Wachtwoord 1'>"
    "<label>Hotspot / Wi-Fi 2</label><input name='s1' value='" + escapeHtmlAttr(wifiList[1].ssid) + "'><input name='p1' type='password' placeholder='Wachtwoord 2'>"
    "<label>Wi-Fi 3</label><input name='s2' value='" + escapeHtmlAttr(wifiList[2].ssid) + "'><input name='p2' type='password' placeholder='Wachtwoord 3'>"
    "<label>Wi-Fi 4</label><input name='s3' value='" + escapeHtmlAttr(wifiList[3].ssid) + "'><input name='p3' type='password' placeholder='Wachtwoord 4'>"
    "<label>Terminal ID</label><input name='termid' required value='" + escapeHtmlAttr(activeTerminalId) + "'>"
    "<label>WerkPay Server URL</label><input name='srvurl' value='" + escapeHtmlAttr(activeServerUrl) + "'>"
    "<label>Device Token</label><input name='devtok' type='password' placeholder='wptok_... (leeg = behouden)'>"
    "<button type='submit'>Opslaan in NVS &amp; Herstarten</button></form></div></div></body></html>";
  setupPortalServer.send(200, "text/html", html);
}

void handlePortalSave() {
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    String s = setupPortalServer.arg("s" + String(i)); s.trim();
    String p = setupPortalServer.arg("p" + String(i));
    wifiList[i].ssid = s;
    if (p.length() > 0) wifiList[i].pass = p;
  }
  String t = sanitizeTerminalId(setupPortalServer.arg("termid"));
  String srv = setupPortalServer.arg("srvurl"); srv.trim();
  String tok = setupPortalServer.arg("devtok"); tok.trim();
  if (t.length()) activeTerminalId = t;
  if (srv.length()) activeServerUrl = srv;
  if (tok.length()) activeDeviceToken = tok;
  saveNvsSecrets();
  setupPortalServer.send(200, "text/html", "<html><body style='background:#090d16;color:#10b981;font-family:sans-serif;padding:24px'><h2>Opgeslagen!</h2><p>ESP32 herstart...</p></body></html>");
  delay(800); ESP.restart();
}

void startApPortal() {
  if (!apPortalActive) {
    apPortalActive = true;
    WiFi.mode(WIFI_AP_STA);
    WiFi.softAP("WerkPay-Setup");
    dnsServer.start(53, "*", IPAddress(192, 168, 4, 1));
  }
  if (!webServerStarted) {
    setupPortalServer.on("/", HTTP_GET, handleWebRoot);
    setupPortalServer.on("/save", HTTP_POST, handlePortalSave);
    setupPortalServer.on("/api/action", HTTP_POST, []() {
      if (setupPortalServer.arg("cmd") == "ota_check") {
        pollServerRelay();
        if (availableOtaVersion.length() && availableOtaVersion != String(FIRMWARE_VERSION) && availableOtaUrl.length()) {
          setupPortalServer.send(200, "text/plain", "OTA v" + availableOtaVersion + " start...");
          performOtaUpdate(availableOtaUrl, availableOtaVersion);
          return;
        }
        setupPortalServer.send(200, "text/plain", "Up-to-date: v" + String(FIRMWARE_VERSION));
      } else setupPortalServer.send(400, "text/plain", "Onbekend");
    });
    setupPortalServer.on("/wake", HTTP_ANY, []() {
      setupPortalServer.sendHeader("Access-Control-Allow-Origin", "*");
      setupPortalServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      setupPortalServer.sendHeader("Access-Control-Allow-Headers", "Content-Type");
      setupPortalServer.sendHeader("Access-Control-Allow-Private-Network", "true");
      setupPortalServer.sendHeader("Cache-Control", "no-store");
      if (setupPortalServer.method() == HTTP_OPTIONS) {
        setupPortalServer.send(204, "text/plain", "");
        return;
      }
      unsigned long now = millis();
      localWakeFastUntilMs = now + 45000UL;
      lastActiveStateMs = now;
      lastPollMs = 0;
      String json = "{\\"ok\\":true,\\"ack\\":true,\\"terminalId\\":\\"" + escapeJsonStr(activeTerminalId) + "\\",\\"state\\":\\"" + String((int)currentState) + "\\",\\"fw\\":\\"" + String(FIRMWARE_VERSION) + "\\"}";
      setupPortalServer.send(200, "application/json", json);
    });
    setupPortalServer.onNotFound([]() {
      setupPortalServer.sendHeader("Location", "http://192.168.4.1/", true);
      setupPortalServer.send(302, "text/plain", "");
    });
    setupPortalServer.begin();
    webServerStarted = true;
  }
}

bool connectWifiMulti() {
  int n = WiFi.scanNetworks();
  int order[MAX_WIFI_SLOTS] = {-1,-1,-1,-1};
  int rssi[MAX_WIFI_SLOTS] = {-999,-999,-999,-999};
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    if (!wifiList[i].ssid.length()) continue;
    for (int k = 0; k < n; k++) {
      if (WiFi.SSID(k) == wifiList[i].ssid) { order[i] = i; rssi[i] = WiFi.RSSI(k); }
    }
  }
  for (int pass = 0; pass < MAX_WIFI_SLOTS; pass++) {
    int best = -1, bestR = -999;
    for (int i = 0; i < MAX_WIFI_SLOTS; i++) if (order[i] >= 0 && rssi[i] > bestR) { bestR = rssi[i]; best = i; }
    if (best < 0) break;
    order[best] = -1;
    WiFi.mode(WIFI_STA);
    WiFi.begin(wifiList[best].ssid.c_str(), wifiList[best].pass.c_str());
    for (int t = 0; t < 26; t++) {
      if (WiFi.status() == WL_CONNECTED) { activeSsid = wifiList[best].ssid; return true; }
      delay(300);
    }
  }
  for (int i = 0; i < MAX_WIFI_SLOTS; i++) {
    if (!wifiList[i].ssid.length()) continue;
    WiFi.mode(WIFI_STA);
    WiFi.begin(wifiList[i].ssid.c_str(), wifiList[i].pass.c_str());
    for (int t = 0; t < 20; t++) {
      if (WiFi.status() == WL_CONNECTED) { activeSsid = wifiList[i].ssid; return true; }
      delay(300);
    }
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  applyBacklight();

  tft.init();
  tft.setRotation(1); // 320x240 landscape
  tft.fillScreen(COL_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(accentColor565, COL_BG);
  tft.drawString("WERKPAY v2", 160, 100, 4);
  tft.setTextColor(COL_MUTED, COL_BG);
  tft.drawString("Opstarten...", 160, 136, 2);

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  Wire.setClock(100000);
  pcf8574Found = isI2CDevicePresent(PCF8574_ADDR);
  pn532InitRaw();
  loadNvsSecrets();

  if (connectWifiMulti()) {
    startApPortal(); // Lokale diagnose/setup ook bereikbaar via eigen IP
    apPortalActive = false;
    WiFi.softAPdisconnect(true);
    if (activeTerminalId.length() == 0) startApPortal();
  } else {
    startApPortal();
  }

  secureClient.setInsecure();
  beep(2200, 80); beep(3000, 120);
  drawPosScreen();
  if (WiFi.status() == WL_CONNECTED) sendTerminalEvent("IDLE", "IDLE", "", "", "Boot CYD v" + String(FIRMWARE_VERSION), false, "");
}

void loop() {
  unsigned long now = millis();
  updateBuzzer();
  handleSerialCommands();
  if (apPortalActive) dnsServer.processNextRequest();
  if (webServerStarted) setupPortalServer.handleClient();

  if (bellReplyActive && cfgBellReplyDurationSec > 0 && (now - bellReplyStartedMs >= cfgBellReplyDurationSec * 1000UL)) {
    bellReplyActive = false; dismissedBellReplyId = cfgBellReplyId; if (currentState == STATE_IDLE) drawPosScreen();
  }
  if (tempMsgActive && cfgTempDurationSec > 0 && (now - tempMsgStartedMs >= cfgTempDurationSec * 1000UL)) {
    tempMsgActive = false; dismissedTempMsgId = cfgTempMsgId; if (currentState == STATE_IDLE) drawPosScreen();
  }

  char key = scanKeypad();
  if (key != 0) {
    String mapped = "none";
    if (currentState == STATE_WAITING_PIN) {
      if (key == 'A') mapped = cfgPinKeyA;
      else if (key == 'B') mapped = cfgPinKeyB;
      else if (key == 'C') mapped = cfgPinKeyC;
      else if (key == 'D') mapped = cfgPinKeyD;
    } else if (currentState == STATE_WAITING_CARD || currentState == STATE_LINKING || currentState == STATE_CHECK_CARD) {
      if (key == 'A') mapped = cfgScanKeyA;
      else if (key == 'B') mapped = cfgScanKeyB;
      else if (key == 'C') mapped = cfgScanKeyC;
      else if (key == 'D') mapped = cfgScanKeyD;
    } else {
      if (key == 'A') mapped = cfgKeyActionA;
      else if (key == 'B') mapped = cfgKeyActionB;
      else if (key == 'C') mapped = cfgKeyActionC;
      else if (key == 'D') mapped = cfgKeyActionD;
      else if (key == '*') mapped = cfgKeyActionStar;
      else if (key == '#') mapped = cfgKeyActionHash;
    }

    if (mapped == "backlight") {
      cfgBacklightEnabled = !cfgBacklightEnabled; applyBacklight(); beepAsync(2100, 40); return;
    }
    if (mapped == "cancel" && currentState != STATE_IDLE && currentState != STATE_SHOW_RESULT) {
      nfcPhase = NFC_IDLE; beep(800, 120);
      sendTerminalEvent("IDLE", "IDLE", "", "", "Geannuleerd op v2", false, "");
      currentState = STATE_IDLE; drawPosScreen(); return;
    }
    if (mapped == "beep") {
      beep(2400, 80); delay(40); beep(2800, 110);
      bool sentBell = sendTerminalEvent("BELL", "", "", "", "Balie Bel", true, "");
      if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT) {
        resultTitle = "Balie Bel!";
        resultSubtitle = sentBell ? String("Hulp onderweg...") : String("Signaal actief");
        resultColor565 = accentColor565; currentState = STATE_SHOW_RESULT; stateTimer = now; resultDurationMs = 2200; drawPosScreen();
      }
      return;
    }
    if (mapped == "clear") {
      if (currentState == STATE_WAITING_PIN && enteredPin.length() > 0) {
        enteredPin.remove(enteredPin.length() - 1); beepAsync(1500, 40); drawPosScreen(); return;
      }
      if (currentState == STATE_IDLE && (bellReplyActive || tempMsgActive)) {
        bellReplyActive = false; tempMsgActive = false; dismissedBellReplyId = cfgBellReplyId; dismissedTempMsgId = cfgTempMsgId;
        beepAsync(1600, 40); drawPosScreen(); return;
      }
    }
    if (mapped == "confirm" && currentState == STATE_WAITING_PIN) {
      if (enteredPin.length() >= 4) {
        beep(2800, 110); currentState = STATE_WAITING_RESULT; stateTimer = now; drawPosScreen();
        sendTerminalEvent("SUBMITTED", "SUBMITTED", scannedUid, enteredPin, "", false, "");
      } else { beepAsync(600, 180); }
      return;
    }

    if (currentState == STATE_IDLE || currentState == STATE_SHOW_RESULT) {
      if (mapped == "balance_check") { currentState = STATE_CHECK_CARD; stateTimer = now; beep(2200, 75); drawPosScreen(); return; }
      if (mapped == "receipt") {
        resultTitle = betalingGeslaagd ? ("Bon: EUR " + lastReceiptAmount) : String("Geen recente bon");
        resultSubtitle = betalingGeslaagd ? String("Laatste transactie OK") : String("Nog niet afgerekend");
        resultColor565 = accentColor565; currentState = STATE_SHOW_RESULT; stateTimer = now; resultDurationMs = 2400; drawPosScreen(); return;
      }
      if (mapped == "wifi_info") {
        resultTitle = activeTerminalId + " v" + String(FIRMWARE_VERSION);
        resultSubtitle = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : String("Offline");
        resultColor565 = accentColor565; currentState = STATE_SHOW_RESULT; stateTimer = now; resultDurationMs = 3000; drawPosScreen(); return;
      }
      if (mapped == "custom_msg") {
        resultTitle = renderTpl(cfgCustomLine1, "WerkPay POS");
        resultSubtitle = renderTpl(cfgCustomLine2, "Klaar");
        resultColor565 = accentColor565; currentState = STATE_SHOW_RESULT; stateTimer = now; resultDurationMs = 3000; drawPosScreen(); return;
      }
      if (key == '#' && mapped == "none") { startApPortal(); drawPosScreen(); return; }
    }

    if (currentState == STATE_WAITING_PIN) {
      stateTimer = now;
      if (key == '*' && enteredPin.length() > 0) { enteredPin.remove(enteredPin.length() - 1); beepAsync(1500, 40); drawPosScreen(); }
      else if (key == '#') {
        if (enteredPin.length() >= 4) {
          beep(2800, 110); currentState = STATE_WAITING_RESULT; stateTimer = now; drawPosScreen();
          sendTerminalEvent("SUBMITTED", "SUBMITTED", scannedUid, enteredPin, "", false, "");
          return;
        } else { beepAsync(600, 180); }
      } else if (key >= '0' && key <= '9' && enteredPin.length() < 6) {
        enteredPin += key; beepAsync(2000, 35); drawPosScreen();
      }
    }
  }

  if (currentState == STATE_SHOW_RESULT && (now - stateTimer >= resultDurationMs)) { currentState = STATE_IDLE; drawPosScreen(); return; }
  if (currentState == STATE_CHECK_CARD || currentState == STATE_LINKING || currentState == STATE_WAITING_CARD) {
    String uid;
    if (cfgNfcEnabled && pollNfcCardNonBlocking(uid)) {
      scannedUid = uid; beep(2500, 95);
      if (currentState == STATE_CHECK_CARD) { currentState = STATE_WAITING_RESULT; stateTimer = now; drawPosScreen(); sendTerminalEvent("CHECK_CARD", "CHECK_CARD", scannedUid, "", "Saldo", false, ""); return; }
      if (currentState == STATE_LINKING) { currentState = STATE_WAITING_RESULT; stateTimer = now; drawPosScreen(); sendTerminalEvent("CARD_SCANNED", "CARD_SCANNED", scannedUid, "", "", false, ""); return; }
      currentState = STATE_WAITING_PIN; enteredPin = ""; stateTimer = now; drawPosScreen(); return;
    }
    if (now - stateTimer > 90000) { sendTerminalEvent("IDLE", "IDLE", "", "", "Timeout", false, ""); currentState = STATE_IDLE; drawPosScreen(); return; }
  }
  if ((currentState == STATE_WAITING_PIN || currentState == STATE_WAITING_RESULT) && (now - stateTimer > 45000)) {
    sendTerminalEvent("IDLE", "IDLE", "", "", "Timeout", false, ""); currentState = STATE_IDLE; drawPosScreen(); return;
  }

  if (currentState != STATE_IDLE) {
    lastActiveStateMs = now;
  }
  bool wakeBoost = (now < localWakeFastUntilMs);
  bool warmIdle = (lastActiveStateMs > 0 && (now - lastActiveStateMs < 120000UL));
  unsigned long interval;
  if (isServerRelayMode()) {
    interval = (currentState == STATE_IDLE && !wakeBoost) ? 2500 : 1500;
  } else if (currentState != STATE_IDLE || wakeBoost) {
    interval = 2000;
  } else if (warmIdle) {
    interval = 10000;
  } else {
    interval = 30000;
  }
  if (WiFi.status() == WL_CONNECTED && (now - lastKeyActivityMs > 300) && (lastPollMs == 0 || (now - lastPollMs >= interval))) {
    lastPollMs = now;
    if (isServerRelayMode()) pollServerRelay();
    else if (activeFirestoreDocBase.length() > 0) pollFirestore();
  }
}
`;

export interface BuiltinFirmwareRelease {
  id: string;
  hwType: 'v1_picow' | 'v2_esp32_cyd';
  version: string;
  label: string;
  fileName: string;
  changelog: string;
  code: string;
}

export const BUILTIN_FIRMWARE_VERSIONS: BuiltinFirmwareRelease[] = [
  {
    id: 'v1_picow_4.0.2',
    hwType: 'v1_picow',
    version: '4.0.2',
    label: 'Pico W v4.0.2 (nieuwste)',
    fileName: 'WerkPay_PicoW_v4.0.2.ino',
    changelog: 'Wi-Fi /wake ACK, zuinige 30s deep-idle polling, 2 min heartbeat.',
    code: PICO_W_V4_SKETCH_CODE,
  },
  {
    id: 'v2_esp32_cyd_4.0.2',
    hwType: 'v2_esp32_cyd',
    version: '4.0.2',
    label: 'ESP32 CYD v4.0.2 (nieuwste)',
    fileName: 'WerkPay_ESP32_CYD_v4.0.2.ino',
    changelog: 'Wi-Fi /wake ACK, zuinige 30s deep-idle polling, 2 min heartbeat.',
    code: ESP32_CYD_V2_SKETCH_CODE,
  },
];

