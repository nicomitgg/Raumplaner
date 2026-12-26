import { useEffect, useState } from 'react';
import { newProject, rectRoom } from '../model/create';
import { newId, type Project } from '../model/types';
import { unpack, type BlobMap } from '../share/bundle';
import { openShare, parseShareLink } from '../share/client';
import { collectGarbage, deleteProject, getBlob, listProjects, loadProject, putBlob, saveProject } from '../store/db';
import { useStore } from '../store/useStore';
import { Dialog, FileButton, NumberField } from './controls';

export function Home() {
  const { open, say } = useStore();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [name, setName] = useState('Meine Wohnung');
  const [w, setW] = useState(4.5);
  const [d, setD] = useState(3.8);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [incoming, setIncoming] = useState<{ project: Project; blobs: BlobMap } | null>(null);
  const [remove, setRemove] = useState<Project | null>(null);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { console.error(e); say(e instanceof Error ? e.message : 'Das hat nicht geklappt.', true); } finally { setBusy(false); }
  };
  const fetchShare = (s: string) => guard(async () => {
    const p = parseShareLink(s);
    if (!p) throw new Error('Das ist kein gültiger Raumplaner-Link.');
    setIncoming(await openShare(p.id, p.key));
  });
  useEffect(() => {
    void guard(async () => { setProjects(await listProjects()); await collectGarbage(); });
    const read = () => { if (location.hash.startsWith('#/s/')) void fetchShare(location.href); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const clearHash = () => { if (location.hash) history.replaceState(null, '', location.pathname); };
  const start = (p: Project) => guard(async () => {
    await saveProject(p);
    void navigator.storage?.persist?.();
    clearHash();
    open(p);
  });
  /** Übernimmt ein fremdes Projekt immer als neue Kopie. */
  const accept = ({ project, blobs }: { project: Project; blobs: BlobMap }) => guard(async () => {
    for (const [id, b] of blobs) if (!(await getBlob(id))) await putBlob(id, b);
    await start({ ...project, id: newId(), updatedAt: Date.now() });
  });

  return (
    <div className="home">
      <h1>Raumplaner</h1>
      <p>Raum nachbauen, Wände streichen, Möbel umstellen und neue Plätze finden.</p>

      {projects && projects.length > 0 && (
        <section>
          <h2>Deine Projekte</h2>
          <ul className="list">
            {projects.map((p) => (
              <li key={p.id}>
                <div><b>{p.name}</b><small>{p.rooms.length === 1 ? '1 Raum' : `${p.rooms.length} Räume`}, geändert am {new Date(p.updatedAt).toLocaleDateString('de-DE')}</small></div>
                <button className="danger" aria-label={`${p.name} löschen`} onClick={() => setRemove(p)}>Löschen</button>
                <button className="primary" aria-label={`${p.name} öffnen`} onClick={() => guard(async () => { const x = await loadProject(p.id); if (x) open(x); })}>Öffnen</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Neues Projekt</h2>
        <form onSubmit={(e) => { e.preventDefault(); void start(newProject(name.trim() || 'Projekt', rectRoom('Wohnzimmer', w, d))); }}>
          <div className="row">
            <label className="field wide"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
            <NumberField label="Raumbreite (cm)" value={w} min={1} max={50} live onChange={setW} />
            <NumberField label="Raumtiefe (cm)" value={d} min={1} max={50} live onChange={setD} />
          </div>
          <p className="note">Die Maße sind nur der Start. Danach kannst du ein Grundriss-Foto nachzeichnen oder einen Scan importieren.</p>
          <button className="primary" disabled={busy}>Projekt anlegen</button>
        </form>
      </section>

      <section>
        <h2>Projekt übernehmen</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void fetchShare(link); }}>
          <label className="field wide"><span>Geteilter Link</span><input value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" /></label>
          <button disabled={busy || !link}>Link öffnen</button>
        </form>
        <FileButton onFile={(f) => guard(async () => setIncoming(await unpack(new Uint8Array(await f.arrayBuffer()))))}>Projektdatei öffnen</FileButton>
      </section>

      {!matchMedia('(display-mode: standalone)').matches && /iPhone|iPad/.test(navigator.userAgent) && (
        <p className="note">Tipp: In Safari auf „Teilen“ und „Zum Home-Bildschirm“ tippen, dann startet der Raumplaner wie eine App. Projekte aus Safari erscheinen dort nicht automatisch. Übertrage sie per Link.</p>
      )}

      {incoming && (
        <Dialog title="Projekt übernehmen?" onClose={() => { setIncoming(null); clearHash(); }}>
          <p>„{incoming.project.name}“ mit {incoming.project.rooms.length} Raum/Räumen und {incoming.project.furniture.length} Möbeln wird als Kopie auf diesem Gerät gespeichert.</p>
          <div className="row end"><button className="primary" disabled={busy} onClick={() => accept(incoming)}>Kopie speichern</button></div>
        </Dialog>
      )}
      {remove && (
        <Dialog title="Projekt löschen?" onClose={() => setRemove(null)}>
          <p>„{remove.name}“ wird von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen.</p>
          <div className="row end"><button className="danger" onClick={() => guard(async () => { await deleteProject(remove.id); setRemove(null); setProjects(await listProjects()); })}>Endgültig löschen</button></div>
        </Dialog>
      )}
    </div>
  );
}
