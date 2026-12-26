import { orient } from './geometry';
import { FORMAT_VERSION, newId, type Opening, type Point, type Project, type Room, type Wall } from './types';

export const WALL_COLOR = '#f3f0e8';

export const wallsFrom = (pts: Point[]): Wall[] =>
  orient(pts).map((p) => ({ id: newId(), x: p.x, y: p.y, color: WALL_COLOR }));

export function rectRoom(name: string, w: number, d: number, height = 2.5): Room {
  return {
    id: newId(), name, height, floor: 'oak', openings: [], placed: [],
    walls: wallsFrom([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }]),
  };
}

export function newProject(name: string, room: Room): Project {
  return { format: 'raumplaner', version: FORMAT_VERSION, id: newId(), name, updatedAt: Date.now(), rooms: [room], furniture: [] };
}

export function newOpening(kind: Opening['kind'], wallId: string, wallLength: number): Opening {
  const width = Math.min(kind === 'door' ? 0.9 : 1.2, wallLength);
  return {
    id: newId(), kind, wallId, width, offset: (wallLength - width) / 2,
    height: kind === 'window' ? 1.3 : 2.05, sill: kind === 'window' ? 0.9 : 0, hinge: 'start', swing: 'in',
  };
}
