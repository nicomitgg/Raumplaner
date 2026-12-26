import { add, bounds, clamp, dist, dot, footprint, pointInPolygon, sub, type WallGeo } from '../model/geometry';
import type { FurnitureItem, FurnitureType, Placed, Point, Room } from '../model/types';
import { isFlat, overlaps, roomIssues, roomRules, type RoomRules } from './rules';

export interface Variant { placed: Placed[]; score: number; notes: string[] }
export interface ArrangeResult { variants: Variant[]; /** Namen der Möbel, die am häufigsten keinen Platz fanden. */ blocked: string[] }
export interface ArrangeOptions { seed: number; iterations?: number; maxVariants?: number }

/** Kleiner, reproduzierbarer Zufallsgenerator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALL_TYPES = new Set<FurnitureType>(['sofa', 'bed', 'wardrobe', 'shelf', 'dresser', 'tv', 'desk', 'nightstand']);
/** Reihenfolge beim Stellen: erst Anker, dann was sich daran ausrichtet. */
const ORDER: Record<FurnitureType, number> = {
  bed: 0, wardrobe: 0, sofa: 1, table: 2, tv: 3, desk: 3, shelf: 4, dresser: 4, armchair: 5, other: 5,
  coffeetable: 6, nightstand: 6, chair: 7, lamp: 8, plant: 8, rug: 9,
};
/** Freie Fläche vor dem Möbel, damit man es benutzen kann. */
const FRONT: Partial<Record<FurnitureType, number>> = {
  wardrobe: 0.8, dresser: 0.7, shelf: 0.6, desk: 0.8, sofa: 0.4, bed: 0.5, tv: 0.6,
};
const WALKWAY = 0.7;

type Pose = { x: number; y: number; rot: number };
interface Piece { p: Placed; it: FurnitureItem }

const front = (rot: number): Point => ({ x: -Math.sin(rot), y: Math.cos(rot) });
const side = (rot: number): Point => ({ x: Math.cos(rot), y: Math.sin(rot) });

/** 1 = b schaut genau auf a, 0 = quer oder abgewandt. */
const faces = (from: Pose, to: Point) => {
  const d = sub(to, from), l = Math.hypot(d.x, d.y);
  return l < 1e-6 ? 0 : Math.max(0, dot(front(from.rot), d) / l);
};

function onWall(rand: () => number, g: WallGeo, it: FurnitureItem): Pose {
  const free = g.length - it.width;
  // Häufig in die Ecke oder mittig, sonst irgendwo entlang der Wand.
  const r = rand();
  const t = r < 0.2 ? 0 : r < 0.4 ? 1 : r < 0.55 ? 0.5 : rand();
  const p = add(add(g.a, g.dir, it.width / 2 + free * t), g.normal, it.depth / 2);
  return { ...p, rot: g.angle };
}

