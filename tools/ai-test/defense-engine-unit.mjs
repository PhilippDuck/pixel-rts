import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as rules from '../../missions/defense.js';
import {TYPES,CARDS,CARD_START,RUSH_ACTIVE_LIMITS,SUPPLY} from '../../game-data.js';
import {seeded} from '../../math.js';
const src=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const code=src.slice(src.indexOf('let defenseMoveId=null'),src.indexOf('function drawDefenseZone()'));
const run=new Function('assert','rules','TYPES','CARDS','CARD_START','RUSH_ACTIVE_LIMITS','SUPPLY','seeded',`
const {isDeploymentCard,drawDefenseHand,chooseDefenseCard,commitDefenseCard,launchDefense,tickDefense,defenseUnopposedWinner,inDefenseZone,lockDeployment,registerDeployment,missingDeployments,defenseAllTowers,planDefenseReinforcements,defenseGoals,resetDeployment}=rules;
const RUSH_ZONE={land:3.5},N=48,HALF=24,W=48,D=48,CARD_CAP=40,ME='blue';
const teamState={blue:{deck:CARD_START,buffs:{}},red:{deck:CARD_START,buffs:{}}},s=rules.setupDefense({seed:11}),cards={state:()=>({mission:s,teams:teamState}),team:t=>teamState[t]};
const labBattleState={battle:{mission:'defense'}},players={blue:{},red:{}},allied=(a,b)=>a===b;
const TH=new Float32Array(N*N).fill(1),WALL=new Uint8Array(N*N),FOREST=new Uint8Array(N*N),BRIDGE=new Uint8Array(N*N),WRECK=new Uint8Array(N*N);
const ti=x=>Math.floor(x+HALF),tc=i=>i-HALF+.5,tileAt=(x,z)=>ti(x)>=0&&ti(x)<N&&ti(z)>=0&&ti(z)<N?ti(z)*N+ti(x):-1,compOf=k=>k>=0?0:-1,surfAt=()=>1;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),hd=(a,b)=>dist(a.pos,b.pos),tileOk=(u,k)=>k>=0&&!WALL[k];
let units=[],shots=[],wrecks=[],graphicsDirty=false,shadowDirty=false,simTime=0,simAcc=0,paused=false,eco={over:false},result=null;
const derricks=[...[-12,12].flatMap(x=>[-10,10].map(z=>({owner:x<0?'blue':'red',startOwner:x<0?'blue':'red',prog:1,pos:{x,z}})))];
class Vec{constructor(x=0,y=0,z=0){this.set(x,y,z)}set(x,y,z){Object.assign(this,{x,y,z});return this}copy(p){return this.set(p.x,p.y,p.z)}}
const spawn=(type,team,x,z)=>{const u={type,team,def:TYPES[type],pos:new Vec(x,1,z),heading:0,alive:true,built:1,hp:TYPES[type].hp,g:{position:new Vec(x,1,z),rotation:new Vec(),visible:true},anchor:new Vec(x,0,z)};units.push(u);return u;};
spawn('airfield','blue',-18,0);spawn('airfield','red',18,0);
const scene={remove(){}},clearAirStrikes=()=>{},updateMembers=()=>{},setPaused=p=>paused=p,renderDefense=()=>{},updateFog=()=>{},endGame=v=>result=v,document={body:{classList:{add(){}}}},localStorage={getItem:()=> '1'},$=()=>({hidden:true});
const stT=()=>({builtN:0,bldN:0,builtV:0}),startTakeoff=()=>{}; // die echte Funktion unten benutzt findPath
const pathCalls=[],findPath=(u,x,z)=>{pathCalls.push({u,x,z});return [{x,y:z}]},shotClear=()=>true,canHit=(u,f)=>u.def.hits.includes(f.def.dom),stowed=()=>false,baseRangeAgainst=u=>u.def.range,effRange=u=>u.def.range;
function findTile(x,z,ok){for(let r=0;r<N;r++)for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const k=tileAt(tc(ti(x)+i),tc(ti(z)+j));if(k>=0&&ok(k))return [tc(k%N),tc(Math.floor(k/N))];}return null;}
${code}
defenseBases={blue:{pos:{x:-18,z:0}},red:{pos:{x:18,z:0}}};prepareDefense();
TH[tileAt(-8,10)]=-1;WALL[tileAt(-8,10)]=1;assert(defensePositionOk('plane','blue',-8,10));assert(!defensePositionOk('plane','blue',8,10));const field=defenseAirfield(ME);field.alive=false;assert(!defensePositionOk('plane','blue',-8,10));assert(!defenseUsable('jabo'));field.alive=true;assert(defenseUsable('jabo'));
assert(paused);const hidden=units.filter(u=>u.defenseNewEnemy);assert(hidden.length>0&&hidden.every(defenseHidden));
assert(hidden.every(u=>u.deployment&&u.pos.x>=1));
s.hand=['tank','inf','aa'];assert(chooseDefenseCard(s,'tank'));
assert(!placeDefenseCard(5,0));assert.equal(s.picks,3);assert(placeDefenseCard(-10,0));assert.equal(s.picks,2);
const tanks=units.filter(u=>u.type==='tank'&&u.team==='blue');assert.equal(tanks.length,2);
assert(moveDefenseUnit(tanks[0],-16,4));const anchor={x:tanks[0].pos.x,z:tanks[0].pos.z};
const air=defenseSpawn('plane',ME,-8,-12),heli=defenseSpawn('heli',ME,-9,12);
const airStart={x:air.pos.x,z:air.pos.z},heliStart={x:heli.pos.x,z:heli.pos.z};
s.picks=0;s.hand=[];assert(startDefenseWave());
for(const [u,p] of [[air,airStart],[heli,heliStart]]){assert.equal(u.state,'fly');assert.deepEqual({x:u.pos.x,z:u.pos.z},p);assert.equal(u.home,defenseAirfield(ME));}
assert(!paused);assert(hidden.every(u=>!defenseHidden(u)));assert(!moveDefenseUnit(tanks[0],-8,4));
simTime=1;defenseStep(.05);assert(pathCalls.some(c=>c.u.team==='blue'&&c.x>c.u.pos.x));assert(pathCalls.some(c=>c.u.team==='red'&&c.x<c.u.pos.x));
tanks[0].pos.set(-8,1,3);tanks[0].hp=1;hidden[0].hp=1;hidden[0].pos.set(4,1,4);
const enemyAnchor={...hidden[0].deployment};
assert(!units.some(u=>u.type==='hq'||u.type==='factory'));
const deadTank=tanks[1],deadEnemy=hidden[1],tankId=deadTank.defenseId,enemyId=deadEnemy.defenseId;
deadTank.alive=deadEnemy.alive=false;units=units.filter(u=>u.alive);
for(const d of derricks){d.owner=d.claim=ME;d.prog=1;}simTime=100;s.repathAt=Infinity;defenseStep(.05);
assert(paused);assert.equal(s.wave,1);assert.equal(s.wins,1);assert.equal(derricks.filter(d=>d.owner===ME).length,2);assert.deepEqual({x:tanks[0].pos.x,z:tanks[0].pos.z},anchor);assert.equal(tanks[0].hp,tanks[0].def.hp);
assert.deepEqual(hidden[0].deployment,enemyAnchor);assert.equal(hidden[0].hp,hidden[0].def.hp);assert(!defenseHidden(hidden[0]));
assert(units.some(u=>u.defenseNewEnemy&&defenseHidden(u)));
const revivedTank=units.find(u=>u.defenseId===tankId),revivedEnemy=units.find(u=>u.defenseId===enemyId);
assert(revivedTank&&revivedEnemy);assert(!defenseHidden(revivedEnemy));assert.equal(revivedTank.hp,TYPES.tank.hp);
assert.deepEqual(revivedTank.deployment,deadTank.deployment);assert.deepEqual(revivedEnemy.deployment,deadEnemy.deployment);
assert(!moveDefenseUnit(revivedTank,-8,4));
assert.equal(new Set(units.filter(u=>u.defenseId).map(u=>u.defenseId)).size,s.roster.length);

assert(!moveDefenseUnit(tanks[0],-8,4));
s.picks=0;s.hand=[];assert(startDefenseWave());
for(const u of units)if(u.team==='red'&&u.defenseUnit)u.alive=false;
s.repathAt=0;simTime+=2;defenseStep(.05);
assert.equal(s.wave,2);assert.equal(s.wins,2);assert(paused);
`);
run(assert,rules,TYPES,CARDS,CARD_START,RUSH_ACTIVE_LIMITS,SUPPLY,seeded);
console.log('Engine-Integration: Platzierung, ungültige Seite, Verschieben nur vor Ersteinsatz, Wellenstart, verdeckte Verstärkung, feste Anker beider Seiten und Heilung.');
