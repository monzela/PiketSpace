// GET /api/kekurangan?bulan=YYYY-MM (publik, agregat tanpa nama orang)
const { db, json, wrap, bulanIni, parseBulan, ambilRegu, ambilPiketBulan, ambilKekurangan } = require('./_lib');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
  const sql = db();
  const bulan = parseBulan(req.query.bulan, bulanIni());
  if (!bulan) return json(res, 400, { error: 'Format bulan harus YYYY-MM.' });
  const [regu, rows] = await Promise.all([ambilRegu(sql), ambilPiketBulan(sql, bulan)]);
  json(res, 200, { bulan, regu: await ambilKekurangan(sql, bulan, regu, rows) }, 'public, s-maxage=15, stale-while-revalidate=30');
});
