import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from './api.js';
import { createMap } from './map.js';
import { PLACES, SERVICES, DAY, store, metres, far, ago, examples, nameOf, trend } from './data.js';
import { Icon, Slider, Panel, Btn, Skeleton } from './ui.jsx';
import { Feed, Trends, Trend, span, Export, Detail, ReportForm, SignIn, You, MapStyle, Area, Support } from './panels.jsx';
import { Thusa, AlarmLive, Plans, Setup, Privacy } from './alarm.jsx';
import { Alarms, AlarmDetail, Clients, Join, Admin, siren, askPush, pushOn } from './firm.jsx';

const wide = () => innerWidth >= 900;
const VIEWS = {
  feed: ['Around you', Feed, 'feed'], trends: ['Around you', Trends, 'feed'], export: ['Around you', Export, 'feed'],
  form: ['What happened?', ReportForm, '', 'report'], thusa: ['Thusa!', Thusa, 'thusa'], you: ['You', You, 'you'], signin: ['Sign in', SignIn, 'you', 'you'],
  layers: ['Map', MapStyle, 'map'], area: ['My area', Area, 'map'], support: ['Support', Support, 'you', 'you'], plans: ['Home alarm', Plans, 'thusa', 'thusa'], setup: ['Alarm set up', Setup, 'thusa', 'thusa'], privacy: ['Privacy', Privacy, 'you', 'you'], admin: ['Review desk', Admin, 'you', 'you'],
  alarms: ['Alarms', Alarms, 'alarms'], alarm: ['Alarm', AlarmDetail, 'alarms', 'alarms'], clients: ['Members', Clients, 'clients'], join: ['Join the team', Join, 'you'], search: ['Search', null, 'map'], i: ['', Detail, 'feed', 'feed']
};
const readHash = () => { const [v, id] = location.hash.slice(1).split('/'); return v === 'report' || v === 'pin' || Object.hasOwn(VIEWS, v) ? { v, id } : { v: 'map' }; };
const WINDOWS = [{ k: 7, l: 'Week' }, { k: 30, l: 'Month' }, { k: 0, l: 'All time' }];
const system = matchMedia('(prefers-color-scheme:dark)'), isDark = m => m === 'dark' || (m !== 'light' && system.matches);
const paint = d => { document.documentElement.dataset.theme = d ? 'night' : 'day'; document.querySelector('meta[name=theme-color]').content = d ? '#0c1a2b' : '#dfe9f0'; };

let toastT; function useToast() { const [t, set] = useState({ m: '', on: false });
  return [t, m => { set({ m, on: true }); clearTimeout(toastT); toastT = setTimeout(() => set(x => ({ ...x, on: false })), 3600); }]; }

/* One GPS watch shared by the whole app */
function useLocation() {
  const [me, setMe] = useState(null), w = useRef(), last = useRef(), wait = useRef([]);
  const stop = () => { if (w.current != null) navigator.geolocation.clearWatch(w.current); w.current = null; };
  useEffect(() => stop, []);
  const locate = () => new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('This browser cannot share your location.'));
    if (last.current && Date.now() - last.current.at < 20000) return ok(last.current);
    wait.current.push([ok, no]); if (w.current != null) return;
    w.current = navigator.geolocation.watchPosition(p => { const v = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() }; last.current = v; setMe(v); wait.current.splice(0).forEach(x => x[0](v)); },
      e => { const q = wait.current.splice(0); if (e.code === 1) stop(); q.forEach(x => x[1](new Error(e.code === 1 ? 'Location is blocked. Allow it for GeoBots in your browser settings.' : 'Your location could not be found. Move near a window or outside, then try again.'))); if (e.code !== 1) stop(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  });
  return [me, locate, stop];
}

function Pulse({ g, hide, shut }) {
  const T = trend(g.scoped, g.days);
  return <div id="pulse" class={'glass' + (shut ? ' shut' : '') + (hide ? ' hide' : '')} inert={hide}><button class="top press" onClick={() => g.go('trends')} aria-label="See trends"><span>{g.items === null ? 'Loading reports' : <><b>{T.n}</b>{T.n === 1 ? 'incident' : 'incidents'} {span(g.days)}</>}</span><Trend d={T.d} /></button>
    <Slider label="Time shown" cls="tabs" options={WINDOWS} value={g.days} onChange={g.setDays} /></div>;
}

