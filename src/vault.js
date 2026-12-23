// Private records. Encrypted on this device with the person's PIN. Nothing here ever calls the network.
import { store } from './data.js';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function key(pin, salt) {
  const m = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, m, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function openVault(pin) {
  const v = store.get('vault'); if (!v) return [];
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(v.i) }, await key(pin, un(v.s)), un(v.c)))); }
  catch { throw new Error('That PIN does not open your records.'); }
}
export async function addRecord(pin, note) {
  const list = [{ t: Date.now(), n: note }, ...await openVault(pin)];
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  store.set('vault', { s: b64(salt), i: b64(iv), c: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pin, salt), new TextEncoder().encode(JSON.stringify(list)))) });
  return list;
}
