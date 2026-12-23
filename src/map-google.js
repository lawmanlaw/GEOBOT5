import { TYPES } from './data.js';
import { COLOR, HEAT, node, pad, calm, isNew } from './map-parts.js';

/* Google Maps, loaded only when it is used */
let loading;
export const load = key => loading ||= new Promise((ok, no) => {
  window.__geobotsMaps = ok; const s = document.createElement('script'), t = setTimeout(() => no(new Error('slow')), 12000);
  s.src = 'https://maps.googleapis.com/maps/api/js?v=weekly&loading=async&region=BW&callback=__geobotsMaps' + (key ? '&key=' + encodeURIComponent(key) : ''); s.async = true; s.onerror = no; s.onload = () => clearTimeout(t); document.head.append(s);
}).catch(e => { loading = null; throw e; });

const mix = (v, x0, y0, x1, y1) => y0 + (y1 - y0) * Math.min(1, Math.max(0, (v - x0) / (x1 - x0)));
const steps = (v, s) => { for (let i = 1; i < s.length; i++) if (v <= s[i][0]) return mix(v, ...s[i - 1], ...s[i]); return s.at(-1)[1]; };
// Web Mercator, 256 px at zoom 0, same as Google
const world = p => { const s = Math.sin(p.lat * Math.PI / 180); return { x: 256 * (p.lng / 360 + .5), y: 256 * (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) }; };
const geo = w => ({ lng: (w.x / 256 - .5) * 360, lat: Math.atan(Math.sinh(Math.PI * (1 - w.y / 128))) * 180 / Math.PI });
const ramp = (() => { const a = new Uint8ClampedArray(1024); for (let i = 0; i < 256; i++) { const v = i / 255; let k = 1; while (HEAT[k][0] < v) k++; const [p, q] = [HEAT[k - 1], HEAT[k]], t = (v - p[0]) / (q[0] - p[0]); for (let c = 0; c < 4; c++) a[i * 4 + c] = (p[c + 1] + (q[c + 1] - p[c + 1]) * t) * (c === 3 ? 255 : 1); } return a; })();
const blob = (r, c) => { const e = document.createElement('canvas'); e.width = e.height = r * 2; const x = e.getContext('2d'), g = x.createRadialGradient(r, r, 0, r, r, r); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, c((1 - i / 8) ** 2 * (1 + i / 4))); x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2); return e; };
const Q = 4; // heat is drawn at quarter size, it is all blur anyway

