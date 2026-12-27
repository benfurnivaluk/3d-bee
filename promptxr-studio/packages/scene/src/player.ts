import * as THREE from 'three';
import {
  type Asset, type Box, type Effect, type Experience, type SceneObject, InteractionEngine, ancestors, animationPose, canStand, findObject, panelDistanceScale, solidBoxes, supportHeight,
} from '@promptxr/schema';
import strings from '../../../runtime/i18n.json';
import type { AssetLoader } from './assets.ts';
import { SceneAudio } from './audio.ts';
import { type Hit, cast, shown } from './cast.ts';
import { SceneView, configureRenderer } from './view.ts';
import { type MenuItem, type PlayerSettings, WorldUI } from './world-ui.ts';

interface Pointer { node: THREE.Object3D; hand: string; source: XRInputSource | null; ray: THREE.Mesh | null; tip: THREE.Mesh | null; hover: string; hit: Hit | null; held: string; buttons: boolean[] }
export interface PlayerEvents { exit?: () => void; message?: (text: string) => void; error?: (text: string) => void; xr?: (active: boolean) => void; objectives?: (done: string[]) => void }

const STICK_ON = 0.7, STICK_OFF = 0.35, WALK_SPEED = 1.6, EYE = 1.6;
const UP = new THREE.Vector3(0, 1, 0);
const worldPos = (n: THREE.Object3D) => n.getWorldPosition(new THREE.Vector3());
const dirOf = (n: THREE.Object3D) => new THREE.Vector3(0, 0, -1).transformDirection(n.matrixWorld);
const clamp = THREE.MathUtils.clamp;

