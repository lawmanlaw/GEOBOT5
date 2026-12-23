import { Map as GLMap, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { TYPES, HOUR } from './data.js';
setWorkerUrl(new URL(workerUrl, location.href).href);

const OFM = 'https://tiles.openfreemap.org/styles/';
export const STYLES = { night: { l: 'Night', u: OFM + 'fiord', t: 'night' }, day: { l: 'Day', u: OFM + 'liberty', t: 'day' }, plain: { l: 'Plain', u: OFM + 'positron', t: 'day' } };
const COLOR = { red: '#ff4a3d', amber: '#ffa31f', violet: '#a282ff' };
const colorOf = ['match', ['get', 'type'], ...Object.entries(TYPES).flatMap(([k, v]) => [k, COLOR[v.c]]), '#fff'];
const wide = () => innerWidth >= 900;
const calm = matchMedia('(prefers-reduced-motion:reduce)');
// If the vector tiles cannot load, fall back to plain OpenStreetMap images so there is always a map.
const fallback = { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] };
const node = (cls, html, c) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; if (c) e.style.setProperty('--c', c); return e; };
const circle = (a, m) => { const c = [], dy = m / 111195, dx = dy / Math.cos(a.lat * Math.PI / 180); for (let i = 0; i <= 96; i++) { const t = i / 48 * Math.PI; c.push([a.lng + dx * Math.cos(t), a.lat + dy * Math.sin(t)]); } return c; };
const fc = features => ({ type: 'FeatureCollection', features });

export function createMap(el, { style, onPick, onHold }) {
  let items = [], area = null, me = null, pulses = [], ready = false, fell = false;
  const map = new GLMap({ container: el, style: STYLES[style].u, center: [25.912, -24.651], zoom: 12.4, minZoom: 4, maxZoom: 19, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true }, fadeDuration: 150, maxPitch: 0 });
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  const pad = () => wide() ? { left: 416, right: 0, top: 0, bottom: 0 } : { left: 0, right: 0, top: 120, bottom: innerHeight * .6 };
  const fly = (p, zoom, padded = true) => map.easeTo({ center: [p.lng, p.lat], zoom, padding: padded ? pad() : { left: 0, right: 0, top: 0, bottom: 0 }, duration: 900, easing: t => 1 - (1 - t) ** 4 });

  const data = {
    inc: () => fc(items.map(i => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.lng, i.lat] }, properties: { id: i.id, type: i.type, example: !!i.example } }))),
    area: () => fc(area ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circle(area, area.km * 1000)] }, properties: {} }] : []),
    acc: () => fc(me ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circle(me, me.accuracy)] }, properties: {} }] : [])
  };
  function layers() {
    if (map.getSource('inc')) return;
    for (const k in data) map.addSource(k, { type: 'geojson', data: data[k]() });
    map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#5fb4f0', 'fill-opacity': .13 } });
    map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#5fb4f0', 'line-width': 2.5 } });
    map.addLayer({ id: 'acc', type: 'fill', source: 'acc', paint: { 'fill-color': '#2b8fe0', 'fill-opacity': .16 } });
    map.addLayer({ id: 'glow', type: 'circle', source: 'inc', paint: { 'circle-color': colorOf, 'circle-blur': 1, 'circle-opacity': .62, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 18, 13, 44, 17, 80] } });
    map.addLayer({ id: 'dot', type: 'circle', source: 'inc', paint: { 'circle-color': ['case', ['get', 'example'], '#fff', colorOf], 'circle-stroke-color': ['case', ['get', 'example'], colorOf, '#fff'], 'circle-stroke-width': 3, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 13, 7, 17, 10] } });
    ready = true;
  }
  const put = k => ready && map.getSource(k)?.setData(data[k]());
  map.on('style.load', layers);
  map.on('error', e => { if (!map.isStyleLoaded() && !ready && !fell) { fell = true; map.setStyle(fallback); } });

  const at = p => map.queryRenderedFeatures([[p.x - 16, p.y - 16], [p.x + 16, p.y + 16]], { layers: ['dot'] })
    .map(f => ({ f, d: map.project(f.geometry.coordinates).dist(p) })).sort((a, b) => a.d - b.d)[0]?.f;
  map.on('click', e => { if (!ready) return; const f = at(e.point); onPick(f ? f.properties.id : null); });
  map.on('mousemove', e => { if (ready) map.getCanvas().style.cursor = at(e.point) ? 'pointer' : ''; });
  // Press and hold to report on that exact spot
  let t; const drop = () => clearTimeout(t);
  map.on('touchstart', e => { drop(); if (e.originalEvent.touches.length === 1) t = setTimeout(() => { navigator.vibrate?.(12); onHold(e.lngLat); }, 550); });
  ['touchend', 'touchmove', 'touchcancel', 'movestart'].forEach(n => map.on(n, drop));
  map.on('contextmenu', e => { e.preventDefault(); if (e.originalEvent.pointerType !== 'touch') onHold(e.lngLat); });

  let meMark;
  return {
    map, fly,
    setItems(v) {
      items = v; put('inc'); pulses.forEach(p => p.remove()); pulses = [];
      if (!calm.matches) pulses = v.filter(i => Date.now() - i.time < 12 * HOUR).slice(0, 25)
        .map(i => new Marker({ element: node('pulse', '<i></i>', COLOR[TYPES[i.type].c]), anchor: 'center' }).setLngLat([i.lng, i.lat]).addTo(map));
    },
    setArea(v, show) { area = v; put('area'); if (v && show) { const c = circle(v, v.km * 1000); map.fitBounds([[Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1]))], [Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))]], { padding: { ...pad(), right: 20 }, duration: 900 }); } },
    setMe(v, sos) {
      me = v; put('acc');
      if (!v) { meMark?.remove(); meMark = null; return; }
      if (!meMark) meMark = new Marker({ element: node('me' + (sos ? ' sos' : ''), '<i></i><b></b>'), anchor: 'center' }).setLngLat([v.lng, v.lat]).addTo(map); else meMark.setLngLat([v.lng, v.lat]);
    },
    setStyle(k) { ready = false; fell = false; map.setStyle(STYLES[k].u, { diff: false }); },
    // Reads the coordinate under the aim marker itself, so the pin cannot land beside it.
    aim() { const a = document.getElementById('aim').getBoundingClientRect(), b = map.getContainer().getBoundingClientRect(); const p = map.unproject([a.left - b.left, a.top - b.top]); return { lat: p.lat, lng: p.lng }; },
    aimAt(p, zoom) { const a = document.getElementById('aim')?.getBoundingClientRect(); if (!a) return; map.easeTo({ center: [p.lng, p.lat], zoom, padding: { left: 0, right: 0, top: 0, bottom: 0 }, offset: [a.left - innerWidth / 2, a.top - innerHeight / 2], duration: 800 }); }
  };
}
