{
const $ = id => document.getElementById(id);
const RAD = Math.PI / 180, SEA = 255;
const LIKELY = 50;                       // % of forecast runs that counts as "likely"
const LYING = 1;                         // cm that counts as snow on the ground
const BARE = [104, 124, 92];
const TONES = [[139, 154, 132], [174, 186, 174], [208, 216, 212], [233, 238, 238], [255, 255, 255]];
const CHANCE = [10, 30, 50, 70, 90], DEEP = [1, 5, 15, 40, 100];

let meta, snow, amounts, land = [], borders = [], places = [];
let days = [];                           // indexes of forecast days that are not over
let me = null, view = -1;                // view: -1 = on the ground, otherwise a forecast day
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

function far(km, short) {
  const miles = units !== 'km', n = miles ? km / 1.609344 : km;
  const r = n < 10 ? 10 : n < 200 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10;
  return `${n < 10 ? 'Under ' : ''}${r.toLocaleString('en-GB')} ${miles ? (short ? 'mi' : 'miles') : 'km'}`;
}
function thick(cm) {
  if (units === 'us') { const n = cm / 2.54; return n < 0.1 ? '0 in' : (n < 3 ? n.toFixed(1) : Math.round(n)) + ' in'; }
  return cm < 0.1 ? '0 cm' : (cm < 1 ? cm.toFixed(1) : Math.round(cm)) + ' cm';
}
const depthText = cm => cm > 500 ? 'over ' + thick(500) : thick(cm);
const pct = p => p === 0 ? '0%' : p < 5 ? '<5%' : p + '%';

/* ---------- the grid ---------- */
const size = () => meta.rows * meta.cols;
const height = i => snow[i];
const depth = i => uncm(snow[size() + i]);
const chance = (d, i) => snow[(2 + d) * size() + i];
const amount = (kind, d, i) => amounts ? amounts[(kind * meta.days.length + d) * size() + i] : null; // 0 middle, 1 high, 2 chance of 10 cm
const cellLat = r => meta.north - r * meta.step, cellLon = c => meta.west + c * meta.step;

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
function nearest(from, layer, min) {
  const home = cellAt(from.lat, from.lon), off = layer * size();
  if (home !== null && snow[off + home] >= min) return { km: 0, i: home };
  const cosHere = Math.cos(from.lat * RAD), lonPart = new Float64Array(meta.cols);
  for (let c = 0; c < meta.cols; c++) lonPart[c] = Math.sin((cellLon(c) - from.lon) * RAD / 2) ** 2;
  let best = Infinity, at = -1;
  for (let r = 0; r < meta.rows; r++) {
    const la = cellLat(r), a = Math.sin((la - from.lat) * RAD / 2) ** 2, b = cosHere * Math.cos(la * RAD);
    if (a >= best) continue;
    for (let c = 0, i = r * meta.cols; c < meta.cols; c++, i++) {
      if (snow[off + i] < min || snow[i] === SEA) continue;
      const h = a + b * lonPart[c];
      if (h < best) { best = h; at = i; }
    }
  }
  if (at < 0) return null;
  return { km: 12742 * Math.asin(Math.sqrt(best)), i: at, lat: cellLat(Math.floor(at / meta.cols)), lon: cellLon(at % meta.cols) };
}
const logByte = cm => Math.round(20 * Math.log2(1 + cm));
const nearestLying = (p, cm) => nearest(p, 1, logByte(cm));
const nearestChance = (p, d, min) => nearest(p, 2 + d, min);

function nameNear(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of places) {
    if (Math.abs(p.lat - lat) > 3) continue;
    const d = dist(lat, lon, p.lat, p.lon);
    if (d < bd) { bd = d; best = p; }
  }
  if (!best || bd > 250) return '';
  return bd < 20 ? 'near ' + best.name : `${far(bd).toLowerCase()} ${compass(bearing(best.lat, best.lon, lat, lon))} of ${best.name}`;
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

  const off = (view < 0 ? 1 : 2 + view) * size(), cuts = view < 0 ? DEEP.map(logByte) : CHANCE;
  const side = 256, img = new ImageData(side, side), half = 0.5 / side;
  for (let y = 0; y < side; y++) {
    const m = y0 + (y / side + half) * w, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) / RAD;
    const fr = Math.max(0, Math.min(meta.rows - 1.001, (meta.north - lat) / meta.step)), r = Math.floor(fr), v = fr - r;
    const unknown = lat < cellLat(meta.rows - 1);
    for (let x = 0; x < side; x++) {
      const fc = (x0 + (x / side + half) * w) * 360 / meta.step, c = Math.floor(fc) % meta.cols, u = fc - Math.floor(fc), c1 = (c + 1) % meta.cols;
      const a = off + r * meta.cols, b = a + meta.cols;
      const val = (snow[a + c] * (1 - u) + snow[a + c1] * u) * (1 - v) + (snow[b + c] * (1 - u) + snow[b + c1] * u) * v;
      let k = 4; while (k >= 0 && val < cuts[k]) k--;
      const col = unknown ? TONES[4] : k < 0 ? BARE : TONES[k], o = (y * side + x) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
  }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = side;
  tmp.getContext('2d').putImageData(img, 0, 0);

  g.clearRect(0, 0, px, px);
  g.save(); trace(land); g.clip('evenodd'); g.drawImage(tmp, 0, 0, px, px); g.restore();
  g.lineWidth = px / 256; g.lineJoin = 'round';
  trace(land, true); g.strokeStyle = '#0b2329'; g.stroke();
  if (z >= 3) { trace(borders, true); g.strokeStyle = 'rgba(16,38,43,.45)'; g.stroke(); }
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
  for (const p of places) {                       // already biggest first
    if (shown >= max) break;
    if (!b.contains([p.lat, p.lon])) continue;
    const q = map.latLngToContainerPoint([p.lat, p.lon]), wide = p.name.length * 8 + 14;
    const box = [q.x - 6, q.y - 12, q.x + wide, q.y + 12];
    if (box[2] > s.x || taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box); shown++;
    const text = document.createElement('span'); text.textContent = p.name;
    L.marker([p.lat, p.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'town', html: text, iconSize: [wide, 16], iconAnchor: [0, 7] }) }).addTo(towns);
  }
}

