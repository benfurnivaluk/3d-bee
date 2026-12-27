import * as THREE from 'three';
import { BUTTON, LINE_HEIGHT, buttonWidth, panelLayout } from '@promptxr/schema';

const FONT = '"Open Sans", "Segoe UI", system-ui, sans-serif';
const PAD = 0.06;
const plain = (color: string) => new THREE.MeshBasicMaterial({ color });

/** Text drawn to a texture. Lines are already broken by the shared layout rules. */
export function label(lines: string[], size: number, color: string, at: [number, number, number], left = false): THREE.Mesh {
  const px = lines.length > 24 ? 40 : 64;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  g.font = `${px}px ${FONT}`;
  const width = Math.max(1, ...lines.map((l) => g.measureText(l).width)) + 8;
  canvas.width = Math.min(4096, Math.ceil(width));
  canvas.height = Math.min(4096, Math.ceil(lines.length * px * LINE_HEIGHT));
  g.font = `${px}px ${FONT}`;
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.textAlign = left ? 'left' : 'center';
  lines.forEach((l, i) => g.fillText(l, left ? 2 : canvas.width / 2, (i + 0.5) * px * LINE_HEIGHT));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const w = (canvas.width / px) * size, h = (canvas.height / px) * size;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  mesh.position.set(at[0] + (left ? w / 2 : 0), at[1] - (left ? h / 2 : 0), at[2]);
  return mesh;
}

export function panel(o: { title: string; body: string; width: number; background: string; textColor: string }, textScale: number): THREE.Object3D[] {
  const l = panelLayout(o, textScale);
  const x = -o.width / 2 + PAD;
  return [
    new THREE.Mesh(new THREE.BoxGeometry(o.width, l.height, 0.02), plain(o.background)),
    ...(l.titleLines.length ? [label(l.titleLines, l.titleSize, o.textColor, [x, l.titleTop, 0.013], true)] : []),
    ...(l.lines.length ? [label(l.lines, l.bodySize, o.textColor, [x, l.bodyTop, 0.013], true)] : []),
  ];
}

export function button(o: { label: string; color: string; textColor: string }, textScale: number): THREE.Object3D[] {
  return [
    new THREE.Mesh(new THREE.BoxGeometry(buttonWidth(o.label, textScale), BUTTON.height, BUTTON.depth), new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.5 })),
    label([o.label], BUTTON.fontSize * textScale, o.textColor, [0, 0, BUTTON.depth / 2 + 0.003]),
  ];
}