function propose(rand: () => number, rules: RoomRules, it: FurnitureItem, done: Piece[]): Pose {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const of = (...t: FurnitureType[]) => done.filter((d) => t.includes(d.it.type));
  const beside = (o: Piece, gap: number): Pose => {
    const s = rand() < 0.5 ? -1 : 1;
    const c = add(o.p, side(o.p.rot), s * (o.it.width / 2 + it.width / 2 + gap));
    return { ...add(c, front(o.p.rot), -(o.it.depth - it.depth) / 2), rot: o.p.rot };
  };
  const inFront = (o: Piece, gap: number, rot: number): Pose =>
    ({ ...add(o.p, front(o.p.rot), o.it.depth / 2 + gap + it.depth / 2), rot });

  if (rand() < 0.8) {
    if (it.type === 'chair') {
      const t = of('table', 'desk');
      if (t.length) {
        const o = pick(t), gap = 0.03 + rand() * 0.05;
        if (o.it.type === 'desk') return inFront(o, gap, o.p.rot + Math.PI);
        const k = Math.floor(rand() * 4), long = k % 2 === 0;
        const out = o.p.rot + (k * Math.PI) / 2;
        const span = Math.max(0, (long ? o.it.width : o.it.depth) - it.width);
        const c = add(o.p, front(out), (long ? o.it.depth : o.it.width) / 2 + it.depth / 2 + gap);
        // Feste Plätze entlang der Kante, damit mehrere Stühle nebeneinander passen.
        const n = Math.max(1, Math.floor((span + it.width) / (it.width + 0.12)));
        const slot = n === 1 ? 0 : Math.floor(rand() * n) / (n - 1) - 0.5;
        return { ...add(c, side(out), slot * span), rot: out + Math.PI };
      }
    }
    if (it.type === 'nightstand' && of('bed').length) return beside(pick(of('bed')), 0.03);
    if (it.type === 'coffeetable' && of('sofa').length) {
      const o = pick(of('sofa'));
      return inFront(o, 0.35 + rand() * 0.15, o.p.rot);
    }
    if (it.type === 'rug' && of('sofa', 'bed', 'table').length) {
      const o = pick(of('sofa', 'bed', 'table'));
      return o.it.type === 'sofa' ? inFront(o, -0.15, o.p.rot) : { x: o.p.x, y: o.p.y, rot: o.p.rot };
    }
    if (it.type === 'armchair' && of('sofa').length) {
      const o = pick(of('sofa')), s = rand() < 0.5 ? -1 : 1;
      const c = add(add(o.p, side(o.p.rot), s * (o.it.width / 2 + it.depth / 2 + rand() * 0.3)), front(o.p.rot), 0.9 + rand() * 0.6);
      return { ...c, rot: o.p.rot + (s * Math.PI) / 2 };
    }
    if ((it.type === 'lamp' || it.type === 'plant') && rand() < 0.5 && of('sofa', 'armchair', 'dresser').length) {
      return beside(pick(of('sofa', 'armchair', 'dresser')), 0.05);
    }
  }
  if (WALL_TYPES.has(it.type) || it.type === 'plant' || it.type === 'lamp' || rand() < 0.4) {
    const fit = rules.geos.filter((g) => g.length >= it.width - 0.01);
    if (fit.length) return onWall(rand, pick(fit), it);
  }
  const b = bounds(rules.poly);
  return {
    x: b.minX + rand() * (b.maxX - b.minX), y: b.minY + rand() * (b.maxY - b.minY),
    rot: pick(rules.geos).angle + (Math.floor(rand() * 4) * Math.PI) / 2,
  };
}

const wallGap = (rules: RoomRules, it: FurnitureItem, p: Pose) => {
  const back = add(p, front(p.rot), -it.depth / 2);
  let best = Infinity;
  for (const g of rules.geos) {
    const along = clamp(dot(sub(back, g.a), g.dir), 0, g.length);
    best = Math.min(best, dist(back, add(g.a, g.dir, along)));
  }
  return best;
};

/** Bewertet ein einzelnes Möbel im Verhältnis zu den schon gestellten (0 bis 1). */
function fitness(rules: RoomRules, it: FurnitureItem, p: Pose, others: Piece[]): number {
  const of = (...t: FurnitureType[]) => others.filter((d) => t.includes(d.it.type));
  const near = (list: Piece[], ideal: number, reach: number) =>
    list.length ? Math.max(...list.map((o) => clamp(1 - Math.abs(dist(o.p, p) - ideal) / reach, 0, 1))) : 0.5;
  const wall = clamp(1 - wallGap(rules, it, p) / 0.4, 0, 1);
  switch (it.type) {
    case 'bed': case 'wardrobe': case 'shelf': case 'dresser': case 'desk': return wall;
    case 'sofa': case 'tv': {
      const mates = of(it.type === 'sofa' ? 'tv' : 'sofa', ...(it.type === 'tv' ? ['bed' as const] : []));
      if (!mates.length) return wall;
      const see = Math.max(...mates.map((o) => {
        const d = dist(o.p, p);
        return faces(p, o.p) * faces(o.p, p) * clamp(1 - Math.abs(d - 2.8) / 4, 0, 1);
      }));
      return 0.35 * wall + 0.65 * see;
    }
    case 'chair': {
      const t = of('table', 'desk');
      if (!t.length) return wall * 0.5 + 0.25;
      return Math.max(...t.map((o) => faces(p, o.p) * clamp(1.6 - dist(o.p, p) / Math.max(o.it.width, 1), 0, 1)));
    }
    case 'nightstand': {
      const b = of('bed');
      return b.length ? near(b, (b[0].it.width + it.width) / 2 + 0.5, 1.2) * 0.7 + wall * 0.3 : wall;
    }
    case 'coffeetable': return near(of('sofa'), 1.1, 1);
    case 'armchair': return near(of('sofa'), 1.9, 1.5);
    case 'table': return of('sofa', 'bed').length ? clamp(near(of('sofa', 'bed'), 3, 3), 0, 1) : 0.7;
    case 'plant': case 'lamp': return wall;
    case 'rug': return near(of('sofa', 'bed', 'table'), 0.8, 1.5);
    default: return 0.4 + wall * 0.4;
  }
}

