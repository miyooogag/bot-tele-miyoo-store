// MAX BOT — khusus seller BEAST STORE.
// Satu panel tombol: pricelist per kategori, web BEAST STORE, order, panggil admin,
// aturan, cara kerja, garansi, caption promo, FAQ, registrasi seller, panel owner.

require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || 'test-token';
if (!process.env.TELEGRAM_BOT_TOKEN && require.main === module) {
  console.error('Isi TELEGRAM_BOT_TOKEN dulu.');
  process.exit(1);
}

const ADMIN_WA = '081533278757';
const BEAST_WEB_URL = 'https://beast-store-ruddy.vercel.app/';
const DANA_QR_URL = 'https://beast-store-ruddy.vercel.app/qr-dana.png';
const OWNER_USERNAME = String(process.env.ADMIN_TELEGRAM_USERNAME || 'Miyoooo7b').replace(/^@/, '').toLowerCase();
const OWNER_ID = process.env.ADMIN_TELEGRAM_ID ? String(process.env.ADMIN_TELEGRAM_ID) : null;
const MAX_SELLERS = 2;

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
let supabase = null;
if (SUPABASE_URL && SUPABASE_KEY) {
  try {
    supabase = require('@supabase/supabase-js').createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (e) {
    console.log('Supabase tidak bisa dimuat:', e.message);
  }
}

const bot = new Telegraf(TOKEN);

// ---------- state in-memory (reset saat redeploy) ----------
let ownerChatId = OWNER_ID;
const sellers = new Map(); // userId -> {id,name,username,store,contact,status,at}
const orders = new Map(); // code -> order
const webOrders = new Map(); // userId -> order web toko gratis pending
const knownGroups = new Map(); // chatId -> title
const pendingInput = new Map(); // userId -> {type, data}
const orderDrafts = new Map(); // userId -> draft
const pricelistPreviews = new Map(); // token -> {userId, items, expires}
const cooldowns = new Map(); // key -> timestamp
const spamHits = new Map(); // chatId:userId -> [timestamps] spam promosi 1 menit terakhir
const stats = { welcome: 0, adminCalls: 0, ordersCreated: 0, ordersDone: 0, faq: 0, registrations: 0, webOrders: 0, spamDeleted: 0, spamKicked: 0 };
const DEFAULT_WELCOME = [
  '⚡━━━ SELAMAT DATANG ━━━⚡',
  'Halo {first_name} (@{username}) 👋',
  '',
  'Selamat datang di {group_name}',
  '★ BEAST STORE — GRUP SELLER ★',
  '◆ RESELLER APK PREMIUM ◆',
  '⚡ KHUSUS PEMULA, DIBIMBING DARI NOL ⚡',
  '',
  'Ketik /seller buat buka menu, /pricelist buat lihat harga,',
  'atau tekan tombol Panggil Admin kalau butuh bantuan bang admin.',
  'Jam operasional 08.00–23.00 WIB.',
].join('\n');
const welcomeSettings = { enabled: true, text: DEFAULT_WELCOME, imageFileId: null };
let catalogCache = { at: 0, products: [] };

// ---------- helper ----------
const fmtRp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const nowWIB = () => new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date()) + ' WIB';
const isGroup = (ctx) => ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup');
const isPrivate = (ctx) => ctx.chat && ctx.chat.type === 'private';
const userLabel = (u) => {
  if (!u) return '-';
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || '-';
  return u.username ? `${name} (@${u.username})` : name;
};

function isOwnerUser(user) {
  if (!user) return false;
  if (OWNER_ID && String(user.id) === OWNER_ID) return true;
  return Boolean(user.username && user.username.toLowerCase() === OWNER_USERNAME);
}
const isOwner = (ctx) => isOwnerUser(ctx.from);
function rememberOwner(ctx) {
  if (isOwner(ctx) && isPrivate(ctx)) ownerChatId = String(ctx.chat.id);
}
const approvedCount = () => [...sellers.values()].filter((s) => s.status === 'approved').length;
const isApprovedSeller = (user) => Boolean(user && sellers.get(String(user.id))?.status === 'approved');
const canOrder = (ctx) => isOwner(ctx) || isApprovedSeller(ctx.from);

function cooldownHit(key, ms) {
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < ms) return true;
  cooldowns.set(key, now);
  return false;
}

async function safeEdit(ctx, text, markup) {
  try {
    await ctx.editMessageText(text, markup || {});
  } catch (_) {
    await ctx.reply(text, markup || {});
  }
}

function splitLines(text, limit = 3500) {
  const chunks = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if (cur && (cur + '\n' + line).length > limit) { chunks.push(cur); cur = line; }
    else cur = cur ? cur + '\n' + line : line;
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : [''];
}

async function sendLong(ctx, text, markup) {
  const chunks = splitLines(text);
  for (let i = 0; i < chunks.length; i++) {
    await ctx.reply(chunks[i], i === chunks.length - 1 && markup ? markup : {});
  }
}

// ---------- kategori (mapping sama web BEAST STORE) ----------
const CATEGORIES = [
  { key: 'Streaming', label: '🎬 APK Streaming' },
  { key: 'Editing', label: '🎨 APK Editing' },
  { key: 'Musik', label: '🎵 APK Musik' },
  { key: 'Belajar', label: '📚 APK Belajar' },
  { key: 'AI', label: '🤖 APK AI' },
  { key: 'Jasa', label: '🛠️ Jasa' },
  { key: 'Lainnya', label: '◆ Lainnya' },
];
const catLabel = (key) => (CATEGORIES.find((c) => c.key === key) || {}).label || key;

function categoryFor(name) {
  const n = String(name || '').toLowerCase();
  if (/jasa|menu qr|link in bio|web toko|undangan|daftar harga/.test(n)) return 'Jasa';
  if (/chatgpt|gemini|claude|perplexity|\bai\b/.test(n)) return 'AI';
  if (/duolingo|grammarly|turnitin|belajar|kursus/.test(n)) return 'Belajar';
  if (/apple music|spotify|resso|music|musik/.test(n)) return 'Musik';
  if (/canva|capcut|alight|picsart|wink|meitu|beauty|editing|lightroom|vsco|remini/.test(n)) return 'Editing';
  if (/disney|neflix|netflix|prime|bstation|hbo|iqiyi|viu|loklok|wetv|vidio|youtube|youku|catchplay|drakor|streaming/.test(n)) return 'Streaming';
  return 'Lainnya';
}

// ---------- katalog Supabase ----------
async function fetchCatalog(force = false) {
  if (!force && Date.now() - catalogCache.at < 60000 && catalogCache.products.length) {
    return catalogCache.products;
  }
  if (!supabase) return catalogCache.products;
  const [{ data: products, error: e1 }, { data: variants, error: e2 }] = await Promise.all([
    supabase.from('beast_products').select('*').eq('active', true).neq('name', '__stats__')
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
    supabase.from('beast_product_variants').select('*').eq('active', true)
      .order('price', { ascending: true }),
  ]);
  if (e1 || e2 || !products) {
    console.log('Gagal ambil katalog:', (e1 || e2)?.message);
    return catalogCache.products;
  }
  const byProduct = new Map();
  for (const v of variants || []) {
    if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
    byProduct.get(v.product_id).push(v);
  }
  const result = products.map((p) => ({
    ...p,
    category: categoryFor(p.name),
    variants: (byProduct.get(p.id) || []).slice().sort((a, b) => Number(a.price) - Number(b.price)),
  }));
  catalogCache = { at: Date.now(), products: result };
  return result;
}

function productText(p) {
  const lines = [`★ ${p.name}`];
  if (p.variants.length) {
    for (const v of p.variants) lines.push(`◆ ${v.name} — ${fmtRp(v.price)}`);
  } else if (p.price != null) {
    lines.push(`◆ Harga — ${fmtRp(p.price)}`);
  }
  return lines.join('\n');
}

const FOOTER = [
  '',
  '⚡━━━ CARA ORDER ━━━⚡',
  'Seller order ke bang admin harga normal katalog.',
  `WA admin: ${ADMIN_WA}`,
  'Jam operasional: 08.00–23.00 WIB',
  'Pembayaran: bayar DANA dulu, kirim bukti, baru order diteruskan ke admin.',
  'Garansi mengikuti ketentuan masing-masing produk.',
  'Claim garansi wajib kirim screenshot kendala.',
].join('\n');

// ---------- teks tetap ----------
const TEXT = {
  aturan: [
    '📜 ATURAN GRUP SELLER BEAST STORE',
    '',
    '1. Grup ini khusus maksimal 2 reseller pemula, dibimbing dari nol.',
    '2. Reseller promosi sendiri dan bebas menentukan harga jual.',
    '3. Order ke bang admin memakai harga normal katalog. Selisih harga jual jadi untung reseller.',
    '4. Bayar dulu ke admin, baru produk diproses. Tidak ada utang dulu.',
    '5. Garansi mengikuti ketentuan tiap produk. Claim wajib screenshot kendala + bukti order.',
    '6. Garansi BF only hanya menanggung premium hilang, bukan banned/disable/limit/tidak bisa login.',
    '7. Dilarang mengaku sebagai admin resmi BEAST STORE.',
    '8. Dilarang spam, jualan lain, dan kirim link promosi tanpa izin admin.',
    '9. Data pembeli jangan disebar ke grup.',
    '10. Jam operasional 08.00–23.00 WIB.',
    '',
    `Order/claim mendesak ke WA bang admin: ${ADMIN_WA}`,
  ].join('\n'),
  cara: [
    '🤝 CARA KERJA RESELLER',
    '',
    '1. Kamu promosi sendiri pakai bahan promosi yang disediakan.',
    '2. Kamu bebas menentukan harga jual ke pembelimu.',
    '3. Ada pembeli? Kamu order ke bang admin dengan harga normal katalog.',
    '4. Kamu bayar dulu ke admin, produk diproses, lalu kamu teruskan ke pembeli.',
    '5. Selisih harga jual dan harga katalog jadi keuntunganmu.',
    '6. Tanpa stok dan tanpa biaya pendaftaran.',
    '7. Reseller terpilih dibantu web toko gratis.',
    '',
    'Contoh: harga katalog Rp5.000, kamu jual Rp8.000, untungmu Rp3.000.',
  ].join('\n'),
  garansi: [
    '🛡️ GARANSI & CLAIM',
    '',
    '• Garansi mengikuti ketentuan masing-masing produk.',
    '• Claim wajib kirim screenshot kendala + bukti order.',
    '• Claim lewat reseller dulu, lalu diteruskan ke bang admin.',
    '• BF only = backfree: garansi hanya kalau premium hilang/akun balik gratis.',
    '• BF only tidak menanggung banned, disable, limit, atau tidak bisa login.',
    '• Fullgar = garansi penuh sesuai masa aktif produk.',
    '',
    'Jangan menjanjikan garansi full kalau produknya BF only ya.',
  ].join('\n'),
  promo: [
    '📣 CAPTION PROMO SIAP SALIN',
    '',
    '⚡ APK PREMIUM BERGARANSI ⚡',
    'Streaming, editing, musik, belajar, dan AI premium harga ramah kantong.',
    'Proses cepat, dibantu admin, garansi sesuai produk.',
    'Tanya pricelist dan order langsung chat admin ya!',
    '',
    '(Ganti dengan nama toko dan link chat/katalogmu sendiri sebelum posting.)',
  ].join('\n'),
};

const FAQ = {
  join: ['🤝 Cara gabung reseller', 'Kuota hanya 2 reseller pemula. Isi format daftar reseller di bawah pesan welcome grup, atau ketik /register di chat pribadi bot ini, lalu tunggu persetujuan bang admin. Tanpa stok, tanpa biaya pendaftaran, dibimbing dari nol.'],
  order: ['🛒 Cara order', 'Reseller terdaftar tekan tombol Buat Order di menu /seller, pilih kategori, produk, varian, dan jumlah. Bayar dulu ke admin dengan harga normal katalog, baru produk diproses.'],
  bayar: ['💳 Pembayaran', 'Bayar DANA dulu lewat QR yang dikirim bot, tekan Sudah Bayar, lalu kirim screenshot bukti pembayaran. Setelah bukti masuk, order diteruskan ke bang admin untuk dicek dan diproses.'],
  garansi: ['🛡️ Garansi', TEXT.garansi],
  bf: ['◆ BF only itu apa?', 'BF = backfree. Garansi BF only hanya menanggung premium hilang/akun balik gratis. Tidak menanggung banned, disable, limit, atau tidak bisa login.'],
  jam: ['🕗 Jam operasional', 'BEAST STORE buka 08.00–23.00 WIB. Di luar jam itu pesan tetap diterima dan dibalas saat jam operasional.'],
  web: ['🌐 Web gratis reseller', 'Reseller yang sudah disetujui bisa tekan tombol 🎁 Order Web Toko Gratis di Menu Seller, isi data tokonya satu-satu, lalu ordernya diteruskan ke bang admin. Siapkan nama toko, logo, nomor WA order, QR pembayaran, dan harga jualmu sendiri.'],
};

function faqAnswerFor(text) {
  const t = String(text || '').toLowerCase();
  if (/(bf only|backfree|\bbf\b)/.test(t)) return 'bf';
  if (/(garansi|claim|klaim|premium hilang|akun bermasalah)/.test(t)) return 'garansi';
  if (/(bayar|pembayaran|dana|qris|transfer)/.test(t)) return 'bayar';
  if (/(gabung|daftar|register|jadi reseller|jadi seller)/.test(t)) return 'join';
  if (/(web gratis|website|web toko)/.test(t)) return 'web';
  if (/(jam|buka|tutup|operasional)/.test(t)) return 'jam';
  if (/(harga|pricelist|price list|berapa)/.test(t)) return 'harga';
  if (/(order|beli|checkout)/.test(t)) return 'order';
  return null;
}

