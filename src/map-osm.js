import { Map as GLMap, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { COLOR, node, circle, pad, isNew, HEAT } from './map-parts.js';
import { TYPES } from './data.js';
setWorkerUrl(new URL(workerUrl, location.href).href);

const OFM = 'https://tiles.openfreemap.org/styles/';
const URLS = { dark: OFM + 'fiord', light: OFM + 'liberty' };
// The Night base is recoloured so streets sit back and incidents stand out.
const NIGHT = [
  ['background', { 'background-color': '#14273a' }], ['water', { 'fill-color': '#0b1926' }], ['waterway', { 'line-color': '#1d4260' }],
  ['landuse_residential', { 'fill-color': '#1b3247', 'fill-opacity': .75 }], ['landcover_wood', { 'fill-color': '#173a3c', 'fill-opacity': .5 }], ['park', { 'fill-color': '#1a4140', 'fill-opacity': .6 }],
  ['building', { 'fill-color': '#2b4a66', 'fill-opacity': .55 }], ['highway_path', { 'line-color': '#2f4d68' }], ['highway_minor', { 'line-color': '#34546f' }],
  ['highway_major_casing', { 'line-color': '#1b3247' }], ['highway_major_inner', { 'line-color': '#4d7596' }], ['highway_motorway_casing', { 'line-color': '#1b3247' }], ['highway_motorway_inner', { 'line-color': '#6391b5' }],
  ...['highway_name_other', 'place_other', 'place_suburb', 'place_village', 'place_town', 'place_city', 'place_city_large'].map(k => [k, { 'text-color': k === 'highway_name_other' ? '#a5bdd2' : '#d3e2ef', 'text-halo-color': '#14273a', 'text-halo-width': 1.4, 'text-opacity': 1 }, { 'text-transform': 'none', 'text-size': k === 'highway_name_other' ? 12 : k.startsWith('place_city') ? 17 : 13 }])
];
const colorOf = ['match', ['get', 'type'], ...Object.entries(TYPES).flatMap(([k, v]) => [k, COLOR[v.c]]), '#fff'];
// If the vector tiles cannot load, fall back to plain OpenStreetMap images so there is always a map.
const fallback = { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] };
const fc = features => ({ type: 'FeatureCollection', features });

