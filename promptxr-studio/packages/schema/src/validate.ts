import { type Asset, type Device, type Experience, type Preset, type Scene, type SceneObject, experienceSchema } from './schema.ts';
import { ancestors, isWalkable, worldPosition } from './tree.ts';

export interface Budget {
  triangles: number; drawCalls: number; textureSize: number; textureMemoryMB: number;
  dynamicLights: number; shadowLights: number; physicsObjects: number; audioMB: number; downloadMB: number;
}

/**
 * Planning budgets. They sit at or below Meta's published Quest 3 guidance
 * (under 200 draw calls and 1.5M triangles per frame at 72 Hz). They are not
 * measurements: confirm the frame rate on the headset with OVR Metrics Tool.
 */
const QUEST3: Record<Preset, Budget> = {
  performance: { triangles: 200_000, drawCalls: 80, textureSize: 1024, textureMemoryMB: 96, dynamicLights: 2, shadowLights: 0, physicsObjects: 10, audioMB: 20, downloadMB: 150 },
  balanced: { triangles: 500_000, drawCalls: 140, textureSize: 1024, textureMemoryMB: 192, dynamicLights: 4, shadowLights: 1, physicsObjects: 20, audioMB: 40, downloadMB: 250 },
  quality: { triangles: 1_000_000, drawCalls: 190, textureSize: 2048, textureMemoryMB: 384, dynamicLights: 6, shadowLights: 1, physicsObjects: 30, audioMB: 80, downloadMB: 500 },
};
export const DEVICE_PROFILES: Record<Device, { name: string; manifestId: string; verified: boolean; budgets: Record<Preset, Budget> }> = {
  quest3: { name: 'Meta Quest 3', manifestId: 'quest3', verified: false, budgets: QUEST3 },
  quest3s: { name: 'Meta Quest 3S', manifestId: 'quest3s', verified: false, budgets: QUEST3 },
};
/** Size of the runtime itself inside an APK, before any project assets. */
export const RUNTIME_APK_MB = 82;

export const budgetFor = (doc: Experience): Budget => DEVICE_PROFILES[doc.settings.targetDevice].budgets[doc.settings.quality];

export interface SceneStats {
  triangles: number; drawCalls: number; maxTexture: number; textureMemoryMB: number;
  dynamicLights: number; shadowLights: number; physicsObjects: number; audioMB: number; downloadMB: number; objects: number;
}

const PRIMITIVE_TRIS: Record<string, number> = { box: 12, sphere: 960, cylinder: 128, cone: 96, plane: 2, torus: 1536 };

function objectCost(o: SceneObject, assets: Map<string, Asset>): [number, number] {
  switch (o.type) {
    case 'group': case 'light': return [0, 0];
    case 'room': return [o.ceiling ? 12 : 10, o.ceiling ? 6 : 5];
    case 'ground': return [96, 1];
    case 'primitive': return [PRIMITIVE_TRIS[o.shape], 1];
    case 'model': { const s = assets.get(o.assetId)?.stats; return [s?.triangles ?? 0, s?.drawCalls ?? 1]; }
    case 'image': return [o.frameColor ? 14 : 2, o.frameColor ? 2 : 1];
    case 'text': return [2 * o.text.length, 1];
    case 'panel': return [12 + 2 * (o.title.length + o.body.length), 3];
    case 'button': return [12 + 2 * o.label.length, 2];
  }
}

export function usedAssetIds(doc: Experience, scene?: Scene): Set<string> {
  const ids = new Set<string>();
  const add = (v: string | null | undefined) => { if (v) ids.add(v); };
  for (const s of scene ? [scene] : doc.scenes) {
    add(s.environment.ambienceAssetId);
    for (const o of s.objects) {
      if (o.type === 'model' || o.type === 'image') add(o.assetId);
      if (o.type === 'primitive' || o.type === 'ground') add(o.material.textureAssetId);
      if (o.type === 'room') { add(o.floorTextureAssetId); add(o.wallTextureAssetId); }
      if (o.type === 'panel') add(o.narrationAssetId);
    }
  }
  for (const r of doc.interactions) for (const a of r.then) if (a.action === 'play_sound') add(a.assetId);
  return ids;
}

