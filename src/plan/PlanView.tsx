import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { checkRoom } from '../arrange/rules';
import { wallsFrom } from '../model/create';
import { add, bounds, clamp, dist, dot, selfIntersects, signedArea, snapToWalls, sub, wallGeos } from '../model/geometry';
import type { Background, Point } from '../model/types';
import { getBlob } from '../store/db';
import { useRoom, useStore } from '../store/useStore';
import { NumberField } from '../ui/controls';
import { FurnitureMark, OpeningMark, path } from './RoomShape';

type View = { x: number; y: number; k: number };
type Drag =
  | { kind: 'pan'; view: View; sx: number; sy: number }
  | { kind: 'corner'; id: string; off: Point }
  | { kind: 'opening'; id: string; off: number }
  | { kind: 'placed'; id: string; off: Point };

function usePhoto(id?: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) { setUrl(undefined); return; }
    let u: string | undefined, on = true;
    void getBlob(id).then((b) => { if (b && on) setUrl(u = URL.createObjectURL(new Blob([b.data], { type: b.mime }))); });
    return () => { on = false; if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return url;
}

/** Skaliert das Bild um den ersten Punkt und richtet eine fast gerade Linie genau aus. */
export function calibrate(bg: Background, a: Point, b: Point, meters: number): Background {
  const f = meters / dist(a, b);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const straight = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const turn = Math.abs(straight - angle) < (12 * Math.PI) / 180 ? straight - angle : 0;
  const r = sub({ x: bg.x, y: bg.y }, a), c = Math.cos(turn) * f, s = Math.sin(turn) * f;
  return { ...bg, metersPerPx: bg.metersPerPx * f, rot: bg.rot + turn, x: a.x + r.x * c - r.y * s, y: a.y + r.x * s + r.y * c, calibrated: true };
}

/** Zieht einen neuen Punkt auf rechte Winkel zum vorigen und auf die Fluchten des Startpunkts. */
export function snapDraw(p: Point, pts: Point[], reach: number): Point {
  const last = pts[pts.length - 1], first = pts[0];
  if (!last) return p;
  const q = { ...p }, d = sub(p, last), tol = Math.tan((9 * Math.PI) / 180);
  if (Math.abs(d.y) < Math.abs(d.x) * tol) q.y = last.y;
  else if (Math.abs(d.x) < Math.abs(d.y) * tol) q.x = last.x;
  if (pts.length > 1) {
    if (q.x !== last.x && Math.abs(q.x - first.x) < reach) q.x = first.x;
    if (q.y !== last.y && Math.abs(q.y - first.y) < reach) q.y = first.y;
  }
  return q;
}

