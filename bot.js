// MAX BOT — kosong.
// Semua fitur dihapus sampai nol. Bot hanya online dan tidak membalas apa pun.

require('dotenv').config();
const { Telegraf } = require('telegraf');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('Isi TELEGRAM_BOT_TOKEN dulu.'); process.exit(1); }

const bot = new Telegraf(TOKEN);

console.log('MAX BOT kosong online');
bot.telegram.setMyCommands([]).catch((e) => console.log('Gagal mengosongkan menu perintah:', e.message));

const tryLaunch = (attempt) => {
  bot.launch({ dropPendingUpdates: true }).catch((e) => {
    console.log('Launch gagal (coba ' + attempt + '/5):', e.message);
    if (attempt < 5) setTimeout(() => tryLaunch(attempt + 1), 5000);
  });
};
tryLaunch(1);
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
