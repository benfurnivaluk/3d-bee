{
const $ = id => document.getElementById(id);
const RAD = Math.PI / 180, SEA = 255;
const LIKELY = 50;                       // % of forecast runs that counts as "likely"
const LYING = 1;                         // cm that counts as snow on low ground
const UNSEEN = 20;                       // cm a top needs when the satellite sees bare ground
const SOUTH = 5;                         // cm a top needs where there is no satellite map
/* Map colours, the same rock, ice and ink as the panel: bare ground, then five steps of snow */
const PALETTES = {
  light: { bare: [101, 146, 172], tones: [[200, 221, 232], [221, 234, 241], [236, 244, 248], [247, 251, 253], [255, 255, 255]], odds: [[122, 163, 186], [152, 186, 204], [222, 235, 242], [240, 247, 250], [255, 255, 255]], deep: [[196, 218, 230], [225, 237, 244], [255, 255, 255], [184, 167, 238], [112, 78, 206]], shade: [12, 42, 59], drift: [96, 150, 182], coast: '#0c2a3b', border: 'rgba(12,42,59,.5)', river: 'rgba(28,88,122,.6)' },
  dark: { bare: [43, 79, 99], tones: [[150, 183, 201], [186, 209, 221], [214, 229, 237], [237, 244, 248], [255, 255, 255]], odds: [[62, 100, 121], [88, 126, 147], [190, 212, 223], [225, 237, 243], [255, 255, 255]], deep: [[146, 180, 199], [198, 217, 228], [255, 255, 255], [176, 156, 238], [124, 88, 222]], shade: [4, 18, 28], drift: [70, 120, 150], coast: '#04121c', border: 'rgba(4,18,28,.6)', river: 'rgba(11,40,58,.7)' }
};
const isDark = matchMedia('(prefers-color-scheme: dark)');
const WHITE = [255, 255, 255];
/* For the forecast, only likely snow (50% or more) is near white. For depth, 15 cm is white and the deepest snow is violet */
const palette = () => { const p = themed(); return depthDay() || view === -1 ? { ...p, tones: p.deep } : view >= 0 ? { ...p, tones: p.odds } : p; };
const themed = () => PALETTES[document.documentElement.dataset.theme || (isDark.matches ? 'dark' : 'light')] || PALETTES.light;
const FALLS = [.2, .5, 1, 2, 4];         // cm in three hours; the first counts as snowing
const CHANCE = [10, 30, 50, 70, 90], DEEP = [1, 5, 15, 40, 100];

let meta, snow, tops, ratings, ground, fall3 = null, onlySeen, terrain, relief = null, squares = '', seen, amounts, hours = null, land = [], borders = [], places = [], peaks = [], peakAt;
let days = [];                           // indexes of forecast days that are not over
let me = null, view = -1;                // view: -2 = snowing now, -1 = lying now, otherwise a forecast day
let units = 'km';
let byDepth = false;                     // on a forecast day, colour the map by the snow lying that night, not the chance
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
/* Air temperature: a file for the current three hours, and one for each day with its low and its high */
const airs = new Map();
const airName = v => v < 0 ? (fall3 ? `now${fall3.step}` : null) : `day${v}`;
/* The file for a view, fetched the first time it is wanted: null until then, or if there is none */
function airFor(v) {
  const name = airName(v);
  if (!name) return null;
  if (!airs.has(name)) {
    airs.set(name, null);
    const job = load(`air/${name}.bin`).then(q => { if (q.length !== size() * (v < 0 ? 1 : 2)) throw new Error('wrong size'); airs.set(name, unroll(q, meta.cols)); }).catch(e => console.warn('temperature:', e));
    airs.set(name + ' job', job.then(() => { if (view === v || (v < 0 && view < 0)) render(); }));
  }
  return airs.get(name);
}
const airReady = v => { airFor(v); return airs.get(airName(v) + ' job') || Promise.resolve(); };
/* Snow lying at the end of a day, fetched when a spot is first tapped: null until then, or if there is none.
   Twice over: starting from today's snow, then from bare ground. Each has the ground, halfway up and the tops */
const aheads = new Map();
function aheadReady(d) {
  if (d >= 0 && !aheads.has(d + ' job')) aheads.set(d + ' job', load(`lying/day${d}.bin`).then(q => { if (q.length !== (size() + 2 * peaks.length) * 2) throw new Error('wrong size'); aheads.set(d, q); }).catch(e => console.warn('lying:', e)));
  return aheads.get(d + ' job');
}
const depthDay = () => byDepth && view >= 0 && aheads.has(view);
const spotReady = v => Promise.race([Promise.all([airReady(v), aheadReady(v)]), new Promise(r => setTimeout(r, 4000))]);
/* Degrees C in view v at a place h metres high, or null: [now], or [low, high] for a day.
   Air is taken to cool by 6.5 degrees for every 1,000 m, as it is for the snow */
function airAt(lat, lon, h, v) {
  const q = airFor(v);
  if (!q) return null;
  const y = Math.max(0, Math.min(meta.rows - 1.001, (meta.north - lat) / meta.step)), x = ((lon + 540) % 360 - 180 - meta.west) / meta.step, r = Math.floor(y), c = Math.floor(x);
  return (v < 0 ? [0] : [0, size()]).map(off => {
    let sum = 0, all = 0;
    for (const [i, w] of [[r * meta.cols + c % meta.cols, (1 - y + r) * (1 - x + c)], [r * meta.cols + (c + 1) % meta.cols, (1 - y + r) * (x - c)], [(r + 1) * meta.cols + c % meta.cols, (y - r) * (1 - x + c)], [(r + 1) * meta.cols + (c + 1) % meta.cols, (y - r) * (x - c)]]) {
      if (!q[off + i]) continue;                       // open sea
      const z = snow[i] === SEA ? 0 : snow[i] * 25;
      sum += w * (q[off + i] - 100 - .0065 * (h - z)); all += w;
    }
    return all ? sum / all : NaN;
  });
}
const airText = t => !t || t.some(Number.isNaN) ? '' : t.length === 1 ? degrees(Math.round(t[0])) : `${degrees(Math.round(t[0])).replace(/\u00a0.*/, '')} to ${degrees(Math.round(t[1]))}`;
const thickFall = cm => units === 'us' ? Math.max(.1, cm / 2.54).toFixed(1) + '\u00a0in' : cm.toFixed(1) + '\u00a0cm';
const fallText = cm => `${units === 'us' ? Math.max(.1, cm / 2.54).toFixed(1) + '\u00a0in' : cm.toFixed(1) + '\u00a0cm'} over 3 hours`;
async function getFall() {
  const at = await about(), k = Math.floor((Date.now() - Date.parse(at.ground)) / 108e5);
  if (!(k >= 0 && k < at.falling)) return null;
  const f = await load(`falling/now${k}.bin`), squares = at.rows * at.cols, from = new Date(Date.parse(at.ground) + k * 108e5);
  if (f.length !== squares + at.peaks) throw new Error('wrong size');
  return { step: k, ground: f.subarray(0, squares), tops: f.subarray(squares), from, to: new Date(+from + 108e5) };
}
/* ---------- rain and snow through the day, in the UK and Ireland ----------
   hourly.bin: the squares' numbers and the summits' numbers, then rain (mm) and snow (cm) for each step and place, as 20 times the square root */
let steps = null;
async function getHourly() {
  const h = meta.hourly;
  if (!h) return;
  const raw = await load('hourly.bin'), n = h.squares + h.summits, many = h.days.reduce((s, d) => s + d[2], 0);
  if (raw.length !== n * (4 + 2 * many)) throw new Error('wrong size');
  const ids = new DataView(raw.buffer, raw.byteOffset), at = new Map();
  for (let k = 0; k < n; k++) at.set((k < h.squares ? 'c' : 'p') + ids.getUint32(4 * k, true), k);
  const amount = (kind, step, k) => (raw[4 * n + (kind * many + step) * n + k] / 20) ** 2;
  steps = (d, own, home) => {
    const k = at.get(own !== null ? 'p' + own : 'c' + home), [first, size, count] = h.days[d], skip = h.days.slice(0, d).reduce((s, x) => s + x[2], 0);
    if (k === undefined) return null;
    const start = Date.parse(meta.days[d] + 'T00:00Z');
    return { size, list: Array.from({ length: count }, (_, j) => ({ slot: first / size + j, from: new Date(start + (first + j * size) * 36e5), to: new Date(start + (first + (j + 1) * size) * 36e5), rain: amount(0, skip + j, k), snow: amount(1, skip + j, k) })) };
  };
}
const hourWord = t => { const o = oclock(t), s = o.n + o.half; return s === '12am' ? 'midnight' : s === '12pm' ? 'noon' : s; };
function wetText(rain, snow) {
  const us = units === 'us', say = (v, unit, small) => `${v < small ? 'under ' + small : v >= 10 ? Math.round(v) : +v.toFixed(small < .1 ? 2 : 1)}\u00a0${unit}`;
  const r = rain >= .1 && say(us ? rain / 25.4 : rain, us ? 'in' : 'mm', us ? .01 : .1) + ' of rain', s = snow >= .1 && say(us ? snow / 2.54 : snow, us ? 'in' : 'cm', .1) + ' of snow';
  return [r, s].filter(Boolean).join(' and ') || 'dry';
}
let slots = [], slot = -1;
function drawHourly(own, home) {
  const day = view >= 0 && steps ? steps(view, own, home) : null;
  $('hourly').hidden = !day;
  if (!day) return;
  slots = day.list; slot = -1;
  const us = units === 'us', most = Math.max(...slots.map(s => s.rain + s.snow)), top = [2, 4, 6, 10, 15, 20, 30, 50, 100, 200].find(v => v >= most) || most;
  const wet = wetText(slots.reduce((s, x) => s + x.rain, 0), slots.reduce((s, x) => s + x.snow, 0)) !== 'dry';
  $('hourhead').textContent = `${dayName(view, 'long')} ${day.size === 1 ? 'by the hour' : `in ${day.size}-hour steps`}`;
  document.querySelector('.rainunit').textContent = us ? 'in' : 'mm'; document.querySelector('.snowunit').textContent = us ? 'in' : 'cm';
  for (const id of ['hourplot', 'hourticks', 'hournote']) $(id).hidden = !wet;
  $('hourly').classList.toggle('dry', !wet);
  // 1 mm of rain is 1 cm of snow when it falls as snow, so both can stand on one scale. Not so in inches: no number then
  $('hourplot').style.setProperty('--n', 24 / day.size); $('hourplot').dataset.top = us ? '' : top;
  $('hourplot').innerHTML = slots.map((s, k) => `<div data-k="${k}" style="grid-column:${s.slot + 1}"${s.to <= new Date() ? ' class="past"' : ''}>${[['snow', s.snow], ['rain', s.rain]].map(([kind, v]) => v < .05 ? '' : `<i class="${kind}" style="height:${(v / top * 100).toFixed(1)}%"></i>`).join('')}</div>`).join('');
  const from = Date.parse(meta.days[view] + 'T00:00Z');
  $('hourticks').innerHTML = [0, 6, 12, 18, 24].map(h => `<span style="left:${h / .24}%">${hourWord(new Date(from + h * 36e5))}</span>`).join('');
  readHour(-1);
}
/* What falls in one step, or in the whole day */
function readHour(k) {
  slot = k;
  for (const el of $('hourplot').children) el.classList.toggle('on', +el.dataset.k === k);
  const s = slots[k], sum = kind => slots.reduce((t, x) => t + x[kind], 0), late = slots[0].from.getTime() > Date.parse(meta.days[view] + 'T00:00Z');
  const all = wetText(sum('rain'), sum('snow'));
  $('hourread').textContent = s ? `${cap(hourWord(s.from))} to ${hourWord(s.to)}: ${wetText(s.rain, s.snow)}` : all === 'dry' ? 'No rain or snow forecast' : `${late ? `From ${hourWord(slots[0].from)}` : 'All day'}: ${all}`;
}
{
  const plot = $('hourplot'), pickAt = e => { const r = plot.getBoundingClientRect(), n = +plot.style.getPropertyValue('--n'), at = Math.floor((e.clientX - r.left) / r.width * n); readHour(slots.findIndex(s => s.slot === at)); };
  plot.onpointermove = plot.onpointerdown = pickAt;
  plot.onpointerleave = e => { if (e.pointerType === 'mouse') readHour(-1); };
  plot.onblur = () => readHour(-1);
  plot.onkeydown = e => {
    if (e.key === 'Escape') return readHour(-1);
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    e.preventDefault(); readHour(slot < 0 ? (by > 0 ? 0 : slots.length - 1) : Math.max(0, Math.min(slots.length - 1, slot + by)));
  };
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
  L.popup({ closeButton: true, offset: [0, -8], autoPanPaddingTopLeft: [10, 62], autoPanPaddingBottomRight: [68, 10] }).setLatLng([r.lat, r.lon]).setContent(box).openOn(map);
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
/* The nearest town to snow on a named mountain or at an airport. Elsewhere the place is already named after its town */
function townBy(c) {
  const n = c.rep || c.top != null && peaks[c.top].name ? nearTown(c.lat, c.lon) : null;
  if (!n) return null;
  const miles = units !== 'km', d = Math.max(1, Math.round(miles ? n.km / 1.609344 : n.km));     // a summit's place is exact, so to the nearest mile
  return { name: n.town.name, far: `${d} ${miles ? d === 1 ? 'mile' : 'miles' : 'km'}` };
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
/* An outline that crosses the date line (Russia, Fiji) jumps to the far side of the map. Follow it straight on instead,
   and add a copy one world along, so that both edges of the map have their part. Antarctica goes round the pole: left alone */
function whole(points) {
  if (points.some(p => p[0] < -60) || !points.some((p, k) => k && Math.abs(p[1] - points[k - 1][1]) > 180)) return [points];
  let turn = 0;
  const on = points.map(([la, lo], k) => { if (k) { const d = lo - points[k - 1][1]; turn += d > 180 ? -360 : d < -180 ? 360 : 0; } return [la, lo + turn]; });
  const across = on.some(p => p[1] > 180) ? -360 : 360;
  return [on, on.map(([la, lo]) => [la, lo + across])];
}
function shape(points) {
  const xy = new Float64Array(points.length * 2), box = [9, 9, -9, -9];
  points.forEach((p, k) => {
    const [x, y] = project(p);
    xy[2 * k] = x; xy[2 * k + 1] = y;
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  });
  return { xy, box };
}

/* ---------- close-up map ----------
   Heights every 2 km, coasts, lakes, rivers and villages, one file for each 10 degree square */
const CLOSE = 6;                         // zoom at which the close-up files are used
const METRES = Float32Array.from({ length: 256 }, (_, q) => q * q * .137);
const unroll = (q, side) => { for (let i = 0; i < q.length; i++) if (i % side) q[i] += q[i - 1]; return q; };
const opened = new Map();
let relabel = 0;                         // villages come with the files, so names are drawn again
/* A square's file, or null where there is no land or it can't be fetched */
function square(r, c) {
  const key = `${r}_${c = (c % 36 + 36) % 36}`;
  if (r < 0 || r > 14 || squares[r * 36 + c] !== '1') return Promise.resolve(null);
  let got = opened.get(key);
  if (got) { opened.delete(key); opened.set(key, got); return got.job; }     // most recently used last
  got = { sq: null };
  got.job = load(`detail/${key}.bin`).then(raw => { clearTimeout(relabel); relabel = setTimeout(drawTowns, 60); return got.sq = readSquare(raw, r, c); }).catch(e => { console.warn('close-up map:', e); setTimeout(() => opened.delete(key), 2e4); return null; });
  opened.set(key, got);
  if (opened.size > 40) opened.delete(opened.keys().next().value);
  return got.job;
}
function readSquare(raw, r, c) {
  const end = raw.length - 4, words = new DataView(raw.buffer, raw.byteOffset + end).getUint32(0, true);
  const n = new Uint16Array(raw.slice(360000, end - words).buffer), kinds = [[], [], [], [], []];
  for (let k = 0; k < n.length;) {
    const kind = n[k], count = n[k + 1], pts = [];
    k += 2;
    for (let j = 0; j < count; j++, k += 2) pts.push([91 - r * 10 - n[k + 1] * 12 / 65535, c * 10 - 181 + n[k] * 12 / 65535]);
    kinds[kind].push(shape(pts));
  }
  const text = new TextDecoder().decode(raw.subarray(end - words, end));
  return { q: unroll(raw.slice(0, 360000), 600), kinds, villages: text ? text.split('\n').map(l => { const [name, lat, lon] = l.split('\t'); return { name, lat: +lat, lon: +lon }; }) : [] };
}
const squareAt = (lat, lon) => square(Math.floor((90 - lat) / 10), Math.floor((lon + 180) / 10));
const inside = (rings, lat, lon) => {
  const [x, y] = project([lat, lon]); let odd = false;
  for (const { xy, box } of rings) {
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
    for (let k = 0, j = xy.length - 2; k < xy.length; j = k, k += 2) if (xy[k + 1] > y !== xy[j + 1] > y && x < (xy[j] - xy[k]) * (y - xy[k + 1]) / (xy[j + 1] - xy[k + 1]) + xy[k]) odd = !odd;
  }
  return odd;
};
/* Height of the ground in metres: from the close-up file if there is one, otherwise a 10 km average */
function groundHeight(sq, lat, lon) {
  const n = sq ? 60 : 10, q = sq ? sq.q : relief;
  if (!q) return null;
  const y = (90 - lat) * n - .5, x = (lon + 180) * n - .5, r0 = sq ? Math.floor((90 - lat) / 10) * 600 : 0, c0 = sq ? Math.floor((lon + 180) / 10) * 600 : 0, w = sq ? 600 : 3600, h = sq ? 600 : 1500;
  const at = (r, c) => METRES[q[Math.max(0, Math.min(h - 1, r - r0)) * w + Math.max(0, Math.min(w - 1, c - c0))]];
  const r = Math.floor(y), c = Math.floor(x), v = y - r, u = x - c;
  return (at(r, c) * (1 - u) + at(r, c + 1) * u) * (1 - v) + (at(r + 1, c) * (1 - u) + at(r + 1, c + 1) * u) * v;
}

/* How far up its mountain h is, from the average ground (0) to the summit (1) */
const climb = (p, h) => Math.max(0, Math.min(1, (h - peaks[p].ground) / (peaks[p].high - peaks[p].ground)));
/* The stored value at grid point i for ground h metres high, in view v, or { day, bare } for the snow lying at the end of a day */
function cellValue(i, h, v) {
  const p = peakAt[i];
  if (v.day !== undefined) {
    const q = aheads.get(v.day), from = v.bare ? size() + 2 * peaks.length : 0, g = q[from + i];
    if (p < 0) return g;
    const f = climb(p, h), m = q[from + size() + p], t = q[from + size() + peaks.length + p];
    return f < .5 ? g + (m - g) * 2 * f : m + (t - m) * (2 * f - 1);
  }
  if (v === -2) { const g = fall3.ground[i]; return p < 0 ? g : g + (fall3.tops[p] - g) * climb(p, h); }
  const g = snow[(v < 0 ? 1 : 2 + v) * size() + i];
  if (p < 0) return g;
  const f = climb(p, h);
  if (v < 0) return g + (tops[p] - g) * f;
  const m = topLayer(0, v, p), t = topLayer(1, v, p);
  return f < .5 ? g + (m - g) * 2 * f : m + (t - m) * (2 * f - 1);
}
/* Weights of a smooth curve through four neighbours, so that close-up hills aren't blocky */
const bend = t => { const u = 1 - t; return [u * u * u / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, t * t * t / 6]; };
/* The share of satellite squares with snow around a point, smoothed so its edge isn't made of squares */
function seenShare(y, x) {
  const r = Math.floor(y), c = Math.floor(x), v = bend(y - r), u = bend(x - c); let s = 0;
  for (let j = 0; j < 4; j++) { const k = Math.max(0, r + j - 1); for (let i = 0; i < 4; i++) if (seenAt(k, c + i - 1)) s += v[j] * u[i]; }
  return s;
}
/* The same anywhere, blending the four grid points around it, exactly as the map is coloured */
function valueAt(lat, lon, h, v, guess) {           // guess: leave out the satellite
  const fr = Math.max(0, Math.min(meta.rows - 1.001, (meta.north - lat) / meta.step)), r = Math.floor(fr), y = fr - r;
  const fc = ((lon + 540) % 360 - 180 - meta.west) / meta.step, c = Math.floor(fc) % meta.cols, x = fc - Math.floor(fc), c1 = (c + 1) % meta.cols, a = r * meta.cols, b = a + meta.cols;
  const val = (cellValue(a + c, h, v) * (1 - x) + cellValue(a + c1, h, v) * x) * (1 - y) + (cellValue(b + c, h, v) * (1 - x) + cellValue(b + c1, h, v) * x) * y;
  if (v !== -1 || lat <= 1 || guess) return { val, seen: false };
  const s = seenShare((90 - lat) * 20 - .5, (lon + 180) * 20 - .5);
  return s >= .5 ? { val: Math.max(val, logByte(DEEP[0])), seen: true } : { val: val < logByte(UNSEEN) ? 0 : val, seen: false };
}

function paint(canvas, z, tx, ty, px, near) {
  const g = canvas.getContext('2d'), n = 2 ** z, x0 = ((tx % n) + n) % n / n, y0 = ty / n, w = 1 / n, pal = palette();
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
  const latOf = m => Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) / RAD;
  // heights for this tile and one step around it, then how the light from the north-west falls on them
  const per = near ? 60 : 10, topRow = Math.floor((90 - latOf(y0)) * per - .5) - 1, leftCol = Math.floor(x0 * 360 * per - .5) - 1;
  const tall2 = Math.ceil((90 - latOf(y0 + w)) * per - .5) - topRow + 3, wide2 = Math.ceil(360 * w * per) + 4, hs = new Float32Array(tall2 * wide2), light = new Float32Array(tall2 * wide2);
  const lit = near || relief;
  if (lit) {
    for (let r = 0; r < tall2; r++) {
      const gr = Math.max(0, Math.min(150 * per - 1, topRow + r));
      for (let c = 0; c < wide2; c++) {
        const gc = (leftCol + c + 360 * per) % (360 * per);
        if (near) { const sq = near.get(`${Math.floor(gr / 600)}_${Math.floor(gc / 600)}`); hs[r * wide2 + c] = sq ? METRES[sq.q[gr % 600 * 600 + gc % 600]] : 0; }
        else hs[r * wide2 + c] = METRES[relief[gr * 3600 + gc]];
      }
    }
    const step = 111200 / per * 2, lift = near ? 7 : 16;
    for (let r = 1; r < tall2 - 1; r++) {
      const cos = Math.max(.15, Math.cos((90 - (topRow + r + .5) / per) * RAD));
      for (let c = 1; c < wide2 - 1; c++) {
        const k = r * wide2 + c, ex = (hs[k + 1] - hs[k - 1]) / (step * cos) * lift, sy = (hs[k + wide2] - hs[k - wide2]) / step * lift;
        light[k] = Math.max(-1, Math.min(1, (.5 * ex + .5 * sy + .707) / Math.sqrt(1 + ex * ex + sy * sy) / .707 - 1));
      }
    }
  }

  const cols = meta.cols, cuts = view === -2 ? FALLS.map(c => c * 50) : view < 0 || depthDay() ? DEEP.map(logByte) : CHANCE;
  const side = 256, img = new ImageData(side, side), half = 0.5 / side, unseen = logByte(UNSEEN);
  const night = depthDay() ? [{ day: view, bare: false }, { day: view, bare: true }] : null, from = night ? -1 : view;
  for (let y = 0; y < side; y++) {
    const m = y0 + (y / side + half) * w, lat = latOf(m);
    const fr = Math.max(0, Math.min(meta.rows - 1.001, (meta.north - lat) / meta.step)), r = Math.floor(fr), v = fr - r;
    const unknown = lat < cellLat(meta.rows - 1);
    const hy = Math.max(0, Math.min(1498.999, (90 - lat) * 10 - .5)), hr = Math.floor(hy), hv = hy - hr;
    const sy = (90 - lat) * 20 - .5, sat = lat > 1;
    const gy = (90 - lat) * per - .5 - topRow, gr = Math.max(0, Math.min(tall2 - 2, Math.floor(gy))), gv = Math.max(0, Math.min(1, gy - gr));
    for (let x = 0; x < side; x++) {
      const deg = ((x0 + (x / side + half) * w) * 360) % 360;
      const fc = deg / meta.step, c = Math.floor(fc) % cols, u = fc - Math.floor(fc), c1 = (c + 1) % cols;
      const hx = deg * 10 - .5 + 3600, hc = Math.floor(hx), hu = hx - hc, ha = hr * 3600 + hc % 3600, hb = hr * 3600 + (hc + 1) % 3600;
      const gx = (x0 + (x / side + half) * w) * 360 * per - .5 - leftCol, gc = Math.floor(gx), gu = gx - gc, gk = gr * wide2 + gc;
      const soft = () => { let t = 0; const b = [bend(gu), bend(gv)]; for (let j = 0; j < 4; j++) { const k = Math.max(0, Math.min(tall2 - 1, gr + j - 1)) * wide2; for (let i = 0; i < 4; i++) t += b[1][j] * b[0][i] * light[k + Math.max(0, Math.min(wide2 - 1, gc + i - 1))]; } return t; };
      const mix = q => (q[gk] * (1 - gu) + q[gk + 1] * gu) * (1 - gv) + (q[gk + wide2] * (1 - gu) + q[gk + wide2 + 1] * gu) * gv;
      // coloured for the highest ground in each square, or snow on the tops would be too small to see.
      // Close up, the ground is raised by what the 2 km heights miss, so the shape still follows the hills
      const max = 35 * ((terrain[ha] * (1 - hu) + terrain[hb] * hu) * (1 - hv) + (terrain[ha + 3600] * (1 - hu) + terrain[hb + 3600] * hu) * hv);
      let h = max;
      if (near) {
        const mean = !relief ? max : (METRES[relief[ha]] * (1 - hu) + METRES[relief[hb]] * hu) * (1 - hv) + (METRES[relief[ha + 3600]] * (1 - hu) + METRES[relief[hb + 3600]] * hu) * hv;
        h = mix(hs) + max - mean;
      }
      const a = r * cols, b = a + cols;
      const look = w => (cellValue(a + c, h, w) * (1 - u) + cellValue(a + c1, h, w) * u) * (1 - v) + (cellValue(b + c, h, w) * (1 - u) + cellValue(b + c1, h, w) * u) * v;
      let val = look(from), sure = false;
      if (from === -1 && sat) {
        const s = seenShare(sy, deg * 20 - .5);
        if (s >= .5) { sure = val < cuts[0]; val = Math.max(val, cuts[0]); } else if (val < unseen) val = 0;
      }
      // the snow lying that night: where there is none now, only new snow counts, as on the card
      if (night) { val = look(night[val > 0 ? 0 : 1]); if (sure) val = Math.max(val, cuts[0]); }
      let k = 4; while (k >= 0 && val < cuts[k]) k--;
      const col = unknown ? WHITE : k < 0 ? pal.bare : pal.tones[k], o = (y * side + x) * 4, l = lit && !unknown ? (near ? soft() : mix(light)) : 0;
      const to = l > 0 ? WHITE : k < 0 ? pal.shade : pal.drift, by = l > 0 ? l * (k < 0 ? .2 : .8) : -l * (k < 0 ? .62 : .5);   // shadows on snow are blue, not grey
      for (let j = 0; j < 3; j++) img.data[o + j] = col[j] + (to[j] - col[j]) * by;
      img.data[o + 3] = 255;
    }
  }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = side;
  tmp.getContext('2d').putImageData(img, 0, 0);

  g.clearRect(0, 0, px, px);
  const some = kind => [...near.values()].flatMap(sq => sq ? sq.kinds[kind] : []);
  g.save(); trace(near ? some(0) : land); g.clip(near ? 'nonzero' : 'evenodd'); g.drawImage(tmp, 0, 0, px, px);
  g.restore();
  g.lineWidth = px / 256; g.lineJoin = 'round';
  if (near) {
    const lakes = some(3);
    if (z > 6) { trace(some(4), true); g.strokeStyle = pal.river; g.stroke(); }
    g.globalCompositeOperation = 'destination-out'; trace(lakes); g.fill('nonzero');
    g.globalCompositeOperation = 'source-over'; g.lineWidth *= .7; trace(lakes); g.strokeStyle = pal.coast; g.stroke();
    g.lineWidth = px / 256; trace(some(1), true); g.stroke();
    trace(some(2), true); g.strokeStyle = pal.border; g.setLineDash([px / 50, px / 85]); g.stroke(); g.setLineDash([]);
    return;
  }
  trace(land, true); g.strokeStyle = pal.coast; g.stroke();
  if (z >= 3) { trace(borders, true); g.strokeStyle = pal.border; g.stroke(); }
}

/* Tiles are drawn one at a time, the newest first, so the page keeps answering while the map fills in */
const chores = [];
let busy = false;
function queue(job) {
  chores.push(job);
  if (busy) return;
  busy = true;
  const next = () => { const t = performance.now(); while (chores.length && performance.now() - t < 12) chores.pop()(); if (chores.length) setTimeout(next, 0); else busy = false; };
  setTimeout(next, 0);
}
const SnowTiles = L.GridLayer.extend({
  createTile(c, done) {
    const el = document.createElement('canvas');
    el.width = el.height = 256 * Math.min(2, Math.ceil(devicePixelRatio || 1));
    let shown = false, fine = false;
    const draw = near => mapReady.then(() => queue(() => {
      if (!el.isConnected || (fine && !near)) return;       // the map has moved on, or this tile is already better
      fine = !!near;
      paint(el, c.z, c.x, c.y, el.width, near);
      if (!shown) { shown = true; done(null, el); }
    }), () => {});
    if (c.z < CLOSE) { draw(); return el; }
    // the close-up once its files are here, and the plain map until then
    const n = 2 ** c.z, x = (c.x % n + n) % n, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD, near = new Map(), jobs = [];
    const west = x / n * 36, r0 = Math.floor((90 - lat(c.y)) / 10 - .003), r1 = Math.floor((90 - lat(c.y + 1)) / 10 + .003);
    let ready = r1 < 15;
    for (let r = Math.max(0, r0); r <= r1; r++) for (let q = Math.floor(west - .003); q <= Math.floor(west + 36 / n + .003); q++) {
      const k = (q + 36) % 36, key = `${r}_${k}`, real = squares[r * 36 + k] === '1';
      jobs.push(square(r, k).then(sq => { near.set(key, sq); return !sq && real; }));
      const have = opened.get(key)?.sq;
      if (have) near.set(key, have); else if (real) ready = false;
    }
    draw(ready ? near : undefined);
    if (!ready && r1 < 15) Promise.all(jobs).then(lost => { if (!lost.some(Boolean)) draw(near); });
    return el;
  }
});

/* The chance of snow beside a name on the forecast map, or its depth, where there is any worth showing */
function labelOdds(p) {
  if (view === -2) return '';
  if (view < 0 || depthDay()) {
    const i = p.high ? null : cellAt(p.lat, p.lon); if (!p.high && (i === null || onlySeen[i])) return '';
    const now = p.high ? (lyingOnTop(p.id) ? topDepth(p.id) : 0) : depth(i) >= LYING ? depth(i) : 0, q = view < 0 ? null : aheads.get(view), half = size() + 2 * peaks.length;
    const cm = q ? uncm(q[(now ? 0 : half) + (p.high ? size() + peaks.length + p.id : i)]) : now;
    return cm >= LYING ? depthText(cm) : '';
  }
  const i = p.high ? null : cellAt(p.lat, p.lon), odds = p.high ? topLayer(1, view, p.id) : i === null ? 0 : chance(view, i);
  return odds >= 10 ? pct(odds) : '';
}
let named = [];                          // the summits with a label on the map now
function drawTowns() {
  towns.clearLayers();
  const z = map.getZoom(), b = map.getBounds(), s = map.getSize(), taken = [];
  const max = Math.min(45, Math.round(s.x * s.y / 16000)) * (z > 7 ? 2 : 1);
  if (z < 3) return;
  // keep the start and end of the route clear of town names
  route.eachLayer(l => { if (l.getLatLng) { const p = map.latLngToContainerPoint(l.getLatLng()); taken.push([p.x - 60, p.y - 42, p.x + 60, p.y + 42]); } });
  // and out from under the buttons and the key
  const frame = $('map').getBoundingClientRect();
  for (const el of [$('mapdays'), $('legend'), document.querySelector('.leaflet-control-zoom')]) if (el?.offsetWidth) { const r = el.getBoundingClientRect(); taken.push([r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top]); }
  let shown = 0;
  // summits first when zoomed in, highest first
  const inView = z < 7 ? [] : peaks.filter(p => p.name && b.contains([p.lat, p.lon])).sort((a, c) => c.high - a.high).slice(0, z > 7 ? 40 : 14);
  const small = z < 8 ? [] : [...opened.values()].flatMap(o => o.sq ? o.sq.villages.filter(p => b.contains([p.lat, p.lon])) : []);
  named = [];
  for (const p of [...inView, ...places, ...small]) {       // places are already biggest first
    if (shown >= max) break;
    if (!b.contains([p.lat, p.lon])) continue;
    const q = map.latLngToContainerPoint([p.lat, p.lon]), odds = labelOdds(p), label = (p.high ? `${p.name} ${tall(p.high)}` : p.name) + (odds && ' ' + odds), wide = label.length * 7.4 + (p.high ? 0 : 16);
    const left = p.high ? wide / 2 : 6, box = [q.x - left, q.y - 12, q.x - left + wide + 6, q.y + 12];
    if (box[2] > s.x || taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box); shown++; if (p.high) named.push(p);
    const text = document.createElement('span'); text.textContent = odds ? label.slice(0, -odds.length) : label;
    if (odds) { const o = document.createElement('b'); o.textContent = odds; text.append(o); }
    L.marker([p.lat, p.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: p.high ? 'town peak' : 'town', html: text, iconSize: [wide, 16], iconAnchor: [p.high ? wide / 2 : 0, 7] }) }).addTo(towns);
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

/* A tap on the map: how much snow is there, how high it is, and how that changes with height */
let tapped = 0;
async function popup(e) {
  const here = map.latLngToContainerPoint(e.latlng), mine = ++tapped;
  // close to a labelled summit means that summit
  const q = named.map(p => ({ p, d: ((a, w) => Math.hypot(Math.max(0, Math.abs(here.x - a.x) - w), here.y - a.y))(map.latLngToContainerPoint([p.lat, p.lon]), p.name.length * 3.7) })).filter(x => x.d < 14).sort((a, b) => a.d - b.d)[0]?.p;
  const spot = q ? L.latLng(q.lat, q.lon) : e.latlng, { lat, lng } = q ? spot : e.latlng.wrap();
  const [sq] = await Promise.race([Promise.all([squareAt(lat, lng), spotReady(view)]), new Promise(r => setTimeout(r, 4000, []))]);
  if (mine !== tapped) return;
  showSpot(spot, lat, lng, sq, q);
}
function showSpot(spot, lat, lon, sq, q) {
  const box = document.createElement('div'), i = cellAt(lat, lon, 1);
  const line = (t, tag = 'p', cls = '', into = box) => { const el = document.createElement(tag); el.textContent = t; if (cls) el.className = cls; into.append(el); return el; };
  const open = () => L.popup({ closeButton: true, minWidth: 284, maxWidth: 284, className: 'spot', maxHeight: Math.max(240, map.getSize().y - 104), autoPanPaddingTopLeft: [10, 62], autoPanPaddingBottomRight: [68, 10] }).setLatLng(spot).setContent(box).openOn(map);
  if (sq ? !inside(sq.kinds[0], lat, lon) || inside(sq.kinds[3], lat, lon) : i === null) { line('Water', 'h3'); line('Tap a spot on land to see its snow.'); return open(); }
  if (i === null || lat < cellLat(meta.rows - 1)) { line('No figures here', 'h3'); line('This spot is outside the snow data.'); return open(); }

  const near = nameNear(lat, lon), village = sq?.villages.map(v => ({ v, km: dist(lat, lon, v.lat, v.lon) })).sort((a, b) => a.km - b.km)[0], town = nearTown(lat, lon);
  const name = q ? q.name : village && village.km < 8 && !(town && town.km < village.km) ? 'near ' + village.v.name : near || `${lat.toFixed(1)}, ${lon.toFixed(1)}`;
  line(name[0].toUpperCase() + name.slice(1), 'h3');

  const height = q ? q.high : groundHeight(sq, lat, lon) ?? (peakAt[i] >= 0 ? peaks[peakAt[i]].ground : snow[i] * 25);
  // the hill in this square, and whether it is taken as bare, as the panel does when the satellite sees no snow on it
  const hill = q || (peakAt[i] >= 0 ? peaks[peakAt[i]] : null), bare = !!hill && !lyingOnTop(hill.id);
  // a summit uses its own figures, as the panel does; anywhere else matches the colour of the map
  const get = (h, v) => q ? { val: v === -1 && bare ? 0 : cellValue(q.cell, h, v), seen: v === -1 && q.sat === true && h >= q.high } : v === -1 && bare && h !== height ? { val: 0 } : valueAt(lat, lon, h, v, h !== height);
  const lying = h => { const { val, seen } = get(h, -1), cm = uncm(val); return { cm: val >= logByte(LYING) ? cm : 0, vague: seen && val <= logByte(LYING) || onlySeen[i] === 1 && val > 0 && val <= logByte(LYING) }; };
  // on a forecast day, the snow lying at the end of it. Where there is none now, only new snow counts
  const ahead = view >= 0, known = !ahead || !!aheads.get(view), endOf = ahead ? dayName(view, 'long') === 'Today' ? 'by tonight' : `by ${dayName(view, 'long')} night` : '';
  const lies = h => { if (!ahead) return lying(h); const now = get(h, -1), cm = uncm(get(h, { day: view, bare: !now.val }).val); return { cm: cm >= LYING ? cm : 0, vague: cm < LYING && lying(h).vague }; };
  const other = view < 0 ? -2 : view, hasOther = other !== -2 || !!fall3;
  const lyingWord = h => { const l = lies(h); return l.vague ? 'Some' : l.cm ? depthText(l.cm) : 'None'; };
  const second = h => { const v = get(h, other).val; return other === -2 ? (v >= FALLS[0] * 50 ? thickFall(v / 50) : 'None') : pct(Math.round(v)); };

  const main = lying(height), top = view === -1 ? (main.vague ? 'Some' : main.cm ? depthText(main.cm) : 'No') : view === -2 ? (second(height) === 'None' ? 'No' : second(height)) : second(height);
  const big = line('', 'p', 'much'), n = line(top.replace(/\u00a0/g, ' '), 'b', '', big);
  n.style.textShadow = settled(view === -1 ? Math.min(1, logByte(main.cm) / logByte(150)) : view === -2 ? Math.min(1, get(height, -2).val / 100) : get(height, view).val / 100);
  line(view === -1 ? 'snow lying' : view === -2 ? (top === 'No' ? 'snow falling' : 'falling in 3 hours') : 'chance of new snow', 'span', '', big);
  const warm = h => airText(airAt(lat, lon, h, view)), mild = warm(height);
  // how much: between the ground's forecast and the summit's, by height
  const up = q ? 1 : hill ? Math.min(1, Math.max(0, (height - hill.ground) / Math.max(1, hill.high - hill.ground))) : 1;
  const newSnow = d => deepOn(d, hill && up > 0 ? hill.id : null, i, up);
  // when: from the summit's forecast or the ordinary ground's, whichever has a chance nearer to the one here
  const upper = d => { if (q || !hill) return q?.id ?? null; const here = get(height, d).val; return Math.abs(topLayer(1, d, hill.id) - here) < Math.abs(chance(d, i) - here) ? hill.id : null; };
  if (view >= 0) line(dayTime({ top: upper(view), i }), 'p', 'at');
  else if (view === -2) line(`${clock(fall3.from)} to ${clock(fall3.to)}`, 'p', 'at');
  const fresh = view >= 0 && newSnow(view);
  const where = `${q ? 'On top, ' : 'About '}${tall(q ? height : Math.round(height / 10) * 10)}${q ? '' : ' high'}`, extra = fresh ? `, ${fresh.replace(/^0\u00a0.*/, 'hardly any')} new` : '';
  const under = line(where + extra + (mild ? `, ${mild}` : ''), 'p', view === -1 ? 'at' : 'then');

  // the week here: tap a day for its time
  if (days.length) {
    line(`New snow by day, ${units === 'us' ? 'inches' : 'cm'}`, 'p', 'wk');
    const row = line('', 'div', 'week');
    for (const d of days) {
      const b = line('', 'button', '', row), odds = Math.round(get(height, d).val);
      b.type = 'button'; b.setAttribute('aria-pressed', d === view);
      line(dayName(d, 'short'), 'span', '', b); line(pct(odds), 'b', '', b); line(newSnow(d).replace(/\u00a0.*/, ''), 'small', '', b);
      b.onclick = async () => { const mine = ++tapped; mapView(d); await spotReady(d); if (mine === tapped) { showSpot(spot, lat, lon, sq, q); document.querySelector('.spot .week [aria-pressed=true]')?.focus({ preventScroll: true }); } };
    }
  }
  // the hills around: from the lowest ground nearby to the highest top
  let lo = height, hi = height, best = q || null;
  if (q) lo = Math.min(q.ground, q.high); else {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const h = groundHeight(sq, lat + y * .025, lon + x * .025 / Math.max(.2, Math.cos(lat * RAD))); if (h !== null) { lo = Math.min(lo, h); hi = Math.max(hi, h); } }
    for (const p of peaks) if (Math.abs(p.lat - lat) < .15 && p.high > (best?.high || 0) && dist(lat, lon, p.lat, p.lon) < 14) best = p;
  }
  hi = Math.max(hi, best?.high || 0);
  if (hi - lo >= 120) {
    const us = units === 'us' ? .3048 : 1, step = [50, 100, 200, 250, 500, 1000, 2000, 5000].find(x => (hi - lo) / us / x <= (innerWidth < 821 ? 2.2 : 3.2)) * us;
    const rows = []; for (let h = Math.ceil((lo + step * .15) / step) * step; h < hi - step * .3; h += step) rows.unshift(h);
    if (rows[rows.length - 1] > lo + step * .5) rows.push(lo);
    if (mild) under.textContent = where + extra;      // the table has the temperatures
    const t = line('', 'table'), head = line('', 'tr', '', t);
    for (const x of ['Height', known ? 'Lying' : '', !hasOther ? '' : other === -2 ? 'Falling, 3 h' : 'Chance', mild ? '°' + (units === 'us' ? 'F' : 'C') : '']) if (x) line(x, 'th', '', head);
    for (const h of [hi, ...rows]) { const tr = line('', 'tr', '', t); line(tall(Math.round(h / 10) * 10 === 0 ? 0 : h === hi ? h : Math.round(h / us / 10) * 10 * us), 'td', '', tr); if (known) line(lyingWord(h), 'td', lyingWord(h) === 'None' ? 'no' : '', tr); if (hasOther) line(second(h), 'td', /^(None|0%)$/.test(second(h)) ? 'no' : '', tr); if (mild) line(warm(h).replace(/\u00a0°[CF]/, ''), 'td', '', tr); }
    // the lowest height with snow on it
    let from = null; for (let h = lo; h <= hi; h += 10) if (known && lies(h).cm) { from = h; break; }
    const whole = known && !!lies(hi).cm, say = t => line(ahead ? t.replace(/ lying| here|\.$/g, '') + ` ${endOf}.` : t, 'p', 'from');
    if (known) say(from === null ? (whole ? 'Snow lying only at the very top.' : !ahead && bare && topDepth(hill.id) >= LYING ? 'No settled snow, maybe patches.' : 'No snow lying at any height here.') : from <= lo + 20 ? 'Snow lying at every height here.' : `Snow lying from about ${tall(Math.round(from / 50) * 50)} up.`);
    if (!ahead && !q && !bare && lat > 1 && !main.cm && valueAt(lat, lon, height, -1, true).val >= logByte(LYING)) line(`The satellite saw no snow on this spot on ${dateOf(meta.satellite)}.`);
  } else {
    if (view !== -1 && known) line(`Snow lying${ahead ? ' ' + endOf : ''}: ${lyingWord(height).toLowerCase()}`);
    if (view === -1 && fall3) line(second(height) === 'None' ? 'Not snowing now, by the forecast.' : `Snowing now: ${second(height)} in 3 hours.`);
  }
  line(`Estimated. ${far(dist(me.lat, me.lon, lat, lon))} from ${me.name}.`, 'p', 'small');
  const b = line(q ? 'Use this summit' : 'Measure from here', 'button', 'use');
  b.type = 'button';
  b.onclick = () => { map.closePopup(); setPlace(q ? { lat, lon, name: q.name, top: q.id } : { lat, lon, name: name.replace(/^near /, '') }); };
  open();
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
  const where = p != null ? peaks[p] : shown?.km ? shown : me, air = m => airText(airAt(where.lat, where.lon, m, view));
  const words = (r, odds, m) => [`${view >= 0 ? (r.score ? `${r.kind} by the end of the day` : '') : r.kind}${view >= 0 ? '' : r.score ? `, ${depthText(r.depth)} deep${r.fresh >= 1 ? `, ${thick(r.fresh)} of it new` : ''}` : ''}`, view >= 0 && `${pct(odds).replace('<', '&lt;')} chance of new snow`, air(m) && air(m) + (view < 0 ? ' now' : '')].filter(Boolean).join('. ');
  if (flat) {
    const at = shown.km ? nameNear(shown.lat, shown.lon) : 'in ' + me.name;
    $('heighthead').textContent = `Snow on the ground${view < 0 ? '' : ', ' + dayName(view, 'long')}`;
    $('levels').innerHTML = `<li><b>${tall(height(shown.i) * 25)}<small>average height</small></b>${flakesOf(low.score)}<span>${words(low, chance(view, shown.i), height(shown.i) * 25)}</span></li>`;
    $('line').textContent = `This is the ordinary ground ${at || 'there'}, averaged over about 25 km.`;
    return;
  }
  const q = peaks[p], levels = [2, 1, 0].map(l => ({ l, m: q.ground + (q.high - q.ground) * l / 2, ...condition(l, p) }));
  $('heighthead').textContent = `Snow by height${q.name ? ' on ' + q.name : ''}${view < 0 ? '' : ', ' + dayName(view, 'long')}`;
  // snow the satellite sees but the estimate misses
  const missed = view === -1 && !levels[0].score && lyingOnTop(p);
  $('levels').innerHTML = levels.map(r => missed && r.l === 2 ? `<li><b>${tall(r.m)}<small>top</small></b><span></span><span>Snow seen by satellite, depth unknown. ${air(r.m)}</span></li>` : `<li><b>${tall(r.m)}<small>${['foot', 'halfway', 'top'][r.l]}</small></b>${view >= 0 && !r.score ? '<span></span>' : flakesOf(r.score)}<span>${words(r, view < 0 ? 0 : r.l ? topLayer(r.l - 1, view, p) : chance(view, q.cell), r.m)}</span></li>`).join('');
  // white down to the lowest height with snow
  const base = levels.filter(r => r.score).at(-1), cut = !base ? 0 : base.l === 0 ? 100 : base.l === 1 ? 66 : 32, shownCut = cut || (missed ? 20 : 0);
  $('peak').innerHTML = `<defs><clipPath id="hillshape"><path d="M52 3 63 22 70 27 84 58 91 66 100 100H0L10 74 19 64 34 32 41 26Z"/></clipPath></defs><g clip-path="url(#hillshape)"><path fill="var(--rock)" d="M0 0h100v100H0z"/><path fill="var(--rock2)" d="M52 0 60 40 54 70 62 100H100V0Z"/>${shownCut ? `<path fill="var(--cap)" d="M0 0H100V${shownCut}L90 ${shownCut - 5} 80 ${shownCut + 3} 69 ${shownCut - 6} 58 ${shownCut + 4} 47 ${shownCut - 5} 36 ${shownCut + 3} 24 ${shownCut - 4} 12 ${shownCut + 3} 0 ${shownCut - 3}Z"/><path fill="var(--cap2)" d="M52 0 60 ${Math.min(40, shownCut)} 58 ${shownCut + 4} 69 ${shownCut - 6} 80 ${shownCut + 3} 90 ${shownCut - 5} 100 ${shownCut}V0Z"/>` : ''}</g>`;
  const below = levels.find(r => r.l === (base ? base.l - 1 : -1));
  $('line').textContent = `${missed ? 'Only patches, too little for a rating.' : !base ? (view < 0 ? 'No snow at any height.' : 'Any new snow isn’t expected to last to the end of the day.') : base.l === 0 ? 'Snow right down to the foot.' : `The snow starts somewhere between ${tall(below.m)} and ${tall(base.m)}.`} ${safety}`;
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
  const pts = week.map((v, k) => [W * (k + .5) / week.length, y(v)]);
  const all = [[0, pts[0][1] + 3], ...pts, [W, pts.at(-1)[1] + 3]];
  const line = all.slice(1).map(([x, v], k) => { const [a, b] = all[k], m = (a + x) / 2; return `C${m} ${b} ${m} ${v} ${x} ${v}`; }).join('');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="M0 ${H}V${all[0][1]}${line}V${H}Z" fill="var(--bg)"/><path d="M0 ${all[0][1]}${line}" fill="none" stroke="var(--rim)" stroke-width="3"/>`;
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

/* The arrow: up is north, or on a phone with a compass, up is the way the phone faces. Only from the visitor's
   own location: from a town they searched for, it would point the wrong way */
const COMPASS = matchMedia('(pointer:coarse)').matches && 'DeviceOrientationEvent' in window;
const asksFirst = COMPASS && typeof DeviceOrientationEvent.requestPermission === 'function';      // iPhones stay silent until asked
let aim = 0, facing = null, wanted = true, turned = 0;
function point(b = aim) {
  aim = b;
  const live = facing !== null && wanted && !!me.here, to = live ? aim - facing : aim;
  turned += ((to - turned) % 360 + 540) % 360 - 180;               // the short way round
  $('arrow').style.transform = `rotate(${turned.toFixed(1)}deg)`;
  $('aim').classList.toggle('live', live);
  $('compass').textContent = live ? 'Live' : 'Compass';
  $('compass').setAttribute('aria-label', live ? 'Compass on: the arrow turns as you do' : 'Use the compass to point the arrow');
  $('compass').setAttribute('aria-pressed', live);
}
/* Which way the top of the screen faces, in degrees from north, or null */
function headingOf(e) {
  const turn = screen.orientation?.angle ?? window.orientation ?? 0;
  if (typeof e.webkitCompassHeading === 'number') return e.webkitCompassAccuracy < 0 ? null : e.webkitCompassHeading + turn;
  if (!e.absolute || e.alpha === null || e.beta === null || e.gamma === null) return null;
  const [a, b, g, t] = [e.alpha, e.beta, e.gamma, turn].map(d => d * RAD), { sin, cos } = Math;
  // the way the top of the screen points, plus the way its back faces: together they work whether it is held flat or upright
  const east = cos(t) * -sin(a) * cos(b) + sin(t) * (cos(a) * cos(g) - sin(a) * sin(b) * sin(g)) - (cos(a) * sin(g) + sin(a) * sin(b) * cos(g));
  const north = cos(t) * cos(a) * cos(b) + sin(t) * (sin(a) * cos(g) + cos(a) * sin(b) * sin(g)) - (sin(a) * sin(g) - cos(a) * sin(b) * cos(g));
  return Math.hypot(east, north) < .2 ? null : Math.atan2(east, north) / RAD;
}
function onTurn(e) {
  const h = headingOf(e); if (h === null) return;
  const first = facing === null, by = first ? 0 : ((h - facing) % 360 + 540) % 360 - 180;
  if (!first && Math.abs(by) < .5) return;
  facing = first ? h : facing + by * .4;                           // steadies a jittery compass
  if (first) offerCompass();
  if (wanted && me.here) point();
}
function listen() {
  const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  removeEventListener(name, onTurn); addEventListener(name, onTurn);
}
function offerCompass() {
  const can = COMPASS && !!me.here && !$('arrow').hasAttribute('hidden');
  if (can && facing === null) listen();
  $('compass').hidden = !can || !(asksFirst || facing !== null);   // other phones show it once their compass has answered
}
$('compass').onclick = async () => {
  if (wanted && facing !== null) { wanted = false; return point(); }
  if (asksFirst && facing === null) {
    const yes = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
    if (yes !== 'granted') { $('compass').textContent = 'Not allowed'; return; }
    listen();
  }
  wanted = true; point();
};

/* Size the big word to fill the line, changing the width of the letters before their height */
function fit() {
  const el = $('far'), row = $('hero'), chars = el.textContent.length;
  const spare = ($('unit').textContent ? $('unit').offsetWidth + 12 : 0) + ($('arrow').hasAttribute('hidden') ? 0 : parseFloat(getComputedStyle($('arrow')).width) * 1.3 + 18);   // room to turn
  el.style.fontStretch = chars <= 2 ? '125%' : chars === 3 ? '112%' : chars === 4 ? '100%' : '72%';
  el.style.fontSize = '100px';
  const px = Math.min(100 * (row.clientWidth - spare - 4) / el.offsetWidth, innerWidth > 820 ? Math.min(170, Math.max(84, innerHeight * .19)) : 140);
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
  // the same choice on the map itself, day by day
  $('mapdays').innerHTML = [[-1, 'Ground'], ...(fall3 ? [[-2, 'Falling']] : []), ...days.map(d => [d, dayName(d, 'short')])].map(([v, name]) => `<button type="button" data-v="${v}" aria-pressed="${v === view}">${name}</button>`).join('');
  $('mapdays').hidden = false;
  const day = view >= 0 ? view : forecastDay();
  const best = { ground: hits.bind(null, LYING), falling: () => ({ best: nearestFalling() }), ahead: hits.bind(null, LIKELY) }, at = { ground: -1, falling: -2, ahead: day };
  for (const b of $('views').children) {
    const v = b.dataset.v, off = v === 'falling' ? !fall3 : v === 'ahead' ? !days.length : false;
    b.disabled = off;
    b.setAttribute('aria-pressed', v === (view === -2 ? 'falling' : view < 0 ? 'ground' : 'ahead'));
    const hit = off ? null : inView(at[v], () => homeFirst(best[v]().best)), f = hit?.km ? split(hit.km) : null;
    // straight-line distances, so left out while measuring by road
    b.lastElementChild.textContent = off ? (v === 'falling' && !fallTried ? '…' : 'No data') : byRoad ? '' : (!hit ? 'None' : !f ? 'Here' : `${f.under ? '<' : ''}${f.text} ${f.unit === 'miles' ? 'mi' : 'km'}`) + (v === 'ahead' ? ` ${dayName(day, 'short').replace('Today', 'today')}` : '');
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
  const snowWord = view === -2 ? 'falling snow' : view < 0 ? 'snow on the ground' : 'likely snow ' + onDay(view);
  const put = (lead, big, unit, what) => { $('lead').textContent = lead; $('far').textContent = big; $('unit').textContent = unit; $('what').textContent = what.replace(/(\d) (m|ft|cm|in|km|miles)\b/g, '$1\u00a0$2'); };

  const canDrive = !!hit?.km, roadState = byRoad && canDrive ? trip() : null;
  const road = roadState ? (picked?.end ? picked : homeCountry() && atHome(roadState)[0] || roadState[0]) : null;
  if (road) fetchLine(road);
  if (!byRoad || !canDrive) stopAsking();
  $('mode').hidden = !canDrive || !ROUTER;
  for (const b of $('mode').children) b.setAttribute('aria-pressed', (b.dataset.m === 'road') === byRoad);

  $('search').value = me.name;
  $('search').classList.toggle('long', me.name.length > 15);
  if (byDepth && view >= 0 && !aheads.has(view)) aheadReady(view).then(() => { if (depthDay()) { tiles.redraw(); render(); drawTowns(); } });
  drawViews();
  $('arrow').toggleAttribute('hidden', !hit || !hit.km);
  offerCompass();
  // what the big answer is, then the answer: the snow here, or how far away it is
  const here = me.name === 'Your location' ? 'here' : `${own !== null ? 'on' : 'in'} ${me.name}`, sort = view === -2 ? 'falling snow' : view < 0 ? 'snow on the ground' : 'likely snow', lead = picked ? cap(sort) : `Nearest ${sort}`;
  if (!hit) put(lead, 'None', '', view < 0 ? 'Nowhere near here.' : `Nowhere near here ${onDay(view)}.`);
  else if (!hit.km && view >= 0) put(`Chance of snow ${here}`, pct(hit.top == null ? chance(view, hit.i) : topLayer(1, view, hit.top)), '', dayTime(hit));
  else if (!hit.km && view === -2) put(`Is snow falling ${here}?`, 'Yes', '', hit.rep ? cap(`at ${airportName(hit.rep)}`) : '');
  else if (!hit.km) { const [n, unit = ''] = depthAt(hit).startsWith('depth') ? ['Yes'] : depthAt(hit).replace(/^about | deep$/g, '').split(/[ \u00a0](?=\D+$)/); put(`Snow on the ground ${here}`, n, unit && unit + ' deep', ''); }
  else if (road) {
    const f = split(road.km);
    point(bearing(me.lat, me.lon, road.lat, road.lon));
    put(lead, (f.under ? '<' : '') + f.text, f.unit + ' by road', cap(site(road)) + (view < 0 ? '' : `\n${dayTime(road)}`));
  } else {
    const f = split(hit.km), b = bearing(me.lat, me.lon, hit.lat, hit.lon);
    point(b);
    put(lead, (f.under ? '<' : '') + f.text, f.unit + ' away', cap(site(hit)) + (view < 0 ? '' : `\n${dayTime(hit)}`));
    $('arrow').setAttribute('aria-label', `To the ${compass(b)}`);
  }
  // the other kind of ground, and how sure we are
  const notes = [], shown = road || hit;
  if (hit?.km && !picked && homeCountry() && landOf(hit)) notes.push(`No ${snowWord} in ${theLand(homeCountry())}.`);
  if (roadFailed) notes.push('The road service can’t be reached from here, so this is the straight line.');
  if (byRoad && canDrive && !road) notes.push(roadState === undefined ? 'Working out the roads… Straight line for now.' : 'No road route to snow found, so this is the straight line.');
  if (road) {
    notes.push(`Roughly ${drive(road.secs)} by car in clear conditions${road.ferry ? ', including a ferry or car train' : ''}. Snow and closures can make it far longer, or impossible.`);
    if (road.top != null || road.walk > 10) notes.push(road.walk < 1 ? 'The road runs close to the top.' : `The road ends ${walked(road.walk)} short of the ${road.top != null ? 'top' : 'snow'}.`);
  }
  // far from the visitor's own time zone, say whose time it is
  if (view >= 0 && hours && Math.abs(me.lon / 15 + new Date().getTimezoneOffset() / 60) > 2.6) notes.push('In your local time.');
  if (view === -1 && !fresh) notes.push(`Snow depths are from ${dateOf(meta.ground)}.`);
  if (shown?.rep) notes.push(`Airport report, ${clock(shown.rep.time)}.`);
  else if (view === -2) notes.push(`By the forecast, ${clock(fall3.from)} to ${clock(fall3.to)}.`);
  // how warm it is here, and where the snow is
  const homeAir = airText(airAt(me.lat, me.lon, own !== null ? peaks[own].high : groundHeight(null, me.lat, me.lon) ?? (home === null ? 0 : height(home) * 25), view));
  const snowAir = shown?.km ? airText(airAt(shown.lat, shown.lon, shown.rep ? groundHeight(null, shown.lat, shown.lon) ?? 0 : shown.top != null ? peaks[shown.top].high : height(shown.i) * 25, view)) : '';
  const newHere = shown && view >= 0 ? deepOn(view, shown.top ?? null, shown.i) : '';
  const facts = !shown ? '' : [...(shown.rep ? [shown.rep.what] : view === -2 ? [fallText(fallOf(shown))] : view < 0 ? [(shown.km || depthAt(shown).startsWith('depth')) && (shown.top != null ? depthAt(shown) : depthAt(shown).replace('about ', ''))] : [shown.km && chanceAt(shown).replace(/^an? /, ''), newHere && newHere + (shown.km ? ' new' : ' of new snow')]), shown.km ? snowAir : homeAir].filter(Boolean).join(', ');
  const by = shown?.km ? townBy(shown) : null;
  $('town').textContent = by ? `Nearest town: ${by.name}, ${by.far} away` : '';
  $('town').hidden = !by;
  $('air').textContent = facts && cap(facts);
  $('air').hidden = !facts;
  $('other').textContent = notes.join(' ');
  $('roadnote').hidden = !byRoad || !canDrive;
  $('drive').hidden = !canDrive || (!!ROUTER && !road && !roadFailed);
  $('straight').textContent = ROUTER ? '' : 'Measured in a straight line.';
  $('drivelink').textContent = 'See the route by road';
  if (!$('drive').hidden) {
    const to = road ? [road.end[1], road.end[0]] : [hit.lat, hit.lon];
    $('drivelink').href = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${me.lat.toFixed(2)},${me.lon.toFixed(2)}&destination=${to.map(v => v.toFixed(4)).join(',')}`;
  }

  // the other nearest places, each one a button
  const rated = view < 0 && shown && scoreOf(shown);       // on a forecast day it reads like a verdict on the forecast: it is further down
  $('rate').hidden = !rated;
  if (rated) $('rate').innerHTML = `${flakesOf(rated.score)}<span>${rated.kind}<small>${rated.score} out of 5 for snow quality</small></span>`;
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
  // beside an ordinary answer it is one more row of the list below, not a second headline
  const inList = !!twin && !afar && !shown.rep;
  if (twin && !inList) rows.push(row(`${view === -2 ? 'Falling' : view < 0 ? 'Lying' : 'Likely'}${afar ? inLand : ', by the forecast'}${road ? ', by road' : ''}`, twin, say(twin), () => { picked = twin; render(true); }));
  const allFalling = view === -2 ? nearReports() : [], seenFalling = allFalling.filter(r => !homeland || !landOf(r));
  const go = r => () => { const box = L.latLngBounds([[me.lat, me.lon], [r.lat, r.lon]]); map.fitBounds(box, { padding: [70, 112], maxZoom: 8, animate: false }); showReport(r); $('mapwrap').scrollIntoView({ block: 'nearest' }); };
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
  if (inList && !byBest && !list.some(c => same(c, twin))) list.push(twin);
  if (!byBest) list.sort((a, b) => a.km - b.km);
  $('nexthead').textContent = !list.length ? `${view === -2 ? 'No falling snow forecast right now' : view < 0 ? 'No snow found on the ground' : 'No snow likely'}${inLand}${view < 0 ? '' : ' ' + onDay(view)}` : `${byBest ? 'Top rated snow' : view === -2 ? 'Nearest falling snow' : best && !best.km ? 'More snow nearby' : view < 0 ? 'Nearest snow on the ground' : 'Nearest snow'}${inLand}${view < 0 ? '' : ' ' + onDay(view)}${road ? ', by road' : ''}`;
  $('nexthead').hidden = false;
  const item = abroad => c => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), d = document.createElement('small');
    const q = c.top != null ? peaks[c.top] : null, near = nearTown(c.lat, c.lon), f = split(c.km), seen = view === -1 ? confirmed(c) : null;
    b.type = 'button'; b.setAttribute('aria-pressed', same(c, shown));
    n.textContent = (f.under ? '<' : '') + f.text;
    const unit = document.createElement('i'); unit.textContent = f.unit === 'miles' ? 'mi' : 'km'; n.append(unit);
    const name = q?.name || (near ? (near.km < 20 ? 'Near ' : 'Towards ') + near.town.name : 'Remote ground');
    t.textContent = abroad ? country(countryAt(c.lat, c.lon)) : name;
    const much = view === -2 ? fallText(fallOf(c)) : view < 0 ? (q ? lyingText(c.top) : onlySeen[c.i] ? 'snow seen by satellite' : roughly(depth(c.i))) + (/seen/.test(q ? lyingText(c.top) : onlySeen[c.i] ? 'seen' : '') ? '' : ' deep') : `${pct(q ? topLayer(1, view, c.top) : chance(view, c.i))} chance`;
    const place = inList && !abroad && same(c, twin) ? (wantLow ? ', the nearest on low ground' : ` at ${tall(q.high)}, the nearest mountain`) : q ? ` at ${tall(q.high)}` : ', on low ground';
    d.textContent = (abroad ? name + ': ' + much : cap(much)) + place;
    const mark = byBest && scoreOf(c);
    if (mark) t.insertAdjacentHTML('beforeend', flakesOf(mark.score));
    const by = townBy(c);
    if (by) d.append(document.createElement('br'), `${by.far} from ${by.name}`);
    t.append(d); b.append(n, t); li.append(b);
    b.onclick = () => { picked = c; roadFailed = false; map.closePopup(); render(true); $('panel').querySelector('.spots [aria-pressed=true]')?.focus({ preventScroll: true });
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
  $('abroadhead').textContent = `Nearest snow outside ${homeland ? theLand(homeland) : 'your country'}`;
  $('abroadnote').textContent = !foreign.length ? '' : `The nearest ${view === -2 ? 'falling snow by the forecast' : view < 0 ? 'snow on the ground' : 'likely snow ' + onDay(view)} in other countries${road ? ', by road' : ''}`;

  $('when').hidden = view < 0;
  $('dayhead').textContent = view < 0 ? '' : `Chance of snow ${here}, and how much in ${units === 'us' ? 'inches' : 'cm'}`;
  const todayHere = view < 0 ? 0 : hereChance(view);
  $('daynote').textContent = view < 0 || !(todayHere >= 10) ? '' : `${dayName(view, 'long')}: ${pct(todayHere)} chance ${here}, ${deepOn(view, own, home)}${hoursSaid(view, own, home)}.`;
  drawHourly(own, home);
  // surer days are set heavier
  const deep = d => deepOn(d, own, home).replace('<', '&lt;').replace(/\u00a0.*/, '');
  const tab = (v, name, value, p) => `<button type="button" data-v="${v}" aria-pressed="${v === view}">${name}<b style="font-weight:${250 + Math.round(p * 6.5)}; font-stretch:78%">${value}</b><small>${deep(v)}</small></button>`;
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

  const cuts = view === -2 ? FALLS.map(c => units === 'us' ? (c / 2.54).toFixed(1) : c) : view < 0 || depthDay() ? DEEP.map(c => units === 'us' ? Math.max(1, Math.round(c / 2.54)) : c) : CHANCE;
  if ((view === -1 || depthDay()) && units === 'us') cuts[0] = '½';
  const kinds = view < 0 ? '' : `<div class="kind" role="group" aria-label="Colour the map by">${[['', 'Chance'], ['1', 'Accumulation']].map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${!!k === byDepth}">${t}</button>`).join('')}</div>`;
  $('legend').innerHTML = `${kinds}${depthDay() ? `Snow lying by ${dayName(view, 'long') === 'Today' ? 'tonight' : dayName(view, 'long') + ' night'}, ${units === 'us' ? 'inches' : 'cm'}` : view === -2 ? `Snow falling now, ${units === 'us' ? 'inches' : 'cm'} in 3 hours` : view < 0 ? `Snow depth now, ${units === 'us' ? 'inches' : 'cm'}` : `Chance of snow ${onDay(view)}`}<div>${[['0', palette().bare], ...cuts.map((c, k) => [c, palette().tones[k]])].map(([t, c]) => `<span><i style="background:rgb(${c})"></i>${t}${view < 0 || depthDay() ? '' : '%'}</span>`).join('')}</div>${view < 0 && reports.length ? `<p>${FLAKE.replace('CLS', 'key')}Snow reported by an airport</p>` : ''}<p class="hint">${matchMedia('(pointer:coarse)').matches ? 'Tap' : 'Click'} anywhere for depth by height</p>`;

  const box = drawRoute(road || hit, road);
  if (refit) map.fitBounds(box, { paddingTopLeft: [56, 112], paddingBottomRight: [56, 104], maxZoom: 7, animate: fitted });
  fitted = true;
  drawTowns();
  fit();
}

const expired = () => days.length ? '' : `This forecast ran out on ${dateOf(meta.days.at(-1))}. The snow map needs updating.`;
/* When most of a day's new snow falls, as { from, to, all }: null if hardly any is expected. The data has six-hour steps */
function hoursOn(d, top, i) {
  const odds = top != null ? topLayer(1, d, top) : i == null ? 0 : chance(d, i);
  const b = !hours || odds < 10 ? 0 : top != null ? hours[size() * meta.days.length + d * peaks.length + top] : hours[d * size() + i];
  if (!b) return null;
  const first = (b - 1) >> 2, many = ((b - 1) & 3) + 1, start = Date.parse(meta.days[d] + 'T00:00Z') + first * 216e5;
  return { from: new Date(start), to: new Date(start + many * 216e5), all: many === 4 };
}
const oclock = t => ({ n: `${t.getHours() % 12 || 12}${t.getMinutes() ? ':' + pad(t.getMinutes()) : ''}`, half: t.getHours() < 12 ? 'am' : 'pm' });
/* The day it starts, if in the visitor's own time that isn't the day it is listed under */
const otherDay = (d, t) => { const own = t.toLocaleDateString('en-GB', { weekday: 'long' }), listed = new Date(meta.days[d] + 'T00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }); return own === listed ? '' : own; };
/* "until 6am", "6am–6pm" or "from 6pm" for a table */
function hoursShort(d, top, i) {
  const h = hoursOn(d, top, i);
  if (!h) return '';
  if (h.all) return 'all\u00a0day';
  const a = oclock(h.from), b = oclock(h.to), day = otherDay(d, h.from), word = o => o.n + o.half === '12pm' ? 'noon' : o.n + o.half;
  if (!day && !h.from.getHours()) return `until\u00a0${word(b)}`;
  if (!day && !h.to.getHours()) return `from\u00a0${word(a)}`;
  return `${day && day.slice(0, 3) + ' '}${a.n}${a.half === b.half ? '' : a.half}–${b.n}${b.half}`;
}
/* ", mostly between midday and 6pm" for a sentence */
function hoursSaid(d, top, i) {
  const h = hoursOn(d, top, i), word = t => { const o = oclock(t), s = o.n + o.half; return s === '12am' ? 'midnight' : s === '12pm' ? 'midday' : s; };
  if (!h) return '';
  const day = otherDay(d, h.from);
  if (!day && !h.all && !h.from.getHours()) return `, mostly before ${word(h.to)}`;
  if (!day && !h.all && !h.to.getHours()) return `, mostly after ${word(h.from)}`;
  return h.all ? ', on and off all day' : `, mostly between ${word(h.from)} and ${word(h.to)}${day && ` from ${day}`}`;
}
const cap = t => t && t[0].toUpperCase() + t.slice(1);
/* "Thursday before 6am", for a place with a summit's number or a square's */
const dayTime = h => cap(onDay(view).replace('on ', '')) + hoursSaid(view, h.top, h.i).replace(', mostly', '').replace(', on and off all day', ', on and off');
/* New snow on a day, in whole cm or inches: the middle forecast to the amount only 1 in 10 beats */
function deepOn(d, own, home, part = 1) {      // with both a summit and ground, part is how far up between them
  if (own === null && (home === null || !amounts)) return '';
  const at = k => own === null ? uncm(amount(k, d, home)) : part >= 1 || !amounts ? uncm(topLayer(2 + k, d, own)) : uncm(topLayer(2 + k, d, own)) * part + uncm(amount(k, d, home)) * (1 - part);
  const [lo, hi] = [at(0), at(1)].map(v => v / (units === 'us' ? 2.54 : 1));
  const a = Math.round(lo), b = Math.round(hi);
  return (hi < .1 ? '0' : hi < 1 ? '<1' : a === b ? b : `${a}–${b}`) + (units === 'us' ? '\u00a0in' : '\u00a0cm');
}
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
    const towns = match(places, 300).sort((a, b) => (b.key === q) - (a.key === q)).slice(0, 6), hills = match(byHeight, 200)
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
  setPlace({ lat: +c.latitude.toFixed(2), lon: +c.longitude.toFixed(2), name: near.startsWith('near ') ? near.slice(5) : 'Your location', here: true });
}
$('locate').onclick = async () => {
  $('note').textContent = 'Finding you…'; $('locate').setAttribute('aria-busy', true);
  const c = await whereabouts();
  $('locate').removeAttribute('aria-busy');
  if (c && places) goTo(c);
  else $('note').textContent = 'Your browser didn’t share a location. Search for a town, or click the map.';
};
/* Asked for as the page opens. Until there is an answer, or if it is no, the last or likeliest place stays */
async function useAnswer(asked) {
  const place = me, note = $('note').textContent;
  $('note').textContent = 'Share your location to see the snow nearest you.';
  // said yes on an earlier visit: there is no question to answer
  navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted' && waiting) $('note').textContent = 'Finding you…'; }).catch(() => {});
  let waiting = true;
  const c = await asked;
  waiting = false;
  if (me !== place) return;                        // they chose somewhere meanwhile
  if (c && document.activeElement !== $('search')) goTo(c); else $('note').textContent = note;
}
/* The site used to have Google Analytics: clear its cookies and the choice about them */
for (const name of document.cookie.split('; ').map(c => c.split('=')[0]).filter(n => /^_ga(_|$)/.test(n))) document.cookie = `${name}=; Max-Age=0; path=/; domain=${location.hostname}`;
try { localStorage.removeItem('snow-cookies'); } catch { /* private mode */ }
/* A link to something folded away opens it first, also when it comes from another page */
const unfold = (hash, behavior) => {
  const box = document.querySelector(hash); box.open = true;
  box.scrollIntoView({ block: 'start', behavior }); box.querySelector('summary').focus({ preventScroll: true });
};
document.addEventListener('click', e => {
  const a = e.target.closest('a[href="#ready"],a[href="#privacy"]'); if (!a) return;
  e.preventDefault(); unfold(a.getAttribute('href'), still.matches ? 'auto' : 'smooth');
});
if (/^#(ready|privacy)$/.test(location.hash)) {
  // the page grows above it as the data arrives: stay there until the visitor moves
  const hold = new ResizeObserver(() => unfold(location.hash, 'auto')), stop = () => hold.disconnect();
  hold.observe(document.body); setTimeout(stop, 8000);
  for (const e of ['wheel', 'touchstart', 'keydown', 'mousedown']) addEventListener(e, stop, { once: true, passive: true });
}
$('days').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  view = +b.dataset.v; dayPicked = true; picked = null; roadFailed = false; map.closePopup(); tiles.redraw(); render(true);
  $('days').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
};
// on the map the view stays where the visitor has moved it
function mapView(v) {
  const was = $('mapwrap').getBoundingClientRect().top;
  view = v; dayPicked = view >= 0; picked = null; roadFailed = false; map.closePopup(); tiles.redraw(); render();
  // on a phone the text above has changed length: keep the map still on the screen
  scrollBy({ top: $('mapwrap').getBoundingClientRect().top - was, behavior: 'instant' });
}
$('legend').onclick = async e => {
  const b = e.target.closest('button'); if (!b || !!b.dataset.k === byDepth) return;
  byDepth = !!b.dataset.k; tiles.redraw(); render(); drawTowns();
  $('legend').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
};
$('mapdays').onclick = e => {
  const b = e.target.closest('button'); if (!b || +b.dataset.v === view) return;
  mapView(+b.dataset.v);
  $('mapdays').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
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
  const begun = window.early?.[name];                // index.html starts on the first files before this script is here
  if (begun) delete window.early[name];
  const r = await (begun || fetch('data/' + name, { cache: 'no-cache' }));
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const b = new Uint8Array(await r.arrayBuffer());
  return unzip(b);
}
async function unzip(b) {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;      // the host already unzipped it
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const text = async name => new TextDecoder().decode(await load(name));

/* A link from one of the pages about a place, such as #place=53.48,-2.24,GB,Manchester (a mountain has its number instead
   of a country). Taken off the address at once, so that nothing else on the page can pass it on */
const linked = (() => {
  const m = /^#place=(-?[\d.]+),(-?[\d.]+),(\w+),(.+)$/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  try { return { lat: +m[1], lon: +m[2], name: decodeURIComponent(m[4]).slice(0, 80), ...(/^\d/.test(m[3]) ? { top: +m[3] } : { cc: m[3] }) }; } catch { return null; }
})();
function firstPlace() {
  if (linked && Math.abs(linked.lat) <= 90 && Math.abs(linked.lon) <= 180) return setPlace(linked);
  const saved = store.get('place');
  if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon) && saved.name) return setPlace({ ...saved, here: false });      // they may have moved since
  const city = fold((Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '));
  const p = places.find(p => fold(p.name) === city);
  if (p) setPlace({ lat: p.lat, lon: p.lon, name: p.name, ...(p.cc && { cc: p.cc }) }, `Showing ${p.name}, guessed from your time zone.`);
  else setPlace({ lat: 51.51, lon: -0.13, name: 'London' }, 'Showing London. Search for your own town.');
  try { localStorage.removeItem('snow-place'); } catch { /* a guess is not a choice */ }
}

/* Everything the answers need. tools/build_pages.mjs uses it too */
let info = null;
const about = () => info ??= text('meta.json').then(JSON.parse);
async function readData() {
  const towns = text('towns.bin');
  towns.catch(() => {});
  let packed, where, spread;
  [meta, snow, tops, seen, packed, where, spread] = await Promise.all([about(), load('snow.bin'), load('tops.bin'), load('seen.bin'), load('summits.bin'), load('countries.bin'),
    text('detail.txt').catch(() => '')]);
  const cut = where.indexOf(10);
  codes = new TextDecoder().decode(where.subarray(0, cut)).split('\t'); lands = where.subarray(cut + 1);
  if (lands.length !== 1500 * 3600) throw new Error('countries.bin is the wrong size');
  if (snow.length !== size() * (2 + meta.days.length)) throw new Error('snow.bin does not match meta.json');
  peakAt = new Int32Array(size()).fill(-1);
  // packed by tools/pack_names.py
  const n = meta.peaks, two = (k, id) => packed[k * n + id] | packed[(k + 1) * n + id] << 8, less = b => b << 24 >> 24, small = b => b << 16 >> 16;
  let cell = 0, high = 0;
  peaks = new TextDecoder().decode(packed.subarray(8 * n)).split('\n').map((name, id) => {
    cell += two(0, id); high += small(two(4, id));
    const lon = cell % 1440 * 25 - 18000 + less(packed[3 * n + id]);
    peakAt[cell] = id;
    return { id, cell, lat: (9000 - Math.floor(cell / 1440) * 25 + less(packed[2 * n + id])) / 100, lon: (lon < -18000 ? lon + 36000 : lon) / 100, high, ground: high - small(two(6, id)), name };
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
  squares = spread;
  const [name, cc, region, lat, lon] = (await towns).split('\n').map(l => l.split('\t'));
  places = name.map((name, k) => ({ name, cc: cc[k], region: region[k], lat: +lat[k], lon: +lon[k] }));
}
/* Only the map needs these, so they come after the answer. Nothing is drawn before them */
let mapReady = null;
async function readMap() {
  const [outline, high] = await Promise.all([text('map.json').then(JSON.parse), load('terrain.bin')]);
  land = outline.land.flatMap(whole).map(shape); borders = outline.borders.map(shape); terrain = high;
}

async function start() {
  const asked = linked ? null : whereabouts();   // someone who came for one place isn’t moved to another
  const lang = navigator.language || '';
  units = store.get('units') || (/-US$/.test(lang) ? 'us' : /-GB$/.test(lang) ? 'mi' : 'km');
  $('units').value = units;
  const falling = getFall().catch(e => { console.warn('falling:', e); return null; });
  let fix = null;
  asked?.then(c => { fix = c; });
  try {
    await readData();
  } catch (e) {
    console.error(e);
    $('lead').textContent = 'The map didn’t load';
    $('far').textContent = 'Sorry';
    $('what').textContent = location.protocol === 'file:' ? 'This page needs a web server. See the README.' : 'Check your connection and reload the page.';
    return;
  }
  $('runs').textContent = meta.members;  $('sharper').hidden = !meta.harmonie;
  $('tops').textContent = peaks.length.toLocaleString('en-GB');
  new ResizeObserver(fit).observe($('panel').offsetWidth ? $('panel') : $('answer'));
  document.fonts?.ready.then(fit);
  days = meta.days.map((d, i) => i).filter(i => meta.days[i] >= localToday());

  mapReady = readMap();
  mapReady.catch(e => console.error('map:', e));
  map = L.map('map', { minZoom: 2, maxZoom: 10, attributionControl: false, zoomControl: false, maxBounds: [[-85, -540], [85, 540]], worldCopyJump: true }).setView([54, -2], 5);
  L.control.zoom({ position: 'topright' }).addTo(map);
  tiles = new SnowTiles({ minZoom: 2, maxZoom: 10 }).addTo(map);
  towns = L.layerGroup().addTo(map); route = L.layerGroup().addTo(map); reportDots = L.layerGroup().addTo(map);
  map.on('moveend resize', drawTowns); map.on('click', popup);
  map.on('popupopen popupclose', e => $('mapwrap').classList.toggle('open', e.type === 'popupopen'));
  // the key gives way to a card that needs its corner
  const clear = () => {
    const card = map._popup?.getElement()?.getBoundingClientRect(), key = $('legend').getBoundingClientRect();
    $('legend').classList.toggle('under', $('mapwrap').classList.contains('open') && !!card && card.left < key.right && card.right > key.left && card.top < key.bottom && card.bottom > key.top);
  };
  map.on('popupopen popupclose move moveend', clear);
  // opens on the snow falling now, or on the ground if that can't be had soon. A page about a place links to its snow on the ground
  const useFall = f => { fall3 = f; fallTried = true; };
  await Promise.race([falling.then(useFall), new Promise(r => setTimeout(r, 1500))]);
  if (fall3 && !linked) view = -2;
  if (fix) goTo(fix); else firstPlace();             // already found: no other place first
  if (!days.length) $('note').textContent = expired();
  if (asked && !fix) useAnswer(asked);

  mapReady.then(() => load('relief.bin')).then(q => { relief = unroll(q, 3600); tiles.redraw(); }).catch(e => console.warn('hills:', e));
  isDark.addEventListener('change', () => { tiles.redraw(); render(); });
  if (!fallTried) falling.then(() => { if (fall3) tiles.redraw(); render(); });
  Promise.all([load('ratings.bin'), load('ground.bin')]).then(([r, g]) => {
    if (r.length === peaks.length * 3 * (4 + meta.days.length) && g.length === size() * (3 + meta.days.length)) { ratings = r; ground = g; render(); }
  }).catch(e => console.warn('ratings:', e));
  // live reports: asked for again every five minutes while the page is being looked at
  getReports().then(none => { if (!none) setInterval(() => { if (!document.hidden) getReports(); }, 3e5); });
  load('hours.bin').then(h => { if (h.length === (size() + peaks.length) * meta.days.length) { hours = h; render(); } }).catch(e => console.warn('hours:', e));
  getHourly().then(render).catch(e => console.warn('by the hour:', e));
  const extra = await load('amounts.bin').catch(() => null);
  if (extra && extra.length === size() * 2 * meta.days.length) { amounts = extra; render(); }
}
start();
}
