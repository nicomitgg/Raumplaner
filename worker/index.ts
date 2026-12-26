import { ID, json, MAX_BYTES, sha256, token, TTL_SECONDS, type Env, type Meta } from './shared';

/** Legt ein verschlüsseltes Projekt ab. Der Inhalt ist für den Server nicht lesbar. */
async function create(request: Request, kv: KVNamespace) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Nicht erlaubt.' }, 403);
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) return json({ error: 'Das Projekt ist zu groß.' }, 413);
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return json({ error: 'Das Projekt ist zu groß.' }, 413);
  if (body.byteLength < 28) return json({ error: 'Leere Anfrage.' }, 400);
  const id = token(16), deleteToken = token(24);
  await kv.put(id, body, { expirationTtl: TTL_SECONDS, metadata: { deleteHash: await sha256(deleteToken) } });
  return json({ id, deleteToken, expiresAt: Date.now() + TTL_SECONDS * 1000 }, 201);
}

async function read(id: string, kv: KVNamespace) {
  const data = await kv.get(id, 'arrayBuffer');
  if (!data) return json({ error: 'Nicht gefunden.' }, 404);
  return new Response(data, {
    headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

async function remove(id: string, request: Request, kv: KVNamespace) {
  const { value, metadata } = await kv.getWithMetadata<Meta>(id, 'stream');
  if (!value) return json({ error: 'Nicht gefunden.' }, 404);
  await value.cancel();
  if (metadata?.deleteHash !== await sha256(request.headers.get('X-Delete-Token') ?? '')) return json({ error: 'Nicht erlaubt.' }, 403);
  await kv.delete(id);
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const [, id] = /^\/api\/share(?:\/([^/]+))?$/.exec(pathname) ?? [undefined, null];
    if (id === null || (id !== undefined && !ID.test(id))) return json({ error: 'Nicht gefunden.' }, 404);
    if (!env.SHARES) return json({ error: 'Der Speicher für Links ist nicht eingerichtet.' }, 503);
    if (!id && request.method === 'POST') return create(request, env.SHARES);
    if (id && request.method === 'GET') return read(id, env.SHARES);
    if (id && request.method === 'DELETE') return remove(id, request, env.SHARES);
    return json({ error: 'Nicht erlaubt.' }, 405);
  },
} satisfies ExportedHandler<Env>;
