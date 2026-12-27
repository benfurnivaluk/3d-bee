import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Asset } from '@promptxr/schema';

/** Loads each file once and shares it between views. */
export class AssetLoader {
  private models = new Map<string, Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] }>>();
  private images = new Map<string, Promise<THREE.Texture>>();
  private readonly gltf = new GLTFLoader();
  private readonly textures = new THREE.TextureLoader();
  readonly base: string;
  /** base is "/files" in the studio and "/api/share/<token>/files" for shared previews. */
  constructor(base = '/files') { this.base = base; }

  url = (a: Asset): string => `${this.base}/${a.uri}`;

  async model(a: Asset): Promise<{ scene: THREE.Object3D; clips: THREE.AnimationClip[] }> {
    let p = this.models.get(a.uri);
    if (!p) {
      p = this.gltf.loadAsync(this.url(a)).then((g) => ({ scene: g.scene, clips: g.animations }));
      p.catch(() => this.models.delete(a.uri));
      this.models.set(a.uri, p);
    }
    const m = await p;
    return { scene: cloneSkinned(m.scene), clips: m.clips };
  }

  async texture(a: Asset, repeat: [number, number] = [1, 1]): Promise<THREE.Texture> {
    let p = this.images.get(a.uri);
    if (!p) {
      p = this.textures.loadAsync(this.url(a));
      p.catch(() => this.images.delete(a.uri));
      this.images.set(a.uri, p);
    }
    const t = (await p).clone();
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.repeat.set(...repeat);
    t.offset.set(0, 1 - repeat[1]); // tiles start at the top edge, as in the headset
    return t;
  }
}