const ADMIN_PHRASE = /(panggil admin|admin tolong|bang admin|mau order|mau beli|tanya harga|harga berapa|ada admin)/i;
const detectAdminPhrase = (text) => ADMIN_PHRASE.test(String(text || ''));

// ---------- tombol ----------
function storeButton(ctx) {
  return isPrivate(ctx)
    ? Markup.button.webApp('🌐 Buka Web BEAST STORE', BEAST_WEB_URL)
    : Markup.button.url('🌐 Buka Web BEAST STORE', BEAST_WEB_URL);
}

function sellerPanelMarkup(ctx) {
  const rows = [
    [Markup.button.callback('📋 Pricelist per Kategori', 'pl:menu'), storeButton(ctx)],
    [Markup.button.callback('🛒 Buat Order', 'ord:start'), Markup.button.callback('🔔 Panggil Admin', 'admin:call')],
    [Markup.button.callback('🎁 Order Web Toko Gratis', 'web:start')],
    [Markup.button.callback('📜 Aturan', 'info:aturan'), Markup.button.callback('🤝 Cara Kerja', 'info:cara')],
    [Markup.button.callback('🛡️ Garansi', 'info:garansi'), Markup.button.callback('📣 Caption Promo', 'info:promo')],
    [Markup.button.callback('❓ FAQ', 'faq:menu'), Markup.button.callback('📝 Daftar Seller', 'reg:start')],
  ];
  if (isOwner(ctx)) rows.push([Markup.button.callback('👑 Panel Owner', 'own:menu')]);
  return Markup.inlineKeyboard(rows);
}

function sellerPanelText(ctx) {
  const status = isOwner(ctx) ? '👑 Kamu owner BEAST STORE.'
    : isApprovedSeller(ctx.from) ? '✅ Kamu seller terdaftar.'
    : sellers.get(String(ctx.from?.id))?.status === 'pending' ? '⏳ Pendaftaran sellermu menunggu persetujuan admin.'
    : 'Kamu belum terdaftar sebagai seller. Tekan Daftar Seller untuk gabung (kuota 2 orang).';
  return [
    '⚡━━━ BEAST STORE ━━━⚡',
    '★ GRUP SELLER ★',
    '◆ RESELLER APK PREMIUM ◆',
    '⚡ KHUSUS PEMULA, DIBIMBING DARI NOL ⚡',
    '▓▒░ NO RIBET ░▒▓',
    '',
    status,
    'Jam operasional 08.00–23.00 WIB.',
    'Pilih menu di bawah ya 👇',
  ].join('\n');
}

async function showSellerPanel(ctx, edit = false) {
  const text = sellerPanelText(ctx);
  const markup = sellerPanelMarkup(ctx);
  if (edit) return safeEdit(ctx, text, markup);
  return ctx.reply(text, markup);
}

function ownerPanelMarkup() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('📋 Lihat Pricelist', 'pl:menu'), Markup.button.callback('✏️ Set Pricelist', 'own:setprice')],
    [Markup.button.url('🌐 Buka Web BEAST STORE', BEAST_WEB_URL), Markup.button.callback('👋 Setting Welcome', 'own:welcome')],
    [Markup.button.callback('👥 Daftar Seller', 'own:sellers'), Markup.button.callback('📊 Statistik', 'own:stats')],
    [Markup.button.callback('📢 Broadcast Grup', 'own:broadcast'), Markup.button.callback('⚡ Menu Seller', 'panel:seller')],
  ]);
}
const OWNER_PANEL_TEXT = '👑 PANEL OWNER BEAST STORE\nSemua pengaturan khusus owner ada di sini.';

async function showOwnerPanel(ctx, edit = false) {
  if (!isOwner(ctx)) return ctx.reply('Panel ini khusus owner BEAST STORE ya. Ketik /seller buat menu seller.');
  rememberOwner(ctx);
  if (isGroup(ctx)) {
    try {
      await bot.telegram.sendMessage(ctx.from.id, OWNER_PANEL_TEXT, ownerPanelMarkup());
      return ctx.reply('👑 Panel Owner sudah dikirim ke chat pribadi kamu, bang.');
    } catch (_) {
      return ctx.reply('Panel Owner belum bisa dikirim ke DM. Buka chat pribadi bot ini, ketik /start, lalu /panel ya.');
    }
  }
  if (edit) return safeEdit(ctx, OWNER_PANEL_TEXT, ownerPanelMarkup());
  return ctx.reply(OWNER_PANEL_TEXT, ownerPanelMarkup());
}

// ---------- pricelist ----------
async function showPricelistMenu(ctx, edit = false) {
  const products = await fetchCatalog();
  if (!products.length) {
    const text = `Pricelist belum bisa dimuat. Cek web BEAST STORE: ${BEAST_WEB_URL}\nAtau chat WA bang admin ${ADMIN_WA}.`;
    return edit ? safeEdit(ctx, text) : ctx.reply(text);
  }
  const rows = [];
  let row = [];
  for (const c of CATEGORIES) {
    const count = products.filter((p) => p.category === c.key).length;
    if (!count) continue;
    row.push(Markup.button.callback(`${c.label} (${count})`, `pl:cat:${c.key}`));
    if (row.length === 2) { rows.push(row); row = []; }
  }
  if (row.length) rows.push(row);
  rows.push([Markup.button.callback('📋 Lihat Semua per Kategori', 'pl:all')]);
  rows.push([Markup.button.callback('⚡ Menu Seller', 'panel:seller')]);
  const text = '📋 PRICELIST BEAST STORE\nPilih kategori dulu ya 👇';
  const markup = Markup.inlineKeyboard(rows);
  return edit ? safeEdit(ctx, text, markup) : ctx.reply(text, markup);
}

const backMarkup = () => Markup.inlineKeyboard([
  [Markup.button.callback('📋 Kategori Lain', 'pl:menu'), Markup.button.callback('⚡ Menu Seller', 'panel:seller')],
]);

async function showCategory(ctx, key) {
  const products = (await fetchCatalog()).filter((p) => p.category === key);
  if (!products.length) return safeEdit(ctx, `Kategori ${catLabel(key)} masih kosong.`, backMarkup());
  const text = [`⚡━━━ ${catLabel(key).toUpperCase()} ━━━⚡`, '', products.map(productText).join('\n\n'), FOOTER].join('\n');
  await ctx.answerCbQuery().catch(() => {});
  return sendLong(ctx, text, backMarkup());
}

async function showAllPricelist(ctx) {
  const products = await fetchCatalog();
  if (!products.length) return safeEdit(ctx, 'Pricelist belum bisa dimuat, coba lagi sebentar ya.', backMarkup());
  const parts = ['⚡━━━ PRICELIST BEAST STORE ━━━⚡', '★ APK PREMIUM • BERGARANSI ★'];
  for (const c of CATEGORIES) {
    const items = products.filter((p) => p.category === c.key);
    if (!items.length) continue;
    parts.push('', `━━━ ${c.label.toUpperCase()} ━━━`, '', items.map(productText).join('\n\n'));
  }
  parts.push(FOOTER);
  await ctx.answerCbQuery().catch(() => {});
  return sendLong(ctx, parts.join('\n'), backMarkup());
}

// ---------- panggil admin ----------
function messageLink(ctx) {
  if (isGroup(ctx) && ctx.chat.username && ctx.message?.message_id) {
    return `https://t.me/${ctx.chat.username}/${ctx.message.message_id}`;
  }
  return null;
}

async function callAdmin(ctx, need) {
  rememberOwner(ctx);
  const user = ctx.from;
  const owner = isOwner(ctx);
  if (owner && isPrivate(ctx)) {
    return ctx.reply('Kamu ownernya sendiri, bang 👑 Ketik /panel buat Panel Owner.');
  }
  const key = `admin:${ctx.chat.id}:${user.id}`;
  if (!owner && cooldownHit(key, 2 * 60 * 1000)) {
    return ctx.reply('Admin sudah dipanggil barusan, tunggu sebentar ya. Jam operasional 08.00–23.00 WIB.');
  }
  const target = ownerChatId || OWNER_ID;
  const groupName = isGroup(ctx) ? (ctx.chat.title || '-') : 'Chat pribadi bot';
  const msgLink = messageLink(ctx);
  const lines = [
    owner ? '🔔 TES panggil admin' : '🔔 Seller memanggil admin',
    '',
    `Nama: ${userLabel(user)}`,
    `ID: ${user.id}`,
    `Tempat: ${groupName}${isGroup(ctx) ? ` (${ctx.chat.id})` : ''}`,
    `Waktu: ${nowWIB()}`,
    `Kebutuhan: ${need || 'Minta bantuan admin'}`,
  ];
  const buttons = [];
  if (user.username) buttons.push(Markup.button.url('💬 Chat Seller', `https://t.me/${user.username}`));
  if (msgLink) buttons.push(Markup.button.url('🔗 Lihat Pesan di Grup', msgLink));
  let sent = false;
  if (target) {
    try {
      await bot.telegram.sendMessage(target, lines.join('\n'),
        buttons.length ? Markup.inlineKeyboard([buttons]) : {});
      sent = true;
    } catch (_) { sent = false; }
  }
  if (!sent) {
    cooldowns.delete(key);
    return ctx.reply(`Panggilan admin belum terkirim. Langsung chat WA bang admin ya: ${ADMIN_WA} (08.00–23.00 WIB).`);
  }
  stats.adminCalls++;
  return ctx.reply('🔔 Bang admin sudah dipanggil, ditunggu ya. Jam operasional 08.00–23.00 WIB.'
    + `\nOrder/claim mendesak: WA ${ADMIN_WA}.`);
}

// ---------- welcome ----------
const RESELLER_FORMAT = [
  'FORMAT DAFTAR RESELLER BEAST STORE',
  'Nama:',
  'Nomor WA:',
  'Username Telegram:',
  'Nama toko:',
  'Promosi lewat:',
].join('\n');

const RESELLER_FIELDS = [
  { key: 'name', label: 'Nama' },
  { key: 'wa', label: 'Nomor WA' },
  { key: 'telegram', label: 'Username Telegram' },
  { key: 'store', label: 'Nama toko' },
  { key: 'promo', label: 'Promosi lewat' },
];

// Deteksi format daftar reseller terisi (header boleh ada/tidak, urutan label sama).
// Mengembalikan null bila bukan format, atau {fields, missing, complete, empty, hasHeader}.
function parseResellerFormat(text) {
  const lines = String(text || '').split(/\r?\n/);
  const hasHeader = lines.some((line) => /FORMAT\s+DAFTAR\s+RESELLER\s+BEAST\s+STORE/i.test(line));
  const found = [];
  const fields = {};
  for (const rawLine of lines) {
    const m = rawLine.trim().match(/^\**\s*(Nama toko|Nomor WA|Username Telegram|Promosi lewat|Nama)\s*\**\s*[:：]\s*(.*?)\s*$/i);
    if (!m) continue;
    const def = RESELLER_FIELDS.find((f) => f.label.toLowerCase() === m[1].toLowerCase());
    if (!def) continue;
    found.push(def.key);
    let value = m[2].replace(/\**\s*$/, '').trim();
    if (/^[-–—.]+$/.test(value) || /^(belum|kosong|tidak ada)$/i.test(value)) value = '';
    if (!(def.key in fields) || (!fields[def.key] && value)) fields[def.key] = value;
  }
  const uniqueOrder = [...new Set(found)];
  const expected = RESELLER_FIELDS.map((f) => f.key).filter((k) => uniqueOrder.includes(k));
  if (!uniqueOrder.every((k, i) => k === expected[i])) return null; // urutan label tidak sama
  if (!hasHeader && uniqueOrder.length < 2) return null; // chat biasa, bukan format
  const missing = RESELLER_FIELDS.filter((f) => !fields[f.key]).map((f) => f.label);
  const empty = RESELLER_FIELDS.every((f) => !fields[f.key]);
  return { fields, missing, complete: missing.length === 0, empty, hasHeader };
}

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

function memberDisplayName(member) {
  const name = [member?.first_name, member?.last_name].filter(Boolean).join(' ').trim();
  return name || (member?.username ? '@' + member.username : 'kak');
}

function mentionMember(member) {
  const label = escapeHtml(memberDisplayName(member));
  return member?.id ? `<a href="tg://user?id=${member.id}">${label}</a>` : label;
}

function welcomeRegistrationBlock(member) {
  return `${mentionMember(member)}, silakan salin dan isi format ini ya:\n<pre>${escapeHtml(RESELLER_FORMAT)}</pre>`;
}

function renderWelcome(template, member, groupTitle) {
  return String(template || '')
    .replaceAll('{first_name}', member?.first_name || 'kak')
    .replaceAll('{username}', member?.username || '-')
    .replaceAll('{group_name}', groupTitle || 'BEAST STORE — GRUP SELLER');
}

function buildWelcomeMessage(template, member, groupTitle) {
  const welcome = escapeHtml(renderWelcome(template, member, groupTitle));
  const registration = welcomeRegistrationBlock(member);
  return { welcome, registration, full: `${welcome}\n\n${registration}` };
}

