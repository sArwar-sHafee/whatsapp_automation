const fs = require("fs");
const path = require("path");
const qrcode = require("qrcode-terminal");
const {
  makeWASocket,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");
const logger = require("./logger");
const config = require("./config");

let socket = null;

function normalizePhoneToJid(phone) {
  const cleaned = String(phone).replace(/[^0-9]/g, "");
  return `${cleaned}@s.whatsapp.net`;
}

async function initWhatsApp() {
  if (!fs.existsSync(config.baileysAuthDir)) {
    fs.mkdirSync(config.baileysAuthDir, { recursive: true, mode: 0o700 });
  }

  const { state, saveCreds } = await useMultiFileAuthState(
    config.baileysAuthDir
  );
  const { version } = await fetchLatestBaileysVersion();

  socket = makeWASocket({
    version,
    auth: state
  });

  socket.ev.on("creds.update", saveCreds);

  socket.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      logger.info("Scan the QR code below with WhatsApp");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      logger.info("WhatsApp connected");
    } else if (connection === "close") {
      const reason = lastDisconnect?.error?.output?.statusCode;
      logger.warn({ reason }, "WhatsApp disconnected");
      if (reason !== DisconnectReason.loggedOut) {
        initWhatsApp().catch((err) =>
          logger.error({ err }, "WhatsApp reconnect failed")
        );
      }
    }
  });

  return socket;
}

async function sendText(phone, text) {
  if (!socket) {
    throw new Error("WhatsApp socket not initialized");
  }
  const jid = normalizePhoneToJid(phone);
  await socket.sendMessage(jid, { text });
}

module.exports = {
  initWhatsApp,
  sendText
};
