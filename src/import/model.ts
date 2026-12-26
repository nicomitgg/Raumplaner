import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let loader: GLTFLoader | undefined;
function gltf() {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setDRACOLoader(new DRACOLoader());
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

/** Externe Dateien (.bin, Texturen) können beim Einzelupload nicht nachgeladen werden. */
function assertSelfContained(buf: ArrayBuffer) {
  if (new TextDecoder().decode(buf.slice(0, 4)) === 'glTF') return;
  let json: { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
  try { json = JSON.parse(new TextDecoder().decode(buf)); } catch { throw new Error('Die Datei ist kein gültiges GLB/GLTF.'); }
  const refs = [...(json.buffers ?? []), ...(json.images ?? [])].filter((b) => b.uri && !b.uri.startsWith('data:'));
  if (refs.length) throw new Error('Diese GLTF-Datei verweist auf weitere Dateien. Bitte als einzelne GLB-Datei exportieren.');
}

export async function parseGltf(buf: ArrayBuffer): Promise<THREE.Group> {
  assertSelfContained(buf);
  return (await gltf().parseAsync(buf.slice(0), '')).scene;
}

export async function parseScan(buf: ArrayBuffer, fileName: string): Promise<THREE.Group> {
  if (/\.usdz$/i.test(fileName)) {
    const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js');
    const g = new USDLoader().parse(buf.slice(0)) as THREE.Group;
    g.updateMatrixWorld(true);
    return g;
  }
  const g = await parseGltf(buf);
  g.updateMatrixWorld(true);
  return g;
}

const quarter = (n: number) => (n * Math.PI) / 2;

/** Richtet ein Modell aus: Vorderseite nach +z, auf dem Boden stehend, exakt auf Maß skaliert. */
export function fitModel(
  source: THREE.Object3D, size: { width: number; depth: number; height: number }, turn: number, tilt: number,
): THREE.Group {
  const inner = source.clone(true);
  const turned = new THREE.Group();
  const tilted = new THREE.Group();
  tilted.rotation.x = quarter(tilt);
  turned.rotation.y = quarter(turn);
  tilted.add(inner);
  turned.add(tilted);
  const box = new THREE.Box3().setFromObject(turned, true);
  const dim = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  const root = new THREE.Group(), shift = new THREE.Group();
  shift.position.set(-mid.x, -box.min.y, -mid.z);
  shift.add(turned);
  const s = (want: number, have: number) => (have > 1e-6 ? want / have : 1);
  root.scale.set(s(size.width, dim.x), s(size.height, dim.y), s(size.depth, dim.z));
  root.add(shift);
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

/** Maße des Modells in Metern; offensichtliche Zentimeter- und Millimeter-Dateien werden umgerechnet. */
export function modelSize(g: THREE.Object3D, turn = 0, tilt = 0) {
  const probe = new THREE.Group(), t = new THREE.Group();
  t.rotation.x = quarter(tilt); probe.rotation.y = quarter(turn);
  t.add(g.clone(true)); probe.add(t);
  const d = new THREE.Box3().setFromObject(probe, true).getSize(new THREE.Vector3());
  const max = Math.max(d.x, d.y, d.z);
  if (!Number.isFinite(max) || max <= 0) throw new Error('Das Modell enthält keine sichtbare Geometrie.');
  const f = max > 1000 ? 0.001 : max > 10 ? 0.01 : 1;
  const r = (v: number) => Math.min(10, Math.max(0.01, Math.round(v * f * 100) / 100));
  return { width: r(d.x), height: r(d.y), depth: r(d.z) };
}