function truncateHtmlText(text, maxLength) {
  if (text.length <= maxLength) return text;
  let cut = text.slice(0, maxLength);
  const lastNewline = cut.lastIndexOf('\n');
  if (lastNewline > maxLength * 0.6) cut = cut.slice(0, lastNewline);
  return cut.replace(/&[#a-zA-Z0-9]*$/, '').trimEnd();
}

const welcomeMarkup = () => Markup.inlineKeyboard([
  [Markup.button.callback('📋 Pricelist', 'pl:menu'), Markup.button.callback('⚡ Menu Seller', 'panel:seller')],
  [Markup.button.callback('🎁 Order Web Toko Gratis', 'web:start')],
  [Markup.button.callback('🔔 Panggil Admin', 'admin:call')],
]);

async function sendWelcome(chatId, member, groupTitle) {
  const { welcome, registration, full } = buildWelcomeMessage(welcomeSettings.text, member, groupTitle);
  let photoId = welcomeSettings.imageFileId;
  if (!photoId && member?.id) {
    try {
      const photos = await bot.telegram.getUserProfilePhotos(member.id, 0, 1);
      const sizes = photos?.photos?.[0];
      if (sizes?.length) photoId = sizes[sizes.length - 1].file_id;
    } catch (_) {}
  }
  if (photoId) {
    let photoSent = false;
    try {
      if (full.length <= 1024) {
        return await bot.telegram.sendPhoto(chatId, photoId, {
          caption: full, parse_mode: 'HTML', ...welcomeMarkup(),
        });
      }
      await bot.telegram.sendPhoto(chatId, photoId, {
        caption: truncateHtmlText(welcome, 1024), parse_mode: 'HTML', ...welcomeMarkup(),
      });
      photoSent = true;
      return await bot.telegram.sendMessage(chatId, registration, { parse_mode: 'HTML' });
    } catch (e) {
      if (photoSent) throw e;
    }
  }
  if (full.length <= 4096) {
    return bot.telegram.sendMessage(chatId, full, { parse_mode: 'HTML', ...welcomeMarkup() });
  }
  await bot.telegram.sendMessage(chatId, truncateHtmlText(welcome, 4096), {
    parse_mode: 'HTML', ...welcomeMarkup(),
  });
  return bot.telegram.sendMessage(chatId, registration, { parse_mode: 'HTML' });
}

bot.on('new_chat_members', async (ctx) => {
  if (isGroup(ctx)) knownGroups.set(String(ctx.chat.id), ctx.chat.title || '-');
  if (!welcomeSettings.enabled) return;
  for (const member of ctx.message.new_chat_members || []) {
    if (member.is_bot) continue;
    try {
      await sendWelcome(ctx.chat.id, member, ctx.chat.title);
      stats.welcome++;
    } catch (e) { console.log('Welcome gagal:', e.message); }
  }
});

// ---------- registrasi seller ----------
async function startRegister(ctx) {
  if (isOwner(ctx)) return ctx.reply('Kamu ownernya, bang 👑 Tidak perlu daftar seller.');
  if (isApprovedSeller(ctx.from)) return ctx.reply('Kamu sudah terdaftar sebagai seller ✅ Ketik /seller buat menu.');
  if (sellers.get(String(ctx.from.id))?.status === 'pending') {
    return ctx.reply('Pendaftaranmu sudah masuk dan menunggu persetujuan bang admin ⏳');
  }
  if (approvedCount() >= MAX_SELLERS) {
    return ctx.reply('Kuota seller BEAST STORE sudah penuh (2 orang) 🙏 Nanti kalau ada slot kosong dibuka lagi ya.');
  }
  if (!isPrivate(ctx)) {
    const me = ctx.botInfo?.username;
    return ctx.reply('Daftar seller lewat chat pribadi bot ya, biar datamu tidak tampil di grup.',
      me ? Markup.inlineKeyboard([[Markup.button.url('📝 Daftar di Chat Pribadi', `https://t.me/${me}?start=register`)]]) : {});
  }
  pendingInput.set(String(ctx.from.id), { type: 'register' });
  return ctx.reply([
    '📝 DAFTAR SELLER BEAST STORE',
    '',
    'Kirim satu pesan dengan format ini:',
    '',
    'Nama toko: ',
    'WA/username: ',
    '',
    'Contoh:',
    'Nama toko: Toko Premiumku',
    'WA/username: 08xxxxxxxxxx',
  ].join('\n'));
}

async function handleRegisterInput(ctx, text) {
  let store = '';
  let contact = '';
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\s*(nama toko|toko)\s*[:：]\s*(.+)$/i);
    const c = line.match(/^\s*(wa|whatsapp|username|kontak|nomor)\s*\/?.*?[:：]\s*(.+)$/i);
    if (m) store = m[2].trim();
    else if (c) contact = c[2].trim();
  }
  if ((!store || !contact) && text.includes('|')) {
    const [a, b] = text.split('|').map((s) => s.trim());
    store = store || a; contact = contact || b;
  }
  if (!store || !contact) {
    return ctx.reply('Formatnya belum lengkap. Kirim lagi ya:\n\nNama toko: \nWA/username: ');
  }
  pendingInput.delete(String(ctx.from.id));
  const rec = {
    id: String(ctx.from.id), name: userLabel(ctx.from), username: ctx.from.username || null,
    store, contact, status: 'pending', at: nowWIB(),
  };
  sellers.set(rec.id, rec);
  stats.registrations++;
  const target = ownerChatId || OWNER_ID;
  let sent = false;
  if (target) {
    try {
      await bot.telegram.sendMessage(target, [
        '📝 PENDAFTARAN SELLER BARU', '',
        `Nama: ${rec.name}`, `ID: ${rec.id}`,
        `Nama toko: ${store}`, `WA/username: ${contact}`,
        `Waktu: ${rec.at}`,
        `Seller aktif sekarang: ${approvedCount()}/${MAX_SELLERS}`,
      ].join('\n'), Markup.inlineKeyboard([[
        Markup.button.callback('✅ Setujui', `reg:approve:${rec.id}`),
        Markup.button.callback('❌ Tolak', `reg:reject:${rec.id}`),
      ]]));
      sent = true;
    } catch (_) {}
  }
  rec.notified = sent;
  return ctx.reply(sent
    ? 'Pendaftaranmu sudah dikirim ke bang admin ✅ Ditunggu persetujuannya ya.'
    : `Pendaftaranmu tersimpan, tapi DM admin belum terkirim. Kabari bang admin di WA ${ADMIN_WA} ya.`);
}

// Format daftar terisi (dari welcome grup / chat pribadi) -> simpan pending + teruskan ke admin.
function replyTagged(ctx, message) {
  return ctx.reply(`${mentionMember(ctx.from)}, ${message}`, { parse_mode: 'HTML' });
}

function registrationOwnerLines(ctx, fields, title) {
  const msgLink = messageLink(ctx);
  return [
    title, '',
    `Nama: ${fields.name}`,
    `Nomor WA: ${fields.wa}`,
    `Username Telegram: ${fields.telegram}`,
    `Nama toko: ${fields.store}`,
    `Promosi lewat: ${fields.promo}`, '',
    `Pengirim Telegram: ${userLabel(ctx.from)}`,
    `ID: ${ctx.from.id}`,
    `Grup asal: ${isGroup(ctx) ? `${ctx.chat.title || '-'} (${ctx.chat.id})` : 'Chat pribadi bot'}`,
    `Waktu: ${nowWIB()}`,
    `Seller aktif sekarang: ${approvedCount()}/${MAX_SELLERS}`,
    ...(msgLink ? [`Link pesan: ${msgLink}`] : []),
  ];
}

async function notifyOwnerRegistration(ctx, rec) {
  const target = ownerChatId || OWNER_ID;
  if (!target) { rec.notified = false; return false; }
  const rows = [[
    Markup.button.callback('✅ Setujui', `reg:approve:${rec.id}`),
    Markup.button.callback('❌ Tolak', `reg:reject:${rec.id}`),
  ]];
  const extra = [];
  if (ctx.from.username) extra.push(Markup.button.url('💬 Chat Pendaftar', `https://t.me/${ctx.from.username}`));
  const msgLink = messageLink(ctx);
  if (msgLink) extra.push(Markup.button.url('🔗 Lihat Pesan di Grup', msgLink));
  if (extra.length) rows.push(extra);
  try {
    await bot.telegram.sendMessage(target,
      registrationOwnerLines(ctx, rec.registration, '📝 Pendaftaran Reseller Baru').join('\n'),
      Markup.inlineKeyboard(rows));
    rec.notified = true;
    return true;
  } catch (_) {
    rec.notified = false;
    return false;
  }
}

async function notifyOwnerSlotFull(ctx, fields) {
  const target = ownerChatId || OWNER_ID;
  if (!target) return false;
  const rows = [];
  const extra = [];
  if (ctx.from.username) extra.push(Markup.button.url('💬 Chat Pendaftar', `https://t.me/${ctx.from.username}`));
  const msgLink = messageLink(ctx);
  if (msgLink) extra.push(Markup.button.url('🔗 Lihat Pesan di Grup', msgLink));
  if (extra.length) rows.push(extra);
  try {
    await bot.telegram.sendMessage(target, [
      ...registrationOwnerLines(ctx, fields, '📝 Pendaftar Reseller Saat Slot Penuh'),
      '',
      'Slot seller sudah penuh, pendaftaran ini tidak disimpan sebagai pending.',
    ].join('\n'), rows.length ? Markup.inlineKeyboard(rows) : {});
    return true;
  } catch (_) {
    return false;
  }
}

// Mengembalikan true bila pesan adalah format daftar (sudah ditangani / sengaja diabaikan).
async function handleResellerFormat(ctx, text) {
  const parsed = parseResellerFormat(text);
  if (!parsed) return false;
  if (!ctx.from || ctx.from.is_bot || isOwner(ctx)) return true; // bot/owner tidak memicu
  if (parsed.empty) return true; // format kosong dari welcome tidak memicu apa pun
  if (isGroup(ctx)) knownGroups.set(String(ctx.chat.id), ctx.chat.title || '-');

  if (!parsed.complete) {
    const key = `regformat-incomplete:${ctx.chat.id}:${ctx.from.id}:${parsed.missing.join(',')}`;
    if (!cooldownHit(key, 30000)) {
      await replyTagged(ctx, `format daftarmu belum lengkap. Yang belum diisi: ${parsed.missing.join(', ')}. `
        + 'Isi lalu kirim lagi format lengkapnya ya.');
    }
    return true;
  }

  const fields = parsed.fields;
  const existing = sellers.get(String(ctx.from.id));

  if (existing?.status === 'approved') {
    pendingInput.delete(String(ctx.from.id));
    if (!cooldownHit(`regformat-approved:${ctx.from.id}`, 60000)) {
      await replyTagged(ctx, 'kamu sudah terdaftar sebagai seller BEAST STORE ✅ Ketik /seller buat menu.');
    }
    return true;
  }

  if (existing?.status === 'pending') {
    pendingInput.delete(String(ctx.from.id));
    if (existing.notified) {
      if (!cooldownHit(`regformat-duplicate:${ctx.from.id}`, 60000)) {
        await replyTagged(ctx, 'format pendaftaranmu sudah diterima dan sudah diteruskan ke admin ⏳ '
          + 'Tunggu persetujuannya ya, tidak perlu kirim ulang.');
      }
      return true;
    }
    // DM admin sebelumnya gagal: perbarui data lalu coba teruskan lagi (anti-spam 1 menit).
    if (cooldownHit(`regformat-retry:${ctx.from.id}`, 60000)) return true;
    Object.assign(existing, {
      name: fields.name, username: ctx.from.username || null,
      store: fields.store, contact: fields.wa, registration: fields,
    });
    const sentRetry = await notifyOwnerRegistration(ctx, existing);
    await replyTagged(ctx, sentRetry
      ? 'format pendaftaranmu diterima dan sudah diteruskan ke admin ✅ Tunggu persetujuannya ya.'
      : `format pendaftaranmu diterima, tapi belum terkirim ke admin. Tolong kabari bang admin di WA ${ADMIN_WA} ya.`);
    return true;
  }

  if (approvedCount() >= MAX_SELLERS) {
    pendingInput.delete(String(ctx.from.id));
    if (cooldownHit(`regformat-full-reply:${ctx.from.id}`, 60000)) return true;
    let note = '';
    const dmKey = `regformat-full-dm:${ctx.from.id}`;
    if (!cooldownHit(dmKey, 10 * 60 * 1000)) {
      const sentFull = await notifyOwnerSlotFull(ctx, fields);
      if (!sentFull) {
        cooldowns.delete(dmKey);
        note = ` Info ke admin belum terkirim, boleh kabari bang admin di WA ${ADMIN_WA} ya.`;
      }
    }
    await replyTagged(ctx, `maaf, slot reseller BEAST STORE sudah penuh (${MAX_SELLERS} orang) 🙏 `
      + `Pendaftaranmu belum bisa disimpan saat ini.${note}`);
    return true;
  }

  const rec = {
    id: String(ctx.from.id), name: fields.name, username: ctx.from.username || null,
    store: fields.store, contact: fields.wa, registration: fields,
    status: 'pending', at: nowWIB(), notified: false,
  };
  sellers.set(rec.id, rec);
  stats.registrations++;
  pendingInput.delete(String(ctx.from.id));
  const sent = await notifyOwnerRegistration(ctx, rec);
  await replyTagged(ctx, sent
    ? 'format pendaftaranmu diterima dan sudah diteruskan ke admin ✅ Tunggu persetujuannya ya.'
    : `format pendaftaranmu diterima, tapi belum terkirim ke admin. Tolong kabari bang admin di WA ${ADMIN_WA} ya.`);
  return true;
}

