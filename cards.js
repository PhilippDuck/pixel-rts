// Kartenmodus „Frontlinie“ (Auto-Battler): Der Spieler wählt nur Karten, Einheiten kämpfen selbst.
// Siegpunkte statt Öl: Wer weniger Bohrtürme hält, verliert laufend Punkte. Alle Zeiten in Spielzeit-Sekunden (1× = halbes Tempo).
import { TYPES, MULT, CARDS, FIELD_CARDS, RUSH_ACTIVE_LIMITS, SUPPLY, BUFF_TIME, SPIRIT_KILL, SPIRIT_CAPTURE, CARGO, SLOT, GEAR_MAX, GEAR_CD, GEAR_START, GEAR_CATCHUP, isGear } from './game-data.js';
import {missionRules,restoreMission} from './missions/index.js';
import {CARD_POINTS,RUSH_ZONE,towerCounts as countTowers,behind as towerDeficit} from './missions/conquest.js';
export {CARD_POINTS,CARD_DRAIN,CARD_OVERTIME,RUSH_ZONE} from './missions/conquest.js';
const isOrder = id => !!(CARDS[id].stance || CARDS[id].op || CARDS[id].buff);

export const CARD_EVERY = 15, CATCHUP = 2.5;   // Abstand zwischen zwei Händen nach einer Wahl (bei 1× = 30 s echte Zeit), je Bohrturm Rückstand 5 s früher
export const CARD_DECIDE = 5;   // Entscheidungsbalken (bei 1× = 10 s); danach bleiben die Karten einfach liegen
export const CARD_CAP = 40;     // höchstens so viele Einheiten je Seite
export const WAIT_GAIN = 1.5;  // Punkte pro Sekunde Spielzeit, solange nach Ablauf des Entscheidungsbalkens keine Karte gewählt ist
export const WAIT_CAP = 600;   // so hoch kann man durch Abwarten höchstens kommen
export const WAIT_STEP = 5;    // alle 5 s Spielzeit (bei 1× = 10 s echt) …
export const WAIT_GROW = 1.25; // … steigt der Abwarte-Gewinn um 25 %
// aktueller Abwarte-Gewinn (Punkte pro Sekunde Spielzeit): wächst stufenweise, je länger nach Ablauf des Balkens nichts gewählt wird
export const waitRate = (t, now) => WAIT_GAIN * WAIT_GROW ** Math.floor(Math.max(0, now - t.openT - CARD_DECIDE) / WAIT_STEP);
export const REROLL = 15;       // Neu würfeln kostet 15, 30, 60 … Punkte (je Runde verdoppelt)

// Flugabwehr ist im Rush eine Unterstützungseinheit, keine Speerspitze.
export const defensiveFlak = (u, stance) => (u.type === 'aa' || u.type === 'sam') && ['advance', 'gather', 'hold'].includes(stance);
export function flakPosition(u, ground, foes, objective, stance, compAt) {
  if (!defensiveFlak(u, stance)) return null;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), pos = u.pos;
  const comp = compAt(pos.x, pos.z);
  if (comp < 0) return null;
  // Nur sichtbare Bodengegner, die diese Flak besonders effektiv bekämpfen.
  const threat = foes.filter(f => f.alive && !f.def.building && f.def.dom === 'ground' && f.def.hits.includes('ground') &&
    (MULT[f.type]?.[u.type] ?? 1) >= 1.5 && dist(f.pos, pos) <= Math.max(8, f.def.range + 2) && compAt(f.pos.x, f.pos.z) === comp)
    .sort((a, b) => dist(a.pos, pos) - dist(b.pos, pos))[0];
  if (!threat && stance !== 'advance') return null; // Sammeln/Halten respektieren
  const front = threat?.pos || objective;
  if (!front) return null;
  let best = null, score = Infinity;
  for (const tank of ground) {
    if (tank.type !== 'tank' || tank.team !== u.team || !tank.alive || tank.board || tank.retreat || dist(tank.pos, pos) > 16 || compAt(tank.pos.x, tank.pos.z) !== comp) continue;
    const dx = front.x - tank.pos.x, dz = front.z - tank.pos.z, len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const goal = { x: tank.pos.x - dx / len * 4, z: tank.pos.z - dz / len * 4 };
    if (compAt(goal.x, goal.z) !== comp) continue;
    if (threat && dist(goal, front) < Math.max(6, dist(pos, front) - 0.5)) continue;
    const value = dist(pos, goal) + dist(tank.pos, front) * 0.15;
    if (value < score) { score = value; best = goal; }
  }
  if (best) return { goal: best, threat, cover: true };
  if (!threat) return null;
  // Keine Deckung: ein kurzer Ausweichweg, nicht pauschal zurück zum HQ.
  const dx = pos.x - front.x, dz = pos.z - front.z, len = Math.hypot(dx, dz) || 1;
  return { goal: { x: pos.x + dx / len * 6, z: pos.z + dz / len * 6 }, threat, cover: false };
}

// Heckenschützen suchen eine sichere Stellung hinter der Front, nicht den Eroberungspunkt.
export function sniperPositions(u, ground, foes, obj, stance, api, hq) {
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z), pos=u.pos, comp=api.compAt(pos.x,pos.z);
  if(comp<0||!obj)return [];
  const same=p=>api.compAt(p.x,p.z)===comp;
  const targets=foes.filter(f=>f.alive&&u.def.targetTypes.includes(f.type)&&same(f.pos)).sort((a,b)=>dist(a.pos,pos)-dist(b.pos,pos));
  const threats=foes.filter(f=>f.alive&&f.def.dom==='ground'&&api.canHit(f,u)&&same(f.pos)&&dist(f.pos,pos)<Math.max(6,f.def.veh?f.def.range+2:6))
    .sort((a,b)=>dist(a.pos,pos)-dist(b.pos,pos));
  const target=targets[0], danger=threats[0];
  const cover=p=>api.coverAt?.(p.x,p.z)||0;
  const clear=p=>!target||(api.shotClear?.(u,target,null,p)??true);
  const leaders=ground.filter(g=>g!==u&&g.alive&&!g.board&&!g.retreat&&g.def.range>0&&!g.def.arty&&!['sniper','aa','sam','medtruck','engtank'].includes(g.type)&&same(g.pos));
  const lead=leaders.sort((a,b)=>dist(a.pos,obj)-dist(b.pos,obj))[0];
  const away=(from,toward,amount)=>{const dx=from.x-toward.x,dz=from.z-toward.z,n=Math.hypot(dx,dz)||1;return {x:from.x+dx/n*amount,z:from.z+dz/n*amount};};
  const firing=target&&dist(pos,target.pos)<=u.def.range&&dist(pos,target.pos)>=7&&clear(pos);
  if(!danger&&firing&&cover(pos))return [pos];
  let anchor;
  if(danger)anchor=away(pos,danger.pos,5);
  else if(firing)anchor=pos;
  else if(stance==='hold'||stance==='gather')anchor=obj;
  else if(lead)anchor=away(lead.pos,obj,5);
  else {const home=hq?.pos||pos;anchor=away(obj,home,-Math.min(9,dist(obj,home)));} // ohne Begleitung neun Felder vor dem Einsatzziel stoppen
  const candidates=[pos];
  for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++)if(dx*dx+dz*dz<=16)candidates.push({x:Math.floor(anchor.x+dx)+.5,z:Math.floor(anchor.z+dz)+.5});
  const score=p=>{
    let value=dist(p,anchor)+.12*dist(p,pos)-cover(p)*3.5;
    if(danger)value+=Math.max(0,dist(pos,danger.pos)+2-dist(p,danger.pos))*12;
    if(target&&!danger){const d=dist(p,target.pos);value+=Math.max(0,7-d)*8+Math.max(0,d-u.def.range)*3+(clear(p)?0:8);}
    if(lead&&!danger&&stance!=='hold'&&stance!=='gather')value+=Math.max(0,dist(lead.pos,obj)+2-dist(p,obj))*6;
    return value;
  };
  return candidates.filter(p=>same(p)&&(!danger||dist(p,danger.pos)>=dist(pos,danger.pos)-.1)).map(p=>({p,s:score(p)})).sort((a,b)=>a.s-b.s).map(c=>c.p);
}

