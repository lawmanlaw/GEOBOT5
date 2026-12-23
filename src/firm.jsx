import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from './api.js';
import { TYPES, PLANS, METHODS, ago } from './data.js';
import { Icon, Btn, Row, Skeleton, Err, Slide, useJob } from './ui.jsx';

/* A short two-tone siren made in the browser, so there is no sound file to load */
let ctx; export const armSound = () => { try { ctx ||= new AudioContext(); ctx.resume(); } catch { /* no audio */ } };
export function siren() { if (!ctx || ctx.state !== 'running') return; const o = ctx.createOscillator(), v = ctx.createGain(), t = ctx.currentTime; o.type = 'square'; v.gain.value = .12; o.connect(v).connect(ctx.destination); for (let i = 0; i < 6; i++) o.frequency.setValueAtTime(i % 2 ? 660 : 990, t + i * .22); o.start(t); o.stop(t + 1.32); }
export async function askPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('This browser cannot get notifications. On iPhone, add GeoBots to your home screen first.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them for GeoBots in your phone settings.');
  const reg = await navigator.serviceWorker.ready, { key } = await api('GET', '/push/key'), k = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); await api('POST', '/push', { endpoint: s.endpoint });
}
export const pushOn = () => 'Notification' in window && Notification.permission === 'granted';

