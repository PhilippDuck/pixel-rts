// Rush: Kartenbesitz bleibt unabhängig von der aktiven Zusammenstellung.
import { CARDS, TYPES } from './game-data.js';

export const deckLimit = stage => stage >= 20 ? 24 : stage >= 10 ? 20 : stage >= 5 ? 16 : 12;
export const deckCardCap = id => {
  const c = CARDS[id];
  if (!c) return 0;
  return c.stance ? 1 : Math.min({common:4,rare:3,epic:2,legendary:1}[c.rarity] || 1, c.op || c.buff || c.heal ? 3 : 4);
};
const ids = owned => Object.keys(owned).filter(id => CARDS[id] && !CARDS[id].stance && owned[id]>0);
const cap = (owned,id) => Math.min(deckCardCap(id), Math.max(0,Math.floor(Number(owned[id])||0)));
const unit = id => !!CARDS[id].units;
const land = id => !!CARDS[id].units?.some(([type])=>TYPES[type].dom==='ground' && TYPES[type].dmg>0);
export function deckStats(deck, stage) {
  const keys=Object.keys(deck).filter(id=>CARDS[id] && !CARDS[id].stance && deck[id]>0);
  const total=keys.reduce((n,id)=>n+deck[id],0), troops=keys.filter(unit).reduce((n,id)=>n+deck[id],0);
  const distinct=keys.filter(unit).length, ground=keys.filter(land).length, max=deckLimit(stage);
  const errors=[];
  if(total<8) errors.push('Mindestens 8 Karten');
  if(total>max) errors.push('Höchstens '+max+' Karten');
  if(troops<Math.ceil(total*.6)) errors.push('Mindestens 60 % Einheitenkarten');
  if(distinct<3) errors.push('Mindestens 3 verschiedene Einheitenkarten');
  if(ground<2) errors.push('Mindestens 2 verschiedene Bodenkampfkarten');
  return {total,troops,distinct,ground,max,errors};
}
export function manualDeck(owned, counts={}) {
  return Object.fromEntries(ids(owned).map(id=>[id,Math.min(cap(owned,id),Math.max(0,Math.floor(Number(counts[id])||0)))]).filter(([,n])=>n));
}
export function autoDeck(owned, priorities={}, stage=1) {
  const candidates=[];
  for(const id of ids(owned)) {
    const p=priorities[id]||'normal', n=Math.min(cap(owned,id),p==='off'?0:p==='rare'?1:p==='preferred'?Infinity:2);
    for(let j=0;j<n;j++) candidates.push({id,j,score:(p==='preferred'?100:p==='rare'?10:40)-j*15});
  }
  // Bei Gleichstand erst verschiedene Typen, dann zusätzliche Kopien; Bodenkräfte sichern die Front.
  candidates.sort((a,b)=>b.score-a.score || a.j-b.j || Number(land(b.id))-Number(land(a.id)));
  const size=Math.min(deckLimit(stage),candidates.length,Math.floor(candidates.filter(c=>unit(c.id)).length/.6));
  const chosen=[], take=c=>{if(c&&!chosen.includes(c))chosen.push(c);};
  // Zwei Bodenkampfkarten und ein dritter Einheitentyp sichern spielbare Hände.
  for(const c of candidates.filter(c=>land(c.id)&&c.j===0).slice(0,2))take(c);
  take(candidates.find(c=>unit(c.id)&&c.j===0&&!chosen.some(x=>x.id===c.id)));
  for(const c of candidates) {
    if(chosen.length>=size)break;
    if(chosen.includes(c))continue;
    const units=chosen.filter(x=>unit(x.id)).length;
    if(!unit(c.id)&&size-chosen.length<=Math.ceil(size*.6)-units)continue;
    take(c);
  }
  const deck={};for(const c of chosen)deck[c.id]=(deck[c.id]||0)+1;
  return deck;
}
export function resolveDeck(owned, settings={}, stage=1) {
  const selected=settings.mode==='manual'?manualDeck(owned,settings.counts):autoDeck(owned,settings.priorities,stage);
  return selected;
}
export function playableDeck(owned, settings={}, stage=1) {
  let deck=resolveDeck(owned,settings,stage);
  if(deckStats(deck,stage).errors.length)deck=autoDeck(owned,{},stage);
  // Haltungen werden nicht gezogen und bleiben nach Freischaltung stets verfügbar.
  return [...Object.entries(deck).flatMap(([id,n])=>Array(n).fill(id)),...Object.keys(owned).filter(id=>CARDS[id]?.stance&&owned[id]>0)];
}
