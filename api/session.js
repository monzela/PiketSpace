// GET /api/session -> status login + token CSRF. DELETE -> logout.
const { json, wrap, sesi, hapusSesi, samaOrigin } = require('./_lib');

module.exports = wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const s = sesi(req);
  if (req.method === 'GET') return json(res, 200, s ? { login: true, email: s.sub, csrf: s.csrf } : { login: false });
  if (req.method === 'DELETE') {
    if (s && (req.headers['x-csrf-token'] !== s.csrf || !samaOrigin(req))) return json(res, 403, { error: 'Token keamanan tidak valid.' });
    hapusSesi(res);
    return json(res, 200, { ok: true });
  }
  json(res, 405, { error: 'Metode tidak diizinkan.' });
});
