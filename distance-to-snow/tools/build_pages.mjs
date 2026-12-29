#!/usr/bin/env node
/* Writes a page for each place in the lists below, from today's data: data/pages/. Run by check_data.py after each refresh.
   The answers come from app.js itself, run here without a browser, so a page can't disagree with the map. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.TZ = 'Europe/London';                  // the hours on every page are UK and Irish time
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'data/pages'), SITE = 'https://snowbyme.neonpyro.co.uk';

const TOWNS = { GB: `London, Birmingham, Glasgow, Manchester, Sheffield, Leeds, Edinburgh, Liverpool, Bristol, Cardiff, Leicester, Bradford, Belfast, Coventry,
  Nottingham, Reading, Kingston upon Hull, Preston, Swansea, Newcastle upon Tyne, Brighton, Derby, Southampton, Wolverhampton, Plymouth, Stoke-on-Trent, Milton Keynes,
  Northampton, Oldham, Luton, Portsmouth, Swindon, Aberdeen, St Helens, Ipswich, Wigan, Warrington, Sunderland, Bournemouth, Peterborough, Oxford, Newport, York, Telford,
  Burnley, Huddersfield, Dundee, Blackburn, Cambridge, Blackpool, Norwich, Middlesbrough, Bolton, Stockport, Gloucester, Exeter, Colchester, Cheltenham, Rotherham,
  Doncaster, Chesterfield, Wakefield, Maidstone, Bedford, Lincoln, Worcester, Bath, Rochdale, Darlington, Chester, Harrogate, Derry, Halifax, Carlisle, Shrewsbury,
  Buxton, Kendal, Durham, Lancaster, Inverness, Perth, Stirling, Fort William, Bangor, Wrexham, Merthyr Tydfil, Hereford, Truro`,
IE: 'Dublin, Cork, Limerick, Galway, Waterford, Drogheda, Dundalk, Sligo, Letterkenny, Killarney' };
const TOPS = `Ben Nevis, Ben Macdui, Ben Lawers, Lochnagar, Schiehallion, Ben Cruachan, Liathach, Ben Wyvis, An Teallach, Beinn Ime, The Saddle, Ben Hope, Snowdon, Carnedd Llewelyn,
  Aran Fawddwy, Pen y Fan, Scafell Pike, Helvellyn, Skiddaw, Blencathra, Coniston Old Man, High Street, Cross Fell, The Cheviot, Broad Law, Merrick, Slieve Donard, Carrauntoohil,
  Lugnaquilla, Galtymore Mountain`;
const names = s => s.split(',').map(n => n.trim());

/* ---------- app.js without a browser ---------- */
const nothing = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : nothing, set: () => true, apply: () => nothing, construct: () => nothing, has: () => true });
const files = async name => new Response(readFileSync(join(ROOT, name)));
const code = readFileSync(join(ROOT, 'app.js'), 'utf8'), wrap = /^(?:\/\*[^]*?\*\/\s*)?\{\n([^]*)\nstart\(\);\s*\}\s*$/.exec(code);
if (!wrap) throw new Error('app.js no longer has the shape { … start(); }');
const app = new Function('document', 'matchMedia', 'L', 'localStorage', 'location', 'history', 'Path2D', 'navigator', 'fetch', 'addEventListener', 'window', 'innerWidth', 'innerHeight', 'ResizeObserver', 'IntersectionObserver', wrap[1] + `
  return { async open() {
      await readData();
      days = meta.days.map((d, i) => i);
      amounts = await load('amounts.bin'); ratings = await load('ratings.bin'); ground = await load('ground.bin'); hours = await load('hours.bin');
      return { meta, places, peaks };
    },
    use(place, u) { me = place; units = u; view = -1; picked = null; },
    answer() {
      const all = snowy(), home = cellAt(me.lat, me.lon), own = me.top ?? null, best = homeFirst(hits(LYING).best);
      const deepAt = c => c.top == null ? onlySeen[c.i] ? 'seen by satellite' : roughly(depth(c.i)) + ' deep' : lyingText(c.top);
      const row = c => ({ km: c.km, far: far(c.km), name: c.top != null && peaks[c.top].name || nameNear(c.lat, c.lon) || 'remote ground', high: c.top != null ? tall(peaks[c.top].high) : '', deep: deepAt(c), town: townBy(c), country: country(countryAt(c.lat, c.lon)) });
      return { best: best && { ...split(best.km), km: best.km, way: compass(bearing(me.lat, me.lon, best.lat, best.lon)), site: best.km ? site(best) : '', town: best.km ? townBy(best) : null, abroad: !!best.km && !!landOf(best),
          deep: best.top == null ? onlySeen[best.i] ? 'depth unknown' : roughly(depth(best.i)) + ' deep' : topDepth(best.top) >= LYING ? roughly(topDepth(best.top)) + ' deep' : 'depth unknown',
          guess: best.top != null && peaks[best.top].sat === false, rate: scoreOf(best) },
        land: theLand(homeCountry()), near: shortList(atHome(all)).map(row), abroad: outside(all).map(row),
        lying: own !== null ? { yes: lyingOnTop(own), cm: topDepth(own), deep: roughly(topDepth(own)) } : null,
        week: days.map(d => ({ day: meta.days[d], odds: own !== null ? topLayer(1, d, own) : home === null ? null : chance(d, home), deep: deepOn(d, own, home), when: hoursShort(d, own, home) })), pct, high: own !== null ? tall(peaks[own].high) : '' };
    } };`)(nothing, () => ({ matches: false }), nothing, nothing, { hash: '', pathname: '/', search: '' }, nothing, nothing, {}, files, () => {}, {}, 1280, 800, nothing, nothing);

