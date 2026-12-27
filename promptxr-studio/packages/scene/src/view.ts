import * as THREE from 'three';
import { type Asset, type Environment, type Experience, type Material, type Scene, type SceneObject, TORUS, localBounds } from '@promptxr/schema';
import type { AssetLoader } from './assets.ts';
import type { Pickable } from './cast.ts';
import { button, label, panel } from './text.ts';

const rad = THREE.MathUtils.degToRad;
/** The headset engine's light energy of 1 equals an intensity of pi here. */
const LIGHT = Math.PI;
// The headset uses simple exponential fog; three.js squares the distance.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth )', '1.0 - exp( - fogDensity * vFogDepth )');

const SHAPES: Record<string, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1), sphere: () => new THREE.SphereGeometry(0.5, 32, 16), cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  cone: () => new THREE.ConeGeometry(0.5, 1, 32), plane: () => new THREE.PlaneGeometry(1, 1), torus: () => new THREE.TorusGeometry(TORUS.major, TORUS.minor, 16, 48),
};

interface Entry { object: SceneObject; key: string; node: THREE.Group; content: THREE.Group; mixer: THREE.AnimationMixer | null; assets: string }

const contentKey = (o: SceneObject, textScale: number): string => {
  const { position: _p, rotation: _r, scale: _s, visible: _v, name: _n, locked: _l, parentId: _a, ...rest } = o;
  return JSON.stringify(rest) + (['text', 'panel', 'button'].includes(o.type) ? textScale : '');
};
export function applyTransform(node: THREE.Object3D, o: Pick<SceneObject, 'position' | 'rotation' | 'scale'>): void {
  node.rotation.order = 'YXZ';
  node.position.set(...o.position);
  node.rotation.set(rad(o.rotation[0]), rad(o.rotation[1]), rad(o.rotation[2]));
  node.scale.set(...o.scale);
}

function dispose(root: THREE.Object3D): void {
  root.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh || m.userData.shared) return;
    m.geometry.dispose();
    for (const x of [m.material].flat()) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }
  });
}

const skyMaterial = () => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position.z = gl_Position.w; }',
  fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 dir; void main() { float c = 1.0 - acos(clamp(normalize(dir).y, 0.0, 1.0)) / 1.5707963; gl_FragColor = vec4(mix(horizon, top, clamp(1.0 - pow(1.0 - c, 6.6667), 0.0, 1.0)), 1.0);\n#include <colorspace_fragment>\n}',
});

