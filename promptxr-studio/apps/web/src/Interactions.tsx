import { useState } from 'react';
import { ACTIONS, ANIMATIONS, type Action, type ActionName, type EventName, type Experience, type Interaction, findObject, newId } from '@promptxr/schema';
import { useEditor, useScene } from './store.ts';
import { AssetPicker } from './Assets.tsx';
import type { Status } from './api.ts';
import { Button, Check, Field, IconButton, NumberInput, Select, Slider, Vector } from './ui.tsx';

const EVENT_TEXT: Record<EventName, string> = { object_selected: 'is selected', object_grabbed: 'is picked up', object_released: 'is put down', button_activated: 'is pressed', scene_started: 'the scene starts', objective_completed: 'is completed', experience_completed: 'every goal is completed' };
const ACTION_TEXT: Record<ActionName, string> = { show_panel: 'Show a panel', hide_panel: 'Hide a panel', toggle_panel: 'Show or hide a panel', inspect_object: 'Inspect an object up close', play_sound: 'Play a sound', play_animation: 'Play an animation', teleport_player: 'Move the visitor', go_to_scene: 'Go to another scene', complete_objective: 'Complete a goal', set_visible: 'Show or hide an object' };
const ANIMATION_TEXT = { spin: 'Spin', bounce: 'Bounce', pulse: 'Pulse', float: 'Float', shake: 'Shake' };
export const eventsFor = (type: string, grabbable: boolean): EventName[] => (type === 'button' ? ['button_activated'] : grabbable ? ['object_selected', 'object_grabbed', 'object_released'] : ['object_selected']);

function makeAction(name: ActionName, doc: Experience, sceneId: string, sourceId: string | null): Action | string {
  const scene = doc.scenes.find((s) => s.id === sceneId)!, panel = scene.objects.find((o) => o.type === 'panel' && o.parentId === sourceId) ?? scene.objects.find((o) => o.type === 'panel');
  const target = scene.objects.find((o) => o.id === sourceId) ?? scene.objects.find((o) => !['room', 'ground'].includes(o.type));
  switch (name) {
    case 'show_panel': case 'hide_panel': case 'toggle_panel': return panel ? { action: name, targetId: panel.id } : 'Add an information panel to this scene first.';
    case 'inspect_object': return target ? { action: name, targetId: target.id } : 'Add an object first.';
    case 'play_animation': return target ? { action: name, targetId: target.id, animation: 'spin', seconds: 2 } : 'Add an object first.';
    case 'set_visible': return target ? { action: name, targetId: target.id, visible: true } : 'Add an object first.';
    case 'play_sound': return { action: name, assetId: 'lib_sfx_chime', volume: 0.8 };
    case 'teleport_player': return { action: name, position: scene.player.position, rotationY: scene.player.rotationY };
    case 'go_to_scene': { const other = doc.scenes.find((s) => s.id !== sceneId); return other ? { action: name, sceneId: other.id } : 'Add a second scene first.'; }
    case 'complete_objective': return doc.objectives[0] ? { action: name, objectiveId: doc.objectives[0].id } : 'Add a goal first, in the Project tab.';
  }
}

function ActionEditor({ value, sourceId, sceneId, onChange, onRemove, limits }: { value: Action; sourceId: string | null; sceneId: string; onChange: (a: Action) => void; onRemove?: () => void; limits: Status['uploadLimits'] | null }) {
  const { doc, notify, assets, uploads } = useEditor(), [picking, setPicking] = useState(false);
  const scene = doc!.scenes.find((s) => s.id === sceneId)!;
  const objects = (panels: boolean) => scene.objects.filter((o) => (panels ? o.type === 'panel' : o.type !== 'room' && o.type !== 'ground')).map((o) => [o.id, o.name] as const);
  const change = (name: ActionName) => { const a = makeAction(name, doc!, sceneId, sourceId); if (typeof a === 'string') notify(a); else onChange(a); };
  const sound = value.action === 'play_sound' ? [...doc!.assets, ...assets, ...uploads].find((a) => a.id === value.assetId) : null;
  return (
    <div className="action">
      <div className="actionhead">
        <Select label="Do this" value={value.action} options={ACTIONS.map((a) => [a, ACTION_TEXT[a]] as const)} onChange={change} />
        {onRemove && <IconButton icon="close" label="Remove this action" onClick={onRemove} />}
      </div>
      {'targetId' in value && <Select label={value.action.endsWith('_panel') ? 'Panel' : 'Object'} value={value.targetId} options={objects(value.action.endsWith('_panel'))} onChange={(targetId) => onChange({ ...value, targetId })} />}
      {value.action === 'play_animation' && <div className="pair"><Select label="Animation" value={value.animation} options={ANIMATIONS.map((a) => [a, ANIMATION_TEXT[a]] as const)} onChange={(animation) => onChange({ ...value, animation })} /><Field label="Seconds"><NumberInput label="Seconds" min={0.1} max={60} step={0.5} value={value.seconds} onChange={(seconds) => onChange({ ...value, seconds })} /></Field></div>}
      {value.action === 'set_visible' && <Select label="Make it" value={value.visible ? 'yes' : 'no'} options={[['yes', 'Visible'], ['no', 'Hidden']]} onChange={(v) => onChange({ ...value, visible: v === 'yes' })} />}
      {value.action === 'play_sound' && <><div className="pair"><span>{sound?.name ?? 'Missing sound'}</span><Button onClick={() => setPicking(true)}>Choose sound</Button></div><Slider label="Volume" min={0} max={1} value={value.volume} onChange={(volume) => onChange({ ...value, volume })} /></>}
      {value.action === 'teleport_player' && <Vector label="Move to (metres)" value={value.position} onChange={(position) => onChange({ ...value, position })} />}
      {value.action === 'go_to_scene' && <Select label="Scene" value={value.sceneId} options={doc!.scenes.map((s) => [s.id, s.name] as const)} onChange={(id) => onChange({ ...value, sceneId: id })} />}
      {value.action === 'complete_objective' && <Select label="Goal" value={value.objectiveId} options={doc!.objectives.map((o) => [o.id, o.title] as const)} onChange={(objectiveId) => onChange({ ...value, objectiveId })} />}
      {picking && <AssetPicker kind="audio" title="Choose a sound" category="Sound effects" limits={limits} onClose={() => setPicking(false)} onPick={(a) => onChange({ action: 'play_sound', assetId: a.id, volume: value.action === 'play_sound' ? value.volume : 0.8 })} />}
    </div>
  );
}