function drawRoute(hit) {
  route.clearLayers();
  const dot = (p, fill) => L.circleMarker(p, { radius: 8, color: '#10262b', weight: 2.5, fillColor: fill, fillOpacity: 1, interactive: false }).addTo(route);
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
    L.polyline(line, { color: '#10262b', weight: 7, interactive: false }).addTo(route);
    L.polyline(line, { color: '#ff5a26', weight: 4, interactive: false }).addTo(route);
    const up = hit.lat >= me.lat;
    dot(line[40], '#fff').bindTooltip(far(hit.km, true), { permanent: true, direction: up ? 'top' : 'bottom', offset: [0, up ? -8 : 8], className: 'tag' });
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
    const near = nameNear(lat, lng);
    line(near ? near[0].toUpperCase() + near.slice(1) : `${lat.toFixed(1)}, ${lng.toFixed(1)}`, 'b');
    line(view < 0 ? (depth(i) >= LYING ? `${depthText(depth(i))} of snow on the ground` : 'No snow on the ground') : `${pct(chance(view, i))} chance of snow ${onDay(view)}`);
    line(`${far(dist(me.lat, me.lon, lat, lng))} from ${me.name}`);
    const b = line('Measure from here', 'button');
    b.type = 'button';
    b.onclick = () => { map.closePopup(); setPlace({ lat, lon: lng, name: near ? near.replace(/^near /, '') : 'this spot' }); };
  }
  L.popup({ closeButton: true }).setLatLng(e.latlng).setContent(box).openOn(map);
}

