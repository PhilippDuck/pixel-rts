// AR-Zuschauen: Freigabe nur auf der Quest, Zwei-Hand-Griff und Streifen über Unerforschtem.
import assert from 'node:assert/strict';
import { arSupported, isQuest } from '../../graphics.js';
import { twoHandPose, coverRuns } from '../../ar.js';
const xr = ok => ({ isSessionSupported: async m => ok && m === 'immersive-ar' });
const quest = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.0 Chrome/138.0 VR Safari/537.36';
assert(isQuest({ userAgent: quest }));
assert.equal(await arSupported({ userAgent: quest, xr: xr(true) }), true);
assert.equal(await arSupported({ userAgent: quest, xr: xr(false) }), false);
assert.equal(await arSupported({ userAgent: quest }), false);
assert.equal(await arSupported({ userAgent: quest, xr: { isSessionSupported: async () => { throw Error('gesperrt'); } } }), false);
for (const userAgent of ['Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/138.0 Mobile', 'iPhone', 'Windows NT 10.0'])
  assert.equal(await arSupported({ userAgent, xr: xr(true) }), false, userAgent);
const p = (x, y, z) => ({ x, y, z }), near = (a, b) => assert(Math.abs(a - b) < 1e-9, `${a} statt ${b}`), s = { x: 0, y: 1, z: 0, rot: 0, scale: 0.01 };
let r = twoHandPose(s, p(-.1, 1, 0), p(.1, 1, 0), p(-.2, 1, 0), p(.2, 1, 0)); near(r.scale, 0.02); near(r.x, 0); near(r.rot, 0);
r = twoHandPose(s, p(-.1, 1, 0), p(.1, 1, 0), p(0, 1, .1), p(0, 1, -.1)); near(r.rot, Math.PI / 2); near(r.scale, 0.01);
// der Kartenpunkt unter jeder Hand bleibt unter der Hand
const world = (q, v) => ({ x: q.x + q.scale * (v.x * Math.cos(q.rot) + v.z * Math.sin(q.rot)), z: q.z + q.scale * (-v.x * Math.sin(q.rot) + v.z * Math.cos(q.rot)) });
r = twoHandPose({ ...s, x: .3, z: -.2 }, p(.2, 1, 0), p(.4, 1, 0), p(.1, 1, .1), p(.3, 1, .3)); const hand = world(r, { x: -10, z: 20 }); near(hand.x, .1); near(hand.z, .1);
assert.equal(twoHandPose(s, p(-.02, 1, 0), p(.02, 1, 0), p(-2, 1, 0), p(2, 1, 0)).scale, 0.08);
const map = { N: 10, X0: 1, X1: 9, Z0: 2, Z1: 4 }, runs = coverRuns(map, k => k !== 25, k => k % 10, 6);
assert.equal(runs.reduce((n, q) => n + q[2], 0), 15); assert(runs.every(q => q[2] <= 6)); assert.deepEqual(runs[0], [1, 2, 4, 4]);
console.log('AR: Quest-Freigabe, Zwei-Hand-Griff und Nebelstreifen bestanden');
