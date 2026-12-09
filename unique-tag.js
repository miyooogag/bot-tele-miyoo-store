// UNIQUE TAG — klaim hashtag global + gacha kartu, dipindah ke MAX BOT.
// Data di Supabase (tabel tag_profiles, tag_identities, tag_user_cards,
// tag_gacha_history — lihat supabase-tag-schema.sql). Summon hanya pakai
// tiket gratis; tidak ada pembelian/uang. Peluang rarity selalu ditampilkan.
// Alur summon: slot machine 🎰 (animasi) → kotak hadiah 🎁 (tombol) →
// kartu terungkap sebagai kartu profil (foto profil + nama di atas, #TAG
// di bawah). Tidak ada spoiler.
const fs = require('fs');
const path = require('path');

const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'hashtags.json'), 'utf8'));
const BY_TAG = new Map(CATALOG.map((c) => [c.tag, c]));
const RARITY_WEIGHTS = { COMMON: 50, RARE: 25, EPIC: 15, LEGENDARY: 7, MYTHIC: 2.5, SSSSS: 0.5 };
const RARITY_LABELS = { COMMON: '⚪ COMMON', RARE: '🔵 RARE', EPIC: '🟣 EPIC', LEGENDARY: '🟡 LEGENDARY', MYTHIC: '🔴 MYTHIC', SSSSS: '🌈 SSSSS' };
const FRAGMENT_DUPLICATE = 10;
const SLOT_WAIT_MS = 2000;

function normalizeTag(value) {
  let v = String(value || '').trim().toUpperCase();
  if (v.startsWith('#')) v = v.slice(1);
  v = v.replace(/[^A-Z0-9_]/g, '');
  if (v.length < 3 || v.length > 24) throw new Error('Hashtag harus 3–24 karakter: A-Z, 0-9, underscore.');
  return v;
}

