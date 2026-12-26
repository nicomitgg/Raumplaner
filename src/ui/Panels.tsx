import { useEffect, useRef, useState } from 'react';
import type { ArrangeResult } from '../arrange/arrange';
import { rectRoom } from '../model/create';
import { bounds, wallGeos } from '../model/geometry';
import { FLOOR_LABELS, FLOORS, newId, type FurnitureItem } from '../model/types';
import { MiniPlan } from '../plan/RoomShape';
import { floorTexture } from '../scene/textures';
import { putBlob } from '../store/db';
import { itemMap, useRoom, useStore } from '../store/useStore';
import { ColorPicker, FileButton, NumberField, TextField } from './controls';

/** Verkleinert Fotos auf höchstens 2400 px; dreht sie dabei gemäß EXIF. */
async function readPhoto(file: File) {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('Dieses Bild kann nicht gelesen werden. Bitte als JPG oder PNG laden.'); }
  const f = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Das Bild konnte nicht verarbeitet werden.');
  return { blob, width: c.width, height: c.height };
}

export function PlanPanel({ busy }: { busy: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined> }) {
  const room = useRoom();
  const rooms = useStore((s) => s.project!.rooms.length);
  const { editRoom, editProject, endDrag, set, say } = useStore.getState();
  const bg = room.background;
  const [warnings, setWarnings] = useState<string[]>([]);

  const photo = (file: File) => busy('Foto wird geladen', async () => {
    const { blob, width, height } = await readPhoto(file);
    const blobId = newId();
    await putBlob(blobId, { data: await blob.arrayBuffer(), mime: 'image/jpeg' });
    editRoom((r) => { r.background = { blobId, pxWidth: width, pxHeight: height, metersPerPx: 8 / Math.max(width, height), x: 0, y: 0, rot: 0, opacity: 0.5, calibrated: false }; });
    set({ view: '2d', tool: 'calibrate', selection: null });
  });

  const scan = (file: File) => busy('Scan wird gelesen', async () => {
    const { importScan } = await import('../import/scan');
    const res = await importScan(file);
    const first = res.rooms[0].room;
    if (res.topView) {
      const blobId = newId();
      await putBlob(blobId, { data: await res.topView.image.arrayBuffer(), mime: 'image/jpeg' });
      first.background = { blobId, ...res.topView.background };
    }
    editProject((p) => { p.rooms.push(...res.rooms.map((r) => r.room)); p.furniture.push(...res.furniture); });
    set({ roomId: first.id, view: res.topView ? '2d' : '3d' });
    if (res.topView) set({ tool: 'draw' });
    setWarnings(res.rooms.flatMap((r) => r.warnings));
    say(res.topView ? 'Draufsicht erstellt. Zeichne jetzt die Raumecken nach.'
      : `${res.rooms.length > 1 ? `${res.rooms.length} Räume` : 'Raum'} erkannt, mit ${res.rooms.reduce((n, r) => n + r.room.openings.length, 0)} Öffnungen. Bitte kurz prüfen.`);
  });

  return (
    <>
      <div className="row">
        <TextField label="Raum" value={room.name} onChange={(name) => editRoom((r) => { r.name = name; })} />
        <NumberField label="Raumhöhe (cm)" value={room.height} min={1.5} max={20} onChange={(v) => editRoom((r) => { r.height = v; })} />
      </div>
      <h3>Grundriss übernehmen</h3>
      <div className="row">
        <FileButton onFile={photo} accept="image/*">Foto als Vorlage</FileButton>
        <FileButton onFile={scan}>Scan importieren</FileButton>
      </div>
      {warnings.length > 0 && <div className="warn">{warnings.map((w) => <p key={w}>{w}</p>)}<button onClick={() => setWarnings([])}>Verstanden</button></div>}
      {bg && (
        <>
          <div className="row">
            <button onClick={() => set({ view: '2d', tool: 'calibrate', selection: null })}>Maßstab setzen</button>
            <button onClick={() => set({ view: '2d', tool: 'draw', selection: null })}>Ecken nachzeichnen</button>
            <button className="danger" onClick={() => editRoom((r) => { delete r.background; })}>Vorlage entfernen</button>
          </div>
          <label className="slider"><span>Deckkraft der Vorlage</span>
            <input type="range" min={0} max={1} step={0.05} value={bg.opacity} onPointerUp={endDrag} onKeyUp={endDrag}
              onChange={(e) => editRoom((r) => { r.background!.opacity = Number(e.target.value); }, true)} />
          </label>
        </>
      )}
      <h3>Wände</h3>
      <p className="note">Wand antippen, um Länge, Türen und Fenster zu bearbeiten.</p>
      <div className="row">
        {wallGeos(room.walls).map((g) => (
          <button key={g.wall.id} onClick={() => set({ selection: { kind: 'wall', id: g.wall.id } })}>Wand {g.index + 1}: {Math.round(g.length * 100)} cm</button>
        ))}
      </div>
      <h3>Räume</h3>
      <div className="row">
        <button onClick={() => { const r = rectRoom(`Raum ${rooms + 1}`, 4, 3.5); editProject((p) => { p.rooms.push(r); }); set({ roomId: r.id }); }}>Raum hinzufügen</button>
        <button className="danger" disabled={rooms < 2} onClick={() => {
          editProject((p) => { p.rooms = p.rooms.filter((r) => r.id !== room.id); });
          set({ roomId: useStore.getState().project!.rooms[0].id });
          say(`„${room.name}“ gelöscht. Mit Rückgängig holst du den Raum zurück.`);
        }}>Diesen Raum löschen</button>
      </div>
    </>
  );
}

