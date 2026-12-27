import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { type Scene, type SceneObject, ancestors, descendants } from '@promptxr/schema';
import { SceneView, cast, configureRenderer, shown } from '@promptxr/scene';
import { loader } from './loader.ts';
import { currentScene, updateObject, useEditor } from './store.ts';
import { IconButton } from './ui.tsx';

const round = (n: number) => Math.round(n * 1000) / 1000 + 0;
const deg = (r: number) => round(THREE.MathUtils.radToDeg(r));

/** The 3D editing view. It reads the store directly, outside React's render cycle. */
class EditorView {
  private renderer: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(50, 1, 0.05, 600);
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private view = new SceneView(loader);
  private overlay = new THREE.Group();
  private outline = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#f4b740'));
  private player = new THREE.Group();
  private areas = new Map<string, THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>>();
  private grid = new THREE.GridHelper(40, 40, '#8fa3a0', '#c3cecc');
  private sceneId = '';
  private stop: (() => void)[] = [];
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    configureRenderer(this.renderer);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.maxDistance = 200;
    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; if (!e.value) this.commit(); });
    this.view.onError = (m) => useEditor.getState().notify(m, 'error');
    const teal = new THREE.MeshBasicMaterial({ color: '#0f766e', transparent: true, opacity: 0.85 });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 20).rotateX(-Math.PI / 2), teal), base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 32), teal), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.2, 6, 16), new THREE.MeshBasicMaterial({ color: '#0f766e', transparent: true, opacity: 0.35 }));
    arrow.position.set(0, 0.05, -0.5); body.position.y = 0.8;
    this.player.add(arrow, base, body);
    this.player.userData.id = 'player';
    this.grid.position.y = -0.01;
    this.overlay.add(this.grid, this.outline, this.player, this.gizmo.getHelper());
    this.view.scene.add(this.overlay);
    const material = this.outline.material as THREE.LineBasicMaterial;
    material.depthTest = false; material.transparent = true;
    const resize = new ResizeObserver(() => this.fit());
    resize.observe(canvas.parentElement!);
    this.stop.push(() => resize.disconnect(), useEditor.subscribe(() => this.sync()));
    this.listen();
    this.fit();
    this.sync();
    let last = performance.now();
    this.renderer.setAnimationLoop(() => { const now = performance.now(); this.view.tick(Math.min(0.1, (now - last) / 1000)); last = now; this.orbit.update(); this.drawOutline(); this.renderer.render(this.view.scene, this.camera); });
  }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private sync(): void {
    const s = useEditor.getState(), scene = currentScene(s);
    if (!s.doc || !scene || this.gizmo.dragging) return;
    const selected = scene.objects.find((o) => o.id === s.selectedId), top = selected && (ancestors(scene, selected).at(-1) ?? selected);
    // Hidden items show while something in their exhibit is selected, so they can be edited.
    const reveal = new Set(top ? [top.id, ...descendants(scene, top.id).map((o) => o.id)] : []);
    this.gizmo.detach(); // its object may be about to disappear
    this.view.update(s.doc, scene, s.doc.settings.accessibility.textScale, (o) => o.visible || s.showHidden || reveal.has(o.id));
    this.player.position.set(...scene.player.position);
    this.player.rotation.y = THREE.MathUtils.degToRad(scene.player.rotationY);
    this.syncAreas(scene, s.showAreas || !!s.selectedId?.startsWith('area:'), s.selectedId);
    this.gizmo.setMode(s.tool);
    this.gizmo.setTranslationSnap(s.snap ? 0.1 : null);
    this.gizmo.setRotationSnap(s.snap ? THREE.MathUtils.degToRad(15) : null);
    this.gizmo.setScaleSnap(s.snap ? 0.05 : null);
    this.attach(s.selectedId, selected, s.tool);
    if (this.sceneId !== scene.id) { this.sceneId = scene.id; this.frameScene(scene); }
  }

  private attach(id: string | null, o: SceneObject | undefined, tool: string): void {
    const special = id === 'player' ? this.player : id?.startsWith('area:') ? this.areas.get(id.slice(5)) : undefined;
    const node = special ?? (o && !o.locked && !(tool === 'scale' && o.type === 'room') ? this.view.nodes.get(o.id) : undefined);
    const floorOnly = !!special, yawOnly = tool === 'rotate' && floorOnly;
    this.gizmo.showX = this.gizmo.showZ = !yawOnly;
    this.gizmo.showY = !floorOnly || yawOnly;
    if (node && !(id?.startsWith('area:') && tool === 'rotate') && !(id === 'player' && tool === 'scale')) this.gizmo.attach(node); else this.gizmo.detach();
  }

  private syncAreas(scene: Scene, visible: boolean, selected: string | null): void {
    for (const [id, m] of this.areas) if (!scene.walkAreas.some((a) => a.id === id)) { m.removeFromParent(); this.areas.delete(id); }
    for (const a of scene.walkAreas) {
      let m = this.areas.get(a.id);
      if (!m) { m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1), new THREE.MeshBasicMaterial({ color: '#0f9d8c', transparent: true, depthWrite: false })); m.userData.id = `area:${a.id}`; this.areas.set(a.id, m); this.overlay.add(m); }
      m.position.set(a.center[0], a.center[1] + 0.03, a.center[2]);
      m.scale.set(a.size[0], 1, a.size[1]);
      m.material.opacity = selected === `area:${a.id}` ? 0.5 : 0.28;
      m.visible = visible;
    }
  }

  /** Write the dragged position back to the project as one change. */
  private commit(): void {
    const n = this.gizmo.object, s = useEditor.getState(), scene = currentScene(s);
    if (!n || !scene) return;
    const id = n.userData.id as string, at = [round(n.position.x), round(n.position.y), round(n.position.z)] as [number, number, number];
    if (id === 'player') s.edit('Move the starting point', [{ op: 'set_player', sceneId: scene.id, position: [at[0], scene.player.position[1], at[2]], rotationY: deg(n.rotation.y) }]);
    else if (id.startsWith('area:')) s.edit('Change the walkable area', [{ op: 'set_walk_areas', sceneId: scene.id, walkAreas: scene.walkAreas.map((a) => (`area:${a.id}` === id ? { ...a, center: [at[0], a.center[1], at[2]], size: [Math.max(0.3, round(Math.abs(n.scale.x))), Math.max(0.3, round(Math.abs(n.scale.z)))] } : a)) }]);
    else {
      const o = this.view.object(id);
      if (!o) return;
      const changes = s.tool === 'translate' ? { position: at } : s.tool === 'rotate' ? { rotation: [deg(n.rotation.x), deg(n.rotation.y), deg(n.rotation.z)], position: at } : { scale: [n.scale.x, n.scale.y, n.scale.z].map((v) => Math.max(0.001, round(Math.abs(v)))), position: at };
      if (!updateObject(o, changes, `${{ translate: 'Move', rotate: 'Turn', scale: 'Resize' }[s.tool]} ${o.name}`)) this.view.resetTransform(id);
    }
  }

  private drawOutline(): void {
    const { selectedId } = useEditor.getState(), root = selectedId ? this.view.nodes.get(selectedId) : undefined, box = this.outline.box.makeEmpty(), b = new THREE.Box3();
    if (root) for (const p of this.view.pickables) {
      let inside = false;
      for (let n: THREE.Object3D | null = p.node; n; n = n.parent) if (n === root) inside = true;
      if (inside && shown(p.node)) box.union(b.set(new THREE.Vector3(...p.box.min), new THREE.Vector3(...p.box.max)).applyMatrix4(p.node.matrixWorld));
    }
    if (root && box.isEmpty()) { const at = root.getWorldPosition(new THREE.Vector3()); box.setFromCenterAndSize(at, new THREE.Vector3(0.3, 0.3, 0.3)); }
    this.outline.visible = !!root;
  }

  private listen(): void {
    let down: { x: number; y: number } | null = null;
    const start = (e: PointerEvent) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const end = (e: PointerEvent) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && !this.gizmo.dragging && !this.gizmo.axis) this.pick(e); down = null; };
    this.canvas.addEventListener('pointerdown', start);
    this.canvas.addEventListener('pointerup', end);
    this.stop.push(() => { this.canvas.removeEventListener('pointerdown', start); this.canvas.removeEventListener('pointerup', end); });
  }
  private pick(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(), s = useEditor.getState(), scene = currentScene(s)!;
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const locked = new Set(scene.objects.filter((o) => o.locked || o.type === 'room' || o.type === 'ground').map((o) => o.id));
    const hit = cast(this.view.pickables.filter((p) => p.id && !locked.has(p.id)), ray.ray.origin, ray.ray.direction, 500);
    const extra = ray.intersectObjects([this.player, ...[...this.areas.values()].filter((m) => m.visible)], true)[0];
    if (extra && (!hit || extra.distance < hit.distance)) { let n: THREE.Object3D | null = extra.object; while (n && !n.userData.id) n = n.parent; return s.select(n?.userData.id ?? null); }
    const o = scene.objects.find((x) => x.id === hit?.id);
    if (!o) return s.select(null);
    // The first click selects the whole exhibit; the next one selects the part inside it.
    const top = ancestors(scene, o).at(-1) ?? o, current = scene.objects.find((x) => x.id === s.selectedId);
    const inside = current && ((ancestors(scene, current).at(-1) ?? current).id === top.id);
    s.select(inside ? o.id : top.id);
  }

  frameScene(scene: Scene): void {
    const room = scene.objects.find((o) => o.type === 'room'), [w, h, d] = room?.type === 'room' ? room.size : [14, 3, 14], [x, , z] = room?.position ?? [0, 0, 0];
    this.orbit.target.set(x, h * 0.25, z);
    this.camera.position.set(x + w * 0.35, h + Math.max(w, d) * 0.45, z + d * 0.5 + Math.max(w, d) * 0.65);
    this.orbit.update();
  }
  focus(): void {
    const s = useEditor.getState();
    this.drawOutline();
    if (!this.outline.visible || !s.selectedId) return this.frameScene(currentScene(s)!);
    const c = this.outline.box.getCenter(new THREE.Vector3()), size = Math.max(0.6, this.outline.box.getSize(new THREE.Vector3()).length()), dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, size * 1.6);
  }
  /** A clear spot on the floor near the middle of the view, for new objects. */
  dropPoint(): [number, number, number] {
    const at = new THREE.Raycaster(); at.setFromCamera(new THREE.Vector2(0, -0.1), this.camera);
    const p = at.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? new THREE.Vector3(), scene = currentScene(useEditor.getState()), a = scene?.walkAreas[0];
    const keep = (v: number, i: 0 | 2) => (a ? THREE.MathUtils.clamp(v, a.center[i] - a.size[i / 2] / 2, a.center[i] + a.size[i / 2] / 2) : v);
    const taken = (scene?.objects ?? []).filter((o) => !o.parentId && !['room', 'ground'].includes(o.type)).map((o) => o.position);
    // Step outwards until nothing else stands there, so new objects do not land inside each other.
    for (let i = 0; i < 60; i++) {
      const r = 0.45 * Math.sqrt(i), t = i * 2.4, x = keep(p.x + r * Math.cos(t), 0), z = keep(p.z + r * Math.sin(t), 2);
      if (taken.every((q) => Math.hypot(q[0] - x, q[2] - z) > 0.9)) return [Math.round(x * 10) / 10, 0, Math.round(z * 10) / 10];
    }
    return [Math.round(keep(p.x, 0) * 10) / 10, 0, Math.round(keep(p.z, 2) * 10) / 10];
  }
  /** Where something appears in the viewport, from 0 to 1. Used by the end-to-end test. */
  screenPosition(id: string): { x: number; y: number } | null {
    const n = this.view.nodes.get(id);
    if (!n) return null;
    const v = n.getWorldPosition(new THREE.Vector3());
    v.y += 0.5;
    v.project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }
  dispose(): void { for (const f of this.stop) f(); this.renderer.setAnimationLoop(null); this.gizmo.dispose(); this.orbit.dispose(); this.view.dispose(); this.renderer.dispose(); }
}

