import {
  type Asset, type Environment, type Experience, type Interaction, type Objective, type ObjectInput, type Scene, type Settings, type Vec3,
  SCHEMA_VERSION, experienceSchema, interactionSchema, newId, objectSchema, objectiveSchema, sceneSchema,
} from './schema.ts';
import { addMissingLibraryAssets } from './ops.ts';

export const LIGHTING: Record<string, { label: string; env: Partial<Environment> }> = {
  daylight: { label: 'Daylight', env: { skyTop: '#7fb2e5', skyBottom: '#dfe9f2', ambientColor: '#ffffff', ambientIntensity: 0.5, sunColor: '#fff4e0', sunIntensity: 0.6, sunElevation: 50, fogColor: '#dfe9f2' } },
  sunset: { label: 'Sunset', env: { skyTop: '#4b3b73', skyBottom: '#ff9a56', ambientColor: '#ffb58a', ambientIntensity: 0.45, sunColor: '#ff8a3c', sunIntensity: 1.4, sunElevation: 12, fogColor: '#ffb27a' } },
  night: { label: 'Night', env: { skyTop: '#05070f', skyBottom: '#182445', ambientColor: '#7f97d6', ambientIntensity: 0.25, sunColor: '#9db4ff', sunIntensity: 0.25, sunElevation: 40, fogColor: '#121a30' } },
  studio: { label: 'Bright studio', env: { skyTop: '#ffffff', skyBottom: '#e8ecf1', ambientColor: '#ffffff', ambientIntensity: 0.65, sunColor: '#ffffff', sunIntensity: 0.4, sunElevation: 65, fogColor: '#ffffff' } },
  gallery: { label: 'Soft gallery', env: { skyTop: '#2b2f3a', skyBottom: '#4a4f5c', ambientColor: '#fff3e2', ambientIntensity: 0.45, sunColor: '#ffeccf', sunIntensity: 0.4, sunElevation: 70, fogColor: '#4a4f5c' } },
};

/** Facts used when no AI provider writes the text. */
export const SUBJECTS: Record<string, { asset: string; name: string; body: string; words: RegExp }> = {
  globe: { asset: 'lib_globe', name: 'Globe', words: /\b(globes?|earth|world|geography)\b/i, body: 'Globes show the Earth without the stretching you see on flat maps. The oldest surviving globe, the Erdapfel, was made in Nuremberg in the early 1490s.' },
  vase: { asset: 'lib_vase', name: 'Painted vase', words: /\b(vases?|pottery|ceramics?|urns?|amphora[es]?)\b/i, body: 'Potters shape vases on a spinning wheel, then fire them in a kiln. Painted vases tell us a great deal about daily life in the ancient world.' },
  ammonite: { asset: 'lib_ammonite', name: 'Ammonite fossil', words: /\b(ammonites?|fossils?|shells?)\b/i, body: 'Ammonites were sea creatures related to squid. They lived in spiral shells and died out about 66 million years ago, at the same time as most dinosaurs.' },
  sculpture: { asset: 'lib_sculpture', name: 'Knot sculpture', words: /\b(sculptures?|statues?|abstract)\b/i, body: 'This sculpture follows a single line that loops through itself and never ends. Mathematicians call this shape a trefoil knot.' },
  rocket: { asset: 'lib_rocket', name: 'Rocket', words: /\b(rockets?|spaceships?|spacecraft)\b/i, body: 'A rocket pushes hot gas downwards, and the gas pushes the rocket up. It carries its own oxygen, so it also works in space.' },
  saturn: { asset: 'lib_saturn', name: 'Saturn', words: /\b(saturn|planets?|solar system|space|astronomy)\b/i, body: 'Saturn is the sixth planet from the Sun. Its rings are made mostly of ice, in pieces from tiny grains to blocks as big as houses.' },
  telescope: { asset: 'lib_telescope', name: 'Telescope', words: /\b(telescopes?)\b/i, body: 'In 1610 Galileo used a small telescope to discover four moons orbiting Jupiter. It showed that not everything circles the Earth.' },
  crystal: { asset: 'lib_crystal', name: 'Crystal', words: /\b(crystals?|gems?|minerals?|quartz|amethyst)\b/i, body: 'Crystals grow when atoms lock together in a repeating pattern. That hidden pattern is why they have flat faces and sharp edges.' },
  column: { asset: 'lib_column', name: 'Ancient column', words: /\b(columns?|temples?|roman|greek|ruins?)\b/i, body: 'Stone columns held up the roofs of ancient temples. Many have grooves, called flutes, which make them look taller and slimmer.' },
  headphones: { asset: 'lib_headphones', name: 'Headphones', words: /\b(headphones?|headsets?)\b/i, body: 'Soft cushions, a folding frame and a light build. Edit this text to describe your own product.' },
  speaker: { asset: 'lib_speaker', name: 'Speaker', words: /\b(speakers?)\b/i, body: 'A compact speaker for any room. Edit this text to describe your own product.' },
  lamp: { asset: 'lib_lamp', name: 'Floor lamp', words: /\b(lamps?|lighting product)\b/i, body: 'A warm light for reading and relaxing. Edit this text to describe your own product.' },
  mushroom: { asset: 'lib_mushroom', name: 'Mushroom', words: /\b(mushrooms?|toadstools?|fungi|fungus)\b/i, body: 'A mushroom is only the fruit of a fungus. Most of it lives underground as a web of fine threads. Never eat a wild mushroom unless an expert has identified it.' },
  flower: { asset: 'lib_flower', name: 'Wild flower', words: /\b(flowers?|blossoms?|meadow)\b/i, body: 'Bright petals guide insects to nectar. As they feed, the insects carry pollen from flower to flower, which helps new seeds form.' },
  tree: { asset: 'lib_tree', name: 'Old tree', words: /\b(old tree|oak)\b/i, body: 'Trees add a ring of wood for each growing season. Wide rings usually mean a good year with plenty of water.' },
};

