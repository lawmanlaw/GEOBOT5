// Shared by both map engines, so Google Maps and the OpenStreetMap backup look and behave the same
import { HOUR } from './data.js';
export const COLOR = { red: '#ff4a3d', amber: '#ffa31f', violet: '#a282ff' };
export const HEAT = [[0, 60, 120, 220, 0], [.12, 72, 150, 235, .45], [.35, 142, 108, 240, .65], [.6, 255, 88, 96, .8], [.85, 255, 160, 64, .9], [1, 255, 226, 140, .95]];
export const wide = () => innerWidth >= 900;
export const calm = matchMedia('(prefers-reduced-motion:reduce)');
export const node = (cls, html, c) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; if (c) e.style.setProperty('--c', c); return e; };
export const circle = (a, m) => { const c = [], dy = m / 111195, dx = dy / Math.cos(a.lat * Math.PI / 180); for (let i = 0; i <= 96; i++) { const t = i / 48 * Math.PI; c.push([a.lng + dx * Math.cos(t), a.lat + dy * Math.sin(t)]); } return c; };
export const pad = () => wide() ? { left: 416, right: 0, top: 0, bottom: 0 } : { left: 0, right: 0, top: 120, bottom: innerHeight * .6 };
export const isNew = i => !calm.matches && Date.now() - i.time < 12 * HOUR;
