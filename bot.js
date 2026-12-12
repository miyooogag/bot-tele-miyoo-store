// MAX BOT — @miyoooy_bot — v2 final
// Bot buat main-main, seru-seruan, dan santai. Bukan fokus belanja.
// Gambar sambutan: welcome.jpg (MAX BOT, 16:9, lebar), teks sambutan
// dikirim di bawah gambar sebagai teks terpisah, bukan di dalam gambar.
// Token JANGAN dikirim di chat, tempel di Railway Variables TELEGRAM_BOT_TOKEN.
// AI Max sudah dihapus — Max hanya menjawab lewat perintah dan tombol menu.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const crypto = require('crypto');
const { Telegraf, Markup } = require('telegraf');
const sharp = require('sharp');
const uniqueTag = require('./unique-tag');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('Isi TELEGRAM_BOT_TOKEN dulu.'); process.exit(1); }

const STORE_URL = 'https://miyoo-store.vercel.app';
const MINI_STORE_URL = 'https://beast-store-ruddy.vercel.app/mini-store.html';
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

// ===== PRICELIST BEAST STORE — parser + state owner =====
// Parser murni (tanpa DB) supaya bisa dites terpisah. Menerima format rapi
// (★ Produk / ◆ Varian — Rp1.500) dan format simpel (Produk | Varian | 1500).
const PRICELIST_WAIT_MS = 15 * 60 * 1000;
const PRICELIST_PENDING_MS = 15 * 60 * 1000;
const pricelistWaiting = new Map(); // userId -> { expiresAt }
const pricelistPending = new Map(); // token -> { ownerId, products, duplicates, expiresAt }
const pricelistKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

function parsePricelistPrice(raw) {
  let s = String(raw || '').trim().toLowerCase().replace(/^rp\.?\s*/, '').replace(/\s+/g, '');
  if (!s) return null;
  let multiplier = 1;
  const suffix = s.match(/(rb|k)$/);
  if (suffix) {
    multiplier = 1000;
    s = s.slice(0, -suffix[1].length);
    if (!/^\d+(?:[.,]\d+)?$/.test(s)) return null;
    const value = Number(s.replace(',', '.')) * multiplier;
    return Number.isInteger(value) && value > 0 && value <= 100000000 ? value : null;
  }
  let value = null;
  if (/^\d+$/.test(s)) value = Number(s);
  else if (/^\d{1,3}(?:[.,]\d{3})+$/.test(s)) value = Number(s.replace(/[.,]/g, ''));
  else if (/^\d+[.,]0+$/.test(s)) value = Number(s.split(/[.,]/)[0]);
  if (value === null || !Number.isInteger(value) || value <= 0 || value > 100000000) return null;
  return value;
}

function parsePricelist(text) {
  const errors = [];
  const products = [];
  const productMap = new Map();
  let current = null;
  let duplicates = 0;
  let variantCount = 0;
  let inOrderSection = false;
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1200) errors.push('Pricelist terlalu panjang (maksimal 1200 baris).');

  const validName = (name, label, lineNo, max) => {
    if (!name) { errors.push(`Baris ${lineNo}: nama ${label} kosong.`); return false; }
    if (name.length > max) { errors.push(`Baris ${lineNo}: nama ${label} terlalu panjang (maksimal ${max} karakter).`); return false; }
    if (/[\u0000-\u001f\u007f]/.test(name)) { errors.push(`Baris ${lineNo}: nama ${label} mengandung karakter tidak valid.`); return false; }
    return true;
  };
  const getProduct = (rawName, lineNo) => {
    const name = String(rawName || '').trim();
    if (!validName(name, 'produk', lineNo, 80)) return null;
    if (pricelistKey(name) === '__stats__') { errors.push(`Baris ${lineNo}: nama produk __stats__ tidak boleh dipakai.`); return null; }
    const key = pricelistKey(name);
    if (productMap.has(key)) return productMap.get(key);
    if (products.length >= 60) { errors.push('Terlalu banyak produk (maksimal 60 produk sekali simpan).'); return null; }
    const product = { name, variants: [], variantMap: new Map() };
    products.push(product);
    productMap.set(key, product);
    return product;
  };
  const addVariant = (product, rawName, rawPrice, lineNo) => {
    if (!product) return;
    const name = String(rawName || '').trim();
    if (!validName(name, 'varian', lineNo, 120)) return;
    const price = parsePricelistPrice(rawPrice);
    if (price === null) { errors.push(`Baris ${lineNo}: harga varian "${name}" tidak terbaca.`); return; }
    const key = pricelistKey(name);
    if (product.variantMap.has(key)) {
      const existing = product.variantMap.get(key);
      existing.name = name;
      existing.price = price;
      duplicates += 1;
      return;
    }
    if (product.variants.length >= 40) { errors.push(`Produk "${product.name}" terlalu banyak varian (maksimal 40).`); return; }
    if (variantCount >= 300) { errors.push('Terlalu banyak varian (maksimal 300 varian sekali simpan).'); return; }
    const variant = { name, price };
    product.variants.push(variant);
    product.variantMap.set(key, variant);
    variantCount += 1;
  };
  const isCategoryLine = (line) => /^(?:🎬|🎨|🎵|📚|🤖|🛠️|🛠|◆)\s*(?:APK\s+.+|LAINNYA|JASA)$/i.test(line);
  const isDecorativeLine = (line) => {
    const upper = line.toUpperCase();
    return /^[⚡★◆═━\-_▓▒░\s]+$/.test(line)
      || upper.includes('PRICELIST BEAST STORE')
      || upper.includes('TRUSTED SELLER')
      || upper.includes('NO RIBET')
      || upper === '★ APK PREMIUM • BERGARANSI ★'
      || upper === 'APK PREMIUM • BERGARANSI'
      || upper === '⚔ GAS ORDER ⚔'
      || upper === 'GAS ORDER';
  };

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line) return;
    if (inOrderSection) return;
    if (/CARA ORDER/i.test(line)) { inOrderSection = true; return; }
    if (isCategoryLine(line) || isDecorativeLine(line)) return;

    if (line.includes('|')) {
      const parts = line.split('|').map((part) => part.trim());
      if (parts.length !== 3) { errors.push(`Baris ${lineNo}: format pipa harus "Nama Produk | Nama Varian | Harga".`); return; }
      const product = getProduct(parts[0], lineNo);
      current = product;
      addVariant(product, parts[1], parts[2], lineNo);
      return;
    }
    if (line.startsWith('★')) {
      const name = line.replace(/^★\s*/, '').replace(/\s*★$/, '').trim();
      current = getProduct(name, lineNo);
      return;
    }
    if (line.startsWith('◆')) {
      if (!current) { errors.push(`Baris ${lineNo}: baris varian muncul sebelum nama produk.`); return; }
      const match = line.match(/^◆\s*(.+)\s*[—-]\s*(Rp\.?\s*[\d.,]+(?:\s*(?:rb|k))?|\d+(?:[.,]\d+)?\s*(?:rb|k)?)$/i);
      if (!match) { errors.push(`Baris ${lineNo}: format varian/harga tidak terbaca.`); return; }
      addVariant(current, match[1], match[2], lineNo);
      return;
    }
    errors.push(`Baris ${lineNo}: baris tidak dikenali: "${line.slice(0, 80)}"`);
  });

  for (const product of products) {
    if (!product.variants.length) errors.push(`Produk "${product.name}" belum punya varian.`);
  }
  if (!products.length) errors.push('Belum ada produk yang terbaca.');
  if (!variantCount) errors.push('Belum ada varian yang terbaca.');

  return {
    products: products.map((p) => ({ name: p.name, variants: p.variants.map((v) => ({ name: v.name, price: v.price })) })),
    errors,
    duplicates,
    variantCount,
  };
}

