import './style.css';
import * as THREE from 'three';
import qrcode from 'qrcode-generator';
import { FILMS, TIMES } from './films.js';
import { HALLS, CLASSES, seats, takenSeats, bestSeats } from './layout.js';
import { Cinema } from './scene.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const [k, v] of Object.entries(props)) if (k.includes('-')) e.setAttribute(k, v); e.append(...kids); return e; };
const money = n => '₹' + n.toLocaleString('en-IN');
const MAX = 8, TAKEN = '#0d0c12', MINE = '#fff3d6';

const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; });
const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const store = { get: () => { try { return JSON.parse(localStorage.getItem('parda.tickets')) ?? []; } catch { return []; } }, add: t => { try { localStorage.setItem('parda.tickets', JSON.stringify([...store.get(), t])); } catch { /* private mode: ticket still shown */ } } };

const q = new URLSearchParams(location.search);
const S = { film: FILMS.find(f => f.id === q.get('film')) ?? FILMS[0], hall: HALLS[q.get('hall')] ? q.get('hall') : 'smg', day: days[0], time: null, cls: null, n: 2, mine: [], taken: new Set(), focus: null, hover: null, free: false, behind: false };
const phone = () => matchMedia('(max-width: 600px), (max-width: 900px) and (min-height: 501px)').matches; // same test as the stylesheet
const seated = () => cinema?.name?.startsWith('seat:') ? cinema.name.slice(5) : null;
const past = (d, t) => { const [h, m] = t.split(':'); const x = new Date(d); x.setHours(+h, +m); return x < new Date(); };
const showKey = () => [S.film.id, dayKey(S.day), S.time].join('|');
const by = Object.fromEntries(Object.keys(HALLS).map(h => [h, new Map(seats(h).map(s => [s.id, s]))]));
const priceOf = id => CLASSES[by[S.hall].get(id).cls].price;
const seatName = id => `Row ${by[S.hall].get(id).row}, seat ${by[S.hall].get(id).num}`;

let cinema = null;

// ---------- films on the screen ----------
const reel = new Map();
function media(f) {
  if (!reel.has(f.id)) {
    const video = el('video', { src: f.video, muted: true, loop: true, playsInline: true, preload: f === S.film || !phone() ? 'auto' : 'none', crossOrigin: 'anonymous' });
    const poster = new THREE.TextureLoader().loadAsync(f.poster).then(t => { t.colorSpace = THREE.SRGBColorSpace; return t; });
    reel.set(f.id, { video, poster });
  }
  return reel.get(f.id);
}
async function project(f) {
  const { video, poster } = media(f), tex = await poster; if (S.film !== f) return;
  for (const [id, m] of reel) if (id !== f.id) m.video.pause();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => addEventListener('pointerdown', () => video.play().catch(() => {}), { once: true }));
  cinema?.setFilm(f, video, tex);
}

