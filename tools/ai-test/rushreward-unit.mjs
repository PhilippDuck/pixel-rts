// Test der echten Endbildschirm-/Karrierelogik ohne Browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const s = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const grab = (a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const run = new Function(`
const career = { games: 0, wins: 0, deck: {inf: 2}, ai: {inf: 2}, offer: null, rewardQueue: [] };
const stats = {win: true}, cardMode = true, simTime=0, fmtT=()=>'', activeDeckSize=()=>2;
const endReward={innerHTML:'',insertAdjacentHTML(_,html){this.innerHTML+=html;}};
const other={classList:{add(){},remove(){}}};
const $=id=>id==='endReward'?endReward:other;
let newPacks=0, aiPacks=0, lastPack=null;
const packFor=()=>({pack:[{id:'tank',kind:'new'}], serial:++newPacks}), aiBooster=()=>aiPacks++;
const rushRating=()=>({stars:1}),renderRushRating=()=>{},bonusText=()=>'',packOffer=()=>career.offer, saveCareer=()=>{}, renderFoeCards=()=>{}, symbol=()=>'', cardTile=()=>'<div>Alte Karte</div>';
${grab('function cardEnd(win)', 'function aiBooster()')}
${grab('function rewardHtml(showReceived', 'function takeReward(')}
const check=(ok,text)=>{if(!ok)throw Error(text);};
cardEnd(true);check(career.wins===1&&newPacks===1&&aiPacks===1,'Sieg vergibt Booster');
check(endReward.innerHTML.includes('Booster öffnen'),'Sieg zeigt Booster');
const earned=career.offer;
stats.win=false;cardEnd(false);
check(career.offer===earned&&newPacks===1&&aiPacks===1&&career.wins===1,'Niederlage ändert Booster/Siege nicht');
check(endReward.innerHTML.includes('Keine Belohnung')&&!endReward.innerHTML.includes('Booster öffnen'),'Alter offener Booster bei Niederlage sichtbar');
check(rewardHtml().includes('Booster öffnen'),'Alter Booster bleibt auf Sammlung abrufbar');
career.offer=null;lastPack=[{id:'tank',label:'neu'}];cardEnd(false);
check(lastPack===null&&!endReward.innerHTML.includes('Neu in deiner Sammlung'),'Alter geöffneter Booster sichtbar');
check(career.games===3,'Partien korrekt gezählt');
stats.win=true;cardEnd(true);check(endReward.innerHTML.includes('Booster öffnen')&&career.wins===2,'Nächster Sieg belohnt korrekt');
return true;
`);
assert(run());
console.log('Sieg, Niederlage mit offenem/angezeigtem Alt-Booster, Sammlung und weiterer Sieg bestanden.');