export interface ExhibitSpec { asset: string; name: string; body: string }
export const subject = (key: string): ExhibitSpec => { const { asset, name, body } = SUBJECTS[key]; return { asset, name, body }; };

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'item';

class Builder {
  scenes: Scene[] = [];
  interactions: Interaction[] = [];
  objectives: Objective[] = [];
  private ids = new Set<string>();
  id(prefix: string): string {
    let candidate = prefix, n = 2;
    while (this.ids.has(candidate)) candidate = `${prefix}_${n++}`;
    this.ids.add(candidate);
    return candidate;
  }
  scene(name: string, env: Partial<Environment>, player: { position: Vec3; rotationY?: number }, walk: { center: Vec3; size: [number, number] }): Scene {
    const s = sceneSchema.parse({ id: this.id(`scene_${slug(name)}`), name, environment: env, player: { rotationY: 0, ...player }, walkAreas: [{ id: this.id('walk'), name: 'Main area', ...walk }] });
    this.scenes.push(s);
    return s;
  }
  add(s: Scene, o: Omit<ObjectInput, 'id'> & { id?: string }): string {
    const id = this.id(o.id ?? slug(o.name));
    s.objects.push(objectSchema.parse({ ...o, id }));
    return id;
  }
  rule(name: string, event: Interaction['when']['event'], sourceId: string | null, then: unknown[], once = false): void {
    this.interactions.push(interactionSchema.parse({ id: this.id(`rule_${slug(name)}`), name, once, when: { event, sourceId }, then }));
  }
  objective(title: string, description = ''): string {
    const id = this.id(`objective_${slug(title)}`);
    this.objectives.push(objectiveSchema.parse({ id, title, description }));
    return id;
  }
  /** A pedestal, an artefact, a name label and a hidden information panel. */
  exhibit(s: Scene, e: ExhibitSpec, position: Vec3, rotationY: number, opts: { light?: boolean; objective?: boolean; pedestal?: boolean; scale?: number; panelColor?: string; spin?: boolean } = {}): string {
    const k = slug(e.name);
    const top = opts.pedestal === false ? 0 : 0.95;
    const group = this.add(s, { type: 'group', id: `exhibit_${k}`, name: `${e.name} exhibit`, position, rotation: [0, rotationY, 0] } as ObjectInput);
    if (top) this.add(s, { type: 'model', id: `${k}_pedestal`, name: `${e.name} pedestal`, parentId: group, assetId: 'lib_pedestal', collision: 'solid' } as ObjectInput);
    const n = opts.scale ?? 1;
    const model = this.add(s, { type: 'model', id: `${k}_model`, name: e.name, parentId: group, assetId: e.asset, position: [0, top, 0], scale: [n, n, n], castShadow: true } as ObjectInput);
    if (top) this.add(s, { type: 'text', id: `${k}_label`, name: `${e.name} label`, parentId: group, text: e.name, position: [0, 0.78, 0.262], fontSize: 0.055, color: '#2b2b2b' } as ObjectInput);
    const panel = this.add(s, { type: 'panel', id: `${k}_panel`, name: `${e.name} information`, parentId: group, title: e.name, body: e.body, position: [0.85, 1.5, 0.1], visible: false, background: opts.panelColor ?? '#14213d' } as ObjectInput);
    if (opts.light) this.add(s, { type: 'light', id: `${k}_light`, name: `${e.name} spotlight`, parentId: group, kind: 'spot', position: [0, 2.9, 0.9], rotation: [-65, 0, 0], intensity: 2, range: 5, angle: 28 } as ObjectInput);
    const then: unknown[] = [{ action: 'toggle_panel', targetId: panel }, { action: 'play_sound', assetId: 'lib_sfx_click' }];
    if (opts.spin) then.push({ action: 'play_animation', targetId: model, animation: 'spin', seconds: 4 });
    if (opts.objective) then.push({ action: 'complete_objective', objectiveId: this.objective(`Discover: ${e.name}`) });
    this.rule(`Select ${e.name}`, 'object_selected', group, then);
    return group;
  }
  build(info: { title: string; description: string; settings: Partial<Settings> & Record<string, unknown>; completionMessage?: string }, library: Asset[]): Experience {
    const doc = experienceSchema.parse({ schemaVersion: SCHEMA_VERSION, id: newId('exp'), ...info, startSceneId: this.scenes[0].id, scenes: this.scenes, interactions: this.interactions, objectives: this.objectives });
    if (doc.objectives.length) doc.interactions.push(interactionSchema.parse({ id: this.id('rule_celebrate'), name: 'Celebrate finishing', when: { event: 'experience_completed', sourceId: null }, then: [{ action: 'play_sound', assetId: 'lib_sfx_success', volume: 0.7 }] }));
    addMissingLibraryAssets(doc, library);
    return doc;
  }
}

