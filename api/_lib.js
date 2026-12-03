// Pustaka bersama: koneksi DB, sesi/CSRF, rumus skor, ranking.
// File berawalan "_" tidak dijadikan endpoint oleh Vercel.
const { neon } = require('@neondatabase/serverless');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let _sql;
function db() {
  if (!_sql) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diatur');
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

// ---------- Respons & error ----------
function json(res, status, obj, cache) {
  if (cache) res.setHeader('Cache-Control', cache);
  res.status(status).json(obj);
}
function wrap(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message });
      console.error(e);
      json(res, 500, { error: 'Terjadi kesalahan pada server.' });
    }
  };
}

// ---------- Validasi ----------
function str(v, max, nama, wajib = true) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (wajib && !s) throw new HttpError(400, `${nama} wajib diisi.`);
  if (s.length > max) throw new HttpError(400, `${nama} maksimal ${max} karakter.`);
  return s;
}
function int(v, min, max, nama) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${nama} harus bilangan bulat ${min}–${max}.`);
  return n;
}

// ---------- Tanggal (Asia/Jakarta) ----------
const HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const todayJakarta = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const bulanIni = () => todayJakarta().slice(0, 7);
function isoDow(t) { return new Date(t + 'T00:00:00Z').getUTCDay() || 7; }
function addDays(t, n) { const d = new Date(t + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function validTanggal(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function parseBulan(q, def) { const b = q || def; return /^\d{4}-(0[1-9]|1[0-2])$/.test(b) ? b : null; }
function rentangBulan(b) {
  const [y, m] = b.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { awal: `${b}-01`, akhir: `${next}-01` };
}

// ---------- RUMUS SKOR (dihitung di server) ----------
const r2 = (n) => Math.round(n * 100) / 100;
/**
 * tugas: [{poin, status: 'selesai'|'tidak'|'na'}]
 * nilai_checklist = poin selesai / total poin yang BERLAKU (status != 'na') x 100
 * skor_piket      = max(0, nilai_checklist - bolos x penalti). Izin tidak mengurangi.
 */
function hitungSkor(tugas, jumlahBolos, penalti) {
  const berlaku = tugas.filter((t) => t.status !== 'na');
  const total = berlaku.reduce((a, t) => a + t.poin, 0);
  const selesai = berlaku.filter((t) => t.status === 'selesai').reduce((a, t) => a + t.poin, 0);
  const nilai = total > 0 ? (selesai / total) * 100 : 0;
  const skor = Math.max(0, nilai - jumlahBolos * penalti);
  return { total_poin: total, poin_selesai: selesai, nilai_checklist: r2(nilai), skor: r2(skor) };
}

// ---------- Ranking ----------
/** rows: [{regu_id, skor, jumlah_bolos}] -> daftar regu terurut. Tanpa data ditaruh di bawah (rank null).
 *  Seri skor -> total bolos lebih sedikit menang. Seri penuh -> peringkat sama. */
function hitungPeringkat(rows, regu) {
  const m = new Map(regu.map((r) => [r.id, { regu_id: r.id, hari: r.nama_hari, iso: r.hari_iso, sum: 0, n: 0, bolos: 0 }]));
  for (const r of rows) {
    const o = m.get(r.regu_id);
    if (!o) continue;
    o.sum += r.skor; o.n += 1; o.bolos += r.jumlah_bolos;
  }
  const semua = [...m.values()].map((o) => ({ ...o, skor: o.n ? r2(o.sum / o.n) : null, rank: null }));
  const ada = semua.filter((o) => o.n > 0).sort((a, b) => b.skor - a.skor || a.bolos - b.bolos || a.iso - b.iso);
  ada.forEach((o, i) => {
    const p = ada[i - 1];
    o.rank = p && p.skor === o.skor && p.bolos === o.bolos ? p.rank : i + 1;
  });
  const tanpa = semua.filter((o) => !o.n).sort((a, b) => a.iso - b.iso);
  return [...ada, ...tanpa];
}

// ---------- Query bersama ----------
const ambilRegu = (sql) => sql`select id, nama_hari, hari_iso from regu order by hari_iso`;
async function ambilPiketBulan(sql, bulan) {
  const { awal, akhir } = rentangBulan(bulan);
  return sql`select to_char(p.tanggal,'YYYY-MM-DD') as tanggal, p.regu_id, p.skor, p.jumlah_bolos
             from piket p
             where p.tanggal >= ${awal}::date and p.tanggal < ${akhir}::date
               and not exists (select 1 from libur l where l.tanggal = p.tanggal)`;
}
async function ambilKekurangan(sql, bulan, regu, rows) {
  const { awal, akhir } = rentangBulan(bulan);
  const t = await sql`select p.regu_id, pt.tugas_nama as nama, count(*)::int as jumlah
    from piket_tugas pt join piket p on p.id = pt.piket_id
    where pt.status = 'tidak' and p.tanggal >= ${awal}::date and p.tanggal < ${akhir}::date
      and not exists (select 1 from libur l where l.tanggal = p.tanggal)
    group by p.regu_id, pt.tugas_nama order by jumlah desc, nama`;
  return regu.map((r) => {
    const mine = rows.filter((x) => x.regu_id === r.id);
    return {
      regu_id: r.id, hari: r.nama_hari,
      jumlah_dinilai: mine.length,
      total_bolos: mine.reduce((a, x) => a + x.jumlah_bolos, 0),
      tugas: t.filter((x) => x.regu_id === r.id).map((x) => ({ nama: x.nama, jumlah: x.jumlah })),
    };
  });
}

// ---------- Sesi & CSRF ----------
function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET belum diatur / kurang dari 32 karakter');
  return s;
}
function cookies(req) {
  const o = {};
  for (const p of String(req.headers.cookie || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  }
  return o;
}
function sesi(req) {
  const t = cookies(req).sesi;
  if (!t) return null;
  try { return jwt.verify(t, secret(), { algorithms: ['HS256'] }); } catch { return null; }
}
function buatSesi(res, email) {
  const csrf = crypto.randomBytes(24).toString('hex');
  const token = jwt.sign({ sub: email, csrf }, secret(), { expiresIn: '12h', algorithm: 'HS256' });
  res.setHeader('Set-Cookie', `sesi=${token}; Max-Age=43200; Path=/; HttpOnly; Secure; SameSite=Strict`);
  return csrf;
}
function hapusSesi(res) {
  res.setHeader('Set-Cookie', 'sesi=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict');
}
function samaOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
/** Wajib sesi valid (401). Untuk POST/PUT/DELETE: cek token CSRF + Origin (403). */
function wajibAdmin(req, res) {
  const s = sesi(req);
  if (!s) { json(res, 401, { error: 'Sesi berakhir. Silakan login kembali.' }); return null; }
  if (!['GET', 'HEAD'].includes(req.method)) {
    const a = Buffer.from(String(req.headers['x-csrf-token'] || ''));
    const b = Buffer.from(s.csrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || !samaOrigin(req)) {
      json(res, 403, { error: 'Permintaan ditolak (token keamanan tidak valid). Muat ulang halaman.' });
      return null;
    }
  }
  return s;
}

module.exports = {
  HttpError, db, json, wrap, str, int, HARI, todayJakarta, bulanIni, isoDow, addDays, validTanggal,
  parseBulan, rentangBulan, hitungSkor, hitungPeringkat, ambilRegu, ambilPiketBulan, ambilKekurangan,
  secret, sesi, buatSesi, hapusSesi, samaOrigin, wajibAdmin, r2,
};
