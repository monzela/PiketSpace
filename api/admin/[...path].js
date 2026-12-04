// Semua endpoint ADMIN (satu fungsi catch-all agar hemat kuota fungsi paket Hobby).
// Setiap request: sesi valid (401) + CSRF untuk POST/PUT/DELETE (403).
const {
  HttpError, db, json, wrap, str, int, HARI, todayJakarta, isoDow, validTanggal, parseBulan, bulanIni,
  hitungSkor, hitungPeringkat, ambilRegu, ambilPiketBulan, rentangBulan, wajibAdmin,
} = require('../_lib');

const STATUS_T = ['selesai', 'tidak', 'na'];
const STATUS_K = ['hadir', 'izin', 'bolos'];
const catat = (sql, admin, aksi, entitas, detail) =>
  sql`insert into log_perubahan(admin_email, aksi, entitas, detail) values (${admin}, ${aksi}, ${entitas}, ${detail})`;

async function getPenalti(sql) {
  const [r] = await sql`select nilai from pengaturan where kunci = 'penalti_bolos'`;
  const n = r ? Number(r.nilai) : 10;
  return Number.isFinite(n) ? n : 10;
}
async function cekRegu(sql, id) {
  const [r] = await sql`select id, nama_hari from regu where id = ${int(id, 1, 1e9, 'Regu')}`;
  if (!r) throw new HttpError(400, 'Regu tidak ditemukan.');
  return r;
}
function validHari(v) {
  if (!Array.isArray(v) || !v.length) throw new HttpError(400, 'Pilih minimal satu hari berlaku.');
  const s = [...new Set(v.map((x) => int(x, 1, 5, 'Hari')))].sort();
  return s;
}

/** Kandidat isian piket pada tanggal tertentu.
 *  Piket baru: tugas aktif yang berlaku di hari itu + anggota aktif regu.
 *  Piket sudah ada: pakai snapshot-nya (riwayat tetap utuh) + anggota aktif baru (default hadir). */
async function kandidat(sql, tanggal) {
  if (!validTanggal(tanggal)) throw new HttpError(400, 'Format tanggal tidak valid (YYYY-MM-DD).');
  const iso = isoDow(tanggal);
  if (iso > 5) throw new HttpError(400, 'Sabtu dan Minggu bukan hari piket.');
  const [regu] = await sql`select id, nama_hari from regu where hari_iso = ${iso}`;
  if (!regu) throw new HttpError(500, 'Data regu belum di-seed. Jalankan schema.sql.');
  const [piket] = await sql`select id, catatan from piket where tanggal = ${tanggal}::date`;
  let tugas, anggota;
  const aktif = await sql`select id as anggota_id, nama from anggota where regu_id = ${regu.id} and aktif order by lower(nama)`;
  if (piket) {
    tugas = (await sql`select tugas_id, tugas_nama as nama, poin, status from piket_tugas where piket_id = ${piket.id} order by id`).map((t) => ({ ...t, lama: t.status }));
    const ada = (await sql`select anggota_id, anggota_nama as nama, status from piket_kehadiran where piket_id = ${piket.id} order by lower(anggota_nama)`).map((a) => ({ ...a, lama: a.status }));
    const idAda = new Set(ada.map((a) => a.anggota_id));
    anggota = [...ada, ...aktif.filter((a) => !idAda.has(a.anggota_id)).map((a) => ({ ...a, status: 'hadir' }))];
  } else {
    tugas = (await sql`select id as tugas_id, nama, poin from tugas where aktif and ${iso}::smallint = any(hari) order by urutan, id`).map((t) => ({ ...t, status: 'tidak' }));
    anggota = aktif.map((a) => ({ ...a, status: 'hadir' }));
  }
  const [lib] = await sql`select 1 as x from libur where tanggal = ${tanggal}::date`;
  return { tanggal, regu, piket, tugas, anggota, libur: !!lib };
}

