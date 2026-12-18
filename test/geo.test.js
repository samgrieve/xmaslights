import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimiseRoute, parseList, routeLength } from '../public/js/geo.js';

test('parses the common ways a news list gets pasted', () => {
  const rows = parseList(`Name\tAddress\tDescription
The Frost Family\t8 Snowy Lane\tGiant inflatables
12 Holly St – 50,000 lights synced to music
Candy Cane Court | 3 Elf Road | Walk-through tunnel | Open till 10pm
1. 44 Tinsel Terrace
• 9 Bauble Way

`);
  assert.deepEqual(rows, [
    { name: 'The Frost Family', address: '8 Snowy Lane', blurb: 'Giant inflatables' },
    { name: '12 Holly St', address: '12 Holly St', blurb: '50,000 lights synced to music' },
    { name: 'Candy Cane Court', address: '3 Elf Road', blurb: 'Walk-through tunnel — Open till 10pm' },
    { name: '44 Tinsel Terrace', address: '44 Tinsel Terrace', blurb: '' },
    { name: '9 Bauble Way', address: '9 Bauble Way', blurb: '' },
  ]);
});

test('route optimiser keeps the start and never makes the route longer', () => {
  const pts = [
    { id: 1, lat: 40.0, lng: -75.0 },
    { id: 2, lat: 40.03, lng: -75.0 },
    { id: 3, lat: 40.01, lng: -75.0 },
    { id: 4, lat: 40.04, lng: -75.0 },
    { id: 5, lat: 40.02, lng: -75.0 },
  ];
  const best = optimiseRoute(pts);
  assert.equal(best[0].id, 1);
  assert.equal(best.length, pts.length);
  assert.deepEqual(best.map((p) => p.id), [1, 3, 5, 2, 4]);
  assert.ok(routeLength(best) < routeLength(pts));
});
