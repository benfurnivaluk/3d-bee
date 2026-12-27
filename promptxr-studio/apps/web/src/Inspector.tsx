import { useState } from 'react';
import {
  type Issue, LANGUAGES, LIGHTING, type Material, type SceneObject, type SceneStats, DEVICE_PROFILES, budgetFor, descendants, newId, sceneStats, usedAssetIds, validateExperience, worldMatrix, worldPosition,
} from '@promptxr/schema';
import type { Status } from './api.ts';
import { AssetPicker } from './Assets.tsx';
import { RulesFor, eventsFor } from './Interactions.tsx';
import { TYPE_NAMES, addPanelTo, duplicateSelected, removeSelected } from './LeftPanel.tsx';
import { updateObject, useEditor, useScene, useSelected } from './store.ts';
import { Alert, Button, Check, Color, Field, IconButton, NumberInput, Select, Slider, TextField, Vector, bytes } from './ui.tsx';

type Limits = Status['uploadLimits'] | null;
const Section = ({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) => <details className="section" open={open}><summary>{title}</summary><div>{children}</div></details>;

function AssetRow({ label, id, kind, category, limits, onChange, optional }: { label: string; id: string | null; kind: 'model' | 'image' | 'audio'; category?: string; limits: Limits; onChange: (id: string | null) => void; optional?: boolean }) {
  const { doc } = useEditor(), [open, setOpen] = useState(false), a = doc!.assets.find((x) => x.id === id);
  return (
    <div className="assetrow">
      <span>{label}<small>{a ? <>{a.name}{a.placeholder && <em className="tag">Placeholder</em>}</> : 'None'}</small></span>
      <Button onClick={() => setOpen(true)}>{a ? 'Replace' : 'Choose'}</Button>
      {optional && a && <IconButton icon="close" label={`Remove ${label.toLowerCase()}`} onClick={() => onChange(null)} />}
      {open && <AssetPicker kind={kind} category={category} title={`Choose: ${label.toLowerCase()}`} limits={limits} onClose={() => setOpen(false)} onPick={(x) => onChange(x.id)} />}
    </div>
  );
}

function MaterialEditor({ value, onChange, limits }: { value: Material; onChange: (c: Partial<Material>) => void; limits: Limits }) {
  return (
    <>
      <Color label="Colour" value={value.color} onChange={(color) => onChange({ color })} />
      <AssetRow label="Texture" kind="image" category="Textures" id={value.textureAssetId} optional limits={limits} onChange={(textureAssetId) => onChange({ textureAssetId })} />
      <details className="more"><summary>More surface options</summary>
        <Slider label="Shiny to matt" min={0} max={1} value={value.roughness} onChange={(roughness) => onChange({ roughness })} />
        <Slider label="Metal" min={0} max={1} value={value.metalness} onChange={(metalness) => onChange({ metalness })} />
        <Slider label="Opacity" min={0.05} max={1} value={value.opacity} onChange={(opacity) => onChange({ opacity })} />
        <Slider label="Glow" min={0} max={4} value={value.emissiveIntensity} onChange={(emissiveIntensity) => onChange({ emissiveIntensity, ...(emissiveIntensity && value.emissive === '#000000' ? { emissive: value.color } : {}) })} />
        {value.emissiveIntensity > 0 && <Color label="Glow colour" value={value.emissive} onChange={(emissive) => onChange({ emissive })} />}
        {value.textureAssetId && <div className="pair">{[0, 1].map((i) => <Field key={i} label={i ? 'Repeat down' : 'Repeat across'}><NumberInput label="Repeat" min={0.01} max={100} step={1} value={value.textureRepeat[i]} onChange={(n) => onChange({ textureRepeat: i ? [value.textureRepeat[0], n] : [n, value.textureRepeat[1]] })} /></Field>)}</div>}
      </details>
    </>
  );
}

/** Keep an object where it is in the room when it moves in or out of a group. */
function reparent(o: SceneObject, parentId: string | null, scene: ReturnType<typeof useScene>): void {
  const at = worldPosition(scene, o), parent = scene.objects.find((x) => x.id === parentId);
  let position = at;
  if (parent) {
    const m = worldMatrix(scene, parent), d = at.map((v, i) => v - m[12 + i]);
    // Solve the parent's 3 x 3 matrix for the local position.
    const c = [0, 1, 2].map((k) => [m[k * 4], m[k * 4 + 1], m[k * 4 + 2]]), cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], det = dot(c[0], cross(c[1], c[2])) || 1;
    position = [dot(d, cross(c[1], c[2])) / det, dot(c[0], cross(d, c[2])) / det, dot(c[0], cross(c[1], d)) / det];
  }
  updateObject(o, { parentId, position: position.map((v) => Math.round(v * 1000) / 1000) }, `Move ${o.name} into ${parent?.name ?? 'the scene'}`);
}

