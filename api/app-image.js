// GET /assets/applications/<seo-file-name>.jpg (rewritten to /api/app-image?n=...)
// Serves the two application images of each IndiaMART-published application under its SEO file name.
// Only names listed in _app-images.json are served, so this is not an open proxy.
const MAP = require('./_app-images.json');
// IndiaMART images uploaded with the picture repeated below itself: keep only the top part (the full picture).
const CROP = { 'task-card-and-records-point-at-the-bay-aerospace-1': 0.655, 'tool-and-kit-staging-at-the-aircraft-aerospace-1': 0.655, 'aog-part-receipt-and-quarantine-aerospace-2': 0.655 };

module.exports = async (req, res) => {
  const name = String((req.query && req.query.n) || '').replace(/[^a-z0-9.\-]/gi, '');
  const src = MAP[name];
  if (!src) { res.status(404).send('Not found'); return; }
  try {
    const r = await fetch(src, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FurnisysSite/1.0)', 'Referer': 'https://www.indiamart.com/' } });
    if (!r.ok) { res.status(502).send('Upstream ' + r.status); return; }
    let buf = Buffer.from(await r.arrayBuffer());
    const key = name.replace(/(-sm)?\.jpg$/, '');
    if (CROP[key]) {
      const sharp = require('sharp');
      const img = sharp(buf); const m = await img.metadata();
      buf = await img.extract({ left: 0, top: 0, width: m.width, height: Math.floor(m.height * CROP[key]) }).jpeg({ quality: 88 }).toBuffer();
      res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable'); res.setHeader('X-Robots-Tag', 'all'); res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(200).send(buf); return;
    }
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('X-Robots-Tag', 'all'); res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(200).send(buf);
  } catch (e) {
    res.status(502).send('Fetch failed');
  }
};
