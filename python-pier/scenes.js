/* Every picture: Pip the python, the pier, and a scene for each stall
   that redraws from whatever the learner's program prints. */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;

/* ---------- Pip: 200 x 200, sitting on y=190 ---------- */
const WEAR = {
  shades: `<path d="M60 58h34v12a13 13 0 0 1-30 0zM106 58h34l-4 12a13 13 0 0 1-30 0z" fill="#16283a"/><path d="M92 61h16" stroke="#16283a" stroke-width="5"/><path d="M67 62l9 0M113 62l9 0" stroke="#fff" stroke-width="3" opacity=".7"/>`,
  stars: [77, 123].map(x => `<path transform="translate(${x} 64)" d="M0-21l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill="#ffd23f" stroke="#b36b00" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${x}" cy="65" r="6" fill="#16283a"/>`).join(''),
  scarf: `<path d="M64 108q36 20 72 0l3 17q-39 20-78 0z" fill="#e8316b"/><path d="M118 124l22-6 9 42-22 5z" fill="#e8316b"/><path d="M80 114l-2 17M100 118v18M120 114l3 17M124 140l22-6M127 152l21-5" stroke="#fff" stroke-width="6"/>`,
  medal: `<path d="M72 110l28 34 28-34" fill="none" stroke="#1479b8" stroke-width="9"/><circle cx="100" cy="150" r="17" fill="#ffd23f" stroke="#c98a00" stroke-width="3"/><path d="M100 140l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z" fill="#c98a00"/>`,
  bucket: `<path d="M66 34q4-28 34-28t34 28l5 10H61z" fill="#1479b8"/><path d="M61 36h78l14 15q-53 12-106 0z" fill="#0d5f94"/><path d="M66 31q34 8 68 0" stroke="#fff" stroke-width="5" fill="none"/>`,
  party: `<path d="M100-24l28 62q-28 10-56 0z" fill="#ffd23f"/><path d="M89 1l26 12M80 21l44 13" stroke="#e8316b" stroke-width="7"/><circle cx="100" cy="-24" r="9" fill="#e8316b"/>`,
  crown: `<path d="M66 40l-7-42 22 18L100-12l19 28 22-18-7 42q-34 9-68 0z" fill="#ffd23f" stroke="#c98a00" stroke-width="3" stroke-linejoin="round"/><circle cx="100" cy="27" r="6" fill="#e8316b"/><circle cx="79" cy="28" r="4" fill="#1479b8"/><circle cx="121" cy="28" r="4" fill="#1479b8"/>`,
};
function pip(worn = [], happy = false) {
  return `<g class="pip${happy ? ' happy' : ''}">
  <ellipse cx="100" cy="190" rx="84" ry="8" fill="#16283a" opacity=".22"/>
  <path d="M172 170q26-4 20-28" fill="none" stroke="#2c9c58" stroke-width="13" stroke-linecap="round"/>
  <rect x="18" y="152" width="164" height="38" rx="19" fill="#2c9c58"/><path d="M26 178q74 14 148 0" stroke="#1d7a42" stroke-width="7" fill="none" stroke-linecap="round"/>
  <rect x="38" y="124" width="124" height="36" rx="18" fill="#43bd70"/><path d="M48 149q52 11 104 0" stroke="#2c9c58" stroke-width="6" fill="none" stroke-linecap="round"/>
  ${[40, 72, 104, 136].map(x => `<path d="M${x} 165l9-7 9 7-9 7z" fill="#ffd23f"/>`).join('')}
  <path d="M76 138V88h48v50q-24 10-48 0z" fill="#43bd70"/><path d="M88 100h24v38q-12 4-24 0z" fill="#d8f2b8"/>
  <path d="M100 20c32 0 50 18 50 42s-20 44-50 44-50-20-50-44 18-42 50-42z" fill="#43bd70"/>
  <path d="M62 38q14-14 36-13" stroke="#8fe0a8" stroke-width="7" fill="none" stroke-linecap="round"/>
  <g class="eyes"><circle cx="77" cy="62" r="14" fill="#fff"/><circle cx="123" cy="62" r="14" fill="#fff"/><circle cx="79" cy="64" r="8" fill="#16283a"/><circle cx="121" cy="64" r="8" fill="#16283a"/><circle cx="82" cy="60" r="3" fill="#fff"/><circle cx="124" cy="60" r="3" fill="#fff"/></g>
  <circle cx="63" cy="83" r="6" fill="#f4a261" opacity=".7"/><circle cx="137" cy="83" r="6" fill="#f4a261" opacity=".7"/>
  ${happy ? '<path d="M82 82q18 22 36 0z" fill="#16283a"/><path d="M92 90q8 6 16 0l-3 4h-10z" fill="#e8316b"/>' : '<path d="M84 84q16 12 32 0" stroke="#16283a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M100 90v11m0 0l-5 6m5-6l5 6" stroke="#e8316b" stroke-width="3" fill="none" stroke-linecap="round"/>'}
  ${['neck', 'eyes', 'head'].map(slot => PRIZES.filter(p => p.slot === slot && worn.includes(p.id)).map(p => WEAR[p.id]).join('')).join('')}
</g>`;
}

