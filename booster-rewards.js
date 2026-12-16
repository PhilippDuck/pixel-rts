import { CARDS, CARD_UNLOCKS, GEAR_PACKS, isGear } from './game-data.js';
import { deckCardCap } from './deck.js';

const rarityRank=id=>['common','rare','epic','legendary'].indexOf(CARDS[id].rarity);
export const starBonus = stars => ({ 1: [0, 0], 1.5: [.1, .1], 2: [.2, .25], 2.5: [.35, .5], 3: [.5, 1] }[stars] || [0, 0]);

// Booster-Gewichte gelten pro Ziehung: zuerst Seltenheit, dann gleichverteilt eine verfügbare Karte.
function rewardPick(pool, wins, minRank = 0, stars = 1, random = Math.random) {
  const progress = Math.min(1, Math.max(0, (wins - 1) / 19)), weights = [55 - 15 * progress, 30, 12 + 10 * progress, 3 + 5 * progress];
  const [epic, legendary] = starBonus(stars);
  const extraE = weights[2] * epic, extraL = weights[3] * legendary;
  weights[0] -= extraE + extraL; weights[2] += extraE; weights[3] += extraL;
  const groups = weights.map((w, rank) => pool.filter(id => rarityRank(id) === rank && rank >= minRank));
  let roll = random() * weights.reduce((n, w, rank) => n + (groups[rank].length ? w : 0), 0);
  for (let rank = 0; rank < groups.length; rank++) {
    if (!groups[rank].length) continue;
    roll -= weights[rank];
    if (roll < 0) return groups[rank][Math.floor(random() * groups[rank].length)];
  }
  return null;
}

// Vier Plätze: eine neue Einheit, zwei bekannte Exemplare und eine flexible Bonuskarte.
// packNo: laufende Nummer des Boosters (Einsatz-Garantie der ersten Booster), standardmäßig die Siegzahl
export function packFor(deck,pity,wins,stars=1,random=Math.random,packNo=wins) {
  const fresh=CARD_UNLOCKS.filter(id=>!deck[id]);
  const known=Object.keys(deck).filter(id=>CARDS[id]&&!CARDS[id].stance&&deck[id]>0&&deck[id]<deckCardCap(id));
  const pack=[];
  const add=(pool,kind,rank=0)=>{
    const id=rewardPick(pool,wins,rank,stars,random);
    if(!id)return false;
    const source=kind==='new'?fresh:known;
    source.splice(source.indexOf(id),1);
    pack.push({id,kind});return true;
  };
  const due=(pity.legendary||0)>=14?3:(pity.epic||0)>=4?2:0;
  const outstanding=()=>pack.some(p=>rarityRank(p.id)>=due)?0:due;
  // Die Einheiten-Garantie hat Vorrang vor der Seltenheitsgarantie.
  const units=fresh.filter(id=>CARDS[id].units?.length);
  const guaranteed=add(units,'new',due)||add(units,'new')||add(fresh,'new',due)||add(fresh,'new');
  // Zwei Verstärkungen reservieren, sofern noch Exemplare unter dem Besitzlimit liegen.
  for(let i=0;i<2;i++)if(!add(known,'more',outstanding()))add(known,'more');
  // Erste Booster (Nr. 1–GEAR_PACKS): sicher ein neuer Einsatz, damit die drei Plätze der Einsatz-Leiste schnell gefüllt sind
  const gearNew=()=>fresh.filter(isGear);
  const gearSlot=packNo<=GEAR_PACKS&&!pack.some(p=>isGear(p.id))&&(add(gearNew(),'new',outstanding())||add(gearNew(),'new'));
  // Flexibler Platz: 50 % neue Karte, sonst bekannte Karte; Seltenheitsgarantie hat hier Vorrang.
  const preferNew=random()<.5;
  const flexible=(rank)=>preferNew?(add(fresh,'new',rank)||add(known,'more',rank)):(add(known,'more',rank)||add(fresh,'new',rank));
  const rank=outstanding();
  if(!gearSlot&&!flexible(rank)){
    if(rank===3&&(pity.epic||0)>=4&&!pack.some(p=>rarityRank(p.id)>=2)) {
      if(!flexible(2))flexible(0);
    }else flexible(0);
  }
  // Ist die Sammlung vollständig, kann auch der garantierte Platz eine Verstärkung werden.
  if(!guaranteed)add(known,'more',outstanding())||add(known,'more');
  if(!pack.length)return null;
  pity.epic=pack.some(p=>rarityRank(p.id)>=2)?0:(pity.epic||0)+1;
  pity.legendary=pack.some(p=>rarityRank(p.id)===3)?0:(pity.legendary||0)+1;
  return {pack,stars};
}
