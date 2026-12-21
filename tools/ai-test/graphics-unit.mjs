// Bildtakt, Profile, Simulation und tatsächliche Loop-Steuerung ohne WebGL.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GRAPHICS, defaultGraphics, isGraphicsProfile, createFramePacer, advanceSimulation } from '../../graphics.js';
assert.equal(defaultGraphics({userAgent:'iPhone'}),'save');
assert.equal(defaultGraphics({platform:'MacIntel',maxTouchPoints:5}),'save');
assert.equal(defaultGraphics({userAgent:'Desktop'}),'quality');
assert.equal(defaultGraphics({},true),'save');
assert(!isGraphicsProfile('constructor'));
assert.equal(GRAPHICS.save.shadowSize,0);
assert.equal(GRAPHICS.save.dpr,1);
for (const refresh of [60,120,90]) for (const fps of [30,45,60]) {
  const pacer=createFramePacer();
  let frames=0, elapsed=0;
  for(let i=0;i<refresh*20;i++){const dt=pacer.tick(1/refresh,fps);if(dt!==null){frames++;elapsed+=dt;}}
  assert(Math.abs(frames-20*fps)<=1,`${refresh}Hz, ${fps} FPS: ${frames} frames`);
  assert(Math.abs(elapsed-20)<0.05);
}
for(const rate of [0,0.25,0.5,1])for(const refresh of [30,60,120]){
  let acc=0,steps=0;
  for(let i=0;i<refresh*20;i++)acc=advanceSimulation(acc,1/refresh,rate,0.05,()=>steps++);
  assert.equal(steps,400*rate);
}
const source=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const start=source.indexOf('renderer.setAnimationLoop(() => {',source.indexOf('// ---------- Loop ----------'));
const end=source.indexOf("$('msg').remove()",start);
assert(start>=0&&end>start);
const gameLoop=new Function('GRAPHICS','createFramePacer','advanceSimulation',`
let now=0, rawDt=1/120, ticks=0, draw=0, shadows=0,fogCount=0;
const performance={now:()=>now}, document={hidden:false,hasFocus:()=>false};
let callback, targetRT;
const renderer={setAnimationLoop(cb){callback=cb;},shadowMap:{autoUpdate:false,needsUpdate:false},setRenderTarget(t){targetRT=t;},render(){if(this.shadowMap.needsUpdate){shadows++;this.shadowMap.needsUpdate=false;}if(targetRT===null)draw++;},setClearColor(){}};
const framePacer=createFramePacer(), clock={getDelta:()=>rawDt}, SIM_DT=0.05,GAME_SPEED=0.5;
let arOn=false; let params={graphics:'save',paused:false,speed:1}, simAcc=0, mode='game', demo=false, cardMode=false, eco={over:false},menuOpen=false;
const graphics=()=>GRAPHICS[params.graphics];
let graphicsDirty=true, shadowDirty=true, visualInputUntil=0, lastView='', effectDt=0, lastShadowAt=-Infinity;
let time=0,uiT=0,simTime=0,fogT=0,placeT=0,saveT=0,terrT=0,audioT=0,focusT=0,focusCache=null,focusState=null;
let T=1,Tt=1,yaw=0,yawTarget=0,camUserT=0,placing=false,terrainDirty=false,toastT=0,mouseIn=false,placeMat=null;
const keys=new Set(),pts=new Map(),units=[],booms=[],army={t:0,touchT:0},miniMap={frame(){}};
const $=()=>({hidden:true}), cards={}, ME='blue', scene={},normalMat={},SKY={},cam={layers:{disable(){},enable(){}}},rtColor={},rtNormal={},postScene={},postCam={};
const renderAirFogMask=()=>{};
const simStep=dt=>{ticks++;simTime+=dt;};
const updateFog=()=>fogCount++, updateFx=()=>{}, updateAudio=()=>{}, updateUi=()=>{}, updateBuild=()=>{}, renderArmy=()=>{}, saveGame=()=>{}, renderInterp=()=>{}, smoothCardBar=()=>{}, updateGhost=()=>{}, updateCamera=()=>{}, drawOverlay=()=>{}, drawRushAirAim=()=>{}, drawAiDebug=()=>{}, demoCam=()=>{}, updatePortrait=()=>{};
${source.slice(start,end)}
const play=(seconds)=>{for(let i=0;i<seconds*120;i++){now+=1000/120;callback();}};
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
for (const [id,max] of [['save',30],['balanced',45],['quality',60]]) {
  params.graphics=id;graphicsDirty=shadowDirty=true;const prev=[ticks,draw,shadows,fogCount];play(10);
  check(ticks-prev[0]===100,id+' simulation ticks');
  check(Math.abs(draw-prev[1]-max*10)<=1,id+' visual fps '+(draw-prev[1]));
  check(Math.abs(fogCount-prev[3]-50)<=1,id+' fog cadence');
  if(id==='save')check(shadows-prev[2]===0,'Sparmodus berechnet noch Schatten');
  if(id==='balanced')check(shadows-prev[2]<=101,'Schatten nicht gedrosselt');
}
params.graphics='save';params.paused=true;let prev=[ticks,draw];play(5);
check(ticks===prev[0],'Pause simuliert weiter');check(draw-prev[1]<=2,'Ruhige Pause zeichnet neu');
graphicsDirty=true;visualInputUntil=now+350;prev=[ticks,draw];play(1);
check(ticks===prev[0]&&draw>prev[1]&&draw-prev[1]<=13,'Pause reagiert nicht sparsam auf Eingabe');
document.hidden=true;params.paused=false;prev=[ticks,draw];play(5);
check(ticks===prev[0]&&draw===prev[1],'Hintergrund rechnet weiter');
document.hidden=false;params.paused=true;graphicsDirty=true;prev=[ticks,draw];play(1);
check(ticks===prev[0]&&draw>prev[1],'Rückkehr ins Spiel zeichnet nicht');
return 'Loop: 30/45/60 FPS, identische Simulation/Sicht, keine Schatten im Sparmodus, statische Pause und Hintergrund bestanden';
`);
console.log(gameLoop(GRAPHICS,createFramePacer,advanceSimulation));

