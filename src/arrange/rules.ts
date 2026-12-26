import {
  convexOverlap, footprint, openingZone, polygonInside, wallGeos, type WallGeo,
} from '../model/geometry';
import type { FurnitureItem, Placed, Point, Room } from '../model/types';

export type Issue = 'outside' | 'overlap' | 'door' | 'window';
export const ISSUE_LABELS: Record<Issue, string> = {
  outside: 'steht in der Wand oder außerhalb',
  overlap: 'überschneidet ein anderes Möbel',
  door: 'blockiert Tür oder Durchgang',
  window: 'verdeckt ein Fenster',
};

/** 5 mm Toleranz, damit bündiges Stellen an Wand und Möbel erlaubt ist. */
export const EPS = 0.005;

export interface RoomRules {
  poly: Point[];
  geos: WallGeo[];
  doors: Point[][];
  windows: { zone: Point[]; sill: number }[];
}

export function roomRules(room: Room): RoomRules {
  const geos = wallGeos(room.walls);
  const byId = new Map(geos.map((g) => [g.wall.id, g]));
  const zones = room.openings.flatMap((o) => {
    const g = byId.get(o.wallId);
    return g ? [{ o, zone: openingZone(o, g) }] : [];
  });
  return {
    poly: room.walls.map((w) => ({ x: w.x, y: w.y })),
    geos,
    doors: zones.filter((z) => z.o.kind !== 'window').map((z) => z.zone),
    windows: zones.filter((z) => z.o.kind === 'window').map((z) => ({ zone: z.zone, sill: z.o.sill })),
  };
}

/** Teppiche dürfen unter Möbeln und vor Türen liegen. */
export const isFlat = (it: FurnitureItem) => it.type === 'rug';

type Pose = Pick<Placed, 'x' | 'y' | 'rot'>;

/** Verstöße gegen den Raum selbst, ohne andere Möbel. */
export function roomIssues(rules: RoomRules, it: FurnitureItem, pose: Pose): Issue[] {
  const fp = footprint(pose, it, EPS);
  const issues: Issue[] = [];
  if (!polygonInside(fp, rules.poly)) issues.push('outside');
  if (isFlat(it)) return issues;
  if (rules.doors.some((z) => convexOverlap(fp, z))) issues.push('door');
  if (rules.windows.some((w) => it.height > w.sill + 0.01 && convexOverlap(fp, w.zone))) issues.push('window');
  return issues;
}

export const overlaps = (a: FurnitureItem, pa: Pose, b: FurnitureItem, pb: Pose) =>
  isFlat(a) === isFlat(b) && convexOverlap(footprint(pa, a, EPS), footprint(pb, b, EPS));

export function checkRoom(room: Room, items: Map<string, FurnitureItem>): Map<string, Issue[]> {
  const rules = roomRules(room);
  const list = room.placed.flatMap((p) => { const it = items.get(p.itemId); return it ? [{ p, it }] : []; });
  const out = new Map<string, Issue[]>();
  for (const { p, it } of list) {
    const issues = roomIssues(rules, it, p);
    if (list.some((o) => o.p.id !== p.id && overlaps(it, p, o.it, o.p))) issues.push('overlap');
    if (issues.length) out.set(p.id, issues);
  }
  return out;
}
