import type { OpInput } from './ops.ts';
import { type Experience, newId } from './schema.ts';
import { descendants, findObject } from './tree.ts';

/** Operations that copy an object, everything inside it, and its interactions. */
export function duplicateOps(doc: Experience, objectId: string, offset: [number, number, number] = [0.6, 0, 0.3]): { ops: OpInput[]; id: string } | null {
  const hit = findObject(doc, objectId);
  if (!hit) return null;
  const all = [hit.object, ...descendants(hit.scene, objectId)];
  const ids = new Map(all.map((o) => [o.id, newId(o.type)]));
  const ops: OpInput[] = all.map((o) => ({
    op: 'add_object', sceneId: hit.scene.id,
    object: { ...structuredClone(o), id: ids.get(o.id)!, parentId: o === hit.object ? o.parentId : ids.get(o.parentId!)!, ...(o === hit.object ? { name: `${o.name.slice(0, 112)} copy`, locked: false, position: o.position.map((v, i) => v + offset[i]) as [number, number, number] } : {}) },
  }));
  for (const rule of doc.interactions) {
    const source = rule.when.sourceId && ids.get(rule.when.sourceId);
    if (!source) continue;
    // A copy does not complete the original's objective.
    const then = rule.then.filter((a) => a.action !== 'complete_objective').map((a) => ('targetId' in a ? { ...a, targetId: ids.get(a.targetId) ?? a.targetId } : a));
    if (then.length) ops.push({ op: 'add_interaction', interaction: { ...rule, id: newId('rule'), when: { ...rule.when, sourceId: source }, then } });
  }
  return { ops, id: ids.get(objectId)! };
}