/** Spread items along an arc that faces the visitor. */
function arc(count: number, width: number, depth: number): { position: Vec3; rotationY: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const x = t * (width / 2 - 1.6);
    return { position: [round(x), 0, round(-(depth / 2 - 1.7) + Math.abs(t) * 1.3)], rotationY: Math.round(-t * 35) + 0 };
  });
}
const round = (n: number) => Math.round(n * 100) / 100 + 0; // + 0 turns -0 into 0

export interface BuildOptions {
  title?: string; description?: string; exhibits?: ExhibitSpec[]; lighting?: keyof typeof LIGHTING;
  size?: 'small' | 'medium' | 'large'; settings?: Record<string, unknown>;
}
const SIZES = { small: 0.75, medium: 1, large: 1.5 };

export type IndoorStyle = 'museum' | 'education' | 'showroom';
const INDOOR = {
  museum: { title: 'My Museum', wall: '#efe9df', floor: '#8a6f55', ceiling: '#fbf8f2', floorTex: 'lib_tex_wood', panel: '#14213d', light: 'gallery', scene: 'Main hall', ambience: 'lib_amb_room', done: 'You have discovered every exhibit. Thank you for visiting!' },
  education: { title: 'My Classroom', wall: '#c9dbe6', floor: '#93a3ae', ceiling: '#ffffff', floorTex: null, panel: '#1c4e6e', light: 'daylight', scene: 'Classroom', ambience: 'lib_amb_room', done: 'Great work! You have explored every topic.' },
  showroom: { title: 'My Showroom', wall: '#c3c9d2', floor: '#a4abb6', ceiling: '#e6e9ee', floorTex: 'lib_tex_stone', panel: '#22252b', light: 'studio', scene: 'Showroom', ambience: 'lib_amb_room', done: 'You have seen the full collection.' },
} as const;