export function sceneStats(doc: Experience, scene: Scene): SceneStats {
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  let triangles = 0, drawCalls = 1;
  for (const o of scene.objects) {
    const [t, d] = objectCost(o, assets);
    triangles += t;
    drawCalls += d;
  }
  const lights = scene.objects.filter((o) => o.type === 'light');
  let maxTexture = 0, texPixels = 0, audio = 0;
  for (const id of usedAssetIds(doc, scene)) {
    const a = assets.get(id);
    if (!a) continue;
    if (a.kind === 'audio') audio += a.sizeBytes;
    maxTexture = Math.max(maxTexture, a.stats.textureMaxSize ?? 0, a.stats.width ?? 0, a.stats.height ?? 0);
    texPixels += a.stats.texturePixels ?? (a.stats.width ?? 0) * (a.stats.height ?? 0);
  }
  const used = usedAssetIds(doc);
  const bytes = doc.assets.reduce((n, a) => n + (used.has(a.id) ? a.sizeBytes : 0), 0);
  const mb = (n: number) => Math.round((n / 1048576) * 10) / 10;
  return {
    triangles, drawCalls, maxTexture,
    textureMemoryMB: mb(texPixels * 1.34), // 1 byte/pixel compressed, plus mipmaps
    dynamicLights: lights.length + (scene.environment.sunIntensity > 0 ? 1 : 0),
    shadowLights: scene.environment.sunShadows ? 1 : 0,
    physicsObjects: scene.objects.filter((o) => o.grabbable).length,
    audioMB: mb(audio), downloadMB: Math.round(RUNTIME_APK_MB + bytes / 1048576), objects: scene.objects.length,
  };
}

export interface Issue { severity: 'error' | 'warning' | 'info'; code: string; message: string; fix: string; sceneId?: string; objectId?: string; interactionId?: string }

const BUDGET_CHECKS: [keyof SceneStats & string, keyof Budget, string, string][] = [
  ['triangles', 'triangles', 'triangles', 'Remove or simplify detailed models.'],
  ['drawCalls', 'drawCalls', 'draw calls', 'Remove some objects, panels or framed images.'],
  ['maxTexture', 'textureSize', 'pixels in the largest texture', 'It will be resized automatically during the build.'],
  ['textureMemoryMB', 'textureMemoryMB', 'MB of textures', 'Use fewer or smaller images.'],
  ['dynamicLights', 'dynamicLights', 'lights', 'Delete some lights and raise the ambient light instead.'],
  ['shadowLights', 'shadowLights', 'shadow-casting lights', 'Turn off sun shadows, or choose a higher quality preset.'],
  ['physicsObjects', 'physicsObjects', 'objects that can be picked up', 'Turn off "Can be picked up" on some objects.'],
  ['audioMB', 'audioMB', 'MB of audio', 'Use shorter or more compressed audio.'],
  ['downloadMB', 'downloadMB', 'MB download', 'Remove large assets.'],
];

/** Characters covered by the font built into the headset app (Latin, Greek, Cyrillic, common punctuation). */
const UNSUPPORTED_TEXT = /[^\u0000-\u052F\u1E00-\u1FFF\u2000-\u206F\u20A0-\u20BF\u2100-\u214F\u2190-\u2193\u2200-\u22FF]/u;

