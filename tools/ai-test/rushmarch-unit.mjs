// Isolierter Test der echten Bewegungsfunktion, ohne Browser/Three.js.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { TYPES, SUPPLY, MULT } from '../../game-data.js';
const source = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const start = source.indexOf('function counterTier(');
const end = source.indexOf('// ---------- Nebel des Krieges', start);
assert(start >= 0 && end > start);
const run = new Function('TYPES', 'SUPPLY', 'MULT', `
let cardMode = true, W = 180, simTime = 20, demo = false, units = [], shots = [], derricks = [], eilmarsch = false;
const weather = { speedK: () => 1, accPenalty: () => 0, grounded: () => false }; // v318: Wetter (Sturm) ohne Wirkung
const bridge = new Set(), BRIDGE = new Proxy({}, {get: (_, key) => bridge.has(+key)}), FOREST = {};
const tileAt = (x,z) => Math.round(x)+1000*Math.round(z), compOf = k => k >= 10000 ? 1 : 0;
const hd = (a,b) => Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z);
const stowed = u => ['cargo','parked'].includes(u.state);
const allied = (a,b) => !!a && a === b;
const seenBy = (u,f) => f.visible === true;
const buff = (_, k) => k === 'speed' && eilmarsch;
const defensiveFlak = () => false, cards = { state: () => ({teams:{blue:{stance:'advance'},red:{stance:'advance'}}}), unitStance: () => 'advance', objFor: () => null }, baseRangeAgainst = (u,t) => u.def.range, effRange = (u,t) => u.def.range;
const human = () => true, autoCtl = () => false, canHit = () => false, updateAircraft = u => u.def.dom === 'air', tileOk = () => true, stepOk = () => true;
const domOf = u => u.afloat ? 'sea' : u.def.dom, isWater = () => false, holdingRush = () => false, defenseState = () => false, rushProtected = () => false, updateWrecks = () => {}, surfAt = () => 0.6, angDiff = (a,b) => a-b, entrenched = () => false;
${source.slice(start,end)}
const unit = (type, team, x, z = 0) => ({type,team,def:TYPES[type],pos:{x,z,y:0.6},alive:true,hp:TYPES[type].hp,cd:1,repath:0,heading:0,g:{position:{copy(){}},rotation:{}},path:[{x:x+80,y:z}],sup:1000,built:1});
const hq = unit('hq','blue',-75), redHq = unit('hq','red',75), tank = unit('tank','blue',-70);
hq.path = redHq.path = null; units = [hq,redHq,tank];
derricks = [-45,-15,15,45].map((x,i)=>({pos:{x,z:0},owner:i<3?'blue':'red',water:false}));
const factor = (u=tank,foes=[],base=hq,tgt=null) => rushMarchFactor(u,foes,base,tgt);
const eq = (a,b,msg) => { if(a!==b) throw new Error(msg + ': ' + a + ' !== ' + b); };
for (const [size,k] of [[84,1.5],[108,1.5],[120,2],[144,2],[156,2.5],[180,2.5]]) { W=size; eq(factor(),k,'Kartengröße'); }
const step = () => { simTime += 0.05; updateUnits(0.05,simTime); };
const t0=simTime; while(tank.pos.x<9.8 && simTime-t0<60) step();
if(simTime-t0>20.5) throw new Error('80-Felder-Marsch zu langsam: '+(simTime-t0));
const elapsed=simTime-t0; tank.pos.x=-60; tank.path=[{x:-40,y:0}];
const foe=unit('tank','red',-51); foe.visible=false;
eq(factor(tank,[foe]),2.5,'Versteckter Gegner'); foe.visible=true; eq(factor(tank,[foe]),1,'Sichtbarer Gegner');
tank.hitAt=simTime; eq(factor(),1,'Treffer'); tank.hitAt=simTime-6;
tank.shotT=simTime-2; eq(factor(),1,'Schuss'); tank.shotT=simTime-6;
eq(factor(tank,[],hq,foe),1,'Kampfziel');
tank.board=foe; eq(factor(),1,'Einsteigen'); tank.board=null;
tank.state='cargo'; eq(factor(),1,'Verladen'); tank.state=null;
bridge.add(tileAt(tank.pos.x,tank.pos.z)); eq(factor(),1,'Brücke'); bridge.clear();
tank.pos.x=39; eq(factor(),1,'Fremder Turm'); tank.pos.x=-45; derricks[0].owner=null; eq(factor(),1,'Neutraler Turm'); derricks[0].owner='blue';
tank.pos.x=-60;
eq(factor(unit('speedboat','blue',-60)),1,'See'); eq(factor(unit('heli','blue',-60)),1,'Luft'); eq(factor(hq),1,'Gebäude');
eq(factor(unit('soldier','red',70),[],redHq),2.5,'KI');
eq(factor(unit('tank','blue',-60,20)),1,'Andere Insel');
eilmarsch=true; const x=tank.pos.x; step(); if(Math.abs(tank.pos.x-x-0.2)>1e-8) throw new Error('Eilmarsch multipliziert');
cardMode=false; eilmarsch=false; eq(factor(),1,'Kommando'); const cx=tank.pos.x; step(); if(Math.abs(tank.pos.x-cx-0.08)>1e-8) throw new Error('Kommando-Bewegung verändert');
return elapsed;
`);
console.log('Rush-Marschtempo: 80 Felder in', run(TYPES,SUPPLY,MULT).toFixed(2), 'Spielsekunden; alle Prüfungen bestanden.');
