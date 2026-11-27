/**
 * Password hashing with PBKDF2-SHA256 (WebCrypto). Only the hash and salt are
 * stored. In this offline demo the check runs on the device; in Phase 2 it
 * moves to the server and the client never sees a hash.
 */
export const PASSWORD_MIN = 8;
const ITERATIONS = 100_000;

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export async function hashPassword(password: string, saltB64?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltB64 ? fromB64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return { hash: toB64(new Uint8Array(bits)), salt: toB64(salt) };
}

export async function verifyPassword(password: string, hash: string, salt: string): Promise<boolean> {
  const candidate = (await hashPassword(password, salt)).hash;
  // Length-independent comparison of the two base64 strings.
  let diff = candidate.length ^ hash.length;
  for (let i = 0; i < Math.max(candidate.length, hash.length); i++) diff |= (candidate.charCodeAt(i) || 0) ^ (hash.charCodeAt(i) || 0);
  return diff === 0;
}
