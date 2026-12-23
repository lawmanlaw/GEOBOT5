import { useEffect, useRef, useState } from 'preact/hooks';
import { api, createPasskey, usePasskey, passkeysWork } from './api.js';
import { openVault, addRecord } from './vault.js';
import { TYPES, SERVICES, HELP, PLANS, METHODS, HOUR, ago, far, store } from './data.js';
import { STYLES } from './map.js';
import { Icon, Slider, Btn, Row, Skeleton, Err, useJob } from './ui.jsx';

const FEEDS = [{ k: 'feed', l: 'Latest' }, { k: 'trends', l: 'Trends' }, { k: 'notices', l: 'Notices' }];
export const FeedTabs = ({ g, at }) => <Slider label="Feed" cls="tabs" options={FEEDS} value={at} onChange={g.go} />;
const Report1 = ({ g, i }) => <Row i={TYPES[i.type].i} c={TYPES[i.type].c} title={TYPES[i.type].l} sub={i.example ? 'Example. ' + i.note : i.note || (i.confirms ? i.confirms + ' confirmed' : 'No details given')} end={g.from ? far(g.dist(i)) : ago(i.time)} onClick={() => g.show(i)} />;

export function Feed({ g }) {
  return <><FeedTabs g={g} at="feed" />
    {g.items === null && !g.offline ? <Skeleton /> : g.shown.length ? <div class="rows">{g.shown.slice(0, 80).map(i => <Report1 key={i.id} g={g} i={i} />)}</div>
      : <><p class="big">{g.offline ? 'Reports could not load.' : g.area ? 'Nothing reported in your area.' : 'Nothing reported in this time.'}</p>
        <p class="soft">{g.offline ? g.offline : 'If you see something, pin it. It takes about ten seconds.'}</p>
        <div class="pair">{g.offline ? <Btn cls="main" onClick={g.reload}>Try again</Btn> : <Btn cls="main" onClick={() => g.go('report')}>Report an incident</Btn>}
          {!g.examples && <Btn onClick={() => g.setExamples(true)}>Show examples</Btn>}</div></>}
    {g.examples && <button class="link" onClick={() => g.setExamples(false)}>Hide the examples</button>}</>;
}

export function Trends({ g }) {
  const d = g.shown, hours = Array(24).fill(0); d.forEach(i => hours[new Date(i.time).getHours()]++);
  const top = Math.max(1, ...hours), kinds = Object.keys(TYPES).map(k => [k, d.filter(i => i.type === k).length]).sort((a, b) => b[1] - a[1]), max = Math.max(1, kinds[0][1]);
  const dark = h => h >= 19 || h < 6, night = d.filter(i => dark(new Date(i.time).getHours())).length;
  return <><FeedTabs g={g} at="trends" />
    {!d.length ? <p class="big">No reports to chart yet.</p> : <>
      <p class="big">{d.length} {d.length === 1 ? 'report' : 'reports'}, {night || 'none'} of them after dark.</p>
      <div class="hours" role="img" aria-label={'Reports by hour of day. Busiest hour ' + hours.indexOf(top) + ':00'}>{hours.map((n, h) => <i class={dark(h) ? 'dark' : ''} style={{ height: n / top * 100 + '%' }} title={h + ':00, ' + n} />)}</div>
      <div class="axis"><span>Midnight</span><span>Noon</span><span>11 pm</span></div>
      <h3>By type</h3>{kinds.map(([k, n]) => <div class={'bar ' + TYPES[k].c}><span>{TYPES[k].l}</span><i style={{ width: n / max * 100 + '%' }} /><b>{n}</b></div>)}
      {g.examples && <p class="soft">These figures are from the examples, not real reports.</p>}</>}</>;
}

export function Notices({ g }) {
  const [list, set] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api('GET', '/notices').then(r => set(r.notices), e => setErr(e.message)); }, []);
  return <><FeedTabs g={g} at="notices" />{err ? <Err>{err}</Err> : !list ? <Skeleton /> : list.length ? list.map(n => <article class="tip"><b>{n.kind === 'missing' ? 'Missing: ' : 'Wanted: '}{n.title}</b><p>{n.body}</p><p class="soft">{n.source}, {ago(n.time)}</p></article>)
    : <><p class="big">No missing or wanted notices.</p><p class="soft">Only notices with an official source are published here.</p></>}</>;
}

