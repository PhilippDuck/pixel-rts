// Flieger umfliegen bekannte Flugabwehr (Rückflug und Anflug), statt quer hindurch.
import assert from 'node:assert/strict';
import {createAircraftSystem,airRoute} from '../../aircraft.js';
import {TYPES} from '../../game-data.js';

// Flak-Gürtel: 12 Stellungen in zwei Reihen quer zwischen Front (x=40) und Heimat (x=0)
const belt=[];
for(let i=0;i<6;i++)for(const x of [18,22])belt.push({x,z:-10+i*4,r:14.5,fireRange:12,dps:9});
const inZone=p=>belt.filter(t=>Math.hypot(p.x-t.x,p.z-t.z)<t.fireRange).length;

const home={alive:true,type:'airfield',pos:{x:0,z:0}};
const runway=()=>({x:0,z:0,dx:1,dz:0,y:0});
const make=(threats)=>createAircraftSystem({
  THREE:{MathUtils:{clamp:(v,a,b)=>Math.max(a,Math.min(b,v))}},
  angDiff:(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a)),hd:(a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z),
  landPoint:()=>[0,0,0],runway,isAI:()=>true,seenBy:()=>true,canHit:()=>false,stowed:()=>false,jaboActive:()=>false,
  rushAirThreats:()=>threats,returnToBase:u=>{u.state='rtb';},tell:()=>{}});
const plane=(over)=>({type:'plane',team:'blue',def:TYPES.plane,pos:{x:40,z:0,y:8},anchor:{x:0,z:0},state:'rtb',wave:true,
  heading:-Math.PI/2,ang:0,roll:0,g:{rotation:{}},hp:40,cd:0,home,...over});

function fly(threats,u,steps,stop){
  const step=make(threats);let exposed=0;
  for(let i=0;i<steps;i++){step(u,.05,[],null,null,false);exposed+=inZone(u.pos)*.05;if(stop(u))break;}
  return exposed;
}
// Rückflug: Anflugpunkt liegt 12 Felder vor der Bahn bei x=-12
const direct=fly([],plane(),2000,u=>u.state!=='rtb');
const routed=plane(),detour=fly(belt,routed,4000,u=>u.state!=='rtb');
assert.notEqual(routed.state,'rtb','Flugzeug kommt trotz Umweg am Flugplatz an');
assert(direct>20,'ohne Wissen fliegt es quer durch den Gürtel: '+direct.toFixed(1));
assert(detour<direct*.15,'Rückflug umfliegt die Flak: '+detour.toFixed(1)+' statt '+direct.toFixed(1)+' Zonen-Sekunden');

// Anflug zum Ziel hinter dem Gürtel (Flugzeug kreist dort, Kreisradius 4,5)
const out=plane({state:'fly',pos:{x:0,z:0,y:8},heading:Math.PI/2,anchor:{x:40,z:0},hp:120});
const goIn=fly(belt,out,3000,u=>Math.hypot(u.pos.x-40,u.pos.z)<6);
assert(Math.hypot(out.pos.x-40,out.pos.z)<6,'Ziel erreicht');
assert(goIn<2,'Anflug umfliegt die Flak: '+goIn.toFixed(1));

// Ohne Flak auf der Linie keine Umwege
assert.equal(airRoute({x:0,z:0},{x:10,z:0},belt.map(t=>({...t,z:t.z+60})),4.2,100).length,1);
console.log(`Umfliegen: Rückflug ${detour.toFixed(1)} statt ${direct.toFixed(1)} Zonen-Sekunden, Anflug ${goIn.toFixed(1)}.`);