export function RuleEditor({ rule, limits }: { rule: Interaction; limits: Status['uploadLimits'] | null }) {
  const { doc, edit, sceneId } = useEditor(), hit = rule.when.sourceId ? findObject(doc!, rule.when.sourceId) : null;
  const update = (changes: Partial<Interaction>) => edit('Change interaction', [{ op: 'update_interaction', interactionId: rule.id, changes }], rule.id);
  const home = hit?.scene.id ?? (doc!.scenes.some((s) => s.id === rule.when.sourceId) ? rule.when.sourceId! : sceneId);
  const who = hit?.object.name ?? doc!.objectives.find((o) => o.id === rule.when.sourceId)?.title ?? '';
  const events = hit ? [...new Set([...eventsFor(hit.object.type, hit.object.grabbable), rule.when.event])] : [rule.when.event];
  return (
    <article className="rule">
      <div className="actionhead">
        <p><b>When</b> {who && `“${who}”`} {events.length > 1 ? <select aria-label="Event" value={rule.when.event} onChange={(e) => update({ when: { ...rule.when, event: e.target.value as EventName } })}>{events.map((e) => <option key={e} value={e}>{EVENT_TEXT[e]}</option>)}</select> : EVENT_TEXT[rule.when.event]}</p>
        <IconButton icon="trash" label="Delete this interaction" onClick={() => edit('Delete interaction', [{ op: 'remove_interaction', interactionId: rule.id }])} />
      </div>
      {rule.then.map((a, i) => <ActionEditor key={i} value={a} sourceId={rule.when.sourceId} sceneId={home} limits={limits} onChange={(next) => update({ then: rule.then.map((x, k) => (k === i ? next : x)) })} onRemove={rule.then.length > 1 ? () => update({ then: rule.then.filter((_, k) => k !== i) }) : undefined} />)}
      <div className="rulefoot">
        <Button kind="quiet" icon="plus" disabled={rule.then.length >= 10} onClick={() => update({ then: [...rule.then, { action: 'play_sound', assetId: 'lib_sfx_chime', volume: 0.8 }] })}>Another action</Button>
        <Check label="Only the first time" checked={rule.once} onChange={(once) => update({ once })} />
        <Check label="On" checked={rule.enabled} onChange={(enabled) => update({ enabled })} />
      </div>
    </article>
  );
}

export function RulesFor({ sourceId, event, limits, empty }: { sourceId: string | null; event: EventName; limits: Status['uploadLimits'] | null; empty: string }) {
  const { doc, edit } = useEditor(), scene = useScene();
  const rules = doc!.interactions.filter((r) => r.when.sourceId === sourceId && (sourceId !== null || r.when.event === event));
  const add = () => {
    const panel = sourceId && scene.objects.find((o) => o.type === 'panel' && o.parentId === sourceId);
    edit('Add interaction', [{ op: 'add_interaction', interaction: { id: newId('rule'), when: { event, sourceId }, then: [panel ? { action: 'toggle_panel', targetId: panel.id } : { action: 'play_sound', assetId: 'lib_sfx_chime' }] } }]);
  };
  return <>{rules.length ? rules.map((r) => <RuleEditor key={r.id} rule={r} limits={limits} />) : <p className="note">{empty}</p>}<Button icon="plus" onClick={add}>Add interaction</Button></>;
}