// ---------- show, seats, prices ----------
function pickShow({ keep = false } = {}) {
  if (!S.time || !TIMES[S.hall].includes(S.time) || past(S.day, S.time)) {
    S.time = TIMES[S.hall].find(t => !past(S.day, t)) ?? null;
    if (!S.time) { S.day = days[1]; S.time = TIMES[S.hall][0]; }
  }
  S.taken = takenSeats(S.hall, showKey());
  for (const t of store.get()) if (t.hall === S.hall && t.show === showKey()) t.seats.forEach(id => S.taken.add(id));
  S.mine = keep ? S.mine.filter(id => by[S.hall].has(id) && !S.taken.has(id)) : [];
  render(); paint();
}
function look(id) {
  if (S.mine.includes(id)) return [MINE, 1]; if (S.taken.has(id)) return [TAKEN, 0];
  const c = by[S.hall].get(id).cls, hex = CLASSES[c].color;
  if (S.cls && S.cls !== c) return ['#' + new THREE.Color(hex).multiplyScalar(.22).getHexString(), 0];
  return [hex, id === cinema?.hoverId || id === S.focus ? .7 : S.free ? .42 : seated() ? .2 : S.cls ? .16 : .09]; // free seats glow, more so once you sit
}
function paint(ids, instant) { if (cinema?.hall?.id === S.hall) cinema.paint(new Map((ids ?? [...by[S.hall].keys()]).map(id => [id, look(id)])), instant); }
function toggle(id) {
  if (S.taken.has(id)) return;
  if (S.mine.includes(id)) S.mine = S.mine.filter(x => x !== id);
  else if (S.mine.length >= MAX) return say(`You can book up to ${MAX} seats at once. Remove one to add another.`);
  else S.mine = [...S.mine, id];
  render(); paint([id]);
}
function best() {
  const b = bestSeats(S.hall, S.taken, S.n, S.cls ?? undefined);
  if (!b) return say(`No ${S.n} free seats together ${S.cls ? 'in ' + CLASSES[S.cls].name : ''}. Try fewer seats or another time.`);
  const old = S.mine; S.mine = b; S.behind = false; render(); paint([...old, ...b]); cinema?.seatView(b[Math.floor((b.length - 1) / 2)]); $('ticket').classList.remove('up'); grip();
}
let sayT; function say(text) { const t = $('tip'); t.textContent = text; t.hidden = false; t.dataset.say = 1; const w = Math.min(innerWidth, 900); t.style.transform = `translate(${Math.max(12, (innerWidth > 900 ? innerWidth - 390 : w) / 2 - t.offsetWidth / 2)}px, ${innerHeight * .3}px)`; t.style.whiteSpace = innerWidth < 500 ? 'normal' : ''; clearTimeout(sayT); sayT = setTimeout(() => { t.hidden = true; delete t.dataset.say; }, 3200); }

// ---------- the seat you are pointing at or sitting in ----------
function card() {
  const sit = seated(), id = sit ?? S.hover ?? S.focus, s = id && by[S.hall].get(id), box = $('card'); if (!cinema) return;
  $('pad').setAttribute('aria-label', sit ? 'Move to the next free seat' : 'Walk'); $('padname').textContent = sit ? 'Next seat' : 'Walk';
  for (const b of $('pad').querySelectorAll('button')) b.setAttribute('aria-label', (sit ? { f: 'Free seat in front', b: 'Free seat behind', l: 'Free seat to the left', r: 'Free seat to the right' } : { f: 'Walk forward', b: 'Walk back', l: 'Step left', r: 'Step right' })[b.dataset.dir]);
  const was = box.hidden; box.hidden = !s; document.body.dataset.card = s ? (sit ? 'sit' : 'peek') : ''; cinema.setPeek(s && !sit ? id : null, $('peek')); if (was !== box.hidden) offset(); if (!s) return;
  const k = CLASSES[s.cls], taken = S.taken.has(id), mine = S.mine.includes(id), scr = HALLS[S.hall].screen, d = Math.hypot(s.x, s.z - scr.z);
  $('cseat').textContent = seatName(id); $('cstate').textContent = taken ? 'Taken' : mine ? 'Yours' : 'Free'; box.dataset.state = taken ? 'taken' : mine ? 'mine' : 'free'; box.style.setProperty('--c', k.color);
  $('cfacts').textContent = `${k.name}, ${money(k.price)}. ${Math.round(d)} m from the screen, which fills ${Math.round(2 * Math.atan(scr.w / 2 / d) * 180 / Math.PI)}° of your view.`;
  $('cpick').textContent = taken ? 'Already taken' : mine ? 'Remove' : 'Pick this seat'; $('cpick').disabled = taken; $('cpick').onclick = () => toggle(id);
  $('csit').textContent = !sit ? 'Sit here' : S.behind ? 'See the screen' : 'See the hall'; $('csit').onclick = () => { S.behind = sit ? !S.behind : false; cinema.seatView(id, S.behind); card(); };
  $('cup').hidden = !sit;
}
// from the seat you are in to the nearest free one in that direction
function step(dir) {
  const from = by[S.hall].get(seated()); if (!from) return; const flip = S.behind ? { f: 'b', b: 'f', l: 'r', r: 'l' }[dir] : dir;
  let to = null, score = Infinity;
  for (const s of by[S.hall].values()) {
    if (S.taken.has(s.id) || s.id === from.id) continue; let q;
    if (flip === 'l' || flip === 'r') { if (s.row !== from.row || (flip === 'l' ? s.num >= from.num : s.num <= from.num)) continue; q = Math.abs(s.num - from.num); }
    else { const rows = rowsOf[S.hall], gap = (rows.indexOf(s.row) - rows.indexOf(from.row)) * (flip === 'f' ? -1 : 1); if (gap <= 0) continue; q = gap * 3 + Math.abs(s.x - from.x); }
    if (q < score) { score = q; to = s; }
  }
  if (!to) return say(`No free seat further ${{ f: 'forward', b: 'back', l: 'left', r: 'right' }[dir]}.`);
  S.behind = false; cinema.seatView(to.id);
}
const rowsOf = Object.fromEntries(Object.keys(HALLS).map(h => [h, [...new Set(seats(h).map(s => s.row))]]));
for (const b of $('pad').querySelectorAll('button')) {
  const d = b.dataset.dir, off = () => cinema?.hold(d, false);
  b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); cinema?.hold(d, true); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = off; b.oncontextmenu = e => e.preventDefault();
  b.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); cinema?.hold(d, true); } }; b.onkeyup = b.onblur = off;
}
$('cup').onclick = () => { S.focus = null; cinema.stand(); };

