import * as THREE from 'three';
import type { FloorKind } from '../model/types';
import { rng } from '../arrange/arrange';

const cache = new Map<FloorKind, THREE.CanvasTexture>();
const WOOD: Partial<Record<FloorKind, [number, number, number]>> = { oak: [35, 42, 66], walnut: [24, 35, 38], grey: [40, 6, 64] };

/** Zeichnet einen kachelbaren Bodenbelag; eine Kachel entspricht 2 m. */
export function floorTexture(kind: FloorKind): THREE.CanvasTexture {
  const hit = cache.get(kind);
  if (hit) return hit;
  const N = 1024, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!, rand = rng(7);
  const wood = WOOD[kind];
  if (wood) {
    const rows = 12, h = N / rows;
    for (let r = 0; r < rows; r++) {
      const shift = ((r * 5) % 12) / 12 * N;
      for (let k = 0; k < 2; k++) {
        const x = (shift + (k * N) / 2) % N, l = wood[2] + (rand() - 0.5) * 9;
        for (const dx of [0, -N]) {
          g.fillStyle = `hsl(${wood[0]} ${wood[1]}% ${l}%)`;
          g.fillRect(x + dx, r * h, N / 2, h);
          g.fillStyle = `hsl(${wood[0]} ${wood[1]}% ${l - 14}%)`;
          g.fillRect(x + dx, r * h, 2, h);
        }
      }
      g.fillStyle = `hsl(${wood[0]} ${wood[1]}% ${wood[2] - 14}%)`;
      g.fillRect(0, r * h, N, 1.5);
      for (let i = 0; i < 9; i++) {
        g.fillStyle = `hsl(${wood[0]} ${wood[1]}% ${wood[2] - 10}% / .16)`;
        g.fillRect(0, r * h + rand() * h, N, 1);
      }
    }
  } else if (kind === 'tiles') {
    g.fillStyle = '#b9b8b2'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = `hsl(45 8% ${86 + rand() * 4}%)`; g.fillRect(i * 256 + 2, j * 256 + 2, 252, 252);
    }
  } else {
    g.fillStyle = kind === 'carpet' ? '#b4ab9b' : '#a5a6a3'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.06)';
      const s = kind === 'carpet' ? 2 : 1 + rand() * 5;
      g.fillRect(rand() * N, rand() * N, s, s);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.5, 0.5);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(kind, t);
  return t;
}
