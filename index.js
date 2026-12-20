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

  sock.ev.on('connection.update', (update) => {
    const connection = update.connection;
    if (connection === 'open') {
      console.log('Bot connecte');
    }
    if (connection === 'close') {
      const err = update.lastDisconnect && update.lastDisconnect.error;
      const code = err && err.output && err.output.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        start();
      } else {
        console.log('Deconnecte. Supprime la session et relance.');
      }
    }
  });

  sock.ev.on('messages.upsert', async (upsert) => {
    for (const msg of upsert.messages) {
      try {
        const jid = msg.key.remoteJid;
        if (!jid || !jid.endsWith('@g.us') || msg.key.fromMe) continue;

        const m = msg.message || {};
        const text =
          m.conversation ||
          (m.extendedTextMessage && m.extendedTextMessage.text) ||
          (m.imageMessage && m.imageMessage.caption) ||
          (m.videoMessage && m.videoMessage.caption) ||
          '';
        if (!linkRegex.test(text)) continue;

        const meta = await sock.groupMetadata(jid);
        const botId = clean(sock.user.id);
        const sender = msg.key.participant;

        const isAdmin = (id) =>
          meta.participants.some(
            (p) => clean(p.id) === clean(id) && p.admin
          );

        if (!isAdmin(botId)) continue;
        if (isAdmin(sender)) continue;

        await sock.sendMessage(jid, { delete: msg.key });

        const k = jid + sender;
        warns[k] = (warns[k] || 0) + 1;
        const tag = '@' + clean(sender);

        if (warns[k] >= MAX_WARN) {
          await sock.sendMessage(jid, {
            text: tag + ' a ete expulse (liens interdits).',
            mentions: [sender],
          });
          await sock.groupParticipantsUpdate(jid, [sender], 'remove');
          delete warns[k];
        } else {
          await sock.sendMessage(jid, {
            text:
              tag +
              ' les liens sont interdits. Avertissement ' +
              warns[k] + '/' + MAX_WARN,
            mentions: [sender],
          });
        }
      } catch (e) {
        console.log('Erreur:', e.message);
      }
    }
  });
}

start();
