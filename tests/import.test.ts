import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { importRoomPlan, looksLikeRoomPlan } from '../src/import/roomplan';
import { segmentsFromObject } from '../src/import/scan';
import { fitModel, modelSize } from '../src/import/model';
import { roomFromSegments } from '../src/import/segments';
import { bounds, signedArea, wallGeos } from '../src/model/geometry';

const W = 5, D = 4, H = 2.5;
/** Fläche mit Mittelpunkt und Winkel, der ganze Raum zusätzlich um `turn` gedreht. */
function surface(w: number, h: number, x: number, y: number, z: number, a: number, turn: number, category: string) {
  const c = Math.cos(a + turn), s = Math.sin(a + turn), C = Math.cos(turn), S = Math.sin(turn);
  return {
    dimensions: [w, h, 0], category: { [category]: {} },
    transform: [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, x * C - z * S, y, x * S + z * C, 1],
  };
}
const captured = (turn: number) => ({
  walls: [
    surface(W, H, W / 2, 0, 0, 0, turn, 'wall'), surface(W, H, W / 2, 0, D, Math.PI, turn, 'wall'),
    surface(D, H, 0, 0, D / 2, Math.PI / 2, turn, 'wall'), surface(D, H, W, 0, D / 2, -Math.PI / 2, turn, 'wall'),
  ],
  doors: [surface(0.9, 2, 1, -0.25, 0, 0, turn, 'door')],
  windows: [surface(1.4, 1.2, W, 0.25, 1.5, Math.PI / 2, turn, 'window')],
  openings: [surface(1, 2.1, 0, -0.2, 3, Math.PI / 2, turn, 'opening')],
  objects: [{ ...surface(2, 0.8, 2.5, -0.85, 3.5, Math.PI, turn, 'sofa'), dimensions: [2, 0.8, 0.9] }],
});

describe('RoomPlan-JSON', () => {
  for (const turn of [0, 0.6, 2.4]) it(`erkennt Raum, Öffnungen und Möbel (Drehung ${turn})`, () => {
    const json = JSON.parse(JSON.stringify(captured(turn)));
    expect(looksLikeRoomPlan(json)).toBe(true);
    const { rooms: [{ room, warnings }], furniture } = importRoomPlan(json, 'Test');
    expect(warnings).toEqual([]);
    expect(Math.abs(signedArea(room.walls))).toBeCloseTo(W * D);
    expect(room.height).toBeCloseTo(H);
    const len = (id: string) => wallGeos(room.walls).find((g) => g.wall.id === id)!.length;
    const by = Object.fromEntries(room.openings.map((o) => [o.kind, o]));
    expect(len(by.door.wallId)).toBeCloseTo(W);
    expect(Math.min(by.door.offset, W - by.door.offset - 0.9)).toBeCloseTo(0.55);
    expect(by.window.sill).toBeCloseTo(0.9);
    expect(Math.min(by.window.offset, D - by.window.offset - 1.4)).toBeCloseTo(0.8);
    expect(by.passage.width).toBeCloseTo(1);
    expect(furniture[0]).toMatchObject({ type: 'sofa', width: 2, depth: 0.9, height: 0.8 });
    const b = bounds(room.walls), p = room.placed[0];
    expect(p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY).toBe(true);
  });
  it('lehnt Scans ohne Wände ab', () => {
    expect(() => importRoomPlan({ walls: [] }, 'x')).toThrow(/zu wenige Wände/);
  });
});

describe('Scan mit benannten Objekten', () => {
  it('liest Wände, Tür und Fenster aus Mesh-Namen', () => {
    const root = new THREE.Group();
    root.rotation.y = 0.5;
    const grp = new THREE.Group(); grp.name = 'Walls_grp'; root.add(grp);
    const box = (name: string, w: number, h: number, x: number, y: number, z: number, r = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02)); m.name = name;
      m.position.set(x, y, z); m.rotation.y = r; grp.add(m);
    };
    box('Wall0', W, H, W / 2, H / 2, 0); box('Wall1', W, H, W / 2, H / 2, D);
    box('Wall2', D, H, 0, H / 2, D / 2, Math.PI / 2); box('Wall3', D, H, W, H / 2, D / 2, Math.PI / 2);
    box('Door0', 0.9, 2, 1, 1, 0); box('Window0', 1.2, 1.2, 3, 1.5, D);
    box('Irgendwas', 1, 1, 1, 1, 1);
    const { room, warnings } = roomFromSegments('x', segmentsFromObject(root));
    expect(warnings).toEqual([]);
    expect(signedArea(room.walls)).toBeCloseTo(W * D, 1);
    expect(room.openings.map((o) => o.kind).sort()).toEqual(['door', 'window']);
  });
});

describe('Möbelmodelle', () => {
  it('skaliert auf die echten Maße und stellt auf den Boden', () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(100, 50, 200)); m.position.set(30, 7, -4);
    expect(modelSize(m)).toEqual({ width: 1, height: 0.5, depth: 2 });
    expect(modelSize(m, 1)).toEqual({ width: 2, height: 0.5, depth: 1 });
    const b = new THREE.Box3().setFromObject(fitModel(m, { width: 1.8, depth: 0.9, height: 0.7 }, 1, 0), true);
    expect(b.min.toArray().map((v) => +v.toFixed(4))).toEqual([-0.9, 0, -0.45]);
    expect(b.max.toArray().map((v) => +v.toFixed(4))).toEqual([0.9, 0.7, 0.45]);
  });
});
