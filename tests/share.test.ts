import { describe, expect, it } from 'vitest';
import { newProject } from '../src/model/create';
import { pack, unpack, withoutPhotos } from '../src/share/bundle';
import { parseShareLink } from '../src/share/client';
import { decrypt, encrypt } from '../src/share/crypto';
import { livingRoom } from './helpers';

const project = () => {
  const { room, items } = livingRoom();
  const p = newProject('Test', room);
  p.furniture = items.map((i) => (i.type === 'sofa' ? { ...i, modelId: 'm1' } : i));
  room.background = { blobId: 'b1', pxWidth: 10, pxHeight: 10, metersPerPx: 0.1, x: 0, y: 0, rot: 0, opacity: 1, calibrated: true };
  return p;
};
const blob = (n: number) => ({ data: new Uint8Array(1000).fill(n).buffer as ArrayBuffer, mime: 'image/png' });

describe('Teilen', () => {
  it('packt, verschlüsselt und stellt alles wieder her', async () => {
    const p = project(), zip = await pack(p, new Map([['m1', blob(1)], ['b1', blob(2)]]));
    const { bytes, key } = await encrypt(zip);
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('project.json');
    const out = await unpack(await decrypt(bytes, key));
    expect(out.project).toEqual(p);
    expect(new Uint8Array(out.blobs.get('m1')!.data)[5]).toBe(1);
  });
  it('lehnt falsche Schlüssel und fremde Dateien ab', async () => {
    const a = await encrypt(new Uint8Array(50)), b = await encrypt(new Uint8Array(50));
    await expect(decrypt(a.bytes, b.key)).rejects.toThrow(/Link/);
    await expect(unpack(new Uint8Array(50))).rejects.toThrow(/beschädigt/);
  });
  it('lehnt ungültige Projekte ab', async () => {
    const p = project(); p.rooms[0].placed[0].itemId = 'weg';
    await expect(unpack(await pack(p, new Map([['m1', blob(1)], ['b1', blob(2)]])))).rejects.toThrow(/Projektformat/);
  });
  it('lässt das Grundriss-Foto auf Wunsch weg', async () => {
    const zip = await pack(withoutPhotos(project()), new Map([['m1', blob(1)]]));
    expect((await unpack(zip)).project.rooms[0].background).toBeUndefined();
  });
  it('erkennt Links', () => {
    const id = 'a'.repeat(22), key = 'B'.repeat(43);
    expect(parseShareLink(`https://x.pages.dev/#/s/${id}/${key} `)).toEqual({ id, key });
    expect(parseShareLink('https://x.pages.dev/')).toBeUndefined();
  });
});
