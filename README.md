# BK Memecoin Screener — tim screening memecoin

Sistem screening otomatis untuk memecoin di **Solana, BSC, dan Ethereum**. Program ini hanya memberi **sinyal masuk** dan memantau TP/SL. Program **tidak** mengirim order dan **tidak** memakai API key.

> **Penting:** ini alat bantu screening, **bukan saran finansial**. Memecoin bisa kehilangan seluruh modal. Tidak ada eksekusi order di sini. Selalu cek sendiri sebelum membeli.

## Aturan yang dipertahankan dari prototipe

| Aturan | Nilai |
| --- | --- |
| Exit SL | entry x 0.75 (-25%) |
| TP1 | entry x 2 (+100%), posisi tetap jalan |
| TP2 | entry x 3 (+200%), posisi ditutup |
| Token baru | umur < 6 jam **tidak otomatis** jadi sinyal (verdict `TERLALU BARU`) |
| Keamanan | sinyal hanya jika keamanan kontrak terverifikasi. Cek gagal/diblokir -> skor maksimal 69 -> `PANTAU (keamanan belum terverifikasi)` |
| Filter dasar | likuiditas >= $15.000 **dan** volume 24 jam >= $30.000 |
| Pair | satu pair per token: likuiditas USD terbesar |
| Skor | keamanan 20, likuiditas 15, aktivitas 15, holder 10, umur 10, developer 10, narasi 10, pasar 10 |
| Verdict | `TOLAK` / `TERLALU BARU` / `PANTAU (keamanan belum terverifikasi)` / `SINYAL` (skor >= 70) / `PANTAU` |
| Hard reject | honeypot, kontrak tertutup, owner tersembunyi, pajak jual/beli > 10% |
| Penalti | bisa mint (-30), proxy (-15), konsentrasi top holder, dev masih pegang persentase besar |

Rumus faktor 0-100 sama dengan file HTML acuan (`src/collect.js`, `src/security.js`, `src/score.js`). Faktor yang belum diketahui dihitung 50.

Sumber data (semua publik, tanpa key):

- DexScreener: `token-profiles/latest`, `token-boosts/latest`, `token-boosts/top`, `tokens/v1/{chain}/{addresses}`
- GoPlus `token_security` untuk BSC dan Ethereum
- RugCheck `report/summary` untuk Solana

## Peran tiap modul (satu file per peran)

| File | Peran |
| --- | --- |
| `src/config.js` | aturan tetap (SL/TP, filter, bobot, chain) |
| `src/collect.js` | **pengumpul data**: ambil token dari DexScreener, ambil pair, pilih pair likuiditas terbesar, normalisasi faktor awal |
| `src/filter.js` | **penyaring dasar**: likuiditas >= $15k, volume 24 jam >= $30k, konteks pasar (median perubahan 1 jam) |
| `src/security.js` | **pemeriksa keamanan**: GoPlus (EVM) dan RugCheck (Solana), hard reject dan penalti |
| `src/score.js` | **penilai skor**: skor berbobot 0-100, batas 69 untuk keamanan yang gagal |
| `src/verdict.js` | **pemberi verdict**: urutan TOLAK -> TERLALU BARU -> PANTAU (belum terverifikasi) -> SINYAL -> PANTAU |
| `src/monitor.js` | **pemantau sinyal**: tandai TP1, TP2, SL dari harga scan berikutnya |
| `src/recap.js` | **penyusun rekap**: rekap harian teks dan markdown |
| `src/scan.js` | orkestrator satu kali scan (memanggil semua peran di atas) |
| `src/store.js` | penyimpanan JSON di `data/` |
| `src/cli.js` | perintah `scan`, `loop`, `serve`, `recap` |
| `src/server.js` | server kecil untuk halaman web + folder `data/` |
| `src/lib/http.js` | klien HTTP: antre per host, batas waktu, coba ulang saat 429/5xx |
| `src/lib/utils.js` | format angka, harga, waktu |
| `web/index.html` | halaman gelap: sinyal, kandidat + skor per faktor, rekap |
| `test/rules.test.js` | tes aturan dengan data mock |

## Instalasi

Butuh **Node.js 18 atau lebih baru**. Tidak ada dependensi, jadi tidak perlu `npm install`.

```bash
node --version   # harus >= 18
```

## Menjalankan

```bash
# satu kali scan: cetak ke terminal, simpan ke data/
npm run scan

# scan berulang, default tiap 5 menit
npm run loop

# interval lain (milidetik)
node src/cli.js loop --interval=600000

# halaman web
npm run serve
# buka http://localhost:3000

# rekap harian di terminal
npm run recap
```

Saat scan berulang, satu API gagal tidak menghentikan scan. Error dicatat per API di `data/latest.json` (`errors`) dan tetap ditampilkan di terminal/halaman. Rate limit ditangani dengan antrean per host (DexScreener ~4 permintaan/detik, GoPlus ~1/detik, RugCheck ~1/detik) dan coba ulang dengan jeda.

## Jalan 24 jam dengan GitHub Actions

PC tidak perlu menyala. GitHub menjalankan scan di server mereka.

File alurnya: `.github/workflows/scan.yml`. Alur ini:

