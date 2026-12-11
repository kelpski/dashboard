/** Demo replacement for server/src/lib/crypto.ts: same formats, pure JS (no node:crypto in the browser). */
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256 as sha2 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';

const N = 16384;
const enc = new TextEncoder();
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64url = (b: Uint8Array) => toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const derive = (pw: string, salt: Uint8Array, n: number, len: number) => scryptAsync(enc.encode(pw.normalize('NFKC')), salt, { N: n, r: 8, p: 1, dkLen: len });
const same = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
};

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${toB64(salt)}$${toB64(await derive(pw, salt, N, 32))}`;
}
export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [alg, n, saltB64, keyB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const key = fromB64(keyB64);
  return same(key, await derive(pw, fromB64(saltB64), Number(n), key.length));
}

export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));
export const sha256 = (s: string) => bytesToHex(sha2(enc.encode(s)));

// Secrets at rest: the demo stores nothing secret, so values are only encoded (clearly marked).
export const encrypt = (plain: string) => `demo.${b64url(enc.encode(plain))}`;
export function decrypt(v: string): string {
  if (!v.startsWith('demo.')) throw new Error('Unknown ciphertext version');
  return new TextDecoder().decode(fromB64(v.slice(5)));
}

// TOTP (RFC 6238, SHA-1, 6 digits, 30 s)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Invalid base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Uint8Array.from(out);
}
export function totp(secretB32: string, time = Date.now(), step = 30): string {
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(time / 1000 / step)));
  const h = hmac(sha1, base32Decode(secretB32), counter);
  const o = h[h.length - 1] & 15;
  const code = (new DataView(h.buffer, h.byteOffset).getUint32(o) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}
export function totpStep(secretB32: string, code: string, time = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  for (const d of [-1, 0, 1]) if (totp(secretB32, time + d * 30_000) === code) return Math.floor((time + d * 30_000) / 30_000);
  return null;
}
export const verifyTotp = (secretB32: string, code: string, time = Date.now()) => totpStep(secretB32, code, time) !== null;
export const newTotpSecret = () => base32Encode(randomBytes(20));
export const recoveryCodes = () => Array.from({ length: 8 }, () => bytesToHex(randomBytes(5)).match(/.{5}/g)!.join('-'));