async function decideSeller(ctx, userId, approve) {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner.', { show_alert: true });
  const rec = sellers.get(String(userId));
  if (!rec) return ctx.answerCbQuery('Data seller tidak ditemukan (mungkin bot baru restart).', { show_alert: true });
  if (approve && rec.status !== 'approved' && approvedCount() >= MAX_SELLERS) {
    return ctx.answerCbQuery(`Kuota seller sudah penuh (${MAX_SELLERS} orang).`, { show_alert: true });
  }
  rec.status = approve ? 'approved' : 'rejected';
  await ctx.answerCbQuery(approve ? 'Seller disetujui ✅' : 'Seller ditolak ❌').catch(() => {});
  await safeEdit(ctx, `${approve ? '✅ Seller disetujui' : '❌ Seller ditolak'}: ${rec.name}\nToko: ${rec.store}\nKontak: ${rec.contact}`);
  try {
    await bot.telegram.sendMessage(rec.id, approve
      ? '🎉 Kamu diterima jadi seller BEAST STORE!\nKetik /seller buat buka menu, /pricelist buat harga, dan tombol Buat Order buat order ke admin.\nSelamat bergabung, dibimbing dari nol ya 💜'
      : 'Maaf, pendaftaran seller kamu belum bisa diterima saat ini 🙏 Terima kasih sudah minat gabung BEAST STORE.');
  } catch (_) {}
}

// ---------- order web toko gratis (khusus reseller disetujui) ----------
const WEB_ORDER_STEPS = [
  { key: 'store', label: 'Nama toko', prompt: 'Nama tokonya apa? Contoh: Sinta Store' },
  { key: 'username', label: 'Username toko', prompt: 'Username tokonya apa? Contoh: @sintastore (boleh tanpa @)' },
  { key: 'wa', label: 'Nomor WA order', prompt: 'Nomor WA buat order pembeli berapa? Contoh: 0812xxxxxxxx' },
  { key: 'theme', label: 'Warna/tema', prompt: 'Warna/tema webnya mau apa? Contoh: hitam ungu' },
  { key: 'bio', label: 'Bio toko', prompt: 'Bio tokonya tulis apa? Contoh: APK premium bergaransi, fast respon' },
  { key: 'hours', label: 'Jam operasional', prompt: 'Jam operasionalnya jam berapa? Contoh: 08.00–23.00 WIB' },
  { key: 'products', label: 'Produk + harga jual', prompt: 'Produk + harga jual kamu apa aja? Boleh tulis “ikut katalog BEAST STORE” kalau mau sama.' },
  { key: 'notes', label: 'Catatan/logo/QR', prompt: 'Catatan tambahan, logo, atau QR pembayaran boleh menyusul. Tulis catatannya, atau ketik - kalau belum ada.' },
];
const canOrderWeb = (ctx) => isOwner(ctx) || isApprovedSeller(ctx.from);
const webCancelMarkup = () => Markup.inlineKeyboard([[Markup.button.callback('❌ Batal', 'web:cancel')]]);

function webOrderSummary(answers) {
  return [
    '🎁 ORDER WEB TOKO GRATIS',
    'Khusus reseller BEAST STORE yang sudah disetujui.',
    '',
    ...WEB_ORDER_STEPS.map((s) => `${s.label}: ${answers[s.key] || '-'}`),
  ].join('\n');
}

async function notifyOwnerWebOrder(ctx, rec) {
  const target = ownerChatId || OWNER_ID;
  if (!target) { rec.notified = false; return false; }
  const rows = [];
  if (ctx.from.username) {
    rows.push([Markup.button.url('💬 Chat Reseller', `https://t.me/${ctx.from.username}`)]);
  }
  try {
    await bot.telegram.sendMessage(target, [
      '🎁 Order Web Toko Gratis Reseller', '',
      ...WEB_ORDER_STEPS.map((s) => `${s.label}: ${rec.answers[s.key] || '-'}`), '',
      `Reseller Telegram: ${userLabel(ctx.from)}`,
      `ID: ${ctx.from.id}`,
      `Waktu: ${nowWIB()}`,
    ].join('\n'), rows.length ? Markup.inlineKeyboard(rows) : {});
    rec.notified = true;
    return true;
  } catch (_) {
    rec.notified = false;
    return false;
  }
}

async function startWebOrder(ctx) {
  rememberOwner(ctx);
  if (!canOrderWeb(ctx)) {
    const status = sellers.get(String(ctx.from?.id))?.status;
    const message = status === 'pending'
      ? '🎁 Order Web Toko Gratis khusus reseller yang sudah disetujui. Pendaftaranmu masih menunggu persetujuan bang admin ya, setelah disetujui tombol ini bisa dipakai.'
      : status === 'rejected'
        ? '🎁 Order Web Toko Gratis khusus reseller yang sudah disetujui. Pendaftaranmu belum bisa diterima, boleh daftar lagi lewat tombol Daftar Seller ya.'
        : '🎁 Order Web Toko Gratis khusus reseller yang sudah disetujui. Daftar seller dulu ya, setelah disetujui bang admin tombol ini bisa dipakai.';
    return ctx.reply(message, Markup.inlineKeyboard([
      [Markup.button.callback('📝 Daftar Seller', 'reg:start')],
      [Markup.button.callback('⚡ Menu Seller', 'panel:seller')],
    ]));
  }
  const existing = webOrders.get(String(ctx.from.id));
  if (existing?.status === 'pending') {
    if (existing.notified) {
      if (!cooldownHit(`weborder-duplicate:${ctx.from.id}`, 60000)) {
        return ctx.reply('🎁 Order web toko gratismu sudah diterima dan sudah diteruskan ke admin ⏳ '
          + 'Tunggu dibuatkan ya, tidak perlu order ulang.');
      }
      return;
    }
    if (cooldownHit(`weborder-retry:${ctx.from.id}`, 60000)) return;
    const sentRetry = await notifyOwnerWebOrder(ctx, existing);
    return ctx.reply(sentRetry
      ? '🎁 Order web toko gratismu sudah diteruskan ke admin ✅ Tunggu dibuatkan ya.'
      : `🎁 Order web toko gratismu belum terkirim ke admin. Tolong kabari bang admin di WA ${ADMIN_WA} ya.`);
  }
  if (!isPrivate(ctx)) {
    const me = ctx.botInfo?.username;
    return ctx.reply('🎁 Isi data web toko gratisnya lewat chat pribadi bot ya, biar datamu tidak tampil di grup.',
      me ? Markup.inlineKeyboard([[Markup.button.url('🎁 Order Web Toko Gratis', `https://t.me/${me}?start=weborder`)]]) : {});
  }
  pendingInput.set(String(ctx.from.id), { type: 'webOrder', data: { step: 0, answers: {} } });
  return ctx.reply('🎁 ORDER WEB TOKO GRATIS\n'
    + 'Khusus reseller BEAST STORE yang sudah disetujui. Isi datanya satu-satu ya.\n\n'
    + `(1/${WEB_ORDER_STEPS.length}) ${WEB_ORDER_STEPS[0].prompt}`, webCancelMarkup());
}

async function handleWebOrderInput(ctx, text) {
  const pending = pendingInput.get(String(ctx.from.id));
  if (pending?.type !== 'webOrder') return false;
  const { step, answers } = pending.data;
  const current = WEB_ORDER_STEPS[step];
  const value = String(text || '').trim();
  if (!value || (value === '-' && current.key !== 'notes')) {
    await ctx.reply(`Isi dulu ya: ${current.prompt}`, webCancelMarkup());
    return true;
  }
  answers[current.key] = value;
  const next = step + 1;
  if (next < WEB_ORDER_STEPS.length) {
    pendingInput.set(String(ctx.from.id), { type: 'webOrder', data: { step: next, answers } });
    await ctx.reply(`(${next + 1}/${WEB_ORDER_STEPS.length}) ${WEB_ORDER_STEPS[next].prompt}`, webCancelMarkup());
    return true;
  }
  pendingInput.set(String(ctx.from.id), { type: 'webOrderConfirm', data: { answers } });
  await ctx.reply(`${webOrderSummary(answers)}\n\nDatanya sudah benar?`, Markup.inlineKeyboard([
    [Markup.button.callback('✅ Kirim ke Admin', 'web:send')],
    [Markup.button.callback('🔁 Ulangi', 'web:restart'), Markup.button.callback('❌ Batal', 'web:cancel')],
  ]));
  return true;
}

async function confirmWebOrder(ctx) {
  if (!canOrderWeb(ctx)) {
    return ctx.reply('🎁 Order Web Toko Gratis khusus reseller yang sudah disetujui. Daftar seller dulu ya.',
      Markup.inlineKeyboard([[Markup.button.callback('📝 Daftar Seller', 'reg:start')]]));
  }
  const existing = webOrders.get(String(ctx.from.id));
  if (existing?.status === 'pending') {
    pendingInput.delete(String(ctx.from.id));
    if (existing.notified) {
      return safeEdit(ctx, '🎁 Order web toko gratismu sudah diterima dan sudah diteruskan ke admin ⏳ '
        + 'Tunggu dibuatkan ya, tidak perlu order ulang.', sellerPanelMarkup(ctx));
    }
    if (cooldownHit(`weborder-retry:${ctx.from.id}`, 60000)) return;
    const sentRetry = await notifyOwnerWebOrder(ctx, existing);
    return safeEdit(ctx, sentRetry
      ? '🎁 Order web toko gratismu sudah diteruskan ke admin ✅ Tunggu dibuatkan ya.'
      : `🎁 Order web toko gratismu belum terkirim ke admin. Tolong kabari bang admin di WA ${ADMIN_WA} ya.`,
    sellerPanelMarkup(ctx));
  }
  const pending = pendingInput.get(String(ctx.from.id));
  if (pending?.type !== 'webOrderConfirm' || !pending.data?.answers) {
    return ctx.reply('Data order webnya tidak ditemukan. Tekan tombol 🎁 Order Web Toko Gratis lagi ya.',
      sellerPanelMarkup(ctx));
  }
  const rec = {
    id: String(ctx.from.id), answers: pending.data.answers,
    status: 'pending', at: nowWIB(), notified: false,
  };
  webOrders.set(rec.id, rec);
  stats.webOrders++;
  pendingInput.delete(String(ctx.from.id));
  const sent = await notifyOwnerWebOrder(ctx, rec);
  return safeEdit(ctx, sent
    ? '🎁 Order web toko gratismu sudah diteruskan ke admin ✅ Tunggu dibuatkan ya. Logo dan QR pembayaran boleh menyusul ke bang admin.'
    : `🎁 Order web toko gratismu belum terkirim ke admin. Tolong kabari bang admin di WA ${ADMIN_WA} ya.`,
  sellerPanelMarkup(ctx));
}

