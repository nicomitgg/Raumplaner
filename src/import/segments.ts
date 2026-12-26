import { clamp, cross, dist, dot, orient, selfIntersects, signedArea, sub, wallGeos } from '../model/geometry';
import { WALL_COLOR, rectRoom } from '../model/create';
import { newId, type Opening, type Point, type Room } from '../model/types';

/** Senkrechte Fläche aus einem Scan: Wand, Tür, Fenster oder Durchgang. */
export interface Segment {
  kind: 'wall' | Opening['kind'];
  a: Point; b: Point;
  bottom: number; top: number;
}

export interface ScanRoom { room: Room; warnings: string[] }

/** Verkettet Wandstücke zu einem geschlossenen Umriss. */
function chain(walls: Segment[]): { pts: Point[]; used: number; gap: number } {
  const left = [...walls].sort((p, q) => dist(q.a, q.b) - dist(p.a, p.b));
  const path = [left.shift()!].map((s) => ({ a: s.a, b: s.b }));
  let gap = 0;
  while (left.length) {
    const end = path[path.length - 1].b;
    let best = { d: Infinity, i: -1, flip: false };
    left.forEach((s, i) => {
      for (const flip of [false, true]) {
        const d = dist(end, flip ? s.b : s.a);
        if (d < best.d) best = { d, i, flip };
      }
    });
    // Schon wieder am Anfang: übrige Wände sind freistehend oder gehören zu einem anderen Raum.
    if (path.length > 2 && dist(end, path[0].a) < Math.min(best.d, 0.5)) break;
    const [s] = left.splice(best.i, 1);
    path.push(best.flip ? { a: s.b, b: s.a } : { a: s.a, b: s.b });
    gap = Math.max(gap, best.d);
  }
  gap = Math.max(gap, dist(path[path.length - 1].b, path[0].a));
  const pts: Point[] = [];
  path.forEach((s, i) => {
    const p = path[(i + path.length - 1) % path.length];
    const d1 = sub(p.b, p.a), d2 = sub(s.b, s.a), den = cross(d1, d2);
    const l = Math.hypot(d1.x, d1.y) * Math.hypot(d2.x, d2.y);
    // Fast parallele Nachbarn haben keinen brauchbaren Schnittpunkt.
    if (Math.abs(den) > 0.2 * l) {
      const t = cross(sub(s.a, p.a), d2) / den;
      const hit = { x: p.a.x + d1.x * t, y: p.a.y + d1.y * t };
      if (dist(hit, s.a) < 1 && dist(hit, p.b) < 1) { pts.push(hit); return; }
    }
    if (dist(p.b, s.a) < 0.05) pts.push({ x: (p.b.x + s.a.x) / 2, y: (p.b.y + s.a.y) / 2 });
    else pts.push(p.b, s.a);
  });
  return { pts, used: path.length, gap };
}

/** Dreht so, dass die längste Wand waagerecht liegt. */
export function straighten(segs: Segment[]): { angle: number; map: (p: Point) => Point } {
  const walls = segs.filter((s) => s.kind === 'wall');
  const long = walls.reduce((m, s) => (dist(s.a, s.b) > dist(m.a, m.b) ? s : m), walls[0]);
  const angle = -Math.atan2(long.b.y - long.a.y, long.b.x - long.a.x);
  const c = Math.cos(angle), s = Math.sin(angle);
  return { angle, map: (p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }) };
}

export function roomFromSegments(name: string, input: Segment[]): ScanRoom & { angle: number; map: (p: Point) => Point } {
  const warnings: string[] = [];
  const count = input.filter((s) => s.kind === 'wall' && dist(s.a, s.b) > 0.05).length;
  if (count < 3) throw new Error('Der Scan enthält zu wenige Wände (mindestens drei nötig).');
  const { angle, map } = straighten(input);
  const segs = input.map((s) => ({ ...s, a: map(s.a), b: map(s.b) }));
  const walls = segs.filter((s) => s.kind === 'wall' && dist(s.a, s.b) > 0.05);
  const { pts, used, gap } = chain(walls);
  if (used < walls.length) warnings.push(`${walls.length - used} freistehende Wand/Wände wurden ausgelassen.`);
  if (gap > 0.5) warnings.push(`Der Umriss hatte eine Lücke von ${Math.round(gap * 100)} cm und wurde geschlossen.`);
  let poly = pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length]) > 0.02);
  if (poly.length < 3 || selfIntersects(poly) || Math.abs(signedArea(poly)) < 0.5) {
    const all = walls.flatMap((w) => [w.a, w.b]);
    const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    poly = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    warnings.push('Die Wände ergaben keinen sauberen Umriss. Es wurde ein Rechteck angelegt, bitte Ecken anpassen.');
  }
  const floor = Math.min(...walls.map((w) => w.bottom));
  const height = Math.max(...walls.map((w) => w.top)) - floor;
  const room: Room = {
    ...rectRoom(name, 1, 1, clamp(Math.round(height * 100) / 100, 1.5, 20)),
    walls: orient(poly).map((p) => ({ id: newId(), ...p, color: WALL_COLOR })),
  };
  const geos = wallGeos(room.walls);
  let lost = 0;
  for (const s of segs) {
    if (s.kind === 'wall') continue;
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    const width = dist(s.a, s.b);
    const dir = width ? { x: (s.b.x - s.a.x) / width, y: (s.b.y - s.a.y) / width } : { x: 1, y: 0 };
    const hit = geos
      .map((g) => ({ g, along: dot(sub(mid, g.a), g.dir), off: Math.abs(dot(sub(mid, g.a), g.normal)), par: Math.abs(dot(dir, g.dir)) }))
      .filter((h) => h.off < 0.4 && h.par > 0.8 && h.along > -0.1 && h.along < h.g.length + 0.1)
      .sort((p, q) => p.off - q.off)[0];
    if (!hit || width < 0.1) { lost++; continue; }
    const w = Math.min(width, hit.g.length);
    room.openings.push({
      id: newId(), kind: s.kind, wallId: hit.g.wall.id, width: w,
      offset: clamp(hit.along - w / 2, 0, hit.g.length - w),
      height: Math.max(0.1, s.top - s.bottom),
      sill: s.kind === 'window' ? Math.max(0, s.bottom - floor) : 0, hinge: 'start', swing: 'in',
    });
  }
  if (lost) warnings.push(`${lost} Öffnung(en) ließen sich keiner Wand zuordnen.`);
  return { room, warnings, angle, map };
}
