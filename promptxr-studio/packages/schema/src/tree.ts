import type { Experience, Scene, SceneObject, Vec3 } from './schema.ts';

export function findObject(doc: Experience, id: string): { scene: Scene; object: SceneObject } | null {
  for (const scene of doc.scenes) {
    const object = scene.objects.find((o) => o.id === id);
    if (object) return { scene, object };
  }
  return null;
}

export function descendants(scene: Scene, id: string): SceneObject[] {
  const out: SceneObject[] = [];
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const parent = queue.shift();
    for (const o of scene.objects) {
      if (o.parentId === parent && !seen.has(o.id)) {
        seen.add(o.id);
        out.push(o);
        queue.push(o.id);
      }
    }
  }
  return out;
}

export function ancestors(scene: Scene, object: SceneObject): SceneObject[] {
  const out: SceneObject[] = [];
  const seen = new Set([object.id]);
  let current = object;
  while (current.parentId && !seen.has(current.parentId)) {
    const parent = scene.objects.find((o) => o.id === current.parentId);
    if (!parent) break;
    seen.add(parent.id);
    out.push(parent);
    current = parent;
  }
  return out;
}

/** Column-major 4x4 matrix product. */
function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

/** T * Ry * Rx * Rz * S: the documented YXZ convention. */
export function localMatrix(o: Pick<SceneObject, 'position' | 'rotation' | 'scale'>): number[] {
  const [x, y, z] = o.rotation.map((d) => (d * Math.PI) / 180);
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  const [a, b, c] = o.scale;
  return [
    (cy * cz + sy * sx * sz) * a, cx * sz * a, (-sy * cz + cy * sx * sz) * a, 0,
    (-cy * sz + sy * sx * cz) * b, cx * cz * b, (sy * sz + cy * sx * cz) * b, 0,
    sy * cx * c, -sx * c, cy * cx * c, 0,
    ...o.position, 1,
  ];
}

export function worldMatrix(scene: Scene, object: SceneObject): number[] {
  return ancestors(scene, object).reduce((m, p) => multiply(localMatrix(p), m), localMatrix(object));
}

export function worldPosition(scene: Scene, object: SceneObject): Vec3 {
  const m = worldMatrix(scene, object);
  return [m[12], m[13], m[14]];
}

export function transformPoint(m: number[], [x, y, z]: Vec3): Vec3 {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/** Point on the floor inside any walk area, with an optional inset. */
export function isWalkable(scene: Scene, x: number, z: number, inset = 0): boolean {
  return scene.walkAreas.some((a) => Math.abs(x - a.center[0]) <= a.size[0] / 2 - inset + 1e-6 && Math.abs(z - a.center[2]) <= a.size[1] / 2 - inset + 1e-6);
}
