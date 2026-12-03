// Membuat / memperbarui akun admin.
// Pakai: vercel env pull .env.local  lalu
//   ADMIN_EMAIL=guru@contoh.com ADMIN_PASSWORD='password-panjang' npm run buat-admin
const { neon } = require('@neondatabase/serverless');
const bcrypt = require('bcryptjs');

(async () => {
  const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL belum diatur (jalankan: vercel env pull .env.local).');
  const email = (ADMIN_EMAIL || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ADMIN_EMAIL tidak valid.');
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) throw new Error('ADMIN_PASSWORD minimal 10 karakter.');
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  const sql = neon(DATABASE_URL);
  await sql`insert into admin(email, password_hash) values (${email}, ${hash})
            on conflict (email) do update set password_hash = excluded.password_hash`;
  console.log('Admin siap dipakai:', email);
})().catch((e) => { console.error('Gagal:', e.message); process.exit(1); });