/** Gabungkan isian dari frontend dengan kandidat, validasi, lalu hitung skor DI SERVER. */
async function susun(sql, tanggal, body) {
  const k = await kandidat(sql, tanggal);
  const inT = new Map(), inA = new Map();
  for (const x of Array.isArray(body.tugas) ? body.tugas : []) inT.set(Number(x && x.tugas_id), x && x.status);
  for (const x of Array.isArray(body.kehadiran) ? body.kehadiran : []) inA.set(Number(x && x.anggota_id), x && x.status);
  const idT = new Set(k.tugas.map((t) => t.tugas_id)), idA = new Set(k.anggota.map((a) => a.anggota_id));
  for (const id of inT.keys()) if (!idT.has(id)) throw new HttpError(400, 'Ada tugas yang tidak berlaku pada tanggal ini.');
  for (const id of inA.keys()) if (!idA.has(id)) throw new HttpError(400, 'Ada anggota yang bukan anggota regu ini.');
  const tugas = k.tugas.map((t) => {
    const status = inT.has(t.tugas_id) ? inT.get(t.tugas_id) : 'tidak';
    if (!STATUS_T.includes(status)) throw new HttpError(400, 'Status tugas tidak valid.');
    return { ...t, status };
  });
  const kehadiran = k.anggota.map((a) => {
    const status = inA.has(a.anggota_id) ? inA.get(a.anggota_id) : 'hadir';
    if (!STATUS_K.includes(status)) throw new HttpError(400, 'Status kehadiran tidak valid.');
    return { ...a, status };
  });
  if (!tugas.some((t) => t.status !== 'na')) throw new HttpError(400, 'Minimal satu tugas harus berlaku pada hari ini.');
  const bolos = kehadiran.filter((a) => a.status === 'bolos').length;
  const izin = kehadiran.filter((a) => a.status === 'izin').length;
  const penalti = await getPenalti(sql);
  const skor = hitungSkor(tugas, bolos, penalti);
  const catatan = str(body.catatan, 500, 'Catatan', false) || null;
  return { k, tugas, kehadiran, bolos, izin, skor, penalti, catatan };
}

const jt = (a) => JSON.stringify(a.map((t) => ({ tugas_id: t.tugas_id, nama: t.nama, poin: t.poin, status: t.status })));
const jk = (a) => JSON.stringify(a.map((t) => ({ anggota_id: t.anggota_id, nama: t.nama, status: t.status })));

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah CSV/formula injection
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

