import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from './api.js';
import { createMap, canDraw, STYLES } from './map.js';
import { PLACES, TYPES, SERVICES, DAY, store, metres, far, ago, examples } from './data.js';
import { Icon, Slider, Panel, Btn } from './ui.jsx';
import { Feed, Trends, Notices, Detail, ReportForm, Thusa, SignIn, You, MapStyle, Area, Support, Plans, Admin } from './panels.jsx';

const wide = () => innerWidth >= 900;
const VIEWS = {
  feed: ['Around you', Feed, 'feed'], trends: ['Around you', Trends, 'feed'], notices: ['Around you', Notices, 'feed'],
  form: ['What happened?', ReportForm, ''], thusa: ['Thusa!', Thusa, 'thusa'], you: ['You', You, 'you'], signin: ['Sign in', SignIn, 'you', 'you'],
  layers: ['Map', MapStyle, 'map'], area: ['My area', Area, 'map'], support: ['Support', Support, 'you', 'you'], plans: ['Plans', Plans, 'you', 'you'], admin: ['Review desk', Admin, 'you', 'you'], search: ['Search', null, 'map'], i: ['', Detail, 'feed', 'feed']
};
const readHash = () => { const [v, id] = location.hash.slice(1).split('/'); return v === 'report' || Object.hasOwn(VIEWS, v) ? { v, id } : { v: 'map' }; };
const WINDOWS = [{ k: 1, l: 'Today' }, { k: 7, l: '7 days' }, { k: 30, l: '30 days' }];
const theme = k => { document.documentElement.dataset.theme = STYLES[k].t; document.querySelector('meta[name=theme-color]').content = STYLES[k].t === 'night' ? '#0e1c2b' : '#dfe9f0'; };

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
  return [me, locate];
}

