// GET /assets/applications/<seo-file-name>.jpg (rewritten to /api/app-image?n=...)
// Serves the two application images of each IndiaMART-published application under its SEO file name.
// Only names listed in _app-images.json are served, so this is not an open proxy.
const MAP = require('./_app-images.json');

module.exports = async (req, res) => {
  const name = String((req.query && req.query.n) || '').replace(/[^a-z0-9.\-]/gi, '');
  const src = MAP[name];
  if (!src) { res.status(404).send('Not found'); return; }
  try {
    const r = await fetch(src, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FurnisysSite/1.0)', 'Referer': 'https://www.indiamart.com/' } });
    if (!r.ok) { res.status(502).send('Upstream ' + r.status); return; }
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('X-Robots-Tag', 'all');
    res.status(200).send(buf);
  } catch (e) {
    res.status(502).send('Fetch failed');
  }
};
