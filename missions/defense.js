// Verteidigung: reine Wellen-, Karten- und Aufstellungsregeln. Die Engine erzeugt Modelle.
import {conquest} from './conquest.js';
import {CARDS,TYPES} from '../game-data.js';
import {seeded} from '../math.js';
export const DEFENSE_PICKS=[3,2,3,3,4], EXTRA_COST=100;
const BASE_WAVES=[['soldier','soldier','ifv'],['soldier','tank','tank','atinf'],['tank','ifv','aa','soldier','atinf','tank'],['tank','tank','ifv','aa','arty','soldier','atinf','plane'],['tank','tank','ifv','ifv','aa','arty','mrls','soldier','atinf','heli']];
export const DEFENSE_MAP_SIZE=48;
export function defenseMapOptions(opts={}){return {...opts,landOnly:true,type:'pangaea',split:0,format:1,size:Math.min(60,Math.max(48,Number(opts.size)||DEFENSE_MAP_SIZE))};}
export function setupDefense(opts={}){
  const seed=opts.seed??1, random=seeded(seed+911),stage=opts.stage??5;
  const waves=BASE_WAVES.map((base,i)=>{
    const wave=[...base];const extras=Math.min(5,Math.floor((stage-1)/8));
    for(let j=0;j<extras;j++)wave.push(base[Math.floor(random()*base.length)]);
    if(i>=3&&random()<.5)wave.push('ifv');
    return wave;
  });
  return {id:'defense',version:1,seed,waves,wave:0,phase:'prepare',points:500,picks:DEFENSE_PICKS[0],extra:false,rerolls:0,draw:0,hand:[],selected:null,elapsed:0,completed:0,wins:0,losses:0,roster:[],nextDeployment:0};
}
// Nur die beim vorherigen Wellenstart registrierte Aufstellung ist der KI bekannt.
const counterGroups=[
  {name:'infantry',targets:['soldier','atinf','sniper'],types:['ifv','sniper','tank']},
  {name:'armor',targets:['tank','ifv','engtank','aa','sam'],types:['atinf','heli','tank']},
  {name:'air',targets:['plane','fighter','bomber','heli','drone'],types:['aa','sam','fighter']},
  {name:'rear',targets:['arty','mrls','medtruck','bunker','cannon','flak'],types:['tank','heli','ifv','arty']},
];
export function planDefenseReinforcements(s,team,opponent,home,enemy,width){
  const random=seeded(s.seed+12345+s.wave*113),base=s.waves[s.wave],known=s.roster.filter(r=>r.team===opponent),own=s.roster.filter(r=>r.team===team);
  const dx=home.x-enemy.x,dz=home.z-enemy.z,n=Math.hypot(dx,dz)||1,ax=dx/n,az=dz/n;
  const center={x:(home.x+enemy.x)/2,z:(home.z+enemy.z)/2};
  const lateral=p=>(p.x-center.x)*-az+(p.z-center.z)*ax;
  const lane=p=>Math.max(-1,Math.min(1,Math.round(lateral(p)/(width*.23))));
  const threats=counterGroups.map(g=>({...g,units:known.filter(u=>g.targets.includes(u.type)),coverage:own.filter(u=>g.types.includes(u.type)).length}));
  const selected=[],limit=Math.ceil(base.length*.65),budget=base.reduce((sum,t)=>sum+TYPES[t].cost,0)*1.15;
  let spent=0;
  const cap=type=>type==='sniper'?3:type==='sam'||type==='fighter'||type==='heli'?4:Infinity;
  for(let i=0;i<base.length;i++){
    const original=base[i];let type=original,focus=null;
    if(known.length&&i<limit){
      const ranked=threats.filter(g=>g.units.length).sort((a,b)=>b.units.length/(1+b.coverage)-a.units.length/(1+a.coverage));
      for(const g of ranked){
        const remaining=base.slice(i+1).reduce((sum,t)=>sum+TYPES[t].cost,0);
        const options=g.types.filter(t=>TYPES[t]&&TYPES[t].cost<=TYPES[original].cost*1.6&&spent+TYPES[t].cost+remaining<=budget&&own.filter(u=>u.type===t).length+selected.filter(u=>u.type===t).length<cap(t));
        if(!options.length)continue;
        type=options[Math.floor(random()*options.length)];focus=g;g.coverage++;break;
      }
    }
    const lanes=[-1,0,1],count=(list,l)=>list.filter(u=>lane(u.anchor)===l).length;
    let side;
    if(focus){side=lanes.sort((a,b)=>(count(focus.units,b)/(1+count(own,b)+selected.filter(u=>u.lane===b).length))-(count(focus.units,a)/(1+count(own,a)+selected.filter(u=>u.lane===a).length)))[0];}
    else if(known.length){side=lanes.sort((a,b)=>(count(known,a)+count(own,a)*.5+selected.filter(u=>u.lane===a).length)-(count(known,b)+count(own,b)*.5+selected.filter(u=>u.lane===b).length))[0];}
    else side=lanes[Math.floor(random()*3)];
    // Konter vor der betreffenden Flanke, Artillerie/Flak weiter hinten.
    const rear=['arty','mrls','sam','sniper','aa'].includes(type),across=side*width*.23+(random()-.5)*width*.12,depth=rear?10+random()*Math.min(8,n*.15):3+random()*Math.min(6,n*.15);
    spent+=TYPES[type].cost;selected.push({type,lane:side,x:center.x+ax*depth-az*across,z:center.z+az*depth+ax*across});
  }
  // Auch bei Luftkontern muss die KI Türme einnehmen können.
  if(!selected.some(u=>TYPES[u.type].dom==='ground'&&TYPES[u.type].speed))selected[0].type='soldier';
  return selected;
}
export function isDeploymentCard(id){
  const c=CARDS[id];if(!c)return false;
  if(c.units)return c.units.every(([type])=>['ground','air'].includes(TYPES[type].dom));
  if(c.build&&c.build!=='supplypost'){const d=TYPES[c.build];return d.dom==='ground'&&d.hits.some(k=>k==='ground'||k==='air');}
  return false;
}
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
// Keine Scheinsiege: Eine Seite muss alle noch fehlenden Türme mit lebenden
// Bodentruppen erreichen können, während der Gegner keine Kampfeinheiten mehr hat.
export function defenseUnopposedWinner(units,derricks,teams,canReach,hasPendingAttack=()=>false){
  const active=units.filter(u=>u.alive&&u.defenseUnit);
  for(const team of teams){
    if(active.some(u=>u.team!==team)||teams.some(t=>t!==team&&hasPendingAttack(t)))continue;
    const ground=active.filter(u=>u.team===team&&u.def.dom==='ground'&&!u.def.building&&u.def.speed);
    if(ground.length&&derricks.every(d=>d.owner===team&&d.prog>=1||ground.some(u=>canReach(u,d))))return team;
  }
  return null;
}
// Eine Welle zählt bei vollständiger Eroberung oder nachweislich kampfloser Rest-Eroberung.
export function tickDefense(s,dt,{heldTowers,enemyTowers,bothWithoutGround=false}){
  if(s.phase!=='battle')return null;
  s.elapsed+=dt;
  const won=heldTowers===4,lost=enemyTowers===4;
  if(!won&&!lost){
    if(!bothWithoutGround)return null;
    // Ohne mobile Bodentruppen kann niemand erobern: gleiche Welle erneut aufstellen.
    s.phase='prepare';s.picks=1;s.extra=false;s.rerolls=0;s.hand=[];s.selected=null;s.elapsed=0;
    return {retry:true};
  }
  s.completed++;if(won)s.wins++;else s.losses++;
  if(s.completed===s.waves.length){s.phase='done';return {win:s.wins>s.losses};}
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
// Dauerhafter Aufstellungsplan unabhängig von den im Kampf entfernten Spielobjekten.
export function registerDeployment(s,unit) {
  if(!unit.defenseUnit||unit.type==='hq')return;
  lockDeployment(unit);
  if(unit.defenseId!=null)return;
  unit.defenseId=++s.nextDeployment;
  s.roster.push({id:unit.defenseId,type:unit.type,team:unit.team,anchor:{...unit.deployment}});
}
export function missingDeployments(s,units) {
  const alive=new Set(units.filter(u=>u.alive).map(u=>u.defenseId));
  return s.roster.filter(r=>!alive.has(r.id));
}
// Zwei Türme quer zur Angriffsachse, möglichst symmetrisch neben der Startposition.
export function planDefenseTowers(home,enemy,candidates) {
  const dx=enemy.x-home.x,dz=enemy.z-home.z,n=Math.hypot(dx,dz)||1,tx=-dz/n,tz=dx/n;
  const want=12,valid=candidates.filter(p=>Math.hypot(p.x-home.x,p.z-home.z)>=4);
  const best=[];
  for(const side of [-1,1]){
    const choices=valid.filter(p=>side*((p.x-home.x)*tx+(p.z-home.z)*tz)>=5)
      .map(p=>({p,score:Math.hypot(p.x-home.x-tx*side*want,p.z-home.z-tz*side*want)+(p.forest?3:0)})).sort((a,b)=>a.score-b.score);
    if(!choices.length)return null;
    best.push(choices[0].p);
  }
  return best;
}
// Gemeinsamer Plan für Rastervorschau und echte Spielwelt. Erreichbarkeit über Land.
export function defenseTowerMapPlan(map,home,enemy,connected=null){
  const {N,HALF,TH,WALL,FOREST,BLOCK,BRIDGE,X0,X1,Z0,Z1}=map;
  if(!connected){
    const start=Math.floor(home.z+HALF)*N+Math.floor(home.x+HALF),seen=new Uint8Array(N*N),q=[start];seen[start]=1;
    for(let i=0;i<q.length;i++){const k=q[i],x=k%N,z=Math.floor(k/N);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=x+dx,nz=z+dz,n=nz*N+nx;
        if(nx<X0||nx>=X1||nz<Z0||nz>=Z1||seen[n]||TH[n]<=0||WALL[n]||map.urban?.blocked[n]||Math.abs(TH[n]-TH[k])>.5)continue;
        seen[n]=1;q.push(n);
      }
    }
    connected=k=>!!seen[k];
  }
  const candidates=[];
  for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
    const k=j*N+i,x=i-HALF+.5,z=j-HALF+.5,p={x,z,forest:!!FOREST[k]};
    if(TH[k]<=0||WALL[k]||BLOCK[k]||BRIDGE[k]||Math.hypot(x-home.x,z-home.z)>20||!inDefenseZone(p,home,enemy)||!connected(k))continue;
    candidates.push(p);
  }
  return planDefenseTowers(home,enemy,candidates);
}
// Beide Startseiten nutzen denselben Plan, Türme bleiben in der eigenen Hälfte.
export function defenseAllTowers(map,home,enemy,connected=null){
  const a=defenseTowerMapPlan(map,home,enemy,connected),b=defenseTowerMapPlan(map,enemy,home,connected);
  return a&&b?[...a.map(p=>({...p,side:0})),...b.map(p=>({...p,side:1}))]:null;
}
// Nur tatsächlich erreichbare Ziele darf die Engine übernehmen. Entfernung bestimmt die Reihenfolge.
export function defenseGoals(u,units,derricks,canHit,stowed,allied){
  const d=p=>Math.hypot(u.pos.x-p.x,u.pos.z-p.z);
  const foes=units.filter(f=>f.alive&&!allied(f.team,u.team)&&!['hq','factory','airfield','yard'].includes(f.type)&&!stowed(f)&&canHit(u,f));
  const goals=foes.map(f=>({kind:'unit',pos:f.pos,target:f}));
  if((u.def.dom==='ground'||u.def.dom==='air')&&u.def.speed&&!u.def.building)
    for(const rig of derricks)if(!allied(rig.owner,u.team)&&!rig.water)goals.push({kind:'rig',pos:rig.pos,rig});
  return goals.sort((a,b)=>d(a.pos)-d(b.pos));
}
export function resetDeployment(unit){
  if(!unit.alive||unit.type==='hq'||!unit.deployment)return false;
  unit.hp=unit.def.hp;if(unit.def.fuel)unit.fuel=unit.def.fuel;if(unit.def.bombs)unit.ammo=unit.def.bombs;
  unit.cd=0;unit.cd2=0;unit.cdB=0;unit.magLeft=unit.def.mag?.fire;unit.path=null;unit.attack=null;unit.hunt=null;unit.bomb=null;unit.board=null;unit.carrier=null;unit.wps=[];unit.stillT=0;unit.burnT=0;unit.reloadUntil=0;unit.lastShot=-99;unit.shotT=-99;unit.hitAt=-99;unit.bingo=false;unit.autoRtb=false;unit.riskBomb=false;unit.jaboRun=null;unit.jaboWait=0;unit.defenseAirGoal=null;unit.moving=false;unit.repath=0;unit.heading=unit.deployment.heading;
  return true;
}
export const defense=Object.freeze({id:'defense',version:1,objectiveLabel:'Vier Bohrtürme erobern',setup:setupDefense,startPoints:()=>500,
  capture:conquest.capture,objective:conquest.objective,forecast:()=>null,outcome:()=>null,tick:()=>null,
  hqOutcome:()=>null,
  serialize:s=>JSON.parse(JSON.stringify(s)),restore:s=>({...JSON.parse(JSON.stringify(s)),roster:s.roster??[],nextDeployment:s.nextDeployment??0})});