export function Detail({ g, id }) {
  const i = g.all.find(x => x.id === id), job = useJob(), [voted, vote] = useState('');
  if (!i) return g.items === null ? <Skeleton /> : <p class="big">This report is no longer on the map.</p>;
  const send = kind => g.user ? job.run(async () => { const r = await api('POST', `/incidents/${i.id}/vote`, { kind }); vote(kind); g.reload(); g.toast(kind === 'flag' ? 'Flagged for review' : r.confirms + ' confirmed') }) : g.needSignIn('Sign in to confirm or flag reports.');
  return <><p class="big">{i.note || 'No details were given.'}</p>
    <p class="soft">{new Date(i.time).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}, {ago(i.time)}{g.from && ', ' + far(g.dist(i)) + ' from you'}</p>
    {i.example ? <p class="tip">This is an example, not a real report.</p> : i.mine ? <>{i.hidden && <p class="tip">Neighbours flagged this, so only you can see it until it is reviewed.</p>}<Btn cls="danger" i="trash" busy={job.busy} onClick={() => job.run(async () => { await api('DELETE', '/incidents/' + i.id); g.toast('Report removed'); g.reload(); g.go('feed'); })}>Remove my report</Btn></>
      : <><p>{i.confirms ? i.confirms + (i.confirms === 1 ? ' neighbour has' : ' neighbours have') + ' confirmed this.' : 'Nobody has confirmed this yet.'}</p>
        <div class="pair"><Btn i="check" cls="main" busy={job.busy} disabled={!!voted} onClick={() => send('confirm')}>{voted === 'confirm' ? 'Confirmed' : 'I saw this too'}</Btn><Btn i="flag" busy={job.busy} disabled={!!voted} onClick={() => send('flag')}>{voted === 'flag' ? 'Flagged' : 'Flag as false'}</Btn></div></>}
    <Err>{job.err}</Err></>;
}

export function ReportForm({ g }) {
  const d = g.draft, job = useJob(), up = v => g.setDraft({ ...d, ...v });
  if (!d) return null;
  const post = () => { if (!d.type) return job.setErr('Choose what happened first.');
    if (!g.user) return g.needSignIn('Sign in to post. Your report is saved until you do.');
    job.run(async () => { const { incident } = await api('POST', '/incidents', { type: d.type, note: d.note || '', lat: d.lat, lng: d.lng, time: Date.now() - (d.back || 0) * HOUR }); g.setDraft(null); g.posted(incident); }); };
  return <><div class="types">{Object.entries(TYPES).map(([k, t]) => <button class={'type press ' + t.c} aria-pressed={d.type === k} onClick={() => up({ type: k })}><span class="kind"><Icon n={t.i} /></span>{t.l}</button>)}</div>
    <label>When<select value={d.back || 0} onChange={e => up({ back: +e.target.value })}><option value="0">Just now</option><option value="1">An hour ago</option><option value="4">A few hours ago</option><option value="12">Half a day ago</option><option value="24">Yesterday</option><option value="72">Three days ago</option></select></label>
    <label>What did you see?<textarea maxlength="240" value={d.note || ''} onInput={e => up({ note: e.target.value })} placeholder="Leave out names and number plates" /></label>
    <Err>{job.err}</Err><Btn cls="main" busy={job.busy} onClick={post}>{job.busy ? 'Posting' : 'Post report'}</Btn>
    <button class="link" onClick={g.replace}>Move the pin</button></>;
}