// ---------- order center ----------
function makeOrderCode() {
  let code;
  do {
    code = 'BST-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  } while (orders.has(code));
  return code;
}

async function startOrder(ctx) {
  if (!canOrder(ctx)) {
    return ctx.reply('Buat Order khusus seller terdaftar ya. Daftar dulu lewat tombol Daftar Seller (kuota 2 orang).',
      Markup.inlineKeyboard([[Markup.button.callback('📝 Daftar Seller', 'reg:start')],
        [Markup.button.callback('📋 Lihat Pricelist', 'pl:menu')]]));
  }
  if (!isPrivate(ctx)) {
    const me = ctx.botInfo?.username;
    return ctx.reply('Order detailnya lewat chat pribadi bot ya, biar data order tidak tampil di grup.',
      me ? Markup.inlineKeyboard([[Markup.button.url('🛒 Buat Order di Chat Pribadi', `https://t.me/${me}?start=order`)]]) : {});
  }
  const products = await fetchCatalog();
  if (!products.length) return ctx.reply('Katalog belum bisa dimuat, coba lagi sebentar ya.');
  const rows = [];
  let row = [];
  for (const c of CATEGORIES) {
    if (!products.some((p) => p.category === c.key)) continue;
    row.push(Markup.button.callback(c.label, `ord:cat:${c.key}`));
    if (row.length === 2) { rows.push(row); row = []; }
  }
  if (row.length) rows.push(row);
  rows.push([Markup.button.callback('⚡ Menu Seller', 'panel:seller')]);
  const text = '🛒 BUAT ORDER\nPilih kategori produk dulu 👇';
  if (ctx.callbackQuery) return safeEdit(ctx, text, Markup.inlineKeyboard(rows));
  return ctx.reply(text, Markup.inlineKeyboard(rows));
}

async function orderPickProduct(ctx, key) {
  const products = (await fetchCatalog()).filter((p) => p.category === key);
  const rows = products.map((p) => [Markup.button.callback(p.name.slice(0, 40), `ord:p:${p.id}`)]);
  rows.push([Markup.button.callback('⬅️ Kategori', 'ord:start')]);
  return safeEdit(ctx, `🛒 ${catLabel(key)}\nPilih produk 👇`, Markup.inlineKeyboard(rows));
}

async function orderPickVariant(ctx, productId) {
  const product = (await fetchCatalog()).find((p) => String(p.id) === String(productId));
  if (!product) return ctx.answerCbQuery('Produk tidak ditemukan.', { show_alert: true });
  const variants = product.variants.length ? product.variants
    : [{ id: `price:${product.id}`, name: 'Paket', price: product.price || 0 }];
  const rows = variants.map((v) => [Markup.button.callback(
    `${v.name} — ${fmtRp(v.price)}`.slice(0, 60), `ord:v:${v.id}`)]);
  rows.push([Markup.button.callback('⬅️ Produk', `ord:cat:${product.category}`)]);
  orderDrafts.set(String(ctx.from.id), { productId: product.id });
  return safeEdit(ctx, `🛒 ${product.name}\nPilih varian 👇`, Markup.inlineKeyboard(rows));
}

async function orderPickQty(ctx, variantId) {
  const products = await fetchCatalog();
  let found = null;
  for (const p of products) {
    const v = p.variants.find((x) => String(x.id) === String(variantId));
    if (v) { found = { product: p, variant: v }; break; }
    if (variantId === `price:${p.id}`) {
      found = { product: p, variant: { id: variantId, name: 'Paket', price: p.price || 0 } };
      break;
    }
  }
  if (!found) return ctx.answerCbQuery('Varian tidak ditemukan.', { show_alert: true });
  orderDrafts.set(String(ctx.from.id), {
    productId: found.product.id, productName: found.product.name,
    variantId: found.variant.id, variantName: found.variant.name,
    price: Number(found.variant.price || 0),
  });
  return safeEdit(ctx,
    `🛒 ${found.product.name}\n◆ ${found.variant.name} — ${fmtRp(found.variant.price)}\n\nPilih jumlah 👇`,
    Markup.inlineKeyboard([
      [1, 2, 3, 5].map((n) => Markup.button.callback(String(n), `ord:q:${n}`)),
      [Markup.button.callback('✏️ Ketik Jumlah Sendiri', 'ord:qcustom')],
      [Markup.button.callback('⬅️ Varian', `ord:p:${found.product.id}`)],
    ]));
}

async function orderSummary(ctx, qty) {
  const draft = orderDrafts.get(String(ctx.from.id));
  if (!draft || !draft.variantName) return ctx.reply('Draft order kosong, mulai lagi dari /seller ya.');
  draft.qty = qty;
  draft.total = draft.price * qty;
  const text = [
    '🛒 RINGKASAN ORDER', '',
    `Produk: ${draft.productName}`,
    `Varian: ${draft.variantName}`,
    `Harga satuan: ${fmtRp(draft.price)}`,
    `Jumlah: ${qty}`,
    `Total: ${fmtRp(draft.total)}`,
    '',
    'Bayar dulu lewat DANA, kirim bukti pembayaran, baru order diteruskan ke bang admin.',
    'Lanjut ke pembayaran?',
  ].join('\n');
  const markup = Markup.inlineKeyboard([
    [Markup.button.callback('💳 Lanjut Bayar', 'ord:confirm')],
    [Markup.button.callback('🔄 Ulangi', 'ord:start'), Markup.button.callback('❌ Batal', 'ord:cancel')],
  ]);
  if (ctx.callbackQuery) return safeEdit(ctx, text, markup);
  return ctx.reply(text, markup);
}

async function confirmOrder(ctx) {
  const draft = orderDrafts.get(String(ctx.from.id));
  if (!draft || !draft.qty) return ctx.answerCbQuery('Draft order kosong.', { show_alert: true });
  const code = makeOrderCode();
  const order = {
    code, ...draft, status: 'menunggu pembayaran', notified: false,
    userId: String(ctx.from.id), chatId: ctx.chat.id,
    userLabel: userLabel(ctx.from), at: nowWIB(),
  };
  orders.set(code, order);
  orderDrafts.delete(String(ctx.from.id));
  stats.ordersCreated++;
  await ctx.answerCbQuery('Order dibuat, lanjut bayar ya.').catch(() => {});
  const caption = [
    `💳 PEMBAYARAN ORDER ${code}`, '',
    `${order.productName} — ${order.variantName} x${order.qty}`,
    `Total yang harus dibayar: ${fmtRp(order.total)}`,
    '',
    'Scan QR DANA ini, bayar sesuai total di atas.',
    'Setelah bayar, tekan tombol Sudah Bayar lalu kirim screenshot bukti pembayarannya.',
    'Order baru diteruskan ke bang admin setelah bukti pembayaran masuk.',
  ].join('\n');
  const markup = Markup.inlineKeyboard([
    [Markup.button.callback('✅ Sudah Bayar, Kirim Bukti', `ordpay:${code}`)],
    [Markup.button.callback('❌ Batalkan Order', `ordpaycancel:${code}`)],
  ]);
  try {
    await ctx.replyWithPhoto(DANA_QR_URL, { caption, ...markup });
  } catch (_) {
    await ctx.reply(`${caption}\n\nQR DANA: ${DANA_QR_URL}`, markup);
  }
}

async function startPaymentProof(ctx, code) {
  const order = orders.get(code);
  if (!order || order.userId !== String(ctx.from.id)) {
    return ctx.answerCbQuery('Order tidak ditemukan.', { show_alert: true });
  }
  if (order.status !== 'menunggu pembayaran') {
    return ctx.answerCbQuery(`Order ini statusnya: ${order.status}.`, { show_alert: true });
  }
  pendingInput.set(String(ctx.from.id), { type: 'paymentProof', data: { code } });
  await ctx.answerCbQuery().catch(() => {});
  return ctx.reply([
    `Kirim screenshot bukti pembayaran order ${code} ke chat ini ya.`,
    `Total: ${fmtRp(order.total)}`,
    'Setelah bukti masuk, order langsung diteruskan ke bang admin.',
  ].join('\n'));
}

async function cancelPaymentOrder(ctx, code) {
  const order = orders.get(code);
  if (!order || order.userId !== String(ctx.from.id)) {
    return ctx.answerCbQuery('Order tidak ditemukan.', { show_alert: true });
  }
  if (order.status !== 'menunggu pembayaran') {
    return ctx.answerCbQuery(`Order ini statusnya: ${order.status}.`, { show_alert: true });
  }
  order.status = 'dibatalkan';
  const pending = pendingInput.get(String(ctx.from.id));
  if (pending?.type === 'paymentProof' && pending.data?.code === code) {
    pendingInput.delete(String(ctx.from.id));
  }
  await ctx.answerCbQuery('Order dibatalkan.').catch(() => {});
  return ctx.reply(`Order ${code} dibatalkan.`, sellerPanelMarkup(ctx));
}

async function handlePaymentProof(ctx) {
  const pending = pendingInput.get(String(ctx.from.id));
  if (pending?.type !== 'paymentProof') return false;
  const order = orders.get(pending.data?.code);
  if (!order || order.userId !== String(ctx.from.id)) {
    pendingInput.delete(String(ctx.from.id));
    await ctx.reply('Order tidak ditemukan, buat order baru lewat /seller ya.');
    return true;
  }
  if (order.status !== 'menunggu pembayaran') {
    pendingInput.delete(String(ctx.from.id));
    await ctx.reply(`Order ${order.code} statusnya: ${order.status}.`);
    return true;
  }
  const photos = ctx.message.photo || [];
  const fileId = photos[photos.length - 1]?.file_id;
  if (!fileId) {
    await ctx.reply('Kirim bukti pembayarannya sebagai foto/screenshot ya.');
    return true;
  }
  order.status = 'bukti pembayaran terkirim';
  order.paidAt = nowWIB();
  pendingInput.delete(String(ctx.from.id));
  const detail = [
    `🛒 ORDER BARU ${order.code}`, '',
    `Seller: ${order.userLabel} (ID ${order.userId})`,
    `Produk: ${order.productName}`,
    `Varian: ${order.variantName}`,
    `Harga satuan: ${fmtRp(order.price)}`,
    `Jumlah: ${order.qty}`,
    `Total: ${fmtRp(order.total)}`,
    `Order dibuat: ${order.at}`,
    `Bukti bayar masuk: ${order.paidAt}`,
    'Status: bukti pembayaran terkirim, cek DANA lalu ambil order.',
  ].join('\n');
  const target = ownerChatId || OWNER_ID;
  let sent = false;
  if (target) {
    try {
      await bot.telegram.sendPhoto(target, fileId, {
        caption: detail,
        ...Markup.inlineKeyboard([
          [Markup.button.callback('✅ Ambil Order', `ordst:${order.code}:take`),
           Markup.button.callback('📦 Kirim Account', `ordsend:${order.code}`)],
          [Markup.button.callback('✔️ Selesai', `ordst:${order.code}:done`),
           Markup.button.callback('❌ Batal', `ordst:${order.code}:cancel`)],
        ]),
      });
      sent = true;
      order.notified = true;
    } catch (_) {}
  }
  await ctx.reply(sent
    ? `✅ Bukti pembayaran order ${order.code} diterima dan sudah diteruskan ke bang admin. Tunggu admin cek pembayaran dan proses produknya ya.`
    : `Bukti pembayaran order ${order.code} diterima, tapi DM admin belum terkirim. Tolong teruskan bukti ini ke WA bang admin ${ADMIN_WA} ya.`,
  sellerPanelMarkup(ctx));
  return true;
}

async function decideOrder(ctx, code, action) {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner.', { show_alert: true });
  const order = orders.get(code);
  if (!order) return ctx.answerCbQuery('Order tidak ditemukan (mungkin bot baru restart).', { show_alert: true });
  const statusMap = { take: 'diproses admin', done: 'selesai', cancel: 'dibatalkan' };
  order.status = statusMap[action] || order.status;
  if (action === 'done') stats.ordersDone++;
  await ctx.answerCbQuery(`Order ${code}: ${order.status}`).catch(() => {});
  await safeEdit(ctx, [
    `🛒 ORDER ${code}`, '',
    `Seller: ${order.userLabel}`,
    `Produk: ${order.productName}`,
    `Varian: ${order.variantName} x${order.qty}`,
    `Total: ${fmtRp(order.total)}`,
    `Status: ${order.status}`,
    action === 'take' ? 'Tekan 📦 Kirim Account untuk mengirim account/produk ke seller.' : '',
  ].filter(Boolean).join('\n'), action === 'take' ? Markup.inlineKeyboard([
    [Markup.button.callback('📦 Kirim Account', `ordsend:${code}`)],
    [Markup.button.callback('✔️ Selesai', `ordst:${code}:done`),
     Markup.button.callback('❌ Batal', `ordst:${code}:cancel`)],
  ]) : undefined);
  try {
    await bot.telegram.sendMessage(order.chatId,
      `🛒 Order ${code} statusnya sekarang: ${order.status}.\n${order.productName} — ${order.variantName} x${order.qty} (${fmtRp(order.total)})`);
  } catch (_) {}
}


async function startSendAccount(ctx, code) {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner.', { show_alert: true });
  const order = orders.get(code);
  if (!order) return ctx.answerCbQuery('Order tidak ditemukan (mungkin bot baru restart).', { show_alert: true });
  if (['selesai', 'dibatalkan'].includes(order.status)) {
    return ctx.answerCbQuery(`Order ini statusnya: ${order.status}.`, { show_alert: true });
  }
  pendingInput.set(String(ctx.from.id), { type: 'sendAccount', data: { code } });
  await ctx.answerCbQuery().catch(() => {});
  return ctx.reply([
    `📦 Kirim account untuk order ${code}`,
    `${order.productName} — ${order.variantName} x${order.qty}`,
    `Seller: ${order.userLabel}`,
    '',
    'Tempel account/produknya di chat ini ya, bang. Bisa teks email/password/link undangan, atau kirim sebagai foto.',
    'Bot akan meneruskannya ke seller, lalu order otomatis ditandai selesai.',
  ].join('\n'));
}

async function deliverAccount(ctx, order, content, photoFileId) {
  const header = [
    `📦 ORDER ${order.code} SELESAI`, '',
    `Produk: ${order.productName}`,
    `Varian: ${order.variantName} x${order.qty}`,
    '',
    'Account/produk dari BEAST STORE:',
  ].join('\n');
  try {
    if (photoFileId) {
      await bot.telegram.sendPhoto(order.chatId, photoFileId, {
        caption: `${header}\n${content || ''}`.slice(0, 1024),
      });
    } else {
      await bot.telegram.sendMessage(order.chatId, `${header}\n${content}`);
    }
  } catch (_) {
    return ctx.reply(`Account order ${order.code} belum terkirim ke seller. Coba tekan 📦 Kirim Account lagi ya.`);
  }
  order.status = 'selesai';
  order.deliveredAt = nowWIB();
  stats.ordersDone++;
  pendingInput.delete(String(ctx.from.id));
  return ctx.reply(`✅ Account order ${order.code} sudah dikirim ke ${order.userLabel}. Order ditandai selesai.`);
}

async function handleSendAccountText(ctx, text) {
  const pending = pendingInput.get(String(ctx.from.id));
  if (!isOwner(ctx) || pending?.type !== 'sendAccount') return false;
  const order = orders.get(pending.data?.code);
  if (!order) {
    pendingInput.delete(String(ctx.from.id));
    await ctx.reply('Order tidak ditemukan, mungkin bot baru restart.');
    return true;
  }
  await deliverAccount(ctx, order, text, null);
  return true;
}

async function handleSendAccountPhoto(ctx) {
  const pending = pendingInput.get(String(ctx.from.id));
  if (!isOwner(ctx) || pending?.type !== 'sendAccount') return false;
  const order = orders.get(pending.data?.code);
  if (!order) {
    pendingInput.delete(String(ctx.from.id));
    await ctx.reply('Order tidak ditemukan, mungkin bot baru restart.');
    return true;
  }
  const photos = ctx.message.photo || [];
  const fileId = photos[photos.length - 1]?.file_id;
  if (!fileId) return false;
  await deliverAccount(ctx, order, ctx.message.caption || '', fileId);
  return true;
}

// ---------- set pricelist (owner) ----------
function parsePrice(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/^rp\s*/, '');
  const m = s.match(/^([\d.,]+)\s*(rb|k)?$/);
  if (!m) return null;
  let num = m[1];
  if (m[2]) num = num.replace(',', '.');
  else num = num.replace(/\./g, '').replace(',', '.');
  const value = parseFloat(num) * (m[2] ? 1000 : 1);
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

const CATEGORY_HEADERS = ['APK STREAMING', 'APK EDITING', 'APK MUSIK', 'APK BELAJAR', 'APK AI', 'JASA', 'LAINNYA', 'STREAMING', 'EDITING', 'MUSIK', 'BELAJAR', 'AI'];

function parsePricelist(text) {
  const items = new Map(); // productLower -> {name, variants: Map}
  const errors = [];
  let current = null;
  const addVariant = (productName, variantName, price) => {
    const key = productName.toLowerCase();
    if (!items.has(key)) items.set(key, { name: productName, variants: new Map() });
    items.get(key).variants.set(variantName.toLowerCase(), { name: variantName, price });
  };
  for (const rawLine of String(text || '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const plain = line.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    if (/CARA ORDER/.test(plain)) break;
    if (CATEGORY_HEADERS.includes(plain)) { current = null; continue; }
    if (/PRICELIST|BEAST STORE|TRUSTED SELLER|NO RIBET|BERGARANSI/.test(plain) && !line.startsWith('★')) continue;
    if (line.includes('|')) {
      const parts = line.split('|').map((s) => s.trim());
      if (parts.length !== 3) { errors.push(line); continue; }
      const price = parsePrice(parts[2]);
      if (!parts[0] || !parts[1] || price == null) { errors.push(line); continue; }
      addVariant(parts[0], parts[1], price);
      continue;
    }
    if (line.startsWith('★')) {
      current = line.replace(/^★\s*/, '').trim();
      if (!current) errors.push(line);
      continue;
    }
    const vm = line.match(/^[◆\-•]\s*(.+)\s[—–-]\s((?:Rp)?[\d.,]+\s*(?:rb|k)?)$/i);
    if (vm && current) {
      const price = parsePrice(vm[2]);
      if (price == null) { errors.push(line); continue; }
      addVariant(current, vm[1].trim(), price);
      continue;
    }
    errors.push(line);
  }
  const list = [...items.values()].map((p) => ({
    name: p.name,
    variants: [...p.variants.values()].sort((a, b) => a.price - b.price),
  })).filter((p) => p.variants.length);
  return { items: list, errors };
}

async function previewPricelist(ctx, text) {
  const { items, errors } = parsePricelist(text);
  if (errors.length) {
    return ctx.reply('Ada baris yang tidak terbaca, belum disimpan:\n'
      + errors.slice(0, 10).map((e) => `• ${e}`).join('\n')
      + '\n\nPerbaiki lalu kirim lagi ya, bang.');
  }
  if (!items.length) return ctx.reply('Tidak ada produk terbaca. Pakai format rapi berkategori atau Produk | Varian | Harga.');
  if (items.length > 60) return ctx.reply('Terlalu banyak produk (maksimal 60).');
  const token = Math.random().toString(36).slice(2, 10);
  pricelistPreviews.set(token, { userId: String(ctx.from.id), items, expires: Date.now() + 15 * 60 * 1000 });
  const parts = [`✏️ PREVIEW PRICELIST (${items.length} produk)`, 'Produk sama diperbarui, produk baru ditambahkan. Data lama yang tidak ditulis tidak dihapus.', ''];
  for (const c of CATEGORIES) {
    const inCat = items.filter((p) => categoryFor(p.name) === c.key);
    if (!inCat.length) continue;
    parts.push(`━━━ ${c.label.toUpperCase()} ━━━`, '');
    for (const p of inCat) {
      parts.push(`★ ${p.name}`);
      for (const v of p.variants) parts.push(`◆ ${v.name} — ${fmtRp(v.price)}`);
      parts.push('');
    }
  }
  return sendLong(ctx, parts.join('\n'), Markup.inlineKeyboard([[
    Markup.button.callback('✅ Simpan ke Katalog', `own:saveprice:${token}`),
    Markup.button.callback('❌ Batal', 'own:menu'),
  ]]));
}

async function savePricelist(ctx, token) {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner.', { show_alert: true });
  const preview = pricelistPreviews.get(token);
  if (!preview || preview.userId !== String(ctx.from.id) || preview.expires < Date.now()) {
    return ctx.answerCbQuery('Preview kedaluwarsa, kirim pricelist lagi ya.', { show_alert: true });
  }
  pricelistPreviews.delete(token);
  if (!supabase) return ctx.reply('Supabase belum terkonfigurasi di server, katalog belum bisa disimpan.');
  await ctx.answerCbQuery('Menyimpan...').catch(() => {});
  let added = 0; let updated = 0; const failures = [];
  const { data: existing } = await supabase.from('beast_products').select('*').neq('name', '__stats__');
  let maxSort = Math.max(0, ...(existing || []).map((p) => p.sort_order || 0));
  for (const item of preview.items) {
    try {
      let product = (existing || []).find((p) => p.name.toLowerCase() === item.name.toLowerCase());
      if (!product) {
        const { data, error } = await supabase.from('beast_products').insert({
          name: item.name, price: Math.min(...item.variants.map((v) => v.price)),
          description: '', image_url: null, sort_order: ++maxSort, active: true,
        }).select('*').single();
        if (error) throw error;
        product = data; added++;
      } else {
        await supabase.from('beast_products').update({ active: true }).eq('id', product.id);
        updated++;
      }
      const { data: oldVariants } = await supabase.from('beast_product_variants')
        .select('*').eq('product_id', product.id);
      for (const v of item.variants) {
        const old = (oldVariants || []).find((x) => x.name.toLowerCase() === v.name.toLowerCase());
        if (old) {
          await supabase.from('beast_product_variants')
            .update({ price: v.price, active: true }).eq('id', old.id);
        } else {
          await supabase.from('beast_product_variants').insert({
            product_id: product.id, name: v.name, price: v.price,
            sort_order: (oldVariants?.length || 0) + 1, active: true,
          });
        }
      }
      const { data: allVariants } = await supabase.from('beast_product_variants')
        .select('price').eq('product_id', product.id).eq('active', true);
      if (allVariants?.length) {
        await supabase.from('beast_products')
          .update({ price: Math.min(...allVariants.map((v) => Number(v.price))) })
          .eq('id', product.id);
      }
    } catch (e) {
      failures.push(`${item.name}: ${e.message}`);
    }
  }
  catalogCache = { at: 0, products: [] };
  return ctx.reply([
    '✅ Pricelist disimpan ke katalog.',
    `Produk baru: ${added}, produk diperbarui: ${updated}.`,
    failures.length ? `Gagal:\n${failures.join('\n')}` : 'Semua berhasil.',
    `Web BEAST STORE: ${BEAST_WEB_URL}`,
  ].join('\n'), ownerPanelMarkup());
}

async function startSetPricelist(ctx) {
  if (!isOwner(ctx)) return ctx.reply('Set Pricelist khusus owner BEAST STORE ya.');
  if (!isPrivate(ctx)) return ctx.reply('Set Pricelist lewat chat pribadi bot ya, bang.');
  pendingInput.set(String(ctx.from.id), { type: 'setpricelist' });
  return ctx.reply([
    '✏️ SET PRICELIST',
    '',
    'Tempel pricelist rapi per kategori, contoh:',
    '',
    '🎬 APK STREAMING',
    '★ Neflix',
    '◆ Sharing 1 bulan — Rp11.000',
    '',
    'Atau format simpel:',
    'Neflix | Sharing 1 bulan | 11000',
    '',
    'Nanti muncul preview dulu sebelum disimpan.',
    'Ketik /batalpricelist untuk batal.',
  ].join('\n'));
}

// ---------- panel owner: welcome, seller, statistik, broadcast ----------
function welcomeSettingsMarkup() {
  return Markup.inlineKeyboard([
    [Markup.button.callback(welcomeSettings.enabled ? '🟢 Welcome: ON' : '🔴 Welcome: OFF', 'own:welcometoggle')],
    [Markup.button.callback('✏️ Ganti Teks', 'own:welcometext'), Markup.button.callback('🖼️ Ganti Foto', 'own:welcomephoto')],
    [Markup.button.callback('👁️ Preview', 'own:welcomepreview'), Markup.button.callback('↩️ Reset', 'own:welcomereset')],
    [Markup.button.callback('👑 Panel Owner', 'own:menu')],
  ]);
}

async function showWelcomeSettings(ctx) {
  return safeEdit(ctx, [
    '👋 SETTING WELCOME GRUP',
    `Status: ${welcomeSettings.enabled ? 'ON' : 'OFF'}`,
    `Foto khusus: ${welcomeSettings.imageFileId ? 'sudah diatur' : 'belum (pakai foto profil anggota bila ada)'}`,
    '',
    'Teks sekarang:',
    welcomeSettings.text,
    '',
    'Placeholder: {first_name} {username} {group_name}',
    'Catatan: setting tersimpan sementara, reset saat bot redeploy.',
  ].join('\n'), welcomeSettingsMarkup());
}

async function showSellers(ctx) {
  const list = [...sellers.values()];
  const lines = [`👥 DAFTAR SELLER (${approvedCount()}/${MAX_SELLERS} aktif)`, ''];
  if (!list.length) lines.push('Belum ada pendaftaran seller.');
  for (const s of list) {
    lines.push(`${s.status === 'approved' ? '✅' : s.status === 'pending' ? '⏳' : '❌'} ${s.name} — ${s.store} (${s.contact}) [${s.status}]`);
  }
  const rows = list.filter((s) => s.status === 'pending').map((s) => [
    Markup.button.callback(`✅ Setujui ${s.store}`.slice(0, 40), `reg:approve:${s.id}`),
    Markup.button.callback('❌ Tolak', `reg:reject:${s.id}`),
  ]);
  rows.push([Markup.button.callback('👑 Panel Owner', 'own:menu')]);
  return safeEdit(ctx, lines.join('\n'), Markup.inlineKeyboard(rows));
}

async function showStats(ctx) {
  return safeEdit(ctx, [
    '📊 STATISTIK BOT (sejak restart terakhir)',
    '',
    `Welcome terkirim: ${stats.welcome}`,
    `Panggil admin: ${stats.adminCalls}`,
    `Order dibuat: ${stats.ordersCreated}`,
    `Order selesai: ${stats.ordersDone}`,
    `FAQ terjawab: ${stats.faq}`,
    `Pendaftaran seller: ${stats.registrations}`,
    `Order web gratis: ${stats.webOrders}`,
    `Seller aktif: ${approvedCount()}/${MAX_SELLERS}`,
    `Grup dikenal bot: ${knownGroups.size}`,
    `Pesan spam link dihapus: ${stats.spamDeleted}`,
  ].join('\n'), Markup.inlineKeyboard([[Markup.button.callback('👑 Panel Owner', 'own:menu')]]));
}

async function startBroadcast(ctx) {
  if (!knownGroups.size) {
    return safeEdit(ctx, 'Belum ada grup yang terlihat bot. Tambahkan bot ke grup seller dulu ya, bang.',
      Markup.inlineKeyboard([[Markup.button.callback('👑 Panel Owner', 'own:menu')]]));
  }
  pendingInput.set(String(ctx.from.id), { type: 'broadcast' });
  return ctx.reply(`📢 BROADCAST\nKirim teks yang mau disebar ke ${knownGroups.size} grup:\n`
    + [...knownGroups.values()].map((t) => `• ${t}`).join('\n'));
}

// ---------- FAQ ----------
function faqMarkup() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🤝 Cara Gabung', 'faq:join'), Markup.button.callback('🛒 Cara Order', 'faq:order')],
    [Markup.button.callback('💳 Pembayaran', 'faq:bayar'), Markup.button.callback('🛡️ Garansi', 'faq:garansi')],
    [Markup.button.callback('◆ BF Only', 'faq:bf'), Markup.button.callback('🕗 Jam Operasional', 'faq:jam')],
    [Markup.button.callback('🌐 Web Gratis', 'faq:web'), Markup.button.callback('🔔 Panggil Admin', 'admin:call')],
    [Markup.button.callback('⚡ Menu Seller', 'panel:seller')],
  ]);
}

