import assert from 'node:assert/strict';
import { generateTerrain } from '../../terrain/generator.js';
import { biomeId, biomeProfile, terrainColor, rushBiome } from '../../terrain/biomes.js';
import { labConfig, terrainParameters } from '../../terrain/config.js';
assert.equal(biomeId(undefined),'grassland');
assert.equal(biomeId('unknown'),'grassland');
assert.equal(biomeId('toString'),'grassland');
assert.deepEqual(terrainParameters({biome:'desert'}),biomeProfile('desert').parameters);
assert.equal(labConfig({biome:'desert',forestDensity:.9}).forestDensity,.9);
assert.deepEqual(Array.from({length:10},(_,i)=>rushBiome(i+1)),['grassland','grassland','grassland','grassland','desert','grassland','grassland','grassland','desert','grassland']);
const forest=r=>r.FOREST.reduce((a,b)=>a+b,0);
let totalGrass=0,totalDesert=0;
for(const size of [48,84,144,192]) for(const seed of [17,2026,78901]) {
  const opts={size,format:2.2,type:'front',seed,sea:1,split:0};
  const grass=generateTerrain(opts,2), desert=generateTerrain({...opts,biome:'desert'},2);
  const restored=generateTerrain(JSON.parse(JSON.stringify({...opts,biome:'desert'})),2);
  assert.deepEqual(desert,restored);
  assert.equal(desert.mapInfo.biome,'desert');
  assert(desert.mapInfo.allLinked);
  const land=desert.TH.filter(h=>h>0).length, water=desert.TH.filter(h=>h<=0&&h!==-99).length;
  assert(land>0&&water>0);
  for(const [x,z] of [...desert.mapInfo.sites.blue,...desert.mapInfo.sites.red]){
    const i=Math.floor(x+desert.HALF),j=Math.floor(z+desert.HALF),k=j*desert.N+i;
    assert(desert.TH[k]>0&&!desert.WALL[k]);
  }
  totalGrass+=forest(grass);totalDesert+=forest(desert);
}
assert(totalDesert<totalGrass*.5);
for(const type of ['continents','islands','mountains','pangaea']) {
  const r=generateTerrain({size:84,format:1,type,seed:17,biome:'desert'},2);
  assert.equal(r.mapInfo.biome,'desert');
  for(const [x,z] of [...r.mapInfo.sites.blue,...r.mapInfo.sites.red]){
    const k=Math.floor(z+r.HALF)*r.N+Math.floor(x+r.HALF);
    assert(r.TH[k]>0&&!r.WALL[k]);
  }
}
const g=biomeProfile('grassland').palette,d=biomeProfile('desert').palette;
assert.equal(terrainColor(g,1,0,false,true),'#7cc04f');
assert.equal(terrainColor(d,1,0,false,true),'#e5c58a');
assert.notEqual(terrainColor(g,1,0,false,true),terrainColor(d,1,0,false,true));
console.log('Wüste: 16 Karten, Startfelder, Land/Wasser, Wiederholung, Farbpalette und Kampagnenwahl bestanden; Wald '+totalGrass+' → '+totalDesert+'.');
