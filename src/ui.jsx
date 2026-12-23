import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import mask from 'lucide-static/icons/venetian-mask.svg?raw'; import fist from 'lucide-static/icons/hand-fist.svg?raw'; import door from 'lucide-static/icons/door-open.svg?raw';
import car from 'lucide-static/icons/car.svg?raw'; import bag from 'lucide-static/icons/shopping-bag.svg?raw'; import eye from 'lucide-static/icons/eye.svg?raw';
import map from 'lucide-static/icons/map.svg?raw'; import list from 'lucide-static/icons/newspaper.svg?raw'; import siren from 'lucide-static/icons/siren.svg?raw'; import user from 'lucide-static/icons/user.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw'; import minus from 'lucide-static/icons/minus.svg?raw'; import layers from 'lucide-static/icons/layers.svg?raw'; import locate from 'lucide-static/icons/locate-fixed.svg?raw'; import shield from 'lucide-static/icons/shield.svg?raw';
import x from 'lucide-static/icons/x.svg?raw'; import back from 'lucide-static/icons/arrow-left.svg?raw'; import phone from 'lucide-static/icons/phone.svg?raw'; import chat from 'lucide-static/icons/message-circle.svg?raw';
import ambulance from 'lucide-static/icons/ambulance.svg?raw'; import flame from 'lucide-static/icons/flame.svg?raw'; import finger from 'lucide-static/icons/fingerprint.svg?raw'; import heart from 'lucide-static/icons/heart-handshake.svg?raw';
import cardIcon from 'lucide-static/icons/credit-card.svg?raw'; import out from 'lucide-static/icons/log-out.svg?raw'; import trash from 'lucide-static/icons/trash-2.svg?raw'; import check from 'lucide-static/icons/check.svg?raw'; import flag from 'lucide-static/icons/flag.svg?raw'; import mail from 'lucide-static/icons/mail.svg?raw'; import send from 'lucide-static/icons/send.svg?raw'; import clock from 'lucide-static/icons/clock.svg?raw';
const logo = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3.1" fill="currentColor" stroke="none"/></svg>';
const I = { mask, fist, door, car, bag, eye, map, list, siren, user, plus, minus, layers, locate, shield, x, back, phone, chat, ambulance, flame, finger, heart, card: cardIcon, out, trash, check, flag, mail, send, clock, logo };
for (const k in I) I[k] = I[k].replace(/<!--.*?-->/s, '');
// The strings above are build-time files, never user input.
export const Icon = ({ n, cls = '' }) => <span class={'icon ' + cls} aria-hidden="true" dangerouslySetInnerHTML={{ __html: I[n] }} />;

/* A slider you can tap or drag. The lens follows the finger and springs to the nearest stop. */
export function Slider({ options, value, onChange, label, cls = '' }) {
  const box = useRef(), lens = useRef(), drag = useRef(null);
  const stops = () => [...box.current.querySelectorAll('.seg-i')];
  const rest = () => { if (!box.current) return; const b = stops()[options.findIndex(o => o.k === value)]; lens.current.style.opacity = b ? 1 : 0;
    if (b) { lens.current.style.width = b.offsetWidth + 'px'; lens.current.style.transform = `translateX(${b.offsetLeft}px)`; } };
  useLayoutEffect(rest);
  useEffect(() => { const r = new ResizeObserver(rest); r.observe(box.current); return () => r.disconnect(); }, [value]);
  const nearest = e => { const l = box.current.getBoundingClientRect().left; let best = 0, d = 1e9; stops().forEach((s, i) => { const v = Math.abs(l + s.offsetLeft + s.offsetWidth / 2 - e.clientX); if (v < d) { d = v; best = i; } }); return best; };
  const down = e => { if (e.button) return; drag.current = { x: e.clientX, on: false }; };
  const move = e => { const d = drag.current; if (!d) return;
    if (!d.on) { if (Math.abs(e.clientX - d.x) < 6) return; d.on = true; box.current.setPointerCapture(e.pointerId); box.current.classList.add('held'); }
    const r = box.current.getBoundingClientRect(), w = lens.current.offsetWidth; lens.current.style.opacity = 1;
    lens.current.style.transform = `translateX(${Math.min(r.width - w - 4, Math.max(4, e.clientX - r.left - w / 2))}px)`; };
  const up = e => { const d = drag.current; drag.current = null; box.current.classList.remove('held'); if (!d?.on) return; const o = options[nearest(e)]; d.done = true; box.current.dataset.skip = '1'; setTimeout(() => delete box.current?.dataset.skip, 50); o.k === value ? rest() : onChange(o.k); };
  return <div class={'seg ' + cls} ref={box} role="group" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; box.current.classList.remove('held'); rest(); }}>
    <i class="lens" ref={lens} />
    {options.map(o => <button key={o.k} class={'seg-i ' + (o.cls || '')} aria-current={o.k === value} onClick={() => !box.current.dataset.skip && onChange(o.k)}>{o.i && <Icon n={o.i} />}{o.l}</button>)}
  </div>;
}

