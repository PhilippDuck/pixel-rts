import assert from 'node:assert/strict';
import {setupDefense,planDefenseReinforcements} from '../../missions/defense.js';
import {TYPES} from '../../game-data.js';
const home={x:20,z:0},enemy={x:-20,z:0},width=48;
const groups=[['soldier',['ifv','sniper','tank']],['tank',['atinf','heli','tank']],['plane',['aa','sam','fighter']],['arty',['tank','heli','ifv','arty']]];
for(const [type,counters] of groups){
  const s=setupDefense({seed:42,stage:10});s.wave=2;
  s.roster=Array.from({length:12},(_,i)=>({id:i,team:'blue',type,anchor:{x:-14,z:12}}));
  const before=JSON.stringify(s);
  const plan=planDefenseReinforcements(s,'red','blue',home,enemy,width);
  assert.deepEqual(plan,planDefenseReinforcements(s,'red','blue',home,enemy,width));
  assert.equal(JSON.stringify(s),before);
  assert.equal(plan.length,s.waves[s.wave].length);
  assert(plan.filter(t=>counters.includes(t.type)&&t.lane===1).length>=3,type);
  assert(plan.every(t=>t.x>1));
  assert(plan.some(t=>TYPES[t.type].dom==='ground'&&TYPES[t.type].speed));
  assert(plan.reduce((sum,t)=>sum+TYPES[t.type].cost,0)<=s.waves[s.wave].reduce((sum,t)=>sum+TYPES[t].cost,0)*1.15);
  const mirrored={...s,roster:s.roster.map(r=>({...r,anchor:{...r.anchor,z:-12}}))};
  assert(planDefenseReinforcements(mirrored,'red','blue',home,enemy,width).filter(t=>counters.includes(t.type)&&t.lane===-1).length>=3);
}
console.log('Konter-KI: Infanterie, Panzer, Luft und Artillerie, passende Flanken, Budget, unveränderter historischer Aufstellungsplan und Determinismus bestanden.');
