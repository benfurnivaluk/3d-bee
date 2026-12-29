{
const $ = id => document.getElementById(id);
const RAD = Math.PI / 180, SEA = 255;
const LIKELY = 50;                       // % of forecast runs that counts as "likely"
const LYING = 1;                         // cm that counts as snow on low ground
const UNSEEN = 20;                       // cm a top needs when the satellite sees bare ground
const SOUTH = 5;                         // cm a top needs where there is no satellite map
const BARE = [96, 116, 100];
const TONES = [[139, 154, 132], [174, 186, 174], [208, 216, 212], [233, 238, 238], [255, 255, 255]];
const FALLS = [.2, .5, 1, 2, 4];         // cm in three hours; the first counts as snowing
const CHANCE = [10, 30, 50, 70, 90], DEEP = [1, 5, 15, 40, 100];

let meta, snow, tops, ratings, ground, fall3 = null, onlySeen, terrain, seen, amounts, land = [], borders = [], places = [], peaks = [], peakAt;
let days = [];                           // indexes of forecast days that are not over
let me = null, view = -1;                // view: -2 = snowing now, -1 = lying now, otherwise a forecast day
let units = 'km';
let map, tiles, route, towns, fitted = false;

/* ---------- small helpers ---------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('snow-' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('snow-' + k, JSON.stringify(v)); } catch { /* private mode */ } }
};
const pad = n => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayName = (i, weekday) => meta.days[i] === localToday() ? 'Today'
  : new Date(meta.days[i] + 'T00:00Z').toLocaleDateString('en-GB', { weekday, timeZone: 'UTC' });