/** Shows one scene of an experience and keeps it up to date as it changes. */
export class SceneView {
  readonly scene = new THREE.Scene();
  readonly nodes = new Map<string, THREE.Group>();
  private entries = new Map<string, Entry>();
  private picks = new Map<string, Pickable[]>();
  private pending = new Set<Promise<unknown>>();
  private sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), skyMaterial());
  private ambient = new THREE.AmbientLight();
  private sun = new THREE.DirectionalLight();
  private environment: Environment | null = null;
  private assets = new Map<string, Asset>();
  private doc: Experience | null = null;
  private loader: AssetLoader;
  private textScale = 1;
  onError: (message: string) => void = (m) => console.warn(m);

  constructor(loader: AssetLoader) {
    this.loader = loader;
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.sky.userData.helper = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -14; c.right = c.top = 14; c.far = 60;
    this.scene.add(this.sky, this.ambient, this.sun, this.sun.target);
  }

  get pickables(): Pickable[] { return [...this.picks.values()].flat(); }

  update(doc: Experience, scene: Scene, textScale = 1, isVisible: (o: SceneObject) => boolean = (o) => o.visible): void {
    this.doc = doc;
    this.textScale = textScale;
    this.assets = new Map(doc.assets.map((a) => [a.id, a]));
    if (this.environment !== scene.environment) this.setEnvironment(scene.environment);
    const ids = new Set(scene.objects.map((o) => o.id));
    for (const [id, e] of this.entries) if (!ids.has(id)) { e.node.removeFromParent(); dispose(e.content); this.entries.delete(id); this.nodes.delete(id); this.picks.delete(id); }
    for (const o of scene.objects) {
      let e = this.entries.get(o.id);
      if (!e) {
        const node = new THREE.Group(), content = new THREE.Group();
        node.add(content);
        node.userData.id = o.id;
        e = { object: o, key: '', node, content, mixer: null, assets: '' };
        this.entries.set(o.id, e);
        this.nodes.set(o.id, node);
        applyTransform(node, o);
      } else if (e.object !== o) applyTransform(e.node, o);
      const assets = 'assetId' in o ? this.assets.get(o.assetId)?.uri ?? '' : '';
      if (!e.key || e.object !== o || e.assets !== assets || e.key !== contentKey(o, textScale)) {
        const key = contentKey(o, textScale);
        if (key !== e.key || assets !== e.assets) { e.key = key; e.assets = assets; e.object = o; this.fill(e); }
      }
      e.object = o;
      e.node.visible = isVisible(o);
    }
    for (const o of scene.objects) {
      const node = this.nodes.get(o.id)!, parent = (o.parentId && this.nodes.get(o.parentId)) || this.scene;
      if (node.parent !== parent) parent.add(node);
    }
    this.scene.updateMatrixWorld(true);
  }

  /** Put an object back where the document says it is. */
  resetTransform(id: string): void { const e = this.entries.get(id); if (e) applyTransform(e.node, e.object); }
  object(id: string): SceneObject | undefined { return this.entries.get(id)?.object; }
  setTextScale(scale: number): void {
    this.textScale = scale;
    for (const e of this.entries.values()) { const key = contentKey(e.object, scale); if (key !== e.key) { e.key = key; this.fill(e); } }
  }

  /** Resolves when every model and picture has loaded or failed. */
  async ready(): Promise<void> { while (this.pending.size) await Promise.allSettled([...this.pending]); }

  tick(delta: number): void { for (const e of this.entries.values()) e.mixer?.update(delta); }

  dispose(): void {
    for (const e of this.entries.values()) dispose(e.content);
    this.sky.geometry.dispose(); this.sky.material.dispose(); this.sun.dispose();
    this.entries.clear(); this.nodes.clear(); this.picks.clear();
  }

  private load(work: Promise<unknown>, what: string): void {
    const p = work.catch(() => this.onError(`Could not load "${what}".`)).finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  private setEnvironment(e: Environment): void {
    this.environment = e;
    this.sky.material.uniforms.top.value.set(e.skyTop);
    this.sky.material.uniforms.horizon.value.set(e.skyBottom);
    this.ambient.color.set(e.ambientColor);
    this.ambient.intensity = e.ambientIntensity * LIGHT;
    const el = rad(e.sunElevation), az = rad(e.sunAzimuth);
    this.sun.position.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(25);
    this.sun.color.set(e.sunColor);
    this.sun.intensity = e.sunIntensity * LIGHT;
    this.sun.castShadow = e.sunShadows;
    this.scene.fog = e.fog ? new THREE.FogExp2(e.fogColor, e.fogDensity) : null;
  }

  private material(m: Material): THREE.MeshStandardMaterial {
    const out = new THREE.MeshStandardMaterial({ color: m.color, metalness: m.metalness, roughness: m.roughness, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, opacity: m.opacity, transparent: m.opacity < 1 });
    this.texture(out, m.textureAssetId, m.textureRepeat);
    return out;
  }
  private texture(m: THREE.MeshStandardMaterial, id: string | null, repeat: [number, number]): void {
    const a = id ? this.assets.get(id) : null;
    if (a) this.load(this.loader.texture(a, repeat).then((t) => { m.map = t; m.needsUpdate = true; }), a.name);
  }

  private fill(e: Entry): void {
    const { object: o, content } = e;
    dispose(content);
    content.clear();
    e.mixer = null;
    const picks: Pickable[] = [];
    this.picks.set(o.id, picks);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = false) => { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; content.add(x); return x; };
    const flat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const box = localBounds(this.doc!, o, this.textScale);
    if (box && o.type !== 'room') picks.push({ id: o.id, node: e.node, box });
    switch (o.type) {
      case 'group': return;
      case 'primitive': mesh(SHAPES[o.shape](), this.material(o.material), o.castShadow); return;
      case 'ground': mesh(new THREE.CircleGeometry(o.radius, 96).rotateX(-Math.PI / 2), this.material(o.material)); return;
      case 'room': {
        const [w, h, d] = o.size, t = 0.1, floor = flat(o.floorColor);
        this.texture(floor, o.floorTextureAssetId, [w / 2, d / 2]);
        for (const [width, x, z, yaw, min, max] of [
          [w, 0, -d / 2, 0, [-w / 2, 0, -d / 2 - t], [w / 2, h, -d / 2]], [w, 0, d / 2, Math.PI, [-w / 2, 0, d / 2], [w / 2, h, d / 2 + t]],
          [d, -w / 2, 0, Math.PI / 2, [-w / 2 - t, 0, -d / 2], [-w / 2, h, d / 2]], [d, w / 2, 0, -Math.PI / 2, [w / 2, 0, -d / 2], [w / 2 + t, h, d / 2]],
        ] as [number, number, number, number, [number, number, number], [number, number, number]][]) {
          const wall = flat(o.wallColor);
          this.texture(wall, o.wallTextureAssetId, [width / 2, h / 2]);
          const m = mesh(new THREE.PlaneGeometry(width, h), wall);
          m.position.set(x, h / 2, z);
          m.rotation.y = yaw;
          picks.push({ id: '', node: e.node, box: { min, max } });
        }
        mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), floor);
        picks.push({ id: '', node: e.node, box: { min: [-w / 2, -t, -d / 2], max: [w / 2, 0, d / 2] } });
        if (o.ceiling) mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), flat(o.ceilingColor)).position.y = h;
        return;
      }
      case 'model': {
        const a = this.assets.get(o.assetId), key = e.key;
        if (!a) return;
        this.load(this.loader.model(a).then(({ scene, clips }) => {
          if (e.key !== key || e.object.id !== o.id || content.children.length) return;
          const tint = new THREE.Color(o.tint);
          scene.traverse((n) => {
            const m = n as THREE.Mesh;
            if (!m.isMesh) return;
            m.userData.shared = true;
            m.castShadow = o.castShadow;
            m.receiveShadow = true;
            if (o.tint.toLowerCase() !== '#ffffff') m.material = [m.material].flat().map((x) => { const c = (x as THREE.MeshStandardMaterial).clone(); c.color.multiply(tint); return c; })[0];
          });
          content.add(scene);
          if (clips.length) { e.mixer = new THREE.AnimationMixer(scene); e.mixer.clipAction(clips[0]).play(); }
        }), a.name);
        return;
      }
      case 'image': {
        const picture = new THREE.MeshStandardMaterial({ roughness: 0.8, side: o.frameColor ? THREE.FrontSide : THREE.DoubleSide });
        this.texture(picture, o.assetId, [1, 1]);
        mesh(new THREE.PlaneGeometry(o.width, o.height), picture).position.z = 0.021;
        if (o.frameColor) mesh(new THREE.BoxGeometry(o.width + 0.08, o.height + 0.08, 0.04), flat(o.frameColor));
        return;
      }
      case 'text': content.add(label([o.text], o.fontSize * this.textScale, o.color, [0, 0, 0])); return;
      case 'panel': content.add(...panel(o, this.textScale)); return;
      case 'button': content.add(...button(o, this.textScale)); return;
      case 'light': {
        const light = o.kind === 'spot' ? new THREE.SpotLight(o.color, o.intensity * LIGHT, o.range, rad(o.angle), 1, 2) : new THREE.PointLight(o.color, o.intensity * LIGHT, o.range, 2);
        if (light instanceof THREE.SpotLight) { light.position.set(0, 0, 0); light.target.position.set(0, 0, -1); content.add(light.target); }
        content.add(light);
      }
    }
  }
}

export function configureRenderer(r: THREE.WebGLRenderer): void {
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NoToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
}
