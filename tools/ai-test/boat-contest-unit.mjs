import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../../cards.js',import.meta.url),'utf8');
const code=src.slice(src.indexOf('function boatCapture('),src.indexOf('// Kreuzer sind'));
const rig={owner:null,pos:{x:0,z:0},water:true};
const u={type:'speedboat',pos:{x:-4.5,z:0},def:{dom:'sea'},alive:true},foe={type:'speedboat',pos:{x:4.5,z:0},def:{dom:'sea'},alive:true};
let foes=[foe],calls=[];
const api={dist:(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),derricks:()=>[rig],rigReachable:()=>true,visibleFoes:()=>foes,stowed:()=>false,canHit:()=>true,attackRange:()=>6,shotClear:()=>true,findPathInRange:(u,x,z,r,cost,target)=>{calls.push({x,z,r,target});return [{x:0,y:0}];}};
const capture=new Function('RUSH_ZONE','api','army',code+'return boatCapture;')({water:5},api,()=>[u]);
assert(capture('blue',u,null));assert.equal(calls[0].target,foe);assert(u.path.length);
foe.pos.x=0;assert(capture('blue',u,null));assert.equal(u.path,null);
foes=[];assert(capture('blue',u,null));assert.equal(u.path,null);assert.equal(u.captureRig,rig);
console.log('Schnellboote: gegenüberliegende Eroberungsränder, Annäherung in Feuerreichweite und anschließende Eroberung geprüft.');
// v361: eigener Turm, der gerade eingenommen wird, ist ein Ziel (vor einem weiter entfernten fremden Turm)
{
  const own={owner:'blue',claim:'blue',prog:.6,pos:{x:10,z:0},water:true}, far={owner:'red',pos:{x:20,z:0},water:true}, safe={owner:'blue',claim:'blue',prog:1,pos:{x:2,z:0},water:true};
  const b={type:'speedboat',pos:{x:0,z:0},def:{dom:'sea'},alive:true};
  const api2={...api,derricks:()=>[safe,own,far],visibleFoes:()=>[],findPathInRange:(u,x,z)=>[{x,y:z}]};
  const cap=new Function('RUSH_ZONE','api','army',code+'return boatCapture;')({water:5},api2,()=>[b]);
  assert(cap('blue',b,null)); assert.equal(b.captureRig,own,'bedrohter eigener Turm wird verteidigt');
  own.prog=1; own.fight=true; b.captureRig=null; assert(cap('blue',b,null)); assert.equal(b.captureRig,own,'umkämpfter eigener Turm wird verteidigt');
  own.fight=false; b.captureRig=null; b.path=null; assert(cap('blue',b,null)); assert.equal(b.captureRig,far,'gesicherter eigener Turm wird übersprungen');
  console.log('Schnellboote verteidigen eigene Türme, die gerade eingenommen werden.');
}
