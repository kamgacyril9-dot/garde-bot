import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";

process.on("unhandledRejection", (e) => console.log("Erreur ignoree:", e?.message || e));
process.on("uncaughtException", (e) => console.log("Erreur ignoree:", e?.message || e));

const AUTH_DIR = process.env.AUTH_DIR || "/data/auth";
const PHONE = (process.env.PHONE_NUMBER || process.env.NUMERO_DE_TELEPHONE || "").replace(/\D/g, "");

async function start() {
  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();
    const sock = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), printQRInTerminal: false });

    if (!sock.authState.creds.registered && PHONE) {
      setTimeout(async () => {
        try { console.log("CODE DE JUMELAGE :", await sock.requestPairingCode(PHONE)); }
        catch (e) { console.log("Erreur code:", e?.message); }
      }, 3000);
    }

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection === "open") console.log("Bot connecte OK");
      if (connection === "close") {
        const status = lastDisconnect?.error?.output?.statusCode;
        console.log("Connexion fermee, code:", status);
        if (status === DisconnectReason.loggedOut) fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        setTimeout(start, 5000);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
      try {
        const m = messages[0];
        if (!m?.message || m.key.fromMe) return;
        const text = m.message.conversation || m.message.extendedTextMessage?.text || "";
        if (text.trim().toLowerCase() === "ping") await sock.sendMessage(m.key.remoteJid, { text: "pong" });
      } catch (e) { console.log("Erreur message:", e?.message); }
    });
  } catch (e) {
    console.log("Erreur demarrage:", e?.message);
    setTimeout(start, 5000);
  }
}

start();
