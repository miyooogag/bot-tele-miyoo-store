# Bot Telegram MIYOO STORE

Bot Telegram gratis untuk MIYOO STORE — @miyoooy_bot. Dibuat lewat BotFather, dijalankan dari HP lewat Replit, tanpa laptop.

## Fitur

Tombol panel (tidak perlu hafal perintah):

- Produk
- Harga
- Order
- Cek Pesanan
- Bayar
- CS

Perintah:

- `/cek <kode pesanan>` — contoh: `/cek MYO-20261208-XXXXXX`
- `/lagu <judul>`
- `/stiker` — balas sebuah foto dengan `/stiker`
- `/quotes`
- `/gambar <kata>`
- `/menu`, `/produk`, `/harga`, `/order`, `/bayar`, `/cs`, `/cekpesanan`

## Cara menjalankan di Replit (dari HP)

1. Buka proyek Replit dari repo ini: https://github.com/miyooogag/bot-tele-miyoo-store
2. Di Replit, buka **Secrets** (ikon gembok / Tools > Secrets).
3. Tempel token bot dari BotFather sebagai Environment Variable:
   - Key: `TELEGRAM_BOT_TOKEN`
   - Value: token bot @miyoooy_bot
4. Tekan **Run**.
5. Buka @miyoooy_bot di Telegram, ketik `/start`.

## Penting: token

- Token ditempel langsung oleh pengguna di Replit Secrets sebagai `TELEGRAM_BOT_TOKEN`.
- Jangan kirim token di chat.
- Jangan commit token ke GitHub.

## Menjalankan di laptop (opsional)

```bash
npm install
npm start
```

## AI Max (tanpa API key)
- `/max <pesan>` — ngobrol sama Max. Kalau `AI_API_KEY` diisi, pakai Gemini/OpenAI; kalau tidak ada, pakai AI gratis Pollinations (text.pollinations.ai) tanpa kunci.