function ObjectSettings({ o, limits }: { o: SceneObject; limits: Limits }) {
  const scene = useScene(), { edit, select } = useEditor();
  const set = (c: Record<string, unknown>) => updateObject(o, c);
  const inside = new Set([o.id, ...descendants(scene, o.id).map((x) => x.id)]), groups = scene.objects.filter((x) => x.type === 'group' && !inside.has(x.id)), children = scene.objects.filter((x) => x.parentId === o.id);
  const space = o.type === 'room' || o.type === 'ground';
  return (
    <>
      <TextField label="Name" max={120} value={o.name} onChange={(name) => name && set({ name })} />
      <div className="actions">
        <Button icon="copy" onClick={duplicateSelected}>Duplicate</Button>
        <Button icon="trash" onClick={removeSelected} disabled={o.locked} title={o.locked ? 'Unlock it first' : undefined}>Delete</Button>
        {!space && o.type !== 'panel' && o.type !== 'light' && <Button onClick={() => addPanelTo(o)}>Add information panel</Button>}
      </div>
      {children.length > 0 && <Section title="Parts"><ul className="parts">{children.map((c) => <li key={c.id}><button onClick={() => select(c.id)}>{c.name}<small>{TYPE_NAMES[c.type]}</small></button></li>)}</ul></Section>}

      {(o.type === 'text' || o.type === 'panel' || o.type === 'button') && (
        <Section title="Text">
          {o.type === 'text' && <><TextField label="Text" max={400} rows={2} value={o.text} onChange={(text) => set({ text })} /><Slider label="Letter size" min={0.03} max={0.6} step={0.01} value={o.fontSize} onChange={(fontSize) => set({ fontSize })} format={(n) => `${Math.round(n * 100)} cm`} /><Color label="Text colour" value={o.color} onChange={(color) => set({ color })} /></>}
          {o.type === 'panel' && <><TextField label="Title" max={120} value={o.title} onChange={(title) => set({ title })} /><TextField label="Information" max={1500} rows={6} value={o.body} onChange={(body) => set({ body })} /><Slider label="Width" min={0.3} max={3} value={o.width} onChange={(width) => set({ width })} format={(n) => `${n.toFixed(2)} m`} /><div className="pair"><Color label="Background" value={o.background} onChange={(background) => set({ background })} /><Color label="Text colour" value={o.textColor} onChange={(textColor) => set({ textColor })} /></div>
            <AssetRow label="Narration" kind="audio" optional id={o.narrationAssetId} limits={limits} onChange={(narrationAssetId) => set({ narrationAssetId, ...(narrationAssetId && !o.narrationText ? { narrationText: o.body } : {}) })} />
            {o.narrationAssetId && <TextField label="Subtitles for the narration" max={1500} rows={3} value={o.narrationText} onChange={(narrationText) => set({ narrationText })} />}</>}
          {o.type === 'button' && <><TextField label="Button text" max={60} value={o.label} onChange={(label) => set({ label })} /><div className="pair"><Color label="Button colour" value={o.color} onChange={(color) => set({ color })} /><Color label="Text colour" value={o.textColor} onChange={(textColor) => set({ textColor })} /></div></>}
          {o.type !== 'button' && <Check label="Always face the visitor" checked={o.faceUser} onChange={(faceUser) => set({ faceUser })} />}
        </Section>
      )}
      {o.type === 'primitive' && <Section title="Look"><Select label="Shape" value={o.shape} options={[['box', 'Box'], ['sphere', 'Ball'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['plane', 'Flat square'], ['torus', 'Ring']]} onChange={(shape) => set({ shape })} /><MaterialEditor value={o.material} limits={limits} onChange={(material) => set({ material })} /></Section>}
      {o.type === 'ground' && <Section title="Look"><Slider label="Radius" min={2} max={100} step={1} value={o.radius} onChange={(radius) => set({ radius })} format={(n) => `${n} m`} /><MaterialEditor value={o.material} limits={limits} onChange={(material) => set({ material })} /></Section>}
      {o.type === 'model' && <Section title="Look"><AssetRow label="3D model" kind="model" id={o.assetId} limits={limits} onChange={(assetId) => set({ assetId })} /><Color label="Tint (white keeps the original colours)" value={o.tint} onChange={(tint) => set({ tint })} /></Section>}
      {o.type === 'image' && <Section title="Look"><AssetRow label="Picture" kind="image" category="Pictures" id={o.assetId} limits={limits} onChange={(assetId) => set({ assetId })} /><div className="pair"><Field label="Width (m)"><NumberInput label="Width" min={0.05} max={20} value={o.width} onChange={(width) => set({ width })} /></Field><Field label="Height (m)"><NumberInput label="Height" min={0.05} max={20} value={o.height} onChange={(height) => set({ height })} /></Field></div><Check label="Frame" checked={o.frameColor !== null} onChange={(on) => set({ frameColor: on ? '#3a2f28' : null })} />{o.frameColor && <Color label="Frame colour" value={o.frameColor} onChange={(frameColor) => set({ frameColor })} />}</Section>}
      {o.type === 'light' && <Section title="Light"><Select label="Kind" value={o.kind} options={[['point', 'Bulb, in every direction'], ['spot', 'Spotlight']]} onChange={(kind) => set({ kind })} /><Color label="Colour" value={o.color} onChange={(color) => set({ color })} /><Slider label="Brightness" min={0} max={8} value={o.intensity} onChange={(intensity) => set({ intensity })} /><Slider label="Reach" min={0.5} max={20} step={0.5} value={o.range} onChange={(range) => set({ range })} format={(n) => `${n} m`} />{o.kind === 'spot' && <Slider label="Beam width" min={5} max={80} step={1} value={o.angle} onChange={(angle) => set({ angle })} format={(n) => `${n}°`} />}</Section>}
      {o.type === 'room' && (
        <Section title="Room">
          <Vector label="Size (metres)" axes={['Width', 'Height', 'Depth']} min={1.5} max={60} step={0.5} value={o.size} onChange={(size) => edit('Resize the room', [{ op: 'resize_room', objectId: o.id, size }], `${o.id}:size`)} />
          <p className="note">Pictures on the walls and the walkable area move with the walls.</p>
          <Color label="Walls" value={o.wallColor} onChange={(wallColor) => set({ wallColor })} /><Color label="Floor" value={o.floorColor} onChange={(floorColor) => set({ floorColor })} /><Color label="Ceiling" value={o.ceilingColor} onChange={(ceilingColor) => set({ ceilingColor })} />
          <AssetRow label="Wall texture" kind="image" category="Textures" optional id={o.wallTextureAssetId} limits={limits} onChange={(wallTextureAssetId) => set({ wallTextureAssetId })} />
          <AssetRow label="Floor texture" kind="image" category="Textures" optional id={o.floorTextureAssetId} limits={limits} onChange={(floorTextureAssetId) => set({ floorTextureAssetId })} />
          <Check label="Ceiling" checked={o.ceiling} onChange={(ceiling) => set({ ceiling })} />
        </Section>
      )}

      {!space && o.type !== 'light' && <Section title="Interactions"><RulesFor sourceId={o.id} event={eventsFor(o.type, o.grabbable)[0]} limits={limits} empty={scene.objects.some((x) => x.id === o.parentId && useEditor.getState().doc!.interactions.some((r) => r.when.sourceId === x.id)) ? 'This part uses the interactions of the group it is in.' : 'Nothing happens when a visitor uses this object yet.'} /></Section>}
      <Section title="Position and size">
        <fieldset disabled={o.locked} className="plainset">
          <Vector label="Position (metres)" min={-500} max={500} value={o.position} onChange={(position) => set({ position })} />
          <Vector label="Rotation (degrees)" step={5} value={o.rotation} onChange={(rotation) => set({ rotation })} />
          {!space && o.type !== 'light' && <Vector label="Scale" min={0.001} max={200} value={o.scale} onChange={(scale) => set({ scale })} />}
          {!space && groups.length > 0 && <Select label="Inside" value={o.parentId ?? ''} options={[['', 'The scene itself'], ...groups.map((g) => [g.id, g.name] as const)]} onChange={(id) => reparent(o, id || null, scene)} hint="Things inside a group move with it." />}
        </fieldset>
        <Check label="Lock, so it cannot be moved by accident" checked={o.locked} onChange={(locked) => set({ locked })} />
      </Section>
      <Section title="Behaviour" open={false}>
        <Check label="Visible when the scene starts" checked={o.visible} onChange={(visible) => set({ visible })} />
        {!space && o.type !== 'light' && <><Check label="Can be picked up" checked={o.grabbable} onChange={(grabbable) => set({ grabbable })} /><Check label="Solid: visitors cannot stand in it" checked={o.collision === 'solid'} onChange={(on) => set({ collision: on ? 'solid' : 'none' })} /></>}
        {(o.type === 'model' || o.type === 'primitive') && <Check label="Casts a shadow" hint="Only when sun shadows are on for the scene." checked={o.castShadow} onChange={(castShadow) => set({ castShadow })} />}
      </Section>
    </>
  );
}

function SceneSettings({ limits }: { limits: Limits }) {
  const scene = useScene(), { edit, select } = useEditor(), e = scene.environment;
  const set = (changes: Record<string, unknown>) => edit('Change the environment', [{ op: 'set_environment', sceneId: scene.id, changes }], `env:${Object.keys(changes).join()}`);
  return (
    <>
      <Section title="Lighting">
        <div className="presets">{Object.entries(LIGHTING).map(([id, l]) => <button key={id} onClick={() => edit(`${l.label} lighting`, [{ op: 'set_environment', sceneId: scene.id, changes: l.env }])}><i style={{ background: `linear-gradient(${l.env.skyTop}, ${l.env.skyBottom})` }} />{l.label}</button>)}</div>
        <Slider label="General light" min={0} max={2} value={e.ambientIntensity} onChange={(ambientIntensity) => set({ ambientIntensity })} />
        <Slider label="Sun or moon" min={0} max={3} value={e.sunIntensity} onChange={(sunIntensity) => set({ sunIntensity })} />
        <details className="more"><summary>More light options</summary>
          <div className="pair"><Color label="General light" value={e.ambientColor} onChange={(ambientColor) => set({ ambientColor })} /><Color label="Sun" value={e.sunColor} onChange={(sunColor) => set({ sunColor })} /></div>
          <Slider label="Sun height" min={-10} max={90} step={1} value={e.sunElevation} onChange={(sunElevation) => set({ sunElevation })} format={(n) => `${n}°`} />
          <Slider label="Sun direction" min={-180} max={180} step={5} value={e.sunAzimuth} onChange={(sunAzimuth) => set({ sunAzimuth })} format={(n) => `${n}°`} />
          <Check label="Sun shadows" hint="Costs performance on the headset." checked={e.sunShadows} onChange={(sunShadows) => set({ sunShadows })} />
        </details>
      </Section>
      <Section title="Background"><div className="pair"><Color label="Sky" value={e.skyTop} onChange={(skyTop) => set({ skyTop })} /><Color label="Horizon" value={e.skyBottom} onChange={(skyBottom) => set({ skyBottom })} /></div>
        <Check label="Fog" checked={e.fog} onChange={(fog) => set({ fog })} />{e.fog && <><Color label="Fog colour" value={e.fogColor} onChange={(fogColor) => set({ fogColor })} /><Slider label="Fog density" min={0} max={0.2} step={0.005} value={e.fogDensity} onChange={(fogDensity) => set({ fogDensity })} format={(n) => n.toFixed(3)} /></>}</Section>
      <Section title="Background sound"><AssetRow label="Sound loop" kind="audio" category="Ambience" optional id={e.ambienceAssetId} limits={limits} onChange={(ambienceAssetId) => set({ ambienceAssetId })} />{e.ambienceAssetId && <Slider label="Volume" min={0} max={1} value={e.ambienceVolume} onChange={(ambienceVolume) => set({ ambienceVolume })} />}</Section>
      <Section title="Where visitors can go"><p className="note">Visitors start at the starting point and can move inside the walkable areas.</p><div className="actions"><Button onClick={() => select('player')}>Starting point</Button><Button onClick={() => scene.walkAreas[0] && select(`area:${scene.walkAreas[0].id}`)} disabled={!scene.walkAreas.length}>Walkable area</Button></div></Section>
      <Section title="When this scene starts" open={false}><RulesFor sourceId={scene.id} event="scene_started" limits={limits} empty="Nothing extra happens when this scene starts." /></Section>
    </>
  );
}

function ProjectSettings({ limits }: { limits: Limits }) {
  const { doc, edit, mutate } = useEditor(), s = doc!.settings, a = s.accessibility, c = s.comfort;
  const set = (changes: Record<string, unknown>, key = '') => edit('Change project settings', [{ op: 'set_settings', changes }], key && `settings:${key}`);
  const used = usedAssetIds(doc!), assets = doc!.assets.filter((x) => used.has(x.id));
  return (
    <>
      <Section title="About">
        <TextField label="Title" max={100} value={doc!.title} onChange={(title) => title && edit('Rename the project', [{ op: 'set_info', title }], 'title')} />
        <TextField label="Description" max={2000} rows={3} value={doc!.description} onChange={(description) => edit('Change the description', [{ op: 'set_info', description }], 'description')} />
        <TextField label="Audience" max={120} value={s.audience} onChange={(audience) => set({ audience }, 'audience')} />
        <Select label="Language of the headset menus" value={s.language} options={Object.entries(LANGUAGES) as [keyof typeof LANGUAGES, string][]} onChange={(language) => set({ language })} hint="Your own text is not translated." />
      </Section>
      <Section title="Comfort">
        <Select label="Visitors are" value={c.posture} options={[['standing', 'Standing'], ['seated', 'Seated']]} onChange={(posture) => set({ comfort: { posture } })} />
        <Select label="Turning step" value={String(c.snapTurnDegrees)} options={[['15', '15°'], ['30', '30°'], ['45', '45°'], ['90', '90°']]} onChange={(v) => set({ comfort: { snapTurnDegrees: Number(v) } })} />
        <Check label="Also allow smooth walking" hint="Teleporting always works. Smooth walking makes some people feel sick." checked={c.smoothMovement} onChange={(smoothMovement) => set({ comfort: { smoothMovement } })} />
      </Section>
      <Section title="Accessibility">
        <Slider label="Text size" min={0.75} max={2} step={0.25} value={a.textScale} onChange={(textScale) => set({ accessibility: { textScale } }, 'text')} format={(n) => `${Math.round(n * 100)}%`} />
        <Slider label="Pointer reach" min={1} max={20} step={0.5} value={a.interactionReach} onChange={(interactionReach) => set({ accessibility: { interactionReach } }, 'reach')} format={(n) => `${n} m`} />
        <Slider label="Volume" min={0} max={1} value={a.masterVolume} onChange={(masterVolume) => set({ accessibility: { masterVolume } }, 'volume')} format={(n) => `${Math.round(n * 100)}%`} />
        <Check label="Subtitles for narration" checked={a.subtitles} onChange={(subtitles) => set({ accessibility: { subtitles } })} />
        <p className="note">Visitors can change these in the headset too.</p>
      </Section>
      <Section title="Goals" open={false}>
        {doc!.objectives.map((o, i) => <div key={o.id} className="goal"><input type="text" aria-label="Goal" maxLength={120} value={o.title} onChange={(e) => { const title = e.target.value; if (title) mutate('Change goal', (d) => { d.objectives[i].title = title; }, `goal:${o.id}`); }} /><IconButton icon="trash" label={`Delete goal: ${o.title}`} onClick={() => edit('Delete goal', [{ op: 'remove_objective', objectiveId: o.id }])} /></div>)}
        <Button icon="plus" onClick={() => edit('Add goal', [{ op: 'add_objective', objective: { id: newId('goal'), title: 'New goal' } }])}>Add goal</Button>
        <TextField label="Message when every goal is done" max={400} rows={2} value={doc!.completionMessage} onChange={(completionMessage) => edit('Change message', [{ op: 'set_info', completionMessage }], 'done')} />
        <RulesFor sourceId={null} event="experience_completed" limits={limits} empty="Nothing else happens when every goal is done." />
      </Section>
      <Section title="Headset" open={false}>
        <Select label="Headset" value={s.targetDevice} options={Object.entries(DEVICE_PROFILES).map(([id, d]) => [id as 'quest3', d.name] as const)} onChange={(targetDevice) => set({ targetDevice })} hint="The app lists both headsets as supported. Neither has been tested by the makers of this studio yet." />
        <Select label="Quality" value={s.quality} options={[['performance', 'Performance'], ['balanced', 'Balanced'], ['quality', 'Quality']]} onChange={(quality) => set({ quality })} hint="Sets the budgets, texture size and picture sharpness." />
      </Section>
      <Section title={`Files used (${assets.length})`} open={false}><ul className="files">{assets.map((x) => <li key={x.id}><b>{x.name}</b>{x.placeholder && <em className="tag">Placeholder</em>}<small>{x.source === 'upload' ? 'Your upload' : 'Library'}, {bytes(x.sizeBytes)}, {x.licence.name}</small></li>)}</ul></Section>
    </>
  );
}

const STATS: [keyof SceneStats, string, 'triangles' | 'drawCalls' | 'textureMemoryMB' | 'dynamicLights' | 'physicsObjects' | 'audioMB' | 'downloadMB', string][] = [['triangles', 'Triangles', 'triangles', ''], ['drawCalls', 'Draw calls', 'drawCalls', ''], ['textureMemoryMB', 'Texture memory', 'textureMemoryMB', ' MB'], ['dynamicLights', 'Lights', 'dynamicLights', ''], ['physicsObjects', 'Things to pick up', 'physicsObjects', ''], ['audioMB', 'Sound', 'audioMB', ' MB'], ['downloadMB', 'App size', 'downloadMB', ' MB']];
export function IssueList({ issues, onOpen }: { issues: Issue[]; onOpen?: () => void }) {
  const { openScene, select } = useEditor();
  return <ul className="issues">{issues.map((i, n) => <li key={n} className={i.severity}><b>{i.message}</b><span>{i.fix}</span>{i.objectId && <Button kind="quiet" onClick={() => { if (i.sceneId) openScene(i.sceneId); select(i.objectId!); onOpen?.(); }}>Show me</Button>}</li>)}</ul>;
}
function Checks() {
  const { doc } = useEditor(), scene = useScene(), stats = sceneStats(doc!, scene), budget = budgetFor(doc!), issues = validateExperience(doc!);
  return (
    <>
      <Section title={`Performance of “${scene.name}”`}>
        <table className="stats"><tbody>{STATS.map(([key, name, limit, unit]) => { const over = stats[key] > budget[limit]; return <tr key={key} className={over ? 'over' : ''}><th scope="row">{name}</th><td><meter min={0} max={budget[limit]} value={stats[key]} high={budget[limit] * 0.85} /></td><td>{stats[key].toLocaleString()} of {budget[limit].toLocaleString()}{unit}{over && ' (too high)'}</td></tr>; })}</tbody></table>
        <p className="note">These are estimates against planning budgets for the {doc!.settings.quality} preset. They are not a frame rate. Measure that on a headset.</p>
      </Section>
      <Section title="Things to check">{issues.length ? <IssueList issues={issues} /> : <Alert tone="success">No problems found. This project can be built.</Alert>}</Section>
    </>
  );
}

function Special({ id }: { id: string }) {
  const scene = useScene(), { edit } = useEditor();
  if (id === 'player') {
    const p = scene.player;
    return <><h3>Starting point</h3><p className="note">Visitors appear here. The arrow shows which way they look.</p><Vector label="Position (metres)" value={p.position} onChange={(position) => edit('Move the starting point', [{ op: 'set_player', sceneId: scene.id, position }], 'player')} /><Slider label="Direction" min={-180} max={180} step={5} value={p.rotationY} onChange={(rotationY) => edit('Turn the starting point', [{ op: 'set_player', sceneId: scene.id, rotationY }], 'playerturn')} format={(n) => `${n}°`} /></>;
  }
  const area = scene.walkAreas.find((a) => `area:${a.id}` === id);
  if (!area) return null;
  const set = (c: Partial<typeof area>) => edit('Change the walkable area', [{ op: 'set_walk_areas', sceneId: scene.id, walkAreas: scene.walkAreas.map((a) => (a === area ? { ...a, ...c } : a)) }], id);
  return <><h3>Walkable area</h3><p className="note">Visitors can teleport and walk anywhere inside it, except into solid objects.</p><TextField label="Name" max={80} value={area.name} onChange={(name) => set({ name })} /><Vector label="Centre (metres)" value={area.center} onChange={(center) => set({ center })} /><div className="pair"><Field label="Width (m)"><NumberInput label="Width" min={0.3} max={200} value={area.size[0]} onChange={(n) => set({ size: [n, area.size[1]] })} /></Field><Field label="Depth (m)"><NumberInput label="Depth" min={0.3} max={200} value={area.size[1]} onChange={(n) => set({ size: [area.size[0], n] })} /></Field></div><Button icon="trash" onClick={removeSelected}>Delete</Button></>;
}

const TABS = [['object', 'Object'], ['scene', 'Scene'], ['project', 'Project'], ['check', 'Check']] as const;
export function Inspector({ limits }: { limits: Limits }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('object'), selected = useSelected(), { selectedId, doc } = useEditor();
  const errors = validateExperience(doc!).filter((i) => i.severity !== 'info').length;
  return (
    <aside className="right" aria-label="Settings">
      <div className="tabs" role="tablist">{TABS.map(([id, name]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{name}{id === 'check' && errors > 0 && <em className="count">{errors}</em>}</button>)}</div>
      <div className="scroll" role="tabpanel">
        {tab === 'object' && (selected ? <ObjectSettings key={selected.id} o={selected} limits={limits} /> : selectedId ? <Special id={selectedId} /> : <div className="empty"><b>Nothing is selected</b><p>Click something in the 3D view or in the object list to change it.</p></div>)}
        {tab === 'scene' && <SceneSettings limits={limits} />}
        {tab === 'project' && <ProjectSettings limits={limits} />}
        {tab === 'check' && <Checks />}
      </div>
    </aside>
  );
}