const onDay = i => meta.days[i] === localToday() ? 'today' : 'on ' + dayName(i, 'long');
const dateOf = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`.-]/g, ' ').toLowerCase().trim();
const uncm = byte => 2 ** (byte / 20) - 1;

function split(km) {
  const miles = units !== 'km', n = miles ? km / 1.609344 : km;
  const r = n < 10 ? 10 : n < 200 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10;
  return { under: n < 10, text: r.toLocaleString('en-GB'), unit: miles ? 'miles' : 'km' };
}
function far(km, short) {
  const f = split(km);
  return `${f.under ? 'Under ' : ''}${f.text} ${short && f.unit === 'miles' ? 'mi' : f.unit}`;
}
const tall = m => units === 'us' ? (Math.round(m * 3.28084 / 10) * 10).toLocaleString('en-GB') + ' ft' : Math.round(m).toLocaleString('en-GB') + ' m';
function thick(cm) {
  if (units === 'us') { const n = cm / 2.54; return n < 0.1 ? '0 in' : (n < 3 ? n.toFixed(1) : Math.round(n)) + ' in'; }
  return cm < 0.1 ? '0 cm' : (cm < 1 ? cm.toFixed(1) : Math.round(cm)) + ' cm';
}
const clock = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const depthText = cm => cm > 500 ? 'over ' + thick(500) : thick(cm);
/* Depth on low ground at grid point i, in words */
const groundText = i => onlySeen[i] ? 'some' : depthText(depth(i));
const roughly = cm => cm > 500 ? depthText(cm) : 'about ' + thick(cm);
const pct = p => p === 0 ? '0%' : p < 5 ? '<5%' : p + '%';

/* ---------- the grid ---------- */
const size = () => meta.rows * meta.cols;
const height = i => snow[i];
const depth = i => uncm(snow[size() + i]);
const chance = (d, i) => snow[(2 + d) * size() + i];
const amount = (kind, d, i) => amounts ? amounts[(kind * meta.days.length + d) * size() + i] : null; // 0 middle, 1 high
const cellLat = r => meta.north - r * meta.step, cellLon = c => meta.west + c * meta.step;

/* The tops: one summit per square. Layers are depth, then for each day the chance halfway up,
   the chance on top, the middle amount on top and the high amount on top. */
const topLayer = (kind, d, p) => tops[(1 + kind * meta.days.length + d) * peaks.length + p];
const topDepth = p => uncm(tops[p]);
const seenAt = (r, c) => { const i = r * 7200 + (c + 7200) % 7200; return seen[i >> 3] >> (7 - (i & 7)) & 1; };
/* Did the satellite see snow within about 3 to 5 km? null where it has no map */
function satellite(lat, lon, reach = 1) {
  if (lat < 1) return null;
  const r = Math.floor((90 - lat) / .05), c = Math.floor((lon + 180) / .05);
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) if (r + i >= 0 && r + i < 1800 && seenAt(r + i, c + j)) return true;
  return false;
}
const lyingOnTop = p => { const q = peaks[p]; return q.sat || topDepth(p) >= (q.sat === null ? SOUTH : UNSEEN); };

/* Country code of a place. The nearest town's country fills in where the grid has none, such as small islands */
let codes = [], lands = null;
function countryAt(lat, lon) {
  const n = lat > -60 ? lands[Math.min(1499, Math.floor((90 - lat) * 10 + 1e-6)) * 3600 + (Math.floor((lon + 180) * 10 + 1e-6) + 3600) % 3600] : 0;
  return n ? codes[n - 1] : nearTown(lat, lon)?.town.cc;
}
/* A town picked by name brings its own country, which settles places right on a border */
const homeCountry = () => me.cc || countryAt(me.lat, me.lon);
const THE = new Set(['GB', 'US', 'NL', 'AE', 'PH', 'DO', 'CF', 'BS', 'GM', 'MV', 'IM', 'FO', 'KY', 'FK', 'CD', 'CG']);
const theLand = cc => (THE.has(cc) ? 'the ' : '') + country(cc);
/* ", Norway" if a place is in another country, otherwise nothing */
function landOf(c) {
  const cc = countryAt(c.lat, c.lon);
  return cc && cc !== homeCountry() ? ', ' + country(cc) : '';
}

/* Snow falling in the current three hours, in cm: fall3 = { ground, tops, from, to } */
const fallOf = c => (c.top != null ? fall3.tops[c.top] : fall3.ground[c.i]) / 50;
const fallText = cm => `${units === 'us' ? Math.max(.1, cm / 2.54).toFixed(1) + '\u00a0in' : cm.toFixed(1) + '\u00a0cm'} over 3 hours`;
function pickFall(all) {
  const k = Math.floor((Date.now() - Date.parse(meta.ground)) / 108e5), one = size() + peaks.length;
  if (!all || k < 0 || k >= meta.falling || all.length !== one * meta.falling) return null;
  const from = new Date(Date.parse(meta.ground) + k * 108e5);
  return { ground: all.subarray(k * one, k * one + size()), tops: all.subarray(k * one + size(), (k + 1) * one), from, to: new Date(+from + 108e5) };
}
/* ---------- snow reported by airports ---------- */
/* A person or a sensor at the airport says snow is falling. Only where the host runs _worker.js */
const STALE = 90;                                  // minutes before a report is too old to call "now"
let airports = null, reports = [], reportDots = null;
/* Falling snow in an airport's weather code, in words, or '' */
function snowCode(wx) {
  for (const t of wx.split(' ')) {
    const m = /^([-+]?)(SH|TS|FZ)?((?:RA|DZ|SN|SG|PL|GS|GR|IC|UP)+)$/.exec(t);   // blowing or drifting snow isn't falling
    if (!m || !/SN|SG/.test(m[3])) continue;
    const kind = /RA|DZ/.test(m[3]) ? 'rain and snow' : m[2] === 'SH' ? 'snow showers' : m[3] === 'SG' ? 'snow grains' : 'snow';
    const text = (m[1] === '-' ? 'light ' : m[1] === '+' ? 'heavy ' : '') + kind;
    return text[0].toUpperCase() + text.slice(1);
  }
  return '';
}
function readReports(csv) {
  const [head, ...rows] = csv.split('\n'), col = Object.fromEntries(head.split(',').map((k, i) => [k, i])), out = [];
  for (const row of rows) {
    const c = row.replace(/^"(?:[^"]|"")*"/, '').split(','), what = snowCode(c[col.wx_string] || '');
    const lat = parseFloat(c[col.latitude]), lon = parseFloat(c[col.longitude]), time = new Date(c[col.observation_time]), age = (Date.now() - time) / 6e4;
    if (!what || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !(age < STALE && age > -10)) continue;
    out.push({ id: c[col.station_id], lat, lon, time, what, temp: c[col.temp_c] === '' ? null : Math.round(c[col.temp_c]) });
  }
  return out;
}
async function getReports() {
  try {
    const r = await fetch('api/airports');
    if (!r.ok || /html/.test(r.headers.get('content-type'))) return r.status !== 502;   // no such service here: stop asking
    airports ??= new Map((await text('airports.bin')).split('\n').map(l => l.split('\t')));
    reports = readReports(new TextDecoder().decode(await unzip(new Uint8Array(await r.arrayBuffer()))));
    render();
  } catch (e) { console.warn('airports:', e); }
  return false;
}
const airportName = r => airports.get(r.id) || nameNear(r.lat, r.lon) || r.id;
const nearReports = () => reports.filter(r => Date.now() - r.time < STALE * 6e4).map(r => ({ ...r, km: dist(me.lat, me.lon, r.lat, r.lon) })).sort((a, b) => a.km - b.km);
/* The nearest falling snow: a real report if it is closer than anything in the forecast. An airport within 10 km counts as here */
function nearestFalling() {
  const best = hits(FALLS[0]).best, r = nearReports()[0];
  if (!r || (best && best.km <= r.km)) return best;
  return { rep: r, i: -1, lat: r.lat, lon: r.lon, km: r.km < 10 ? 0 : r.km };
}
const reportText = r => `${r.what} at ${clock(r.time)}${r.temp === null ? '' : `, ${degrees(r.temp)}`}`;
function drawReports() {
  reportDots.clearLayers();
  if (view >= 0) return;
  for (const r of nearReports()) L.marker([r.lat, r.lon], { icon: L.divIcon({ className: 'report', html: FLAKE.replace('CLS', ''), iconSize: [24, 24] }), title: `${airportName(r)}: ${reportText(r)}`, alt: `Snow reported at ${airportName(r)}` })
    .on('click', () => showReport(r)).addTo(reportDots);
}
function showReport(r) {
  const box = document.createElement('div');
  for (const [tag, t] of [['b', airportName(r) + landOf(r)], ['p', reportText(r)], ['p', 'Reported by the airport'], ['p', `${far(dist(me.lat, me.lon, r.lat, r.lon))} from ${me.name} in a straight line`]]) { const e = document.createElement(tag); e.textContent = t; box.append(e); }
  L.popup({ closeButton: true, offset: [0, -8], autoPanPaddingTopLeft: [10, 10], autoPanPaddingBottomRight: [68, 10] }).setLatLng([r.lat, r.lon]).setContent(box).openOn(map);
}

/* Work something out as if another view were showing */
let fallTried = false, dayPicked = false;
function inView(v, fn) { const keep = view; view = v; try { return fn(); } finally { view = keep; } }

/* Straight-line distance in km */
function dist(la1, lo1, la2, lo2) {
  const a = Math.sin((la2 - la1) * RAD / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin((lo2 - lo1) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}
function bearing(la1, lo1, la2, lo2) {
  const d = (lo2 - lo1) * RAD, a = la1 * RAD, b = la2 * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD + 360) % 360;
}
const compass = b => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(b / 45) % 8];

/* The land cell a point belongs to, or null if it is out at sea */
function cellAt(lat, lon, reach = 2) {
  const r0 = Math.round((meta.north - lat) / meta.step), c0 = Math.round((lon - meta.west) / meta.step);
  let best = null, bd = Infinity;
  for (let r = Math.max(0, r0 - reach); r <= Math.min(meta.rows - 1, r0 + reach); r++) for (let k = -reach; k <= reach; k++) {
    const c = (c0 + k + 2 * meta.cols) % meta.cols, i = r * meta.cols + c;
    if (height(i) === SEA) continue;
    const d = dist(lat, lon, cellLat(r), cellLon(c));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/* Nearest land cell whose layer value is at least `min`, searching the whole world */
function nearest(from, layer, min, src = snow) {
  const home = cellAt(from.lat, from.lon), off = layer * size();
  if (home !== null && src[off + home] >= min) return { km: 0, i: home };
  const cosHere = Math.cos(from.lat * RAD), lonPart = new Float64Array(meta.cols);
  for (let c = 0; c < meta.cols; c++) lonPart[c] = Math.sin((cellLon(c) - from.lon) * RAD / 2) ** 2;
  let best = Infinity, at = -1;
  for (let r = 0; r < meta.rows; r++) {
    const la = cellLat(r), a = Math.sin((la - from.lat) * RAD / 2) ** 2, b = cosHere * Math.cos(la * RAD);
    if (a >= best) continue;
    for (let c = 0, i = r * meta.cols; c < meta.cols; c++, i++) {
      if (src[off + i] < min || snow[i] === SEA) continue;
      const h = a + b * lonPart[c];
      if (h < best) { best = h; at = i; }
    }
  }
  if (at < 0) return null;
  return { km: 12742 * Math.asin(Math.sqrt(best)), i: at, lat: cellLat(Math.floor(at / meta.cols)), lon: cellLon(at % meta.cols) };
}
const logByte = cm => Math.round(20 * Math.log2(1 + cm));

/* Nearest summit passing a test */
function nearestTop(from, ok) {
  let best = Infinity, at = -1;
  const k = Math.cos(from.lat * RAD);
  for (let p = 0; p < peaks.length; p++) {
    const q = peaks[p], h = Math.sin((q.lat - from.lat) * RAD / 2) ** 2;
    if (h >= best) continue;
    const t = h + k * Math.cos(q.lat * RAD) * Math.sin((q.lon - from.lon) * RAD / 2) ** 2;
    if (t < best && ok(p)) { best = t; at = p; }
  }
  return at < 0 ? null : { km: 12742 * Math.asin(Math.sqrt(best)), top: at, lat: peaks[at].lat, lon: peaks[at].lon };
}
/* Nearest snow for the current view, on low ground and on the tops. `min` is cm lying or % chance. */
function hits(min) {
  const own = me.top, value = p => view === -2 ? fall3.tops[p] / 50 : view < 0 ? topDepth(p) : topLayer(1, view, p);
  const low = view === -2 ? nearest(me, 0, min * 50, fall3.ground) : view < 0 ? nearest(me, 1, logByte(min)) : nearest(me, 2 + view, min);
  const pass = view === -1 ? p => lyingOnTop(p) && (min <= LYING || value(p) >= min) : p => value(p) >= min;
  const high = nearestTop(me, pass);
  // someone standing on a summit is "here" only if that summit has snow
  if (own != null && low && !low.km && !pass(own)) low.km = 1;
  if (own != null && pass(own)) return { low, high, best: { km: 0, top: own } };
  return { low, high, best: !low ? high : !high || low.km <= high.km ? low : high };
}

function nearTown(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of places) {
    if (Math.abs(p.lat - lat) > 3) continue;
    const d = dist(lat, lon, p.lat, p.lon);
    if (d < bd) { bd = d; best = p; }
  }
  return best && bd <= 250 ? { town: best, km: bd } : null;
}
function nameNear(lat, lon) {
  const n = nearTown(lat, lon);
  return !n ? '' : n.km < 20 ? 'near ' + n.town.name : `${far(n.km).toLowerCase()} ${compass(bearing(n.town.lat, n.town.lon, lat, lon))} of ${n.town.name}`;
}
/* "on Ben Nevis (1,346 m)", "near Morteau" */
function site(hit) {
  if (hit.rep) return `at ${airportName(hit.rep)}${landOf(hit)}`;
  if (hit.top == null) return (nameNear(hit.lat, hit.lon) || 'far from any town') + landOf(hit);
  const q = peaks[hit.top];
  return (q.name ? `on ${q.name} (${tall(q.high)})` : `on a ${tall(q.high)} top ${nameNear(q.lat, q.lon)}`.trim()) + landOf(q);
}
/* The summit to compare a place with: the highest within about 40 km, or the nearest one */
function localTop(p) {
  if (p.top != null) return p.top;
  let best = -1;
  peaks.forEach((q, i) => { if (Math.abs(q.lat - p.lat) < .4 && dist(p.lat, p.lon, q.lat, q.lon) < 40 && (best < 0 || q.high > peaks[best].high)) best = i; });
  return best >= 0 ? best : nearestTop(p, () => true)?.top ?? null;
}

/* ---------- by road ---------- */
// Run by volunteers (FOSSGIS): one request a second at most, no heavy use. See the README before changing this.
/* An OSRM server for driving distances on the page. Empty: no "By road" switch, and a link to Google Maps instead */
const ROUTER = '';
const MAX_WALK = 20;                     // km between the road and the snow before a place is ruled out
const trips = new Map();                 // answers this visit, by place and view
let picked = null, roadFailed = false, sortBest = false;     // a place chosen from the list; whether the last road lookup failed
let byRoad = false, lastAsk = 0, turn = Promise.resolve(), asking = null;

/* The server sometimes stalls, so a failed request gets one more try */
const ask = (path, signal) => askOnce(path, signal).catch(e => { signal.throwIfAborted(); return askOnce(path, signal); });
function askOnce(path, signal) {
  const job = turn.then(async () => {
    await new Promise(r => setTimeout(r, Math.max(0, lastAsk + 1100 - Date.now())));
    signal.throwIfAborted();
    lastAsk = Date.now();
    const r = await fetch(ROUTER + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
    const j = await r.json();
    if (j.code !== 'Ok' && j.code !== 'NoRoute') throw new Error(j.code);
    return j;
  });
  turn = job.catch(() => {});
  return job;
}

/* Every place with snow in the current view, closest first */
let spotsKey = '', spots = [];
function snowy() {
  if (spotsKey === tripKey()) return spots;
  const src = view === -2 ? fall3.ground : snow, off = view === -2 ? 0 : (view < 0 ? 1 : 2 + view) * size();
  const all = [], min = view === -2 ? FALLS[0] * 50 : view < 0 ? logByte(LYING) : LIKELY;
  const cos = Math.cos(me.lat * RAD), h = (la, lo) => Math.sin((la - me.lat) * RAD / 2) ** 2 + cos * Math.cos(la * RAD) * Math.sin((lo - me.lon) * RAD / 2) ** 2;
  peaks.forEach((q, p) => { if (view === -2 ? fall3.tops[p] >= min : view < 0 ? lyingOnTop(p) : topLayer(1, view, p) >= LIKELY) all.push({ h: h(q.lat, q.lon), top: p, lat: q.lat, lon: q.lon }); });
  for (let i = 0; i < size(); i++) if (src[off + i] >= min && snow[i] !== SEA) {
    const lat = cellLat(Math.floor(i / meta.cols)), lon = cellLon(i % meta.cols);
    all.push({ h: h(lat, lon), i, lat, lon });
  }
  all.sort((a, b) => a.h - b.h);
  for (const c of all) c.km = 12742 * Math.asin(Math.min(1, Math.sqrt(c.h)));
  spotsKey = tripKey(); spots = all;
  return all;
}
/* Places worth asking the road server about: the 25 closest, then others spread further out,
   because the closest in a straight line may be across water or behind a range */
function candidates() {
  const out = [];
  for (const [gap, max] of [[12, 25], [60, 45]]) for (const c of snowy()) {
    if (out.length >= max) break;
    if (out.every(o => dist(o.lat, o.lon, c.lat, c.lon) >= gap)) out.push(c);
  }
  for (const c of outside(snowy())) if (!out.includes(c)) out.push(c);
  const near = homeCountry() && atHome(snowy())[0];
  if (near && !out.includes(near)) out.push(near);
  const real = view === -2 && nearestFalling();
  if (real?.rep) out.push(real);
  return out;
}
/* Snow the satellite has seen: true or false, or null where it has no map */
const confirmed = c => c.top != null ? peaks[c.top].sat : satellite(c.lat, c.lon, 2);
/* The short list: the nearest places that are properly apart (further apart the further away they are),
   and always the nearest confirmed snow and the nearest on low ground */
function shortList(all) {
  const out = [], own = me.top ?? null, home = cellAt(me.lat, me.lon);
  const others = all.filter(c => c.km > 5 && c.i !== home && (own === null || c.top !== own));
  for (const c of others) {
    if (out.length === 4) break;
    if (out.every(o => dist(o.lat, o.lon, c.lat, c.lon) >= Math.max(15, c.km * .1))) out.push(c);
  }
  const need = [c => c.top == null];
  if (view === -1 && out.some(c => confirmed(c) === false)) need.unshift(c => confirmed(c) === true);
  for (const ok of need) if (!out.some(ok)) { const c = others.find(ok); if (c) out.push(c); }
  return out.sort((a, b) => a.km - b.km);
}

/* The nearest snow in each of the five closest other countries */
function outside(all) {
  const home = homeCountry(), out = [], had = new Set([home]);
  if (home) for (const c of all) {
    const cc = countryAt(c.lat, c.lon);
    if (!cc || had.has(cc)) continue;
    had.add(cc); out.push(c);
    if (out.length === 5) break;
  }
  return out;
}

/* The same places, only those in the visitor's own country */
let mineKey = null, mine = [];
function atHome(all) {
  if (mineKey === all) return mine;
  const home = homeCountry(), n = codes.indexOf(home) + 1;
  const grid = c => c.lat > -60 ? lands[Math.min(1499, Math.floor((90 - c.lat) * 10 + 1e-6)) * 3600 + (Math.floor((c.lon + 180) * 10 + 1e-6) + 3600) % 3600] : 0;
  mineKey = all;
  // looking up the nearest town is slow, so only for places close by that the grid has no country for
  return mine = all.filter(c => { const g = grid(c); return g ? g === n : c.km < 300 && countryAt(c.lat, c.lon) === home; });
}

/* The answer: the nearest snow in the visitor's own country. Snow abroad only when there is none at home */
let answers = new Map, answersFor = null;
function homeFirst(best) {
  if (!best?.km || !homeCountry() || !landOf(best)) return best;
  if (answersFor !== me || answers.reports !== reports) { answers = new Map; answersFor = me; answers.reports = reports; }
  if (!answers.has(view)) {
    const told = view === -2 ? nearReports().find(r => !landOf(r)) : null, c = atHome(snowy())[0];
    answers.set(view, told && (!c || told.km < c.km) ? { rep: told, i: -1, lat: told.lat, lon: told.lon, km: told.km } : c || null);
  }
  return answers.get(view) || best;
}

/* The best rated snow within 250 miles (or half as far again as the nearest), closest first among equals */
function bestList(all) {
  const reach = Math.max(400, (all[0]?.km || 0) * 1.5), out = [];
  const marked = all.filter(c => c.km <= reach && c.km > 5).map(c => ({ c, r: scoreOf(c)?.score || 0 })).filter(x => x.r).sort((a, b) => b.r - a.r || a.c.km - b.c.km);
  for (const { c } of marked) {
    if (out.length === 5) break;
    if (out.every(o => dist(o.lat, o.lon, c.lat, c.lon) >= Math.max(15, c.km * .1))) out.push(c);
  }
  return out;
}

/* Rank them by road. Null if this place has no road to any of them */
async function findTrip(signal) {
  const from = me, list = candidates();
  if (!list.length) return null;
  const t = await ask(`/table/v1/driving/${[from, ...list].map(at).join(';')}?sources=0&annotations=distance,duration`, signal);
  if (t.sources[0].distance / 1000 > MAX_WALK) return null;
  const out = [];
  list.forEach((c, k) => {
    const road = t.distances[0][k + 1], to = t.destinations[k + 1], walk = to.distance / 1000;
    if (road !== null && walk <= MAX_WALK) out.push({ ...c, from, km: road / 1000, walk, secs: t.durations[0][k + 1], end: to.location });
  });
  return out.length ? out.sort((a, b) => a.km + a.walk - b.km - b.walk) : null;
}
const at = p => `${p.lon.toFixed(2)},${p.lat.toFixed(2)}`;
/* The line on the map comes after the distance, and only for the place being shown */
let drawing = null;
function fetchLine(road) {
  if (road.line || road.failed || drawing?.road === road) return;
  drawing?.abort();
  const mine = drawing = Object.assign(new AbortController(), { road });
  ask(`/route/v1/driving/${at(road.from)};${road.end.join(',')}?overview=simplified&geometries=geojson&steps=true`, mine.signal).then(r => {
    const got = r.routes[0];
    road.line = got.geometry.coordinates.map(([lo, la]) => [la, lo]);
    road.ferry = got.legs.some(l => l.steps.some(x => x.mode === 'ferry'));
  }).catch(() => { if (!mine.signal.aborted) road.failed = true; }).then(() => {
    if (mine !== drawing) return;
    drawing = null;
    if (byRoad) render(true);
  });
}
const tripKey = () => `${me.lat},${me.lon},${me.top ?? ''},${view}`;
function stopAsking() {
  drawing?.abort(); drawing = null;
  if (!asking) return;
  asking.abort(); trips.delete(asking.key); asking = null;
}
/* undefined = still looking, null = no road, otherwise places in order of driving distance */
function trip() {
  const key = tripKey();
  if (!trips.has(key)) {
    stopAsking();                                    // the visitor has moved on from the last one
    const mine = asking = Object.assign(new AbortController(), { key });
    trips.set(key, undefined);
    findTrip(mine.signal).catch(e => { if (!mine.signal.aborted) console.warn('road distance:', e); return 'error'; }).then(v => {
      if (mine !== asking) return;
      asking = null;
      trips.set(key, v);
      if (v === 'error') {
        trips.delete(key);                           // so the next tap tries again
        if (byRoad) { byRoad = false; roadFailed = true; }   // never leave "By road" lit over a straight-line number
      }
      if (tripKey() === key) render(true);
    });
  }
  return trips.get(key);
}
function walked(km) {
  const n = units === 'km' ? km : km / 1.609344, one = n < 9.5 ? n.toFixed(1).replace('.0', '') : Math.round(n);
  return `about ${one} ${units === 'km' ? 'km' : one === '1' ? 'mile' : 'miles'}`;
}
function drive(secs) {
  const m = Math.round(secs / 300) * 5, h = Math.floor(m / 60);
  return h >= 10 ? `${Math.round(m / 60)} hours` : [h && `${h} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ') || 'a few minutes';
}