function App() {
  const [view, setView] = useState(readHash), [items, setItems] = useState(() => store.get('cache')), [offline, setOffline] = useState(''), [user, setUser] = useState(null), [known, setKnown] = useState(false), [emailReady, setEmailReady] = useState(false);
  const [mode0, setMode0] = useState(() => store.get('mode', 'auto')), [sys, setSys] = useState(system.matches), [mapIs, setMapIs] = useState(''), [look, setLook0] = useState(() => store.get('look', 'both')), [hidden, setHidden0] = useState(() => store.get('hidden', {})), [area, setArea0] = useState(() => store.get('area')), [days, setDays] = useState(7), [ex, setExamples] = useState(false);
  const [draft, setDraft] = useState(null), [mode, setMode] = useState('incident'), [reason, setReason] = useState(''), [after, setAfter] = useState(''), [alert, setAlert] = useState(() => store.get('alert')), [toast, say] = useToast(), [me, locate, gpsOff] = useLocation(), [locating, setLocating] = useState(false), [q, setQ] = useState(''), [found, setFound] = useState(null);
  const [firm, setFirm] = useState(null), [firmErr, setFirmErr] = useState(''), [canInstall, setCanInstall] = useState(null), pinCb = useRef(null), [pinBusy, setPinBusy] = useState(false);
  const box = useRef(), m = useRef(), live = useRef({}), since = useRef(0), qRef = useRef(), alarmsSeen = useRef(null);
  const go = v => { if (v === 'map') history.pushState(null, '', location.pathname); else location.hash = v; setView(readHash()); };
  const staff = !!user?.firm, alarm = user?.alarm;

  // First load takes everything, later polls only ask for what is new
  const reload = async () => { try { const r = await api('GET', '/incidents'); since.current = r.at; setItems(r.incidents); setOffline(''); store.set('cache', r.incidents.slice(0, 400)); } catch (e) { setOffline(e.message); } };
  const poll = async () => { if (!since.current) return reload(); try { const r = await api('GET', '/incidents?since=' + since.current); since.current = r.at; setOffline(''); if (!r.incidents.length) return;
    setItems(x => [...r.incidents, ...(x || []).filter(i => !r.incidents.some(n => n.id === i.id))]); const a = live.current.area, n = a && r.incidents.find(i => !i.mine && metres(a, i) < a.km * 1000); if (n) say(nameOf(n) + ' reported in your area, ' + ago(n.time)); } catch (e) { setOffline(e.message); } };
  const loadMe = () => api('GET', '/me').then(r => { setUser(r.user); setEmailReady(r.emailReady); setKnown(true); return r.user; }, () => setKnown(true));

  useEffect(() => {
    const h = () => setView(readHash()); addEventListener('hashchange', h); addEventListener('popstate', h);
    const join = location.pathname.match(/^\/join\/([\w-]{10,64})$/)?.[1]; if (join) { sessionStorage.setItem('gb_invite', join); history.replaceState(null, '', '/#join'); h(); }
    loadMe().then(u => { if (u?.firm && !location.hash) go('alarms'); });
    reload(); const vis = () => document.visibilityState === 'visible' && poll(), t = setInterval(vis, 60000); document.addEventListener('visibilitychange', vis);
    const inst = e => { e.preventDefault(); setCanInstall(e); }; addEventListener('beforeinstallprompt', inst); if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {});
    if (wide() && !location.hash) history.replaceState(null, '', '#feed'), h();
    return () => { clearInterval(t); removeEventListener('hashchange', h); removeEventListener('popstate', h); removeEventListener('beforeinstallprompt', inst); document.removeEventListener('visibilitychange', vis); };
  }, []);
  useEffect(() => { m.current = createMap(box.current, { dark: isDark(mode0), look, onStatus: setMapIs, onPick: id => live.current.pick(id), onHold: p => live.current.hold(p) }); const f = () => setSys(system.matches); system.addEventListener('change', f); return () => { system.removeEventListener('change', f); m.current.remove(); }; }, []);
  const dark = isDark(mode0); useEffect(() => { paint(dark); m.current.setDark(dark); }, [dark, sys]);

  const all = useMemo(() => [...(items || []), ...(ex ? examples() : [])], [items, ex]);
  const from = me || area, dist = i => metres(from, i);
  const scoped = useMemo(() => all.filter(i => !hidden[i.type] && (!area || metres(area, i) <= area.km * 1000)).sort((a, b) => b.time - a.time), [all, hidden, area]);
  const shown = useMemo(() => scoped.filter(i => !days || i.type === 'unsafe' || Date.now() - i.time < days * DAY), [scoped, days]);
  const placing = view.v === 'report' || view.v === 'pin', drafts = (view.v === 'form' || view.v === 'report') && draft ? draft.unsafe ? draft.points : draft.lat && view.v === 'form' ? [draft] : [] : [];
  const dk = JSON.stringify(drafts.map(d => [d.lat, d.lng])) + (draft?.type || '');
  useEffect(() => { m.current.setItems([...drafts.map((d, i) => ({ id: 'draft' + i, type: draft.unsafe ? 'unsafe' : draft.type || 'robbery', lat: d.lat, lng: d.lng, time: Date.now() })), ...(staff ? [] : shown)]); }, [shown, dk, staff]);
  useEffect(() => { m.current.setArea(area); }, [area]);
  useEffect(() => { m.current.setMe(me); }, [me]);
  const homeOn = ['setup', 'pin', 'thusa'].includes(view.v) && user?.home?.spot;
  useEffect(() => { m.current.mark('home', homeOn || null, 'homepin', '<b></b>'); }, [homeOn?.lat, homeOn?.lng]);

  const start = (p, unsafe) => { const pt = { lat: p.lat, lng: p.lng }; setDraft(unsafe ? { unsafe: true, points: [...(draft?.unsafe ? draft.points : []), pt].slice(0, 5) } : { ...(draft?.unsafe ? {} : draft), ...pt }); };
  const show = i => { go('i/' + i.id); m.current.fly(i, Math.max(m.current.zoom(), 15.5)); };
  live.current = { area, hold: p => { if (staff || view.v === 'pin') return; setMode('incident'); setDraft({ lat: p.lat, lng: p.lng }); go('form'); m.current.fly(p, Math.max(m.current.zoom(), 16)); },
    pick: id => { const i = id && all.find(x => x.id === id); if (i) { if (!placing) show(i); } else if (!wide() && !['map', 'report', 'form', 'pin', 'setup'].includes(view.v)) go('map'); } };
  useEffect(() => { if (view.v === 'form' && !draft) go('report'); if (view.v === 'pin' && !pinCb.current) go('setup');
    if (placing) requestAnimationFrame(() => m.current.aimAt((view.v === 'pin' && user?.home?.spot) || me || m.current.center(), Math.max(m.current.zoom(), view.v === 'pin' ? 16.5 : 15.5))); }, [view.v]);

  /* Free location share */
  useEffect(() => { store.set('alert', alert); }, [alert]);
  const watching = !!alert || (alarm?.kind === 'away');
  useEffect(() => { if (!watching) return; locate().catch(() => {}); let lock; const get = () => document.visibilityState === 'visible' && navigator.wakeLock?.request('screen').then(l => lock = l, () => {}); get(); document.addEventListener('visibilitychange', get); return () => { lock?.release(); document.removeEventListener('visibilitychange', get); }; }, [watching]);
  const lastMove = useRef(0);
  useEffect(() => { if (!me || Date.now() - lastMove.current < 8000) return; const b = { lat: me.lat, lng: me.lng, accuracy: me.accuracy }; if (alert?.id || alarm?.kind === 'away') lastMove.current = Date.now();
    if (alarm?.kind === 'away') api('POST', '/alarm/move', b).catch(() => {});
    if (alert?.id) api('POST', `/alerts/${alert.id}/move`, b).catch(e => { if (e.status === 410 || e.status === 404) { setAlert(null); say('Your location share has ended'); } }); }, [me]);
  const startAlert = async service => { const p = await locate(), spot = `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`; m.current.fly(p, 16);
    if (user) try { const r = await api('POST', '/alerts', { service, lat: p.lat, lng: p.lng, accuracy: p.accuracy }); return setAlert({ id: r.alert.id, service, spot, link: location.origin + '/t/' + r.token }); } catch { /* still share a fixed spot below */ }
    setAlert({ service, spot }); };
  const endAlert = async () => { if (alert.id) await api('POST', `/alerts/${alert.id}/end`, {}).catch(e => { if (e.status !== 404) throw e; }); setAlert(null); say('Your location is no longer shared'); };

  /* Paid alarm. The home alarm never waits for GPS. */
  const sendAlarm = async (away, test) => { const p = away ? await locate() : null; const r = await api('POST', '/alarm', { away, test, ...(p && { lat: p.lat, lng: p.lng, accuracy: p.accuracy }) }); setUser(u => ({ ...u, alarm: r.alarm })); if (pushOn()) askPush().catch(() => {}); };
  const cancelAlarm = async () => { await api('POST', '/alarm/cancel', {}); setUser(u => ({ ...u, alarm: null })); say('Alarm cancelled. Your firm may call to check'); };
  useEffect(() => { if (!alarm) return; const t = setInterval(() => api('GET', '/alarm').then(r => { setUser(u => u && ({ ...u, alarm: r.alarm })); if (!r.alarm) say('Your security firm closed the alarm'); }, () => {}), 4000); return () => clearInterval(t); }, [alarm?.id]);

  /* Security staff */
  const loadFirm = () => api('GET', '/firm').then(f => { setFirm(f); setFirmErr(''); const now = f.open.filter(a => a.status === 'sent' && !a.cancelled); if (now.some(a => !alarmsSeen.current?.has(a.id)) || now.length) siren(); if (now.some(a => !alarmsSeen.current?.has(a.id))) navigator.vibrate?.([400, 150, 400]); alarmsSeen.current = new Set(now.map(a => a.id)); }, e => setFirmErr(e.message));
  useEffect(() => { if (!staff) return; loadFirm(); const t = setInterval(loadFirm, 5000); return () => clearInterval(t); }, [staff]);
  useEffect(() => { if (known && !staff && ['alarms', 'alarm', 'clients'].includes(view.v)) go('map'); }, [known, staff, view.v]);
  const openA = view.v === 'alarm' && firm?.open.find(a => a.id === view.id);
  useEffect(() => { m.current.mark('sos', openA?.lat ? openA : null, 'sospin'); }, [openA?.lat, openA?.lng]);
  useEffect(() => { if (openA?.lat) m.current.fly(openA, 16.5); }, [openA?.id]);

  const g = { go, items, all, scoped, shown, days, setDays, offline, reload, user, setUser, emailReady, toast: say, show, dist, from, area, examples: ex, setExamples, draft, setDraft, reason, alert, startAlert, endAlert, alarm, sendAlarm, cancelAlarm, firm, firmErr, loadFirm, locate, hidden, mode: mode0, look, mapIs, canInstall,
    awayGuess: !!(me && user?.home?.spot && metres(me, user.home.spot) > 300), install: async () => { canInstall.prompt(); setCanInstall(null); }, fly: p => { if (!wide()) go('map'); m.current.fly(p, 15); }, openAlarm: a => go('alarm/' + a.id),
    pinHome: f => { pinCb.current = f; go('pin'); },
    needSignIn: (r, next = '') => { setReason(r); setAfter(next); go('signin'); }, signedIn: u => { setUser(u); reload(); say('Signed in as ' + u.name); go(after || (u.firm ? 'alarms' : draft ? 'form' : 'you')); setAfter(''); },
    posted: l => { setItems(x => [...l, ...(x || [])]); const i = l[0]; if (hidden[i.type]) g.setHidden({ ...hidden, [i.type]: false }); if (days && i.type !== 'unsafe' && Date.now() - i.time > days * DAY) setDays(0); setDraft(null); go('map'); m.current.fly(i, 15.5, wide()); say(l.length > 1 ? l.length + ' spots are on the map' : 'It is on the map. Thank you'); },
    setHidden: v => { setHidden0(v); store.set('hidden', v); }, setAppearance: k => { setMode0(k); store.set('mode', k); }, setLook: k => { setLook0(k); store.set('look', k); m.current.setLook(k); },
    setArea: (v, fit) => { setArea0(v); store.set('area', v); if (fit) m.current.setArea(v, true); }, centre: () => m.current.center() };

  const aimed = () => { const p = m.current.aim(); if (!p) say('The map is still loading. Try again in a moment'); return p; };
  const findMe = async () => { setLocating(true); try { const p = await locate(); placing ? m.current.aimAt(p, 17) : m.current.fly(p, 16.5, view.v !== 'map'); say('You are here, within ' + far(p.accuracy)); } catch (e) { say(e.message); } setLocating(false); };
  const search = async e => { e.preventDefault(); if (!q.trim()) return; qRef.current.blur(); setFound('wait'); try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=bw&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(12000) }); setFound((await r.json()).map(x => [x.display_name.split(',').slice(0, 2).join(','), +x.lat, +x.lon])); } catch { setFound([]); say('Search is not responding. Try again in a minute'); } };
  const places = Array.isArray(found) ? found : PLACES.filter(p => p[0].toLowerCase().includes(q.trim().toLowerCase()));
  const savePin = async () => { setPinBusy(true); try { const p = aimed(); if (p) { await pinCb.current(p); pinCb.current = null; go('setup'); say('Your home is pinned'); } } catch (e) { say(e.message); } setPinBusy(false); };
  const count = draft?.unsafe ? draft.points.length : 0;

  const V = VIEWS[view.v], open = !!V, tab = V ? V[2] : placing ? '' : 'map', Body = V?.[1], hit = view.v === 'i' && all.find(x => x.id === view.id);
  const title = view.v === 'i' ? hit ? nameOf(hit) : 'Report' : view.v === 'form' && draft?.unsafe ? 'Unsafe spot' : view.v === 'alarm' ? openA?.name || 'Alarm' : view.v === 'support' && store.get('quiet') ? 'Notes' : view.v === 'you' && user ? 'Your account' : V?.[0];
  const TABS = staff ? [{ k: 'map', l: 'Map', i: 'map' }, { k: 'alarms', l: 'Alarms', i: 'siren', cls: firm?.open.some(a => a.status === 'sent' && !a.cancelled) ? 'sos' : '' }, { k: 'clients', l: 'Members', i: 'users' }, { k: 'you', l: 'You', i: 'user' }]
    : [{ k: 'map', l: 'Map', i: 'map' }, { k: 'feed', l: 'Feed', i: 'list' }, { k: 'thusa', l: 'Thusa!', i: 'siren', cls: 'sos' }, { k: 'you', l: 'You', i: 'user' }];
  return <>
    <div id="map" ref={box} role="application" aria-label="Map of reported incidents" />
    {mapIs === 'none' && <p id="nomap">This browser cannot draw the map. Turn on hardware acceleration, or open GeoBots in an up to date Chrome or Safari. You can still read the feed and use Thusa!</p>}
    {placing && <div id="aim" class={view.v === 'pin' ? 'homeaim' : ''} />}
    <form id="search" class="glass" role="search" onSubmit={search}><Icon n="logo" cls="logo" /><input ref={qRef} type="search" enterkeyhint="search" aria-label="Search a place in Botswana" placeholder="Search a place" value={q} onFocus={() => !placing && view.v !== 'search' && go('search')} onInput={e => { setQ(e.target.value); setFound(null); if (view.v !== 'search') go('search'); }} />
      <button type="button" class="round avatar press" aria-label="Your account" onClick={() => go('you')}>{user ? user.name[0].toUpperCase() : <Icon n="user" />}</button></form>
    {alert && <button id="live" class="press" onClick={() => go('thusa')}>{alert.id ? 'Sharing your live location' : 'Your location is ready to send'}</button>}
    <div id="tools" class="glass"><button class={'round press' + (me ? ' on' : '') + (locating ? ' busy' : '')} aria-label="Show my location" onClick={findMe}><Icon n="locate" /></button><button class="round press" aria-label="Map style and filters" onClick={() => go('layers')}><Icon n="layers" /></button><button class="round press" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => g.setAppearance(dark ? 'light' : 'dark')}><Icon n={dark ? 'sun' : 'moon'} /></button><button class="round press" aria-label="Zoom in" onClick={() => m.current.zoomBy(1)}><Icon n="plus" /></button><button class="round press" aria-label="Zoom out" onClick={() => m.current.zoomBy(-1)}><Icon n="minus" /></button></div>
    {!staff && <Pulse g={g} hide={placing} shut={open || placing} />}
    {view.v === 'report' && <div id="place" class="glass"><Slider label="What are you adding" cls="tabs" options={[{ k: 'incident', l: 'Something happened' }, { k: 'unsafe', l: 'Unsafe spot' }]} value={mode} onChange={v => { setMode(v); setDraft(null); }} />
      <p>{mode === 'unsafe' ? 'Warn people about a place that feels dangerous. Mark up to five.' : 'Move the map until the ring is on the spot.'}</p>{mode === 'unsafe' && count > 0 && <div class="spots" aria-label={count + ' of 5 marked'}>{[0, 1, 2, 3, 4].map(i => <i class={i < count ? 'on' : ''} />)}</div>}
      <div class="pair">{mode === 'unsafe' ? <><Btn disabled={count >= 5} cls={count ? '' : 'main'} onClick={() => { const p = aimed(); if (p) start(p, true); }}>{count ? 'Mark another' : 'Mark this spot'}</Btn>{count > 0 && <Btn cls="main" onClick={() => go('form')}>Continue</Btn>}</> : <><Btn i="locate" onClick={findMe}>Where I am</Btn><Btn cls="main" onClick={() => { const p = aimed(); if (!p) return; start(p, false); go('form'); m.current.fly(p, Math.max(m.current.zoom(), 16)); }}>Pin it here</Btn></>}</div></div>}
    {view.v === 'pin' && <div id="place" class="glass"><p class="big">Put the ring on your front gate.</p><p class="soft">This is where security will drive to, so zoom right in.</p><div class="pair"><Btn i="locate" onClick={findMe}>Where I am</Btn><Btn cls="main" busy={pinBusy} onClick={savePin}>This is my gate</Btn></div></div>}
    <Panel title={title} open={open} tall={!['layers', 'area', 'search', 'i', 'export', 'join'].includes(view.v)} id={view.v + (view.id || '')} onBack={V?.[3] && !(view.v === 'signin' && after) ? () => go(V[3]) : null} onClose={() => { if (view.v === 'form') setDraft(null); go('map'); }}>
      {Body && (known || !['you', 'setup', 'thusa', 'plans', 'alarms', 'alarm', 'clients', 'admin', 'join'].includes(view.v) ? <Body g={g} id={view.id} key={view.v} /> : <Skeleton />)}
      {view.v === 'search' && (found === 'wait' ? <p class="soft" aria-busy="true">Searching Botswana</p> : <>{places.length ? <div class="rows">{places.map(p => <button class="row press" onClick={() => { go('map'); m.current.fly({ lat: p[1], lng: p[2] }, 16, wide()); }}><span class="kind"><Icon n="logo" /></span><span><b>{p[0]}</b></span>{from && <em>{far(metres(from, { lat: p[1], lng: p[2] }))}</em>}</button>)}</div> : <p class="big">{found ? 'No place matches that.' : 'Press search to look across Botswana.'}</p>}</>)}
    </Panel>
    <nav id="bar" aria-label="Main"><Slider label="Main" cls="glass" options={TABS} value={tab} onChange={go} />
      {!staff && <button id="add" class="round press" aria-label="Add to the map" onClick={() => { setDraft(null); setMode('incident'); go('report'); }}><Icon n="plus" /></button>}</nav>
    {alarm && <AlarmLive g={g} />}
    <div id="toast" class={'glass' + (toast.on ? ' show' : '')} role="status">{toast.m}</div>
  </>;
}

