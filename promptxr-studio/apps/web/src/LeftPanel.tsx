import { useState } from 'react';
import { type Asset, type ObjectInput, type SceneObject, LIGHTING, duplicateOps, newId, refineBasic } from '@promptxr/schema';
import type { Status } from './api.ts';
import { AssetPicker } from './Assets.tsx';
import { updateObject, useEditor, useScene } from './store.ts';
import { Button, IconButton } from './ui.tsx';
import { dropPoint, focusSelection } from './Viewport.tsx';

export const TYPE_NAMES: Record<string, string> = { group: 'Group', room: 'Room', ground: 'Ground', primitive: 'Shape', model: '3D model', image: 'Picture', text: 'Text label', panel: 'Information panel', button: 'Button', light: 'Light' };

type NewObject = ObjectInput extends infer T ? (T extends ObjectInput ? Omit<T, 'id'> : never) : never;
export function add(object: NewObject): void {
  const s = useEditor.getState(), id = newId(object.type);
  if (s.edit(`Add ${object.name}`, [{ op: 'add_object', sceneId: s.sceneId, object: { ...object, id } as ObjectInput }])) useEditor.getState().select(id);
}
export function duplicateSelected(): void {
  const s = useEditor.getState(), d = s.doc && s.selectedId ? duplicateOps(s.doc, s.selectedId) : null;
  if (d && s.edit('Duplicate', d.ops)) useEditor.getState().select(d.id);
}
export function removeSelected(): void {
  const s = useEditor.getState(), scene = s.doc?.scenes.find((x) => x.id === s.sceneId);
  if (!scene || !s.selectedId || s.selectedId === 'player') return;
  if (s.selectedId.startsWith('area:')) { s.edit('Delete walkable area', [{ op: 'set_walk_areas', sceneId: scene.id, walkAreas: scene.walkAreas.filter((a) => `area:${a.id}` !== s.selectedId) }]); return; }
  const o = scene.objects.find((x) => x.id === s.selectedId);
  if (o?.locked) return s.notify(`"${o.name}" is locked. Unlock it first.`);
  if (o && s.edit(`Delete ${o.name}`, [{ op: 'remove_object', objectId: o.id }])) useEditor.getState().notify(`Deleted "${o.name}".`, 'info', true);
}