async function answerFaq(ctx, key, edit = false) {
  stats.faq++;
  if (key === 'harga') {
    const text = 'Harga lengkap ada di pricelist per kategori ya 👇';
    const markup = Markup.inlineKeyboard([
      [Markup.button.callback('📋 Pricelist', 'pl:menu'), storeButton(ctx)],
      [Markup.button.callback('🔔 Panggil Admin', 'admin:call')],
    ]);
    return edit ? safeEdit(ctx, text, markup) : ctx.reply(text, markup);
  }
  const [title, body] = FAQ[key] || FAQ.order;
  const text = `${title}\n\n${body}`;
  return edit ? safeEdit(ctx, text, faqMarkup()) : ctx.reply(text, faqMarkup());
}

// ---------- perintah ----------
bot.use(async (ctx, next) => {
  if (isGroup(ctx)) knownGroups.set(String(ctx.chat.id), ctx.chat.title || '-');
  rememberOwner(ctx);
  return next();
});

bot.start(async (ctx) => {
  rememberOwner(ctx);
  const payload = ctx.startPayload || '';
  if (payload === 'register') return startRegister(ctx);
  if (payload === 'weborder') return startWebOrder(ctx);
  if (payload === 'order') return startOrder(ctx);
  return showSellerPanel(ctx);
});
bot.command(['menu', 'seller', 'help'], (ctx) => showSellerPanel(ctx));
bot.command('panel', async (ctx) => {
  if (isOwner(ctx)) return showOwnerPanel(ctx);
  return showSellerPanel(ctx);
});
bot.command(['pricelist', 'price'], (ctx) => showPricelistMenu(ctx));
bot.command(['store', 'ministore'], (ctx) => ctx.reply('🌐 Ini web BEAST STORE yang dibuka di dalam Telegram:',
  Markup.inlineKeyboard([[storeButton(ctx)]])));
