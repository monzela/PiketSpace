// GET /api/leaderboard?bulan=YYYY-MM  (publik, hanya agregat)
const { db, json, wrap, bulanIni, parseBulan, todayJakarta, isoDow, addDays, hitungPeringkat, ambilRegu, ambilPiketBulan } = require('./_lib');

module.exports = wrap(async (req, res) => {
  if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
  const sql = db();
  const ini = bulanIni();
  const bulan = parseBulan(req.query.bulan, ini);
  if (!bulan) return json(res, 400, { error: 'Format bulan harus YYYY-MM.' });

  const [regu, rows] = await Promise.all([ambilRegu(sql), ambilPiketBulan(sql, bulan)]);
  const peringkat = hitungPeringkat(rows, regu);

  // Tren ▲▼: bandingkan dengan peringkat sebelum minggu berjalan (hanya untuk bulan berjalan)
  let prev = null;
  if (bulan === ini) {
    const hariIni = todayJakarta();
    const senin = addDays(hariIni, 1 - isoDow(hariIni));
    const p = hitungPeringkat(rows.filter((r) => r.tanggal < senin), regu);
    if (p.some((x) => x.rank != null)) prev = new Map(p.map((x) => [x.regu_id, x.rank]));
  }
  const data = peringkat.map((p) => {
    let perubahan = null;
    if (prev && p.rank != null) {
      const lama = prev.get(p.regu_id);
      if (lama == null) perubahan = { arah: 'baru', selisih: 0 };
      else perubahan = { arah: lama > p.rank ? 'naik' : lama < p.rank ? 'turun' : 'tetap', selisih: Math.abs(lama - p.rank) };
    }
    return { regu_id: p.regu_id, hari: p.hari, rank: p.rank, skor: p.skor, jumlah_dinilai: p.n, total_bolos: p.bolos, perubahan };
  });
  json(res, 200, { bulan, bulan_ini: bulan === ini, peringkat: data }, 'public, s-maxage=15, stale-while-revalidate=30');
});