// Profilwechsel: DPR, Schatten, Renderziel-Neuaufbau und gespeicherte Einstellung.
const applyStart=source.indexOf('function applyGraphics()'),applyEnd=source.indexOf("for (const id of ['sGraphics', 'tGraphics'])",applyStart);
const profileSwitch=new Function('GRAPHICS','isGraphicsProfile',`
let params={graphics:'quality'}, devicePixelRatio=3, innerWidth=390, innerHeight=844, zi=10,graphicsDirty=false,shadowDirty=false,rtColor={},targetBuilds=0,saves=0,disposed=0;
const graphics=()=>GRAPHICS[params.graphics];
const renderer={dpr:2,shadowMap:{},setPixelRatio(n){this.dpr=n;},setSize(w,h){this.width=w;this.height=h;}};
const sun={castShadow:true,shadow:{map:{dispose(){disposed++;}},mapPass:null,mapSize:{x:2048,set(x,y){this.x=x;this.y=y;}}}};
let sparks={visible:true},puffs=Array.from({length:90},()=>({m:{}})),decals=60;
const scene={remove(){}},pruneDecals=()=>{decals=Math.min(decals,graphics().decalCap);};
const setZoom=()=>{},makeTargets=()=>{targetBuilds++;rtColor={};},saveSettings=()=>saves++;
${source.slice(applyStart,applyEnd)}
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
setGraphics('save');check(renderer.dpr===1&&!renderer.shadowMap.enabled&&!sun.castShadow&&!sparks.visible&&disposed===1,'Sparprofil nicht angewandt');
check(puffs.length===80&&decals===48,'Effektgrenzen nicht angewandt');
setGraphics('balanced');check(renderer.dpr===1.5&&sun.shadow.mapSize.x===1024&&sun.castShadow,'Ausgewogen nicht angewandt');
setGraphics('quality');check(renderer.dpr===2&&sun.shadow.mapSize.x===2048&&renderer.shadowMap.enabled,'Qualität nicht angewandt');
setGraphics('bogus');check(params.graphics==='quality'&&saves===3&&targetBuilds===3,'Ungültige Einstellungen/Renderziele');
return 'Profilwechsel: Renderauflösung, Schatten, Effektgrenzen und Ziel-Neuaufbau bestanden.';
`);
console.log(profileSwitch(GRAPHICS,isGraphicsProfile));
