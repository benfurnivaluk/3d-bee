import * as THREE from 'three';
import type { Asset, Experience } from '@promptxr/schema';
import type { AssetLoader } from './assets.ts';
import { SceneView, configureRenderer } from './view.ts';

let renderer: THREE.WebGLRenderer | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** One picture at a time, with one shared drawing context. */
function enqueue<T>(work: (r: THREE.WebGLRenderer) => Promise<T>): Promise<T> {
  const p = queue.then(() => {
    if (!renderer) { renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); configureRenderer(renderer); }
    return work(renderer);
  });
  queue = p.catch(() => {});
  return p;
}
async function shoot(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): Promise<Blob> {
  r.setSize(width, height, false);
  r.render(scene, camera);
  const blob = await new Promise<Blob | null>((done) => r.domElement.toBlob(done, 'image/jpeg', 0.85));
  if (!blob) throw new Error('The picture could not be made.');
  return blob;
}

/** A picture of the start scene, from just behind where the visitor begins. */
export function renderThumbnail(doc: Experience, loader: AssetLoader, width = 640, height = 400): Promise<Blob> {
  return enqueue(async (r) => {
    const scene = doc.scenes.find((s) => s.id === doc.startSceneId) ?? doc.scenes[0], view = new SceneView(loader), camera = new THREE.PerspectiveCamera(58, width / height, 0.05, 250);
    view.onError = () => {};
    view.update(doc, scene);
    await view.ready();
    const [x, y, z] = scene.player.position;
    camera.position.set(x, y + 1.75, z);
    camera.rotation.set(-0.1, THREE.MathUtils.degToRad(scene.player.rotationY), 0, 'YXZ');
    const blob = await shoot(r, view.scene, camera, width, height);
    view.dispose();
    return blob;
  });
}

/** A small picture of one 3D model for the asset list. */
export function renderAsset(asset: Asset, loader: AssetLoader, size = 180): Promise<Blob> {
  return enqueue(async (r) => {
    const { scene: model } = await loader.model(asset), scene = new THREE.Scene(), box = new THREE.Box3().setFromObject(model), radius = Math.max(0.01, box.getSize(new THREE.Vector3()).length() / 2), centre = box.getCenter(new THREE.Vector3());
    scene.background = new THREE.Color('#e9edf0');
    const sun = new THREE.DirectionalLight('#ffffff', 2.4);
    sun.position.set(2, 3, 4);
    scene.add(model, sun, new THREE.AmbientLight('#ffffff', 1.6));
    const camera = new THREE.PerspectiveCamera(30, 1, radius / 50, radius * 20);
    camera.position.copy(centre).add(new THREE.Vector3(0.45, 0.35, 1).normalize().multiplyScalar(radius / Math.sin(THREE.MathUtils.degToRad(15)) * 0.95));
    camera.lookAt(centre);
    return shoot(r, scene, camera, size, size);
  });
}
