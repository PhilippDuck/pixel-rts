// Ziele, getrennte Reichweiten, Luftsicht und taktische Flak-Positionen (ohne Browser).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES, MULT, CARD_START, SIGHT } from '../../game-data.js';
import { flakPosition, defensiveFlak, createCardMode } from '../../cards.js';
const s = readFileSync(new URL('../../game.js', import.meta.url),'utf8');
const grab = (a,b) => s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const targetTests = new Function('TYPES','MULT','SIGHT', `
let auto=true;
const hd=(a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z);
const stowed=f=>f.state==='cargo'||f.state==='parked', canHit=(u,f)=>u.def.hits.includes(f.def.dom), seenBy=(u,f)=>!f.hidden, autoCtl=()=>auto;
const shotClear=(u,f)=>!f.blocked;
const HIGH_RANGE=0.7,buff=()=>false,heightEdge=()=>0;
${grab('const baseRangeAgainst =','// Im Baubereich')}
${grab('function counterTier(', '// Rush: beschleunigter Nachschub')}
const unit=(type,x)=>({type,team:'blue',def:TYPES[type],pos:{x,z:0},hp:TYPES[type].hp,alive:true});
const eq=(a,b,msg)=>{if(a!==b)throw Error(msg+' '+a+'!=='+b)};
const aa=unit('aa',0),tank=unit('tank',2),plane=unit('plane',11),drone=unit('drone',8.3);
plane.team=tank.team=drone.team='red';
aa.attack=tank;eq(selectFireTarget(aa,[tank]),null,'Flak trifft keine Bodenziele (seit v344)');
eq(selectFireTarget(aa,[tank,plane]),plane,'Luftziel verdrängt aktives Bodenziel');
plane.pos.x=12.01;eq(selectFireTarget(aa,[tank,plane]),null,'Außer Reichweite');
plane.pos.x=11;plane.hidden=true;eq(selectFireTarget(aa,[tank,plane]),null,'Kein Schuss auf unsichtbaren Feind');
plane.hidden=false;plane.blocked=true;eq(selectFireTarget(aa,[tank,plane]),null,'Blockierte Schusslinie');plane.blocked=false;eq(selectFireTarget(aa,[tank,drone]),drone,'Drohne ebenfalls Luftziel');
eq(effRange(aa,tank),8,'Bodenreichweite');
eq(effRange(aa,plane),12,'Luftreichweite');if(Math.abs(effRange(aa,drone)-8.4)>1e-8)throw Error('Hochflug');
auto=false;eq(selectFireTarget(aa,[tank,plane]),plane,'Bodenbefehl ignoriert, Luftziel bleibt');
aa.attack=null;eq(selectFireTarget(aa,[tank,plane]),plane,'Automatisches Feuer ohne Befehl');
auto=true;
const ownTank=unit('tank',0), enemyTank=unit('tank',1), infantry=unit('soldier',6), aaEnemy=unit('aa',2);
ownTank.attack=enemyTank;eq(selectFireTarget(ownTank,[enemyTank,infantry]),infantry,'Panzer priorisiert Infanterie');
ownTank.attack=aaEnemy;eq(selectFireTarget(ownTank,[aaEnemy,infantry]),infantry,'Stärkster Konter verdrängt schwächeren');
const at=unit('atinf',0);at.attack=infantry;eq(selectFireTarget(at,[infantry,enemyTank]),enemyTank,'Panzerjäger priorisiert Panzer');
const jet=unit('fighter',0), bomber=unit('bomber',5), fighter=unit('fighter',1);
jet.attack=fighter;eq(selectFireTarget(jet,[fighter,bomber]),bomber,'Jet priorisiert Bomber');
const art=unit('arty',0);art.attack=enemyTank;eq(selectFireTarget(art,[enemyTank]),null,'Mindestreichweite');
return 'Konterwechsel, Flugabwehrreichweite, Hochflug, manuelle Befehle bestanden';
`);
console.log(targetTests(TYPES,MULT,SIGHT));

const mk=(type,x,z=0,team='blue')=>({type,team,def:TYPES[type],pos:{x,z},hp:TYPES[type].hp,alive:true});
const flak=mk('aa',0), tank=mk('tank',5), infantry=mk('soldier',6,0,'red'), obj={x:30,z:0};
const compAt=()=>0;
assert.equal(flakPosition(flak,[flak,tank],[],obj,'advance',compAt).goal.x,1);
assert(flakPosition(flak,[flak],[infantry],obj,'advance',compAt).goal.x<0);
assert.equal(flakPosition(flak,[flak,tank],[infantry],obj,'assault',compAt),null);
assert.equal(flakPosition(flak,[flak,tank],[],obj,'hold',compAt),null);
assert(flakPosition(flak,[flak],[infantry],obj,'hold',compAt));
assert.equal(flakPosition(flak,[flak],[],obj,'advance',compAt),null);
assert.equal(flakPosition(flak,[flak,tank],[],obj,'advance',(x)=>x>3?1:0),null);
assert(defensiveFlak(mk('sam',0),'advance'));
assert(!defensiveFlak(tank,'advance'));
console.log('Deckung, Ausweichen, Großangriff, Halten, Landweg und Raketen-Flak bestanden');

