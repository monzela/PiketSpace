// GET /api/rekap?bulan=YYYY-MM (publik): arsip bulan lalu = peringkat akhir + kekurangan regu
const { db, json, wrap, bulanIni, parseBulan, hitungPeringkat, ambilRegu, ambilPiketBulan, ambilKekurangan, rentangBulan } = require('./_lib');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
  const sql = db();
  const { awal } = rentangBulan(bulanIni());
  const tersedia = (await sql`select distinct to_char(tanggal,'YYYY-MM') as b from piket where tanggal < ${awal}::date order by b desc`).map((x) => x.b);
  const bulan = parseBulan(req.query.bulan, tersedia[0] || '');
  if (!bulan) return json(res, 200, { bulan: null, bulan_tersedia: tersedia, peringkat: [], kekurangan: [] }, 'public, s-maxage=30');
  const [regu, rows] = await Promise.all([ambilRegu(sql), ambilPiketBulan(sql, bulan)]);
  const peringkat = hitungPeringkat(rows, regu).map((p) => ({ regu_id: p.regu_id, hari: p.hari, rank: p.rank, skor: p.skor, jumlah_dinilai: p.n, total_bolos: p.bolos }));
  json(res, 200, { bulan, bulan_tersedia: tersedia, peringkat, kekurangan: await ambilKekurangan(sql, bulan, regu, rows) }, 'public, s-maxage=30, stale-while-revalidate=60');
});