const OUT = { helped: 'Member helped', false: 'False alarm', handover: 'Handed to police or medics', test: 'Test completed' };
export function Alarms({ g }) {
  const f = g.firm, job = useJob(), [on, setOn] = useState(pushOn());
  if (!f) return g.firmErr ? <Err>{g.firmErr}</Err> : <Skeleton />;
  return <>{g.firmErr && <p class="tip red"><b>Connection lost.</b> New alarms may not show. {g.firmErr}</p>}
    {f.open.length ? <div class="rows">{f.open.map(a => <Row i={a.cancelled ? 'check' : 'siren'} c={a.cancelled || a.test ? '' : a.status === 'sent' ? 'red ring' : 'green'} title={a.name || 'Member'} sub={(a.test ? 'Test. ' : '') + (a.cancelled ? 'Says they are safe. Call to check, then close.' : a.status === 'sent' ? (a.house || 'Away from home') : a.status === 'coming' ? (a.takenByMe ? 'You are' : a.responder + ' is') + ' on the way' : (a.takenByMe ? 'You have' : a.responder + ' has') + ' arrived')} end={ago(a.at)} onClick={() => { armSound(); g.openAlarm(a); }} />)}</div> : <div class="state good"><Icon n="shield" /><p class="big">All quiet. No alarms open.</p></div>}
    {!on && <div class="tip"><b>Turn on alarm notifications</b><p>So this phone rings when GeoBots is closed.</p><Btn cls="main" i="bell" busy={job.busy} onClick={() => { armSound(); job.run(async () => { await askPush(); setOn(true); g.toast('Notifications are on'); }); }}>Turn on</Btn><Err>{job.err}</Err></div>}
    {f.past.length > 0 && <><h3>Closed</h3><div class="rows">{f.past.slice(0, 15).map(a => <Row i="check" title={a.name} sub={OUT[a.outcome] || 'Expired'} end={ago(a.at)} />)}</div></>}</>;
}
export function AlarmDetail({ g, id }) {
  const a = g.firm?.open.find(x => x.id === id), job = useJob(), [m, setM] = useState(5), [med, setMed] = useState(null), [end, setEnd] = useState(false);
  if (!g.firm) return <Skeleton />; if (!a) return <><p class="big">This alarm is closed.</p><p>The member's details are locked again.</p><Btn onClick={() => g.go('alarms')}>Back to alarms</Btn></>;
  const act = (p, b) => job.run(async () => { await api('POST', `/firm/alarms/${a.id}/${p}`, b || {}); await g.loadFirm(); }), mineOrOpen = a.status === 'sent' || a.takenByMe;
  return <>{a.cancelled && <p class="tip"><b>{a.name} says they are safe.</b> Call to make sure nobody forced them, then close it.</p>}
    {a.gate && <img class="gate" src={`/api/firm/alarms/${a.id}/photo/gate`} alt={'Front gate of ' + a.name} />}
    <div class="who">{a.face ? <img class="sq" src={`/api/firm/alarms/${a.id}/photo/face`} alt={a.name} /> : <span class="kind"><Icon n="user" /></span>}<div><p class="big">{a.house || 'Away from home'}</p><p>{a.directions || (a.kind === 'away' ? 'Live location, updated ' + ago(a.updated) : '')}</p></div></div>
    <div class="pair"><a class="btn press" href={'tel:' + a.phone}><Icon n="phone" />Call</a><a class="btn press" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`}><Icon n="route" />Directions</a></div>
    {!a.cancelled && a.status !== 'arrived' && mineOrOpen && <><label class="eta"><span>{m} {m === 1 ? 'minute' : 'minutes'} away</span><input type="range" min="1" max="30" value={m} onInput={e => setM(+e.target.value)} /></label>
      {a.status === 'sent' ? <Slide cls="go" label="Slide to respond" busy={job.busy} onDone={() => act('coming', { minutes: m })} /> : <div class="pair"><Btn busy={job.busy} onClick={() => act('coming', { minutes: m })}>Update the time</Btn><Btn cls="main" busy={job.busy} onClick={() => act('arrived')}>I have arrived</Btn></div>}</>}
    {!mineOrOpen && <p class="tip"><b>{a.responder} has this alarm.</b></p>}<Err>{job.err}</Err>
    {a.hasMedical && a.takenByMe && !a.test && !a.cancelled && (med ? <div class="tip"><b>Medical details</b>{med.blood && <p>Blood type {med.blood}</p>}{med.allergies && <p>Allergies: {med.allergies}</p>}{med.notes && <p>{med.notes}</p>}<p class="soft">Use these only to help {a.name}.</p></div>
      : <div class="tip"><b>Medical details are locked</b><p>Open them only if {a.name} is hurt or cannot speak. They will see that you did.</p><Btn i="lock" busy={job.busy} onClick={() => job.run(async () => setMed((await api('GET', `/firm/alarms/${a.id}/medical`)).medical))}>Unlock medical details</Btn></div>)}
    {(a.status !== 'sent' || a.cancelled || a.test) && (end ? <><h3>How did it end?</h3>{Object.entries(OUT).filter(([k]) => a.test ? k === 'test' : k !== 'test').map(([k, l]) => <Btn busy={job.busy} onClick={() => job.run(async () => { await api('POST', `/firm/alarms/${a.id}/close`, { outcome: k }); await g.loadFirm(); g.go('alarms'); g.toast('Alarm closed'); })}>{l}</Btn>)}</> : <Btn onClick={() => setEnd(true)}>Close this alarm</Btn>)}</>;
}
export function Clients({ g }) {
  const f = g.firm; if (!f) return <Skeleton />;
  return <><p class="big">{f.clients.length} {f.clients.length === 1 ? 'member' : 'members'}</p><p class="soft">Addresses and photos open only when a member raises an alarm.</p><div class="rows">{f.clients.map(c => <Row i="user" title={c.name} sub={c.plan === 'tsela' ? 'Home and anywhere in Gaborone' : 'Home only'} />)}</div></>;
}
export function Join({ g }) {
  const [f, set] = useState(null), job = useJob(), token = sessionStorage.getItem('gb_invite');
  useEffect(() => { api('GET', '/invite/' + token).then(r => set(r.firm), e => job.setErr(e.message)); }, []);
  return !f ? (job.err ? <Err>{job.err}</Err> : <Skeleton />) : <><p class="big">You are invited to answer alarms for {f}.</p><p>You will see a member's address, photos and phone number while their alarm is on. Every time you open something private, they can see it was you.</p>
    <Btn cls="main" busy={job.busy} onClick={() => { if (!g.user) return g.needSignIn(`Create your staff account for ${f}.`, 'join'); armSound(); job.run(async () => { const r = await api('POST', '/join', { token }); sessionStorage.removeItem('gb_invite'); g.setUser(r.user); g.go('alarms'); }); }}>{g.user ? 'Join ' + f : 'Create a staff account'}</Btn><Err>{job.err}</Err></>;
}
export function Admin({ g }) {
  const [d, set] = useState(null), [firms, setFirms] = useState([]), [n, setN] = useState({ name: '', phone: '' }), [link, setLink] = useState(null), job = useJob();
  const load = async () => { const [a, b] = await Promise.all([api('GET', '/admin'), api('GET', '/admin/firms')]); set(a); setFirms(b.firms); }; useEffect(() => { load().catch(e => job.setErr(e.message)); }, []);
  const act = (p, b) => job.run(async () => { const r = await api('POST', p, b || {}); await load(); g.reload(); return r; });
  if (!d) return job.err ? <Err>{job.err}</Err> : <Skeleton />;
  return <><p class="big">{d.totals.members} {d.totals.members === 1 ? "account" : "accounts"}, {d.totals.reports} live reports.</p><Err>{job.err}</Err>
    <h3>Security firms</h3>{firms.map(f => <div class="tip"><b>{f.name}{!f.active && ', paused'}</b><p>{f.phone}. {f.staff} staff, {f.members} members.</p>{link?.id === f.id && <><input readonly value={link.url} aria-label="Invite link" onFocus={e => e.target.select()} /><p class="soft">Works once, for three days. Send it only to the person joining.</p></>}
      <div class="pair"><Btn i="share" busy={job.busy} onClick={async () => { const r = await act(`/admin/firms/${f.id}/invite`); if (r) { const url = location.origin + '/join/' + r.token; setLink({ id: f.id, url }); navigator.share?.({ title: 'Join ' + f.name + ' on GeoBots', url }).catch(() => {}); } }}>Invite staff</Btn><Btn busy={job.busy} onClick={() => act(`/admin/firms/${f.id}/active`, { active: !f.active })}>{f.active ? 'Pause' : 'Switch on'}</Btn></div></div>)}
    <form class="pair" onSubmit={async e => { e.preventDefault(); if (await act('/admin/firms', n)) setN({ name: '', phone: '' }); }}><label class="f1">Firm name<input value={n.name} maxlength="60" onInput={e => setN({ ...n, name: e.target.value })} /></label><label class="f1">Control room<input type="tel" value={n.phone} maxlength="20" onInput={e => setN({ ...n, phone: e.target.value })} /></label><Btn type="submit" cls="main full" busy={job.busy}>Add firm</Btn></form>
    <h3>Plan requests</h3>{d.orders.length ? d.orders.map(o => <div class="tip"><b>{o.name}, {PLANS[o.plan].l}</b><p>{o.phone ? <a href={'tel:' + o.phone}>{o.phone}</a> : 'Set up not finished'}. {o.ref}, P{(o.amount / 100).toFixed(2)}, {METHODS[o.method]}</p><Btn busy={job.busy} onClick={() => act('/admin/orders/' + o.ref)}>Paid, switch on for a month</Btn></div>) : <p class="soft">No requests waiting.</p>}
    <h3>Flagged reports</h3>{d.queue.length ? d.queue.map(i => <div class="tip"><b>{TYPES[i.type].l}, {i.flags} flags, {i.confirms} confirmed</b><p>{i.note || 'No details'}</p><div class="pair"><Btn onClick={() => act('/admin/incidents/' + i.id, { status: 'live' })}>Keep it</Btn><Btn cls="danger" onClick={() => act('/admin/incidents/' + i.id, { status: 'removed' })}>Take it down</Btn></div></div>) : <p class="soft">Nothing to review.</p>}</>;
}
