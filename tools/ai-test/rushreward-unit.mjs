// Test der echten Endbildschirm-/Karrierelogik ohne Browser (seit v358: Coins statt Booster je Sieg, Booster-Shop).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchCoins, SHOP, BOOSTER_PRICE, COIN_SVG } from '../../coins.js';
const s = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const grab = (a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const run = new Function('matchCoins', 'SHOP', 'BOOSTER_PRICE', 'COIN_SVG', `
const career = { games: 0, wins: 0, deck: {inf: 2}, ai: {inf: 2}, offer: null, rewardQueue: [], coins: 0, packs: 0, pity: {} };
const stats = {win: true}, cardMode = true, simTime=0, fmtT=()=>'', activeDeckSize=()=>2;
const endReward={innerHTML:'',insertAdjacentHTML(_,html){this.innerHTML+=html;}};
const other={classList:{add(){},remove(){}}};
const $=id=>id==='endReward'?endReward:other;
let newPacks=0, aiPacks=0, opened=0, lastPack=null, lastCoins=null, rating={stars:2,score:62,title:'Guter Sieg',awards:[1]}, foeLeft=1;
const packFor=()=>({pack:[{id:'tank',kind:'new'}], serial:++newPacks}), aiBooster=()=>aiPacks++;
const rushRating=()=>rating,renderRushRating=()=>{},bonusText=()=>'',packOffer=()=>career.offer, saveCareer=()=>{}, renderFoeCards=()=>{}, symbol=()=>'', cardTile=()=>'<div>Alte Karte</div>';
const rushFoeLeft=()=>foeLeft, refreshReward=()=>{}, renderRushTitle=()=>{}, takeReward=()=>{opened++;};
${grab('function cardEnd(win)', '// Restpunkte des stärksten Gegners')}
${grab('const coinFmt', 'function takeReward(')}
${grab('function buyPack(id)', '\n}\n')}
}
const check=(ok,text)=>{if(!ok)throw Error(text);};
cardEnd(true);check(career.wins===1&&!career.offer&&aiPacks===1&&career.coins===115,'Sieg gibt Coins statt Booster: '+career.coins);
check(endReward.innerHTML.includes('+115')&&endReward.innerHTML.includes('Booster-Shop')&&endReward.innerHTML.includes('data-shop="standard"'),'Endfenster zeigt Coins und Shop');
check(!/data-shop="standard" disabled/.test(endReward.innerHTML)&&/data-shop="elite" disabled/.test(endReward.innerHTML),'Booster kaufbar, Elite noch nicht');
buyPack('standard');check(career.coins===15&&career.packs===1&&opened===1&&career.offer,'Kauf zieht Coins ab und öffnet Booster');
career.offer=null;
stats.win=false;rating={stars:0,score:20,title:'Niederlage',awards:[]};foeLeft=.95;cardEnd(false);
check(career.wins===1&&aiPacks===1&&lastCoins.coins===35&&lastCoins.label==='Klare Niederlage','Klare Niederlage: '+lastCoins.coins);
rating={stars:0,score:45,title:'Niederlage',awards:[]};foeLeft=.1;cardEnd(false);
check(lastCoins.coins===60&&lastCoins.label==='Knappe Niederlage','Knappe Niederlage: '+lastCoins.coins);
check(career.games===3&&career.coins===110,'Partien und Kontostand: '+career.coins);
buyPack('elite');check(career.coins===110&&opened===1,'Elite ohne genug Coins nicht kaufbar');
career.offer={pack:[{id:'tank',kind:'new'}]};check(rewardHtml().includes('Booster öffnen')&&!rewardHtml().includes('Booster-Shop'),'Offener Alt-Booster vor dem Shop');
buyPack('standard');check(career.coins===110,'Kein Kauf, solange ein Booster offen ist');
return true;
`);
assert(run(matchCoins, SHOP, BOOSTER_PRICE, COIN_SVG));
console.log('Coins nach Sieg/Niederlage, Shop-Anzeige, Kauf und Sperren bestanden.');
