// Rush: Bodentruppen nehmen jeden möglichen Landweg (auch einen weiten über die Brücke) und übersetzen nur ohne Landweg.
import assert from 'node:assert/strict';
import { TYPES } from '../../game-data.js';
import { createPathfindingSystem } from '../../pathfinding.js';
const N = 40, TH = new Float32Array(N*N).fill(0.3), WD = new Uint8Array(N*N), WALL = new Uint8Array(N*N), BLOCK = WALL.slice(), FOREST = WALL.slice(), BRIDGE = WALL.slice(), BH = new Float32Array(N*N);
const inMap = (x,z) => x>=0 && x<N && z>=0 && z<N, tileAt = (x,z) => inMap(Math.round(x),Math.round(z)) ? Math.round(z)*N+Math.round(x) : -1;
for (let z=0; z<N; z++) for (let x=18; x<=21; x++) { TH[tileAt(x,z)] = -0.5; WD[tileAt(x,z)] = 3; } // Fluss quer über die Karte
const { findPath } = createPathfindingSystem({ getMap:()=>({N,TH,WD,WALL,BLOCK,FOREST,BRIDGE,BH,CRUSH:true,SWIM:true}), inMap, tileAt, tc:i=>i, ti:Math.round, getUnits:()=>[], Vector2:class{constructor(x,y){this.x=x;this.y=y;}} });
const wet = p => p.some(v => { const k = tileAt(v.x,v.y); return TH[k] <= 0 && !BRIDGE[k]; });
const unit = type => ({ type, def: TYPES[type], pos: { x: 10, z: 20 }, team: 'blue' });
for (const type of ['tank','soldier']) {
  const p0 = findPath(unit(type), 30, 20); assert(p0 && wet(p0), type + ' ohne Brücke: übersetzen');
  for (let x=18; x<=21; x++) { BRIDGE[tileAt(x,2)] = 1; BH[tileAt(x,2)] = 0.3; } // Brücke weit oben am Rand
  const p1 = findPath(unit(type), 30, 20); assert(p1 && !wet(p1) && p1.some(v=>BRIDGE[tileAt(v.x,v.y)]), type + ' mit Brücke: Umweg über die Brücke statt Wasser');
  const p2 = findPath(unit(type), 30, 20, 10, 20, null, 3); assert(p2 && !wet(p2), type + ' Bereichsziel: ebenfalls über die Brücke');
  BRIDGE.fill(0); BH.fill(0);
}
console.log('Landweg zuerst: ohne Brücke übersetzen, mit Brücke immer über die Brücke.');
