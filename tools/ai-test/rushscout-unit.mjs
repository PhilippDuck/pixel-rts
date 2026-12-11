import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scoutRun,airRunPosition} from '../../aircraft.js';
import {createCardMode} from '../../cards.js';
import {TYPES,SIGHT} from '../../game-data.js';
for(const [w,d] of [[84,36],[120,54],[180,84]]) for(const dir of [-1,1]){
  const run=scoutRun('blue',3,{x:-w/3*dir},{x:w/3*dir},w,d);
  assert.equal(run.dx,dir);
  assert(airRunPosition(run,run.start).x*dir < -w/2);
  assert(airRunPosition(run,run.end).x*dir > w/2);
  assert(run.speed>TYPES.drone.speed && run.end-run.start<15);
  assert(Number.isInteger(run.sight));
  const eyes=[];
  for(let t=run.start;t<run.end;t+=.4) eyes.push(airRunPosition(run,t));
  for(let x=-w/2+.5;x<w/2;x++) for(let z=-d/2+.5;z<d/2;z++)
    assert(eyes.some(p=>Math.hypot(x-p.x,z-p.z)<=run.sight),'Kachel nicht erkundet');
  assert.deepEqual(airRunPosition(JSON.parse(JSON.stringify(run)),run.pass),{x:0,z:0});
}
const bases=['blue','red'].map((team,i)=>({team,type:'hq',alive:true,def:TYPES.hq,pos:{x:i?30:-30,z:0}}));
const runs=[];
const cards=createCardMode({units:()=>bases,allied:(a,b)=>a===b,human:()=>true,rnd:()=>.5,derricks:()=>[],spawn:()=>{throw Error('Erkunden darf keine Einheit erzeugen');},scoutFlight:(team,t,hq,foe)=>{const r=scoutRun(team,t,hq,foe,84,36);runs.push(r);return r;}});
cards.start(['blue','red'],{blue:['scout'],red:['scout']});
// v325: Erkunden liegt als Einsatz auf der Leiste, nicht im Stapel
assert.deepEqual(cards.team('blue').gear.map(g=>g.id),['scout']);assert(!cards.team('blue').pile.includes('scout'));
assert.equal(cards.useGear('blue',0,3),null);cards.team('blue').gear[0].c=1;
assert.deepEqual(cards.useGear('blue',0,3),{id:'scout',order:true,gear:true});assert.equal(cards.team('blue').gear[0].c,0);
assert.equal(runs.length,1);assert.equal(cards.army('blue').length,0);
const source=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const eyeCode=source.slice(source.indexOf('function teamEyes('),source.indexOf('// U-Boote sind getaucht'));
const getEyes=new Function('SIGHT','airRunPosition','airRuns','TYPES',`
const cardMode=false,jamLimit=()=>Infinity; // v316: besondere Türme (Raketeneinschlag, Störsender) nur im Rush
const units=[], derricks=[], players={blue:{side:1},red:{side:2}},simTime=5;
${eyeCode}
return [teamEyes(1),teamEyes(2)];
`);
const [own,enemy]=getEyes(SIGHT,airRunPosition,runs,TYPES);
assert.equal(own.length,1);assert.equal(own[0].pos.y,TYPES.drone.alt);assert.equal(own[0].range,runs[0].sight);assert.equal(enemy.length,0);
assert.match(source,/if \(simTime < airRuns\[i\]\.end\) continue;\s*removeAirMesh\(airRuns\[i\]\); airRuns\.splice\(i, 1\)/);
assert.match(source,/runs: \[\.\.\.airRuns\]/);
console.log('Erkunden: Kartenaktion, beide Richtungen, vollständige Geländeabdeckung, Teamsicht, Flugende und speicherbare Route geprüft.');