const PRICELIST_CATEGORY_HEADERS = [
  '🎬 APK STREAMING',
  '🎨 APK EDITING',
  '🎵 APK MUSIK',
  '📚 APK BELAJAR',
  '🤖 APK AI',
  '🛠️ JASA',
  '◆ LAINNYA',
];
// Mapping sama persis dengan categoryFor di Mini Store (public/mini-store.html).
function pricelistCategoryFor(product) {
  const name = String(product.name || '').toLowerCase();
  if (/jasa|menu qr|link in bio|web toko|undangan|daftar harga/.test(name)) return '🛠️ JASA';
  if (/chatgpt|gemini|claude|perplexity|\bai\b/.test(name)) return '🤖 APK AI';
  if (/duolingo|grammarly|turnitin|belajar|kursus/.test(name)) return '📚 APK BELAJAR';
  if (/apple music|spotify|resso|music|musik/.test(name)) return '🎵 APK MUSIK';
  if (/canva|capcut|alight|picsart|wink|meitu|beauty|editing|lightroom|vsco|remini/.test(name)) return '🎨 APK EDITING';
  if (/disney|neflix|netflix|prime|bstation|hbo|iqiyi|viu|loklok|wetv|vidio|youtube|youku|catchplay|drakor|streaming/.test(name)) return '🎬 APK STREAMING';
  return '◆ LAINNYA';
}