/* ---------- map ---------- */
const project = ([la, lo]) => {
  const s = Math.sin(Math.max(-85.05, Math.min(85.05, la)) * RAD);
  return [(lo + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
function shape(points) {
  const xy = new Float64Array(points.length * 2), box = [9, 9, -9, -9];
  points.forEach((p, k) => {
    const [x, y] = project(p);
    xy[2 * k] = x; xy[2 * k + 1] = y;
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  });
  return { xy, box };
}

function paint(canvas, z, tx, ty, px) {
  const g = canvas.getContext('2d'), n = 2 ** z, x0 = ((tx % n) + n) % n / n, y0 = ty / n, w = 1 / n;
  const trace = (list, isLine) => {
    g.beginPath();
    for (const { xy, box } of list) {
      if (box[0] > x0 + w || box[2] < x0 || box[1] > y0 + w || box[3] < y0) continue;
      for (let k = 0; k < xy.length; k += 2) {
        const x = (xy[k] - x0) * n * px, y = (xy[k + 1] - y0) * n * px;
        // don't draw the map's own edge at 180 degrees as if it were a coast
        const edge = isLine && k && xy[k] === xy[k - 2] && (xy[k] < 1e-6 || xy[k] > 1 - 1e-6);
        if (k && !edge) g.lineTo(x, y); else g.moveTo(x, y);
      }
      if (!isLine) g.closePath();
    }
  };

  const cols = meta.cols, off = (view < 0 ? 1 : 2 + view) * size(), cuts = view === -2 ? FALLS.map(c => c * 50) : view < 0 ? DEEP.map(logByte) : CHANCE;
  const falls = (i, h) => { const p = peakAt[i], v = fall3.ground[i]; return p < 0 ? v : v + (fall3.tops[p] - v) * Math.max(0, Math.min(1, (h - peaks[p].ground) / (peaks[p].high - peaks[p].ground))); };
  const dots = [];
  const n0 = peaks.length, mid = view < 0 ? 0 : (1 + view) * n0, top = view < 0 ? 0 : (1 + meta.days.length + view) * n0;
  const side = 256, img = new ImageData(side, side), half = 0.5 / side, unseen = logByte(UNSEEN);
  // value at grid point i for ground h metres high, between the square's average ground and its summit
  const at = (i, h) => {
    if (view === -2) return falls(i, h);
    const v = snow[off + i], p = peakAt[i];
    if (p < 0) return v;
    const f = Math.max(0, Math.min(1, (h - peaks[p].ground) / (peaks[p].high - peaks[p].ground)));
    if (view < 0) return v + (tops[p] - v) * f;
    const m = tops[mid + p], t = tops[top + p];
    return f < .5 ? v + (m - v) * 2 * f : m + (t - m) * (2 * f - 1);
  };
  for (let y = 0; y < side; y++) {
    const m = y0 + (y / side + half) * w, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) / RAD;
    const fr = Math.max(0, Math.min(meta.rows - 1.001, (meta.north - lat) / meta.step)), r = Math.floor(fr), v = fr - r;
    const unknown = lat < cellLat(meta.rows - 1);
    const hy = Math.max(0, Math.min(1498.999, (90 - lat) * 10 - .5)), hr = Math.floor(hy), hv = hy - hr;
    const sy = (90 - lat) * 20 - .5, sr = Math.max(0, Math.floor(sy)), sv = Math.max(0, sy - sr), sat = lat > 1;
    for (let x = 0; x < side; x++) {
      const deg = ((x0 + (x / side + half) * w) * 360) % 360;
      const fc = deg / meta.step, c = Math.floor(fc) % cols, u = fc - Math.floor(fc), c1 = (c + 1) % cols;
      const hx = deg * 10 - .5 + 3600, hc = Math.floor(hx), hu = hx - hc, ha = hr * 3600 + hc % 3600, hb = hr * 3600 + (hc + 1) % 3600;
      const h = 35 * ((terrain[ha] * (1 - hu) + terrain[hb] * hu) * (1 - hv) + (terrain[ha + 3600] * (1 - hu) + terrain[hb + 3600] * hu) * hv);
      const a = r * cols, b = a + cols;
      let val = (at(a + c, h) * (1 - u) + at(a + c1, h) * u) * (1 - v) + (at(b + c, h) * (1 - u) + at(b + c1, h) * u) * v;
      // where it is snowing now, over the top of what is lying: a dot every 8 pixels
      if (view === -1 && fall3 && x % 8 === 4 && (y + (x >> 3 & 1) * 4) % 8 === 4) {
        const f = (falls(a + c, h) * (1 - u) + falls(a + c1, h) * u) * (1 - v) + (falls(b + c, h) * (1 - u) + falls(b + c1, h) * u) * v;
        if (f >= FALLS[0] * 50) dots.push([x, y, f >= FALLS[2] * 50 ? 2.6 : 1.7]);
      }
      if (view === -1 && sat) {
        const sx = deg * 20 - .5, sc = Math.floor(sx), su = sx - sc;
        const s = (seenAt(sr, sc) * (1 - su) + seenAt(sr, sc + 1) * su) * (1 - sv) + (seenAt(sr + 1, sc) * (1 - su) + seenAt(sr + 1, sc + 1) * su) * sv;
        if (s >= .5) val = Math.max(val, cuts[0]); else if (val < unseen) val = 0;
      }
      let k = 4; while (k >= 0 && val < cuts[k]) k--;
      const col = unknown ? TONES[4] : k < 0 ? BARE : TONES[k], o = (y * side + x) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
  }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = side;
  tmp.getContext('2d').putImageData(img, 0, 0);

  g.clearRect(0, 0, px, px);
  g.save(); trace(land); g.clip('evenodd'); g.drawImage(tmp, 0, 0, px, px);
  g.fillStyle = '#0a7bd6';
  for (const [x, y, r] of dots) { g.beginPath(); g.arc(x * px / side, y * px / side, r * px / side, 0, 7); g.fill(); }
  g.restore();
  g.lineWidth = px / 256; g.lineJoin = 'round';
  trace(land, true); g.strokeStyle = '#0a2636'; g.stroke();
  if (z >= 3) { trace(borders, true); g.strokeStyle = 'rgba(12,42,59,.45)'; g.stroke(); }
}

const SnowTiles = L.GridLayer.extend({
  createTile(c) {
    const el = document.createElement('canvas');
    el.width = el.height = 256 * Math.min(2, Math.ceil(devicePixelRatio || 1));
    paint(el, c.z, c.x, c.y, el.width);
    return el;
  }
});

function drawTowns() {
  towns.clearLayers();
  const z = map.getZoom(), b = map.getBounds(), s = map.getSize(), taken = [];
  const max = Math.min(45, Math.round(s.x * s.y / 16000));
  if (z < 3) return;
  // keep the start and end of the route clear of town names
  route.eachLayer(l => { if (l.getLatLng) { const p = map.latLngToContainerPoint(l.getLatLng()); taken.push([p.x - 60, p.y - 42, p.x + 60, p.y + 42]); } });
  let shown = 0;
  // summits first when zoomed in, highest first
  const inView = z < 7 ? [] : peaks.filter(p => p.name && b.contains([p.lat, p.lon])).sort((a, c) => c.high - a.high).slice(0, 14);
  for (const p of [...inView, ...places]) {       // places are already biggest first
    if (shown >= max) break;
    if (!b.contains([p.lat, p.lon])) continue;
    const q = map.latLngToContainerPoint([p.lat, p.lon]), label = p.high ? `${p.name} ${tall(p.high)}` : p.name, wide = label.length * 7.4 + 16;
    const box = [q.x - 6, q.y - 12, q.x + wide, q.y + 12];
    if (box[2] > s.x || taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box); shown++;
    const text = document.createElement('span'); text.textContent = label;
    L.marker([p.lat, p.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: p.high ? 'town peak' : 'town', html: text, iconSize: [wide, 16], iconAnchor: [0, 7] }) }).addTo(towns);
  }
}

function drawRoute(hit, road) {
  route.clearLayers();
  const dot = (p, fill) => L.circleMarker(p, { radius: 8, color: '#0c2a3b', weight: 2.5, fillColor: fill, fillOpacity: 1, interactive: false }).addTo(route);
  const label = (p, km, up) => dot(p, '#fff').bindTooltip(far(km, true), { permanent: true, direction: up ? 'top' : 'bottom', offset: [0, up ? -8 : 8], className: 'tag' });
  if (road?.line) {
    const end = [road.lat, road.lon], walk = [road.line.at(-1), end];
    for (const [color, weight] of [['#0c2a3b', 7], ['#ff5a26', 4]]) L.polyline(road.line, { color, weight, interactive: false }).addTo(route);
    if (road.walk > 1) L.polyline(walk, { color: '#0c2a3b', weight: 3, dashArray: '2 7', interactive: false }).addTo(route);
    label(end, road.km, road.lat >= me.lat);
    dot([me.lat, me.lon], '#ff5a26');
    return L.latLngBounds([...road.line, end, [me.lat, me.lon]]);
  }
  if (hit && hit.km) {
    // great circle, kept unbroken across the date line
    const v = (la, lo) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)];
    const A = v(me.lat, me.lon), B = v(hit.lat, hit.lon), w = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))), line = [];
    let last = me.lon;
    for (let k = 0; k <= 40; k++) {
      const t = k / 40, sa = Math.sin((1 - t) * w) / Math.sin(w), sb = Math.sin(t * w) / Math.sin(w), p = A.map((a, j) => a * sa + B[j] * sb);
      let lo = Math.atan2(p[1], p[0]) / RAD;
      while (lo - last > 180) lo -= 360;
      while (lo - last < -180) lo += 360;
      last = lo; line.push([Math.atan2(p[2], Math.hypot(p[0], p[1])) / RAD, lo]);
    }
    L.polyline(line, { color: '#0c2a3b', weight: 7, interactive: false }).addTo(route);
    L.polyline(line, { color: '#ff5a26', weight: 4, interactive: false }).addTo(route);
    label(line[40], hit.km, hit.lat >= me.lat);
    dot([me.lat, me.lon], '#ff5a26');
    return L.latLngBounds(line);
  }
  dot([me.lat, me.lon], '#ff5a26');
  return L.latLngBounds([[me.lat - 2.5, me.lon - 4], [me.lat + 2.5, me.lon + 4]]);
}

