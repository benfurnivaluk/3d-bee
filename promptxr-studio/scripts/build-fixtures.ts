/** Regenerates the fixtures that keep the browser and native runtimes in step. */
import { readFileSync, writeFileSync } from 'node:fs';
import { type Asset, type EventName, type Experience, InteractionEngine, TEMPLATES, animationPose, applyOps, canStand, panelLayout, solidBoxes, supportHeight, worldMatrix } from '../packages/schema/src/index.ts';

const root = new URL('..', import.meta.url);
const library = JSON.parse(readFileSync(new URL('library/catalog.json', root), 'utf8')) as Asset[];
const t = (id: string) => TEMPLATES.find((x) => x.id === id)!.build(library);
const fix = (d: Experience, id: string) => ({ ...d, id });

const tricky = applyOps(t('museum'), [
  { op: 'update_object', objectId: 'bench', changes: { grabbable: true, position: [1, 0.2, 0.4], rotation: [20, 40, 10], scale: [1.5, 1, 0.7] } },
  { op: 'update_object', objectId: 'plant_left', changes: { parentId: 'bench', position: [0.3, 0.5, -0.2], rotation: [-30, 15, 60] } },
  { op: 'add_interaction', interaction: { id: 'r_grab', name: 'grab', once: true, when: { event: 'object_grabbed', sourceId: 'bench' }, then: [{ action: 'play_sound', assetId: 'lib_sfx_chime', volume: 0.5 }, { action: 'set_visible', targetId: 'plant_left', visible: false }] } },
  { op: 'add_interaction', interaction: { id: 'r_release', name: 'release', when: { event: 'object_released', sourceId: 'bench' }, then: [{ action: 'teleport_player', position: [1, 0, 1], rotationY: 90 }] } },
  { op: 'add_interaction', interaction: { id: 'r_inspect', name: 'inspect', when: { event: 'object_selected', sourceId: 'painting_left' }, then: [{ action: 'inspect_object', targetId: 'painting_left' }] } },
  { op: 'add_interaction', interaction: { id: 'r_off', name: 'off', enabled: false, when: { event: 'object_selected', sourceId: 'painting_right' }, then: [{ action: 'play_sound', assetId: 'lib_sfx_chime' }] } },
  { op: 'add_interaction', interaction: { id: 'r_obj', name: 'after objective', when: { event: 'objective_completed', sourceId: 'objective_discover_the_globe' }, then: [{ action: 'show_panel', targetId: 'painted_vase_panel' }] } },
], library);

const plans: [string, Experience, [EventName, string][]][] = [
  ['museum: select every exhibit', fix(t('museum'), 'fx_museum'), [['object_selected', 'globe_model'], ['object_selected', 'globe_model'], ['object_selected', 'painted_vase_pedestal'], ['object_selected', 'exhibit_ammonite_fossil'], ['object_selected', 'ammonite_fossil_panel'], ['object_selected', 'bench'], ['object_selected', 'missing']]],
  ['classroom: travel between scenes', fix(t('education'), 'fx_class'), [['object_selected', 'space_button'], ['object_selected', 'space_button'], ['object_selected', 'big_saturn'], ['object_selected', 'back_button']]],
  ['puzzle: complete all objectives', fix(t('puzzle'), 'fx_puzzle'), [['object_selected', 'crystal_red'], ['object_selected', 'crystal_red'], ['object_grabbed', 'crystal_green'], ['object_selected', 'crystal_green'], ['object_selected', 'crystal_blue']]],
  ['rules: grab once, release, inspect, disabled, chained', fix(tricky, 'fx_tricky'), [['object_grabbed', 'bench'], ['object_released', 'bench'], ['object_grabbed', 'bench'], ['object_selected', 'painting_left'], ['object_selected', 'globe_model'], ['object_selected', 'painting_right'], ['object_selected', 'globe_model']]],
];
const cases = plans.map(([name, doc, events]) => {
  const engine = new InteractionEngine(doc);
  const effects = [engine.start(), ...events.map(([e, id]) => engine.dispatch(e, id))];
  const matrices = Object.fromEntries(doc.scenes[0].objects.map((o) => [o.id, worldMatrix(doc.scenes[0], o).map((n) => Math.round(n * 1e5) / 1e5)]));
  const solids = solidBoxes(doc, doc.scenes[0]);
  const stand: [number, number, boolean, number][] = [];
  for (let x = -6.0137; x <= 6; x += 0.45) for (let z = -6.0171; z <= 6; z += 0.45) stand.push([x, z, canStand(doc.scenes[0], solids, x, z), Math.round(supportHeight(solids, x, 1.5, z) * 1e4) / 1e4]);
  const panels = doc.scenes[0].objects.flatMap((o) => (o.type === 'panel' ? [1, 1.5].map((scale) => { const l = panelLayout(o, scale); return { id: o.id, scale, lines: l.lines, titleLines: l.titleLines, height: Math.round(l.height * 1e5) / 1e5 }; }) : []));
  return { name, doc, events, effects, matrices, stand, panels };
});
const animations = ['spin', 'bounce', 'pulse', 'float', 'shake'].flatMap((name) => [1, 2, 7].flatMap((seconds) => [0, 0.13, 0.5, 0.77, 1].map((time) => ({ name, seconds, time, pose: animationPose(name, time, seconds) }))));
writeFileSync(new URL('runtime/tests/engine_fixtures.json', root), JSON.stringify({ cases, animations }) + '\n');
console.log(`${cases.length} fixtures`);
