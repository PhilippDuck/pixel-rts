// Verteidigung: reine Wellen-, Karten- und Aufstellungsregeln. Die Engine erzeugt Modelle.
import {conquest} from './conquest.js';
import {CARDS,TYPES} from '../game-data.js';
import {seeded} from '../math.js';
export const DEFENSE_PICKS=[3,2,3,3,4], WAVE_TIME=75, EXTRA_COST=100;
const BASE_WAVES=[['soldier','soldier','ifv'],['soldier','tank','tank','atinf'],['tank','ifv','aa','soldier','atinf','tank'],['tank','tank','ifv','aa','arty','soldier','atinf','plane'],['tank','tank','ifv','ifv','aa','arty','mrls','soldier','atinf','heli']];
export function setupDefense(opts={}){
  const seed=opts.seed??1, random=seeded(seed+911),stage=opts.stage??5;
  const waves=BASE_WAVES.map((base,i)=>{
    const wave=[...base];const extras=Math.min(5,Math.floor((stage-1)/8));
    for(let j=0;j<extras;j++)wave.push(base[Math.floor(random()*base.length)]);
    if(i>=3&&random()<.5)wave.push('ifv');
    return wave;
  });
  return {id:'defense',version:1,seed,waves,wave:0,phase:'prepare',points:500,picks:DEFENSE_PICKS[0],extra:false,rerolls:0,draw:0,hand:[],selected:null,elapsed:0,completed:0};
}
export const isDeploymentCard=id=>!!(CARDS[id]?.units||CARDS[id]?.build)&&CARDS[id]?.build!=='supplypost';
export function drawDefenseHand(s,deck,usable=()=>true){
  const pool=deck.filter(id=>isDeploymentCard(id)&&usable(id));
  const random=seeded(s.seed+137*s.wave+7919*(++s.draw));
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  // Aus mindestens drei verfügbaren Karten immer drei verschiedene anbieten.
  s.hand=[...new Set(pool)].slice(0,3);s.selected=null;
}
export const defenseRerollCost=s=>15*2**s.rerolls;
export function rerollDefense(s,deck,usable){
  const cost=defenseRerollCost(s);
  if(s.phase!=='prepare'||s.picks<=0||s.points<cost||!s.hand.length)return false;
  s.points-=cost;s.rerolls++;drawDefenseHand(s,deck,usable);return true;
}
export function extraDefensePick(s,deck,usable){
  if(s.phase!=='prepare'||s.picks>0||s.extra||s.points<EXTRA_COST)return false;
  if(!deck.some(id=>isDeploymentCard(id)&&(!usable||usable(id))))return false;
  s.points-=EXTRA_COST;s.extra=true;s.picks=1;s.rerolls=0;drawDefenseHand(s,deck,usable);return true;
}
export function chooseDefenseCard(s,id){
  if(s.phase!=='prepare'||s.picks<=0||!s.hand.includes(id))return false;
  s.selected=s.selected===id?null:id;return true;
}
export function commitDefenseCard(s,deck,usable){
  if(s.phase!=='prepare'||s.picks<=0||!s.hand.includes(s.selected))return false;
  s.picks--;s.rerolls=0;s.selected=null;s.hand=[];
  if(s.picks>0)drawDefenseHand(s,deck,usable);
  return true;
}
export function skipDefensePick(s,deck,usable){
  if(s.phase!=='prepare'||s.picks<=0||s.selected)return false;
  s.picks--;s.rerolls=0;s.hand=[];
  if(s.picks>0)drawDefenseHand(s,deck,usable);
  return true;
}
export function launchDefense(s){
  if(s.phase!=='prepare'||s.selected||(s.picks>0&&s.hand.length))return false;
  s.phase='battle';s.elapsed=0;s.hand=[];s.picks=0;return true;
}
export function tickDefense(s,dt,{enemyCount,heldTowers,hqAlive}){
  if(s.phase!=='battle')return null;
  if(!hqAlive){s.phase='done';return {win:false};}
  s.elapsed+=dt;
  if(enemyCount>0&&s.elapsed<WAVE_TIME)return null;
  s.completed++;
  if(s.completed===s.waves.length){s.phase='done';return {win:true};}
  s.points+=50+20*heldTowers;s.wave++;s.phase='prepare';s.picks=DEFENSE_PICKS[s.wave];s.extra=false;s.rerolls=0;s.selected=null;s.hand=[];s.elapsed=0;
  return {prepare:true};
}
// Halbebene zum eigenen HQ, mit kleinem Abstand zur Mittellinie.
export function inDefenseZone(p,home,other){
  const dx=other.x-home.x,dz=other.z-home.z,len=Math.hypot(dx,dz)||1;
  return ((p.x-home.x)*dx+(p.z-home.z)*dz)/len<=len/2-1;
}
export function defensePolygon(bounds,home,other){
  const dx=other.x-home.x,dz=other.z-home.z,len=Math.hypot(dx,dz)||1;
  const side=p=>((p.x-home.x)*dx+(p.z-home.z)*dz)/len-len/2+1;
  const poly=[{x:bounds.x0,z:bounds.z0},{x:bounds.x1,z:bounds.z0},{x:bounds.x1,z:bounds.z1},{x:bounds.x0,z:bounds.z1}],out=[];
  for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],fa=side(a),fb=side(b);
    if(fa<=0)out.push(a);if((fa<=0)!==(fb<=0)){const t=fa/(fa-fb);out.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});}}
  return out;
}
// Aufstellungsanker wird nur einmal festgelegt. HQs werden absichtlich nicht geheilt.
export function lockDeployment(unit){
  if(unit.deployment||unit.type==='hq')return;
  unit.deployment={x:unit.pos.x,y:unit.pos.y,z:unit.pos.z,heading:unit.heading};
}
export function resetDeployment(unit){
  if(!unit.alive||unit.type==='hq'||!unit.deployment)return false;
  unit.hp=unit.def.hp;if(unit.def.fuel)unit.fuel=unit.def.fuel;if(unit.def.bombs)unit.ammo=unit.def.bombs;
  unit.cd=0;unit.cd2=0;unit.cdB=0;unit.magLeft=unit.def.mag?.fire;unit.path=null;unit.attack=null;unit.hunt=null;unit.bomb=null;unit.board=null;unit.carrier=null;unit.wps=[];unit.stillT=0;unit.burnT=0;unit.reloadUntil=0;unit.lastShot=-99;unit.shotT=-99;unit.hitAt=-99;unit.bingo=false;unit.autoRtb=false;unit.riskBomb=false;unit.moving=false;unit.repath=0;unit.heading=unit.deployment.heading;
  return true;
}
export const defense=Object.freeze({id:'defense',version:1,objectiveLabel:'Fünf Angriffswellen abwehren',setup:setupDefense,startPoints:()=>500,
  capture:conquest.capture,objective:conquest.objective,forecast:()=>null,outcome:()=>null,tick:()=>null,
  hqOutcome:(world,team,local)=>world.units.some(u=>u.alive&&u.type==='hq'&&world.allied(u.team,local))?null:{win:false},
  serialize:s=>JSON.parse(JSON.stringify(s)),restore:s=>JSON.parse(JSON.stringify(s))});