function popup(e) {
  const { lat, lng } = e.latlng.wrap(), i = cellAt(lat, lng, 1), box = document.createElement('div');
  const line = (t, tag = 'p') => { const el = document.createElement(tag); el.textContent = t; box.append(el); return el; };
  if (i === null) line('Open water. Pick a spot on land.');
  else {
    const near = nameNear(lat, lng), p = peakAt[i];
    line(near ? near[0].toUpperCase() + near.slice(1) : `${lat.toFixed(1)}, ${lng.toFixed(1)}`, 'b');
    if (fall3 && view < 0) line(fall3.ground[i] >= FALLS[0] * 50 ? `Snowing now, ${fallText(fall3.ground[i] / 50)}` : p >= 0 && fall3.tops[p] >= FALLS[0] * 50 ? 'Snowing now on the tops' : 'Not snowing now');
    line(view < 0 ? (depth(i) >= LYING ? `Around here: ${groundText(i)} lying` : 'Around here: little or none lying') : `Around here: ${pct(chance(view, i))} chance ${onDay(view)}`);
    if (p >= 0) line(`${peaks[p].name || 'Highest top'}, ${tall(peaks[p].high)}: ${view < 0 ? (lyingOnTop(p) ? lyingText(p) : 'none or a dusting') : pct(topLayer(1, view, p)) + ' chance'}`);
    line(`${far(dist(me.lat, me.lon, lat, lng))} from ${me.name} in a straight line`);
    const b = line('Measure from here', 'button');
    b.type = 'button';
    b.onclick = () => { map.closePopup(); setPlace({ lat, lon: lng, name: near ? near.replace(/^near /, '') : 'This spot' }); };
  }
  L.popup({ closeButton: true, autoPanPaddingTopLeft: [10, 10], autoPanPaddingBottomRight: [68, 10] }).setLatLng(e.latlng).setContent(box).openOn(map);
}

/* ---------- panel ---------- */
const lyingText = p => topDepth(p) >= LYING ? roughly(topDepth(p)) : 'snow seen by satellite';

