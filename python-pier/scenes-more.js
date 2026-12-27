/* Artwork for the far end of the pier, and Pip's extra outfits. */
Object.assign(WEAR, {
  bow: `<path d="M100 118l-30-15v34l30-13 30 13v-34z" fill="#7a3fb0" stroke="#56278a" stroke-width="3" stroke-linejoin="round"/><rect x="92" y="111" width="16" height="17" rx="5" fill="#ffd23f"/>`,
  topper: `<path d="M70-26h60l-5 58H75z" fill="#16283a"/><path d="M74 16h52l-1 14H75z" fill="#e8316b"/><rect x="50" y="29" width="100" height="11" rx="5" fill="#16283a"/><path d="M80-18l2 28" stroke="#fff" stroke-width="4" opacity=".3"/>`,
  goggles: `<path d="M50 58q50-10 100 0" stroke="#16283a" stroke-width="9" fill="none"/><rect x="54" y="45" width="42" height="35" rx="15" fill="#7ed0ee" fill-opacity=".6" stroke="#e07a12" stroke-width="6"/><rect x="104" y="45" width="42" height="35" rx="15" fill="#7ed0ee" fill-opacity=".6" stroke="#e07a12" stroke-width="6"/><path d="M64 56l8-4M114 56l8-4" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,
  phones: `<path d="M50 62Q48 8 100 8t50 54" fill="none" stroke="#16283a" stroke-width="9"/><rect x="38" y="46" width="19" height="38" rx="9" fill="#e8316b"/><rect x="143" y="46" width="19" height="38" rx="9" fill="#e8316b"/>`,
  pirate: `<path d="M42 38Q50-2 78 6q22-24 44 0 28-8 36 32-58-18-116 0z" fill="#16283a"/><path d="M48 34q52-16 104 0" stroke="#ffd23f" stroke-width="4" fill="none"/><circle cx="100" cy="10" r="8" fill="#fff"/><path d="M86 22l28 8M114 22l-28 8" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,
  ring: `<ellipse cx="100" cy="134" rx="66" ry="17" fill="none" stroke="#fff" stroke-width="17"/><ellipse cx="100" cy="134" rx="66" ry="17" fill="none" stroke="#e8316b" stroke-width="17" stroke-dasharray="36 36"/><path d="M76 100h48v26q-24 8-48 0z" fill="#43bd70"/><path d="M88 100h24v28q-12 3-24 0z" fill="#d8f2b8"/>`,
});
const DUCK = (x, y, n, c = '#ffd23f') => `<g transform="translate(${x} ${y})"><path d="M-26 0q2-12 14-10 8 2 18-4 10-4 18 2l6-6q2 24-20 24-34 2-36-6z" fill="${c}"/><circle cx="-14" cy="-16" r="13" fill="${c}"/><path d="M-26-18l-13 5 13 5z" fill="#e07a12"/><circle cx="-17" cy="-19" r="3" fill="#16283a"/>${n === '' ? '' : `<text x="6" y="7" text-anchor="middle" font-size="15" font-weight="700" fill="#16283a">${n}</text>`}</g>`;
const DONKEY = c => `<path d="M10 34q-9 4-8 18" stroke="#3f2d20" stroke-width="5" fill="none"/><rect x="10" y="30" width="56" height="24" rx="12" fill="#8c6a52"/><path d="M18 48v26M30 48v26M48 48v26M60 48v26" stroke="#6b4e3a" stroke-width="7"/><path d="M52 40l14-26 24 10-3 13-17-2-4 12z" fill="#8c6a52"/><path d="M68 18L64-2l9 14 6-13 0 20z" fill="#6b4e3a"/><circle cx="77" cy="22" r="3" fill="#16283a"/><rect x="26" y="26" width="24" height="24" rx="4" fill="${c}"/>`;
const CAR = c => `<path d="M8 44q0-18 20-18h40q22 0 26 18z" fill="${c}"/><rect x="2" y="42" width="98" height="17" rx="8.5" fill="#16283a"/><path d="M34 26q2-14 16-14v14z" fill="#bfe9f5"/><path d="M80 28V-8" stroke="#16283a" stroke-width="4"/><path d="M80-8l8-6" stroke="#ffd23f" stroke-width="4"/><circle cx="92" cy="38" r="4" fill="#ffd23f"/>`;
const BOTTLE = `<path d="M8 40q0-18 22-18h34q8 0 14-6h20v28H78q-6-6-14-6v0" fill="none"/><rect x="6" y="20" width="66" height="36" rx="15" fill="#9be0c8"/><path d="M68 28l18 4v12l-18 4z" fill="#9be0c8"/><rect x="85" y="30" width="15" height="16" rx="3" fill="#a9681c"/><rect x="18" y="28" width="40" height="20" rx="3" fill="#fff5dc"/><path d="M24 35h28M24 41h20" stroke="#c98b52" stroke-width="3"/><path d="M16 26h40" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".7"/>`;
Object.assign(PROPS, {
  photo: `<rect x="16" y="24" width="88" height="54" rx="8" fill="#16283a"/><rect x="40" y="14" width="34" height="14" rx="4" fill="#16283a"/><circle cx="60" cy="52" r="20" fill="#fff"/><circle cx="60" cy="52" r="14" fill="#1479b8"/><circle cx="55" cy="47" r="5" fill="#fff" opacity=".8"/><rect x="84" y="31" width="13" height="8" rx="2" fill="#ffd23f"/>`,
  dodgems: `<g transform="translate(8 19)">${CAR('#1479b8')}</g>`,
  ducks: `<path d="M4 62q14-8 28 0t28 0 28 0 28 0v18H4z" fill="#7ed0ee"/>${DUCK(40, 52, '')}${DUCK(88, 56, '', '#ff9db8')}<path d="M100 4v18a7 7 0 0 1-14 0" stroke="#16283a" stroke-width="4" fill="none"/>`,
  lost: `<path d="M60 8q40 0 46 36-12-8-23 0-12-8-23 0-12-8-23 0-11-8-23 0Q20 8 60 8z" fill="#e8316b"/><path d="M60 8q-14 14-23 36M60 8q14 14 23 36" stroke="#fff" stroke-width="3" fill="none"/><path d="M60 40v28a8 8 0 0 0 16 0" stroke="#16283a" stroke-width="5" fill="none"/>`,
  golf: `<ellipse cx="60" cy="66" rx="52" ry="13" fill="#7ddc8f"/><ellipse cx="74" cy="65" rx="11" ry="4" fill="#16283a"/><path d="M74 65V6" stroke="#fff" stroke-width="4"/><path d="M74 6l-34 12 34 12z" fill="#e8316b"/><circle cx="32" cy="62" r="7" fill="#fff"/>`,
  dig: `<path d="M4 80q56-34 112 0z" fill="#f5dca3"/><path d="M24 40h52v34H24z" fill="#8a5730"/><path d="M24 42q0-20 26-20t26 20z" fill="#a96e3b"/><path d="M24 44h52M50 24v50" stroke="#ffd23f" stroke-width="5"/><rect x="43" y="40" width="14" height="14" rx="3" fill="#ffd23f"/><path d="M98 70V28m-9 0h18" stroke="#fff" stroke-width="6" stroke-linecap="round"/>`,
  derby: `<g transform="translate(14 6)">${DONKEY('#ffd23f')}</g>`,
  bottle: `<path d="M2 62q14-9 29 0t29 0 29 0 29 0v18H2z" fill="#7ed0ee"/><g transform="translate(9 8) rotate(-6 50 40)">${BOTTLE}</g>`,
});
const board = (l, x, y, w, h, bg, ink, cls = '') => { const n = Math.max(1, l.length), s = Math.min(23, (h - 16) / n * .74); return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${bg}"/>` + l.map((t, i) => label(clip(t, 30), x + w / 2, y + 8 + (h - 16) / n * (i + .5) + s * .35, s, w - 24, `text-anchor="middle" fill="${ink}" font-weight="700" ${cls}`)).join(''); };
const or = (l, t) => l.length ? l : [t];
Object.assign(SCENES, {
  photo(out) {
    return `<g transform="translate(20 34) scale(1.7)">${PROPS.photo}</g><g class="drop" transform="rotate(4 340 112)"><rect x="246" y="18" width="196" height="186" rx="5" fill="#fff"/><rect x="258" y="30" width="172" height="94" fill="#8edaf2"/><circle cx="400" cy="54" r="13" fill="#ffd23f"/><path d="M258 98q43-14 86 0t86 0v26H258z" fill="#1b9dbd"/><path d="M290 58q12-12 20 0 8-12 20-1" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>${board(or(out.slice(-2), 'Say cheese'), 256, 126, 176, 72, '#fff', '#16283a')}</g>`;
  },
  dodgems(out) {
    const t = out.at(-1) || 'Ready?', go = /drive|left|free|true/i.test(t);
    return `<path d="M-400 200h1400v40H-400z" fill="#16283a"/><path d="M-400 10h1400" stroke="#16283a" stroke-width="7"/>${times(12, i => `<path d="M${i * 60 - 60} 10l30 14 30-14" stroke="#16283a" stroke-width="3" fill="none"/>`)}
    <g class="train" style="transform:translateX(${go ? 120 : 20}px)"><g transform="translate(0 84) scale(2)">${CAR('#1479b8')}</g></g>${board([t], 230, 40, 216, 58, '#fff', '#16283a')}`;
  },
  ducks(out) {
    const n = out.length ? Math.min(out.length, 6) : 3;
    return `${board([out.at(-1) || 'Hook one!'], 24, 18, 380, 54, '#fff', '#16283a')}<path d="M-400 150q30-16 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0V240H-400z" fill="#38b2d0"/>${times(n, i => `<g class="drop">${DUCK(62 + i * 70, 138 + i % 2 * 24, (out.slice(-6)[i] || '').match(/\d+/)?.[0]?.slice(0, 2) || '', i % 2 ? '#ff9db8' : '#ffd23f')}</g>`)}`;
  },
  lost(out) {
    const l = or(out.slice(-4), 'Lost something?');
    return `<rect x="24" y="152" width="420" height="68" fill="#a96e3b"/><rect x="14" y="142" width="440" height="15" rx="4" fill="#c98b52"/><g transform="translate(24 22) scale(1.45)">${PROPS.lost}</g>${l.map((t, i) => `<g class="drop"><path d="M222 ${14 + i * 32}h208a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H222l-14-14z" fill="#fff5dc"/><circle cx="224" cy="${28 + i * 32}" r="4" fill="#4d7c0f"/>${label(clip(t, 28), 240, 34 + i * 32, 18, 186, 'fill="#16283a" font-weight="700"')}</g>`).join('')}`;
  },
  golf(out) {
    return `<path d="M-400 170q500-50 1400 0v80H-400z" fill="#7ddc8f"/><g transform="translate(2 34) scale(1.75)">${PROPS.golf}</g>${board(or(out.slice(-4), 'Hole 1'), 232, 18, 214, 148, '#fff', '#16283a')}<rect x="232" y="18" width="214" height="148" rx="9" fill="none" stroke="#ffd23f" stroke-width="6"/>`;
  },
  dig(out) {
    const t = out.at(-1) || 'Where is it?', hit = !/not found|^-1$|\?/i.test(t);
    return `<path d="M-400 140q400-34 800-4t600 0v90H-400z" fill="#f5dca3"/>${times(4, i => `<ellipse cx="${270 + i * 52}" cy="186" rx="20" ry="8" fill="#c9a25d"/>`)}<g transform="translate(${hit ? '20 44' : '20 84'}) scale(1.6)" class="drop">${hit ? PROPS.dig : ''}</g>${hit ? '' : '<ellipse cx="116" cy="176" rx="70" ry="20" fill="#8a6a35"/><path d="M150 168V70m-20 0h40" stroke="#fff" stroke-width="10" stroke-linecap="round"/>'}${board([t], 232, 34, 214, 72, '#16283a', '#ffd23f')}`;
  },
  derby(out) {
    const c = ['#ffd23f', '#e8316b', '#7ed0ee'];
    return `<path d="M-400 88h1400v150H-400z" fill="#f5dca3"/>${times(4, i => `<path d="M-400 ${88 + i * 44}h1400" stroke="#fff" stroke-width="4"/>`)}${times(3, i => `<g class="train" style="transform:translateX(${(out.length ? [250, 160, 60] : [10, 10, 10])[i]}px)"><g transform="translate(0 ${70 + i * 44}) scale(.72)">${DONKEY(c[i])}</g></g>`)}<path d="M420 88v132" stroke="#16283a" stroke-width="12" stroke-dasharray="11 11"/>${board([out.slice(-3).join('   ') || 'On your marks'], 24, 14, 420, 58, '#fff', '#16283a')}`;
  },
  bottle(out) {
    return `<path d="M-400 158q30-16 60 0t60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0 60 0V240H-400z" fill="#38b2d0"/><g transform="translate(18 74) rotate(-8 90 60) scale(1.8)">${BOTTLE}</g><path d="M232 20q107 12 214 0v140q-107 12-214 0z" fill="#fff5dc"/>${board(or(out.slice(-4), 'Dear reader'), 242, 28, 194, 124, 'none', '#16283a')}`;
  },
});
/* Behind the far stalls: a roller coaster and a lighthouse. */
const FAR_SKY = `<path d="M-20 400L90 330C170 270 190 90 290 90s110 250 210 250 90-170 180-170 90 200 200 200" fill="none" stroke="#e8316b" stroke-width="11"/><path d="M-20 414L90 344C170 284 190 106 290 106s110 250 210 250 90-170 180-170 90 200 200 200" fill="none" stroke="#fff" stroke-width="4"/>
  ${[[60, 350], [130, 296], [200, 170], [290, 92], [370, 190], [440, 320], [560, 300], [680, 170], [770, 280]].map(([x, y]) => `<path d="M${x} ${y}V410" stroke="#fff" stroke-width="6"/>`).join('')}
  <g transform="translate(290 90)">${['#ffd23f', '#1479b8', '#ffd23f'].map((c, i) => `<g transform="rotate(${i * 30 - 30} 0 62)"><circle cx="-7" cy="-31" r="7" fill="#f4c9a0"/><circle cx="8" cy="-31" r="7" fill="#a9681c"/><rect x="-17" y="-27" width="34" height="22" rx="6" fill="${c}"/></g>`).join('')}</g>
  <path d="M1050 414l18-268h64l18 268z" fill="#fff"/><path d="M1064 208h72l4 56h-80zM1056 322h88l4 56h-96z" fill="#e8316b"/><rect x="1056" y="134" width="88" height="14" rx="4" fill="#16283a"/><rect x="1074" y="94" width="52" height="42" fill="#ffd23f"/><path d="M1066 96q34-46 68 0z" fill="#e8316b"/>`;
