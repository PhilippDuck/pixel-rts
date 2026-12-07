// Prüft die Anbindung an die Spielwelt ohne Browser/WebGL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const code=s.slice(s.indexOf('function openLab3d(config)'),s.indexOf("$('lab3dBack').addEventListener"));
const test=new Function('assert',`
let mode='title',demo=true,menuOpen=false,lab3dState=null,previewSlots=[1,2],yaw=0,yawTarget=0;
const mapOpts={size:72,seed:1,biome:'grassland',ai:'normal'},before={...mapOpts};
let labOpened=0,demoStarted=0,worldArgs=null,bridgeArgs=null,fit=0;
const terrainLab={close(){},open(){labOpened++}};
const nodes={};const $=id=>nodes[id]??=( {hidden:true,textContent:''} );
const stopCards=()=>{},startDemo=()=>{demoStarted++;mode='title';demo=true;menuOpen=false;};
const post={uniforms:{uFogOn:{value:1}}},clouds={visible:true},fogClouds={visible:true};
const generateWorld=(...args)=>{worldArgs=args;assert.equal(mapOpts.biome,'desert');};
const cardBridges=n=>bridgeArgs=n,fitPreview=()=>fit++,markGraphicsDirty=()=>{},toast=()=>{};
const W=84,D=36,derricks=[{water:false},{water:true}],bridges=[{}],mapInfo={biome:'desert'};
const biomeProfile=()=>({name:'Wüste'});
${code}
openLab3d({startCount:2,size:84,seed:5,biome:'desert',type:'front',split:2,forestDensity:.4});
assert.equal(mode,'map');assert(menuOpen&&!demo);assert.deepEqual(worldArgs,[2,false]);assert.equal(bridgeArgs,2);assert.equal(fit,1);assert(!$('lab3d').hidden);assert.equal(post.uniforms.uFogOn.value,0);
closeLab3d(true);
assert.equal(demoStarted,1);assert.equal(labOpened,1);assert.deepEqual(mapOpts,before);assert.deepEqual(previewSlots,[1,2]);assert($('lab3d').hidden);
mode='game';openLab3d({startCount:2});assert.equal(lab3dState,null);assert.deepEqual(mapOpts,before);
`);
test(assert);
console.log('3D-Labor: echte Weltgenerierung, Brücken, Vorschauzustand, Rückkehr und Wiederherstellung der Optionen bestanden.');