/* ---------- rating ---------- */
const KINDS = ['No snow', 'Wet and thawing', 'Fresh powder', 'Fresh snow', 'Refrozen, likely icy', 'Cold, settled snow', 'Soft, settling snow'];
const FLAKE = '<svg viewBox="0 0 24 24" class="CLS"><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5"/></svg>';
const flakesOf = n => `<span class="flakes" role="img" aria-label="Rated ${n} out of 5">${[1, 2, 3, 4, 5].map(k => FLAKE.replace('CLS', k <= n ? 'on' : 'off')).join('')}</span>`;
/* Snow on mountain p at level 0 (foot), 1 (halfway) or 2 (top), for the current view */
const layer = (row, level, p) => ratings[(row * 3 + level) * peaks.length + p];
function condition(level, p) {
  const b = layer(view < 0 ? 3 : 4 + view, level, p);
  return { score: b >> 4, kind: KINDS[b & 15], depth: uncm(layer(0, level, p)), fresh: uncm(layer(1, level, p)), temp: layer(2, level, p) - 100 };
}
/* The same for ordinary ground at grid point i: null if its depth is unknown */
function onGround(i) {
  if (!ground || (view < 0 && onlySeen[i])) return null;
  const at = row => ground[row * size() + i], b = at(view < 0 ? 2 : 3 + view);
  return { score: b >> 4, kind: KINDS[b & 15], depth: depth(i), fresh: Math.min(uncm(at(0)), depth(i)), temp: at(1) - 100 };
}
/* Rating of a place in the list, or null if it can't be judged */
function scoreOf(c) {
  if (!ratings || view === -2) return null;   // ratings are for snow on the ground
  const r = c.top != null ? condition(2, c.top) : onGround(c.i);
  return r?.score ? r : null;
}
const degrees = t => units === 'us' ? `${Math.round(t * 1.8 + 32)}\u00a0°F` : `${t < 0 ? '−' : ''}${Math.abs(t)}\u00a0°C`;
function drawHeights(shown) {
  const box = $('heights'), flat = shown && shown.top == null, low = flat ? onGround(shown.i) : null, p = shown?.top;
  const safety = 'Rated for the snow, not for safety: fresh snow often raises avalanche danger.';
  box.hidden = !ratings || view === -2 || (flat ? !low : p == null);
  if (box.hidden) return;
  $('hill').className = flat ? 'flat' : '';
  const words = (r, odds) => `${r.kind}${view >= 0 ? `. ${pct(odds).replace('<', '&lt;')} chance of new snow`
    : r.score ? `, ${depthText(r.depth)} deep${r.fresh >= 1 ? `, ${thick(r.fresh)} of it new` : ''}. ${degrees(r.temp)}` : `. ${degrees(r.temp)}`}`;
  if (flat) {
    const at = shown.km ? nameNear(shown.lat, shown.lon) : 'in ' + me.name;
    $('heighthead').textContent = `Snow on the ground${view < 0 ? '' : ', ' + dayName(view, 'long')}`;
    $('levels').innerHTML = `<li><b>${tall(height(shown.i) * 25)}<small>average height</small></b>${flakesOf(low.score)}<span>${words(low, chance(view, shown.i))}</span></li>`;
    $('line').textContent = `This is the ordinary ground ${at || 'there'}, averaged over about 25 km.`;
    return;
  }
  const q = peaks[p], levels = [2, 1, 0].map(l => ({ l, m: q.ground + (q.high - q.ground) * l / 2, ...condition(l, p) }));
  $('heighthead').textContent = `Snow by height${q.name ? ' on ' + q.name : ''}${view < 0 ? '' : ', ' + dayName(view, 'long')}`;
  // snow the satellite sees but the estimate misses
  const missed = view === -1 && !levels[0].score && lyingOnTop(p);
  $('levels').innerHTML = levels.map(r => missed && r.l === 2 ? `<li><b>${tall(r.m)}<small>top</small></b><span></span><span>Snow seen by satellite, depth unknown. ${degrees(r.temp)}</span></li>` : `<li><b>${tall(r.m)}<small>${['foot', 'halfway', 'top'][r.l]}</small></b>${flakesOf(r.score)}<span>${words(r, view < 0 ? 0 : r.l ? topLayer(r.l - 1, view, p) : chance(view, q.cell))}</span></li>`).join('');
  // white down to the lowest height with snow
  const base = levels.filter(r => r.score).at(-1), cut = !base ? 0 : base.l === 0 ? 100 : base.l === 1 ? 66 : 32, shownCut = cut || (missed ? 20 : 0);
  $('peak').innerHTML = `<defs><clipPath id="hillshape"><path d="M52 3 63 22 70 27 84 58 91 66 100 100H0L10 74 19 64 34 32 41 26Z"/></clipPath></defs><g clip-path="url(#hillshape)"><path fill="var(--rock)" d="M0 0h100v100H0z"/><path fill="var(--rock2)" d="M52 0 60 40 54 70 62 100H100V0Z"/>${shownCut ? `<path fill="var(--cap)" d="M0 0H100V${shownCut}L90 ${shownCut - 5} 80 ${shownCut + 3} 69 ${shownCut - 6} 58 ${shownCut + 4} 47 ${shownCut - 5} 36 ${shownCut + 3} 24 ${shownCut - 4} 12 ${shownCut + 3} 0 ${shownCut - 3}Z"/><path fill="var(--cap2)" d="M52 0 60 ${Math.min(40, shownCut)} 58 ${shownCut + 4} 69 ${shownCut - 6} 80 ${shownCut + 3} 90 ${shownCut - 5} 100 ${shownCut}V0Z"/>` : ''}</g>`;
  const below = levels.find(r => r.l === (base ? base.l - 1 : -1));
  $('line').textContent = `${missed ? 'Only patches, too little for a rating.' : !base ? 'No snow at any height.' : base.l === 0 ? 'Snow right down to the foot.' : `The snow starts somewhere between ${tall(below.m)} and ${tall(base.m)}.`} ${safety}`;
}

/* ---------- weather on the page ---------- */
let week = [], weather = .3, flakes = [], falling = 0;

/* 0 to 1: how much snow the big word is about, by depth lying or chance */
function shownSnow(hit) {
  if (!hit) return 0;
  if (view === -2) return hit.rep ? .6 : Math.min(1, .3 + fallOf(hit) / 3);
  if (view >= 0) return (hit.top == null ? chance(view, hit.i) : topLayer(1, view, hit.top)) / 100;
  return Math.min(1, logByte(hit.top == null ? depth(hit.i) : Math.max(1, topDepth(hit.top))) / logByte(150));
}
/* Snow settled on every ledge of the letters: white copies stacked upwards, narrowing as they rise */
function settled(k) {
  if (!k) return 'none';
  const n = 4 + Math.round(k * 5), out = [];
  for (let i = 1; i <= n; i++) { const w = (.0045 * Math.sqrt(1 - i / (n + 1))).toFixed(4), y = (-.0095 * i).toFixed(4); out.push(`-${w}em ${y}em #fff`, `${w}em ${y}em #fff`); }
  return out.join(',');
}
/* The top of the snow is the week: one bump per column, height by chance */
function drawDrift() {
  const svg = $('drift'), W = svg.clientWidth, H = 100;
  if (!W || !week.length) return;
  const box = svg.getBoundingClientRect(), base = H - 14, y = v => base - v * (H - 48);
  const pts = view < 0 ? week.map((v, k) => [W * (k + .5) / week.length, y(v)]) : [...$('days').children].map((b, k) => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2 - box.left, y(week[k])]; });
  const all = [[0, pts[0][1] + 3], ...pts, [W, pts.at(-1)[1] + 3]];
  const line = all.slice(1).map(([x, v], k) => { const [a, b] = all[k], m = (a + x) / 2; return `C${m} ${b} ${m} ${v} ${x} ${v}`; }).join('');
  const at = view < 0 ? null : pts[Math.max(0, days.indexOf(view))];
  // the chosen day is marked by a snow pole, as on mountain roads
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `${!at ? '' : `<g transform="translate(${at[0]} 0)"><rect x="-3.5" y="4" width="7" height="${H}" fill="#ff5a26"/><rect x="-3.5" y="13" width="7" height="7" fill="#fff"/><rect x="-3.5" y="29" width="7" height="7" fill="#fff"/></g>`}<path d="M0 ${H}V${all[0][1]}${line}V${H}Z" fill="var(--bg)"/><path d="M0 ${all[0][1]}${line}" fill="none" stroke="var(--rim)" stroke-width="3"/>`;
}
/* Flakes behind the words, more of them when snow is likely */
const still = matchMedia('(prefers-reduced-motion:reduce)');
function snowfall() {
  const c = $('flakes'), w = c.clientWidth, h = c.clientHeight, k = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
  const want = Math.round(Math.min(150, w * h / 4200) * weather);
  while (flakes.length < want) flakes.push({ x: Math.random(), y: Math.random(), r: .8 + Math.random() ** 2 * 2.8, s: Math.random() * 6.3 });
  flakes.length = want;
  if (!falling) { falling = 1; requestAnimationFrame(fall); }
}
let lastFrame = 0;
function fall(t) {
  const c = $('flakes'), g = c.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), w = c.width / k, h = c.height / k;
  const dt = Math.min(.05, (t - lastFrame) / 1000); lastFrame = t;
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#fff';
  for (const f of flakes) {
    if (!still.matches) { f.y += dt * (14 + f.r * 13) / h; if (f.y > 1.01) { f.y = -.01; f.x = Math.random(); } }
    g.globalAlpha = Math.min(.95, .35 + f.r / 5);
    g.beginPath(); g.arc(f.x * w + Math.sin(t / 1800 + f.s) * 7, f.y * h, f.r, 0, 7); g.fill();
  }
  if (still.matches || onScreen === false) falling = 0; else requestAnimationFrame(fall);
}
// no point snowing where nobody can see it
let onScreen = true;
new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) snowfall(); }).observe($('sky'));

/* Size the big word to fill the line, changing the width of the letters before their height */
function fit() {
  const el = $('far'), row = $('hero'), chars = el.textContent.length;
  const spare = ($('unit').textContent ? $('unit').offsetWidth + 12 : 0) + ($('arrow').hasAttribute('hidden') ? 0 : parseFloat(getComputedStyle($('arrow')).width) * 1.3 + 18);   // room to turn
  el.style.fontStretch = chars <= 2 ? '125%' : chars === 3 ? '112%' : chars === 4 ? '100%' : '72%';
  el.style.fontSize = '100px';
  const px = Math.min(100 * (row.clientWidth - spare - 4) / el.offsetWidth, innerWidth > 820 ? Math.min(230, innerHeight * .27) : 170);
  el.style.fontSize = Math.floor(px) + 'px';
  drawDrift();
  if (snow) snowfall();
}

/* The day the forecast opens on: the first when snow is likely here, or else the first of all */
function forecastDay() {
  const home = cellAt(me.lat, me.lon), here = d => me.top != null ? topLayer(1, d, me.top) : home === null ? 0 : chance(d, home);
  return days.find(d => here(d) >= LIKELY) ?? days[0];
}
/* The three sections, each with its own distance */
function drawViews() {
  const day = view >= 0 ? view : forecastDay();
  const best = { ground: hits.bind(null, LYING), falling: () => ({ best: nearestFalling() }), ahead: hits.bind(null, LIKELY) }, at = { ground: -1, falling: -2, ahead: day };
  for (const b of $('views').children) {
    const v = b.dataset.v, off = v === 'falling' ? !fall3 : v === 'ahead' ? !days.length : false;
    b.disabled = off;
    b.setAttribute('aria-pressed', v === (view === -2 ? 'falling' : view < 0 ? 'ground' : 'ahead'));
    const hit = off ? null : inView(at[v], () => homeFirst(best[v]().best)), f = hit?.km ? split(hit.km) : null;
    // straight-line distances, so left out while measuring by road
    b.lastElementChild.textContent = off ? (v === 'falling' && !fallTried ? '…' : 'No data') : byRoad ? '' : (!hit ? 'None' : !f ? 'Here' : `${f.under ? '<' : ''}${f.text} ${f.unit === 'miles' ? 'mi' : 'km'}`) + (v === 'ahead' ? `, ${dayName(day, 'short')}` : '');
  }
  $('views').hidden = false;
}

