import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CARDS,CARD_UNLOCKS,FIELD_CARDS,PION,TYPES} from '../../game-data.js';
import {isDeploymentCard} from '../../missions/defense.js';
const src=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
for(const id of Object.keys(FIELD_CARDS)){assert(CARD_UNLOCKS.includes(id));assert.equal(CARDS[id].aim,'line');assert(!isDeploymentCard(id));}
const code=src.slice(src.indexOf('function fieldAvailable('),src.indexOf('function lineStrike('));
const run=new Function('assert','FIELD_CARDS','PION','TYPES',`
const N=30,TH=new Float32Array(N*N).fill(1),WD=new Uint8Array(N*N),WALL=new Uint8Array(N*N),BLOCK=WALL.slice(),BRIDGE=WALL.slice(),TRAP=WALL.slice(),FOREST=WALL.slice(),WRECK=WALL.slice();
const tileAt=(x,z)=>x<0||z<0||x>=N||z>=N?-1:Math.floor(z)*N+Math.floor(x),tileXZ=k=>[k%N+.5,Math.floor(k/N)+.5];
const players={blue:{side:1},red:{side:2}},memories={1:{omni:false},2:{omni:false}},derricks=[],units=[],mines=[],traps=[];
let sight=50,graphicsDirty=false,shadowDirty=false;
const teamEyes=()=>[{pos:{x:5,z:5},range:sight}],allied=(a,b)=>a===b,stowed=()=>false,teamCount=(l,t)=>l.filter(o=>o.team===t&&!o.dead).length,repathThrough=()=>{};
const placeTrap=(team,k,built,cardPlaced)=>{traps.push({team,k,built,cardPlaced,hp:120,g:{position:{x:tileXZ(k)[0],z:tileXZ(k)[1]}}});TRAP[k]=1;};
const placeMine=(team,x,z,sea,cardPlaced)=>mines.push({team,x,z,sea,cardPlaced,seen:new Set([players[team].side])});
const removeTrap=t=>{t.dead=true;TRAP[t.k]=0;traps.splice(traps.indexOf(t),1);},removeMine=m=>mines.splice(mines.indexOf(m),1),reachNear=()=>[];
${code}
const a={x:4.5,z:4.5},b={x:12.5,z:4.5};
assert.equal(fieldPlan('blue','trapline',a,b).length,9);
assert(!fieldAvailable('blue','seamines'));
WALL[tileAt(8,4)]=1;assert.equal(fieldPlan('blue','trapline',a,b).length,8);assert(!fieldPlan('blue','trapline',a,b).includes(tileAt(8,4)));WALL[tileAt(8,4)]=0;
sight=2;assert(fieldPlan('blue','trapline',a,b).every(k=>Math.hypot(tileXZ(k)[0]-5,tileXZ(k)[1]-5)<=2));sight=.1;assert(!fieldPlan('blue','trapline',a,b));sight=50;
assert(placeField('blue','trapline',a,b));assert.equal(traps.length,9);assert(TRAP[tileAt(8,4)]);
assert(!placeField('blue','trapline',a,b));assert(fieldPlan('blue','minefield',a,b).every(k=>!TRAP[k]));
damageFieldWorks(8.5,4.5,1,130);assert(!TRAP[tileAt(8,4)]);
const c={x:4.5,z:10.5},d={x:12.5,z:10.5};
units.push({alive:true,def:TYPES.tank,pos:{x:8.5,z:10.5}});assert(!fieldPlan('blue','minefield',c,d).includes(tileAt(8.5,10.5)));assert.equal(fieldPlan('blue','minefield',c,d).length,5);units.pop();
// immer volle Anzahl: lange Linie gestreut, kurze Linie und Tippen engmaschig um die Linie
const spread=ks=>{const xs=ks.map(k=>tileXZ(k)[0]);return Math.max(...xs)-Math.min(...xs);};
const longP=fieldPlan('blue','minefield',c,d),shortP=fieldPlan('blue','minefield',c,{x:6.5,z:10.5}),tapP=fieldPlan('blue','minefield',c,c);
assert.equal(longP.length,5);assert.equal(shortP.length,5);assert.equal(tapP.length,5);assert.equal(new Set(tapP).size,5);
assert.equal(spread(longP),8);assert(spread(shortP)<=4);assert(tapP.every(k=>Math.hypot(tileXZ(k)[0]-c.x,tileXZ(k)[1]-c.z)<=2.3));
assert(placeField('blue','minefield',c,d));assert.equal(mines.length,5);assert(mines.every(m=>m.cardPlaced&&!m.sea));
// Keine Obergrenze mehr für Minen (v355): auch die dritte Verlegung bekommt die volle Zahl
assert(placeField('blue','minefield',{x:4.5,z:14.5},{x:12.5,z:14.5}));assert.equal(fieldPlan('blue','minefield',{x:4.5,z:17.5},{x:12.5,z:17.5}).length,5);
for(let k=20*N;k<N*N;k++){TH[k]=-1;WD[k]=3;}
assert(placeField('blue','seamines',{x:5.5,z:22.5},{x:13.5,z:22.5}));assert.equal(mines.filter(m=>m.sea).length,5);
assert(!placeField('blue','seamines',c,d));assert(!placeField('blue','minefield',{x:5,z:24},{x:9,z:24}));
const eng={team:'red',pos:{x:4.5,z:4.5}};assert(clearField(eng));assert.equal(eng.jobs[0].kind,'clear');
`);
run(assert,FIELD_CARDS,PION,TYPES);
assert.match(src,/m\.cardPlaced\?180:o\.def\.hp \* 2/);
assert.match(src,/cardPlaced:!!m\.cardPlaced/);
assert.match(src,/placeTrap\(d\.team, d\.k, d\.built,!!d\.cardPlaced,d\.hp\?\?120\)/);
console.log('Geländekarten: Linienlänge, Begrenzung, falsches Gelände, Sicht, belegte Felder, ungültige Felder übersprungen, volle Anzahl gestreut bzw. engmaschig, Obergrenze kürzt, Sprengschaden, Pionierräumung und Speichervertrag geprüft.');

const mineCode=src.slice(src.indexOf('function updateMines()'),src.indexOf('// ---- Panzersperren'));
const mineDamage=new Function('assert','PION','TYPES',`
const cardMode=true,ME='blue',players={blue:{side:1},red:{side:2}},controllers={},simTime=1,revealAll=false;
const allied=(a,b)=>a===b,visibleAt=()=>false,surfAt=()=>0,boom=()=>{},sfxBoom=()=>{},updateMembers=()=>{},kill=u=>u.alive=false,THREE={Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z})}setY(y){this.y=y;return this;}}};
const unit=(type,team,x)=>({type,team,def:TYPES[type],pos:{x,z:0},alive:true,hp:TYPES[type].hp,state:'fly'});
const sub=unit('sub','red',0),friend=unit('cruiser','blue',.5),units=[sub,friend];
sub.dive=true;
let mines=[{x:0,z:0,sea:true,team:'blue',cardPlaced:true,seen:new Set([1])}];
const removeMine=m=>mines.splice(mines.indexOf(m),1);
${mineCode}
const hp=sub.hp;updateMines();assert.equal(sub.hp,hp-180);assert.equal(friend.hp,TYPES.cruiser.hp);assert.equal(mines.length,0);
`);
mineDamage(assert,PION,TYPES);
