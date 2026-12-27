import type { Asset } from '@promptxr/schema';
import type { AssetLoader } from './assets.ts';

/** Master, effects and ambience volumes, like the audio buses in the headset app. */
export class SceneAudio {
  private ctx = new AudioContext();
  private master = this.ctx.createGain();
  private effects = this.ctx.createGain();
  private ambience = this.ctx.createGain();
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private loop: AudioBufferSourceNode | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private wanted: string | null = null;
  private loader: AssetLoader;
  constructor(loader: AssetLoader) {
    this.loader = loader;
    this.master.connect(this.ctx.destination);
    this.effects.connect(this.master);
    this.ambience.connect(this.master);
  }
  volumes(master: number, effects: number, ambience: number): void { this.master.gain.value = master; this.effects.gain.value = effects; this.ambience.gain.value = ambience; }
  /** Browsers only allow sound after a click or key press. */
  unlock(): void { if (this.ctx.state === 'suspended') void this.ctx.resume(); }
  pause(paused: boolean): void { void (paused ? this.ctx.suspend() : this.ctx.resume()); }
  buffer(a: Asset): Promise<AudioBuffer> {
    let p = this.buffers.get(a.uri);
    if (!p) { p = fetch(this.loader.url(a)).then((r) => { if (!r.ok) throw new Error(a.name); return r.arrayBuffer(); }).then((b) => this.ctx.decodeAudioData(b)); p.catch(() => this.buffers.delete(a.uri)); this.buffers.set(a.uri, p); }
    return p;
  }
  private start(b: AudioBuffer, to: AudioNode, volume: number, loop = false): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; s.loop = loop; g.gain.value = volume;
    s.connect(g).connect(to); s.start();
    return s;
  }
  async play(a: Asset, volume: number): Promise<void> { this.start(await this.buffer(a), this.effects, volume); }
  async setAmbience(a: Asset | null, volume: number): Promise<void> {
    this.loop?.stop(); this.loop = null; this.wanted = a?.uri ?? null;
    if (!a) return;
    const b = await this.buffer(a);
    if (this.wanted === a.uri && !this.loop) this.loop = this.start(b, this.ambience, volume, true);
  }
  async narrate(a: Asset, onEnd: () => void): Promise<number> {
    this.stopNarration();
    const b = await this.buffer(a), s = this.start(b, this.master, 1);
    this.voice = s;
    s.onended = () => { if (this.voice === s) { this.voice = null; onEnd(); } };
    return b.duration;
  }
  stopNarration(): void { const v = this.voice; this.voice = null; v?.stop(); }
  dispose(): void { void this.ctx.close(); }
}
