import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setupDefense,drawDefenseHand,chooseDefenseCard,commitDefenseCard,rerollDefense,extraDefensePick,skipDefensePick,launchDefense,tickDefense,defenseUnopposedWinner,inDefenseZone,defensePolygon,lockDeployment,registerDeployment,missingDeployments,planDefenseTowers,defenseAllTowers,defenseMapOptions,defenseGoals,resetDeployment,DEFENSE_PICKS} from '../../missions/defense.js';
import {missionRules,restoreMission} from '../../missions/index.js';
import {generateTerrain} from '../../terrain/generator.js';
import {labConfig} from '../../terrain/config.js';
import {CARDS,CARD_START,CARD_UNLOCKS,TYPES} from '../../game-data.js';
const deck=[...CARD_START,...CARD_UNLOCKS];
const s=setupDefense({seed:77,stage:10});assert.deepEqual(s,setupDefense({seed:77,stage:10}));
assert.equal(missionRules('defense').id,'defense');assert.deepEqual(restoreMission(s),s);
assert.deepEqual(DEFENSE_PICKS,[3,2,3,3,4]);
drawDefenseHand(s,deck);assert.equal(s.hand.length,3);assert.equal(new Set(s.hand).size,3);
assert(s.hand.every(id=>CARDS[id].units||CARDS[id].build));
assert(!launchDefense(s));assert(rerollDefense(s,deck));assert.equal(s.points,485);assert(rerollDefense(s,deck));assert.equal(s.points,455);
for(let n=0;n<3;n++){assert(chooseDefenseCard(s,s.hand[0]));assert(!launchDefense(s));assert(commitDefenseCard(s,deck));}
assert.equal(s.picks,0);assert(extraDefensePick(s,deck));assert.equal(s.points,355);assert(!extraDefensePick(s,deck));
assert(skipDefensePick(s,deck));assert(launchDefense(s));assert(!rerollDefense(s,deck));assert(!chooseDefenseCard(s,'tank'));
assert.equal(tickDefense(s,10000,{heldTowers:2,enemyTowers:2}),null);
assert.equal(tickDefense(s,1,{heldTowers:3,enemyTowers:1}),null);
assert.deepEqual(tickDefense(s,1,{heldTowers:4,enemyTowers:0}),{prepare:true});assert.equal(s.points,485);
assert.equal(s.wave,1);assert.equal(s.picks,2);assert.equal(s.wins,1);
for(let wave=1;wave<5;wave++){
  drawDefenseHand(s,deck);while(s.picks)assert(skipDefensePick(s,deck));assert(launchDefense(s));
  const result=tickDefense(s,.05,{heldTowers:4,enemyTowers:0});
  assert.deepEqual(result,wave===4?{win:true}:{prepare:true});
}
assert.equal(s.phase,'done');assert.equal(s.completed,5);
const lose=setupDefense();
for(let i=0;i<5;i++){lose.picks=0;assert(launchDefense(lose));assert.deepEqual(tickDefense(lose,1,{heldTowers:0,enemyTowers:4}),i===4?{win:false}:{prepare:true});}
const tie=setupDefense();tie.picks=0;assert(launchDefense(tie));assert.deepEqual(tickDefense(tie,10,{heldTowers:2,enemyTowers:2,bothWithoutGround:true}),{retry:true});assert.equal(tie.completed,0);assert.equal(tie.wave,0);
const home={x:-20,z:0},enemy={x:20,z:0};
assert(inDefenseZone({x:-5,z:0},home,enemy));assert(!inDefenseZone({x:0,z:0},home,enemy));assert(!inDefenseZone({x:5,z:0},home,enemy));assert(inDefenseZone({x:5,z:0},enemy,home));
const polygon=defensePolygon({x0:-40,z0:-20,x1:40,z1:20},home,enemy);assert(polygon.every(p=>p.x<=-1));
for(const type of ['tank','bomber','bunker']){
  const u={type,alive:true,def:TYPES[type],pos:{x:1,y:2,z:3},heading:1,hp:1,fuel:0,ammo:0,attack:{},path:[{}]};
  lockDeployment(u);u.pos={x:5,y:6,z:7};lockDeployment(u);
  assert.deepEqual(u.deployment,{x:1,y:2,z:3,heading:1});assert(resetDeployment(u));assert.equal(u.hp,u.def.hp);assert.equal(u.attack,null);assert.equal(u.path,null);
  if(type==='bomber'){assert.equal(u.fuel,u.def.fuel);assert.equal(u.ammo,u.def.bombs);}
  u.alive=false;u.hp=0;assert(!resetDeployment(u));assert.equal(u.hp,0);
}
const hq={type:'hq',alive:true,def:TYPES.hq,hp:1};lockDeployment(hq);assert(!resetDeployment(hq));assert.equal(hq.hp,1);
const plan=setupDefense();const a={type:'tank',team:'blue',defenseUnit:true,alive:true,pos:{x:-5,y:1,z:5},heading:1};
registerDeployment(plan,a);registerDeployment(plan,a);assert.equal(plan.roster.length,1);assert.equal(missingDeployments(plan,[a]).length,0);
a.alive=false;assert.deepEqual(missingDeployments(plan,[]),plan.roster);
assert.deepEqual(planDefenseTowers(home,enemy,[{x:-20,z:-12},{x:-20,z:12},{x:-20,z:7},{x:-5,z:0}]),[{x:-20,z:-12},{x:-20,z:12}]);
assert.deepEqual(defenseMapOptions({size:84,format:2.2}),{size:60,format:1,landOnly:true,type:'pangaea',split:0});assert.equal(defenseMapOptions({}).size,48);
const mover={team:'blue',pos:{x:0,z:0},def:TYPES.tank},foe={team:'red',type:'soldier',alive:true,pos:{x:3,z:0},def:TYPES.soldier},foeHq={team:'red',type:'hq',alive:true,pos:{x:20,z:0},def:TYPES.hq};
const goals=defenseGoals(mover,[foe,foeHq],[{owner:'red',pos:{x:8,z:0},water:false}],()=>true,()=>false,(a,b)=>a===b);
assert.deepEqual(goals.map(g=>g.kind),['unit','rig']);
const nearer={owner:'red',pos:{x:1,z:0},water:false};assert.equal(defenseGoals(mover,[foe],[nearer],()=>true,()=>false,(a,b)=>a===b)[0].kind,'rig');
for(const type of ['plane','heli'])assert.equal(defenseGoals({...mover,def:TYPES[type]},[],[nearer],()=>true,()=>false,(a,b)=>a===b)[0].kind,'rig');
const rigs=[{owner:'blue',prog:1,pos:{x:-2,z:0}},{owner:'red',prog:1,pos:{x:2,z:0}}];
const unit=(team,type)=>({team,type,alive:true,defenseUnit:true,def:TYPES[type]});
const tank=unit('blue','tank'),airfield={...unit('red','airfield'),defenseUnit:false},heli=unit('blue','heli'),enemyTank=unit('red','tank'),enemyBunker=unit('red','bunker');
const win=(units,reach=()=>true,pending=()=>false)=>defenseUnopposedWinner(units,rigs,['blue','red'],reach,pending);
assert.equal(win([tank,airfield]),'blue');
assert.equal(win([enemyTank]),'red');
assert.equal(win([heli,airfield]),null);
assert.equal(win([tank,enemyBunker]),null);
assert.equal(win([tank,enemyTank]),null);
assert.equal(win([tank,airfield],()=>false),null);
assert.equal(win([tank,airfield],()=>true,t=>t==='red'),null);
assert.equal(win([tank,{...enemyTank,alive:false}]),'blue');
const source=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const hideCode=source.slice(source.indexOf('function defenseHidden('),source.indexOf('let defenseBases'));
const testHide=new Function('defenseState',hideCode+'return defenseHidden;');
assert(testHide(()=>({phase:'prepare'}))({defenseNewEnemy:true}));assert(!testHide(()=>({phase:'prepare'}))({defenseNewEnemy:false}));assert(!testHide(()=>({phase:'battle'}))({defenseNewEnemy:true}));
assert.match(source,/if \(revealAll \|\| defenseState\(\)\)/);
assert.match(source,/u\.shown = !defenseHidden\(u\)/);
assert.match(source,/if\(defenseState\(\)\?\.phase==='prepare'\|\|defenseState\(\)\?\.phase==='done'\)return/);
console.log('Verteidigung: 5 Wellen, Kartenauswahl/Kosten, kein Zeitlimit, Turmsieg/Niederlage, feste Anker, Heilung, Aufstellungszone und verdeckte Verstärkung bestanden.');

for(const biome of ['grassland','desert','winter','forest','urban'])for(const seed of [12345,42,321,789]){
  const r=generateTerrain(labConfig(defenseMapOptions({biome,seed,size:48,format:1})),2);
  assert.equal(r.W,r.D);assert(r.TH.every(h=>h>0));assert(r.WD.every(d=>d===0));const [a,b]=[...r.mapInfo.sites.blue,...r.mapInfo.sites.red];
  const home={x:a[0],z:a[1]},enemy={x:b[0],z:b[1]},p=defenseAllTowers(r,home,enemy);
  assert.equal(p?.length,4,biome+' '+seed);for(const side of [0,1]){const pair=p.filter(v=>v.side===side);assert.equal(pair.length,2);assert(Math.hypot(pair[0].x-pair[1].x,pair[0].z-pair[1].z)>=16);assert(pair.every(v=>inDefenseZone(v,side?enemy:home,side?home:enemy)));}
}
console.log('20 quadratische Karten mit vier erreichbaren Verteidigungstürmen geprüft.');
