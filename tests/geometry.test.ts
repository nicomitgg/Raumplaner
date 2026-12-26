import { describe, expect, it } from 'vitest';
import { checkRoom } from '../src/arrange/rules';
import { newOpening, rectRoom, wallsFrom } from '../src/model/create';
import {
  alignToWall, convexOverlap, fitOpenings, orient, polygonInside, rectCorners, resizeWall, selfIntersects, signedArea,
  snapToWalls, wallGeos, wallPanels,
} from '../src/model/geometry';
import { item, put } from './helpers';

const area = (p: { x0: number; x1: number; y0: number; y1: number }[]) => p.reduce((s, q) => s + (q.x1 - q.x0) * (q.y1 - q.y0), 0);

describe('Wände', () => {
  it('schneidet Tür und Fenster aus', () => {
    const door = { ...newOpening('door', 'w', 5), offset: 0.5, width: 1, height: 2 };
    const win = { ...newOpening('window', 'w', 5), offset: 3, width: 1.2, height: 1.3, sill: 0.9 };
    const p = wallPanels(5, 2.5, [door, win]);
    expect(area(p)).toBeCloseTo(5 * 2.5 - 2 - 1.2 * 1.3);
    expect(p.some((q) => q.x0 < 1 && q.x1 > 1 && q.y0 < 2)).toBe(false);
  });
  it('begrenzt Öffnungen auf die Wand', () => {
    expect(area(wallPanels(2, 2, [{ ...newOpening('passage', 'w', 2), offset: 1, width: 5, height: 9 }]))).toBeCloseTo(2);
  });
  it('richtet die Normale immer nach innen', () => {
    const pts = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
    for (const p of [pts, [...pts].reverse()]) {
      expect(signedArea(orient(p))).toBeGreaterThan(0);
      for (const g of wallGeos(wallsFrom(p))) {
        const m = { x: (g.a.x + g.b.x) / 2 + g.normal.x * 0.1, y: (g.a.y + g.b.y) / 2 + g.normal.y * 0.1 };
        expect(m.x > 0 && m.x < 4 && m.y > 0 && m.y < 3).toBe(true);
      }
    }
  });
  it('hält ein Rechteck beim Ändern der Länge rechteckig', () => {
    const w = resizeWall(rectRoom('r', 4, 3).walls, 0, 5);
    expect(wallGeos(w).map((g) => g.length)).toEqual([5, 3, 5, 3]);
  });
  it('schiebt Öffnungen in verkürzte Wände', () => {
    const r = rectRoom('r', 4, 3);
    r.openings = [{ ...newOpening('window', r.walls[0].id, 4), offset: 2.5 }];
    r.walls = resizeWall(r.walls, 0, 2);
    expect(fitOpenings(r)[0].offset).toBeCloseTo(0.8);
  });
  it('erkennt sich kreuzende Wände', () => {
    expect(selfIntersects([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }])).toBe(true);
    expect(selfIntersects(rectRoom('r', 2, 2).walls)).toBe(false);
  });
});

describe('Kollisionen', () => {
  it('Berührung ist keine Überschneidung', () => {
    expect(convexOverlap(rectCorners(0, 0, 1, 1, 0), rectCorners(1, 0, 1, 1, 0))).toBe(false);
    expect(convexOverlap(rectCorners(0, 0, 1, 1, 0), rectCorners(0.95, 0, 1, 1, 0.3))).toBe(true);
  });
  it('erkennt einspringende Ecken im L-Raum', () => {
    const l = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }];
    expect(polygonInside(rectCorners(2, 2, 1, 1, 0), l)).toBe(false);
    expect(polygonInside(rectCorners(1, 1, 1, 1, 0), l)).toBe(true);
  });
  it('meldet Tür, Fenster, Wand und Möbel', () => {
    const r = rectRoom('r', 5, 4);
    r.openings = [newOpening('door', r.walls[0].id, 5), newOpening('window', r.walls[2].id, 5)];
    const shelf = item('shelf'), bed = item('bed'), rug = item('rug');
    const items = new Map([shelf, bed, rug].map((i) => [i.id, i]));
    const at = (...p: ReturnType<typeof put>[]) => checkRoom({ ...r, placed: p }, items);
    expect(at(put(shelf, 2.5, 0.2)).get('p-shelf')).toEqual(['door']);
    expect(at(put(shelf, 2.5, 3.84)).get('p-shelf')).toEqual(['window']);
    expect(at(put(shelf, 0, 2)).get('p-shelf')).toEqual(['outside']);
    expect(at(put(bed, 2.5, 2.9)).size).toBe(0); // niedriger als die Brüstung
    expect(at(put(bed, 2.5, 2.9), put(shelf, 2.5, 2.5)).get('p-bed')).toEqual(['overlap']);
    expect(at(put(bed, 2.5, 2.9), put(rug, 2.5, 2)).size).toBe(0);
  });
  it('rastet an der Wand ein und dreht den Rücken zur Wand', () => {
    const r = rectRoom('r', 5, 4), s = item('shelf');
    expect(snapToWalls(r, s, { x: 2, y: 0.22 }, 0).y).toBeCloseTo(0.15);
    const p = alignToWall(r, s, { x: 4.6, y: 2 });
    expect(p.x).toBeCloseTo(4.85);
    expect(checkRoom({ ...r, placed: [{ ...put(s, 0, 0), ...p }] }, new Map([[s.id, s]])).size).toBe(0);
    expect(-Math.sin(p.rot)).toBeCloseTo(-1); // Vorderseite zeigt in den Raum
  });
});
