/**
 * Service voor communicatie met het DIY WerkPay Pinapparaat
 * Ondersteunt Web Serial API (Chrome / Edge / Chromium) voor directe USB verbinding met de Arduino,
 * en bevat een ingebouwde simulator voor testen in de browser.
 */

import {
  PICO_W_V4_SKETCH_CODE,
  ESP32_CYD_V2_SKETCH_CODE,
  buildTerminalSecretsHeader,
  buildTerminalSecretsJson,
} from './firmwareTemplates';

export interface TerminalCallbacks {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected' | 'waiting_card' | 'pin_entered' | 'processing' | 'approved' | 'declined') => void;
  onPaymentData?: (data: { uid: string; pin: string }) => void;
  onCancel?: () => void;
  onLog?: (msg: string) => void;
}

export const ARDUINO_SKETCH_CODE = `/*
 * ==============================================================================
 *  WERKPAY & WERKDONALDS - DIY PINAPPARAAT (POS TERMINAL)
 * ==============================================================================
 *  Hardware componenten:
 *  1. Arduino Uno / Nano / Mega / ESP32 (5V compatibel)
 *  2. 5V I2C LCD Scherm (16x2 of 20x4, PCF8574 backpack op adres 0x27 of 0x3F)
 *  3. 13.56 MHz RFID / NFC Lezer (RC522 module)
 *  4. 4x4 Matrix Toetsenbord (Keypad: 0-9, *, #, A, B, C, D)
 *  5. Optioneel: Passieve/Actieve Buzzer voor audio feedback (D14 / A1)
 *
 *  AANSLUITSCHEMA (Arduino Uno / Nano):
 *  ----------------------------------------------------------------------------
 *  A) 5V I2C LCD Display (1602 / 2004):
 *     - VCC  -> 5V
 *     - GND  -> GND
 *     - SDA  -> Pin A4 (Uno/Nano)
 *     - SCL  -> Pin A5 (Uno/Nano)
 *
 *  B) RFID-RC522 (NFC / RFID lezer):
 *     - 3.3V -> 3.3V (LET OP: RC522 werkt op 3.3V voeding!)
 *     - RST  -> Pin D9
 *     - GND  -> GND
 *     - MISO -> Pin D12 (SPI MISO)
 *     - MOSI -> Pin D11 (SPI MOSI)
 *     - SCK  -> Pin D13 (SPI SCK)
 *     - SDA  -> Pin D10 (SPI SS / Chip Select)
 *
 *  C) 4x4 Matrix Keypad (8 pinnen):
 *     - Rij 1 (R1) -> Pin D2
 *     - Rij 2 (R2) -> Pin D3
 *     - Rij 3 (R3) -> Pin D4
 *     - Rij 4 (R4) -> Pin D5
 *     - Kol 1 (C1) -> Pin D6
 *     - Kol 2 (C2) -> Pin D7
 *     - Kol 3 (C3) -> Pin D8
 *     - Kol 4 (C4) -> Pin A0 (D14)
 *
 *  D) Buzzer (Optioneel):
 *     - Positief (+) -> Pin A1
 *     - Negatief (-) -> GND
 *
 *  VEREISTE ARDUINO LIBRARIES (installeer via Arduino Library Manager):
 *  - "LiquidCrystal I2C" door Frank de Brabander / Marco Schwartz
 *  - "MFRC522" door GithubCommunity
 *  - "Keypad" door Mark Stanley, Alexander Brevig
 * ==============================================================================
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <MFRC522.h>
#include <Keypad.h>

#define RST_PIN         9
#define SS_PIN          10
#define BUZZER_PIN      A1

LiquidCrystal_I2C lcd(0x27, 16, 2);
MFRC522 mfrc522(SS_PIN, RST_PIN);

const byte ROWS = 4; 
const byte COLS = 4; 
char keys[ROWS][COLS] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};
byte rowPins[ROWS] = {2, 3, 4, 5};
byte colPins[COLS] = {6, 7, 8, A0};

Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

enum TerminalState {
  STATE_IDLE,
  STATE_WAITING_CARD,
  STATE_WAITING_PIN,
  STATE_PROCESSING,
  STATE_RESULT
};

TerminalState currentState = STATE_IDLE;
String pendingAmount = "0.00";
String pendingOrderId = "";
String scannedUid = "";
String enteredPin = "";
unsigned long stateTimer = 0;

void beep(int frequency, int durationMs) {
  #if defined(BUZZER_PIN)
    tone(BUZZER_PIN, frequency, durationMs);
    delay(durationMs);
    noTone(BUZZER_PIN);
  #else
    delay(durationMs);
  #endif
}

void setup() {
  Serial.begin(115200);
  while (!Serial) { ; }

  #if defined(BUZZER_PIN)
    pinMode(BUZZER_PIN, OUTPUT);
  #endif

  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("WerkPay Terminal");
  lcd.setCursor(0, 1);
  lcd.print("Opstarten...");

  SPI.begin();
  mfrc522.PCD_Init();
  delay(100);

  beep(2000, 100);
  beep(3000, 150);

  setIdleScreen();
  Serial.println("READY:WERKPAY_DIY_V1.0");
}

void setIdleScreen() {
  currentState = STATE_IDLE;
  pendingAmount = "0.00";
  pendingOrderId = "";
  scannedUid = "";
  enteredPin = "";

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("WerkPay POS");
  lcd.setCursor(0, 1);
  lcd.print("Klaar voor order");
}

void loop() {
  handleSerialInput();

  switch (currentState) {
    case STATE_IDLE:
      break;

    case STATE_WAITING_CARD: {
      char cancelKey = keypad.getKey();
      if (cancelKey == 'D' || cancelKey == '*') {
        beep(800, 200);
        Serial.println("RESULT:CANCELLED");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Geannuleerd!");
        delay(1200);
        setIdleScreen();
        return;
      }

      if (mfrc522.PICC_IsNewCardPresent() && mfrc522.PICC_ReadCardSerial()) {
        scannedUid = "";
        for (byte i = 0; i < mfrc522.uid.size; i++) {
          if (mfrc522.uid.uidByte[i] < 0x10) scannedUid += "0";
          scannedUid += String(mfrc522.uid.uidByte[i], HEX);
        }
        scannedUid.toUpperCase();
        mfrc522.PICC_HaltA();
        mfrc522.PCD_StopCrypto1();

        beep(2500, 120);

        currentState = STATE_WAITING_PIN;
        enteredPin = "";
        stateTimer = millis();

        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Pas herkend!");
        lcd.setCursor(0, 1);
        lcd.print("Pincode: ");
      }
      break;
    }

    case STATE_WAITING_PIN: {
      char key = keypad.getKey();
      if (key) {
        if (key == 'D') {
          beep(800, 200);
          Serial.println("RESULT:CANCELLED");
          lcd.clear();
          lcd.setCursor(0, 0);
          lcd.print("Geannuleerd!");
          delay(1200);
          setIdleScreen();
          return;
        } 
        else if (key == '*') {
          if (enteredPin.length() > 0) {
            enteredPin.remove(enteredPin.length() - 1);
            beep(1500, 50);
            updatePinDisplay();
          }
        } 
        else if (key == '#' || key == 'A') {
          if (enteredPin.length() >= 4) {
            beep(2800, 150);
            currentState = STATE_PROCESSING;
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("Controleren...");
            lcd.setCursor(0, 1);
            lcd.print("Even geduld...");

            Serial.print("RESULT:OK:UID=");
            Serial.print(scannedUid);
            Serial.print(":PIN=");
            Serial.println(enteredPin);
          } else {
            beep(600, 300);
          }
        } 
        else if (key >= '0' && key <= '9') {
          if (enteredPin.length() < 6) {
            enteredPin += key;
            beep(2000, 40);
            updatePinDisplay();
          }
        }
      }

      if (millis() - stateTimer > 30000) {
        Serial.println("RESULT:TIMEOUT");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("PIN Timeout");
        delay(1500);
        setIdleScreen();
      }
      break;
    }

    case STATE_PROCESSING:
      break;

    case STATE_RESULT:
      if (millis() - stateTimer > 3500) {
        setIdleScreen();
      }
      break;
  }
}

void updatePinDisplay() {
  lcd.setCursor(9, 1);
  lcd.print("       ");
  lcd.setCursor(9, 1);
  for (unsigned int i = 0; i < enteredPin.length(); i++) {
    lcd.print("*");
  }
}

void handleSerialInput() {
  if (!Serial.available()) return;

  String line = Serial.readStringUntil('\\n');
  line.trim();
  if (line.length() == 0) return;

  if (line.startsWith("PAY:")) {
    int firstColon = line.indexOf(':');
    int secondColon = line.indexOf(':', firstColon + 1);

    if (secondColon != -1) {
      pendingAmount = line.substring(firstColon + 1, secondColon);
      pendingOrderId = line.substring(secondColon + 1);
    } else {
      pendingAmount = line.substring(firstColon + 1);
      pendingOrderId = "0000";
    }

    currentState = STATE_WAITING_CARD;
    stateTimer = millis();

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("EUR " + pendingAmount);

    lcd.setCursor(0, 1);
    lcd.print("Houd pas  D=Stop");

    beep(2400, 100);
    Serial.println("ACK:WAITING_FOR_CARD");
  }
  else if (line.startsWith("APPROVED")) {
    currentState = STATE_RESULT;
    stateTimer = millis();

    beep(2000, 100);
    beep(2500, 100);
    beep(3000, 200);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Betaald! Bedankt");
    lcd.setCursor(0, 1);
    lcd.print("EUR " + pendingAmount + " OK");
  }
  else if (line.startsWith("DECLINED")) {
    currentState = STATE_RESULT;
    stateTimer = millis();

    beep(700, 250);
    beep(500, 400);

    String reason = "Mislukt!";
    int c = line.indexOf(':');
    if (c != -1) reason = line.substring(c + 1);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Afgewezen!");
    lcd.setCursor(0, 1);
    lcd.print(reason.substring(0, 16));
  }
  else if (line == "RESET" || line == "CANCEL") {
    setIdleScreen();
    Serial.println("ACK:RESET");
  }
  else if (line == "PING") {
    Serial.println("PONG:WERKPAY_PINPAD");
  }
}
`;

