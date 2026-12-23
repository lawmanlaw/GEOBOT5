/* Picks the map engine: Google Maps when a key is set, OpenStreetMap when there is none or Google refuses.
   It remembers everything drawn, so an engine can be swapped (or restarted for dark mode) without the app noticing. */
const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY || '';
const TRY = /[?&]map=google\b/.test(location.search) && /^localhost$|-git-/.test(location.hostname); // look at Google on a preview before there is a key
let google = !!KEY || TRY;
export const usesGoogle = () => google;

export function createMap(el, { dark, look = 'both', onPick = () => {}, onHold = () => {}, onStatus = () => {} }) {
  const s = { items: [], area: null, me: null, sos: false, marks: {}, cam: { lat: -24.651, lng: 25.912, zoom: 12.4 }, next: null }; let eng = null, run = 0;
  async function boot() {
    const id = ++run; if (eng) { s.cam = { ...eng.center(), zoom: eng.zoom() }; eng.remove(); eng = null; }
    const box = document.createElement('div'); box.className = 'engine'; el.replaceChildren(box); let e;
    try {
      if (google) { const m = await import('./map-google.js'); await m.load(KEY); if (id !== run) return; e = await m.create(box, { dark, look, cam: s.cam, onPick, onHold }); }
      else { if (!document.createElement('canvas').getContext('webgl2')) return onStatus('none'); const m = await import('./map-osm.js'); if (id !== run) return; e = m.create(box, { dark, look, cam: s.cam, onPick, onHold }); }
    } catch (x) { console.warn('map', x?.message); if (id !== run) return; if (google) { google = false; return boot(); } return onStatus('none'); }
    if (id !== run) return e.remove();
    eng = e; onStatus(google ? 'google' : 'osm'); e.setItems(s.items); e.setArea(s.area); if (s.me) e.setMe(s.me, s.sos); for (const k in s.marks) e.mark(k, ...s.marks[k]); e.setLook(look); const n = s.next; s.next = null; if (n) e[n[0]](...n[1]);
  }
  // Google calls this when a key is wrong, blocked for this site, or has no billing
  window.gm_authFailure = () => { if (google && !TRY) { google = false; boot(); } };
  const move = (n, a) => { if (eng) eng[n](...a); else s.next = [n, a]; };
  boot();
  return {
    zoom: () => eng ? eng.zoom() : s.cam.zoom, center: () => eng ? eng.center() : { lat: s.cam.lat, lng: s.cam.lng }, zoomBy: d => eng?.zoomBy(d), remove() { run++; eng?.remove(); eng = null; },
    fly: (...a) => move('fly', a), aimAt: (...a) => move('aimAt', a), aim: () => eng?.aim() || null,
    setItems(v) { s.items = v; eng?.setItems(v); }, setMe(v, sos) { s.me = v; s.sos = sos; eng?.setMe(v, sos); }, setArea(v, show) { s.area = v; if (eng) eng.setArea(v, show); },
    mark(k, at, cls, html = '<i></i><b></b>') { if (at) s.marks[k] = [at, cls, html]; else delete s.marks[k]; eng?.mark(k, at, cls, html); },
    setLook(v) { look = v; eng?.setLook(v); }, setDark(d) { if (d === dark) return; dark = d; eng?.setDark ? eng.setDark(d) : boot(); }
  };
}