function App() {
  const [view, setView] = useState(readHash), [items, setItems] = useState(() => store.get('cache')), [offline, setOffline] = useState(''), [user, setUser] = useState(null), [emailReady, setEmailReady] = useState(false);
  const [style, setStyle0] = useState(() => STYLES[store.get('style')] ? store.get('style') : 'night'), [hidden, setHidden0] = useState(() => store.get('hidden', {})), [area, setArea0] = useState(() => store.get('area')), [days, setDays] = useState(7), [ex, setExamples] = useState(false);
  const [draft, setDraft] = useState(null), [reason, setReason] = useState(''), [alert, setAlert] = useState(() => store.get('alert')), [toast, say] = useToast(), [me, locate] = useLocation(), [locating, setLocating] = useState(false), [q, setQ] = useState(''), [found, setFound] = useState(null);
  const box = useRef(), m = useRef(), live = useRef({}), seen = useRef(null), qRef = useRef();
  const go = v => { if (v === 'map') history.pushState(null, '', location.pathname); else location.hash = v; setView(readHash()); };

  const reload = async () => { try { const r = await api('GET', '/incidents'); setItems(r.incidents); setOffline(''); store.set('cache', r.incidents);
    const a = live.current.area; if (seen.current && a) { const n = r.incidents.find(i => !seen.current.has(i.id) && !i.mine && metres(a, i) < a.km * 1000); if (n) say(TYPES[n.type].l + ' reported in your area, ' + ago(n.time)); }
    seen.current = new Set(r.incidents.map(i => i.id)); } catch (e) { setOffline(e.message); } };

  useEffect(() => {
    const h = () => setView(readHash()); addEventListener('hashchange', h); addEventListener('popstate', h);
    api('GET', '/me').then(r => { setUser(r.user); setEmailReady(r.emailReady); }, () => {});
    reload(); const t = setInterval(() => document.visibilityState === 'visible' && reload(), 60000), vis = () => document.visibilityState === 'visible' && reload(); document.addEventListener('visibilitychange', vis);
    if (wide() && !location.hash) history.replaceState(null, '', '#feed'), h();
    return () => { clearInterval(t); removeEventListener('hashchange', h); removeEventListener('popstate', h); document.removeEventListener('visibilitychange', vis); };
  }, []);
  useEffect(() => { theme(style); m.current = createMap(box.current, { style, onPick: id => live.current.pick(id), onHold: p => live.current.hold(p) }); return () => m.current.map.remove(); }, []);

  const all = useMemo(() => [...(items || []), ...(ex ? examples() : [])], [items, ex]);
  const from = me || area, dist = i => metres(from, i);
  const shown = useMemo(() => all.filter(i => !hidden[i.type] && Date.now() - i.time < days * DAY && (!area || metres(area, i) <= area.km * 1000)).sort((a, b) => b.time - a.time), [all, hidden, days, area]);
  useEffect(() => { m.current.setItems(shown); }, [shown]);
  useEffect(() => { m.current.setArea(area); }, [area]);
  useEffect(() => { m.current.setMe(me); }, [me]);

  const pickSpot = p => { setDraft(d => ({ ...d, lat: p.lat, lng: p.lng })); go('form'); m.current.fly(p, Math.max(m.current.map.getZoom(), 16)); };
  const show = i => { go('i/' + i.id); m.current.fly(i, Math.max(m.current.map.getZoom(), 15.5)); };
  live.current = { area, hold: pickSpot, pick: id => { const i = id && all.find(x => x.id === id); if (i) { if (view.v !== 'report') show(i); } else if (!wide() && view.v !== 'map' && view.v !== 'report' && view.v !== 'form') go('map'); } };

  // While choosing a spot, drop a marker for the draft so the form shows where it will land
  const draftOn = view.v === 'form' && draft;
  useEffect(() => { if (draftOn) m.current.setItems([...shown, { id: 'draft', type: draft.type || 'robbery', lat: draft.lat, lng: draft.lng, time: Date.now() }]); else m.current.setItems(shown); }, [draftOn?.lat, draftOn?.lng, draftOn?.type, !!draftOn]);
  useEffect(() => { if (view.v === 'form' && !draft) go('report'); if (view.v === 'report') requestAnimationFrame(() => m.current.aimAt(draft?.lat ? draft : me || m.current.map.getCenter(), Math.max(m.current.map.getZoom(), 15.5))); }, [view.v]);

  /* Thusa! */
  useEffect(() => { store.set('alert', alert); }, [alert]);
  useEffect(() => { if (!alert) return; locate().catch(() => {}); let lock; const get = () => document.visibilityState === 'visible' && navigator.wakeLock?.request('screen').then(l => lock = l, () => {}); get(); document.addEventListener('visibilitychange', get); return () => { lock?.release(); document.removeEventListener('visibilitychange', get); }; }, [alert?.id]);
  const lastMove = useRef(0);
  useEffect(() => { if (!alert?.id || !me || Date.now() - lastMove.current < 8000) return; lastMove.current = Date.now(); api('POST', `/alerts/${alert.id}/move`, { lat: me.lat, lng: me.lng, accuracy: me.accuracy }).catch(e => { if (e.status === 410 || e.status === 404) { setAlert(null); say('Your location share has ended'); } }); }, [me]);
  const startAlert = async service => { const p = await locate(); const spot = `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`; m.current.fly(p, 16);
    if (user) try { const r = await api('POST', '/alerts', { service, lat: p.lat, lng: p.lng, accuracy: p.accuracy }); return setAlert({ id: r.alert.id, service, spot, link: location.origin + '/t/' + r.token }); } catch { /* still share a fixed spot below */ }
    setAlert({ service, spot }); };
  const endAlert = async () => { if (alert.id) await api('POST', `/alerts/${alert.id}/end`, {}).catch(e => { if (e.status !== 404) throw e; }); setAlert(null); say('Marked safe. Your location is no longer shared'); };

  const g = { go, items, all, shown, offline, reload, user, setUser, emailReady, toast: say, show, dist, from, area, examples: ex, setExamples, draft, setDraft, reason, alert, startAlert, endAlert, locate, hidden, style,
    needSignIn: r => { setReason(r); go('signin'); }, signedIn: u => { setUser(u); reload(); say('Signed in as ' + u.name); go(draft ? 'form' : 'you'); },
    replace: () => go('report'), posted: i => { setItems(x => [i, ...(x || [])]); if (hidden[i.type]) g.setHidden({ ...hidden, [i.type]: false }); if (Date.now() - i.time > days * DAY) setDays(7); go('map'); m.current.fly(i, 16, wide()); say('Report posted'); },
    setHidden: v => { setHidden0(v); store.set('hidden', v); }, setStyle: k => { setStyle0(k); store.set('style', k); theme(k); m.current.setStyle(k); },
    setArea: (v, fit) => { setArea0(v); store.set('area', v); if (fit) m.current.setArea(v, true); }, centre: () => { const c = m.current.map.getCenter(); return { lat: c.lat, lng: c.lng }; } };

  const findMe = async () => { setLocating(true); try { const p = await locate(); m.current.fly(p, 16.5, view.v !== 'map'); say('You are here, within ' + far(p.accuracy)); } catch (e) { say(e.message); } setLocating(false); };
  const search = async e => { e.preventDefault(); if (!q.trim()) return; qRef.current.blur(); setFound('wait'); try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=bw&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(12000) }); setFound((await r.json()).map(x => [x.display_name.split(',').slice(0, 2).join(','), +x.lat, +x.lon])); } catch { setFound([]); say('Search is not responding. Try again in a minute'); } };
  const places = Array.isArray(found) ? found : PLACES.filter(p => p[0].toLowerCase().includes(q.trim().toLowerCase()));

  const placing = view.v === 'report', V = VIEWS[view.v], open = !!V, tab = V ? V[2] : placing ? '' : 'map', Body = V?.[1];
  const title = view.v === 'i' ? TYPES[all.find(x => x.id === view.id)?.type]?.l || 'Report' : view.v === 'support' && store.get('quiet') ? 'Notes' : V?.[0];
  return <>
    <div id="map" ref={box} role="application" aria-label="Map of reported incidents" />
    {!canDraw() && <p id="nomap">This browser cannot draw the map. Turn on hardware acceleration, or open GeoBots in an up to date Chrome or Safari. The feed and Thusa! still work.</p>}
    {placing && <div id="aim" />}
    <form id="search" class="glass" role="search" onSubmit={search}><Icon n="logo" cls="logo" /><input ref={qRef} type="search" enterkeyhint="search" aria-label="Search a place in Botswana" placeholder="Search a place" value={q} onFocus={() => view.v !== 'search' && go('search')} onInput={e => { setQ(e.target.value); setFound(null); if (view.v !== 'search') go('search'); }} />
      <button type="button" class="round avatar press" aria-label="Your account" onClick={() => go('you')}>{user ? user.name[0].toUpperCase() : <Icon n="user" />}</button></form>
    {!alert && <div id="window" class="glass"><Slider label="Time shown" options={WINDOWS} value={days} onChange={setDays} /></div>}
    {alert && <button id="live" class="press" onClick={() => go('thusa')}>{alert.id ? 'Sharing your live location' : 'Thusa! is open'}</button>}
    <div id="tools" class="glass"><button class={'round press' + (me ? ' on' : '') + (locating ? ' busy' : '')} aria-label="Show my location" onClick={findMe}><Icon n="locate" /></button><button class={'round press' + (area ? ' on' : '')} aria-label="My area" onClick={() => go('area')}><Icon n="shield" /></button><button class="round press" aria-label="Map style and filters" onClick={() => go('layers')}><Icon n="layers" /></button><button class="round press" aria-label="Zoom in" onClick={() => m.current.map.zoomIn()}><Icon n="plus" /></button><button class="round press" aria-label="Zoom out" onClick={() => m.current.map.zoomOut()}><Icon n="minus" /></button></div>
    {placing && <div id="place" class="glass"><p class="big">Move the map until the ring is on the spot.</p><div class="pair"><Btn i="locate" onClick={async () => { try { m.current.aimAt(await locate(), 17); } catch (e) { say(e.message); } }}>Where I am</Btn><Btn cls="main" onClick={() => pickSpot(m.current.aim())}>Pin it here</Btn></div></div>}
    <Panel title={title} open={open} tall={['form', 'thusa', 'support', 'signin', 'you', 'admin'].includes(view.v)} id={view.v + (view.id || '')} onBack={V?.[3] ? () => go(V[3]) : null} onClose={() => { if (view.v === 'form') setDraft(null); go('map'); }}>
      {Body && <Body g={g} id={view.id} />}
      {view.v === 'search' && (found === 'wait' ? <p class="soft" aria-busy="true">Searching Botswana</p> : <>{places.length ? <div class="rows">{places.map(p => <button class="row press" onClick={() => { go('map'); m.current.fly({ lat: p[1], lng: p[2] }, 16, wide()); }}><span class="kind"><Icon n="logo" /></span><span><b>{p[0]}</b></span>{from && <em>{far(metres(from, { lat: p[1], lng: p[2] }))}</em>}</button>)}</div> : <p class="big">{found ? 'No place matches that.' : 'Press search to look across Botswana.'}</p>}</>)}
    </Panel>
    <nav id="bar" aria-label="Main"><Slider label="Main" cls="glass" options={[{ k: 'map', l: 'Map', i: 'map' }, { k: 'feed', l: 'Feed', i: 'list' }, { k: 'thusa', l: 'Thusa!', i: 'siren', cls: 'sos' }, { k: 'you', l: 'You', i: 'user' }]} value={tab} onChange={go} />
      <button id="add" class="round press" aria-label="Report an incident" onClick={() => { setDraft(null); go('report'); }}><Icon n="plus" /></button></nav>
    <div id="toast" class={'glass' + (toast.on ? ' show' : '')} role="status">{toast.m}</div>
  </>;
}

