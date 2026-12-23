import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from './api.js';
import { SERVICES, PLANS, METHODS, COVER, ago, metres, store } from './data.js';
import { Icon, Slider, Btn, Row, Skeleton, Err, Slide, Photo, useJob } from './ui.jsx';

const intl = p => { const n = p.replace(/\D/g, ''); return n.length === 8 ? '267' + n : n; };
const mins = t => Math.max(0, Math.ceil((t - Date.now()) / 6e4));
const ready = h => !!(h?.spot && h.details && h.firm);

export function Thusa({ g }) {
  const u = g.user, paid = u && !u.firm && u.plan !== 'motse', h = u?.home, job = useJob(), [mode, setMode] = useState(g.awayGuess ? 'away' : 'home'), a = g.alert;
  if (a) return <Share g={g} />;
  return <>
    {paid && (ready(h) ? <>
      {u.plan === 'tsela' && <Slider label="Where are you" cls="tabs" options={[{ k: 'home', l: 'At home' }, { k: 'away', l: 'Somewhere else' }]} value={mode} onChange={setMode} />}
      <p class="big">{mode === 'away' && u.plan === 'tsela' ? `${h.firm.name} will come to where you are now.` : `${h.firm.name} will come to ${h.details.house}.`}</p>
      <Slide cls="sos" label="Slide for help" busy={job.busy} onDone={() => job.run(() => g.sendAlarm(u.plan === 'tsela' && mode === 'away', false))} />
      <Err>{job.err}</Err>
      <button class="link" disabled={job.busy} onClick={() => job.run(() => g.sendAlarm(false, true))}>Send a test alarm</button></>
      : <><p class="big">Finish your set up so security can find you.</p><Btn cls="main" onClick={() => g.go('setup')}>Finish set up</Btn></>)}
    <h3>Call now</h3><div class="calls">{Object.values(SERVICES).map(s => <a class="type press red" href={'tel:' + s.n}><span class="kind"><Icon n={s.i} /></span><b>{s.n}</b>{s.l}</a>)}</div>
    <Btn i="send" busy={job.busy} onClick={() => job.run(() => g.startAlert('police'))}>Share my location with someone</Btn>{!paid && <Err>{job.err}</Err>}
    {!paid && !u?.firm && <button class="promo press" onClick={() => g.go(h ? 'setup' : 'plans')}><span class="kind"><Icon n="home" /></span><span><b>{u?.order ? 'Your alarm is being set up' : 'Get private security to your gate'}</b><small>{u?.order ? 'Tap to check your details' : 'One slide sends them your gate photo and pin'}</small></span></button>}</>;
}

