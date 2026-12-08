// Bot Telegram MIYOO STORE — panel tombol lengkap (versi final)
// Bot: @miyoooy_bot | Panel ketuk: Produk, Harga, Order, Cek Pesanan, Bayar, CS
// Cara pakai:
//   1. npm install
//   2. Isi TELEGRAM_BOT_TOKEN di Environment Variables tempat bot dijalankan
//      (token dari @BotFather -> /mybots -> @miyoooy_bot -> API Token).
//      JANGAN kirim token di chat, dan JANGAN commit token ke GitHub.
//   3. npm start — lalu buka @miyoooy_bot di Telegram, ketik /start.
// Bot ini belum jalan sampai token ditempel dan file ini dijalankan di server/hosting.

require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) {
  console.error('Isi TELEGRAM_BOT_TOKEN dulu di .env — token dari @BotFather untuk @miyoooy_bot.');
  process.exit(1);
}

const STORE_URL = 'https://miyoo-store.vercel.app';
const OWNER_WA = '6281533278757';
const OWNER_WA_LINK = `https://wa.me/${OWNER_WA}`;

// Panel tombol di bawah chat — persis yang diminta: 6 tombol, sekali tempel.
const mainKeyboard = Markup.keyboard([
  ['Produk', 'Harga'],
  ['Order', 'Cek Pesanan'],
  ['Bayar', 'CS'],
]).resize();

const MENU_TEXT = `✨ MIYOO STORE ✨
Your Digital Needs, One Elegant Place.

Halo! Selamat datang di MIYOO STORE.
Pilih tombol di bawah ini ya, tidak perlu hafal perintah.`;

const PRODUK_TEXT = `🛍️ Produk MIYOO STORE

1. Canva Invite — Rp1.000
   Undangan digital Canva

Lihat & beli di:
${STORE_URL}/products/canva-invite`;

const HARGA_TEXT = `💰 Harga

Canva Invite — Rp1.000

Beli di:
${STORE_URL}/products/canva-invite`;

const ORDER_TEXT = `🛒 Cara Order

1. Buka ${STORE_URL}
2. Pilih produk, klik Beli sekarang
3. Isi nama, email, dan WhatsApp
4. Simpan kode pesananmu, contoh: MYO-20261208-XXXXXX
5. Tekan tombol Bayar untuk info pembayaran, lalu hubungi Owner via WhatsApp`;

const BAYAR_TEXT = `💳 Cara Bayar

Pembayaran via transfer bank. Untuk nomor rekening dan konfirmasi pembayaran, hubungi Owner langsung di WhatsApp:

${OWNER_WA_LINK}

Setelah transfer, kirim bukti bayar ke Owner, dan simpan kode pesananmu untuk dicek di tombol Cek Pesanan.`;

const CS_TEXT = `💬 Customer Service

Hubungi Owner MIYOO STORE di WhatsApp:
${OWNER_WA_LINK}

Atau buka web toko:
${STORE_URL}`;

const CEK_TEXT = `📦 Cek Pesanan

Ketik kode pesananmu seperti ini:
/cek MYO-20261208-XXXXXX

Atau buka langsung:
${STORE_URL}/orders/MYO-20261208-XXXXXX

Ganti kode itu dengan kode pesananmu sendiri.`;

const replyMenu = (ctx, text) => ctx.reply(text, mainKeyboard);

const bot = new Telegraf(TOKEN);

bot.start((ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('menu', (ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('produk', (ctx) => replyMenu(ctx, PRODUK_TEXT));
bot.command('harga', (ctx) => replyMenu(ctx, HARGA_TEXT));
bot.command('order', (ctx) => replyMenu(ctx, ORDER_TEXT));
bot.command('bayar', (ctx) => replyMenu(ctx, BAYAR_TEXT));
bot.command('cs', (ctx) => replyMenu(ctx, CS_TEXT));
bot.command('cekpesanan', (ctx) => replyMenu(ctx, CEK_TEXT));
bot.hears('Produk', (ctx) => replyMenu(ctx, PRODUK_TEXT));
bot.hears('Harga', (ctx) => replyMenu(ctx, HARGA_TEXT));
bot.hears('Order', (ctx) => replyMenu(ctx, ORDER_TEXT));
bot.hears('Cek Pesanan', (ctx) => replyMenu(ctx, CEK_TEXT));
bot.hears('Bayar', (ctx) => replyMenu(ctx, BAYAR_TEXT));
bot.hears('CS', (ctx) => replyMenu(ctx, CS_TEXT));
bot.command('cek', (ctx) => {
  const kode = (ctx.message.text.split(' ')[1] || '').toUpperCase();
  if (!kode) return replyMenu(ctx, 'Tulis kodenya, contoh:\n/cek MYO-20261208-XXXXXX');
  return replyMenu(ctx, `Pesanan ${kode} bisa dicek di sini:\n${STORE_URL}/orders/${kode}`);
});
bot.command('lagu', (ctx) => {
  const judul = ctx.message.text.split(' ').slice(1).join(' ');
  if (!judul) return replyMenu(ctx, 'Tulis judul lagunya, contoh:\n/lagu bunga maaf');
  const q = encodeURIComponent(judul);
  return replyMenu(ctx, `🎵 Lagu: ${judul}\nYouTube: https://www.youtube.com/results?search_query=${q}\nSpotify: https://open.spotify.com/search/${q}`);
});
bot.command('quotes', (ctx) => {
  const quotes = [
    'Jangan menyerah, hari ini mungkin berat, tapi besok bisa lebih baik.',
    'Sedikit demi sedikit, lama-lama menjadi bukit.',
    'Belanja boleh, tapi ingat tabungan juga ya.',
  ];
  return replyMenu(ctx, quotes[Math.floor(Math.random() * quotes.length)]);
});
bot.command('gambar', (ctx) => {
  const kata = ctx.message.text.split(' ').slice(1).join(' ');
  if (!kata) return replyMenu(ctx, 'Tulis katanya, contoh:\n/gambar kelinci');
  return replyMenu(ctx, `🖼️ Gambar "${kata}":\nhttps://www.google.com/search?tbm=isch&q=${encodeURIComponent(kata)}`);
});
bot.command('stiker', async (ctx) => {
  if (ctx.message.reply_to_message?.photo) {
    return replyMenu(ctx, 'Foto diterima! Di Telegram, stiker dibuat dari foto itu — simpan fotonya lalu buat stiker di @Stickers, atau kirim foto sebagai stiker langsung dari Telegram.');
  }
  return replyMenu(ctx, 'Balas sebuah foto dengan /stiker, nanti aku bantu ubah jadi stiker.');
});
bot.launch();
console.log('Bot Telegram MIYOO STORE online!');
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
