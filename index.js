const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');
const pino = require('pino');

const PHONE = process.env.PHONE_NUMBER;
const AUTH_DIR = process.env.AUTH_DIR || 'auth';
const MAX_WARN = 3;
const warns = {};
const linkRegex = /(https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/|t\.me\/)\S*/i;

const clean = (jid) => (jid || '').split(':')[0].split('@')[0];

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
  });

  if (!sock.authState.creds.registered) {
    if (!PHONE) {
      console.log('Ajoute la variable PHONE_NUMBER');
      process.exit(1);
    }
    setTimeout(async () => {
      const code = await sock.requestPairingCode(PHONE);
      console.log('CODE DE JUMELAGE :', code);
    }, 3000);
  }

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') console.log('Bot c
