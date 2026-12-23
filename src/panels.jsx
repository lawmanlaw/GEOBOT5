import { useEffect, useRef, useState } from 'preact/hooks';
import { api, createPasskey, usePasskey, passkeysWork } from './api.js';
import { openVault, addRecord } from './vault.js';
import { TYPES, SERVICES, REASONS, HELP, PLANS, HOUR, DAY, ago, far, store, nameOf, nearest, trend, download } from './data.js';
import { Icon, Slider, Btn, Row, Skeleton, Err, Slide, useJob } from './ui.jsx';

const FEEDS = [{ k: 'feed', l: 'Latest' }, { k: 'trends', l: 'Trends' }, { k: 'export', l: 'Download' }];
export const FeedTabs = ({ g, at }) => <Slider label="Feed" cls="tabs" options={FEEDS} value={at} onChange={g.go} />;
const Report1 = ({ g, i }) => <Row i={TYPES[i.type].i} c={TYPES[i.type].c} title={nameOf(i)} sub={i.example ? 'Example. ' + i.note : i.note || (i.confirms ? i.confirms + ' confirmed' : 'No details given')} end={g.from ? far(g.dist(i)) : ago(i.time)} onClick={() => g.show(i)} />;

export function Feed({ g }) {
  return <><FeedTabs g={g} at="feed" />
    {g.items === null && !g.offline ? <Skeleton /> : g.shown.length ? <div class="rows">{g.shown.slice(0, 80).map(i => <Report1 key={i.id} g={g} i={i} />)}</div>
      : <><p class="big">{g.offline ? 'Reports could not load.' : g.area ? 'Nothing reported in your area.' : 'Nothing reported in this time.'}</p>
        <p class="soft">{g.offline ? g.offline : 'If you see something, pin it. You do not need an account.'}</p>
        <div class="pair">{g.offline ? <Btn cls="main" onClick={g.reload}>Try again</Btn> : <Btn cls="main" onClick={() => g.go('report')}>Report an incident</Btn>}
          {!g.examples && <Btn onClick={() => g.setExamples(true)}>Show examples</Btn>}</div></>}
    {g.examples && <button class="link" onClick={() => g.setExamples(false)}>Hide the examples</button>}</>;
}

