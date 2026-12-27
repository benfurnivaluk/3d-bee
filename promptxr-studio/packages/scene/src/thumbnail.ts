import * as THREE from 'three';
import type { Experience } from '@promptxr/schema';
import type { AssetLoader } from './assets.ts';
import { SceneView, configureRenderer } from './view.ts';

let renderer: THREE.WebGLRenderer | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** A picture of the start scene, from just behind where the visitor begins. */
export function renderThumbnail(doc: Experience, loader: AssetLoader, width = 640, height = 400): Promise<Blob> {
  const work = queue.then(async () => {
    if (!renderer) { renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); configureRenderer(renderer); }
    const r = renderer, scene = doc.scenes.find((s) => s.id === doc.startSceneId) ?? doc.scenes[0], view = new SceneView(loader), camera = new THREE.PerspectiveCamera(58, width / height, 0.05, 250);
    view.onError = () => {};
    view.update(doc, scene);
    await view.ready();
    const [x, y, z] = scene.player.position;
    camera.position.set(x, y + 1.75, z);
    camera.rotation.set(-0.1, THREE.MathUtils.degToRad(scene.player.rotationY), 0, 'YXZ');
    r.setSize(width, height, false);
    r.render(view.scene, camera);
    const blob = await new Promise<Blob | null>((done) => r.domElement.toBlob(done, 'image/jpeg', 0.85));
    view.dispose();
    if (!blob) throw new Error('The picture could not be made.');
    return blob;
  });
  queue = work.catch(() => {});
  return work;
}
