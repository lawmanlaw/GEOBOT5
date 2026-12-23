// GeoBots API. One Worker, one D1 database, no dependencies.
const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const TYPES = ['robbery', 'assault', 'burglary', 'vehicle', 'theft', 'suspicious', 'unsafe'];
const REASONS = ['dark', 'muggings', 'empty', 'drinking'];
const OUTCOMES = ['helped', 'false', 'handover', 'test'];
const SERVICES = ['police', 'ambulance', 'fire'];
const PRICES = { legae: 2500, tsela: 5000 }; // thebe a month. The browser never sends a price.
const METHODS = ['card', 'orange', 'myzaka', 'smega', 'bank'];
const COOKIE = '__Host-gb', DEVICE = '__Host-gbd';
const COVER = { lat: -24.655, lng: 25.912, m: 20000 }; // where the anywhere alarm works
const PHOTO_MAX = 220000; // bytes
const FLAGS_TO_HIDE = 3;

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Fail(status, message); };

const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// Large values are chunked: spreading a photo into one call would overflow the stack
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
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

const metres = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371008; };
// Guests may paste phone numbers or plates about other people. Those never reach the public map.
const redact = s => s.replace(/\bB\s?\d{3}\s?[A-Z]{3}\b/gi, '[removed]').replace(/\+?\d[\d\s-]{5,}\d/g, '[removed]').replace(/\S+@\S+\.\S+/g, '[removed]');

/* Encryption for private details. The owner's id and field name are bound in, so a value cannot be moved to another row. */
let dataKey;
const getKey = env => dataKey ||= (need(env.DATA_KEY, 503, 'Private details are not switched on yet.'), crypto.subtle.importKey('raw', unb64u(env.DATA_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']));
async function seal(c, tag, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(tag) }, await getKey(c.env), typeof bytes === 'string' ? enc.encode(bytes) : bytes));
}
async function unseal(c, tag, v) {
  if (!v) return null; const [iv, ct] = v.split('.');
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv), additionalData: enc.encode(tag) }, await getKey(c.env), unb64u(ct));
}
const unsealJson = async (c, tag, v) => v ? JSON.parse(new TextDecoder().decode(await unseal(c, tag, v))) : null;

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

/* Guests get a random code in a cookie so they can take their own report down. It is not linked to who they are. */
const deviceOf = async c => { const raw = (c.req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(DEVICE + '=')); return raw ? sha(raw.slice(DEVICE.length + 1)) : null; };
async function mintDevice(c) { const v = random(16); c.out.append('set-cookie', `${DEVICE}=${v}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`); return sha(v); }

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
  const d = await deviceOf(c); // reports made as a guest on this device now belong to the account
  if (d) await c.db.prepare('UPDATE incidents SET user_id = ?, device = NULL WHERE device = ?').bind(user.id, d).run();
  return profile(c, user);
}
const planOf = u => u.plan_until && u.plan_until > Date.now() ? u.plan : 'motse';
async function profile(c, u) {
  const [contacts, order, alert, firm, home] = await c.db.batch([
    c.db.prepare('SELECT id, name, phone FROM contacts WHERE user_id = ? ORDER BY created_at').bind(u.id),
    c.db.prepare("SELECT ref, plan, amount, method, created_at AS createdAt FROM orders WHERE user_id = ? AND status = 'waiting'").bind(u.id),
    c.db.prepare('SELECT id, service, started_at AS startedAt FROM alerts WHERE user_id = ? AND ended_at IS NULL AND expires_at > ? ORDER BY started_at DESC LIMIT 1').bind(u.id, Date.now()),
    c.db.prepare('SELECT name, phone, active FROM firms WHERE id = ?').bind(u.role === 'responder' && u.firm_id || ''),
    c.db.prepare('SELECT h.*, f.name AS firmName, f.phone AS firmPhone, f.active AS firmActive FROM homes h LEFT JOIN firms f ON f.id = h.firm_id WHERE h.user_id = ?').bind(u.id)
  ]);
  const h = home.results[0];
  return { user: { name: u.name, email: u.email, admin: u.role === 'admin', plan: planOf(u), until: u.plan_until, contacts: contacts.results, order: order.results[0] || null, alert: alert.results[0] || null,
    firm: firm.results[0] || null,
    home: h ? { ...await homeText(c, h), gate: !!h.gate, face: !!h.face, hasMedical: !!h.medical, firm: h.firm_id ? { id: h.firm_id, name: h.firmName, phone: h.firmPhone, active: !!h.firmActive } : null } : null,
    alarm: await openAlarm(c, u.id) } };
}
const homeText = async (c, h) => ({ spot: await unsealJson(c, h.user_id + ':spot', h.spot), details: await unsealJson(c, h.user_id + ':details', h.details) });
async function openAlarm(c, uid) {
  const a = await c.db.prepare(`SELECT a.id, a.kind, a.test, a.status, a.eta_at AS eta, a.created_at AS at, f.name AS firm, f.phone FROM alarms a JOIN firms f ON f.id = a.firm_id
    WHERE a.user_id = ? AND a.status != 'closed' AND a.cancelled_at IS NULL AND a.created_at > ?`).bind(uid, Date.now() - 3 * HOUR).first();
  return a && { ...a, test: !!a.test };
}

