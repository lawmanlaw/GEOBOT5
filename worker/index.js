// GeoBots API. One Worker, one D1 database, no dependencies.
const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const TYPES = ['robbery', 'assault', 'burglary', 'vehicle', 'theft', 'suspicious'];
const SERVICES = ['police', 'ambulance', 'fire'];
const PRICES = { tsela: 2500, sireletsa: 5000 }; // thebe a month. The browser never sends a price.
const METHODS = ['card', 'orange', 'myzaka', 'smega', 'bank'];
const COOKIE = '__Host-gb';
const FLAGS_TO_HIDE = 3;

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Fail(status, message); };

const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { try { return Uint8Array.from(atob(String(s ?? '!').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); } catch { throw new Fail(400, 'That request was not readable.'); } };
const random = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));
const id = () => crypto.randomUUID();
const text = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, max);
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

function place(b) { // Botswana only
  need(Number.isFinite(b.lat) && Number.isFinite(b.lng), 400, 'That location is not valid.');
  need(b.lat > -27.1 && b.lat < -17.7 && b.lng > 19.9 && b.lng < 29.5, 400, 'GeoBots only covers Botswana for now.');
}

async function limit(db, key, max, windowMs) {
  const now = Date.now();
  const r = await db.prepare(`INSERT INTO limits (key, n, reset_at) VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET n = CASE WHEN reset_at < ?3 THEN 1 ELSE n + 1 END,
    reset_at = CASE WHEN reset_at < ?3 THEN ?2 ELSE reset_at END RETURNING n`).bind(key, now + windowMs, now).first();
  need(r.n <= max, 429, 'Too many tries. Wait a while, then try again.');
}

const audit = (db, actor, action, target) =>
  db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').bind(id(), actor, action, target, Date.now());

function allowedOrigin(env, origin) {
  if (!origin) return false;
  if (env.ORIGINS.split(',').includes(origin)) return true;
  return !!env.PREVIEW_ORIGIN && new RegExp(env.PREVIEW_ORIGIN).test(origin);
}

