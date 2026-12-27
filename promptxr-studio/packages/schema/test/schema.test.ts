import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Asset, type Experience, type OpInput, InteractionEngine, LIGHTING, TEMPLATES, applyOps, duplicateOps, experienceSchema, findObject, generateBasic, isWalkable, makeObject, refineBasic, validateExperience, worldPosition,
} from '../src/index.ts';

const library = JSON.parse(readFileSync(new URL('../../../library/catalog.json', import.meta.url), 'utf8')) as Asset[];
const refine = (doc: Experience, text: string, selected: string | null = null) => {
  const r = refineBasic(text, doc, doc.startSceneId, selected);
  return { ...r, doc: applyOps(doc, r.ops, library) };
};
const museum = () => TEMPLATES[0].build(library);

describe('templates', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s is valid and within budget', (_id, t) => {
    const doc = t.build(library);
    expect(validateExperience(doc)).toEqual([]);
    expect(experienceSchema.parse(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });
});

describe('built-in generator', () => {
  it('builds three named exhibits from a prompt', () => {
    const doc = generateBasic('Create a small museum called "Deep Time" with three exhibits: a globe, a T-rex skull and an ammonite fossil. Sunset lighting.', library);
    expect(doc.title).toBe('Deep Time');
    expect(doc.scenes[0].objects.filter((o) => o.type === 'group').map((o) => o.name)).toEqual(['Globe exhibit', 'T-rex skull exhibit', 'Ammonite fossil exhibit']);
    expect(doc.scenes[0].environment.skyBottom).toBe(LIGHTING.sunset.env.skyBottom);
    expect(validateExperience(doc).map((i) => i.code)).toEqual(['placeholder']);
  });
  it.each([
    ['A calm forest walk with mushrooms and flowers', 'nature'], ['An escape room with a riddle', 'puzzle'], ['Showroom for our new speakers', 'showroom'], ['A lesson for children about planets', 'education'], ['hello', 'museum'], ['Museum with 8 exhibits', 'museum'],
  ])('%s -> %s', (prompt, type) => {
    const doc = generateBasic(prompt, library);
    expect(doc.settings.experienceType).toBe(type);
    expect(validateExperience(doc).filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('follow-up requests', () => {
  it('keeps manual edits when the lighting changes', () => {
    const edited = applyOps(museum(), [{ op: 'update_object', objectId: 'exhibit_globe', changes: { position: [1, 0, -1] } }, { op: 'update_object', objectId: 'globe_panel', changes: { body: 'My own words' } }], library);
    const { doc } = refine(edited, 'Change the lighting to sunset.');
    expect(doc.scenes[0].environment.sunColor).toBe(LIGHTING.sunset.env.sunColor);
    expect({ ...doc.scenes[0], environment: null }).toEqual({ ...edited.scenes[0], environment: null });
    expect(doc.interactions).toEqual(edited.interactions);
  });
  it('makes the room larger and keeps wall art on the wall', () => {
    const before = museum();
    const { doc } = refine(before, 'Make the room larger.');
    const room = (d: Experience) => { const o = findObject(d, 'room')!.object; if (o.type !== 'room') throw new Error(); return o.size; };
    const art = (d: Experience) => findObject(d, 'painting_left')!.object.position[0];
    expect(room(doc)[0]).toBeGreaterThan(room(before)[0]);
    expect(art(doc) + room(doc)[0] / 2).toBeCloseTo(art(before) + room(before)[0] / 2);
    expect(doc.scenes[0].walkAreas[0].size[0]).toBeGreaterThan(before.scenes[0].walkAreas[0].size[0]);
    expect(validateExperience(doc)).toEqual([]);
    expect(validateExperience(refine(before, 'Make the room much smaller').doc).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('moves, adds a panel and switches to seated', () => {
    const moved = refine(museum(), 'Move the vase beside the entrance.').doc;
    const [x, , z] = findObject(moved, 'exhibit_painted_vase')!.object.position;
    const start = moved.scenes[0].player.position;
    expect(Math.hypot(x - start[0], z - start[2])).toBeLessThan(1.5);
    const r = refine(moved, 'Add an information panel to this object.', 'bench');
    expect(r.doc.scenes[0].objects.length).toBe(moved.scenes[0].objects.length + 1);
    expect(r.doc.interactions.at(-1)!.when.sourceId).toBe('bench');
    expect(refine(r.doc, 'Make this experience suitable for seated use.').doc.settings.comfort).toMatchObject({ posture: 'seated', smoothMovement: false });
  });
  it('says so when it does not understand', () => {
    const r = refineBasic('Compose a symphony', museum(), museum().startSceneId, null);
    expect(r.ops).toEqual([]);
    expect(r.summary).toMatch(/did not understand/);
  });
});

describe('edit operations', () => {
  it('are atomic and reject bad input', () => {
    const doc = museum();
    const snapshot = structuredClone(doc);
    const bad: OpInput[][] = [
      [{ op: 'set_info', title: 'x' }, { op: 'remove_object', objectId: 'nope' }],
      [{ op: 'update_object', objectId: 'bench', changes: { wings: 2 } }],
      [{ op: 'update_object', objectId: 'bench', changes: { id: 'other' } }],
      [{ op: 'update_object', objectId: 'exhibit_globe', changes: { parentId: 'globe_model' } }],
      [{ op: 'add_object', sceneId: doc.startSceneId, object: makeObject({ type: 'model', id: 'm', name: 'M', assetId: 'missing' }) }],
    ];
    for (const ops of bad) expect(() => applyOps(doc, ops, library)).toThrow();
    expect(doc).toEqual(snapshot);
  });
  it('removes children and dangling rules with an object', () => {
    const doc = applyOps(museum(), [{ op: 'remove_object', objectId: 'exhibit_globe' }], library);
    expect(doc.scenes[0].objects.some((o) => o.id.startsWith('globe'))).toBe(false);
    expect(validateExperience(doc).filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('validation', () => {
  it('reports broken references, cycles and bad start positions', () => {
    const doc = museum();
    doc.interactions[0].when.sourceId = 'gone';
    doc.scenes[0].player.position = [99, 0, 99];
    findObject(doc, 'bench')!.object.parentId = 'plant_left';
    findObject(doc, 'plant_left')!.object.parentId = 'bench';
    const codes = validateExperience(doc).filter((i) => i.severity === 'error').map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['rule_source', 'start_outside', 'parent_cycle']));
  });
  it('flags budgets', () => {
    const doc = museum();
    const s = doc.scenes[0];
    for (let i = 0; i < 80; i++) s.objects.push(makeObject({ type: 'model', id: `a${i}`, name: 'A', assetId: 'lib_ammonite' }));
    expect(validateExperience(doc).map((i) => i.code)).toEqual(expect.arrayContaining(['budget_triangles', 'budget_drawCalls']));
  });
});

describe('interaction engine', () => {
  // The same fixtures run against the native engine in runtime/tests/selftest.gd.
  const { cases } = JSON.parse(readFileSync(new URL('../../../runtime/tests/engine_fixtures.json', import.meta.url), 'utf8'));
  it.each(cases as { name: string; doc: unknown; events: [never, string][]; effects: unknown }[])('$name', (c) => {
    const engine = new InteractionEngine(experienceSchema.parse(c.doc));
    expect([engine.start(), ...c.events.map(([e, id]) => engine.dispatch(e, id))]).toEqual(c.effects);
  });
  it('resolves nested transforms', () => {
    const doc = museum();
    const s = doc.scenes[0];
    const p = worldPosition(s, s.objects.find((o) => o.id === 'globe_panel')!);
    expect(p[1]).toBeCloseTo(1.5);
    expect(isWalkable(s, 0, 0)).toBe(true);
    expect(isWalkable(s, 50, 0)).toBe(false);
  });
});

describe('duplicateOps', () => {
  it('copies an exhibit with its own IDs, panel and interactions, but not its objective', () => {
    const doc = TEMPLATES[0].build(library), group = doc.scenes[0].objects.find((o) => o.type === 'group')!;
    const { ops, id } = duplicateOps(doc, group.id)!;
    const next = applyOps(doc, ops, library);
    const copies = next.scenes[0].objects.filter((o) => o.parentId === id);
    expect(copies.length).toBe(doc.scenes[0].objects.filter((o) => o.parentId === group.id).length);
    const rule = next.interactions.find((r) => r.when.sourceId === id)!;
    expect(rule.then.some((a) => a.action === 'complete_objective')).toBe(false);
    const target = rule.then.find((a) => 'targetId' in a) as { targetId: string };
    expect(copies.map((o) => o.id)).toContain(target.targetId);
    expect(validateExperience(next).filter((i) => i.severity === 'error')).toEqual([]);
  });
});
