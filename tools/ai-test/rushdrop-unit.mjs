// Test der echten Abwurf- und Kartenlogik ohne Browser/Three.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARDS, CARD_START, CARD_UNLOCKS, TYPES, FIELD_CARDS } from '../../game-data.js';
import { createCardMode, CARD_CAP } from '../../cards.js';
const source = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const run = new Function('CARDS', 'TYPES', 'CARD_CAP', 'FIELD_CARDS', `
let simTime = 0, units = [], strikes = [], airRuns = [], zones = [], ME = 'blue', healed = 0;
const N = 60, HALF = 30, X0 = 0, X1 = N, Z0 = 0, Z1 = N, IC = 6;
const TH = new Float32Array(N*N).fill(1), WALL = new Uint8Array(N*N), BRIDGE = WALL.slice(), FOREST = WALL.slice(), BLOCK = WALL.slice();
const tileAt = (x,z) => { const i=Math.floor(x+HALF),j=Math.floor(z+HALF); return i>=0&&i<N&&j>=0&&j<N?j*N+i:-1; };
const tileXZ = k => [k%N-HALF+0.5, Math.floor(k/N)-HALF+0.5];
const compOf = k => k<0||TH[k]<=0?-1:tileXZ(k)[0]<0?0:1;
const allied = (a,b) => a === b, stowed = () => false, players = {blue:{side:1},red:{side:2}};
const memory = () => ({RC:10,exploredAt:new Float32Array(100).fill(1),visible:new Set(),seen:new Map()});
const memories = {1:memory(),2:memory()};
const tileOk = (u,k) => TH[k]>0&&!WALL[k]&&!BLOCK[k]&&!BRIDGE[k];
const teamEyes = () => [];
const findTile = (x,z,ok,r) => { for(let n=0;n<r;n++)for(let dz=-n;dz<=n;dz++)for(let dx=-n;dx<=n;dx++){const k=tileAt(x+dx,z+dz);if(k>=0&&ok(k))return tileXZ(k);}return null; };
const spawn=(type,team,x,z)=>{const u={type,team,def:TYPES[type],alive:true,hp:TYPES[type].hp,pos:{x,z}};units.push(u);return u;};
const cards = {healAll:(team, troopsOnly)=>{healed++; for(const u of units)if(u.team===team&&(!troopsOnly||!u.def.building))u.hp=u.def.hp;},team:()=>({}),noteDelivery:()=>{}};
const record={builtN:0,builtV:0}, stT=()=>record, visibleAt=()=>false, toast=()=>{}, removeAirMesh=()=>{}, strikeZone=()=>{};
const eq=(a,b,msg)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg+': '+JSON.stringify([a,b]));};
${slice('const dropPayload =', 'function strikeZone(')}
${slice('function updateStrikes()', 'const hangarFree')}
const blueHq=spawn('hq','blue',-25,0), redHq=spawn('hq','red',25,0);
const at={x:10,z:10}, kinds=['airdrop','tankdrop','airassault','aadrop','airbridge'];
for(const kind of kinds){
  const before=units.length;
  eq(lineStrike('blue',kind,at),true,kind+' startet');
  const st=strikes.at(-1); eq(pendingDrops('blue'),CARDS[kind].drop.length,'Reservierung');
  eq(units.length,before,'Kein sofortiger Spawn');
  // Genau wie die vorhandene Spielstand-Serialisierung.
  strikes=JSON.parse(JSON.stringify(strikes)); simTime=st.t-0.01;updateStrikes();eq(units.length,before,'Zu früh');
  simTime=st.t+0.01;updateStrikes();eq(units.slice(before).map(u=>u.type),CARDS[kind].drop,'Nutzlast '+kind);
  eq(pendingDrops('blue'),0,'Reservierung aufgelöst');updateStrikes();eq(units.length,before+CARDS[kind].drop.length,'Keine Doppellandung');
}
const bad={x:1,z:1}, k=tileAt(bad.x,bad.z);
TH[k]=0;eq(lineStrike('blue','tankdrop',bad),false,'Wasser');TH[k]=1;
WALL[k]=1;eq(lineStrike('blue','tankdrop',bad),false,'Klippe');WALL[k]=0;
FOREST[k]=1;eq(lineStrike('blue','tankdrop',bad),false,'Fahrzeug im Wald');FOREST[k]=0;
memories[1].exploredAt.fill(-1);eq(lineStrike('blue','tankdrop',bad),false,'Unerkundet');memories[1].exploredAt.fill(1);
memories[1].seen.set(redHq,{x:25,z:0,type:'hq',team:'red',building:true,t:simTime});
eq(lineStrike('blue','tankdrop',{x:24,z:0}),false,'Gegner-HQ');
eq(lineStrike('blue','tankdrop',{x:-25,z:0}),false,'Eigenes Gebäude');
eq(lineStrike('blue','airbridge',at),true,'Luftbrücke');
const st=strikes.at(-1); const backup=BLOCK.slice();BLOCK.fill(1);
simTime=st.t+1;updateStrikes();eq(healed,1,'Unmögliche Landung heilt');BLOCK.set(backup);
eq(pendingDrops('blue'),0,'Reservierung auch nach Ersatz frei');
// Alte Spielstände ohne payload
strikes.push({team:'blue',kind:'airdrop',drop:true,x:-10,z:-10,t:simTime});
const old=units.length;updateStrikes();eq(units.slice(old).map(u=>u.type),['soldier','soldier'],'Alter Spielstand');
while(dropSlots('blue')>2)spawn('soldier','blue',-20,-20);
eq(lineStrike('blue','airbridge',at),false,'Zu wenig Plätze');eq(lineStrike('blue','tankdrop',at),true,'Ein Platz');
eq(lineStrike('blue','airdrop',at),false,'Reservierung verhindert Überlauf (2 Einheiten, 1 Platz frei)');
simTime=strikes.at(-1).t+1;updateStrikes();
eq(dropSlots('blue'),1,'Kapazität nach Landung');
const target=autoDropTarget('red','tankdrop',{x:5,z:0}); if(!target)throw Error('KI findet keinen Landepunkt');
return 'Nutzlasten, Zielvalidierung, Reservierung, alte Spielstände, Ersatzheilung, KI-Ziel';
`);
console.log(run(CARDS,TYPES,CARD_CAP,FIELD_CARDS));

