export const TYPES = {
  robbery: { l: 'Robbery', c: 'red', i: 'mask' }, assault: { l: 'Assault', c: 'red', i: 'fist' },
  burglary: { l: 'Break-in', c: 'amber', i: 'door' }, vehicle: { l: 'Vehicle theft', c: 'amber', i: 'car' },
  theft: { l: 'Theft', c: 'amber', i: 'bag' }, suspicious: { l: 'Suspicious', c: 'violet', i: 'eye' }, unsafe: { l: 'Unsafe spot', c: 'violet', i: 'spot' }
};
export const REASONS = { dark: { l: 'Dark, no lights', i: 'dark' }, muggings: { l: 'Muggings', i: 'mask' }, empty: { l: 'Empty buildings', i: 'empty' }, drinking: { l: 'Drinking spot', i: 'drink' } };
export const nameOf = i => i.type === 'unsafe' && REASONS[i.reason] ? 'Unsafe: ' + REASONS[i.reason].l.toLowerCase() : TYPES[i.type].l;
export const SERVICES = {
  police: { l: 'Police', n: '999', i: 'siren' }, ambulance: { l: 'Ambulance', n: '997', i: 'ambulance' }, fire: { l: 'Fire', n: '998', i: 'flame' }
};
// Checked December 2026: bgbvc.org.bw for 14655 and 74 265 081, Botswana Police toll-free list for 0800 600 144.
export const HELP = [
  ['Police emergency', 'If you are in danger now', '999', '999'],
  ['BGBVC helpline', 'Toll free counselling and support', '14655', '14655'],
  ['BGBVC emergency cell', 'Gender Based Violence Support Centre', '+26774265081', '74 265 081'],
  ['Police, Gaborone', 'Toll free', '0800600144', '0800 600 144']
];
export const PLANS = {
  motse: { l: 'Motse', p: 'Free', i: 'map', f: 'The whole map, reports, trends and downloads', t: 'Free for everyone, no account needed.' },
  legae: { l: 'Legae', p: 'P25 a month', i: 'home', f: 'A panic alarm for your home, answered by private security', t: 'One home. Security gets your gate photo, house number and pin the moment you slide.' },
  tsela: { l: 'Tsela', p: 'P50 a month', i: 'route', f: 'The home alarm, plus help wherever you are in Gaborone', t: 'Everything in Legae, and security follows your live location when you are out.' }
};
export const COVER = { lat: -24.655, lng: 25.912, m: 20000 };
export const METHODS = { card: 'Visa or Mastercard', orange: 'Orange Money', myzaka: 'MyZaka', smega: 'Smega', bank: 'Bank transfer' };
export const PLACES = [['Main Mall', -24.6553, 25.9086], ['University of Botswana', -24.6610, 25.9340], ['Bus Rank', -24.6590, 25.9105], ['CBD', -24.6460, 25.9070],
  ['Game City', -24.6890, 25.8795], ['Riverwalk', -24.6740, 25.9440], ['Airport Junction', -24.6010, 25.9270], ['Princess Marina Hospital', -24.6570, 25.9230],
  ['Broadhurst', -24.6280, 25.9290], ['Block 8', -24.6050, 25.9450], ['Old Naledi', -24.6830, 25.9030], ['Tlokweng', -24.6680, 25.9750], ['Phakalane', -24.5680, 25.9670]];
export const HOUR = 3600e3, DAY = 86400e3;
// Shown only when someone asks to see examples. Never mixed with real reports.
export const examples = () => [
  ['robbery', -24.6553, 25.9086, 2, 'Phone snatched near the mall walkway'], ['unsafe', -24.6625, 25.9068, 200, 'No street lights along the footpath', 'dark'], ['unsafe', -24.6795, 25.9075, 260, '', 'muggings'], ['theft', -24.6570, 25.9110, 5, 'Bag taken at the bus rank'],
  ['burglary', -24.6280, 25.9290, 9, 'Break-in while the house was empty'], ['vehicle', -24.6895, 25.8830, 14, 'Car taken from the parking area'],
  ['suspicious', -24.6600, 25.9320, 20, 'Group checking car doors'], ['assault', -24.6830, 25.9030, 26, 'Fight outside a bar'],
  ['burglary', -24.6050, 25.9450, 40, 'Window forced at night'], ['theft', -24.6590, 25.8870, 52, 'Laptop taken from a car'],
  ['robbery', -24.6335, 25.9160, 70, 'Robbery at a tuck shop'], ['suspicious', -24.6480, 25.8990, 96, 'Car circling the street slowly']
].map((s, i) => ({ id: 'example-' + i, type: s[0], lat: s[1], lng: s[2], time: Date.now() - s[3] * HOUR, note: s[4], reason: s[5], confirms: 0, example: true }));

export const store = {
  get(k, d) { try { const v = localStorage.getItem('gb5_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem('gb5_' + k) : localStorage.setItem('gb5_' + k, JSON.stringify(v)); } catch { /* private mode */ } }
};
export const metres = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371008; };
export const far = m => m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
export function ago(t) { const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : m < 2880 ? 'yesterday' : Math.round(m / 1440) + ' days ago'; }

export const nearest = i => { let b = null, d = 3000; for (const p of PLACES) { const m = metres(i, { lat: p[1], lng: p[2] }); if (m < d) { d = m; b = p[0]; } } return b || 'Elsewhere'; };
/* This period against the one before it. Unsafe spots are standing warnings, so they do not count as incidents. */
export function trend(list, days) {
  const now = Date.now(), inc = list.filter(i => i.type !== 'unsafe'); if (!days) return { n: inc.length, d: null };
  const n = inc.filter(i => now - i.time < days * DAY).length, before = inc.filter(i => now - i.time >= days * DAY && now - i.time < 2 * days * DAY).length;
  // With no history before this period there is nothing honest to compare against
  return { n, d: inc.some(i => now - i.time >= days * DAY) ? n - before : null };
}
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export function download(list, kind) { // about 100 m precision, so nobody's front door ends up in a spreadsheet
  const r = v => Math.round(v * 1000) / 1000, rows = list.map(i => ({ type: TYPES[i.type].l, reason: REASONS[i.reason]?.l || '', date: new Date(i.time).toISOString().slice(0, 16), area: nearest(i), latitude: r(i.lat), longitude: r(i.lng), note: i.note, confirmed_by: i.confirms, example: i.example ? 'yes' : '' }));
  const out = kind === 'csv' ? '\ufeff' + [Object.keys(rows[0]).join(','), ...rows.map(o => Object.values(o).map(cell).join(','))].join('\r\n')
    : JSON.stringify({ type: 'FeatureCollection', features: rows.map(({ latitude, longitude, ...properties }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [longitude, latitude] }, properties })) });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: kind === 'csv' ? 'text/csv' : 'application/geo+json' })); a.download = `geobots-${new Date().toISOString().slice(0, 10)}.${kind === 'csv' ? 'csv' : 'geojson'}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
