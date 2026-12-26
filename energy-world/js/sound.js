// A quiet synthesised drone. Off until the viewer asks for it.
let ctx, out, a, b, f, on = false, note = 55;
const N = { solar: 82, wind: 73, hydro: 65, nuclear: 98, coal: 49, gas: 58, oil: 44, geothermal: 41, bioenergy: 87 };
function start() {
  ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
  f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 3; f.connect(out);
  a = ctx.createOscillator(); b = ctx.createOscillator(); a.type = 'sawtooth'; b.type = 'triangle'; const g = ctx.createGain(); g.gain.value = .22; a.connect(g); b.connect(g); g.connect(f); a.start(); b.start();
  const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = .07; lg.gain.value = 180; l.connect(lg); lg.connect(f.frequency); l.start();
  const s = noise(true), ng = ctx.createGain(), nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 260; ng.gain.value = .12; s.connect(nf); nf.connect(ng); ng.connect(out); s.start(); tune(0);
}
function noise(loop) { const n = ctx.sampleRate * 3, d = ctx.createBuffer(1, n, ctx.sampleRate), c = d.getChannelData(0); for (let i = 0; i < n; i++) c[i] = Math.random() * 2 - 1; const s = ctx.createBufferSource(); s.buffer = d; s.loop = loop; return s; }
function tune(t = 1.5) { const n = ctx.currentTime; a.frequency.setTargetAtTime(note, n, t / 3 + .01); b.frequency.setTargetAtTime(note * 1.503, n, t / 3 + .01); }
export const sound = {
  toggle(s) { try { if (!ctx) start(); ctx.resume(); on = !on; if (s) this.tone(s); out.gain.setTargetAtTime(on ? .16 : 0, ctx.currentTime, .4); } catch { on = false; } return on; },
  tone(s) { note = N[s.id]; if (on) tune(); },
  whoosh() { if (!on) return; const s = noise(false), q = ctx.createBiquadFilter(), g = ctx.createGain(), n = ctx.currentTime; q.type = 'bandpass'; q.Q.value = 1.2; q.frequency.setValueAtTime(120, n); q.frequency.exponentialRampToValueAtTime(2400, n + 1.5); q.frequency.exponentialRampToValueAtTime(90, n + 2.8); g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(.9, n + 1.5); g.gain.linearRampToValueAtTime(0, n + 2.9); s.connect(q); q.connect(g); g.connect(out); s.start(); },
};
