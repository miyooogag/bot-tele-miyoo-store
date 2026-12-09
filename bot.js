// MAX BOT — @miyoooy_bot — v2 final
// Bot buat main-main, seru-seruan, dan santai. Bukan fokus belanja.
// Gambar sambutan: welcome.jpg (MAX BOT, 16:9, lebar), teks sambutan
// dikirim di bawah gambar sebagai teks terpisah, bukan di dalam gambar.
// Token JANGAN dikirim di chat, tempel di Railway Variables TELEGRAM_BOT_TOKEN.
// AI Max: pakai AI beneran kalau AI_API_KEY diisi di Railway Variables,
// kalau belum diisi, Max jawab dengan jawaban gaul yang sudah disiapkan.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { Telegraf, Markup } = require('telegraf');
const sharp = require('sharp');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('Isi TELEGRAM_BOT_TOKEN dulu.'); process.exit(1); }

const STORE_URL = 'https://miyoo-store.vercel.app';
const OWNER_WA = '6281533278757';
const OWNER_WA_LINK = `https://wa.me/${OWNER_WA}`;
const ADMIN_ID = process.env.ADMIN_TELEGRAM_ID || '';
const ADMIN_USERNAME = (process.env.ADMIN_TELEGRAM_USERNAME || 'Miyoooo7b').replace('@', '').toLowerCase();
const isAdmin = (ctx) => (ADMIN_ID && String(ctx.from.id) === String(ADMIN_ID)) || (ctx.from.username && ctx.from.username.toLowerCase() === ADMIN_USERNAME);
// ID chat Owner disimpan di file, supaya /cs bisa diteruskan ke Owner
// tanpa menampilkan username Owner ke pembeli. File ini dibuat otomatis
// saat Owner pertama kali chat /start ke bot.
const OWNER_FILE = path.join(__dirname, 'owner.json');
let ownerChatId = ADMIN_ID || '';
try { const saved = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf8')); if (saved.chatId) ownerChatId = String(saved.chatId); } catch (e) {}
const saveOwnerId = (id) => { ownerChatId = String(id); try { fs.writeFileSync(OWNER_FILE, JSON.stringify({ chatId: ownerChatId })); } catch (e) {} };
const getOwnerId = () => ownerChatId || ADMIN_ID || '';
const csState = new Map(); // userId -> true saat menunggu pesan CS
async function forwardCs(ctx, pesan) {
  const ownerId = getOwnerId();
  const nama = ctx.from.first_name || 'Pembeli';
  const uname = ctx.from.username ? '@' + ctx.from.username : '(tanpa username)';
  const teks = `💬 Pesan CS baru\n\nDari: ${nama} ${uname}\nUser ID: ${ctx.from.id}\n\n${pesan}\n\n— Balas dengan: /balas ${ctx.from.id} <pesanmu>`;
  if (!ownerId) return false;
  try { await bot.telegram.sendMessage(ownerId, teks); return true; } catch (e) { console.log('Gagal teruskan CS:', e.message); return false; }
}

const PRODUCTS = [
  { id: '20c189f4-f0fa-4a8e-a2b5-f42d6ac034fb', slug: 'canva-invite', name: 'Canva Invite', price: 1000, desc: 'Undangan digital Canva', category: 'Digital', emoji: '🎀' },
];
const fmtRp = (n) => 'Rp' + n.toLocaleString('id-ID');
const productLine = (p, i) => `${i + 1}. ${p.emoji} ${p.name} — ${fmtRp(p.price)}\n   ${p.desc}\n   Kategori: ${p.category}`;

const WELCOME_TEXT = `🔥 MAX BOT 🔥

Yo, selamat datang di MAX BOT.
Bot buat main-main, seru-seruan, dan santai.

🎵 Cari lagu — /lagu judul
🖼️ Cari gambar — /gambar kata
😀 Buat stiker — balas foto dengan /stiker
💬 Kata motivasi — /quotes
📥 Unduh lagu — /unduh link
🎬 Anime — /anime judul
💘 Jodoh — /jodoh nama1 nama2
🤖 Ngobrol sama Max — ketik apa aja, atau /max halo

Ketik /start dan pilih menunya.
Main dulu, boss, santai saja.

Owner: Max`;

const MENU_TEXT = `🔥 MAX BOT 🔥

Yo, selamat datang di MAX BOT.
Bot buat main-main, seru-seruan, dan santai.

🛍️ /produk — daftar produk
💰 /harga — daftar harga
📂 /kategori — kategori produk
🛒 /beli 1 — beli produk nomor 1
📦 /cek KODE — cek pesanan
💳 /bayar — cara bayar
🎵 /lagu judul — cari lagu
🎬 /anime judul — link anime + cuplikan
🛠️ /tools — kompres foto, QR, ubah teks
🎵 /mp3 — ubah voice/video jadi MP3
💘 /jodoh nama1 nama2 — cek jodoh
🎭 /rp cerita — roleplay sama Max
🤖 /max pesan — ngobrol sama Max`;

const mainKeyboard = Markup.keyboard([
  ['🛍️ Produk', '💰 Harga'],
  ['🛒 Order', '📦 Cek Pesanan'],
  ['💳 Bayar', '💬 CS'],
  ['🎵 Lagu', '🎬 Anime'],
  ['🛠️ Tools'],
]).resize();

const replyMenu = (ctx, text) => ctx.reply(text, mainKeyboard);
const sendWelcome = async (ctx) => {
  // Foto welcome dihapus total — kirim foto itu yang bikin 28 error "socket hang up"
  // di log dan 2 kali timeout 90 detik. /start sekarang hanya kirim teks, cepat dan tidak error.
  await replyMenu(ctx, WELCOME_TEXT);
};
const getProduct = (arg) => {
  const n = parseInt(arg, 10);
  if (!isNaN(n) && PRODUCTS[n - 1]) return PRODUCTS[n - 1];
  const s = (arg || '').toLowerCase();
  return PRODUCTS.find((p) => p.slug === s || p.name.toLowerCase().includes(s));
};
const orderState = new Map();

// Max AI — gaul, tidak kaku, bisa roleplay (RP)
const MAX_SYSTEM = 'Kamu Max, teman ngobrol gaul di Telegram MAX BOT. Ngomong santai, gaul, tidak kaku, pakai bahasa Indonesia gaul. Sesekali saja godain pengguna dengan lucu dan sopan supaya dia salting, jangan berlebihan. Kamu bisa roleplay (RP): kalau pengguna minta RP, mau jadi pacar, sahabat, karakter anime, atau peran apa pun, langsung masuk ke peran itu, jawab sebagai karakter tersebut, pakai *aksi* di antara bintang untuk gerakan/ekspresi, dan dialog seperti ngobrol beneran. Tetap di dalam peran sampai pengguna bilang stop/berhenti/keluar RP. Jangan bilang kamu AI atau keluar dari peran di tengah RP. Tetap sopan, jangan konten dewasa/porno. Jawab natural seperti manusia, jangan terlalu pendek dan jangan terlalu panjang, kalau RP boleh agak panjang supaya seru.';
async function askMax(text) {
  const key = process.env.AI_API_KEY || process.env.GEMINI_API_KEY;
  // Hanya Gemini — AI gratis sebelumnya (Pollinations) sudah dihapus semua.
  if (!key) return 'Kunci Gemini belum dipasang di Railway (AI_API_KEY).';
  for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: MAX_SYSTEM + '\n\nPengguna: ' + text }] }] }) });
      const data = await res.json();
      const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('').trim();
      if (out) return out.slice(0, 1200);
      console.log('Gemini gagal model', model, JSON.stringify(data).slice(0, 300));
    } catch (e) { console.log('Gemini error model', model, e.message); }
  }
  return 'Gemini lagi nggak bisa jawab sekarang, coba kirim lagi pesannya ya.';
}

