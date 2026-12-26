import { useEffect, useMemo, useState } from 'react';
import type { Group } from 'three';
import { fitModel, parseGltf } from '../import/model';
import type { FurnitureItem } from '../model/types';
import { getBlob } from '../store/db';

const models = new Map<string, Promise<Group>>();
function loadModel(id: string) {
  let p = models.get(id);
  if (!p) {
    p = getBlob(id).then((b) => { if (!b) throw new Error('Modell fehlt'); return parseGltf(b.data); });
    p.catch(() => models.delete(id));
    models.set(id, p);
  }
  return p;
}

type Part = { at: [number, number, number]; size: [number, number, number]; tone?: number; round?: boolean };

/** Einfache Körper für Möbel ohne eigenes 3D-Modell. Boden bei y = 0, Vorderseite nach +z. */
function parts({ type, width: w, depth: d, height: h }: FurnitureItem): Part[] {
  const legs = (top: number, t = 0.05): Part[] => [-1, 1].flatMap((x) => [-1, 1].map((z): Part =>
    ({ at: [x * (w / 2 - t), top / 2, z * (d / 2 - t)], size: [t, top, t], tone: -0.25 })));
  switch (type) {
    case 'sofa': case 'armchair': {
      const arm = Math.min(0.18, w * 0.15), back = d * 0.25, seat = h * 0.5;
      return [
        { at: [0, seat / 2, 0], size: [w, seat, d] },
        { at: [0, h / 2, -d / 2 + back / 2], size: [w, h, back], tone: -0.06 },
        ...[-1, 1].map((s): Part => ({ at: [s * (w / 2 - arm / 2), h * 0.35, 0], size: [arm, h * 0.7, d], tone: -0.06 })),
      ];
    }
    case 'bed': return [
      { at: [0, h * 0.3, 0], size: [w, h * 0.6, d], tone: -0.2 },
      { at: [0, h * 0.72, 0.03], size: [w * 0.96, h * 0.3, d * 0.96], tone: 0.35 },
      { at: [0, h / 2, -d / 2 + 0.03], size: [w, h, 0.06], tone: -0.2 },
      { at: [0, h * 0.92, -d / 2 + 0.3], size: [w * 0.8, h * 0.16, 0.35], tone: 0.5 },
    ];
    case 'table': case 'desk': case 'coffeetable': return [{ at: [0, h - 0.02, 0], size: [w, 0.04, d] }, ...legs(h - 0.04)];
    case 'chair': return [
      { at: [0, h * 0.5, 0], size: [w, 0.05, d] }, { at: [0, h * 0.75, -d / 2 + 0.02], size: [w, h * 0.5, 0.04] }, ...legs(h * 0.48, 0.035),
    ];
    case 'tv': return [
      { at: [0, h * 0.18, 0], size: [w, h * 0.36, d] },
      { at: [0, h * 0.7, -d * 0.2], size: [w * 0.8, h * 0.6, 0.04], tone: -0.75 },
    ];
    case 'wardrobe': case 'shelf': case 'dresser': {
      const n = Math.max(1, Math.round(w / 0.5));
      return [
        { at: [0, h / 2, -0.01], size: [w, h, d - 0.02], tone: -0.15 },
        ...Array.from({ length: n }, (_, i): Part => ({ at: [-w / 2 + (w * (i + 0.5)) / n, h / 2, d / 2 - 0.01], size: [w / n - 0.012, h - 0.03, 0.02] })),
      ];
    }
    case 'plant': return [
      { at: [0, h * 0.12, 0], size: [w * 0.6, h * 0.24, d * 0.6], tone: -0.3, round: true },
      { at: [0, h * 0.62, 0], size: [w, h * 0.76, d], round: true },
    ];
    case 'lamp': return [
      { at: [0, 0.015, 0], size: [w * 0.7, 0.03, d * 0.7], tone: -0.4, round: true },
      { at: [0, h * 0.45, 0], size: [0.03, h * 0.9, 0.03], tone: -0.4, round: true },
      { at: [0, h * 0.88, 0], size: [w, h * 0.24, d], tone: 0.3, round: true },
    ];
    default: return [{ at: [0, h / 2, 0], size: [w, h, d] }];
  }
}

function shade(hex: string, tone = 0) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(tone < 0 ? v * (1 + tone) : v + (255 - v) * tone);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export function FurnitureBody({ item }: { item: FurnitureItem }) {
  const [model, setModel] = useState<{ id: string; group: Group } | null>(null);
  const { modelId } = item;
  useEffect(() => {
    if (!modelId) return;
    let on = true;
    loadModel(modelId).then((group) => on && setModel({ id: modelId, group }), (e) => console.error(e));
    return () => { on = false; };
  }, [modelId]);
  const source = model && model.id === modelId ? model.group : null;
  const { width, depth, height, modelTurn, modelTilt } = item;
  const fitted = useMemo(
    () => source && fitModel(source, { width, depth, height }, modelTurn, modelTilt),
    [source, width, depth, height, modelTurn, modelTilt],
  );
  if (fitted) return <primitive object={fitted} />;
  return (
    <>
      {parts(item).map((p, i) => (
        <mesh key={i} position={p.at} scale={p.size} castShadow receiveShadow>
          {p.round ? <cylinderGeometry args={[0.5, 0.5, 1, 24]} /> : <boxGeometry />}
          <meshStandardMaterial color={shade(item.color, p.tone)} roughness={0.85} transparent={!!modelId} opacity={modelId ? 0.4 : 1} />
        </mesh>
      ))}
    </>
  );
}
