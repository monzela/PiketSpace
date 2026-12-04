// Halaman admin: login, input piket, anggota, tugas, pengaturan, libur, log, ekspor.
// Semua teks dari server di-escape dengan esc(); skor SELALU dihitung server (pratinjau memanggil API).
(() => {
  const { esc, api, bulanLabel, fmt, BULAN } = window.PK;
  const $ = (s, r = document) => r.querySelector(s);
  const HARI_PENDEK = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'];
  const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  let csrf = null, email = null, tabAktif = 'piket';
  const P = () => $('#panel');

  // ---------- Util ----------
  let tt;
  function toast(msg, bad) {
    const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false;
    clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 4500);
  }
    async function call(path, method = 'GET', body) {
    // ubah "piket/12" -> "piket?id=12" dan "piket/preview" -> "piket?aksi=preview" (satu segmen)
    const i = path.indexOf('/');
    if (i > 0) { const h = path.slice(0, i), s = path.slice(i + 1); path = h + (s === 'preview' ? '?aksi=preview' : '?id=' + encodeURIComponent(s)); }
    try { return await api('/api/admin/' + path, { method, body, csrf }); }
    catch (e) { if (e.status === 401) tampilLogin('Sesi berakhir, silakan login lagi.'); throw e; }
  }
  const gagal = (e) => toast(e.message, true);
  const opt = (list, sel, v = (x) => x.id, l = (x) => x.nama_hari) => list.map((x) => `<option value="${esc(v(x))}"${String(v(x)) === String(sel) ? ' selected' : ''}>${esc(l(x))}</option>`).join('');
  const hariBoxes = (sel) => HARI_PENDEK.map((h, i) => `<label class="chk"><input type="checkbox" data-h="${i + 1}"${sel.includes(i + 1) ? ' checked' : ''}> ${h}</label>`).join('');
  const bacaHari = (el) => [...el.querySelectorAll('[data-h]')].filter((c) => c.checked).map((c) => +c.dataset.h);
  async function jalankan(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { gagal(e); } finally { btn.disabled = false; } }

  // ---------- Login / sesi ----------
  function tampilLogin(pesan) {
    csrf = null; email = null;
    $('#memuat').hidden = true; $('#app').hidden = true; $('#keluar').hidden = true; $('#login').hidden = false;
    const e = $('#login-err'); e.textContent = pesan || ''; e.hidden = !pesan;
  }
  function tampilApp() {
    $('#memuat').hidden = true; $('#login').hidden = true; $('#app').hidden = false; $('#keluar').hidden = false;
    renderTabs(); buka(tabAktif);
  }
  $('#form-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = $('#btn-login'); b.disabled = true; b.textContent = 'Memproses…';
    try {
      const d = await api('/api/login', { method: 'POST', body: { email: $('#email').value, password: $('#password').value } });
      csrf = d.csrf; email = d.email; $('#password').value = ''; tampilApp();
    } catch (e) { const el = $('#login-err'); el.textContent = e.message; el.hidden = false; }
    finally { b.disabled = false; b.textContent = 'Masuk'; }
  });
  $('#keluar').addEventListener('click', async () => {
    try { await api('/api/session', { method: 'DELETE', csrf }); } catch {}
    tampilLogin('');
  });

  // ---------- Tab ----------
  const TABS = [
    ['piket', 'Input Piket', panelPiket], ['anggota', 'Anggota', panelAnggota], ['tugas', 'Tugas', panelTugas],
    ['pengaturan', 'Pengaturan', panelPengaturan], ['libur', 'Hari Libur', panelLibur], ['log', 'Log', panelLog], ['ekspor', 'Ekspor CSV', panelEkspor],
  ];
  function renderTabs() {
    $('#tabs').innerHTML = TABS.map(([id, l]) => `<button class="tab" role="tab" data-tab="${id}" aria-selected="${id === tabAktif}">${l}</button>`).join('');
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) buka(b.dataset.tab); });
  async function buka(id) {
    tabAktif = id; renderTabs();
    P().innerHTML = '<p class="muted">Memuat…</p>';
    try { await TABS.find((t) => t[0] === id)[2](); } catch (e) { if (e.status !== 401) P().innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  // =====================================================================
  // INPUT PIKET
  // =====================================================================
  let pv;
  async function panelPiket() {
    const t = hariIni();
    P().innerHTML = `<div class="card"><label class="inline" for="tgl">Tanggal piket
      <input type="date" id="tgl" value="${t}" max="${t}"></label> <span id="regu-info" class="muted"></span></div>
      <div id="form-piket" class="stack" aria-live="polite"></div>`;
    $('#tgl').addEventListener('change', muatPiket);
    await muatPiket();
  }
  async function muatPiket() {
    const tgl = $('#tgl').value, box = $('#form-piket');
    if (!tgl) { box.innerHTML = '<p class="muted">Pilih tanggal terlebih dahulu.</p>'; return; }
    box.innerHTML = '<p class="muted">Memuat…</p>';
    try {
      const d = await call('piket?tanggal=' + encodeURIComponent(tgl));
      $('#regu-info').textContent = `Regu: ${d.hari}`;
      box.innerHTML = formPiket(d);
      bindPiket(d); hitungPreview();
    } catch (e) { $('#regu-info').textContent = ''; if (e.status !== 401) box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  function formPiket(d) {
    const tugas = d.tugas.length ? d.tugas.map((t) => `<div class="item"><label class="nm" for="t${t.tugas_id}">${esc(t.nama)} <span class="muted small">(${esc(t.poin)} poin)</span></label>
        <select id="t${t.tugas_id}" data-tugas="${t.tugas_id}"><option value="selesai"${t.status === 'selesai' ? ' selected' : ''}>✔ Selesai</option><option value="tidak"${t.status === 'tidak' ? ' selected' : ''}>✘ Belum / tidak selesai</option><option value="na"${t.status === 'na' ? ' selected' : ''}>— Tidak berlaku hari ini</option></select></div>`).join('')
      : '<p class="muted">Tidak ada tugas berlaku pada hari ini. Atur di menu Tugas.</p>';
    const ang = d.anggota.length ? d.anggota.map((a) => `<div class="item"><label class="nm" for="a${a.anggota_id}">${esc(a.nama)}</label>
        <select id="a${a.anggota_id}" data-anggota="${a.anggota_id}"><option value="hadir"${a.status === 'hadir' ? ' selected' : ''}>Hadir</option><option value="izin"${a.status === 'izin' ? ' selected' : ''}>Izin</option><option value="bolos"${a.status === 'bolos' ? ' selected' : ''}>Bolos</option></select></div>`).join('')
      : '<p class="muted">Belum ada anggota di regu ini. Tambahkan di menu Anggota.</p>';
    return `${d.libur ? '<div class="peringatan">Tanggal ini ditandai <strong>libur</strong>: skornya tidak dihitung dalam rata-rata.</div>' : ''}
      ${d.piket_id ? `<div class="peringatan">Piket tanggal ini <strong>sudah dinilai</strong>. Anda sedang mengedit.</div>` : ''}
      <div class="card"><h2 class="h2">Checklist tugas — ${esc(d.hari)}</h2>${tugas}</div>
      <div class="card"><h2 class="h2">Kehadiran anggota</h2><p class="muted small">Izin tidak mengurangi skor. Bolos mengurangi ${esc(d.penalti)} poin per orang.</p>${ang}</div>
      <div class="card"><label class="blok" for="catatan">Catatan (opsional)</label><textarea id="catatan" maxlength="500">${esc(d.catatan || '')}</textarea></div>
      <div class="preview" id="preview" aria-live="polite">Menghitung skor…</div>
      <div class="form-baris"><button class="btn btn-primary" id="simpan-piket" type="button">${d.piket_id ? 'Simpan perubahan' : 'Simpan piket'}</button>
      ${d.piket_id ? '<button class="btn btn-danger" id="hapus-piket" type="button">Hapus piket ini</button>' : ''}</div>`;
  }
  const ambilPiket = () => ({
    tanggal: $('#tgl').value,
    tugas: [...document.querySelectorAll('[data-tugas]')].map((s) => ({ tugas_id: +s.dataset.tugas, status: s.value })),
    kehadiran: [...document.querySelectorAll('[data-anggota]')].map((s) => ({ anggota_id: +s.dataset.anggota, status: s.value })),
    catatan: $('#catatan').value,
  });
  function hitungPreview() {
    clearTimeout(pv);
    pv = setTimeout(async () => {
      const el = $('#preview'); if (!el) return;
      try {
        const r = await call('piket/preview', 'POST', ambilPiket());
        el.innerHTML = `<div>Nilai checklist: <strong>${esc(fmt(r.nilai_checklist))}</strong> <span class="muted small">(${esc(r.poin_selesai)} dari ${esc(r.total_poin)} poin berlaku)</span></div>
          <div>Bolos: ${esc(r.bolos)} × ${esc(r.penalti)} = −${esc(fmt(r.bolos * r.penalti))} · Izin: ${esc(r.izin)} (tidak mengurangi)</div>
          <div>Skor piket: <span class="besar">${esc(fmt(r.skor))}</span></div>`;
      } catch (e) { if (e.status !== 401) el.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    }, 250);
  }
  function bindPiket(d) {
    $('#form-piket').addEventListener('change', hitungPreview);
    $('#catatan').addEventListener('input', hitungPreview);
    $('#simpan-piket').addEventListener('click', (e) => jalankan(e.target, async () => {
      const r = d.piket_id ? await call('piket/' + d.piket_id, 'PUT', ambilPiket()) : await call('piket', 'POST', ambilPiket());
      toast(`Tersimpan. Skor piket: ${fmt(r.skor)}`); await muatPiket();
    }));
    const h = $('#hapus-piket');
    if (h) h.addEventListener('click', (e) => jalankan(e.target, async () => {
      if (!confirm('Hapus data piket tanggal ini? Tindakan ini tidak bisa dibatalkan.')) return;
      await call('piket/' + d.piket_id, 'DELETE'); toast('Piket dihapus.'); await muatPiket();
    }));
  }

  // =====================================================================
  // ANGGOTA
  // =====================================================================
  async function panelAnggota() {
    const { anggota, regu } = await call('anggota');
    const baris = (a) => `<tr data-id="${a.id}"><td><input data-f="nama" value="${esc(a.nama)}" maxlength="80" aria-label="Nama anggota"></td>
      <td><select data-f="regu_id" aria-label="Regu">${opt(regu, a.regu_id)}</select></td>
      <td><label class="chk"><input type="checkbox" data-f="aktif"${a.aktif ? ' checked' : ''}> Aktif</label></td>
      <td class="aksi"><button class="btn" data-aksi="simpan-anggota">Simpan</button> <button class="btn btn-danger" data-aksi="hapus-anggota">Hapus</button></td></tr>`;
    P().innerHTML = `<div class="card"><h2 class="h2">Tambah anggota</h2><div class="form-baris">
      <label class="kol">Nama<input id="n-nama" maxlength="80"></label>
      <label class="kol">Regu (hari)<select id="n-regu">${opt(regu, '')}</select></label>
      <button class="btn btn-primary" data-aksi="tambah-anggota">Tambah</button></div></div>
      <div class="card tabel-wrap"><h2 class="h2">Daftar anggota</h2><p class="muted small">Pindah regu: ubah pilihan regu lalu Simpan. Anggota yang sudah punya riwayat tidak bisa dihapus, nonaktifkan saja.</p>
      ${anggota.length ? `<table><thead><tr><th>Nama</th><th>Regu</th><th>Status</th><th></th></tr></thead><tbody>${anggota.map(baris).join('')}</tbody></table>` : '<p class="muted">Belum ada anggota.</p>'}</div>`;
  }

  // =====================================================================
  // TUGAS
  // =====================================================================
  async function panelTugas() {
    const { tugas } = await call('tugas');
    const baris = (t) => `<tr data-id="${t.id}"><td><input data-f="nama" value="${esc(t.nama)}" maxlength="80" aria-label="Nama tugas"></td>
      <td><input data-f="poin" type="number" min="1" max="1000" value="${esc(t.poin)}" aria-label="Poin" class="kecil"></td>
      <td>${hariBoxes(t.hari)}</td><td><label class="chk"><input type="checkbox" data-f="aktif"${t.aktif ? ' checked' : ''}> Aktif</label></td>
      <td class="aksi"><button class="btn" data-aksi="simpan-tugas">Simpan</button> <button class="btn btn-danger" data-aksi="hapus-tugas">Hapus</button></td></tr>`;
    P().innerHTML = `<div class="card"><h2 class="h2">Tambah tugas</h2><div class="form-baris" id="tugas-baru">
      <label class="kol">Nama tugas<input id="tn-nama" maxlength="80"></label>
      <label class="kol">Poin<input id="tn-poin" type="number" min="1" max="1000" value="10"></label>
      <div class="kol">Hari berlaku<div>${hariBoxes([1, 2, 3, 4, 5])}</div></div>
      <button class="btn btn-primary" data-aksi="tambah-tugas">Tambah</button></div></div>
      <div class="card tabel-wrap"><h2 class="h2">Daftar tugas</h2><p class="muted small">Perubahan poin/hari hanya berlaku untuk input piket berikutnya; riwayat tetap.</p>
      <table><thead><tr><th>Nama</th><th>Poin</th><th>Hari berlaku</th><th>Status</th><th></th></tr></thead><tbody>${tugas.map(baris).join('')}</tbody></table></div>`;
  }

  // =====================================================================
  // PENGATURAN, LIBUR, LOG, EKSPOR
  // =====================================================================
  async function panelPengaturan() {
    const d = await call('pengaturan');
    P().innerHTML = `<div class="card"><h2 class="h2">Pengaturan</h2>
      <label class="blok" for="penalti">Penalti bolos (poin per orang)</label>
      <input id="penalti" type="number" min="0" max="100" step="0.5" value="${esc(d.penalti_bolos)}">
      <p class="muted small">Skor piket = nilai checklist − (jumlah bolos × penalti), minimal 0. Perubahan hanya berlaku untuk input berikutnya.</p>
      <button class="btn btn-primary" data-aksi="simpan-pengaturan">Simpan</button></div>`;
  }
  async function panelLibur() {
    const { libur } = await call('libur');
    P().innerHTML = `<div class="card"><h2 class="h2">Tandai tanggal libur</h2><p class="muted small">Piket pada tanggal libur tidak dihitung dalam rata-rata.</p>
      <div class="form-baris"><label class="kol">Tanggal<input type="date" id="l-tgl"></label>
      <label class="kol">Keterangan<input id="l-ket" maxlength="100"></label>
      <button class="btn btn-primary" data-aksi="tambah-libur">Tambah</button></div></div>
      <div class="card"><h2 class="h2">Daftar libur</h2>${libur.length ? libur.map((l) => `<div class="item" data-tgl="${esc(l.tanggal)}"><span class="nm">${esc(l.tanggal)} <span class="muted">${esc(l.keterangan || '')}</span></span><button class="btn btn-danger" data-aksi="hapus-libur">Hapus</button></div>`).join('') : '<p class="muted">Belum ada tanggal libur.</p>'}</div>`;
  }
  async function panelLog() {
    const { log } = await call('log?limit=200');
    P().innerHTML = `<div class="card tabel-wrap"><h2 class="h2">Log perubahan (200 terakhir)</h2>${log.length ? `<table><thead><tr><th>Waktu (WIB)</th><th>Admin</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>${log.map((l) => `<tr><td>${esc(l.waktu)}</td><td>${esc(l.admin_email)}</td><td>${esc(l.aksi)} ${esc(l.entitas)}</td><td>${esc(l.detail)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Belum ada log.</p>'}</div>`;
  }
  async function panelEkspor() {
    const n = new Date(hariIni() + 'T00:00:00Z'); const ops = [];
    for (let i = 0; i < 24; i++) { const d = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - i, 1)); const v = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; ops.push(`<option value="${v}">${esc(bulanLabel(v))}</option>`); }
    P().innerHTML = `<div class="card"><h2 class="h2">Ekspor rekap bulanan (CSV)</h2><div class="form-baris">
      <label class="kol">Bulan<select id="e-bulan">${ops.join('')}</select></label>
      <a class="btn btn-primary" id="e-link" href="#">Unduh CSV</a></div>
      <p class="muted small">Berisi peringkat, detail per piket, tugas yang terlewat, serta nama yang bolos/izin (khusus admin).</p></div>`;
    const set = () => { $('#e-link').href = '/api/admin/ekspor?bulan=' + $('#e-bulan').value; };
    $('#e-bulan').addEventListener('change', set); set();
  }

  // =====================================================================
  // AKSI (delegasi klik)
  // =====================================================================
  const AKSI = {
    'tambah-anggota': async () => { await call('anggota', 'POST', { nama: $('#n-nama').value, regu_id: $('#n-regu').value }); toast('Anggota ditambahkan.'); await panelAnggota(); },
    'simpan-anggota': async (b) => { const tr = b.closest('tr'); await call('anggota/' + tr.dataset.id, 'PUT', { nama: $('[data-f=nama]', tr).value, regu_id: $('[data-f=regu_id]', tr).value, aktif: $('[data-f=aktif]', tr).checked }); toast('Anggota disimpan.'); await panelAnggota(); },
    'hapus-anggota': async (b) => { if (!confirm('Hapus anggota ini?')) return; await call('anggota/' + b.closest('tr').dataset.id, 'DELETE'); toast('Anggota dihapus.'); await panelAnggota(); },
    'tambah-tugas': async () => { await call('tugas', 'POST', { nama: $('#tn-nama').value, poin: $('#tn-poin').value, hari: bacaHari($('#tugas-baru')), aktif: true }); toast('Tugas ditambahkan.'); await panelTugas(); },
    'simpan-tugas': async (b) => { const tr = b.closest('tr'); await call('tugas/' + tr.dataset.id, 'PUT', { nama: $('[data-f=nama]', tr).value, poin: $('[data-f=poin]', tr).value, hari: bacaHari(tr), aktif: $('[data-f=aktif]', tr).checked }); toast('Tugas disimpan.'); await panelTugas(); },
    'hapus-tugas': async (b) => { if (!confirm('Hapus tugas ini?')) return; await call('tugas/' + b.closest('tr').dataset.id, 'DELETE'); toast('Tugas dihapus.'); await panelTugas(); },
    'simpan-pengaturan': async () => { await call('pengaturan', 'PUT', { penalti_bolos: $('#penalti').value }); toast('Pengaturan disimpan.'); },
    'tambah-libur': async () => { await call('libur', 'POST', { tanggal: $('#l-tgl').value, keterangan: $('#l-ket').value }); toast('Tanggal libur ditambahkan.'); await panelLibur(); },
    'hapus-libur': async (b) => { await call('libur/' + b.closest('[data-tgl]').dataset.tgl, 'DELETE'); toast('Libur dihapus.'); await panelLibur(); },
  };
  $('#panel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aksi]');
    if (b && AKSI[b.dataset.aksi]) jalankan(b, () => AKSI[b.dataset.aksi](b));
  });

  // ---------- Mulai ----------
  (async () => {
    try {
      const s = await api('/api/session');
      if (s.login) { csrf = s.csrf; email = s.email; tampilApp(); } else tampilLogin('');
    } catch (e) { $('#memuat').textContent = e.message; }
  })();
})();