/* The page a trusted contact opens */
function Track({ token }) {
  const box = useRef(), m = useRef(), first = useRef(true), [d, set] = useState(null), [err, setErr] = useState(''), [, tick] = useState(0);
  useEffect(() => { m.current = createMap(box.current, { dark: isDark(store.get('mode', 'auto')) });
    let t; const load = async () => { let next = 8000; try { const r = await api('GET', '/track/' + token); set(r); setErr(''); if (r.state === 'live') { m.current.setMe({ lat: r.lat, lng: r.lng, accuracy: r.accuracy || 20 }, true); if (first.current) { first.current = false; m.current.fly(r, 16); } } else { m.current.setMe(null); next = 0; } } catch (e) { setErr(e.message); if (e.status === 404) next = 0; } tick(x => x + 1); if (next) t = setTimeout(load, next); }; load(); return () => { clearTimeout(t); m.current.remove(); }; }, []);
  const S = d?.service && SERVICES[d.service];
  return <><div id="map" ref={box} /><div id="place" class="glass" style={{ bottom: 'max(var(--edge),env(safe-area-inset-bottom))' }}>
    {!d ? <p class="big">{err || 'Finding them'}</p> : d.state === 'safe' ? <><p class="big">{d.name} is safe.</p><p class="soft">They stopped sharing {ago(d.at)}.</p></> : d.state === 'expired' ? <p class="big">This link has expired. Call {d.name} to check on them.</p>
      : <><p class="big">{d.name} needs help.</p><p>Location updated {ago(d.at)}{d.accuracy ? ', within ' + far(d.accuracy) : ''}. {err}</p><div class="pair"><a class="btn press" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}`}><Icon n="locate" />Get directions</a><a class="btn press main" href={'tel:' + S.n}><Icon n="phone" />Call {S.l.toLowerCase()} {S.n}</a></div></>}
  </div></>;
}
const token = location.pathname.match(/^\/t\/([\w-]{10,64})$/)?.[1];
render(token ? <Track token={token} /> : <App />, document.getElementById('app'));
const s = document.getElementById('splash'); setTimeout(() => { s.classList.add('done'); setTimeout(() => s.remove(), 600); }, token ? 200 : 1100);
