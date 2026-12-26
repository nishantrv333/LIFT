globalThis.document = { createElement: () => ({ getContext: () => null }) };
const { City } = await import('../src/city.js');
// one 20 m building and a 30x30 m pond next to it
const sq = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1].map((v) => v * 10);
const city = new City({ bounds: [-200, -200, 200, 200], palette: ['#555555'], b: [[0, 200, 0, ...sq(40, -10, 60, 10)]], nt: [0], w: [sq(-15, -15, 15, 15)], g: [] });
const pos = { x: -30, y: 0, z: 0 }, vel = { x: 10, y: 0, z: 0 };
for (let i = 0; i < 120; i++) { const py = pos.y; pos.x += vel.x / 60; pos.z += vel.z / 60; vel.x = 10; city.resolve(pos, py, 0.42, 1.8, vel); }
console.log('walking into the pond stops at x =', pos.x.toFixed(2), '(pond edge is -15)');
console.log('inWater(0,0)', city.inWater(0, 0), ' noTarget has 0:', city.noTarget.has(0));
const sp = city.streetPoint(Math.random, 0, 0, 0, 14);
console.log('street point avoids water:', !city.inWater(sp.x, sp.z));
