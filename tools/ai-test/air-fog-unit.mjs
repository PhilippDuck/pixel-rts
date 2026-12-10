import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TYPES,SIGHT} from '../../game-data.js';
const src=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const grab=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const sense=new Function('TYPES','SIGHT',`
const cardMode=false,jamLimit=()=>Infinity; // v316: besondere Türme (Raketeneinschlag, Störsender) nur im Rush
const demo=false,mode='game',revealAll=false,defenseState=()=>null,defenseHidden=()=>false,ME='blue';
const barrierHit=()=>null,raised=p=>p,airRuns=[],urban=null;
const N=60,HALF=30,IC=6,simTime=10,derricks=[],stowed=()=>false,players={blue:{side:1},red:{side:2}},memories={};
const buoyed=()=>false,stealthLimit=()=>Infinity,inCover=()=>false,FOREST=[],tileAt=()=>0,COVER_SIGHT=3;
const make=(type,team,x)=>({type,team,def:TYPES[type],alive:true,pos:{x,z:0,y:type==='plane'?8:1}});
const aa=make('aa','blue',25),air=make('plane','red',36),tank=make('tank','red',36),far=make('plane','red',38);
const units=[aa,air,tank,far];
${grab('function teamEyes(', '// U-Boote sind getaucht')}
${grab('function senseTeam(', 'function setupMatch(')}
const mem=memories[1]={RC:10,exploredAt:new Float32Array(100).fill(-1),visible:new Set(),seen:new Map(),towers:new Map()};
senseTeam(1,mem);
return {air:mem.visible.has(air),ground:mem.visible.has(tank),far:mem.visible.has(far),run:airVisibleAt(air.pos),farRun:airVisibleAt(far.pos),groundRange:teamEyes(1)[0].range,airRange:teamEyes(1)[0].airRange};
`);
assert.deepEqual(sense(TYPES,SIGHT),{air:true,ground:false,far:false,run:true,farRun:false,groundRange:7,airRange:12});
const mask=new Function('assert',`
const AIR_FOG_LAYER=2,normalMat={},airNormalMat={},scene={overrideMaterial:normalMat},post={uniforms:{uFogOn:{value:1}}};
const cam={layers:{mask:1,set(n){this.mask=1<<n;}}};
const units=[{alive:true,def:{dom:'air'},g:{visible:true}}],airRuns=[],airMeshes=new Map();
let calls=0;const renderer={autoClear:true,render(s,c){calls++;assert.equal(c.layers.mask,4);assert.equal(this.autoClear,false);assert.equal(s.overrideMaterial,airNormalMat);}};
${grab('function renderAirFogMask()', 'const post =')}
renderAirFogMask();assert.equal(calls,1);assert.equal(cam.layers.mask,1);assert.equal(renderer.autoClear,true);assert.equal(scene.overrideMaterial,normalMat);
units[0].g.visible=false;renderAirFogMask();assert.equal(calls,1);
units[0].g.visible=true;post.uniforms.uFogOn.value=0;renderAirFogMask();assert.equal(calls,1);
`);
mask(assert);
assert.match(src,/uFogOn > \.5 && texture2D\(tNormal, c \/ uSize\)\.a > \.75/);
assert.match(src,/opacity:\.25,transparent:true,blending:THREE\.NoBlending,depthWrite:false/);
assert.match(src,/if\(def\.dom==='air'\)markAirFog\(g\)/);
assert.match(src,/g\.visible = allied\(run\.team, ME\) \|\| airVisibleAt\(g\.position\)/);
console.log('Luftnebel: Flugkontakt außerhalb der Karte, Flak-Luftsicht ohne Bodensicht, versteckte Kontakte, Maskenpass und Wiederherstellung des Renderzustands geprüft.');