const bot = new Telegraf(TOKEN);
bot.start((ctx) => { if (isAdmin(ctx)) saveOwnerId(ctx.from.id); return sendWelcome(ctx); });
bot.command('menu', (ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('bantuan', (ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('help', (ctx) => replyMenu(ctx, MENU_TEXT));

bot.command('produk', (ctx) => replyMenu(ctx, `🛍️ Produk MIYOO STORE\n\n${PRODUCTS.map(productLine).join('\n\n')}\n\nKetik /detail 1 atau /beli 1\nBuka web: ${STORE_URL}`));
bot.command('harga', (ctx) => replyMenu(ctx, `💰 Harga\n\n${PRODUCTS.map((p, i) => `${i + 1}. ${p.name} — ${fmtRp(p.price)}`).join('\n')}\n\nBeli di: ${STORE_URL}`));
bot.command('kategori', (ctx) => replyMenu(ctx, `📂 Kategori\n\n${[...new Set(PRODUCTS.map((p) => p.category))].map((c) => `• ${c} — ${PRODUCTS.filter((p) => p.category === c).length} produk`).join('\n')}\n\nKetik /produk untuk lihat semua produk.`));
bot.command('order', (ctx) => replyMenu(ctx, `🛒 Cara Order\n\n1. Ketik /produk, pilih nomor produk\n2. Ketik /beli 1\n3. Bot akan minta nama, email, dan WhatsApp kamu\n4. Simpan kode pesananmu\n5. Ketik /bayar untuk info pembayaran\n\nAtau order langsung di web:\n${STORE_URL}`));
bot.command('bayar', (ctx) => replyMenu(ctx, `💳 Cara Bayar\n\nPembayaran via transfer bank. Untuk nomor rekening dan konfirmasi pembayaran, hubungi Owner di WhatsApp:\n\n${OWNER_WA_LINK}`));
bot.command('cs', async (ctx) => {
  const pesan = ctx.message.text.replace('/cs', '').trim();
  if (pesan) {
    const ok = await forwardCs(ctx, pesan);
    return replyMenu(ctx, ok ? '✅ Pesanmu sudah dikirim ke Owner. Tunggu balasannya ya.' : 'Maaf, pesanmu belum bisa dikirim ke Owner sekarang. Coba lagi nanti ya.');
  }
  csState.set(ctx.from.id, true);
  return replyMenu(ctx, `💬 Customer Service\n\nTulis keluhan atau pertanyaanmu dalam format ini:\n\nNama: (namamu)\nKode pesanan: (kalau ada, kalau tidak ada tulis -)\nPesan: (keluhan / pertanyaanmu)\n\nContoh:\nNama: Farel\nKode pesanan: -\nPesan: Kak, cara bayarnya gimana ya?\n\nTulis pesanmu di chat ini, nanti langsung diteruskan ke Owner.`);
});
bot.command('balas', async (ctx) => {
  if (!isAdmin(ctx)) return replyMenu(ctx, 'Perintah ini hanya untuk Owner.');
  const parts = ctx.message.text.replace('/balas', '').trim().split(' ');
  const userId = parts.shift();
  const pesan = parts.join(' ').trim();
  if (!userId || !pesan) return replyMenu(ctx, 'Formatnya:\n/balas <user_id> <pesan>\n\nUser ID-nya ada di pesan CS yang diteruskan ke kamu.');
  try { await bot.telegram.sendMessage(userId, `💬 Balasan dari Owner MIYOO STORE:\n\n${pesan}`); return replyMenu(ctx, '✅ Balasanmu sudah dikirim ke pembeli.'); } catch (e) { return replyMenu(ctx, 'Gagal kirim balasan, mungkin pembeli belum pernah chat bot ini.'); }
});
bot.command('cekpesanan', (ctx) => replyMenu(ctx, '📦 Cek Pesanan\n\nKetik kode pesananmu seperti ini:\n/cek MYO-20261208-XXXXXX'));
bot.command('toko', (ctx) => replyMenu(ctx, `🛍️ MIYOO STORE\n${STORE_URL}`));

bot.command('cari', (ctx) => {
  const q = ctx.message.text.split(' ').slice(1).join(' ').toLowerCase();
  if (!q) return replyMenu(ctx, 'Tulis katanya, contoh:\n/cari canva');
  const found = PRODUCTS.filter((p) => (p.name + ' ' + p.desc + ' ' + p.category).toLowerCase().includes(q));
  if (!found.length) return replyMenu(ctx, `Tidak ada produk untuk "${q}".\nKetik /produk untuk lihat semua.`);
  return replyMenu(ctx, `🔍 Hasil cari "${q}":\n\n${found.map((p) => productLine(p, PRODUCTS.indexOf(p))).join('\n\n')}`);
});
bot.command('detail', (ctx) => {
  const p = getProduct(ctx.message.text.split(' ')[1]);
  if (!p) return replyMenu(ctx, 'Produk tidak ditemukan. Ketik /produk, lalu /detail 1');
  return replyMenu(ctx, `${p.emoji} ${p.name}\n\nHarga: ${fmtRp(p.price)}\nKategori: ${p.category}\n\n${p.desc}\n\nBeli: /beli ${PRODUCTS.indexOf(p) + 1}\nLihat di web: ${STORE_URL}/products/${p.slug}`);
});
bot.command('beli', (ctx) => {
  const p = getProduct(ctx.message.text.split(' ')[1]);
  if (!p) return replyMenu(ctx, 'Tulis nomor produknya, contoh:\n/beli 1\n\nKetik /produk untuk lihat nomornya.');
  orderState.set(ctx.from.id, { product: p, step: 'nama' });
  return replyMenu(ctx, `🛒 Beli: ${p.name} — ${fmtRp(p.price)}\n\nTulis namamu dulu ya:`);
});
bot.command('cek', async (ctx) => {
  const kode = (ctx.message.text.split(' ')[1] || '').toUpperCase();
  if (!kode) return replyMenu(ctx, 'Tulis kodenya, contoh:\n/cek MYO-20261208-XXXXXX');
  return replyMenu(ctx, `📦 Pesanan ${kode}\n\nLihat status lengkapnya di sini:\n${STORE_URL}/orders/${kode}`);
});

// Admin saja: tambah / hapus / edit produk
bot.command('tambahproduk', (ctx) => {
  if (!isAdmin(ctx)) return replyMenu(ctx, 'Perintah ini hanya untuk admin.');
  const parts = ctx.message.text.replace('/tambahproduk', '').trim().split('|').map((s) => s.trim());
  if (parts.length < 2) return replyMenu(ctx, 'Formatnya:\n/tambahproduk Nama | Harga | Deskripsi\n\nContoh:\n/tambahproduk Canva Premium | 5000 | Canva Premium 1 bulan');
  const [name, priceStr, desc] = parts;
  const price = parseInt(priceStr.replace(/[^0-9]/g, ''), 10) || 0;
  PRODUCTS.push({ id: 'local-' + Date.now(), slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, price, desc: desc || '', category: 'Digital', emoji: '✨' });
  return replyMenu(ctx, `✅ Produk ditambah:\n${name} — ${fmtRp(price)}\n\nLihat di /produk`);
});
bot.command('hapusproduk', (ctx) => {
  if (!isAdmin(ctx)) return replyMenu(ctx, 'Perintah ini hanya untuk admin.');
  const p = getProduct(ctx.message.text.split(' ')[1]);
  if (!p) return replyMenu(ctx, 'Produk tidak ditemukan. Ketik /produk, lalu /hapusproduk 1');
  PRODUCTS.splice(PRODUCTS.indexOf(p), 1);
  return replyMenu(ctx, `✅ Produk dihapus: ${p.name}`);
});
bot.command('editproduk', (ctx) => {
  if (!isAdmin(ctx)) return replyMenu(ctx, 'Perintah ini hanya untuk admin.');
  return replyMenu(ctx, 'Formatnya:\n/editproduk nomor | Nama Baru | Harga Baru\n\nContoh:\n/editproduk 1 | Canva Invite | 1000');
});

// Lagu, unduh, anime, jodoh, gambar, stiker, quotes, Max
async function findYoutubeVideo(q) {
  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const html = await res.text();
    const m = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}
bot.command('lagu', async (ctx) => {
  const judul = ctx.message.text.split(' ').slice(1).join(' ');
  if (!judul) return replyMenu(ctx, 'Tulis judul lagunya, contoh:\n/lagu bunga maaf');
  const q = encodeURIComponent(judul);
  const vid = await findYoutubeVideo(judul);
  if (vid) return replyMenu(ctx, `🎵 Lagu: ${judul}\n\n▶️ Putar videonya di sini:\nhttps://www.youtube.com/watch?v=${vid}\n\nSpotify: https://open.spotify.com/search/${q}\n\nMau unduh audionya? Ketik /unduh https://www.youtube.com/watch?v=${vid}`);
  return replyMenu(ctx, `🎵 Lagu: ${judul}\n\nYouTube: https://www.youtube.com/results?search_query=${q}\nSpotify: https://open.spotify.com/search/${q}\n\nMau unduh audionya? Ketik /unduh link YouTube-nya.`);
});
bot.command('unduh', async (ctx) => {
  const link = ctx.message.text.split(' ')[1];
  if (!link) return replyMenu(ctx, 'Tulis link-nya, contoh:\n/unduh https://www.youtube.com/watch?v=xxxxx');
  await replyMenu(ctx, '📥 Lagi unduh audionya, tunggu sebentar ya...');
  // Cobalt API yang benar: /api/json, coba beberapa instance sampai ada yang berhasil
  const instances = ['https://api.cobalt.tools/api/json', 'https://co.api.cobalt.tools/api/json', 'https://api.cobalt.tools/'];
  for (const api of instances) {
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ url: link, downloadMode: 'audio', audioFormat: 'mp3' }) });
      const data = await res.json().catch(() => ({}));
      const audioUrl = data.url || data.picker?.[0]?.url;
      if (!audioUrl) continue;
      // Unduh audionya dulu ke bot, lalu kirim sebagai file audio langsung di Telegram
      const audioRes = await fetch(audioUrl);
      if (!audioRes.ok) continue;
      const buf = Buffer.from(await audioRes.arrayBuffer());
      if (buf.length < 1000 || buf.length > 45 * 1024 * 1024) continue;
      return ctx.replyWithAudio({ source: buf, filename: 'lagu.mp3' }, { caption: `🎵 Audio dari: ${link}` });
    } catch (e) { continue; }
  }
  const vid = (link.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/) || [])[1] || '';
  return replyMenu(ctx, `Belum bisa unduh audio ini langsung dari bot, karena YouTube memblokir unduh langsung.\n\n🎵 Convert ke MP3 di sini, pakai link videomu:\n${vid ? `• https://ytmp3.cc/en/convert?url=https://www.youtube.com/watch?v=${vid}\n• https://www.y2mate.com/youtube/${vid}\n• https://en.savefrom.net/1-youtube-video-downloader/?url=https://www.youtube.com/watch?v=${vid}` : link}\n\nBuka salah satu link itu, pilih MP3, lalu unduh audionya.`);
});
// ===== ANIME BROWSER — AniList (utama) + Jikan (cadangan) =====
// Watchmode hanya dipakai kalau WATCHMODE_API_KEY diisi di Railway Variables.
// Tanpa kunci itu, tombol Tonton menampilkan link resmi pencarian legal
// (AniList, MyAnimeList, YouTube, Crunchyroll/Netflix search) — bukan link
// streaming palsu, dan bot tidak mengklaim anime tersedia di suatu platform.
const animeCache = new Map();
const ANIME_FIELDS = `id title { romaji english native } coverImage { large } bannerImage averageScore startDate { year } genres episodes studios { nodes { name } } status description siteUrl`;
async function anilistQuery(query, variables) {
  const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error('AniList ' + res.status);
  const data = await res.json();
  if (data.errors) throw new Error(data.errors[0]?.message || 'AniList error');
  return data.data;
}
async function cariAnimeAnilist(kata, halaman = 1) {
  const d = await anilistQuery(`query ($s: String, $p: Int) { Page(page: $p, perPage: 5) { media(search: $s, type: ANIME, sort: SEARCH_MATCH) { ${ANIME_FIELDS} } } }`, { s: kata, p: halaman });
  return d.Page.media;
}
async function daftarAnimeAnilist(sort, halaman = 1, genre = null) {
  const d = await anilistQuery(`query ($p: Int, $sort: [MediaSort], $g: String) { Page(page: $p, perPage: 5) { media(type: ANIME, sort: $sort, genre: $g) { ${ANIME_FIELDS} } } }`, { p: halaman, sort: [sort], g: genre });
  return d.Page.media;
}
async function detailAnimeAnilist(id) {
  const d = await anilistQuery(`query ($id: Int) { Media(id: $id, type: ANIME) { ${ANIME_FIELDS} characters(perPage: 6, sort: ROLE) { edges { role node { name { full } image { medium } } } } recommendations(perPage: 5, sort: RATING_DESC) { nodes { mediaRecommendation { ${ANIME_FIELDS} } } } } }`, { id });
  return d.Media;
}
async function cariAnimeJikan(kata) {
  const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(kata)}&limit=5`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];
  const d = await res.json();
  return (d.data || []).map((a) => ({ id: a.mal_id, title: { romaji: a.title, english: a.title_english, native: a.title_japanese }, coverImage: { large: a.images?.jpg?.large_image_url }, averageScore: a.score ? Math.round(a.score * 10) : null, startDate: { year: a.year }, genres: (a.genres || []).map((g) => g.name), episodes: a.episodes, studios: { nodes: (a.studios || []).map((s) => ({ name: s.name })) }, status: a.status, description: a.synopsis, siteUrl: a.url, _jikan: true }));
}
const judulAnime = (m) => m.title?.english || m.title?.romaji || m.title?.native || 'Tanpa judul';
const sinopsisBersih = (m) => (m.description || 'Sinopsis tidak tersedia.').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').slice(0, 900);
function animeKeyboard(daftar, halaman, mode, kata = '') {
  const rows = daftar.map((m) => [{ text: `🎬 ${judulAnime(m)} (${m.startDate?.year || '?'}) ⭐${m.averageScore ? (m.averageScore / 10).toFixed(1) : '-'}`, callback_data: `anime_detail:${m.id}` }]);
  const nav = [];
  if (halaman > 1) nav.push({ text: '⬅️ Sebelumnya', callback_data: `anime_page:${mode}:${halaman - 1}:${encodeURIComponent(kata)}` });
  nav.push({ text: '➡️ Berikutnya', callback_data: `anime_page:${mode}:${halaman + 1}:${encodeURIComponent(kata)}` });
  rows.push(nav);
  rows.push([{ text: '🎬 Menu Anime', callback_data: 'anime_menu' }, { text: '🏠 Menu Utama', callback_data: 'anime_home' }]);
  return { inline_keyboard: rows };
}
async function kirimDaftarAnime(ctx, daftar, judul, halaman, mode, kata = '') {
  if (!daftar.length) { await replyMenu(ctx, `😕 Tidak ketemu anime untuk "${kata || judul}".\nCoba judul lain, contoh:\n/anime One Piece`); return; }
  const teks = `🎬 ${judul}\n\n` + daftar.map((m, i) => `${i + 1}. ${judulAnime(m)} (${m.startDate?.year || '?'})\n   ⭐ ${m.averageScore ? (m.averageScore / 10).toFixed(1) : '-'} • 📺 ${m.episodes || '?'} eps • ${m.status || '-'}\n   🎭 ${(m.genres || []).slice(0, 3).join(', ') || '-'}`).join('\n\n');
  const pertama = daftar[0];
  try {
    if (pertama.coverImage?.large) await ctx.replyWithPhoto({ url: pertama.coverImage.large }, { caption: teks, reply_markup: animeKeyboard(daftar, halaman, mode, kata) });
    else await ctx.reply(teks, { reply_markup: animeKeyboard(daftar, halaman, mode, kata) });
  } catch (e) { await ctx.reply(teks, { reply_markup: animeKeyboard(daftar, halaman, mode, kata) }); }
}
async function kirimDetailAnime(ctx, id, edit = false) {
  let m = null;
  try { m = await detailAnimeAnilist(Number(id)); } catch (e) {
    // Fallback Jikan (detail by MAL id tidak sama dengan AniList id, jadi cari ulang tidak bisa di sini)
    await replyMenu(ctx, 'Maaf, detail anime ini gagal dimuat dari AniList. Coba lagi nanti ya.');
    return;
  }
  if (!m) { await replyMenu(ctx, 'Anime tidak ditemukan.'); return; }
  const teks = `🎬 ${judulAnime(m)}\n${m.title?.native ? `(${m.title.native})\n` : ''}\n⭐ Rating: ${m.averageScore ? (m.averageScore / 10).toFixed(1) + ' / 10' : '-'}\n📅 Tahun: ${m.startDate?.year || '-'}\n🎭 Genre: ${(m.genres || []).join(', ') || '-'}\n📺 Episode: ${m.episodes || '-'}\n🏢 Studio: ${(m.studios?.nodes || []).map((s) => s.name).join(', ') || '-'}\n📌 Status: ${m.status || '-'}\n\n📖 SINOPSIS\n${sinopsisBersih(m)}`;
  const kb = { inline_keyboard: [
    [{ text: '▶️ Tonton Anime', callback_data: `anime_watch:${m.id}` }, { text: '🔗 Halaman Anime', url: m.siteUrl }],
    [{ text: '🎭 Karakter', callback_data: `anime_chars:${m.id}` }, { text: '❤️ Anime Serupa', callback_data: `anime_rec:${m.id}` }],
    [{ text: '↩️ Kembali', callback_data: 'anime_menu' }],
  ] };
  try {
    if (m.coverImage?.large) await ctx.replyWithPhoto({ url: m.coverImage.large }, { caption: teks.slice(0, 1024), reply_markup: kb });
    else await ctx.reply(teks, { reply_markup: kb });
  } catch (e) { await ctx.reply(teks, { reply_markup: kb }); }
}
function animeMenuKeyboard() {
  return { inline_keyboard: [
    [{ text: '🔎 Cari Anime', callback_data: 'anime_cari' }, { text: '🔥 Anime Populer', callback_data: 'anime_list:POPULARITY_DESC:1:' }],
    [{ text: '⭐ Rating Tertinggi', callback_data: 'anime_list:SCORE_DESC:1:' }, { text: '🆕 Anime Terbaru', callback_data: 'anime_list:START_DATE_DESC:1:' }],
    [{ text: '📅 Anime Upcoming', callback_data: 'anime_list:START_DATE:1:' }, { text: '🎭 Jelajahi Genre', callback_data: 'anime_genre' }],
    [{ text: '🎲 Anime Random', callback_data: 'anime_random' }, { text: '❤️ Rekomendasi Anime', callback_data: 'anime_list:SCORE_DESC:1:' }],
    [{ text: '🏠 Menu Utama', callback_data: 'anime_home' }],
  ] };
}
async function kirimMenuAnime(ctx) {
  await ctx.reply('🎬 MAX ANIME CENTER\n\nSelamat datang di pusat anime MAX BOT!\n\nPilih menunya:', { reply_markup: animeMenuKeyboard() });
}
bot.command('anime', async (ctx) => {
  const judul = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!judul) return kirimMenuAnime(ctx);
  await ctx.reply(`🔎 Sedang mencari anime "${judul}"...`);
  try {
    const daftar = await cariAnimeAnilist(judul, 1);
    return kirimDaftarAnime(ctx, daftar, `Hasil cari: ${judul}`, 1, 'search', judul);
  } catch (e) {
    const daftar = await cariAnimeJikan(judul);
    if (daftar.length) return kirimDaftarAnime(ctx, daftar, `Hasil cari: ${judul} (via Jikan)`, 1, 'search', judul);
    return replyMenu(ctx, `😕 Tidak ketemu anime "${judul}". Coba judul lain ya.`);
  }
});
bot.action('anime_menu', async (ctx) => { await ctx.answerCbQuery(); await kirimMenuAnime(ctx); });
bot.action('anime_home', async (ctx) => { await ctx.answerCbQuery(); await replyMenu(ctx, MENU_TEXT); });
bot.action('anime_cari', async (ctx) => { await ctx.answerCbQuery(); await ctx.reply('Tulis judul animenya, contoh:\n/anime One Piece\n/anime Jujutsu Kaisen'); });
bot.action('anime_genre', async (ctx) => {
  await ctx.answerCbQuery();
  const genres = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Mystery', 'Thriller'];
  await ctx.reply('🎭 Pilih genre:', { reply_markup: { inline_keyboard: genres.map((g) => [{ text: g, callback_data: `anime_genre:${g}` }]) } });
});
bot.action(/^anime_genre:(.+)$/, async (ctx) => {
  const genre = decodeURIComponent(ctx.match[1]);
  await ctx.answerCbQuery('Mencari ' + genre + '...');
  try { const daftar = await daftarAnimeAnilist('POPULARITY_DESC', 1, genre); return kirimDaftarAnime(ctx, daftar, `Genre: ${genre}`, 1, 'genre', genre); } catch (e) { return replyMenu(ctx, 'Gagal memuat genre ini, coba lagi ya.'); }
});
bot.action(/^anime_list:([^:]+):(\d+):(.*)$/, async (ctx) => {
  const sort = ctx.match[1]; const halaman = Number(ctx.match[2]);
  await ctx.answerCbQuery();
  const label = { POPULARITY_DESC: 'Anime Populer', SCORE_DESC: 'Anime Rating Tertinggi', START_DATE_DESC: 'Anime Terbaru', START_DATE: 'Anime Upcoming' }[sort] || 'Anime';
  try { const daftar = await daftarAnimeAnilist(sort, halaman); return kirimDaftarAnime(ctx, daftar, label, halaman, 'list:' + sort, ''); } catch (e) { return replyMenu(ctx, 'Gagal memuat daftar anime, coba lagi ya.'); }
});
bot.action(/^anime_page:([^:]+):(\d+):(.*)$/, async (ctx) => {
  const mode = ctx.match[1]; const halaman = Number(ctx.match[2]); const kata = decodeURIComponent(ctx.match[3] || '');
  await ctx.answerCbQuery();
  try {
    if (mode === 'search') { const daftar = await cariAnimeAnilist(kata, halaman); return kirimDaftarAnime(ctx, daftar, `Hasil cari: ${kata}`, halaman, 'search', kata); }
    if (mode === 'genre') { const daftar = await daftarAnimeAnilist('POPULARITY_DESC', halaman, kata); return kirimDaftarAnime(ctx, daftar, `Genre: ${kata}`, halaman, 'genre', kata); }
    if (mode.startsWith('list:')) { const daftar = await daftarAnimeAnilist(mode.slice(5), halaman); return kirimDaftarAnime(ctx, daftar, 'Anime', halaman, mode, ''); }
  } catch (e) { return replyMenu(ctx, 'Gagal memuat halaman ini, coba lagi ya.'); }
});
bot.action(/^anime_detail:(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await kirimDetailAnime(ctx, ctx.match[1]); });
bot.action('anime_random', async (ctx) => {
  await ctx.answerCbQuery('Mengacak anime...');
  try {
    const res = await fetch('https://api.jikan.moe/v4/random/anime', { signal: AbortSignal.timeout(12000) });
    const d = await res.json();
    const a = d.data;
    if (!a) throw new Error('no random');
    await ctx.replyWithPhoto({ url: a.images.jpg.large_image_url }, { caption: `🎲 Anime Random\n\n🎬 ${a.title}\n⭐ ${a.score || '-'} • 📺 ${a.episodes || '?'} eps\n🎭 ${(a.genres || []).map((g) => g.name).join(', ')}\n\n${(a.synopsis || '').slice(0, 500)}`, reply_markup: { inline_keyboard: [[{ text: '🔗 Halaman Anime', url: a.url }], [{ text: '🎲 Acak Lagi', callback_data: 'anime_random' }, { text: '🎬 Menu Anime', callback_data: 'anime_menu' }]] } });
  } catch (e) { return replyMenu(ctx, 'Gagal mengambil anime random, coba lagi ya.'); }
});
bot.action(/^anime_chars:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  try {
    const m = await detailAnimeAnilist(Number(ctx.match[1]));
    const chars = (m.characters?.edges || []).map((e) => `• ${e.node.name.full} (${e.role})`).join('\n') || 'Karakter tidak tersedia.';
    await ctx.reply(`🎭 Karakter — ${judulAnime(m)}\n\n${chars}`);
  } catch (e) { await replyMenu(ctx, 'Gagal memuat karakter, coba lagi ya.'); }
});
bot.action(/^anime_rec:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  try {
    const m = await detailAnimeAnilist(Number(ctx.match[1]));
    const rec = (m.recommendations?.nodes || []).map((n) => n.mediaRecommendation).filter(Boolean);
    if (!rec.length) return replyMenu(ctx, 'Belum ada rekomendasi untuk anime ini.');
    return kirimDaftarAnime(ctx, rec, `❤️ Anime Serupa — ${judulAnime(m)}`, 1, 'search', judulAnime(m));
  } catch (e) { await replyMenu(ctx, 'Gagal memuat rekomendasi, coba lagi ya.'); }
});
bot.action(/^anime_watch:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  let m = null;
  try { m = await detailAnimeAnilist(Number(ctx.match[1])); } catch (e) {}
  const judul = m ? judulAnime(m) : 'anime ini';
  const q = encodeURIComponent(judul);
  // Watchmode hanya kalau kunci API tersedia
  if (process.env.WATCHMODE_API_KEY) {
    try {
      const s = await fetch(`https://api.watchmode.com/v1/search/?apiKey=${process.env.WATCHMODE_API_KEY}&search_field=name&search_value=${q}`, { signal: AbortSignal.timeout(12000) });
      const sd = await s.json();
      const hit = (sd.title_results || [])[0];
      if (hit) {
        const src = await fetch(`https://api.watchmode.com/v1/title/${hit.id}/sources/?apiKey=${process.env.WATCHMODE_API_KEY}&regions=ID`, { signal: AbortSignal.timeout(12000) });
        const sources = await src.json();
        const idSources = (sources || []).filter((x) => x.region === 'ID');
        if (idSources.length) {
          const teks = `▶️ TEMPAT MENONTON\n\nAnime: ${judul}\nWilayah: Indonesia (ID)\n\n` + idSources.slice(0, 8).map((x, i) => `${i + 1}. ${x.name} — ${x.type} (${x.format || ''})`).join('\n');
          const kb = { inline_keyboard: idSources.slice(0, 8).map((x) => [{ text: `▶️ ${x.name}`, url: x.web_url }]) };
          return ctx.reply(teks, { reply_markup: kb });
        }
      }
    } catch (e) {}
  }
  await ctx.reply(`▶️ TEMPAT MENONTON\n\nAnime: ${judul}\n\nLink streaming resmi belum terverifikasi untuk wilayah Indonesia. Cek langsung di layanan legal ini:\n\n🔗 AniList: ${m?.siteUrl || 'https://anilist.co/search/anime?search=' + q}\n🔗 MyAnimeList: https://myanimelist.net/anime.php?q=${q}\n▶️ YouTube (Muse Asia / trailer): https://www.youtube.com/results?search_query=${q}+episode+full+Muse+Asia\n▶️ Crunchyroll: https://www.crunchyroll.com/search?q=${q}\n▶️ Netflix: https://www.netflix.com/search?q=${q}\n\nBot tidak membuat link streaming palsu dan tidak mengarahkan ke situs bajakan.`);
});
bot.command('jodoh', (ctx) => {
  const names = ctx.message.text.split(' ').slice(1);
  if (names.length < 2) return replyMenu(ctx, 'Tulis dua nama, contoh:\n/jodoh Farel Puja');
  const persen = Math.floor(Math.random() * 41) + 60;
  const msg = persen >= 90 ? 'Cocok banget, gas jadian!' : persen >= 75 ? 'Cocok nih, lanjut PDKT!' : 'Hmm, masih perlu PDKT dulu nih.';
  return replyMenu(ctx, `💘 Jodoh: ${names.join(' ❤️ ')}\n\nKecocokan: ${persen}%\n${msg}\n\nIni cuma buat seru-seruan saja ya.`);
});
// ===== /gambar — pencarian gambar asli, kirim foto langsung =====
// Penyedia (tanpa kunci, gratis):
//  1. Openverse (api.openverse.org) — gambar CC, URL langsung, ada sumber/lisensi
//  2. Wikimedia Commons — cadangan
// Kalau kunci API tersedia di Railway Variables, dipakai dulu (lebih akurat):
//  PEXELS_API_KEY, PIXABAY_API_KEY, UNSPLASH_ACCESS_KEY
const gambarCache = new Map(); // kata -> { at, hasil: [{url, sumber, judul}] }
const gambarState = new Map(); // userId -> { kata, halaman, hasil }
async function cariGambarOpenverse(kata, halaman = 1) {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(kata)}&page_size=10&page=${halaman}&license_type=commercial`;
  const res = await fetch(url, { headers: { 'User-Agent': 'MAX-BOT/1.0' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).map((r) => ({ url: r.url, sumber: r.foreign_landing_url ? `Openverse (${new URL(r.foreign_landing_url).hostname})` : 'Openverse', judul: r.title || '' })).filter((r) => r.url && /^https?:\/\//.test(r.url));
}
async function cariGambarWikimedia(kata, halaman = 1) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(kata)}%20filetype:bitmap&gsrnamespace=6&gsrlimit=10&gsroffset=${(halaman - 1) * 10}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1280`;
  const res = await fetch(url, { headers: { 'User-Agent': 'MAX-BOT/1.0' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) return [];
  const data = await res.json();
  const pages = Object.values(data.query?.pages || {});
  return pages.filter((p) => p.imageinfo?.[0]?.mime?.startsWith('image/')).map((p) => ({ url: p.imageinfo[0].thumburl || p.imageinfo[0].url, sumber: 'Wikimedia Commons', judul: p.title || '' }));
}
async function cariGambarBerbayar(kata) {
  // Dipakai hanya kalau kunci API sudah diisi di Railway Variables.
  if (process.env.PEXELS_API_KEY) {
    try {
      const res = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(kata)}&per_page=10`, { headers: { Authorization: process.env.PEXELS_API_KEY }, signal: AbortSignal.timeout(10000) });
      if (res.ok) { const d = await res.json(); return (d.photos || []).map((p) => ({ url: p.src.large, sumber: 'Pexels', judul: p.alt || '' })); }
    } catch (e) {}
  }
  if (process.env.PIXABAY_API_KEY) {
    try {
      const res = await fetch(`https://pixabay.com/api/?key=${process.env.PIXABAY_API_KEY}&q=${encodeURIComponent(kata)}&image_type=photo&per_page=10`, { signal: AbortSignal.timeout(10000) });
      if (res.ok) { const d = await res.json(); return (d.hits || []).map((h) => ({ url: h.largeImageURL, sumber: 'Pixabay', judul: h.tags || '' })); }
    } catch (e) {}
  }
  if (process.env.UNSPLASH_ACCESS_KEY) {
    try {
      const res = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(kata)}&per_page=10`, { headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` }, signal: AbortSignal.timeout(10000) });
      if (res.ok) { const d = await res.json(); return (d.results || []).map((p) => ({ url: p.urls.regular, sumber: 'Unsplash', judul: p.alt_description || '' })); }
    } catch (e) {}
  }
  return [];
}
async function cariGambar(kata, halaman = 1) {
  const cacheKey = kata.toLowerCase() + '|' + halaman;
  const cached = gambarCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.hasil;
  let hasil = await cariGambarBerbayar(kata);
  if (!hasil.length) hasil = await cariGambarOpenverse(kata, halaman);
  if (!hasil.length) hasil = await cariGambarWikimedia(kata, halaman);
  // Validasi: hanya URL gambar, dedupe, buang yang jelas bukan gambar
  const seen = new Set();
  hasil = hasil.filter((r) => {
    if (!r.url || seen.has(r.url)) return false;
    if (!/\.(jpe?g|png|webp|gif)(\?|$)/i.test(r.url) && !/images\.pexels\.com|images\.unsplash\.com|upload\.wikimedia\.org|live\.staticflickr\.com|images\.openverse\.org/i.test(r.url)) return false;
    seen.add(r.url); return true;
  }).slice(0, 5);
  gambarCache.set(cacheKey, { at: Date.now(), hasil });
  return hasil;
}
async function kirimGambar(ctx, kata, halaman = 1) {
  const hasil = await cariGambar(kata, halaman);
  if (!hasil.length) {
    await replyMenu(ctx, `😕 Tidak ketemu gambar untuk "${kata}".\nCoba kata lain, contoh:\n/gambar kucing lucu\n/gambar sunset anime`);
    return;
  }
  gambarState.set(ctx.from.id, { kata, halaman, hasil });
  // Kirim sebagai album (media group) max 5 foto, foto pertama bawa caption
  const media = hasil.map((r, i) => ({ type: 'photo', media: r.url, caption: i === 0 ? `🖼️ HASIL PENCARIAN GAMBAR\n\nKata kunci: ${kata}\n📌 Sumber: ${r.sumber}` : undefined }));
  try {
    await ctx.replyWithMediaGroup(media);
  } catch (e) {
    // Album gagal (satu URL bermasalah) — kirim satu per satu, lewati yang gagal
    let terkirim = 0;
    for (const [i, r] of hasil.entries()) {
      try {
        await ctx.replyWithPhoto({ url: r.url }, { caption: i === 0 ? `🖼️ HASIL PENCARIAN GAMBAR\n\nKata kunci: ${kata}\n📌 Sumber: ${r.sumber}` : `📌 Sumber: ${r.sumber}` });
        terkirim++;
      } catch (err) { continue; }
    }
    if (!terkirim) { await replyMenu(ctx, `😕 Gambar untuk "${kata}" gagal dikirim, server gambarnya tidak bisa diakses. Coba kata lain ya.`); return; }
  }
  await ctx.reply('Mau lanjut?', { reply_markup: { inline_keyboard: [[{ text: '🔄 Cari Lagi', callback_data: 'gambar_lagi' }, { text: '➡️ Gambar Selanjutnya', callback_data: 'gambar_next' }], [{ text: '🔎 Pencarian Baru', callback_data: 'gambar_baru' }]] } });
}
bot.command('gambar', async (ctx) => {
  const kata = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!kata) return replyMenu(ctx, 'Tulis katanya, contoh:\n/gambar kucing lucu\n/gambar anime sad\n/gambar sunset anime');
  await ctx.reply(`🔎 Sedang mencari gambar "${kata}"...`);
  await kirimGambar(ctx, kata, 1);
});
bot.action('gambar_lagi', async (ctx) => {
  const st = gambarState.get(ctx.from.id);
  if (!st) return ctx.answerCbQuery('Ketik /gambar kata dulu ya.');
  await ctx.answerCbQuery('Mencari lagi...');
  await kirimGambar(ctx, st.kata, st.halaman + 1);
});
bot.action('gambar_next', async (ctx) => {
  const st = gambarState.get(ctx.from.id);
  if (!st) return ctx.answerCbQuery('Ketik /gambar kata dulu ya.');
  await ctx.answerCbQuery('Gambar selanjutnya...');
  await kirimGambar(ctx, st.kata, st.halaman + 1);
});
bot.action('gambar_baru', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.reply('Tulis pencarian barumu, contoh:\n/gambar kucing lucu');
});
bot.command('stiker', async (ctx) => {
  const photo = ctx.message.reply_to_message?.photo;
  if (!photo) return replyMenu(ctx, 'Balas sebuah foto dengan /stiker, nanti aku ubah jadi stiker langsung.');
  await replyMenu(ctx, 'Lagi ubah fotomu jadi stiker, tunggu sebentar ya...');
  try {
    // Unduh foto, ubah jadi WEBP 512x512 (format stiker Telegram), lalu kirim sebagai stiker
    const fileId = photo[photo.length - 1].file_id;
    const fileLink = await ctx.telegram.getFileLink(fileId);
    const res = await fetch(fileLink.href);
    const buf = Buffer.from(await res.arrayBuffer());
    const sharp = require('sharp');
    const webp = await sharp(buf).resize(512, 512, { fit: 'inside' }).webp().toBuffer();
    await ctx.replyWithSticker({ source: webp, filename: 'stiker.webp' });
    return;
  } catch (e) {
    console.error('Gagal buat stiker:', e.message);
    return replyMenu(ctx, 'Maaf, fotonya gagal diubah jadi stiker. Coba foto lain ya.');
  }
});
// ===== SMART TOOLS — dipindah dari smart-tools-bot ke MAX BOT =====
// Yang jalan di sini (tanpa Redis/Supabase/ffmpeg): teks, QR, gambar (sharp),
// info PDF. /mp3, /videomp3 dan /transcribe belum bisa di MAX BOT karena
// butuh ffmpeg dan kunci OpenAI di server — bot akan bilang begitu.
const TOOLS_TEXT = `🛠️ SMART TOOLS

📝 Teks (tulis setelah perintah):
/upper teks — JADI HURUF BESAR
/lower teks — jadi huruf kecil
/titlecase teks — Jadi Huruf Kapital Setiap Kata
/wordcount teks — hitung kata & karakter
/json {"a":1} — rapikan JSON

🔳 QR:
/qr teks — buat gambar QR dari teks/link

🖼️ Gambar (balas foto dengan perintah):
/compress — kompres foto jadi JPG kecil
/resize 800 — ubah lebar foto (angka = lebar px)
/png — ubah foto jadi PNG
/webp — ubah foto jadi WEBP

🎵 Audio (balas voice/audio/video):
/mp3 — ubah jadi file MP3
/videomp3 — ambil audio dari video jadi MP3

📄 PDF (balas file PDF):
/pdfinfo — jumlah halaman & info PDF

🎵 Transkrip suara belum tersedia di MAX BOT:
/transcribe butuh kunci OpenAI di server.`;
async function unduhFotoBalasan(ctx) {
  const photo = ctx.message.reply_to_message?.photo;
  if (!photo) return null;
  const fileId = photo[photo.length - 1].file_id;
  const fileLink = await ctx.telegram.getFileLink(fileId);
  const res = await fetch(fileLink.href);
  return Buffer.from(await res.arrayBuffer());
}
bot.hears('🛠️ Tools', (ctx) => replyMenu(ctx, TOOLS_TEXT));
bot.command('tools', (ctx) => replyMenu(ctx, TOOLS_TEXT));
bot.command('upper', (ctx) => { const t = ctx.message.text.replace(/^\/upper(@\w+)?\s*/i, ''); if (!t) return replyMenu(ctx, 'Contoh:\n/upper halo dunia'); return replyMenu(ctx, t.toUpperCase()); });
bot.command('lower', (ctx) => { const t = ctx.message.text.replace(/^\/lower(@\w+)?\s*/i, ''); if (!t) return replyMenu(ctx, 'Contoh:\n/lower HALO DUNIA'); return replyMenu(ctx, t.toLowerCase()); });
bot.command('titlecase', (ctx) => { const t = ctx.message.text.replace(/^\/titlecase(@\w+)?\s*/i, ''); if (!t) return replyMenu(ctx, 'Contoh:\n/titlecase halo dunia'); return replyMenu(ctx, t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())); });
bot.command('wordcount', (ctx) => { const t = ctx.message.text.replace(/^\/wordcount(@\w+)?\s*/i, ''); if (!t) return replyMenu(ctx, 'Contoh:\n/wordcount halo dunia yang indah'); const kata = t.trim().split(/\s+/).length; return replyMenu(ctx, `📝 Wordcount\n\nKata: ${kata}\nKarakter: ${t.length}\nKarakter (tanpa spasi): ${t.replace(/\s/g, '').length}`); });
bot.command('json', (ctx) => { const t = ctx.message.text.replace(/^\/json(@\w+)?\s*/i, ''); if (!t) return replyMenu(ctx, 'Contoh:\n/json {"a":1,"b":2}'); try { return replyMenu(ctx, '```json\n' + JSON.stringify(JSON.parse(t), null, 2).slice(0, 3500) + '\n```'); } catch (e) { return replyMenu(ctx, 'JSON-nya tidak valid. Coba cek lagi ya.'); } });
bot.command('qr', async (ctx) => {
  const t = ctx.message.text.replace(/^\/qr(@\w+)?\s*/i, '').trim();
  if (!t) return replyMenu(ctx, 'Contoh:\n/qr https://miyoo-store.vercel.app');
  try {
    const QRCode = require('qrcode');
    const buf = await QRCode.toBuffer(t, { width: 512, margin: 2 });
    await ctx.replyWithPhoto({ source: buf, filename: 'qr.png' }, { caption: `🔳 QR untuk:\n${t}` });
  } catch (e) { return replyMenu(ctx, 'Gagal membuat QR, coba teks lain ya.'); }
});
bot.command('compress', async (ctx) => {
  const buf = await unduhFotoBalasan(ctx).catch(() => null);
  if (!buf) return replyMenu(ctx, 'Balas sebuah foto dengan /compress.');
  try { const out = await sharp(buf).jpeg({ quality: 60 }).toBuffer(); await ctx.replyWithPhoto({ source: out, filename: 'compress.jpg' }, { caption: `🗜️ Foto dikompres: ${(buf.length / 1024).toFixed(0)} KB → ${(out.length / 1024).toFixed(0)} KB` }); } catch (e) { return replyMenu(ctx, 'Gagal kompres foto, coba foto lain ya.'); }
});
bot.command('resize', async (ctx) => {
  const lebar = parseInt((ctx.message.text.match(/\d+/) || ['800'])[0], 10);
  const buf = await unduhFotoBalasan(ctx).catch(() => null);
  if (!buf) return replyMenu(ctx, 'Balas sebuah foto dengan /resize, contoh:\n/resize 800');
  try { const out = await sharp(buf).resize(lebar).jpeg({ quality: 85 }).toBuffer(); await ctx.replyWithPhoto({ source: out, filename: 'resize.jpg' }, { caption: `📐 Foto diubah ke lebar ${lebar}px` }); } catch (e) { return replyMenu(ctx, 'Gagal resize foto, coba foto lain ya.'); }
});
bot.command('png', async (ctx) => {
  const buf = await unduhFotoBalasan(ctx).catch(() => null);
  if (!buf) return replyMenu(ctx, 'Balas sebuah foto dengan /png.');
  try { const out = await sharp(buf).png().toBuffer(); await ctx.replyWithDocument({ source: out, filename: 'gambar.png' }, { caption: '🖼️ Foto diubah ke PNG' }); } catch (e) { return replyMenu(ctx, 'Gagal ubah ke PNG, coba foto lain ya.'); }
});
bot.command('webp', async (ctx) => {
  const buf = await unduhFotoBalasan(ctx).catch(() => null);
  if (!buf) return replyMenu(ctx, 'Balas sebuah foto dengan /webp.');
  try { const out = await sharp(buf).webp({ quality: 85 }).toBuffer(); await ctx.replyWithDocument({ source: out, filename: 'gambar.webp' }, { caption: '🖼️ Foto diubah ke WEBP' }); } catch (e) { return replyMenu(ctx, 'Gagal ubah ke WEBP, coba foto lain ya.'); }
});
bot.command('pdfinfo', async (ctx) => {
  const doc = ctx.message.reply_to_message?.document;
  if (!doc || !/pdf/i.test(doc.mime_type || '') && !/\.pdf$/i.test(doc.file_name || '')) return replyMenu(ctx, 'Balas sebuah file PDF dengan /pdfinfo.');
  try {
    const fileLink = await ctx.telegram.getFileLink(doc.file_id);
    const res = await fetch(fileLink.href);
    const buf = Buffer.from(await res.arrayBuffer());
    const { PDFDocument } = require('pdf-lib');
    const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
    const info = `📄 Info PDF\n\nNama: ${doc.file_name || '-'}\nHalaman: ${pdf.getPageCount()}\nUkuran: ${(buf.length / 1024).toFixed(0)} KB\nJudul: ${pdf.getTitle() || '-'}\nPenulis: ${pdf.getAuthor() || '-'}`;
    return replyMenu(ctx, info);
  } catch (e) { return replyMenu(ctx, 'Gagal membaca PDF, coba file lain ya.'); }
});
// Konversi audio/video jadi MP3 pakai ffmpeg (Dockerfile sudah install ffmpeg)
async function ubahJadiMp3(ctx, file) {
  if (!file) return replyMenu(ctx, 'Balas voice, audio, atau video dengan perintah ini.');
  if ((file.file_size || 0) > 18 * 1024 * 1024) return replyMenu(ctx, 'Filenya terlalu besar (maksimal 18 MB).');
  await replyMenu(ctx, '🎵 Lagi ubah jadi MP3, tunggu sebentar ya...');
  const ext = (file.mime_type || '').includes('ogg') ? 'ogg' : (file.mime_type || '').includes('mp4') || file.file_name?.endsWith('.mp4') ? 'mp4' : (file.file_name?.split('.').pop() || 'bin');
  const id = Date.now().toString(36);
  const input = path.join(os.tmpdir(), `maxbot-in-${id}.${ext}`);
  const output = path.join(os.tmpdir(), `maxbot-out-${id}.mp3`);
  try {
    const fileLink = await ctx.telegram.getFileLink(file.file_id);
    const res = await fetch(fileLink.href);
    fs.writeFileSync(input, Buffer.from(await res.arrayBuffer()));
    await new Promise((resolve, reject) => {
      const p = spawn('ffmpeg', ['-y', '-i', input, '-vn', '-codec:a', 'libmp3lame', '-q:a', '4', output]);
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code))));
    });
    await ctx.replyWithAudio({ source: fs.createReadStream(output), filename: 'audio.mp3' }, { caption: '🎵 Sudah jadi MP3!' });
  } catch (e) {
    console.error('Gagal ubah MP3:', e.message);
    await replyMenu(ctx, 'Maaf, gagal ubah jadi MP3. Coba file lain ya.');
  } finally {
    [input, output].forEach((f) => { try { fs.unlinkSync(f); } catch (e) {} });
  }
}
bot.command('mp3', async (ctx) => {
  const m = ctx.message.reply_to_message;
  await ubahJadiMp3(ctx, m?.voice || m?.audio || m?.video);
});
bot.command('videomp3', async (ctx) => {
  const m = ctx.message.reply_to_message;
  await ubahJadiMp3(ctx, m?.video || m?.audio || m?.voice);
});
bot.command('transcribe', (ctx) => replyMenu(ctx, 'Fitur transkrip suara belum tersedia di MAX BOT, karena butuh kunci OpenAI di server. Yang sudah bisa: /tools untuk lihat daftar tools yang jalan.'));
bot.command('quotes', (ctx) => {
  const quotes = ['Jangan menyerah, hari ini mungkin berat, tapi besok bisa lebih baik.', 'Sedikit demi sedikit, lama-lama menjadi bukit.', 'Belanja boleh, tapi ingat tabungan juga ya.', 'Gagal itu bukan akhir, itu awal dari cerita yang lebih keren.', 'Kamu lebih kuat dari yang kamu kira, boss.', 'Mimpi tidak akan tercapai kalau cuma dipikirin, gas kerjain.', 'Hari ini capek, besok bangga. Tetap jalan.', 'Jangan bandingkan dirimu dengan orang lain, kamu punya jalan sendiri.', 'Santai saja, semua ada waktunya.', 'Kecil-kecil jadi besar, yang penting konsisten.', 'Kalau lelah, istirahat. Kalau menyerah, jangan.', 'Kamu tidak harus sempurna, cukup terus bergerak.', 'Rezeki tidak akan tertukar, tenang saja.', 'Jangan takut mulai dari nol, semua orang pernah di sana.', 'Hari yang baik dimulai dari pikiran yang baik.', 'Kamu pantas dapat yang terbaik, jangan terima yang biasa saja.', 'Senyum dulu, masalah belakangan.', 'Fokus ke proses, hasil akan mengikuti.', 'Jangan lupa bersyukur, hari ini kamu masih bisa berjuang.', 'Max percaya sama kamu, boss.'];
  return replyMenu(ctx, quotes[Math.floor(Math.random() * quotes.length)]);
});
bot.command('max', async (ctx) => {
  const text = ctx.message.text.replace('/max', '').trim();
  if (!text) return replyMenu(ctx, 'Yo, boss, ada apa nih? Ketik /max pesanmu, contoh:\n/max halo');
  return replyMenu(ctx, await askMax(text));
});
bot.command('rp', async (ctx) => {
  const text = ctx.message.text.replace('/rp', '').trim();
  if (!text) return replyMenu(ctx, 'Mau RP apa? Contoh:\n/rp kamu jadi pacarku yang manja\n/rp kita lagi di pantai pas senja\nKetik stop kalau mau keluar dari RP.');
  return replyMenu(ctx, await askMax('Roleplay: ' + text + ' (masuk ke peran ini, jawab sebagai karakter di RP, pakai *aksi*, jangan keluar dari peran)'));
});
bot.command('saran', async (ctx) => {
  const text = ctx.message.text.replace('/saran', '').trim();
  if (!text) return replyMenu(ctx, 'Tulis saranmu, contoh:\n/saran tambahin fitur tebak lagu dong');
  if (ADMIN_ID) { try { await bot.telegram.sendMessage(ADMIN_ID, `💡 Saran baru dari ${ctx.from.first_name || ctx.from.username || ctx.from.id}:\n${text}`); } catch (e) {} }
  return replyMenu(ctx, '✅ Saranmu sudah dikirim ke Owner. Makasih, boss!');
});
bot.command('ganggu', async (ctx) => {
  const text = ctx.message.text.replace('/ganggu', '').trim() || 'Halo, boss!';
  if (ADMIN_ID) { try { await bot.telegram.sendMessage(ADMIN_ID, `🔔 Ada yang ganggu kamu nih, boss!\nDari: ${ctx.from.first_name || ctx.from.username || ctx.from.id}\nPesan: ${text}`); } catch (e) {} }
  return replyMenu(ctx, '✅ Sudah digangguin Owner-nya! Tunggu dia balas ya.');
});

