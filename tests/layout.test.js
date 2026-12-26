import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALLS, CLASSES, seats, takenSeats, bestSeats } from '../src/layout.js';

for (const h of Object.keys(HALLS)) {
  test(`${h}: seats have unique ids, fit the hall and never overlap`, () => {
    const s = seats(h);
    assert.equal(new Set(s.map(x => x.id)).size, s.length);
    for (const a of s) {
      assert.ok(Math.abs(a.x) < HALLS[h].width / 2 - 1, a.id + ' in wall');
      assert.ok(a.z > 5 && a.z < HALLS[h].depth - 1, a.id);
      assert.ok(CLASSES[a.cls]);
    }
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++)
      if (Math.abs(s[i].y - s[j].y) < 2)
        assert.ok(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z) > 0.6, s[i].id + s[j].id);
  });
  test(`${h}: occupancy is repeatable and differs between shows`, () => {
    assert.deepEqual([...takenSeats(h, 'a')], [...takenSeats(h, 'a')]);
    assert.notDeepEqual([...takenSeats(h, 'a')], [...takenSeats(h, 'b')]);
  });
  test(`${h}: best seats are free, together and in the asked class`, () => {
    const t = takenSeats(h, 'x');
    for (let n = 1; n <= 8; n++) for (const cls of [undefined, ...HALLS[h].classes]) {
      const b = bestSeats(h, t, n, cls); if (!b) continue;
      assert.equal(b.length, n);
      const by = Object.fromEntries(seats(h).map(s => [s.id, s])), g = b.map(i => by[i]);
      assert.ok(g.every(s => !t.has(s.id) && s.row === g[0].row && s.block === g[0].block && (!cls || s.cls === cls)));
      assert.ok(g.every((s, i) => !i || s.num === g[i - 1].num + 1));
    }
    assert.equal(bestSeats(h, new Set(seats(h).map(s => s.id)), 1), null);
  });
}
