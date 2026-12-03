# 🧹 Leaderboard Piket Kelas

Ranking **hari piket** (Senin–Jumat, 1 hari = 1 regu) berdasarkan skor kebersihan.
HTML/CSS/JS murni + Vercel Functions + Neon Postgres. Seluruhnya muat di paket **gratis**.

## Struktur
```
index.html  admin.html  style.css  common.js  app.js  admin.js   ← frontend (tanpa build)
api/_lib.js                  rumus skor, ranking, sesi/CSRF, helper (bukan endpoint)
api/leaderboard.js rekap.js kekurangan.js   ← publik, GET, agregat saja
api/login.js  session.js     ← login (rate limit) / status sesi / logout
api/admin/[...path].js       ← semua endpoint admin (anggota, tugas, piket, libur, log, ekspor…)
scripts/create-admin.js      ← membuat akun admin pertama
schema.sql  vercel.json  package.json
```
Hanya 6 Vercel Function (batas Hobby: 12).

## 1. Buat database Neon dari dashboard Vercel
1. Push proyek ini ke GitHub, lalu di vercel.com → **Add New… → Project** → import repo → **Deploy** (deploy pertama boleh gagal di API sebelum DB ada).
2. Buka project → tab **Storage** → **Create Database** → pilih **Neon (Postgres)** → plan **Free** → Create → **Connect** ke project (centang Development, Preview, Production).
   Vercel otomatis membuat env `DATABASE_URL` (dan beberapa `POSTGRES_*`).
3. Di Neon (tombol **Open in Neon** / SQL Editor) tempel seluruh isi **`schema.sql`** → **Run**. (Aman dijalankan berulang; sekaligus seed 5 regu, 6 tugas, penalti 10.)
   Alternatif lokal: `psql "$DATABASE_URL" -f schema.sql`.

## 2. Environment variable
| Nama | Isi |
|---|---|
| `DATABASE_URL` | Otomatis dari integrasi Neon. Hanya dipakai di server, tidak pernah dikirim ke browser. |
| `SESSION_SECRET` | String acak ≥ 32 karakter. Buat: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Tambahkan di **Settings → Environment Variables** (semua environment). |

Untuk skrip admin saja (tidak disimpan di Vercel): `ADMIN_EMAIL`, `ADMIN_PASSWORD` (≥ 10 karakter).

## 3. Jalankan lokal
```bash
npm install
npm i -g vercel
vercel login && vercel link
vercel env pull .env.local        # menarik DATABASE_URL; tambahkan SESSION_SECRET ke .env.local bila belum
vercel dev                        # buka http://localhost:3000
```
Cookie sesi memakai flag `Secure`; Chrome/Firefox menerimanya di `localhost`. Safari tidak: gunakan Chrome/Firefox saat lokal.

## 4. Buat akun admin pertama
```bash
ADMIN_EMAIL=guru@contoh.com ADMIN_PASSWORD='password-panjang-anda' npm run buat-admin
```
(Menjalankan ulang dengan email yang sama = reset password.) Lalu login di `/admin`.

## 5. Deploy
`git push` ke branch utama → Vercel deploy otomatis. Pastikan `SESSION_SECRET` sudah di-set sebelum deploy, lalu buat admin (langkah 4) memakai `DATABASE_URL` yang sama.

## Aturan penting
- `nilai_checklist = poin tercentang / total poin tugas BERLAKU × 100`; tugas "tidak berlaku" keluar dari pembilang & penyebut.
- `skor_piket = max(0, nilai_checklist − bolos × penalti)`; **izin tidak mengurangi skor**.
- `skor_regu = rata-rata skor_piket bulan berjalan (zona Asia/Jakarta), tanpa tanggal libur`. Tanggal 1 otomatis mulai dari nol; bulan lalu masuk Rekap Bulanan. Tidak ada cron.
- Seri skor → total bolos lebih sedikit menang (seri penuh = peringkat sama). Regu tanpa data tampil "Belum ada data" di bawah.
- ▲▼ = perubahan peringkat dibanding kondisi sebelum minggu (Senin) berjalan; "baru" bila regu belum punya data minggu-minggu sebelumnya.
- Riwayat piket menyimpan snapshot nama/poin tugas & nama anggota, jadi mengubah tugas/anggota tidak mengubah masa lalu. Anggota/tugas yang sudah punya riwayat tidak bisa dihapus, hanya dinonaktifkan.
- Penalti baru hanya memengaruhi input berikutnya (skor lama tersimpan).
- Piket tidak bisa diinput untuk tanggal mendatang atau Sabtu/Minggu.

## Keamanan
Password bcrypt · JWT 12 jam di cookie httpOnly+Secure+SameSite=Strict · rate limit login 5 gagal/15 menit/IP (disimpan di DB) · token CSRF + cek Origin untuk POST/PUT/DELETE admin · query ber-parameter · CSP ketat tanpa inline script/style, `nosniff`, HSTS, dll. di `vercel.json` · semua teks dari DB di-escape · ekspor CSV menetralkan formula injection · API publik tidak memuat nama anggota/kehadiran individu.
