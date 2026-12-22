// Weekly Google Search Console report for Furnisys.
// Uses a Google Cloud service account (key in the GSC_SERVICE_ACCOUNT_JSON secret) that has been
// added as a user on the Search Console property. No npm packages needed.
// Writes search-console/<date>.json and search-console/latest.md (not published on the website).
import fs from 'node:fs';
import crypto from 'node:crypto';

const env = process.env;
const OUT = 'search-console';
const today = new Date().toISOString().slice(0, 10);
fs.mkdirSync(OUT, { recursive: true });

function writeReport(md, json) {
  fs.writeFileSync(`${OUT}/latest.md`, md);
  if (json) fs.writeFileSync(`${OUT}/${today}.json`, JSON.stringify(json, null, 2));
}

if (!env.GSC_SERVICE_ACCOUNT_JSON) {
  writeReport(`# Search Console report — ${today}\n\n**Skipped: no service account key saved.** Add the GSC_SERVICE_ACCOUNT_JSON repository secret (see the setup steps at the top of .github/workflows/search-console.yml).\n`);
  process.exit(0);
}

const sa = JSON.parse(env.GSC_SERVICE_ACCOUNT_JSON);
const b64 = (s) => Buffer.from(s).toString('base64url');

async function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Token error: ${JSON.stringify(j)}`);
  return j.access_token;
}

let TOKEN;
async function api(method, url, body) {
  const r = await fetch(url, {
    method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const day = (offset) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); };
// Search Console data lags ~2–3 days: compare the last 7 complete days with the 7 before.
const cur = { startDate: day(9), endDate: day(3) };
const prev = { startDate: day(16), endDate: day(10) };

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const pos = (x) => x.toFixed(1);
const short = (u) => u.replace(/^https?:\/\/(www\.)?furnisys\.co\.in/, '') || '/';
const esc = (s) => String(s).replace(/\|/g, '\\|');

try {
  TOKEN = await token();
  const sites = (await api('GET', 'https://www.googleapis.com/webmasters/v3/sites')).siteEntry || [];
  const wanted = env.GSC_SITE_URL;
  const site = (wanted && sites.find(s => s.siteUrl === wanted))
    || sites.find(s => s.siteUrl === 'sc-domain:furnisys.co.in')
    || sites.find(s => /furnisys\.co\.in/.test(s.siteUrl));
  if (!site) throw new Error(`The service account ${sa.client_email} has no access to a furnisys.co.in property. Add it as a user in Search Console (Settings > Users and permissions). Properties it can see: ${sites.map(s => s.siteUrl).join(', ') || 'none'}`);
  const S = encodeURIComponent(site.siteUrl);
  const q = (range, dims, rowLimit = 25, extra = {}) => api('POST',
    `https://www.googleapis.com/webmasters/v3/sites/${S}/searchAnalytics/query`,
    { ...range, dimensions: dims, rowLimit, dataState: 'final', ...extra }).then(r => r.rows || []);

  const [totC] = await q(cur, [], 1); const [totP] = await q(prev, [], 1);
  const queries = await q(cur, ['query'], 40);
  const pages = await q(cur, ['page'], 40);
  const prevPages = await q(prev, ['page'], 250);
  const pagePrev = Object.fromEntries(prevPages.map(r => [r.keys[0], r]));
  const devices = await q(cur, ['device'], 5);
  // Queries close to page 1: positions 8–20 with impressions, the cheapest wins.
  const nearQueries = (await q(cur, ['query', 'page'], 250)).filter(r => r.position >= 8 && r.position <= 20).sort((a, b) => b.impressions - a.impressions).slice(0, 20);

  const sitemaps = (await api('GET', `https://www.googleapis.com/webmasters/v3/sites/${S}/sitemaps`)).sitemap || [];

  // URL Inspection for the guides and anything listed in GSC_INSPECT_URLS (comma-separated paths).
  const inspectPaths = (env.GSC_INSPECT_URLS || [
    '/iti-polytechnic-college-lab-workbenches', '/aerospace-defence-workstations-rd-labs-mro',
    '/automotive-assembly-machining-workbenches', '/heavy-duty-workbench-load-capacity',
    '/electronics-assembly-line-workstation-layout', '/modular-vs-aluminium-profile-vs-fabricated-workbench',
    '/esd-workstation-requirements', '/education', '/lockers-system', '/manufacturing',
    '/view-all-workstations-and-workbenches', '/pro-series-heavy-duty-workbench',
  ].join(',')).split(',').map(s => s.trim()).filter(Boolean);
  const inspections = [];
  for (const p of inspectPaths) {
    const url = `https://www.furnisys.co.in${p}`;
    try {
      const r = await api('POST', 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { inspectionUrl: url, siteUrl: site.siteUrl });
      const i = r.inspectionResult?.indexStatusResult || {};
      inspections.push({ path: p, verdict: i.verdict, coverage: i.coverageState, lastCrawl: i.lastCrawlTime?.slice(0, 10) || '', canonical: i.googleCanonical ? short(i.googleCanonical) : '' });
    } catch (e) { inspections.push({ path: p, verdict: 'error', coverage: e.message.slice(0, 120) }); }
  }

  const t = (r) => r || { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  const C = t(totC), P = t(totP);
  let md = `# Search Console report — ${today}\n\nProperty: \`${site.siteUrl}\`. Last 7 complete days **${cur.startDate} to ${cur.endDate}** vs ${prev.startDate} to ${prev.endDate} (Google web search, final data).\n\n`;
  md += `| | This week | Previous week |\n|---|---|---|\n| Clicks | ${C.clicks} | ${P.clicks} |\n| Impressions | ${C.impressions} | ${P.impressions} |\n| CTR | ${pct(C.ctr)} | ${pct(P.ctr)} |\n| Average position | ${pos(C.position)} | ${pos(P.position)} |\n\n`;
  md += `Devices: ${devices.map(d => `${d.keys[0]} ${d.clicks} clicks / ${d.impressions} impr.`).join(' · ') || 'no data'}\n\n`;
  md += `## Top queries\n\n| Query | Clicks | Impr. | CTR | Pos. |\n|---|---|---|---|---|\n` + queries.map(r => `| ${esc(r.keys[0])} | ${r.clicks} | ${r.impressions} | ${pct(r.ctr)} | ${pos(r.position)} |`).join('\n') + '\n\n';
  md += `## Top pages\n\n| Page | Clicks | Impr. | Pos. | Impr. prev. week |\n|---|---|---|---|---|\n` + pages.map(r => `| ${short(r.keys[0])} | ${r.clicks} | ${r.impressions} | ${pos(r.position)} | ${pagePrev[r.keys[0]]?.impressions ?? 0} |`).join('\n') + '\n\n';
  md += `## Near page 1 (position 8–20): best quick wins\n\n| Query | Page | Impr. | Pos. |\n|---|---|---|---|\n` + nearQueries.map(r => `| ${esc(r.keys[0])} | ${short(r.keys[1])} | ${r.impressions} | ${pos(r.position)} |`).join('\n') + '\n\n';
  md += `## Indexing (URL Inspection)\n\n| Page | Verdict | Coverage | Last crawl | Google canonical |\n|---|---|---|---|---|\n` + inspections.map(i => `| ${i.path} | ${i.verdict || ''} | ${esc(i.coverage || '')} | ${i.lastCrawl || ''} | ${i.canonical || ''} |`).join('\n') + '\n\n';
  md += `## Sitemaps\n\n` + (sitemaps.length ? sitemaps.map(s => `- ${s.path}: last read ${s.lastDownloaded?.slice(0, 10) || 'never'}, ${s.errors || 0} errors, ${s.warnings || 0} warnings, ${(s.contents || []).map(c => `${c.submitted} submitted`).join(', ')}`).join('\n') : '- No sitemap submitted. Submit https://www.furnisys.co.in/sitemap.xml in Search Console.') + '\n';
  writeReport(md, { site: site.siteUrl, cur, prev, totals: { cur: C, prev: P }, queries, pages, nearQueries, devices, inspections, sitemaps });
  console.log(md);
} catch (e) {
  writeReport(`# Search Console report — ${today}\n\n**Error:** ${e.message}\n`);
  console.error(e);
  process.exit(0);
}
