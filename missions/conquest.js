// Eroberung: Regeln ohne DOM, Renderer, Kartenstapel oder Karriere.
export const CARD_POINTS = 500;
export const CARD_DRAIN = 1.6;
export const CARD_OVERTIME = 240;
export const RUSH_ZONE = Object.freeze({land:3.5,water:5});

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function towerCounts(derricks) {
  const own={};
  for(const d of derricks)if(d.owner)own[d.owner]=(own[d.owner]||0)+1;
  return own;
}
export function behind(teams,team,own,allied) {
  return Math.max(0,Math.max(0,...Object.keys(teams).filter(o=>!allied(o,team)).map(o=>own[o]||0))-(own[team]||0));
}
export function drainRate(state,team,own,now,allied) {
  const t=state.teams[team];
  return CARD_DRAIN*(t.pointDrain??1)*behind(state.teams,team,own,allied)*(1+Math.max(0,now-CARD_OVERTIME*(state.scale||1))/120);
}
// Dieselbe Verlustrate für Takt und Prognose. Änderungen am Kartenvorrat bleiben in cards.js.
function forecast(state,world,now,gainRate) {
  const own=towerCounts(world.derricks);let result=null;
  for(const [team,t] of Object.entries(state.teams)){
    const net=drainRate(state,team,own,now,world.allied)-gainRate(t);
    if(net<=0||t.pts<=0)continue;
    const seconds=t.pts/net;
    if(!result||seconds<result.seconds)result={team,seconds};
  }
  return result;
}
function outcome(state) {
  for(const [team,t] of Object.entries(state.teams))if(t.pts<=0)return {loser:team};
  return null;
}
function tick(dt,state,world,now) {
  const own=towerCounts(world.derricks);
  for(const [team,t] of Object.entries(state.teams))t.pts=Math.max(0,t.pts-drainRate(state,team,own,now,world.allied)*dt);
  return outcome(state);
}
// Ein Bohrturm: Rückgabe meldet nur Besitzerwechsel; Oberfläche entscheidet über Anzeige und Ton.
function capture(d,dt,world) {
  const R=d.water?RUSH_ZONE.water:RUSH_ZONE.land,n={};
  for(const u of world.units)if(u.alive&&!u.def.building&&!world.stowed(u)&&!u.scoutCard&&(d.water?u.def.dom==='sea':(u.def.dom==='ground'&&!u.afloat)||u.type==='speedboat')&&dist(u.pos,d.pos)<(u.type==='speedboat'?RUSH_ZONE.water:R))n[u.team]=(n[u.team]||0)+(d.water&&u.def.crew?u.def.crew:1);
  const ranked=Object.entries(n).sort((a,b)=>b[1]-a[1]),top=ranked[0],before=d.owner;
  const lead=top&&(!ranked[1]||top[1]>ranked[1][1])?top[0]:null;
  d.fight=!!top&&!lead;
  if(lead){
    const margin=top[1]-(ranked[1]?ranked[1][1]:0),rate=(d.water ? .08 : .2)*Math.min(2,.7+.3*margin)*(world.captureK?.(lead)??1); // Kampfgeist: schneller einnehmen
    if(d.claim&&!world.allied(d.claim,lead)){d.prog=Math.max(0,d.prog-dt*rate);if(!d.prog)d.owner=d.claim=null;}
    else{d.claim??=lead;d.prog=Math.min(1,d.prog+dt*rate);if(d.prog>=1)d.owner=d.claim;}
  }
  return d.owner!==before?{before,owner:d.owner}:null;
}
function objective(team,world) {
  const hq=world.hq;if(!hq)return null;
  const ds=world.derricks.filter(d=>!d.water&&d.owner!==team).sort((a,b)=>dist(a.pos,hq.pos)-dist(b.pos,hq.pos));
  const open=ds.find(d=>!world.secured(team,d))||ds[0];
  if(open)return {x:open.pos.x,z:open.pos.z,rig:open};
  const foe=world.units.find(u=>u.alive&&u.type==='hq'&&!world.allied(u.team,team));
  return foe?{x:foe.pos.x,z:foe.pos.z,hq:foe}:null;
}
// Ein HQ-Verlust bleibt sofort entscheidend, auch zwischen zwei Missionsschritten.
function hqOutcome(world,team,localTeam) {
  const bases=world.units.filter(b=>b.alive&&b.type==='hq');
  if(!bases.some(b=>world.allied(b.team,localTeam)))return {win:false};
  if(bases.every(b=>world.allied(b.team,localTeam)))return {win:true};
  if(!bases.some(b=>world.allied(b.team,team)))return {eliminated:team};
  return null;
}
export const conquest=Object.freeze({
  id:'conquest',version:1,objectiveLabel:'Bohrtürme erobern',
  setup:()=>({id:'conquest',version:1}),
  startPoints:scale=>Math.round(CARD_POINTS*scale/10)*10,
  tick,outcome,capture,objective,forecast,hqOutcome,
  serialize:()=>({id:'conquest',version:1}),
  restore:()=>({id:'conquest',version:1}),
});