1. jalan tiap **15 menit** (jadwal UTC), saat ada push ke `main`, atau manual dari tab **Actions** -> **Scan memecoin** -> **Run workflow**;
2. menjalankan `npm run scan` dengan Node 20 (tanpa `npm install`);
3. commit `data/latest.json`, `data/signals.json`, dan `data/recap.md` kembali ke repo;
4. menyusun situs dari `web/index.html` + `data/` lalu mempublikasikannya ke **GitHub Pages**.

Kalau tidak ada perubahan data, alur tidak membuat commit, tetapi halaman tetap dipublikasikan ulang.

Syarat agar jalan otomatis:

- repo sudah ada di GitHub dan workflow ini **ada di branch default** (`main`). GitHub hanya menjalankan jadwal dari branch default.
- izin **Read and write** untuk workflow: **Settings** -> **Actions** -> **General** -> **Workflow permissions** -> pilih *Read and write permissions*.
- **Settings** -> **Actions** -> **General** -> pastikan Actions diizinkan.
- **Settings** -> **Pages** -> **Build and deployment** -> **Source**: pilih **GitHub Actions**. Cukup sekali.

Halaman publikasinya: `https://<nama-akun>.github.io/<nama-repo>/` (terlihat di tab **Actions** -> run terakhir -> kolom **deploy**).

Catatan:

- Jadwal GitHub bisa terlambat 5-15 menit saat server sibuk. Jangan dipakai untuk timing ketat.
- Repo publik yang tidak aktif 60 hari bisa kehilangan jadwal otomatis; buka tab Actions dan aktifkan lagi.
- `data/history/` tidak di-commit (dibuat tiap run lalu dibuang) supaya repo tidak membengkak.
- Halaman GitHub Pages **publik**. Siapa pun yang tahu alamatnya bisa melihat data. Isinya hanya sinyal screening, tanpa private key dan tanpa order.
- Halaman membaca data lewat jalur relatif (`data/latest.json`), jadi jalan baik di `http://localhost:3000` maupun di subfolder GitHub Pages.
- Halaman memuat ulang otomatis tiap 60 detik. Untuk data lebih cepat, turunkan interval cron (batas minimum GitHub 5 menit).

## Penyimpanan data (file, bukan localStorage)

| File | Isi |
| --- | --- |
| `data/signals.json` | semua sinyal + status pantau (entry, last, tp1/tp2/sl, open) |
| `data/latest.json` | snapshot scan terakhir: kandidat, skor per faktor, verdict, error API |
| `data/recap.md` | rekap harian mudah dibaca |
| `data/history/scan-*.json` | arsip 100 snapshot scan terakhir (lokal, tidak di-commit) |

Data tidak hilang saat proses berhenti. Sinyal terbuka selalu ikut dipantau walau sudah keluar dari daftar profil/boost DexScreener.

## Halaman web

`npm run serve` menyajikan `web/index.html` dan folder `data/`. Halaman membaca (jalur relatif, jadi cocok juga untuk GitHub Pages):

- `data/latest.json`
- `data/signals.json`
- `data/recap.md`

Isi halaman: status scan terakhir, daftar sinyal yang dipantau (entry, harga sekarang, SL/TP1/TP2, status), kandidat dengan verdict dan bar skor 8 faktor, rekap harian. Filter chain ada di kanan atas. Halaman memuat ulang otomatis tiap 60 detik.

Membuka `web/index.html` langsung lewat `file://` tidak bisa mengambil data. Pakai `npm run serve`.

## Tes

```bash
npm test
```

Tes memakai data mock, tanpa jaringan. Yang dibuktikan:

1. honeypot -> `TOLAK`
2. kontrak tertutup / owner tersembunyi / pajak > 10% -> hard reject
3. token umur < 6 jam -> `TERLALU BARU`
4. cek keamanan gagal -> skor maksimal 69, bukan `SINYAL`
5. skor >= 70 + aman -> `SINYAL`
6. logika TP1 (+100%), TP2 (+200%, tutup), SL (-25%, tutup)
7. filter dasar dan pemilihan pair likuiditas terbesar
8. alur scan penuh: hanya token aman yang menjadi sinyal, data tersimpan ke file
9. rekap harian: total, TP, SL, berjalan, satu baris per sinyal

## Batasan dan keputusan yang masih terbuka

- **Kualitas data** bergantung pada DexScreener, GoPlus, dan RugCheck. Kalau API diblokir atau berubah bentuk, token ditandai belum terverifikasi (tidak jadi sinyal), bukan dianggap aman.
- **Harga pantau** diambil saat scan berjalan. Di antara dua scan, TP/SL tidak dicek. Untuk pemantauan lebih rapat, turunkan interval loop.
- **Hanya 12 kandidat teratas** per scan yang dicek keamanannya (sama seperti prototipe). Angka ini bisa diubah di `src/config.js` (`shortlistSize`).
- **Sinyal baru hanya lahir saat scan.** Sinyal yang sama tidak dibuat ulang (dedupe per chain + alamat), termasuk setelah posisinya ditutup.
- **Belum ada notifikasi** (email/Telegram) dan belum ada autentikasi halaman. Kalau perlu, ini keputusan berikutnya.
- **Tidak ada eksekusi order** dan tidak ada private key di mana pun.