function splitTelegramLines(lines, maxLength = 3500) {
  const chunks = [];
  let current = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const piece = current ? `\n${line}` : line;
    // Jangan tinggalkan header kategori sendirian di akhir pesan:
    // bila header + produk pertamanya tidak muat, mulai pesan baru di header.
    const nextLine = lines[i + 1];
    const keepWithNext = PRICELIST_CATEGORY_HEADERS.includes(line) && nextLine
      ? piece.length + 1 + nextLine.length
      : piece.length;
    if (current && current.length + keepWithNext > maxLength) {
      chunks.push(current);
      current = line;
    } else {
      current += piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [''];
}

function pricelistCatalogLines(products, heading) {
  const lines = [...heading, ''];
  const byCategory = new Map(PRICELIST_CATEGORY_HEADERS.map((header) => [header, []]));
  for (const product of products) byCategory.get(pricelistCategoryFor(product)).push(product);
  for (const header of PRICELIST_CATEGORY_HEADERS) {
    const categoryProducts = byCategory.get(header);
    if (!categoryProducts.length) continue;
    lines.push(header, '');
    for (const product of categoryProducts) {
      lines.push(`★ ${product.name}`);
      const variants = [...product.variants].sort((a, b) => a.price - b.price || String(a.name).localeCompare(String(b.name)));
      for (const variant of variants) lines.push(`◆ ${variant.name} — ${fmtRp(variant.price)}`);
      lines.push('');
    }
  }
  return lines;
}

const WELCOME_TEXT = `🔥 MAX BOT 🔥

Yo, selamat datang di MAX BOT.
Bot buat main-main, seru-seruan, dan santai.

🎵 Cari lagu — /lagu judul
🖼️ Cari gambar — /gambar kata
😀 Buat stiker — balas foto dengan /stiker
💬 Kata motivasi — /quotes
📥 Unduh lagu — /unduh link
🎬 Anime — /anime judul
🏷️ Unique Tag — /klaim NAMA, /gacha, /daily
💘 Jodoh — /jodoh nama1 nama2
🛍️ Mini Web Store BEAST STORE — /store

Ketik /start dan pilih menunya.
Main dulu, boss, santai saja.

Owner: Max`;

const MENU_TEXT = `🔥 MAX BOT 🔥

Yo, selamat datang di MAX BOT.
Bot buat main-main, seru-seruan, dan santai.

🎵 /lagu judul — cari lagu
🎬 /anime judul — link anime + cuplikan
🛠️ /tools — kompres foto, QR, ubah teks
🎵 /mp3 — ubah voice/video jadi MP3
💘 /jodoh nama1 nama2 — cek jodoh
🏷️ Unique Tag — /klaim NAMA, /gacha, /daily, /collection
🛍️ /store — Mini Web Store BEAST STORE
📋 /pricelist — lihat pricelist BEAST STORE
👑 /panel — Panel Owner (khusus owner)
✏️ /setpricelist — ubah katalog (khusus owner)
⚡ Grup Seller BEAST STORE — /seller`;

const SELLER_ADMIN_WA = '081533278757';
const SELLER_TEXTS = {
  seller: `⚡ GRUP SELLER BEAST STORE ⚡
◆ RESELLER APK PREMIUM ◆

Grup ini khusus 2 reseller pemula yang dibimbing dari nol.

Pilih info yang kamu butuhkan:
◆ /cara — cara kerja reseller
◆ /aturan — aturan grup seller
◆ /order — format order ke admin
◆ /garansi — aturan garansi & claim
◆ /promo — caption promosi siap salin
◆ /admin — panggil admin (boleh tambah pesan, contoh: /admin bang ada order)
◆ /panggiladmin — panggil admin

Jam operasional admin: 08.00–23.00 WIB
Order dan claim garansi chat admin WA ${SELLER_ADMIN_WA}
${OWNER_WA_LINK}`,
  cara: `◆ CARA KERJA RESELLER BEAST STORE ◆

1. Reseller promosi sendiri.
2. Reseller bebas menentukan harga jual sendiri.
3. Kalau ada pembeli, reseller order ke admin dengan harga normal katalog.
4. Selisih harga jual reseller dan harga normal katalog jadi keuntungan reseller.
5. Tanpa stok dan tanpa biaya pendaftaran.
6. Bahan promosi disediakan admin.
7. Reseller bayar ke admin dulu, baru produk diproses.

Grup ini hanya untuk 2 reseller pemula dan dibimbing dari nol.
Jam operasional admin: 08.00–23.00 WIB
Chat admin WA ${SELLER_ADMIN_WA}
${OWNER_WA_LINK}`,
  aturan: `⚔ ATURAN GRUP SELLER BEAST STORE ⚔

1. Grup ini khusus 2 reseller pemula yang dibimbing dari nol.
2. Reseller promosi sendiri dan bebas menentukan harga jual.
3. Order ke admin memakai harga normal katalog; selisih harga jadi keuntungan reseller.
4. Tanpa stok dan tanpa biaya pendaftaran. Bahan promosi disediakan admin.
5. Bayar ke admin dulu, baru produk diproses. Tidak ada proses dulu atau utang dulu.
6. Garansi mengikuti ketentuan masing-masing produk. Claim wajib bukti screenshot.
7. Dilarang menjanjikan garansi di luar ketentuan produk.
8. Dilarang mengaku sebagai admin resmi BEAST STORE.
9. Dilarang spam, jualan produk lain, dan menyebar link tanpa izin admin.
10. Jaga data pembeli, jangan disebar ke luar grup.

Jam operasional admin: 08.00–23.00 WIB
Order dan claim garansi chat admin WA ${SELLER_ADMIN_WA}
${OWNER_WA_LINK}`,
  order: `⚡ FORMAT ORDER RESELLER ⚡

Kalau ada pembeli, chat admin WA ${SELLER_ADMIN_WA} dengan format ini:

Halo bang, order reseller ya.
Nama reseller:
Produk:
Varian:
Jumlah:
Nama pembeli:
Email pembeli:
Catatan:

Harga yang dibayar ke admin adalah harga normal katalog. Selisih dari harga jual reseller jadi keuntungan reseller.
Bayar ke admin dulu, baru produk diproses.

Jam operasional: 08.00–23.00 WIB
${OWNER_WA_LINK}`,
  garansi: `◆ GARANSI & CLAIM ◆

Garansi mengikuti ketentuan masing-masing produk. Jangan menjanjikan garansi di luar ketentuan produk.

Claim garansi wajib lewat admin dengan bukti screenshot dan info ini:
Nama reseller:
Produk + varian:
Tanggal beli:
Email pembeli:
Kendala:
Bukti screenshot:

BF only artinya garansi hanya untuk premium hilang / akun kembali gratis. BF only tidak menanggung banned, disable, limit, atau tidak bisa login.

Chat admin WA ${SELLER_ADMIN_WA}
Jam operasional: 08.00–23.00 WIB
${OWNER_WA_LINK}`,
  promo: `◆ CAPTION PROMOSI SIAP SALIN ◆

Salin caption di bawah ini, lalu ganti bagian dalam kurung siku:

⚡ APK PREMIUM READY ⚡
Mau aplikasi premium tanpa ribet? Order di [nama toko kamu] ya.

◆ Pilihan APK streaming, editing, musik, belajar, dan AI
◆ Dibantu sampai bisa dipakai
◆ Garansi mengikuti ketentuan masing-masing produk
◆ Pembeli baru boleh tanya-tanya dulu

Tanya produk dan harga langsung chat:
[link chat / katalog kamu]

Order diproses sesuai jam operasional admin 08.00–23.00 WIB.`,
  admin: `◆ ADMIN BEAST STORE ◆

Jam operasional: 08.00–23.00 WIB
Order reseller dan claim garansi langsung chat admin WA ${SELLER_ADMIN_WA}
${OWNER_WA_LINK}

Di luar jam operasional, chat tetap boleh masuk dan dibalas saat admin online.`,
};
const replySeller = (ctx, text) => ctx.reply(text, { link_preview_options: { is_disabled: true } });

const mainKeyboard = Markup.keyboard([
  ['💬 CS'],
  ['🎵 Lagu', '🎬 Anime'],
  ['🛠️ Tools'],
  ['🏷️ Unique Tag'],
]).resize();
const ownerKeyboard = Markup.keyboard([
  ['👑 Panel Owner'],
  ['💬 CS'],
  ['🎵 Lagu', '🎬 Anime'],
  ['🛠️ Tools'],
  ['🏷️ Unique Tag'],
]).resize();

// replyMenu hanya dipanggil setelah bot jalan; isBotOwner didefinisikan di
// bagian Supabase di bawah. Tombol Panel Owner hanya untuk owner di private.
const replyMenu = (ctx, text) => {
  const showOwner = ctx?.chat?.type === 'private' && ctx?.from && isBotOwner(ctx);
  return ctx.reply(text, showOwner ? ownerKeyboard : mainKeyboard);
};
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

const bot = new Telegraf(TOKEN);
bot.start((ctx) => { if (isAdmin(ctx)) saveOwnerId(ctx.from.id); return sendWelcome(ctx); });
bot.command('menu', (ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('bantuan', (ctx) => replyMenu(ctx, MENU_TEXT));
bot.command('help', (ctx) => replyMenu(ctx, MENU_TEXT));
// Mini Web Store BEAST STORE — web_app hanya untuk private chat, grup memakai URL biasa.
const sendMiniStore = (ctx) => {
  const isPrivate = ctx.chat?.type === 'private';
  const button = isPrivate
    ? Markup.button.webApp('🛍️ Buka Mini Store', MINI_STORE_URL)
    : Markup.button.url('🛍️ Buka Mini Store', MINI_STORE_URL);
  return ctx.reply(
    '⚡ BEAST STORE — MINI WEB STORE ⚡\n\nLihat katalog, pilih varian, lalu order ke admin bang lewat WhatsApp.\nJam operasional: 08.00–23.00 WIB',
    Markup.inlineKeyboard([[button]])
  );
};
bot.command('store', sendMiniStore);
bot.command('ministore', sendMiniStore);
// Grup Seller BEAST STORE — jawaban tetap, bekerja di grup dan private.
// /admin khusus: memanggil owner lewat DM bot, bukan sekadar info.
for (const [command, text] of Object.entries(SELLER_TEXTS)) {
  if (command === 'admin') continue;
  bot.command(command, (ctx) => replySeller(ctx, text));
}

// ===== PANGGIL ADMIN OTOMATIS =====
// Seller memanggil lewat /admin, /panggiladmin, atau frasa jelas di grup.
// Bot meneruskan panggilan ke DM owner. Owner boleh tes dari grup dan
// akan menerima DM bertanda TES. Cooldown mencegah spam DM.
const ADMIN_CALL_COOLDOWN_MS = 2 * 60 * 1000;
const adminCallCooldown = new Map(); // `${chatId}:${userId}` -> timestamp DM terakhir
// [admin-call-helpers:start]
const isAdminCallPhrase = (text, botUsername) => {
  const t = String(text || '').toLowerCase();
  if (/\bpanggil(?:kan)?\s+admin\b/.test(t)) return true;
  if (/\badmin\s+tolong\b/.test(t)) return true;
  if (/\bbang\s+admin\b/.test(t)) return true;
  if (botUsername && t.includes('@' + String(botUsername).toLowerCase()) && /\badmin\b/.test(t)) return true;
  return false;
};
const adminCallMessageLink = (chat, messageId) => {
  if (chat?.type === 'supergroup' && chat.username && messageId) {
    return `https://t.me/${chat.username}/${messageId}`;
  }
  return '';
};
const formatAdminCallTime = (date = new Date()) => new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(date) + ' WIB';
const buildAdminCallDm = ({ from, chat, messageId, need, isOwnerTest, now }) => {
  const name = [from?.first_name, from?.last_name].filter(Boolean).join(' ') || from?.username || 'Seller';
  const username = from?.username ? '@' + from.username : '(tanpa username)';
  const isGroup = chat?.type === 'group' || chat?.type === 'supergroup';
  const place = isGroup ? `${chat.title || 'Grup seller'} (${chat.id})` : 'Chat pribadi bot';
  const link = adminCallMessageLink(chat, messageId);
  const lines = [
    isOwnerTest ? '🔔 TES — Seller memanggil admin' : '🔔 Seller memanggil admin',
    '',
    `Seller: ${name} ${username}`,
    `User ID: ${from?.id ?? '-'}`,
    `Dari: ${place}`,
    `Waktu: ${formatAdminCallTime(now)}`,
    '',
    'Pesan/kebutuhan:',
    need || '(tidak ada pesan tambahan)',
  ];
  if (link) lines.push('', `Link pesan: ${link}`);
  return lines.join('\n');
};
// [admin-call-helpers:end]

async function handleAdminCall(ctx, need) {
  const isGroup = ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';
  const owner = isBotOwner(ctx);
  const cleanNeed = String(need || '').trim().slice(0, 1000);

  // Owner di private tidak perlu memanggil dirinya; arahkan ke panel.
  if (owner && !isGroup) {
    return ctx.reply(`👑 Kamu owner-nya beb, jadi tidak perlu panggil admin.\nBuka /panel untuk Panel Owner.\n\n${SELLER_TEXTS.admin}`, { link_preview_options: { is_disabled: true } });
  }

  const cooldownKey = `${ctx.chat.id}:${ctx.from.id}`;
  const now = Date.now();
  if (!owner) {
    const last = adminCallCooldown.get(cooldownKey) || 0;
    if (now - last < ADMIN_CALL_COOLDOWN_MS) {
      return ctx.reply(`🔔 Admin sudah dipanggil barusan, tunggu sebentar ya.\nJam operasional admin: 08.00–23.00 WIB.\nKalau order/claim mendesak, chat WA admin ${SELLER_ADMIN_WA}\n${OWNER_WA_LINK}`, { link_preview_options: { is_disabled: true } });
    }
  }

  const ownerId = getOwnerId();
  if (!ownerId) {
    return ctx.reply(`⚠️ Panggilan admin belum terkirim karena bot belum tahu chat owner.\nUntuk order/claim mendesak, chat WA admin ${SELLER_ADMIN_WA}\n${OWNER_WA_LINK}\nJam operasional: 08.00–23.00 WIB`, { link_preview_options: { is_disabled: true } });
  }

  const dmText = buildAdminCallDm({
    from: ctx.from,
    chat: ctx.chat,
    messageId: ctx.message?.message_id,
    need: cleanNeed || ctx.message?.text || '',
    isOwnerTest: owner,
    now: new Date(now),
  });
  const buttons = [];
  if (ctx.from?.username) buttons.push([Markup.button.url('💬 Chat Seller', `https://t.me/${ctx.from.username}`)]);
  const messageLink = adminCallMessageLink(ctx.chat, ctx.message?.message_id);
  if (messageLink) buttons.push([Markup.button.url('🔗 Lihat Pesan di Grup', messageLink)]);

  try {
    await bot.telegram.sendMessage(ownerId, dmText, {
      link_preview_options: { is_disabled: true },
      ...(buttons.length ? Markup.inlineKeyboard(buttons) : {}),
    });
  } catch (e) {
    console.error('panggil admin gagal DM owner:', e.message);
    return ctx.reply(`⚠️ Panggilan admin belum terkirim ke Telegram admin.\nUntuk order/claim mendesak, chat WA admin ${SELLER_ADMIN_WA}\n${OWNER_WA_LINK}\nJam operasional: 08.00–23.00 WIB`, { link_preview_options: { is_disabled: true } });
  }

  if (!owner) adminCallCooldown.set(cooldownKey, now);
  const sentText = owner
    ? '🔔 TES panggilan admin terkirim ke chat pribadi kamu. Cek DM MAX BOT ya.'
    : '🔔 Admin sudah dipanggil, tunggu sebentar ya.';
  return ctx.reply(`${sentText}\nJam operasional admin: 08.00–23.00 WIB.\nKalau order/claim mendesak, chat WA admin ${SELLER_ADMIN_WA}\n${OWNER_WA_LINK}`, { link_preview_options: { is_disabled: true } });
}
const adminCallArg = (ctx) => ctx.message.text.replace(/^\/(?:admin|panggiladmin)(@\w+)?\s*/i, '').trim();
bot.command('admin', (ctx) => handleAdminCall(ctx, adminCallArg(ctx)));
bot.command('panggiladmin', (ctx) => handleAdminCall(ctx, adminCallArg(ctx)));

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
  return replyMenu(ctx, 'Fitur ngobrol AI sudah dimatikan. Pakai tombol menu atau ketik /menu untuk lihat yang bisa dilakukan Max.');
});
bot.command('rp', async (ctx) => {
  return replyMenu(ctx, 'Fitur roleplay AI sudah dimatikan. Pakai tombol menu atau ketik /menu untuk lihat yang bisa dilakukan Max.');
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
bot.hears('💬 CS', (ctx) => { csState.set(ctx.from.id, true); return replyMenu(ctx, `💬 Customer Service\n\nTulis keluhan atau pertanyaanmu dalam format ini:\n\nNama: (namamu)\nKode pesanan: (kalau ada, kalau tidak ada tulis -)\nPesan: (keluhan / pertanyaanmu)\n\nContoh:\nNama: Farel\nKode pesanan: -\nPesan: Kak, cara bayarnya gimana ya?\n\nTulis pesanmu di chat ini, nanti langsung diteruskan ke Owner.`); });
bot.hears('CS', (ctx) => { csState.set(ctx.from.id, true); return replyMenu(ctx, `💬 Customer Service\n\nTulis keluhan atau pertanyaanmu dalam format ini:\n\nNama: (namamu)\nKode pesanan: (kalau ada, kalau tidak ada tulis -)\nPesan: (keluhan / pertanyaanmu)\n\nTulis pesanmu di chat ini, nanti langsung diteruskan ke Owner.`); });
bot.hears('🎵 Lagu', (ctx) => replyMenu(ctx, 'Tulis judul lagunya, contoh:\n/lagu bunga maaf'));
bot.hears('🎬 Anime', (ctx) => kirimMenuAnime(ctx));
bot.hears('🏷️ Unique Tag', (ctx) => uniqueTag.showTagMenu(ctx));

// Alur beli lewat chat (nama -> email -> WhatsApp)
bot.on('text', async (ctx, next) => {
  // Pesan grup: anti-flood + XP saja, Max tidak ikut ngobrol di grup.
  // Perintah (awalan /) harus diteruskan ke handler perintah di bawah,
  // kalau tidak /setup, /dashboard, dan perintah grup lain tidak akan jalan.
  if (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup') {
    await groupMessage(ctx);
    if (ctx.message.text.startsWith('/')) return next();
    // Frasa jelas untuk memanggil admin. Perintah /admin tetap jalur utama
    // karena privacy mode bot bisa membatasi pesan grup biasa.
    if (isAdminCallPhrase(ctx.message.text, ctx.botInfo?.username)) {
      return handleAdminCall(ctx, ctx.message.text);
    }
    return;
  }
  if (isAdmin(ctx)) saveOwnerId(ctx.from.id);
  // SETPRICELIST owner: teks berikutnya di private adalah pricelist.
  // Perintah (awalan /) tetap diteruskan, termasuk /batalpricelist.
  if (await handlePricelistWaitingText(ctx)) return;
  // UNIQUE TAG: kalau user baru saja menekan tombol Klaim/Cek Tag,
  // pesan teks berikutnya adalah nama hashtagnya.
  if (typeof tagPendingText === 'function' && await tagPendingText(ctx)) return;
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
  // Ngobrol bebas: AI sudah dimatikan, arahkan ke menu perintah
  if (!ctx.message.text.startsWith('/')) {
    return replyMenu(ctx, 'Fitur ngobrol AI sudah dimatikan. Pakai tombol menu atau ketik /menu untuk lihat yang bisa dilakukan Max.');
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
// ===== UNIQUE TAG — klaim hashtag global + gacha kartu, dipindah ke MAX BOT =====
const tagPendingText = uniqueTag.setupUniqueTag(bot, supa, isBotOwner);
const argTeks = (ctx) => ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim();
const isGrup = (ctx) => ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup');
const butuhSupa = (ctx) => { if (!supa) { ctx.reply('Fitur grup belum aktif: Supabase belum dikonfigurasi di server bot.'); return true; } return false; };

// ===== PANEL OWNER + PRICELIST BEAST STORE =====
const BEAST_CATALOG_URL = 'https://beast-store-ruddy.vercel.app';
const cleanupPricelistState = () => {
  const now = Date.now();
  for (const [userId, state] of pricelistWaiting) if (state.expiresAt <= now) pricelistWaiting.delete(userId);
  for (const [token, pending] of pricelistPending) if (pending.expiresAt <= now) pricelistPending.delete(token);
};
const sendTelegramChunks = async (chatId, chunks, lastExtra) => {
  for (let i = 0; i < chunks.length; i += 1) {
    const extra = i === chunks.length - 1 && lastExtra ? lastExtra : { link_preview_options: { is_disabled: true } };
    await bot.telegram.sendMessage(chatId, chunks[i], extra);
  }
};
const replyTelegramChunks = async (ctx, chunks, lastExtra) => {
  for (let i = 0; i < chunks.length; i += 1) {
    const extra = i === chunks.length - 1 && lastExtra ? lastExtra : { link_preview_options: { is_disabled: true } };
    await ctx.reply(chunks[i], extra);
  }
};

async function fetchBeastCatalog(activeOnly) {
  let productQuery = supa.from('beast_products').select('id,name,price,sort_order,active,created_at')
    .order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  let variantQuery = supa.from('beast_product_variants').select('id,product_id,name,price,sort_order,active,created_at')
    .order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  if (activeOnly) {
    productQuery = productQuery.eq('active', true);
    variantQuery = variantQuery.eq('active', true);
  }
  const [{ data: productRows, error: productError }, { data: variantRows, error: variantError }] = await Promise.all([productQuery, variantQuery]);
  if (productError) throw new Error(productError.message || 'Gagal membaca produk.');
  if (variantError) throw new Error(variantError.message || 'Gagal membaca varian.');
  const variantsByProduct = new Map();
  for (const variant of variantRows || []) {
    if (!variantsByProduct.has(variant.product_id)) variantsByProduct.set(variant.product_id, []);
    variantsByProduct.get(variant.product_id).push(variant);
  }
  const products = (productRows || [])
    .filter((p) => pricelistKey(p.name) !== '__stats__')
    .map((p) => ({ ...p, variants: variantsByProduct.get(p.id) || [] }));
  return { products, variantRows: variantRows || [] };
}

async function sendPublicPricelist(ctx) {
  if (!supa) {
    return ctx.reply(`📋 Pricelist BEAST STORE belum bisa dibuka dari bot sekarang.\nLihat katalognya di Mini Store ya: ketik /store\n${MINI_STORE_URL}`, { link_preview_options: { is_disabled: true } });
  }
  try {
    const { products } = await fetchBeastCatalog(true);
    const visible = products.filter((p) => p.variants.length);
    if (!visible.length) return ctx.reply('📋 Pricelist BEAST STORE lagi kosong.\nCoba lihat Mini Store: /store');
    const lines = pricelistCatalogLines(visible, [
      '⚡━━━ PRICELIST BEAST STORE ━━━⚡',
      '★ APK PREMIUM • BERGARANSI ★',
      '◆ TRUSTED SELLER ◆',
      '▓▒░ NO RIBET ░▒▓',
    ]);
    lines.push('⚡━━━ CARA ORDER ━━━⚡');
    lines.push(`Chat admin WA: ${SELLER_ADMIN_WA}`);
    lines.push('Jam operasional: 08.00–23.00 WIB');
    lines.push('Pembayaran: DANA');
    lines.push('Garansi mengikuti ketentuan masing-masing produk.');
    lines.push('');
    lines.push('⚔ GAS ORDER ⚔');
    await replyTelegramChunks(ctx, splitTelegramLines(lines));
  } catch (e) {
    console.error('pricelist publik gagal:', e.message);
    return ctx.reply(`📋 Pricelist BEAST STORE belum bisa dibuka dari bot sekarang.\nLihat katalognya di Mini Store ya: ketik /store\n${MINI_STORE_URL}`, { link_preview_options: { is_disabled: true } });
  }
}

const SETPRICELIST_HELP = `✏️ SET PRICELIST BEAST STORE

Kirim pricelist barunya di chat ini ya. Boleh pakai format rapi:

★ Canva pro
◆ sharing 1b — Rp600
◆ sharing 2b — Rp1.000

★ Disney+
◆ 10u -1d — Rp1.500

Atau format simpel per baris:
Canva pro | sharing 1b | 600
Disney+ | 10u -1d | 1.500
Capcut pro | sharing 7d | 4rb

Nanti aku tampilkan preview dulu. Belum tersimpan sebelum kamu tekan ✅ Simpan ke Katalog.
Produk/varian yang namanya sama akan diperbarui harganya, yang baru ditambahkan. Yang lama dan tidak ada di daftar tidak dihapus.

Batal: /batalpricelist`;

async function startSetPricelist(ctx) {
  cleanupPricelistState();
  for (const [token, pending] of pricelistPending) if (pending.ownerId === ctx.from.id) pricelistPending.delete(token);
  pricelistWaiting.set(ctx.from.id, { expiresAt: Date.now() + PRICELIST_WAIT_MS });
  return ctx.reply(SETPRICELIST_HELP);
}

async function handlePricelistInput(ctx, text, keepWaitingOnError) {
  if (!supa) {
    pricelistWaiting.delete(ctx.from.id);
    return ctx.reply('✏️ Set pricelist belum bisa dipakai: Supabase belum dikonfigurasi di server bot. Katalog belum diubah.');
  }
  const parsed = parsePricelist(text);
  if (parsed.errors.length) {
    if (!keepWaitingOnError) pricelistWaiting.delete(ctx.from.id);
    const shown = parsed.errors.slice(0, 20).map((error) => `• ${error}`).join('\n');
    const more = parsed.errors.length > 20 ? `\n• …dan ${parsed.errors.length - 20} error lain.` : '';
    const next = keepWaitingOnError
      ? '\n\nPerbaiki lalu kirim ulang pricelistnya di chat ini, atau batal dengan /batalpricelist.'
      : '\n\nPerbaiki lalu kirim lagi dengan /setpricelist.';
    return ctx.reply(`⚠️ Pricelist belum disimpan, ada yang perlu diperbaiki:\n${shown}${more}${next}`);
  }
  pricelistWaiting.delete(ctx.from.id);
  cleanupPricelistState();
  for (const [token, pending] of pricelistPending) if (pending.ownerId === ctx.from.id) pricelistPending.delete(token);
  const token = crypto.randomBytes(8).toString('hex');
  pricelistPending.set(token, {
    ownerId: ctx.from.id,
    products: parsed.products,
    duplicates: parsed.duplicates,
    expiresAt: Date.now() + PRICELIST_PENDING_MS,
  });
  const heading = [
    '👀 PREVIEW PRICELIST — BELUM TERSIMPAN',
    `Produk: ${parsed.products.length} • Varian: ${parsed.variantCount}`,
  ];
  if (parsed.duplicates) heading.push(`Duplikat produk+varian: ${parsed.duplicates} (yang dipakai kemunculan terakhir).`);
  heading.push('Nama yang sama akan diperbarui harganya, nama baru ditambahkan. Produk/varian lama yang tidak ada di daftar tidak dihapus/dinonaktifkan.');
  const lines = pricelistCatalogLines(parsed.products, heading);
  lines.push('Tekan ✅ Simpan ke Katalog kalau sudah benar, atau ❌ Batal.');
  const keyboard = Markup.inlineKeyboard([[
    Markup.button.callback('✅ Simpan ke Katalog', `pricelist:save:${token}`),
    Markup.button.callback('❌ Batal', `pricelist:cancel:${token}`),
  ]]);
  await replyTelegramChunks(ctx, splitTelegramLines(lines), keyboard);
}

async function handlePricelistWaitingText(ctx) {
  const state = pricelistWaiting.get(ctx.from.id);
  if (!state) return false;
  if (ctx.chat?.type !== 'private') return false;
  if (ctx.message.text.startsWith('/')) return false;
  if (!isBotOwner(ctx)) { pricelistWaiting.delete(ctx.from.id); return false; }
  if (state.expiresAt <= Date.now()) {
    pricelistWaiting.delete(ctx.from.id);
    await ctx.reply('✏️ Mode set pricelist sudah kedaluwarsa. Ketik /setpricelist atau buka /panel untuk mulai lagi ya.');
    return true;
  }
  await handlePricelistInput(ctx, ctx.message.text, true);
  return true;
}

async function savePricelistToCatalog(products) {
  const result = {
    productsAdded: 0, productsUpdated: 0, variantsAdded: 0, variantsUpdated: 0, failures: [],
  };
  const { products: existingProducts } = await fetchBeastCatalog(false);
  const existingByKey = new Map();
  for (const product of existingProducts) {
    const key = pricelistKey(product.name);
    const previous = existingByKey.get(key);
    if (!previous || (product.active && !previous.active)) existingByKey.set(key, product);
  }
  let nextSortOrder = Math.max(0, ...existingProducts.map((p) => (Number(p.sort_order) < 9000 ? Number(p.sort_order) || 0 : 0))) + 1;
  const now = () => new Date().toISOString();

  for (const inputProduct of products) {
    const existing = existingByKey.get(pricelistKey(inputProduct.name));
    let productId = existing?.id;
    let isNewProduct = false;
    if (existing) {
      const { error } = await supa.from('beast_products').update({ active: true, updated_at: now() }).eq('id', existing.id);
      if (error) {
        result.failures.push(`Produk "${inputProduct.name}" gagal diaktifkan: ${error.message}`);
        continue;
      }
      result.productsUpdated += 1;
    } else {
      const minPrice = Math.min(...inputProduct.variants.map((v) => v.price));
      const { data, error } = await supa.from('beast_products').insert({
        name: inputProduct.name, price: minPrice, description: '', image_url: null,
        sort_order: nextSortOrder, active: true, updated_at: now(),
      }).select('id').single();
      nextSortOrder += 1;
      if (error || !data) {
        result.failures.push(`Produk "${inputProduct.name}" gagal ditambahkan: ${error?.message || 'tidak ada data kembali'}`);
        continue;
      }
      productId = data.id;
      isNewProduct = true;
      result.productsAdded += 1;
    }

    const existingVariants = existing?.variants || [];
    const existingVariantByKey = new Map();
    for (const variant of existingVariants) {
      const key = pricelistKey(variant.name);
      const previous = existingVariantByKey.get(key);
      if (!previous || (variant.active && !previous.active)) existingVariantByKey.set(key, variant);
    }
    let nextVariantSort = Math.max(0, ...existingVariants.map((v) => Number(v.sort_order) || 0)) + 1;
    const successfulInputKeys = new Set();
    const orderedVariants = [...inputProduct.variants].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
    for (const inputVariant of orderedVariants) {
      const existingVariant = existingVariantByKey.get(pricelistKey(inputVariant.name));
      if (existingVariant) {
        const { error } = await supa.from('beast_product_variants')
          .update({ price: inputVariant.price, active: true, updated_at: now() })
          .eq('id', existingVariant.id).eq('product_id', productId);
        if (error) {
          result.failures.push(`Varian "${inputProduct.name} — ${inputVariant.name}" gagal diperbarui: ${error.message}`);
          continue;
        }
        result.variantsUpdated += 1;
      } else {
        const { error } = await supa.from('beast_product_variants').insert({
          product_id: productId, name: inputVariant.name, price: inputVariant.price,
          sort_order: nextVariantSort, active: true, updated_at: now(),
        });
        nextVariantSort += 1;
        if (error) {
          result.failures.push(`Varian "${inputProduct.name} — ${inputVariant.name}" gagal ditambahkan: ${error.message}`);
          continue;
        }
        result.variantsAdded += 1;
      }
      successfulInputKeys.add(pricelistKey(inputVariant.name));
    }

    const mergedActivePrices = new Map();
    for (const variant of existingVariants) {
      if (variant.active && Number.isFinite(Number(variant.price))) mergedActivePrices.set(pricelistKey(variant.name), Number(variant.price));
    }
    for (const inputVariant of inputProduct.variants) {
      if (successfulInputKeys.has(pricelistKey(inputVariant.name))) mergedActivePrices.set(pricelistKey(inputVariant.name), inputVariant.price);
    }
    if (mergedActivePrices.size) {
      const { error } = await supa.from('beast_products')
        .update({ price: Math.min(...mergedActivePrices.values()), active: true, updated_at: now() })
        .eq('id', productId);
      if (error) result.failures.push(`Harga mulai produk "${inputProduct.name}" gagal diperbarui: ${error.message}`);
    } else if (isNewProduct) {
      const { error } = await supa.from('beast_products').update({ active: false, updated_at: now() }).eq('id', productId);
      result.failures.push(`Produk baru "${inputProduct.name}" belum aktif karena semua variannya gagal disimpan${error ? ` dan gagal dinonaktifkan: ${error.message}` : ''}.`);
    }
  }
  return result;
}

const ownerOnlyReply = (ctx) => ctx.reply('👑 Fitur ini khusus owner BEAST STORE ya.\nUntuk lihat harga ketik /pricelist, untuk belanja ketik /store.');

bot.command('pricelist', sendPublicPricelist);
bot.command('setpricelist', async (ctx) => {
  if (!isBotOwner(ctx)) return ownerOnlyReply(ctx);
  if (ctx.chat?.type !== 'private') return ctx.reply('👑 Set pricelist hanya bisa dari chat pribadi dengan bot ya. Buka chat pribadi MAX BOT lalu ketik /panel atau /setpricelist.');
  const arg = ctx.message.text.replace(/^\/setpricelist(@\w+)?[ \t]*/i, '').trim();
  if (!arg) return startSetPricelist(ctx);
  return handlePricelistInput(ctx, arg, false);
});
bot.command('batalpricelist', async (ctx) => {
  if (!isBotOwner(ctx)) return ownerOnlyReply(ctx);
  if (ctx.chat?.type !== 'private') return ctx.reply('👑 Batal set pricelist hanya bisa dari chat pribadi dengan bot ya.');
  const hadWaiting = pricelistWaiting.delete(ctx.from.id);
  let hadPending = false;
  for (const [token, pending] of pricelistPending) {
    if (pending.ownerId === ctx.from.id) { pricelistPending.delete(token); hadPending = true; }
  }
  return ctx.reply(hadWaiting || hadPending ? '❌ Set pricelist dibatalkan. Katalog tidak diubah.' : 'Tidak ada set pricelist yang sedang berjalan.');
});

bot.action(/^pricelist:(save|cancel):([a-f0-9]+)$/, async (ctx) => {
  const action = ctx.match[1];
  const token = ctx.match[2];
  cleanupPricelistState();
  const pending = pricelistPending.get(token);
  if (!isBotOwner(ctx) || !pending || pending.ownerId !== ctx.from.id) {
    return ctx.answerCbQuery('Tombol ini khusus owner atau preview-nya sudah kedaluwarsa.', true);
  }
  pricelistPending.delete(token);
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
  if (action === 'cancel') {
    await ctx.answerCbQuery('Dibatalkan.');
    return ctx.reply('❌ Set pricelist dibatalkan. Katalog tidak diubah.');
  }
  await ctx.answerCbQuery('Menyimpan ke katalog…');
  try {
    const result = await savePricelistToCatalog(pending.products);
    const lines = [
      result.failures.length ? '⚠️ Pricelist tersimpan sebagian.' : '✅ Pricelist berhasil disimpan ke katalog BEAST STORE.',
      `Produk ditambahkan: ${result.productsAdded}`,
      `Produk diperbarui: ${result.productsUpdated}`,
      `Varian ditambahkan: ${result.variantsAdded}`,
      `Varian diperbarui: ${result.variantsUpdated}`,
    ];
    if (pending.duplicates) lines.push(`Duplikat yang dipakai kemunculan terakhir: ${pending.duplicates}`);
    if (result.failures.length) {
      lines.push('', 'Yang gagal:');
      lines.push(...result.failures.slice(0, 20).map((failure) => `• ${failure}`));
      if (result.failures.length > 20) lines.push(`• …dan ${result.failures.length - 20} kegagalan lain.`);
    }
    lines.push('', `Mini Store: ${MINI_STORE_URL}`, `Web katalog: ${BEAST_CATALOG_URL}`, 'Cek hasilnya dengan /pricelist atau /store.');
    await replyTelegramChunks(ctx, splitTelegramLines(lines));
  } catch (e) {
    console.error('simpan pricelist gagal:', e.message);
    return ctx.reply(`⚠️ Pricelist gagal disimpan: ${e.message}\nKatalog mungkin belum berubah. Coba lagi dengan /setpricelist.`);
  }
});

const panelKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('📋 Lihat Pricelist', 'panel:pricelist'), Markup.button.callback('✏️ Set Pricelist', 'panel:setpricelist')],
  [Markup.button.webApp('🛍️ Buka Mini Store', MINI_STORE_URL)],
  [Markup.button.callback('⚡ Menu Seller', 'panel:seller'), Markup.button.callback('📜 Aturan', 'panel:aturan')],
  [Markup.button.callback('🛒 Format Order', 'panel:order'), Markup.button.callback('🛡️ Garansi', 'panel:garansi')],
  [Markup.button.callback('📣 Caption Promo', 'panel:promo'), Markup.button.callback('👑 Admin', 'panel:admin')],
]);
const PANEL_TEXT = `👑 PANEL OWNER BEAST STORE

Semua pengaturan ada di sini, khusus owner.
Pricelist dan Mini Store tetap bisa dilihat semua orang lewat /pricelist dan /store.

Pilih tombolnya ya 👇`;
const sendPanelToChat = (chatId) => bot.telegram.sendMessage(chatId, PANEL_TEXT, panelKeyboard());

async function handlePanel(ctx) {
  if (!isBotOwner(ctx)) return ownerOnlyReply(ctx);
  if (ctx.chat?.type === 'private') return sendPanelToChat(ctx.chat.id);
  try {
    await sendPanelToChat(ctx.from.id);
    return ctx.reply('👑 Panel Owner sudah aku kirim ke chat pribadi kamu ya.');
  } catch (e) {
    return ctx.reply('👑 Panel Owner belum bisa aku kirim ke chat pribadi. Buka chat pribadi MAX BOT, ketik /start dulu, lalu /panel ya.');
  }
}
bot.command('panel', handlePanel);
bot.hears('👑 Panel Owner', handlePanel);

bot.action(/^panel:(pricelist|setpricelist|seller|aturan|order|garansi|promo|admin)$/, async (ctx) => {
  if (!isBotOwner(ctx)) return ctx.answerCbQuery('Panel ini khusus owner BEAST STORE.', true);
  const action = ctx.match[1];
  await ctx.answerCbQuery();
  if (ctx.chat?.type !== 'private') {
    try {
      if (action === 'setpricelist') {
        pricelistWaiting.set(ctx.from.id, { expiresAt: Date.now() + PRICELIST_WAIT_MS });
        await bot.telegram.sendMessage(ctx.from.id, SETPRICELIST_HELP);
      } else if (action === 'pricelist') {
        await bot.telegram.sendMessage(ctx.from.id, '📋 Buka pricelist publik dengan /pricelist di chat ini ya.');
      } else {
        await bot.telegram.sendMessage(ctx.from.id, SELLER_TEXTS[action], { link_preview_options: { is_disabled: true } });
      }
      return ctx.answerCbQuery('Sudah aku kirim ke chat pribadi kamu.', true);
    } catch (e) {
      return ctx.answerCbQuery('Buka chat pribadi bot, ketik /start lalu /panel ya.', true);
    }
  }
  if (action === 'pricelist') return sendPublicPricelist(ctx);
  if (action === 'setpricelist') return startSetPricelist(ctx);
  return replySeller(ctx, SELLER_TEXTS[action]);
});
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
  { command: 'cs', description: 'Customer service' },
  { command: 'store', description: 'Mini Web Store BEAST STORE' },
  { command: 'pricelist', description: 'Lihat pricelist BEAST STORE' },
  { command: 'panel', description: 'Panel khusus owner BEAST STORE' },
  { command: 'setpricelist', description: 'Ubah katalog (khusus owner)' },
  { command: 'batalpricelist', description: 'Batalkan set pricelist (khusus owner)' },
  { command: 'seller', description: 'Menu Grup Seller BEAST STORE' },
  { command: 'aturan', description: 'Aturan grup seller' },
  { command: 'cara', description: 'Cara kerja reseller' },
  { command: 'order', description: 'Format order reseller ke admin' },
  { command: 'garansi', description: 'Aturan garansi & claim' },
  { command: 'promo', description: 'Caption promosi reseller siap salin' },
  { command: 'admin', description: 'Panggil admin BEAST STORE' },
  { command: 'panggiladmin', description: 'Panggil admin BEAST STORE' },
  { command: 'lagu', description: 'Cari lagu (contoh: /lagu judul)' },
  { command: 'unduh', description: 'Unduh audio dari link' },
  { command: 'anime', description: 'Cari anime (contoh: /anime One Piece)' },
  { command: 'gambar', description: 'Cari gambar (contoh: /gambar kucing)' },
  { command: 'stiker', description: 'Ubah foto jadi stiker' },
  { command: 'quotes', description: 'Kata motivasi acak' },
  { command: 'jodoh', description: 'Cek jodoh (contoh: /jodoh nama1 nama2)' },
  { command: 'klaim', description: 'Klaim hashtag unik (contoh: /klaim NAMA)' },
  { command: 'release', description: 'Lepaskan identitas hashtag' },
  { command: 'tag', description: 'Cek hashtag & pemiliknya' },
  { command: 'taglist', description: 'Katalog hashtag' },
  { command: 'gacha', description: 'Summon kartu, 1 tiket gratis' },
  { command: 'gachahelp', description: 'Lihat peluang summon' },
  { command: 'daily', description: 'Ambil 1 tiket gratis harian' },
  { command: 'collection', description: 'Album kartu koleksimu' },
  { command: 'identity', description: 'Lihat identitas hashtag aktif' },
  { command: 'stats', description: 'Statistik UNIQUE TAG' },
  { command: 'tagadmin', description: 'Ringkasan admin (owner saja)' },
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
