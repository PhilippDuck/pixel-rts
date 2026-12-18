// Rush: Kartenbesitz bleibt unabhängig von der aktiven Zusammenstellung.
import { CARDS, TYPES, GEAR_MAX, isGear } from './game-data.js';

export const deckLimit = stage => stage >= 20 ? 24 : stage >= 10 ? 20 : stage >= 5 ? 16 : 12;
export const deckCardCap = id => {
  const c = CARDS[id];
  if (!c) return 0;
  return c.stance || isGear(id) ? 1 : Math.min(c.max || 4, {common:4,rare:3,epic:2,legendary:1}[c.rarity] || 1, c.op || c.buff || c.heal ? 3 : 4);
};
const ids = owned => Object.keys(owned).filter(id => CARDS[id] && !CARDS[id].stance && owned[id]>0);
const cap = (owned,id) => Math.min(deckCardCap(id), Math.max(0,Math.floor(Number(owned[id])||0)));
const unit = id => !!CARDS[id].units;
const land = id => !!CARDS[id].units?.some(([type])=>TYPES[type].dom==='ground' && TYPES[type].dmg>0);
export function deckStats(deck, stage) {
  const keys=Object.keys(deck).filter(id=>CARDS[id] && !CARDS[id].stance && deck[id]>0);
  const total=keys.reduce((n,id)=>n+deck[id],0), troops=keys.filter(unit).reduce((n,id)=>n+deck[id],0);
  const distinct=keys.filter(unit).length, ground=keys.filter(land).length, max=deckLimit(stage), gear=keys.filter(isGear).length;
  const errors=[];
  if(gear>GEAR_MAX) errors.push('Höchstens '+GEAR_MAX+' Einsätze');
  if(total<8) errors.push('Mindestens 8 Karten');
  if(total>max) errors.push('Höchstens '+max+' Karten');
  if(troops<Math.ceil(total*.6)) errors.push('Mindestens 60 % Einheitenkarten');
  if(distinct<3) errors.push('Mindestens 3 verschiedene Einheitenkarten');
  if(ground<2) errors.push('Mindestens 2 verschiedene Bodenkampfkarten');
  return {total,troops,distinct,ground,max,gear,errors};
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
    if(isGear(c.id)&&chosen.filter(x=>isGear(x.id)).length>=GEAR_MAX)continue; // Einsatz-Leiste hat nur GEAR_MAX Plätze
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


// Missionsdeck: vorhandene geeignete Kopien behalten, Lücken aus der freigeschalteten Sammlung füllen.
// Der Input (Besitz und dauerhaftes Deck) wird nicht verändert.
export function adaptMissionDeck(source,owned,eligible,max){
  const counts={},available=Object.fromEntries(Object.keys(owned).filter(id=>eligible(id)&&cap(owned,id)>0).map(id=>[id,cap(owned,id)]));
  const requested=source.filter(id=>CARDS[id]&&!CARDS[id].stance);
  const excluded=requested.filter(id=>!eligible(id));
  const goal=Math.min(max,requested.length,Object.values(available).reduce((a,b)=>a+b,0));
  let total=0;
  for(const id of requested)if(available[id]&&(counts[id]||0)<available[id]&&total<goal){counts[id]=(counts[id]||0)+1;total++;}
  const retained=total;let swaps=0;
  // Erst unterschiedliche Typen, dann zusätzliche Exemplare, damit drei Angebote möglich bleiben.
  while(total<goal){
    const next=Object.keys(available).filter(id=>(counts[id]||0)<available[id]).sort((a,b)=>(counts[a]||0)-(counts[b]||0)||Number(!!CARDS[b].units)-Number(!!CARDS[a].units))[0];
    if(!next)break;counts[next]=(counts[next]||0)+1;total++;
  }
  // Wenn das alte Deck zu wenig unterschiedliche Karten enthält: eine Kopie gegen einen neuen Typ tauschen.
  while(Object.keys(counts).length<3){
    const next=Object.keys(available).find(id=>!counts[id]);if(!next)break;
    if(total<max){counts[next]=1;total++;continue;}
    const duplicate=Object.keys(counts).find(id=>counts[id]>1);if(!duplicate)break;
    counts[duplicate]--;counts[next]=1;swaps++;
  }
  return {counts,available,max,excluded,replaced:Math.max(0,total-retained)+swaps};
}
export function missionDeckValid(counts,available,max){
  const entries=Object.entries(counts).filter(([,n])=>n>0);
  return entries.length>=3&&entries.reduce((n,[,v])=>n+v,0)<=max&&Object.entries(counts).every(([id,n])=>Number.isInteger(n)&&n>=0&&(n===0||n<=available[id]));
}

// ---------- Mehrere Decks (v366): benannte Deckplätze, aktives Deck = career.deckSettings ----------
export const DECK_SLOTS = 5;
export const cloneDeckSettings = s => ({ mode: s?.mode === 'manual' ? 'manual' : 'simple', priorities: { ...(s?.priorities || {}) }, counts: { ...(s?.counts || {}) } });
export const cleanDeckName = (name, fallback = 'Deck') => String(name ?? '').replace(/[<>&"]/g, '').trim().replace(/\s+/g, ' ').slice(0, 24) || fallback;
// Alte Spielstände: das bisherige Deck wird der erste Platz
export function initDeckSlots(career) {
  if (!Array.isArray(career.decks) || !career.decks.length) { career.decks = [{ name: 'Mein Deck', settings: cloneDeckSettings(career.deckSettings) }]; career.deckActive = 0; }
  career.decks = career.decks.slice(0, DECK_SLOTS).map((d, i) => ({ name: cleanDeckName(d?.name, 'Deck ' + (i + 1)), settings: cloneDeckSettings(d?.settings) }));
  career.deckActive = Math.max(0, Math.min(career.decks.length - 1, Math.floor(Number(career.deckActive) || 0)));
  career.deckSettings = cloneDeckSettings(career.decks[career.deckActive].settings);
  return career;
}
export function storeActiveDeck(career) { if (career.decks?.[career.deckActive]) career.decks[career.deckActive].settings = cloneDeckSettings(career.deckSettings); }
export function selectDeck(career, i) {
  if (!career.decks?.[i]) return false; storeActiveDeck(career);
  career.deckActive = i; career.deckSettings = cloneDeckSettings(career.decks[i].settings); delete career.deckDraft; return true;
}
export function addDeck(career, name, settings) {
  if (!career.decks || career.decks.length >= DECK_SLOTS) return false; storeActiveDeck(career);
  career.decks.push({ name: cleanDeckName(name, 'Deck ' + (career.decks.length + 1)), settings: cloneDeckSettings(settings) });
  return selectDeck(career, career.decks.length - 1);
}
export function renameDeck(career, i, name) { if (!career.decks?.[i]) return false; career.decks[i].name = cleanDeckName(name, career.decks[i].name); return true; }
export function deleteDeck(career, i) {
  if (!career.decks?.[i] || career.decks.length <= 1) return false; storeActiveDeck(career);
  career.decks.splice(i, 1); const next = i < career.deckActive ? career.deckActive - 1 : i === career.deckActive ? 0 : career.deckActive;
  career.deckActive = -1; return selectDeck(career, next);
}
// Vorlagen für neue Decks: Prioritäten im einfachen Modus nach Gattung der Einheiten; Befehle bleiben normal
export const DECK_TEMPLATES = { copy: 'Kopie des aktuellen', balanced: 'Ausgewogen', air: 'Luftlastig', armor: 'Panzerlastig', navy: 'Marine' };
const ARMOR = new Set(['tank', 'ifv', 'engtank', 'atinf', 'mrls', 'arty']);
export function templateSettings(owned, kind, current, stage = 1) {
  if (kind === 'copy') return cloneDeckSettings(current);
  const priorities = {};
  if (kind !== 'balanced') for (const id of Object.keys(owned || {})) {
    const c = CARDS[id]; if (!c?.units) continue;
    const types = c.units.map(([t]) => t), doms = types.map(t => TYPES[t]?.dom), dom = doms.includes('air') ? 'air' : doms.includes('sea') ? 'sea' : 'ground', armor = types.some(t => ARMOR.has(t));
    const p = kind === 'air' ? (dom === 'air' ? 'preferred' : dom === 'sea' ? 'rare' : 'normal')
      : kind === 'armor' ? (dom === 'ground' && armor ? 'preferred' : dom === 'ground' ? 'normal' : 'rare')
      : kind === 'navy' ? (dom === 'sea' ? 'preferred' : dom === 'air' ? 'rare' : 'normal') : 'normal';
    if (p !== 'normal') priorities[id] = p;
  }
  // Zu wenige Karten? Erst „Selten“ wieder auf normal, dann ganz ohne Vorlage – das neue Deck soll spielbar sein
  const ok = pr => !deckStats(resolveDeck(owned, { mode: 'simple', priorities: pr }, stage), stage).errors.length;
  if (ok(priorities)) return { mode: 'simple', priorities, counts: {} };
  const softer = Object.fromEntries(Object.entries(priorities).filter(([, p]) => p !== 'rare'));
  return { mode: 'simple', priorities: ok(softer) ? softer : {}, counts: {} };
}