export async function create(el, { dark, look, cam, onPick, onHold }) {
  const G = google.maps; let items = [], marks = {}, pulses = [], me = null, area = null, anim = 0, box = null;
  const map = new G.Map(el, { center: { lat: cam.lat, lng: cam.lng }, zoom: cam.zoom, minZoom: 4, maxZoom: 20, colorScheme: dark ? 'DARK' : 'LIGHT', renderingType: 'VECTOR', isFractionalZoomEnabled: true, tiltInteractionEnabled: false, headingInteractionEnabled: false,
    disableDefaultUI: true, gestureHandling: 'greedy', clickableIcons: false, backgroundColor: dark ? '#0c1a2b' : '#dfe9f0' });
  const areaRing = new G.Circle({ map: null, fillColor: '#5fb4f0', fillOpacity: .13, strokeColor: '#3b9be0', strokeWeight: 2.5, clickable: false }), accRing = new G.Circle({ map: null, fillColor: '#2b8fe0', fillOpacity: .16, strokeWeight: 0, clickable: false });

  /* One canvas holds every point. It lives inside the map's own moving layer, so points stay glued to the streets while panning. */
  const canvas = node('gcanvas', '').appendChild(document.createElement('canvas')), ctx = canvas.getContext('2d'), heat = document.createElement('canvas'), hx = heat.getContext('2d', { willReadFrequently: true }), layer = node('glayer', '');
  canvas.style.position = 'absolute'; canvas.style.pointerEvents = 'none'; layer.style.cssText = 'position:absolute;pointer-events:none';
  const glows = Object.fromEntries(Object.entries(COLOR).map(([k, c]) => [k, blob(80, a => c + Math.round(a * 255).toString(16).padStart(2, '0'))])), puff = blob(64, a => `rgba(0,0,0,${a})`);
  const over = new G.OverlayView();
  over.onAdd = () => { const p = over.getPanes().overlayLayer; p.append(canvas, layer); };
  over.onRemove = () => { canvas.remove(); layer.remove(); };
  over.draw = () => {
    const pr = over.getProjection(); if (!pr) return; const W = el.clientWidth, H = el.clientHeight, z = map.getZoom(), dpr = Math.min(2, devicePixelRatio || 1), o = pr.fromContainerPixelToLatLng(new G.Point(0, 0)), tl = o && pr.fromLatLngToDivPixel(o); if (!tl) return;
    const x0 = tl.x - W / 2, y0 = tl.y - H / 2, w = W * 2, h = H * 2; box = { x: tl.x, y: tl.y };
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; heat.width = w / Q; heat.height = h / Q; }
    canvas.style.left = x0 + 'px'; canvas.style.top = y0 + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const pts = []; for (const i of items) { const p = pr.fromLatLngToDivPixel(new G.LatLng(i.lat, i.lng)), x = p.x - x0, y = p.y - y0; if (x > -200 && y > -200 && x < w + 200 && y < h + 200) pts.push([x, y, i]); }
    const ho = look === 'heat' ? .9 : look === 'pins' ? 0 : mix(z, 11.6, .9, 13.2, .18), po = look === 'heat' ? 0 : look === 'pins' ? 1 : mix(z, 11.6, 0, 13.2, 1);
    if (ho && pts.length) { // add up the puffs, then turn density into colour
      const r = steps(z, [[8, 16], [11, 38], [14, 80], [17, 180]]) / Q, force = mix(z, 9, .45, 14, .8); hx.clearRect(0, 0, heat.width, heat.height);
      for (const [x, y, i] of pts) { hx.globalAlpha = force * (i.type === 'robbery' || i.type === 'assault' ? 1 : .65); hx.drawImage(puff, x / Q - r, y / Q - r, r * 2, r * 2); }
      const im = hx.getImageData(0, 0, heat.width, heat.height), d = im.data; for (let k = 3; k < d.length; k += 4) if (d[k]) { const v = d[k] * 4; d[k - 3] = ramp[v]; d[k - 2] = ramp[v + 1]; d[k - 1] = ramp[v + 2]; d[k] = ramp[v + 3]; }
      hx.putImageData(im, 0, 0); ctx.globalAlpha = ho; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(heat, 0, 0, w, h);
    }
    if (po) { const g = steps(z, [[9, 18], [13, 44], [17, 80]]), r = steps(z, [[9, 4], [13, 7], [17, 10]]);
      ctx.globalAlpha = po * .6; for (const [x, y, i] of pts) ctx.drawImage(glows[TYPES[i.type].c], x - g, y - g, g * 2, g * 2);
      ctx.globalAlpha = po; ctx.lineWidth = 3; for (const [x, y, i] of pts) { const c = COLOR[TYPES[i.type].c]; ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, 7); ctx.fillStyle = i.example ? '#fff' : c; ctx.strokeStyle = i.example ? c : '#fff'; ctx.fill(); ctx.stroke(); } }
    ctx.globalAlpha = 1;
    for (const m of [...pulses, ...Object.values(marks)]) { const p = pr.fromLatLngToDivPixel(new G.LatLng(m.lat, m.lng)); m.e.style.transform = `translate(${p.x}px,${p.y}px)`; }
  };
  const ready = new Promise(ok => { const a = over.onAdd; over.onAdd = () => { a(); G.event.addListenerOnce(map, 'idle', ok); }; }); over.setMap(map);
  let queued = 0; const redraw = () => { queued ||= requestAnimationFrame(() => { queued = 0; if (over.getMap()) over.draw(); }); };
  map.addListener('bounds_changed', () => { const pr = over.getProjection(), o = pr?.fromContainerPixelToLatLng(new G.Point(0, 0)), p = o && pr.fromLatLngToDivPixel(o); if (p && box && (Math.abs(p.x - box.x) > el.clientWidth * .3 || Math.abs(p.y - box.y) > el.clientHeight * .3)) redraw(); });
  map.addListener('idle', redraw);
  const put = (m, cls, html, c) => { const e = node(cls, html, c); e.style.position = 'absolute'; layer.append(e); return { e, lat: m.lat, lng: m.lng }; };

  /* Smooth camera. A touch always wins over an animation. */
  const stop = () => { cancelAnimationFrame(anim); anim = 0; };
  function ease(to, zoom, ms) {
    stop(); const c = map.getCenter(), a = world({ lat: c.lat(), lng: c.lng() }), z0 = map.getZoom(), b = world(to), t0 = performance.now(); if (calm.matches) ms = 0;
    const step = now => { const t = ms ? Math.min(1, (now - t0) / ms) : 1, k = 1 - (1 - t) ** 4; map.moveCamera({ center: geo({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }), zoom: z0 + (zoom - z0) * k }); anim = t < 1 ? requestAnimationFrame(step) : 0; }; anim = requestAnimationFrame(step);
  }
  const shift = (p, zoom, dx, dy) => { const w = world(p), s = 2 ** zoom; return geo({ x: w.x - dx / s, y: w.y - dy / s }); }; // p ends up dx, dy pixels from the middle
  const fly = (p, zoom, padded = true) => { const q = padded ? pad() : { left: 0, right: 0, top: 0, bottom: 0 }; ease(shift(p, zoom, (q.left - q.right) / 2, (q.top - q.bottom) / 2), zoom, 900); };
  const under = (x, y) => { const p = over.getProjection()?.fromContainerPixelToLatLng(new G.Point(x, y)); return p ? { lat: p.lat(), lng: p.lng() } : null; };

  let held = false, hold; const drop = () => clearTimeout(hold), local = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  map.addListener('click', e => { if (held) { held = false; return; } const pr = over.getProjection(), c = pr.fromLatLngToContainerPixel(e.latLng); let best = null, d = 18;
    if (look !== 'heat' && (look === 'pins' || map.getZoom() > 12.2)) for (const i of items) { const p = pr.fromLatLngToContainerPixel(new G.LatLng(i.lat, i.lng)), k = Math.hypot(p.x - c.x, p.y - c.y); if (k < d) { d = k; best = i.id; } } onPick(best); });
  map.addListener('contextmenu', e => { if (e.domEvent?.pointerType !== 'touch' && !held) onHold({ lat: e.latLng.lat(), lng: e.latLng.lng() }); });
  let at0; el.addEventListener('pointerdown', stop, true); el.addEventListener('wheel', stop, { capture: true, passive: true });
  el.addEventListener('touchstart', e => { drop(); held = false; stop(); if (e.touches.length !== 1) return; at0 = local(e.touches[0]); hold = setTimeout(() => { const p = under(...at0); if (p) { held = true; navigator.vibrate?.(12); onHold(p); } }, 550); }, { capture: true, passive: true });
  el.addEventListener('touchmove', e => { const p = local(e.touches[0]); if (!at0 || Math.hypot(p[0] - at0[0], p[1] - at0[1]) > 8) drop(); }, { capture: true, passive: true });
  ['touchend', 'touchcancel'].forEach(n => el.addEventListener(n, drop, true));
  await Promise.race([ready, new Promise(r => setTimeout(r, 6000))]);

  return {
    fly, remove() { stop(); drop(); over.setMap(null); G.event.clearInstanceListeners(map); }, zoom: () => map.getZoom(), center: () => { const c = map.getCenter(); return { lat: c.lat(), lng: c.lng() }; },
    zoomBy: d => { const c = map.getCenter(); ease({ lat: c.lat(), lng: c.lng() }, Math.min(20, Math.max(4, map.getZoom() + d)), 300); },
    setItems(v) { items = v; pulses.forEach(p => p.e.remove()); pulses = v.filter(isNew).slice(0, 25).map(i => put(i, 'pulse', '<i></i>', COLOR[TYPES[i.type].c])); redraw(); },
    setLook(v) { look = v; el.classList.toggle('noheat', v === 'heat'); redraw(); },
    setArea(v, show) { area = v; areaRing.setMap(v ? map : null); if (!v) return; areaRing.setCenter({ lat: v.lat, lng: v.lng }); areaRing.setRadius(v.km * 1000);
      if (show) { const q = pad(), w = el.clientWidth - q.left - q.right - 40, h = el.clientHeight - q.top - q.bottom - 20, px = 2000 * v.km / (156543.034 * Math.cos(v.lat * Math.PI / 180)) / Math.max(80, Math.min(w, h)); fly(v, Math.min(18, -Math.log2(px))); } },
    setMe(v, sos) { me = v; accRing.setMap(v ? map : null); if (!v) { marks.me?.e.remove(); delete marks.me; return; } accRing.setCenter({ lat: v.lat, lng: v.lng }); accRing.setRadius(v.accuracy); if (marks.me) Object.assign(marks.me, { lat: v.lat, lng: v.lng }); else marks.me = put(v, 'me' + (sos ? ' sos' : ''), '<i></i><b></b>'); redraw(); },
    mark(k, p, cls, html) { marks[k]?.e.remove(); delete marks[k]; if (p) marks[k] = put(p, cls, html); redraw(); },
    aim() { const a = document.getElementById('aim').getBoundingClientRect(), b = el.getBoundingClientRect(); return under(a.left - b.left, a.top - b.top); },
    aimAt(p, zoom) { const a = document.getElementById('aim')?.getBoundingClientRect(); if (a) ease(shift(p, zoom, a.left - innerWidth / 2, a.top - innerHeight / 2), zoom, 800); }
  };
}