/* ---------- panel ---------- */
function render(refit) {
  if (!me || !snow) return;
  const home = cellAt(me.lat, me.lon), hit = view < 0 ? nearestLying(me, LYING) : nearestChance(me, view, LIKELY);
  const fresh = Date.now() - Date.parse(meta.ground) < 36 * 36e5;
  const s = $('sign');

  $('search').value = me.name;
  s.classList.toggle('here', !hit || !hit.km);
  if (!hit) {
    $('far').textContent = 'No snow in sight';
    $('what').textContent = view < 0 ? 'No lying snow found anywhere on the map.' : `Nowhere on the map is likely to see snow ${onDay(view)}.`;
  } else if (!hit.km) {
    $('far').textContent = view < 0 ? 'Snow where you are' : 'Snow is likely here';
    $('what').textContent = view < 0 ? `About ${depthText(depth(hit.i))} on the ground around ${me.name}.` : `${pct(chance(view, hit.i))} chance around ${me.name} ${onDay(view)}.`;
  } else {
    const b = bearing(me.lat, me.lon, hit.lat, hit.lon), near = nameNear(hit.lat, hit.lon);
    $('arrow').style.transform = `rotate(${b}deg)`;
    $('far').textContent = far(hit.km);
    $('what').textContent = view < 0
      ? `${compass(b)} to snow on the ground: ${depthText(depth(hit.i))} deep${near ? ', ' + near : ''}.`
      : `${compass(b)} to likely snow ${onDay(view)}: ${pct(chance(view, hit.i))} chance${near ? ', ' + near : ''}.`;
    $('what').textContent = $('what').textContent.replace(/^./, c => c.toUpperCase());
  }

  const tab = (v, name, value) => `<button type="button" data-v="${v}" aria-pressed="${v === view}">${name}<b>${value}</b></button>`;
  $('days').innerHTML = tab(-1, fresh ? 'Lying now' : dateOf(meta.ground), home === null ? '–' : depthText(depth(home)).replace('over ', '>'))
    + days.map(d => tab(d, dayName(d, 'short'), home === null ? '–' : pct(chance(d, home)).replace('<', '&lt;'))).join('');

  // distance to deeper, or surer, snow
  const steps = view < 0
    ? [[units === 'us' ? 2.54 : 1], [units === 'us' ? 12.7 : 10], [units === 'us' ? 25.4 : 30], [units === 'us' ? 61 : 60]].map(([cm]) => [thick(cm).replace('.0', '') + '+', nearestLying(me, cm)])
    : [30, 50, 70, 90].map(p => [p + '%+', nearestChance(me, view, p)]);
  const most = Math.max(1, ...steps.map(([, h]) => h ? h.km : 0));
  $('barhead').textContent = view < 0 ? 'How far to deeper snow' : `How far to surer snow ${onDay(view)}`;
  $('bars').innerHTML = steps.map(([name, h]) => `<div class="bar"><span>${name}</span><i style="width:${h ? h.km / most * 100 : 0}%"></i><span>${!h ? 'None' : h.km ? far(h.km, true).replace('Under ', '&lt;') : 'Here'}</span></div>`).join('');

  $('heavyhead').textContent = units === 'us' ? '4 in+' : '10 cm+';
  const cell = (kind, d) => home === null ? '–' : !amounts ? '…' : kind === 2 ? pct(amount(2, d, home)).replace('<', '&lt;') : thick(uncm(amount(kind, d, home)));
  $('week').innerHTML = days.map(d => `<tr><td>${dayName(d, 'short')}</td><td>${home === null ? '–' : pct(chance(d, home)).replace('<', '&lt;')}</td><td>${cell(2, d)}</td><td>${cell(0, d)}</td><td>${cell(1, d)}</td></tr>`).join('');
  $('spot').textContent = home === null ? 'This spot is too far out to sea for a land forecast.'
    : `The forecast square around ${me.name} averages about ${units === 'us' ? Math.round(height(home) * 25 * 3.281 / 50) * 50 + ' ft' : height(home) * 25 + ' m'} above sea level. Ground well above that is colder and more likely to have snow.`;
  $('stamp').textContent = `Snow on the ground: ${dateOf(meta.ground)}, ${meta.ground.slice(11, 16)} UTC. Forecast made: ${dateOf(meta.run)}, ${meta.run.slice(11, 16)} UTC.`;

  const cuts = view < 0 ? DEEP.map(c => units === 'us' ? Math.max(1, Math.round(c / 2.54)) : c) : CHANCE;
  if (view < 0 && units === 'us') cuts[0] = '½';
  $('legend').innerHTML = `${view < 0 ? `Snow on the ground, ${units === 'us' ? 'inches' : 'cm'}` : `Chance of snow ${onDay(view)}`}<div>${[['0', BARE], ...cuts.map((c, k) => [c, TONES[k]])].map(([t, c]) => `<span><i style="background:rgb(${c})"></i>${t}${view < 0 ? '' : '%'}</span>`).join('')}</div>`;

  const box = drawRoute(hit);
  if (refit) map.fitBounds(box, { padding: [56, 72], maxZoom: 7, animate: fitted });
  fitted = true;
  drawTowns();
}

function setPlace(p, note = '') {
  me = p; store.set('place', p);
  $('note').textContent = note;
  render(true);
}