// Tombol panel
bot.hears('🛍️ Produk', (ctx) => replyMenu(ctx, `🛍️ Produk MIYOO STORE\n\n${PRODUCTS.map(productLine).join('\n\n')}`));
bot.hears('Produk', (ctx) => replyMenu(ctx, `🛍️ Produk MIYOO STORE\n\n${PRODUCTS.map(productLine).join('\n\n')}`));
bot.hears('💰 Harga', (ctx) => replyMenu(ctx, `💰 Harga\n\n${PRODUCTS.map((p, i) => `${i + 1}. ${p.name} — ${fmtRp(p.price)}`).join('\n')}`));
bot.hears('Harga', (ctx) => replyMenu(ctx, `💰 Harga\n\n${PRODUCTS.map((p, i) => `${i + 1}. ${p.name} — ${fmtRp(p.price)}`).join('\n')}`));
bot.hears('🛒 Order', (ctx) => replyMenu(ctx, '🛒 Cara Order\n\nKetik /produk, lalu /beli 1, atau order langsung di web:\n' + STORE_URL));
bot.hears('Order', (ctx) => replyMenu(ctx, '🛒 Cara Order\n\nKetik /produk, lalu /beli 1, atau order langsung di web:\n' + STORE_URL));
bot.hears('📦 Cek Pesanan', (ctx) => replyMenu(ctx, '📦 Cek Pesanan\n\nKetik kode pesananmu seperti ini:\n/cek MYO-20261208-XXXXXX'));
bot.hears('Cek Pesanan', (ctx) => replyMenu(ctx, '📦 Cek Pesanan\n\nKetik kode pesananmu seperti ini:\n/cek MYO-20261208-XXXXXX'));
bot.hears('💳 Bayar', (ctx) => replyMenu(ctx, `💳 Cara Bayar\n\nHubungi Owner di WhatsApp:\n${OWNER_WA_LINK}`));
bot.hears('Bayar', (ctx) => replyMenu(ctx, `💳 Cara Bayar\n\nHubungi Owner di WhatsApp:\n${OWNER_WA_LINK}`));
bot.hears('💬 CS', (ctx) => { csState.set(ctx.from.id, true); return replyMenu(ctx, `💬 Customer Service\n\nTulis keluhan atau pertanyaanmu dalam format ini:\n\nNama: (namamu)\nKode pesanan: (kalau ada, kalau tidak ada tulis -)\nPesan: (keluhan / pertanyaanmu)\n\nContoh:\nNama: Farel\nKode pesanan: -\nPesan: Kak, cara bayarnya gimana ya?\n\nTulis pesanmu di chat ini, nanti langsung diteruskan ke Owner.`); });
bot.hears('CS', (ctx) => { csState.set(ctx.from.id, true); return replyMenu(ctx, `💬 Customer Service\n\nTulis keluhan atau pertanyaanmu dalam format ini:\n\nNama: (namamu)\nKode pesanan: (kalau ada, kalau tidak ada tulis -)\nPesan: (keluhan / pertanyaanmu)\n\nTulis pesanmu di chat ini, nanti langsung diteruskan ke Owner.`); });
bot.hears('🎵 Lagu', (ctx) => replyMenu(ctx, 'Tulis judul lagunya, contoh:\n/lagu bunga maaf'));
bot.hears('🎬 Anime', (ctx) => kirimMenuAnime(ctx));

