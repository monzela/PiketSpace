// POST /api/login  -> verifikasi bcrypt, rate limit per IP (5 gagal / 15 menit), terbitkan cookie sesi.
const bcrypt = require('bcryptjs');
const { db, json, wrap, buatSesi, samaOrigin } = require('./_lib');

const DUMMY = bcrypt.hashSync('dummy-password', 10); // samakan waktu respons bila email tak ada
const ipDari = (req) => String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();

module.exports = wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
  if (!samaOrigin(req)) return json(res, 403, { error: 'Permintaan ditolak.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 200 || password.length > 200) return json(res, 400, { error: 'Email dan password wajib diisi.' });

  const sql = db();
  const ip = ipDari(req);
  const [{ n }] = await sql`select count(*)::int as n from login_attempts where ip = ${ip} and waktu > now() - interval '15 minutes'`;
  if (n >= 5) return json(res, 429, { error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' });

  const [a] = await sql`select email, password_hash from admin where email = ${email}`;
  const ok = await bcrypt.compare(password, a ? a.password_hash : DUMMY);
  if (!a || !ok) {
    await sql`insert into login_attempts(ip) values (${ip})`;
    await sql`delete from login_attempts where waktu < now() - interval '1 day'`;
    return json(res, 401, { error: 'Email atau password salah.' });
  }
  await sql`delete from login_attempts where ip = ${ip}`;
  const csrf = buatSesi(res, a.email);
  json(res, 200, { email: a.email, csrf });
});