export function buildIndoor(style: IndoorStyle, library: Asset[], o: BuildOptions = {}): Experience {
  const c = INDOOR[style];
  const b = new Builder();
  const exhibits = o.exhibits?.length ? o.exhibits : style === 'showroom' ? ['headphones', 'speaker', 'lamp'].map(subject) : style === 'education' ? ['saturn', 'rocket', 'telescope'].map(subject) : ['globe', 'vase', 'ammonite'].map(subject);
  const k = SIZES[o.size ?? 'medium'];
  const w = round(Math.max(9 * k, exhibits.length * 2.1 + 1.6)), d = round(8.5 * k);
  const s = b.scene(c.scene, { ...LIGHTING[o.lighting ?? c.light].env, ambienceAssetId: c.ambience, ambienceVolume: 0.25 }, { position: [0, 0, round(d / 2 - 1.2)] }, { center: [0, 0, 0], size: [round(w - 0.8), round(d - 0.8)] });
  b.add(s, { type: 'room', id: 'room', name: 'Room', size: [w, 3.4, d], wallColor: c.wall, floorColor: c.floor, ceilingColor: c.ceiling, floorTextureAssetId: c.floorTex, locked: true } as ObjectInput);
  const title = o.title ?? c.title;
  b.add(s, { type: 'text', id: 'welcome_sign', name: 'Welcome sign', text: title, position: [0, 2.75, round(-d / 2 + 0.05)], fontSize: 0.32, color: '#33302b' } as ObjectInput);
  arc(exhibits.length, w, d).forEach((p, i) => {
    const e = exhibits[i];
    const lamp = e.asset === 'lib_lamp';
    b.exhibit(s, e, p.position, p.rotationY, { light: exhibits.length <= 3, objective: true, panelColor: c.panel, spin: style !== 'museum', ...(lamp || e.asset === 'lib_column' ? { pedestal: false } : {}) });
  });
  if (style === 'museum') {
    b.add(s, { type: 'image', id: 'painting_left', name: 'Dunes painting', assetId: 'lib_art_dunes', position: [round(-w / 2 + 0.04), 1.65, 0.8], rotation: [0, 90, 0], width: 1.8, height: 1.2 } as ObjectInput);
    b.add(s, { type: 'image', id: 'painting_right', name: 'Waves painting', assetId: 'lib_art_waves', position: [round(w / 2 - 0.04), 1.65, 0.8], rotation: [0, -90, 0], width: 1.8, height: 1.2 } as ObjectInput);
    b.add(s, { type: 'model', id: 'bench', name: 'Bench', assetId: 'lib_bench', position: [0, 0, 0.4], collision: 'solid' } as ObjectInput);
  }
  b.add(s, { type: 'model', id: 'plant_left', name: 'Plant', assetId: 'lib_plant', position: [round(-w / 2 + 0.5), 0, round(d / 2 - 0.5)], collision: 'solid' } as ObjectInput);
  if (style === 'education') {
    // A second scene shows how scenes connect.
    const space = b.scene('Space', { ...LIGHTING.night.env, sunIntensity: 0.9, ambientIntensity: 0.4, ambienceAssetId: 'lib_amb_space', ambienceVolume: 0.35 }, { position: [0, 0, 2] }, { center: [0, 0, 0], size: [6, 6] });
    b.add(space, { type: 'ground', id: 'platform', name: 'Viewing platform', radius: 4, material: { color: '#2f3a55', roughness: 0.6, metalness: 0.2 } } as ObjectInput);
    const planet = b.add(space, { type: 'model', id: 'big_saturn', name: 'Giant Saturn', assetId: 'lib_saturn', position: [0, 1.2, -7], scale: [8, 8, 8] } as ObjectInput);
    const back = b.add(space, { type: 'button', id: 'back_button', name: 'Back button', label: 'Back to classroom', position: [1.6, 1.15, 0.2], rotation: [0, -35, 0] } as ObjectInput);
    b.rule('Spin the planet', 'object_selected', planet, [{ action: 'play_animation', targetId: planet, animation: 'spin', seconds: 6 }]);
    b.rule('Return to the classroom', 'button_activated', back, [{ action: 'play_sound', assetId: 'lib_sfx_whoosh' }, { action: 'go_to_scene', sceneId: s.id }]);
    const go = b.add(s, { type: 'button', id: 'space_button', name: 'Travel button', label: 'Travel to space', position: [round(w / 2 - 0.12), 1.35, 1], rotation: [0, -90, 0], color: '#1c4e6e' } as ObjectInput);
    b.rule('Travel to space', 'button_activated', go, [{ action: 'play_sound', assetId: 'lib_sfx_whoosh' }, { action: 'go_to_scene', sceneId: space.id }]);
  }
  return b.build({ title, description: o.description ?? '', completionMessage: c.done, settings: { experienceType: style, ...o.settings } }, library);
}

