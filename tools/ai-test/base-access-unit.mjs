import assert from 'node:assert/strict';
import {generateTerrain} from '../../terrain/generator.js';
for(const biome of ['grassland','desert','winter','forest','urban'])for(const seed of [12345,42,321,789,7777,19])for(const split of [0,1,-1]){
  const opts={size:84,format:2.2,seed,biome,type:'front',split,sea:seed%2?1:-1,landforms:true,baseAccess:true};
  const r=generateTerrain(opts,2);
  for(const [x,z] of [...r.mapInfo.sites.blue,...r.mapInfo.sites.red]){
    const sign=x<0?1:-1,reach=Math.min(14,Math.max(8,Math.floor(Math.abs(x)-5)));
    for(let d=2;d<=reach;d++)for(let dz=-2;dz<=2;dz++){
      const k=Math.floor(z+dz+r.HALF)*r.N+Math.floor(x+sign*d+r.HALF),prev=k-sign;
      assert(r.TH[k]>0&&!r.WALL[k]&&!r.FOREST[k]&&!r.BLOCK[k],biome+' '+seed+' '+d+' '+dz);
      assert(Math.abs(r.TH[k]-r.TH[prev])<=.5);
      assert(!r.mapInfo.oilSpots.some(([wx,wz])=>wx===x+sign*d&&wz===z+dz));
    }
  }
}
console.log('90 neue Eroberungskarten: je zwei fünf Felder breite, hindernis- und turmfreie HQ-Ausgänge mit befahrbaren Höhenstufen.');
