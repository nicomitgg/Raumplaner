import type { Project } from '../model/types';
import { pack, unpack, type BlobMap } from './bundle';
import { decrypt, encrypt } from './crypto';

export const MAX_SHARE_BYTES = 24 * 1024 * 1024;
export interface ShareInfo { id: string; url: string; deleteToken: string; projectId: string; projectName: string; expiresAt: number }

export function parseShareLink(link: string): { id: string; key: string } | undefined {
  const m = /#\/s\/([A-Za-z0-9_-]{22})\/([A-Za-z0-9_-]{43})\s*$/.exec(link);
  return m ? { id: m[1], key: m[2] } : undefined;
}

export async function createShare(project: Project, blobs: BlobMap): Promise<ShareInfo> {
  const { bytes, key } = await encrypt(await pack(project, blobs));
  if (bytes.length > MAX_SHARE_BYTES) {
    throw new Error(`Das Projekt ist mit ${Math.round(bytes.length / 1048576)} MB zu groß für einen Link (max. 24 MB). Nutze stattdessen die Projektdatei.`);
  }
  let res: Response;
  try {
    res = await fetch('/api/share', { method: 'POST', body: bytes as BodyInit, headers: { 'Content-Type': 'application/octet-stream' } });
  } catch { throw new Error('Keine Verbindung zum Server. Die Projektdatei funktioniert auch offline.'); }
  const json = res.headers.get('Content-Type')?.includes('json') ? await res.json() as { id: string; deleteToken: string; expiresAt: number; error?: string } : undefined;
  if (!res.ok || !json?.id) throw new Error(json?.error ?? 'Das Teilen per Link ist auf diesem Server nicht eingerichtet.');
  return {
    id: json.id, deleteToken: json.deleteToken, expiresAt: json.expiresAt,
    url: `${location.origin}/#/s/${json.id}/${key}`, projectId: project.id, projectName: project.name,
  };
}

export async function openShare(id: string, key: string) {
  const res = await fetch(`/api/share/${id}`);
  if (res.status === 404) throw new Error('Dieser Link ist abgelaufen oder wurde gelöscht.');
  if (!res.ok || !res.headers.get('Content-Type')?.includes('octet-stream')) throw new Error('Das geteilte Projekt konnte nicht geladen werden.');
  return unpack(await decrypt(new Uint8Array(await res.arrayBuffer()), key));
}

export async function deleteShare(s: ShareInfo) {
  const res = await fetch(`/api/share/${s.id}`, { method: 'DELETE', headers: { 'X-Delete-Token': s.deleteToken } });
  if (!res.ok && res.status !== 404) throw new Error('Der Link konnte nicht gelöscht werden.');
}