/* Sessions */
async function currentUser(c) {
  const raw = (c.req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(COOKIE + '='));
  if (!raw) return null;
  c.sessionHash = await sha(raw.slice(COOKIE.length + 1));
  return c.db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.hash = ? AND s.expires_at > ?`).bind(c.sessionHash, Date.now()).first();
}
const setCookie = (c, v, age) => c.out.append('set-cookie', `${COOKIE}=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`);
async function signIn(c, user) {
  const token = random(32);
  await c.db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha(token), user.id, Date.now() + 30 * DAY).run();
  setCookie(c, token, 30 * 86400);
  return profile(c, user);
}
async function profile(c, u) {
  const [contacts, order, alert] = await c.db.batch([
    c.db.prepare('SELECT id, name, phone FROM contacts WHERE user_id = ? ORDER BY created_at').bind(u.id),
    c.db.prepare("SELECT ref, plan, amount, method, created_at AS createdAt FROM orders WHERE user_id = ? AND status = 'waiting'").bind(u.id),
    c.db.prepare('SELECT id, service, started_at AS startedAt FROM alerts WHERE user_id = ? AND ended_at IS NULL AND expires_at > ? ORDER BY started_at DESC LIMIT 1').bind(u.id, Date.now())
  ]);
  const plan = u.plan_until && u.plan_until > Date.now() ? u.plan : 'motse';
  return { user: { name: u.name, email: u.email, admin: u.role === 'admin', plan, contacts: contacts.results, order: order.results[0] || null, alert: alert.results[0] || null } };
}

/* Passkeys */
async function challenge(c, kind) {
  const v = random(32);
  await c.db.prepare('INSERT INTO challenges VALUES (?,?,?)').bind(v, kind, Date.now() + 5 * MIN).run();
  return v;
}
async function checkClient(c, clientDataJSON, type, kind) {
  let d; try { d = JSON.parse(new TextDecoder().decode(clientDataJSON)); } catch { throw new Fail(400, 'That passkey reply was not readable.'); }
  need(d.type === type && d.origin === c.origin, 400, 'That passkey belongs to a different site.');
  const used = await c.db.prepare('DELETE FROM challenges WHERE id = ? AND kind = ? AND expires_at > ? RETURNING id').bind(String(d.challenge), kind, Date.now()).first();
  need(used, 400, 'That took too long. Try again.');
}
async function checkAuthData(c, a) {
  need(a.length >= 37 && same(b64u(a.slice(0, 32)), await sha(new URL(c.origin).hostname)), 400, 'That passkey belongs to a different site.');
  need((a[32] & 5) === 5, 400, 'Confirm with your fingerprint, face or screen lock.');
  return new DataView(a.buffer, a.byteOffset).getUint32(33);
}
function derToRaw(der) {
  const out = new Uint8Array(64); let p = der[1] & 128 ? 3 : 2;
  for (const end of [32, 64]) {
    const n = der[p + 1]; let v = der.slice(p + 2, p + 2 + n); p += 2 + n;
    while (v.length > 32) v = v.slice(1);
    out.set(v, end - v.length);
  }
  return out;
}
const keyAlg = alg => alg === -7 ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

/* Email codes */
async function sendCode(env, email, code) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject: `${code} is your GeoBots code`,
      text: `Your GeoBots sign in code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, ignore this email. GeoBots will never ask you to share it.` })
  });
  if (!r.ok) { console.error('resend', r.status); throw new Fail(502, 'The code could not be sent. Try again, or use a passkey.'); }
}
const emailReady = env => !!(env.RESEND_API_KEY && env.MAIL_FROM);

const incidentOut = (r, uid) => ({ id: r.id, type: r.type, lat: r.lat, lng: r.lng, note: r.note, time: r.happened_at,
  confirms: r.confirms, mine: !!uid && r.user_id === uid, ...(r.status !== 'live' && { hidden: true }) });
const ownAlert = async (c, x) => { const a = await c.db.prepare('SELECT * FROM alerts WHERE id = ?').bind(x).first();
  need(a, 404, 'That alert was not found.'); need(a.user_id === c.user.id, 403, 'That alert is not yours.'); return a; };

/* Routes: [method, pattern, access, handler]. Access: 0 anyone, 1 signed in, 2 admin */
const R = [
  ['GET', '/health', 0, async c => { await c.db.prepare('SELECT 1').first(); return { ok: true }; }],
  ['GET', '/me', 0, async c => ({ emailReady: emailReady(c.env), ...(c.user ? await profile(c, c.user) : { user: null }) })],

  ['POST', '/auth/code', 0, async (c, b) => {
    need(emailReady(c.env), 503, 'Email codes are not switched on yet. Use a passkey.');
    const email = text(b.email, 254).toLowerCase();
    need(/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/.test(email), 400, 'Check the email address.');
    await limit(c.db, 'code:' + email, 5, HOUR); await limit(c.db, 'codeip:' + c.ip, 20, HOUR); await limit(c.db, 'codeall', 300, DAY);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
    await c.db.prepare('INSERT OR REPLACE INTO codes VALUES (?,?,?,0)').bind(email, await sha(email + ':' + code), Date.now() + 10 * MIN).run();
    await sendCode(c.env, email, code);
    return { ok: true };
  }],
  ['POST', '/auth/verify', 0, async (c, b) => {
    const email = text(b.email, 254).toLowerCase(), code = text(b.code, 6);
    await limit(c.db, 'verify:' + email, 20, HOUR);
    // Count the try before checking it, so parallel guesses cannot share one attempt.
    const row = await c.db.prepare('UPDATE codes SET attempts = attempts + 1 WHERE email = ? AND expires_at > ? AND attempts < 5 RETURNING hash').bind(email, Date.now()).first();
    need(row && same(row.hash, await sha(email + ':' + code)), 400, 'That code is wrong or has expired.');
    const used = await c.db.prepare('DELETE FROM codes WHERE email = ? AND hash = ? RETURNING email').bind(email, row.hash).first();
    need(used, 400, 'That code has already been used.');
    await c.db.prepare('INSERT INTO users (id, email, name, created_at) VALUES (?,?,?,?) ON CONFLICT(email) DO NOTHING')
      .bind(id(), email, text(b.name, 40) || email.split('@')[0].slice(0, 40), Date.now()).run();
    return signIn(c, await c.db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first());
  }],
  ['POST', '/auth/passkey/start', 0, async (c, b) => {
    const kind = b.kind === 'create' ? 'create' : 'get';
    await limit(c.db, 'pkip:' + c.ip, 40, HOUR); await limit(c.db, 'pkall', 5000, DAY);
    return { challenge: await challenge(c, kind), rpId: new URL(c.origin).hostname, userHandle: random(16) };
  }],
  ['POST', '/auth/passkey/create', 0, async (c, b) => {
    const name = text(b.name, 40); need(name, 400, 'Add your name first.');
    await limit(c.db, 'newip:' + c.ip, 10, DAY); await limit(c.db, 'newall', 500, DAY);
    await checkClient(c, unb64u(b.clientData), 'webauthn.create', 'create');
    const counter = await checkAuthData(c, unb64u(b.authData));
    need((b.alg === -7 || b.alg === -257) && /^[\w-]{16,1400}$/.test(b.id || ''), 400, 'This device made a passkey GeoBots cannot use.');
    try { await crypto.subtle.importKey('spki', unb64u(b.publicKey), keyAlg(b.alg), false, ['verify']); } catch { throw new Fail(400, 'This device made a passkey GeoBots cannot use.'); }
    need(!await c.db.prepare('SELECT 1 FROM passkeys WHERE id = ?').bind(b.id).first(), 409, 'That passkey is already in use. Sign in with it instead.');
    const u = { id: id(), name, email: null, role: 'member', plan: 'motse' };
    await c.db.batch([
      c.db.prepare('INSERT INTO users (id, name, created_at) VALUES (?,?,?)').bind(u.id, name, Date.now()),
      c.db.prepare('INSERT INTO passkeys VALUES (?,?,?,?,?,?)').bind(b.id, u.id, b.publicKey, b.alg, counter, Date.now())
    ]);
    return signIn(c, u);
  }],
  ['POST', '/auth/passkey/get', 0, async (c, b) => {
    const client = unb64u(b.clientData), auth = unb64u(b.authData), sig = unb64u(b.signature);
    await checkClient(c, client, 'webauthn.get', 'get');
    const counter = await checkAuthData(c, auth);
    const k = await c.db.prepare('SELECT * FROM passkeys WHERE id = ?').bind(String(b.id)).first();
    need(k, 400, 'No GeoBots account uses that passkey. Create an account instead.');
    const key = await crypto.subtle.importKey('spki', unb64u(k.spki), keyAlg(k.alg), false, ['verify']);
    const signed = new Uint8Array(auth.length + 32); signed.set(auth); signed.set(new Uint8Array(await crypto.subtle.digest('SHA-256', client)), auth.length);
    const ok = await crypto.subtle.verify(k.alg === -7 ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', key, k.alg === -7 ? derToRaw(sig) : sig, signed);
    need(ok && !(counter && counter <= k.counter), 400, 'That passkey could not be checked. Try again.');
    await c.db.prepare('UPDATE passkeys SET counter = ? WHERE id = ?').bind(counter, k.id).run();
    return signIn(c, await c.db.prepare('SELECT * FROM users WHERE id = ?').bind(k.user_id).first());
  }],
  ['POST', '/auth/out', 0, async c => { if (c.sessionHash) await c.db.prepare('DELETE FROM sessions WHERE hash = ?').bind(c.sessionHash).run(); setCookie(c, '', 0); return { ok: true }; }],
  ['DELETE', '/me', 1, async c => { await c.db.prepare('DELETE FROM users WHERE id = ?').bind(c.user.id).run(); setCookie(c, '', 0); return { ok: true }; }],

  ['GET', '/incidents', 0, async c => {
    const { results } = await c.db.prepare(`SELECT * FROM incidents WHERE happened_at > ?1 AND (status = 'live' OR (status = 'hidden' AND user_id = ?2))
      ORDER BY happened_at DESC LIMIT 1000`).bind(Date.now() - 30 * DAY, c.user?.id || '').all();
    return { incidents: results.map(r => incidentOut(r, c.user?.id)) };
  }],
  ['POST', '/incidents', 1, async (c, b) => {
    need(TYPES.includes(b.type), 400, 'Choose what happened.'); place(b);
    const now = Date.now(), t = Number(b.time);
    need(Number.isFinite(t) && t <= now + MIN && t > now - 7 * DAY, 400, 'Reports can go back 7 days.');
    await limit(c.db, 'report:' + c.user.id, 5, HOUR);
    const r = { id: id(), user_id: c.user.id, type: b.type, lat: b.lat, lng: b.lng, note: text(b.note, 240), happened_at: Math.round(t), confirms: 0, status: 'live' };
    await c.db.prepare('INSERT INTO incidents (id,user_id,type,lat,lng,note,happened_at,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(r.id, r.user_id, r.type, r.lat, r.lng, r.note, r.happened_at, now).run();
    return { incident: incidentOut(r, c.user.id) };
  }],
  ['DELETE', '/incidents/:id', 1, async (c, b, x) => {
    const r = await c.db.prepare('SELECT user_id FROM incidents WHERE id = ?').bind(x).first();
    need(r, 404, 'That report was not found.'); need(r.user_id === c.user.id || c.user.role === 'admin', 403, 'That report is not yours.');
    await c.db.batch([c.db.prepare('DELETE FROM incidents WHERE id = ?').bind(x), audit(c.db, c.user.id, 'incident.delete', x)]);
    return { ok: true };
  }],
  ['POST', '/incidents/:id/vote', 1, async (c, b, x) => {
    need(b.kind === 'confirm' || b.kind === 'flag', 400, 'That vote is not valid.');
    const r = await c.db.prepare("SELECT user_id FROM incidents WHERE id = ? AND status = 'live'").bind(x).first();
    need(r, 404, 'That report was not found.'); need(r.user_id !== c.user.id, 400, 'You cannot vote on your own report.');
    await limit(c.db, 'vote:' + c.user.id, 60, HOUR);
    // Counts are recomputed from the votes table, so repeats and races cannot inflate them.
    await c.db.batch([
      c.db.prepare('INSERT OR IGNORE INTO votes VALUES (?,?,?)').bind(x, c.user.id, b.kind),
      c.db.prepare(`UPDATE incidents SET confirms = (SELECT count(*) FROM votes WHERE incident_id = ?1 AND kind = 'confirm'),
        flags = (SELECT count(*) FROM votes WHERE incident_id = ?1 AND kind = 'flag') WHERE id = ?1`).bind(x),
      c.db.prepare("UPDATE incidents SET status = 'hidden' WHERE id = ? AND flags >= ? AND flags > confirms").bind(x, FLAGS_TO_HIDE)
    ]);
    const n = await c.db.prepare('SELECT confirms, status FROM incidents WHERE id = ?').bind(x).first();
    return { confirms: n.confirms, hidden: n.status !== 'live' };
  }],
  ['GET', '/notices', 0, async c => ({ notices: (await c.db.prepare('SELECT id, kind, title, body, source, created_at AS time FROM notices ORDER BY created_at DESC LIMIT 100').all()).results })],

  ['POST', '/contacts', 1, async (c, b) => {
    const name = text(b.name, 40), phone = text(b.phone, 20).replace(/[^\d+]/g, '');
    need(name, 400, 'Add a name.'); need(/^\+?\d{7,15}$/.test(phone), 400, 'Check the phone number.');
    const r = { id: id(), name, phone };
    const done = await c.db.prepare('INSERT INTO contacts SELECT ?1,?2,?3,?4,?5 WHERE (SELECT count(*) FROM contacts WHERE user_id = ?2) < 5 RETURNING id').bind(r.id, c.user.id, name, phone, Date.now()).first();
    need(done, 400, 'You can keep five trusted contacts. Remove one first.');
    return { contact: r };
  }],
  ['DELETE', '/contacts/:id', 1, async (c, b, x) => {
    const r = await c.db.prepare('SELECT user_id FROM contacts WHERE id = ?').bind(x).first();
    need(r, 404, 'That contact was not found.'); need(r.user_id === c.user.id, 403, 'That contact is not yours.');
    await c.db.prepare('DELETE FROM contacts WHERE id = ?').bind(x).run(); return { ok: true };
  }],

  ['POST', '/alerts', 1, async (c, b) => {
    need(SERVICES.includes(b.service), 400, 'Choose who you need.'); place(b);
    await limit(c.db, 'alert:' + c.user.id, 20, HOUR);
    const token = random(16), now = Date.now(), a = { id: id(), service: b.service, startedAt: now };
    await c.db.batch([
      c.db.prepare('UPDATE alerts SET ended_at = ?, lat = NULL, lng = NULL WHERE user_id = ? AND ended_at IS NULL').bind(now, c.user.id),
      c.db.prepare('INSERT INTO alerts (id,token_hash,user_id,service,lat,lng,accuracy,started_at,updated_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(a.id, await sha(token), c.user.id, b.service, b.lat, b.lng, Number(b.accuracy) || null, now, now, now + 6 * HOUR)
    ]);
    return { alert: a, token };
  }],
  ['POST', '/alerts/:id/move', 1, async (c, b, x) => {
    place(b); const a = await ownAlert(c, x); need(!a.ended_at && a.expires_at > Date.now(), 410, 'That alert has ended.');
    await c.db.prepare('UPDATE alerts SET lat = ?, lng = ?, accuracy = ?, updated_at = ? WHERE id = ? AND ended_at IS NULL').bind(b.lat, b.lng, Number(b.accuracy) || null, Date.now(), x).run();
    return { ok: true };
  }],
  ['POST', '/alerts/:id/end', 1, async (c, b, x) => {
    await ownAlert(c, x);
    await c.db.prepare('UPDATE alerts SET ended_at = ?, lat = NULL, lng = NULL, accuracy = NULL WHERE id = ? AND ended_at IS NULL').bind(Date.now(), x).run();
    return { ok: true };
  }],
  ['GET', '/track/:token', 0, async (c, b, x) => {
    const a = await c.db.prepare('SELECT a.*, u.name FROM alerts a JOIN users u ON u.id = a.user_id WHERE token_hash = ?').bind(await sha(x)).first();
    need(a, 404, 'This tracking link is not valid.');
    if (a.ended_at) return { name: a.name, state: 'safe', at: a.ended_at };
    if (a.expires_at < Date.now()) return { name: a.name, state: 'expired', at: a.updated_at };
    return { name: a.name, state: 'live', service: a.service, lat: a.lat, lng: a.lng, accuracy: a.accuracy, at: a.updated_at };
  }],

  ['POST', '/orders', 1, async (c, b) => {
    need(Object.hasOwn(PRICES, b.plan), 400, 'Choose a plan.'); need(METHODS.includes(b.method), 400, 'Choose how you want to pay.');
    await limit(c.db, 'order:' + c.user.id, 10, DAY);
    const ref = 'GB-' + random(6).replace(/[-_]/g, 'X').toUpperCase();
    await c.db.batch([
      c.db.prepare("UPDATE orders SET status = 'cancelled' WHERE user_id = ? AND status = 'waiting'").bind(c.user.id),
      c.db.prepare('INSERT INTO orders (id,ref,user_id,plan,amount,method,created_at) VALUES (?,?,?,?,?,?,?)').bind(id(), ref, c.user.id, b.plan, PRICES[b.plan], b.method, Date.now())
    ]);
    return { order: { ref, plan: b.plan, amount: PRICES[b.plan], method: b.method } };
  }],
  ['DELETE', '/orders', 1, async c => { await c.db.prepare("UPDATE orders SET status = 'cancelled' WHERE user_id = ? AND status = 'waiting'").bind(c.user.id).run(); return { ok: true }; }],

  ['GET', '/admin', 2, async c => {
    const [q, o, n] = await c.db.batch([
      c.db.prepare("SELECT id, type, note, flags, confirms, status, happened_at AS time FROM incidents WHERE status = 'hidden' OR flags > 0 ORDER BY flags DESC LIMIT 100"),
      c.db.prepare("SELECT o.ref, o.plan, o.amount, o.method, u.name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.status = 'waiting' ORDER BY o.created_at LIMIT 100"),
      c.db.prepare("SELECT (SELECT count(*) FROM users) AS members, (SELECT count(*) FROM incidents WHERE status = 'live') AS reports")
    ]);
    return { queue: q.results, orders: o.results, totals: n.results[0] };
  }],
  ['POST', '/admin/incidents/:id', 2, async (c, b, x) => {
    need(b.status === 'live' || b.status === 'removed', 400, 'That status is not valid.');
    await c.db.batch([
      c.db.prepare('UPDATE incidents SET status = ?, flags = 0 WHERE id = ?').bind(b.status, x),
      c.db.prepare("DELETE FROM votes WHERE incident_id = ? AND kind = 'flag'").bind(x), audit(c.db, c.user.id, 'incident.' + b.status, x)]);
    return { ok: true };
  }],
  ['POST', '/admin/orders/:ref', 2, async (c, b, x) => {
    const o = await c.db.prepare("UPDATE orders SET status = 'paid', paid_at = ? WHERE ref = ? AND status = 'waiting' RETURNING user_id, plan").bind(Date.now(), x).first();
    need(o, 404, 'That order is not waiting.');
    await c.db.batch([c.db.prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').bind(o.plan, Date.now() + 31 * DAY, o.user_id), audit(c.db, c.user.id, 'order.paid', x)]);
    return { ok: true };
  }],
  ['POST', '/admin/notices', 2, async (c, b) => {
    const n = { id: id(), kind: b.kind, title: text(b.title, 80), body: text(b.body, 600), source: text(b.source, 80) };
    need(['wanted', 'missing'].includes(n.kind) && n.title && n.body && n.source, 400, 'A notice needs a title, details and an official source.');
    await c.db.batch([c.db.prepare('INSERT INTO notices VALUES (?,?,?,?,?,?)').bind(n.id, n.kind, n.title, n.body, n.source, Date.now()), audit(c.db, c.user.id, 'notice.add', n.id)]);
    return { ok: true };
  }],
  ['DELETE', '/admin/notices/:id', 2, async (c, b, x) => { await c.db.batch([c.db.prepare('DELETE FROM notices WHERE id = ?').bind(x), audit(c.db, c.user.id, 'notice.delete', x)]); return { ok: true }; }]
].map(([m, p, a, h]) => ({ m, a, h, re: new RegExp('^/api' + p.replace(/:\w+/, '([\\w-]{1,64})') + '$') }));

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), out = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const reply = (body, status = 200) => { out.set('content-type', 'application/json'); return new Response(JSON.stringify(body), { status, headers: out }); };
    try {
      const hit = R.filter(r => r.re.test(url.pathname));
      need(hit.length, 404, 'Nothing here.');
      const route = hit.find(r => r.m === req.method); need(route, 405, 'That is not allowed here.');
      const origin = req.headers.get('origin');
      if (req.method !== 'GET') need(allowedOrigin(env, origin), 403, 'Requests from this site are not allowed.');
      const c = { req, env, out, origin, db: env.DB, ip: req.headers.get('x-vercel-forwarded-for') || req.headers.get('cf-connecting-ip') || 'local' };
      c.user = await currentUser(c);
      need(!route.a || c.user, 401, 'Sign in first.'); need(route.a < 2 || c.user.role === 'admin', 403, 'Only the GeoBots team can do that.');
      let body = {};
      if (req.method === 'POST') {
        const raw = await req.text(); need(raw.length < 16384, 413, 'That is too much text.');
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new Fail(400, 'That request was not readable.'); }
        need(body && typeof body === 'object' && !Array.isArray(body), 400, 'That request was not readable.');
      }
      return reply(await route.h(c, body, url.pathname.match(route.re)[1]));
    } catch (e) {
      if (e instanceof Fail) return reply({ error: e.message }, e.status);
      console.error(JSON.stringify({ path: url.pathname.replace(/track\/.*/, 'track'), error: String(e?.stack || e) }));
      return reply({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  },
  async scheduled(event, env) { // daily tidy up
    const now = Date.now();
    await env.DB.batch(['sessions', 'codes', 'challenges'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE expires_at < ?`).bind(now))
      .concat(env.DB.prepare('DELETE FROM limits WHERE reset_at < ?').bind(now), env.DB.prepare('DELETE FROM alerts WHERE expires_at < ?').bind(now - 7 * DAY)));
  }
};
