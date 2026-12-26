import { WebIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const MAX_TEXTURE = 1024;
const MAX_TRIANGLES = 120_000;

async function shrinkImage(data: Uint8Array, mime: string) {
  const bmp = await createImageBitmap(new Blob([data as BlobPart], { type: mime }));
  const f = Math.min(1, MAX_TEXTURE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  // PNG bleibt PNG, weil dort Transparenz stecken kann.
  const type = mime === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.82));
  return blob ? { data: new Uint8Array(await blob.arrayBuffer()), type } : undefined;
}

/** Verkleinert große Modelle für Handy und Teilen-Link. Schlägt das fehl, bleibt das Original. */
export async function optimizeGlb(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (buf.byteLength < 1_500_000) return buf;
  try {
    await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
    const io = new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = new TextDecoder().decode(buf.slice(0, 4)) === 'glTF'
      ? await io.readBinary(new Uint8Array(buf))
      : await io.readJSON({ json: JSON.parse(new TextDecoder().decode(buf)), resources: {} });
    await doc.transform(dedup(), weld());
    let tris = 0;
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
      tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3;
    }
    if (tris > MAX_TRIANGLES) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIANGLES / tris, error: 0.01 }));
    for (const t of doc.getRoot().listTextures()) {
      const img = t.getImage();
      if (!img || !/^image\/(png|jpeg|webp)$/.test(t.getMimeType())) continue;
      const small = await shrinkImage(img, t.getMimeType());
      if (small && small.data.byteLength < img.byteLength) t.setImage(small.data).setMimeType(small.type);
    }
    await doc.transform(prune());
    const out = await io.writeBinary(doc);
    return out.byteLength < buf.byteLength ? (out.slice().buffer as ArrayBuffer) : buf;
  } catch (e) {
    console.warn('Modell konnte nicht verkleinert werden', e);
    return buf;
  }
}
