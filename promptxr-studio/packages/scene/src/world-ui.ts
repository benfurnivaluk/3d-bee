import * as THREE from 'three';
import { wrapText } from '@promptxr/schema';
import type { Pickable } from './cast.ts';
import { label, panel } from './text.ts';

export interface PlayerSettings { text_scale: number; reach: number; master_volume: number; effects_volume: number; ambience_volume: number; subtitles: boolean; snap_degrees: number; smooth: boolean; seated: boolean }
export interface MenuItem extends Pickable { value: number | null; material: THREE.MeshBasicMaterial; color: string }

const free = (g: THREE.Object3D) => { g.removeFromParent(); g.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const x = m.material as THREE.MeshBasicMaterial; x.map?.dispose(); x.dispose(); } }); };
const position = new THREE.Vector3(), forward = new THREE.Vector3(), target = new THREE.Vector3();
/** Head position and its direction along the floor. */
function head(camera: THREE.Object3D): boolean {
  camera.getWorldPosition(position);
  forward.set(0, 0, -1).transformDirection(camera.matrixWorld).setY(0);
  if (forward.length() < 0.05) return false;
  forward.normalize();
  return true;
}
/** Turn a panel's front (+Z) towards the head without tilting it. */
const face = (n: THREE.Object3D) => { n.rotation.set(0, Math.atan2(position.x - n.position.x, position.z - n.position.z), 0); };

/** Pause menu, messages and subtitles in the world. Port of runtime/scripts/ui.gd. */
export class WorldUI {
  readonly root = new THREE.Group();
  pickables: MenuItem[] = [];
  isOpen = false;
  strings: Record<string, string> = {};
  settings!: PlayerSettings;
  onMessage: (text: string) => void = () => {};
  private menu: THREE.Group | null = null;
  private toastNode: THREE.Group | null = null;
  private toastTime = 0;
  private subtitle: THREE.Group | null = null;
  private parts: { text: string; until: number }[] = [];
  private subtitleTime = 0;
  private subtitleLength = 0;
  private index = -1;

  t = (key: string): string => this.strings[key] ?? key;

  open(camera: THREE.Object3D): void {
    this.close();
    this.isOpen = true;
    this.toastTime = 0;
    this.menu = new THREE.Group();
    this.root.add(this.menu);
    head(camera);
    this.menu.position.copy(position).addScaledVector(forward, 1.35).y -= 0.05;
    face(this.menu);
    this.fill();
  }
  close(): void { this.isOpen = false; this.pickables = []; if (this.menu) free(this.menu); this.menu = null; }
  refresh(): void { if (!this.menu) return; for (const c of [...this.menu.children]) free(c); this.pickables = []; this.fill(); }

