// Single source of truth for every hall. Blender reads a JSON dump of this
// (npm run layout), the website imports it directly.
// Coordinates: metres, y up, the screen stands at z = 0 and faces +z.

export const CLASSES = {
  near:    { name: 'Front',    note: 'The picture fills your eyes',  price: 240, color: '#4f7df2' },
  club:    { name: 'Club',     note: 'Centre of the picture and sound', price: 380, color: '#e2456b' },
  sign:    { name: 'Signature', note: 'Wide recliners, highest rows', price: 690, color: '#f0b13c' },
  front:   { name: 'Front',    note: 'Closest to the screen',        price: 180, color: '#3f7fd6' },
  prime:   { name: 'Prime',    note: 'Best balance of picture and sound', price: 260, color: '#1fa58c' },
  vip:     { name: 'Rear VIP', note: 'Highest rows, whole screen in view', price: 340, color: '#b65fd0' },
  classic: { name: 'Classic',  note: 'Front stalls',                 price: 160, color: '#3d6fe0' },
  stalls:  { name: 'Prime',    note: 'Middle of the stalls',         price: 220, color: '#2fae5c' },
  royal:   { name: 'Royal',    note: 'Wide recliners, last two stall rows', price: 520, color: '#f0a020' },
  balcony: { name: 'Balcony',  note: 'Upstairs, level with the picture', price: 280, color: '#a566e6' },
};

export const HALLS = {
  smg: {
    id: 'smg', name: 'SMG', blurb: 'Giant screen, stars',
    width: 27, depth: 32, height: 15,
    screen: { w: 22.4, h: 22.4 / 2.35, y: 6.0, z: 0.5, bend: 0.9 },
    curveZ: -18,
    classes: ['near', 'club', 'sign'],
  },
  prism: {
    id: 'prism', name: 'Prism', blurb: 'Neon-lit facets',
    width: 24, depth: 30, height: 11.5,
    screen: { w: 17, h: 17 / 2.35, y: 5.3, z: 0.3 },
    classes: ['front', 'prime', 'vip'],
  },
  grand: {
    id: 'grand', name: 'Grand', blurb: 'Teak walls, balcony',
    width: 29, depth: 31, height: 13.5,
    screen: { w: 16.4, h: 16.4 / 2.35, y: 5.35, z: 0.6 },
    curveZ: -14,
    classes: ['classic', 'stalls', 'royal', 'balcony'],
  },
};

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function rows(hallId) {
  const out = [];
  if (hallId === 'prism') {
    for (let i = 0; i < 14; i++) out.push({
      row: LETTERS[i], cls: i < 3 ? 'front' : i < 10 ? 'prime' : 'vip', type: 'seat',
      z: 9 + i * 1.3, y: 0.24 * i + 0.011 * i * i, pitch: 0.66, depth: 1.3,
      blocks: i >= 3 ? [4, 18, 4] : [0, 18, 0], aisle: 1.3,
    });
    return out;
  }
  if (hallId === 'smg') {
    let z = 10.6;
    for (let i = 0; i < 13; i++) {
      const wide = i >= 10; if (i === 10) z += 0.5;
      out.push({
        row: LETTERS[i], cls: i < 3 ? 'near' : wide ? 'sign' : 'club', type: wide ? 'recliner' : 'seat',
        z, y: 0.27 * i + 0.012 * i * i, pitch: wide ? 1.0 : 0.68, depth: wide ? 1.9 : 1.3, aisle: 1.35,
        blocks: wide ? [4, 12, 4] : [6, 18, 6],
      });
      z += wide ? 1.9 : 1.3;
    }
    return out;
  }
  let z = 8.6;
  for (let i = 0; i < 13; i++) {
    const royal = i >= 11;
    if (i === 11) z += 0.45;
    out.push({
      row: LETTERS[i], cls: i < 5 ? 'classic' : royal ? 'royal' : 'stalls',
      type: royal ? 'recliner' : 'seat', z, y: 0.15 * i + 0.007 * i * i,
      pitch: royal ? 0.98 : 0.67, depth: royal ? 1.75 : 1.2, aisle: 1.35,
      blocks: royal ? [4, 10, 4] : [6 + (i > 3), 14, 6 + (i > 3)],
    });
    z += royal ? 1.75 : 1.2;
  }
  for (let j = 0; j < 5; j++) out.push({
    row: LETTERS[13 + j], cls: 'balcony', type: 'seat', upper: true,
    z: 22.4 + j * 1.2, y: 6.5 + j * 0.5, pitch: 0.67, depth: 1.2, aisle: 1.35, blocks: [6, 14, 6],
  });
  return out;
}

export function seats(hallId) {
  const { curveZ } = HALLS[hallId];
  const out = [];
  for (const r of rows(hallId)) {
    const [a, b, c] = r.blocks;
    const half = b * r.pitch / 2;
    const s = []; // signed distance along the row from the centre line
    for (let k = 0; k < a; k++) s.push(-half - r.aisle - (a - k - 0.5) * r.pitch);
    for (let k = 0; k < b; k++) s.push(-half + (k + 0.5) * r.pitch);
    for (let k = 0; k < c; k++) s.push(half + r.aisle + (k + 0.5) * r.pitch);
    s.forEach((d, k) => {
      let x = d, z = r.z, ry = 0;
      if (curveZ !== undefined) {
        const R = r.z - curveZ; ry = d / R;
        x = R * Math.sin(ry); z = curveZ + R * Math.cos(ry);
      }
      const block = k < a ? 0 : k < a + b ? 1 : 2;
      out.push({ id: r.row + (k + 1), row: r.row, num: k + 1, cls: r.cls, type: r.type, block, x, y: r.y, z, ry });
    });
  }
  return out;
}

// ---- booking logic -------------------------------------------------------

function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h += 0x6d2b79f5; let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Demo occupancy: small groups, more likely near the sweet spot. Same show, same seats.
export function takenSeats(hallId, showKey) {
  const all = seats(hallId), rand = rng(hallId + showKey), taken = new Set();
  const goal = all.length * (0.18 + rand() * 0.27);
  for (let guard = 0; taken.size < goal && guard < 4000; guard++) {
    const i = Math.floor(rand() * all.length);
    if (rand() > 0.25 + 0.75 / (1 + quality(hallId, all[i]) / 6)) continue;
    const n = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const s = all[i + k];
      if (s && s.row === all[i].row && s.block === all[i].block) taken.add(s.id);
    }
  }
  return taken;
}

// Lower is better: distance from the ideal viewing spot of the hall.
export function quality(hallId, s) {
  const ideal = { prism: 19.5, grand: 18, smg: 20.5 }[hallId];
  return Math.abs(s.x) * 1.1 + Math.abs(s.z - ideal) * 0.8 + (s.y > 6 ? 3 : 0);
}

export function bestSeats(hallId, taken, n, cls) {
  const all = seats(hallId);
  let best = null, score = Infinity;
  for (let i = 0; i + n <= all.length; i++) {
    const g = all.slice(i, i + n);
    if (g.some(s => taken.has(s.id) || s.row !== g[0].row || s.block !== g[0].block || (cls && s.cls !== cls))) continue;
    const q = g.reduce((t, s) => t + quality(hallId, s), 0) / n;
    if (q < score) { score = q; best = g; }
  }
  return best ? best.map(s => s.id) : null;
}