bot.command('order', async (ctx) => {
  const arg = ctx.message.text.split(/\s+/).slice(1).join(' ').trim();
  if (arg) return callAdmin(ctx, `Order: ${arg}`);
  if (canOrder(ctx) && isPrivate(ctx)) return startOrder(ctx);
  return ctx.reply(TEXT.cara, Markup.inlineKeyboard([
    [Markup.button.callback('🛒 Buat Order', 'ord:start'), Markup.button.callback('📋 Pricelist', 'pl:menu')],
  ]));
});
bot.command(['admin', 'panggiladmin', 'ticket'], (ctx) => {
  const arg = ctx.message.text.split(/\s+/).slice(1).join(' ').trim();
  const need = ctx.message.text.startsWith('/ticket')
    ? `Tiket bantuan${arg ? `: ${arg}` : ''}` : arg;
  return callAdmin(ctx, need);
});
bot.command(['aturan', 'rules'], (ctx) => ctx.reply(TEXT.aturan, sellerPanelMarkup(ctx)));
bot.command('cara', (ctx) => ctx.reply(TEXT.cara, sellerPanelMarkup(ctx)));
bot.command('garansi', (ctx) => ctx.reply(TEXT.garansi, sellerPanelMarkup(ctx)));
bot.command('promo', (ctx) => ctx.reply(TEXT.promo, sellerPanelMarkup(ctx)));
bot.command('faq', (ctx) => ctx.reply('❓ FAQ BEAST STORE\nPilih pertanyaan 👇', faqMarkup()));
bot.command('register', (ctx) => startRegister(ctx));
bot.command('myid', (ctx) => ctx.reply(
  `ID kamu: ${ctx.from.id}\nUsername: ${ctx.from.username ? '@' + ctx.from.username : '-'}\nChat ID: ${ctx.chat.id}`));
bot.command('setpricelist', async (ctx) => {
  if (!isOwner(ctx)) return ctx.reply('Set Pricelist khusus owner BEAST STORE ya.');
  const arg = ctx.message.text.replace(/^\/setpricelist(@\S+)?\s*/i, '').trim();
  if (arg) return previewPricelist(ctx, arg);
  return startSetPricelist(ctx);
});
bot.command('batalpricelist', (ctx) => {
  pendingInput.delete(String(ctx.from.id));
  return ctx.reply('Mode Set Pricelist dibatalkan.');
});

// Moderasi khusus owner: reply pesan orang di grup lalu /kick, /ban, /mute [menit].
// Orang lain yang mengetik command ini tidak dibalas apa pun.
async function moderate(ctx, action) {
  if (!isOwner(ctx)) return; // diam untuk non-owner
  rememberOwner(ctx);
  if (!isGroup(ctx)) return ctx.reply('Command ini dipakai di grup ya bang, reply pesan orangnya lalu ketik /kick, /ban, atau /mute.');
  const target = ctx.message?.reply_to_message?.from;
  if (!target) return ctx.reply('Reply dulu pesan orang yang mau ditindak, lalu ketik /kick, /ban, atau /mute [menit] ya bang.');
  if (isOwnerUser(target)) return ctx.reply('Itu owner sendiri bang, tidak bisa ditindak.');
  if (target.is_bot || (ctx.botInfo && String(target.id) === String(ctx.botInfo.id))) {
    return ctx.reply('Itu bot bang, tidak bisa ditindak lewat sini.');
  }
  try {
    const member = await ctx.getChatMember(target.id);
    if (member.status === 'administrator' || member.status === 'creator') {
      return ctx.reply(`${userLabel(target)} itu admin grup bang, bot tidak bisa menindak admin. Turunkan dulu adminnya di pengaturan grup.`);
    }
  } catch (_) {}
  try {
    if (action === 'ban') {
      await ctx.telegram.banChatMember(ctx.chat.id, target.id);
      return ctx.reply(`🚫 ${userLabel(target)} sudah di-ban dari grup.`);
    }
    if (action === 'kick') {
      await ctx.telegram.banChatMember(ctx.chat.id, target.id);
      await ctx.telegram.unbanChatMember(ctx.chat.id, target.id, { only_if_banned: true }).catch(() => {});
      return ctx.reply(`👢 ${userLabel(target)} sudah dikeluarkan dari grup (kick, masih bisa join lagi).`);
    }
    if (action === 'unban') {
      await ctx.telegram.unbanChatMember(ctx.chat.id, target.id, { only_if_banned: true });
      return ctx.reply(`✅ ${userLabel(target)} sudah di-unban, bisa join lagi.`);
    }
    if (action === 'mute' || action === 'unmute') {
      const arg = parseInt((ctx.message.text.split(/\s+/)[1] || ''), 10);
      const minutes = action === 'mute' ? (Number.isInteger(arg) && arg > 0 ? arg : 60) : 0;
      await ctx.telegram.restrictChatMember(ctx.chat.id, target.id, {
        permissions: action === 'mute'
          ? { can_send_messages: false, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false, can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false, can_change_info: false, can_invite_users: false, can_pin_messages: false, can_manage_topics: false }
          : { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_video_notes: true, can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true, can_add_web_page_previews: true, can_invite_users: true },
        ...(action === 'mute' ? { until_date: Math.floor(Date.now() / 1000) + minutes * 60 } : {}),
      });
      return ctx.reply(action === 'mute'
        ? `🔇 ${userLabel(target)} dibisukan ${minutes} menit.`
        : `🔊 ${userLabel(target)} sudah bisa chat lagi.`);
    }
  } catch (e) {
    return ctx.reply(`Gagal bang: ${e.message}. Pastikan bot jadi admin grup dengan izin ban/restrict member ya.`);
  }
}
bot.command('kick', (ctx) => moderate(ctx, 'kick'));
bot.command('ban', (ctx) => moderate(ctx, 'ban'));
bot.command('unban', (ctx) => moderate(ctx, 'unban'));
bot.command('mute', (ctx) => moderate(ctx, 'mute'));
bot.command('unmute', (ctx) => moderate(ctx, 'unmute'));

// ---------- callback router ----------
bot.on('callback_query', async (ctx) => {
  const data = ctx.callbackQuery.data || '';
  rememberOwner(ctx);
  try {
    if (data.startsWith('mod:')) {
      if (!isOwner(ctx)) return ctx.answerCbQuery('Tombol ini khusus owner.', { show_alert: true });
      const [, action, id] = data.split(':');
      const chatId = ctx.chat.id;
      try {
        if (action === 'del') {
          await ctx.telegram.deleteMessage(chatId, Number(id));
          await ctx.answerCbQuery('Pesan dihapus 🗑️').catch(() => {});
          return safeEdit(ctx, '🗑️ Pesan sudah dihapus.');
        }
        const member = await ctx.getChatMember(Number(id)).catch(() => null);
        const label = member ? userLabel(member.user) : `ID ${id}`;
        if (member && (member.status === 'administrator' || member.status === 'creator')) {
          return ctx.answerCbQuery('Itu admin grup, bot tidak bisa menindak admin.', { show_alert: true });
        }
        if (action === 'kick') {
          await ctx.telegram.banChatMember(chatId, Number(id));
          await ctx.telegram.unbanChatMember(chatId, Number(id), { only_if_banned: true }).catch(() => {});
          await ctx.answerCbQuery('Sudah di-kick 👢').catch(() => {});
          return safeEdit(ctx, `👢 ${label} sudah dikeluarkan dari grup.`);
        }
        if (action === 'mute') {
          await ctx.telegram.restrictChatMember(chatId, Number(id), {
            permissions: { can_send_messages: false, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false, can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false, can_change_info: false, can_invite_users: false, can_pin_messages: false, can_manage_topics: false },
            until_date: Math.floor(Date.now() / 1000) + 3600,
          });
          await ctx.answerCbQuery('Sudah di-mute 🔇').catch(() => {});
          return safeEdit(ctx, `🔇 ${label} dibisukan 1 jam.`);
        }
      } catch (e) {
        return ctx.answerCbQuery(`Gagal: ${e.message}. Bot perlu izin admin ban/restrict.`, { show_alert: true });
      }
      return;
    }
    if (data === 'panel:seller') { await ctx.answerCbQuery().catch(() => {}); return showSellerPanel(ctx, true); }
    if (data === 'pl:menu') { await ctx.answerCbQuery().catch(() => {}); return showPricelistMenu(ctx, true); }
    if (data === 'pl:all') return showAllPricelist(ctx);
    if (data.startsWith('pl:cat:')) return showCategory(ctx, data.slice(7));
    if (data.startsWith('info:')) {
      await ctx.answerCbQuery().catch(() => {});
      return safeEdit(ctx, TEXT[data.slice(5)] || TEXT.aturan, sellerPanelMarkup(ctx));
    }
    if (data === 'faq:menu') { await ctx.answerCbQuery().catch(() => {}); return safeEdit(ctx, '❓ FAQ BEAST STORE\nPilih pertanyaan 👇', faqMarkup()); }
    if (data.startsWith('faq:')) { await ctx.answerCbQuery().catch(() => {}); return answerFaq(ctx, data.slice(4), true); }
    if (data === 'admin:call') { await ctx.answerCbQuery().catch(() => {}); return callAdmin(ctx, 'Minta bantuan admin (tombol Panggil Admin)'); }
    if (data === 'reg:start') { await ctx.answerCbQuery().catch(() => {}); return startRegister(ctx); }
    if (data === 'web:start') { await ctx.answerCbQuery().catch(() => {}); return startWebOrder(ctx); }
    if (data === 'web:send') { await ctx.answerCbQuery().catch(() => {}); return confirmWebOrder(ctx); }
    if (data === 'web:restart') { await ctx.answerCbQuery().catch(() => {}); return startWebOrder(ctx); }
    if (data === 'web:cancel') {
      pendingInput.delete(String(ctx.from.id));
      await ctx.answerCbQuery('Order web dibatalkan.').catch(() => {});
      return safeEdit(ctx, '🎁 Order web toko gratis dibatalkan. Tekan tombolnya lagi kapan aja kalau mau lanjut.',
        sellerPanelMarkup(ctx));
    }
    if (data.startsWith('reg:approve:')) return decideSeller(ctx, data.slice(12), true);
    if (data.startsWith('reg:reject:')) return decideSeller(ctx, data.slice(11), false);
    if (data === 'ord:start') { await ctx.answerCbQuery().catch(() => {}); return startOrder(ctx); }
    if (data.startsWith('ord:cat:')) { await ctx.answerCbQuery().catch(() => {}); return orderPickProduct(ctx, data.slice(8)); }
    if (data.startsWith('ord:p:')) { await ctx.answerCbQuery().catch(() => {}); return orderPickVariant(ctx, data.slice(6)); }
    if (data.startsWith('ord:v:')) { await ctx.answerCbQuery().catch(() => {}); return orderPickQty(ctx, data.slice(6)); }
    if (data === 'ord:qcustom') {
      pendingInput.set(String(ctx.from.id), { type: 'qty' });
      await ctx.answerCbQuery().catch(() => {});
      return ctx.reply('Ketik jumlahnya ya (angka 1–999):');
    }
    if (data.startsWith('ord:q:')) { await ctx.answerCbQuery().catch(() => {}); return orderSummary(ctx, Number(data.slice(6))); }
    if (data === 'ord:confirm') return confirmOrder(ctx);
    if (data.startsWith('ordpaycancel:')) return cancelPaymentOrder(ctx, data.slice(13));
    if (data.startsWith('ordpay:')) return startPaymentProof(ctx, data.slice(7));
    if (data === 'ord:cancel') {
      orderDrafts.delete(String(ctx.from.id));
      await ctx.answerCbQuery('Order dibatalkan.').catch(() => {});
      return showSellerPanel(ctx, true);
    }
    if (data.startsWith('ordsend:')) return startSendAccount(ctx, data.slice(8));
    if (data.startsWith('ordst:')) {
      const [, code, action] = data.split(':');
      return decideOrder(ctx, code, action);
    }
    // panel owner — semua dicek ulang
    if (data.startsWith('own:')) {
      if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner BEAST STORE.', { show_alert: true });
      await ctx.answerCbQuery().catch(() => {});
      if (data === 'own:menu') return showOwnerPanel(ctx, true);
      if (data === 'own:setprice') return startSetPricelist(ctx);
      if (data.startsWith('own:saveprice:')) return savePricelist(ctx, data.slice(14));
      if (data === 'own:welcome') return showWelcomeSettings(ctx);
      if (data === 'own:welcometoggle') {
        welcomeSettings.enabled = !welcomeSettings.enabled;
        return showWelcomeSettings(ctx);
      }
      if (data === 'own:welcometext') {
        pendingInput.set(String(ctx.from.id), { type: 'welcomeText' });
        return ctx.reply('Kirim teks welcome baru ya, bang. Placeholder: {first_name} {username} {group_name}');
      }
      if (data === 'own:welcomephoto') {
        pendingInput.set(String(ctx.from.id), { type: 'welcomePhoto' });
        return ctx.reply('Kirim foto welcome-nya ke chat ini ya, bang.');
      }
      if (data === 'own:welcomepreview') {
        return sendWelcome(ctx.chat.id, ctx.from, 'BEAST STORE — GRUP SELLER');
      }
      if (data === 'own:welcomereset') {
        welcomeSettings.text = DEFAULT_WELCOME;
        welcomeSettings.imageFileId = null;
        welcomeSettings.enabled = true;
        return showWelcomeSettings(ctx);
      }
      if (data === 'own:sellers') return showSellers(ctx);
      if (data === 'own:stats') return showStats(ctx);
      if (data === 'own:broadcast') return startBroadcast(ctx);
    }
    if (data === 'bc:send' || data === 'bc:cancel') {
      if (!isOwner(ctx)) return ctx.answerCbQuery('Khusus owner.', { show_alert: true });
      const pending = pendingInput.get(String(ctx.from.id));
      pendingInput.delete(String(ctx.from.id));
      if (data === 'bc:cancel' || !pending?.data?.text) {
        await ctx.answerCbQuery('Broadcast dibatalkan.').catch(() => {});
        return showOwnerPanel(ctx, true);
      }
      let ok = 0; let fail = 0;
      for (const chatId of knownGroups.keys()) {
        try { await bot.telegram.sendMessage(chatId, pending.data.text); ok++; }
        catch (_) { fail++; }
      }
      await ctx.answerCbQuery('Broadcast terkirim.').catch(() => {});
      return safeEdit(ctx, `📢 Broadcast selesai. Berhasil: ${ok} grup, gagal: ${fail} grup.`, ownerPanelMarkup());
    }
    return ctx.answerCbQuery().catch(() => {});
  } catch (e) {
    console.log('Callback error:', e.message);
    return ctx.answerCbQuery('Ada kendala, coba lagi ya.').catch(() => {});
  }
});

