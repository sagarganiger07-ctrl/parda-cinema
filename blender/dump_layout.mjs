import { writeFileSync } from 'node:fs';
import { HALLS, rows, seats } from '../src/layout.js';
const o = {}; for (const h in HALLS) o[h] = { ...HALLS[h], rows: rows(h), seats: seats(h) };
writeFileSync(new URL('./layout.json', import.meta.url), JSON.stringify(o));
console.log(Object.entries(o).map(([k, v]) => k + ' ' + v.seats.length).join(', '));