export function validateExperience(doc: Experience): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Issue['severity'], code: string, message: string, fix: string, where: Partial<Issue> = {}) => issues.push({ severity, code, message, fix, ...where });

  const parsed = experienceSchema.safeParse(doc);
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 20)) add('error', 'schema', `${i.path.join('.') || 'project'}: ${i.message}`, 'Undo the last change, or restore an earlier version.');
    return issues;
  }

  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const objects = new Map<string, { o: SceneObject; s: Scene }>();
  const sceneIds = new Set(doc.scenes.map((s) => s.id));
  const seen = new Set<string>();
  const unique = (id: string, what: string) => {
    if (seen.has(id)) add('error', 'duplicate_id', `Two items share the ID "${id}" (${what}).`, 'Delete one of them.');
    seen.add(id);
  };
  if (sceneIds.size !== doc.scenes.length) add('error', 'duplicate_id', 'Two scenes share the same ID.', 'Delete one of them.');
  if (!sceneIds.has(doc.startSceneId)) add('error', 'start_scene', 'The starting scene no longer exists.', 'Choose a starting scene.');

  const needAsset = (id: string | null, kind: Asset['kind'], label: string, where: Partial<Issue>) => {
    if (!id) return;
    const a = assets.get(id);
    if (!a) add('error', 'missing_asset', `${label} uses a file that is missing from this project.`, 'Choose another file.', where);
    else if (a.kind !== kind) add('error', 'wrong_asset', `${label} needs ${kind === 'audio' ? 'a sound' : `an ${kind}`.replace('an model', 'a model')}, but "${a.name}" is a different kind of file.`, 'Choose another file.', where);
  };
  const checkText = (text: string, label: string, where: Partial<Issue>) => {
    if (UNSUPPORTED_TEXT.test(text)) add('warning', 'font', `${label} contains characters the headset font may not show.`, 'Use Latin, Greek or Cyrillic letters. Emoji and other scripts are not supported yet.', where);
  };

  for (const s of doc.scenes) {
    const at = { sceneId: s.id };
    for (const o of s.objects) { unique(o.id, o.name); objects.set(o.id, { o, s }); }
    needAsset(s.environment.ambienceAssetId, 'audio', `Background sound in "${s.name}"`, at);
    for (const o of s.objects) {
      const where = { sceneId: s.id, objectId: o.id };
      if (o.parentId) {
        const chain = ancestors(s, o);
        if (!chain.length) add('error', 'parent', `"${o.name}" belongs to a group that no longer exists.`, 'Move it out of the group.', where);
        else if (chain[chain.length - 1].parentId) add('error', 'parent_cycle', `"${o.name}" is inside a group that contains itself.`, 'Move it out of the group.', where);
      }
      if (o.type === 'model') needAsset(o.assetId, 'model', `"${o.name}"`, where);
      if (o.type === 'image') needAsset(o.assetId, 'image', `"${o.name}"`, where);
      if (o.type === 'primitive' || o.type === 'ground') needAsset(o.material.textureAssetId, 'image', `The texture on "${o.name}"`, where);
      if (o.type === 'room') { needAsset(o.floorTextureAssetId, 'image', 'The floor texture', where); needAsset(o.wallTextureAssetId, 'image', 'The wall texture', where); }
      if (o.type === 'text') checkText(o.text, `"${o.name}"`, where);
      if (o.type === 'button') checkText(o.label, `"${o.name}"`, where);
      if (o.type === 'panel') {
        needAsset(o.narrationAssetId, 'audio', `Narration on "${o.name}"`, where);
        checkText(o.title + o.body + o.narrationText, `"${o.name}"`, where);
        if (o.narrationAssetId && !o.narrationText.trim()) add('warning', 'subtitles', `"${o.name}" has narration but no subtitle text.`, 'Add the spoken words so everyone can follow.', where);
        const y = worldPosition(s, o)[1];
        if (y < 0.5 || y > 2.8) add('warning', 'panel_height', `"${o.name}" is ${y.toFixed(1)} m from the floor and may be hard to read.`, 'Place panels between 0.8 m and 2.2 m high.', where);
      }
      if (o.grabbable && !['primitive', 'model', 'group'].includes(o.type)) add('warning', 'grab_type', `"${o.name}" cannot be picked up.`, 'Only shapes, models and groups can be picked up.', where);
      if (o.grabbable && o.locked === false && o.parentId && objects.get(o.parentId)?.o.grabbable) add('warning', 'grab_nested', `"${o.name}" is inside another object that can be picked up.`, 'Turn off "Can be picked up" on one of them.', where);
      if (o.type === 'model' && assets.get(o.assetId)?.placeholder) add('warning', 'placeholder', `"${o.name}" is a temporary placeholder.`, 'Replace it with a library model or upload your own.', where);
    }
    if (!s.walkAreas.length) add('warning', 'no_walk_area', `Visitors cannot move around in "${s.name}".`, 'Add a walkable area, or keep it for a fully seated scene.', at);
    else if (!isWalkable(s, s.player.position[0], s.player.position[2])) add('error', 'start_outside', `The starting position in "${s.name}" is outside every walkable area.`, 'Move the starting position, or extend the walkable area.', at);

    const stats = sceneStats(doc, s);
    const budget = budgetFor(doc);
    for (const [stat, key, label, fix] of BUDGET_CHECKS) {
      if (stats[stat] > budget[key]) add('warning', `budget_${key}`, `"${s.name}" has ${stats[stat].toLocaleString('en')} ${label}. The ${doc.settings.quality} budget is ${budget[key].toLocaleString('en')}.`, fix, at);
    }
  }

  const objectiveIds = new Set(doc.objectives.map((o) => o.id));
  for (const o of doc.objectives) unique(o.id, o.title);
  const completable = new Set<string>();
  const reached = new Set([doc.startSceneId]);
  for (const r of doc.interactions) {
    unique(r.id, r.name || 'interaction');
    const where = { interactionId: r.id };
    const label = `"${r.name || 'An interaction'}"`;
    const src = r.when.sourceId;
    if (r.when.event === 'scene_started') { if (!src || !sceneIds.has(src)) add('error', 'rule_source', `${label} starts from a scene that no longer exists.`, 'Edit or delete the interaction.', where); }
    else if (r.when.event === 'objective_completed') { if (!src || !objectiveIds.has(src)) add('error', 'rule_source', `${label} waits for an objective that no longer exists.`, 'Edit or delete the interaction.', where); }
    else if (r.when.event !== 'experience_completed') {
      const hit = src ? objects.get(src) : undefined;
      if (!hit) add('error', 'rule_source', `${label} starts from an object that no longer exists.`, 'Edit or delete the interaction.', where);
      else {
        if (r.when.event === 'button_activated' && hit.o.type !== 'button') add('error', 'rule_event', `${label} waits for a button press, but "${hit.o.name}" is not a button.`, 'Use "is selected" instead.', where);
        if ((r.when.event === 'object_grabbed' || r.when.event === 'object_released') && !hit.o.grabbable) add('error', 'rule_event', `${label} needs "${hit.o.name}" to be something visitors can pick up.`, 'Turn on "Can be picked up".', where);
      }
    }
    for (const a of r.then) {
      if (a.action === 'play_sound') needAsset(a.assetId, 'audio', label, where);
      else if (a.action === 'go_to_scene') { if (!sceneIds.has(a.sceneId)) add('error', 'rule_target', `${label} goes to a scene that no longer exists.`, 'Choose another scene.', where); else if (r.enabled) reached.add(a.sceneId); }
      else if (a.action === 'complete_objective') { if (!objectiveIds.has(a.objectiveId)) add('error', 'rule_target', `${label} completes an objective that no longer exists.`, 'Choose another objective.', where); else if (r.enabled) completable.add(a.objectiveId); }
      else if ('targetId' in a) {
        const t = objects.get(a.targetId);
        if (!t) add('error', 'rule_target', `${label} acts on an object that no longer exists.`, 'Choose another object.', where);
        else if (a.action.endsWith('_panel') && t.o.type !== 'panel') add('error', 'rule_target', `${label} needs an information panel, but "${t.o.name}" is not one.`, 'Choose a panel.', where);
        else if (a.action === 'inspect_object' && !['model', 'primitive', 'group', 'image'].includes(t.o.type)) add('error', 'rule_target', `"${t.o.name}" cannot be inspected.`, 'Choose a model, shape, image or group.', where);
      }
    }
  }
  for (const o of doc.objectives) if (o.required && !completable.has(o.id)) add('warning', 'objective_unreachable', `Nothing completes the objective "${o.title}".`, 'Add an interaction with the action "Complete an objective".');
  for (const s of doc.scenes) if (!reached.has(s.id)) add('warning', 'scene_unreachable', `Visitors have no way to reach "${s.name}".`, 'Add a button that goes to this scene.', { sceneId: s.id });
  return issues;
}