const { meta, places, peaks } = await app.open();

/* ---------- the pages ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const date = (iso, o) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const day = iso => date(iso + 'T00:00Z', { weekday: 'long', day: 'numeric', month: 'short' }).replace(',', '');
const updated = `${date(meta.built, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${meta.built.slice(11, 16)} UTC`;
const MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 3.6l3 2.6 3-2.6M9 20.4l3-2.6 3 2.6"/></svg>';
const ALT = 'A map of the UK and Ireland with snow in white and the deepest in violet, beside the words: How far is the nearest snow?';
const crumbs = (path, name) => path === '/places' ? '' : `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Distance to snow', '/'], ['Snow by place', '/places'], [name, path]].map(([name, path], k) => ({ '@type': 'ListItem', position: k + 1, name, item: SITE + path })) }).replace(/</g, '\\u003c')}</script>`;
/* What a search result has room for: whole sentences, up to about 160 letters */
const fit = (...lines) => lines.reduce((s, l) => s.length + l.length < 160 ? (s + ' ' + l).trim() : s, '');
const page = (path, title, about, body, name) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<meta name="referrer" content="origin">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Distance to snow">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/share.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${ALT}">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icon.svg">
<link rel="apple-touch-icon" href="/touch.png">
<link rel="stylesheet" href="/pages.css?v=4">${crumbs(path, name)}
</head>
<body>
<header><a href="/">${MARK}Distance to snow</a></header>
<main>
${body}
</main>
<footer><p>Updated ${updated}. Estimates from ECMWF and HARMONIE (DMI) forecasts and the US National Ice Center’s satellite snow map, so the real depth can differ.</p>
<p><a href="/places">All places</a> <a href="/#ready">Snow safety</a> <a href="/#privacy">Privacy</a></p></footer>
<section id="cookies" aria-label="Cookie choice" hidden>
<p><span id="cookies-ask">Can we use Google Analytics cookies to count visits and see which parts get used? Your place is never sent. </span><a href="/#privacy">Privacy</a></p>
<div><button type="button" id="cookies-yes">Accept</button><button type="button" id="cookies-no">Decline</button></div>
</section>
<script src="/analytics.js?v=5"></script>
</body>
</html>
`;
const warn = '<p class="warn"><strong>Snow can be dangerous.</strong> This shows where it is, not that it’s safe to travel. Follow local warnings. <a href="/#ready">Snow safety</a></p>';
const list = (rows, abroad) => `<ol>${rows.map(r => `<li><b>${esc(r.far)}</b><span>${esc(abroad ? `${r.country}, ${r.name}` : r.name[0].toUpperCase() + r.name.slice(1))}<small>${esc([r.high, r.deep, r.town && `${r.town.far} from ${r.town.name}`].filter(Boolean).join(', '))}</small></span></li>`).join('')}</ol>`;
const week = a => `<table><thead><tr><th>Day</th><th>Chance</th><th>New snow</th><th>When</th></tr></thead><tbody>${a.week.map(w => `<tr><td>${day(w.day)}</td><td>${w.odds === null ? '–' : esc(a.pct(w.odds))}</td><td>${esc(w.deep || '–')}</td><td>${esc(w.when || '–')}</td></tr>`).join('')}</tbody></table>
<p class="small">The chance of at least 1 cm in the day, then how much: the middle forecast, to the amount only 1 in 10 beats. The hours, in UK and Irish time, are when most of it is likely to fall.</p>`;
const likely = a => {
  const w = a.week.filter(w => w.odds >= 50), top = a.week.reduce((x, y) => y.odds > x.odds ? y : x);
  return w.length ? `New snow is likely on ${w.length === 1 ? day(w[0].day) : w.length === a.week.length ? 'every day this week' : `${w.slice(0, -1).map(x => day(x.day).split(' ')[0]).join(', ')} and ${day(w.at(-1).day).split(' ')[0]}`}.`.replace('on every', 'every')
    : top.odds ? `No day this week is likely to bring new snow. The best chance is ${a.pct(top.odds)}, on ${day(top.day)}.` : 'No new snow is forecast this week.';
};
const soon = a => a.week.some(w => w.odds >= 50) ? likely(a) : 'New snow is unlikely this week.';
const map = (p, id) => `<p><a class="go" href="/#place=${p.lat},${p.lon},${id},${encodeURIComponent(p.name)}">See it on the map</a></p>`;

rmSync(OUT, { recursive: true, force: true });
for (const d of ['near', 'on']) mkdirSync(join(OUT, d), { recursive: true });
const made = [], check = [], missing = [];
const hill = name => peaks.filter(q => (q.name === name || q.name.startsWith(name + ' - ')) && q.lat > 49 && q.lat < 61 && q.lon > -11 && q.lon < 2).sort((x, y) => y.high - x.high)[0];
const spots = [...Object.entries(TOWNS).flatMap(([cc, all]) => names(all).map(name => [name, places.find(p => p.cc === cc && p.name === name), '/near/'])), ...names(TOPS).map(name => [name, hill(name), '/on/'])]
  .filter(s => s[1]).map(([name, p, dir]) => ({ name, path: dir + slug(name), lat: p.lat, lon: p.lon }));
/* The six pages closest to this one */
const nearby = (path, p) => `<h2>Nearby places</h2><ul class="all">${spots.filter(s => s.path !== path).map(s => [(s.lat - p.lat) ** 2 + ((s.lon - p.lon) * Math.cos(p.lat * Math.PI / 180)) ** 2, s]).sort((a, b) => a[0] - b[0]).slice(0, 6).map(([, s]) => `<li><a href="${s.path}">${esc(s.name)}</a></li>`).join('')}</ul>`;
for (const [cc, all] of Object.entries(TOWNS)) for (const name of names(all)) {
  const p = places.find(p => p.cc === cc && p.name === name);
  if (!p) { missing.push(name); continue; }
  app.use({ lat: p.lat, lon: p.lon, name, cc }, cc === 'GB' ? 'mi' : 'km');
  const a = app.answer(), b = a.best, path = `/near/${slug(name)}`;
  if (!b) { missing.push(name + ' (no snow anywhere)'); continue; }
  const big = b.km ? `${b.under ? 'Under ' : ''}${b.text} ${b.unit}` : 'Here';
  const line = b.km ? `The nearest lying snow to ${name} is ${b.under ? 'under' : 'about'} ${b.text} ${b.unit} ${b.way}, ${b.site}, ${b.deep}.` : `Snow is lying in ${name}, ${b.deep}.`;
  writeFileSync(join(OUT, path + '.html'), page(path, `${name} snow forecast and nearest snow`, fit(line, soon(a), 'Updated daily.'), `<h1>Nearest snow to ${esc(name)}</h1>