export const Trend = ({ d, big }) => d == null ? null : <span class={'trend ' + (d > 0 ? 'upx' : d < 0 ? 'downx' : '') + (big ? ' bigt' : '')}><Icon n={d > 0 ? 'up' : d < 0 ? 'down' : 'flat'} />{d > 0 ? 'Up ' + d : d < 0 ? 'Down ' + -d : 'No change'}</span>;
export const span = d => d ? (d === 7 ? 'this week' : 'this month') : 'so far';
export function Trends({ g }) {
  const all = g.scoped, d = g.shown.filter(i => i.type !== 'unsafe'), T = trend(all, g.days), hours = Array(24).fill(0); d.forEach(i => hours[new Date(i.time).getHours()]++);
  const top = Math.max(1, ...hours), kinds = Object.keys(TYPES).filter(k => k !== 'unsafe').map(k => [k, d.filter(i => i.type === k).length]).sort((a, b) => b[1] - a[1]), max = Math.max(1, kinds[0][1]);
  const dark = h => h >= 19 || h < 6, night = d.filter(i => dark(new Date(i.time).getHours())).length;
  const weeks = Array(12).fill(0); all.forEach(i => { const w = Math.floor((Date.now() - i.time) / (7 * DAY)); if (i.type !== 'unsafe' && w < 12) weeks[11 - w]++; }); const wm = Math.max(1, ...weeks);
  const areas = Object.entries(d.reduce((o, i) => { const n = nearest(i); (o[n] ||= []).push(i); return o; }, {})).sort((a, b) => b[1].length - a[1].length).slice(0, 5);
  return <><FeedTabs g={g} at="trends" />
    {!all.length ? <><p class="big">No reports to chart yet.</p>{!g.examples && <Btn onClick={() => g.setExamples(true)}>Show examples</Btn>}</> : <>
      <div class="head"><p class="num">{T.n}<small>{T.n === 1 ? 'incident' : 'incidents'} {span(g.days)}</small></p><Trend d={T.d} big /></div>
      <h3>Last 12 weeks</h3><div class="hours wk" role="img" aria-label={'Incidents a week, oldest first: ' + weeks.join(', ')}>{weeks.map((n, i) => <i class={i === 11 ? 'now' : ''} style={{ height: n / wm * 100 + '%' }} />)}</div><div class="axis"><span>12 weeks ago</span><span>This week</span></div>
      {areas.length > 0 && <><h3>Where</h3><div class="rows">{areas.map(([n, l]) => <Row i="logo" title={n} sub={l.length + (l.length === 1 ? ' incident' : ' incidents')} onClick={() => g.fly(l[0])}>{n}</Row>)}</div></>}
      <h3>What</h3>{kinds.filter(k => k[1]).map(([k, n]) => <div class={'bar ' + TYPES[k].c}><span>{TYPES[k].l}</span><i style={{ width: n / max * 100 + '%' }} /><b>{n}</b></div>)}
      <h3>Time of day</h3><p class="soft">{night || 'None'} of {d.length} happened after dark.</p><div class="hours" role="img" aria-label={'Busiest hour ' + hours.indexOf(top) + ':00'}>{hours.map((n, h) => <i class={dark(h) ? 'dark' : ''} style={{ height: n / top * 100 + '%' }} />)}</div><div class="axis"><span>Midnight</span><span>Noon</span><span>11 pm</span></div>
      <p class="soft">{g.examples ? 'These figures include the examples.' : 'More reports can also mean more people using GeoBots, not more crime.'}</p></>}</>;
}
export function Export({ g }) {
  const n = g.shown.length;
  return <><FeedTabs g={g} at="export" /><p class="big">{n ? `${n} ${n === 1 ? 'point' : 'points'} ready to download.` : 'Nothing to download yet.'}</p><p>You get exactly what the map shows now: your time range, filters and area.</p>
    <Btn cls="main" i="save" disabled={!n} onClick={() => { download(g.shown, 'csv'); g.toast('Spreadsheet downloaded'); }}>Download for Excel</Btn><Btn i="layers" disabled={!n} onClick={() => { download(g.shown, 'geojson'); g.toast('Map file downloaded'); }}>Download for GIS</Btn>
    <p class="soft">Free for personal use. Locations are rounded to about 100 metres to protect the people involved. These are community reports, not police records.</p></>;
}

export function Detail({ g, id }) {
  const i = g.all.find(x => x.id === id), job = useJob(), [voted, vote] = useState('');
  if (!i) return g.items === null ? <Skeleton /> : <p class="big">This report is no longer on the map.</p>;
  const send = kind => g.user ? job.run(async () => { const r = await api('POST', `/incidents/${i.id}/vote`, { kind }); vote(kind); g.reload(); g.toast(kind === 'flag' ? 'Flagged for review' : r.confirms + ' confirmed') }) : g.needSignIn('Sign in to confirm or flag reports.');
  return <><p class="big">{i.note || (i.reason ? REASONS[i.reason].l + '.' : 'No details were given.')}</p>
    <p class="soft">{new Date(i.time).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}, {ago(i.time)}{g.from && ', ' + far(g.dist(i)) + ' from you'}</p>
    {!i.example && i.guest && !i.confirms && <p class="soft">Sent by a guest and not confirmed yet.</p>}{i.example ? <p class="tip">This is an example, not a real report.</p> : i.mine ? <>{i.hidden && <p class="tip">Neighbours flagged this, so only you can see it until it is reviewed.</p>}<Btn cls="danger" i="trash" busy={job.busy} onClick={() => job.run(async () => { await api('DELETE', '/incidents/' + i.id); g.toast('Report removed'); g.reload(); g.go('feed'); })}>Remove my report</Btn></>
      : <><p>{i.confirms ? i.confirms + (i.confirms === 1 ? ' neighbour has' : ' neighbours have') + ' confirmed this.' : 'Nobody has confirmed this yet.'}</p>
        <div class="pair"><Btn i="check" cls="main" busy={job.busy} disabled={!!voted} onClick={() => send('confirm')}>{voted === 'confirm' ? 'Confirmed' : 'I saw this too'}</Btn><Btn i="flag" busy={job.busy} disabled={!!voted} onClick={() => send('flag')}>{voted === 'flag' ? 'Flagged' : 'Flag as false'}</Btn></div></>}
    <Err>{job.err}</Err></>;
}