// Kartenstapel/Spieler-Vorrat und KI-Automatik anhand des echten Moduls.
let units = [], pending = 0, launched = [], now = 10;
const unit = (type,team) => ({type,team,def:TYPES[type],alive:true,hp:TYPES[type].hp,pos:{x:team==='blue'?-20:20,z:0}});
units = [unit('hq','blue'),unit('hq','red')];
let rig = {pos:{x:0,z:0},owner:null,water:false};
const api={units:()=>units,derricks:()=>[rig],human:t=>t==='blue',allied:(a,b)=>a===b,
  pendingDrops:()=>pending, rnd:()=>0.5,seenTypes:()=>({}),seenFoes:()=>[],dist:(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),stowed:()=>false,
  autoDropTarget:()=>({x:0,z:0}),lineStrike:(team,kind)=>{launched.push([team,kind]);return true;},hasYard:()=>true,now:()=>now,
  freeSpot:(x,z)=>[x,z],spawn:(type,team)=>{const u=unit(type,team);units.push(u);return u;},noteBuilt:()=>{},
};
const mode=createCardMode(api);
const deck=[...CARD_START,'tankdrop','airassault','aadrop','airbridge'];
mode.start(['blue','red'],{blue:deck,red:deck},{red:0.8});
const b=mode.team('blue'),r=mode.team('red');
b.hand=['airbridge','inf','tank'];
const picked=mode.pick('blue',0,now);
assert.equal(picked.stash,true);assert.equal(b.nextT-now,24);
assert.equal(mode.useStash('blue',0,now).aim,'airbridge');mode.completeAim('blue'); // seit v251 bleibt die Zielkarte bis zum Abschluss reserviert
r.stash=['tankdrop'];assert.equal(mode.useStash('red',0,now).order,true);assert.deepEqual(launched,[['red','tankdrop']]);
for(let i=0;i<37;i++)units.push(unit('soldier','blue'));
pending=2;b.stash=['airbridge'];assert.equal(mode.useStash('blue',0,now).heal,true);
mode.state().noStash=true;b.hand=['inf','tank','aa'];b.queued=false;
assert.equal(mode.pick('blue',0,now).n,1);assert.equal(mode.army('blue').length,38);
for(const id of ['tankdrop','airassault','aadrop','airbridge'])assert(CARD_UNLOCKS.includes(id));
console.log('Karten-Vorrat, KI, Luftbrücken-Wartezeit und reservierte Kapazität bestanden.');
