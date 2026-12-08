import assert from 'node:assert/strict';
import {generateTerrain} from '../../terrain/generator.js';
import {createPathfindingSystem} from '../../pathfinding.js';
import {TYPES} from '../../game-data.js';
import {readFileSync} from 'node:fs';
let cases=0, oldCount=0,newCount=0,treeCount=0,tallCount=0;
for(const size of [84,120,180])for(const seed of [17,2026,78901,12345]){
 const opts={size,format:2.2,type:'front',seed,sea:1,split:0,biome:'urban'};
 const r=generateTerrain(opts,2),c=r.urban;assert.deepEqual(r,generateTerrain(opts,2));
 const old=generateTerrain({...opts,urbanStyle:1},2).urban;
 oldCount+=old.buildings.length;newCount+=c.buildings.length;treeCount+=c.trees.length;tallCount+=c.buildings.filter(b=>b.height>=3.4).length;
 assert(c.buildings.length>5&&c.buildings.some(b=>b.ruin)&&c.buildings.some(b=>!b.ruin));
 const tc=i=>i-r.HALF+.5,ti=x=>Math.floor(x+r.HALF),inMap=(i,j)=>i>=r.X0&&i<r.X1&&j>=r.Z0&&j<r.Z1;
 const tileAt=(x,z)=>inMap(ti(x),ti(z))?ti(z)*r.N+ti(x):-1;
 for(const t of c.trees){const k=tileAt(t.x,t.z);assert(k>=0&&r.TH[k]>0&&!c.blocked[k]&&!c.road[k]&&!r.FOREST[k]);}
 const {tileOk,findPath}=createPathfindingSystem({getMap:()=>({...r,ROAD:c.road,COVER:c.cover,CRUSH:true}),inMap,tileAt,tc,ti,getUnits:()=>[],Vector2:class{constructor(x,y){this.x=x;this.y=y;}}});
 for(let k=0;k<r.N*r.N;k++){
   if(c.blocked[k]){assert(r.BLOCK[k]&&!c.road[k]&&!c.cover[k]);assert(!tileOk({type:'tank',def:TYPES.tank},k));assert(!tileOk({type:'soldier',def:TYPES.soldier},k));assert(tileOk({type:'plane',def:TYPES.plane},k));}
   if(c.road[k]||c.cover[k])assert(r.TH[k]>0&&!r.WALL[k]&&!c.blocked[k]);
 }
 const [a,b]=[r.mapInfo.blue,r.mapInfo.red],tank={type:'tank',def:TYPES.tank,pos:{x:a[0],z:a[1]}};
 const path=findPath(tank,...b);assert(path?.length&&path.at(-1).x===b[0]&&path.at(-1).y===b[1]);
 for(const [x,z] of r.mapInfo.oilSpots){assert(!c.blocked[tileAt(x,z)]);const p=findPath(tank,x,z);assert(p?.length&&p.at(-1).x===x&&p.at(-1).y===z,'Bohrturm erreichbar');}
 cases++;
}
assert(newCount>oldCount*1.2);assert(treeCount>0&&tallCount>0);
console.log({oldCount,newCount,treeCount,tallCount});
const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8'),game=readFileSync(new URL('../../game.js',import.meta.url),'utf8')+readFileSync(new URL('../../rush-controls.js',import.meta.url),'utf8'); // Einführung seit v306 in rush-controls.js
assert(!html.includes('Info zu Rush')&&!html.includes('Rush: Auto-Pause'));assert(game.includes('Willkommen bei Pixelfront'));assert(!game.includes('Willkommen bei Rush'));
assert(!game.includes('Rush · Stufe'));assert(game.includes('roadSpeed'));
console.log(cases+' Stadtkarten: Gebäude, Ruinen, Deckung, Straßen, Landziele, Startwege und deterministische Erzeugung geprüft.');