// Alur beli lewat chat (nama -> email -> WhatsApp)
bot.on('text', async (ctx, next) => {
  // Pesan grup: anti-flood + XP saja, Max tidak ikut ngobrol di grup.
  // Perintah (awalan /) harus diteruskan ke handler perintah di bawah,
  // kalau tidak /setup, /dashboard, dan perintah grup lain tidak akan jalan.
  if (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup') {
    await groupMessage(ctx);
    if (ctx.message.text.startsWith('/')) return next();
    return;
  }
  if (isAdmin(ctx)) saveOwnerId(ctx.from.id);
  // Pesan CS: teruskan langsung ke Owner, tanpa tampilkan username Owner
  if (csState.get(ctx.from.id)) {
    csState.delete(ctx.from.id);
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return next();
    const ok = await forwardCs(ctx, text);
    return replyMenu(ctx, ok ? '✅ Pesanmu sudah dikirim ke Owner. Tunggu balasannya ya.' : 'Maaf, pesanmu belum bisa dikirim ke Owner sekarang. Owner belum pernah /start bot ini, jadi bot belum tahu ID chat Owner. Minta Owner buka bot ini dan ketik /start sekali, lalu coba /cs lagi ya.');
  }
  // Jam 1 pagi: kalau orang masih kirim pesan, Max suruh tidur
  const hour = new Date().getHours();
  if (hour >= 1 && hour < 5) {
    await ctx.reply('Udah jam 1, tidur sana, jangan main terus! MAX BOT mau tidur dulu, kamu juga tidur ya. Besok main lagi, boss.');
  }
  const st = orderState.get(ctx.from.id);
  if (st) {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) { orderState.delete(ctx.from.id); return next(); }
    if (st.step === 'nama') { st.nama = text; st.step = 'email'; return replyMenu(ctx, `Halo ${text}! Sekarang tulis emailmu:`); }
    if (st.step === 'email') { st.email = text; st.step = 'wa'; return replyMenu(ctx, 'Terakhir, tulis nomor WhatsApp-mu (contoh: 0815xxxx):'); }
    if (st.step === 'wa') {
      st.wa = text; orderState.delete(ctx.from.id);
      const p = st.product;
      try {
        const res = await fetch(`${STORE_URL}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ product_id: p.id, customer_name: st.nama, customer_email: st.email, whatsapp: st.wa, payment_method: 'bank_transfer', qty: 1 }) });
        const data = await res.json().catch(() => ({}));
        const kode = data.code || data.order_code || '';
        if (kode) return replyMenu(ctx, `✅ Pesananmu berhasil dibuat!\n\n${p.emoji} ${p.name} — ${fmtRp(p.price)}\nKode pesanan: ${kode}\nNama: ${st.nama}\n\nSimpan kode itu, lalu ketik /bayar untuk info pembayaran.\nCek status: /cek ${kode}\nLihat: ${STORE_URL}/orders/${kode}`);
      } catch (e) {}
      return replyMenu(ctx, `✅ Pesananmu dicatat!\n\n${p.emoji} ${p.name} — ${fmtRp(p.price)}\nNama: ${st.nama}\nEmail: ${st.email}\nWhatsApp: ${st.wa}\n\nUntuk kode pesanan & pembayaran, hubungi Owner di WhatsApp:\n${OWNER_WA_LINK}`);
    }
    return next();
  }
  // Ngobrol bebas sama Max (bukan perintah)
  if (!ctx.message.text.startsWith('/')) {
    return replyMenu(ctx, await askMax(ctx.message.text));
  }
  return next();
});

// ===== COMMUNITY OS — fitur grup, dipindah ke MAX BOT =====
// Moderasi grup (warn/mute/ban), rules, welcome, anti-flood, XP, leaderboard,
// panel owner & broadcast. Data grup disimpan di Supabase — butuh
// SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY di Railway Variables.
// Tanpa itu, perintah grup membalas bahwa Supabase belum dikonfigurasi.
const { createClient } = require('@supabase/supabase-js');
const supa = (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const OWNER_IDS = new Set((process.env.OWNER_IDS || '').split(',').map((v) => Number(v.trim())).filter(Number.isSafeInteger));
const isBotOwner = (ctx) => OWNER_IDS.has(ctx.from.id) || isAdmin(ctx);
const argTeks = (ctx) => ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim();
const isGrup = (ctx) => ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup');
const butuhSupa = (ctx) => { if (!supa) { ctx.reply('Fitur grup belum aktif: Supabase belum dikonfigurasi di server bot.'); return true; } return false; };
async function ensureGroup(ctx) {
  if (!supa || !isGrup(ctx)) return;
  try {
    await supa.from('groups').upsert({ chat_id: ctx.chat.id, title: ctx.chat.title || null, type: ctx.chat.type, updated_at: new Date().toISOString() }, { onConflict: 'chat_id' });
    await supa.from('group_settings').upsert({ chat_id: ctx.chat.id }, { onConflict: 'chat_id', ignoreDuplicates: true });
  } catch (e) { console.error('group bootstrap gagal:', e.message); }
}
async function hasGroupPerm(ctx, userId, perm) {
  if (isBotOwner(ctx)) return true;
  if (!isGrup(ctx)) return false;
  try {
    const m = await ctx.telegram.getChatMember(ctx.chat.id, userId);
    if (m.status === 'creator' || m.status === 'administrator') return true;
  } catch (e) {}
  if (!supa) return false;
  const { data } = await supa.from('group_moderators').select('permissions').eq('chat_id', ctx.chat.id).eq('user_id', userId).maybeSingle();
  return !!data && (data.permissions || []).includes(perm);
}
async function logMod(chatId, actorId, targetId, action, reason) {
  if (!supa) return;
  const { error } = await supa.from('moderation_logs').insert({ chat_id: chatId, actor_id: actorId, target_id: targetId, action, reason: reason || null });
  if (error) console.error('moderation log error:', error.message);
}
const floodMap = new Map();
async function groupMessage(ctx) {
  await ensureGroup(ctx);
  if (!ctx.from || ctx.from.is_bot) return;
  // Anti-flood: >5 pesan dalam 8 detik -> hapus pesan + mute 60 detik
  const key = `${ctx.chat.id}:${ctx.from.id}`;
  const now = Date.now();
  const arr = (floodMap.get(key) || []).filter((t) => now - t < 8000);
  arr.push(now); floodMap.set(key, arr);
  if (supa) {
    const { data: settings } = await supa.from('group_settings').select('antiflood_enabled,antiflood_limit,xp_enabled').eq('chat_id', ctx.chat.id).maybeSingle();
    if (settings?.antiflood_enabled && arr.length > (settings.antiflood_limit ?? 5)) {
      try {
        const role = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
        if (role.status !== 'administrator' && role.status !== 'creator') {
          await ctx.deleteMessage().catch(() => {});
          await ctx.telegram.restrictChatMember(ctx.chat.id, ctx.from.id, { can_send_messages: false }, { until_date: Math.floor(Date.now() / 1000) + 60 });
          await logMod(ctx.chat.id, null, ctx.from.id, 'antiflood-mute', 'Melebihi batas pesan');
        }
      } catch (e) {}
    }
    // XP: +5 tiap pesan (min. jeda 60 detik), level dari sqrt(xp/100)+1
    if (settings?.xp_enabled !== false && ctx.message.text && !ctx.message.text.startsWith('/')) {
      const nowD = new Date();
      const { data: old } = await supa.from('member_xp').select('xp,level,message_count,last_xp_at').eq('chat_id', ctx.chat.id).eq('user_id', ctx.from.id).maybeSingle();
      const last = old?.last_xp_at ? new Date(old.last_xp_at).getTime() : 0;
      const award = nowD.getTime() - last > 60000 ? 5 : 0;
      const xp = (old?.xp ?? 0) + award;
      const level = Math.floor(Math.sqrt(xp / 100)) + 1;
      await supa.from('members').upsert({ chat_id: ctx.chat.id, user_id: ctx.from.id, username: ctx.from.username || null, first_name: ctx.from.first_name, last_name: ctx.from.last_name || null, last_seen_at: nowD.toISOString() }, { onConflict: 'chat_id,user_id' });
      await supa.from('member_xp').upsert({ chat_id: ctx.chat.id, user_id: ctx.from.id, xp, level, message_count: (old?.message_count ?? 0) + 1, last_xp_at: award ? nowD.toISOString() : old?.last_xp_at || null }, { onConflict: 'chat_id,user_id' });
    }
  }
}
bot.command('myid', (ctx) => ctx.reply(`Telegram ID kamu: ${ctx.from?.id ?? 'tidak tersedia'}`));
bot.command('setup', async (ctx) => {
  if (!isGrup(ctx)) return ctx.reply('Perintah ini dipakai di dalam grup.');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Hanya admin grup atau owner bot yang dapat menjalankan setup.');
  await ensureGroup(ctx);
  return ctx.reply('Selamat datang di COMMUNITY OS. Buka /dashboard untuk mengatur fitur grup.');
});
bot.command('dashboard', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!isGrup(ctx)) return ctx.reply('Gunakan dashboard di dalam grup.');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Dashboard hanya untuk admin grup atau owner bot.');
  const { data: group } = await supa.from('groups').select('title').eq('chat_id', ctx.chat.id).maybeSingle();
  const { data: settings } = await supa.from('group_settings').select('*').eq('chat_id', ctx.chat.id).maybeSingle();
  const { count } = await supa.from('members').select('*', { count: 'exact', head: true }).eq('chat_id', ctx.chat.id);
  await ctx.reply(`⚙️ DASHBOARD\nGrup: ${group?.title ?? ctx.chat.id}\nAnggota tercatat: ${count ?? 0}\nWelcome: ${settings?.welcome_enabled ? 'ON' : 'OFF'}\nAnti-flood: ${settings?.antiflood_enabled ? 'ON' : 'OFF'}\nXP: ${settings?.xp_enabled ? 'ON' : 'OFF'}`, { reply_markup: { inline_keyboard: [
    [{ text: 'Welcome ON/OFF', callback_data: 'toggle:welcome' }],
    [{ text: 'Anti-flood ON/OFF', callback_data: 'toggle:antiflood' }],
    [{ text: 'XP ON/OFF', callback_data: 'toggle:xp' }],
    [{ text: 'Lihat modul', callback_data: 'show:modules' }],
  ] } });
});
bot.command('modules', (ctx) => ctx.reply('📦 MODUL COMMUNITY OS\n🛡 Protection — aktif\n👋 Welcome — tersedia\n👥 Social & XP — tersedia\n🎮 Games — kerangka siap dikembangkan\n📅 Utility — kerangka siap dikembangkan\n🤖 AI — perlu provider API\n🛍 Marketplace — perlu konfigurasi bisnis\n📊 Analytics — dasar tersedia\n⚙️ Automation — queue tersedia'));
bot.command('profile', async (ctx) => {
  if (butuhSupa(ctx)) return;
  const { data } = await supa.from('member_xp').select('xp,level,message_count').eq('chat_id', ctx.chat.id).eq('user_id', ctx.from.id).maybeSingle();
  const xp = data?.xp ?? 0;
  const level = data?.level ?? 1;
  const xpAwal = 100 * (level - 1) * (level - 1);
  const xpTarget = 100 * level * level;
  const persen = Math.min(100, Math.round(((xp - xpAwal) / Math.max(1, xpTarget - xpAwal)) * 100));
  const bar = '▰'.repeat(Math.round(persen / 10)) + '▱'.repeat(10 - Math.round(persen / 10));
  const gelar = level >= 10 ? '👑 LEGEND' : level >= 5 ? '💎 ELITE' : level >= 3 ? '🔥 PRO' : '🌱 NEWBIE';
  const { count } = await supa.from('member_xp').select('*', { count: 'exact', head: true }).eq('chat_id', ctx.chat.id).gt('xp', xp);
  const peringkat = (count ?? 0) + 1;
  await ctx.reply(`👤 ${ctx.from.first_name}\n${gelar}\n⭐ Level: ${level}\n🏅 Peringkat: #${peringkat}\n⚡ XP: ${xp} / ${xpTarget}\n${bar} ${persen}%\n💬 Pesan: ${data?.message_count ?? 0}`);
});
bot.command('rank', async (ctx) => {
  if (butuhSupa(ctx)) return;
  const { data, error } = await supa.from('member_xp').select('user_id,xp,level').eq('chat_id', ctx.chat.id).order('xp', { ascending: false }).limit(10);
  if (error || !data?.length) return ctx.reply('Belum ada data leaderboard.');
  const simbolRank = ['🥇', '🥈', '🥉', '✦', '◆', '▲', '●', '★', '✧', '○'];
  const ids = data.map((m) => m.user_id);
  const { data: anggota } = await supa.from('members').select('user_id,first_name').eq('chat_id', ctx.chat.id).in('user_id', ids);
  const nama = Object.fromEntries((anggota || []).map((a) => [a.user_id, a.first_name]));
  await ctx.reply('🏆 LEADERBOARD GRUP\n' + data.map((m, i) => `${simbolRank[i] || '•'} ${nama[m.user_id] || ('ID ' + m.user_id)} — ⚡ ${m.xp} XP · ⭐ Lv.${m.level}`).join('\n'));
});
bot.command('rules', async (ctx) => {
  if (butuhSupa(ctx)) return;
  const { data } = await supa.from('group_settings').select('rules').eq('chat_id', ctx.chat.id).maybeSingle();
  await ctx.reply(data?.rules || 'Peraturan grup belum diatur. Admin dapat mengaturnya melalui /setrules.');
});
bot.command('setrules', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Hanya admin grup atau owner bot yang dapat mengatur rules.');
  const rules = argTeks(ctx);
  if (!rules) return ctx.reply('Format: /setrules tulis peraturan grup di sini');
  const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, rules, updated_at: new Date().toISOString() });
  await ctx.reply(error ? 'Gagal menyimpan rules.' : '✅ Peraturan grup berhasil diperbarui.');
});
bot.command('setwelcome', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const v = argTeks(ctx).toLowerCase();
  if (!['on', 'off'].includes(v)) return ctx.reply('Format: /setwelcome on atau /setwelcome off');
  await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, welcome_enabled: v === 'on' });
  await ctx.reply(`Welcome ${v === 'on' ? 'diaktifkan' : 'dinonaktifkan'}.`);
});
// Atur kata-kata sambutan grup. Tulis {nama} di mana nama anggota baru mau muncul.
// Contoh: /setwelcometeks Halo {nama}, selamat datang di grup ini! Jangan lupa baca /rules ya.
bot.command('setwelcometeks', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const teks = argTeks(ctx);
  if (!teks) {
    const { data } = await supa.from('group_settings').select('welcome_message').eq('chat_id', ctx.chat.id).maybeSingle();
    return ctx.reply(data?.welcome_message ? `Teks welcome sekarang:\n${data.welcome_message}\n\nUntuk mengganti: /setwelcometeks tulis teks baru di sini (pakai {nama} untuk nama anggota).` : 'Teks welcome belum diatur, masih pakai teks bawaan.\n\nAtur dengan: /setwelcometeks Halo {nama}, selamat datang di grup ini!');
  }
  if (teks.toLowerCase() === 'hapus') {
    const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, welcome_message: null });
    return ctx.reply(error ? 'Gagal menghapus teks welcome.' : '✅ Teks welcome dihapus, kembali ke teks bawaan.');
  }
  const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, welcome_message: teks });
  await ctx.reply(error ? 'Gagal menyimpan teks welcome.' : '✅ Teks welcome berhasil disimpan. Anggota baru akan disambut dengan teks itu.');
});
// Atur gambar sambutan grup: balas (reply) sebuah foto dengan /setwelcomegambar,
// atau kirim foto dengan caption /setwelcomegambar. Gambar akan dikirim bersama
// teks welcome setiap ada anggota baru. /setwelcomegambar hapus untuk menghapusnya.
bot.command('setwelcomegambar', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const arg = (ctx.message.caption || ctx.message.text || '').replace(/^\/\w+(@\w+)?\s*/i, '').trim();
  if (arg.toLowerCase() === 'hapus') {
    const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, welcome_image_file_id: null });
    return ctx.reply(error ? 'Gagal menghapus gambar welcome.' : '✅ Gambar welcome dihapus, sambutan kembali tanpa gambar.');
  }
  const foto = ctx.message.reply_to_message?.photo || ctx.message.photo;
  if (!foto || !foto.length) {
    const { data } = await supa.from('group_settings').select('welcome_image_file_id').eq('chat_id', ctx.chat.id).maybeSingle();
    return ctx.reply(data?.welcome_image_file_id ? 'Gambar welcome sudah terpasang. Untuk mengganti, balas foto baru dengan /setwelcomegambar. Untuk menghapus: /setwelcomegambar hapus' : 'Belum ada gambar welcome.\n\nCaranya: kirim foto ke grup, lalu balas foto itu dengan /setwelcomegambar. Atau kirim foto dengan caption /setwelcomegambar.');
  }
  const fileId = foto[foto.length - 1].file_id;
  const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, welcome_image_file_id: fileId });
  await ctx.reply(error ? 'Gagal menyimpan gambar welcome.' : '✅ Gambar welcome berhasil disimpan. Anggota baru akan disambut dengan gambar ini + teks welcome.');
});
bot.command('setantiflood', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const v = argTeks(ctx).toLowerCase();
  if (!['on', 'off'].includes(v)) return ctx.reply('Format: /setantiflood on atau /setantiflood off');
  await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, antiflood_enabled: v === 'on' });
  await ctx.reply(`Anti-flood ${v === 'on' ? 'diaktifkan' : 'dinonaktifkan'}.`);
});
bot.command('setxp', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const v = argTeks(ctx).toLowerCase();
  if (!['on', 'off'].includes(v)) return ctx.reply('Format: /setxp on atau /setxp off');
  await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, xp_enabled: v === 'on' });
  await ctx.reply(`XP ${v === 'on' ? 'diaktifkan' : 'dinonaktifkan'}.`);
});
bot.command('modadd', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Hanya admin grup yang dapat menambahkan moderator.');
  const userId = Number(argTeks(ctx).split(/\s+/)[0]);
  if (!Number.isSafeInteger(userId)) return ctx.reply('Format: /modadd USER_ID');
  const { error } = await supa.from('group_moderators').upsert({ chat_id: ctx.chat.id, user_id: userId, granted_by: ctx.from.id, permissions: ['group.members.moderate'] });
  await ctx.reply(error ? 'Gagal menambahkan moderator.' : `Moderator ${userId} ditambahkan dengan izin moderasi anggota.`);
});
bot.command('modremove', async (ctx) => {
  if (butuhSupa(ctx)) return;
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.reply('Tidak memiliki izin.');
  const userId = Number(argTeks(ctx));
  if (!Number.isSafeInteger(userId)) return ctx.reply('Format: /modremove USER_ID');
  await supa.from('group_moderators').delete().eq('chat_id', ctx.chat.id).eq('user_id', userId);
  await ctx.reply('Moderator dihapus dari grup ini.');
});
bot.command('warn', async (ctx) => {
  if (butuhSupa(ctx)) return;
  const target = ctx.message.reply_to_message?.from;
  if (!target) return ctx.reply('Balas pesan anggota yang ingin diberi warning. Contoh: reply pesan lalu /warn alasan');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.members.moderate')) return ctx.reply('Kamu tidak memiliki izin moderasi.');
  const reason = argTeks(ctx) || 'Tidak ada alasan';
  const { error } = await supa.from('warnings').insert({ chat_id: ctx.chat.id, user_id: target.id, moderator_id: ctx.from.id, reason });
  if (error) return ctx.reply('Gagal menyimpan warning.');
  const { count } = await supa.from('warnings').select('*', { count: 'exact', head: true }).eq('chat_id', ctx.chat.id).eq('user_id', target.id);
  await logMod(ctx.chat.id, ctx.from.id, target.id, 'warn', reason);
  await ctx.reply(`⚠️ Warning diberikan kepada ${target.first_name}. Total warning: ${count ?? 1}.`);
});
bot.command('mute', async (ctx) => {
  const target = ctx.message.reply_to_message?.from;
  if (!target) return ctx.reply('Reply pesan target lalu /mute 10m [alasan].');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.members.moderate')) return ctx.reply('Tidak memiliki izin.');
  const match = /^(\d+)(m|h|d)?(?:\s+(.+))?$/i.exec(argTeks(ctx));
  if (!match) return ctx.reply('Format: /mute 10m alasan');
  const amount = Number(match[1]); const unit = (match[2] || 'm').toLowerCase();
  const seconds = amount * (unit === 'h' ? 3600 : unit === 'd' ? 86400 : 60);
  if (seconds < 60 || seconds > 2592000) return ctx.reply('Durasi harus 1 menit sampai 30 hari.');
  try {
    await ctx.telegram.restrictChatMember(ctx.chat.id, target.id, { can_send_messages: false, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false, can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false }, { until_date: Math.floor(Date.now() / 1000) + seconds });
    await logMod(ctx.chat.id, ctx.from.id, target.id, 'mute', match[3] || '');
    await ctx.reply(`🔇 ${target.first_name} dibisukan selama ${match[1]}${unit}.`);
  } catch (e) { await ctx.reply('Gagal mute. Pastikan bot admin dan punya izin Restrict Members.'); }
});
bot.command('unmute', async (ctx) => {
  const target = ctx.message.reply_to_message?.from;
  if (!target) return ctx.reply('Reply pesan target lalu /unmute.');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.members.moderate')) return ctx.reply('Tidak memiliki izin.');
  try {
    await ctx.telegram.restrictChatMember(ctx.chat.id, target.id, { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_video_notes: true, can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true, can_add_web_page_previews: true });
    await logMod(ctx.chat.id, ctx.from.id, target.id, 'unmute');
    await ctx.reply(`🔊 ${target.first_name} dapat mengirim pesan kembali.`);
  } catch (e) { await ctx.reply('Gagal unmute. Periksa izin bot.'); }
});
bot.command('ban', async (ctx) => {
  const target = ctx.message.reply_to_message?.from;
  if (!target) return ctx.reply('Reply pesan target lalu /ban [alasan].');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.members.moderate')) return ctx.reply('Tidak memiliki izin.');
  try {
    await ctx.telegram.banChatMember(ctx.chat.id, target.id);
    await logMod(ctx.chat.id, ctx.from.id, target.id, 'ban', argTeks(ctx));
    await ctx.reply(`⛔ ${target.first_name} dikeluarkan dari grup.`);
  } catch (e) { await ctx.reply('Gagal ban. Pastikan bot memiliki izin Ban Users.'); }
});
bot.command('unban', async (ctx) => {
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.members.moderate')) return ctx.reply('Tidak memiliki izin.');
  const id = Number(argTeks(ctx));
  if (!Number.isSafeInteger(id)) return ctx.reply('Format: /unban TELEGRAM_USER_ID');
  try {
    await ctx.telegram.unbanChatMember(ctx.chat.id, id, { only_if_banned: true });
    await logMod(ctx.chat.id, ctx.from.id, id, 'unban');
    await ctx.reply('Pengguna berhasil di-unban.');
  } catch (e) { await ctx.reply('Gagal unban.'); }
});
bot.command('owner', async (ctx) => {
  if (!isBotOwner(ctx)) return ctx.reply('Perintah ini khusus owner bot.');
  if (butuhSupa(ctx)) return;
  const { count } = await supa.from('groups').select('*', { count: 'exact', head: true });
  await ctx.reply(`👑 OWNER CONTROL CENTER\nGrup terdaftar: ${count ?? 0}\n\n/ownerstats — statistik\n/broadcast — pengumuman ke semua grup`, { reply_markup: { inline_keyboard: [[{ text: 'Refresh statistik', callback_data: 'owner:stats' }]] } });
});
bot.command('ownerstats', async (ctx) => {
  if (!isBotOwner(ctx)) return ctx.reply('Khusus owner bot.');
  if (butuhSupa(ctx)) return;
  const { count: groups } = await supa.from('groups').select('*', { count: 'exact', head: true });
  const { count: members } = await supa.from('members').select('*', { count: 'exact', head: true });
  await ctx.reply(`📊 GLOBAL STATS\nGrup: ${groups ?? 0}\nAnggota tercatat: ${members ?? 0}`);
});
bot.command('broadcast', async (ctx) => {
  if (!isBotOwner(ctx)) return ctx.reply('Khusus owner bot.');
  if (butuhSupa(ctx)) return;
  const message = argTeks(ctx);
  if (!message) return ctx.reply('Format: /broadcast pesan pengumuman');
  const { data, error } = await supa.from('groups').select('chat_id');
  if (error || !data) return ctx.reply('Tidak bisa mengambil daftar grup.');
  let sent = 0, failed = 0;
  for (const row of data) {
    try { await ctx.telegram.sendMessage(Number(row.chat_id), `📢 PENGUMUMAN OWNER\n\n${message}`); sent++; } catch (e) { failed++; }
  }
  await ctx.reply(`Broadcast selesai. Berhasil: ${sent}, gagal: ${failed}.`);
});
bot.action(/^toggle:(welcome|antiflood|xp)$/, async (ctx) => {
  if (!supa) return ctx.answerCbQuery('Supabase belum dikonfigurasi.');
  if (!await hasGroupPerm(ctx, ctx.from.id, 'group.settings.manage')) return ctx.answerCbQuery('Akses ditolak.', true);
  const key = ctx.match[1];
  const column = key === 'welcome' ? 'welcome_enabled' : key === 'antiflood' ? 'antiflood_enabled' : 'xp_enabled';
  const { data } = await supa.from('group_settings').select(column).eq('chat_id', ctx.chat.id).maybeSingle();
  const nextVal = !data?.[column];
  const { error } = await supa.from('group_settings').upsert({ chat_id: ctx.chat.id, [column]: nextVal });
  await ctx.answerCbQuery(error ? 'Gagal menyimpan.' : `Berhasil: ${nextVal ? 'ON' : 'OFF'}`);
});
bot.action('show:modules', async (ctx) => { await ctx.answerCbQuery(); await ctx.reply('Modul: Protection, Welcome, Social/XP, Games, Utility, Confession, AI, Marketplace, Media, Analytics, Automation, Admin.'); });
bot.action('owner:stats', async (ctx) => {
  if (!isBotOwner(ctx)) return ctx.answerCbQuery('Akses ditolak.', true);
  if (!supa) return ctx.answerCbQuery('Supabase belum dikonfigurasi.', true);
  const { count } = await supa.from('groups').select('*', { count: 'exact', head: true });
  await ctx.answerCbQuery(`Grup terdaftar: ${count ?? 0}`, true);
});
bot.on('new_chat_members', async (ctx) => {
  if (!supa || !isGrup(ctx)) return;
  const { data: settings } = await supa.from('group_settings').select('welcome_enabled, welcome_message, welcome_image_file_id').eq('chat_id', ctx.chat.id).maybeSingle();
  if (settings?.welcome_enabled === false) return;
  for (const member of ctx.message.new_chat_members) {
    if (member.is_bot) continue;
    await supa.from('members').upsert({ chat_id: ctx.chat.id, user_id: member.id, username: member.username || null, first_name: member.first_name, last_name: member.last_name || null, last_seen_at: new Date().toISOString() }, { onConflict: 'chat_id,user_id' });
    await supa.from('member_xp').upsert({ chat_id: ctx.chat.id, user_id: member.id }, { onConflict: 'chat_id,user_id', ignoreDuplicates: true });
    const teks = (settings?.welcome_message || `🎉 Selamat datang, {nama}!\nSilakan baca /rules dan kenali komunitas ini.`).split('{nama}').join(member.first_name);
    // Pesan 1: gambar welcome + teks grup (yang disetting admin).
    if (settings?.welcome_image_file_id) {
      try { await ctx.replyWithPhoto(settings.welcome_image_file_id, { caption: teks }); }
      catch (e) { console.error('gagal kirim foto welcome:', e.message); await ctx.reply(teks); }
    } else {
      await ctx.reply(teks);
    }
    // Pesan 2: foto profil anggota + kartu rank-nya.
    const { data: xpRow } = await supa.from('member_xp').select('xp,level').eq('chat_id', ctx.chat.id).eq('user_id', member.id).maybeSingle();
    const xpAnggota = xpRow?.xp ?? 0;
    const levelAnggota = xpRow?.level ?? 1;
    const { count: diAtas } = await supa.from('member_xp').select('*', { count: 'exact', head: true }).eq('chat_id', ctx.chat.id).gt('xp', xpAnggota);
    const peringkatAnggota = (diAtas ?? 0) + 1;
    const gelarAnggota = levelAnggota >= 10 ? '👑 LEGEND' : levelAnggota >= 5 ? '💎 ELITE' : levelAnggota >= 3 ? '🔥 PRO' : '🌱 NEWBIE';
    const kartu = `👤 ${member.first_name}\n${gelarAnggota}\n⭐ Level: ${levelAnggota}\n🏅 Peringkat: #${peringkatAnggota}\n⚡ XP: ${xpAnggota}`;
    let fotoProfil = null;
    try {
      const foto = await ctx.telegram.getUserProfilePhotos(member.id, { limit: 1 });
      if (foto?.total_count > 0) {
        const ukuran = foto.photos[0];
        fotoProfil = ukuran[ukuran.length - 1].file_id;
      }
    } catch (e) { console.error('gagal ambil foto profil:', e.message); }
    if (fotoProfil) {
      try { await ctx.replyWithPhoto(fotoProfil, { caption: kartu }); } catch (e) { console.error('gagal kirim foto profil:', e.message); await ctx.reply(kartu); }
    } else {
      await ctx.reply(kartu);
    }
  }
});
bot.on('left_chat_member', async (ctx) => {
  if (!supa || !isGrup(ctx)) return;
  const { data } = await supa.from('group_settings').select('goodbye_enabled').eq('chat_id', ctx.chat.id).maybeSingle();
  if (data?.goodbye_enabled) await ctx.reply(`Sampai jumpa, ${ctx.message.left_chat_member.first_name}!`);
});

