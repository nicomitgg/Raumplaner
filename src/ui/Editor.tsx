import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { newId, TYPE_INFO, type FurnitureItem } from '../model/types';
import { bounds } from '../model/geometry';
import PlanView from '../plan/PlanView';
import { putBlob } from '../store/db';
import { useRoom, useStore, type Tab } from '../store/useStore';
import { FurnitureDialog } from './FurnitureDialog';
import { Inspector } from './Inspector';
import { ColorPanel, FurniturePanel, IdeasPanel, PlanPanel } from './Panels';
import { ShareDialog } from './ShareDialog';

const Scene3D = lazy(() => import('../scene/Scene3D'));
const TABS: [Tab, string][] = [['plan', 'Grundriss'], ['furniture', 'Möbel'], ['colors', 'Farben'], ['ideas', 'Vorschläge']];

export function Editor() {
  const { project, view, tab, tool, past, future, set, undo, redo, close, editRoom, editProject, say } = useStore();
  const room = useRoom();
  const [draft, setDraft] = useState<{ item: FurnitureItem; isNew: boolean } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [work, setWork] = useState('');

  const busy = useCallback(async <T,>(label: string, fn: () => Promise<T>) => {
    setWork(label);
    try { return await fn(); } catch (e) {
      console.error(e);
      say(e instanceof Error ? e.message : 'Das hat nicht geklappt.', true);
      return undefined;
    } finally { setWork(''); }
  }, [say]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input,select,dialog')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo, redo]);

  const importModel = (file: File) => busy('Modell wird geladen', async () => {
    if (!/\.(glb|gltf)$/i.test(file.name)) throw new Error('Bitte eine GLB- oder GLTF-Datei wählen.');
    const [{ modelSize, parseGltf }, { optimizeGlb }] = await Promise.all([import('../import/model'), import('../import/optimize')]);
    const raw = await file.arrayBuffer();
    const size = modelSize(await parseGltf(raw));
    const data = await optimizeGlb(raw), modelId = newId();
    await putBlob(modelId, { data, mime: 'model/gltf-binary' });
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80);
    setDraft({ isNew: true, item: { id: newId(), name, type: 'other', ...size, color: '#b9a88f', modelId, modelTurn: 0, modelTilt: 0 } });
  });
  const placeholder = () => {
    const [width, depth, height] = TYPE_INFO.sofa.size;
    setDraft({ isNew: true, item: { id: newId(), name: TYPE_INFO.sofa.label, type: 'sofa', width, depth, height, color: '#6f8a78', modelTurn: 0, modelTilt: 0 } });
  };
  const edit = (id: string) => { const item = project!.furniture.find((f) => f.id === id); if (item) setDraft({ item, isNew: false }); };
  const save = (f: FurnitureItem) => {
    if (draft!.isNew) {
      const b = bounds(room.walls), id = newId();
      editRoom((r, p) => {
        p.furniture.push(f);
        r.placed.push({ id, itemId: f.id, x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, rot: 0, locked: false });
      });
      set({ selection: { kind: 'placed', id } });
    } else editProject((p) => { p.furniture = p.furniture.map((x) => (x.id === f.id ? f : x)); });
    setDraft(null);
  };
  const remove = (id: string) => {
    editProject((p) => {
      p.furniture = p.furniture.filter((f) => f.id !== id);
      for (const r of p.rooms) r.placed = r.placed.filter((x) => x.itemId !== id);
    });
    set({ selection: null });
    setDraft(null);
  };

  return (
    <div className="editor">
      <nav className="top">
        <button className="icon" aria-label="Zur Übersicht" onClick={() => void close()}>‹</button>
        <select aria-label="Raum wählen" value={room.id} onChange={(e) => set({ roomId: e.target.value })}>
          {project!.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Ansicht">
          <button aria-pressed={view === '2d'} onClick={() => set({ view: '2d' })}>2D</button>
          <button aria-pressed={view === '3d'} onClick={() => set({ view: '3d', tool: 'select' })}>3D</button>
        </div>
        <span className="grow" />
        <button className="icon" aria-label="Rückgängig" disabled={!past.length} onClick={undo}>↶</button>
        <button className="icon" aria-label="Wiederholen" disabled={!future.length} onClick={redo}>↷</button>
        <button className="share" aria-label="Teilen" onClick={() => setSharing(true)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>Teilen</span>
        </button>
      </nav>
      <main>{view === '2d' ? <PlanView /> : <Suspense fallback={<p className="loading">3D-Ansicht lädt …</p>}><Scene3D /></Suspense>}</main>
      {tool === 'select' && (
        <aside>
          <div className="tabs" role="tablist">
            {TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => set({ tab: t, preview: null })}>{l}</button>)}
          </div>
          <div className="panel">
            <Inspector onEditItem={edit} />
            {tab === 'plan' && <PlanPanel busy={busy} />}
            {tab === 'furniture' && <FurniturePanel onEdit={edit} onNew={placeholder} onImport={importModel} />}
            {tab === 'colors' && <ColorPanel />}
            {tab === 'ideas' && <IdeasPanel />}
          </div>
        </aside>
      )}
      {draft && <FurnitureDialog key={draft.item.id} initial={draft.item} isNew={draft.isNew} onSave={save} onClose={() => setDraft(null)} onDelete={draft.isNew ? undefined : () => remove(draft.item.id)} />}
      {sharing && <ShareDialog onClose={() => setSharing(false)} />}
      {work && <div className="busy" role="status">{work} …</div>}
    </div>
  );
}
