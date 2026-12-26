import { json, MAX_BYTES, sha256, token, TTL_SECONDS, type Env } from '../../_shared';

/** Legt ein verschlüsseltes Projekt ab. Der Inhalt ist für den Server nicht lesbar. */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.SHARES) return json({ error: 'Der Speicher für Links ist nicht eingerichtet.' }, 503);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Nicht erlaubt.' }, 403);
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) return json({ error: 'Das Projekt ist zu groß.' }, 413);
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return json({ error: 'Das Projekt ist zu groß.' }, 413);
  if (body.byteLength < 28) return json({ error: 'Leere Anfrage.' }, 400);
  const id = token(16), deleteToken = token(24);
  await env.SHARES.put(id, body, { expirationTtl: TTL_SECONDS, metadata: { deleteHash: await sha256(deleteToken) } });
  return json({ id, deleteToken, expiresAt: Date.now() + TTL_SECONDS * 1000 }, 201);
};