function chooseCard() {
  const roll = Math.random() * 100;
  let acc = 0;
  let rarity = 'COMMON';
  for (const [r, w] of Object.entries(RARITY_WEIGHTS)) {
    acc += w;
    if (roll < acc) { rarity = r; break; }
  }
  const pool = CATALOG.filter((c) => c.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}

function displayName(ctx) {
  const f = ctx.from || {};
  return [f.first_name, f.last_name].filter(Boolean).join(' ') || f.username || ('ID ' + f.id);
}

function cardText(card, duplicate) {
  const status = duplicate ? `Duplikat! +${FRAGMENT_DUPLICATE} fragment.` : 'Kartu baru masuk ke koleksimu.';
  return `${card.emoji} #${card.tag}\n${RARITY_LABELS[card.rarity]} · ${card.category}\n${card.description}\n\n${status}`;
}

function tagMenuKeyboard() {
  return { inline_keyboard: [
    [{ text: '🎰 Gacha', callback_data: 'tag:gacha' }, { text: '📚 Koleksi', callback_data: 'tag:collection' }],
    [{ text: '👑 Klaim Tag', callback_data: 'tag:klaim' }, { text: '🔍 Cek Tag', callback_data: 'tag:cek' }],
    [{ text: '👑 Identitas', callback_data: 'tag:identity' }, { text: '🎟️ Tiket harian', callback_data: 'tag:daily' }],
    [{ text: '📋 Katalog', callback_data: 'tag:list:1' }, { text: '📊 Statistik', callback_data: 'tag:stats' }],
  ] };
}

// Input tertunda: setelah menekan tombol Klaim/Cek Tag, pesan teks
// berikutnya dari pengguna dianggap nama hashtag. Berlaku 5 menit.
const pendingInput = new Map();
const PENDING_TTL_MS = 5 * 60 * 1000;
function cancelKeyboard() {
  return { inline_keyboard: [[{ text: '❌ Batal', callback_data: 'tag:cancel' }]] };
}

function gachaMenuKeyboard() {
  return { inline_keyboard: [
    [{ text: '✨ Buka 1 paket gratis', callback_data: 'tag:summon' }],
    [{ text: '🎟️ Ambil tiket harian', callback_data: 'tag:daily' }],
    [{ text: '⬅️ Menu utama', callback_data: 'tag:home' }],
  ] };
}

const TAG_MENU_TEXT = `🏷️ UNIQUE TAG

Koleksi kartu hashtag dan bangun identitas unikmu.

Satu hashtag hanya bisa dimiliki satu orang.
Tiket summon didapat gratis — tidak ada pembelian atau penukaran uang.

Pilih menunya:`;
const ODDS_TEXT = `🎰 PELUANG SUMMON

COMMON 50%
RARE 25%
EPIC 15%
LEGENDARY 7%
MYTHIC 2.5%
SSSSS 0.5%

Peluang ditampilkan transparan. Summon menggunakan tiket gratis.`;

// ---- Supabase (tabel tag_*) ----
function supaMissing(ctx, supa) {
  if (supa) return false;
  if (ctx.callbackQuery) ctx.answerCbQuery('Supabase belum dikonfigurasi.', true).catch(() => {});
  else ctx.reply('Fitur Unique Tag belum aktif: Supabase belum dikonfigurasi di server bot.').catch(() => {});
  return true;
}

async function ensureUser(supa, ctx) {
  const { error } = await supa.from('tag_profiles').upsert({
    telegram_id: ctx.from.id,
    username: ctx.from.username || null,
    display_name: displayName(ctx),
  }, { onConflict: 'telegram_id' });
  if (error) console.error('tag ensureUser:', error.message);
}

async function getUser(supa, uid) {
  const { data } = await supa.from('tag_profiles').select('telegram_id,tickets,fragments,last_daily').eq('telegram_id', uid).maybeSingle();
  return data || null;
}

async function claimTag(supa, uid, tag) {
  const { data: mine } = await supa.from('tag_identities').select('tag').eq('owner_id', uid).maybeSingle();
  if (mine) return mine.tag === tag ? 'already_active' : 'already_has_identity';
  const { data: taken } = await supa.from('tag_identities').select('owner_id').eq('tag', tag).maybeSingle();
  if (taken) return 'owned';
  const { error } = await supa.from('tag_identities').insert({ tag, owner_id: uid });
  if (error) {
    if (error.code === '23505') {
      // Balapan klaim: cek ulang siapa yang menang.
      const { data: mineNow } = await supa.from('tag_identities').select('tag').eq('owner_id', uid).maybeSingle();
      if (mineNow) return mineNow.tag === tag ? 'already_active' : 'already_has_identity';
      return 'owned';
    }
    throw error;
  }
  return 'claimed';
}

async function claimDaily(supa, uid) {
  const today = new Date().toISOString().slice(0, 10); // tanggal UTC
  const user = await getUser(supa, uid);
  if (!user) return { ok: false, tickets: 0 };
  if (user.last_daily === today) return { ok: false, tickets: user.tickets };
  const { data, error } = await supa.from('tag_profiles')
    .update({ tickets: user.tickets + 1, last_daily: today })
    .eq('telegram_id', uid)
    .or(`last_daily.is.null,last_daily.lt.${today}`)
    .select('tickets');
  if (error || !data || data.length === 0) return { ok: false, tickets: user.tickets };
  return { ok: true, tickets: data[0].tickets };
}

// Summon atomik: kurangi 1 tiket (UPDATE dengan syarat tickets >= 1,
// cek baris ter-update), lalu insert kartu + riwayat. Mengembalikan id
// baris tag_gacha_history supaya tombol kotak hadiah bisa memakainya.
async function summonRoll(supa, uid) {
  const user = await getUser(supa, uid);
  if (!user || user.tickets < 1) return null;
  const { data: upd, error: updErr } = await supa.from('tag_profiles')
    .update({ tickets: user.tickets - 1 })
    .eq('telegram_id', uid).gte('tickets', 1)
    .select('tickets');
  if (updErr || !upd || upd.length === 0) return null;
  const card = chooseCard();
  const { data: existing } = await supa.from('tag_user_cards').select('quantity').eq('user_id', uid).eq('tag', card.tag).maybeSingle();
  const duplicate = !!existing;
  if (duplicate) {
    await supa.from('tag_user_cards').update({ quantity: existing.quantity + 1 }).eq('user_id', uid).eq('tag', card.tag);
    const prof = await getUser(supa, uid);
    await supa.from('tag_profiles').update({ fragments: (prof?.fragments ?? 0) + FRAGMENT_DUPLICATE }).eq('telegram_id', uid);
  } else {
    await supa.from('tag_user_cards').insert({ user_id: uid, tag: card.tag, quantity: 1 });
  }
  const { data: hist, error: histErr } = await supa.from('tag_gacha_history')
    .insert({ user_id: uid, tag: card.tag, rarity: card.rarity, duplicate: duplicate ? 1 : 0 })
    .select('id').single();
  if (histErr || !hist) throw new Error('Gagal mencatat riwayat summon.');
  return { card, duplicate, fragments: duplicate ? FRAGMENT_DUPLICATE : 0, historyId: hist.id };
}

async function getCollection(supa, uid) {
  const { data } = await supa.from('tag_user_cards').select('tag,quantity').eq('user_id', uid).order('first_obtained_at', { ascending: false });
  return data || [];
}

async function getStats(supa) {
  const { count: users } = await supa.from('tag_profiles').select('*', { count: 'exact', head: true });
  const { count: claimed } = await supa.from('tag_identities').select('*', { count: 'exact', head: true });
  const { data: cards } = await supa.from('tag_user_cards').select('quantity');
  const total = (cards || []).reduce((s, r) => s + (r.quantity || 0), 0);
  return { users: users ?? 0, claimed: claimed ?? 0, cards: total };
}

function collectionText(rows, limit) {
  const lines = rows.slice(0, limit).map((r) => {
    const card = BY_TAG.get(r.tag);
    return card ? `${card.emoji} #${card.tag} ×${r.quantity} · ${RARITY_LABELS[card.rarity]}` : `#${r.tag} ×${r.quantity}`;
  });
  return `📚 KOLEKSI KARTU\n${lines.join('\n')}\n\nJenis kartu: ${rows.length}`;
}

// ---- Alur summon: slot machine → kotak hadiah (tombol) → kartu profil ----
async function doSummon(ctx, supa) {
  const isCb = !!ctx.callbackQuery;
  if (supaMissing(ctx, supa)) return;
  const uid = ctx.from.id;
  await ensureUser(supa, ctx);
  const user = await getUser(supa, uid);
  if (!user || user.tickets < 1) {
    // Tiket habis: JANGAN kirim animasi.
    if (isCb) await ctx.answerCbQuery('Tiket tidak cukup. Ambil tiket gratis dengan /daily.', true);
    else await ctx.reply('Tiket tidak cukup. Ambil tiket gratis dengan /daily, lalu coba lagi.');
    return;
  }
  if (isCb) await ctx.answerCbQuery('Membuka paket...');
  // Animasi slot machine bawaan Telegram (visual saja, hasilnya acak
  // dan TIDAK dipakai sebagai hasil rarity).
  try { await ctx.replyWithDice({ emoji: '🎰' }); } catch (e) {}
  let openingMsg = null;
  try { openingMsg = await ctx.reply('✨ Membuka paket...'); } catch (e) {}
  await new Promise((r) => setTimeout(r, SLOT_WAIT_MS));
  let result = null;
  try { result = await summonRoll(supa, uid); } catch (e) { console.error('tag summon:', e.message); }
  if (!result) {
    const msg = 'Tiketmu habis. Ambil tiket gratis dengan /daily.';
    if (openingMsg) {
      try { await ctx.telegram.editMessageText(ctx.chat.id, openingMsg.message_id, undefined, msg); return; } catch (e) {}
    }
    await ctx.reply(msg);
    return;
  }
  const boxText = '🎁 Kotak hadiahmu sudah siap!\nKetuk tombol di bawah untuk membuka kartumu 👇';
  const kb = { inline_keyboard: [[{ text: '🎁 Buka Kotak Hadiah', callback_data: `tag:reveal:${result.historyId}` }]] };
  if (openingMsg) {
    try { await ctx.telegram.editMessageText(ctx.chat.id, openingMsg.message_id, undefined, boxText, { reply_markup: kb }); return; } catch (e) {}
  }
  await ctx.reply(boxText, { reply_markup: kb });
}

async function showTagMenu(ctx) {
  await ctx.reply(TAG_MENU_TEXT, { reply_markup: tagMenuKeyboard() });
}

function taglistPage(page) {
  const size = 20;
  const totalPages = Math.ceil(CATALOG.length / size);
  const p = Math.max(1, page);
  if (p > totalPages) return null;
  const subset = CATALOG.slice((p - 1) * size, p * size);
  const lines = subset.map((x) => `${x.emoji} #${x.tag} — ${RARITY_LABELS[x.rarity]}`);
  let text = `KATALOG ${p}/${totalPages}\n${lines.join('\n')}`;
  if (p < totalPages) text += `\n\nHalaman berikutnya: /taglist ${p + 1}`;
  const nav = [];
  if (p > 1) nav.push({ text: '⬅️ Sebelumnya', callback_data: `tag:list:${p - 1}` });
  if (p < totalPages) nav.push({ text: '➡️ Berikutnya', callback_data: `tag:list:${p + 1}` });
  return { text, keyboard: nav.length ? { inline_keyboard: [nav] } : undefined };
}

function setupUniqueTag(bot, supa, isBotOwner) {
  // Semua aksi memakai Telegram user ID pemanggil (ctx.from.id) — tombol
  // bekerja untuk yang menekannya. Pengecualian: kotak hadiah hanya boleh
  // dibuka pemilik summon (diperiksa di handler tag:reveal).
  async function runClaim(ctx, raw) {
    let tag;
    try { tag = normalizeTag(raw); } catch (e) { return ctx.reply(e.message); }
    const card = BY_TAG.get(tag);
    if (!card) return ctx.reply('Hashtag tidak ada di katalog. Gunakan /taglist.');
    let result;
    try { result = await claimTag(supa, ctx.from.id, tag); } catch (e) { console.error('tag klaim:', e.message); return ctx.reply('Klaim tidak dapat diproses. Coba lagi nanti.'); }
    const messages = {
      already_active: 'Hashtag itu sudah menjadi identitas aktifmu.',
      already_has_identity: 'Kamu sudah punya identitas aktif. Gunakan /release dahulu.',
      owned: 'Hashtag tersebut sudah dimiliki pengguna lain.',
      claimed: `🎉 Identitas berhasil diklaim!\n\n${card.emoji} #${tag}\n${RARITY_LABELS[card.rarity]}`,
    };
    return ctx.reply(messages[result] || 'Klaim tidak dapat diproses.');
  }

  bot.command('klaim', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ensureUser(supa, ctx);
    const raw = ctx.message.text.replace(/^\/klaim(@\w+)?\s*/i, '').trim();
    if (!raw) return ctx.reply('Gunakan /klaim NAMA.\nContoh: /klaim KULKASBERJALAN\nLihat pilihan: /taglist');
    await runClaim(ctx, raw);
  });

  bot.command('release', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const { data } = await supa.from('tag_identities').delete().eq('owner_id', ctx.from.id).select('tag');
    await ctx.reply(data && data.length ? 'Identitas dilepas. Kartu koleksimu tetap tersimpan.' : 'Kamu belum punya identitas aktif.');
  });

  async function runCheckTag(ctx, raw) {
    let tag;
    try { tag = normalizeTag(raw); } catch (e) { return ctx.reply(e.message); }
    const card = BY_TAG.get(tag);
    if (!card) return ctx.reply('Hashtag tidak ditemukan.');
    const { data: owner } = await supa.from('tag_identities').select('owner_id').eq('tag', tag).maybeSingle();
    let ownerText = 'Belum diklaim';
    if (owner) {
      const { data: prof } = await supa.from('tag_profiles').select('display_name,username').eq('telegram_id', owner.owner_id).maybeSingle();
      ownerText = prof ? prof.display_name + (prof.username ? ` (@${prof.username})` : '') : 'Pengguna ' + owner.owner_id;
    }
    await ctx.reply(`${card.emoji} #${tag}\n${RARITY_LABELS[card.rarity]} · ${card.category}\n${card.description}\nPemilik: ${ownerText}`);
  }

  bot.command('tag', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const raw = ctx.message.text.replace(/^\/tag(@\w+)?\s*/i, '').trim();
    if (!raw) return ctx.reply('Gunakan /tag NAMA.');
    await runCheckTag(ctx, raw);
  });

  bot.command('taglist', async (ctx) => {
    const arg = (ctx.message.text.split(/\s+/)[1] || '').trim();
    const page = /^\d+$/.test(arg) ? Number(arg) : 1;
    const res = taglistPage(page);
    if (!res) return ctx.reply(`Halaman tidak tersedia. Total hashtag: ${CATALOG.length}.`);
    await ctx.reply(res.text, res.keyboard ? { reply_markup: res.keyboard } : undefined);
  });

  bot.command('gacha', async (ctx) => { await doSummon(ctx, supa); });

  bot.command('gachahelp', async (ctx) => { await ctx.reply(ODDS_TEXT); });

  bot.command('daily', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ensureUser(supa, ctx);
    const res = await claimDaily(supa, ctx.from.id);
    await ctx.reply(`${res.ok ? '🎟️ Tiket harian ditambahkan!' : 'Tiket harian sudah diambil hari ini.'}\nSaldo: ${res.tickets}`);
  });

  bot.command('collection', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const rows = await getCollection(supa, ctx.from.id);
    if (!rows.length) return ctx.reply('Koleksimu masih kosong. Gunakan /daily lalu /gacha.');
    await ctx.reply(collectionText(rows, 40));
  });

  bot.command('identity', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const { data: row } = await supa.from('tag_identities').select('tag').eq('owner_id', ctx.from.id).maybeSingle();
    if (!row) return ctx.reply('Belum ada identitas. Gunakan /klaim NAMA.');
    const card = BY_TAG.get(row.tag);
    await ctx.reply(card ? `👑 IDENTITAS AKTIF\n\n${card.emoji} #${card.tag}\n${RARITY_LABELS[card.rarity]}\n${card.description}` : `👑 IDENTITAS AKTIF\n\n#${row.tag}`);
  });

  bot.command('stats', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const s = await getStats(supa);
    await ctx.reply(`📊 STATISTIK UNIQUE TAG\nKatalog: ${CATALOG.length}\nPengguna: ${s.users}\nIdentitas diklaim: ${s.claimed}\nKartu terkumpul: ${s.cards}`);
  });

  bot.command('tagadmin', async (ctx) => {
    if (!isBotOwner || !isBotOwner(ctx)) return ctx.reply('Perintah khusus owner bot.');
    if (supaMissing(ctx, supa)) return;
    const s = await getStats(supa);
    await ctx.reply(`👑 ADMIN SUMMARY\nUsers: ${s.users}\nIdentities: ${s.claimed}\nCards: ${s.cards}`);
  });

  // ---- Menu inline UNIQUE TAG ----
  bot.action('tag:home', async (ctx) => {
    await ctx.answerCbQuery();
    try { await ctx.editMessageText(TAG_MENU_TEXT, { reply_markup: tagMenuKeyboard() }); }
    catch (e) { await ctx.reply(TAG_MENU_TEXT, { reply_markup: tagMenuKeyboard() }); }
  });

  bot.action('tag:gacha', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ctx.answerCbQuery();
    await ensureUser(supa, ctx);
    const user = await getUser(supa, ctx.from.id);
    const text = `🎰 SUMMON CENTER\nTiket tersedia: ${user?.tickets ?? 0}\nPeluang rarity tersedia di /gachahelp.`;
    try { await ctx.editMessageText(text, { reply_markup: gachaMenuKeyboard() }); }
    catch (e) { await ctx.reply(text, { reply_markup: gachaMenuKeyboard() }); }
  });

  bot.action('tag:collection', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const rows = await getCollection(supa, ctx.from.id);
    if (!rows.length) return ctx.answerCbQuery('Koleksi masih kosong.', true);
    await ctx.answerCbQuery();
    await ctx.reply(collectionText(rows, 20));
  });

  bot.action('tag:identity', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ctx.answerCbQuery();
    const { data: row } = await supa.from('tag_identities').select('tag').eq('owner_id', ctx.from.id).maybeSingle();
    if (!row) return ctx.reply('Belum ada identitas. Gunakan /klaim NAMA.');
    const card = BY_TAG.get(row.tag);
    await ctx.reply(card ? `👑 ${card.emoji} #${card.tag}\n${RARITY_LABELS[card.rarity]}` : `👑 #${row.tag}`);
  });

  bot.action('tag:daily', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ensureUser(supa, ctx);
    const res = await claimDaily(supa, ctx.from.id);
    await ctx.answerCbQuery(res.ok ? 'Tiket ditambahkan.' : 'Tiket sudah diambil hari ini.', true);
    const text = `🎟️ Saldo tiket: ${res.tickets}`;
    try { await ctx.editMessageText(text, { reply_markup: gachaMenuKeyboard() }); }
    catch (e) { await ctx.reply(text, { reply_markup: gachaMenuKeyboard() }); }
  });

  bot.action('tag:stats', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const s = await getStats(supa);
    await ctx.answerCbQuery();
    await ctx.reply(`📊 Katalog: ${CATALOG.length}\nPengguna: ${s.users}\nIdentitas: ${s.claimed}\nKartu: ${s.cards}`);
  });

  // Tombol Klaim/Cek Tag: minta nama hashtag lewat pesan teks berikutnya.
  bot.action('tag:klaim', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ctx.answerCbQuery();
    pendingInput.set(ctx.from.id, { action: 'klaim', at: Date.now() });
    await ctx.reply('👑 Klaim hashtag: ketik nama hashtag yang mau kamu klaim.\nContoh: KULKASBERJALAN\n\nLihat pilihan di /taglist.', { reply_markup: cancelKeyboard() });
  });

  bot.action('tag:cek', async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    await ctx.answerCbQuery();
    pendingInput.set(ctx.from.id, { action: 'tag', at: Date.now() });
    await ctx.reply('🔍 Cek hashtag: ketik nama hashtag yang mau dicek.\nContoh: KULKASBERJALAN', { reply_markup: cancelKeyboard() });
  });

  bot.action('tag:cancel', async (ctx) => {
    await ctx.answerCbQuery('Dibatalkan.');
    pendingInput.delete(ctx.from.id);
    try { await ctx.editMessageText(TAG_MENU_TEXT, { reply_markup: tagMenuKeyboard() }); }
    catch (e) { await ctx.reply(TAG_MENU_TEXT, { reply_markup: tagMenuKeyboard() }); }
  });

  bot.action('tag:summon', async (ctx) => { await doSummon(ctx, supa); });

  bot.action(/^tag:list:(\d+)$/, async (ctx) => {
    const res = taglistPage(Number(ctx.match[1]));
    await ctx.answerCbQuery();
    if (!res) return;
    try { await ctx.editMessageText(res.text, res.keyboard ? { reply_markup: res.keyboard } : undefined); }
    catch (e) { await ctx.reply(res.text, res.keyboard ? { reply_markup: res.keyboard } : undefined); }
  });

  // ---- Reveal kotak hadiah: kartu profil (foto + nama di atas, #TAG di bawah) ----
  bot.action(/^tag:reveal:(\d+)$/, async (ctx) => {
    if (supaMissing(ctx, supa)) return;
    const historyId = Number(ctx.match[1]);
    const { data: row } = await supa.from('tag_gacha_history').select('user_id,tag,rarity,duplicate').eq('id', historyId).maybeSingle();
    if (!row) return ctx.answerCbQuery('Kartu sudah tidak tersimpan, cek /collection.', true);
    if (row.user_id !== ctx.from.id) return ctx.answerCbQuery('Ini bukan kotak hadiahmu.', true);
    const card = BY_TAG.get(row.tag);
    const user = await getUser(supa, ctx.from.id);
    const tickets = user?.tickets ?? 0;
    const fragments = user?.fragments ?? 0;
    const nama = displayName(ctx);
    const uname = ctx.from.username ? ` (@${ctx.from.username})` : '';
    const status = row.duplicate === 1 ? `Duplikat! +${FRAGMENT_DUPLICATE} fragment.` : 'Kartu baru masuk ke koleksimu.';
    const cardLines = card
      ? `${card.emoji} #${card.tag}\n${RARITY_LABELS[card.rarity]} · ${card.category}\n${card.description}\n\n${status}`
      : `#${row.tag}\n${RARITY_LABELS[row.rarity] || row.rarity}\n\n${status}`;
    const caption = `👤 ${nama}${uname}\n────────────\n${cardLines}\n\n🎟️ Sisa tiket: ${tickets} · ✨ Fragment: ${fragments}`;
    const captionSafe = caption.length > 1024 ? caption.slice(0, 1021) + '…' : caption;
    await ctx.answerCbQuery();
    // Coba kirim sebagai kartu profil (foto profil pengguna + caption).
    let fotoId = null;
    try {
      const foto = await ctx.telegram.getUserProfilePhotos(ctx.from.id, { limit: 1 });
      if (foto?.total_count > 0) {
        const ukuran = foto.photos[0];
        fotoId = ukuran[ukuran.length - 1].file_id;
      }
    } catch (e) {}
    if (fotoId) {
      try {
        await ctx.replyWithPhoto(fotoId, { caption: captionSafe, reply_markup: gachaMenuKeyboard() });
      } catch (e) {
        fotoId = null; // gagal kirim foto: fallback ke teks
      }
    }
    if (!fotoId) {
      // Fallback teks: edit pesan kotak hadiah menjadi kartu profil teks.
      try {
        await ctx.editMessageText(captionSafe, { reply_markup: gachaMenuKeyboard() });
      } catch (e) {
        if (!/message is not modified/i.test(e.message || '')) {
          await ctx.reply(captionSafe, { reply_markup: gachaMenuKeyboard() }).catch(() => {});
        }
      }
      return;
    }
    // Foto terkirim: ubah pesan kotak hadiah menjadi penanda sudah dibuka.
    try { await ctx.editMessageText('🎁 Kotak hadiah sudah dibuka!'); } catch (e) {}
  });

  // Dipanggil dari bot.on('text') di bot.js (sebelum handler CS): bila
  // pengguna baru saja menekan tombol Klaim/Cek Tag, pesan teks
  // berikutnya adalah nama hashtagnya. Kembalikan true bila pesan
  // sudah ditangani di sini.
  async function handlePendingText(ctx) {
    if (!ctx.chat || ctx.chat.type === 'group' || ctx.chat.type === 'supergroup') return false;
    const pending = pendingInput.get(ctx.from.id);
    if (!pending) return false;
    const text = (ctx.message.text || '').trim();
    if (text.startsWith('/')) { pendingInput.delete(ctx.from.id); return false; }
    if (Date.now() - pending.at > PENDING_TTL_MS) {
      pendingInput.delete(ctx.from.id);
      await ctx.reply('Waktu habis. Tekan tombolnya lagi ya.', { reply_markup: tagMenuKeyboard() });
      return true;
    }
    pendingInput.delete(ctx.from.id);
    if (supaMissing(ctx, supa)) return true;
    await ensureUser(supa, ctx);
    if (pending.action === 'klaim') await runClaim(ctx, text);
    else await runCheckTag(ctx, text);
    return true;
  }

  return handlePendingText;
}

module.exports = { setupUniqueTag, showTagMenu, _internals: { normalizeTag, chooseCard, CATALOG, RARITY_WEIGHTS } };
