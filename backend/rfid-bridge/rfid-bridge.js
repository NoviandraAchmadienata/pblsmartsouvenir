// rfid-bridge.js
// Jembatan: Arduino (serial) -> WebSocket -> Frontend kasir
// UID yang diterima dari Arduino sudah terenkripsi AES-128-CBC.
// Bridge mendekripsi sebelum meneruskan ke WebSocket.

const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const WebSocket = require('ws');
const crypto = require('crypto'); // Dekripsi AES-128 (built-in Node.js)
const fs = require('fs');
const path = require('path');

// === GANTI SESUAI LAPTOP KAMU ===
// Windows biasanya: 'COM3', 'COM4', dll
// Linux/Debian: '/dev/ttyUSB0' atau '/dev/ttyACM0'
const SERIAL_PORT_PATH = 'COM5';      // TODO: ubah ke port Arduino kamu
const SERIAL_BAUD_RATE = 9600;        // samakan dengan Serial.begin(...) di sketch Arduino

// Port WebSocket yang akan diakses frontend
const WS_PORT = 8080;
const WS_PATH = '/ws/rfid';

// --- Konfigurasi AES-128 (harus identik dengan rfid_kasir.ino) ---
const AES_KEY = Buffer.from('SmartSouvenirKey', 'utf8'); // 16 byte
const AES_IV = Buffer.from('SouvenirIVKey123', 'utf8'); // 16 byte

/**
 * Mendekripsi hex string 32 karakter dari Arduino menjadi UID asli.
 * Mengembalikan null jika data tidak valid atau gagal didekripsi.
 */
function decryptUID(hexStr) {
  try {
    const encrypted = Buffer.from(hexStr, 'hex');
    const decipher = crypto.createDecipheriv('aes-128-cbc', AES_KEY, AES_IV);
    decipher.setAutoPadding(false); // Padding dilakukan manual (zero-pad) di Arduino
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8').replace(/\0+$/, ''); // Hapus null padding
  } catch (err) {
    console.error('[RFID-BRIDGE] Decryption failed:', err.message);
    return null;
  }
}

// --- Konfigurasi Logging ---
const LOG_FILE_PATH = path.join(__dirname, '../../logs/rfid_scans.log'); // Path relatif ke folder logs

/**
 * Menulis pesan log ke file dengan timestamp.
 * @param {string} message Pesan yang akan di-log.
 */
function logToFile(message) {
  const timestamp = new Date().toISOString();
  const logMessage = `${timestamp} - ${message}\n`;

  fs.appendFile(LOG_FILE_PATH, logMessage, (err) => {
    if (err) console.error('[RFID-BRIDGE] Failed to write to log file:', err);
  });
}
// --- Setup Serial ---
const port = new SerialPort({
  path: SERIAL_PORT_PATH,
  baudRate: SERIAL_BAUD_RATE,
});

const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));

port.on('open', () => {
  const message = `Serial connected on ${SERIAL_PORT_PATH} @ ${SERIAL_BAUD_RATE}`;
  console.log(`[RFID-BRIDGE] ${message}`);
  logToFile(message); // Log saat koneksi serial berhasil
});

port.on('error', (err) => {
  const message = `Serial error: ${err.message}`;
  console.error('[RFID-BRIDGE]', message);
  logToFile(`ERROR: ${message}`); // Log jika terjadi error
});

// --- Setup WebSocket Server ---
const wss = new WebSocket.Server({ port: WS_PORT, path: WS_PATH }, () => {
  const message = `WebSocket listening on ws://localhost:${WS_PORT}${WS_PATH}`;
  console.log(`[RFID-BRIDGE] ${message}`);
  logToFile(message); // Log saat server WebSocket siap
});

wss.on('connection', (ws) => {
  console.log('[RFID-BRIDGE] Frontend connected');
  ws.send(JSON.stringify({ type: 'info', message: 'Connected to RFID bridge' }));

  // BARU: Tambahkan listener untuk pesan dari Kiosk
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      // Jika Kiosk mengirim perintah cetak
      if (data.type === 'print' && data.payload) {
        console.log('\n--- [RFID-BRIDGE] RECEIPT TO PRINT ---');
        console.log(data.payload);
        console.log('--------------------------------------\n');
        // port.write(`PRINT::\n${data.payload}\nENDPRINT::\n`); // Dinonaktifkan sementara
      }
    } catch (e) {
      console.error('[RFID-BRIDGE] Invalid message from client:', e);
    }
  });
});

function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// --- Terima data dari Arduino (terenkripsi AES-128) ---
parser.on('data', (line) => {
  const raw = line.toString().trim();
  if (!raw) return;

  console.log(`[RFID-BRIDGE] Encrypted from serial : ${raw}`);
  logToFile(`Encrypted: ${raw}`);

  const uid = decryptUID(raw);
  if (!uid) {
    console.error('[RFID-BRIDGE] Data dibuang karena gagal didekripsi.');
    logToFile(`ERROR: Decryption failed for: ${raw}`);
    return;
  }

  console.log(`[RFID-BRIDGE] Decrypted UID         : ${uid}`);
  logToFile(`UID Decrypted: ${uid}`);

  broadcast({ type: 'rfid', rfid: uid, timestamp: Date.now() });
});

// contoh minimal (sesuaikan dengan kode RC522 kamu)
//void setup() {
//Serial.begin(9600);
// init RFID...
//}

//void loop() {
// kalau ada kartu kebaca
//if (kartuTerbaca) {
//String uid = bacaUID();   // misal "uid333"
//Serial.println(uid);      // penting: println -> ada '\n'
//delay(500);               // anti dobel spam
//}
//}