export function create(el, { dark, look, cam, onPick, onHold }) {
  let items = [], area = null, me = null, pulses = [], ready = false, fell = false, isDark = dark;
  const map = new GLMap({ container: el, style: URLS[dark ? 'dark' : 'light'], center: [cam.lng, cam.lat], zoom: cam.zoom, minZoom: 4, maxZoom: 19, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true }, fadeDuration: 150, maxPitch: 0 });
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  const fly = (p, zoom, padded = true) => map.easeTo({ center: [p.lng, p.lat], zoom, padding: padded ? pad() : { left: 0, right: 0, top: 0, bottom: 0 }, duration: 900, easing: t => 1 - (1 - t) ** 4 });

  const data = {
    inc: () => fc(items.map(i => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.lng, i.lat] }, properties: { id: i.id, type: i.type, example: !!i.example } }))),
    area: () => fc(area ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circle(area, area.km * 1000)] }, properties: {} }] : []),
    acc: () => fc(me ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circle(me, me.accuracy)] }, properties: {} }] : [])
  };
  function layers() {
    if (map.getSource('inc')) return;
    if (isDark) for (const [id, paint, layout] of NIGHT) if (map.getLayer(id)) {
      for (const k in paint) map.setPaintProperty(id, k, paint[k]);
      for (const k in layout) map.setLayoutProperty(id, k, layout[k]);
    }
    for (const k in data) map.addSource(k, { type: 'geojson', data: data[k]() });
    map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#5fb4f0', 'fill-opacity': .13 } });
    map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#5fb4f0', 'line-width': 2.5 } });
    map.addLayer({ id: 'acc', type: 'fill', source: 'acc', paint: { 'fill-color': '#2b8fe0', 'fill-opacity': .16 } });
    // Before the pins are close enough to read, the city shows as heat
    map.addLayer({ id: 'heat', type: 'heatmap', source: 'inc', paint: {
      'heatmap-weight': ['match', ['get', 'type'], ['robbery', 'assault'], 1, 'unsafe', .7, .6], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, .8, 14, 1.6],
      'heatmap-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 16, 11, 38, 14, 80, 17, 180],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(60,120,220,0)', .12, 'rgba(72,150,235,.45)', .35, 'rgba(142,108,240,.65)', .6, 'rgba(255,88,96,.8)', .85, 'rgba(255,160,64,.9)', 1, 'rgba(255,226,140,.95)'] } });
    map.addLayer({ id: 'glow', type: 'circle', source: 'inc', paint: { 'circle-color': colorOf, 'circle-blur': 1, 'circle-opacity': .62, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 18, 13, 44, 17, 80] } });
    map.addLayer({ id: 'dot', type: 'circle', source: 'inc', paint: { 'circle-color': ['case', ['get', 'example'], '#fff', colorOf], 'circle-stroke-color': ['case', ['get', 'example'], colorOf, '#fff'], 'circle-stroke-width': 3, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 13, 7, 17, 10] } });
    ready = true; setLook(look);
  }
  const zoomed = (a, b) => ['interpolate', ['linear'], ['zoom'], 11.6, a, 13.2, b];
  function setLook(v) {
    look = v; if (!ready) return; const P = (l, k, x) => map.setPaintProperty(l, k, x), pins = v === 'pins' ? 1 : v === 'heat' ? 0 : zoomed(.0, 1);
    P('heat', 'heatmap-opacity', v === 'heat' ? .9 : v === 'pins' ? 0 : zoomed(.9, .18)); P('glow', 'circle-opacity', v === 'both' ? zoomed(0, .5) : pins * .62);
    P('dot', 'circle-opacity', pins); P('dot', 'circle-stroke-opacity', pins); el.classList.toggle('noheat', v === 'heat');
  }
  const put = k => ready && map.getSource(k)?.setData(data[k]());
  map.on('style.load', layers);
  map.on('error', e => { if (!map.isStyleLoaded() && !ready && !fell) { fell = true; map.setStyle(fallback); } });

  const at = p => map.queryRenderedFeatures([[p.x - 16, p.y - 16], [p.x + 16, p.y + 16]], { layers: ['dot'] })
    .map(f => ({ f, d: map.project(f.geometry.coordinates).dist(p) })).sort((a, b) => a.d - b.d)[0]?.f;
  map.on('click', e => { if (!ready) return; const f = look !== 'heat' && (look === 'pins' || map.getZoom() > 12.2) && at(e.point); onPick(f ? f.properties.id : null); });
  map.on('mousemove', e => { if (ready) map.getCanvas().style.cursor = at(e.point) ? 'pointer' : ''; });
  // Press and hold to report on that exact spot
  let t; const drop = () => clearTimeout(t);
  map.on('touchstart', e => { drop(); if (e.originalEvent.touches.length === 1) t = setTimeout(() => { navigator.vibrate?.(12); onHold(e.lngLat); }, 550); });
  ['touchend', 'touchmove', 'touchcancel', 'movestart'].forEach(n => map.on(n, drop));
  map.on('contextmenu', e => { e.preventDefault(); if (e.originalEvent.pointerType !== 'touch') onHold(e.lngLat); });

  let meMark; const marks = {};
  return {
    fly, zoom: () => map.getZoom(), center: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; }, zoomBy: d => map.easeTo({ zoom: map.getZoom() + d, duration: 300 }), remove: () => map.remove(),
    setItems(v) {
      items = v; put('inc'); pulses.forEach(p => p.remove()); pulses = [];
      pulses = v.filter(isNew).slice(0, 25)
        .map(i => new Marker({ element: node('pulse', '<i></i>', COLOR[TYPES[i.type].c]), anchor: 'center' }).setLngLat([i.lng, i.lat]).addTo(map));
    },
    setArea(v, show) { area = v; put('area'); if (v && show) { const c = circle(v, v.km * 1000); map.fitBounds([[Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1]))], [Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))]], { padding: { ...pad(), right: 20 }, duration: 900 }); } },
    setMe(v, sos) {
      me = v; put('acc');
      if (!v) { meMark?.remove(); meMark = null; return; }
      if (!meMark) meMark = new Marker({ element: node('me' + (sos ? ' sos' : ''), '<i></i><b></b>'), anchor: 'center' }).setLngLat([v.lng, v.lat]).addTo(map); else meMark.setLngLat([v.lng, v.lat]);
    },
    setDark(d) { isDark = d; ready = false; fell = false; map.setStyle(URLS[d ? 'dark' : 'light'], { diff: false }); },
    setLook,
    mark(k, at, cls, html) { marks[k]?.remove(); delete marks[k]; if (at) marks[k] = new Marker({ element: node(cls, html), anchor: 'center' }).setLngLat([at.lng, at.lat]).addTo(map); },
    // Reads the coordinate under the aim marker itself, so the pin cannot land beside it.
    aim() { const a = document.getElementById('aim').getBoundingClientRect(), b = map.getContainer().getBoundingClientRect(); const p = map.unproject([a.left - b.left, a.top - b.top]); return { lat: p.lat, lng: p.lng }; },
    aimAt(p, zoom) { const a = document.getElementById('aim')?.getBoundingClientRect(); if (!a) return; map.easeTo({ center: [p.lng, p.lat], zoom, padding: { left: 0, right: 0, top: 0, bottom: 0 }, offset: [a.left - innerWidth / 2, a.top - innerHeight / 2], duration: 800 }); }
  };
}
