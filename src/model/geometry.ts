import type { FurnitureItem, Opening, Placed, Point, Room, Wall } from './types';

export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point, f = 1): Point => ({ x: a.x + b.x * f, y: a.y + b.y * f });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));

export function signedArea(p: Point[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += cross(p[i], p[(i + 1) % p.length]);
  return s / 2;
}

/** Bringt ein Polygon in die Laufrichtung, in der die Normale (-dy, dx) nach innen zeigt. */
export const orient = (p: Point[]) => (signedArea(p) < 0 ? [...p].reverse() : p);

export function bounds(p: Point[]) {
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

export function pointInPolygon(q: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function segmentsCross(a: Point, b: Point, c: Point, d: Point) {
  const s = (p: Point, q: Point, r: Point) => Math.sign(cross(sub(q, p), sub(r, p)));
  return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0;
}

export function selfIntersects(poly: Point[]) {
  const n = poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segmentsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
  }
  return false;
}

export interface WallGeo {
  wall: Wall; index: number; a: Point; b: Point; length: number;
  /** Einheitsvektor entlang der Wand und Normale nach innen. */
  dir: Point; normal: Point; angle: number;
}

export function wallGeos(walls: Wall[]): WallGeo[] {
  return walls.map((wall, index) => {
    const a = { x: wall.x, y: wall.y };
    const n = walls[(index + 1) % walls.length];
    const b = { x: n.x, y: n.y };
    const length = dist(a, b);
    const dir = length ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 1, y: 0 };
    return { wall, index, a, b, length, dir, normal: { x: -dir.y, y: dir.x }, angle: Math.atan2(dir.y, dir.x) };
  });
}

/** Ausgeschnittener Bereich einer Öffnung, auf die Wandfläche begrenzt. */
export function openingSpan(o: Opening, length: number, height: number) {
  const x0 = clamp(o.offset, 0, length);
  const x1 = clamp(o.offset + o.width, x0, length);
  const y0 = o.kind === 'window' ? clamp(o.sill, 0, height) : 0;
  const y1 = clamp(y0 + o.height, y0, height);
  return { x0, x1, y0, y1 };
}

export interface Panel { x0: number; x1: number; y0: number; y1: number }

/** Zerlegt eine Wandfläche in Rechtecke ohne die Öffnungen. */
export function wallPanels(length: number, height: number, openings: Opening[]): Panel[] {
  const spans = openings.map((o) => openingSpan(o, length, height)).filter((s) => s.x1 > s.x0 && s.y1 > s.y0);
  const cuts = [...new Set([0, length, ...spans.flatMap((s) => [s.x0, s.x1])])].sort((a, b) => a - b);
  const panels: Panel[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const x0 = cuts[i], x1 = cuts[i + 1];
    if (x1 - x0 < 1e-6) continue;
    const mid = (x0 + x1) / 2;
    let y = 0;
    for (const s of spans.filter((q) => q.x0 < mid && q.x1 > mid).sort((a, b) => a.y0 - b.y0)) {
      if (s.y0 > y + 1e-6) panels.push({ x0, x1, y0: y, y1: s.y0 });
      y = Math.max(y, s.y1);
    }
    if (height > y + 1e-6) panels.push({ x0, x1, y0: y, y1: height });
  }
  return panels;
}

/** Eckpunkte eines gedrehten Rechtecks um (x, y). */
export function rectCorners(x: number, y: number, w: number, d: number, rot: number): Point[] {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([px, py]) => ({ x: x + px * c - py * s, y: y + px * s + py * c }));
}

export const footprint = (p: Pick<Placed, 'x' | 'y' | 'rot'>, it: FurnitureItem, shrink = 0) =>
  rectCorners(p.x, p.y, Math.max(0.01, it.width - 2 * shrink), Math.max(0.01, it.depth - 2 * shrink), p.rot);

/** Trennachsentest für konvexe Polygone. Berührung zählt nicht. */
export function convexOverlap(a: Point[], b: Point[]) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const e = sub(poly[(i + 1) % poly.length], poly[i]);
    const ax = { x: -e.y, y: e.x };
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of a) { const v = dot(p, ax); a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const p of b) { const v = dot(p, ax); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 <= b0 + 1e-9 || b1 <= a0 + 1e-9) return false;
  }
  return true;
}