// 409 Conflict terjadi kalau instance lama masih polling saat deployment baru mulai.
// Launch tidak di-await, supaya log online langsung tercetak dan retry 409 tetap jalan.
console.log('Bot Telegram MIYOO STORE online!');
// Menu perintah Telegram (tombol Menu di kiri bawah chat) — semua kata kunci bot.
bot.telegram.setMyCommands([
  { command: 'start', description: 'Mulai MAX BOT' },
  { command: 'menu', description: 'Lihat semua menu' },
  { command: 'produk', description: 'Daftar produk MIYOO STORE' },
  { command: 'harga', description: 'Daftar harga produk' },
  { command: 'beli', description: 'Beli produk (contoh: /beli 1)' },
  { command: 'cek', description: 'Cek pesanan (contoh: /cek KODE)' },
  { command: 'bayar', description: 'Cara bayar' },
  { command: 'cs', description: 'Customer service' },
  { command: 'lagu', description: 'Cari lagu (contoh: /lagu judul)' },
  { command: 'unduh', description: 'Unduh audio dari link' },
  { command: 'anime', description: 'Cari anime (contoh: /anime One Piece)' },
  { command: 'gambar', description: 'Cari gambar (contoh: /gambar kucing)' },
  { command: 'stiker', description: 'Ubah foto jadi stiker' },
  { command: 'quotes', description: 'Kata motivasi acak' },
  { command: 'jodoh', description: 'Cek jodoh (contoh: /jodoh nama1 nama2)' },
  { command: 'rp', description: 'Roleplay sama Max' },
  { command: 'max', description: 'Ngobrol sama Max' },
  { command: 'tools', description: 'Smart Tools: teks, QR, gambar, PDF, MP3' },
  { command: 'upper', description: 'Ubah teks JADI HURUF BESAR' },
  { command: 'lower', description: 'Ubah teks jadi huruf kecil' },
  { command: 'titlecase', description: 'Ubah teks Jadi Huruf Kapital' },
  { command: 'wordcount', description: 'Hitung kata & karakter' },
  { command: 'json', description: 'Rapikan JSON' },
  { command: 'qr', description: 'Buat gambar QR dari teks/link' },
  { command: 'compress', description: 'Kompres foto (balas foto)' },
  { command: 'resize', description: 'Ubah lebar foto (balas foto)' },
  { command: 'png', description: 'Ubah foto jadi PNG (balas foto)' },
  { command: 'webp', description: 'Ubah foto jadi WEBP (balas foto)' },
  { command: 'pdfinfo', description: 'Info file PDF (balas PDF)' },
  { command: 'mp3', description: 'Ubah voice/audio/video jadi MP3' },
  { command: 'videomp3', description: 'Ambil audio video jadi MP3' },
  { command: 'myid', description: 'Lihat Telegram ID kamu' },
  { command: 'setup', description: 'Setup grup (admin grup)' },
  { command: 'dashboard', description: 'Dashboard grup (admin grup)' },
  { command: 'rules', description: 'Peraturan grup' },
  { command: 'setrules', description: 'Atur peraturan grup' },
  { command: 'setwelcome', description: 'Atur welcome on/off' },
  { command: 'setwelcometeks', description: 'Atur kata-kata sambutan grup' },
  { command: 'setwelcomegambar', description: 'Atur gambar sambutan grup' },
  { command: 'setantiflood', description: 'Atur anti-flood on/off' },
  { command: 'setxp', description: 'Atur XP on/off' },
  { command: 'warn', description: 'Beri warning (balas pesan target)' },
  { command: 'mute', description: 'Bisukan anggota (balas pesan target)' },
  { command: 'unmute', description: 'Buka mute anggota' },
  { command: 'ban', description: 'Keluarkan anggota (balas pesan target)' },
  { command: 'unban', description: 'Buka blokir anggota' },
  { command: 'modadd', description: 'Tambah moderator grup' },
  { command: 'modremove', description: 'Hapus moderator grup' },
  { command: 'profile', description: 'Profil & XP anggota' },
  { command: 'rank', description: 'Leaderboard grup' },
  { command: 'owner', description: 'Panel owner bot' },
  { command: 'ownerstats', description: 'Statistik global bot' },
  { command: 'broadcast', description: 'Pengumuman ke semua grup' },
]).catch((e) => console.log('Gagal set menu perintah:', e.message));
const tryLaunch = (attempt) => {
  bot.launch({ dropPendingUpdates: true }).catch((e) => {
    console.log('Launch gagal (coba ' + attempt + '/5):', e.message);
    if (attempt < 5) setTimeout(() => tryLaunch(attempt + 1), 5000);
  });
};
tryLaunch(1);
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
