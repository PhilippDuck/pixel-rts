// Echte Wegfindung und Bewegungsblock: Wald bleibt stehen, langsame Fahrzeuge bleiben unterwegs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES, SUPPLY, FOREST_VEHICLE_SPEED } from '../../game-data.js';
import { createPathfindingSystem } from '../../pathfinding.js';
const N = 11, FOREST = new Uint8Array(N*N), TH = new Float32Array(N*N).fill(1);
const WALL = new Uint8Array(N*N), BLOCK = WALL.slice();
const inMap = (x,z) => x>=0 && x<N && z>=0 && z<N;
const tileAt = (x,z) => inMap(Math.round(x),Math.round(z)) ? Math.round(z)*N+Math.round(x) : -1;
let cardMode = true;
const {tileOk,findPath} = createPathfindingSystem({getMap:()=>({N,TH,WALL,BLOCK,FOREST,CRUSH:cardMode}),inMap,tileAt,tc:i=>i,ti:Math.round,getUnits:()=>[],Vector2:class {constructor(x,y){this.x=x;this.y=y;}}});
const unit = type => ({type,def:TYPES[type],pos:{x:2,z:5},sup:1000,team:'blue',heading:0});
const tank = unit('tank'), foot = unit('soldier');
for(let z=3;z<=7;z++) FOREST[tileAt(5,z)]=1;
assert(findPath(tank,8,5).every(p=>!FOREST[tileAt(p.x,p.y)]),'Panzer umfährt Wald');
assert(findPath(foot,8,5).some(p=>FOREST[tileAt(p.x,p.y)]),'Infanterie nutzt Wald');
for(let z=0;z<N;z++) FOREST[tileAt(5,z)]=1;
assert(findPath(tank,8,5).some(p=>FOREST[tileAt(p.x,p.y)]),'Unvermeidbarer Wald bleibt befahrbar');
cardMode=false; assert.equal(tileOk(tank,tileAt(5,5)),false); cardMode=true;
const source=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const start=source.indexOf('    if (u.path && u.path.length) {',source.indexOf('    u.moving = false;',source.indexOf('function updateUnits(')));
const end=source.indexOf('    if (u.autoUnload',start);
assert(start>=0 && end>start);
const tick=new Function('u','dt','FOREST','FOREST_VEHICLE_SPEED','SUPPLY','tileAt','tileOk','findPath','urban',`
const d=u.def, cardMode=true, rushGround=false, demo=false, buff=()=>false, angDiff=(a,b)=>a-b; const weather={speedK:()=>1};
${source.slice(start,end)}
`);
const advance=(u,n)=>{for(let i=0;i<n;i++) tick(u,.05,FOREST,FOREST_VEHICLE_SPEED,SUPPLY,tileAt,tileOk,findPath);};
FOREST.fill(1);
for(const type of ['tank','ifv','aa','sam','arty','mrls','medtruck','engtank','soldier','atinf']){
 const u=unit(type);u.path=[{x:8,y:5}];advance(u,100);
 const expected=u.def.speed*5*(u.def.veh?.05:1);
 assert(Math.abs(u.pos.x-2-expected)<1e-7,type+' Tempo');
 assert(u.path.length && !u.stuck,type+' bleibt unterwegs');
}
tank.path=[{x:8,y:5}]; tank.sup=0; tank.starved=true; advance(tank,200);
assert(tank.path.length && !tank.stuck,'Auch ausgehungertes Fahrzeug mit leerem Nachschub fährt weiter');
assert(FOREST.every(v=>v===1),'Wald wird nicht automatisch gerodet');
console.log('Wald: 5 % Fahrzeugtempo, Umwege, Infanterie, Nachschub und intakte Deckung geprüft.');

FOREST.fill(0);
const road=new Uint8Array(N*N).fill(1), vehicle=unit('tank'), infantry=unit('soldier');
for(const u of [vehicle,infantry]){
 u.path=[{x:8,y:5}]; tick(u,.05,FOREST,FOREST_VEHICLE_SPEED,SUPPLY,tileAt,tileOk,findPath,{road});
 assert(Math.abs(u.pos.x-2-u.def.speed*.05*(u.def.veh?1.2:1))<1e-8);
}
console.log('Stadtstraße: 20 % Fahrzeugbonus und unverändertes Infanterietempo.');
