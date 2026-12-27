/**
 * Interaction engine. It is pure state: rendering code passes in events and
 * plays back the returned effects. runtime/scripts/interaction_engine.gd is a
 * line-by-line port, and both are tested against the same fixtures.
 */
import type { Action, EventName, Experience, Scene } from './schema.ts';
import { ancestors } from './tree.ts';

export type Effect =
  | { type: 'panel'; targetId: string; visible: boolean }
  | { type: 'visible'; targetId: string; visible: boolean }
  | { type: 'inspect'; targetId: string; active: boolean }
  | { type: 'sound'; assetId: string; volume: number }
  | { type: 'animate'; targetId: string; animation: string; seconds: number }
  | { type: 'teleport'; position: [number, number, number]; rotationY: number }
  | { type: 'scene'; sceneId: string }
  | { type: 'objective'; objectiveId: string }
  | { type: 'completed'; message: string };

const MAX_DEPTH = 16;

export class InteractionEngine {
  readonly doc: Experience;
  sceneId: string;
  objectives = new Set<string>();
  completed = false;
  inspecting: string | null = null;
  private visible = new Map<string, boolean>();
  private fired = new Set<string>();

  constructor(doc: Experience) {
    this.doc = doc;
    this.sceneId = doc.startSceneId;
    for (const s of doc.scenes) for (const o of s.objects) this.visible.set(o.id, o.visible);
  }

  get scene(): Scene {
    return this.doc.scenes.find((s) => s.id === this.sceneId) ?? this.doc.scenes[0];
  }

  isVisible(id: string): boolean {
    return this.visible.get(id) ?? false;
  }

  start(): Effect[] {
    const out: Effect[] = [];
    this.run('scene_started', this.sceneId, out, 0);
    return out;
  }

  /** The object itself or its nearest ancestor that has a rule for this event. */
  resolveSource(event: EventName, objectId: string): string | null {
    const object = this.scene.objects.find((o) => o.id === objectId);
    if (!object) return null;
    for (const o of [object, ...ancestors(this.scene, object)]) {
      if (this.doc.interactions.some((r) => r.enabled && r.when.event === event && r.when.sourceId === o.id)) return o.id;
    }
    return null;
  }

  /** True when pointing at the object should show a highlight. */
  isInteractive(objectId: string): boolean {
    const object = this.scene.objects.find((o) => o.id === objectId);
    if (!object) return false;
    if (object.type === 'button' || object.grabbable || this.closesOnSelect(objectId)) return true;
    return this.inspecting !== null || this.resolveSource('object_selected', objectId) !== null;
  }

  /** A panel that starts hidden closes when selected, unless it has its own rule. */
  private closesOnSelect(objectId: string): boolean {
    const o = this.scene.objects.find((x) => x.id === objectId);
    return !!o && o.type === 'panel' && !o.visible && this.isVisible(o.id)
      && !this.doc.interactions.some((r) => r.enabled && r.when.event === 'object_selected' && r.when.sourceId === o.id);
  }

  dispatch(event: EventName, objectId: string): Effect[] {
    const out: Effect[] = [];
    if (event === 'object_selected' && this.inspecting) {
      const targetId = this.inspecting;
      this.inspecting = null;
      out.push({ type: 'inspect', targetId, active: false });
      return out;
    }
    if (event === 'object_selected' && this.closesOnSelect(objectId)) {
      this.setVisible(objectId, false, 'panel', out);
      return out;
    }
    const source = this.resolveSource(event, objectId);
    if (source) this.run(event, source, out, 0);
    if (event === 'object_selected') {
      const o = this.scene.objects.find((x) => x.id === objectId);
      if (o?.type === 'button') {
        const button = this.resolveSource('button_activated', objectId);
        if (button) this.run('button_activated', button, out, 0);
      }
    }
    return out;
  }

  private run(event: EventName, sourceId: string | null, out: Effect[], depth: number): void {
    if (depth > MAX_DEPTH) return;
    let nextScene: string | null = null;
    for (const rule of this.doc.interactions) {
      if (!rule.enabled || rule.when.event !== event) continue;
      if (event !== 'experience_completed' && rule.when.sourceId !== sourceId) continue;
      if (rule.once && this.fired.has(rule.id)) continue;
      this.fired.add(rule.id);
      for (const action of rule.then) {
        if (action.action === 'go_to_scene') nextScene = action.sceneId;
        else this.perform(action, out, depth);
      }
    }
    // Scene changes happen last, so the other actions still apply first.
    if (nextScene !== null && nextScene !== this.sceneId && this.doc.scenes.some((s) => s.id === nextScene)) {
      this.sceneId = nextScene;
      this.inspecting = null;
      out.push({ type: 'scene', sceneId: nextScene });
      this.run('scene_started', nextScene, out, depth + 1);
    }
  }

  private setVisible(targetId: string, visible: boolean, type: 'panel' | 'visible', out: Effect[]): void {
    if (this.isVisible(targetId) === visible) return;
    this.visible.set(targetId, visible);
    out.push({ type, targetId, visible });
  }

  private perform(a: Action, out: Effect[], depth: number): void {
    switch (a.action) {
      case 'show_panel': return this.setVisible(a.targetId, true, 'panel', out);
      case 'hide_panel': return this.setVisible(a.targetId, false, 'panel', out);
      case 'toggle_panel': return this.setVisible(a.targetId, !this.isVisible(a.targetId), 'panel', out);
      case 'set_visible': return this.setVisible(a.targetId, a.visible, 'visible', out);
      case 'inspect_object':
        this.inspecting = a.targetId;
        out.push({ type: 'inspect', targetId: a.targetId, active: true });
        return;
      case 'play_sound':
        out.push({ type: 'sound', assetId: a.assetId, volume: a.volume });
        return;
      case 'play_animation':
        out.push({ type: 'animate', targetId: a.targetId, animation: a.animation, seconds: a.seconds });
        return;
      case 'teleport_player':
        out.push({ type: 'teleport', position: a.position, rotationY: a.rotationY });
        return;
      case 'complete_objective': {
        if (this.objectives.has(a.objectiveId) || !this.doc.objectives.some((o) => o.id === a.objectiveId)) return;
        this.objectives.add(a.objectiveId);
        out.push({ type: 'objective', objectiveId: a.objectiveId });
        this.run('objective_completed', a.objectiveId, out, depth + 1);
        const required = this.doc.objectives.filter((o) => o.required);
        if (!this.completed && required.length > 0 && required.every((o) => this.objectives.has(o.id))) {
          this.completed = true;
          out.push({ type: 'completed', message: this.doc.completionMessage });
          this.run('experience_completed', null, out, depth + 1);
        }
        return;
      }
    }
  }
}
