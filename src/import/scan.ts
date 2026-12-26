import * as THREE from 'three';
import { rectRoom } from '../model/create';
import type { Background, FurnitureItem } from '../model/types';
import { parseScan } from './model';
import { importRoomPlan, looksLikeRoomPlan } from './roomplan';
import { roomFromSegments, type ScanRoom, type Segment } from './segments';

export interface ScanResult {
  rooms: ScanRoom[];
  furniture: FurnitureItem[];
  /** Nur bei reinen Mesh-Scans: maßstäbliche Draufsicht zum Nachzeichnen. */
  topView?: { image: Blob; background: Omit<Background, 'blobId'> };
}

const KINDS: [RegExp, Segment['kind']][] = [
  [/door|t(ü|ue)r/i, 'door'], [/window|fenster/i, 'window'], [/opening|durchgang/i, 'passage'], [/wall|wand/i, 'wall'],
];

/** Nächstgelegener sprechender Name am Mesh oder seinen Eltern. */
function kindOf(o: THREE.Object3D): { kind: Segment['kind']; owner: THREE.Object3D } | undefined {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) {
    // Sammelgruppen wie „Walls_grp“ oder „Walls“ beschreiben nicht das einzelne Objekt.
    if (/(walls|doors|windows|openings)(_?grp)?$/i.test(n.name)) return undefined;
    const hit = KINDS.find(([re]) => re.test(n!.name));
    if (hit) return { kind: hit[1], owner: n };
  }
  return undefined;
}

/** Hauptachse der Grundfläche: liefert die Längsausdehnung einer dünnen, senkrechten Platte. */
export function segmentFromPoints(kind: Segment['kind'], pts: THREE.Vector3[]): Segment | undefined {
  if (pts.length < 3) return undefined;
  let mx = 0, mz = 0;
  for (const p of pts) { mx += p.x / pts.length; mz += p.z / pts.length; }
  let xx = 0, zz = 0, xz = 0, bottom = Infinity, top = -Infinity;
  for (const p of pts) {
    const x = p.x - mx, z = p.z - mz;
    xx += x * x; zz += z * z; xz += x * z;
    bottom = Math.min(bottom, p.y); top = Math.max(top, p.y);
  }
  const t = 0.5 * Math.atan2(2 * xz, xx - zz), c = Math.cos(t), s = Math.sin(t);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) {
    const u = (p.x - mx) * c + (p.z - mz) * s, v = -(p.x - mx) * s + (p.z - mz) * c;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  if (u1 - u0 < 0.05 || top - bottom < 0.1) return undefined;
  const v = (v0 + v1) / 2, at = (u: number) => ({ x: mx + u * c - v * s, y: mz + u * s + v * c });
  return { kind, a: at(u0), b: at(u1), bottom, top };
}

export function segmentsFromObject(root: THREE.Object3D): Segment[] {
  root.updateMatrixWorld(true);
  const groups = new Map<THREE.Object3D, { kind: Segment['kind']; pts: THREE.Vector3[] }>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const pos = mesh.isMesh ? mesh.geometry.getAttribute('position') : undefined;
    const k = pos && kindOf(o);
    if (!pos || !k) return;
    const g = groups.get(k.owner) ?? { kind: k.kind, pts: [] };
    for (let i = 0; i < pos.count; i++) g.pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    groups.set(k.owner, g);
  });
  return [...groups.values()].flatMap((g) => segmentFromPoints(g.kind, g.pts) ?? []);
}

/** Rendert den Scan von oben, oberhalb von 1,6 m abgeschnitten, damit keine Decke stört. */
async function renderTopView(root: THREE.Object3D): Promise<NonNullable<ScanResult['topView']>> {
  const box = new THREE.Box3().setFromObject(root, true);
  const size = box.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.x) || Math.max(size.x, size.z) <= 0) throw new Error('Der Scan enthält keine sichtbare Geometrie.');
  if (Math.max(size.x, size.z) > 200) throw new Error('Der Scan ist größer als 200 m. Bitte in Metern exportieren.');
  const pad = 0.2, w = size.x + 2 * pad, d = size.z + 2 * pad;
  const pxPerM = Math.min(200, 2000 / Math.max(w, d));
  const pxWidth = Math.max(1, Math.round(w * pxPerM)), pxHeight = Math.max(1, Math.round(d * pxPerM));
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const cut = Math.min(box.max.y, box.min.y + 1.6) + 0.001;
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0, cut - box.min.y + 0.1);
  cam.position.set(cx, cut, cz);
  cam.up.set(0, 0, -1);
  cam.lookAt(cx, box.min.y - 1, cz);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  const sun = new THREE.DirectionalLight('#ffffff', 1.5);
  sun.position.set(1, 3, 1);
  scene.add(root, new THREE.AmbientLight('#ffffff', 2), sun);
  const sides: [THREE.Material, THREE.Side][] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const x of m ? [m].flat() : []) { sides.push([x, x.side]); x.side = THREE.DoubleSide; }
  });
  const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  try {
    gl.setSize(pxWidth, pxHeight, false);
    gl.render(scene, cam);
    const image = await new Promise<Blob | null>((r) => gl.domElement.toBlob(r, 'image/jpeg', 0.85));
    if (!image) throw new Error('Die Draufsicht konnte nicht erstellt werden.');
    return { image, background: { pxWidth, pxHeight, metersPerPx: w / pxWidth, x: 0, y: 0, rot: 0, opacity: 0.8, calibrated: true } };
  } finally {
    sides.forEach(([m, s]) => { m.side = s; });
    gl.dispose();
    gl.forceContextLoss();
  }
}

export async function importScan(file: File): Promise<ScanResult> {
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Scan';
  if (/\.json$/i.test(file.name)) {
    let json: unknown;
    try { json = JSON.parse(await file.text()); } catch { throw new Error('Die JSON-Datei ist beschädigt.'); }
    if (!looksLikeRoomPlan(json)) throw new Error('Diese JSON-Datei ist kein RoomPlan-Export.');
    return importRoomPlan(json, name);
  }
  if (!/\.(glb|gltf|usdz)$/i.test(file.name)) throw new Error('Unterstützt werden GLB, GLTF, USDZ und RoomPlan-JSON.');
  const root = await parseScan(await file.arrayBuffer(), file.name);
  const segs = segmentsFromObject(root);
  if (segs.filter((s) => s.kind === 'wall').length >= 3) {
    const { room, warnings } = roomFromSegments(name, segs);
    return { rooms: [{ room, warnings }], furniture: [] };
  }
  const topView = await renderTopView(root);
  const { pxWidth, pxHeight, metersPerPx } = topView.background;
  const room = rectRoom(name, Math.max(0.5, pxWidth * metersPerPx - 0.4), Math.max(0.5, pxHeight * metersPerPx - 0.4));
  room.walls = room.walls.map((w) => ({ ...w, x: w.x + 0.2, y: w.y + 0.2 }));
  return {
    rooms: [{ room, warnings: ['Der Scan enthält nur ein Gesamtmodell ohne einzelne Wände. Zeichne den Raum auf der maßstäblichen Draufsicht nach und setze Türen und Fenster selbst.'] }],
    furniture: [], topView,
  };
}