export function FurniturePanel({ onEdit, onNew, onImport }: { onEdit: (id: string) => void; onNew: () => void; onImport: (f: File) => void }) {
  const room = useRoom();
  const furniture = useStore((s) => s.project!.furniture);
  const { editRoom, set } = useStore.getState();
  const place = (it: FurnitureItem) => {
    const b = bounds(room.walls), id = newId();
    editRoom((r) => { r.placed.push({ id, itemId: it.id, x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, rot: 0, locked: false }); });
    set({ selection: { kind: 'placed', id } });
  };
  return (
    <>
      <div className="row">
        <FileButton className="primary" onFile={onImport}>3D-Modell importieren</FileButton>
        <button onClick={onNew}>Platzhalter anlegen</button>
      </div>
      {!furniture.length && <p className="note">Noch keine Möbel. Importiere eine GLB-Datei, zum Beispiel einen Möbelscan aus Polycam, oder lege einen Platzhalter mit Maßen an.</p>}
      <ul className="list">
        {furniture.map((f) => (
          <li key={f.id}>
            <i style={{ background: f.color }} />
            <div><b>{f.name}</b><small>{[f.width, f.depth, f.height].map((v) => Math.round(v * 100)).join(' × ')} cm, {room.placed.filter((p) => p.itemId === f.id).length}× im Raum</small></div>
            <button onClick={() => onEdit(f.id)} aria-label={`${f.name} bearbeiten`}>Bearbeiten</button>
            <button onClick={() => place(f)} aria-label={`${f.name} hinstellen`}>Hinstellen</button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ColorPanel() {
  const room = useRoom();
  const { editRoom, endDrag, selection } = useStore();
  const same = room.walls.every((w) => w.color === room.walls[0].color);
  return (
    <>
      <h3>Alle Wände streichen</h3>
      <ColorPicker value={same ? room.walls[0].color : '#000000'} onDone={endDrag}
        onChange={(c, drag) => editRoom((r) => { r.walls.forEach((w) => { w.color = c; }); }, drag)} />
      {selection?.kind !== 'wall' && <p className="note">Für eine einzelne Wand tippe sie im Raum an.</p>}
      <h3>Boden</h3>
      <div className="floors">
        {FLOORS.map((f) => (
          <button key={f} aria-pressed={room.floor === f} onClick={() => editRoom((r) => { r.floor = f; })}>
            <span style={{ backgroundImage: `url(${(floorTexture(f).image as HTMLCanvasElement).toDataURL('image/jpeg', 0.5)})` }} />{FLOOR_LABELS[f]}
          </button>
        ))}
      </div>
    </>
  );
}

export function IdeasPanel() {
  const room = useRoom();
  const project = useStore((s) => s.project!);
  const preview = useStore((s) => s.preview);
  const { set, editRoom, say } = useStore.getState();
  const [state, setState] = useState<{ room: typeof room; result: ArrangeResult } | 'busy' | null>(null);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => { worker.current?.terminate(); useStore.getState().set({ preview: null }); }, []);
  useEffect(() => { worker.current?.terminate(); setState(null); }, [room.id]);

  const run = () => {
    worker.current?.terminate();
    set({ preview: null, selection: null });
    setState('busy');
    const w = new Worker(new URL('../arrange/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<ArrangeResult>) => {
      w.terminate();
      setState({ room, result: e.data });
      if (e.data.variants[0]) set({ preview: e.data.variants[0].placed });
    };
    w.onerror = () => { setState(null); say('Die Vorschläge konnten nicht berechnet werden.', true); };
    w.postMessage({ room, items: project.furniture, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  };
  const items = itemMap(project), loose = room.placed.filter((p) => !p.locked).length;
  const res = state && state !== 'busy' ? state : null;
  const stale = res && res.room !== room;
  return (
    <>
      <button className="primary big" disabled={!loose || state === 'busy'} onClick={run}>
        {state === 'busy' ? 'Vorschläge werden berechnet …' : res ? 'Neu mischen' : 'Raum neu anordnen'}
      </button>
      {!room.placed.length && <p className="note">Stelle zuerst Möbel in den Raum.</p>}
      {room.placed.length > 0 && !res && <p className="note">Türen, Durchgänge und Fenster bleiben frei. Fixierte Möbel ({room.placed.length - loose}) bleiben stehen.</p>}
      {res && !res.result.variants.length && (
        <p className="warn">{res.result.blocked.length ? `Es gibt keine Anordnung, in der alles passt. Am schwierigsten: ${res.result.blocked.join(' und ')}. Entferne ein Möbel oder löse eine Fixierung.` : 'Es gibt keine deutlich andere Anordnung als die jetzige.'}</p>
      )}
      {res && !stale && res.result.variants.length > 0 && (
        <>
          <div className="variants">
            {res.result.variants.map((v, i) => (
              <button key={i} aria-pressed={preview === v.placed} onClick={() => set({ preview: v.placed })}>
                <MiniPlan room={room} placed={v.placed} items={items} />
                <b>Vorschlag {i + 1} <em>{v.score}/100</em></b>
                <small>{v.notes.join(' · ')}</small>
              </button>
            ))}
          </div>
          {preview && (
            <div className="row sticky">
              <button className="primary" onClick={() => { const next = preview; editRoom((r) => { r.placed = next; }); setState(null); say('Anordnung übernommen.'); }}>Übernehmen</button>
              <button onClick={() => set({ preview: null })}>Bisherige zeigen</button>
            </div>
          )}
        </>
      )}
    </>
  );
}
