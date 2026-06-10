/*
 * Kode Kasir RFID Sederhana - Kompatibel dengan rfid-bridge.js
 * - MFRC522 RFID Reader
 * - 1 Indikator LED (Pin 6)
 * - 1 Buzzer (Pin 5)
 *
 * Modifikasi:
 * - UID dienkripsi AES-128-CBC dengan kunci statis sebelum dikirim via Serial.
 * - rfid-bridge.js mendekripsi di sisi PC sebelum diteruskan ke WebSocket.
 *
 * Library yang dibutuhkan (install via Arduino Library Manager):
 * - MFRC522 by GithubCommunity
 * - AESLib by DavyLandman
 * - Adafruit Thermal Printer Library
 */

#include <SPI.h>
#include <MFRC522.h>
#include <SoftwareSerial.h>
#include "Adafruit_Thermal.h"
#include <AESLib.h>

// --- Definisi Pin ---
#define SS_PIN 10
#define RST_PIN 9
#define BUZZER_PIN 5
#define LED_PIN 6
#define TX_PIN 3
#define RX_PIN 2

// --- Konfigurasi AES-128 (harus identik dengan rfid-bridge.js) ---
byte aes_key[16] = {'S', 'm', 'a', 'r', 't', 'S', 'o', 'u', 'v', 'e', 'n', 'i', 'r', 'K', 'e', 'y'};
byte aes_iv[16] = {'S', 'o', 'u', 'v', 'e', 'n', 'i', 'r', 'I', 'V', 'K', 'e', 'y', '1', '2', '3'};

AESLib aesLib;

MFRC522 rfid(SS_PIN, RST_PIN);
SoftwareSerial mySerial(RX_PIN, TX_PIN);
Adafruit_Thermal printer(&mySerial);

/*
 * Mengenkripsi UID string menjadi hex string 32 karakter.
 * UID di-pad ke 16 byte dengan nol, lalu dienkripsi AES-128-CBC.
 * Output: 16 byte terenkripsi = 32 karakter hex uppercase.
 */
String encryptUID(String uid)
{
  byte plaintext[16] = {0};
  for (unsigned int i = 0; i < uid.length() && i < 16; i++)
  {
    plaintext[i] = (byte)uid[i];
  }

  byte ciphertext[16];
  byte iv_copy[16];
  memcpy(iv_copy, aes_iv, 16); // AESLib memodifikasi IV saat enkripsi, gunakan salinan

  aesLib.set_paddingmode(paddingMode::ZeroTerminated);
  aesLib.encrypt(plaintext, 16, ciphertext, aes_key, 128, iv_copy);

  String hexStr = "";
  for (int i = 0; i < 16; i++)
  {
    if (ciphertext[i] < 0x10)
      hexStr += "0";
    hexStr += String(ciphertext[i], HEX);
  }
  hexStr.toUpperCase();
  return hexStr;
}

void setup()
{
  Serial.begin(9600);
  SPI.begin();
  rfid.PCD_Init();

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);

  // mySerial.begin(9600);
  // printer.begin();

  Serial.println("Kasir RFID Siap! (AES-128 Enkripsi Aktif)");
  Serial.println("Menunggu pemindaian tag RFID...");
  Serial.println();
}

void loop()
{
  // if (Serial.available() > 0) { ... }  // Perintah cetak (dinonaktifkan)

  if (!rfid.PICC_IsNewCardPresent())
    return;
  if (!rfid.PICC_ReadCardSerial())
    return;

  // Baca UID dari tag RFID
  String uidString = "";
  for (byte i = 0; i < rfid.uid.size; i++)
  {
    if (rfid.uid.uidByte[i] < 0x10)
      uidString += "0";
    uidString += String(rfid.uid.uidByte[i], HEX);
  }
  uidString.toUpperCase();

  // Enkripsi UID dan kirim sebagai hex string ke rfid-bridge.js
  String encryptedUID = encryptUID(uidString);
  Serial.println(encryptedUID);

  digitalWrite(LED_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(200);
  digitalWrite(LED_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  delay(800);

  rfid.PICC_HaltA();
}
