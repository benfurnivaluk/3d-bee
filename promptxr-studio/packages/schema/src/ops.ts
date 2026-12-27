/**
 * Edit operations. Follow-up prompts (AI or built-in) produce these instead of
 * a whole new project, so anything they do not mention keeps its manual edits.
 */
import { z } from 'zod';
import {
  type Asset, type Experience, type ObjectOf, type Scene, type SceneObject, type Vec3,
  actionSchema, assetSchema, environmentSchema, experienceSchema, interactionSchema, objectSchema, objectiveSchema, sceneSchema, settingsSchema, vec3, walkAreaSchema,
} from './schema.ts';
import { descendants, findObject } from './tree.ts';
import { usedAssetIds } from './validate.ts';

const id = z.string();
const changes = z.record(z.string(), z.unknown());

export const opSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set_info'), title: z.string().optional(), description: z.string().optional(), completionMessage: z.string().optional() }),
  z.object({ op: z.literal('set_environment'), sceneId: id.nullable().describe('null applies to every scene'), changes: changes.describe('Only the environment properties to change') }),
  z.object({ op: z.literal('set_settings'), changes: changes.describe('Partial settings, e.g. {"comfort":{"posture":"seated"}}') }),
  z.object({ op: z.literal('set_player'), sceneId: id, position: vec3.optional(), rotationY: z.number().optional() }),
  z.object({ op: z.literal('add_scene'), scene: sceneSchema }),
  z.object({ op: z.literal('rename_scene'), sceneId: id, name: z.string() }),
  z.object({ op: z.literal('remove_scene'), sceneId: id }),
  z.object({ op: z.literal('add_object'), sceneId: id, object: objectSchema }),
  z.object({ op: z.literal('update_object'), objectId: id, changes: changes.describe('Only the object properties to change. "id" and "type" cannot change.') }),
  z.object({ op: z.literal('remove_object'), objectId: id }),
  z.object({ op: z.literal('resize_room'), objectId: id, size: z.tuple([z.number(), z.number(), z.number()]).describe('New [width, height, depth]. Items on the walls and the walkable area move with the walls.') }),
  z.object({ op: z.literal('set_walk_areas'), sceneId: id, walkAreas: z.array(walkAreaSchema) }),
  z.object({ op: z.literal('add_interaction'), interaction: interactionSchema }),
  z.object({ op: z.literal('update_interaction'), interactionId: id, changes: z.object({ name: z.string(), enabled: z.boolean(), once: z.boolean(), when: interactionSchema.shape.when, then: z.array(actionSchema) }).partial() }),
  z.object({ op: z.literal('remove_interaction'), interactionId: id }),
  z.object({ op: z.literal('add_objective'), objective: objectiveSchema }),
  z.object({ op: z.literal('remove_objective'), objectiveId: id }),
]);
export type Op = z.infer<typeof opSchema>;
export type OpInput = z.input<typeof opSchema>;