/* Push. Messages carry no content: the phone asks the API what to show, so nothing private passes through Google or Apple. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;
async function vapid(c) {
  let row = await c.db.prepare("SELECT value FROM settings WHERE key = 'vapid'").first();
  if (!row) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const v = { pub: g64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
    await c.db.prepare("INSERT OR IGNORE INTO settings VALUES ('vapid', ?)").bind(await seal(c, 'vapid', JSON.stringify(v))).run();
    row = await c.db.prepare("SELECT value FROM settings WHERE key = 'vapid'").first();
  }
  return unsealJson(c, 'vapid', row.value);
}
const g64 = b => b64u(b);
async function notify(c, sql, ...args) {
  try {
    const { results } = await c.db.prepare('SELECT endpoint FROM push WHERE user_id IN (' + sql + ') LIMIT 50').bind(...args).all();
    if (!results.length) return;
    const v = await vapid(c), key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    await Promise.all(results.map(async ({ endpoint }) => {
      const body = b64u(enc.encode('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'mailto:info@neoterra.co.bw' })));
      const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body)));
      const r = await fetch(endpoint, { method: 'POST', redirect: 'manual', headers: { ttl: '300', urgency: 'high', authorization: `vapid t=${body}.${sig}, k=${v.pub}` } });
      if (r.status === 404 || r.status === 410) await c.db.prepare('DELETE FROM push WHERE endpoint = ?').bind(endpoint).run();
    }));
  } catch (e) { console.error('push', String(e)); }
}
const later = (c, p) => c.ctx?.waitUntil ? c.ctx.waitUntil(p) : p;

/* A firm sees a member's private details only while that member's alarm is open */
async function firmAlarm(c, x) {
  const a = await c.db.prepare('SELECT * FROM alarms WHERE id = ?').bind(x).first();
  need(a, 404, 'That alarm was not found.'); need(c.user.role === 'responder' && a.firm_id === c.user.firm_id, 403, 'That alarm belongs to another firm.');
  need(a.status !== 'closed' && a.created_at > Date.now() - 3 * HOUR, 410, 'That alarm is closed, so its details are locked.');
  return a;
}
const logView = (c, a, what) => c.db.prepare('INSERT OR IGNORE INTO views VALUES (?,?,?,?,?)').bind(`${a.id}:${what}:${c.user.id}`, a.user_id, c.user.name, what, Date.now()).run();
async function image(c, uid, what, v) {
  need(v, 404, 'No photo was added.'); const bytes = await unseal(c, `${uid}:${what}`, v);
  c.out.set('content-type', 'image/jpeg'); c.out.set('content-security-policy', "default-src 'none'"); c.out.set('cache-control', 'private, no-store');
  return new Response(bytes, { headers: c.out });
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

const isMine = (r, c) => !!(c.user && r.user_id === c.user.id) || !!(r.device && r.device === c.device);
const incidentOut = (r, c) => ({ id: r.id, type: r.type, lat: r.lat, lng: r.lng, note: r.note, time: r.happened_at, confirms: r.confirms, ...(r.reason && { reason: r.reason }),
  ...(!r.user_id && { guest: true }), ...(isMine(r, c) && { mine: true }), ...(r.status !== 'live' && { hidden: true }) });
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
  ['DELETE', '/me', 1, async c => { await c.db.batch(['passkeys', 'sessions', 'homes', 'alarms', 'push', 'contacts', 'alerts', 'views'].map(t => c.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(c.user.id)).concat(c.db.prepare('DELETE FROM users WHERE id = ?').bind(c.user.id))); setCookie(c, '', 0); return { ok: true }; }],

  ['GET', '/incidents', 0, async c => {
    const since = Number(new URL(c.req.url).searchParams.get('since')) || 0; c.device = await deviceOf(c); const at = Date.now();
    const { results } = await c.db.prepare(`SELECT * FROM incidents WHERE created_at > ?1 AND (status = 'live' OR (status = 'hidden' AND (user_id = ?2 OR device = ?3)))
      ORDER BY created_at DESC LIMIT 5000`).bind(since, c.user?.id || '', c.device || '').all();
    return { at, incidents: results.map(r => incidentOut(r, c)) };
  }],
  // Open to guests. An unsafe spot can carry up to five points at once.
  ['POST', '/incidents', 0, async (c, b) => {
    need(TYPES.includes(b.type), 400, 'Choose what happened.');
    const unsafe = b.type === 'unsafe', points = unsafe && Array.isArray(b.points) ? b.points : [b];
    need(points.length > 0 && points.length <= 5, 400, 'You can mark up to five spots at a time.');
    points.forEach(p => { need(p && typeof p === 'object', 400, 'That location is not valid.'); place(p); });
    need(!unsafe || REASONS.includes(b.reason), 400, 'Choose why it feels unsafe.');
    const now = Date.now(), t = unsafe ? now : Number(b.time);
    need(Number.isFinite(t) && t <= now + MIN && t > now - 366 * DAY, 400, 'Reports can go back one year.');
    if (c.user) await limit(c.db, 'report:' + c.user.id, 10, HOUR);
    else {
      c.device = await deviceOf(c) || await mintDevice(c);
      await limit(c.db, 'report:' + c.device, 5, HOUR); await limit(c.db, 'reportip:' + c.ip, 40, HOUR); await limit(c.db, 'reportall', 2000, DAY);
    }
    const rows = points.map(p => ({ id: id(), user_id: c.user?.id || null, device: c.user ? null : c.device, type: b.type, reason: unsafe ? b.reason : null, lat: p.lat, lng: p.lng,
      note: redact(text(b.note, 240)).slice(0, 240), happened_at: Math.round(t), confirms: 0, status: 'live' }));
    await c.db.batch(rows.map(r => c.db.prepare('INSERT INTO incidents (id,user_id,device,type,reason,lat,lng,note,happened_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(r.id, r.user_id, r.device, r.type, r.reason, r.lat, r.lng, r.note, r.happened_at, now)));
    return { incidents: rows.map(r => incidentOut(r, c)) };
  }],
  ['DELETE', '/incidents/:id', 0, async (c, b, x) => {
    c.device = await deviceOf(c); const r = await c.db.prepare('SELECT user_id, device FROM incidents WHERE id = ?').bind(x).first();
    need(r, 404, 'That report was not found.'); need(isMine(r, c) || c.user?.role === 'admin', 403, 'That report is not yours.');
    await c.db.batch([c.db.prepare('DELETE FROM incidents WHERE id = ?').bind(x), audit(c.db, c.user?.id || 'guest', 'incident.delete', x)]);
    return { ok: true };
  }],
  ['POST', '/incidents/:id/vote', 1, async (c, b, x) => {
    need(b.kind === 'confirm' || b.kind === 'flag', 400, 'That vote is not valid.');
    c.device = await deviceOf(c); const r = await c.db.prepare("SELECT user_id, device FROM incidents WHERE id = ? AND status = 'live'").bind(x).first();
    need(r, 404, 'That report was not found.'); need(!isMine(r, c), 400, 'You cannot vote on your own report.');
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
      c.db.prepare("SELECT o.ref, o.plan, o.amount, o.method, u.name, u.id AS uid, h.details FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN homes h ON h.user_id = o.user_id WHERE o.status = 'waiting' ORDER BY o.created_at LIMIT 100"),
      c.db.prepare("SELECT (SELECT count(*) FROM users) AS members, (SELECT count(*) FROM incidents WHERE status = 'live') AS reports")
    ]);
    // The phone number is opened only so the team can arrange payment
    const orders = await Promise.all(o.results.map(async ({ details, uid, ...r }) => ({ ...r, phone: (await unsealJson(c, uid + ':details', details))?.phone || null })));
    return { queue: q.results, orders, totals: n.results[0] };
  }],
  ['POST', '/admin/incidents/:id', 2, async (c, b, x) => {
    need(b.status === 'live' || b.status === 'removed', 400, 'That status is not valid.');
    await c.db.batch([
      c.db.prepare('UPDATE incidents SET status = ?, flags = 0 WHERE id = ?').bind(b.status, x),
      c.db.prepare("DELETE FROM votes WHERE incident_id = ? AND kind = 'flag'").bind(x), audit(c.db, c.user.id, 'incident.' + b.status, x)]);
    return { ok: true };
  }],
  ['POST', '/admin/orders/:ref', 2, async (c, b, x) => {
    const h = await c.db.prepare("SELECT h.spot, h.details, h.firm_id FROM orders o LEFT JOIN homes h ON h.user_id = o.user_id WHERE o.ref = ? AND o.status = 'waiting'").bind(x).first();
    need(!h || (h.spot && h.details && h.firm_id), 409, 'This member has not finished the alarm set up, so do not take payment yet.');
    const o = await c.db.prepare("UPDATE orders SET status = 'paid', paid_at = ? WHERE ref = ? AND status = 'waiting' RETURNING user_id, plan").bind(Date.now(), x).first();
    need(o, 404, 'That order is not waiting.');
    await c.db.batch([c.db.prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').bind(o.plan, Date.now() + 31 * DAY, o.user_id), audit(c.db, c.user.id, 'order.paid', x)]);
    return { ok: true };
  }],

  /* Alarm set up. Each step saves on its own, and only fields that were sent change. */
  ['GET', '/firms', 0, async c => ({ firms: (await c.db.prepare('SELECT id, name FROM firms WHERE active = 1 ORDER BY name').all()).results })],
  ['POST', '/home', 1, async (c, b) => {
    const u = c.user.id, now = Date.now(); await limit(c.db, 'home:' + u, 60, HOUR);
    const had = await c.db.prepare('SELECT consent_at FROM homes WHERE user_id = ?').bind(u).first();
    need(had || b.consent === true, 400, 'Agree to how your details are used first.');
    const set = {};
    if (b.spot) { place(b.spot); need(metres(b.spot, COVER) < COVER.m, 400, 'Alarm homes have to be in or around Gaborone for now.'); set.spot = await seal(c, u + ':spot', JSON.stringify({ lat: b.spot.lat, lng: b.spot.lng })); }
    if (b.details) {
      const d = { name: text(b.details.name, 60), phone: text(b.details.phone, 20).replace(/[^\d+]/g, ''), house: text(b.details.house, 60), directions: text(b.details.directions, 300) };
      need(d.name, 400, 'Add your full name.'); need(/^\+?\d{7,15}$/.test(d.phone), 400, 'Check your phone number.'); need(d.house, 400, 'Add your house or plot number.');
      set.details = await seal(c, u + ':details', JSON.stringify(d));
    }
    if (b.medical !== undefined) {
      if (b.medical === null) { set.medical = null; set.medical_consent_at = null; }
      else {
        need(b.medicalConsent === true, 400, 'Tick the box to agree to share medical details in an emergency.');
        const m = { blood: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(b.medical.blood) ? b.medical.blood : '', allergies: text(b.medical.allergies, 200), notes: text(b.medical.notes, 300) };
        need(m.blood || m.allergies || m.notes, 400, 'Add at least one detail, or skip this step.');
        set.medical = await seal(c, u + ':medical', JSON.stringify(m)); set.medical_consent_at = now;
      }
    }
    for (const k of ['gate', 'face']) if (b[k] !== undefined) {
      if (b[k] === null) { set[k] = null; continue; }
      const p = unb64u(b[k]); need(p.length <= PHOTO_MAX && p[0] === 0xff && p[1] === 0xd8 && p[2] === 0xff, 400, 'That photo could not be used. Try another one.');
      set[k] = await seal(c, `${u}:${k}`, p);
    }
    if (b.firm) { need(await c.db.prepare('SELECT 1 FROM firms WHERE id = ? AND active = 1').bind(String(b.firm)).first(), 400, 'Choose a security firm from the list.'); set.firm_id = b.firm; }
    const cols = Object.keys(set);
    await c.db.batch([
      c.db.prepare('INSERT OR IGNORE INTO homes (user_id, consent_at, updated_at) VALUES (?,?,?)').bind(u, now, now),
      c.db.prepare(`UPDATE homes SET ${cols.map(k => k + ' = ?, ').join('')}updated_at = ? WHERE user_id = ?`).bind(...cols.map(k => set[k]), now, u)
    ]);
    return profile(c, c.user);
  }],
  ['DELETE', '/home', 1, async c => { need(!await openAlarm(c, c.user.id), 409, 'Close your alarm first.'); await c.db.prepare('DELETE FROM homes WHERE user_id = ?').bind(c.user.id).run(); return profile(c, c.user); }],
  ['GET', '/home/medical', 1, async c => ({ medical: await unsealJson(c, c.user.id + ':medical', (await c.db.prepare('SELECT medical FROM homes WHERE user_id = ?').bind(c.user.id).first())?.medical) })],
  ['GET', '/home/photo/:what', 1, async (c, b, w) => { need(w === 'gate' || w === 'face', 404, 'Nothing here.'); return image(c, c.user.id, w, (await c.db.prepare(`SELECT ${w} AS p FROM homes WHERE user_id = ?`).bind(c.user.id).first())?.p); }],
  ['GET', '/views', 1, async c => ({ views: (await c.db.prepare('SELECT viewer, what, at FROM views WHERE user_id = ? ORDER BY at DESC LIMIT 50').bind(c.user.id).all()).results })],

  /* The alarm */
  ['GET', '/alarm', 1, async c => ({ alarm: await openAlarm(c, c.user.id) })],
  ['POST', '/alarm', 1, async (c, b) => {
    const u = c.user, plan = planOf(u), now = Date.now(), call = ' Call 999 now.';
    need(plan !== 'motse', 402, 'The alarm needs an active plan.' + call);
    const h = await c.db.prepare('SELECT h.*, f.active FROM homes h JOIN firms f ON f.id = h.firm_id WHERE h.user_id = ?').bind(u.id).first();
    need(h && h.spot && h.details, 409, 'Your alarm set up is not finished.' + call); need(h.active, 409, 'Your security firm is not taking alarms right now.' + call);
    const home = await unsealJson(c, u.id + ':spot', h.spot), gps = Number.isFinite(b.lat) && Number.isFinite(b.lng) ? { lat: b.lat, lng: b.lng, accuracy: Number(b.accuracy) || null } : null;
    let kind = 'home', spot = home;
    if (plan === 'tsela' && b.away === true) {
      need(gps, 400, 'Your location is needed to send help to you.' + call); need(metres(gps, COVER) < COVER.m, 409, 'You are outside the area security covers.' + call);
      kind = 'away'; spot = gps;
    }
    await limit(c.db, 'alarm:' + u.id, 30, HOUR);
    const x = id();
    await c.db.batch([
      c.db.prepare("UPDATE alarms SET status = 'closed', closed_at = ?1 WHERE user_id = ?2 AND status != 'closed' AND created_at < ?3").bind(now, u.id, now - 3 * HOUR),
      c.db.prepare('INSERT INTO alarms (id,user_id,firm_id,kind,test,spot,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(x, u.id, h.firm_id, kind, b.test === true ? 1 : 0, await seal(c, x + ':spot', JSON.stringify(spot)), now, now)
    ]);
    later(c, notify(c, "SELECT id FROM users WHERE role = 'responder' AND firm_id = ?", h.firm_id));
    return { alarm: await openAlarm(c, u.id) }; // pressing twice returns the same alarm
  }],
  ['POST', '/alarm/move', 1, async (c, b) => {
    place(b); const a = await c.db.prepare("SELECT id FROM alarms WHERE user_id = ? AND kind = 'away' AND status != 'closed' AND cancelled_at IS NULL").bind(c.user.id).first(); need(a, 404, 'No alarm is open.');
    await c.db.prepare('UPDATE alarms SET spot = ?, updated_at = ? WHERE id = ?').bind(await seal(c, a.id + ':spot', JSON.stringify({ lat: b.lat, lng: b.lng, accuracy: Number(b.accuracy) || null })), Date.now(), a.id).run(); return { ok: true };
  }],
  // The firm still sees a cancelled alarm until they close it, so they can call back and check.
  ['POST', '/alarm/cancel', 1, async c => {
    const a = await c.db.prepare("UPDATE alarms SET cancelled_at = ?1, updated_at = ?1 WHERE user_id = ?2 AND status != 'closed' AND cancelled_at IS NULL RETURNING firm_id").bind(Date.now(), c.user.id).first();
    if (a) later(c, notify(c, "SELECT id FROM users WHERE role = 'responder' AND firm_id = ?", a.firm_id)); return { ok: true };
  }],

  /* Security firm */
  ['GET', '/invite/:token', 0, async (c, b, x) => { const f = await c.db.prepare('SELECT f.name FROM invites i JOIN firms f ON f.id = i.firm_id WHERE i.hash = ? AND i.used_at IS NULL AND i.expires_at > ?').bind(await sha(x), Date.now()).first(); need(f, 404, 'This invite has been used or has expired. Ask for a new one.'); return { firm: f.name }; }],
  ['POST', '/join', 1, async (c, b) => {
    need(c.user.role === 'member', 409, 'This account already has a team role.');
    const i = await c.db.prepare('UPDATE invites SET used_at = ?1 WHERE hash = ?2 AND used_at IS NULL AND expires_at > ?1 RETURNING firm_id').bind(Date.now(), await sha(String(b.token))).first();
    need(i, 404, 'This invite has been used or has expired. Ask for a new one.');
    await c.db.batch([c.db.prepare("UPDATE users SET role = 'responder', firm_id = ? WHERE id = ?").bind(i.firm_id, c.user.id), audit(c.db, c.user.id, 'firm.join', i.firm_id)]);
    return profile(c, { ...c.user, role: 'responder', firm_id: i.firm_id });
  }],
  ['GET', '/firm', 1, async c => {
    need(c.user.role === 'responder', 403, 'Only security firm staff can see this.');
    const [open, past, clients] = await c.db.batch([
      c.db.prepare(`SELECT a.*, r.name AS responder, h.details, h.gate IS NOT NULL AS gate, h.face IS NOT NULL AS face, h.medical IS NOT NULL AS med FROM alarms a LEFT JOIN homes h ON h.user_id = a.user_id LEFT JOIN users r ON r.id = a.responder_id
        WHERE a.firm_id = ? AND a.status != 'closed' AND a.created_at > ? ORDER BY a.test, a.created_at DESC`).bind(c.user.firm_id, Date.now() - 3 * HOUR),
      c.db.prepare("SELECT a.id, a.kind, a.test, a.outcome, a.created_at AS at, a.closed_at AS closed, u.name FROM alarms a JOIN users u ON u.id = a.user_id WHERE a.firm_id = ? AND a.status = 'closed' ORDER BY a.created_at DESC LIMIT 30").bind(c.user.firm_id),
      c.db.prepare('SELECT u.name, u.plan FROM homes h JOIN users u ON u.id = h.user_id WHERE h.firm_id = ? AND u.plan_until > ? ORDER BY u.name LIMIT 1000').bind(c.user.firm_id, Date.now())
    ]);
    return { past: past.results, clients: clients.results, open: await Promise.all(open.results.map(async a => {
      const d = await unsealJson(c, a.user_id + ':details', a.details) || {};
      return { id: a.id, kind: a.kind, test: !!a.test, status: a.status, cancelled: !!a.cancelled_at, at: a.created_at, updated: a.updated_at, eta: a.eta_at, responder: a.responder, takenByMe: a.responder_id === c.user.id,
        name: d.name, phone: d.phone, ...(a.kind === 'home' && { house: d.house, directions: d.directions, gate: !!a.gate }), face: !!a.face, hasMedical: !!a.med, ...await unsealJson(c, a.id + ':spot', a.spot) };
    })) };
  }],
  ['POST', '/firm/alarms/:id/coming', 1, async (c, b, x) => {
    const a = await firmAlarm(c, x), m = Math.round(Number(b.minutes)); need(m >= 1 && m <= 60, 400, 'Choose how many minutes away you are.');
    const r = await c.db.prepare("UPDATE alarms SET status = 'coming', responder_id = ?1, eta_at = ?2, updated_at = ?3 WHERE id = ?4 AND (status = 'sent' OR (status = 'coming' AND responder_id = ?1)) RETURNING id").bind(c.user.id, Date.now() + m * MIN, Date.now(), x).first();
    need(r, 409, 'A colleague has already taken this alarm.'); later(c, notify(c, 'SELECT ?', a.user_id)); return { ok: true };
  }],
  ['POST', '/firm/alarms/:id/arrived', 1, async (c, b, x) => { const a = await firmAlarm(c, x); need(a.status === 'coming', 409, 'Take the alarm first.'); await c.db.prepare("UPDATE alarms SET status = 'arrived', updated_at = ? WHERE id = ? AND status = 'coming'").bind(Date.now(), x).run(); later(c, notify(c, 'SELECT ?', a.user_id)); return { ok: true }; }],
  ['POST', '/firm/alarms/:id/close', 1, async (c, b, x) => {
    const a = await firmAlarm(c, x); need(OUTCOMES.includes(b.outcome), 400, 'Choose how it ended.');
    need(a.status !== 'sent' || a.cancelled_at || a.test, 409, 'Someone has to respond before this alarm can be closed.');
    await c.db.batch([c.db.prepare("UPDATE alarms SET status = 'closed', outcome = ?, closed_at = ?, spot = NULL WHERE id = ?").bind(b.outcome, Date.now(), x), audit(c.db, c.user.id, 'alarm.' + b.outcome, x)]); later(c, notify(c, 'SELECT ?', a.user_id)); return { ok: true };
  }],
  // Medical details open only for the person who took the alarm, only while it is live, and the member is told.
  ['GET', '/firm/alarms/:id/medical', 1, async (c, b, x) => {
    const a = await firmAlarm(c, x); need(!a.test && !a.cancelled_at, 403, 'Medical details stay locked for tests and cancelled alarms.');
    need(a.status !== 'sent' && a.responder_id === c.user.id, 403, 'Take the alarm first to see medical details.');
    await logView(c, a, 'medical'); return { medical: await unsealJson(c, a.user_id + ':medical', (await c.db.prepare('SELECT medical FROM homes WHERE user_id = ?').bind(a.user_id).first())?.medical) };
  }],
  ['GET', '/firm/alarms/:id/photo/:what', 1, async (c, b, x, w) => {
    need(w === 'gate' || w === 'face', 404, 'Nothing here.'); const a = await firmAlarm(c, x); need(w === 'face' || a.kind === 'home', 403, 'This alarm is not at the home.');
    const p = (await c.db.prepare(`SELECT ${w} AS p FROM homes WHERE user_id = ?`).bind(a.user_id).first())?.p; if (p) await logView(c, a, w); return image(c, a.user_id, w, p);
  }],

  /* Push */
  ['GET', '/push/key', 1, async c => ({ key: (await vapid(c)).pub })],
  ['POST', '/push', 1, async (c, b) => {
    let u; try { u = new URL(String(b.endpoint)); } catch { throw new Fail(400, 'Notifications could not be switched on.'); }
    need(u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname) && u.href.length < 1000, 400, 'Notifications are not supported in this browser.');
    await limit(c.db, 'push:' + c.user.id, 20, DAY);
    await c.db.prepare('INSERT INTO push VALUES (?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id').bind(u.href, c.user.id, Date.now()).run(); return { ok: true };
  }],
  ['GET', '/push/latest', 0, async c => {
    if (c.user?.role === 'responder') { const n = await c.db.prepare("SELECT count(*) AS n, min(test) AS t FROM alarms WHERE firm_id = ? AND status = 'sent' AND cancelled_at IS NULL AND created_at > ?").bind(c.user.firm_id, Date.now() - 3 * HOUR).first();
      return n.n ? { title: n.t ? 'Test alarm' : 'Alarm', body: n.n > 1 ? n.n + ' members need help. Open GeoBots.' : 'A member needs help. Open GeoBots.', loud: true } : { title: 'Alarm update', body: 'Open GeoBots for the latest.' }; }
    const a = c.user && await openAlarm(c, c.user.id); if (!a) return { title: 'GeoBots', body: 'Your alarm has been closed.' };
    return { title: a.firm, body: a.status === 'coming' ? 'Help is on the way.' : a.status === 'arrived' ? 'Help has arrived.' : 'Your alarm was sent.' };
  }],

  /* Admin: firms */
  ['GET', '/admin/firms', 2, async c => ({ firms: (await c.db.prepare("SELECT f.*, (SELECT count(*) FROM users WHERE firm_id = f.id AND role = 'responder') AS staff, (SELECT count(*) FROM homes WHERE firm_id = f.id) AS members FROM firms f ORDER BY f.name").all()).results })],
  ['POST', '/admin/firms', 2, async (c, b) => {
    const f = { id: id(), name: text(b.name, 60), phone: text(b.phone, 20).replace(/[^\d+]/g, '') }; need(f.name, 400, 'Add the firm name.'); need(/^\+?\d{3,15}$/.test(f.phone), 400, 'Add the control room number.');
    await c.db.batch([c.db.prepare('INSERT INTO firms VALUES (?,?,?,1,?)').bind(f.id, f.name, f.phone, Date.now()), audit(c.db, c.user.id, 'firm.add', f.id)]); return { firm: f };
  }],
  ['POST', '/admin/firms/:id/active', 2, async (c, b, x) => { await c.db.batch([c.db.prepare('UPDATE firms SET active = ? WHERE id = ?').bind(b.active ? 1 : 0, x), audit(c.db, c.user.id, b.active ? 'firm.on' : 'firm.pause', x)]); return { ok: true }; }],
  ['POST', '/admin/firms/:id/invite', 2, async (c, b, x) => {
    need(await c.db.prepare('SELECT 1 FROM firms WHERE id = ?').bind(x).first(), 404, 'That firm was not found.'); const t = random(24);
    await c.db.batch([c.db.prepare('INSERT INTO invites (hash, firm_id, expires_at) VALUES (?,?,?)').bind(await sha(t), x, Date.now() + 3 * DAY), audit(c.db, c.user.id, 'firm.invite', x)]); return { token: t };
  }]
].map(([m, p, a, h]) => ({ m, a, h, re: new RegExp('^/api' + p.replace(/:\w+/g, '([\\w-]{1,64})') + '$') }));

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
      const c = { req, env, ctx, out, origin, db: env.DB, ip: req.headers.get('x-vercel-forwarded-for') || req.headers.get('cf-connecting-ip') || 'local' };
      c.user = await currentUser(c);
      need(!route.a || c.user, 401, 'Sign in first.'); need(route.a < 2 || c.user.role === 'admin', 403, 'Only the GeoBots team can do that.');
      let body = {};
      if (req.method === 'POST') {
        const raw = await req.text(); need(raw.length < (url.pathname === '/api/home' ? 700000 : 16384), 413, 'That is too large to send.');
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new Fail(400, 'That request was not readable.'); }
        need(body && typeof body === 'object' && !Array.isArray(body), 400, 'That request was not readable.');
      }
      const done = await route.h(c, body, ...url.pathname.match(route.re).slice(1));
      return done instanceof Response ? done : reply(done);
    } catch (e) {
      if (e instanceof Fail) return reply({ error: e.message }, e.status);
      console.error(JSON.stringify({ path: url.pathname.replace(/(track|invite)\/.*/, '$1'), error: String(e?.stack || e) }));
      return reply({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  },
  async scheduled(event, env) { // daily tidy up
    const now = Date.now();
    await env.DB.batch(['sessions', 'codes', 'challenges'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE expires_at < ?`).bind(now))
      .concat(env.DB.prepare('DELETE FROM limits WHERE reset_at < ?').bind(now), env.DB.prepare('DELETE FROM alerts WHERE expires_at < ?').bind(now - 7 * DAY),
        env.DB.prepare('DELETE FROM invites WHERE expires_at < ?').bind(now), env.DB.prepare("UPDATE alarms SET status = 'closed', spot = NULL, closed_at = ?1 WHERE status != 'closed' AND created_at < ?2").bind(now, now - 3 * HOUR), env.DB.prepare('DELETE FROM alarms WHERE created_at < ?').bind(now - 90 * DAY), env.DB.prepare('DELETE FROM views WHERE at < ?').bind(now - 365 * DAY),
        env.DB.prepare('UPDATE incidents SET device = NULL WHERE created_at < ?').bind(now - 90 * DAY)));
  }
};