// ---------- foto (setting welcome owner) ----------
bot.on('photo', async (ctx) => {
  if (isPrivate(ctx) && await handleSendAccountPhoto(ctx)) return;
  if (isPrivate(ctx) && await handlePaymentProof(ctx)) return;
  const pending = pendingInput.get(String(ctx.from.id));
  if (isOwner(ctx) && isPrivate(ctx) && pending?.type === 'welcomePhoto') {
    const photos = ctx.message.photo || [];
    welcomeSettings.imageFileId = photos[photos.length - 1]?.file_id || null;
    pendingInput.delete(String(ctx.from.id));
    return ctx.reply('🖼️ Foto welcome sudah diatur, bang. Preview dari Panel Owner > Setting Welcome.');
  }
});

// ---------- pesan teks: input pending, panggil admin, FAQ, anti-spam ----------
const LINK_RE = /(https?:\/\/|www\.|t\.me\/|wa\.me\/|bit\.ly\/)/i;
// Promosi bot/layanan lain: mention bot lain (@...bot), BOT JOB/SEWA TELE/GACOR, link promosi.
const SPAM_RE = /(@[a-z0-9_]*bot\b|\bbot\s+(job|sewa|gacor)\b|\bsewa\s+tele\b|\bgacor\b|\bjob\s+sewa\b)/i;
function isSpamText(text) {
  const t = String(text || '');
  return LINK_RE.test(t) || SPAM_RE.test(t);
}

// Tombol moderasi inline, hanya owner yang bisa menekan.
function modButtons(userId, messageId) {
  return Markup.inlineKeyboard([[
    Markup.button.callback('👢 Kick', `mod:kick:${userId}`),
    Markup.button.callback('🔇 Mute 1 jam', `mod:mute:${userId}`),
    ...(messageId ? [Markup.button.callback('🗑️ Hapus Pesan', `mod:del:${messageId}`)] : []),
  ]]);
}

// Anti-spam grup: hapus pesan promosi non-owner, peringatan 1x,
// spam 3x dalam 1 menit -> kick/ban (butuh bot jadi admin dengan izin ban).
// Mengembalikan true bila pesan spam dan sudah ditangani.
async function handleGroupSpam(ctx, text) {
  if (!isGroup(ctx) || !ctx.from || ctx.from.is_bot || isOwner(ctx)) return false;
  if (ctx.botInfo && String(ctx.from.id) === String(ctx.botInfo.id)) return false;
  if (!isSpamText(text)) return false;
  // Link web BEAST STORE sendiri / bot sendiri bukan spam.
  const ownBot = ctx.botInfo?.username ? `@${ctx.botInfo.username}`.toLowerCase() : '';
  const lower = String(text).toLowerCase();
  if ((ownBot && lower.includes(ownBot) && !/@[a-z0-9_]*bot\b/i.test(lower.replaceAll(ownBot, '')))
    || lower.includes('beast-store-ruddy.vercel.app')) return false;
  try { await ctx.deleteMessage(); stats.spamDeleted++; } catch (_) { /* tidak ada izin hapus */ }
  const key = `${ctx.chat.id}:${ctx.from.id}`;
  const now = Date.now();
  const hits = (spamHits.get(key) || []).filter((t) => now - t < 60000);
  hits.push(now);
  spamHits.set(key, hits);
  if (hits.length >= 3) {
    spamHits.delete(key);
    let kicked = false;
    try {
      const member = await ctx.getChatMember(ctx.from.id);
      if (member.status !== 'administrator' && member.status !== 'creator') {
        await ctx.telegram.banChatMember(ctx.chat.id, ctx.from.id);
        kicked = true;
        stats.spamKicked++;
      }
    } catch (e) { console.log('Kick spam gagal:', e.message); }
    await ctx.reply(kicked
      ? `🚫 ${userLabel(ctx.from)} dikeluarkan dari grup karena spam promosi berulang.`
      : `⚠️ ${userLabel(ctx.from)} spam promosi berulang, tapi bot belum bisa mengeluarkan (perlu izin admin ban). Bang admin tolong cek ya.`)
      .catch(() => {});
    const target = ownerChatId || OWNER_ID;
    if (target) {
      await bot.telegram.sendMessage(target,
        `🚫 Anti-spam grup ${ctx.chat.title || ctx.chat.id}: ${userLabel(ctx.from)} (ID ${ctx.from.id}) spam promosi 3x dalam 1 menit${kicked ? ', sudah dikeluarkan (ban).' : ', belum bisa dikeluarkan — bot perlu izin admin ban.'}\nContoh pesan: ${String(text).slice(0, 200)}`)
        .catch(() => {});
    }
  } else if (hits.length === 1) {
    await ctx.reply(`⚠️ ${userLabel(ctx.from)}, promosi/link bot lain dilarang di grup seller BEAST STORE ya. Pesanmu dihapus. Kalau spam berulang, kamu dikeluarkan otomatis.`,
      modButtons(ctx.from.id, ctx.message?.message_id))
      .catch(() => {});
  }
  return true;
}

bot.on(['photo', 'video', 'document', 'animation'], async (ctx) => {
  const caption = ctx.message?.caption || '';
  if (caption) await handleGroupSpam(ctx, caption);
});

bot.on('text', async (ctx) => {
  const text = ctx.message.text || '';
  if (text.startsWith('/')) return; // perintah tak dikenal: diam saja
  rememberOwner(ctx);
  // Owner reply pesan orang + ketik titik/mod -> tombol Kick/Mute/Hapus (khusus owner).
  const replied = ctx.message?.reply_to_message;
  if (isOwner(ctx) && isGroup(ctx) && replied?.from && !replied.from.is_bot
    && !isOwnerUser(replied.from) && ['.', 'mod', 'tindak', 'spam'].includes(text.trim().toLowerCase())) {
    return ctx.reply(`Tindak ${userLabel(replied.from)}:`, modButtons(replied.from.id, replied.message_id));
  }
  if (await handleGroupSpam(ctx, text)) return;

  // Format daftar reseller terisi diteruskan ke admin (grup maupun private).
  // Input khusus owner (setpricelist/welcome/broadcast) tetap didahulukan.
  const pendingNow = isPrivate(ctx) ? pendingInput.get(String(ctx.from.id)) : null;
  const ownerPending = isOwner(ctx) && pendingNow
    && ['setpricelist', 'welcomeText', 'broadcast'].includes(pendingNow.type);
  if (pendingNow?.type === 'sendAccount' && await handleSendAccountText(ctx, text)) return;
  if (pendingNow?.type === 'webOrder') return handleWebOrderInput(ctx, text);
  if (pendingNow?.type === 'webOrderConfirm') {
    return ctx.reply('Tekan tombol ✅ Kirim ke Admin, 🔁 Ulangi, atau ❌ Batal di ringkasan order webnya ya.');
  }
  if (!ownerPending && await handleResellerFormat(ctx, text)) return;

  if (isPrivate(ctx)) {
    const pending = pendingInput.get(String(ctx.from.id));
    if (pending?.type === 'register') return handleRegisterInput(ctx, text);
    if (pending?.type === 'qty') {
      const qty = parseInt(text.trim(), 10);
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) return ctx.reply('Jumlahnya angka 1–999 ya.');
      pendingInput.delete(String(ctx.from.id));
      return orderSummary(ctx, qty);
    }
    if (pending?.type === 'setpricelist' && isOwner(ctx)) {
      pendingInput.delete(String(ctx.from.id));
      return previewPricelist(ctx, text);
    }
    if (pending?.type === 'welcomeText' && isOwner(ctx)) {
      welcomeSettings.text = text;
      pendingInput.delete(String(ctx.from.id));
      return ctx.reply('👋 Teks welcome sudah diganti, bang. Preview dari Panel Owner > Setting Welcome.');
    }
    if (pending?.type === 'broadcast' && isOwner(ctx)) {
      pendingInput.set(String(ctx.from.id), { type: 'broadcastConfirm', data: { text } });
      return ctx.reply(`📢 Preview broadcast ke ${knownGroups.size} grup:\n\n${text}\n\nKirim sekarang?`,
        Markup.inlineKeyboard([[
          Markup.button.callback('✅ Kirim Broadcast', 'bc:send'),
          Markup.button.callback('❌ Batal', 'bc:cancel'),
        ]]));
    }
  }

  if (detectAdminPhrase(text)) {
    if (cooldownHit(`phrase:${ctx.chat.id}:${ctx.from.id}`, 30000) && !isOwner(ctx)) return;
    return callAdmin(ctx, text.slice(0, 300));
  }

  const faqKey = faqAnswerFor(text);
  if (faqKey) {
    if (cooldownHit(`faq:${ctx.chat.id}:${ctx.from.id}`, 60000) && !isOwner(ctx)) return;
    return answerFaq(ctx, faqKey);
  }

  if (isPrivate(ctx)) {
    return ctx.reply('Halo! Ini bot khusus seller BEAST STORE. Ketik /seller buat menu, /pricelist buat harga, atau /faq buat pertanyaan umum.',
      sellerPanelMarkup(ctx));
  }
});

// ---------- jalan ----------
const COMMANDS = [
  ['start', 'Menu Seller BEAST STORE'],
  ['seller', 'Menu Seller BEAST STORE'],
  ['panel', 'Panel Seller / Panel Owner'],
  ['pricelist', 'Pricelist per kategori'],
  ['price', 'Pricelist per kategori'],
  ['store', 'Buka web BEAST STORE'],
  ['ministore', 'Buka web BEAST STORE'],
  ['order', 'Buat order / format order'],
  ['admin', 'Panggil admin'],
  ['panggiladmin', 'Panggil admin'],
  ['aturan', 'Aturan grup seller'],
  ['rules', 'Aturan grup seller'],
  ['cara', 'Cara kerja reseller'],
  ['garansi', 'Garansi dan claim'],
  ['promo', 'Caption promo siap salin'],
  ['faq', 'Pertanyaan umum'],
  ['register', 'Daftar jadi seller'],
  ['ticket', 'Buat tiket bantuan ke admin'],
  ['myid', 'Lihat ID Telegram kamu'],
  ['setpricelist', 'Set pricelist (khusus owner)'],
  ['help', 'Bantuan menu seller'],
];

if (require.main === module) {
  bot.telegram.setMyCommands(COMMANDS.map(([command, description]) => ({ command, description })))
    .catch((e) => console.log('Gagal set menu perintah:', e.message));
  const tryLaunch = (attempt) => {
    bot.launch({ dropPendingUpdates: true })
      .then(() => console.log('MAX BOT seller BEAST STORE online'))
      .catch((e) => {
        console.log('Launch gagal (coba ' + attempt + '/5):', e.message);
        if (attempt < 5) setTimeout(() => tryLaunch(attempt + 1), 5000);
      });
  };
  tryLaunch(1);
  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
}

module.exports = {
  categoryFor, parsePricelist, parsePrice, detectAdminPhrase, faqAnswerFor,
  renderWelcome, buildWelcomeMessage, welcomeRegistrationBlock, mentionMember,
  escapeHtml, truncateHtmlText, RESELLER_FORMAT, RESELLER_FIELDS,
  parseResellerFormat, handleResellerFormat, bot, BEAST_WEB_URL,
  startWebOrder, handleWebOrderInput, confirmWebOrder, webOrderSummary,
  WEB_ORDER_STEPS, webOrders,
  makeOrderCode, isOwnerUser, isApprovedSeller, approvedCount,
  sellers, orders, COMMANDS, CATEGORIES, isSpamText, handleGroupSpam,
};
