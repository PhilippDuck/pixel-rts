import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES, MULT, CARDS, CARD_START, CARD_UNLOCKS, SLOT, SHOT } from '../../game-data.js';
import { playableDeck } from '../../deck.js';
const game = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
assert.deepEqual(CARDS.ifv.units, [['ifv', 2]]);
assert.equal(CARDS.ifv.rarity, 'common');
assert(CARD_UNLOCKS.includes('ifv'));
assert(!CARD_START.includes('ifv'));
assert.equal(SLOT.ifv, 2);
assert.equal(TYPES.ifv.hp,150);
assert.equal(TYPES.ifv.cd,.4);
assert.equal(MULT.ifv.soldier,2.8);
assert.equal(MULT.ifv.atinf,2.5);
assert.equal(MULT.ifv.tank,.4);
assert.equal(MULT.speedboat.plane,.6);
assert(TYPES.speedboat.hits.includes('air'));
assert.equal(TYPES.speedboat.rangeAir,5);
assert.equal(TYPES.speedboat.range,6);
assert(SHOT.ifv.count>0);
assert.match(game,/ifv\(t\) \{ const g = new THREE.Group/);
const owned=Object.fromEntries(CARD_START.map(id=>[id,CARDS[id].units?2:1]));
owned.ifv=1;
assert(playableDeck(owned,{priorities:{ifv:'preferred'}},2).includes('ifv'));
const grab=(a,b)=>game.slice(game.indexOf(a),game.indexOf(b,game.indexOf(a)));
const check=new Function('TYPES','MULT',`
const defenseState=()=>null,ME='blue';
const cardMode=true, cards={state:()=>({teams:{blue:{stance:'advance'}}}),unitStance:()=>'advance',objFor:()=>null};
const hd=(a,b)=>Math.hypot(a.pos.x-b.pos.x,a.pos.z-b.pos.z);
const stowed=()=>false, seenBy=()=>true, canHit=(a,b)=>a.def.hits.includes(b.def.dom), autoCtl=()=>true;
const shotClear=(u,f)=>!f.blocked;
const HIGH_RANGE=.7,buff=()=>false,heightEdge=()=>0;
${grab('const baseRangeAgainst =','// Im Baubereich')}
${grab('function rushPursuitAllowed(', '// Trefferchance:')}
${grab('function counterTier(', '// Rush: beschleunigter Nachschub')}
const make=(type,x)=>({type,team:'blue',def:TYPES[type],pos:{x,z:0},alive:true,hp:TYPES[type].hp});
const boat=make('speedboat',0), plane=make('plane',4), inf=make('soldier',4), tank=make('tank',3), ifv=make('ifv',0);
if(selectFireTarget(boat,[plane])!==plane || rushPursuitAllowed(boat,plane))throw Error('Luftabwehr ohne Verfolgung');
plane.pos.x=5.1;
if(selectFireTarget(boat,[plane])!==null)throw Error('Luftreichweite');
if(selectFireTarget(ifv,[tank,inf])!==inf)throw Error('Infanteriekonter');
return true;`);
assert(check(TYPES,MULT));
console.log('Schützenpanzer, Deck, Zielpriorität und Schnellboot-Flak bestanden.');
const THREE=await import('./three-mock.js');
const modelFactory=new Function('THREE','TEAM',`
const toon=c=>c;
${grab('function part(parent,','const MODELS =')}
const MODELS={${grab('  ifv(t) {','  soldier(t) {')}};
return MODELS.ifv('blue');`);
const m=modelFactory(THREE,{blue:{main:'#4a7fe0',dark:'#2f56a8'}});
assert(m.g && m.tur);
console.log('Schützenpanzer-Modell erstellt.');