/**
 * Anteil der Möbel und Türen, die auf 70 cm breiten Wegen erreichbar sind.
 * Raster mit 10 cm; Hindernisse werden um die halbe Wegbreite aufgeblasen.
 */
export function walkability(rules: RoomRules, pieces: Piece[]): number {
  const cell = 0.1, half = WALKWAY / 2 - cell / 2;
  const b = bounds(rules.poly);
  const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell)), ny = Math.max(1, Math.ceil((b.maxY - b.minY) / cell));
  const free = new Uint8Array(nx * ny);
  const solid = pieces.filter((q) => !isFlat(q.it) && q.it.type !== 'chair');
  const at = (i: number, j: number): Point => ({ x: b.minX + (i + 0.5) * cell, y: b.minY + (j + 0.5) * cell });
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = at(i, j);
    if (!pointInPolygon(q, rules.poly)) continue;
    const wallNear = rules.geos.some((g) => dist(q, add(g.a, g.dir, clamp(dot(sub(q, g.a), g.dir), 0, g.length))) < half);
    if (wallNear) continue;
    const hit = solid.some(({ p, it }) => {
      const r = sub(q, p), sx = Math.abs(dot(r, side(p.rot))) - it.width / 2, sy = Math.abs(dot(r, front(p.rot))) - it.depth / 2;
      return Math.hypot(Math.max(0, sx), Math.max(0, sy)) < half;
    });
    if (!hit) free[j * nx + i] = 1;
  }
  // Zusammenhängende Gebiete markieren.
  const label = new Int32Array(nx * ny);
  let labels = 0;
  for (let s = 0; s < free.length; s++) {
    if (!free[s] || label[s]) continue;
    label[s] = ++labels;
    const stack = [s];
    while (stack.length) {
      const c = stack.pop()!, i = c % nx, j = (c - i) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, d = j + dj, k = d * nx + a;
        if (a >= 0 && d >= 0 && a < nx && d < ny && free[k] && !label[k]) { label[k] = labels; stack.push(k); }
      }
    }
  }
  const touching = (poly: Point[]) => {
    const c = poly.reduce((s, p) => add(s, p, 1 / poly.length), { x: 0, y: 0 });
    const reach = Math.max(...poly.map((p) => dist(p, c))) + 0.35;
    const found = new Set<number>();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const l = label[j * nx + i];
      if (l && !found.has(l) && dist(at(i, j), c) < reach) found.add(l);
    }
    return found;
  };
  const targets = [
    ...rules.doors.map(touching),
    ...solid.filter((q) => q.it.type !== 'plant' && q.it.type !== 'lamp').map(({ p, it }) => {
      const f = add(p, front(p.rot), it.depth / 2 + 0.3);
      return touching([f, add(f, side(p.rot), it.width / 4), add(f, side(p.rot), -it.width / 4)]);
    }),
  ];
  if (!targets.length) return 1;
  let best = 0;
  for (let l = 1; l <= labels; l++) best = Math.max(best, targets.filter((t) => t.has(l)).length);
  return best / targets.length;
}

function frontFree(pieces: Piece[], rules: RoomRules): number {
  const need = pieces.filter((q) => FRONT[q.it.type]);
  if (!need.length) return 1;
  let ok = 0;
  for (const q of need) {
    const depth = FRONT[q.it.type]!;
    const pose = { ...add(q.p, front(q.p.rot), q.it.depth / 2 + depth / 2), rot: q.p.rot };
    const zone = { ...q.it, type: 'other' as const, depth, width: q.it.width * 0.9 };
    const c = footprint(pose, zone);
    const hit = pieces.some((o) => o !== q && !['chair', 'coffeetable', 'rug'].includes(o.it.type) && overlaps(zone, pose, o.it, o.p));
    if (!hit && c.every((p) => pointInPolygon(p, rules.poly))) ok++;
  }
  return ok / need.length;
}