function render(refit) {
  if (!me || !snow) return;
  const best = homeFirst(view === -2 ? nearestFalling() : hits(view < 0 ? LYING : LIKELY).best), hit = picked || best;
  const home = cellAt(me.lat, me.lon), own = me.top ?? null, peak = localTop(me);
  const fresh = Date.now() - Date.parse(meta.ground) < 36 * 36e5;
  const hereChance = d => own !== null ? topLayer(1, d, own) : home === null ? null : chance(d, home);
  const depthAt = h => h.top == null ? onlySeen[h.i] ? 'depth unknown' : `${roughly(depth(h.i))} deep` : topDepth(h.top) >= LYING ? `${roughly(topDepth(h.top))} deep` : 'depth unknown';
  const chanceAt = h => { const p = h.top == null ? chance(view, h.i) : topLayer(1, view, h.top); return `${/^(8|11$|18$)/.test(p) ? 'an' : 'a'} ${pct(p)} chance`; };
  const say = h => h.rep ? h.rep.what.toLowerCase() : view === -2 ? `about ${fallText(fallOf(h))}` : view < 0 ? depthAt(h) : chanceAt(h);
  const snowWord = view === -2 ? 'falling snow' : view < 0 ? 'lying snow' : 'likely snow ' + onDay(view);
  const put = (lead, big, unit, what) => { $('lead').textContent = lead; $('far').textContent = big; $('unit').textContent = unit; $('what').textContent = what.replace(/(\d) (m|ft|cm|in|km|miles)\b/g, '$1\u00a0$2'); };

  const canDrive = !!hit?.km, roadState = byRoad && canDrive ? trip() : null;
  const road = roadState ? (picked?.end ? picked : homeCountry() && atHome(roadState)[0] || roadState[0]) : null;
  if (road) fetchLine(road);
  if (!byRoad || !canDrive) stopAsking();
  $('mode').hidden = !canDrive || !ROUTER;
  for (const b of $('mode').children) b.setAttribute('aria-pressed', (b.dataset.m === 'road') === byRoad);

  $('search').value = me.name;
  drawViews();
  $('arrow').toggleAttribute('hidden', !hit || !hit.km);
  if (!hit) put(view < 0 ? 'has snow' : 'can expect snow', 'Nowhere', '', view < 0 ? 'near it on the map.' : `near it ${onDay(view)}.`);
  else if (!hit.km) put(view === -2 ? 'is getting' : view < 0 ? 'has' : 'will probably get', 'Snow', '', view === -2 ? `right now, ${hit.rep ? `${hit.rep.what.toLowerCase()} at ${airportName(hit.rep)}` : say(hit)}.` : view < 0 ? `on the ground, ${depthAt(hit)}.` : `${onDay(view)}, with ${chanceAt(hit)}.`);
  else if (road) {
    const f = split(road.km);
    $('arrow').style.transform = `rotate(${bearing(me.lat, me.lon, road.lat, road.lon)}deg)`;
    put(`${view < 0 ? 'is' : 'will be'} ${f.under ? 'under' : 'about'}`, f.text, f.unit, `by road from ${snowWord}, ${site(road)}, ${say(road)}.`);
  } else {
    const f = split(hit.km), b = bearing(me.lat, me.lon, hit.lat, hit.lon);
    $('arrow').style.transform = `rotate(${b}deg)`;
    put(`${view < 0 ? 'is' : 'will be'} ${f.under ? 'under' : 'about'}`, f.text, f.unit, `from ${snowWord}, ${compass(b)}, ${site(hit)}, ${say(hit)}.`);
  }
  // the other kind of ground, and how sure we are
  const notes = [], shown = road || hit;
  if (hit?.km && !picked && homeCountry() && landOf(hit)) notes.push(`The data shows no ${snowWord} in ${theLand(homeCountry())}, so this is the nearest abroad.`);
  if (roadFailed) notes.push('The road service can’t be reached from here, so this is the straight line.');
  if (byRoad && canDrive && !road) notes.push(roadState === undefined ? 'Working out the roads… Straight line for now.' : 'No road route to snow found, so this is the straight line.');
  if (road) {
    notes.push(`Roughly ${drive(road.secs)} by car in clear conditions${road.ferry ? ', including a ferry or car train' : ''}. Snow and closures can make it far longer, or impossible.`);
    if (road.top != null || road.walk > 10) notes.push(road.walk < 1 ? 'The road runs close to the top.' : `The road ends ${walked(road.walk)} short of the ${road.top != null ? 'top' : 'snow'}.`);
  }
  if (view === -1 && !fresh) notes.push(`Snow depths are from ${dateOf(meta.ground)}.`);
  if (shown?.rep) notes.push(`Reported by the airport at ${clock(shown.rep.time)}.`);
  else if (view === -2) notes.push(`Snowing now by the forecast for ${clock(fall3.from)} to ${clock(fall3.to)}.`);
  if (shown && view === -1 && shown.top != null && peaks[shown.top].sat === false) notes.push(`Estimated from this season’s weather: the satellite hadn’t picked it up on ${dateOf(meta.satellite)}.`);
  $('other').textContent = notes.join(' ');
  $('roadnote').hidden = !byRoad || !canDrive;
  $('drive').hidden = !canDrive || (!!ROUTER && !road && !roadFailed);
  $('straight').textContent = ROUTER ? '' : 'Straight-line distance.';
  $('drivelink').textContent = ROUTER ? 'See the route in Google Maps' : 'See it by road in Google Maps';
  if (!$('drive').hidden) {
    const to = road ? [road.end[1], road.end[0]] : [hit.lat, hit.lon];
    $('drivelink').href = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${me.lat.toFixed(2)},${me.lon.toFixed(2)}&destination=${to.map(v => v.toFixed(4)).join(',')}`;
  }

  // the other nearest places, each one a button
  const rated = shown && scoreOf(shown);
  $('rate').hidden = !rated;
  if (rated) $('rate').innerHTML = `${flakesOf(rated.score)}<span>${rated.kind}</span>`;
  drawHeights(shown);
  // the rest of the picture: ordinary ground beside mountains, and other countries
  const homeland = homeCountry(), everywhere = roadState?.some(c => c.rep) ? roadState.filter(c => !c.rep) : roadState || snowy(), foreign = outside(everywhere), pool = homeland ? atHome(everywhere) : everywhere;
  const inLand = homeland ? ` in ${theLand(homeland)}` : '', afar = !!shown?.km && !!homeland && landOf(shown) !== '';
  const el = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
  const row = (title, c, detail, go, name) => {
    const b = el('button', ''), low = c.top == null, f = split(c.km);
    const place = name || (!c.km ? me.name : !low && peaks[c.top].name ? peaks[c.top].name : nameNear(c.lat, c.lon) || 'remote ground');
    const land = c.km ? landOf(c) : '';
    const num = el('b', !c.km ? 'Here' : (f.under ? '<' : '') + f.text), text = el('span', place[0].toUpperCase() + place.slice(1) + land), mark = name ? null : scoreOf(c);
    if (c.km) num.append(el('i', f.unit));
    b.type = 'button'; text.className = 'say'; text.append(el('small', detail));
    if (mark) text.insertAdjacentHTML('beforeend', flakesOf(mark.score));
    b.append(el('em', title), num, text);
    b.onclick = () => { roadFailed = false; map.closePopup(); go(); if (!name) $('answer').scrollIntoView({ block: 'nearest' }); };
    return b;
  };
  const rows = [];
  const wantLow = shown?.top != null, twin = !shown ? null : pool.find(c => (shown.rep || afar || (c.top == null) === wantLow) && c.km > 1);
  if (twin) rows.push(row(`${view === -2 ? 'Falling' : view < 0 ? 'Lying' : 'Likely'}${afar ? inLand : shown.rep ? ', by the forecast' : wantLow ? ' on lower ground' : ' on a mountain'}${road ? ', by road' : ''}`, twin, say(twin), () => { picked = twin; render(true); }));
  const allFalling = view === -2 ? nearReports() : [], seenFalling = allFalling.filter(r => !homeland || !landOf(r));
  const go = r => () => { const box = L.latLngBounds([[me.lat, me.lon], [r.lat, r.lon]]); map.fitBounds(box, { padding: [70, 90], maxZoom: 8, animate: false }); showReport(r); $('mapwrap').scrollIntoView({ block: 'nearest' }); };
  if (seenFalling.length && !shown?.rep) rows.unshift(row(`Reported by an airport${byRoad ? ', in a straight line' : ''}`, seenFalling[0], reportText(seenFalling[0]), go(seenFalling[0]), airportName(seenFalling[0])));
  $('also').replaceChildren(...rows);
  const reportItem = foreign => r => {
    const li = el('li', ''), b = el('button', ''), f = split(r.km), n = el('b', (f.under ? '<' : '') + f.text), t = el('span', foreign ? country(countryAt(r.lat, r.lon)) : airportName(r));
    n.append(el('i', f.unit === 'miles' ? 'mi' : 'km')); t.append(el('small', foreign ? `${airportName(r)}: ${reportText(r)}` : reportText(r)));
    b.type = 'button'; b.append(n, t); b.onclick = go(r); li.append(b);
    return li;
  };
  $('reporthead').hidden = !seenFalling.length;
  $('reports').replaceChildren(...seenFalling.slice(0, 5).map(reportItem(false)));
  $('noreport').hidden = !allFalling.length || !!seenFalling.length;
  $('noreport').textContent = `No airport${inLand} is reporting snow right now.`;
  drawReports();
  $('sort').hidden = !ratings || view === -2 || !pool.length;
  for (const b of $('sort').children) b.setAttribute('aria-pressed', (b.dataset.s === 'best') === sortBest);
  const same = (a, b) => !!a && !!b && a.top === b.top && a.i === b.i;
  const byBest = sortBest && ratings && view !== -2, list = byBest ? bestList(pool) : shortList(pool);
  if (shown?.km && !shown.rep && !afar && (!byBest || picked) && ![...list, ...foreign].some(c => same(c, shown))) list.push(road || snowy().find(c => same(c, shown)) || shown);
  if (!byBest) list.sort((a, b) => a.km - b.km);
  $('nexthead').textContent = !list.length ? `${view === -2 ? 'No falling snow forecast right now' : view < 0 ? 'No lying snow found' : 'No snow likely'}${inLand}${view < 0 ? '' : ' ' + onDay(view)}` : `${byBest ? 'Top rated snow' : view === -2 ? 'Nearest falling snow' : best && !best.km ? 'More snow nearby' : view < 0 ? 'Nearest lying snow' : 'Nearest snow'}${inLand}${view < 0 ? '' : ' ' + onDay(view)}${road ? ', by road' : ''}`;
  $('nexthead').hidden = false;
  const item = abroad => c => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), d = document.createElement('small');
    const q = c.top != null ? peaks[c.top] : null, near = nearTown(c.lat, c.lon), f = split(c.km), seen = view === -1 ? confirmed(c) : null;
    b.type = 'button'; b.setAttribute('aria-pressed', same(c, shown));
    n.textContent = (f.under ? '<' : '') + f.text;
    const unit = document.createElement('i'); unit.textContent = f.unit === 'miles' ? 'mi' : 'km'; n.append(unit);
    const name = q?.name || (near ? (near.km < 20 ? 'Near ' : 'Towards ') + near.town.name : 'Remote ground');
    t.textContent = abroad ? country(countryAt(c.lat, c.lon)) : name;
    d.textContent = (abroad ? name + ': ' : '') + [q ? `${tall(q.high)} top` : abroad ? 'on the ground' : 'On the ground',
      view === -2 ? fallText(fallOf(c)) : view < 0 ? (q ? lyingText(c.top) : onlySeen[c.i] ? 'snow seen by satellite' : roughly(depth(c.i))) : `${pct(q ? topLayer(1, view, c.top) : chance(view, c.i))} chance`,
      seen === true ? 'seen by satellite' : view === -1 && q ? 'estimated' : ''].filter((x, k, a) => x && !(k === 2 && /satellite/.test(a[1]))).join(', ');
    const mark = scoreOf(c);
    if (mark) t.insertAdjacentHTML('beforeend', flakesOf(mark.score));
    t.append(d); b.append(n, t); li.append(b);
    b.onclick = () => { picked = c; roadFailed = false; map.closePopup(); render(true); $('near').querySelector('.spots [aria-pressed=true]')?.focus({ preventScroll: true });
      $('answer').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
    return li;
  };
  $('next').replaceChildren(...list.map(item(false)));
  $('abroad').replaceChildren(...foreign.map(item(true)));
  // one airport for each other country
  const had = new Set(), farReports = allFalling.filter(r => { const cc = countryAt(r.lat, r.lon); return cc && cc !== homeland && !had.has(cc) && had.add(cc); }).slice(0, 5);
  $('abroadreporthead').hidden = !homeland || !farReports.length;
  $('abroadreports').replaceChildren(...(homeland ? farReports : []).map(reportItem(true)));
  $('outside').hidden = !homeland || (!foreign.length && !farReports.length);
  $('abroadhead').textContent = `Outside ${homeland ? theLand(homeland) : 'your country'}`;
  $('abroadnote').textContent = !foreign.length ? '' : `The nearest ${view === -2 ? 'falling snow by the forecast' : view < 0 ? 'lying snow' : 'likely snow ' + onDay(view)} in other countries${road ? ', by road' : ''}`;

  $('dayhead').textContent = view < 0 ? '' : `The chance of new snow ${own !== null ? 'on' : 'in'} ${me.name}`;
  // surer days are set heavier
  const tab = (v, name, value, p) => `<button type="button" data-v="${v}" aria-pressed="${v === view}">${name}<b style="font-weight:${250 + Math.round(p * 6.5)}; font-stretch:78%">${value}</b></button>`;
  $('days').style.setProperty('--n', days.length);
  $('days').innerHTML = view < 0 ? '' : days.map(d => { const p = hereChance(d); return tab(d, dayName(d, 'short'), p === null ? '–' : pct(p).replace('<', '&lt;'), p || 0); }).join('');

  // the drift: each day's chance in the forecast, otherwise just a snowy edge
  week = view < 0 ? [.1, .3, .16, .42, .2] : days.map(d => (hereChance(d) || 0) / 100);
  const onHand = shownSnow(hit);
  $('far').style.setProperty('text-shadow', settled(onHand));
  weather = view === -2 ? .9 : view < 0 ? .35 : .15 + 1.1 * (hereChance(view) || 0) / 100;
  drawDrift(); snowfall();

  // distance to deeper, or surer, snow
  const steps = (view === -2 ? [.2, 1, 2, 4] : view < 0 ? (units === 'us' ? [1, 12.7, 25.4, 61] : [1, 10, 30, 60]) : [30, 50, 70, 90])
    .map(v => [view < 0 ? (v === (view === -2 ? .2 : 1) ? 'Any' : thick(v) + '+') : v + '%+', hits(v).best]);
  const most = Math.max(1, ...steps.map(([, h]) => h ? h.km : 0));
  $('barhead').textContent = view === -2 ? 'How far to heavier snowfall' : view < 0 ? 'How far to deeper snow' : `How far to surer snow ${onDay(view)}`;
  if (byRoad) $('barhead').textContent += ', in a straight line';
  $('bars').innerHTML = steps.map(([name, h]) => `<div class="bar"><span>${name}</span><i style="width:${h ? h.km / most * 100 : 0}%"></i><span>${!h ? 'None' : h.km ? far(h.km, true).replace('Under ', '&lt;') : 'Here'}</span></div>`).join('');

  // low ground beside the local summit
  const span = (a, b) => { const lo = uncm(a), hi = uncm(b), t = x => thick(x).split(' ')[0]; return t(lo) === t(hi) ? thick(hi) : `${t(lo)}–${thick(hi)}`; };
  $('herehead').textContent = own !== null ? 'Ground below' : me.name;
  $('tophead').textContent = peak === null ? 'Tops' : `${peaks[peak].name || 'Highest top nearby'}, ${tall(peaks[peak].high)}`;
  $('week').innerHTML = days.map(d => `<tr><td>${dayName(d, 'short')}</td>`
    + (home === null ? '<td>–</td><td>–</td>' : `<td><b>${pct(chance(d, home)).replace('<', '&lt;')}</b></td><td>${amounts ? span(amount(0, d, home), amount(1, d, home)) : '…'}</td>`)
    + (peak === null ? '<td>–</td><td>–</td>' : `<td><b>${pct(topLayer(1, d, peak)).replace('<', '&lt;')}</b></td><td>${span(topLayer(2, d, peak), topLayer(3, d, peak))}</td>`) + '</tr>').join('');
  $('onecm').textContent = units === 'us' ? '0.4 in (1 cm)' : '1 cm';
  $('stamp').textContent = `Forecast made ${dateOf(meta.run)}, ${meta.run.slice(11, 16)} UTC. Snow depth on low ground: ${dateOf(meta.ground)}, ${meta.ground.slice(11, 16)} UTC. Satellite map: ${dateOf(meta.satellite)}.`;

  const cuts = view === -2 ? FALLS.map(c => units === 'us' ? (c / 2.54).toFixed(1) : c) : view < 0 ? DEEP.map(c => units === 'us' ? Math.max(1, Math.round(c / 2.54)) : c) : CHANCE;
  if (view === -1 && units === 'us') cuts[0] = '½';
  $('legend').innerHTML = `${view === -2 ? `Snowing now, ${units === 'us' ? 'inches' : 'cm'} in 3 hours` : view < 0 ? `Snow lying, ${units === 'us' ? 'inches' : 'cm'}, tops included` : `Chance of snow ${onDay(view)}, tops included`}<div>${[['0', BARE], ...cuts.map((c, k) => [c, TONES[k]])].map(([t, c]) => `<span><i style="background:rgb(${c})"></i>${t}${view < 0 ? '' : '%'}</span>`).join('')}</div>${view === -1 && fall3 ? '<p><i></i>Snowing now, by the forecast</p>' : ''}${view < 0 && reports.length ? `<p>${FLAKE.replace('CLS', 'key')}Snow reported by an airport</p>` : ''}`;

  const box = drawRoute(road || hit, road);
  for (const c of list) if (!same(c, shown)) L.circleMarker([c.lat, c.lon], { radius: 5, color: '#0c2a3b', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(route);
  if (refit) map.fitBounds(box, { paddingTopLeft: [56, 72], paddingBottomRight: [56, 104], maxZoom: 7, animate: fitted });
  fitted = true;
  drawTowns();
  fit();
}

const expired = () => days.length ? '' : `This forecast ran out on ${dateOf(meta.days.at(-1))}. The snow map needs updating.`;
function setPlace(p, note = '') {
  me = p; picked = null; roadFailed = false; store.set('place', p);
  if (me.top != null && !peaks[me.top]) me.top = null;
  if (view >= 0 && !dayPicked) { view = forecastDay(); tiles.redraw(); }
  $('note').textContent = note || expired();
  render(true);
}

/* ---------- search ---------- */
let found = [], pick = -1, byHeight = [];
const country = (() => { try { const n = new Intl.DisplayNames(['en'], { type: 'region' }); return c => { try { return n.of(c); } catch { return c; } }; } catch { return c => c; } })();
function closeList() { $('matches').hidden = true; pick = -1; $('search').setAttribute('aria-expanded', 'false'); $('search').removeAttribute('aria-activedescendant'); }
function showList() {
  const q = fold($('search').value), list = $('matches');
  found = [];
  if (q.length > 1) {
    const match = (list, max) => { const out = []; for (const p of list) if ((p.key ??= fold(p.name)).startsWith(q)) { out.push(p); if (out.length === max) break; } return out; };
    const towns = match(places, 6), hills = match(byHeight, 200)
      // of several with the same name, the one nearest the current place comes first
      .sort((a, b) => (b.key === q) - (a.key === q) || (a.key === q && me ? dist(me.lat, me.lon, a.lat, a.lon) - dist(me.lat, me.lon, b.lat, b.lon) : b.high - a.high)).slice(0, 6);
    found = [...towns.slice(0, Math.max(4, 6 - hills.length)), ...hills].slice(0, 6);
    if (hills.length && !towns.some(t => t.key === q)) found.sort((a, b) => (b.key === q) - (a.key === q));
  }
  pick = found.length ? 0 : -1;
  list.replaceChildren(...(found.length ? found : [null]).map((p, k) => {
    const li = document.createElement('li');
    if (!p) { li.textContent = places.length ? 'Nothing by that name. Try a bigger place nearby, or click the map.' : 'Loading names…'; return li; }
    li.id = 'm' + k; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', k === pick);
    const small = document.createElement('small'); small.textContent = p.high ? `Mountain, ${tall(p.high)}, ${nameNear(p.lat, p.lon)}` : [p.region, country(p.cc)].filter(Boolean).join(', ');
    li.append(p.name, small);
    li.onpointerdown = e => { e.preventDefault(); choose(p); };
    return li;
  }));
  list.hidden = q.length < 2;
  $('search').setAttribute('aria-expanded', !list.hidden);
  mark();
}
function mark() {
  [...$('matches').children].forEach((li, k) => li.setAttribute('aria-selected', k === pick));
  if (pick >= 0) $('search').setAttribute('aria-activedescendant', 'm' + pick); else $('search').removeAttribute('aria-activedescendant');
}
function choose(p) { closeList(); $('search').blur(); setPlace({ lat: p.lat, lon: p.lon, name: p.name, ...(p.cc && { cc: p.cc }), ...(p.high && { top: p.id }) }); }

$('search').onfocus = e => e.target.select();
$('search').oninput = showList;
$('search').onblur = () => { closeList(); if (me) $('search').value = me.name; };
$('search').onkeydown = e => {
  if (e.key === 'Escape') return closeList();
  if ($('matches').hidden || !found.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; mark(); }
  if (e.key === 'Enter') { e.preventDefault(); choose(found[pick]); }
};

/* Where the visitor is, or null if they or their browser say no */
const whereabouts = () => new Promise(done => {
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition(p => done(p.coords), () => done(null), { timeout: 12000, maximumAge: 6e5 });
});
function goTo(c) {
  const near = nameNear(c.latitude, c.longitude);
  // two decimals is about 1 km: plenty for this, and nothing more exact is kept
  setPlace({ lat: +c.latitude.toFixed(2), lon: +c.longitude.toFixed(2), name: near.startsWith('near ') ? near.slice(5) : 'Your location' });
}
$('locate').onclick = async () => {
  $('note').textContent = 'Finding you…';
  const c = await whereabouts();
  if (c && places) goTo(c);
  else $('note').textContent = 'Your browser didn’t share a location. Search for a town, or click the map.';
};
/* Asked for as the page opens. Until there is an answer, or if it is no, the last or likeliest place stays */
async function useAnswer(asked) {
  const place = me, note = $('note').textContent;
  $('note').textContent = 'Share your location to see the snow nearest you.';
  const c = await asked;
  if (me !== place) return;                        // they chose somewhere meanwhile
  if (c && document.activeElement !== $('search')) goTo(c); else $('note').textContent = note;
}
$('days').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  view = +b.dataset.v; dayPicked = true; picked = null; roadFailed = false; map.closePopup(); tiles.redraw(); render(true);
  $('days').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
};
$('views').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const v = b.dataset.v;
  if (v === 'ahead' && view >= 0) return;
  view = v === 'ground' ? -1 : v === 'falling' ? -2 : forecastDay();
  dayPicked = false; picked = null; roadFailed = false; map.closePopup(); tiles.redraw(); render(true);
};
$('mode').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  byRoad = b.dataset.m === 'road'; picked = null; roadFailed = false; map.closePopup(); render(true);
};
$('sort').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  sortBest = b.dataset.s === 'best'; render();
};
$('units').onchange = e => { units = e.target.value; store.set('units', units); map?.closePopup(); render(); };

/* ---------- start ---------- */
async function load(name) {
  const r = await fetch('data/' + name);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const b = new Uint8Array(await r.arrayBuffer());
  return unzip(b);
}
async function unzip(b) {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;      // the host already unzipped it
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const text = async name => new TextDecoder().decode(await load(name));

function firstPlace() {
  const saved = store.get('place');
  if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon) && saved.name) return setPlace(saved);
  const city = fold((Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '));
  const p = places.find(p => fold(p.name) === city);
  if (p) setPlace({ lat: p.lat, lon: p.lon, name: p.name, ...(p.cc && { cc: p.cc }) }, `Showing ${p.name}, guessed from your time zone.`);
  else setPlace({ lat: 51.51, lon: -0.13, name: 'London' }, 'Showing London. Search for your own town.');
  try { localStorage.removeItem('snow-place'); } catch { /* a guess is not a choice */ }
}

async function start() {
  const asked = whereabouts();
  const lang = navigator.language || '';
  units = store.get('units') || (/-US$/.test(lang) ? 'us' : /-GB$/.test(lang) ? 'mi' : 'km');
  $('units').value = units;
  try {
    const towns = text('places.bin');
    towns.catch(() => {});
    let outline, summits, where;
    [meta, snow, outline, tops, terrain, seen, summits, where] = await Promise.all([text('meta.json').then(JSON.parse), load('snow.bin'), text('map.json').then(JSON.parse),
      load('tops.bin'), load('terrain.bin'), load('seen.bin'), text('peaks.bin'), load('countries.bin')]);
    const cut = where.indexOf(10);
    codes = new TextDecoder().decode(where.subarray(0, cut)).split('\t'); lands = where.subarray(cut + 1);
    if (lands.length !== 1500 * 3600) throw new Error('countries.bin is the wrong size');
    if (snow.length !== size() * (2 + meta.days.length)) throw new Error('snow.bin does not match meta.json');
    peakAt = new Int32Array(size()).fill(-1);
    peaks = summits.split('\n').map((l, id) => {
      const [cell, lat, lon, high, ground, name] = l.split('\t');
      peakAt[cell] = id;
      return { id, cell: +cell, lat: +lat, lon: +lon, high: +high, ground: +ground, name };
    });
    if (tops.length !== peaks.length * (1 + 4 * meta.days.length)) throw new Error('tops.bin does not match peaks.bin');
    for (const p of peaks) p.sat = satellite(p.lat, p.lon);
    // flat squares where the satellite sees snow that the 25 km average misses
    onlySeen = new Uint8Array(size());
    for (let i = 0; i < size() / 2; i++) {
      if (snow[i] === SEA || peakAt[i] >= 0 || snow[size() + i] >= logByte(LYING)) continue;
      const r = Math.floor(i / meta.cols) * 5, c = (i % meta.cols) * 5;
      let n = 0;
      for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) if (r + y >= 0 && r + y < 1800) n += seenAt(r + y, c + x);
      if (n >= 5) { onlySeen[i] = 1; snow[size() + i] = logByte(LYING); }
    }
    byHeight = peaks.filter(p => p.name).sort((a, b) => b.high - a.high);
    land = outline.land.map(shape); borders = outline.borders.map(shape);
    places = (await towns).split('\n').map(l => { const [name, cc, region, lat, lon] = l.split('\t'); return { name, cc, region, lat: +lat, lon: +lon }; });
  } catch (e) {
    console.error(e);
    $('lead').textContent = 'The map didn’t load';
    $('far').textContent = 'Sorry';
    $('what').textContent = location.protocol === 'file:' ? 'This page needs a web server. See the README.' : 'Check your connection and reload the page.';
    return;
  }
  $('runs').textContent = meta.members;
  $('tops').textContent = peaks.length.toLocaleString('en-GB');
  new ResizeObserver(fit).observe($('panel').offsetWidth ? $('panel') : $('answer'));
  document.fonts?.ready.then(fit);
  days = meta.days.map((d, i) => i).filter(i => meta.days[i] >= localToday());

  map = L.map('map', { minZoom: 2, maxZoom: 9, attributionControl: false, zoomControl: false, maxBounds: [[-85, -540], [85, 540]], worldCopyJump: true }).setView([54, -2], 5);
  L.control.zoom({ position: 'topright' }).addTo(map);
  tiles = new SnowTiles({ minZoom: 2, maxZoom: 9 }).addTo(map);
  towns = L.layerGroup().addTo(map); route = L.layerGroup().addTo(map); reportDots = L.layerGroup().addTo(map);
  map.on('moveend resize', drawTowns); map.on('click', popup);
  firstPlace();
  if (!days.length) $('note').textContent = expired();
  useAnswer(asked);

  load('falling.bin').then(f => { fall3 = pickFall(f); if (fall3) tiles.redraw(); }).catch(e => console.warn('falling:', e)).then(() => { fallTried = true; render(); });
  Promise.all([load('ratings.bin'), load('ground.bin')]).then(([r, g]) => {
    if (r.length === peaks.length * 3 * (4 + meta.days.length) && g.length === size() * (3 + meta.days.length)) { ratings = r; ground = g; render(); }
  }).catch(e => console.warn('ratings:', e));
  // live reports: asked for again every five minutes while the page is being looked at
  getReports().then(none => { if (!none) setInterval(() => { if (!document.hidden) getReports(); }, 3e5); });
  const extra = await load('amounts.bin').catch(() => null);
  if (extra && extra.length === size() * 2 * meta.days.length) { amounts = extra; render(); }
}
start();
}
