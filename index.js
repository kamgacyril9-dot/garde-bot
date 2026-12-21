import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";

process.on("unhandledRejection", (e) => console.log("Erreur ignoree:", e?.message || e));
process.on("uncaughtException", (e) => console.log("Erreur ignoree:", e?.message || e));

const AUTH_DIR = process.env.AUTH_DIR || "/data/auth";
const PHONE = (process.env.PHONE_NUMBER || process.env.NUMERO_DE_TELEPHONE || "").replace(/\D/g, "");

const LINK_REGEX = /(https?:\/\/|www\.|chat\.whatsapp\.com|wa\.me\/|t\.me\/|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|xyz|info|link)\b)/i;
const BAD_WORDS = ["compte a vendre", "comptes a vendre", "vente de compte", "vends compte", "account for sale", "accounts for sale", "selling account", "sell account"];

const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function getText(msg) {
  const x = msg.ephemeralMessage?.message || msg.viewOnceMessage?.message || msg;
  return x.conversation || x.extendedTextMessage?.text || x.imageMessage?.caption || x.videoMessage?.caption || x.documentMessage?.caption || "";
}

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

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;
      for (const m of messages) {
        try {
          if (!m?.message || m.key.fromMe) continue;
          const jid = m.key.remoteJid;
          const text = getText(m.message);

          if (text.trim().toLowerCase() === "ping") {
            await sock.sendMessage(jid, { text: "pong" });
            continue;
          }

          if (!jid || !jid.endsWith("@g.us")) continue;
          console.log("Message de groupe recu de", m.key.participant);

          const bad = LINK_REGEX.test(text) || BAD_WORDS.some((w) => normalize(text).includes(w));
          if (!bad) continue;

          const meta = await sock.groupMetadata(jid);
          const senders = [m.key.participant, m.key.participantAlt].filter(Boolean);
          const p = meta.participants.find((x) => senders.some((s) => s === x.id || s === x.lid || s === x.phoneNumber));
          if (p?.admin) continue;

          await sock.sendMessage(jid, { delete: m.key });
          const qui = m.key.participant;
const estLien = LINK_REGEX.test(text);
const reponse = estLien
  ? "ne renvoie plus de liens dans ce groupe, sinon tu seras supprimé."
  : "la vente de comptes est interdite dans ce groupe, sinon tu seras supprimé.";
await sock.sendMessage(jid, { text: "@" + qui.split("@")[0] + " " + reponse, mentions: [qui] });
          console.log("Message supprime dans", meta.subject);
        } catch (e) { console.log("Erreur message:", e?.message); }
      }
    });
  } catch (e) {
    console.log("Erreur demarrage:", e?.message);
    setTimeout(start, 5000);
  }
}

start();