export function buildNature(library: Asset[], o: BuildOptions = {}): Experience {
  const b = new Builder();
  const pois = o.exhibits?.length ? o.exhibits : ['mushroom', 'flower', 'ammonite'].map(subject);
  const half = 7 * SIZES[o.size ?? 'medium'];
  const s = b.scene('Forest clearing', { ...LIGHTING[o.lighting ?? 'daylight'].env, fog: true, fogDensity: 0.015, ambienceAssetId: 'lib_amb_forest', ambienceVolume: 0.5 }, { position: [0, 0, round(half * 0.6)] }, { center: [0, 0, 0], size: [half * 2, half * 2] });
  b.add(s, { type: 'ground', id: 'ground', name: 'Grass', radius: 40, locked: true, material: { color: '#ffffff', roughness: 1, textureAssetId: 'lib_tex_grass', textureRepeat: [24, 24] } } as ObjectInput);
  // Fixed positions rather than random ones, so every build is reproducible.
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, r = half * 1.25 + ((i * 7) % 5) * 0.9, k = round(0.85 + ((i * 3) % 7) * 0.08);
    b.add(s, { type: 'model', id: `tree_${i + 1}`, name: `Tree ${i + 1}`, assetId: i % 3 ? 'lib_tree' : 'lib_pine', position: [round(Math.sin(a) * r), 0, round(Math.cos(a) * r)], rotation: [0, (i * 67) % 360, 0], scale: [k, k, k] } as ObjectInput);
  }
  for (const [i, [x, z]] of [[-3.4, 1.5], [3.8, -0.6], [-1.2, -4.4]].entries()) b.add(s, { type: 'model', id: `rock_${i + 1}`, name: `Rock ${i + 1}`, assetId: 'lib_rock', position: [x, 0, z], rotation: [0, i * 80, 0], collision: 'solid' } as ObjectInput);
  arc(pois.length, half * 1.5, half * 1.3).forEach((p, i) => b.exhibit(s, pois[i], p.position, p.rotationY, { pedestal: !['lib_mushroom', 'lib_flower', 'lib_tree', 'lib_column'].includes(pois[i].asset), objective: true, panelColor: '#2c4a2e', scale: ['lib_mushroom', 'lib_flower'].includes(pois[i].asset) ? 1.6 : 1 }));
  return b.build({ title: o.title ?? 'My Forest Walk', description: o.description ?? '', completionMessage: 'You have found everything in the clearing. Enjoy the quiet!', settings: { experienceType: 'nature', ...o.settings } }, library);
}

