import { checkRoom, ISSUE_LABELS } from '../arrange/rules';
import { newOpening } from '../model/create';
import { alignToWall, clamp, resizeWall, selfIntersects, signedArea, wallGeos } from '../model/geometry';
import { newId, OPENING_LABELS, type Opening, type Placed } from '../model/types';
import { itemMap, useRoom, useStore } from '../store/useStore';
import { ColorPicker, NumberField } from './controls';

export function Inspector({ onEditItem }: { onEditItem: (id: string) => void }) {
  const { selection, set, editRoom, endDrag, say, project, preview } = useStore();
  const room = useRoom();
  if (!selection || preview) return null;
  const close = <button className="icon" aria-label="Auswahl aufheben" onClick={() => set({ selection: null })}>✕</button>;

  if (selection.kind === 'wall') {
    const g = wallGeos(room.walls).find((x) => x.wall.id === selection.id);
    if (!g) return null;
    const put = (kind: Opening['kind']) => {
      const o = newOpening(kind, g.wall.id, g.length);
      editRoom((r) => { r.openings.push(o); });
      set({ selection: { kind: 'opening', id: o.id } });
    };
    return (
      <section className="inspector">
        <header><h2>Wand {g.index + 1}</h2>{close}</header>
        <div className="row">
          <NumberField label="Länge (cm)" value={g.length} min={0.2} max={50} onChange={(v) => {
            const next = resizeWall(room.walls, g.index, v);
            if (selfIntersects(next) || signedArea(next) < 0.2) { say('Mit dieser Länge würden sich Wände kreuzen.', true); return; }
            editRoom((r) => { r.walls = next; });
          }} />
        </div>
        <div className="row">{(['door', 'window', 'passage'] as const).map((k) => <button key={k} onClick={() => put(k)}>+ {OPENING_LABELS[k]}</button>)}</div>
        <ColorPicker value={g.wall.color} onDone={endDrag} onChange={(c, drag) => editRoom((r) => { r.walls[g.index].color = c; }, drag)} />
        <div className="row">
          <button onClick={() => editRoom((r) => { r.walls.forEach((w) => { w.color = g.wall.color; }); })}>Farbe für alle Wände</button>
          <button onClick={() => editRoom((r) => {
            const id = newId(), half = g.length / 2;
            r.walls.splice(g.index + 1, 0, { id, color: g.wall.color, x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 });
            for (const o of r.openings) if (o.wallId === g.wall.id && o.offset + o.width / 2 > half) { o.wallId = id; o.offset = Math.max(0, o.offset - half); }
          })}>Ecke einfügen</button>
          <button disabled={room.walls.length < 4} onClick={() => {
            const next = room.walls.filter((w) => w.id !== g.wall.id);
            if (selfIntersects(next) || signedArea(next) < 0.2) { say('Ohne diese Ecke wäre der Raum ungültig.', true); return; }
            editRoom((r) => { r.walls = next; });
            set({ selection: null });
          }}>Anfangsecke löschen</button>
        </div>
      </section>
    );
  }

  if (selection.kind === 'opening') {
    const o = room.openings.find((x) => x.id === selection.id);
    const g = o && wallGeos(room.walls).find((x) => x.wall.id === o.wallId);
    if (!o || !g) return null;
    const upd = (p: Partial<Opening>) => editRoom((r) => { Object.assign(r.openings.find((x) => x.id === o.id)!, p); });
    return (
      <section className="inspector">
        <header><h2>{OPENING_LABELS[o.kind]}</h2>{close}</header>
        <div className="row">
          <NumberField label="Breite (cm)" value={o.width} min={0.2} max={g.length} onChange={(v) => upd({ width: v, offset: clamp(o.offset, 0, g.length - v) })} />
          <NumberField label="Höhe (cm)" value={o.height} min={0.2} max={room.height} onChange={(height) => upd({ height })} />
          {o.kind === 'window' && <NumberField label="Brüstung (cm)" value={o.sill} min={0} max={room.height - 0.1} onChange={(sill) => upd({ sill })} />}
          <NumberField label="Abstand Ecke (cm)" value={o.offset} min={0} max={g.length} onChange={(v) => upd({ offset: clamp(v, 0, g.length - o.width) })} />
        </div>
        <div className="row">
          {o.kind === 'door' && <>
            <button onClick={() => upd({ hinge: o.hinge === 'start' ? 'end' : 'start' })}>Anschlag wechseln</button>
            <button onClick={() => upd({ swing: o.swing === 'in' ? 'out' : 'in' })}>Öffnet nach {o.swing === 'in' ? 'innen' : 'außen'}</button>
          </>}
          <button className="danger" onClick={() => { editRoom((r) => { r.openings = r.openings.filter((x) => x.id !== o.id); }); set({ selection: null }); }}>Löschen</button>
        </div>
      </section>
    );
  }

  const p = room.placed.find((x) => x.id === selection.id), items = itemMap(project!), it = p && items.get(p.itemId);
  if (!p || !it) return null;
  const upd = (v: Partial<Placed>) => editRoom((r) => { Object.assign(r.placed.find((x) => x.id === p.id)!, v); });
  const issues = checkRoom(room, items).get(p.id);
  const deg = Math.round((((p.rot * 180) / Math.PI) % 360 + 360) % 360);
  return (
    <section className="inspector">
      <header><h2>{it.name}</h2>{close}</header>
      {issues && <p className="warn">{it.name} {issues.map((i) => ISSUE_LABELS[i]).join(', ')}.</p>}
      <div className="row">
        <button onClick={() => upd({ rot: p.rot + Math.PI / 2 })} disabled={p.locked}>90° drehen</button>
        <button onClick={() => upd(alignToWall(room, it, p))} disabled={p.locked}>An die Wand</button>
        <button aria-pressed={p.locked} onClick={() => upd({ locked: !p.locked })}>{p.locked ? 'Fixiert' : 'Fixieren'}</button>
        <button onClick={() => onEditItem(it.id)}>Maße</button>
        <button className="danger" onClick={() => { editRoom((r) => { r.placed = r.placed.filter((x) => x.id !== p.id); }); set({ selection: null }); }}>Entfernen</button>
      </div>
      <label className="slider"><span>Drehung {deg}°</span>
        <input type="range" min={0} max={359} step={1} value={deg} disabled={p.locked}
          onChange={(e) => editRoom((r) => { r.placed.find((x) => x.id === p.id)!.rot = (Number(e.target.value) * Math.PI) / 180; }, true)}
          onPointerUp={endDrag} onKeyUp={endDrag} />
      </label>
    </section>
  );
}
