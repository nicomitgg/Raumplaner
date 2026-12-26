import { openDB, type DBSchema } from 'idb';
import { projectSchema, type Project } from '../model/types';
import { usedBlobIds, type BlobMap, type StoredBlob } from '../share/bundle';
import type { ShareInfo } from '../share/client';

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
  blobs: { key: string; value: StoredBlob };
  shares: { key: string; value: ShareInfo };
}

const db = openDB<Schema>('raumplaner', 1, {
  upgrade(d) {
    d.createObjectStore('projects', { keyPath: 'id' });
    d.createObjectStore('blobs');
    d.createObjectStore('shares', { keyPath: 'id' });
  },
});

export async function listProjects() {
  return (await (await db).getAll('projects')).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function loadProject(id: string) {
  const p = await (await db).get('projects', id);
  return p && projectSchema.parse(p);
}
export const saveProject = async (p: Project) => { await (await db).put('projects', p); };

export const putBlob = async (id: string, b: StoredBlob) => { await (await db).put('blobs', b, id); };
export const getBlob = async (id: string) => (await db).get('blobs', id);
export async function getBlobs(ids: string[]): Promise<BlobMap> {
  const out: BlobMap = new Map();
  for (const id of ids) { const b = await getBlob(id); if (b) out.set(id, b); }
  return out;
}

/** Entfernt Modelle und Bilder, die kein gespeichertes Projekt mehr verwendet. Nur auf der Startseite aufrufen. */
export async function collectGarbage() {
  const d = await db;
  const used = new Set((await d.getAll('projects')).flatMap(usedBlobIds));
  for (const id of await d.getAllKeys('blobs')) if (!used.has(id)) await d.delete('blobs', id);
}
export const deleteProject = async (id: string) => { await (await db).delete('projects', id); };

export const listShares = async (projectId: string) =>
  (await (await db).getAll('shares')).filter((s) => s.projectId === projectId && s.expiresAt > Date.now());
export const saveShare = async (s: ShareInfo) => { await (await db).put('shares', s); };
export const removeShare = async (id: string) => { await (await db).delete('shares', id); };