const intl = p => { const n = p.replace(/\D/g, ''); return n.length === 8 ? '267' + n : n; };
export function Thusa({ g }) {
  const [svc, setSvc] = useState('police'), job = useJob(), t = useRef(), [on, setOn] = useState(false), a = g.alert, S = SERVICES[a?.service || svc];
  const down = e => { if (e.type === 'keydown' && (e.repeat || ![' ', 'Enter'].includes(e.key))) return; if (job.busy) return; setOn(true); clearTimeout(t.current); t.current = setTimeout(() => { setOn(false); navigator.vibrate?.([30, 60, 30]); job.run(() => g.startAlert(svc)); }, 1500); };
  const up = () => { clearTimeout(t.current); setOn(false); };
  useEffect(() => up, []);
  if (a) { const text = encodeURIComponent('I need help. ' + (a.link ? 'Follow my live location: ' + a.link : 'I am here: ' + a.spot)); const people = g.user?.contacts || [];
    return <><a class="btn press main" href={'tel:' + S.n}><Icon n="phone" />Call {S.l.toLowerCase()} on {S.n}</a>
      <p><b>GeoBots has not called anyone for you.</b> Make the call, then send your location to people you trust.</p>
      {people.length > 0 && <div class="rows">{people.map(p => <div class="row"><span class="kind"><Icon n="user" /></span><span class="grow"><b>{p.name}</b><small>{p.phone}</small></span>
        <a class="round press" href={'sms:' + p.phone + '?&body=' + text} aria-label={'Text ' + p.name}><Icon n="send" /></a><a class="round press" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${intl(p.phone)}?text=${text}`} aria-label={'WhatsApp ' + p.name}><Icon n="chat" /></a></div>)}</div>}
      <a class="btn press" target="_blank" rel="noopener noreferrer" href={'https://wa.me/?text=' + text}><Icon n="chat" />Choose someone on WhatsApp</a>
      <p class="soft">{a.link ? 'Your location updates while GeoBots stays open on the screen.' : 'This shares where you are now. Sign in to share a live location.'}</p>
      <Btn busy={job.busy} i="check" onClick={() => job.run(g.endAlert)}>I am safe</Btn><Err>{job.err}</Err></>; }
  return <><div class="types">{Object.entries(SERVICES).map(([k, s]) => <button class="type press" aria-pressed={svc === k} onClick={() => setSvc(k)}><span class="kind"><Icon n={s.i} /></span>{s.l}</button>)}</div>
    <button class={'hold' + (on ? ' on' : '')} onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onKeyDown={down} onKeyUp={up} onContextMenu={e => e.preventDefault()} aria-label="Hold for two seconds to share your location"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" pathLength="1" /></svg>{job.busy ? 'Finding you' : 'Hold'}</button>
    <p style={{ textAlign: 'center' }}>Hold to share your location with people you trust, then call for help in one tap.</p><Err>{job.err}</Err>
    <a class="btn press" href={'tel:' + SERVICES[svc].n}><Icon n="phone" />Call {SERVICES[svc].l.toLowerCase()} on {SERVICES[svc].n} now</a></>;
}

export function SignIn({ g }) {
  const [step, setStep] = useState('start'), [name, setName] = useState(''), [email, setEmail] = useState(''), [code, setCode] = useState(''), job = useJob();
  const done = r => g.signedIn(r.user);
  const mailForm = g.emailReady && (step === 'code'
    ? <form class="body" style={{ padding: 0 }} onSubmit={e => { e.preventDefault(); job.run(async () => done(await api('POST', '/auth/verify', { email, code, name }))); }}>
      <label>Code sent to {email}<input class="code" value={code} onInput={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputmode="numeric" autocomplete="one-time-code" /></label><Btn type="submit" cls="main" busy={job.busy} disabled={code.length < 6}>Sign in</Btn><button type="button" class="link" onClick={() => setStep('start')}>Use a different email</button></form>
    : <form class="body" style={{ padding: 0 }} onSubmit={e => { e.preventDefault(); job.run(async () => { await api('POST', '/auth/code', { email }); setStep('code'); }); }}>
      <label>Email address<input type="email" required autocomplete="email" value={email} onInput={e => setEmail(e.target.value.trim())} /></label><Btn type="submit" cls="main" i="mail" busy={job.busy}>Email me a code</Btn></form>);
  return <>{g.reason && <p class="big">{g.reason}</p>}{mailForm}
    {step === 'start' && (passkeysWork() ? <>{g.emailReady && <h3>Or use a passkey</h3>}
      <label>Your name<input value={name} maxlength="40" autocomplete="name" onInput={e => setName(e.target.value)} /></label>
      <Btn cls={g.emailReady ? '' : 'main'} i="finger" busy={job.busy} onClick={() => name.trim() ? job.run(async () => done(await createPasskey(name.trim()))) : job.setErr('Add your name first.')}>Create an account</Btn>
      <Btn busy={job.busy} onClick={() => job.run(async () => done(await usePasskey()))}>I already have one</Btn>
      <p class="soft">You sign in with your fingerprint, face or screen lock. There is no password to steal. Neighbours never see your name on reports.</p></> : !g.emailReady && <p>This browser cannot make passkeys. Open GeoBots in an up to date Chrome or Safari.</p>)}
    <Err>{job.err}</Err></>;
}

export function You({ g }) {
  const u = g.user, job = useJob(), [n, setN] = useState(''), [p, setP] = useState(''), [sure, setSure] = useState(false), mine = g.all.filter(i => i.mine), quiet = store.get('quiet');
  const support = <Row i={quiet ? 'list' : 'heart'} title={quiet ? 'Notes' : 'GBV support'} sub={quiet ? null : 'Helplines and private records'} onClick={() => g.go('support')} />;
  if (!u) return <><p class="big">Sign in to report, confirm what neighbours saw, and keep trusted contacts.</p><Btn cls="main" onClick={() => g.needSignIn('')}>Sign in or join</Btn><div class="rows">{support}<Row i="card" title="Plans" sub="See what each plan covers" onClick={() => g.go('plans')} /></div></>;
  return <><p class="big">{u.name}</p>
    <div class="rows">{support}<Row i="shield" title="My area" sub={g.area ? g.area.km + ' km around your spot' : 'Only show what is close to you'} onClick={() => g.go('area')} /><Row i="card" title="Plans" sub={'You are on ' + PLANS[u.plan].l} onClick={() => g.go('plans')} />{u.admin && <Row i="flag" title="Review desk" sub="Flags, plan requests and notices" onClick={() => g.go('admin')} />}</div>
    <h3>Trusted contacts</h3><p class="soft">Thusa! offers to send them your live location.</p>
    <div class="rows">{u.contacts.map(c => <div class="row"><span class="kind"><Icon n="user" /></span><span class="grow"><b>{c.name}</b><small>{c.phone}</small></span><button class="round press" aria-label={'Remove ' + c.name} onClick={() => job.run(async () => { await api('DELETE', '/contacts/' + c.id); g.setUser({ ...u, contacts: u.contacts.filter(x => x.id !== c.id) }); })}><Icon n="trash" /></button></div>)}</div>
    {u.contacts.length < 5 && <form class="pair" onSubmit={e => { e.preventDefault(); job.run(async () => { const r = await api('POST', '/contacts', { name: n, phone: p }); g.setUser({ ...u, contacts: [...u.contacts, r.contact] }); setN(''); setP(''); }); }}><label style={{ flex: '1 1 120px' }}>Name<input value={n} maxlength="40" onInput={e => setN(e.target.value)} /></label><label style={{ flex: '1 1 120px' }}>Phone<input type="tel" value={p} maxlength="20" onInput={e => setP(e.target.value)} /></label><Btn type="submit" busy={job.busy} cls="" style={{ flexBasis: '100%' }}>Add contact</Btn></form>}
    <Err>{job.err}</Err>
    {mine.length > 0 && <><h3>My reports</h3><div class="rows">{mine.map(i => <Report1 key={i.id} g={g} i={i} />)}</div></>}
    <h3>Account</h3><Btn i="out" onClick={() => job.run(async () => { await api('POST', '/auth/out', {}); g.setUser(null); g.reload(); g.toast('Signed out'); })}>Sign out</Btn>
    {sure ? <><p>This deletes your account, reports, contacts and alerts for good.</p><div class="pair"><Btn cls="danger" busy={job.busy} onClick={() => job.run(async () => { await api('DELETE', '/me'); g.setUser(null); g.reload(); g.toast('Account deleted'); })}>Delete everything</Btn><Btn onClick={() => setSure(false)}>Keep my account</Btn></div></> : <Btn cls="danger" i="trash" onClick={() => setSure(true)}>Delete my account</Btn>}</>;
}

export function MapStyle({ g }) {
  return <><Slider label="Map style" cls="tabs" options={Object.entries(STYLES).map(([k, s]) => ({ k, l: s.l }))} value={g.style} onChange={g.setStyle} />
    <h3>Show on the map</h3><div class="types">{Object.entries(TYPES).map(([k, t]) => <button class={'type press ' + t.c + (g.hidden[k] ? ' off' : '')} aria-pressed={!g.hidden[k]} onClick={() => g.setHidden({ ...g.hidden, [k]: !g.hidden[k] })}><span class="kind"><Icon n={t.i} /></span>{t.l}</button>)}</div></>;
}

export function Area({ g }) {
  const a = g.area, job = useJob(), here = () => job.run(async () => { const p = await g.locate(); g.setArea({ lat: p.lat, lng: p.lng, km: a?.km || 2 }, true); });
  return <><p>{a ? 'The map and feed show only what happens inside the circle. You get a notice here when something new is reported in it.' : 'Draw a circle around where you live or work. The map and feed then leave out the rest of the city.'}</p>
    {a && <label>{a.km} km across from the centre<input type="range" min="1" max="10" value={a.km} onInput={e => g.setArea({ ...a, km: +e.target.value })} onChange={e => g.setArea({ ...a, km: +e.target.value }, true)} /></label>}
    <Btn cls={a ? '' : 'main'} i="locate" busy={job.busy} onClick={here}>Centre it on me</Btn><Btn onClick={() => g.setArea({ ...g.centre(), km: a?.km || 2 }, true)}>Centre it on the map view</Btn>
    {a && <Btn cls="danger" onClick={() => g.setArea(null)}>Show the whole city</Btn>}<Err>{job.err}</Err></>;
}

export function Support() {
  const [note, setNote] = useState(''), [pin, setPin] = useState(''), [list, set] = useState(null), [quiet, setQuiet] = useState(!!store.get('quiet')), job = useJob();
  const ok = f => pin.length < 6 ? job.setErr('Use a PIN of at least 6 digits.') : job.run(f);
  return <><Btn onClick={() => location.replace('https://www.google.com/search?q=weather+gaborone')}>Leave this page fast</Btn>
    <div class="rows">{HELP.map(h => <Row i="phone" title={h[0]} sub={h[1]} strong={h[3]} href={'tel:' + h[2]} />)}</div>
    <h3>Private records</h3><p class="soft">Locked with your PIN and kept only on this phone. GeoBots cannot read them or recover a lost PIN.</p>
    <label>What happened<textarea maxlength="2000" value={note} onInput={e => setNote(e.target.value)} /></label>
    <label>PIN<input type="password" inputmode="numeric" autocomplete="off" value={pin} onInput={e => setPin(e.target.value)} /></label><Err>{job.err}</Err>
    <div class="pair"><Btn cls="main" busy={job.busy} onClick={() => note.trim() ? ok(async () => { set(await addRecord(pin, note.trim())); setNote(''); }) : job.setErr('Write what happened first.')}>Lock this record</Btn><Btn busy={job.busy} onClick={() => ok(async () => set(await openVault(pin)))}>Open my records</Btn></div>
    {list && (list.length ? list.map(r => <article class="tip"><b>{new Date(r.t).toLocaleString('en-GB')}</b><p style={{ whiteSpace: 'pre-wrap' }}>{r.n}</p></article>) : <p>No records yet.</p>)}
    <Btn onClick={() => { store.set('quiet', !quiet); setQuiet(!quiet); }}>{quiet ? 'Show as GBV support in the menu' : 'Disguise as Notes in the menu'}</Btn></>;
}

export function Plans({ g }) {
  const [plan, setPlan] = useState(null), [method, setMethod] = useState('orange'), job = useJob(), o = g.user?.order;
  return <><p class="tip">Every feature is free while GeoBots sets up payments. Asking for a plan charges nothing.</p>
    <div class="rows">{Object.entries(PLANS).map(([k, p]) => <Row i={k === 'motse' ? 'map' : k === 'tsela' ? 'shield' : 'siren'} title={p.l} sub={p.f} strong={p.p.split(' ')[0]} {...(k !== 'motse' && { onClick: () => setPlan(k) })} />)}</div>
    {plan && <><h3>How would you pay for {PLANS[plan].l}?</h3><label><span class="vh">Payment method</span><select value={method} onChange={e => setMethod(e.target.value)}>{Object.entries(METHODS).map(([k, l]) => <option value={k}>{l}</option>)}</select></label>
      <Btn cls="main" busy={job.busy} onClick={() => g.user ? job.run(async () => { const r = await api('POST', '/orders', { plan, method }); g.setUser({ ...g.user, order: r.order }); setPlan(null); }) : g.needSignIn('Sign in to ask for a plan.')}>Ask for {PLANS[plan].l}, {PLANS[plan].p}</Btn></>}
    {o && !plan && <div class="tip"><b>{PLANS[o.plan].l} requested</b><p>Reference {o.ref}, P{(o.amount / 100).toFixed(2)} by {METHODS[o.method]}. Nothing has been charged.</p><button class="link" onClick={() => job.run(async () => { await api('DELETE', '/orders'); g.setUser({ ...g.user, order: null }); })}>Cancel the request</button></div>}<Err>{job.err}</Err></>;
}

export function Admin({ g }) {
  const [d, set] = useState(null), [n, setN] = useState({ kind: 'missing', title: '', body: '', source: '' }), job = useJob(), load = () => api('GET', '/admin').then(set, e => job.setErr(e.message));
  useEffect(() => { load(); }, []);
  const act = (m, p, b) => job.run(async () => { await api(m, p, b); await load(); g.reload(); });
  if (!d) return job.err ? <Err>{job.err}</Err> : <Skeleton />;
  return <><p class="big">{d.totals.members} members, {d.totals.reports} live reports.</p><Err>{job.err}</Err>
    <h3>Flagged reports</h3>{d.queue.length ? d.queue.map(i => <div class="tip"><b>{TYPES[i.type].l}, {i.flags} flags, {i.confirms} confirmed</b><p>{i.note || 'No details'}</p><div class="pair"><Btn onClick={() => act('POST', '/admin/incidents/' + i.id, { status: 'live' })}>Keep it</Btn><Btn cls="danger" onClick={() => act('POST', '/admin/incidents/' + i.id, { status: 'removed' })}>Take it down</Btn></div></div>) : <p class="soft">Nothing to review.</p>}
    <h3>Plan requests</h3>{d.orders.length ? d.orders.map(o => <div class="tip"><b>{o.name}, {PLANS[o.plan].l}</b><p>{o.ref}, P{(o.amount / 100).toFixed(2)}, {METHODS[o.method]}</p><Btn onClick={() => act('POST', '/admin/orders/' + o.ref, {})}>Mark as paid</Btn></div>) : <p class="soft">No requests waiting.</p>}
    <h3>Publish a notice</h3><label>Kind<select value={n.kind} onChange={e => setN({ ...n, kind: e.target.value })}><option value="missing">Missing person</option><option value="wanted">Wanted by police</option></select></label>
    {[['title', 'Name or title', 80], ['body', 'Details', 600], ['source', 'Official source', 80]].map(([k, l, m]) => <label>{l}<input maxlength={m} value={n[k]} onInput={e => setN({ ...n, [k]: e.target.value })} /></label>)}
    <Btn cls="main" busy={job.busy} onClick={() => act('POST', '/admin/notices', n)}>Publish notice</Btn></>;
}