// Echter Rush-Tick: das defensive Ziel muss den Bewegungspfad setzen; beim Angriff wird es verworfen.
const hq=mk('hq',-20), enemyHQ=mk('hq',30,0,'red');
let units=[hq,enemyHQ,flak,tank,infantry], now=50, visible=[];
flak.pos.x=8; flak.path=null; flak.attack=null;
const rig={pos:{x:20,z:0},water:false,owner:null};
const api={units:()=>units,derricks:()=>[rig],human:()=>true,allied:(a,b)=>a===b,stowed:()=>false,
  rnd:()=>0.5,now:()=>now,dist:(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),seenFoes:()=>[],seenTypes:()=>({}),visibleFoes:()=>visible,
  compAt,over:()=>false,canHit:()=>true,attackRange:()=>8,findPathInRange:(u,x,z)=>[{x,y:z}],findPath:(u,x,z)=>[{x,y:z}],goalTiles:()=>new Map(),
};
const mode=createCardMode(api);mode.start(['blue','red'],{blue:CARD_START,red:CARD_START});
for(const team of ['blue','red'])mode.team(team).nextT=Infinity;
mode.tick(1,now);assert(flak.supporting);assert(flak.path.at(-1).x<tank.pos.x);
units=units.filter(u=>u!==tank);visible=[infantry];mode.state().frontT=0;mode.tick(1,++now);
assert(flak.supporting&&flak.path.at(-1).x>flak.pos.x); // Feind links, also nach rechts ausweichen.
mode.setStance('blue','assault',++now);mode.tick(1,now);assert(!flak.supporting);
console.log('Rush-Frontlogik: Flak wechselt Bewegungspfad und Angriff deaktiviert Deckung.');

// Echte Luftaufklärung: Luftfahrzeuge weiter sehen, Boden- und Geländesicht nicht vergrößern.
const sightTest=new Function('TYPES','SIGHT',`
const cardMode=false,jamLimit=()=>Infinity;
const defenseHidden=()=>false;
const barrierHit=()=>null, raised=p=>p, airRuns=[], urban=null;
const N=60, HALF=30, IC=6, simTime=10, derricks=[], stowed=()=>false, players={blue:{side:1},red:{side:2}};
const buoyed=()=>false, stealthLimit=()=>Infinity, inCover=()=>false, FOREST=[], tileAt=()=>0, COVER_SIGHT=3;
const make=(type,team,x)=>({type,team,def:TYPES[type],alive:true,pos:{x,z:0}});
const aa=make('aa','blue',0), air=make('plane','red',11), tank=make('tank','red',11);
const units=[aa,air,tank];
${grab('function teamEyes(', '// U-Boote sind getaucht')}
${grab('function senseTeam(', 'function setupMatch(')}
const mem={RC:10,exploredAt:new Float32Array(100).fill(-1),visible:new Set(),seen:new Map(),towers:new Map()};
senseTeam(1,mem);
if(!mem.visible.has(air)||mem.visible.has(tank))throw Error('Luftsicht muss separat bleiben');
return 'Luftsicht getrennt von Bodensicht bestanden';
`);
console.log(sightTest(TYPES,SIGHT));

// Flug-KI auch in der Demo bzw. bei Basisverteidigung ausführen, nicht nur Syntax prüfen.
const { createAircraftSystem } = await import('../../aircraft.js');
const airStep=createAircraftSystem({
  THREE:{MathUtils:{clamp:(v,lo,hi)=>Math.max(lo,Math.min(hi,v))}},angDiff:(a,b)=>b-a,
  hd:(a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z),
  isAI:()=>true,seenBy:()=>true,canHit:(a,b)=>a.def.hits.includes(b.def.dom),stowed:()=>false,
  counterTier:(a,b)=>MULT[a.type]?.[b.type]??1,
});
const jet=mk('fighter',0), bomber=mk('bomber',5,0,'red'), fighter=mk('fighter',1,0,'red');
Object.assign(jet,{state:'fly',wave:true,heading:0,ang:0,roll:0,g:{rotation:{}},anchor:{x:0,z:0}});
jet.pos.y=8;
airStep(jet,0.05,[fighter,bomber],hq,enemyHQ,false);assert.equal(jet.attack,bomber);
jet.wave=false;airStep(jet,0.05,[fighter,bomber],hq,enemyHQ,false);assert.equal(jet.attack,bomber);
jet.wave=true;airStep(jet,0.05,[enemyHQ,infantry],hq,enemyHQ,true);
console.log('Flug-KI: Einsatz, Basisverteidigung und Demo bestanden.');
