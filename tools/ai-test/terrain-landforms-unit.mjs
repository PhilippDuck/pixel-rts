import assert from 'node:assert/strict';
import {generateTerrain} from '../../terrain/generator.js';
import {createPathfindingSystem} from '../../pathfinding.js';
import {TYPES} from '../../game-data.js';
import {labConfig} from '../../terrain/config.js';
const kinds=new Set();let cases=0;
assert.equal(labConfig().landforms,true);assert.equal(labConfig({landforms:'false'}).landforms,false);
for(const biome of ['grassland','desert'])for(const size of [84,120,180])for(const seed of [17,2026,78901,12345]){
  const opts={size,format:2.2,type:'front',seed,sea:1,split:0,biome,landforms:true};
  const r=generateTerrain(opts,2), old=generateTerrain({...opts,landforms:false},2);
  assert.deepEqual(r,generateTerrain(opts,2));
  assert.deepEqual(r.mapInfo.sites,old.mapInfo.sites);
  assert.equal(r.mapInfo.allLinked,old.mapInfo.allLinked);
  assert.deepEqual(Array.from(r.TH,h=>h<=0),Array.from(old.TH,h=>h<=0),'Küste unverändert');
  const tc=i=>i-r.HALF+.5,ti=x=>Math.floor(x+r.HALF),inMap=(i,j)=>i>=r.X0&&i<r.X1&&j>=r.Z0&&j<r.Z1;
  const tileAt=(x,z)=>inMap(ti(x),ti(z))?ti(z)*r.N+ti(x):-1;
  const {tileOk,findPath}=createPathfindingSystem({getMap:()=>({...r,CRUSH:true}),inMap,tileAt,tc,ti,getUnits:()=>[],Vector2:class{constructor(x,y){this.x=x;this.y=y;}}});
  const [a,b]=[r.mapInfo.blue,r.mapInfo.red],tank={type:'tank',def:TYPES.tank,pos:{x:a[0],z:a[1]}};
  const path=findPath(tank,...b);
  assert(path?.length&&path.at(-1).x===b[0]&&path.at(-1).y===b[1],'Startverbindung');
  for(const f of r.mapInfo.landforms||[])kinds.add(f.kind);
  for(let k=0;k<r.WALL.length;k++)if(r.WALL[k]){
    assert(!tileOk(tank,k));assert(!tileOk({type:'soldier',def:TYPES.soldier},k));assert(tileOk({type:'plane',def:TYPES.plane},k));
  }
  for(const [x,z] of r.mapInfo.oilSpots)assert(!r.WALL[tileAt(x,z)]);
  cases++;
}
assert.deepEqual([...kinds].sort(),['canyon','mountains','rocks']);
console.log(cases+' Karten: Canyons, Felsfelder, Gebirge, Reproduzierbarkeit, Küsten und Startwege geprüft.');