/* ---------- Small things on each stall's counter, 120 x 80 ---------- */
const PROPS = {
  rock: times(5, i => `<rect x="${12 + i * 21}" y="${18 + i % 2 * 10}" width="13" height="62" rx="5" fill="${i % 2 ? '#fff' : '#ff8db0'}"/><path d="M${12 + i * 21} ${36 + i % 2 * 10}l13-8M${12 + i * 21} ${56 + i % 2 * 10}l13-8" stroke="${i % 2 ? '#e8316b' : '#fff'}" stroke-width="5"/>`),
  tickets: `<g transform="rotate(-8 60 44)"><path d="M12 22h96v13a8 8 0 0 0 0 16v13H12V51a8 8 0 0 0 0-16z" fill="#ffd23f"/><path d="M36 24v38" stroke="#b36b00" stroke-width="3" stroke-dasharray="5 4"/><path d="M50 36h46M50 49h30" stroke="#16283a" stroke-width="5"/></g>`,
  chippy: times(7, i => `<rect x="${32 + i * 8}" y="${8 + (i * 7) % 15}" width="7" height="46" fill="${i % 2 ? '#ffd23f' : '#f2b705'}" transform="rotate(${(i - 3) * 5} 60 60)"/>`) + `<path d="M24 36h72l-12 44H36z" fill="#fff"/><path d="M24 36h72l-3 10H27z" fill="#cfe4ee"/><path d="M34 56h48M37 66h40" stroke="#9db4c0" stroke-width="3"/>`,
  wheel: `<rect x="50" y="6" width="22" height="74" fill="#fff"/><path d="M50 14h12M50 28h8M50 42h12M50 56h8M50 70h12" stroke="#16283a" stroke-width="3"/><path d="M30 42h52" stroke="#e8316b" stroke-width="6"/><path d="M82 32l16 10-16 10z" fill="#e8316b"/>`,
  pennies: times(9, i => `<ellipse cx="${26 + i % 3 * 34}" cy="${72 - Math.floor(i / 3) * 15}" rx="17" ry="7" fill="#e79a3c" stroke="#9c5410" stroke-width="3"/>`) + `<circle cx="60" cy="18" r="13" fill="#e79a3c" stroke="#9c5410" stroke-width="3"/><path d="M55 14q5-5 9 0t-9 10h10" stroke="#7a3d05" stroke-width="3" fill="none"/>`,
  ghost: `<path d="M34 80V40a26 28 0 0 1 52 0v40l-9-8-8 8-9-8-9 8-8-8z" fill="#fff"/><circle cx="51" cy="42" r="5" fill="#16283a"/><circle cx="69" cy="42" r="5" fill="#16283a"/><ellipse cx="60" cy="56" rx="6" ry="8" fill="#16283a"/>`,
  claw: `<rect x="22" y="4" width="76" height="76" rx="6" fill="#bfe9f5"/><path d="M60 4v18m-13 18q-2-16 13-18 15 2 13 18" stroke="#16283a" stroke-width="5" fill="none"/><circle cx="40" cy="68" r="11" fill="#ffd23f"/><circle cx="62" cy="69" r="10" fill="#e8316b"/><circle cx="82" cy="68" r="11" fill="#43bd70"/>`,
  ices: `<path d="M42 40h36L60 82z" fill="#e5a34b"/><path d="M48 46l20 16M72 46L53 62" stroke="#a9681c" stroke-width="3"/><circle cx="60" cy="30" r="20" fill="#fff4d6"/><circle cx="60" cy="12" r="14" fill="#ffb3cb"/><path d="M70 8l14-14 6 5-15 17z" fill="#7a4a21"/>`,
};

