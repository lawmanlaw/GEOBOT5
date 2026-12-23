// Runs against `npm run api` after the schema is applied. Uses a software passkey.
import assert from 'node:assert/strict';
import { webcrypto as wc, createHash, randomBytes } from 'node:crypto';
const API = process.env.API || 'http://localhost:8787/api', ORIGIN = 'http://localhost:5173', RP = 'localhost';
const b64 = b => Buffer.from(b).toString('base64url'), h = b => createHash('sha256').update(b).digest();
const RUN = randomBytes(3).toString('hex');
let ip = 0;
class Client {
  constructor() { this.ip = RUN + (++ip); }
  async call(method, path, body, origin = ORIGIN) {
    const r = await fetch(API + path, { method, headers: { origin, cookie: this.cookie || '', 'content-type': 'application/json', 'x-vercel-forwarded-for': this.ip }, ...(method !== 'GET' && method !== 'DELETE' && { body: JSON.stringify(body || {}) }) });
    const s = r.headers.get('set-cookie'); if (s) { this.raw = s; this.cookie = s.split(';')[0]; }
    return { s: r.status, b: await r.json() };
  }
  async create(name, origin = ORIGIN) {
    this.key = await wc.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); this.id = b64(randomBytes(32));
    const { b } = await this.call('POST', '/auth/passkey/start', { kind: 'create' });
    this.last = { id: this.id, alg: -7, name, publicKey: b64(await wc.subtle.exportKey('spki', this.key.publicKey)),
      clientData: b64(JSON.stringify({ type: 'webauthn.create', challenge: b.challenge, origin })), authData: b64(Buffer.concat([h(RP), Buffer.from([0x45, 0, 0, 0, 0])])) };
    return this.call('POST', '/auth/passkey/create', this.last);
  }
  async login(tamper) {
    const { b } = await this.call('POST', '/auth/passkey/start', { kind: 'get' });
    const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: b.challenge, origin: ORIGIN })), ad = Buffer.concat([h(RP), Buffer.from([5, 0, 0, 0, 0])]);
    const raw = Buffer.from(await wc.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.key.privateKey, Buffer.concat([ad, h(cd)])));
    const int = v => { let i = 0; while (i < 31 && !v[i]) i++; v = v.subarray(i); if (v[0] & 128) v = Buffer.concat([Buffer.from([0]), v]); return Buffer.concat([Buffer.from([2, v.length]), v]); };
    const seq = Buffer.concat([int(raw.subarray(0, 32)), int(raw.subarray(32))]), der = Buffer.concat([Buffer.from([0x30, seq.length]), seq]);
    if (tamper) der[der.length - 1] ^= 1;
    return this.call('POST', '/auth/passkey/get', { id: this.id, clientData: b64(cd), authData: b64(ad), signature: b64(der) });
  }
}
const t = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n    ', e.message); process.exitCode = 1; } };
const A = new Client(), B = new Client(), X = new Client();
const here = { lat: -24.6553, lng: 25.9086 }, rep = o => ({ type: 'theft', time: Date.now() - 6e4, note: 'x', ...here, ...o });
let inc, con, al, tok;
await t('create accounts with passkeys', async () => { assert.equal((await A.create('Aone')).s, 200); assert.equal((await B.create('Btwo')).s, 200); assert.match(A.raw, /HttpOnly; Secure; SameSite=Lax/); });
await t('challenge cannot be replayed', async () => assert.equal((await X.call('POST', '/auth/passkey/create', A.last)).s, 400));
await t('passkey from another origin refused', async () => assert.equal((await X.create('Evil', 'https://evil.test')).s, 400));
await t('sign in 20 times, all DER shapes', async () => { for (let i = 0; i < 20; i++) assert.equal((await A.login()).s, 200); });
await t('tampered signature refused', async () => assert.equal((await A.login(true)).s, 400));
await t('foreign origin refused', async () => assert.equal((await A.call('POST', '/incidents', rep(), 'https://evil.test')).s, 403));
await t('guest cannot post', async () => assert.equal((await new Client().call('POST', '/incidents', rep())).s, 401));
await t('report posts, note cleaned and capped', async () => { const r = await A.call('POST', '/incidents', rep({ note: '<script>' + 'y'.repeat(400), role: 'admin', user_id: 'z', confirms: 99 })); assert.equal(r.s, 200); inc = r.b.incident; assert.equal(inc.note.length, 240); assert.equal(inc.confirms, 0); });
await t('bad reports refused', async () => { for (const o of [{ type: 'x' }, { lat: 51, lng: 0 }, { lat: 'a' }, { time: Date.now() + 1e7 }]) assert.equal((await B.call('POST', '/incidents', rep(o))).s, 400); });
await t('public list hides reporter', async () => { const { b } = await B.call('GET', '/incidents'); const i = b.incidents.find(x => x.id === inc.id); assert.equal(i.mine, false); assert.ok(!('user_id' in i)); });
await t("cannot delete someone else's report (403)", async () => assert.equal((await B.call('DELETE', '/incidents/' + inc.id)).s, 403));
await t('own vote refused, repeat and parallel votes count once', async () => { assert.equal((await A.call('POST', `/incidents/${inc.id}/vote`, { kind: 'confirm' })).s, 400); await Promise.all([1, 2, 3, 4].map(() => B.call('POST', `/incidents/${inc.id}/vote`, { kind: 'confirm' }))); assert.equal((await B.call('POST', `/incidents/${inc.id}/vote`, { kind: 'confirm' })).b.confirms, 1); });
await t('three flags hide a report', async () => { let r; for (let i = 0; i < 3; i++) { const c = new Client(); await c.create('F' + i); r = await c.call('POST', `/incidents/${inc.id}/vote`, { kind: 'flag' }); } assert.equal(r.b.hidden, true); assert.ok(!(await B.call('GET', '/incidents')).b.incidents.some(x => x.id === inc.id)); });
await t('report rate limit', async () => { const c = new Client(); await c.create('R'); const s = []; for (let i = 0; i < 6; i++) s.push((await c.call('POST', '/incidents', rep())).s); assert.equal(s[5], 429); });
await t('contacts private, capped at five under a race', async () => { const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => A.call('POST', '/contacts', { name: 'c' + i, phone: '7123456' + i }))); assert.equal(rs.filter(r => r.s === 200).length, 5); con = rs.find(r => r.s === 200).b.contact; assert.equal((await B.call('DELETE', '/contacts/' + con.id)).s, 403); });
await t('alert, track, move, end', async () => { let r = await A.call('POST', '/alerts', { service: 'police', accuracy: 9, ...here }); al = r.b.alert; tok = r.b.token; r = await new Client().call('GET', '/track/' + tok); assert.equal(r.b.state, 'live'); assert.equal((await B.call('POST', `/alerts/${al.id}/move`, here)).s, 403); assert.equal((await B.call('POST', `/alerts/${al.id}/end`)).s, 403); assert.equal((await A.call('POST', `/alerts/${al.id}/move`, { lat: -24.66, lng: 25.91 })).s, 200); await A.call('POST', `/alerts/${al.id}/end`); r = await B.call('GET', '/track/' + tok); assert.equal(r.b.state, 'safe'); assert.ok(!('lat' in r.b)); assert.equal((await A.call('POST', `/alerts/${al.id}/move`, here)).s, 410); });
await t('price comes from the server, no way to self pay', async () => { const r = await A.call('POST', '/orders', { plan: 'tsela', method: 'card', amount: 1, status: 'paid' }); assert.equal(r.b.order.amount, 2500); assert.equal((await A.call('POST', '/admin/orders/' + r.b.order.ref)).s, 403); assert.equal((await A.call('GET', '/me')).b.user.plan, 'motse'); assert.equal((await A.call('POST', '/orders', { plan: 'constructor', method: 'card' })).s, 400); });
await t('admin routes closed', async () => { assert.equal((await A.call('GET', '/admin')).s, 403); assert.equal((await new Client().call('GET', '/admin')).s, 401); });
await t('email codes honest when off', async () => assert.equal((await A.call('POST', '/auth/code', { email: 'a@b.co' })).s, 503));
await t('garbage handled', async () => { assert.equal((await A.call('POST', '/incidents', [])).s, 400); assert.equal((await A.call('GET', '/nope')).s, 404); assert.equal((await A.call('POST', '/auth/passkey/get', {})).s, 400); });
await t('delete account removes everything', async () => { assert.equal((await A.call('DELETE', '/me')).s, 200); assert.equal((await A.login()).s, 400); });
