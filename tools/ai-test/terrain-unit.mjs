// Referenzdaten stammen aus dem unveränderten Generator v270.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generateTerrain } from '../../terrain/generator.js';
import { labConfig } from '../../terrain/config.js';
const fixtures=JSON.parse(readFileSync(new URL('./terrain-legacy-fixtures.json',import.meta.url)));
function digest(r) {
  const h=createHash('sha256');
  for(const k of ['TH','WD','WALL','BLOCK','FOREST','WRECK','BRIDGE','BY','BH','TRAP'])h.update(Buffer.from(r[k].buffer));
  h.update(JSON.stringify(r.mapInfo));return h.digest('hex');
}
for(const {opts,count,preview,expected} of fixtures) {
  const r=generateTerrain(opts,count,preview);
  assert.equal(digest(r),expected,JSON.stringify(opts));
}
const opts={size:84,format:2.2,type:'front',seed:2026,sea:1,split:0};
const a=generateTerrain(opts,2), b=generateTerrain(opts,2);
assert.equal(digest(a),digest(b));
a.TH[0]=123;assert.notEqual(a.TH[0],b.TH[0]);
assert.equal(generateTerrain({...opts,forestDensity:0},2).FOREST.reduce((a,b)=>a+b),0);
const countLand=r=>r.TH.filter(h=>h>0).length;
assert(countLand(generateTerrain({...opts,waterBias:.75},2))<countLand(generateTerrain({...opts,waterBias:-.75},2)));
assert.notEqual(digest(generateTerrain({...opts,reliefScale:.5},2)),digest(b));
const mountain={...opts,type:'mountains'};
assert.notEqual(digest(generateTerrain({...mountain,mountainScale:.5},2)),digest(generateTerrain({...mountain,mountainScale:1.5},2)));
assert.equal(labConfig({size:192,format:2.2,startCount:10}).startCount,6);
assert.equal(labConfig({size:48,format:2.2,startCount:6}).startCount,2);
assert.equal(labConfig({type:'invalid',seed:-1,waterBias:99,forestDensity:-3}).waterBias,.75);
for(const type of ['front','continents','islands','pangaea','mountains','random']) {
  for(const waterBias of [-.75,.75]) {
    const c=labConfig({type,size:48,format:2.2,seed:31415,waterBias,forestDensity:2,reliefScale:1.5});
    const r=generateTerrain(c,c.startCount);
    assert.equal(r.TH.length,r.N*r.N);
    assert.equal(r.mapInfo.sites.blue.length+r.mapInfo.sites.red.length,c.startCount);
    for(const [x,z] of [...r.mapInfo.sites.blue,...r.mapInfo.sites.red]){
      const k=Math.floor(z+r.HALF)*r.N+Math.floor(x+r.HALF);
      assert(r.TH[k]>0 && !r.WALL[k],type+' ungültiger Start');
    }
  }
}
console.log('9 Referenzkarten bitgenau; Determinismus, Parameter, unabhängige Arrays und 12 Extremfälle bestanden.');