<p class="big">${big}</p>
<p class="lead">${esc(line)}</p>${b.town ? `\n<p>The nearest town to the snow is ${esc(b.town.name)}, ${esc(b.town.far)} away.</p>` : ''}
${b.abroad ? `<p>The data shows no lying snow in ${esc(a.land)}, so this is the nearest abroad.</p>` : ''}${b.guess ? '<p class="small">Estimated from this season’s weather: the satellite hadn’t picked it up.</p>' : ''}
${map(p, cc)}
${warn}
<h2>Will it snow in ${esc(name)}?</h2>
<p>${esc(likely(a))}</p>
${week(a)}
${a.near.length ? `<h2>${b.km ? 'Nearest lying snow' : 'More lying snow'} in ${esc(a.land)}</h2>\n${list(a.near)}\n<p class="small">Straight-line distances. Mountain depths are at the top.</p>` : ''}
${a.abroad.length ? `<section class="abroad"><h2>Outside ${esc(a.land)}</h2>\n${list(a.abroad, true)}</section>` : ''}
${nearby(path, p)}`, name));
  made.push({ path, name, cc }); check.push({ name, lat: p.lat, lon: p.lon, cc, big, site: b.site, week: a.week.map(w => a.pct(w.odds ?? 0) + ' ' + w.deep + ' ' + w.when) });
}
for (const name of names(TOPS)) {
  // some names carry a second one, "Snowdon - Yr Wyddfa", and some hills share a name: the highest in Britain and Ireland
  const q = hill(name);
  if (!q) { missing.push(name); continue; }
  const me = { lat: q.lat, lon: q.lon, name, top: q.id };
  app.use(me, 'mi');
  const a = app.answer(), path = `/on/${slug(name)}`, s = a.lying, mood = s.yes ? 'Likely' : s.cm >= 1 ? 'Maybe' : 'Unlikely';
  const line = s.yes ? `There is probably snow on top of ${name} (${a.high})${s.cm >= 1 ? `, ${s.deep} deep` : ', seen by satellite, but its depth is unknown'}.` : s.cm >= 1 ? `There may be a thin or patchy cover on top of ${name} (${a.high}), but nothing deeper shows in the data.` : `The data shows no lying snow on top of ${name} (${a.high}). Ice and old drifts can still be there.`;
  writeFileSync(join(OUT, path + '.html'), page(path, `Is there snow on ${name}? Depth and forecast`, fit(line, soon(a), 'Updated daily.'), `<h1>Is there snow on ${esc(name)}?</h1>
