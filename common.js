// Dipakai halaman publik & admin: tema gelap/terang, escape HTML, helper fetch.
(() => {
  // --- Tema: simpanan user > preferensi sistem. Dipasang sebelum render agar tidak berkedip.
  const root = document.documentElement;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const simpan = () => { try { const t = localStorage.getItem('tema'); return t === 'dark' || t === 'light' ? t : null; } catch { return null; } };
  const pasang = (t) => { root.dataset.theme = t; const b = document.getElementById('tema'); if (b) { b.setAttribute('aria-pressed', t === 'dark'); b.querySelector('span').textContent = t === 'dark' ? '☀️' : '🌙'; b.setAttribute('aria-label', t === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap'); } };
  pasang(simpan() || (mq.matches ? 'dark' : 'light'));
  mq.addEventListener && mq.addEventListener('change', (e) => { if (!simpan()) pasang(e.matches ? 'dark' : 'light'); });
  document.addEventListener('DOMContentLoaded', () => {
    pasang(root.dataset.theme);
    const b = document.getElementById('tema');
    if (b) b.addEventListener('click', () => {
      const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('tema', t); } catch {}
      pasang(t);
    });
  });

  // --- Helper
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const bulanLabel = (b) => { const [y, m] = String(b).split('-'); return `${BULAN[+m - 1] || ''} ${y}`; };
  const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 }));
  async function api(url, o = {}) {
    const init = { method: o.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (o.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(o.body); }
    if (o.csrf) init.headers['X-CSRF-Token'] = o.csrf;
    let r;
    try { r = await fetch(url, init); } catch { throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet.'); }
    let d = null;
    try { d = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((d && d.error) || `Terjadi kesalahan (${r.status}).`); e.status = r.status; throw e; }
    return d;
  }
  window.PK = { esc, api, bulanLabel, fmt, BULAN };
})();
