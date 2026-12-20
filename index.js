import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "fs";

// Empêche le bot de s'arrêter sur une erreur inattendue
process.on("unhandledRejection", (e) =>
  console.log("Erreur ignorée:", e?.message || e)
);
process.on("uncaughtException", (e) =>
  console.log("Erreur ignorée:", e?.message || e)
);

const AUTH_DIR = process.env.AUTH_DIR || "/data/auth";
const PHONE = (process.env.PHONE_NUMBER || "").replace(/\D/g, "");

let starting = false;

async function start() {
  if (starting) return;
  starting = true;

  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: "silent" }),
      printQRI