/* ---------- search ---------- */
let found = [], pick = -1;
const country = (() => { try { const n = new Intl.DisplayNames(['en'], { type: 'region' }); return c => { try { return n.of(c); } catch { return c; } }; } catch { return c => c; } })();
function closeList() { $('matches').hidden = true; pick = -1; $('search').setAttribute('aria-expanded', 'false'); $('search').removeAttribute('aria-activedescendant'); }
function showList() {
  const q = fold($('search').value), list = $('matches');
  found = [];
  if (q.length > 1) for (const p of places) { if ((p.key ??= fold(p.name)).startsWith(q)) { found.push(p); if (found.length === 6) break; } }
  pick = found.length ? 0 : -1;
  list.replaceChildren(...(found.length ? found : [null]).map((p, k) => {
    const li = document.createElement('li');
    if (!p) { li.textContent = places.length ? 'No town found. Try a bigger one nearby, or click the map.' : 'Loading towns…'; return li; }
    li.id = 'm' + k; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', k === pick);
    const small = document.createElement('small'); small.textContent = [p.region, country(p.cc)].filter(Boolean).join(', ');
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
function choose(p) { closeList(); $('search').blur(); setPlace({ lat: p.lat, lon: p.lon, name: p.name }); }

$('search').onfocus = e => e.target.select();
$('search').oninput = showList;
$('search').onblur = () => { closeList(); if (me) $('search').value = me.name; };
$('search').onkeydown = e => {
  if (e.key === 'Escape') return closeList();
  if ($('matches').hidden || !found.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; mark(); }
  if (e.key === 'Enter') { e.preventDefault(); choose(found[pick]); }
};

$('locate').onclick = () => {
  const no = () => { $('note').textContent = 'Your browser didn’t share a location. Search for a town, or click the map.'; };
  if (!navigator.geolocation) return no();
  $('note').textContent = 'Finding you…';
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    const near = nameNear(c.latitude, c.longitude);
    // two decimals is about 1 km: plenty for this, and nothing more exact is kept
    setPlace({ lat: +c.latitude.toFixed(2), lon: +c.longitude.toFixed(2), name: near.startsWith('near ') ? near.slice(5) : 'your location' });
  }, no, { timeout: 12000, maximumAge: 6e5 });
};
$('days').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  view = +b.dataset.v; map.closePopup(); tiles.redraw(); render(true);
  $('days').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
};
$('units').onchange = e => { units = e.target.value; store.set('units', units); map?.closePopup(); render(); };

/* ---------- start ---------- */
async function load(name) {
  const r = await fetch('data/' + name);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const b = new Uint8Array(await r.arrayBuffer());
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;      // the host already unzipped it
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const text = async name => new TextDecoder().decode(await load(name));

function firstPlace() {
  const saved = store.get('place');
  if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon) && saved.name) return setPlace(saved);
  const city = fold((Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '));
  const p = places.find(p => fold(p.name) === city);
  if (p) setPlace({ lat: p.lat, lon: p.lon, name: p.name }, `Showing ${p.name}, guessed from your time zone.`);
  else setPlace({ lat: 51.51, lon: -0.13, name: 'London' }, 'Showing London. Search for your own town.');
  try { localStorage.removeItem('snow-place'); } catch { /* a guess is not a choice */ }
}

async function start() {
  const lang = navigator.language || '';
  units = store.get('units') || (/-US$/.test(lang) ? 'us' : /-GB$/.test(lang) ? 'mi' : 'km');
  $('units').value = units;
  try {
    const towns = text('places.bin');
    towns.catch(() => {});
    let outline;
    [meta, snow, outline] = await Promise.all([text('meta.json').then(JSON.parse), load('snow.bin'), text('map.json').then(JSON.parse)]);
    if (snow.length !== size() * (2 + meta.days.length)) throw new Error('snow.bin does not match meta.json');
    land = outline.land.map(shape); borders = outline.borders.map(shape);
    places = (await towns).split('\n').map(l => { const [name, cc, region, lat, lon] = l.split('\t'); return { name, cc, region, lat: +lat, lon: +lon }; });
  } catch (e) {
    console.error(e);
    $('sign').classList.add('here');
    $('far').textContent = 'Map not loaded';
    $('what').textContent = location.protocol === 'file:' ? 'This page needs a web server. See the README.' : 'Check your connection and reload the page.';
    return;
  }
  $('runs').textContent = meta.members;
  days = meta.days.map((d, i) => i).filter(i => meta.days[i] >= localToday());

  map = L.map('map', { minZoom: 2, maxZoom: 9, attributionControl: false, zoomControl: false, maxBounds: [[-85, -540], [85, 540]], worldCopyJump: true }).setView([54, -2], 5);
  L.control.zoom({ position: 'topright' }).addTo(map);
  tiles = new SnowTiles({ minZoom: 2, maxZoom: 9 }).addTo(map);
  towns = L.layerGroup().addTo(map); route = L.layerGroup().addTo(map);
  map.on('moveend resize', drawTowns); map.on('click', popup);
  firstPlace();
  if (!days.length) $('note').textContent = `This forecast ran out on ${dateOf(meta.days.at(-1))}. The snow map needs updating.`;

  const extra = await load('amounts.bin').catch(() => null);
  if (extra && extra.length === size() * 3 * meta.days.length) { amounts = extra; render(); }
}
start();
}