export const PICO_W_SKETCH_CODE = `/*
 * ==============================================================================
 *  WERKPAY & WERKDONALDS - DIY PINAPPARAAT (RASPBERRY PI PICO W 2022)
 * ==============================================================================
 *  Microcontroller: Raspberry Pi Pico W (RP2040)
 *  Ontwikkelomgeving: Arduino IDE v2 (met Earle Philhower RP2040 core)
 *  Logische spanning: 3.3V (LET OP: GPIO pinnen zijn NIET 5V tolerant!)
 *
 *  AANSLUITSCHEMA BREADBOARD (Raspberry Pi Pico W):
 *  ----------------------------------------------------------------------------
 *  A) I2C LCD Display (1602 of 2004 met PCF8574 backpack):
 *     - VCC  -> Pin 36 (3V3 OUT - Aanbevolen, I2C pull-ups trekken dan veilig naar 3.3V!)
 *               (Optioneel: Pin 40 VBUS = 5V alleen met bi-directionele logic level shifter)
 *     - GND  -> Pin 8 (GND) of Pin 3
 *     - SDA  -> Pin 6 (GP4 - I2C0 SDA)
 *     - SCL  -> Pin 7 (GP5 - I2C0 SCL)
 *
 *  B) RFID-RC522 (NFC / RFID lezer):
 *     - 3.3V -> Pin 36 (3V3 OUT) [LET OP: Nooit op 5V/VBUS aansluiten!]
 *     - RST  -> Pin 26 (GP20)
 *     - GND  -> Pin 23 (GND) of Pin 38
 *     - MISO -> Pin 21 (GP16 - SPI0 RX)
 *     - MOSI -> Pin 25 (GP19 - SPI0 TX)
 *     - SCK  -> Pin 24 (GP18 - SPI0 SCK)
 *     - SDA  -> Pin 22 (GP17 - SPI0 CS / SS)
 *
 *  C) 4x4 Matrix Keypad (8 pinnen op een rij):
 *     - R1 (Rij 1) -> Pin 9  (GP6)
 *     - R2 (Rij 2) -> Pin 10 (GP7)
 *     - R3 (Rij 3) -> Pin 11 (GP8)
 *     - R4 (Rij 4) -> Pin 12 (GP9)
 *     - C1 (Kol 1) -> Pin 14 (GP10)
 *     - C2 (Kol 2) -> Pin 15 (GP11)
 *     - C3 (Kol 3) -> Pin 16 (GP12)
 *     - C4 (Kol 4) -> Pin 17 (GP13)
 *
 *  D) Passieve of Actieve Buzzer (Optioneel):
 *     - Positief (+) -> Pin 19 (GP14)
 *     - Negatief (-) -> Pin 18 (GND)
 *
 *  VEREISTE ARDUINO LIBRARIES (Arduino IDE v2 -> Tools -> Manage Libraries):
 *  1. "LiquidCrystal I2C" door Frank de Brabander of Marco Schwartz
 *  2. "MFRC522" door GithubCommunity
 *  3. "Keypad" door Mark Stanley, Alexander Brevig
 *
 *  ARDUINO IDE V2 INSTALLATIE:
 *  1. Ga naar Bestand -> Voorkeuren (File -> Preferences)
 *  2. Voeg deze URL toe bij "Additional boards manager URLs":
 *     https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
 *  3. Ga naar Hulpmiddelen -> Board -> Boards Manager en zoek "pico"
 *  4. Installeer "Raspberry Pi Pico/RP2040 by Earle F. Philhower"
 *  5. Selecteer Board: "Raspberry Pi Pico W"
 *  6. Sluit Pico W aan met USB (eerste keer met BOOTSEL ingedrukt) en upload!
 * ==============================================================================
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <MFRC522.h>
#include <Keypad.h>

// Pinnen voor Raspberry Pi Pico W
#define I2C_SDA_PIN     4   // GP4 (Fysieke pin 6)
#define I2C_SCL_PIN     5   // GP5 (Fysieke pin 7)

#define SPI_MISO_PIN    16  // GP16 (Fysieke pin 21)
#define SPI_CS_PIN      17  // GP17 (Fysieke pin 22 - SDA op RC522)
#define SPI_SCK_PIN     18  // GP18 (Fysieke pin 24)
#define SPI_MOSI_PIN    19  // GP19 (Fysieke pin 25)
#define RST_PIN         20  // GP20 (Fysieke pin 26)

#define BUZZER_PIN      14  // GP14 (Fysieke pin 19)

LiquidCrystal_I2C lcd(0x27, 16, 2);
MFRC522 mfrc522(SPI_CS_PIN, RST_PIN);

const byte ROWS = 4; 
const byte COLS = 4; 
char keys[ROWS][COLS] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};
byte rowPins[ROWS] = {6, 7, 8, 9};      // GP6, GP7, GP8, GP9 (Pinnen 9, 10, 11, 12)
byte colPins[COLS] = {10, 11, 12, 13};  // GP10, GP11, GP12, GP13 (Pinnen 14, 15, 16, 17)

Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

enum TerminalState {
  STATE_IDLE,
  STATE_WAITING_CARD,
  STATE_WAITING_PIN,
  STATE_PROCESSING,
  STATE_RESULT
};

TerminalState currentState = STATE_IDLE;
String pendingAmount = "0.00";
String pendingOrderId = "";
String scannedUid = "";
String enteredPin = "";
unsigned long stateTimer = 0;

void beep(int frequency, int durationMs) {
  #if defined(BUZZER_PIN)
    tone(BUZZER_PIN, frequency, durationMs);
    delay(durationMs);
    noTone(BUZZER_PIN);
  #else
    delay(durationMs);
  #endif
}

void setIdleScreen() {
  currentState = STATE_IDLE;
  pendingAmount = "0.00";
  pendingOrderId = "";
  scannedUid = "";
  enteredPin = "";

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("WerkPay POS");
  lcd.setCursor(0, 1);
  lcd.print("Klaar voor order");
}

void setup() {
  Serial.begin(115200);

  #if defined(BUZZER_PIN)
    pinMode(BUZZER_PIN, OUTPUT);
  #endif

  // I2C pinnen instellen voor Raspberry Pi Pico W
  Wire.setSDA(I2C_SDA_PIN);
  Wire.setSCL(I2C_SCL_PIN);
  Wire.begin();

  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("WerkPay Pico W");
  lcd.setCursor(0, 1);
  lcd.print("Opstarten...");

  // SPI pinnen instellen voor Raspberry Pi Pico W
  SPI.setRX(SPI_MISO_PIN);
  SPI.setTX(SPI_MOSI_PIN);
  SPI.setSCK(SPI_SCK_PIN);
  SPI.begin();

  mfrc522.PCD_Init();
  delay(100);

  beep(2000, 100);
  beep(3000, 150);

  setIdleScreen();
  Serial.println("READY:WERKPAY_PICOW_V1.0");
}

void loop() {
  handleSerialInput();

  switch (currentState) {
    case STATE_IDLE:
      break;

    case STATE_WAITING_CARD: {
      char cancelKey = keypad.getKey();
      if (cancelKey == 'D' || cancelKey == '*') {
        beep(800, 200);
        Serial.println("RESULT:CANCELLED");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Geannuleerd!");
        delay(1200);
        setIdleScreen();
        return;
      }

      if (mfrc522.PICC_IsNewCardPresent() && mfrc522.PICC_ReadCardSerial()) {
        scannedUid = "";
        for (byte i = 0; i < mfrc522.uid.size; i++) {
          if (mfrc522.uid.uidByte[i] < 0x10) scannedUid += "0";
          scannedUid += String(mfrc522.uid.uidByte[i], HEX);
        }
        scannedUid.toUpperCase();
        mfrc522.PICC_HaltA();
        mfrc522.PCD_StopCrypto1();

        beep(2500, 120);

        currentState = STATE_WAITING_PIN;
        enteredPin = "";
        stateTimer = millis();

        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Pas herkend!");
        lcd.setCursor(0, 1);
        lcd.print("Pincode: ");
      }
      break;
    }

    case STATE_WAITING_PIN: {
      char key = keypad.getKey();
      if (key) {
        if (key == 'D') {
          beep(800, 200);
          Serial.println("RESULT:CANCELLED");
          lcd.clear();
          lcd.setCursor(0, 0);
          lcd.print("Geannuleerd!");
          delay(1200);
          setIdleScreen();
          return;
        } 
        else if (key == '*') {
          if (enteredPin.length() > 0) {
            enteredPin.remove(enteredPin.length() - 1);
            beep(1500, 50);
            updatePinDisplay();
          }
        } 
        else if (key == '#' || key == 'A') {
          if (enteredPin.length() >= 4) {
            beep(2800, 150);
            currentState = STATE_PROCESSING;
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("Controleren...");
            lcd.setCursor(0, 1);
            lcd.print("Even geduld...");

            Serial.print("RESULT:OK:UID=");
            Serial.print(scannedUid);
            Serial.print(":PIN=");
            Serial.println(enteredPin);
          } else {
            beep(600, 300);
          }
        } 
        else if (key >= '0' && key <= '9') {
          if (enteredPin.length() < 6) {
            enteredPin += key;
            beep(2000, 40);
            updatePinDisplay();
          }
        }
      }

      if (millis() - stateTimer > 30000) {
        Serial.println("RESULT:TIMEOUT");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("PIN Timeout");
        delay(1500);
        setIdleScreen();
      }
      break;
    }

    case STATE_PROCESSING:
      break;

    case STATE_RESULT:
      if (millis() - stateTimer > 3500) {
        setIdleScreen();
      }
      break;
  }
}

void updatePinDisplay() {
  lcd.setCursor(9, 1);
  lcd.print("       ");
  lcd.setCursor(9, 1);
  for (unsigned int i = 0; i < enteredPin.length(); i++) {
    lcd.print("*");
  }
}

void handleSerialInput() {
  if (!Serial.available()) return;

  String line = Serial.readStringUntil('\\n');
  line.trim();
  if (line.length() == 0) return;

  if (line.startsWith("PAY:")) {
    int firstColon = line.indexOf(':');
    int secondColon = line.indexOf(':', firstColon + 1);

    if (secondColon != -1) {
      pendingAmount = line.substring(firstColon + 1, secondColon);
      pendingOrderId = line.substring(secondColon + 1);
    } else {
      pendingAmount = line.substring(firstColon + 1);
      pendingOrderId = "0000";
    }

    currentState = STATE_WAITING_CARD;
    stateTimer = millis();

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("EUR " + pendingAmount);

    lcd.setCursor(0, 1);
    lcd.print("Houd pas  D=Stop");

    beep(2400, 100);
    Serial.println("ACK:WAITING_FOR_CARD");
  }
  else if (line.startsWith("APPROVED")) {
    currentState = STATE_RESULT;
    stateTimer = millis();

    beep(2000, 100);
    beep(2500, 100);
    beep(3000, 200);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Betaald! Bedankt");
    lcd.setCursor(0, 1);
    lcd.print("EUR " + pendingAmount + " OK");
  }
  else if (line.startsWith("DECLINED")) {
    currentState = STATE_RESULT;
    stateTimer = millis();

    beep(700, 250);
    beep(500, 400);

    String reason = "Mislukt!";
    int c = line.indexOf(':');
    if (c != -1) reason = line.substring(c + 1);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Afgewezen!");
    lcd.setCursor(0, 1);
    lcd.print(reason.substring(0, 16));
  }
  else if (line == "RESET" || line == "CANCEL") {
    setIdleScreen();
    Serial.println("ACK:RESET");
  }
  else if (line == "PING") {
    Serial.println("PONG:WERKPAY_PINPAD");
  }
}
`;

