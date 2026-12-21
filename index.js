import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";

process.on("unhandledRejection", (e) => console.log("Erreur ignoree:", e?.message || e));
process.on("uncaughtException", (e) => console.log("Erreur ignoree:", e?.message || e));

const AUTH_DIR = process.env.AUTH_DIR || "/data/auth";
const PHONE = (process.env.PHONE_NUMBER || process.env.NUMERO_DE_TELEPHONE || "").replace(/\D/g, "");

const LINK_REGEX = /(https?:\/\/|www\.|chat\.whatsapp\.com|wa\.me\/|t\.me\/|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|xyz|info|link)\b)/i;

const mots = (l) => new RegExp("\\b(" + l.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b");

const VENTE = mots([
  "for sale", "forsale", "fort sale", "for sell", "4 sale", "selling", "sell",
  "a vendre", "vendre", "vends", "vend", "vente",
  "exchange", "exchanger", "echange", "echanges", "echanger", "swap",
  "pv", "dm", "dms", "dm me", "pm me", "inbox", "prive", "en prive",
  "ecris moi", "ecrivez moi", "message moi", "contactez moi", "contact me", "whatsapp me"
]);

const INSULTES = mots([
  "con", "connard", "connasse", "salaud", "salope", "pute", "putain", "merde",
  "encule", "enculer", "fdp", "ntm", "ta gueule", "ferme ta gueule", "tg",
  "batard", "idiot", "imbecile", "debile", "cretin", "stupide", "abruti", "bouffon",
  "fils de pute", "fuck", "fucking", "bitch", "bastard", "stupid", "shit", "asshole", "motherfucker"
]);

const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const PHOTOS = new Map();
function enregistrer(qui, key) {
  const now = Date.now();
  const l = (PHOTOS.get(qui) || []).filter((x) => now - x.t < 60000);
  l.push({ t: now, key });
  PHOTOS.set(qui, l);
  return l;
}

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

          const mm = m.message.ephemeralMessage?.message || m.message.viewOnceMessage?.message || m.message;
          const estPhoto = !!(mm.imageMessage || mm.videoMessage);
          const liste = estPhoto ? enregistrer(m.key.participant, m.key) : [];
          const nb = liste.length;
          const flood = nb > 3;

          const norm = normalize(text);
          const estLien = LINK_REGEX.test(text);
          const estInsulte = INSULTES.test(norm);
          const estVente = VENTE.test(norm);

          const bad = estLien || estInsulte || estVente || flood;
          if (!bad) continue;

          const meta = await sock.groupMetadata(jid);
          const senders = [m.key.participant, m.key.participantAlt].filter(Boolean);
          const p = meta.participants.find((x) => senders.some((s) => s === x.id || s === x.lid || s === x.phoneNumber));
          if (p?.admin) continue;

          if (flood && nb === 4) {
            for (const x of liste) await sock.sendMessage(jid, { delete: x.key });
          } else {
            await sock.sendMessage(jid, { delete: m.key });
          }

          if (!flood || nb === 4) {
            const qui = m.key.participant;
            const reponse = estLien
              ? "ne renvoie plus de liens dans ce groupe, sinon tu seras supprime."
              : estInsulte
              ? "pas d'insultes dans ce groupe, ne recommence pas, sinon tu seras supprime."
              : estVente
              ? "la vente, l'echange et les messages en prive sont interdits ici, sinon tu seras supprime."
              : "n'envoie pas autant de photos d'un coup, sinon tu seras supprime.";
            await sock.sendMessage(jid, { text: "@" + qui.split("@")[0] + " " + reponse, mentions: [qui] });
          }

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