export const RADIO_TEMPO = 0.18; // Funkturm: Wartezeit läuft 18 % schneller (≈ 15 % kürzer)
export function createCardMode(api) {
  let S = null;
  const rules=()=>missionRules(S?.mission?.id);
  const missionWorld=()=>({derricks:api.derricks(),units:api.units(),allied:api.allied,stowed:api.stowed,captureK:team=>buffOn(team,'spirit')?SPIRIT_CAPTURE:1});
  const capture=(d,dt)=>rules().capture(d,dt,missionWorld());
  const hqOutcome=(team,localTeam)=>rules().hqOutcome(missionWorld(),team,localTeam);
  const T = team => S.teams[team];
  // Leistungswerte liegen im Kartenzustand und werden mit dem Rush-Spielstand gespeichert.
  const rating = team => { const t = T(team); return t.rating ||= { picked: 0, used: 0, rerolls: 0, requested: 0, delivered: 0, minPts: t.pts }; };
  function noteDelivery(team, requested, delivered) {
    if (!api.human(team)) return;
    const r = rating(team); r.requested += requested; r.delivered += delivered;
  }
  const army = team => api.units().filter(u => u.alive && u.team === team && !u.def.building);
  const slotsFree = team => Math.max(0, CARD_CAP - army(team).length - (api.pendingDrops?.(team) || 0));
  const hqOf = team => api.units().find(u => u.alive && u.team === team && u.type === 'hq');

  // skill (0…1) = Stärke der KI-Seite: schnellere und genauere Kartenwahl
  function start(teams, decks, skill = {}, opts = {}) {
    const sc = opts.scale ?? 1, difficulty = opts.difficulty || {}; // größere Karten (höhere Stufe) = mehr Siegpunkte, späterer Nachspielzeit-Beginn, höherer Abwarte-Deckel
    const mission=missionRules(opts.mission??'conquest');
    S = { mission:mission.setup(opts), teams: {}, reservesCards: true, stage: opts.stage ?? null, frontT: 0, islands: !!opts.islands, scale: sc, startPts: mission.startPoints(sc) };
    for (const t of teams) S.teams[t] = { cardTempo: api.human(t) ? 1 : (difficulty.aiTempo ?? 1), pointDrain: api.human(t) ? (difficulty.playerDrain ?? 1) : 1, pts: S.startPts, deck: decks[t].slice(), gear: gearOf(decks[t]), pile: pileOf(decks[t].slice()), discard: [], hand: [], stash: [], pendingAim: null, pendingGear: null, nextT: api.human(t) ? 1 : (difficulty.aiStart ?? 1), openT: 0, rerolls: 0, aiT: 0, obj: null, skill: skill[t] ?? 0.3, stance: 'advance', stanceT: 0, buffs: {} };
  }
  // 3 verschiedene Karten aus dem Deck (bei kleinem Deck auch doppelt)
  // Hand: 2 Einheitenkarten (Truppen) + 1 beliebige weitere (höchstens eine Befehlskarte); kleine Decks dürfen doppeln
  // Kartenstapel: gemischter Nachziehstapel (Kopien = Häufigkeit), Hand und Ablage; ist der Stapel leer, wird die Ablage neu gemischt.
  // Hand = 2 Einheitenkarten + 1 beliebige; passt eine Karte gerade nicht (Schiff ohne Werft, Grundkarte neben großer Variante), bleibt sie im Stapel liegen
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(api.rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // Auch geparkte oder verladene Einheiten zählen; erst ein Verlust gibt einen Platz frei.
  const activeFree = (team, type) => !RUSH_ACTIVE_LIMITS[type] || api.units().filter(u => u.alive && u.team === team && u.type === type).length < RUSH_ACTIVE_LIMITS[type];
  const canDeployCard = (team, id) => {
    const card = CARDS[id];
    return (!FIELD_CARDS[id]||api.fieldAvailable?.(team,id)!==false) && (!card.units || card.units.every(([type]) => activeFree(team, type))) &&
      (card.build !== 'supplypost' || !api.units().some(u => u.alive && u.team === team && u.type === 'supplypost' && u.built < 1));
  };
  function deal(team, now) {
    const t = T(team); if (t.hand.length) t.discard.push(...t.hand);
    const clash = (id, hand) => hand.some(h => CARDS[h].alt === id || CARDS[id].alt === h || (CARDS[id].alt && CARDS[id].alt === CARDS[h].alt)); // nie Grundkarte und große Variante zusammen
    const usable = id => !CARDS[id].units || !CARDS[id].units.some(([ty]) => TYPES[ty].dom === 'sea') || api.hasYard(team); // Schiffe nur mit Werft
    const hand = [], fits = (id, troop) => usable(id) && canDeployCard(team, id) && !reserved(t, id) && !hand.includes(id) && !clash(id, hand) && (!troop || !!CARDS[id].units);
    const take = troop => { for (let r = 0; r < 2; r++) { const i = t.pile.findIndex(id => fits(id, troop)); if (i >= 0) return t.pile.splice(i, 1)[0]; if (!t.discard.length) break; t.pile.push(...shuffle(t.discard)); t.discard = []; } return null; };
    while (hand.length < 2) { const id = take(true); if (!id) break; hand.push(id); }
    while (hand.length < 3) { const id = take(false); if (!id) break; hand.push(id); }
    t.counter = counterGuarantee(team, t, hand, id => usable(id) && canDeployCard(team, id) && !reserved(t, id), clash);
    if (!hand.length && t.nextT <= now) t.nextT = now + 1; // Keine Karten aus dem Deck erfinden, falls alle Exemplare blockiert sind.
    t.hand = hand; t.openT = now; t.banked = 0;
  }
  // ---------- Konter-Garantie ----------
  // Gefährlichste gegnerische Einheit: vor allem, wer zuletzt am meisten Wert vernichtet hat (Schaden klingt mit Halbwertszeit HURT_HALF ab),
  // dazu ein kleiner Anteil für gesehene Truppen (Wert), damit es auch vor dem ersten Gefecht einen Vorschlag gibt (ab zwei gesehenen Einheiten).
  const HURT_HALF = 45, SEEN_WEIGHT = 0.15;
  function noteDamage(team, type, value, now) {
    const t = S?.teams[team]; if (!t || !TYPES[type] || !(value > 0)) return; const h = (t.hurt ||= {}), e = h[type];
    h[type] = { v: (e ? e.v * 0.5 ** ((now - e.t) / HURT_HALF) : 0) + value, t: now };
  }
  function hurtBy(team, now = api.now?.() ?? 0) { const h = S?.teams[team]?.hurt || {}, o = {}; for (const [k, e] of Object.entries(h)) { const v = e.v * 0.5 ** (Math.max(0, now - e.t) / HURT_HALF); if (v >= 1) o[k] = v; } return o; }
  function topThreat(team) {
    const seen = api.seenTypes(team) || {}, hurt = hurtBy(team), score = {}; let n = 0;
    for (const [k, c] of Object.entries(seen)) { if (!TYPES[k] || TYPES[k].building || !c) continue; n += c; score[k] = (score[k] || 0) + (TYPES[k].cost || 80) * c * SEEN_WEIGHT; }
    for (const [k, v] of Object.entries(hurt)) if (!TYPES[k]?.building) score[k] = (score[k] || 0) + v;
    if (n < 2 && !Object.keys(hurt).length) return null;
    let best = null, bv = 0; for (const [k, v] of Object.entries(score)) if (v > bv) { bv = v; best = k; } return best;
  }
  // Kontergüte einer Karte gegen einen Typ: beste Kontergüte (unitCounter) ihrer bewaffneten Einheiten bzw. ihrer Stellung
  // Torpedos (U-Boot) rechnen nicht über MULT: ein Treffer nimmt großen Schiffen 55 %, kleinen alles – gegen Überwasserschiffe daher ein starker Konter
  const hitsDom = (a, b) => TYPES[a].dmg > 0 && !!TYPES[a].hits?.includes(TYPES[b].dom);
  const dmgFactor = (a, b) => !hitsDom(a, b) ? 0 : a === 'sub' ? (TYPES[b].dom === 'sea' && b !== 'sub' ? 2 : 0) : MULT[a]?.[b] ?? 1;
  // v332: beide Richtungen – eigener Schadensfaktor geteilt durch die Wurzel des gegnerischen (mind. 0,5, wenn er nicht zurückschießen kann).
  // Ohne eigenen Bonusschaden (Faktor ≤ 1) ist eine Einheit kein Konter. Panzer → Panzerjäger: 1,8 / √3,2 ≈ 1,0 (kein Konter), Panzerjäger → Panzer ≈ 2,4.
  const unitCounter = (u, foe) => { const m = dmgFactor(u, foe); if (!m) return 0; const v = m / Math.sqrt(Math.max(0.5, dmgFactor(foe, u))); return m <= 1 ? Math.min(1, v) : v; };
  const counterValue = (id, foe) => { const c = CARDS[id], types = c.units ? c.units.map(([u]) => u) : c.build ? [c.build] : []; return Math.max(0, ...types.map(u => unitCounter(u, foe))); };
  const STRONG = 1.5, WEAK = 1.15; // starker Konter; ohne starken im Deck reicht der beste spürbar überlegene
  // Hat die Hand keinen starken Konter gegen die Hauptbedrohung, wird eine Karte gegen den besten passenden aus Stapel oder Ablage getauscht:
  // Einheitenkarte ersetzt die schwächste Einheitenkarte, Stellung ersetzt die dritte (freie) Karte – die Hand bleibt bei zwei Einheiten.
  function counterGuarantee(team, t, hand, ok, clash) {
    const foe = topThreat(team); if (!foe || !hand.length) return null;
    const val = id => counterValue(id, foe), best = hand.reduce((b, id) => val(id) > val(b) ? id : b, hand[0]);
    if (val(best) >= STRONG) return { id: best, vs: foe };
    let pick = null;
    for (const src of [t.pile, t.discard]) for (const [j, id] of src.entries()) {
      const v = val(id); if (v < WEAK || v <= val(best) || !ok(id) || (pick && v <= pick.v)) continue;
      const slots = hand.map((h, i) => i).filter(i => CARDS[id].units ? !!CARDS[hand[i]].units : !CARDS[hand[i]].units || hand.filter(h => CARDS[h].units).length > 2);
      const slot = slots.sort((a, b) => val(hand[a]) - val(hand[b]))[0]; if (slot == null) continue;
      const rest = hand.filter((_, i) => i !== slot); if (rest.includes(id) || clash(id, rest)) continue;
      pick = { id, j, v, src, slot };
    }
    if (pick) { pick.src.splice(pick.j, 1); t.pile.push(hand[pick.slot]); hand[pick.slot] = pick.id; return { id: pick.id, vs: foe }; }
    return val(best) >= WEAK ? { id: best, vs: foe } : null;
  }
  const reserved = (t, id) => t.pendingAim === id || (t.stash || []).includes(id);
  const pileOf = deck => shuffle(deck.filter(id => !CARDS[id].stance && !inGear(deck, id))); // Haltungen und Einsätze der Leiste sind feste Knöpfe, keine Stapelkarten
  // ---------- Einsatz-Leiste ----------
  // Bis zu GEAR_MAX verschiedene Einsätze aus dem Deck (häufigste zuerst) liegen als Knöpfe bereit und laden sich auf (c 0…1).
  function gearIds(deck) { const n = {}; for (const id of deck) if (isGear(id)) n[id] = (n[id] || 0) + 1; return Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, GEAR_MAX); }
  const inGear = (deck, id) => isGear(id) && gearIds(deck).includes(id);
  const gearOf = deck => gearIds(deck).map(id => ({ id, c: GEAR_START }));
  const gearTime = id => GEAR_CD[id] ?? 50;
  // Auslösbar: voll geladen, kein anderes Ziel offen, Einsatz gerade möglich (Fallschirm braucht freie Plätze)
  function gearReady(team, i) {
    const t = T(team), g = t?.gear?.[i]; if (!g || g.c < 1 || t.pendingAim) return false; const card = CARDS[g.id];
    return canDeployCard(team, g.id) && !(card.drop && slotsFree(team) < card.drop.length);
  }
  function useGear(team, i, now) {
    if (!gearReady(team, i)) return null; const t = T(team), g = t.gear[i]; g.c = 0; g.fullT = null;
    const result = applyCard(team, g.id, now); if (result?.aim) { t.pendingAim = g.id; t.pendingGear = i; }
    return result && { ...result, gear: true };
  }
  function gearTick(team, t, dt, now) {
    if (!t.gear?.length) return; const k = 1 + GEAR_CATCHUP * behind(team);
    for (const [i, g] of t.gear.entries()) { if (t.pendingGear === i && t.pendingAim) continue; if (g.c < 1) { g.c = Math.min(1, g.c + dt * k / gearTime(g.id)); if (g.c >= 1) g.fullT = now; } }
  }
  // KI: Einsatz zünden, sobald er sich lohnt; liegt er schon lange voll, reicht ein kleinerer Nutzen (Ladung soll nicht verfallen)
  function aiUseGear(team, now) {
    const t = T(team); if (!t.gear?.length || t.pendingAim) return;
    let best = -1, bv = 0; t.gear.forEach((g, i) => { if (!gearReady(team, i)) return; const v = valueNow(team, g.id), need = now - (g.fullT ?? now) > 25 ? USE_AT * 0.4 : USE_AT; if (v >= need && v > bv) { bv = v; best = i; } });
    if (best >= 0) { const r = useGear(team, best, now); if (r) api.played?.(team, r); }
  }
  function pileInfo(team) { const t = T(team); return t ? { pile: t.pile.length, discard: t.discard.length } : null; }
  function towerCounts(){return countTowers(api.derricks());}
  // Aufholen: wie viele Türme fehlen im Vergleich zum stärksten Gegner?
  function behind(team){return towerDeficit(S.teams,team,towerCounts(),api.allied);}
  // Neue Haltung gilt sofort: laufende Wege verwerfen, front() verteilt im selben Takt neue Ziele (Gefechte laufen weiter, Fähren und Einsteigende bleiben)
  function redirect(team, dom = null) {
    for (const u of army(team)) { if (dom && domOf(u) !== dom) continue; if (u.order) continue; // Turmbefehle laufen weiter
      u.holdSet = false; u.holdGoal = null; u.captureRig = null; u.cruiserGoal = null;
      if (u.def.dom !== 'air' && u.type !== 'transport' && !api.stowed(u) && !u.board) { u.path = null; u.supporting = false; if (['hold', 'gather'].includes(unitStance(u))) { u.attack = null; u.hunt = null; } }
    }
  }
  // Haltung jederzeit wählbar: Vorrücken immer, die anderen, sobald ihre Karte freigeschaltet (im Deck) ist
  // Alle erlaubten Haltungen (intern, auch für die KI); seit v367 sind Sammeln und Großangriff keine Knöpfe mehr, sondern Aufträge (`stances` = Knöpfe)
  function allStances(team) { const t = T(team); return ['advance', ...['gather', 'assault', 'hold', 'retreat'].filter(st => t.deck.some(id => CARDS[id].stance === st))]; }
  const ORDER_STANCES = ['gather', 'assault'];
  function stances(team) { return allStances(team).filter(st => !ORDER_STANCES.includes(st)); }
  // Gattungen (v363): Land, Luft, See können eine eigene Haltung haben; ohne eigene gilt die Haltung „Alle“ (t.stance)
  const DOMS = ['land', 'air', 'sea'];
  const domOf = u => u.def.dom === 'air' ? 'air' : u.def.dom === 'sea' ? 'sea' : 'land'; // Bodentruppen im Boot bleiben Land
  function stanceOf(team, dom) { const t = T(team); return t ? (dom && t.domStance?.[dom]) || t.stance : null; }
  function unitStance(u) { return S?.teams[u.team] ? stanceOf(u.team, domOf(u)) : null; }
  function objFor(u) { const t = S?.teams[u.team]; return t ? t.objs?.[domOf(u)] || t.obj : null; }
  function setStance(team, st, now, dom = null) {
    const t = T(team); if (!t || !allStances(team).includes(st)) return false;
    if (!dom || dom === 'all') { if (t.stance === st && !Object.keys(t.domStance || {}).length) return false; t.stance = st; t.domStance = {}; dom = null; }
    else { if (!DOMS.includes(dom) || stanceOf(team, dom) === st) return false; t.domStance ||= {}; if (st === t.stance) delete t.domStance[dom]; else t.domStance[dom] = st; }
    if (st === 'retreat') for (const o of t.orders || []) if (!dom || o.dom === dom) endOrder(team, o); // Rückzug hebt Turmbefehle der Gattung auf
    t.stanceT = now; S.frontT = 0; redirect(team, dom); return true;
  }
  // KI prüft regelmäßig, welche Haltung zur Lage passt (starke KI öfter)
  function aiStance(team, now) {
    // Lage: Kräfteverhältnis r (eigene Armee gegen gesehene gegnerische), Türme-Vorsprung, Gesundheit. Wer hinten liegt, verliert Punkte und muss raus.
    const t = T(team), seen = api.seenTypes(team), list = army(team), own = list.reduce((a, u) => a + u.def.cost * u.hp / u.def.hp, 0);
    const foe = Object.entries(seen).reduce((a, [k, n]) => a + TYPES[k].cost * n, 0) || 1, r = own / foe, lead = towerLead(team);
    const hp = list.reduce((a, u) => a + u.hp / u.def.hp, 0) / Math.max(1, list.length), has = st => allStances(team).includes(st);
    let want = 'advance';
    if (has('retreat') && r < 0.45 && hp < 0.5 && own > 300 && now - (t.retreatT || -99) > 90) { want = 'retreat'; t.retreatT = now; }
    else if (t.stance === 'retreat' && now - t.stanceT < 20) want = 'retreat';
    else if (lead < 0) want = r > 1.1 && has('assault') ? 'assault' : r < 0.7 && has('gather') && now - (t.gatherT || -99) > 50 ? 'gather' : 'advance'; // im Rückstand höchstens kurz sammeln
    else if (lead > 0) want = r > 1.4 && has('assault') ? 'assault' : r < 0.8 && has('hold') ? 'hold' : 'advance';
    else want = r > 1.3 && has('assault') ? 'assault' : 'advance';
    if (t.stance === 'gather' && want === 'gather' && now - t.stanceT > 20) want = 'advance'; // genug gesammelt
    if (want === 'gather' && t.stance !== 'gather') t.gatherT = now;
    if (want !== t.stance) setStance(team, want, now); // gleiche Haltung: Gattungs-Haltungen (aiDomStance) bleiben
  }
  function rerollCost(team) { return REROLL * 2 ** T(team).rerolls; }
  function reroll(team, now) {
    const t = T(team), c = rerollCost(team); if (t.pendingAim || !t.hand.length || t.pts <= c + 1) return false;
    t.pts -= c; if (api.human(team)) { const r = rating(team); r.rerolls++; r.minPts = Math.min(r.minPts, t.pts); } t.rerolls++; const q = t.queued; deal(team, now); t.queued = q; t.pre = null; return true;
  }
  // Vormerken: Karte der kommenden Hand wählen (erneut tippen hebt auf); gespielt wird, sobald der Balken voll ist
  function preselect(team, i) { const t = T(team); if (!t.queued || !t.hand[i] || t.pendingAim) return false; t.pre = t.pre === i ? null : i; return true; }
  // Karte ausspielen: Einheiten an der Basis bzw. im Hangar; bei voller Armee heilt sie stattdessen alle eigenen Einheiten
  function pick(team, i, now, auto) {
    const t = T(team), id = t.hand[i]; if (!id || t.pendingAim || reserved(t, id) || !canDeployCard(team, id) || (t.queued && !auto)) return null;
    if (api.human(team)) rating(team).picked++;
    const card = CARDS[id]; t.stash ||= [];
    const keep = t.stash.length < STASH_MAX && (api.human(team) ? !card.units && !card.stance && !S.noStash : aiStashable(id) && valueNow(team, id) < USE_AT);
    // Nur die nicht gewählten Karten werden sofort abgelegt. Das gewählte Exemplar
    // bleibt im Vorrat/Zielfenster oder kommt nach seinem Einsatz auf die Ablage.
    t.discard.push(...t.hand.filter((_, j) => j !== i)); t.hand = []; t.rerolls = 0; t.pre = null; t.queued = false;
    t.nextT = now + Math.max(CARD_EVERY * 0.4, CARD_EVERY * (card.slow || 1) * (api.human(team) ? 1 : (t.cardTempo ?? 1) * (1 - 0.25 * t.skill)) - CATCHUP * behind(team) / (t.cardTempo ?? 1)); t.waitLen = t.nextT - now;
    let result;
    if (keep) { t.stash.push(id); result = { id, stash: true }; }
    else result = playCard(team, id, now);
    if (api.human(team)) { deal(team, now); t.queued = true; }
    return result;
  }
  const STASH_MAX = 5, USE_AT = 150;
  // KI-Vorrat: Befehle/Einsätze/Feldlazarett (keine Stellungen, keine Haltungen) aufheben und auslösen, sobald sie sich lohnen
  const aiStashable = id => (isOrder(id) || CARDS[id].heal) && !CARDS[id].stance;
  function valueNow(team, id) { const c = CARDS[id]; return c.heal ? army(team).reduce((a, u) => a + (u.def.hp - u.hp) * 1.2, 0) : orderScore(team, c, api.seenTypes(team)); }
  function aiUseStash(team, now) { const t = T(team); if (!t.stash || !t.stash.length) return; let best = -1, bv = USE_AT; t.stash.forEach((id, i) => { const v = valueNow(team, id); if (v >= bv) { bv = v; best = i; } }); if (best >= 0) useStash(team, best, now); }
  // Vorrat: Karte an Stelle i auslösen (Ziel-Karten fragen danach nach dem Ort)
  function useStash(team, i, now) { const t = T(team); if (!t || t.pendingAim || !t.stash?.[i] || !canDeployCard(team, t.stash[i])) return null; const id = t.stash.splice(i, 1)[0]; return playCard(team, id, now); }
  function playCard(team, id, now) {
    const t = T(team), result = applyCard(team, id, now);
    if (result?.aim) t.pendingAim = id;
    else t.discard.push(id);
    return result;
  }
  function completeAim(team) {
    const t = T(team); if (!t?.pendingAim) return;
    if (t.pendingGear != null) t.pendingGear = null; else t.discard.push(t.pendingAim); t.pendingAim = null;
  }
  // Abbruch vor tatsächlichem Einsatz: das reservierte Exemplar bleibt erhalten.
  function cancelAim(team) {
    const t = T(team); if (!t?.pendingAim) return null;
    const id = t.pendingAim; t.pendingAim = null;
    if (api.human(team)) { const r = rating(team); r.used = Math.max(0, r.used - 1); }
    if (t.pendingGear != null) { const g = t.gear?.[t.pendingGear]; if (g) { g.c = 1; g.fullT = api.now(); } t.pendingGear = null; return 'gear'; } // Einsatz-Leiste: Ladung zurück
    t.stash ||= [];
    if (t.stash.length < STASH_MAX && !t.stash.includes(id)) { t.stash.push(id); return 'stash'; }
    t.discard.push(id); return 'discard';
  }
  // Einführung: ein echtes Exemplar aus Hand/Nachzieh-/Ablagestapel in den Vorrat bewegen.
  function tutorialStash(team, id) {
    const t = T(team); if (!t || reserved(t, id) || t.stash?.length) return false;
    for (const pile of [t.pile, t.discard, t.hand]) {
      const index = pile.indexOf(id); if (index < 0) continue;
      pile.splice(index, 1); if (pile === t.hand) t.pre = null;
      (t.stash ||= []).push(id);
      // Weitere echte Kopien dürfen nicht gleichzeitig in der Hand sichtbar bleiben.
      const held = t.hand.filter(c => c === id);
      if (held.length) { t.hand = t.hand.filter(c => c !== id); t.discard.push(...held); t.pre = null; }
      return true;
    }
    return false;
  }
  // Nur über die geschützte Labor-Oberfläche aufgerufen; ändert keine Sammlung.
  function labGrant(team,id) {
    const t=T(team);
    if(!t||!CARDS[id]||CARDS[id].stance||t.pendingAim||t.stash?.length||reserved(t,id))return false;
    if(tutorialStash(team,id))return true;
    (t.stash||=[]).push(id);return true;
  }
  function applyCard(team, id, now) {
    const t = T(team), card = CARDS[id], hq = hqOf(team); let n = 0; const full = slotsFree(team) <= 0;
    if (api.human(team) && !card.stance) rating(team).used++;
    (t.played ||= {})[id] = (t.played[id] || 0) + 1; // für den Endbildschirm: welche Karten das Team eingesetzt hat
    if (!card.stance) api.used?.(team, id); if (card.heal) t.healFx = now + 3; // Anzeige: wer setzt was ein
    if (card.stance) { t.stance = card.stance; t.stanceT = now; S.frontT = 0; redirect(team); return { id, order: true }; }
    if (card.heal) { healAll(team, true); return { id, heal: true }; }
    if (card.buff) { t.buffs[card.buff] = now + BUFF_TIME; return { id, order: true }; }
    if (card.drop && slotsFree(team) < card.drop.length) { noteDelivery(team, card.drop.length, 0); healAll(team, true); t.healFx = now + 3; return { id, heal: true }; }
    if (card.aim) {
      if (api.human(team)) return { id, order: true, aim: card.op };
      const l = autoLine(team, card.op), ok = l && api.lineStrike(team, card.op, l.a, l.b);
      if (card.drop && !ok) { healAll(team, true); t.healFx = now + 3; return { id, heal: true }; }
      return { id, order: true };
    } // Ziel-Einsatz: Spieler tippt die Linie, KI wählt selbst
    if (card.op === 'barrage') { const c = cluster(team); if (c) api.strike(team, c.x, c.z, 3.2, 70, 3); return { id, order: true }; }
    if (card.op === 'jam') { for (const [o, ot] of Object.entries(S.teams)) if (!api.allied(o, team)) { if (ot.hand.length) ot.openT = now; ot.nextT = Math.max(ot.nextT, now) + 10; ot.jamT = now + 10; } return { id, order: true }; }
    if (card.op === 'scout') { const d = scoutFlight(team, now); return d ? { id, order: true } : { id, heal: false, n: 0 }; }
    if (card.build && api.human(team)) return { id, aim: 'build', build: card.build }; // Spieler wählt den Bohrturm (bzw. das Ufer) per Tipp
    if (card.build) { const b = buildCard(team, card.build); return b ? { id, n: 1 } : (healAll(team), { id, heal: true }); }
    if (!full && hq && card.units) for (const [type, cnt] of card.units) for (let k = 0; k < cnt; k++) if (slotsFree(team) >= (TYPES[type].carry ? 2 : 1) && spawnAt(team, type, hq)) n++;
    if (card.units) noteDelivery(team, card.units.reduce((sum, [, count]) => sum + count, 0), n);
    if (!n) { for (const u of api.units()) if (u.alive && u.team === team && !u.def.building) { if (u.hp < u.def.hp) u.healing = now + 2.4; u.hp = u.def.hp; } t.healFx = now + 3; return { id, heal: true }; }
    return { id, n };
  }
  // Erkunden ist ein einmaliger Kartenüberflug, keine dauerhaft ausgebildete Drohne.
  function scoutFlight(team, now) {
    const hq = hqOf(team), foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team));
    return hq && foe ? api.scoutFlight?.(team, now, hq.pos, foe.pos) : null;
  }
  // Linie für Ziel-Einsätze (KI, oder wenn der Spieler nicht zielt): quer zur Front durch die größte Feindgruppe, Nebel vor die eigenen kämpfenden Truppen
  function autoLine(team, kind) {
    const hq = hqOf(team), foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); if (!hq || !foe) return null;
    if (FIELD_CARDS[kind]) return api.autoFieldLine?.(team,kind)??null;
    if (CARDS[kind]?.drop) { const o = objective(team), p = api.autoDropTarget(team, kind, o); return p ? { a: p, b: p } : null; }
    let c = cluster(team, kind === 'napalm' ? { soldier: 1.6, atinf: 1.6, sniper: 1.6 } : kind === 'bombrun' ? { tank: 1.5, ifv: 1.3, aa: 1.3, sam: 1.3, mrls: 1.3, arty: 1.3, bunker: 1.3, cannon: 1.3, flak: 1.3 } : null);
    if (kind === 'smoke') { const f = army(team).filter(u => u.def.dom === 'ground' && api.now() - (u.hitAt ?? -99) < 4); if (f.length) c = { x: f.reduce((a, u) => a + u.pos.x, 0) / f.length, z: f.reduce((a, u) => a + u.pos.z, 0) / f.length }; }
    if (!c) return null; const dx = foe.pos.x - hq.pos.x, dz = foe.pos.z - hq.pos.z, n = Math.hypot(dx, dz) || 1, px = -dz / n * 4, pz = dx / n * 4;
    return { a: { x: c.x - px, z: c.z - pz }, b: { x: c.x + px, z: c.z + pz } };
  }
  // größte gesehene Feindgruppe (Bodentruppen/Stellungen) für das Sperrfeuer
  function cluster(team, wt = null) {
    const foes = api.seenFoes(team); let best = null, bv = 0;
    for (const a of foes) { let v = 0; for (const b of foes) if (Math.hypot(a.x - b.x, a.z - b.z) < 3.5) v += TYPES[b.type].cost * (wt ? wt[b.type] ?? 0.6 : 1); if (v > bv) { bv = v; best = a; } }
    return best && { x: best.x, z: best.z, v: bv };
  }
  const buffOn = (team, k) => !!(S && S.teams[team] && S.teams[team].buffs[k] > api.now());
  function healAll(team, troopsOnly = false) { for (const u of api.units()) if (u.alive && u.team === team && (!troopsOnly || !u.def.building)) { if (u.hp < u.def.hp) u.healing = api.now() + 2.4; u.hp = u.def.hp; } }
  // Stellung am vordersten eigenen Land-Bohrturm (Richtung Gegner), sonst am HQ; baut sich in der normalen Bauzeit auf
  function buildAtFront(team, type) {
    const hq = hqOf(team), foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); if (!hq) return null;
    const mine = api.derricks().filter(d => !d.water && d.owner === team).sort((a, b) => api.dist(a.pos, foe ? foe.pos : hq.pos) - api.dist(b.pos, foe ? foe.pos : hq.pos));
    const at = mine[0] ? mine[0].pos : hq.pos, dx = foe ? Math.sign(foe.pos.x - at.x) * 2 : 0, dz = foe ? Math.sign(foe.pos.z - at.z) * 2 : 0;
    const p = api.freeSpot(at.x + dx, at.z + dz, type, 8, false); return p ? api.placeBuilding(team, type, p[0], p[1]) : null;
  }
  // Stellung ohne gewählten Ort: Küstenstellung ans Ufer, sonst an den vordersten eigenen Bohrturm
  function buildCard(team, type) { if (type === 'supplypost') return api.supplyBuild(team); return TYPES[type].hits.includes('sea') && !TYPES[type].hits.includes('ground') ? api.coastBuild(team, type) : buildAtFront(team, type); }
  function spawnAt(team, type, hq) {
    const u = spawnRaw(team, type, hq); if (u) api.noteBuilt(team, type); return u;
  }
  function spawnRaw(team, type, hq) {
    if (!activeFree(team, type)) return null;
    const d = TYPES[type];
    if (d.dom === 'air') {
      // im Rush keine Hangar-Obergrenze (Grenze ist CARD_CAP); Start am Landeplatz, der am nächsten am Gegner liegt (Träger vorn), Bomber nur vom Flugplatz
      const foeHq = api.units().find(b => b.alive && b.type === 'hq' && !api.allied(b.team, team));
      const fields = api.units().filter(b => b.alive && b.team === team && (b.type === 'airfield' || (b.type === 'carrier' && !d.bombs))).sort((a, b) => foeHq ? api.dist(a.pos, foeHq.pos) - api.dist(b.pos, foeHq.pos) : 0), fld = fields[0];
      if (!fld) return null; const u = api.spawn(type, team, fld.pos.x, fld.pos.z); u.home = fld; u.state = 'parked'; u.anchor.set(fld.pos.x, 0, fld.pos.z); u.wave = true; return u;
    }
    if (d.dom === 'sea') {
      const yd = api.units().find(b => b.alive && b.team === team && b.type === 'yard');
      let p = yd && api.launchSpot(yd.pos.x, yd.pos.z, type);
      if (!p && type === 'transport' && hq) p = api.coastSpot(hq.pos.x, hq.pos.z, api.compAt(hq.pos.x, hq.pos.z), { type, def: d }, 70);
      if (!p) return null;
      const u = api.spawn(type, team, p[0], p[1]); u.wave = true;
      if (d.carry) { const c = api.spawn(d.carry, team, p[0], p[1]); c.wave = true; api.loadUnit(c, u); }
      return u;
    }
    const foe = api.units().find(b => b.alive && b.type === 'hq' && !api.allied(b.team, team)), fx = foe ? foe.pos.x - hq.pos.x : 0, fz = foe ? foe.pos.z - hq.pos.z : 1, fn = Math.hypot(fx, fz) || 1;
    const post = api.units().filter(b => b.alive && b.team === team && b.type === 'supplypost' && b.built >= 1 && b.supplyDerrick?.owner === team).sort((a, b) => api.dist(a.pos, objective(team) || hq.pos) - api.dist(b.pos, objective(team) || hq.pos))[0];
    const p = post && api.groundSpot ? api.groundSpot(post.pos.x, post.pos.z, type, 8, api.compAt(post.pos.x, post.pos.z)) : null;
    const q = p || api.freeSpot(hq.pos.x + fx / fn * 3.5, hq.pos.z + fz / fn * 3.5, type, 10, false); if (!q) return null; // vorgeschobener Stützpunkt, sonst auf der Feindseite des HQ
    const u = api.spawn(type, team, q[0], q[1]); u.wave = true; return u;
  }
  // KI wählt den besten Konter gegen das, was sie vom Gegner gesehen hat
  function aiChoose(team) {
    const seen = api.seenTypes(team), tot = Object.values(seen).reduce((a, b) => a + b, 0), hand = T(team).hand;
    let best = 0, bs = -1e9; const scores = [];
    hand.forEach((id, i) => {
      let sc = 0; const card = CARDS[id];
      if (card.heal) sc = army(team).reduce((a, u) => a + (u.def.hp - u.hp) * 1.2, 0);
      if (isOrder(id)) sc = orderScore(team, card, seen);
      { const k = (T(team).stash || []).length; if (aiStashable(id) && k < 3) sc = Math.max(sc, (120 + 60 * T(team).skill) * (1 - k / 3)); } // Vorrat für später – aber nicht auf Kosten der Truppen
      if (card.build === 'supplypost') {
        const hq = hqOf(team), obj = objective(team), post = api.units().find(u => u.alive && u.team === team && u.type === 'supplypost' && u.built >= 1 && u.supplyDerrick?.owner === team);
        const safe = api.derricks().filter(d => !d.water && d.owner === team && !api.seenFoes(team).some(f => Math.hypot(f.x - d.pos.x, f.z - d.pos.z) < 8));
        const before = hq && obj ? api.dist(hq.pos, obj) : 0, current = post && obj ? Math.max(0, before - api.dist(post.pos, obj)) : 0;
        const best = hq && obj ? Math.max(0, ...safe.map(d => before - api.dist(d.pos, obj))) : 0, gain = best - current;
        sc = safe.length && gain > 8 ? 110 + Math.min(240, gain * 5) : 0;
      } else if (card.build) sc = TYPES[card.build].cost * (0.7 + (seen.plane || 0) * (card.build === 'flak' ? 0.15 : 0) + (seen.tank || 0) * (card.build === 'cannon' ? 0.1 : 0));
      if (card.units) for (const [type, cnt] of card.units) {
        const d = TYPES[type]; let adv = 0;
        for (const [e, c] of Object.entries(seen)) { const de = TYPES[e]; const atk = d.hits.includes(de.dom) && (!d.targetTypes||d.targetTypes.includes(e)) ? (MULT[type]?.[e] ?? 1) : 0, def = de.hits.includes(d.dom) && (!de.targetTypes||de.targetTypes.includes(type)) ? (MULT[e]?.[type] ?? 1) : 0; adv += c * (atk - 0.6 * def); }
        sc += d.cost * cnt * (1 + 0.5 * (tot ? adv / tot : 0));
        if (d.dom === 'sea') { // Bonus nur für Wasser-Inseln, die noch kein eigenes Schiff übernehmen kann (Schiffe unterwegs zählen mit)
          const rigs = api.derricks().filter(r => r.water), free = rigs.filter(r => r.owner !== team).length, mine = army(team).filter(u => u.def.dom === 'sea' && (type === 'speedboat' ? u.type === 'speedboat' : u.def.hits.includes('ground') || u.def.hits.includes('sea'))).length;
          sc += 90 * Math.max(0, free - mine) * (type === 'speedboat' ? 1.5 : 1) - (rigs.length ? 0 : 400);
        }
      }
      if (id === 'carrier') { const air = army(team).filter(u => u.def.dom === 'air' && !u.def.bombs).length; sc = air >= 2 ? 60 + 70 * air : -200; } // Träger lohnt erst mit Fliegern
      const noise = 0.4 - 0.3 * T(team).skill; sc *= 1 - noise / 2 + api.rnd() * noise; scores[i] = sc; if (sc > bs) { bs = sc; best = i; }
    });
    // Einsteiger-KI nimmt gelegentlich einen brauchbaren, aber nicht optimalen Konter.
    if (T(team).skill < .4 && api.rnd() < .45 * (1 - T(team).skill / .4)) {
      const candidates = scores.map((score, i) => i).filter(i => i !== best && CARDS[hand[i]].units && scores[i] >= Math.max(0, bs * .45));
      if (candidates.length) return candidates[Math.floor(api.rnd() * candidates.length)];
    }
    return best;
  }
  // KI: wann lohnt welche Befehlskarte? Kräfteverhältnis aus Kosten der eigenen Armee gegen die gesehene gegnerische
  function orderScore(team, card, seen) {
    const t = T(team), own = army(team).reduce((a, u) => a + u.def.cost * u.hp / u.def.hp, 0), foe = Object.entries(seen).reduce((a, [k, n]) => a + TYPES[k].cost * n, 0) || 1, r = own / foe;
    const hp = army(team).reduce((a, u) => a + u.hp / u.def.hp, 0) / Math.max(1, army(team).length), lead = towerLead(team);
    if (card.drop) {
      if (slotsFree(team) < card.drop.length) return 0;
      const air = Object.entries(seen).reduce((sum, [k, n]) => sum + (TYPES[k].dom === 'air' && TYPES[k].hits.includes('ground') ? n : 0), 0);
      const inf = (seen.soldier || 0) + (seen.atinf || 0) + (seen.sniper || 0);
      const armor = Object.entries(seen).reduce((sum, [k, n]) => sum + (TYPES[k].veh ? n : 0), 0);
      const hq = hqOf(team), obj = objective(team), distance = hq && obj ? api.dist(hq.pos, obj) : 0;
      const logistics = Math.min(100, distance) + (S.islands ? 100 : 0) + Math.max(0, -lead) * 20;
      const counter = card.op === 'aadrop' ? 100 * air - (air ? 0 : 100) : card.op === 'tankdrop' ? 45 * inf : card.op === 'airdrop' ? 40 * armor : card.op === 'airbridge' ? 35 * air + 20 * inf : 0;
      return Math.max(0, 100 + logistics + counter + (card.drop.length - 1) * 35);
    }
    switch (card.stance || card.op || card.buff) {
      case 'gather': return t.stance !== 'gather' && r < 0.9 ? 320 : 0;
      case 'assault': return t.stance !== 'assault' && r > 1.3 && own > 600 ? 380 + 40 * r : 0;
      case 'hold': return t.stance !== 'hold' && lead > 0 && r < 1.3 && r > 0.6 ? 300 : 0;
      case 'retreat': return t.stance !== 'retreat' && r < 0.5 && hp < 0.5 && own > 300 ? 300 : 0;
      case 'scout': return Object.keys(seen).length === 0 || foe < 200 ? 260 : 60;
      case 'acc': case 'rapid': case 'armor': case 'range': return t.buffs[card.buff] > api.now() ? 0 : fighting(team) * 0.45;
      case 'speed': return t.stance === 'assault' || t.stance === 'retreat' ? 200 : 60;
      case 'regen': return army(team).reduce((a, u) => a + (u.def.hp - u.hp), 0) * 0.8;
      case 'barrage': { const c = cluster(team); return c ? c.v * 0.6 : 0; }
      case 'napalm': { const c = cluster(team, { soldier: 1.6, atinf: 1.6, sniper: 1.6 }); return c ? c.v * 0.6 : 0; }
      case 'bombrun': { const c = cluster(team, { tank: 1.5, ifv: 1.3, aa: 1.3, sam: 1.3, mrls: 1.3, arty: 1.3, bunker: 1.3, cannon: 1.3, flak: 1.3 }); return c ? c.v * 0.7 : 0; }
      case 'trapline': case 'minefield': case 'seamines': return api.autoFieldLine?.(team,card.op)?160:0;
      case 'smoke': return fighting(team) * 0.4;
      case 'jam': return 180;
      case 'spirit': return t.buffs.spirit > api.now() ? 0 : fighting(team) * 0.5 + (contested(team) ? 220 : 0); // nur im Gefecht oder beim Einnehmen
    }
    return 0;
  }
  // Kampfgeist: Abschuss einer Einheit von `team` bringt jedem Gegner mit aktivem Kampfgeist Siegpunkte
  function noteKill(team) { if (!S) return; for (const [o, ot] of Object.entries(S.teams)) if (o !== team && !api.allied(o, team) && ot.buffs.spirit > api.now()) ot.pts += SPIRIT_KILL; }
  // Nimmt das Team gerade einen Turm ein (eigener Fortschritt läuft, noch nicht seiner)?
  const contested = team => api.derricks().some(d => d.claim && api.allied(d.claim, team) && !(d.owner && api.allied(d.owner, team)) && d.prog > 0);
  function fighting(team) { return army(team).filter(u => api.now() - (u.shotT ?? -99) < 3 || api.now() - (u.hitAt ?? -99) < 3).reduce((a, u) => a + u.def.cost, 0); }
  function towerLead(team) { let m = 0, o = 0; for (const d of api.derricks()) if (d.owner === team) m++; else if (d.owner && !api.allied(d.owner, team)) o++; return m - o; }
  // Frontlogik: jede Seite zieht zum nächsten Bohrturm, der ihr nicht gehört (vom eigenen HQ aus), danach zum gegnerischen HQ
  // Turm wird schon unbedroht von eigenen Truppen eingenommen: die übrigen dürfen weiterziehen
  const ZONE_IN = RUSH_ZONE.land - 0.2;
  const MARCH_RADIUS = RUSH_ZONE.land - 0.4;
  function secured(team, d) {
    if (d.claim && !api.allied(d.claim, team)) return false; const own = army(team).filter(u => u.def.dom === 'ground' && u.def.speed && !api.stowed(u) && api.dist(u.pos, d.pos) < ZONE_IN);
    if (!own.length || own.some(u => api.now() - (u.hitAt ?? -99) < 3)) return false;
    return !api.seenFoes(team).some(m => (!m.building || TYPES[m.type].range) && Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 9);
  }
  function objective(team){return rules().objective(team,{...missionWorld(),hq:hqOf(team),secured});}
  // Für Landungsboote einen nahen Küstenabschnitt mit weniger sichtbarem Beschuss bevorzugen.
  function safeCoast(team, goal, comp, ship, radius = 60) {
    const base = api.coastSpot(goal.x, goal.z, comp, ship, radius);
    if (!base) return null;
    const visible = api.visibleFoes?.(team) || [], threats = visible.filter(f => f.alive && !api.stowed(f) &&
      (f.def.hits?.includes('sea') || f.def.aux?.hits?.includes('sea')));
    if (!threats.length) return base;
    const candidates = [base];
    for (const r of [5, 9, 13]) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, p = api.coastSpot(goal.x + Math.cos(a) * r, goal.z + Math.sin(a) * r, comp, ship, radius);
      if (p && !candidates.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 2)) candidates.push(p);
    }
    const dangerRange = f => Math.max(f.def.range || 0, f.def.shell?.range || 0, f.def.aux?.range || 0) + 4;
    const danger = p => threats.reduce((sum, f) => {
      const gap = dangerRange(f) - Math.hypot(f.pos.x - p[0], f.pos.z - p[1]);
      return sum + (gap > 0 ? gap * 5 : 0);
    }, 0);
    const safe = candidates.filter(p => danger(p) === 0).sort((a, b) => Math.hypot(a[0] - goal.x, a[1] - goal.z) - Math.hypot(b[0] - goal.x, b[1] - goal.z));
    return safe[0] || base; // falls jede Küste bedroht ist, bleibt der direkte Anlandepunkt erhalten
  }
  // Schnellboote erobern erreichbare Inseln und Küstenbohrtürme.
  // Ein Eroberungsauftrag bleibt bestehen, bis der Turm gehört oder ein anderes Ziel angeordnet wird.
  function boatCapture(team, u, mark) {
    const R = RUSH_ZONE.water, dist = api.dist;
    const eligible = d => (d.owner !== team || underAttack(team, d)) && (!mark || dist(d.pos,mark)<6) &&
      (api.rigReachable?.(d,u) ?? d.water);
    const assigned = army(team).filter(v => v!==u && v.type==='speedboat');
    const score = d => dist(u.pos,d.pos) + 9*assigned.filter(v=>v.captureRig===d).length - (underAttack(team,d) ? 40 : 0); // bedrohte eigene Türme zuerst
    const candidates = api.derricks().filter(eligible).sort((a,b)=>score(a)-score(b));
    if (u.captureRig && !eligible(u.captureRig)) { u.captureRig=null; u.path=null; }
    if (u.captureRig) candidates.unshift(u.captureRig);
    for (const d of [...new Set(candidates)].slice(0,4)) {
      const end=u.path?.at(-1);
      const enemies=(api.visibleFoes?.(team)||[]).filter(f=>f.alive&&!api.stowed(f)&&f.def.dom!=='air'&&!f.def.building&&api.canHit(u,f)&&dist(f.pos,d.pos)<R+1).sort((a,b)=>dist(u.pos,a.pos)-dist(u.pos,b.pos));
      for(const foe of enemies){
        const range=api.attackRange(u,foe);
        if(dist(u.pos,foe.pos)<range&&(!api.shotClear||api.shotClear(u,foe))){u.attack=null;u.path=null;u.captureRig=d;return true;}
        const approach=api.findPathInRange(u,foe.pos.x,foe.pos.z,range*.78,null,foe);
        if(approach?.length){u.attack=null;u.path=approach;u.captureRig=d;return true;}
      }
      if (dist(u.pos,d.pos)<R-.4) { u.attack=null; u.path=null; u.captureRig=d; return true; }
      if (u.captureRig===d && end && Math.hypot(end.x-d.pos.x,end.y-d.pos.z)<R-.4) { u.attack=null; return true; }
      const path=api.findPathInRange(u,d.pos.x,d.pos.z,R-.6), last=path?.at(-1);
      if (last && Math.hypot(last.x-d.pos.x,last.y-d.pos.z)<R-.4) {
        u.attack=null; u.path=path; u.captureRig=d; return true;
      }
    }
    if (u.captureRig) u.path=null;
    u.captureRig=null; return false;
  }
  // Eigener Turm wird gerade eingenommen (Fortschritt sinkt) oder ist umkämpft (Gleichstand im Kreis): verteidigen hat Vorrang
  const underAttack = (team, d) => d.owner === team && (d.prog < 1 || d.fight);
  // Kreuzer sind schwimmende Artillerie: erreichbare Feuerposition statt Bohrinsel-Eroberung.
  function cruiserMove(team,u,st,obj) {
    u.attack=null;
    const mark=T(team).marks?.[st+'Sea'];
    const dist=api.dist, shell=u.def.shell;
    const visible=(api.visibleFoes?.(team)||[]).filter(f=>f.alive&&api.canHit(u,f));
    const safe=f=>api.artilleryTargetSafe?.(u,f.pos.x,f.pos.z) ?? true;
    const firing=visible.some(f=>{
      const d=dist(u.pos,f.pos);
      return d<=api.attackRange(u,f) || (d>=shell.minRange && d<=shell.range && safe(f));
    });
    if(!mark&&firing){u.path=null;return true;}
    const targets=visible.filter(safe).sort((a,b)=>dist(a.pos,obj)-dist(b.pos,obj)+.4*(dist(u.pos,a.pos)-dist(u.pos,b.pos)));
    const target=mark || targets[0]?.pos || obj;
    if(!target)return false;
    const radius=mark?2:targets.length?shell.range-3:Math.min(u.def.range-2,14);
    const end=u.path?.at(-1);
    if(end&&u.cruiserGoal&&dist(u.cruiserGoal,target)<3&&Math.hypot(end.x-u.pos.x,end.y-u.pos.z)>1)return true;
    // Erst eine erreichbare Position nahe der Front finden, ggf. auch für reine Fernunterstützung.
    for(const r of mark?[radius]:[radius,shell.range-2]){
      if(dist(u.pos,target)<r) {
        if(mark||targets.length){u.path=null;return true;}
        break; // Ohne Feind näher an die Küste heranfahren, um aufzuklären.
      }
      const path=api.findPathInRange(u,target.x,target.z,r);
      if(path?.length){u.path=path;u.cruiserGoal={x:target.x,z:target.z};return true;}
    }
    // Landziel tief im Inland: auch jenseits der üblichen 18 Felder nach Fahrwasser suchen.
    const p=api.seaSpot(target.x,target.z,u,60);
    if(p&&Math.hypot(u.pos.x-p[0],u.pos.z-p[1])>2){
      const path=api.findPath(u,p[0],p[1]),last=path?.at(-1);
      if(last&&Math.hypot(last.x-p[0],last.y-p[1])<2){u.path=path;u.cruiserGoal={x:target.x,z:target.z};return true;}
    }
    u.path=null;return true;
  }
  // Schiffe: Rückzug zur Werft; sonst nächste nicht eigene Bohrinsel (von der Werft aus), sonst Wasser vor dem Landziel
  function seaMove(team, u, st, obj) {
    if (u.def.carry && api.cargoUse(u) && st !== 'retreat') { // Landungsboot mit Trupp: an die Küste beim Landziel, dort absetzen (unterwegs nicht kämpfen)
      u.wave = false; u.attack = null; if (u.autoUnload && u.path && u.path.length) return; const oc = api.compAt(obj.x, obj.z); if (oc < 0) return;
      const p = safeCoast(team, obj, oc, u, 60); if (p) { u.path = api.findPath(u, p[0], p[1]); u.autoUnload = true; u.dropComp = oc; } return;
    }
    if (u.def.carry || u.type==='cruiser') u.wave = st !== 'retreat';
    if(u.type==='cruiser') { if(st==='advance'||st==='assault'){cruiserMove(team,u,st,obj);return;} u.attack=null;u.cruiserGoal=null; }
    if (u.type === 'speedboat') {
      if (st === 'advance' || st === 'assault') {
        const mark=T(team).marks?.[st+'Sea'];
        if (boatCapture(team,u,mark)) return;
      } else u.captureRig=null;
    }
    if (st === 'hold') {
      if (u.holdGoal) { if (u.path?.length) return; u.holdGoal = null; u.holdSet = true; }
      if (u.holdSet) return;
      const yd = api.units().find(b => b.alive && b.team === team && b.type === 'yard');
      const foe = api.units().find(b => b.alive && b.type === 'hq' && !api.allied(b.team, team));
      const rig = foe && api.derricks().filter(d => d.water && d.owner === team).sort((a,b) => api.dist(a.pos, foe.pos) - api.dist(b.pos, foe.pos))[0];
      if (yd && rig && api.dist(u.pos, yd.pos) < 10) {
        const p = api.seaSpot(rig.pos.x, rig.pos.z, u), path = p && api.findPath(u, p[0], p[1]);
        if (path?.length) { u.path = path; u.holdGoal = { x: p[0], z: p[1] }; return; }
      }
      u.path = null; u.holdSet = true; return;
    }
    if (u.attack && u.attack.alive && st !== 'retreat') return;
    const yd = api.units().find(b => b.alive && b.team === team && b.type === 'yard'), from = yd ? yd.pos : u.pos;
    let goal = null;
    const smk = T(team).marks && T(team).marks[st + 'Sea']; // vom Spieler gesetzter Punkt für die Schiffe (Bohrinsel in der Nähe wird zum Ziel)
    if (smk) { const rig = api.derricks().filter(d => d.water && api.dist(d.pos, smk) < 6).sort((a, b) => api.dist(a.pos, smk) - api.dist(b.pos, smk))[0]; goal = rig ? { x: rig.pos.x, z: rig.pos.z } : { x: smk.x, z: smk.z }; }
    else if (st === 'retreat' || st === 'gather' || st === 'hold') goal = yd ? { x: yd.pos.x, z: yd.pos.z } : null;
    else { const rigs = api.derricks().filter(d => d.water && d.owner !== team).sort((a, b) => api.dist(a.pos, from) - api.dist(b.pos, from)); goal = rigs[0] ? { x: rigs[0].pos.x, z: rigs[0].pos.z } : obj; }
    if (!goal) return; if (Math.hypot(u.pos.x - goal.x, u.pos.z - goal.z) < 4) return;
    if (u.path && u.path.length) { const e = u.path[u.path.length - 1]; if (Math.hypot(e.x - goal.x, e.y - goal.z) < 10) return; } // Weg führt noch zum aktuellen Ziel
    const p = api.seaSpot(goal.x, goal.z, u); if (p && Math.hypot(u.pos.x - p[0], u.pos.z - p[1]) > 3) u.path = api.findPath(u, p[0], p[1]);
  }
  // Flugzeugträger: so weit vorn wie möglich, aber außer Reichweite gesehener Gegner, die Schiffe treffen (Reichweite + 5 Felder),
  // und hinter der vordersten eigenen Bodeneinheit; Rückzug = zur Werft
  function carrierMove(team, u, st) {
    const hq = hqOf(team), foe = api.units().find(b => b.alive && b.type === 'hq' && !api.allied(b.team, team)), yd = api.units().find(b => b.alive && b.team === team && b.type === 'yard');
    let goal = yd ? { x: yd.pos.x, z: yd.pos.z } : null;
    if (st !== 'retreat' && hq && foe) {
      const L = api.dist(hq.pos, foe.pos) || 1, ax = (foe.pos.x - hq.pos.x) / L, az = (foe.pos.z - hq.pos.z) / L;
      let lead = 0; for (const g of army(team)) if (g.def.dom === 'ground' && g.def.speed && !api.stowed(g)) lead = Math.max(lead, (g.pos.x - hq.pos.x) * ax + (g.pos.z - hq.pos.z) * az);
      const danger = api.seenFoes(team).filter(m => TYPES[m.type].hits?.includes('sea')).map(m => { const d = TYPES[m.type]; return { x: m.x, z: m.z, r: Math.max(d.range || 0, d.shell?.range || 0) + 5 }; });
      danger.push({ x: foe.pos.x, z: foe.pos.z, r: (TYPES.hq.range || 9) + 6 });
      let bs = -1e9;
      for (let along = Math.max(0, lead - 8); along >= 0; along -= 3) for (let lat = -36; lat <= 36; lat += 4) {
        const x = hq.pos.x + ax * along - az * lat, z = hq.pos.z + az * along + ax * lat;
        if (!api.deepWater(x, z, u)) continue;
        let slack = 1e9; for (const g of danger) slack = Math.min(slack, Math.hypot(g.x - x, g.z - z) - g.r);
        if (slack < 0) continue;
        const sc = along - 0.08 * Math.abs(lat) + Math.min(10, slack) * 0.4; if (sc > bs) { bs = sc; goal = { x, z }; }
      }
    }
    if (!goal || Math.hypot(u.pos.x - goal.x, u.pos.z - goal.z) < 5) return;
    if (u.path && u.path.length) { const e = u.path[u.path.length - 1]; if (Math.hypot(e.x - goal.x, e.y - goal.z) < 6) return; }
    const p = api.seaSpot(goal.x, goal.z, u); if (p && Math.hypot(u.pos.x - p[0], u.pos.z - p[1]) > 3) u.path = api.findPath(u, p[0], p[1]);
  }
  // vorderster eigener Land-Bohrturm (Richtung Gegner), sonst das HQ: Sammelpunkt für Sammeln/Halten
  function rally(team) {
    const hq = hqOf(team), foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); if (!hq) return null;
    const mine = api.derricks().filter(d => !d.water && d.owner === team && foe).sort((a, b) => api.dist(a.pos, foe.pos) - api.dist(b.pos, foe.pos));
    return mine[0] ? { x: mine[0].pos.x, z: mine[0].pos.z, rig: mine[0] } : { x: hq.pos.x, z: hq.pos.z };
  }
  // Drohne (Rush): nächster gesehener Gegner (keine Gebäude außer Flak), Kreispunkt aus dem Bereich gesehener Flugabwehr herausgeschoben (deren Reichweite gegen hohe Ziele × 0,7 + 3 Felder Abstand)
  function droneSpot(u, foes, obj) {
    // feindlicher Jet in Sichtweite: abdrehen, weg vom Jet und Richtung eigenes HQ
    const jet = api.units().filter(e => e.alive && e.type === 'fighter' && e.state === 'fly' && !api.allied(e.team, u.team) && api.dist(e.pos, u.pos) < 16).sort((a, b) => api.dist(a.pos, u.pos) - api.dist(b.pos, u.pos))[0];
    if (jet) { const hq = hqOf(u.team), ax = u.pos.x - jet.pos.x, az = u.pos.z - jet.pos.z, an = Math.hypot(ax, az) || 1, hx = hq ? hq.pos.x - u.pos.x : 0, hz = hq ? hq.pos.z - u.pos.z : 0, hn = Math.hypot(hx, hz) || 1;
      const dx = ax / an + hx / hn, dz = az / an + hz / hn, n = Math.hypot(dx, dz) || 1; u.fleeT = api.now(); return { x: u.pos.x + dx / n * 14, z: u.pos.z + dz / n * 14 }; }
    let tgt = null, td = 1e9; for (const m of foes) { if (m.building && m.type !== 'flak') continue; const d = Math.hypot(m.x - u.pos.x, m.z - u.pos.z); if (d < td) { td = d; tgt = m; } }
    const p = tgt ? { x: tgt.x, z: tgt.z } : { x: obj.x, z: obj.z };
    const threats = foes.filter(m => m.type !== 'speedboat' && TYPES[m.type] && TYPES[m.type].hits && TYPES[m.type].hits.includes('air') && TYPES[m.type].range);
    for (let it = 0; it < 4; it++) for (const m of threats) { const safe = (TYPES[m.type].rangeAir ?? TYPES[m.type].range) * 0.7 + 3, dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz);
      if (d < safe) { const ax = d > 0.1 ? dx / d : u.pos.x - m.x, az = d > 0.1 ? dz / d : u.pos.z - m.z, n = Math.hypot(ax, az) || 1; p.x = m.x + ax / n * safe; p.z = m.z + az / n * safe; } }
    return p;
  }
  // Markierter Punkt: liegt ein Bohrturm oder das gegnerische HQ in der Nähe, wird er zum Ziel (Eroberung bzw. Angriff), sonst genau der Punkt
  function markObj(team, mk) {
    const d = api.derricks().filter(d => !d.water && api.dist(d.pos, mk) < 6).sort((a, b) => api.dist(a.pos, mk) - api.dist(b.pos, mk))[0];
    const foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team) && api.dist(u.pos, mk) < 6);
    if (foe && (!d || api.dist(foe.pos, mk) < api.dist(d.pos, mk))) return { x: foe.pos.x, z: foe.pos.z, hq: foe }; // das Nähere von beiden
    return d ? { x: d.pos.x, z: d.pos.z, rig: d } : { x: mk.x, z: mk.z };
  }
  // Spieler tippt bei Sammeln/Angriff auf die Karte: Punkt bleibt, bis neu gesetzt oder gelöscht (null)
  function setMark(team, st, p) { const t = T(team); if (!t || !['gather', 'assault', 'gatherSea', 'assaultSea'].includes(st)) return false; t.marks ||= {}; t.marks[st] = p ? { x: p.x, z: p.z } : null; S.frontT = 0; redirect(team); return true; }
  // Großangriff: nächster gegnerischer Bohrturm (freie werden übersprungen), sonst das HQ
  function assaultObj(team) {
    const hq = hqOf(team); if (!hq) return null;
    const ds = api.derricks().filter(d => !d.water && d.owner && !api.allied(d.owner, team)).sort((a, b) => api.dist(a.pos, hq.pos) - api.dist(b.pos, hq.pos));
    if (ds.length) return { x: ds[0].pos.x, z: ds[0].pos.z, rig: ds[0] };
    const foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); return foe ? { x: foe.pos.x, z: foe.pos.z, hq: foe } : null;
  }
  // Inselkarte: Transportschiffe pendeln Bodentruppen automatisch zur Insel des Ziels (beide Seiten gleich)
  const SHIPS = 2, FULL = 4, WAIT = 20;
  function sniperMove(u,ground,visible,obj,stance,hq) {
    if(u.board)return;
    u.attack=null;u.repath=0;
    const candidates=sniperPositions(u,ground,visible,obj,stance,api,hq);
    const end=u.path?.at(-1);
    for(const p of candidates.slice(0,6)){
      if(api.dist(u.pos,p)<.8){u.path=null;return;}
      if(end&&Math.hypot(end.x-p.x,end.y-p.z)<.8)return;
      const path=api.findPathInRange(u,p.x,p.z,.8);
      const last=path?.at(-1);
      if(last&&Math.hypot(last.x-p.x,last.y-p.z)<.9){u.path=path;return;}
    }
    u.path=null;
  }
  function supportMove(u, ground, visible, obj, stance) {
    const plan = flakPosition(u, ground, visible, obj, stance, api.compAt);
    if (!plan) {
      if (u.supporting) { u.path = null; u.supporting = false; }
      return false;
    }
    const goal = plan.goal, near = p => api.dist(u.pos, p) < 1.8;
    const end = u.path?.at(-1);
    if (near(goal)) { u.path = null; u.supporting = true; return true; }
    if (u.supporting && end && Math.hypot(end.x - goal.x, end.y - goal.z) < 2) return true;
    u.supporting = true;
    // Erst hinter den eigenen Panzer / gerade weg, dann seitlich ausweichen, falls der Weg versperrt ist.
    const candidates = [goal];
    if (plan.threat) {
      const dx = u.pos.x - plan.threat.pos.x, dz = u.pos.z - plan.threat.pos.z, n = Math.hypot(dx, dz) || 1;
      for (const a of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) candidates.push({
        x: u.pos.x + (dx * Math.cos(a) - dz * Math.sin(a)) / n * 6,
        z: u.pos.z + (dx * Math.sin(a) + dz * Math.cos(a)) / n * 6
      });
    }
    for (const c of candidates) {
      if (api.compAt(c.x, c.z) !== api.compAt(u.pos.x, u.pos.z)) continue;
      const path = api.findPathInRange(u, c.x, c.z, 1.3);
      if (!path?.length || path.length > 24) continue;
      if (plan.threat) {
        const old = api.dist(u.pos, plan.threat.pos), last = path.at(-1);
        if (Math.hypot(last.x - plan.threat.pos.x, last.y - plan.threat.pos.z) < old - 0.5) continue;
      }
      u.path = path; return true;
    }
    // Kein sicherer Weg: lieber auf der Stelle feuern als ins Wasser/auf den Feind fahren.
    u.path = null; if (!plan.threat) { u.supporting = false; return false; } return true;
  }

  // Sanitätswagen folgt allen eigenen Bodentruppen, auch über große Karten.
  function medicMove(u, ground, visible, obj, hq) {
    if (u.board) return;
    const comp = api.compAt(u.pos.x, u.pos.z), dist = api.dist, R = u.def.heals;
    if (comp < 0) return;
    const friends = ground.filter(g => g !== u && !g.board && !g.retreat && api.compAt(g.pos.x, g.pos.z) === comp);
    const threats = visible.filter(f => f.alive && f.def.hits.includes('ground') && f.def.range > 0 && f.built >= 1 && !f.off &&
      (f.def.dom !== 'air' || f.state === 'fly')).map(f => ({ pos: f.pos, range: Math.max(api.attackRange(f, u), f.def.shell?.range || 0) + 1.8 }));
    const slack = (x, z) => threats.reduce((n, f) => Math.min(n, Math.hypot(x - f.pos.x, z - f.pos.z) - f.range), Infinity);
    const here = slack(u.pos.x, u.pos.z), wounded = friends.filter(g => g.hp < g.def.hp - 1);
    if (here >= 0 && wounded.some(g => dist(g.pos, u.pos) < R - 0.4)) { u.path = null; return; }
    const combat = friends.filter(g => g.def.dmg > 0 && !g.def.repairs);
    const lead = combat.sort((a,b) => dist(a.pos,obj) - dist(b.pos,obj))[0];
    const goals = [];
    const add = (x,z,score) => {
      if (api.compAt(x,z) !== comp || slack(x,z) < 0.6) return;
      goals.push({x,z,score});
    };
    const rear = (g, ranges, score) => {
      let dx = (hq?.pos.x ?? u.pos.x) - g.pos.x, dz = (hq?.pos.z ?? u.pos.z) - g.pos.z;
      if (Math.hypot(dx,dz) < 0.1) { dx = g.pos.x - obj.x; dz = g.pos.z - obj.z; }
      const n = Math.hypot(dx,dz) || 1;
      for (const r of ranges) for (const a of [0, .65, -.65, 1.3, -1.3]) {
        const x = g.pos.x + r*(dx*Math.cos(a)-dz*Math.sin(a))/n, z = g.pos.z + r*(dx*Math.sin(a)+dz*Math.cos(a))/n;
        add(x,z,score + r + Math.abs(a) + dist(u.pos,{x,z})*.12);
      }
    };
    for (const g of wounded.sort((a,b) => (a.hp/a.def.hp + dist(u.pos,a.pos)*.015) - (b.hp/b.def.hp + dist(u.pos,b.pos)*.015)).slice(0,5))
      rear(g,[2.3,3,R-1.4],-20 + g.hp/g.def.hp*8 + dist(u.pos,g.pos)*.2);
    if (lead) rear(lead,[3.5,6,9,13,18],0);
    if (here < 0) {
      // Bei Gefahr zuerst aus der Feuerzone, auch wenn die Front verloren geht.
      for (let r of [4,8,14,22]) for (let i=0;i<12;i++) add(u.pos.x+Math.cos(i*Math.PI/6)*r,u.pos.z+Math.sin(i*Math.PI/6)*r,-100+r);
    }
    goals.sort((a,b)=>a.score-b.score);
    const cost = (x,z) => { const s = slack(x,z); return s < Math.min(0,here)-.35 ? Infinity : s < 0 ? 10-s : 0; };
    const safePath = path => path?.every(p => Number.isFinite(cost(p.x,p.y)));
    const end = u.path?.at(-1);
    if (here >= 0 && end && goals[0] && Math.hypot(end.x-goals[0].x,end.y-goals[0].z)<3 && safePath(u.path)) return;
    for (const g of goals.slice(0,4)) {
      if (here >= 0 && dist(u.pos,g)<1.4) { u.path=null; return; }
      const path = api.findPathInRange(u,g.x,g.z,1.1,cost);
      const last = path?.at(-1);
      if (last && slack(last.x,last.y)>=0 && safePath(path)) { u.path=path; return; }
    }
    if (here < 0) {
      const escape = [];
      for (const r of [4,8]) for (let i=0;i<12;i++) {
        const x=u.pos.x+Math.cos(i*Math.PI/6)*r,z=u.pos.z+Math.sin(i*Math.PI/6)*r;
        const safety=slack(x,z);
        if (safety>here+1 && api.compAt(x,z)===comp) escape.push({x,z,safety});
      }
      for (const g of escape.sort((a,b)=>b.safety-a.safety).slice(0,3)) {
        const path=api.findPathInRange(u,g.x,g.z,1.1,cost), last=path?.at(-1);
        if (last && slack(last.x,last.y)>here+.5 && safePath(path)) { u.path=path; return; }
      }
    }
    u.path=null;
  }

  // Sanitäts- und Pionierfahrzeuge bleiben dicht hinter einem gesunden Frontpanzer.
  // Bei sichtbarer unmittelbarer Gefahr weichen sie erst kurz zurück.
  function supportVehicleMove(u, ground, visible, obj) {
    const comp = api.compAt(u.pos.x, u.pos.z), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    if (comp < 0) return false;
    const danger = visible.filter(f => f.alive && !f.def.building && f.def.hits.includes('ground') &&
      api.compAt(f.pos.x, f.pos.z) === comp && dist(f.pos, u.pos) < Math.max(5, f.def.range + 1))
      .sort((a, b) => dist(a.pos, u.pos) - dist(b.pos, u.pos))[0];
    let goal;
    if (danger) {
      const dx = u.pos.x - danger.pos.x, dz = u.pos.z - danger.pos.z, n = Math.hypot(dx, dz) || 1;
      goal = { x: u.pos.x + dx / n * 5, z: u.pos.z + dz / n * 5 };
    } else {
      const tanks = ground.filter(g => g.type === 'tank' && g.alive && !g.board && !g.retreat &&
        api.compAt(g.pos.x, g.pos.z) === comp && dist(g.pos, u.pos) < 18);
      const lead = tanks.sort((a, b) => dist(a.pos, obj) - dist(b.pos, obj))[0];
      if (!lead) return true; // noch keine Panzer in Reichweite: Unterstützung wartet, statt vorzupreschen
      const back = { x: lead.pos.x - obj.x, z: lead.pos.z - obj.z }, n = Math.hypot(back.x, back.z) || 1;
      goal = { x: lead.pos.x + back.x / n * (u.type === 'medtruck' ? 3.4 : 2.8), z: lead.pos.z + back.z / n * (u.type === 'medtruck' ? 3.4 : 2.8) };
      if (api.compAt(goal.x, goal.z) !== comp) return false;
    }
    if (api.dist(u.pos, goal) < 1.8) { u.path = null; u.roleSupport = true; return true; }
    const end = u.path?.at(-1);
    if (u.roleSupport && end && Math.hypot(end.x - goal.x, end.y - goal.z) < 2) return true;
    const path = api.findPathInRange(u, goal.x, goal.z, 1.2);
    if (!path?.length || path.length > 24) { u.roleSupport = false; return !!danger; }
    if (danger) {
      const last = path.at(-1);
      if (Math.hypot(last.x - danger.pos.x, last.y - danger.pos.z) < api.dist(u.pos, danger.pos)) { u.path = null; return true; }
    }
    u.path = path; u.roleSupport = true; return true;
  }

  // Artillerie marschiert nur bis in eine sichere Feuerzone und hält Abstand zum Einsatzziel.
  function artilleryMove(u, obj, hq) {
    if (u.bomb || u.attack?.alive || !obj) return false;
    const d = u.def, dist = api.dist(u.pos, obj), low = (d.minRange || 0) + 2, high = d.range - 2;
    if (dist >= low && dist <= high) { if (u.path?.length) u.path = null; u.artyPosition = true; return true; }
    let dx = u.pos.x - obj.x, dz = u.pos.z - obj.z, n = Math.hypot(dx, dz);
    if (n < 0.1 && hq) { dx = hq.pos.x - obj.x; dz = hq.pos.z - obj.z; n = Math.hypot(dx, dz); }
    if (n < 0.1) return false;
    const preferred = Math.max(low + 1, Math.min(high - 1, d.range * 0.72));
    const gx = obj.x + dx / n * preferred, gz = obj.z + dz / n * preferred;
    const end = u.path?.at(-1);
    if (u.artyPosition && end && Math.hypot(end.x - gx, end.y - gz) < 3) return true;
    const path = api.findPathInRange(u, gx, gz, 1.4);
    if (!path?.length || path.length > 60) { u.artyPosition = false; return false; }
    u.path = path; u.artyPosition = true; return true;
  }

  // Halten: bestehende vordere Positionen sichern, Nachzügler auf freie Plätze
  // quer zur Front verteilen. Artillerie und Unterstützung stehen in hinteren Reihen.
  function holdFormation(u, obj, hq, ground, foe) {
    if (u.holdGoal) {
      if (u.path?.length) return;
      u.holdGoal = null; u.holdSet = true;
    }
    if (u.holdSet) { u.path = null; return; }
    const dx = (foe?.pos.x ?? obj.x) - hq.pos.x, dz = (foe?.pos.z ?? obj.z) - hq.pos.z, len = Math.hypot(dx, dz);
    const ax = len ? dx / len : 1, az = len ? dz / len : 0;
    const along = (u.pos.x - obj.x) * ax + (u.pos.z - obj.z) * az;
    const comp = api.compAt(obj.x, obj.z);
    // Bereits weit vorne oder auf einer anderen gesicherten Insel: nicht zurückziehen.
    if (along > 4 || (along >= -4 && api.dist(u.pos, obj) > 12) || api.compAt(u.pos.x, u.pos.z) !== comp) {
      u.path = null; u.holdSet = true; return;
    }
    const rear = u.def.arty || u.def.shell ? 3 : ['aa', 'sam', 'medtruck', 'engtank'].includes(u.type) ? 1 : 0;
    const occupied = ground.filter(o => o !== u && (o.holdGoal || o.holdSet || o.supporting)).map(o => o.holdGoal || o.pos);
    for (let row = rear; row < rear + 6; row++) {
      for (const side of [0, -1, 1, -2, 2, -3, 3]) {
        const x = obj.x - ax * (1 + row * 3) - az * side * 3, z = obj.z - az * (1 + row * 3) + ax * side * 3;
        if (occupied.some(o => Math.hypot(o.x - x, o.z - z) < 2.5)) continue;
        const p = api.groundSpot(x, z, u.type, 2, comp);
        if (!p || occupied.some(o => Math.hypot(o.x - p[0], o.z - p[1]) < 2.3)) continue;
        if (Math.hypot(u.pos.x - p[0], u.pos.z - p[1]) < 1.4) { u.path = null; u.holdSet = true; return; }
        const path = api.findPathInRange(u, p[0], p[1], 1);
        if (!path?.length) continue;
        u.holdGoal = { x: p[0], z: p[1] }; u.path = path; return;
      }
    }
    u.path = null; u.holdSet = true;
  }

  // ---------- Aufträge an Türmen (v363, bis v365 „Turmbefehle“): Turm antippen, eine passende Teilgruppe wird „ausgeschrieben“ ----------
  // Rolle statt Typ, Bedarf in Kampfkraft (gesehene Abwehr × 1,3), Punktzahl je Kandidat = Eignung × Zustand ÷ Ankunftszeit.
  const ORDER = {
    capture: { dom: 'land', foe: true, name: 'Erobern' },
    defend: { dom: 'land', foe: false, name: 'Besetzen', time: 60 },
    bomb: { dom: 'air', foe: true, name: 'Luftangriff', time: 45 },
    cover: { dom: 'air', foe: false, name: 'Luftschirm', time: 60 },
    shell: { dom: 'sea', foe: true, name: 'Beschießen', time: 60 },
  };
  const ORDER_NEED = 1.3, ORDER_MIN = 2;
  const orderTower = o => api.derricks()[o.rig];
  const ordersAt = (team, i) => (T(team)?.orders || []).filter(o => o.rig === i);
  // Wer kommt für den Befehl in Frage?
  function orderRole(team, kind, d, u) {
    if (!u.alive || api.stowed(u) || u.scoutCard || !u.def.speed || u.hp < u.def.hp * 0.25) return false;
    switch (kind) {
      case 'capture': return d.water ? u.type === 'speedboat' : sideFit(u);
      case 'defend': return sideFit(u) || ((u.type === 'aa' || u.type === 'sam') && airNear(team, d));
      case 'bomb': return u.def.dom === 'air' && u.type !== 'drone' && u.def.hits.includes('ground');
      case 'cover': return u.def.dom === 'air' && u.def.hits.includes('air');
      case 'shell': return u.def.dom === 'sea' && !u.def.carry && u.def.hits.includes('ground');
    }
    return false;
  }
  const airNear = (team, d) => (api.visibleFoes?.(team) || []).some(f => f.def.dom === 'air' && api.dist(f.pos, d.pos) < 16);
  // Gesehene Abwehr am Turm (Bodentruppen, Stellungen; beim Luftschirm die Flieger)
  function towerFoes(team, kind, d) {
    if (kind === 'cover') return (api.visibleFoes?.(team) || []).filter(f => f.def.dom === 'air' && api.dist(f.pos, d.pos) < 16).map(f => ({ type: f.type }));
    return api.seenFoes(team).filter(m => (!m.building || TYPES[m.type].range) && Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 9);
  }
  // Kampfkraft einer Einheit gegen die Abwehr dort (Schere-Stein-Papier über MULT)
  function power(u, foes) {
    const hp = Math.max(0, u.hp) / u.def.hp; if (!foes.length) return u.def.cost * hp;
    let w = 0, c = 0; for (const f of foes) { const k = TYPES[f.type]?.cost || 100; w += (MULT[u.type]?.[f.type] ?? 1) * k; c += k; }
    return u.def.cost * hp * Math.min(2.5, w / c);
  }
  function orderOptions(team, i) {
    const d = api.derricks()[i]; if (!d || !S) return [];
    const kinds = d.owner === team ? (d.water ? ['cover'] : ['defend', 'cover']) : ['capture', 'bomb', ...(d.water || coastal(d) ? ['shell'] : [])];
    const list = army(team), act = ordersAt(team, i);
    return kinds.map(kind => { const a = act.find(x => x.kind === kind); return { kind, name: ORDER[kind].name, dom: ORDER[kind].dom, free: list.filter(u => !u.order && orderRole(team, kind, d, u)).length, active: a ? list.filter(u => u.order === a.id).length : null }; })
      .filter(o => o.free || o.active != null);
  }
  function coastal(d) { for (let a = 0; a < 8; a++) { const x = d.pos.x + Math.cos(a * Math.PI / 4) * 6, z = d.pos.z + Math.sin(a * Math.PI / 4) * 6; if (api.isWater?.(x, z)) return true; } return false; }
  // Befehl geben; schon aktiv → „Mehr schicken“ (doppelter Bedarf)
  function towerOrder(team, i, kind, now = api.now()) {
    const t = T(team), d = api.derricks()[i]; if (!t || !d || !ORDER[kind] || !orderOptions(team, i).some(o => o.kind === kind)) return null;
    t.orders ||= []; let o = t.orders.find(x => x.rig === i && x.kind === kind);
    if (o) { o.more = Math.min(3, (o.more || 1) * 2); o.t0 = now; o.refill = 1; o.weak = false; }
    else { o = { id: (S.orderSeq = (S.orderSeq || 0) + 1), rig: i, kind, dom: ORDER[kind].dom, t0: now, more: 1, refill: 1, n: 0 }; t.orders.push(o); }
    const got = recruit(team, o, true); if (!got) { t.orders = t.orders.filter(x => x !== o); return { kind, n: 0 }; }
    S.frontT = 0; return { kind, n: army(team).filter(u => u.order === o.id).length, weak: o.weak };
  }
  function cancelOrder(team, i, kind) { const t = T(team); const o = (t?.orders || []).find(x => x.rig === i && x.kind === kind); if (!o) return false; endOrder(team, o); return true; }
  function endOrder(team, o) {
    const t = T(team); for (const u of army(team)) if (u.order === o.id) { u.order = null; if (u.def.dom !== 'air') { u.path = null; u.holdSet = false; } }
    t.orders = (t.orders || []).filter(x => x !== o); S.frontT = 0;
  }
  // Ausschreibung: die Besten nehmen, bis die Kampfkraft reicht (mindestens 2, höchstens die Hälfte der passenden Truppe, bei „Mehr“ mehr)
  function recruit(team, o, first = false) {
    const d = orderTower(o); if (!d) return 0;
    const foes = towerFoes(team, o.kind, d), now = api.now(), pool = army(team).filter(u => orderRole(team, o.kind, d, u));
    const mine = pool.filter(u => u.order === o.id), free = pool.filter(u => !u.order);
    const need = Math.max(1, foes.reduce((a, f) => a + (TYPES[f.type]?.cost || 100), 0)) * ORDER_NEED * (o.more || 1);
    const cap = Math.max(ORDER_MIN, Math.ceil(pool.length * Math.min(0.9, 0.5 * (o.more || 1)))), want = Math.min(pool.length, Math.max(ORDER_MIN, 1) * (o.more || 1));
    let have = mine.reduce((a, u) => a + power(u, foes), 0), n = mine.length;
    const eta = u => api.dist(u.pos, d.pos) / (u.def.speed || 1);
    const busy = u => (u.attack && u.attack.alive) || now - (u.shotT ?? -99) < 3;
    const score = u => power(u, foes) / u.def.cost / (eta(u) + 5) * (busy(u) ? 0.5 : 1);
    for (const u of free.sort((a, b) => score(b) - score(a))) {
      if (n >= cap || (have >= need && n >= Math.min(want, pool.length))) break;
      if (!orderPath(u, d, o.kind)) continue; // erreicht den Turm nicht
      u.order = o.id; u.side = null; have += power(u, foes); n++;
    }
    o.n = n; o.weak = have < need * 0.6;
    if (o.weak && n && !o.told) { o.told = true; api.tell?.(team, `${ORDER[o.kind].name}: Zu wenige passende Truppen – sie warten vor dem Turm`, 'error'); }
    return n;
  }
  // Weg zum Turm (Land: bis in den Eroberungskreis, See: Wasserstelle in Schussweite; Luft: immer)
  function orderPath(u, d, kind) {
    if (u.def.dom === 'air') return true;
    if (u.def.dom === 'sea') { const p = api.seaSpot(d.pos.x, d.pos.z, u, kind === 'capture' ? 4 : 10); if (!p) return false; const path = api.findPath(u, p[0], p[1]); if (!path) return false; u.path = path; u.orderGoal = { x: p[0], z: p[1] }; return true; }
    const r = kind === 'defend' ? 3 : MARCH_RADIUS, path = api.findPathInRange(u, d.pos.x, d.pos.z, r);
    if (!path?.reached && api.dist(u.pos, d.pos) >= r) return false; u.path = path; return true;
  }
  const orderById = (team, id) => (T(team)?.orders || []).find(o => o.id === id);
  // Bewegung mit Auftrag; false = Auftrag weg, Einheit folgt wieder der Haltung
  function orderMove(team, u) {
    const o = orderById(team, u.order), d = o && orderTower(o); if (!d) return false;
    if (u.def.dom === 'air') {
      if (u.state === 'parked' && u.fuel >= u.def.fuel * 0.95 && (u.ammo == null || u.ammo >= (u.def.bombs || 0))) api.startTakeoff(u);
      else if (u.state === 'fly' && !u.bingo && !u.autoRtb && (o.kind === 'cover' || !u.attack)) { u.anchor.set(d.pos.x, 0, d.pos.z); u.anchorUnit = null; }
      return true;
    }
    u.wave = true; if (u.attack && u.attack.alive) return true; // wehrt sich unterwegs
    if (u.def.dom === 'sea') { const g = u.orderGoal; if (!(u.path && u.path.length) && (!g || Math.hypot(u.pos.x - g.x, u.pos.z - g.z) > 2.5) && api.dist(u.pos, d.pos) > (o.kind === 'capture' ? RUSH_ZONE.water - 0.5 : 12)) orderPath(u, d, o.kind); return true; }
    const r = o.kind === 'defend' ? 3 : MARCH_RADIUS, end = u.path?.at(-1);
    if (api.dist(u.pos, d.pos) >= r && (!end || Math.hypot(end.x - d.pos.x, end.y - d.pos.z) >= r + 1)) u.path = api.findPathInRange(u, d.pos.x, d.pos.z, r);
    return true;
  }
  // Je Fronttakt: Befehle beenden, Ausfälle einmal nachbesetzen, nach dem Laden neu ausschreiben
  function ordersTick(team) {
    const t = T(team); if (!t.orders?.length) return; const now = api.now();
    for (const o of t.orders.slice()) {
      const d = orderTower(o); if (!d) { endOrder(team, o); continue; }
      if (o.kind === 'defend' && d.owner !== team && !d.claim) o.kind = 'capture'; // Turm verloren: zurückholen
      const done = o.kind === 'capture' ? d.owner === team && d.prog >= 1 && !d.fight
        : ORDER[o.kind].foe ? d.owner === team || now - o.t0 > ORDER[o.kind].time : d.owner !== team || now - o.t0 > ORDER[o.kind].time;
      if (done) { if (o.kind === 'capture') api.tell?.(team, 'Auftrag erledigt: Turm erobert'); endOrder(team, o); continue; }
      const n = army(team).filter(u => u.order === o.id).length;
      if (!o.n || (n < o.n && o.refill > 0)) { if (o.n) o.refill--; if (!recruit(team, o) && !n) endOrder(team, o); }
      else o.n = n;
    }
  }
  function orderLabel(team, i) { const act = ordersAt(team, i); if (!act.length) return null; return act.map(o => `${ORDER[o.kind].name} ${army(team).filter(u => u.order === o.id).length}`).join(' · '); }

  // ---------- KI: Gattungs-Haltung und Turmbefehle (v364) ----------
  // Flieger halten sich über eigenen Türmen, wenn der Gegner deutlich mehr Flugabwehr zeigt als man Flieger hat; Schiffe ziehen sich bei klarer Unterzahl zurück auf Halten.
  function aiDomStance(team, now) {
    const t = T(team); if (!allStances(team).includes('hold') || t.stance === 'retreat') return;
    const seen = api.seenFoes(team), list = army(team), n = dom => list.filter(u => domOf(u) === dom).length;
    const flak = seen.filter(m => TYPES[m.type]?.hits?.includes('air') && TYPES[m.type].dom !== 'air').length, air = n('air');
    const wantAir = air && flak >= air + 2 ? 'hold' : t.stance;
    const foeSea = seen.filter(m => TYPES[m.type]?.dom === 'sea').reduce((a, m) => a + (TYPES[m.type].cost || 0), 0), sea = list.filter(u => domOf(u) === 'sea').reduce((a, u) => a + u.def.cost, 0);
    const wantSea = sea && foeSea > sea * 1.8 ? 'hold' : t.stance;
    if (stanceOf(team, 'air') !== wantAir) setStance(team, wantAir, now, 'air');
    if (stanceOf(team, 'sea') !== wantSea) setStance(team, wantSea, now, 'sea');
  }
  // Turmbefehle der KI: bedrohte eigene Türme verteidigen, schwach bewachte Türme neben der Front nehmen, starke Abwehr bomben, Küstentürme beschießen.
  // Höchstens 1 (starke KI: 2) Befehle gleichzeitig; es gilt dieselbe Ausschreibung wie beim Spieler.
  function aiOrders(team, now) {
    const t = T(team); t.orders ||= []; if (t.stance === 'retreat' || t.orders.length >= (t.skill > 0.6 ? 2 : 1)) return;
    const ds = api.derricks(), list = army(team), front = t.objs?.land?.rig, cand = [];
    const free = (kind, d) => list.filter(u => !u.order && orderRole(team, kind, d, u));
    const nearArmy = d => list.some(u => u.def.dom !== 'air' && api.dist(u.pos, d.pos) < 40);
    ds.forEach((d, i) => {
      if (t.orders.some(o => o.rig === i)) return;
      const foes = towerFoes(team, 'capture', d), def = foes.reduce((a, f) => a + (TYPES[f.type]?.cost || 100), 0);
      if (d.owner === team) {
        if (!d.water && underAttack(team, d) && free('defend', d).length >= 2) cand.push([i, 'defend', 100]);
        if (airNear(team, d) && free('cover', d).length) cand.push([i, 'cover', 80]);
        return;
      }
      if (d === front) { if (def >= 200 && free('bomb', d).length) cand.push([i, 'bomb', 60 + def / 20]); return; } // Frontziel nehmen ohnehin alle; nur Luftunterstützung
      if (!nearArmy(d)) return;
      const pool = free('capture', d), power0 = pool.reduce((a, u) => a + power(u, foes), 0);
      if (pool.length >= 3 && power0 > def * ORDER_NEED * 2) cand.push([i, 'capture', 50 - Math.min(...pool.map(u => api.dist(u.pos, d.pos))) / 4 - def / 40]);
      if (def >= 200 && free('bomb', d).length) cand.push([i, 'bomb', 40 + def / 20]);
      if ((d.water || coastal(d)) && free('shell', d).length) cand.push([i, 'shell', 35]);
    });
    cand.sort((a, b) => b[2] - a[2]);
    for (const [i, kind] of cand) { const r = towerOrder(team, i, kind, now); if (r?.n) return; }
  }
  // Abstecher beim Vorrücken (v362): Eine Teilgruppe nimmt Türme mit, die von ihrer eigenen Position aus nah liegen,
  // auch wenn sie in der Front-Reihenfolge (Nähe zum eigenen HQ) erst später drankämen. Der Rest zieht weiter zum Frontziel.
  const SIDE_R = 18, SIDE_GROUP = 3;
  const sideFit = u => u.def.dom === 'ground' && !u.afloat && u.def.speed && !u.def.arty && !u.def.shell && !['medtruck', 'engtank', 'sniper', 'aa', 'sam'].includes(u.type) && !api.stowed(u);
  function sideTowers(team, obj, holders, list) {
    const want = d => !d.water && d !== obj.rig && (d.owner !== team || underAttack(team, d));
    const free = list.filter(u => sideFit(u) && !u.order);
    for (const u of free) if (u.side && (!want(u.side) || holders.has(u) || api.dist(u.pos, u.side.pos) > SIDE_R * 1.6)) { u.side = null; u.path = null; }
    const all = free.filter(u => !holders.has(u)), going = all.filter(u => u.side);
    let budget = Math.floor(all.length / 2) - going.length; // höchstens die Hälfte biegt ab
    if (budget <= 0) return;
    const foes = api.seenFoes(team), towers = api.derricks().filter(want);
    const near = (u, d) => api.dist(u.pos, d.pos);
    // Türme nach Nähe zur Armee: der Turm, an dem eine freie Einheit am dichtesten dran ist, zuerst
    const reach = d => Math.min(...all.filter(u => !u.side).map(u => near(u, d)), 1e9);
    for (const d of towers.sort((a, b) => reach(a) - reach(b))) {
      if (budget <= 0) break;
      const there = all.filter(u => u.side === d || near(u, d) < ZONE_IN).length;
      const foesAt = foes.filter(m => !m.building && Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 9).length;
      let need = Math.min(SIDE_GROUP + Math.min(2, foesAt), budget) - there; if (need <= 0) continue;
      const toMain = u => Math.hypot(u.pos.x - obj.x, u.pos.z - obj.z);
      const pick = all.filter(u => !u.side && !(u.attack && u.attack.alive) && near(u, d) < SIDE_R && near(u, d) < toMain(u) - 4).sort((a, b) => near(a, d) - near(b, d));
      for (const u of pick) {
        if (need <= 0 || budget <= 0) break;
        const path = api.findPathInRange(u, d.pos.x, d.pos.z, MARCH_RADIUS);
        if (!path?.reached && near(u, d) >= MARCH_RADIUS) continue; // nur Türme, die die Einheit auch erreicht (anderes Ufer zählt nicht)
        if (path) { const len = path.reduce((s, q, i) => s + (i ? Math.hypot(q.x - path[i - 1].x, q.y - path[i - 1].y) : Math.hypot(q.x - u.pos.x, q.y - u.pos.z)), 0); if (len > SIDE_R * 1.6) continue; } // kein großer Umweg (z. B. über eine ferne Brücke)
        u.side = d; u.path = path; need--; budget--;
      }
    }
  }
  // Front je Haltung: Gattungen mit gleicher Haltung laufen gemeinsam (Ziel, Besatzung, Verband)
  function front(team) {
    const t = T(team), by = new Map(); for (const d of DOMS) { const st = stanceOf(team, d); if (!by.has(st)) by.set(st, []); by.get(st).push(d); }
    t.objs = {}; for (const [st, doms] of by) { const obj = frontPart(team, st, u => doms.includes(domOf(u))); for (const d of doms) t.objs[d] = obj; }
    t.obj = t.objs.land || t.objs.sea || t.objs.air || null;
    ordersTick(team);
  }
  function frontPart(team, st, pick) {
    const t = T(team), hq = hqOf(team), mine = army(team).filter(pick);
    const mk = t.marks && t.marks[st]; // vom Spieler gesetzter Sammel- bzw. Angriffspunkt
    const obj = mk ? markObj(team, mk) : st === 'gather' || st === 'hold' ? rally(team) : st === 'retreat' ? hq && { x: hq.pos.x, z: hq.pos.z } : st === 'assault' ? assaultObj(team) : objective(team); if (!obj) return null;
    const stuck = new Set(); // seit v309 keine Fähren mehr: Bodentruppen setzen selbst über (Wegfindung mit Wasser), ferry() bleibt nur für alte Spielstände ungenutzt
    // Lage hat sich geändert (Turm schon genommen, neues Ziel): Wege, die woanders enden, werden sofort neu geplant
    const idle = (u, radius = 8) => {
      const end = u.path?.at(-1);
      return !end || Math.hypot(end.x - obj.x, end.y - obj.z) >= radius;
    };
    // Luftunterstützung: Flieger kreisen über dem Bohrturm (auch Bohrinsel), an dem gerade die meisten gesehenen Gegner stehen – eigene oder umkämpfte zuerst; sonst über dem Ziel
    const foesSeen = api.seenFoes(team), airAt = (() => { let best = null, bs = 0; for (const d of api.derricks()) { const n = foesSeen.filter(m => !m.building && Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 7).length; if (!n) continue; const sc = n * (d.owner === team || d.claim === team ? 2 : 1) - Math.hypot(d.pos.x - obj.x, d.pos.z - obj.z) / 40; if (sc > bs) { bs = sc; best = d.pos; } } return best || obj; })();
    // Besatzung: je nicht eigenem Turm bleiben die (höchstens 2) nächsten eigenen Bodeneinheiten im Eroberungskreis stehen
    const holders = new Set(); if (st === 'advance') for (const d of api.derricks()) { if (d.water || (d.owner === team && !underAttack(team, d))) continue; // auch an eigenen Türmen bleiben, die gerade eingenommen werden
      mine.filter(u => !u.order && u.def.dom === 'ground' && !u.afloat && u.def.speed && !u.def.arty && u.type !== 'medtruck' && u.type !== 'engtank' && u.type !== 'sniper' && !api.stowed(u) && api.dist(u.pos, d.pos) < ZONE_IN).sort((a, b) => api.dist(a.pos, d.pos) - api.dist(b.pos, d.pos)).slice(0, 2).forEach(u => holders.add(u)); }
    if (st === 'advance') sideTowers(team, obj, holders, mine); else for (const u of mine) if (u.side) u.side = null;
    const foeHq = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team));
    const go = [], toObj = u => Math.hypot(u.pos.x - obj.x, u.pos.z - obj.z);
    // Großangriff im Verband: wer weit vor dem Durchschnitt ist, wartet
    const ground = mine.filter(u => u.def.dom === 'ground' && u.def.speed && !api.stowed(u)), visible = api.visibleFoes?.(team) || [], mid = ground.length ? ground.map(toObj).sort((a, b) => a - b)[Math.floor(ground.length / 2)] : 0;
    for (const u of mine) {
      if (SUPPLY[u.type]) u.sup = SUPPLY[u.type].sup; // kein Nachschub im Kartenmodus
      if (u.scoutCard) { if (api.now() > u.scoutCard) api.remove(u); continue; } // Aufklärungsflug der Karte „Erkunden“
      if (u.order) { if (orderMove(team, u)) continue; u.order = null; } // Turmbefehl hat Vorrang vor Abstecher und Haltung
      if (u.def.dom === 'air') {
        if (st === 'retreat' && u.state === 'fly') { api.returnToBase(u); continue; }
        if (u.state === 'parked' && u.fuel >= u.def.fuel * 0.95 && (u.ammo == null || u.ammo >= (u.def.bombs || 0))) api.startTakeoff(u);
        else if (u.state === 'fly' && u.type === 'drone') { const p = droneSpot(u, foesSeen, obj); u.anchor.set(p.x, 0, p.z); u.anchorUnit = null; } // Drohne beschattet den nächsten Gegner, außer Reichweite der Flugabwehr
        else if (u.state === 'fly' && (st === 'hold' || st === 'gather' || !u.attack)) { const at = st === 'hold' || st === 'gather' ? obj : airAt; u.anchor.set(at.x, 0, at.z); u.anchorUnit = null; }
        continue;
      }
      if (u.type === 'transport') continue; // pendelt in ferry()
      if (u.type === 'carrier') { carrierMove(team, u, st); continue; }
      if (u.def.dom === 'sea') { seaMove(team, u, st, obj); continue; }
      if (api.stowed(u)) continue;
      if (stuck.has(u)) continue; // wartet aufs Übersetzen
      if (u.type === 'engtank' && st !== 'retreat' && api.clearField?.(u)) continue;
      if (u.type === 'engtank' && S.islands && st !== 'retreat' && st !== 'hold' && api.engineer(u, obj)) continue; // baut eine Brücke zur Zielinsel
      if (!u.def.speed) continue;
      u.wave = st !== 'retreat'; // im Rückzug keine neuen Ziele unterwegs
      if (u.afloat) { if (idle(u)) go.push(u); continue; } // im Boot: ohne Warten, Halten oder Unterstützen direkt ans Ziel übersetzen
      if(u.type==='sniper'&&st!=='retreat'){sniperMove(u,ground,visible,obj,st,hq);continue;}
      if (defensiveFlak(u, st) && !u.board && supportMove(u, ground, visible, obj, st)) { if (st === 'hold') { u.holdGoal = null; u.holdSet = true; } continue; }
      if (u.type === 'medtruck' && st !== 'retreat') { medicMove(u, ground, visible, obj, hq); continue; }
      if (st === 'hold') { if (!u.board && hq) holdFormation(u, obj, hq, ground, foeHq); continue; }
      if (st === 'advance' && holders.has(u)) { if (u.path && u.path.length) u.path = null; continue; } // bleibt am Turm, bis er eingenommen ist
      if (st === 'retreat') { if (u.attack) u.attack = null; if (toObj(u) > 4 && idle(u)) go.push(u); continue; } // Rückzug: nicht mehr kämpfen, heim
      if (u.def.arty || u.def.shell) { if (u.attack) { u.attack = null; u.repath = 0; } artilleryMove(u, obj, hq); continue; }
      if (u.attack && u.attack.alive) continue;
      if (u.type === 'engtank') { supportVehicleMove(u, ground, visible, obj); continue; }
      u.holdSet = false;
      if (st === 'advance' && u.side) { const d = u.side, end = u.path?.at(-1); if (api.dist(u.pos, d.pos) >= MARCH_RADIUS && (!end || Math.hypot(end.x - d.pos.x, end.y - d.pos.z) >= MARCH_RADIUS + 1)) u.path = api.findPathInRange(u, d.pos.x, d.pos.z, MARCH_RADIUS); continue; } // Abstecher zum nahen Turm
      if (st === 'assault' && toObj(u) < mid - 6) { if (u.path && u.path.length) u.path = null; continue; }
      if (obj.rig || obj.hq) {
        const radius = obj.hq && api.canHit(u, obj.hq) ? api.attackRange(u, obj.hq) * 0.9 : MARCH_RADIUS;
        const target=obj.hq && api.canHit(u,obj.hq) ? obj.hq : null;
        const clear=!target || (api.shotClear?.(u,target) ?? true);
        if ((toObj(u) >= radius || !clear) && idle(u, radius)) u.path = api.findPathInRange(u, obj.x, obj.z, radius, null, target);
        else if (obj.hq && toObj(u) < radius && clear) u.path = null;
        continue;
      }
      if (toObj(u) > 2.5 && idle(u)) go.push(u);
    }
    if (go.length) { const goals = api.goalTiles(go, obj.x, obj.z); for (const u of go) { const g = goals.get(u); if (g) u.path = api.findPath(u, g[0], g[1]); } }
    return obj;
  }
  function endForecast(now) {
    if(!S)return null;
    return rules().forecast(S,missionWorld(),now,t=>t.hand.length&&!t.queued&&now-t.openT>CARD_DECIDE&&t.pts<waitCap()?waitRate(t,now):0);
  }
  function tick(dt, now) {
    if (!S || api.over()) return;
    const radio = api.specialOwner?.('radio');
    for (const [team, t] of Object.entries(S.teams)) {
      if (api.human(team)) { const r = rating(team); r.minPts = Math.min(r.minPts, t.pts); }
      if (radio && api.allied(radio, team) && (t.queued || !t.hand.length) && now < t.nextT) t.nextT -= RADIO_TEMPO * dt; // Funkturm: nächste Karte kommt schneller
      if (!t.hand.length && now >= t.nextT) deal(team, now);
      if (t.queued && now >= t.nextT) { t.queued = false; t.openT = now; t.banked = 0; if (t.pre != null) { const r = pick(team, t.pre, now, true); if (r) api.played?.(team, r); } }
      if (t.hand.length && !t.queued && now - t.openT > CARD_DECIDE && t.pts < waitCap()) { const g = Math.min(waitRate(t, now) * dt, waitCap() - t.pts); t.pts += g; t.banked = (t.banked || 0) + g; } // Abwarten bringt Punkte
      if (t.buffs.regen > now) for (const u of army(team)) if (u.hp < u.def.hp) { u.hp = Math.min(u.def.hp, u.hp + u.def.hp * 0.04 * dt); u.healing = now; }
      if (!api.human(team) && t.stance === 'retreat' && now - t.stanceT > 40) t.stance = 'gather'; // KI: Rückzug ist nur kurz
      if (!api.human(team) && now >= (t.stanceAt || 0)) { t.stanceAt = now + 6 - 3 * t.skill; if (now - t.stanceT > 10) aiStance(team, now); }
      if (t.hand.length && !api.human(team) && now - t.openT > (t.aiT ||= (1 + api.rnd() * 3) * (1.3 - t.skill))) { pick(team, aiChoose(team), now); t.aiT = 0; }
      gearTick(team, t, dt, now);
      if (!api.human(team) && now >= (t.orderAt ?? 8)) { t.orderAt = now + 12 - 8 * t.skill; aiDomStance(team, now); aiOrders(team, now); } // KI: Gattungen und Turmbefehle (v364)
      if (!api.human(team) && now >= (t.useAt || 0)) { t.useAt = now + 2 - t.skill; aiUseStash(team, now); aiUseGear(team, now); }
    }
    const result=rules().tick(dt,S,missionWorld(),now);
    for(const [team,t] of Object.entries(S.teams))if(api.human(team)){const r=rating(team);r.minPts=Math.min(r.minPts,t.pts);}
    if(result){api.lose(result.loser);return;}
    if ((S.frontT -= dt) <= 0) { S.frontT = 1; for (const team of Object.keys(S.teams)) front(team); }
  }
  // Kamerapunkt: die vordersten eigenen Einheiten (Richtung Gegner), sonst das Ziel
  // Frontkamera: vorderste eigene Einheit (am nächsten an gesehenen Gegnern, sonst am gegnerischen HQ), ein Stück in Richtung Gegner vorgeschoben
  // Frontkamera mit Gewichtung: Kandidat ist jede eigene Boden-/See-Einheit und jeder Flieger im Einsatz (nicht auf dem Rückflug).
  // Punkte: Nähe zum nächsten gesehenen Gegner (bzw. gegnerischen HQ), dazu Bonus für laufende Aktion – Bomber im Anflug auf ein Ziel am meisten,
  // gerade geschossen oder getroffen. Gewechselt wird erst bei deutlichem Vorsprung und frühestens nach 3 s (kein Springen).
  function focus(team) {
    const t = S && T(team); if (!t) return null; const foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)), hq = hqOf(team), now = api.now();
    const list = army(team).filter(u => u.def.dom !== 'air' ? !api.stowed(u) : u.state === 'fly' && !u.scoutCard && !u.bingo && !u.autoRtb);
    if (!list.length || !foe) return t.obj || (hq && { x: hq.pos.x, z: hq.pos.z });
    const foes = api.seenFoes(team).filter(m => !m.building || m.type === 'hq'), near = u => { let b = null, bd = 1e9; for (const m of foes) { const d = Math.hypot(m.x - u.pos.x, m.z - u.pos.z); if (d < bd) { bd = d; b = m; } } return b ? [b, bd] : [{ x: foe.pos.x, z: foe.pos.z }, api.dist(u.pos, foe.pos)]; };
    const score = u => { let [m, d] = near(u); if (u.def.bombs && u.attack && u.attack.alive) { m = { x: u.attack.pos.x, z: u.attack.pos.z }; d = api.dist(u.pos, u.attack.pos); } let sc = -d; const air = u.def.dom === 'air', busy = u.attack && u.attack.alive;
      if (air) sc -= busy || now - (u.shotT ?? -99) < 4 ? 0 : 12; // kreisende Flieger ohne Ziel zählen kaum
      if (busy && u.def.bombs) sc += 25; else if (busy) sc += 4; // Bomberanflug zeigen
      if (now - (u.shotT ?? -99) < 3) sc += 6; if (now - (u.hitAt ?? -99) < 3) sc += 4; return [sc, m, d]; };
    let lead = null, best = -1e9, lf = null, ld = 0; for (const u of list) { const [sc, m, d] = score(u); if (sc > best) { best = sc; lead = u; lf = m; ld = d; } }
    const prev = t.camLead && list.includes(t.camLead) ? t.camLead : null;
    if (prev && prev !== lead) { const [sc, m, d] = score(prev); if (sc > best - 5 || now - (t.camT ?? -99) < 3) { lead = prev; lf = m; ld = d; } }
    if (lead !== t.camLead) { t.camLead = lead; t.camT = now; }
    const target = lead.def.bombs && lead.attack && lead.attack.alive ? lead.attack.pos : lf, ahead = Math.min(ld * 0.5, 6), dx = target.x - lead.pos.x, dz = target.z - lead.pos.z, n = Math.hypot(dx, dz) || 1;
    return { x: lead.pos.x + dx / n * Math.min(ahead, n * 0.5), z: lead.pos.z + dz / n * Math.min(ahead, n * 0.5) };
  }
  // Spielstand: Kartenzustand ohne Verweise auf Einheiten (Ziele werden neu bestimmt)
  function waitCap() { return Math.round(WAIT_CAP * (S?.scale || 1) / 10) * 10; } // Abwarte-Deckel wächst mit der Karte
  function save() { return S && JSON.parse(JSON.stringify({ ...S, mission:rules().serialize(S.mission), teams: Object.fromEntries(Object.entries(S.teams).map(([k, t]) => [k, { ...t, obj: null, objs: null, camLead: null }])) })); }
  function load(d, oldAim = {}) {
    S = JSON.parse(JSON.stringify(d)); S.mission=restoreMission(S.mission); S.frontT = 0;
    for (const [team, t] of Object.entries(S.teams)) {
      t.pile ||= pileOf(t.deck); t.discard ||= []; t.hand ||= []; t.stash ||= [];
      { const old = t.gear || []; t.gear = gearOf(t.deck).map(g => old.find(o => o.id === g.id) || g); const out = id => !t.gear.some(g => g.id === id); t.pile = t.pile.filter(out); t.discard = t.discard.filter(out); if (t.hand.some(id => !out(id))) { t.hand = t.hand.filter(out); t.pre = null; } } // ältere Spielstände: Leiste aus dem Deck neu bestimmen (Ladung bleibt), ihre Karten verlassen den Stapel
      t.objs = null; for (const o of t.orders || []) o.n = 0; // Turmbefehle: Einheiten werden nach dem Laden neu ausgeschrieben
      t.pendingGear ??= null; if (t.pendingGear != null && !t.pendingAim) t.pendingGear = null;
      if (!t.rating) t.rating = { picked: 0, used: 0, rerolls: 0, requested: 0, delivered: 0, minPts: t.pts, partial: true };
      if (!S.reservesCards) {
        // Alte Spielstände hatten Vorratskarten zusätzlich im Nachziehkreislauf.
        // Erhaltene Karten bevorzugen und auf die tatsächlichen Deckexemplare begrenzen.
        const left = new Map();
        for (const id of t.deck) if (CARDS[id] && !CARDS[id].stance) left.set(id, (left.get(id) || 0) + 1);
        const take = id => { const n = left.get(id) || 0; if (!n) return false; left.set(id, n - 1); return true; };
        t.pendingAim = oldAim[team] && take(oldAim[team]) ? oldAim[team] : null;
        const stash = [];
        for (const id of t.stash) if (id !== t.pendingAim && !stash.includes(id) && stash.length < STASH_MAX && take(id)) stash.push(id);
        t.stash = stash;
        const prevHand = t.hand;
        t.hand = prevHand.filter((id, i) => !reserved(t, id) && prevHand.indexOf(id) === i && take(id));
        if (t.hand.length !== prevHand.length) t.pre = null;
        t.pile = t.pile.filter(take); t.discard = t.discard.filter(take);
        for (const [id, n] of left) for (let i = 0; i < n; i++) t.pile.push(id);
      }
      t.pendingAim ??= null;
      const blocked = t.hand.filter(id => !canDeployCard(team, id));
      if (blocked.length) { t.discard.push(...blocked); t.hand = t.hand.filter(id => canDeployCard(team, id)); t.pre = null; }
    }
    S.reservesCards = true;
  }
  return { capture, hqOutcome, missionLabel:()=>rules().objectiveLabel, healAll, noteDelivery, endForecast, canDeployCard, completeAim, cancelAim, tutorialStash, labGrant, waitCap, startPts: () => S?.startPts || CARD_POINTS, useStash, useGear, gearReady, gearTime, noteDamage, hurtBy, topThreat, buildCard, autoLine, pileInfo, setMark, allStances, save, load, start, tick, pick, preselect, stances, setStance, stanceOf, unitStance, objFor, domOf, orderOptions, towerOrder, cancelOrder, orderLabel, ordersAt, reroll, rerollCost, focus, isOrder, buffOn, noteKill, state: () => S, stop() { S = null; }, team: T, army };
}