export const PICO_W_I2C_NFC_SKETCH_CODE = PICO_W_V4_SKETCH_CODE;
export {
  PICO_W_V4_SKETCH_CODE,
  ESP32_CYD_V2_SKETCH_CODE,
  buildTerminalSecretsHeader,
  buildTerminalSecretsJson,
};

class TerminalManager {
  private port: any = null;
  private reader: any = null;
  private writer: any = null;
  private isConnected = false;
  private legacyCallback: TerminalCallbacks | null = null;
  private subscribers = new Set<TerminalCallbacks>();
  private keepReading = false;

  public isWebSerialAvailable(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public subscribe(cb: TerminalCallbacks): () => void {
    this.subscribers.add(cb);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  public setCallbacks(cb: TerminalCallbacks) {
    this.legacyCallback = cb;
  }

  private emitStatus(status: NonNullable<TerminalCallbacks['onStatusChange']> extends (s: infer S) => any ? S : never) {
    this.legacyCallback?.onStatusChange?.(status);
    for (const sub of this.subscribers) {
      try { sub.onStatusChange?.(status); } catch {}
    }
  }

  private emitLog(msg: string) {
    this.legacyCallback?.onLog?.(msg);
    for (const sub of this.subscribers) {
      try { sub.onLog?.(msg); } catch {}
    }
  }

  private emitPaymentData(data: { uid: string; pin: string }) {
    this.legacyCallback?.onPaymentData?.(data);
    for (const sub of this.subscribers) {
      try { sub.onPaymentData?.(data); } catch {}
    }
  }

  private emitCancel() {
    this.legacyCallback?.onCancel?.();
    for (const sub of this.subscribers) {
      try { sub.onCancel?.(); } catch {}
    }
  }

  public getIsConnected(): boolean {
    return this.isConnected;
  }

  public async connect(): Promise<{ success: boolean; message: string }> {
    if (!this.isWebSerialAvailable()) {
      return { 
        success: false, 
        message: 'Web Serial API wordt niet ondersteund in deze browser. Gebruik Google Chrome of Microsoft Edge.' 
      };
    }

    try {
      this.emitStatus('connecting');
      // @ts-ignore
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: 115200 });

      this.isConnected = true;
      this.keepReading = true;
      this.emitStatus('connected');
      this.emitLog('USB Serial verbonden op 115200 baud met Arduino.');

      // Start asynchronous read loop
      this.startReadLoop();

      // Send ping to verify
      await this.sendLine('PING');

      return { success: true, message: 'Verbonden met Arduino Pinapparaat!' };
    } catch (err: any) {
      this.isConnected = false;
      this.emitStatus('disconnected');
      return { 
        success: false, 
        message: err?.message || 'Kon geen verbinding maken met COM poort.' 
      };
    }
  }