// ---------- interface ----------
const press = (b, on) => (b.setAttribute('aria-pressed', on), b);
function render() {
  const f = S.film, H = HALLS[S.hall]; document.documentElement.style.setProperty('--paper', f.paper);
  $('title').textContent = f.title; $('line').textContent = f.line; $('facts').replaceChildren(...f.facts.map(x => el('li', { textContent: x })));
  for (const b of $('films').children) press(b, b.dataset.id === f.id);
  for (const b of $('halls').children) press(b, b.dataset.id === S.hall);
  for (const b of $('days').children) press(b, b.dataset.id === dayKey(S.day));
  $('times').replaceChildren(...TIMES[S.hall].map(t => press(el('button', { type: 'button', textContent: t, disabled: past(S.day, t), onclick: () => { S.time = t; pickShow(); } }), t === S.time)));
  const free = {}; for (const s of by[S.hall].values()) if (!S.taken.has(s.id)) free[s.cls] = (free[s.cls] ?? 0) + 1;
  $('classes').replaceChildren(...H.classes.map(c => { const k = CLASSES[c]; const b = press(el('button', { type: 'button', onclick: () => { S.cls = S.cls === c ? null : c; render(); paint(); [...$('classes').children][H.classes.indexOf(c)].focus(); } }, el('i'), el('b', { textContent: k.name }), el('em', { textContent: money(k.price) }), el('small', { textContent: k.note }), el('small', { textContent: `${free[c] ?? 0} free` })), S.cls === c); b.style.setProperty('--c', k.color); return b; }));
  $('n').textContent = S.n; $('less').disabled = S.n <= 1; $('more').disabled = S.n >= MAX;
  $('best').textContent = `Find best ${S.n === 1 ? 'seat' : S.n + ' seats'}${S.cls ? ' in ' + CLASSES[S.cls].name : ''}`;
  const mine = [...S.mine].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  $('chosen').replaceChildren(...(mine.length ? mine.map(id => el('span', {}, el('button', { textContent: id, title: 'See the screen from here', 'aria-label': `${seatName(id)}: see the screen from here`, onclick: () => { S.behind = false; cinema?.seatView(id); } }), el('button', { textContent: '×', 'aria-label': `Remove ${seatName(id)}`, onclick: () => { toggle(id); $('book').focus(); } }))) : [el('p', { textContent: 'Coloured seats are free. Tap one to pick it and see its view.' })]));
  const sum = mine.reduce((t, id) => t + priceOf(id), 0);
  $('total').textContent = mine.length ? money(sum) : ''; const quick = !mine.length && phone(); $('book').disabled = !mine.length && !quick; $('book').textContent = mine.length ? `Book ${mine.length} seat${mine.length > 1 ? 's' : ''}` : quick ? $('best').textContent : 'Choose seats';
  $('gripnow').textContent = `${H.name}, ${S.day === days[0] ? 'today' : S.day.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })} ${S.time}`;
  $('mine').hidden = !store.get().length; $('tags').replaceChildren(...mine.map(id => el('b', { textContent: id })));
  const labels = { overview: 'Overview', stage: 'From stage', back: S.hall === 'grand' ? 'Balcony' : 'Back row', top: 'From above', tour: 'Tour' };
  if ($('views').children.length !== 5) $('views').replaceChildren(...Object.keys(labels).map(k => el('button', { type: 'button', onclick: () => k === 'tour' ? cinema?.tour() : cinema?.view(k) })));
  Object.entries(labels).forEach(([k, v], i) => { $('views').children[i].textContent = v; press($('views').children[i], cinema?.name === k); });
  document.documentElement.style.setProperty('--stub', $('ticket').classList.contains('up') ? '150px' : $('ticket').offsetHeight + 'px');
  if ($('mapbox').open) drawMap(); card(); offset();
}
function offset() {
  if (!cinema) return; const p = phone(), wide = $('ticket').offsetWidth + 18;
  cinema.setOffset(p ? 0 : wide / 2, p ? Math.min($('ticket').classList.contains('up') ? 170 : $('ticket').offsetHeight + ($('card').hidden ? 0 : $('card').offsetHeight), innerHeight * .44) / 2 : 0);
}
function grip() { const up = $('ticket').classList.contains('up'); $('grip').setAttribute('aria-expanded', up); $('grip').lastElementChild.textContent = up ? 'Close' : 'Change'; document.documentElement.style.setProperty('--stub', up ? '0px' : $('ticket').offsetHeight + 'px'); }