export function polygonInside(inner: Point[], outer: Point[]) {
  if (!inner.every((p) => pointInPolygon(p, outer))) return false;
  for (let i = 0; i < inner.length; i++) for (let j = 0; j < outer.length; j++) {
    if (segmentsCross(inner[i], inner[(i + 1) % inner.length], outer[j], outer[(j + 1) % outer.length])) return false;
  }
  return !outer.some((p) => pointInPolygon(p, inner));
}

export const DOOR_CLEARANCE = 0.7;
export const WINDOW_CLEARANCE = 0.3;

/** Bereich vor einer Öffnung, der frei bleiben muss. */
export function openingZone(o: Opening, g: WallGeo): Point[] {
  const depth = o.kind === 'window' ? WINDOW_CLEARANCE
    : o.kind === 'door' && o.swing === 'in' ? Math.max(o.width, DOOR_CLEARANCE) : DOOR_CLEARANCE;
  const p0 = add(g.a, g.dir, clamp(o.offset, 0, g.length));
  const p1 = add(g.a, g.dir, clamp(o.offset + o.width, 0, g.length));
  return [p0, p1, add(p1, g.normal, depth), add(p0, g.normal, depth)];
}

/** Verlängert/verkürzt eine Wand; die Folgewand wandert parallel mit. */
export function resizeWall(walls: Wall[], index: number, length: number): Wall[] {
  const g = wallGeos(walls)[index];
  const delta = length - g.length;
  const n = walls.length;
  const move = n > 3 ? [(index + 1) % n, (index + 2) % n] : [(index + 1) % n];
  return walls.map((w, i) => (move.includes(i) ? { ...w, x: w.x + g.dir.x * delta, y: w.y + g.dir.y * delta } : w));
}

/** Rückt Öffnungen nach Wandänderungen wieder in ihre Wand. */
export function fitOpenings(room: Room): Opening[] {
  const geos = new Map(wallGeos(room.walls).map((g) => [g.wall.id, g]));
  return room.openings.flatMap((o) => {
    const g = geos.get(o.wallId);
    if (!g || g.length < 0.2) return [];
    const width = Math.min(o.width, g.length);
    return [{ ...o, width, offset: clamp(o.offset, 0, g.length - width) }];
  });
}

/** Halbe Ausdehnung des Möbels entlang eines Einheitsvektors. */
export function extentAlong(it: FurnitureItem, rot: number, n: Point) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return (it.width / 2) * Math.abs(c * n.x + s * n.y) + (it.depth / 2) * Math.abs(-s * n.x + c * n.y);
}

/** Zieht ein Möbel an nahe Wände heran. */
export function snapToWalls(room: Room, it: FurnitureItem, pos: Point, rot: number, reach = 0.12): Point {
  let p = pos;
  for (const g of wallGeos(room.walls)) {
    const rel = sub(p, g.a);
    const along = dot(rel, g.dir);
    if (along < 0 || along > g.length) continue;
    const gap = dot(rel, g.normal) - extentAlong(it, rot, g.normal);
    if (Math.abs(gap) < reach) p = add(p, g.normal, -gap);
  }
  return p;
}

/** Stellt ein Möbel mit dem Rücken an die nächste Wand. */
export function alignToWall(room: Room, it: FurnitureItem, pos: Point): { x: number; y: number; rot: number } {
  let best: { d: number; g: WallGeo; along: number } | undefined;
  for (const g of wallGeos(room.walls)) {
    const rel = sub(pos, g.a);
    const along = clamp(dot(rel, g.dir), 0, g.length);
    const d = dist(pos, add(g.a, g.dir, along));
    if (!best || d < best.d) best = { d, g, along };
  }
  const { g } = best!;
  const along = g.length > it.width ? clamp(best!.along, it.width / 2, g.length - it.width / 2) : g.length / 2;
  const p = add(add(g.a, g.dir, along), g.normal, it.depth / 2);
  return { ...p, rot: g.angle };
}

export const centroid = (p: Point[]): Point => {
  const a = signedArea(p);
  if (Math.abs(a) < 1e-9) { const b = bounds(p); return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }; }
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length], c = cross(p[i], q);
    x += (p[i].x + q.x) * c; y += (p[i].y + q.y) * c;
  }
  return { x: x / (6 * a), y: y / (6 * a) };
};