/** Runs an experience in the browser, on a desktop or in WebXR. Port of main.gd and player.gd. */
export class ExperiencePlayer {
  readonly renderer: THREE.WebGLRenderer;
  readonly settings: PlayerSettings;
  engine: InteractionEngine;
  private doc: Experience;
  private view: SceneView;
  private audio: SceneAudio;
  private ui = new WorldUI();
  private rig = new THREE.Group();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 250);
  private pointers: Pointer[] = [];
  private solids: Box[] = [];
  private animations = new Map<string, { name: string; seconds: number; time: number }>();
  private falling = new Map<string, number>();
  private held = new Map<string, { id: string; pointer: Pointer; offset: THREE.Matrix4 }>();
  private inspect: { id: string; node: THREE.Object3D; rest: THREE.Matrix4; center: THREE.Vector3; at: THREE.Vector3; scale: number; time: number; leaving: boolean } | null = null;
  private narrating: string | null = null;
  private paused = false;
  private loader: AssetLoader;
  private events: PlayerEvents;
  private canvas: HTMLCanvasElement;
  private clock = performance.now();
  private keys = new Set<string>();
  private look = new THREE.Vector2();
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private mouse = new THREE.Vector2(9, 9);
  private aiming = new Set<string>();
  private turned = new Set<string>();
  private target = new THREE.Vector3();
  private targetOk = false;
  private marker: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private arc: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private fadeQuad: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private fade = 0;
  private placeIn = 0;
  private abort = new AbortController();
  private resize: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, doc: Experience, loader: AssetLoader, events: PlayerEvents = {}, startSceneId?: string) {
    this.canvas = canvas;
    this.doc = startSceneId ? { ...doc, startSceneId } : doc;
    this.loader = loader;
    this.events = events;
    this.engine = new InteractionEngine(this.doc);
    const a = doc.settings.accessibility, c = doc.settings.comfort;
    this.settings = { text_scale: a.textScale, reach: a.interactionReach, master_volume: a.masterVolume, effects_volume: a.effectsVolume, ambience_volume: a.ambienceVolume, subtitles: a.subtitles, snap_degrees: c.snapTurnDegrees, smooth: c.smoothMovement, seated: c.posture === 'seated' };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    configureRenderer(this.renderer);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.audio = new SceneAudio(loader);
    this.view = this.newView();
    this.ui.strings = (strings as Record<string, Record<string, string>>)[doc.settings.language] ?? strings.en;
    this.ui.settings = this.settings;
    this.ui.onMessage = (t) => events.message?.(t);
    this.rig.add(this.camera);
    this.camera.position.y = this.eyeHeight();
    this.camera.rotation.order = 'YXZ';
    this.marker = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.025, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }));
    this.arc = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.85 }));
    this.arc.frustumCulled = false;
    this.fadeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0, transparent: true, depthTest: false }));
    this.fadeQuad.position.z = -0.15;
    this.fadeQuad.renderOrder = 1000;
    this.camera.add(this.fadeQuad);
    this.pointers.push({ node: this.camera, hand: 'mouse', source: null, ray: null, tip: null, hover: '', hit: null, held: '', buttons: [] });
    this.setupControllers();
    this.listen();
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas.parentElement ?? canvas);
    this.fit();
    this.applySettings();
    this.restart();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------------------------------------------------------- set-up
  private newView(): SceneView { const v = new SceneView(this.loader); v.onError = (m) => this.events.error?.(m); return v; }
  private eyeHeight(): number { return this.settings?.seated ? this.doc.settings.comfort.seatedEyeHeight : EYE; }
  private get xrActive(): boolean { return this.renderer.xr.isPresenting; }
  private get head(): THREE.Object3D { return this.xrActive ? this.renderer.xr.getCamera() : this.camera; }
  private asset = (id: string | null): Asset | null => (id && this.doc.assets.find((a) => a.id === id)) || null;

  private fit(): void {
    if (this.xrActive) return;
    const box = this.canvas.parentElement ?? this.canvas, w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private setupControllers(): void {
    for (const i of [0, 1]) {
      const node = this.renderer.xr.getController(i);
      const material = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6 });
      const ray = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 1), material()), tip = new THREE.Mesh(new THREE.SphereGeometry(0.01, 12, 8), material());
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.084, 4, 12).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3c424c' }));
      body.position.z = 0.05;
      node.add(ray, tip, body);
      this.rig.add(node);
      const p: Pointer = { node, hand: `xr${i}`, source: null, ray, tip, hover: '', hit: null, held: '', buttons: [] };
      node.addEventListener('connected', (e) => { p.source = e.data; if (!this.pointers.includes(p)) this.pointers.push(p); });
      node.addEventListener('disconnected', () => { this.release(p); this.cancelAim(p); p.source = null; this.pointers = this.pointers.filter((x) => x !== p); });
      node.addEventListener('selectstart', () => this.select(p));
      node.addEventListener('squeezestart', () => this.grab(p));
      node.addEventListener('squeezeend', () => this.release(p));
    }
    this.renderer.xr.addEventListener('sessionstart', () => { this.pointers = this.pointers.filter((p) => p.hand !== 'mouse'); this.camera.rotation.set(0, 0, 0); this.placeIn = 0.4; this.audio.unlock(); this.events.xr?.(true); });
    this.renderer.xr.addEventListener('sessionend', () => {
      for (const p of this.pointers) this.release(p);
      this.pointers = [{ node: this.camera, hand: 'mouse', source: null, ray: null, tip: null, hover: '', hit: null, held: '', buttons: [] }];
      this.camera.position.set(0, this.eyeHeight(), 0);
      this.look.set(0, 0);
      this.fit();
      this.recenter();
      this.events.xr?.(false);
    });
  }

  private listen(): void {
    const o = { signal: this.abort.signal }, c = this.canvas;
    const point = (e: PointerEvent) => { const r = c.getBoundingClientRect(); this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); };
    c.addEventListener('pointerdown', (e) => { this.audio.unlock(); point(e); this.drag = { x: e.clientX, y: e.clientY, moved: false }; c.setPointerCapture(e.pointerId); }, o);
    c.addEventListener('pointermove', (e) => {
      point(e);
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 5) return;
      Object.assign(this.drag, { x: e.clientX, y: e.clientY, moved: true });
      this.look.set(this.look.x + dx * 0.004, clamp(this.look.y + dy * 0.004, -1.4, 1.4));
      this.camera.rotation.set(this.look.y, this.look.x, 0);
    }, o);
    c.addEventListener('pointerup', (e) => { point(e); const click = this.drag && !this.drag.moved && e.button === 0; this.drag = null; if (click) this.click(); }, o);
    c.addEventListener('pointercancel', () => { this.drag = null; }, o);
    c.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, button, a')) return;
      if (e.code === 'Escape' || e.code === 'KeyM') return this.toggleMenu();
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) { this.audio.unlock(); this.keys.add(e.code); e.preventDefault(); }
    }, o);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), o);
    window.addEventListener('blur', () => this.keys.clear(), o);
  }

  /** Enter the headset from a click. Throws when the browser refuses. */
  async enterXR(): Promise<void> {
    const session = await navigator.xr!.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    await this.renderer.xr.setSession(session);
  }

  // ---------------------------------------------------------------- scenes
  restart(): void {
    this.engine = new InteractionEngine(this.doc);
    this.setPaused(false);
    this.enterScene();
    this.ui.toast(this.doc.title, this.xrActive ? this.ui.t('hint') : 'Drag to look around. Click things to use them, or the floor to move there. W A S D also moves. Press M for the menu.', 9);
    this.events.objectives?.([]);
    this.play(this.engine.start());
  }

  private enterScene(): void {
    this.stopNarration();
    this.animations.clear(); this.falling.clear(); this.held.clear();
    this.inspect = null;
    for (const p of this.pointers) { p.held = ''; p.hover = ''; }
    this.view.dispose();
    this.view = this.newView();
    this.view.update(this.doc, this.engine.scene, this.settings.text_scale, (o) => this.engine.isVisible(o.id));
    this.view.scene.add(this.rig, this.ui.root, this.marker, this.arc);
    this.solids = solidBoxes(this.doc, this.engine.scene);
    this.fade = 1;
    this.recenter();
    const env = this.engine.scene.environment;
    void this.audio.setAmbience(this.asset(env.ambienceAssetId), env.ambienceVolume).catch(() => this.events.error?.('The background sound could not be played in this browser.'));
  }

  recenter(): void {
    const p = this.engine.scene.player;
    this.look.set(0, 0);
    if (!this.xrActive) this.camera.rotation.set(0, 0, 0);
    this.place(p.position, p.rotationY);
  }

  /** Put the visitor's head above a floor position. */
  private place(at: number[], yaw: number | null): void {
    const local = new THREE.Vector3();
    let headYaw = this.look.x;
    if (this.xrActive) {
      this.rig.updateMatrixWorld(true);
      const m = this.rig.matrixWorld.clone().invert().multiply(this.head.matrixWorld);
      local.setFromMatrixPosition(m);
      headYaw = new THREE.Euler().setFromRotationMatrix(m, 'YXZ').y;
    }
    if (yaw !== null) this.rig.rotation.set(0, THREE.MathUtils.degToRad(yaw) - headYaw, 0);
    const lift = this.xrActive && this.settings.seated && local.y > 0.2 ? this.doc.settings.comfort.seatedEyeHeight - local.y : 0;
    this.rig.position.set(at[0], at[1] + lift, at[2]).sub(new THREE.Vector3(local.x, 0, local.z).applyQuaternion(this.rig.quaternion));
    this.rig.updateMatrixWorld(true);
  }
  private get floor(): number { return this.engine.scene.player.position[1]; }
  private teleport(at: THREE.Vector3): void { this.fade = 1; this.place([at.x, this.floor, at.z], null); }
  private turn(degrees: number): void {
    const pivot = worldPos(this.head), q = new THREE.Quaternion().setFromAxisAngle(UP, THREE.MathUtils.degToRad(degrees));
    this.rig.position.sub(pivot).applyQuaternion(q).add(pivot);
    this.rig.quaternion.premultiply(q);
  }
  private canStand = (x: number, z: number) => canStand(this.engine.scene, this.solids, x, z);

  // ---------------------------------------------------------------- effects
  private play(effects: Effect[]): void {
    for (const e of effects) switch (e.type) {
      case 'panel': case 'visible': {
        const n = this.view.nodes.get(e.targetId), o = this.view.object(e.targetId);
        if (n && o) { n.visible = e.visible; this.narrate(o, e.visible); }
        break;
      }
      case 'inspect': this.setInspect(e.targetId, e.active); break;
      case 'sound': { const a = this.asset(e.assetId); if (a) void this.audio.play(a, e.volume).catch(() => this.events.error?.(`"${a.name}" could not be played in this browser.`)); break; }
      case 'animate': this.finishAnimation(e.targetId); this.animations.set(e.targetId, { name: e.animation, seconds: e.seconds, time: 0 }); break;
      case 'teleport': this.fade = 1; this.look.x = 0; this.camera.rotation.y = this.xrActive ? this.camera.rotation.y : 0; this.place(e.position, e.rotationY); break;
      case 'scene': this.enterScene(); break;
      case 'objective': {
        const o = this.doc.objectives.find((x) => x.id === e.objectiveId);
        if (o) this.ui.toast(o.title, `${this.ui.t('completed')} ${this.engine.objectives.size} / ${this.doc.objectives.length}`, 3);
        this.events.objectives?.([...this.engine.objectives]);
        break;
      }
      case 'completed': this.ui.toast(this.doc.title, e.message, 10);
    }
  }

  private stopNarration(): void { this.audio.stopNarration(); this.narrating = null; this.ui.stopSubtitles(); }
  private narrate(o: SceneObject, visible: boolean): void {
    if (o.type !== 'panel' || !o.narrationAssetId) return;
    if (!visible) { if (this.narrating === o.id) this.stopNarration(); return; }
    const a = this.asset(o.narrationAssetId);
    if (!a) return;
    this.stopNarration();
    this.narrating = o.id;
    this.audio.narrate(a, () => { this.narrating = null; }).then((s) => { if (this.narrating === o.id) this.ui.subtitles(o.narrationText, s); }).catch(() => this.events.error?.(`"${a.name}" could not be played in this browser.`));
  }

  private bounds(root: THREE.Object3D): THREE.Box3 {
    const out = new THREE.Box3(), b = new THREE.Box3();
    for (const p of this.view.pickables) {
      let inside = false;
      for (let n: THREE.Object3D | null = p.node; n; n = n.parent) if (n === root) inside = true;
      if (inside && shown(p.node)) out.union(b.set(new THREE.Vector3(...p.box.min), new THREE.Vector3(...p.box.max)).applyMatrix4(p.node.matrixWorld));
    }
    return out;
  }

  private setInspect(id: string, active: boolean): void {
    const node = this.view.nodes.get(id);
    if (!node) return;
    if (!active) { if (this.inspect) { this.inspect.leaving = true; this.inspect.time = Math.min(this.inspect.time, 0.4); } return; }
    this.finishAnimation(id);
    if (this.inspect) this.setWorld(this.inspect.node, this.inspect.rest);
    const b = this.bounds(node), size = b.getSize(new THREE.Vector3()), head = worldPos(this.head);
    const at = head.clone().addScaledVector(dirOf(this.head), 0.8);
    at.y = clamp(at.y, head.y - 0.4, head.y + 0.2);
    this.inspect = { id, node, rest: node.matrixWorld.clone(), center: b.getCenter(new THREE.Vector3()), at, scale: clamp(0.38 / Math.max(0.01, size.x, size.y, size.z), 0.05, 6), time: 0, leaving: false };
  }

  private setWorld(n: THREE.Object3D, world: THREE.Matrix4): void {
    n.parent!.updateWorldMatrix(true, false);
    n.parent!.matrixWorld.clone().invert().multiply(world).decompose(n.position, n.quaternion, n.scale);
    n.updateMatrixWorld(true);
  }
  private rest = new Map<string, THREE.Matrix4>();
  private finishAnimation(id: string): void {
    const n = this.view.nodes.get(id), rest = this.rest.get(id);
    if (this.animations.delete(id) && n && rest) rest.decompose(n.position, n.quaternion, n.scale);
    this.rest.delete(id);
  }

  // ---------------------------------------------------------------- input
  private aim(p: Pointer): void {
    const ray = new THREE.Ray(worldPos(p.node), dirOf(p.node));
    if (p.hand === 'mouse') { const c = new THREE.Raycaster(); c.setFromCamera(this.mouse, this.camera); ray.copy(c.ray); }
    if (this.ui.isOpen) { p.hit = cast(this.ui.pickables, ray.origin, ray.direction, 10); p.hover = ''; this.showRay(p, p.hit?.distance ?? 2, !!p.hit); return; }
    p.hit = cast(this.view.pickables, ray.origin, ray.direction, this.settings.reach);
    const active = !!p.hit?.id && this.engine.isInteractive(p.hit.id);
    if (active && p.hover !== p.hit!.id) this.buzz(p, 0.1);
    p.hover = active ? p.hit!.id : '';
    this.showRay(p, p.hit?.distance ?? Math.min(this.settings.reach, 3), active);
    if (p.hand === 'mouse') this.floorMarker(ray, active);
  }
  private floorMarker(ray: THREE.Ray, active: boolean): void {
    const at = ray.intersectPlane(new THREE.Plane(UP, -this.floor), new THREE.Vector3()), o = this.view.object(this.pointers[0].hit?.id ?? '');
    const blocked = this.pointers[0].hit && at && this.pointers[0].hit.distance < ray.origin.distanceTo(at) - 0.15 && o?.type !== 'ground';
    this.targetOk = !active && !this.paused && !this.drag?.moved && !this.engine.inspecting && !this.held.size && !!at && !blocked && at.distanceTo(ray.origin) < 25 && this.canStand(at.x, at.z);
    if (at) this.target.copy(at);
    this.marker.visible = this.targetOk;
    this.marker.position.copy(this.target).y += 0.02;
    this.marker.material.color.set('#59d9ff');
    this.canvas.style.cursor = active || this.pointers[0].held ? 'pointer' : 'grab';
  }
  private showRay(p: Pointer, length: number, active: boolean): void {
    if (!p.ray || !p.tip) { if (this.ui.isOpen) { this.canvas.style.cursor = active ? 'pointer' : 'default'; this.marker.visible = false; } return; }
    for (const m of [p.ray, p.tip]) { (m.material as THREE.MeshBasicMaterial).color.set(active ? '#ffbf4d' : '#ffffff'); m.visible = !this.aiming.has(p.hand); }
    p.ray.scale.z = length; p.ray.position.z = -length / 2; p.tip.position.z = -length;
  }
  private buzz(p: Pointer, strength = 0.25): void { const h = p.source?.gamepad?.hapticActuators?.[0] as unknown as { pulse?: (s: number, ms: number) => void } | undefined; h?.pulse?.(strength, 40); }

  /** A desktop click selects, picks up, puts down or moves. */
  private click(): void {
    const p = this.pointers[0];
    if (p?.hand !== 'mouse') return;
    if (p.held) return this.release(p);
    this.aim(p);
    if (!this.ui.isOpen && !p.hover && this.targetOk) return this.teleport(this.target);
    this.select(p);
    if (!this.ui.isOpen && !this.paused && !this.engine.inspecting) this.grab(p);
  }
  private select(p: Pointer): void {
    this.aim(p);
    if (this.ui.isOpen) { if (p.hit) { this.buzz(p); this.menuAction(p.hit.entry as MenuItem); } return; }
    if (this.paused || (!this.engine.inspecting && !p.hit?.id)) return;
    const id = p.hit?.id ?? '';
    if (this.engine.isInteractive(id)) this.buzz(p);
    this.play(this.engine.dispatch('object_selected', id));
  }
  private grabbable(id: string): string | null {
    const hit = id ? findObject(this.doc, id) : null;
    return hit ? [hit.object, ...ancestors(hit.scene, hit.object)].find((o) => o.grabbable)?.id ?? null : null;
  }
  private grab(p: Pointer): void {
    if (this.paused || this.ui.isOpen || this.engine.inspecting) return;
    this.aim(p);
    const id = this.grabbable(p.hit?.id ?? ''), node = id && this.view.nodes.get(id);
    if (!id || !node || [...this.held.values()].some((h) => h.id === id)) return;
    this.finishAnimation(id);
    this.falling.delete(id);
    p.held = id;
    const offset = p.node.matrixWorld.clone().invert().multiply(node.matrixWorld), at = new THREE.Vector3().setFromMatrixPosition(offset), far = p.hand === 'mouse' ? 1.1 : 0.7;
    if (at.length() > far) offset.setPosition(at.setLength(far));
    this.held.set(p.hand, { id, pointer: p, offset });
    this.buzz(p, 0.4);
    this.play(this.engine.dispatch('object_grabbed', id));
  }
  private release(p: Pointer): void {
    const h = this.held.get(p.hand);
    if (!h) return;
    this.held.delete(p.hand);
    p.held = '';
    this.falling.set(h.id, 0);
    this.play(this.engine.dispatch('object_released', h.id));
  }

  toggleMenu(): void { this.setPaused(!this.paused); if (this.paused) this.ui.open(this.head); }
  private setPaused(value: boolean): void {
    this.paused = value;
    this.audio.pause(value);
    if (!value) this.ui.close();
  }
  private menuAction({ id, value }: MenuItem): void {
    const s = this.settings;
    switch (id) {
      case 'resume': return this.setPaused(false);
      case 'recenter': this.recenter(); return this.setPaused(false);
      case 'restart': return this.restart();
      case 'exit': if (this.xrActive) void this.renderer.xr.getSession()?.end(); else this.events.exit?.(); return this.setPaused(false);
      case 'subtitles': s.subtitles = !s.subtitles; if (!s.subtitles) this.ui.stopSubtitles(); break;
      case 'smooth': s.smooth = !s.smooth; break;
      case 'seated': s.seated = !s.seated; break;
      case 'text_scale': s.text_scale = clamp(s.text_scale + value! * 0.25, 0.75, 2); this.view.setTextScale(s.text_scale); break;
      case 'reach': s.reach = clamp(s.reach + value!, 1, 20); break;
      case 'snap_degrees': { const steps = [15, 30, 45, 90]; s.snap_degrees = steps[clamp(steps.indexOf(s.snap_degrees) + value!, 0, 3)]; break; }
      case 'master_volume': case 'effects_volume': case 'ambience_volume': s[id] = clamp(Math.round((s[id] + value! * 0.1) * 10) / 10, 0, 1);
    }
    this.applySettings();
    this.ui.refresh();
  }
  private applySettings(): void {
    this.audio.volumes(this.settings.master_volume, this.settings.effects_volume, this.settings.ambience_volume);
    if (!this.xrActive) this.camera.position.y = this.eyeHeight();
  }

  // ---------------------------------------------------------------- movement
  private walk(x: number, y: number, delta: number): void {
    if (Math.hypot(x, y) < 0.15) return;
    const f = dirOf(this.head).setY(0).normalize(), step = f.clone().multiplyScalar(y).add(f.clone().cross(UP).multiplyScalar(x)).multiplyScalar(WALK_SPEED * delta), head = worldPos(this.head);
    for (const [dx, dz] of [[step.x, step.z], [step.x, 0], [0, step.z]]) if (this.canStand(head.x + dx, head.z + dz)) { this.rig.position.x += dx; this.rig.position.z += dz; return; }
  }
  private cancelAim(p: Pointer): void { if (this.aiming.delete(p.hand)) { this.marker.visible = false; this.arc.visible = false; } }
  private sticks(p: Pointer, delta: number): void {
    const pad = p.source?.gamepad;
    if (!pad) return;
    const menu = !!pad.buttons[5]?.pressed;
    if (menu && !p.buttons[5]) this.toggleMenu();
    p.buttons[5] = menu;
    const x = pad.axes[2] ?? 0, y = -(pad.axes[3] ?? 0);
    if (this.paused) return this.cancelAim(p);
    if (this.settings.smooth && p.source!.handedness === 'left') return this.walk(x, y, delta);
    if (Math.abs(x) > STICK_ON && Math.abs(x) > Math.abs(y) && !this.turned.has(p.hand) && !this.aiming.has(p.hand)) { this.turned.add(p.hand); this.turn(-Math.sign(x) * this.settings.snap_degrees); }
    else if (Math.abs(x) < STICK_OFF) this.turned.delete(p.hand);
    if (y > STICK_ON && Math.abs(y) > Math.abs(x)) this.aiming.add(p.hand);
    if (!this.aiming.has(p.hand)) return;
    if (Math.hypot(x, y) < STICK_OFF) { this.cancelAim(p); if (this.targetOk) this.teleport(this.target); } else this.aimArc(worldPos(p.node), dirOf(p.node));
  }
  private aimArc(origin: THREE.Vector3, direction: THREE.Vector3): void {
    const points = [origin.clone()], v = direction.multiplyScalar(6.5), at = origin.clone();
    this.targetOk = false;
    for (let i = 0; i < 80; i++) {
      const next = at.clone().addScaledVector(v, 0.03);
      v.y -= 9.8 * 0.03;
      if (next.y <= this.floor) {
        at.lerp(next, (at.y - this.floor) / Math.max(0.0001, at.y - next.y));
        points.push(at.clone());
        this.target.copy(at);
        this.targetOk = this.canStand(at.x, at.z);
        break;
      }
      at.copy(next);
      points.push(at.clone());
    }
    const color = this.targetOk ? '#59d9ff' : '#ff594d';
    this.marker.material.color.set(color);
    this.arc.material.color.set(color);
    this.marker.position.set(at.x, this.floor + 0.02, at.z);
    this.marker.visible = this.arc.visible = true;
    this.arc.geometry.dispose();
    this.arc.geometry = new THREE.BufferGeometry().setFromPoints(points);
  }

  // ---------------------------------------------------------------- every frame
  private frame(): void {
    const now = performance.now(), delta = Math.min(0.1, (now - this.clock) / 1000);
    this.clock = now;
    if (this.placeIn > 0 && (this.placeIn -= delta) <= 0) this.recenter();
    this.fade = Math.max(0, this.fade - delta * 4);
    this.fadeQuad.visible = this.fade > 0.001;
    this.fadeQuad.material.opacity = this.fade;
    if (this.xrActive) for (const p of this.pointers) this.sticks(p, delta);
    else if (!this.paused) {
      const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0);
      this.walk(k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), delta);
      const turn = k('KeyQ') - k('KeyE');
      if (turn) { this.look.x += turn * delta * 1.6; this.camera.rotation.set(this.look.y, this.look.x, 0); }
    }
    this.view.scene.updateMatrixWorld(true);
    for (const p of this.pointers) this.aim(p);
    if (this.ui.isOpen) this.ui.hover((this.pointers.find((p) => p.hit)?.hit?.entry as MenuItem) ?? null);
    this.ui.update(delta, this.head, this.paused);
    if (!this.paused) { this.view.tick(delta); this.faceVisitor(); this.animate(delta); }
    this.renderer.render(this.view.scene, this.camera);
  }

  private faceVisitor(): void {
    const eye = worldPos(this.head);
    for (const o of this.engine.scene.objects) {
      if ((o.type !== 'panel' && o.type !== 'text') || !o.faceUser) continue;
      const n = this.view.nodes.get(o.id)!;
      if (!shown(n)) continue;
      const at = worldPos(n), d = Math.hypot(eye.x - at.x, eye.z - at.z);
      if (d < 0.05) continue;
      const s = new THREE.Vector3(...o.scale).multiply(n.parent!.getWorldScale(new THREE.Vector3()));
      if (o.type === 'panel') s.multiplyScalar(panelDistanceScale(d));
      this.setWorld(n, new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(eye.x - at.x, eye.z - at.z)), s));
    }
  }

  private animate(delta: number): void {
    for (const [id, a] of [...this.animations]) {
      const n = this.view.nodes.get(id);
      if (!n) { this.animations.delete(id); continue; }
      let rest = this.rest.get(id);
      if (!rest) this.rest.set(id, rest = new THREE.Matrix4().compose(n.position, n.quaternion, n.scale));
      a.time += delta;
      if (a.time >= a.seconds) { this.finishAnimation(id); continue; }
      const pose = animationPose(a.name, a.time / a.seconds, a.seconds);
      rest.decompose(n.position, n.quaternion, n.scale);
      n.position.x += pose.x; n.position.y += pose.y;
      n.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, THREE.MathUtils.degToRad(pose.yaw)));
      n.scale.multiplyScalar(pose.scale);
    }
    for (const h of this.held.values()) {
      const node = this.view.nodes.get(h.id);
      if (node) this.setWorld(node, h.pointer.node.matrixWorld.clone().multiply(h.offset));
    }
    for (const [id, speed] of [...this.falling]) {
      const n = this.view.nodes.get(id)!, b = this.bounds(n), c = b.getCenter(new THREE.Vector3());
      const surface = Math.max(supportHeight(solidBoxes(this.doc, this.engine.scene, id), c.x, b.min.y + 0.02, c.z), this.floor), v = speed + 9.8 * delta, drop = Math.min(v * delta, b.min.y - surface);
      const m = n.matrixWorld.clone();
      m.elements[13] -= drop;
      this.setWorld(n, m);
      if (b.min.y - drop <= surface + 0.001) this.falling.delete(id); else this.falling.set(id, v);
    }
    const i = this.inspect;
    if (!i) return;
    i.time += i.leaving ? -delta : delta;
    if (i.leaving && i.time <= 0) { this.setWorld(i.node, i.rest); this.inspect = null; return; }
    const k = THREE.MathUtils.smoothstep(i.time, 0, 0.4), centre = i.center.clone().lerp(i.at, k);
    this.setWorld(i.node, new THREE.Matrix4().makeTranslation(centre)
      .multiply(new THREE.Matrix4().makeRotationY(i.leaving ? 0 : Math.max(0, i.time - 0.4) * 0.6))
      .multiply(new THREE.Matrix4().makeScale(...(Array(3).fill(THREE.MathUtils.lerp(1, i.scale, k)) as [number, number, number])))
      .multiply(new THREE.Matrix4().makeTranslation(i.center.clone().negate())).multiply(i.rest));
  }

  /** Where something appears on screen, from 0 to 1. Used by tests. */
  screenPosition(id: string): { x: number; y: number } | null {
    const n = this.view.nodes.get(id);
    if (!n) return null;
    const b = this.bounds(n), v = b.isEmpty() ? worldPos(n) : b.getCenter(new THREE.Vector3());
    v.project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  dispose(): void {
    this.abort.abort();
    this.resize.disconnect();
    this.renderer.setAnimationLoop(null);
    void this.renderer.xr.getSession()?.end();
    this.ui.dispose();
    this.view.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}