function drawMap() {
  const focus = document.activeElement?.dataset?.seat, rowsMap = new Map(), kids = [el('p', { className: 'scr', textContent: 'Screen' })]; let first = true;
  $('maptitle').textContent = `${HALLS[S.hall].name} hall, ${S.time}`;
  for (const s of by[S.hall].values()) { if (!rowsMap.has(s.row)) rowsMap.set(s.row, []); rowsMap.get(s.row).push(s); }
  let last; for (const [row, list] of rowsMap) {
    const k = CLASSES[list[0].cls]; if (last !== k) kids.push(el('h3', { textContent: `${k.name}, ${money(k.price)}` })); last = k;
    const r = el('div', { className: 'mrow', role: 'group', 'aria-label': `Row ${row}` }, el('span', { textContent: row })); r.style.setProperty('--c', k.color);
    list.forEach((s, i) => { const t = S.taken.has(s.id), b = press(el('button', { type: 'button', textContent: s.num, className: i && list[i - 1].block !== s.block ? 'gap' : '', 'aria-label': `Row ${row}, seat ${s.num}, ${k.name}, ${t ? 'taken' : money(k.price)}` }), S.mine.includes(s.id)); if (t) b.setAttribute('aria-disabled', true); b.dataset.seat = s.id; b.tabIndex = (focus ? focus === s.id : first) ? 0 : -1; first = false; r.append(b); });
    r.append(el('span', { textContent: row, 'aria-hidden': 'true' })); kids.push(r);
  }
  $('mapgrid').replaceChildren(el('div', { className: 'plan' }, ...kids)); if (focus) $('mapgrid').querySelector(`[data-seat="${focus}"]`)?.focus();
}
$('mapgrid').onclick = e => { const id = e.target.dataset.seat; if (id && !S.taken.has(id)) { e.target.focus(); toggle(id); } };
$('mapgrid').onkeydown = e => {
  const id = e.target.dataset.seat, d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!id || !d) return; e.preventDefault();
  const rs = [...$('mapgrid').querySelectorAll('.mrow')], r = rs.indexOf(e.target.parentElement), bs = [...rs[r].querySelectorAll('button')], i = bs.indexOf(e.target);
  const to = d[0] ? (() => { const n = [...(rs[r + d[0]]?.querySelectorAll('button') ?? [])]; return n[Math.round(i / Math.max(1, bs.length - 1) * (n.length - 1))]; })() : bs[i + d[1]];
  if (to) { e.target.tabIndex = -1; to.tabIndex = 0; to.focus(); }
};