/* ---------- The pier: 1440 x 560 ---------- */
function pier(stalls, done, next, worn, far) {
  const X = i => 26 + i * 175, spokes = 12, bright = ['#e8316b', '#ffd23f', '#1479b8', '#fff'];
  const stall = (s, i) => {
    const n = done(s), of = s.tasks.length, all = n === of;
    return `<a href="#${s.id}" class="stall" aria-label="${s.name}: ${s.topic}. ${n} of ${of} done"><g transform="translate(${X(i)} 206)">
      <rect y="52" width="162" height="142" fill="${s.hue}"/><rect x="10" y="62" width="142" height="86" fill="#16283a" opacity=".32"/>
      <g transform="translate(21 66)">${PROPS[s.id]}</g>
      <rect x="-5" y="146" width="172" height="14" fill="#fff5dc"/><rect x="-5" y="156" width="172" height="5" fill="#d9b98a"/>
      ${times(of, k => `<circle cx="${20 + k * 18}" cy="177" r="7" fill="${k < n ? '#ffd23f' : '#16283a'}" ${k < n ? '' : 'opacity=".3"'}/>`)}
      ${times(6, k => `<path d="M${-6 + k * 29} 28h29v30a14.5 12 0 0 1-29 0z" fill="${k % 2 ? '#fff' : s.hue}"/>`)}<path d="M-6 28h174v6H-6z" fill="#16283a" opacity=".12"/>
      <rect x="4" y="-8" width="154" height="38" rx="8" fill="#fff"/><rect x="4" y="-8" width="154" height="38" rx="8" fill="none" stroke="${s.hue}" stroke-width="4"/>
      <text x="81" y="18" text-anchor="middle" class="sign">${s.name}</text>
      ${all ? `<path d="M81-8v-44" stroke="#16283a" stroke-width="4"/><path class="flag" d="M83-52h46l-11 12 11 12H83z" fill="#ffd23f"/>` : ''}
    </g></a>`;
  };
  const at = stalls.findIndex(s => s.id === next);
  return `<svg viewBox="0 0 1440 560" preserveAspectRatio="xMidYMax slice" role="group" aria-label="${far ? 'The far end of the pier' : 'The pier'}. Choose a stall.">
  <defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sea1"/><stop offset="1" class="sea2"/></linearGradient></defs>
  <circle cx="1240" cy="86" r="52" class="sun"/>
  <g class="cloud"><path d="M930 98a22 22 0 0 1 40-12 28 28 0 0 1 50 8 18 18 0 0 1 0 36h-84a16 16 0 0 1-6-32z${far ? '' : 'M190 82a16 16 0 0 1 30-8 20 20 0 0 1 36 6 13 13 0 0 1 0 26h-62a12 12 0 0 1-4-24z'}"/></g>
  <g fill="none" class="gull" stroke-width="5" stroke-linecap="round"><path d="M1090 60q14-16 24 0 12-16 26-2"/><path d="M1150 100q10-12 18 0 9-12 20-2"/></g>
  ${far ? FAR_SKY : `<g transform="translate(638 196)"><path d="M0 0l-74 220M0 0l74 220" stroke="#fff" stroke-width="13"/><g class="spin">
    <circle r="158" fill="none" stroke="#7a3fb0" stroke-width="10"/><circle r="128" fill="none" stroke="#fff" stroke-width="4"/>
    ${times(spokes, i => { const a = i * 2 * Math.PI / spokes, x = Math.cos(a) * 158, y = Math.sin(a) * 158; return `<path d="M0 0L${x} ${y}" stroke="#fff" stroke-width="4"/><circle cx="${x}" cy="${y}" r="17" fill="${bright[i % 3]}" stroke="#fff" stroke-width="4"/>`; })}
    </g><circle r="20" fill="#ffd23f"/></g>`}
  <rect y="414" width="1440" height="146" fill="url(#sea)"/>
  <path d="M0 414q30 10 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0" class="foam" fill="none" stroke-width="4"/>
  ${times(17, i => `<path d="M${22 + i * 87} 418v112" stroke="#6b4226" stroke-width="13"/>${i < 16 ? `<path d="M${22 + i * 87} 430l87 70M${109 + i * 87} 430l-87 70" stroke="#6b4226" stroke-width="5" opacity=".7"/>` : ''}<ellipse cx="${22 + i * 87}" cy="530" rx="17" ry="5" class="ripple"/>`)}
  ${stalls.map(stall).join('')}
  <rect y="398" width="1440" height="26" fill="#c98b52"/><rect y="418" width="1440" height="9" fill="#8a5730"/>
  ${times(48, i => `<path d="M${i * 30 + 8} 399v19" stroke="#a96e3b" stroke-width="2.5"/>`)}
  ${at < 0 ? '' : `<g transform="translate(${X(at) + 104} 334) scale(.42)" pointer-events="none">${pip(worn, done(stalls[at]) === stalls[at].tasks.length)}</g>`}
  <path d="M0 520q40-12 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0 80 0v44H0z" class="front"/>
  </svg>`;
}

