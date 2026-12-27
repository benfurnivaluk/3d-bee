import * as THREE from 'three';
import type { Box } from '@promptxr/schema';

export interface Pickable { id: string; node: THREE.Object3D; box: Box }
export interface Hit<T extends Pickable = Pickable> { entry: T; id: string; distance: number }

const inverse = new THREE.Matrix4(), o = new THREE.Vector3(), d = new THREE.Vector3();
export const shown = (n: THREE.Object3D | null): boolean => { for (; n; n = n.parent) if (!n.visible) return false; return true; };

/** Nearest oriented box along a ray: the same test as main.gd. */
export function cast<T extends Pickable>(entries: Iterable<T>, origin: THREE.Vector3, direction: THREE.Vector3, reach: number): Hit<T> | null {
  let best: Hit<T> | null = null, nearest = reach;
  for (const p of entries) {
    if (!shown(p.node)) continue;
    inverse.copy(p.node.matrixWorld).invert();
    o.copy(origin).applyMatrix4(inverse);
    d.copy(origin).add(direction).applyMatrix4(inverse).sub(o);
    let enter = 0, leave = nearest, hit = true;
    for (let i = 0; i < 3 && hit; i++) {
      const from = o.getComponent(i), dir = d.getComponent(i);
      if (Math.abs(dir) < 1e-9) { hit = from >= p.box.min[i] && from <= p.box.max[i]; continue; }
      const a = (p.box.min[i] - from) / dir, b = (p.box.max[i] - from) / dir;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
      hit = enter <= leave;
    }
    if (hit && enter > 0 && enter < nearest) { nearest = enter; best = { entry: p, id: p.id, distance: enter }; }
  }
  return best;
}