export function ReportForm({ g }) {
  const d = g.draft, job = useJob(), up = v => g.setDraft({ ...d, ...v }), unsafe = d?.unsafe, today = new Date().toISOString().slice(0, 10);
  if (!d) return null;
  const post = () => { if (unsafe ? !d.reason : !d.type) return job.setErr(unsafe ? 'Choose why it feels unsafe.' : 'Choose what happened first.'); if (d.back === 'date' && !d.date) return job.setErr('Pick the date it happened.');
    const time = d.back === 'date' ? new Date(d.date + 'T' + (d.hour || '12:00')).getTime() : Date.now() - (d.back || 0) * HOUR;
    job.run(async () => { const { incidents } = await api('POST', '/incidents', unsafe ? { type: 'unsafe', reason: d.reason, note: d.note || '', points: d.points } : { type: d.type, note: d.note || '', lat: d.lat, lng: d.lng, time }); g.posted(incidents); }); };
  const opts = unsafe ? REASONS : Object.fromEntries(Object.entries(TYPES).filter(([k]) => k !== 'unsafe')), key = unsafe ? 'reason' : 'type';
  return <>{unsafe && <p>{d.points.length === 1 ? 'One spot marked.' : d.points.length + ' spots marked.'} Why does it feel unsafe?</p>}
    <div class={'types' + (unsafe ? ' two' : '')}>{Object.entries(opts).map(([k, t]) => <button class={'type press ' + (t.c || 'violet')} aria-pressed={d[key] === k} onClick={() => { job.setErr(''); up({ [key]: k }); }}><span class="kind"><Icon n={t.i} /></span>{t.l}</button>)}</div>
    {!unsafe && <label>When<select value={d.back || 0} onChange={e => up({ back: e.target.value === 'date' ? 'date' : +e.target.value })}><option value="0">Just now</option><option value="1">An hour ago</option><option value="4">A few hours ago</option><option value="24">Yesterday</option><option value="date">Pick a date</option></select></label>}
    {d.back === 'date' && !unsafe && <div class="pair"><label class="f1">Date<input type="date" max={today} min={new Date(Date.now() - 360 * DAY).toISOString().slice(0, 10)} value={d.date} onChange={e => up({ date: e.target.value })} /></label><label class="f1">Time<input type="time" value={d.hour || '12:00'} onChange={e => up({ hour: e.target.value })} /></label></div>}
    <label>{unsafe ? 'Anything else (optional)' : 'What did you see? (optional)'}<textarea maxlength="240" value={d.note || ''} onInput={e => up({ note: e.target.value })} placeholder="Leave out names and number plates" /></label>
    <Err>{job.err}</Err><Btn cls="main" busy={job.busy} onClick={post}>{job.busy ? 'Posting' : unsafe ? 'Post to the map' : 'Post report'}</Btn>
    <p class="soft">{g.user ? 'Neighbours never see your name.' : 'You are posting as a guest. No name, no account.'} In danger now? <a href="tel:999">Call 999</a>.</p></>;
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
  const common = <><Row i={quiet ? 'list' : 'heart'} title={quiet ? 'Notes' : 'GBV support'} sub={quiet ? null : 'Helplines and private records'} onClick={() => g.go('support')} /><Row i="shield" title="My area" sub={g.area ? g.area.km + ' km around your spot' : 'Only show what is close to you'} onClick={() => g.go('area')} /><Row i="lock" title="Privacy" sub="What we keep, and what we do not" onClick={() => g.go('privacy')} />{g.canInstall && <Row i="save" title="Add to your home screen" sub="Opens full screen, like any app" onClick={g.install} />}</>;
  const own = mine.length > 0 && <><h3>My reports</h3><div class="rows">{mine.slice(0, 20).map(i => <Report1 key={i.id} g={g} i={i} />)}</div></>;
  if (!u) return <><p class="big">You can use the whole map without an account.</p><p>Join to confirm what neighbours saw, keep trusted contacts, or add a home alarm.</p><Btn cls="main" i="finger" onClick={() => g.needSignIn('')}>Sign in or join</Btn><Appearance g={g} /><div class="rows">{common}</div>{own}</>;
  return <><p class="big">{u.name}{u.firm && ', ' + u.firm.name}</p>
    <div class="rows">{!u.firm && <Row i="home" title="My alarm" sub={u.plan === 'motse' ? 'Get private security to your gate' : PLANS[u.plan].l + ' is active'} onClick={() => g.go(u.home || u.plan !== 'motse' ? 'setup' : 'plans')} />}{u.admin && <Row i="building" title="Review desk" sub="Firms, plan requests and flagged reports" onClick={() => g.go('admin')} />}{common}</div>
    {!u.firm && <><h3>Trusted contacts</h3><p class="soft">People you can send your live location to, free.</p>
    <div class="rows">{u.contacts.map(c => <div class="row"><span class="kind"><Icon n="user" /></span><span class="grow"><b>{c.name}</b><small>{c.phone}</small></span><button class="round press" aria-label={'Remove ' + c.name} onClick={() => job.run(async () => { await api('DELETE', '/contacts/' + c.id); g.setUser({ ...u, contacts: u.contacts.filter(x => x.id !== c.id) }); })}><Icon n="trash" /></button></div>)}</div>
    {u.contacts.length < 5 && <form class="pair" onSubmit={e => { e.preventDefault(); job.run(async () => { const r = await api('POST', '/contacts', { name: n, phone: p }); g.setUser({ ...u, contacts: [...u.contacts, r.contact] }); setN(''); setP(''); }); }}><label class="f1">Name<input value={n} maxlength="40" onInput={e => setN(e.target.value)} /></label><label class="f1">Phone<input type="tel" value={p} maxlength="20" onInput={e => setP(e.target.value)} /></label><Btn type="submit" busy={job.busy} cls="full">Add contact</Btn></form>}</>}
    <Err>{job.err}</Err>{own}
    <h3>Appearance</h3><Appearance g={g} />
    <h3>Account</h3><Btn i="out" onClick={() => job.run(async () => { await api('POST', '/auth/out', {}); g.setUser(null); g.reload(); g.go('map'); g.toast('Signed out'); })}>Sign out</Btn>
    {sure ? <><p>This deletes your account, reports, contacts, alarm details and photos for good.</p><div class="pair"><Btn cls="danger" busy={job.busy} onClick={() => job.run(async () => { await api('DELETE', '/me'); g.setUser(null); g.reload(); g.go('map'); g.toast('Account deleted'); })}>Delete my account</Btn><Btn onClick={() => setSure(false)}>Keep it</Btn></div></> : <Btn cls="danger" i="trash" onClick={() => setSure(true)}>Delete my account</Btn>}</>;
}

export const Appearance = ({ g }) => <Slider label="Appearance" cls="tabs" options={[{ k: 'auto', l: 'Automatic' }, { k: 'light', l: 'Light' }, { k: 'dark', l: 'Dark' }]} value={g.mode} onChange={g.setAppearance} />;
export function MapStyle({ g }) {
  return <><Appearance g={g} />
    <Slider label="Show as" cls="tabs" options={[{ k: 'both', l: 'Auto' }, { k: 'heat', l: 'Hotspots' }, { k: 'pins', l: 'Pins' }]} value={g.look} onChange={g.setLook} /><p class="soft">{g.look === 'both' ? 'Hotspots from far away, pins as you zoom in.' : g.look === 'heat' ? 'Shows where reports build up.' : 'Shows every single report.'}</p><h3>Show on the map</h3><div class="types">{Object.entries(TYPES).map(([k, t]) => <button class={'type press ' + t.c + (g.hidden[k] ? ' off' : '')} aria-pressed={!g.hidden[k]} onClick={() => g.setHidden({ ...g.hidden, [k]: !g.hidden[k] })}><span class="kind"><Icon n={t.i} /></span>{t.l}</button>)}</div></>;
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