// ---------- ticket ----------
async function drawTicket(t) {
  await document.fonts.load('800 60px "Anek Latin Variable"'); const f = FILMS.find(x => x.id === t.film), W = 1360, H = 560, c = el('canvas', { width: W, height: H }), g = c.getContext('2d'), ink = '#241a4a';
  const face = (w, s, st = 'normal') => { g.font = `${w} ${s}px "Anek Latin Variable", sans-serif`; g.fontStretch = st; };
  const fit = (text, w, s, max, st) => { do face(w, s--, st); while (g.measureText(text).width > max && s > 14); };
  const im = new Image(); im.src = f.poster; await im.decode().catch(() => {});
  g.fillStyle = f.paper; g.beginPath(); g.roundRect(0, 0, W, H, 8); g.fill();
  if (im.naturalWidth) g.drawImage(im, 0, im.naturalHeight * .16, im.naturalWidth, im.naturalWidth * 250 / 980, 0, 0, 980, 250);
  g.fillStyle = ink; g.textBaseline = 'alphabetic'; fit(f.title, 800, 76, 900, 'expanded'); g.fillText(f.title, 40, 334);
  const cell = (label, value, x, max) => { face(500, 24); g.fillText(label, x, 396); fit(value, 700, 40, max); g.fillText(value, x, 438); };
  cell('Hall', HALLS[t.hall].name, 40, 130); cell('Day', new Date(t.day + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }), 190, 230); cell('Time', t.time, 440, 120); cell(t.seats.length > 1 ? 'Seats' : 'Seat', t.seats.join(', '), 580, 370);
  face(500, 24); g.fillText('Parda Cinema demo ticket, not valid for entry', 40, 514);
  g.setLineDash([2, 12]); g.lineCap = 'round'; g.lineWidth = 5; g.strokeStyle = ink; g.beginPath(); g.moveTo(980, 32); g.lineTo(980, H - 32); g.stroke();
  g.globalCompositeOperation = 'destination-out'; for (const y of [0, H]) { g.beginPath(); g.arc(980, y, 20, 0, 7); g.fill(); } g.globalCompositeOperation = 'source-over';
  const qr = qrcode(0, 'M'); qr.addData(`PARDA DEMO ${t.code} ${t.day} ${t.time} ${t.hall} ${t.seats.join(' ')}`); qr.make(); const n = qr.getModuleCount(), k = Math.floor(252 / n), o = 1170 - k * n / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect(o + x * k, 48 + y * k, k, k);
  g.textAlign = 'center'; fit(t.name, 700, 36, 320); g.fillText(t.name, 1170, 372); face(800, 46, 'expanded'); g.fillText(t.code, 1170, 432); face(500, 28); g.fillText(`${t.seats.length} seat${t.seats.length > 1 ? 's' : ''}, ${money(t.total)}`, 1170, 478);
  return c;
}
async function showTickets(list, fresh) {
  const cs = await Promise.all(list.map(drawTicket)); $('donetitle').textContent = fresh ? 'Seats booked. See you in the dark.' : 'My tickets';
  $('passes').className = 'passes' + (fresh ? ' fresh' : ''); $('passes').replaceChildren(...cs.map((c, i) => el('img', { src: c.toDataURL(), width: 1360, height: 560, alt: `Ticket ${list[i].code}: ${FILMS.find(f => f.id === list[i].film).title}, ${list[i].day} ${list[i].time}, ${HALLS[list[i].hall].name} hall, seats ${list[i].seats.join(', ')}` })));
  $('save').onclick = () => cs[0].toBlob(b => { const u = URL.createObjectURL(b); el('a', { href: u, download: `parda-${list[0].code}.png` }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); });
  $('done').showModal();
}
$('book').onclick = () => {
  if (!S.mine.length) return best();
  const rows = { Film: S.film.title, Hall: HALLS[S.hall].name, When: `${S.day.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${S.time}`, Seats: [...S.mine].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(', '), Total: money(S.mine.reduce((t, id) => t + priceOf(id), 0)) };
  $('cosum').replaceChildren(...Object.entries(rows).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])); $('confirm').textContent = $('book').textContent; $('whoerr').textContent = ''; $('checkout').showModal(); $('who').focus();
};
$('coform').onsubmit = e => {
  e.preventDefault(); const name = $('who').value.trim(); if (!name) { $('whoerr').textContent = 'Enter a name to print on the ticket.'; $('who').focus(); return; }
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), x => 'ACDEFHJKMNPRTUVWXY34679'[x % 23]).join('');
  const t = { code, name, film: S.film.id, hall: S.hall, day: dayKey(S.day), time: S.time, show: showKey(), seats: [...S.mine].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), total: S.mine.reduce((a, id) => a + priceOf(id), 0) };
  store.add(t); $('checkout').close(); S.mine = []; pickShow(); showTickets([t], true);
};
$('mine').onclick = () => showTickets(store.get().reverse());
document.addEventListener('click', e => { if (e.target.matches('[data-close]') || e.target.tagName === 'DIALOG') e.target.closest('dialog').close(); });

