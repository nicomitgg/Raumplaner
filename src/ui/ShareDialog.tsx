import { useEffect, useState } from 'react';
import { pack, usedBlobIds, withoutPhotos } from '../share/bundle';
import { createShare, deleteShare, type ShareInfo } from '../share/client';
import { getBlobs, listShares, removeShare, saveShare } from '../store/db';
import { useStore } from '../store/useStore';
import { Dialog } from './controls';

export function ShareDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project!);
  const say = useStore((s) => s.say);
  const [photos, setPhotos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [links, setLinks] = useState<ShareInfo[]>([]);
  useEffect(() => { void listShares(project.id).then(setLinks); }, [project.id]);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const create = () => guard(async () => {
    const p = photos ? project : withoutPhotos(project);
    const s = await createShare(p, await getBlobs(usedBlobIds(p)));
    await saveShare(s);
    setLinks((l) => [s, ...l]);
  });
  const file = () => guard(async () => {
    const zip = await pack(project, await getBlobs(usedBlobIds(project)));
    const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${project.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'Projekt'}.raumplaner`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); say('Link kopiert.'); } catch { setError('Kopieren nicht erlaubt. Bitte den Link markieren und kopieren.'); }
  };
  return (
    <Dialog title="Teilen" onClose={onClose}>
      <p>Wer den Link hat, bekommt eine eigene Kopie. Spätere Änderungen werden nicht übertragen.</p>
      <label className="check"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} /> Grundriss-Vorlagen mitsenden</label>
      <button className="primary" disabled={busy} onClick={create}>{busy ? 'Bitte warten …' : 'Link erstellen'}</button>
      {error && <p className="warn" role="alert">{error}</p>}
      {links.map((l) => (
        <div className="link" key={l.id}>
          <input readOnly value={l.url} aria-label="Link" onFocus={(e) => e.target.select()} />
          <small>Gültig bis {new Date(l.expiresAt).toLocaleDateString('de-DE')}</small>
          <div className="row">
            {'share' in navigator && <button onClick={() => void navigator.share({ title: l.projectName, url: l.url }).catch(() => {})}>Senden</button>}
            <button onClick={() => void copy(l.url)}>Kopieren</button>
            <button className="danger" disabled={busy} onClick={() => guard(async () => { await deleteShare(l); await removeShare(l.id); setLinks((x) => x.filter((y) => y.id !== l.id)); })}>Link löschen</button>
          </div>
        </div>
      ))}
      <p className="note">Das Projekt wird vor dem Hochladen auf deinem Gerät verschlüsselt. Den Schlüssel enthält nur der Link.</p>
      <h3>Sicherung</h3>
      <p className="note">Speichere ab und zu eine Projektdatei: iOS kann Browserdaten löschen.</p>
      <button disabled={busy} onClick={file}>Projektdatei speichern</button>
    </Dialog>
  );
}
