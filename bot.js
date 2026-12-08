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
