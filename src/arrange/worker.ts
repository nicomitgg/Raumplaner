import type { FurnitureItem, Room } from '../model/types';
import { arrange } from './arrange';

self.onmessage = (e: MessageEvent<{ room: Room; items: FurnitureItem[]; seed: number }>) => {
  const { room, items, seed } = e.data;
  self.postMessage(arrange(room, items, { seed }));
};