function Share({ g }) {
  const a = g.alert, job = useJob(), people = g.user?.contacts || [], text = encodeURIComponent('I need help. ' + (a.link ? 'Follow my live location: ' + a.link : 'I am here: ' + a.spot));
  return <><p class="big">Send your location to someone you trust.</p>
    {people.length > 0 && <div class="rows">{people.map(p => <div class="row"><span class="kind"><Icon n="user" /></span><span class="grow"><b>{p.name}</b><small>{p.phone}</small></span>
      <a class="round press" href={'sms:' + p.phone + '?&body=' + text} aria-label={'Text ' + p.name}><Icon n="send" /></a><a class="round press" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${intl(p.phone)}?text=${text}`} aria-label={'WhatsApp ' + p.name}><Icon n="chat" /></a></div>)}</div>}
    <a class="btn press main" target="_blank" rel="noopener noreferrer" href={'https://wa.me/?text=' + text}><Icon n="chat" />Send on WhatsApp</a><a class="btn press" href="tel:999"><Icon n="phone" />Call police on 999</a>
    <p class="soft">GeoBots has not called anyone for you. {a.link ? 'Your location updates while this screen stays open.' : 'This is where you are now. Sign in to share a live location.'}</p>
    <Btn busy={job.busy} i="check" onClick={() => job.run(g.endAlert)}>I am safe, stop sharing</Btn><Err>{job.err}</Err></>;
}

/* Full screen while an alarm is open. Red until someone answers, green once they are coming. */
export function AlarmLive({ g }) {
  const a = g.alarm, job = useJob(), [, tick] = useState(0), [sure, setSure] = useState(false), old = Date.now() - a.at > 45000;
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 5000); return () => clearInterval(t); }, []);
  const S = { sent: [`${a.firm} has your alarm`, old ? 'Nobody has answered yet. Call them now.' : 'Waiting for someone to answer.'], coming: ['Help is on the way', mins(a.eta) ? '' : 'They should be with you any moment.'], arrived: ['Help is here', 'Go to them if it is safe.'] }[a.status];
  return <section id="alarm" class={a.status} role="alertdialog" aria-label="Your alarm" aria-live="assertive"><div class="rings" aria-hidden="true"><i /><i /><i /><span>{a.status === 'coming' && mins(a.eta) ? <><b>{mins(a.eta)}</b>min</> : <Icon n={a.status === 'sent' ? 'siren' : 'shield'} />}</span></div>
    <div class="alarm-t">{a.test && <p>This is a test</p>}<h2>{S[0]}</h2><p>{S[1]}{a.kind === 'away' && a.status !== 'arrived' && ' Your live location is shared with them.'}</p></div>
    <div class="alarm-b"><a class={'btn press' + (a.status === 'sent' && old ? ' hot' : '')} href={'tel:' + a.phone}><Icon n="phone" />Call {a.firm}</a><a class="btn press" href="tel:999"><Icon n="siren" />Call police on 999</a>
      {sure ? <div class="pair"><Btn busy={job.busy} onClick={() => job.run(g.cancelAlarm)}>Yes, I am safe</Btn><Btn onClick={() => setSure(false)}>Keep the alarm on</Btn></div> : <button class="quiet press" onClick={() => setSure(true)}>I am safe, cancel</button>}<Err>{job.err}</Err></div></section>;
}

export function Plans({ g }) {
  const u = g.user, [k, set] = useState('legae'), p = PLANS[k];
  return <><p class="big">The map stays free. Pay only for a panic alarm.</p>
    <Slider label="Plan" cls="tabs" options={['motse', 'legae', 'tsela'].map(x => ({ k: x, l: PLANS[x].l }))} value={k} onChange={set} />
    <div class="plan"><span class="kind"><Icon n={p.i} /></span><p class="price">{p.p.split(' ')[0]}<small>{k === 'motse' ? 'always' : 'a month'}</small></p><p><b>{p.f}.</b></p><p>{p.t}</p></div>
    {k === 'motse' ? <Btn onClick={() => g.go('map')}>Open the map</Btn> : <Btn cls="main" onClick={() => { store.set('want', k); u ? g.go('setup') : g.needSignIn('Create an account first, so security knows who they are helping.', 'setup'); }}>Set up {p.l}</Btn>}
    {k !== 'motse' && <p class="soft">Set up takes about three minutes. You pay nothing until your alarm is switched on. For now it covers Gaborone and its edges.</p>}</>;
}

const STEPS = ['Where you live', 'Your gate', 'About you', 'Medical', 'Your security'];
export function Setup({ g }) {
  const u = g.user, h = u?.home, job = useJob(), [step, setStep] = useState(() => !h?.spot ? 0 : !h.gate ? 1 : !h.details ? 2 : !h.firm ? 3 : 'done');
  const [ok, setOk] = useState(!!h), [d, setD] = useState(h?.details || { name: u?.name || '', phone: '', house: '', directions: '' }), [m, setM] = useState({ blood: '', allergies: '', notes: '' }), [mok, setMok] = useState(false), [firms, setFirms] = useState(null), [firm, setFirm] = useState(h?.firm?.id), [method, setMethod] = useState('orange'), [log, setLog] = useState(null), [sure, setSure] = useState(false);
  const want = store.get('want') || 'legae', save = b => api('POST', '/home', b).then(r => g.setUser(r.user));
  useEffect(() => { if (!u) return g.needSignIn('Sign in to set up your alarm.', 'setup'); api('GET', '/firms').then(r => { setFirms(r.firms); setFirm(f => f || (r.firms.length === 1 ? r.firms[0].id : null)); }, e => job.setErr(e.message)); if (h) api('GET', '/views').then(r => setLog(r.views), () => {}); if (h?.hasMedical) api('GET', '/home/medical').then(r => r.medical && setM(r.medical), () => {}); }, []);
  if (!u) return null;
  const F = (k, l, p = {}) => <label>{l}<input value={d[k]} onInput={e => setD({ ...d, [k]: e.target.value })} {...p} /></label>, M = (k, l, ph) => <label>{l}<textarea class="short" maxlength={k === 'notes' ? 300 : 200} placeholder={ph} value={m[k]} onInput={e => setM({ ...m, [k]: e.target.value })} /></label>;
  const next = () => setStep(ready(h) && step !== 4 ? 'done' : step + 1);
  if (step === 'done') { const act = u.plan !== 'motse';
    return <><div class={'state' + (act ? ' good' : '')}><Icon n={act ? 'shield' : 'clock'} /><p class="big">{act ? `${PLANS[u.plan].l} is on until ${new Date(u.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : u.order ? `${PLANS[u.order.plan].l} requested` : 'Your details are saved'}</p></div>
      {!act && u.order && <p>Payment is not automatic yet. GeoBots will contact you on {h.details?.phone} to arrange {METHODS[u.order.method]}. Reference {u.order.ref}. The alarm does not work until then.</p>}
      {!act && !u.order && <>{!ready(h) && <Btn cls="main" onClick={() => setStep(!h.details ? 2 : 4)}>Finish set up</Btn>}{ready(h) && <><label>How would you like to pay?<select value={method} onChange={e => setMethod(e.target.value)}>{Object.entries(METHODS).map(([k, l]) => <option value={k}>{l}</option>)}</select></label><Btn cls="main" busy={job.busy} onClick={() => job.run(async () => { const r = await api('POST', '/orders', { plan: want, method }); g.setUser({ ...u, order: r.order }); })}>Ask for {PLANS[want].l}, {PLANS[want].p}</Btn></>}</>}
      {act && <Btn cls="main" i="siren" onClick={() => g.go('thusa')}>Go to the alarm</Btn>}<Err>{job.err}</Err>
      <h3>What security sees</h3><p class="soft">Only while your alarm is on.</p>{(h.gate || h.face) && <div class="shots">{h.gate && <img src="/api/home/photo/gate" alt="Your gate" />}{h.face && <img class="sq" src="/api/home/photo/face" alt="You" />}</div>}
      <div class="rows"><Row i="home" title={h.details?.house || 'House number missing'} sub="Pin and address" onClick={() => setStep(0)} /><Row i="camera" title="Gate photo" sub={h.gate ? 'Added' : 'Not added yet'} onClick={() => setStep(1)} /><Row i="user" title={h.details?.name || 'Your details'} sub={h.details?.phone} onClick={() => setStep(2)} /><Row i="pulse" title="Medical details" sub={h.hasMedical ? 'Locked until an alarm is answered' : 'Not added'} onClick={() => setStep(3)} /><Row i="shield" title={h.firm?.name || 'Choose a security firm'} sub={h.firm ? h.firm.phone : ''} onClick={() => setStep(4)} /></div>
      {log && <><h3>Who opened your details</h3>{log.length ? <div class="rows">{log.map(v => <Row i={v.what === 'medical' ? 'pulse' : 'camera'} title={v.viewer} sub={v.what === 'medical' ? 'Medical details' : v.what === 'gate' ? 'Gate photo' : 'Your photo'} end={ago(v.at)} />)}</div> : <p class="soft">Nobody has.</p>}</>}
      {sure ? <><p>This removes your address, photos and medical details for good. Your alarm stops working.</p><div class="pair"><Btn cls="danger" busy={job.busy} onClick={() => job.run(async () => { const r = await api('DELETE', '/home'); g.setUser(r.user); g.go('you'); g.toast('Alarm details deleted'); })}>Delete alarm details</Btn><Btn onClick={() => setSure(false)}>Keep them</Btn></div></> : <Btn cls="danger" i="trash" onClick={() => setSure(true)}>Delete alarm details</Btn>}</>; }
  return <><div class="steps" role="progressbar" aria-valuemin="1" aria-valuemax="5" aria-valuenow={step + 1} aria-label={STEPS[step]}>{STEPS.map((_, i) => <i class={i <= step ? 'on' : ''} />)}</div><h3 class="step-t">{STEPS[step]}</h3>
    {step === 0 && <><p>Pin the one place your alarm protects. Choose where you are most of the time.</p>{h?.spot && <p class="tip"><b>Your home is pinned.</b></p>}
      {!h && <label class="tick"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /><span>I am 18 or older. GeoBots may keep my address, photos and phone number, and show them to my security firm while my alarm is on. <button type="button" class="link inline" onClick={() => g.go('privacy')}>Read the privacy notice</button></span></label>}<Err>{job.err}</Err>
      <Btn cls="main" i="logo" onClick={() => ok ? g.pinHome(async p => { await save({ consent: true, spot: p }); }) : job.setErr('Tick the box to continue.')}>{h?.spot ? 'Move the pin' : 'Pin my home on the map'}</Btn>{h?.spot && <Btn onClick={next}>Keep it and continue</Btn>}</>}
    {step === 1 && <><p>Stand in the street and take your front gate, so nobody drives past it at night.</p><Photo label="Front gate" hint="Take a photo" has={h.gate} src="/api/home/photo/gate" onPick={v => save({ gate: v })} /><Btn cls="main" disabled={!h.gate} onClick={next}>Continue</Btn></>}
    {step === 2 && <form class="body flat" onSubmit={e => { e.preventDefault(); job.run(async () => { await save({ details: d }); next(); }); }}><Photo face label="Your photo" hint="Helps them know they have the right person" has={h.face} src="/api/home/photo/face" onPick={v => save({ face: v })} />
      {F('name', 'Full name', { autocomplete: 'name', maxlength: 60 })}{F('phone', 'Phone', { type: 'tel', autocomplete: 'tel', maxlength: 20 })}{F('house', 'House or plot number', { maxlength: 60, placeholder: 'Plot 1234, Block 8' })}<label>Directions (optional)<textarea class="short" maxlength="300" placeholder="Second gate after the tuck shop" value={d.directions} onInput={e => setD({ ...d, directions: e.target.value })} /></label><Err>{job.err}</Err><Btn type="submit" cls="main" busy={job.busy}>Continue</Btn></form>}
    {step === 3 && <><p><b>You can skip this.</b> Add only what could save your life. It stays encrypted, opens only for the person who answers your alarm, and locks again after.</p>
      <label>Blood type<select value={m.blood} onChange={e => setM({ ...m, blood: e.target.value })}><option value="">I do not know</option>{['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(b => <option>{b}</option>)}</select></label>{M('allergies', 'Allergies', 'For example, penicillin')}{M('notes', 'Anything a medic must know', 'Conditions, medicine, or no blood transfusion')}
      <label class="tick"><input type="checkbox" checked={mok} onChange={e => setMok(e.target.checked)} /><span>I agree that these medical details may be shown to the security officer who answers my alarm.</span></label><Err>{job.err}</Err>
      <Btn cls="main" busy={job.busy} onClick={() => mok ? job.run(async () => { await save({ medical: m, medicalConsent: true }); next(); }) : job.setErr('Tick the box to save these, or skip.')}>Save and continue</Btn>{h.hasMedical ? <Btn cls="danger" onClick={() => job.run(async () => { await save({ medical: null }); setM({ blood: '', allergies: '', notes: '' }); next(); })}>Remove medical details</Btn> : <Btn onClick={next}>Skip</Btn>}</>}
    {step === 4 && (!firms ? <Skeleton /> : firms.length ? <><p>Who should come when you slide?</p><div class="rows">{firms.map(f => <button class={'row press pick' + (firm === f.id ? ' on' : '')} aria-pressed={firm === f.id} onClick={() => setFirm(f.id)}><span class="kind"><Icon n="shield" /></span><span><b>{f.name}</b></span>{firm === f.id && <em><Icon n="check" /></em>}</button>)}</div><Err>{job.err}</Err><Btn cls="main" busy={job.busy} disabled={!firm} onClick={() => job.run(async () => { await save({ firm }); setStep('done'); })}>Use this firm</Btn></>
      : <><p class="big">No security firm has joined yet.</p><p>Your details are saved. Come back here once a firm is listed. Until then, call 999.</p><Btn onClick={() => g.go('map')}>Back to the map</Btn></>)}</>;
}

export function Privacy() {
  const S = [['What anyone can see', 'Reports and unsafe spots: the type, the place, the time and the note. Never who sent them. Phone numbers, emails and number plates typed into a note are removed.'],
    ['If you use GeoBots as a guest', 'We keep a random code on your phone so you can take your own report down. It does not say who you are, and the link to your reports is dropped after 90 days.'],
    ['If you have an account', 'Your name, and your email only if you choose email codes. Trusted contacts are used only when you send your location.'],
    ['If you have an alarm', 'One home pin, your gate photo, your photo, name, phone and house number. They are encrypted. Your security firm can always see your name and plan, and the rest only while your alarm is on. The GeoBots team sees your phone number while arranging payment.'],
    ['Medical details', 'Optional, and you agree to them separately. Only the officer who answers your alarm can open them, only while it is live. You can see who opened them and when. They stay locked for tests and cancelled alarms.'],
    ['What we never collect', 'Your ID number, your movements when no alarm or share is on, or your GBV records. Those stay on your phone, locked with your PIN.'],
    ['How long we keep things', 'Alarm records: 90 days, with the location wiped when the alarm closes, or within a day. Shared locations: wiped when you tap safe, or within 7 days of expiring. Your details: until you delete them.'],
    ['Where it is kept', 'With Cloudflare, in Europe. The map comes from Google Maps, or OpenFreeMap as a backup, and place search from OpenStreetMap. They see your internet address, the part of the map you look at and what you search. They are never sent your reports, alarms or details.'],
    ['Your choices', 'Change or delete your alarm details or your whole account at any time, under You. To ask for a copy, correct something or complain, write to info@neoterra.co.bw. You can also complain to the Information and Data Protection Commission.']];
  return <><p class="big">We take what gets help to you, and nothing else.</p>{S.map(([h, t]) => <section><h3>{h}</h3><p>{t}</p></section>)}<p class="soft">GeoBots is run by Neoterra, Gaborone. December 2026.</p></>;
}
