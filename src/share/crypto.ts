/** AES-GCM-Verschlüsselung im Browser. Der Schlüssel verlässt das Gerät nur im Link hinter „#“. */
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function encrypt(data: Uint8Array): Promise<{ bytes: Uint8Array; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data as BufferSource));
  const bytes = new Uint8Array(12 + ct.length);
  bytes.set(iv); bytes.set(ct, 12);
  return { bytes, key: b64url(raw) };
}

export async function decrypt(bytes: Uint8Array, key: string): Promise<Uint8Array> {
  try {
    const k = await crypto.subtle.importKey('raw', unb64url(key), 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, k, bytes.slice(12)));
  } catch {
    throw new Error('Der Link ist unvollständig oder beschädigt.');
  }
}
