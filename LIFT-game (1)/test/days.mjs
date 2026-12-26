// Check 120 days of jobs in Node: vault and exit on open roof, sensible distances.
import { readFileSync } from 'fs';
globalThis.document = { createElement: () => ({ getContext: () => null }) };
// no canvas in node: the city meshes are not built here, only collision and jobs
const { City } = await import('../src/city.js');
const { makeJob } = await import('../src/heist.js');
const mapId = process.argv[2] || 'square-mile';
const city = new City(JSON.parse(readFileSync(new URL(`../public/maps/${mapId}.json`, import.meta.url))));
let bad = 0, dists = [], highs = 0, heights = [];
for (let i = 0; i < 120; i++) {
  const d = new Date(2026, 11, 13 + i);
  const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const j = makeJob(city, key, mapId);
  const vOk = city.roofAt(j.vault.x, j.vault.z) <= j.target.maxY + 0.01;
  const eOk = city.roofAt(j.exit.x, j.exit.z) <= j.out.maxY + 0.01;
  const sOk = city.roofAt(j.start.x, j.start.z) === 0;
  if (!vOk || !eOk || !sOk) { bad++; console.log('bad', key, vOk, eOk, sOk); }
  dists.push(j.dist); heights.push(Math.round(j.target.maxY)); if (j.exitHigh) highs++;
}
dists.sort((a,b)=>a-b);
console.log(mapId, 'bad jobs', bad, '| exit distance min/median/max', dists[0], dists[60], dists[119], '| tower exits', highs, '/120 | vault heights', Math.min(...heights), '-', Math.max(...heights));