export const Btn = ({ children, busy, cls = '', i, ...p }) => <button type="button" class={'btn press ' + cls} disabled={busy || p.disabled} aria-busy={busy} {...p}>{i && <Icon n={i} />}{children}</button>;
export const Row = ({ i, c = '', title, sub, end, strong, ...p }) => { const T = p.href ? 'a' : p.onClick ? 'button' : 'div';
  return <T class={'row ' + (T !== 'div' ? 'press ' : '') + c} {...(T === 'button' && { type: 'button' })} {...p}><span class="kind"><Icon n={i} /></span><span><b>{title}</b>{sub && <small>{sub}</small>}</span>{strong && <strong>{strong}</strong>}{end && <em>{end}</em>}</T>; };
export const Skeleton = () => <div class="rows" aria-busy="true" aria-label="Loading">{[62, 44, 56, 50].map(w => <div class="row sk"><span class="kind" /><span><i style={{ width: w + '%' }} /><i style={{ width: w / 2 + '%', marginTop: '8px' }} /></span></div>)}</div>;
/* Runs an async job once at a time, with its error kept beside the button that caused it */
export function useJob() { const [busy, set] = useState(false), [err, setErr] = useState('');
  return { busy, err, setErr, run: async f => { if (busy) return; set(true); setErr(''); try { return await f(); } catch (e) { setErr(e.message); } finally { set(false); } } }; }
export const Err = ({ children }) => <p class="err" role="alert" hidden={!children}>{children}</p>;

export function Panel({ title, open, tall, onBack, onClose, children, id }) {
  const el = useRef(), body = useRef(), s = useRef(null);
  useEffect(() => { body.current.scrollTop = 0; }, [id]);
  const phone = () => innerWidth < 900;
  return <section id="panel" ref={el} class={'glass' + (open ? '' : ' shut') + (tall ? ' tall' : '')} aria-label={title} inert={!open}>
    <header onPointerDown={e => { if (phone() && !e.target.closest('button')) { s.current = { y: e.clientY, t: e.timeStamp }; e.currentTarget.setPointerCapture(e.pointerId); el.current.classList.add('drag'); } }}
      onPointerMove={e => { if (s.current) el.current.style.transform = `translateY(${Math.max(-8, e.clientY - s.current.y)}px)`; }}
      onPointerUp={e => { if (!s.current) return; const d = e.clientY - s.current.y, v = d / Math.max(1, e.timeStamp - s.current.t); s.current = null; el.current.classList.remove('drag'); el.current.style.transform = ''; if (d > 110 || (v > .5 && d > 30)) onClose(); }}
      onPointerCancel={() => { s.current = null; el.current.classList.remove('drag'); el.current.style.transform = ''; }}>
      {onBack && <button class="round press back" onClick={onBack} aria-label="Back"><Icon n="back" /></button>}<h2>{title}</h2>
      <button class="round press" onClick={onClose} aria-label="Close"><Icon n="x" /></button></header>
    <div class="body" ref={body} key={id}>{children}</div>
  </section>;
}
