import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CARD_START,CARD_UNLOCKS,CARDS} from '../../game-data.js';
import {createCardMode} from '../../cards.js';
const s=readFileSync(new URL('../../game.js',import.meta.url),'utf8');
const grab=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const check=new Function('assert','CARD_START','CARD_UNLOCKS','CARDS',`
const defenseState=()=>null;
let mode='title',lab3dState=null,labBattleState=null,devView=0,revealAll=false,previewSlots=[0,1],lobby=[{id:'blue'}];
let mapOpts={seed:77},eco={over:false},demo=false,cardMode=true,stats={},ME='blue',saveCalls=0,deleteCalls=0,careerCalls=0,starts=[],opened=0;
const store={put(){saveCalls++},del(){deleteCalls++}},snapshot=()=>({}),cardEnd=()=>careerCalls++,clearRushForecast=()=>{},sampleStats=()=>{},renderEnd=()=>{};
const nodes={},$=id=>nodes[id]??={hidden:true,textContent:'',classList:{toggle(){},remove(){}},setAttribute(){},replaceChildren(){}};
const Option=class{},playerDeck=()=>['tank'],aiDeck=()=>['inf'],terrainLab={close(){},open(){opened++}};
const stopCards=()=>{};
const startCards=(seed,test)=>{starts.push([seed,test]);mode='game';};
const startDemo=()=>{labBattleState=null;mode='title';};
${grab('function openLabBattle(', "$('labGrant').addEventListener")}
${grab('function saveGame()', '\n')}
${grab('function endGame(win)', '\n')}
openLabBattle({startCount:2,seed:123,biome:'urban'},{stage:19,deck:'all'});
assert.equal(starts.length,1);assert.equal(starts[0][0],123);assert.equal(starts[0][1].battle.stage,19);
assert(starts[0][1].decks.blue.includes('scout'));assert.equal(labBattleState.opts.seed,77);
saveGame();assert.equal(saveCalls,0);
endGame(true);assert.equal(deleteCalls,0);assert.equal(careerCalls,0);assert.equal($('endT').textContent,'Testsieg');assert($('endReward').hidden);
restartLabBattle();assert.equal(starts.length,2);assert.equal(starts[1][0],123);
eco.over=false;endGame(false);assert.equal(deleteCalls,0);assert.equal(careerCalls,0);assert.equal($('endT').textContent,'Testniederlage');
leaveLabBattle();assert.equal(opened,1);assert.equal(labBattleState,null);
mode='game';eco.over=false;saveGame();assert.equal(saveCalls,1);endGame(true);assert.equal(deleteCalls,1);assert.equal(careerCalls,1);
`);
check(assert,CARD_START,CARD_UNLOCKS,CARDS);
const mode=createCardMode({human:()=>true,rnd:()=>.5,units:()=>[]});
mode.start(['blue'],{blue:CARD_START});
assert(mode.labGrant('blue','scout'));assert.deepEqual(mode.team('blue').stash,['scout']);
assert(!mode.labGrant('blue','tank'));assert(!mode.labGrant('blue','unknown'));
mode.team('blue').stash=[];mode.team('blue').pendingAim='scout';assert(!mode.labGrant('blue','tank'));
console.log('Testspiel: freies Deck, Karte im Vorrat, Sieg/Niederlage ohne Speichern, Neustart und Rückkehr geprüft.');
