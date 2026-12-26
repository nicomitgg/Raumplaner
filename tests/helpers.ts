import { newOpening, rectRoom } from '../src/model/create';
import { TYPE_INFO, type FurnitureItem, type FurnitureType, type Room } from '../src/model/types';

export const item = (type: FurnitureType, id: string = type, size = TYPE_INFO[type].size): FurnitureItem => ({
  id, name: TYPE_INFO[type].label, type, width: size[0], depth: size[1], height: size[2], color: '#888888', modelTurn: 0, modelTilt: 0,
});
export const put = (it: FurnitureItem, x: number, y: number, rot = 0, id = `p-${it.id}`) =>
  ({ id, itemId: it.id, x, y, rot, locked: false });

export function livingRoom(): { room: Room; items: FurnitureItem[] } {
  const room = rectRoom('Wohnzimmer', 5, 4);
  room.openings.push({ ...newOpening('door', room.walls[0].id, 5), offset: 0.3 }, newOpening('window', room.walls[2].id, 5));
  const items = [item('sofa'), item('tv'), item('table'), item('chair'), item('shelf'), item('coffeetable'), item('rug')];
  room.placed = [
    ...items.filter((i) => i.type !== 'chair').map((i) => put(i, 2.5, 2)),
    ...[0, 1, 2, 3].map((n) => put(items[3], 2.5, 2, 0, `chair-${n}`)),
  ];
  return { room, items };
}