let active: EditorView | null = null;
export const dropPoint = () => active?.dropPoint() ?? [0, 0, 0] as [number, number, number];
export const focusSelection = () => active?.focus();

export function Viewport() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const { tool, snap, showHidden, showAreas } = useEditor();
  useEffect(() => {
    try { active = new EditorView(canvas.current!); } catch { setError('This browser cannot show 3D graphics. Turn on hardware acceleration, or use a current version of Chrome, Edge, Firefox or Safari.'); return; }
    (window as unknown as { __viewport?: EditorView }).__viewport = active;
    return () => { active?.dispose(); active = null; };
  }, []);
  const set = useEditor.setState;
  return (
    <div className="viewport">
      <canvas ref={canvas} aria-label="3D view of the scene. Use the object list on the left to select objects with the keyboard." />
      {error && <div className="viewporterror" role="alert">{error}</div>}
      <div className="tools" role="toolbar" aria-label="3D tools">
        <IconButton icon="move" label="Move (1)" active={tool === 'translate'} onClick={() => set({ tool: 'translate' })} />
        <IconButton icon="rotate" label="Turn (2)" active={tool === 'rotate'} onClick={() => set({ tool: 'rotate' })} />
        <IconButton icon="scale" label="Resize (3)" active={tool === 'scale'} onClick={() => set({ tool: 'scale' })} />
        <IconButton icon="focus" label="Look at selection (F)" onClick={focusSelection} />
      </div>
      <div className="viewoptions">
        <label><input type="checkbox" checked={snap} onChange={(e) => set({ snap: e.target.checked })} /> Snap</label>
        <label><input type="checkbox" checked={showHidden} onChange={(e) => set({ showHidden: e.target.checked })} /> Hidden items</label>
        <label><input type="checkbox" checked={showAreas} onChange={(e) => set({ showAreas: e.target.checked })} /> Walkable areas</label>
      </div>
    </div>
  );
}