module.exports = wrap(async (req, res) => {
  const s = wajibAdmin(req, res);
  if (!s) return;
  res.setHeader('Cache-Control', 'no-store');
  const sql = db(), admin = s.sub, m = req.method;
  const seg = new URL(req.url, 'http://x').pathname.replace(/^\/api\/admin\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const r1 = seg[0];
  const r2p = seg[1] ?? (req.query.aksi || req.query.id);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const idParam = () => int(r2p, 1, 1e9, 'ID');

  switch (`${m} ${r1}`) {
    // ------------------------------ ANGGOTA ------------------------------
    case 'GET anggota': {
      const [anggota, regu] = await Promise.all([sql`select id, nama, regu_id, aktif from anggota order by regu_id, lower(nama)`, ambilRegu(sql)]);
      return json(res, 200, { anggota, regu });
    }
    case 'POST anggota': {
      const nama = str(body.nama, 80, 'Nama'); const regu = await cekRegu(sql, body.regu_id);
      const [a] = await sql`insert into anggota(nama, regu_id) values (${nama}, ${regu.id}) returning id`;
      await catat(sql, admin, 'tambah', 'anggota', `Tambah anggota "${nama}" ke regu ${regu.nama_hari}`);
      return json(res, 201, { id: a.id });
    }
    case 'PUT anggota': {
      const id = idParam();
      const [lama] = await sql`select a.nama, a.aktif, r.nama_hari from anggota a join regu r on r.id = a.regu_id where a.id = ${id}`;
      if (!lama) throw new HttpError(404, 'Anggota tidak ditemukan.');
      const nama = str(body.nama, 80, 'Nama'); const regu = await cekRegu(sql, body.regu_id); const aktif = body.aktif === true;
      await sql`update anggota set nama = ${nama}, regu_id = ${regu.id}, aktif = ${aktif} where id = ${id}`;
      const d = [];
      if (lama.nama !== nama) d.push(`nama "${lama.nama}"→"${nama}"`);
      if (lama.nama_hari !== regu.nama_hari) d.push(`regu ${lama.nama_hari}→${regu.nama_hari}`);
      if (lama.aktif !== aktif) d.push(aktif ? 'diaktifkan' : 'dinonaktifkan');
      await catat(sql, admin, 'ubah', 'anggota', `Anggota "${nama}": ${d.join(', ') || 'tanpa perubahan'}`);
      return json(res, 200, { ok: true });
    }
    case 'DELETE anggota': {
      const id = idParam();
      const [a] = await sql`select nama from anggota where id = ${id}`;
      if (!a) throw new HttpError(404, 'Anggota tidak ditemukan.');
      const [{ n }] = await sql`select count(*)::int as n from piket_kehadiran where anggota_id = ${id}`;
      if (n > 0) throw new HttpError(409, 'Anggota ini sudah punya riwayat kehadiran. Nonaktifkan saja agar riwayat tetap utuh.');
      await sql`delete from anggota where id = ${id}`;
      await catat(sql, admin, 'hapus', 'anggota', `Hapus anggota "${a.nama}"`);
      return json(res, 200, { ok: true });
    }

    // -------------------------------- TUGAS --------------------------------
    case 'GET tugas':
      return json(res, 200, { tugas: await sql`select id, nama, poin, hari, aktif from tugas order by urutan, id` });
    case 'POST tugas': {
      const nama = str(body.nama, 80, 'Nama tugas'), poin = int(body.poin, 1, 1000, 'Poin'), hari = validHari(body.hari);
      const aktif = body.aktif !== false;
      const [t] = await sql`insert into tugas(nama, poin, hari, aktif, urutan)
        values (${nama}, ${poin}, ${hari}::smallint[], ${aktif}, (select coalesce(max(urutan),0)+1 from tugas)) returning id`;
      await catat(sql, admin, 'tambah', 'tugas', `Tambah tugas "${nama}" (${poin} poin, hari ${hari.map((h) => HARI[h]).join('/')})`);
      return json(res, 201, { id: t.id });
    }
    case 'PUT tugas': {
      const id = idParam();
      const [lama] = await sql`select nama, poin, hari, aktif from tugas where id = ${id}`;
      if (!lama) throw new HttpError(404, 'Tugas tidak ditemukan.');
      const nama = str(body.nama, 80, 'Nama tugas'), poin = int(body.poin, 1, 1000, 'Poin'), hari = validHari(body.hari), aktif = body.aktif === true;
      await sql`update tugas set nama = ${nama}, poin = ${poin}, hari = ${hari}::smallint[], aktif = ${aktif} where id = ${id}`;
      const d = [];
      if (lama.nama !== nama) d.push(`nama "${lama.nama}"→"${nama}"`);
      if (lama.poin !== poin) d.push(`poin ${lama.poin}→${poin}`);
      if (lama.hari.join() !== hari.join()) d.push(`hari ${lama.hari.map((h) => HARI[h]).join('/')}→${hari.map((h) => HARI[h]).join('/')}`);
      if (lama.aktif !== aktif) d.push(aktif ? 'diaktifkan' : 'dinonaktifkan');
      await catat(sql, admin, 'ubah', 'tugas', `Tugas "${nama}": ${d.join(', ') || 'tanpa perubahan'}`);
      return json(res, 200, { ok: true });
    }
    case 'DELETE tugas': {
      const id = idParam();
      const [t] = await sql`select nama from tugas where id = ${id}`;
      if (!t) throw new HttpError(404, 'Tugas tidak ditemukan.');
      const [{ n }] = await sql`select count(*)::int as n from piket_tugas where tugas_id = ${id}`;
      if (n > 0) throw new HttpError(409, 'Tugas ini sudah dipakai di riwayat piket. Nonaktifkan saja agar riwayat tetap utuh.');
      await sql`delete from tugas where id = ${id}`;
      await catat(sql, admin, 'hapus', 'tugas', `Hapus tugas "${t.nama}"`);
      return json(res, 200, { ok: true });
    }

    // ----------------------------- PENGATURAN -----------------------------
    case 'GET pengaturan':
      return json(res, 200, { penalti_bolos: await getPenalti(sql) });
    case 'PUT pengaturan': {
      const n = Number(body.penalti_bolos);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new HttpError(400, 'Penalti bolos harus angka 0–100.');
      const lama = await getPenalti(sql);
      await sql`insert into pengaturan(kunci, nilai) values ('penalti_bolos', ${String(n)}) on conflict (kunci) do update set nilai = excluded.nilai`;
      await catat(sql, admin, 'ubah', 'pengaturan', `Penalti bolos ${lama}→${n} poin/orang (hanya berlaku untuk input berikutnya)`);
      return json(res, 200, { ok: true });
    }

    // -------------------------------- LIBUR --------------------------------
    case 'GET libur':
      return json(res, 200, { libur: await sql`select to_char(tanggal,'YYYY-MM-DD') as tanggal, keterangan from libur order by tanggal desc limit 300` });
    case 'POST libur': {
      if (!validTanggal(body.tanggal)) throw new HttpError(400, 'Tanggal tidak valid.');
      const ket = str(body.keterangan, 100, 'Keterangan', false) || null;
      await sql`insert into libur(tanggal, keterangan) values (${body.tanggal}::date, ${ket}) on conflict (tanggal) do update set keterangan = excluded.keterangan`;
      await catat(sql, admin, 'tambah', 'libur', `Tandai libur ${body.tanggal}${ket ? ' (' + ket + ')' : ''}`);
      return json(res, 201, { ok: true });
    }
    case 'DELETE libur': {
      if (!validTanggal(r2p)) throw new HttpError(400, 'Tanggal tidak valid.');
      await sql`delete from libur where tanggal = ${r2p}::date`;
      await catat(sql, admin, 'hapus', 'libur', `Hapus tanda libur ${r2p}`);
      return json(res, 200, { ok: true });
    }

    // -------------------------------- PIKET --------------------------------
    case 'GET piket': {
      const k = await kandidat(sql, String(req.query.tanggal || todayJakarta()));
      return json(res, 200, {
        tanggal: k.tanggal, hari: k.regu.nama_hari, libur: k.libur, piket_id: k.piket ? k.piket.id : null,
        catatan: k.piket ? k.piket.catatan : '', penalti: await getPenalti(sql),
        tugas: k.tugas.map(({ tugas_id, nama, poin, status }) => ({ tugas_id, nama, poin, status })),
        anggota: k.anggota.map(({ anggota_id, nama, status }) => ({ anggota_id, nama, status })),
      });
    }
    case 'POST piket': {
      if (r2p === 'preview') { // pratinjau skor, tidak menyimpan
        const x = await susun(sql, String(body.tanggal || ''), body);
        return json(res, 200, { ...x.skor, bolos: x.bolos, izin: x.izin, penalti: x.penalti });
      }
      const tanggal = String(body.tanggal || '');
      const x = await susun(sql, tanggal, body);
      if (tanggal > todayJakarta()) throw new HttpError(400, 'Tidak bisa menginput piket untuk tanggal yang belum terjadi.');
      if (x.k.piket) throw new HttpError(409, 'Piket tanggal ini sudah ada. Muat ulang untuk mengeditnya.');
      const [row] = await sql`
        with p as (
          insert into piket(tanggal, regu_id, nilai_checklist, jumlah_bolos, jumlah_izin, skor, catatan, dibuat_oleh)
          values (${tanggal}::date, ${x.k.regu.id}, ${x.skor.nilai_checklist}, ${x.bolos}, ${x.izin}, ${x.skor.skor}, ${x.catatan}, ${admin})
          returning id),
        t as (
          insert into piket_tugas(piket_id, tugas_id, tugas_nama, poin, status)
          select p.id, y.tugas_id, y.nama, y.poin, y.status from p, jsonb_to_recordset(${jt(x.tugas)}::jsonb) as y(tugas_id int, nama text, poin int, status text)),
        k as (
          insert into piket_kehadiran(piket_id, anggota_id, anggota_nama, status)
          select p.id, y.anggota_id, y.nama, y.status from p, jsonb_to_recordset(${jk(x.kehadiran)}::jsonb) as y(anggota_id int, nama text, status text))
        select id from p`;
      const tidak = x.kehadiran.filter((a) => a.status !== 'hadir').map((a) => `${a.nama} ${a.status}`);
      await catat(sql, admin, 'tambah', 'piket', `Input piket ${tanggal} (${x.k.regu.nama_hari}): skor ${x.skor.skor}; bolos ${x.bolos}, izin ${x.izin}${tidak.length ? ' [' + tidak.join(', ') + ']' : ''}`);
      return json(res, 201, { id: row.id, ...x.skor });
    }
    case 'PUT piket': {
      const id = idParam();
      const [p] = await sql`select to_char(tanggal,'YYYY-MM-DD') as tanggal, skor from piket where id = ${id}`;
      if (!p) throw new HttpError(404, 'Data piket tidak ditemukan.');
      const x = await susun(sql, p.tanggal, body);
      await sql.transaction((tx) => [
        tx`update piket set nilai_checklist = ${x.skor.nilai_checklist}, jumlah_bolos = ${x.bolos}, jumlah_izin = ${x.izin}, skor = ${x.skor.skor}, catatan = ${x.catatan}, diubah = now() where id = ${id}`,
        tx`delete from piket_tugas where piket_id = ${id}`,
        tx`delete from piket_kehadiran where piket_id = ${id}`,
        tx`insert into piket_tugas(piket_id, tugas_id, tugas_nama, poin, status)
           select ${id}::int, y.tugas_id, y.nama, y.poin, y.status from jsonb_to_recordset(${jt(x.tugas)}::jsonb) as y(tugas_id int, nama text, poin int, status text)`,
        tx`insert into piket_kehadiran(piket_id, anggota_id, anggota_nama, status)
           select ${id}::int, y.anggota_id, y.nama, y.status from jsonb_to_recordset(${jk(x.kehadiran)}::jsonb) as y(anggota_id int, nama text, status text)`,
      ]);
      const d = [];
      for (const a of x.kehadiran) if (a.lama !== a.status) d.push(`${a.nama}: ${a.lama || 'baru'}→${a.status}`);
      for (const t of x.tugas) if (t.lama !== t.status) d.push(`tugas ${t.nama}: ${t.lama}→${t.status}`);
      if (p.skor !== x.skor.skor) d.push(`skor ${p.skor}→${x.skor.skor}`);
      await catat(sql, admin, 'ubah', 'piket', `Edit piket ${p.tanggal} (${x.k.regu.nama_hari}): ${d.join('; ') || 'hanya catatan/tanpa perubahan nilai'}`);
      return json(res, 200, { ok: true, ...x.skor });
    }
    case 'DELETE piket': {
      const id = idParam();
      const [p] = await sql`select to_char(tanggal,'YYYY-MM-DD') as tanggal, skor from piket where id = ${id}`;
      if (!p) throw new HttpError(404, 'Data piket tidak ditemukan.');
      await sql`delete from piket where id = ${id}`;
      await catat(sql, admin, 'hapus', 'piket', `Hapus piket ${p.tanggal} (skor ${p.skor})`);
      return json(res, 200, { ok: true });
    }

    // --------------------------------- LOG ---------------------------------
    case 'GET log': {
      const lim = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
      return json(res, 200, { log: await sql`select id, to_char(waktu at time zone 'Asia/Jakarta','YYYY-MM-DD HH24:MI:SS') as waktu, admin_email, aksi, entitas, detail from log_perubahan order by id desc limit ${lim}` });
    }

    // ------------------------------- EKSPOR CSV -------------------------------
    case 'GET ekspor': {
      const bulan = parseBulan(req.query.bulan, bulanIni());
      if (!bulan) throw new HttpError(400, 'Format bulan harus YYYY-MM.');
      const { awal, akhir } = rentangBulan(bulan);
      const [regu, rows, detail] = await Promise.all([
        ambilRegu(sql), ambilPiketBulan(sql, bulan),
        sql`select to_char(p.tanggal,'YYYY-MM-DD') as tanggal, r.nama_hari, p.nilai_checklist, p.jumlah_bolos, p.jumlah_izin, p.skor, p.catatan,
              exists (select 1 from libur l where l.tanggal = p.tanggal) as libur,
              (select string_agg(tugas_nama, '; ' order by id) from piket_tugas where piket_id = p.id and status = 'tidak') as tugas_tidak,
              (select string_agg(anggota_nama || ' (' || status || ')', '; ' order by anggota_nama) from piket_kehadiran where piket_id = p.id and status <> 'hadir') as tidak_hadir
            from piket p join regu r on r.id = p.regu_id
            where p.tanggal >= ${awal}::date and p.tanggal < ${akhir}::date order by p.tanggal`,
      ]);
      const L = [];
      L.push(['REKAP PIKET', bulan].map(csvCell).join(','));
      L.push(['Peringkat', 'Hari', 'Skor rata-rata', 'Piket dinilai', 'Total bolos'].map(csvCell).join(','));
      for (const p of hitungPeringkat(rows, regu)) L.push([p.rank ?? '-', p.hari, p.skor ?? 'Belum ada data', p.n, p.bolos].map(csvCell).join(','));
      L.push('');
      L.push(['Tanggal', 'Hari', 'Nilai checklist', 'Bolos', 'Izin', 'Skor', 'Libur', 'Tugas tidak selesai', 'Bolos/Izin (nama)', 'Catatan'].map(csvCell).join(','));
      for (const d of detail) L.push([d.tanggal, d.nama_hari, d.nilai_checklist, d.jumlah_bolos, d.jumlah_izin, d.skor, d.libur ? 'ya' : '', d.tugas_tidak, d.tidak_hadir, d.catatan].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="rekap-piket-${bulan}.csv"`);
      await catat(sql, admin, 'ekspor', 'rekap', `Ekspor CSV bulan ${bulan}`);
      return res.status(200).send('\ufeff' + L.join('\r\n'));
    }
  }
  throw new HttpError(404, 'Endpoint tidak ditemukan.');
});
