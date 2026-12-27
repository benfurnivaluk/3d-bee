/**
 * Geometry, layout and animation rules shared by both runtimes.
 * runtime/scripts/geometry.gd is the native port; fixtures keep them equal.
 */
import type { Experience, ObjectOf, Scene, SceneObject, Vec3 } from './schema.ts';
import { descendants, isWalkable, transformPoint, worldMatrix } from './tree.ts';

export interface Box { min: Vec3; max: Vec3 }
const centred = (x: number, y: number, z: number, cy = 0): Box => ({ min: [-x / 2, cy - y / 2, -z / 2], max: [x / 2, cy + y / 2, z / 2] });

export const TORUS = { major: 0.35, minor: 0.15 };
export const BUTTON = { height: 0.16, depth: 0.06, fontSize: 0.055 };
export const buttonWidth = (label: string, textScale: number): number => Math.max(0.36, label.length * BUTTON.fontSize * textScale * 0.55 + 0.12);

export interface PanelLayout { lines: string[]; titleLines: string[]; width: number; height: number; titleSize: number; bodySize: number; titleTop: number; bodyTop: number }
export const LINE_HEIGHT = 1.36;
const PAD = 0.06;

/** Greedy word wrap using an average character width, so both runtimes break lines alike. */
export function wrapText(text: string, width: number, fontSize: number): string[] {
  const max = Math.max(4, Math.floor(width / (fontSize * 0.53)));
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (let word of paragraph.split(' ')) {
      while (word.length > max) {
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, max));
        word = word.slice(max);
      }
      if (line && line.length + 1 + word.length > max) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return lines;
}

/** Positions are measured from the panel centre; tops are Y coordinates. */
export function panelLayout(o: Pick<ObjectOf<'panel'>, 'title' | 'body' | 'width'>, textScale: number): PanelLayout {
  const titleSize = 0.06 * textScale, bodySize = 0.038 * textScale;
  const inner = o.width - PAD * 2;
  const titleLines = o.title ? wrapText(o.title, inner, titleSize) : [];
  const lines = o.body ? wrapText(o.body, inner, bodySize) : [];
  const titleHeight = titleLines.length * titleSize * LINE_HEIGHT, bodyHeight = lines.length * bodySize * LINE_HEIGHT;
  const gap = titleLines.length && lines.length ? 0.03 : 0;
  const height = PAD * 2 + titleHeight + gap + bodyHeight;
  return { lines, titleLines, width: o.width, height, titleSize, bodySize, titleTop: height / 2 - PAD, bodyTop: height / 2 - PAD - titleHeight - gap };
}

/** Bounds of the object itself in its own space, before its transform. */
export function localBounds(doc: Experience, o: SceneObject, textScale = 1): Box | null {
  switch (o.type) {
    case 'group': case 'light': return null;
    case 'room': return centred(o.size[0], o.size[1], o.size[2], o.size[1] / 2);
    case 'ground': return { min: [-o.radius, -0.02, -o.radius], max: [o.radius, 0, o.radius] };
    case 'primitive':
      if (o.shape === 'plane') return centred(1, 1, 0.01);
      if (o.shape === 'torus') return centred(1, 1, TORUS.minor * 2);
      return centred(1, 1, 1);
    case 'model': {
      const s = doc.assets.find((a) => a.id === o.assetId)?.stats;
      const [x, y, z] = s?.boundsSize ?? [0.5, 0.5, 0.5], [cx, cy, cz] = s?.boundsCenter ?? [0, 0.25, 0];
      return { min: [cx - x / 2, cy - y / 2, cz - z / 2], max: [cx + x / 2, cy + y / 2, cz + z / 2] };
    }
    case 'image': return centred(o.width, o.height, 0.04);
    case 'text': return centred(Math.max(0.05, o.text.length * o.fontSize * textScale * 0.53), o.fontSize * textScale * LINE_HEIGHT, 0.02);
    case 'panel': { const l = panelLayout(o, textScale); return centred(l.width, l.height, 0.03); }
    case 'button': return centred(buttonWidth(o.label, textScale), BUTTON.height, BUTTON.depth);
  }
}

export function worldBounds(doc: Experience, scene: Scene, o: SceneObject): Box | null {
  const b = localBounds(doc, o);
  if (!b) return null;
  const m = worldMatrix(scene, o);
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = transformPoint(m, [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  }
  return { min, max };
}

/** World boxes of solid things that block standing. Rooms and ground are floors. */
export function solidBoxes(doc: Experience, scene: Scene, exclude?: string): Box[] {
  const skip = new Set(exclude ? [exclude, ...descendants(scene, exclude).map((o) => o.id)] : []);
  return scene.objects.filter((o) => o.collision === 'solid' && o.type !== 'room' && o.type !== 'ground' && !skip.has(o.id))
    .map((o) => worldBounds(doc, scene, o)).filter((b): b is Box => b !== null);
}

export const BODY_RADIUS = 0.2;

/** Whether a visitor may stand here: inside a walk area and not in a solid object. */
export function canStand(scene: Scene, solids: Box[], x: number, z: number): boolean {
  if (!isWalkable(scene, x, z)) return false;
  return !solids.some((b) => b.min[1] < 1.7 && b.max[1] > 0.25 && x > b.min[0] - BODY_RADIUS && x < b.max[0] + BODY_RADIUS && z > b.min[2] - BODY_RADIUS && z < b.max[2] + BODY_RADIUS);
}

/** Height of the surface a released object lands on. */
export function supportHeight(solids: Box[], x: number, y: number, z: number): number {
  return solids.reduce((h, b) => (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= y + 0.05 ? Math.max(h, b.max[1]) : h), 0);
}

export interface AnimationPose { x: number; y: number; yaw: number; scale: number }
/** Offset from the resting pose. t runs from 0 to 1; every animation ends where it began. */
export function animationPose(name: string, t: number, seconds: number): AnimationPose {
  const rest = { x: 0, y: 0, yaw: 0, scale: 1 };
  if (t <= 0 || t >= 1) return rest;
  const cycles = Math.max(1, Math.round(seconds / 2));
  switch (name) {
    case 'spin': return { ...rest, yaw: 360 * cycles * (cycles > 2 ? t : t * t * (3 - 2 * t)) };
    case 'bounce': return { ...rest, y: Math.abs(Math.sin(Math.PI * t * cycles * 2)) * 0.15 * (1 - t) };
    case 'pulse': return { ...rest, scale: 1 + 0.12 * Math.sin(Math.PI * t * cycles) ** 2 };
    case 'float': return { ...rest, y: 0.12 * Math.sin(Math.PI * t * cycles) ** 2 };
    case 'shake': return { ...rest, x: 0.02 * Math.sin(Math.PI * 2 * t * Math.max(1, Math.round(seconds * 6))) * (1 - t) };
    default: return rest;
  }
}

/** Panels that face the visitor grow with distance, so text stays readable. */
export const panelDistanceScale = (distance: number): number => Math.min(1.7, Math.max(1, distance / 2.2));