// ---------- controls ----------
$('films').append(...FILMS.map(f => { const b = el('button', { type: 'button', title: f.title, onclick: () => { if (S.film === f) return; S.film = f; pickShow(); project(f); } }, el('span', { textContent: f.title })); b.dataset.id = f.id; b.style.backgroundImage = `url(${f.poster})`; return b; }));
$('halls').append(...Object.values(HALLS).map(h => { const b = el('button', { type: 'button', onclick: () => enter(h.id) }, el('b', { textContent: h.name }), el('small', { textContent: h.blurb })); b.dataset.id = h.id; return b; }));
$('days').append(...days.map((d, i) => { const b = el('button', { type: 'button', onclick: () => { S.day = d; pickShow(); } }, el('b', { textContent: d.getDate() }), i ? d.toLocaleDateString('en-IN', { weekday: 'short' }) : 'Today'); b.dataset.id = dayKey(d); return b; }));
$('less').onclick = () => { S.n = Math.max(1, S.n - 1); render(); }; $('more').onclick = () => { S.n = Math.min(MAX, S.n + 1); render(); }; $('best').onclick = best;
$('map').onclick = () => { drawMap(); $('mapbox').showModal(); const g = $('mapgrid'); g.scrollLeft = (g.scrollWidth - g.clientWidth) / 2; };
$('lights').onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; press(e.currentTarget, on); cinema?.setHouse(on ? 1 : 0); };
$('free').onclick = e => { S.free = !S.free; press(e.currentTarget, S.free); paint(); };
$('grip').onclick = () => { $('ticket').classList.toggle('up'); grip(); };
addEventListener('resize', () => { render(); grip(); });