  private fill(): void {
    const menu = this.menu!, s = this.settings, pct = (n: number) => `${Math.round(n * 100)}%`, on = (b: boolean) => this.t(b ? 'on' : 'off');
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 0.02), new THREE.MeshBasicMaterial({ color: '#10182b' }));
    back.position.y = 0.06;
    menu.add(back, label([this.t('paused')], 0.075, '#ffffff', [0, 0.52, 0.015]));
    this.button('resume', this.t('resume'), -0.36, 0.37, 0.68, '#2f7d4f');
    this.button('recenter', this.t('recenter'), 0.36, 0.37, 0.68, '#31507a');
    this.button('restart', this.t('restart'), -0.36, 0.22, 0.68, '#31507a');
    this.button('exit', this.t('exit'), 0.36, 0.22, 0.68, '#8d3b35');
    this.stepper('text_scale', 'text_size', pct(s.text_scale), -0.36, 0.07);
    this.stepper('reach', 'reach', `${s.reach.toFixed(1)} m`, 0.36, 0.07);
    this.stepper('master_volume', 'volume', pct(s.master_volume), -0.36, -0.06);
    this.stepper('ambience_volume', 'ambience', pct(s.ambience_volume), 0.36, -0.06);
    this.stepper('effects_volume', 'effects', pct(s.effects_volume), -0.36, -0.19);
    this.stepper('snap_degrees', 'snap_turn', `${s.snap_degrees}°`, 0.36, -0.19);
    this.button('subtitles', `${this.t('subtitles')}: ${on(s.subtitles)}`, -0.48, -0.33, 0.44, '#3d4760');
    this.button('smooth', `${this.t('smooth')}: ${on(s.smooth)}`, 0, -0.33, 0.48, '#3d4760');
    this.button('seated', this.t(s.seated ? 'seated' : 'standing'), 0.48, -0.33, 0.44, '#3d4760');
    this.root.updateMatrixWorld(true);
  }
  private button(id: string, text: string, x: number, y: number, width: number, color: string, value: number | null = null): void {
    const n = new THREE.Group(), material = new THREE.MeshBasicMaterial({ color });
    n.position.set(x, y, 0.025);
    n.add(new THREE.Mesh(new THREE.BoxGeometry(width, 0.11, 0.03), material), label([text], Math.min(0.04, (width * 0.92) / Math.max(1, text.length * 0.53)), '#ffffff', [0, 0, 0.018]));
    this.menu!.add(n);
    this.pickables.push({ id, node: n, box: { min: [-width / 2, -0.055, -0.015], max: [width / 2, 0.055, 0.015] }, value, material, color });
  }
  private stepper(id: string, key: string, value: string, x: number, y: number): void {
    const text = this.t(key);
    this.button(id, '-', x - 0.29, y, 0.1, '#3d4760', -1);
    this.button(id, '+', x + 0.29, y, 0.1, '#3d4760', 1);
    this.menu!.add(label([text], Math.min(0.03, 0.44 / Math.max(1, text.length * 0.53)), '#c9d4ea', [x, y + 0.024, 0.015]), label([value], 0.036, '#ffffff', [x, y - 0.022, 0.015]));
  }
  hover(entry: MenuItem | null): void { for (const p of this.pickables) { p.material.color.set(p.color); if (p === entry) p.material.color.lerp(new THREE.Color('#ffffff'), 0.2); } }

  toast(title: string, body: string, seconds: number): void {
    if (this.toastNode) free(this.toastNode);
    this.toastNode = new THREE.Group();
    this.toastNode.add(...panel({ title, body, width: 0.85, background: '#10182b', textColor: '#ffffff' }, this.settings.text_scale));
    this.root.add(this.toastNode);
    this.toastTime = seconds;
    this.onMessage(`${title}. ${body}`);
  }

  subtitles(text: string, seconds: number): void {
    this.stopSubtitles();
    if (!text.trim() || !this.settings.subtitles) return;
    const lines = wrapText(text.replaceAll('\n', ' '), 76 * 0.53, 1), total = lines.reduce((n, l) => n + l.length, 0);
    let sum = 0;
    this.parts = lines.map((l) => ({ text: l, until: (sum += l.length) / total }));
    this.subtitleLength = seconds;
    this.subtitleTime = 0;
    this.onMessage(text);
  }
  stopSubtitles(): void { this.parts = []; this.index = -1; if (this.subtitle) free(this.subtitle); this.subtitle = null; }

  update(delta: number, camera: THREE.Object3D, paused: boolean): void {
    if (this.toastNode) {
      this.follow(this.toastNode, camera, delta, 1.7, 0.5);
      if ((this.toastTime -= delta) <= 0) { free(this.toastNode); this.toastNode = null; }
    }
    if (paused || !this.parts.length) return;
    this.subtitleTime += delta;
    const at = this.subtitleTime / Math.max(0.1, this.subtitleLength);
    if (at >= 1) return this.stopSubtitles();
    const i = this.parts.findIndex((p) => at <= p.until);
    if (i !== this.index) {
      this.index = i;
      if (this.subtitle) free(this.subtitle);
      this.subtitle = new THREE.Group();
      this.subtitle.add(...panel({ title: '', body: this.parts[i].text, width: 1.15, background: '#000000', textColor: '#ffffff' }, this.settings.text_scale));
      this.root.add(this.subtitle);
    }
    this.follow(this.subtitle!, camera, delta, 1.5, -0.45);
  }

  /** Drift with the head instead of locking to it, which is more comfortable. */
  private follow(n: THREE.Group, camera: THREE.Object3D, delta: number, distance: number, height: number): void {
    if (!head(camera)) return;
    target.copy(position).addScaledVector(forward, distance).y += height;
    if (n.userData.placed) n.position.lerp(target, 1 - Math.exp(-3 * delta)); else { n.position.copy(target); n.userData.placed = true; }
    face(n);
  }
  dispose(): void { for (const c of [...this.root.children]) free(c); this.root.removeFromParent(); }
}
