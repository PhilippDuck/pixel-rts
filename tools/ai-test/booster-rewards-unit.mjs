import assert from 'node:assert/strict';
import {packFor} from '../../booster-rewards.js';
import {CARDS,CARD_START,CARD_UNLOCKS,GEAR_PACKS,isGear} from '../../game-data.js';
import {deckCardCap} from '../../deck.js';
import {seeded} from '../../math.js';
const initial=Object.fromEntries(CARD_START.map(id=>[id,CARDS[id].units?2:1]));
let one=0,two=0;
for(let seed=0;seed<1000;seed++){
  const pity={},result=packFor(initial,pity,GEAR_PACKS+1,1,seeded(seed)),p=result.pack;
  assert.equal(p.length,4);assert.equal(new Set(p.map(c=>c.id)).size,4);
  const fresh=p.filter(c=>c.kind==='new'),known=p.filter(c=>c.kind==='more');
  assert(fresh.some(c=>CARDS[c.id].units?.length));assert(known.length>=2);
  assert(fresh.every(c=>!initial[c.id]));assert(known.every(c=>initial[c.id]&&initial[c.id]<deckCardCap(c.id)));
  if(fresh.length===1)one++;else if(fresh.length===2)two++;else assert.fail('Zu viele neue Karten');
}
assert(one>350&&two>350);
// Siege 1–GEAR_PACKS: immer ein neuer Einsatz im Booster, danach füllt sich die Einsatz-Leiste (3 Plätze)
for(let seed=0;seed<300;seed++){const deck={...initial},pity={},random=seeded(seed);
  for(let w=1;w<=GEAR_PACKS;w++){const p=packFor(deck,pity,w,1,random).pack;assert.equal(p.length,4);assert(p.some(c=>c.kind==='new'&&isGear(c.id)));assert(p.some(c=>c.kind==='new'&&CARDS[c.id].units?.length));for(const c of p)deck[c.id]=(deck[c.id]||0)+1;}
  assert(Object.keys(deck).filter(isGear).length>=3);}
for(const due of [{epic:4},{legendary:14,epic:4}]){
  const p=packFor(initial,{...due},10,3,seeded(55)).pack;
  assert(p.some(c=>c.kind==='new'&&CARDS[c.id].units?.length));
  assert(p.some(c=>CARDS[c.id].rarity==='legendary'||(!due.legendary&&CARDS[c.id].rarity==='epic')));
  assert(p.filter(c=>c.kind==='more').length>=2);
}
const units=Object.fromEntries([...CARD_START,...CARD_UNLOCKS.filter(id=>CARDS[id].units)].map(id=>[id,1]));
assert(packFor(units,{},20,1,seeded(2)).pack.some(c=>c.kind==='new'&&!CARDS[c.id].units));
const full=Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1]));
assert(packFor(full,{},40,1,seeded(2)).pack.every(c=>c.kind==='more'));
const maxed=Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,deckCardCap(id)]));
assert.equal(packFor(maxed,{},40),null);
// Jede simulierte Karriere schaltet Einheiten zuerst frei, ohne Besitzlimits zu überschreiten.
for(let seed=1;seed<=20;seed++){
  const deck={...initial},pity={},random=seeded(seed);
  for(let win=1;win<=150;win++){
    const unseen=CARD_UNLOCKS.filter(id=>!deck[id]&&CARDS[id].units);
    const offer=packFor(deck,pity,win,1,random);
    if(!offer){assert(!unseen.length);break;}
    if(unseen.length)assert(offer.pack.some(c=>c.kind==='new'&&unseen.includes(c.id)));
    assert(offer.pack.length<=4);assert.equal(new Set(offer.pack.map(c=>c.id)).size,offer.pack.length);
    for(const {id,kind} of offer.pack){assert.equal(kind==='new',!deck[id]);deck[id]=(deck[id]||0)+1;assert(deck[id]<=deckCardCap(id));}
  }
}
console.log('1000 Booster sowie 20 Karrieren: Einheiten-Garantie, Verstärkungen, Bonusplatz, Seltenheit und Besitzlimits geprüft.');