export class OpError extends Error {}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function deepMerge<T>(base: T, patch: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    if (k === '__proto__' || k === 'constructor') continue;
    if (!(k in out)) throw new OpError(`Unknown property "${k}"`);
    out[k] = isPlain(v) && isPlain(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new OpError(`${label}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return r.data;
}

const allIds = (d: Experience) => new Set([
  ...d.scenes.flatMap((s) => [s.id, ...s.objects.map((o) => o.id)]), ...d.interactions.map((i) => i.id), ...d.objectives.map((o) => o.id),
]);

function sceneOf(d: Experience, sceneId: string): Scene {
  const s = d.scenes.find((x) => x.id === sceneId);
  if (!s) throw new OpError(`There is no scene with ID "${sceneId}"`);
  return s;
}
function objectOf(d: Experience, objectId: string) {
  const hit = findObject(d, objectId);
  if (!hit) throw new OpError(`There is no object with ID "${objectId}"`);
  return hit;
}

/** Drop rules and actions that refer to things that were just deleted. */
function dropReferences(d: Experience, gone: Set<string>): void {
  d.interactions = d.interactions
    .filter((r) => !(r.when.sourceId && gone.has(r.when.sourceId)))
    .map((r) => ({
      ...r,
      then: r.then.filter((a) => !(('targetId' in a && gone.has(a.targetId)) || ('sceneId' in a && gone.has(a.sceneId)) || ('objectiveId' in a && gone.has(a.objectiveId)))),
    }))
    .filter((r) => r.then.length > 0);
}

/** Resize a room; wall-mounted items and full-room walk areas move with it. */
export function resizeRoom(scene: Scene, room: ObjectOf<'room'>, size: Vec3): void {
  const next = parse(objectSchema, { ...room, size }, 'Room size') as ObjectOf<'room'>;
  const delta = [(next.size[0] - room.size[0]) / 2, 0, (next.size[2] - room.size[2]) / 2];
  const nearWall = 0.7;
  const shift = (p: Vec3, axis: 0 | 2): number => {
    const rel = p[axis] - room.position[axis];
    const half = room.size[axis] / 2;
    if (Math.abs(rel) > half - nearWall && Math.abs(rel) <= half + 0.3) return p[axis] + Math.sign(rel) * delta[axis];
    const limit = next.size[axis] / 2 - 0.4;
    return Math.abs(rel) > limit && Math.abs(rel) <= half ? room.position[axis] + Math.sign(rel) * Math.max(limit, 0) : p[axis];
  };
  for (const o of scene.objects) {
    if (o.parentId || o.id === room.id || o.type === 'ground' || o.type === 'room') continue;
    const y = Math.abs(o.position[1] - room.size[1]) < 0.6 ? o.position[1] + next.size[1] - room.size[1] : o.position[1];
    o.position = [shift(o.position, 0), y, shift(o.position, 2)];
  }
  for (const a of scene.walkAreas) {
    for (const [i, axis] of [[0, 0], [1, 2]] as const) {
      if (a.size[i] > room.size[axis] * 0.6) a.size[i] = Math.max(0.5, a.size[i] + delta[axis] * 2);
    }
  }
  const inset = (axis: 0 | 2) => {
    const limit = next.size[axis] / 2 - 0.6;
    const rel = scene.player.position[axis] - room.position[axis];
    return room.position[axis] + Math.max(-limit, Math.min(limit, rel));
  };
  scene.player.position = [inset(0), scene.player.position[1], inset(2)];
  room.size = next.size;
}

/** Add library entries for any library asset the project now refers to. */
export function addMissingLibraryAssets(d: Experience, library: Asset[]): void {
  const have = new Set(d.assets.map((a) => a.id));
  for (const assetId of usedAssetIds(d)) {
    if (have.has(assetId)) continue;
    const entry = library.find((a) => a.id === assetId);
    if (!entry) throw new OpError(`There is no asset with ID "${assetId}"`);
    d.assets.push(assetSchema.parse(entry)); // drops catalogue-only fields
    have.add(assetId);
  }
}

function applyOne(d: Experience, op: Op): void {
  switch (op.op) {
    case 'set_info':
      if (op.title !== undefined) d.title = op.title;
      if (op.description !== undefined) d.description = op.description;
      if (op.completionMessage !== undefined) d.completionMessage = op.completionMessage;
      return;
    case 'set_environment':
      for (const s of op.sceneId === null ? d.scenes : [sceneOf(d, op.sceneId)]) s.environment = parse(environmentSchema, deepMerge(s.environment, op.changes), 'Environment');
      return;
    case 'set_settings':
      d.settings = parse(settingsSchema, deepMerge(d.settings, op.changes), 'Settings');
      return;
    case 'set_player': {
      const s = sceneOf(d, op.sceneId);
      if (op.position) s.player.position = op.position;
      if (op.rotationY !== undefined) s.player.rotationY = op.rotationY;
      return;
    }
    case 'add_scene': {
      const ids = allIds(d);
      for (const x of [op.scene.id, ...op.scene.objects.map((o) => o.id)]) if (ids.has(x)) throw new OpError(`The ID "${x}" is already used`);
      d.scenes.push(op.scene);
      return;
    }
    case 'rename_scene': sceneOf(d, op.sceneId).name = op.name; return;
    case 'remove_scene': {
      const s = sceneOf(d, op.sceneId);
      if (d.scenes.length === 1) throw new OpError('A project needs at least one scene');
      d.scenes = d.scenes.filter((x) => x !== s);
      if (d.startSceneId === s.id) d.startSceneId = d.scenes[0].id;
      dropReferences(d, new Set([s.id, ...s.objects.map((o) => o.id)]));
      return;
    }
    case 'add_object': {
      const s = sceneOf(d, op.sceneId);
      if (allIds(d).has(op.object.id)) throw new OpError(`The ID "${op.object.id}" is already used`);
      if (op.object.parentId && !s.objects.some((o) => o.id === op.object.parentId)) throw new OpError(`There is no parent "${op.object.parentId}" in this scene`);
      s.objects.push(op.object);
      return;
    }
    case 'update_object': {
      const { scene, object } = objectOf(d, op.objectId);
      if (('id' in op.changes && op.changes.id !== object.id) || ('type' in op.changes && op.changes.type !== object.type)) throw new OpError('"id" and "type" cannot change');
      const next = parse(objectSchema, deepMerge(object, op.changes), `"${object.name}"`);
      if (next.parentId && (next.parentId === next.id || descendants(scene, next.id).some((o) => o.id === next.parentId) || !scene.objects.some((o) => o.id === next.parentId))) throw new OpError(`"${object.name}" cannot go inside "${next.parentId}"`);
      scene.objects[scene.objects.indexOf(object)] = next;
      return;
    }
    case 'remove_object': {
      const { scene, object } = objectOf(d, op.objectId);
      const gone = new Set([object.id, ...descendants(scene, object.id).map((o) => o.id)]);
      scene.objects = scene.objects.filter((o) => !gone.has(o.id));
      dropReferences(d, gone);
      return;
    }
    case 'resize_room': {
      const { scene, object } = objectOf(d, op.objectId);
      if (object.type !== 'room') throw new OpError(`"${object.name}" is not a room`);
      resizeRoom(scene, object, op.size);
      return;
    }
    case 'set_walk_areas': sceneOf(d, op.sceneId).walkAreas = op.walkAreas; return;
    case 'add_interaction':
      if (allIds(d).has(op.interaction.id)) throw new OpError(`The ID "${op.interaction.id}" is already used`);
      d.interactions.push(op.interaction);
      return;
    case 'update_interaction': {
      const i = d.interactions.findIndex((x) => x.id === op.interactionId);
      if (i < 0) throw new OpError(`There is no interaction with ID "${op.interactionId}"`);
      d.interactions[i] = parse(interactionSchema, { ...d.interactions[i], ...op.changes }, 'Interaction');
      return;
    }
    case 'remove_interaction': d.interactions = d.interactions.filter((x) => x.id !== op.interactionId); return;
    case 'add_objective':
      if (allIds(d).has(op.objective.id)) throw new OpError(`The ID "${op.objective.id}" is already used`);
      d.objectives.push(op.objective);
      return;
    case 'remove_objective':
      d.objectives = d.objectives.filter((x) => x.id !== op.objectiveId);
      dropReferences(d, new Set([op.objectiveId]));
      return;
  }
}

/** Apply every operation or none. Throws OpError with a readable reason. */
export function applyOps(doc: Experience, ops: OpInput[], library: Asset[] = []): Experience {
  const d = structuredClone(doc);
  for (const raw of ops) applyOne(d, parse(opSchema, raw, 'Edit'));
  addMissingLibraryAssets(d, library);
  return parse(experienceSchema, d, 'Project');
}
