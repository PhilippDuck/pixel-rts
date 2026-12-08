import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAircraftSystem,planJaboPass} from '../../aircraft.js';
import {TYPES} from '../../game-data.js';
const enemy=(type,x,z=0)=>({type,team:'red',def:TYPES[type],pos:{x,z,y:0},alive:true});
const cruiser=enemy('cruiser',20),soldier=enemy('soldier',17),tank=enemy('tank',23,4);
const create=()=>({type:'plane',team:'blue',def:TYPES.plane,pos:{x:0,z:0,y:8},anchor:{x:20,z:0},state:'fly',wave:true,heading:Math.PI/2,ang:0,roll:0,g:{rotation:{}},hp:120,cd:0});
const flak={x:20,z:4,r:12,fireRange:10,dps:10};
assert(planJaboPass(create(),cruiser,[flak]),'einzelne Flak darf riskiert werden');
assert(!planJaboPass(create(),cruiser,[{...flak,dps:30},{...flak,x:19,dps:30},{...flak,z:-3,dps:30}]),'massive Flak blockiert Anflug');
const src=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const selectCode=src.slice(src.indexOf('function selectFireTarget'),src.indexOf('function focusScore'));
const fireTarget=new Function('hd','stowed','canHit','seenBy','effRange','shotClear','autoCtl','counterTier','focusScore',selectCode+'return selectFireTarget;')(
  (a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z),()=>false,(a,b)=>a.def.hits.includes(b.def.dom),()=>true,u=>u.def.range,()=>true,()=>true,()=>0,()=>0);
const makeStep=threats=>createAircraftSystem({THREE:{MathUtils:{clamp:(v,a,b)=>Math.max(a,Math.min(b,v))}},angDiff:(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a)),hd:(a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z),isAI:()=>true,seenBy:()=>true,canHit:(a,b)=>a.def.hits.includes(b.def.dom),stowed:()=>false,jaboActive:()=>true,rushAirThreats:()=>threats,returnToBase:u=>{u.state='rtb';},tell:()=>{}});
for(const threats of [[flak]]){
  const u=create(),step=makeStep(threats),foes=[soldier,cruiser,tank];let shotCount=0,exitSeen=false,approach=false,strike=false;
  for(let i=0;i<600;i++){
    const t=i*.05;u.cd-=.05;
    const target=fireTarget(u,foes);
    if(u.jaboControlled&&target&&u.cd<=0){assert.equal(target,cruiser);u.shotT=t;u.cd=1;shotCount++;}
    step(u,.05,foes,null,null,false);
    if(u.jaboRun?.phase==='approach'){approach=true;assert.equal(u.jaboRun.target,cruiser);}
    if(u.jaboRun?.phase==='strike')strike=true;
    if(u.jaboRun?.phase==='exit'){exitSeen=true;assert.equal(fireTarget(u,foes),null);}
    if(exitSeen&&!u.jaboRun)break;
  }
  assert(approach&&strike&&exitSeen&&shotCount>=1,'kompletter Angriffsflug, Schuss und Abdrehen');
}
// Ohne Flak dauerhaft im Wirkungsbereich bleiben und nicht nach zwei Schüssen abdampfen.
const sustained=create(),stepSafe=makeStep([]);let shots=0,nearShots=0;
for(let i=0;i<600;i++){
  sustained.cd-=.05;const t=fireTarget(sustained,[tank]);
  if(sustained.jaboControlled&&t&&sustained.cd<=0){sustained.shotT=i*.05;sustained.cd=1;shots++;if(i>200)nearShots++;}
  stepSafe(sustained,.05,[tank],null,null,false);
  assert.equal(sustained.jaboRun?.phase,'sustain');
}
assert(shots>=18&&nearShots>=16,'Dauerangriff nutzt regulären Feuertakt: '+shots+'/'+nearShots);
makeStep([flak])(sustained,.05,[tank],null,null,false);assert.notEqual(sustained.jaboRun?.phase,'sustain');
const blocked=create(),fallback=enemy('tank',-12),heavy=[{...flak,dps:30},{...flak,x:19,dps:30},{...flak,z:-3,dps:30}];
makeStep(heavy)(blocked,.05,[cruiser,fallback],null,null,false);assert.equal(blocked.jaboRun?.target,fallback);
const defended=create();defended.defenseUnit=true;defended.defenseAirGoal=null;
makeStep([])(defended,.05,[cruiser],null,null,false);assert(!defended.jaboRun);
const damaged=create();damaged.hp=30;damaged.home={alive:true,pos:{x:0,z:0}};makeStep([])(damaged,.05,[cruiser],null,null,false);assert.equal(damaged.state,'rtb');
console.log('Jagdbomber: Zielpriorität, Anflug, Feuerstoß, Abdrehen, Einzel-Flak, massive Flugabwehr und Notrückflug geprüft.');
