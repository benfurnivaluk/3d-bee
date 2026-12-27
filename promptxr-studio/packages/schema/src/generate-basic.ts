/**
 * Built-in generator: keyword rules, no AI. It lets people evaluate the whole
 * workflow before an AI key is configured. The interface always labels it.
 */
import { type Asset, type Experience, type SceneObject, type Vec3, newId } from './schema.ts';
import type { OpInput } from './ops.ts';
import { type BuildOptions, type ExhibitSpec, LIGHTING, SUBJECTS, buildIndoor, buildNature, buildPuzzle, subject } from './templates.ts';
import { ancestors, findObject, worldPosition } from './tree.ts';

export interface GenerateOptions {
  experienceType?: string; style?: string; size?: 'small' | 'medium' | 'large'; audience?: string; durationMinutes?: number;
  interactions?: string; posture?: 'standing' | 'seated'; smoothMovement?: boolean; targetDevice?: string; language?: string; quality?: string;
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

export function detectLighting(text: string): keyof typeof LIGHTING | undefined {
  if (/\b(sunset|dusk|golden hour|sunrise|dawn)\b/i.test(text)) return 'sunset';
  if (/\b(night|moonlight|moonlit|midnight)\b/i.test(text)) return 'night';
  if (/\b(studio light|bright studio|very bright)\b/i.test(text)) return 'studio';
  if (/\b(gallery light|soft light|dim light|moody)\b/i.test(text)) return 'gallery';
  if (/\b(daylight|sunny|midday|noon|day ?time|morning)\b/i.test(text)) return 'daylight';
  return undefined;
}

const tidy = (s: string) => { const t = s.trim().replace(/^(an?|the|some)\s+/i, '').replace(/[.!?]+$/, ''); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Read "three exhibits: a globe, a T. rex skull and a vase". */
function readExhibits(prompt: string): ExhibitSpec[] {
  const list = prompt.match(/(?:exhibits?|products?|objects?|items?|displays?|points? of interest)\s*(?::|-|,?\s*(?:including|showing|such as|like|with|featuring))\s*([^.\n]+)/i)?.[1];
  const named = list ? list.split(/,|\band\b|;/i).map(tidy).filter((t) => t.length > 1 && t.length < 60) : [];
  const found: ExhibitSpec[] = named.map((name) => {
    const match = Object.entries(SUBJECTS).find(([, s]) => s.words.test(name));
    if (match) return { ...subject(match[0]), name };
    return { asset: 'lib_placeholder', name, body: `Tell visitors about the ${name.toLowerCase()} here. Select this panel in the editor to change the text.` };
  });
  if (!found.length) for (const [key, s] of Object.entries(SUBJECTS)) if (s.words.test(prompt)) found.push(subject(key));
  const n = prompt.match(/\b(\d+|one|two|three|four|five|six|seven|eight)\s+(?:\w+\s+){0,2}?(?:exhibits?|products?|objects?|items?|displays?|artefacts?|artifacts?|points?)\b/i)?.[1]?.toLowerCase();
  const wanted = Math.min(8, Math.max(1, n ? NUMBERS[n] ?? Number(n) : found.length || 0)) || 0;
  if (!n && !found.length) return [];
  const pool = Object.keys(SUBJECTS).filter((k) => !['headphones', 'speaker', 'lamp', 'tree'].includes(k)).map(subject);
  for (const p of pool) { if (found.length >= wanted) break; if (!found.some((f) => f.asset === p.asset)) found.push(p); }
  return found.slice(0, Math.max(wanted, 1));
}

export function generateBasic(prompt: string, library: Asset[], o: GenerateOptions = {}): Experience {
  const text = `${prompt} ${o.style ?? ''}`;
  const type = o.experienceType && o.experienceType !== 'other' ? o.experienceType
    : /\b(puzzle|escape|riddle|mystery)\b/i.test(text) ? 'puzzle'
    : /\b(museum|galler(y|ies)|exhibition)\b/i.test(text) ? 'museum'
    : /\b(showroom|products?|store|shop|brand)\b/i.test(text) ? 'showroom'
    : /\b(forest|woods?|nature|garden|meadow|park|jungle|outdoors?)\b/i.test(text) ? 'nature'
    : /\b(class(room)?|teach|lesson|learn|school|education(al)?|students?|space|planets?)\b/i.test(text) ? 'education' : 'museum';
  const size = o.size ?? (/\b(large|big|huge|spacious|grand)\b/i.test(prompt) ? 'large' : /\b(small|tiny|cosy|cozy|little)\b/i.test(prompt) ? 'small' : 'medium');
  const quoted = prompt.match(/(?:called|named|titled)\s+["“']?([^"”'.,\n]{2,60})/i)?.[1];
  const kindName: Record<string, string> = { museum: 'Museum', education: 'Classroom', showroom: 'Showroom', nature: 'Nature Walk', puzzle: 'Puzzle Room' };
  const about = prompt.match(/\b(?:about|of|on)\s+(?:the\s+)?([a-z][a-z' -]{2,30}?)(?=\s+(?:with|and|for|in|that|where)\b|[.,:;]|$)/i)?.[1];
  const settings: Record<string, unknown> = {
    audience: o.audience || (/\b(children|kids|pupils)\b/i.test(prompt) ? 'Children' : 'General audience'),
    comfort: { posture: o.posture ?? (/\b(seated|sitting|wheelchair)\b/i.test(prompt) ? 'seated' : 'standing'), smoothMovement: o.smoothMovement ?? false },
    ...(o.durationMinutes ? { durationMinutes: o.durationMinutes } : {}), ...(o.targetDevice ? { targetDevice: o.targetDevice } : {}),
    ...(o.language ? { language: o.language } : {}), ...(o.quality ? { quality: o.quality } : {}),
  };
  const options: BuildOptions = {
    title: quoted ? tidy(quoted) : about ? `${tidy(about)} ${kindName[type]}`.slice(0, 90) : `My ${kindName[type]}`,
    description: prompt.slice(0, 2000), exhibits: readExhibits(prompt), lighting: detectLighting(text), size, settings,
  };
  if (type === 'nature') return buildNature(library, options);
  if (type === 'puzzle') return buildPuzzle(library, options);
  return buildIndoor(type as 'museum', library, options);
}

const COLORS: Record<string, string> = { red: '#c0392b', orange: '#e67e22', yellow: '#f1c40f', green: '#3f8f4f', blue: '#2f6fb0', navy: '#1c2f5a', purple: '#7d4fa8', pink: '#e58fb1', white: '#ffffff', black: '#1a1a1a', grey: '#8c8f94', gray: '#8c8f94', brown: '#7a5638', beige: '#e8dcc4', cream: '#f5eedc', gold: '#c9a227', teal: '#2a8f8f' };

export interface RefineResult { ops: OpInput[]; summary: string }
const round = (n: number) => Math.round(n * 100) / 100;

/** Find the object a phrase refers to, preferring top-level objects. */
function lookup(doc: Experience, sceneId: string, phrase: string): SceneObject | null {
  const scene = doc.scenes.find((s) => s.id === sceneId) ?? doc.scenes[0];
  const words = phrase.toLowerCase().replace(/\b(the|a|an|my|this|that|exhibit|object)\b/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  let best: SceneObject | null = null, score = 0;
  for (const o of scene.objects) {
    const name = o.name.toLowerCase();
    const n = words.filter((w) => name.includes(w)).length * 2 + (o.parentId ? 0 : 1);
    if (n > score && words.some((w) => name.includes(w))) { best = o; score = n; }
  }
  return best;
}

export function refineBasic(prompt: string, doc: Experience, sceneId: string, selectedId: string | null): RefineResult {
  const p = prompt.trim();
  const scene = doc.scenes.find((s) => s.id === sceneId) ?? doc.scenes[0];
  const env = scene.environment;
  const selected = selectedId ? findObject(doc, selectedId)?.object ?? null : null;
  const top = (o: SceneObject | null) => (o ? ancestors(scene, o).at(-1) ?? o : null);
  const room = scene.objects.find((o) => o.type === 'room');
  const ops: OpInput[] = [];
  const said: string[] = [];
  const pointing = /\b(this|it|selected)\b/i.test(p);
  const color = Object.keys(COLORS).find((c) => new RegExp(`\\b${c}\\b`, 'i').test(p));

  // Room size
  if (room?.type === 'room' && /\b(room|hall|space|gallery|walls?)\b/i.test(p) && /\b(larger|bigger|wider|smaller|expand|enlarge|shrink)\b/i.test(p)) {
    const pct = p.match(/(\d+)\s*(%|percent)/i);
    const by = pct ? Number(pct[1]) / 100 : /\b(much|double|twice)\b/i.test(p) ? 1 : 0.3;
    const k = /\b(smaller|shrink)\b/i.test(p) ? Math.max(0.4, 1 - Math.min(by, 0.6)) : 1 + Math.min(by, 3);
    ops.push({ op: 'resize_room', objectId: room.id, size: [round(Math.min(60, room.size[0] * k)), room.size[1], round(Math.min(60, room.size[2] * k))] });
    said.push(k > 1 ? 'made the room larger' : 'made the room smaller');
  }
  // Lighting
  const light = detectLighting(p);
  if (light && /\b(light|lighting|sunset|night|day|dusk|dawn|sunrise|sunny|make|change|set)\b/i.test(p) && !/\btext\b/i.test(p)) {
    ops.push({ op: 'set_environment', sceneId: scene.id, changes: LIGHTING[light].env });
    said.push(`changed the lighting to ${LIGHTING[light].label.toLowerCase()}`);
  } else if (/\b(brighter|darker|dimmer|dim)\b/i.test(p) && !/\bobject\b/i.test(p)) {
    const k = /\bbrighter\b/i.test(p) ? 1.35 : 0.65;
    ops.push({ op: 'set_environment', sceneId: scene.id, changes: { ambientIntensity: round(Math.min(4, env.ambientIntensity * k)), sunIntensity: round(Math.min(6, env.sunIntensity * k)) } });
    said.push(k > 1 ? 'made the lighting brighter' : 'made the lighting darker');
  }
  // Comfort
  if (/\bseated|sitting|wheelchair\b/i.test(p)) { ops.push({ op: 'set_settings', changes: { comfort: { posture: 'seated', smoothMovement: false } } }); said.push('set the experience up for seated use, with teleport movement'); }
  else if (/\bstanding\b/i.test(p)) { ops.push({ op: 'set_settings', changes: { comfort: { posture: 'standing' } } }); said.push('set the experience up for standing use'); }
  if (/\bsmooth (movement|locomotion|walking)\b/i.test(p)) { const on = !/\b(off|disable|remove|no|without)\b/i.test(p); ops.push({ op: 'set_settings', changes: { comfort: { smoothMovement: on } } }); said.push(`turned smooth movement ${on ? 'on' : 'off'}`); }
  if (/\btext\b.*\b(larger|bigger)|\b(larger|bigger)\b.*\btext\b/i.test(p)) { ops.push({ op: 'set_settings', changes: { accessibility: { textScale: Math.min(2, doc.settings.accessibility.textScale + 0.25) } } }); said.push('made all text larger'); }
  // Wall and floor colours
  if (room && color && /\bwalls?\b/i.test(p)) { ops.push({ op: 'update_object', objectId: room.id, changes: { wallColor: COLORS[color] } }); said.push(`painted the walls ${color}`); }
  else if (room && color && /\bfloor\b/i.test(p)) { ops.push({ op: 'update_object', objectId: room.id, changes: { floorColor: COLORS[color], floorTextureAssetId: null } }); said.push(`made the floor ${color}`); }

  if (ops.length) return { ops, summary: `I ${said.join(' and ')}.` };

  // Everything below works on one object.
  const target = (phrase?: string) => (pointing && selected ? selected : phrase ? lookup(doc, scene.id, phrase) : null) ?? selected;

  const panelAsk = /\badd\b.*\b(info(rmation)?\s+)?panel\b/i.test(p);
  if (panelAsk) {
    const phrase = p.match(/\b(?:to|for|on|about)\s+(.+)$/i)?.[1];
    const o = top(target(phrase));
    if (!o) return { ops: [], summary: 'Select an object first, then ask me to add a panel to it.' };
    const text = p.match(/["“](.+?)["”]/)?.[1];
    const [x, , z] = worldPosition(scene, o);
    const yaw = Math.atan2(scene.player.position[0] - x, scene.player.position[2] - z);
    const side: Vec3 = [round(x + Math.cos(yaw) * 0.85), 1.5, round(z - Math.sin(yaw) * 0.85)];
    const panelId = newId('panel');
    const name = o.name.replace(/ exhibit$/, '');
    ops.push({ op: 'add_object', sceneId: scene.id, object: { type: 'panel', id: panelId, name: `${name} information`, title: name, body: text ?? 'Write about this object here.', position: side, visible: false } });
    const existing = doc.interactions.find((r) => r.when.event === 'object_selected' && r.when.sourceId === o.id);
    if (existing && existing.then.length < 10) ops.push({ op: 'update_interaction', interactionId: existing.id, changes: { then: [...existing.then, { action: 'toggle_panel', targetId: panelId }] } });
    else ops.push({ op: 'add_interaction', interaction: { id: newId('rule'), name: `Select ${name}`, when: { event: 'object_selected', sourceId: o.id }, then: [{ action: 'toggle_panel', targetId: panelId }] } });
    return { ops, summary: `I added an information panel to ${name}. It opens when a visitor selects the object. Select the panel to change its text.` };
  }

  const move = p.match(/\b(?:move|put|place)\s+(.+?)\s+(?:(?:to\s+)?(beside|next to|near|by|in front of|behind|left of|right of)\s+(.+)|(?:to\s+the\s+)?(left|right|forwards?|backwards?|back|closer|up|down|cent(?:re|er))\b.*)$/i);
  if (move) {
    const o = top(target(move[1]));
    if (!o) return { ops: [], summary: `I could not find "${move[1]}" in this scene. Select it and try again.` };
    let [x, y, z] = o.position;
    const player = scene.player.position;
    if (move[2]) {
      const ref = move[3];
      let anchor: Vec3; let gap = 1.3;
      if (/\b(entrance|door|start|entry)\b/i.test(ref)) anchor = player;
      else {
        const other = top(lookup(doc, scene.id, ref));
        if (!other || other.id === o.id) return { ops: [], summary: `I could not find "${ref.replace(/[.!?]$/, '')}" in this scene.` };
        anchor = other.position;
      }
      const how = move[2].toLowerCase();
      const area = scene.walkAreas[0];
      if (how === 'in front of') { x = anchor[0]; z = anchor[2] + gap; }
      else if (how === 'behind') { x = anchor[0]; z = anchor[2] - gap; }
      else {
        // Prefer the side with more space.
        const right = how === 'right of' || (how !== 'left of' && (!area || anchor[0] <= area.center[0] + 0.01));
        x = anchor[0] + (right ? gap : -gap); z = anchor[2];
      }
    } else {
      const d = Number(p.match(/(\d+(?:\.\d+)?)\s*(?:m|met)/i)?.[1] ?? 1);
      const dir = move[4].toLowerCase();
      if (dir === 'left') x -= d; else if (dir === 'right') x += d; else if (dir.startsWith('forward') || dir === 'closer') z += d;
      else if (dir.startsWith('back')) z -= d; else if (dir === 'up') y += d; else if (dir === 'down') y -= d; else { x = 0; z = 0; }
    }
    return { ops: [{ op: 'update_object', objectId: o.id, changes: { position: [round(x), round(y), round(z)] } }], summary: `I moved ${o.name}.` };
  }

  const say = p.match(/\b(?:text|says?|title|label|information|description)\b.*?["“](.+?)["”]/i);
  if (say && selected) {
    const all = [selected, ...scene.objects.filter((o) => o.parentId === selected.id)];
    const o = all.find((x) => x.type === 'panel') ?? all.find((x) => x.type === 'text' || x.type === 'button');
    if (o) {
      const key = o.type === 'panel' ? (/\btitle\b/i.test(p) ? 'title' : 'body') : o.type === 'text' ? 'text' : 'label';
      return { ops: [{ op: 'update_object', objectId: o.id, changes: { [key]: say[1] } }], summary: `I changed the text on ${o.name}.` };
    }
  }

  const del = p.match(/\b(?:remove|delete)\s+(.+?)[.!]?$/i);
  if (del) {
    const o = pointing ? selected : lookup(doc, scene.id, del[1]);
    if (o) return { ops: [{ op: 'remove_object', objectId: o.id }], summary: `I removed ${o.name}. Choose Undo if you want it back.` };
  }

  if (/\b(larger|bigger|smaller|enlarge|shrink)\b/i.test(p)) {
    const o = target(p.replace(/\b(make|the|larger|bigger|smaller|much)\b/gi, ''));
    if (o) { const k = /\b(smaller|shrink)\b/i.test(p) ? 0.75 : 1.35; return { ops: [{ op: 'update_object', objectId: o.id, changes: { scale: o.scale.map((v) => round(v * k)) } }], summary: `I made ${o.name} ${k > 1 ? 'larger' : 'smaller'}.` }; }
  }
  if (/\b(rotate|turn)\b/i.test(p)) {
    const o = target(p.replace(/\b(rotate|turn|degrees?|left|right|\d+)\b/gi, ''));
    if (o) { const d = Number(p.match(/(\d+)/)?.[1] ?? 45) * (/\bright\b/i.test(p) ? -1 : 1); return { ops: [{ op: 'update_object', objectId: o.id, changes: { rotation: [o.rotation[0], o.rotation[1] + d, o.rotation[2]] } }], summary: `I turned ${o.name} by ${Math.abs(d)} degrees.` }; }
  }
  if (color) {
    let o = target(p.replace(new RegExp(`\\b(make|paint|colou?r|change|${color})\\b`, 'gi'), ''));
    if (o?.type === 'group') o = scene.objects.find((c) => c.parentId === o!.id && c.type === 'model' && c.assetId !== 'lib_pedestal') ?? o;
    const c = COLORS[color];
    const ch = !o ? null : o.type === 'primitive' || o.type === 'ground' ? { material: { color: c } } : o.type === 'model' ? { tint: c } : o.type === 'room' ? { wallColor: c } : o.type === 'panel' ? { background: c } : o.type === 'image' ? { frameColor: c } : o.type !== 'group' ? { color: c } : null;
    if (o && ch) return { ops: [{ op: 'update_object', objectId: o.id, changes: ch }], summary: `I made ${o.name} ${color}.` };
  }
  if (/\badd\b/i.test(p)) {
    const extra: Record<string, string> = { plant: 'lib_plant', bench: 'lib_bench', tree: 'lib_tree', pine: 'lib_pine', rock: 'lib_rock', table: 'lib_table', chest: 'lib_chest', key: 'lib_key', pedestal: 'lib_pedestal', lantern: 'lib_lantern' };
    const plain = Object.keys(extra).find((k) => new RegExp(`\\b${k}s?\\b`, 'i').test(p));
    const known = plain ? { asset: extra[plain], name: tidy(plain) } : Object.values(SUBJECTS).find((s) => s.words.test(p));
    if (known) return { ops: [{ op: 'add_object', sceneId: scene.id, object: { type: 'model', id: newId('obj'), name: known.name, assetId: known.asset, position: [round(scene.player.position[0] + 0.8), 0, round(scene.player.position[2] - 2)] } }], summary: `I added ${known.name.toLowerCase()} near the starting position.` };
  }
  return { ops: [], summary: 'The built-in assistant did not understand that. It can change the lighting, room size, colours, positions, panels and comfort settings. For free-form requests, ask your administrator to connect an AI provider.' };
}