function Row({ o, depth }: { o: SceneObject; depth: number }) {
  const scene = useScene(), { selectedId, select } = useEditor();
  const children = scene.objects.filter((c) => c.parentId === o.id);
  const [open, setOpen] = useState(false);
  const inside = children.some((c) => c.id === selectedId);
  return (
    <li>
      <div className={`row${selectedId === o.id ? ' selected' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
        {children.length ? <button className="twist" aria-expanded={open || inside} aria-label={`${open ? 'Close' : 'Open'} ${o.name}`} onClick={() => setOpen(!open)}>{open || inside ? '▾' : '▸'}</button> : <span className="twist" />}
        <button className="name" aria-current={selectedId === o.id || undefined} onClick={() => select(o.id)} onDoubleClick={focusSelection}>{o.name}<small>{TYPE_NAMES[o.type]}</small></button>
        {o.locked && <IconButton icon="lock" label={`Unlock ${o.name}`} onClick={() => updateObject(o, { locked: false })} />}
        <IconButton icon={o.visible ? 'eye' : 'eyeoff'} label={`${o.visible ? 'Hide' : 'Show'} ${o.name} at the start`} onClick={() => updateObject(o, { visible: !o.visible })} />
      </div>
      {(open || inside) && children.length > 0 && <ul>{children.map((c) => <Row key={c.id} o={c} depth={depth + 1} />)}</ul>}
    </li>
  );
}

const SHAPES = [['box', 'Box'], ['sphere', 'Ball'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['plane', 'Flat square'], ['torus', 'Ring']] as const;

function AddMenu({ limits, done }: { limits: Status['uploadLimits'] | null; done: () => void }) {
  const [picker, setPicker] = useState<'model' | 'image' | null>(null), scene = useScene();
  const at = (y: number): [number, number, number] => { const [x, , z] = dropPoint(); return [x, y, z]; };
  const put = (o: NewObject) => { add(o); done(); };
  const s = useEditor.getState();
  return (
    <div className="addmenu">
      <h3>Objects</h3>
      <button onClick={() => setPicker('model')}>3D model</button>
      <button onClick={() => setPicker('image')}>Picture</button>
      <button onClick={() => put({ type: 'text', name: 'Label', text: 'New label', position: at(1.5) })}>Text label</button>
      <button onClick={() => put({ type: 'panel', name: 'Information', title: 'Information', body: 'Write your text here.', position: at(1.5) })}>Information panel</button>
      <button onClick={() => put({ type: 'button', name: 'Button', label: 'Press', position: at(1.2) })}>Button</button>
      <button onClick={() => put({ type: 'light', name: 'Lamp', position: at(2.4) })}>Light</button>
      <button onClick={() => put({ type: 'group', name: 'Group', position: at(0) })}>Empty group</button>
      <h3>Shapes</h3>
      {SHAPES.map(([shape, name]) => <button key={shape} onClick={() => put({ type: 'primitive', shape, name, scale: [0.4, 0.4, 0.4], position: at(shape === 'plane' ? 1.2 : 0.2) })}>{name}</button>)}
      <h3>Space</h3>
      {!scene.objects.some((o) => o.type === 'room') && <button onClick={() => put({ type: 'room', name: 'Room', locked: true })}>Room</button>}
      {!scene.objects.some((o) => o.type === 'ground') && <button onClick={() => put({ type: 'ground', name: 'Ground', locked: true, position: [0, -0.02, 0] })}>Outdoor ground</button>}
      <button onClick={() => { const [x, , z] = dropPoint(), id = newId('area'); if (s.edit('Add walkable area', [{ op: 'set_walk_areas', sceneId: scene.id, walkAreas: [...scene.walkAreas, { id, center: [x, 0, z], size: [2, 2] }] }])) useEditor.getState().select(`area:${id}`); done(); }}>Walkable area</button>
      {picker && <AssetPicker kind={picker} title={picker === 'model' ? 'Add a 3D model' : 'Add a picture'} category={picker === 'model' ? 'Exhibits' : 'Pictures'} limits={limits} onClose={() => setPicker(null)} onPick={(a) => { insert(a, at); done(); }} />}
    </div>
  );
}
function insert(a: Asset, at: (y: number) => [number, number, number]): void {
  if (a.kind === 'image') {
    const ratio = (a.stats.width ?? 4) / (a.stats.height ?? 3), width = Math.min(1.6, 1.1 * ratio);
    return add({ type: 'image', name: a.name, assetId: a.id, width: Math.round(width * 100) / 100, height: Math.round((width / ratio) * 100) / 100, position: at(1.5) });
  }
  // Very large or very small uploads are brought to a size that can be seen.
  const size = Math.max(...(a.stats.boundsSize ?? [1])), k = a.source === 'upload' && (size > 4 || size < 0.1) ? Math.round((1.2 / Math.max(size, 1e-4)) * 1000) / 1000 : 1, low = ((a.stats.boundsCenter?.[1] ?? 0) - (a.stats.boundsSize?.[1] ?? 0) / 2) * k;
  add({ type: 'model', name: a.name, assetId: a.id, scale: [k, k, k], position: at(Math.round(-low * 1000) / 1000) });
}

export function LeftPanel({ limits }: { limits: Status['uploadLimits'] | null }) {
  const { doc, sceneId, openScene, edit, mutate, selectedId, select } = useEditor(), scene = useScene();
  const [adding, setAdding] = useState(false), [renaming, setRenaming] = useState(false);
  const addScene = () => {
    const id = newId('scene');
    if (edit('Add scene', [{ op: 'add_scene', scene: { id, name: `Scene ${doc!.scenes.length + 1}`, environment: LIGHTING.daylight.env, walkAreas: [{ id: newId('area'), size: [7, 7] }], objects: [{ type: 'room', id: newId('room'), name: 'Room', locked: true }] } }])) openScene(id);
  };
  return (
    <nav className="left" aria-label="Project and scenes">
      <section>
        <header><h2>Scenes</h2><IconButton icon="plus" label="Add scene" onClick={addScene} disabled={doc!.scenes.length >= 12} /></header>
        <ul className="scenes">
          {doc!.scenes.map((s) => (
            <li key={s.id} className={s.id === sceneId ? 'selected' : ''}>
              {renaming && s.id === sceneId
                ? <input autoFocus aria-label="Scene name" defaultValue={s.name} maxLength={80} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== s.name) edit('Rename scene', [{ op: 'rename_scene', sceneId: s.id, name }]); setRenaming(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false); }} />
                : <button aria-current={s.id === sceneId || undefined} onClick={() => openScene(s.id)} onDoubleClick={() => setRenaming(true)}>{s.name}{doc!.startSceneId === s.id && <small>Start</small>}</button>}
            </li>
          ))}
        </ul>
        <div className="sceneactions">
          <Button kind="quiet" onClick={() => setRenaming(true)}>Rename</Button>
          {doc!.startSceneId !== sceneId && <Button kind="quiet" onClick={() => mutate('Change start scene', (d) => { d.startSceneId = sceneId; })}>Start here</Button>}
          {doc!.scenes.length > 1 && <Button kind="quiet" onClick={() => { edit(`Delete ${scene.name}`, [{ op: 'remove_scene', sceneId }]); useEditor.getState().notify(`Deleted "${scene.name}".`, 'info', true); }}>Delete</Button>}
        </div>
      </section>
      <section className="objects">
        <header><h2>{adding ? 'Add' : 'Objects'}</h2><Button kind={adding ? 'plain' : 'primary'} icon={adding ? 'close' : 'plus'} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add'}</Button></header>
        {adding ? <AddMenu limits={limits} done={() => setAdding(false)} /> : (
          <ul className="tree">
            <li><div className={`row${selectedId === 'player' ? ' selected' : ''}`} style={{ paddingLeft: 6 }}><span className="twist" /><button className="name" onClick={() => select('player')}>Starting point<small>Visitor</small></button></div></li>
            {scene.walkAreas.map((a) => <li key={a.id}><div className={`row${selectedId === `area:${a.id}` ? ' selected' : ''}`} style={{ paddingLeft: 6 }}><span className="twist" /><button className="name" onClick={() => select(`area:${a.id}`)}>{a.name}<small>Floor</small></button></div></li>)}
            {scene.objects.filter((o) => !o.parentId).map((o) => <Row key={o.id} o={o} depth={0} />)}
          </ul>
        )}
      </section>
    </nav>
  );
}

export function addPanelTo(o: SceneObject): void {
  const s = useEditor.getState(), r = refineBasic('Add an information panel to this object', s.doc!, s.sceneId, o.id);
  if (s.edit('Add information panel', r.ops)) { const first = r.ops.find((x) => x.op === 'add_object'); if (first?.op === 'add_object') useEditor.getState().select(first.object.id); }
}
