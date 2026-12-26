import { ID, json, sha256, type Env, type Meta } from '../../_shared';

export const onRequestGet: PagesFunction<Env, 'id'> = async ({ params, env }) => {
  const id = String(params.id);
  if (!env.SHARES) return json({ error: 'Der Speicher für Links ist nicht eingerichtet.' }, 503);
  const data = ID.test(id) ? await env.SHARES.get(id, 'arrayBuffer') : null;
  if (!data) return json({ error: 'Nicht gefunden.' }, 404);
  return new Response(data, {
    headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
};

export const onRequestDelete: PagesFunction<Env, 'id'> = async ({ params, env, request }) => {
  const id = String(params.id);
  if (!env.SHARES) return json({ error: 'Der Speicher für Links ist nicht eingerichtet.' }, 503);
  if (!ID.test(id)) return json({ error: 'Nicht gefunden.' }, 404);
  const { value, metadata } = await env.SHARES.getWithMetadata<Meta>(id, 'stream');
  if (!value) return json({ error: 'Nicht gefunden.' }, 404);
  await value.cancel();
  if (metadata?.deleteHash !== await sha256(request.headers.get('X-Delete-Token') ?? '')) return json({ error: 'Nicht erlaubt.' }, 403);
  await env.SHARES.delete(id);
  return json({ ok: true });
};
