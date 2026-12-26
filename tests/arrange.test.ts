import { describe, expect, it } from 'vitest';
import { arrange, difference } from '../src/arrange/arrange';
import { checkRoom } from '../src/arrange/rules';
import { rectRoom, wallsFrom } from '../src/model/create';
import { item, livingRoom, put } from './helpers';

describe('Vorschläge', () => {
  it('verletzen über viele Startwerte nie eine harte Regel', () => {
    const { room, items } = livingRoom();
    const map = new Map(items.map((i) => [i.id, i]));
    let total = 0;
    for (let seed = 0; seed < 40; seed++) {
      for (const v of arrange(room, items, { seed, iterations: 25 }).variants) {
        total++;
        expect(checkRoom({ ...room, placed: v.placed }, map).size).toBe(0);
        expect(v.placed.map((p) => p.id)).toEqual(room.placed.map((p) => p.id));
      }
    }
    expect(total).toBeGreaterThan(40);
  }, 60_000);

  it('liefern im L-Raum gültige Ergebnisse', () => {
    const room = { ...rectRoom('L', 1, 1), walls: wallsFrom([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 2.5 }, { x: 3, y: 2.5 }, { x: 3, y: 5 }, { x: 0, y: 5 }]) };
    const items = [item('bed'), item('wardrobe'), item('nightstand')];
    room.placed = items.map((i) => put(i, 1, 1));
    const r = arrange(room, items, { seed: 3, iterations: 80 });
    expect(r.variants.length).toBeGreaterThan(1);
    for (const v of r.variants) expect(checkRoom({ ...room, placed: v.placed }, new Map(items.map((i) => [i.id, i]))).size).toBe(0);
  });

  it('sind reproduzierbar, sortiert und deutlich verschieden', () => {
    const { room, items } = livingRoom();
    const a = arrange(room, items, { seed: 7, iterations: 120 }), b = arrange(room, items, { seed: 7, iterations: 120 });
    expect(a).toEqual(b);
    expect(a.variants.length).toBeGreaterThan(1);
    const map = new Map(items.map((i) => [i.id, i]));
    a.variants.forEach((v, i) => a.variants.slice(i + 1).forEach((w) => {
      expect(v.score).toBeGreaterThanOrEqual(w.score);
      expect(difference(v.placed, w.placed, map, Math.hypot(5, 4))).toBeGreaterThan(0.18);
    }));
  });

  it('lassen fixierte Möbel stehen', () => {
    const { room, items } = livingRoom();
    room.placed[0] = { ...room.placed[0], x: 1.5, y: 3.5, rot: Math.PI, locked: true };
    const r = arrange(room, items, { seed: 1, iterations: 60 });
    expect(r.variants.length).toBeGreaterThan(0);
    for (const v of r.variants) expect(v.placed[0]).toEqual(room.placed[0]);
  });

  it('melden, wenn etwas nicht passt', () => {
    const room = rectRoom('klein', 1.5, 1.5), bed = item('bed');
    room.placed = [put(bed, 1, 1)];
    expect(arrange(room, [bed], { seed: 1, iterations: 5 })).toEqual({ variants: [], blocked: ['Bett'] });
  });
});