/* ---------- Stall scenes: 600 x 220. `out` is the printed lines. ---------- */
const label = (s, x, y, size, max, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" ${s.length * size * .62 > max ? `textLength="${max}" lengthAdjust="spacingAndGlyphs"` : ''} ${extra}>${esc(s)}</text>`;
const SCENES = {
  rock(out) {
    const l = out.length ? out.slice(-3) : [''], h = l.length > 1 ? 46 : 84;
    return l.map((t, i) => { const y = l.length > 1 ? 28 + i * 60 : 66, r = h / 2;
      return `<rect x="24" y="${y}" width="410" height="${h}" rx="${r}" fill="#e8316b"/><path d="M${24 + r * .3} ${y + h * .78}H${434 - r * .3}A${r} ${r} 0 0 1 ${434 - r} ${y + h}H${24 + r}A${r} ${r} 0 0 1 ${24 + r * .3} ${y + h * .78}z" fill="#b01a4e"/><rect x="40" y="${y + 6}" width="350" height="${h * .14}" rx="4" fill="#fff" opacity=".45"/><circle cx="${434 - r}" cy="${y + r}" r="${r}" fill="#fff"/><circle cx="${434 - r}" cy="${y + r}" r="${r * .74}" fill="#ffc4d6"/><circle cx="${434 - r}" cy="${y + r}" r="${r * .4}" fill="#e8316b"/>${label(clip(t, 24), 50, y + h * .66, h * .48, 370 - h, 'fill="#fff" class="big"')}`; }).join('');
  },
  tickets(out) {
    const l = out.slice(-3);
    return `<g transform="rotate(-3 230 110)"><path d="M26 36h410v48a26 26 0 0 0 0 52v48H26v-48a26 26 0 0 0 0-52z" fill="#fff5dc"/><path d="M26 36h410v14H26zM26 170h410v14H26z" fill="#ffd23f"/><path d="M112 54v112" stroke="#1479b8" stroke-width="4" stroke-dasharray="9 7"/><text x="84" y="110" transform="rotate(-90 84 110)" text-anchor="middle" font-size="20" fill="#1479b8" class="big">Admit one</text>
    ${l.map((t, i) => label(clip(t, 30), 134, 118 + (i - (l.length - 1) / 2) * 34, 25, 270, 'fill="#16283a" font-weight="700"')).join('')}</g>`;
  },
  chippy(out) {
    const l = out.slice(-4);
    return `<g transform="translate(16 26) scale(2)">${PROPS.chippy}</g><g transform="rotate(2 350 110)"><path d="M262 14h182v176l-13-9-13 9-13-9-13 9-13-9-13 9-13-9-13 9-13-9-13 9-13-9-13 9-13-9-13 9z" fill="#fff"/><text x="353" y="44" text-anchor="middle" font-size="19" fill="#e07a12" class="big">The chippy</text><path d="M276 56h154" stroke="#16283a" stroke-width="2" stroke-dasharray="5 4"/>${l.map((t, i) => label(clip(t, 26), 278, 84 + i * 27, 19, 150, 'fill="#16283a" class="mono"')).join('')}</g>`;
  },
  wheel(out) {
    const t = out.at(-1) || 'Who can ride?';
    return `<g transform="translate(118 108)"><path d="M0 0l-44 112M0 0l44 112" stroke="#16283a" stroke-width="9"/><g class="spin"><circle r="88" fill="none" stroke="#fff" stroke-width="7"/>${times(8, i => { const a = i * Math.PI / 4, x = Math.cos(a) * 88, y = Math.sin(a) * 88; return `<path d="M0 0L${x} ${y}" stroke="#fff" stroke-width="4"/><circle cx="${x}" cy="${y}" r="14" fill="${['#ffd23f', '#e8316b', '#43bd70', '#7ed0ee'][i % 4]}"/>`; })}</g><circle r="13" fill="#ffd23f"/></g>
    <path d="M250 150v70M420 150v70" stroke="#6b4226" stroke-width="10"/><rect x="222" y="62" width="226" height="94" rx="10" fill="#fff"/><rect x="230" y="70" width="210" height="78" rx="6" fill="none" stroke="#ffd23f" stroke-width="4"/>${label(clip(t, 26), 335, 118, 26, 190, 'text-anchor="middle" fill="#16283a" font-weight="700"')}`;
  },
  pennies(out) {
    const n = Math.min(out.length, 24);
    return `<rect x="24" y="10" width="420" height="210" rx="12" fill="#7d1f2d"/><rect x="40" y="24" width="388" height="132" fill="#ffe9b0"/><rect x="40" y="112" width="388" height="44" fill="#c9ccd1"/><rect x="40" y="150" width="388" height="8" fill="#8b9097"/>
    ${times(n, i => `<g class="drop" style="animation-delay:${Math.min(i, 10) * 40}ms"><ellipse cx="${70 + i % 8 * 47}" cy="${144 - Math.floor(i / 8) * 17}" rx="20" ry="8" fill="#e79a3c" stroke="#9c5410" stroke-width="3"/></g>`)}
    <rect x="40" y="168" width="388" height="40" rx="6" fill="#16283a"/>${label(clip(out.at(-1) || 'Waiting for coins', 34), 234, 195, 21, 360, 'text-anchor="middle" fill="#ffd23f" class="mono"')}`;
  },
  ghost(out) {
    const n = out.length, x = 20 + Math.min(n, 10) * 13;
    return `<path d="M190 220V90a130 84 0 0 1 260 0v130z" fill="#16283a"/><path d="M216 220V98a104 66 0 0 1 208 0v122z" fill="#0a141d"/>
    <g transform="translate(262 34) scale(${1 + Math.min(n, 10) * .02})">${PROPS.ghost}</g>
    <rect x="-400" y="204" width="1400" height="8" fill="#6b4226"/>${times(35, i => `<rect x="${i * 40 - 400}" y="210" width="16" height="10" fill="#6b4226"/>`)}
    <g class="train" style="transform:translateX(${x}px)"><path d="M0 188v-42h72l30-24h40q16 0 16 24v42z" fill="#e8316b"/><path d="M0 164h158v10H0z" fill="#ffd23f"/><circle cx="32" cy="192" r="14" fill="#fff"/><circle cx="32" cy="192" r="6" fill="#16283a"/><circle cx="124" cy="192" r="14" fill="#fff"/><circle cx="124" cy="192" r="6" fill="#16283a"/><circle cx="154" cy="148" r="7" fill="#ffd23f"/></g>
    <path d="M22 26h178a10 10 0 0 1 10 10v36a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10V36a10 10 0 0 1 10-10zM206 60l52 14-52 4z" fill="#fff"/>${label(clip(out.at(-1) || 'All aboard', 22), 111, 62, 22, 176, 'text-anchor="middle" fill="#16283a" font-weight="700"')}`;
  },
  claw(out) {
    const l = out.slice(-6), c = ['#e8316b', '#1479b8', '#e07a12', '#2c9c58', '#7a3fb0', '#0f8f95'];
    return `<rect x="24" y="8" width="420" height="212" rx="14" fill="#7a1440"/><rect x="38" y="22" width="392" height="186" rx="6" fill="#c9edf7"/><path d="M38 34h392" stroke="#16283a" stroke-width="6"/>
    <g class="claw" style="transform:translateX(${104 + (l.length ? (l.length - 1) % 3 * 130 : 130)}px)"><path d="M0 34v22" stroke="#16283a" stroke-width="7"/><path d="M-22 84q-4-26 22-28 26 2 22 28" stroke="#16283a" stroke-width="7" fill="none" stroke-linecap="round"/></g>
    ${l.map((t, i) => { const x = 104 + i % 3 * 130, y = 122 + Math.floor(i / 3) * 56; return `<g class="drop"><rect x="${x - 61}" y="${y - 24}" width="122" height="48" rx="24" fill="${c[i]}"/><path d="M${x - 40} ${y - 15}h60" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".4"/>${label(clip(t, 24), x, y + 9, 18, 104, 'text-anchor="middle" fill="#fff" font-weight="700"')}</g>`; }).join('')}`;
  },
  ices(out) {
    const n = Math.min(out.length, 4), c = ['#fff4d6', '#ffb3cb', '#bfe8c9', '#c58a5c'], l = out.slice(-4);
    return `<path d="M88 132h84l-42 88z" fill="#e5a34b"/><path d="M98 140l50 44M162 140l-50 44" stroke="#a9681c" stroke-width="5"/>${times(n, i => `<g class="drop"><circle cx="130" cy="${116 - i * 28}" r="${38 - i * 3}" fill="${c[i]}"/><path d="M${108 + i * 2} ${104 - i * 28}q8-14 22-14" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/></g>`)}
    <rect x="216" y="24" width="228" height="168" rx="10" fill="#16283a"/><rect x="216" y="24" width="228" height="168" rx="10" fill="none" stroke="#c98b52" stroke-width="8"/>${(l.length ? l : ['What can I get you?']).map((t, i) => label(clip(t, 30), 236, 64 + i * 34, 19, 188, 'fill="#fff"')).join('')}`;
  },
};
function scene(s, out, worn, win) {
  const lines = out.map(x => x.trim()).filter(Boolean);
  return `<svg viewBox="0 0 600 220" role="img" aria-label="${esc(s.name)} showing: ${esc(lines.slice(-3).join(', ') || 'nothing yet')}">${SCENES[s.id](lines)}<g transform="translate(452 78) scale(.72)">${pip(worn, win)}</g></svg>`;
}
