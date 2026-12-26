import { add, footprint, openingZone, wallGeos } from '../model/geometry';
import type { FurnitureItem, Placed, Point, Room } from '../model/types';

export const path = (p: Point[]) => p.map((q, i) => `${i ? 'L' : 'M'}${q.x} ${q.y}`).join('') + 'Z';

export function OpeningMark({ room, id, selected }: { room: Room; id: string; selected?: boolean }) {
  const o = room.openings.find((x) => x.id === id)!;
  const g = wallGeos(room.walls).find((x) => x.wall.id === o.wallId);
  if (!g) return null;
  const a = add(g.a, g.dir, o.offset), b = add(a, g.dir, o.width);
  const c = selected ? 'var(--accent)' : 'var(--ink)';
  const h = o.hinge === 'start' ? a : b, f = o.hinge === 'start' ? b : a, s = o.swing === 'in' ? 1 : -1;
  const tip = add(h, g.normal, o.width * s);
  const sweep = (o.hinge === 'start') === (o.swing === 'in') ? 1 : 0;
  return (
    <g>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fff" strokeWidth={0.1} />
      {o.kind === 'window' && [-0.03, 0.03].map((k) => {
        const p = add(a, g.normal, k), q = add(b, g.normal, k);
        return <line key={k} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={c} strokeWidth={0.02} />;
      })}
      {o.kind === 'door' && <path d={`M${h.x} ${h.y}L${tip.x} ${tip.y}A${o.width} ${o.width} 0 0 ${1 - sweep} ${f.x} ${f.y}`} fill="none" stroke={c} strokeWidth={0.02} />}
      {o.kind === 'passage' && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={c} strokeWidth={0.02} strokeDasharray="0.08 0.06" />}
      {selected && <path d={path(openingZone(o, g))} fill="var(--accent)" opacity={0.15} />}
    </g>
  );
}

export function FurnitureMark({ p, item, tone }: { p: Placed; item: FurnitureItem; tone?: 'selected' | 'bad' }) {
  const [, , c, d] = footprint(p, item), color = tone === 'bad' ? 'var(--warn)' : tone ? 'var(--accent)' : '#4c5a55';
  return (
    <g>
      <path d={path(footprint(p, item))} fill={item.color} fillOpacity={item.type === 'rug' ? 0.35 : 0.85} stroke={color} strokeWidth={tone ? 0.04 : 0.015} />
      <line x1={c.x} y1={c.y} x2={d.x} y2={d.y} stroke={color} strokeWidth={0.05} />
    </g>
  );
}

/** Kleine Draufsicht für die Vorschlagskarten. */
export function MiniPlan({ room, placed, items }: { room: Room; placed: Placed[]; items: Map<string, FurnitureItem> }) {
  const xs = room.walls.map((w) => w.x), ys = room.walls.map((w) => w.y), m = 0.2;
  const x = Math.min(...xs) - m, y = Math.min(...ys) - m;
  const sorted = [...placed].sort((a, b) => Number(items.get(b.itemId)?.type === 'rug') - Number(items.get(a.itemId)?.type === 'rug'));
  return (
    <svg viewBox={`${x} ${y} ${Math.max(...xs) + m - x} ${Math.max(...ys) + m - y}`} className="mini" aria-hidden="true">
      <path d={path(room.walls)} fill="#fff" stroke="var(--ink)" strokeWidth={0.1} />
      {sorted.map((p) => { const it = items.get(p.itemId); return it && <FurnitureMark key={p.id} p={p} item={it} />; })}
      {room.openings.map((o) => <OpeningMark key={o.id} room={room} id={o.id} />)}
    </svg>
  );
}