const curtain = $('curtain'); let entering = 0;
async function enter(hall) {
  if (hall === S.hall && cinema?.hall) return; const mine = ++entering; $('loading').textContent = 'Opening the hall'; S.hall = hall; S.cls = null; S.mine = []; S.focus = S.hover = null; S.behind = false; card();
  if (cinema) { curtain.classList.remove('open'); try { await Promise.all([cinema.load(hall, p => $('loading').textContent = `Opening the hall, ${Math.round(p * 100)}%`), new Promise(r => setTimeout(r, curtain.dataset.up ? 1100 : 0))]); }
    catch (err) { // keep the hall that already works
      console.error(err); if (mine !== entering) return; S.hall = cinema.hall?.id ?? hall; pickShow(); curtain.classList.add('open'); return say('That hall did not load. Check your connection and try again.');
    }
    if (mine !== entering) return; }
  curtain.dataset.up = 1; if (cinema) await cinema.show(hall, 'overview', true); pickShow(); paint(null, true);
  requestAnimationFrame(() => requestAnimationFrame(() => curtain.classList.add('open')));
}

async function start() {
  try {
    cinema = new Cinema($('view'), {
      onHover(id, at) {
        const t = $('tip'); if (id !== cinema.lastTip) { const old = cinema.lastTip; cinema.lastTip = id; paint([old, id].filter(x => x && by[S.hall].has(x))); S.hover = id; card(); }
        if (t.dataset.say) return; if (!id || !at) { t.hidden = true; return; }
        const s = by[S.hall].get(id), k = CLASSES[s.cls], taken = S.taken.has(id), mine = S.mine.includes(id);
        t.replaceChildren(el('b', { textContent: seatName(id) }), taken ? 'Taken' : `${money(k.price)}. ${mine ? 'Click to remove' : 'Click to pick'}`); t.hidden = false; t.style.whiteSpace = '';
        t.style.transform = `translate(${Math.min(at[0] + 16, innerWidth - t.offsetWidth - 12)}px, ${Math.max(8, at[1] - t.offsetHeight - 14)}px)`;
      },
      onPick(id, dbl) { const old = S.focus; S.focus = id; if (old && old !== id) paint([old]); if (!id) return card(); if (S.taken.has(id)) paint([id]); S.behind = false; if (dbl) { if (!S.taken.has(id) && !S.mine.includes(id) && S.mine.length < MAX) toggle(id); cinema.seatView(id); } else toggle(id); card(); },
      onStep: step,
      onView(name) { [...$('views').children].forEach((b, i) => press(b, ['overview', 'stage', 'back', 'top', 'tour'][i] === name)); document.body.dataset.view = name.split(':')[0]; const on = name.startsWith('seat:'), was = S.sat; S.sat = on; if (on) S.focus = name.slice(5); else if (was) S.focus = null; if (on || was) paint(); card(); offset(); },
    });
    cinema.onFrame = () => { const tags = $('tags').children, pic = $('card').hidden || seated() ? null : $('peek').getBoundingClientRect(); for (const b of tags) { let p = cinema.project(b.textContent); if (p && pic && p.x > pic.left - 20 && p.x < pic.right + 20 && p.y > pic.top && p.y < pic.bottom + 24) p = null; b.style.opacity = p ? 1 : 0; if (p) b.style.transform = `translate(-50%, -100%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`; } };
    if (import.meta.env.DEV) window.cinema = cinema;
    pickShow(); await cinema.load(S.hall, p => $('loading').textContent = `Opening the hall, ${Math.round(p * 100)}%`);
    await cinema.show(S.hall, 'overview', true); await project(S.film); paint(null, true); render(); curtain.dataset.up = 1; curtain.classList.add('open');
    if (!phone()) FILMS.forEach(f => media(f));
  } catch (err) { // no WebGL, or a file failed: booking still works on the flat map
    console.error(err); cinema = null; pickShow(); curtain.classList.add('open'); say('The 3D hall could not open on this device. Use the flat seat map to book.');
  }
}
start();
