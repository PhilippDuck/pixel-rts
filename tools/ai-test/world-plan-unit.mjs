import assert from 'node:assert/strict';
import {generateTerrain} from '../../terrain/generator.js';
import {labConfig,labBattleConfig} from '../../terrain/config.js';
import {planOilSpots,planFrontBridges,planBridgeTiles,assignStarts} from '../../terrain/world-plan.js';
import {PION} from '../../game-data.js';
for(const biome of ['grassland','desert','winter','forest','urban'])for(const split of [0,1,2,-1])for(const seed of [12345,321]){
  const config=labConfig({biome,split,seed});
  const r=generateTerrain(config,2),before=JSON.stringify(r.mapInfo);
  const oil=planOilSpots(r,config,2),bridges=split>0?planFrontBridges(r,split,PION.bridgeMax):[];
  assert.deepEqual(oil,planOilSpots(generateTerrain(config,2),config,2));
  assert.equal(JSON.stringify(r.mapInfo),before);
  for(const [x,z,site,water] of oil){
    const k=Math.floor(z+r.HALF)*r.N+Math.floor(x+r.HALF);
    if(water)assert(r.TH[k]<0&&r.WD[k]>=2&&r.WD[k]!==255);
    else assert(r.TH[k]>0&&!r.WALL[k]&&!r.urban?.blocked[k]);
  }
  assert.equal(oil.filter(p=>p[2]>=0).length,2);
  for(const b of bridges){assert(b.water.length<=PION.bridgeMax);assert.deepEqual(b,planBridgeTiles(r,b.a,b.water[0],PION.bridgeMax));}
  const slots=assignStarts([...r.mapInfo.sites.blue,...r.mapInfo.sites.red],[{side:1},{side:2}]);assert.equal(new Set(slots).size,2);
  assert.deepEqual(planOilSpots(r,config,2,[{x:3,z:4,site:1,water:true}]),[[3,4,1,true]]);
}
assert.deepEqual(labBattleConfig({stage:99,deck:'invalid'}),{mission:'conquest',stage:50,deck:'all'});
assert.deepEqual(labBattleConfig({mission:'conquest',stage:1,deck:'starter'}),{mission:'conquest',stage:1,deck:'starter'});
console.log('40 Weltpläne: Seed-Treue, Bohrtürme, Brücken, Startplätze und unveränderte Eingabedaten geprüft.');
