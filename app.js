// Halaman publik: leaderboard, kekurangan regu, rekap bulanan. Semua teks di-escape.
(() => {
  const { esc, api, bulanLabel, fmt } = window.PK;
  const $ = (s) => document.querySelector(s);
  const err = (m) => { const e = $('#err'); e.textContent = m || ''; e.hidden = !m; };

  function tren(t) {
    if (!t) return '';
    if (t.arah === 'naik') return `<span class="tren naik">▲${esc(t.selisih)}<span class="sr-only"> naik ${esc(t.selisih)} peringkat</span></span>`;
    if (t.arah === 'turun') return `<span class="tren turun">▼${esc(t.selisih)}<span class="sr-only"> turun ${esc(t.selisih)} peringkat</span></span>`;
    if (t.arah === 'baru') return `<span class="tren baru">baru</span>`;
    return `<span class="tren tetap">–<span class="sr-only"> peringkat tetap</span></span>`;
  }
  function baris(p, denganTren) {
    const kosong = p.rank == null;
    return `<li class="row${p.rank === 1 ? ' juara' : ''}${kosong ? ' kosong' : ''}">
      <div class="rk">${p.rank === 1 ? '<span class="crown" aria-hidden="true">👑</span>' : ''}<span><span class="sr-only">Peringkat </span>${kosong ? '–' : esc(p.rank)}</span></div>
      <div class="info"><div class="hari">${esc(p.hari)}</div>
        <div class="meta">${kosong ? 'Belum ada data' : `${esc(p.jumlah_dinilai)} piket dinilai · ${esc(p.total_bolos)} bolos`}</div></div>
      <div class="skor">${kosong ? '' : esc(fmt(p.skor))}</div>
      <div class="trenbox">${denganTren ? tren(p.perubahan) : ''}</div></li>`;
  }
  function kurang(list) {
    return list.map((r) => {
      let isi;
      if (!r.jumlah_dinilai) isi = '<p class="muted">Belum ada data.</p>';
      else if (!r.tugas.length) isi = '<p class="muted">Tidak ada tugas yang terlewat. 🎉</p>';
      else isi = `<ul class="plain">${r.tugas.map((t) => `<li><span>${esc(t.nama)}</span><strong>${esc(t.jumlah)}×</strong></li>`).join('')}</ul>`;
      return `<article class="card kur"><h3 class="h3">${esc(r.hari)}</h3>
        <p class="muted small">Total bolos: <strong>${esc(r.total_bolos)}</strong> · ${esc(r.jumlah_dinilai)} piket dinilai</p>
        <p class="small label">Tugas paling sering tidak selesai</p>${isi}</article>`;
    }).join('');
  }

  // ---------- Leaderboard ----------
  async function muatLb() {
    const ol = $('#lb');
    try {
      const [lb, kr] = await Promise.all([api('/api/leaderboard'), api('/api/kekurangan')]);
      ol.innerHTML = lb.peringkat.map((p) => baris(p, true)).join('');
      ol.setAttribute('aria-busy', 'false');
      $('#lb-judul').textContent = `Leaderboard ${bulanLabel(lb.bulan)}`;
      $('#lb-sub').textContent = `Diperbarui ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} WIB`;
      $('#kurang').innerHTML = kurang(kr.regu);
      err('');
    } catch (e) { err(e.message); ol.setAttribute('aria-busy', 'false'); }
  }

  // ---------- Rekap ----------
  async function muatRekap(b) {
    try {
      const d = await api('/api/rekap' + (b ? `?bulan=${encodeURIComponent(b)}` : ''));
      const sel = $('#bulan');
      $('#rekap-kosong').hidden = !!d.bulan;
      sel.hidden = !d.bulan;
      sel.innerHTML = d.bulan_tersedia.map((x) => `<option value="${esc(x)}"${x === d.bulan ? ' selected' : ''}>${esc(bulanLabel(x))}</option>`).join('');
      $('#rekap').innerHTML = d.peringkat.map((p) => baris(p, false)).join('');
      $('#rekap-kurang').innerHTML = kurang(d.kekurangan);
      err('');
    } catch (e) { err(e.message); }
  }

  // ---------- Tab ----------
  let rekapDimuat = false;
  function tab(nama) {
    for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t.dataset.tab === nama);
    $('#v-lb').hidden = nama !== 'lb';
    $('#v-rekap').hidden = nama !== 'rekap';
    if (nama === 'rekap' && !rekapDimuat) { rekapDimuat = true; muatRekap(); }
    if (location.hash !== '#' + nama) history.replaceState(null, '', nama === 'lb' ? location.pathname : '#rekap');
  }
  document.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => tab(t.dataset.tab)));
  $('#bulan').addEventListener('change', (e) => muatRekap(e.target.value));

  // ---------- Layar penuh (TV/proyektor) ----------
  const panel = $('#lb-panel'), btn = $('#btn-tv');
  const sync = () => { const on = document.fullscreenElement === panel || panel.dataset.fb === '1'; panel.classList.toggle('tv', on); btn.textContent = on ? '✕ Keluar layar penuh' : '⛶ Layar penuh'; };
  btn.addEventListener('click', () => {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (panel.dataset.fb === '1') { panel.dataset.fb = ''; sync(); return; }
    if (panel.requestFullscreen) panel.requestFullscreen().catch(() => { panel.dataset.fb = '1'; sync(); });
    else { panel.dataset.fb = '1'; sync(); }
  });
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.dataset.fb === '1') { panel.dataset.fb = ''; sync(); } });

  tab(location.hash === '#rekap' ? 'rekap' : 'lb');
  muatLb();
  setInterval(() => { if (!document.hidden && !$('#v-lb').hidden) muatLb(); }, 60000);
})();
