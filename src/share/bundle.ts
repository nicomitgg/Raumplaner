import { strFromU8, strToU8, unzip, zip } from 'fflate';
import { projectSchema, type Project } from '../model/types';

export interface StoredBlob { data: ArrayBuffer; mime: string }
export type BlobMap = Map<string, StoredBlob>;

const MAX_UNPACKED = 300_000_000;

export function usedBlobIds(p: Project): string[] {
  return [...new Set([
    ...p.furniture.flatMap((f) => (f.modelId ? [f.modelId] : [])),
    ...p.rooms.flatMap((r) => (r.background ? [r.background.blobId] : [])),
  ])];
}

export const withoutPhotos = (p: Project): Project => ({ ...p, rooms: p.rooms.map(({ background: _, ...r }) => r) });

/** Packt ein Projekt samt Modellen in eine ZIP-Datei (.raumplaner). */
export function pack(project: Project, blobs: BlobMap): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const mimes: Record<string, string> = {};
  for (const id of usedBlobIds(project)) {
    const b = blobs.get(id);
    if (!b) throw new Error('Ein 3D-Modell oder Bild fehlt im Speicher.');
    files[`blobs/${id}`] = new Uint8Array(b.data);
    mimes[id] = b.mime;
  }
  files['project.json'] = strToU8(JSON.stringify({ project, mimes }));
  return new Promise((ok, fail) => zip(files, { level: 6 }, (e, d) => (e ? fail(e) : ok(d))));
}

export async function unpack(bytes: Uint8Array): Promise<{ project: Project; blobs: BlobMap }> {
  let total = 0;
  const files = await new Promise<Record<string, Uint8Array>>((ok, fail) =>
    unzip(bytes, { filter: (f) => (total += f.originalSize) <= MAX_UNPACKED }, (e, d) => (e ? fail(new Error('Die Projektdatei ist beschädigt.')) : ok(d))));
  if (total > MAX_UNPACKED) throw new Error('Die Projektdatei ist zu groß.');
  if (!files['project.json']) throw new Error('Das ist keine Raumplaner-Datei.');
  const raw = JSON.parse(strFromU8(files['project.json'])) as { project: unknown; mimes?: Record<string, string> };
  const parsed = projectSchema.safeParse(raw.project);
  if (!parsed.success) throw new Error('Das Projektformat ist ungültig oder stammt aus einer neueren Version.');
  const blobs: BlobMap = new Map();
  for (const id of usedBlobIds(parsed.data)) {
    const f = files[`blobs/${id}`];
    if (!f) throw new Error('In der Projektdatei fehlt ein 3D-Modell oder Bild.');
    blobs.set(id, { data: f.slice().buffer as ArrayBuffer, mime: raw.mimes?.[id] ?? 'application/octet-stream' });
  }
  return { project: parsed.data, blobs };
}
