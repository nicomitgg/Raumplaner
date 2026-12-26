import { newId, TYPE_INFO, type FurnitureItem, type FurnitureType, type Point } from '../model/types';
import { roomFromSegments, type ScanRoom, type Segment } from './segments';

/** Liest das JSON, das Apples RoomPlan aus CapturedRoom bzw. CapturedStructure erzeugt. */
interface Surface { dimensions: number[]; transform: number[]; category?: unknown }

const TYPES: Record<string, FurnitureType> = {
  sofa: 'sofa', bed: 'bed', chair: 'chair', table: 'table', storage: 'wardrobe', television: 'tv',
};

const isSurface = (v: unknown): v is Surface => {
  const s = v as Surface;
  return !!s && Array.isArray(s.dimensions) && s.dimensions.length === 3 && s.dimensions.every(Number.isFinite)
    && Array.isArray(s.transform) && s.transform.flat().length === 16 && s.transform.flat().every(Number.isFinite);
};
const list = (o: Record<string, unknown>, key: string) => (Array.isArray(o[key]) ? (o[key] as unknown[]).filter(isSurface) : []);

/** Transform ist spaltenweise: x-Achse 0..2, y-Achse 4..6, z-Achse 8..10, Lage 12..14. */
function segment(kind: Segment['kind'], s: Surface): Segment {
  const m = s.transform.flat(), [w, h] = s.dimensions;
  const p = (f: number): Point => ({ x: m[12] + (m[0] * w * f) / 2, y: m[14] + (m[2] * w * f) / 2 });
  return { kind, a: p(-1), b: p(1), bottom: m[13] - h / 2, top: m[13] + h / 2 };
}

const category = (c: unknown) => (typeof c === 'string' ? c : c && typeof c === 'object' ? Object.keys(c)[0] ?? '' : '');

export const looksLikeRoomPlan = (json: unknown) => {
  const o = json as Record<string, unknown>;
  return !!o && typeof o === 'object' && (Array.isArray(o.walls) || Array.isArray(o.rooms));
};

export function importRoomPlan(json: unknown, name: string): { rooms: ScanRoom[]; furniture: FurnitureItem[] } {
  const root = json as Record<string, unknown>;
  const sources = Array.isArray(root.rooms) && root.rooms.length ? (root.rooms as Record<string, unknown>[]) : [root];
  const furniture: FurnitureItem[] = [];
  const rooms = sources.map((src, n) => {
    const segs = [
      ...list(src, 'walls').map((s) => segment('wall', s)),
      ...list(src, 'doors').map((s) => segment('door', s)),
      ...list(src, 'windows').map((s) => segment('window', s)),
      ...list(src, 'openings').map((s) => segment('passage', s)),
    ];
    const { angle, map, ...res } = roomFromSegments(sources.length > 1 ? `${name} ${n + 1}` : name, segs);
    for (const o of list(src, 'objects')) {
      const m = o.transform.flat(), type = TYPES[category(o.category)] ?? 'other';
      const [width, height, depth] = o.dimensions.map((v) => Math.min(10, Math.max(0.05, v)));
      const it: FurnitureItem = {
        id: newId(), name: `${TYPE_INFO[type].label} (Scan)`, type, width, depth, height, color: '#b9a88f', modelTurn: 0, modelTilt: 0,
      };
      furniture.push(it);
      const rot = Math.atan2(m[2], m[0]) + angle;
      res.room.placed.push({ id: newId(), itemId: it.id, ...map({ x: m[12], y: m[14] }), rot, locked: false });
    }
    return res;
  });
  return { rooms, furniture };
}