/* The page a trusted contact opens */
function Track({ token }) {
  const box = useRef(), m = useRef(), first = useRef(true), [d, set] = useState(null), [err, setErr] = useState(''), [, tick] = useState(0);
  useEffect(() => { theme('day'); m.current = createMap(box.current, { style: 'day', onPick() {}, onHold() {} });
    let t; const load = async () => { let next = 8000; try { const r = await api('GET', '/track/' + token); set(r); setErr(''); if (r.state === 'live') { m.current.setMe({ lat: r.lat, lng: r.lng, accuracy: r.accuracy || 20 }, true); if (first.current) { first.current = false; m.current.fly(r, 16); } } else { m.current.setMe(null); next = 0; } } catch (e) { setErr(e.message); if (e.status === 404) next = 0; } tick(x => x + 1); if (next) t = setTimeout(load, next); }; load(); return () => { clearTimeout(t); m.current.map.remove(); }; }, []);
  const S = d?.service && SERVICES[d.service];
  return <><div id="map" ref={box} /><div id="place" class="glass" style={{ bottom: 'max(var(--edge),env(safe-area-inset-bottom))' }}>
    {!d ? <p class="big">{err || 'Finding them'}</p> : d.state === 'safe' ? <><p class="big">{d.name} is safe.</p><p class="soft">They stopped sharing {ago(d.at)}.</p></> : d.state === 'expired' ? <p class="big">This link has expired. Call {d.name} to check on them.</p>
      : <><p class="big">{d.name} needs help.</p><p>Location updated {ago(d.at)}{d.accuracy ? ', within ' + far(d.accuracy) : ''}. {err}</p><div class="pair"><a class="btn press" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}`}><Icon n="locate" />Get directions</a><a class="btn press main" href={'tel:' + S.n}><Icon n="phone" />Call {S.l.toLowerCase()} {S.n}</a></div></>}
  </div></>;
}
const token = location.pathname.match(/^\/t\/([\w-]{10,64})$/)?.[1];
render(token ? <Track token={token} /> : <App />, document.getElementById('app'));
const s = document.getElementById('splash'); setTimeout(() => { s.classList.add('done'); setTimeout(() => s.remove(), 600); }, token ? 200 : 1300);