function evaluate(rules: RoomRules, pieces: Piece[]): { score: number; notes: string[] } {
  const fit = pieces.reduce((s, q) => s + fitness(rules, q.it, q.p, pieces.filter((o) => o !== q)), 0) / pieces.length;
  const walk = walkability(rules, pieces);
  const open = frontFree(pieces, rules);
  const notes: string[] = [];
  notes.push(walk > 0.99 ? 'Laufwege frei' : 'Laufwege teils eng');
  if (open > 0.99) notes.push('Schränke und Sitzplätze gut nutzbar');
  const sofa = pieces.find((q) => q.it.type === 'sofa'), tv = pieces.find((q) => q.it.type === 'tv');
  if (sofa && tv && faces(sofa.p, tv.p) > 0.9 && faces(tv.p, sofa.p) > 0.9) notes.push('Sofa blickt zum TV');
  return { score: Math.round(100 * (0.45 * fit + 0.35 * walk + 0.2 * open)), notes };
}

/** Wie verschieden zwei Varianten sind (0 = gleich). Austauschbare Möbel werden paarweise zugeordnet. */
export function difference(a: Placed[], b: Placed[], items: Map<string, FurnitureItem>, size: number): number {
  const main = a.filter((p) => !p.locked && !['chair', 'rug', 'lamp', 'plant'].includes(items.get(p.itemId)!.type));
  const list = main.length ? main : a.filter((p) => !p.locked);
  if (!list.length) return 0;
  const used = new Set<string>();
  let sum = 0, weight = 0;
  for (const p of list) {
    let best = Infinity, hit: Placed | undefined;
    for (const q of b) {
      if (q.itemId !== p.itemId || used.has(q.id)) continue;
      const turn = Math.abs(Math.sin((p.rot - q.rot) / 2));
      const d = dist(p, q) / size + turn * 0.5;
      if (d < best) { best = d; hit = q; }
    }
    if (hit) used.add(hit.id);
    const it = items.get(p.itemId)!, w = it.width * it.depth;
    sum += w * (hit ? best : 1); weight += w;
  }
  return sum / weight;
}

export function arrange(room: Room, itemList: FurnitureItem[], opt: ArrangeOptions): ArrangeResult {
  const items = new Map(itemList.map((i) => [i.id, i]));
  const rand = rng(opt.seed);
  const rules = roomRules(room);
  const all: Piece[] = room.placed.flatMap((p) => { const it = items.get(p.itemId); return it ? [{ p, it }] : []; });
  const fixed = all.filter((q) => q.p.locked), loose = all.filter((q) => !q.p.locked);
  if (!loose.length) return { variants: [], blocked: [] };

  const found: Variant[] = [];
  const failures = new Map<string, number>();
  for (let n = 0; n < (opt.iterations ?? 400); n++) {
    const order = loose
      .map((q) => ({ q, key: ORDER[q.it.type] - q.it.width * q.it.depth * 0.3 + rand() * 1.2 }))
      .sort((a, b) => a.key - b.key).map((o) => o.q);
    const done = [...fixed];
    let ok = true;
    for (const { p, it } of order) {
      let best: { pose: Pose; v: number } | undefined, hits = 0;
      for (let t = 0; t < 120 && hits < 10; t++) {
        const pose = propose(rand, rules, it, done);
        if (roomIssues(rules, it, pose).length || done.some((o) => overlaps(it, pose, o.it, o.p))) continue;
        hits++;
        const v = fitness(rules, it, pose, done) + rand() * 0.35;
        if (!best || v > best.v) best = { pose, v };
      }
      if (!best) { ok = false; failures.set(it.name, (failures.get(it.name) ?? 0) + 1); break; }
      done.push({ p: { ...p, ...best.pose }, it });
    }
    if (!ok) continue;
    const byId = new Map(done.map((q) => [q.p.id, q.p]));
    found.push({ placed: room.placed.map((p) => byId.get(p.id) ?? p), ...evaluate(rules, done) });
  }

  const b = bounds(rules.poly), size = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
  const variants: Variant[] = [];
  found.sort((x, y) => y.score - x.score);
  for (const v of found) {
    if (variants.length >= (opt.maxVariants ?? 4)) break;
    if (difference(v.placed, room.placed, items, size) < 0.05) continue;
    if (variants.every((w) => difference(v.placed, w.placed, items, size) > 0.18)) variants.push(v);
  }
  const blocked = [...failures].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([name]) => name);
  return { variants, blocked };
}