export default function PlanView() {
  const room = useRoom();
  const { tool, selection, preview, project } = useStore();
  const store = useStore.getState;
  const photo = usePhoto(room.background?.blobId);
  const items = useMemo(() => new Map(project!.furniture.map((f) => [f.id, f])), [project]);
  const placed = preview ?? room.placed;
  const issues = useMemo(() => checkRoom({ ...room, placed }, items), [room, placed, items]);
  const geos = useMemo(() => wallGeos(room.walls), [room.walls]);

  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 80 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [pts, setPts] = useState<Point[]>([]);
  const [meters, setMeters] = useState<number>();

  useLayoutEffect(() => {
    const el = svg.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = () => {
    const bg = room.background, corners: Point[] = [...room.walls];
    if (bg && (tool !== 'select' || !bg.calibrated)) {
      const c = Math.cos(bg.rot), s = Math.sin(bg.rot), W = bg.pxWidth * bg.metersPerPx, H = bg.pxHeight * bg.metersPerPx;
      corners.length = 0;
      for (const [x, y] of [[0, 0], [W, 0], [W, H], [0, H]]) corners.push({ x: bg.x + x * c - y * s, y: bg.y + x * s + y * c });
    }
    const b = bounds(corners), w = b.maxX - b.minX, h = b.maxY - b.minY;
    const k = Math.min((size.w - 70) / Math.max(w, 0.5), (size.h - 110) / Math.max(h, 0.5));
    if (k > 0) setView({ k, x: (b.minX + b.maxX) / 2 - size.w / 2 / k, y: (b.minY + b.maxY) / 2 - size.h / 2 / k });
  };
  const ready = size.w > 0 && size.h > 0;
  useEffect(() => { if (ready) fit(); }, [ready, size.w, size.h, room.id, tool, room.background?.blobId, room.background?.metersPerPx]); // eslint-disable-line
  useEffect(() => { setPts([]); setMeters(undefined); }, [tool, room.id]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const world = (e: { clientX: number; clientY: number }): Point => {
    const l = local(e), v = viewRef.current;
    return { x: v.x + l.x / v.k, y: v.y + l.y / v.k };
  };

  useEffect(() => {
    const el = svg.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const l = local(e), v = viewRef.current, k = clamp(v.k * Math.exp(-e.deltaY * 0.0015), 8, 1200);
      setView({ k, x: v.x + l.x / v.k - l.x / k, y: v.y + l.y / v.k - l.y / k });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<Drag | null>(null);
  const start = useRef<Point & { moved: boolean }>({ x: 0, y: 0, moved: false });

  const down = (e: React.PointerEvent) => {
    svg.current!.setPointerCapture(e.pointerId);
    const l = local(e);
    pointers.current.set(e.pointerId, l);
    if (pointers.current.size > 1) { drag.current = null; start.current.moved = true; store().endDrag(); return; }
    start.current = { ...l, moved: false };
    const w = world(e);
    drag.current = { kind: 'pan', view: viewRef.current, sx: l.x, sy: l.y };
    if (tool !== 'select' || preview) return;
    const el = (e.target as Element).closest('[data-kind]');
    const kind = el?.getAttribute('data-kind'), id = el?.getAttribute('data-id');
    if (!kind || !id) return;
    if (kind === 'corner') {
      const c = room.walls.find((x) => x.id === id)!;
      drag.current = { kind, id, off: sub(c, w) };
    } else if (kind === 'opening') {
      const o = room.openings.find((x) => x.id === id)!, g = geos.find((x) => x.wall.id === o.wallId)!;
      drag.current = { kind, id, off: o.offset - dot(sub(w, g.a), g.dir) };
    } else if (kind === 'placed') {
      const p = room.placed.find((x) => x.id === id)!;
      if (!p.locked) drag.current = { kind, id, off: sub(p, w) };
    }
  };

  const move = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const l = local(e);
    if (pointers.current.size === 2) {
      const other = [...pointers.current].find(([i]) => i !== e.pointerId)![1], v = viewRef.current;
      const k = clamp(v.k * (dist(l, other) / Math.max(1, dist(before, other))), 8, 1200);
      const m0 = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 }, m1 = { x: (l.x + other.x) / 2, y: (l.y + other.y) / 2 };
      const next = { k, x: v.x + m0.x / v.k - m1.x / k, y: v.y + m0.y / v.k - m1.y / k };
      viewRef.current = next;
      setView(next);
    }
    pointers.current.set(e.pointerId, l);
    const d = drag.current;
    if (!d || pointers.current.size > 1) return;
    if (!start.current.moved && dist(l, start.current) < 6) return;
    start.current.moved = true;
    const w = world(e);
    if (d.kind === 'pan') { setView({ ...d.view, x: d.view.x - (l.x - d.sx) / d.view.k, y: d.view.y - (l.y - d.sy) / d.view.k }); return; }
    store().editRoom((r) => {
      if (d.kind === 'corner') {
        const i = r.walls.findIndex((x) => x.id === d.id), n = r.walls.length;
        const p = add(w, d.off), reach = 10 / viewRef.current.k;
        // Auf die Fluchten der Nachbarecken einrasten.
        for (const q of [r.walls[(i + 1) % n], r.walls[(i + n - 1) % n]]) {
          if (Math.abs(p.x - q.x) < reach) p.x = q.x;
          if (Math.abs(p.y - q.y) < reach) p.y = q.y;
        }
        const next = r.walls.map((x, j) => (j === i ? { ...x, ...p } : { ...x }));
        if (!selfIntersects(next) && signedArea(next) > 0.2) Object.assign(r.walls[i], p);
      } else if (d.kind === 'opening') {
        const o = r.openings.find((x) => x.id === d.id)!, g = wallGeos(r.walls).find((x) => x.wall.id === o.wallId)!;
        o.offset = clamp(dot(sub(w, g.a), g.dir) + d.off, 0, g.length - o.width);
      } else {
        const p = r.placed.find((x) => x.id === d.id)!;
        Object.assign(p, snapToWalls(r, items.get(p.itemId)!, add(w, d.off), p.rot));
      }
    }, true);
  };

  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    drag.current = null;
    store().endDrag();
    if (start.current.moved || e.type === 'pointercancel' || pointers.current.size) return;
    const w = world(e);
    if (tool === 'calibrate') { setPts((p) => (p.length < 2 ? [...p, w] : [w])); return; }
    if (tool === 'draw') {
      if (pts.length > 2 && dist(w, pts[0]) < 22 / view.k) { finish(); return; }
      setPts([...pts, snapDraw(w, pts, 12 / view.k)]);
      return;
    }
    if (preview) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-kind]');
    const kind = el?.getAttribute('data-kind'), id = el?.getAttribute('data-id');
    store().set({ selection: id && (kind === 'wall' || kind === 'opening' || kind === 'placed') ? { kind, id } : null });
  };

  const finish = () => {
    if (pts.length < 3 || selfIntersects(pts) || Math.abs(signedArea(pts)) < 0.5) {
      store().say('Der Umriss kreuzt sich oder ist zu klein. Bitte neu ansetzen.', true);
      return;
    }
    store().editRoom((r) => { r.walls = wallsFrom(pts); r.openings = []; });
    store().set({ tool: 'select', selection: null });
    store().say('Umriss übernommen. Tippe eine Wand an, um Türen und Fenster zu setzen.');
  };
  const applyScale = () => {
    if (!meters || pts.length < 2 || dist(pts[0], pts[1]) < 1e-6) return;
    store().editRoom((r) => { if (r.background) r.background = calibrate({ ...r.background }, pts[0], pts[1], meters); });
    store().set({ tool: 'draw' });
  };

  const px = 1 / view.k, bg = room.background;
  const sorted = [...placed].sort((a, b) => Number(items.get(b.itemId)?.type === 'rug') - Number(items.get(a.itemId)?.type === 'rug'));
  const editing = tool === 'select';
  return (
    <div className="plan">
      <svg
        ref={svg} data-testid="plan" viewBox={ready ? `${view.x} ${view.y} ${size.w / view.k} ${size.h / view.k}` : undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      >
        <defs>
          <pattern id="grid" width={1} height={1} patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#cdd3cc" strokeWidth={px} /></pattern>
        </defs>
        <rect x={view.x} y={view.y} width={size.w / view.k} height={size.h / view.k} fill="url(#grid)" />
        {editing && <path d={path(room.walls)} fill="#fff" />}
        {bg && photo && (
          <image href={photo} width={bg.pxWidth} height={bg.pxHeight} opacity={editing ? bg.opacity : 0.9} preserveAspectRatio="none"
            transform={`translate(${bg.x} ${bg.y}) rotate(${(bg.rot * 180) / Math.PI}) scale(${bg.metersPerPx})`} />
        )}
        {editing && sorted.map((p) => {
          const it = items.get(p.itemId);
          const sel = selection?.kind === 'placed' && selection.id === p.id;
          return it && (
            <g key={p.id} data-kind="placed" data-id={p.id}>
              <FurnitureMark p={p} item={it} tone={issues.has(p.id) ? 'bad' : sel ? 'selected' : undefined} />
              <text x={p.x} y={p.y} fontSize={11 * px} textAnchor="middle" dominantBaseline="middle" className="label">{it.name}{p.locked ? ' 🔒' : ''}</text>
            </g>
          );
        })}
        {editing && geos.map((g) => {
          const sel = selection?.kind === 'wall' && selection.id === g.wall.id;
          const m = add(add(g.a, g.dir, g.length / 2), g.normal, -20 * px);
          return (
            <g key={g.wall.id} data-kind="wall" data-id={g.wall.id}>
              <line x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} stroke={sel ? 'var(--accent)' : 'var(--ink)'} strokeWidth={0.1} strokeLinecap="round" />
              <line x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} stroke="transparent" strokeWidth={26 * px} />
              <text x={m.x} y={m.y} fontSize={12 * px} textAnchor="middle" dominantBaseline="middle" className="label">{Math.round(g.length * 100)}</text>
            </g>
          );
        })}
        {editing && room.openings.map((o) => {
          const g = geos.find((x) => x.wall.id === o.wallId);
          if (!g) return null;
          const a = add(g.a, g.dir, o.offset), b = add(a, g.dir, o.width);
          return (
            <g key={o.id} data-kind="opening" data-id={o.id}>
              <OpeningMark room={room} id={o.id} selected={selection?.id === o.id} />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={30 * px} />
            </g>
          );
        })}
        {editing && !preview && room.walls.map((w) => (
          <g key={w.id} data-kind="corner" data-id={w.id}>
            <circle cx={w.x} cy={w.y} r={18 * px} fill="transparent" />
            <circle cx={w.x} cy={w.y} r={5.5 * px} fill="#fff" stroke="var(--ink)" strokeWidth={2 * px} />
          </g>
        ))}
        {!editing && (
          <g>
            <path d={pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('')} fill="none" stroke="var(--warn)" strokeWidth={3 * px} />
            {pts.slice(1).map((p, i) => (
              <text key={i} x={(p.x + pts[i].x) / 2} y={(p.y + pts[i].y) / 2 - 8 * px} fontSize={12 * px} textAnchor="middle" className="label">
                {tool === 'draw' ? Math.round(dist(p, pts[i]) * 100) : ''}
              </text>
            ))}
            {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={(i === 0 && tool === 'draw' && pts.length > 2 ? 11 : 6) * px} fill={i === 0 ? 'var(--accent)' : 'var(--warn)'} />)}
          </g>
        )}
      </svg>
      {editing && <button className="float" onClick={fit}>Einpassen</button>}
      {tool === 'calibrate' && (
        <div className="hint" role="status">
          {pts.length < 2 ? <p>Tippe zwei Punkte an, deren Abstand du kennst, zum Beispiel die Enden einer Wand.</p> : (
            <form onSubmit={(e) => { e.preventDefault(); applyScale(); }}>
              <NumberField label="Echter Abstand (cm)" value={meters} onChange={setMeters} max={100} live />
              <button className="primary" disabled={!meters}>Weiter</button>
            </form>
          )}
          <button onClick={() => store().set({ tool: 'select' })}>Abbrechen</button>
        </div>
      )}
      {tool === 'draw' && (
        <div className="hint" role="status">
          <p>{pts.length < 3 ? 'Tippe die Raumecken der Reihe nach an.' : 'Tippe zum Schließen auf den grünen Startpunkt.'}</p>
          <button disabled={!pts.length} onClick={() => setPts(pts.slice(0, -1))}>Letzte Ecke weg</button>
          <button className="primary" disabled={pts.length < 3} onClick={finish}>Fertig</button>
          <button onClick={() => store().set({ tool: 'select' })}>Abbrechen</button>
        </div>
      )}
    </div>
  );
}