<p class="big">${mood}</p>
<p class="lead">${esc(line)}</p>
${s.yes && q.sat === false ? '<p class="small">Estimated from this season’s weather: the satellite hadn’t picked it up.</p>' : ''}
${map(me, q.id)}
${warn}
<h2>Will it snow on ${esc(name)}?</h2>
<p>${esc(likely(a))}</p>
${week(a)}
${!s.yes && a.near.length ? `<h2>Nearest lying snow in ${esc(a.land)}</h2>\n${list(a.near)}\n<p class="small">Straight-line distances. Mountain depths are at the top.</p>` : ''}
${nearby(path, q)}`, name));
  made.push({ path, name, top: true }); check.push({ name, ...me, big: mood, week: a.week.map(w => a.pct(w.odds) + ' ' + w.deep + ' ' + w.when) });
}
const links = f => `<ul class="all">${made.filter(f).sort((a, b) => a.name.localeCompare(b.name)).map(m => `<li><a href="${m.path}">${esc(m.name)}</a></li>`).join('')}</ul>`;
writeFileSync(join(OUT, 'places.html'), page('/places', 'Snow near towns and on mountains in the UK and Ireland', 'How far the nearest lying snow is, and the week’s snow forecast, for towns and mountains in the UK and Ireland. Updated daily.', `<h1>Snow by place</h1>
<p>Each page has the nearest lying snow and the week’s forecast. <a href="/">The map</a> covers everywhere else.</p>
<h2>Towns in the United Kingdom</h2>${links(m => m.cc === 'GB')}
<h2>Towns in Ireland</h2>${links(m => m.cc === 'IE')}
<h2>Mountains</h2>${links(m => m.top)}`));
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/places', ...made.map(m => m.path)].map(p => `<url><loc>${SITE}${p}</loc><lastmod>${meta.built.slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
if (process.env.PAGES_CHECK) writeFileSync(process.env.PAGES_CHECK, JSON.stringify(check));
console.log(`${made.length} pages written${missing.length ? `. No page for: ${missing.join(', ')}` : ''}`);
if (made.length < 100) { console.error('Too few pages'); process.exit(1); }