export function buildPuzzle(library: Asset[], o: BuildOptions = {}): Experience {
  const b = new Builder();
  const n = 8 * SIZES[o.size ?? 'medium'];
  const s = b.scene('Crystal room', { ...LIGHTING[o.lighting ?? 'gallery'].env, ambientIntensity: 0.5, ambienceAssetId: 'lib_amb_space', ambienceVolume: 0.25 }, { position: [0, 0, round(n / 2 - 1)] }, { center: [0, 0, 0], size: [round(n - 0.8), round(n - 0.8)] });
  b.add(s, { type: 'room', id: 'room', name: 'Room', size: [n, 3.2, n], wallColor: '#4a4e69', floorColor: '#8d8fa8', ceilingColor: '#3b3e55', floorTextureAssetId: 'lib_tex_stone', locked: true } as ObjectInput);
  b.add(s, { type: 'panel', id: 'instructions', name: 'Instructions', title: 'Find three crystals', body: 'Three crystals are hidden in this room. Point at each one and select it to open the chest.', position: [0, 1.6, round(-n / 2 + 0.6)], faceUser: false } as ObjectInput);
  b.add(s, { type: 'model', id: 'table', name: 'Table', assetId: 'lib_table', position: [round(-n / 2 + 1.1), 0, 0.5], rotation: [0, 90, 0], collision: 'solid' } as ObjectInput);
  b.add(s, { type: 'model', id: 'column', name: 'Column', assetId: 'lib_column', position: [round(n / 2 - 1.2), 0, -1.6], collision: 'solid' } as ObjectInput);
  b.add(s, { type: 'model', id: 'plant', name: 'Plant', assetId: 'lib_plant', position: [round(n / 2 - 0.7), 0, 1.6], collision: 'solid' } as ObjectInput);
  const spots: [string, string, Vec3][] = [['Red', '#ff6b6b', [round(-n / 2 + 1.1), 0.76, 0.5]], ['Green', '#6bffb0', [round(n / 2 - 1.2), 0, -2.3]], ['Blue', '#6ba8ff', [round(n / 2 - 1.25), 0, 1.9]]];
  for (const [name, tint, position] of spots) {
    const id = b.add(s, { type: 'model', id: `crystal_${name.toLowerCase()}`, name: `${name} crystal`, assetId: 'lib_crystal', tint, position, scale: [0.6, 0.6, 0.6], grabbable: true } as ObjectInput);
    b.rule(`Find the ${name.toLowerCase()} crystal`, 'object_selected', id, [{ action: 'play_sound', assetId: 'lib_sfx_chime' }, { action: 'play_animation', targetId: id, animation: 'bounce', seconds: 1.5 }, { action: 'complete_objective', objectiveId: b.objective(`Find the ${name.toLowerCase()} crystal`) }]);
  }
  const chest = b.add(s, { type: 'model', id: 'chest', name: 'Chest', assetId: 'lib_chest', position: [0, 0, round(-n / 2 + 1.5)], collision: 'solid' } as ObjectInput);
  const prize = b.add(s, { type: 'model', id: 'prize', name: 'Golden key', assetId: 'lib_key', position: [0, 0.9, round(-n / 2 + 1.5)], visible: false } as ObjectInput);
  b.rule('Reveal the key', 'experience_completed', null, [{ action: 'set_visible', targetId: prize, visible: true }, { action: 'play_animation', targetId: prize, animation: 'spin', seconds: 30 }, { action: 'play_animation', targetId: chest, animation: 'shake', seconds: 1 }]);
  return b.build({ title: o.title ?? 'My Puzzle Room', description: o.description ?? '', completionMessage: 'You solved the room and found the golden key!', settings: { experienceType: 'puzzle', ...o.settings } }, library);
}

export function buildBlank(library: Asset[]): Experience {
  const b = new Builder();
  const s = b.scene('Scene 1', LIGHTING.daylight.env, { position: [0, 0, 2] }, { center: [0, 0, 0], size: [7, 7] });
  b.add(s, { type: 'room', id: 'room', name: 'Room', size: [8, 3.2, 8], locked: true } as ObjectInput);
  return b.build({ title: 'Untitled experience', description: '', settings: {} }, library);
}

export const TEMPLATES = [
  { id: 'museum', name: 'Museum gallery', description: 'A quiet hall with three exhibits, information panels and spotlights.', build: (l: Asset[]) => buildIndoor('museum', l, { title: 'Museum of Small Wonders' }) },
  { id: 'showroom', name: 'Product showroom', description: 'A bright space that presents three products on stands.', build: (l: Asset[]) => buildIndoor('showroom', l, { title: 'Sound and Light Showroom' }) },
  { id: 'nature', name: 'Forest clearing', description: 'An outdoor scene with trees, birdsong and things to discover.', build: (l: Asset[]) => buildNature(l, { title: 'Forest Clearing' }) },
  { id: 'education', name: 'Space classroom', description: 'A classroom that leads to a second scene in space.', build: (l: Asset[]) => buildIndoor('education', l, { title: 'Space Classroom' }) },
  { id: 'puzzle', name: 'Crystal puzzle room', description: 'Find three hidden crystals to open a chest.', build: (l: Asset[]) => buildPuzzle(l, { title: 'Crystal Puzzle Room' }) },
  { id: 'blank', name: 'Empty room', description: 'Start with a plain room and add your own objects.', build: buildBlank },
] as const;