  public async disconnect() {
    this.keepReading = false;
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
      }
      if (this.writer) {
        this.writer.releaseLock();
      }
      if (this.port) {
        await this.port.close();
      }
    } catch (e) {
      // Ignored
    } finally {
      this.port = null;
      this.reader = null;
      this.writer = null;
      this.isConnected = false;
      this.emitStatus('disconnected');
      this.emitLog('Verbinding met Arduino verbroken.');
    }
  }

  private async startReadLoop() {
    let buffer = '';
    // @ts-ignore
    const textDecoder = new TextDecoderStream();
    const readableStreamClosed = this.port.readable.pipeTo(textDecoder.writable);
    this.reader = textDecoder.readable.getReader();

    try {
      while (this.keepReading) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const clean = line.trim();
            if (clean) this.processIncomingLine(clean);
          }
        }
      }
    } catch (error) {
      if (this.keepReading) {
        this.emitLog(`Leesfout: ${error}`);
      }
    } finally {
      try {
        this.reader.releaseLock();
      } catch {}
    }
  }

  private processIncomingLine(line: string) {
    this.emitLog(`[Arduino -> POS]: ${line}`);

    if (line.startsWith('RESULT:OK:')) {
      // Format: RESULT:OK:UID=<PAS_UID>:PIN=<PINCODE>
      const parts = line.split(':');
      let uid = '';
      let pin = '';
      for (const p of parts) {
        if (p.startsWith('UID=')) uid = p.substring(4);
        if (p.startsWith('PIN=')) pin = p.substring(4);
      }
      this.emitStatus('processing');
      this.emitPaymentData({ uid, pin });
    } else if (line.startsWith('RESULT:CANCEL')) {
      this.emitStatus('connected');
      this.emitCancel();
    } else if (line.startsWith('ACK:WAITING_FOR_CARD')) {
      this.emitStatus('waiting_card');
    }
  }

  public async sendLine(line: string): Promise<boolean> {
    if (!this.isConnected || !this.port) return false;
    try {
      const encoder = new TextEncoder();
      const writer = this.port.writable.getWriter();
      await writer.write(encoder.encode(line + '\n'));
      writer.releaseLock();
      this.emitLog(`[POS -> Arduino]: ${line}`);
      return true;
    } catch (e) {
      this.emitLog(`Schrijffout: ${e}`);
      return false;
    }
  }

  public async startPayment(amount: number, orderNo: number): Promise<boolean> {
    const cmd = `PAY:${amount.toFixed(2)}:${orderNo}`;
    return await this.sendLine(cmd);
  }

  public async notifyApproved(msg: string = 'Bedankt!'): Promise<boolean> {
    return await this.sendLine(`APPROVED:${msg}`);
  }

  public async notifyDeclined(reason: string = 'Afgewezen'): Promise<boolean> {
    return await this.sendLine(`DECLINED:${reason}`);
  }

  public async cancel(): Promise<boolean> {
    return await this.sendLine('CANCEL');
  }
}

export const terminalManager = new TerminalManager();
