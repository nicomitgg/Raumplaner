/// <reference types="@cloudflare/workers-types" />
export interface Env { SHARES?: KVNamespace; ASSETS: Fetcher }
export interface Meta { deleteHash: string }

export const MAX_BYTES = 24 * 1024 * 1024;
export const TTL_SECONDS = 90 * 24 * 3600;
export const ID = /^[A-Za-z0-9_-]{22}$/;

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export const token = (bytes: number) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function sha256(s: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
