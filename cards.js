// Kartenmodus „Frontlinie“ (Auto-Battler): Der Spieler wählt nur Karten, Einheiten kämpfen selbst.
// Siegpunkte statt Öl: Wer weniger Bohrtürme hält, verliert laufend Punkte. Alle Zeiten in Spielzeit-Sekunden (1× = halbes Tempo).
import { TYPES, MULT, CARDS, SUPPLY } from './game-data.js';

export const CARD_EVERY = 10;   // Abstand zwischen zwei Händen nach einer Wahl (bei 1× = 20 s echte Zeit)
export const CARD_DECIDE = 5;   // Entscheidungsbalken (bei 1× = 10 s); danach bleiben die Karten einfach liegen
export const CARD_POINTS = 500; // Siegpunkte zu Beginn
export const CARD_DRAIN = 1.6;  // Punktverlust pro Sekunde und Bohrturm Rückstand
export const CARD_OVERTIME = 240; // ab dieser Spielzeit wird der Punktverlust stetig größer (+100 % je weitere 120 s), damit Partien enden
export const CARD_CAP = 40;     // höchstens so viele Einheiten je Seite
export const REROLL = 15;       // Neu würfeln kostet 15, 30, 60 … Punkte (je Runde verdoppelt)

export function createCardMode(api) {
  let S = null;
  const T = team => S.teams[team];
  const army = team => api.units().filter(u => u.alive && u.team === team && !u.def.building);
  const hqOf = team => api.units().find(u => u.alive && u.team === team && u.type === 'hq');

  // skill (0…1) = Stärke der KI-Seite: schnellere und genauere Kartenwahl
  function start(teams, decks, skill = {}) {
    S = { teams: {}, frontT: 0 };
    for (const t of teams) S.teams[t] = { pts: CARD_POINTS, deck: decks[t].slice(), hand: [], nextT: 1, openT: 0, rerolls: 0, aiT: 0, obj: null, skill: skill[t] ?? 0.3 };
  }
  // 3 verschiedene Karten aus dem Deck (bei kleinem Deck auch doppelt)
  function deal(team, now) {
    const t = T(team), pool = t.deck.slice(), hand = [];
    while (hand.length < 3) { if (!pool.length) pool.push(...t.deck); hand.push(pool.splice(Math.floor(api.rnd() * pool.length), 1)[0]); }
    t.hand = hand; t.openT = now;
  }
  function rerollCost(team) { return REROLL * 2 ** T(team).rerolls; }
  function reroll(team, now) {
    const t = T(team), c = rerollCost(team); if (!t.hand.length || t.pts <= c + 1) return false;
    t.pts -= c; t.rerolls++; deal(team, now); return true;
  }
  // Karte ausspielen: Einheiten an der Basis bzw. im Hangar; bei voller Armee heilt sie stattdessen alle eigenen Einheiten
  function pick(team, i, now) {
    const t = T(team), id = t.hand[i]; if (!id) return null;
    const card = CARDS[id], hq = hqOf(team); t.hand = []; t.rerolls = 0; t.nextT = now + CARD_EVERY;
    let n = 0; const full = army(team).length >= CARD_CAP;
    if (card.build) { const b = buildAtFront(team, card.build); return b ? { id, n: 1 } : (healAll(team), { id, heal: true }); }
    if (!full && hq && card.units) for (const [type, cnt] of card.units) for (let k = 0; k < cnt; k++) if (spawnAt(team, type, hq)) n++;
    if (!n) { for (const u of api.units()) if (u.alive && u.team === team && !u.def.building) u.hp = u.def.hp; return { id, heal: true }; }
    return { id, n };
  }
  function healAll(team) { for (const u of api.units()) if (u.alive && u.team === team) u.hp = u.def.hp; }
  // Stellung am vordersten eigenen Land-Bohrturm (Richtung Gegner), sonst am HQ; baut sich in der normalen Bauzeit auf
  function buildAtFront(team, type) {
    const hq = hqOf(team), foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); if (!hq) return null;
    const mine = api.derricks().filter(d => !d.water && d.owner === team).sort((a, b) => api.dist(a.pos, foe ? foe.pos : hq.pos) - api.dist(b.pos, foe ? foe.pos : hq.pos));
    const at = mine[0] ? mine[0].pos : hq.pos, dx = foe ? Math.sign(foe.pos.x - at.x) * 2 : 0, dz = foe ? Math.sign(foe.pos.z - at.z) * 2 : 0;
    const p = api.freeSpot(at.x + dx, at.z + dz, type, 8, false); return p ? api.placeBuilding(team, type, p[0], p[1]) : null;
  }
  function spawnAt(team, type, hq) {
    const u = spawnRaw(team, type, hq); if (u) api.noteBuilt(team, type); return u;
  }
  function spawnRaw(team, type, hq) {
    const d = TYPES[type];
    if (d.dom === 'air') {
      const fields = api.units().filter(b => b.alive && b.team === team && b.type === 'airfield'), fld = fields.find(f => api.hangarFree(f) > 0);
      if (!fld) return null; const u = api.spawn(type, team, fld.pos.x, fld.pos.z); u.home = fld; u.state = 'parked'; u.anchor.set(fld.pos.x, 0, fld.pos.z); u.wave = true; return u;
    }
    const p = api.freeSpot(hq.pos.x, hq.pos.z + 2, type, 10, false); if (!p) return null;
    const u = api.spawn(type, team, p[0], p[1]); u.wave = true; return u;
  }
  // KI wählt den besten Konter gegen das, was sie vom Gegner gesehen hat
  function aiChoose(team) {
    const seen = api.seenTypes(team), tot = Object.values(seen).reduce((a, b) => a + b, 0), hand = T(team).hand;
    let best = 0, bs = -1e9;
    hand.forEach((id, i) => {
      let sc = 0; const card = CARDS[id];
      if (card.heal) sc = army(team).reduce((a, u) => a + (u.def.hp - u.hp) * 1.2, 0);
      if (card.build) sc = TYPES[card.build].cost * (0.7 + (seen.plane || 0) * (card.build === 'flak' ? 0.15 : 0) + (seen.tank || 0) * (card.build === 'cannon' ? 0.1 : 0));
      if (card.units) for (const [type, cnt] of card.units) {
        const d = TYPES[type]; let adv = 0;
        for (const [e, c] of Object.entries(seen)) { const de = TYPES[e]; const atk = d.hits.includes(de.dom) ? (MULT[type]?.[e] ?? 1) : 0, def = de.hits.includes(d.dom) ? (MULT[e]?.[type] ?? 1) : 0; adv += c * (atk - 0.6 * def); }
        sc += d.cost * cnt * (1 + 0.5 * (tot ? adv / tot : 0));
      }
      const noise = 0.4 - 0.3 * T(team).skill; sc *= 1 - noise / 2 + api.rnd() * noise; if (sc > bs) { bs = sc; best = i; }
    });
    return best;
  }
  // Frontlogik: jede Seite zieht zum nächsten Bohrturm, der ihr nicht gehört (vom eigenen HQ aus), danach zum gegnerischen HQ
  function objective(team) {
    const hq = hqOf(team); if (!hq) return null;
    const ds = api.derricks().filter(d => !d.water && d.owner !== team).sort((a, b) => api.dist(a.pos, hq.pos) - api.dist(b.pos, hq.pos));
    if (ds.length) return { x: ds[0].pos.x, z: ds[0].pos.z, rig: ds[0] };
    const foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)); return foe ? { x: foe.pos.x, z: foe.pos.z, hq: foe } : null;
  }
  function front(team) {
    const t = T(team), obj = t.obj = objective(team); if (!obj) return;
    const go = [];
    for (const u of army(team)) {
      if (SUPPLY[u.type]) u.sup = SUPPLY[u.type].sup; // kein Nachschub im Kartenmodus
      if (u.def.dom === 'air') {
        if (u.state === 'parked' && u.fuel >= u.def.fuel * 0.95 && (u.ammo == null || u.ammo >= (u.def.bombs || 0))) api.startTakeoff(u);
        else if (u.state === 'fly' && !u.attack) { u.anchor.set(obj.x, 0, obj.z); u.anchorUnit = null; }
        continue;
      }
      if (!u.def.speed || u.def.dom === 'sea' || (u.attack && u.attack.alive)) continue;
      if (obj.hq && api.canHit(u, obj.hq)) { u.attack = obj.hq; u.repath = 0; continue; }
      if (Math.hypot(u.pos.x - obj.x, u.pos.z - obj.z) > 2.5 && !(u.path && u.path.length)) go.push(u);
    }
    if (go.length) { const goals = api.goalTiles(go, obj.x, obj.z); for (const u of go) { const g = goals.get(u); if (g) u.path = api.findPath(u, g[0], g[1]); } }
  }
  function tick(dt, now) {
    if (!S || api.over()) return;
    for (const [team, t] of Object.entries(S.teams)) {
      if (!t.hand.length && now >= t.nextT) deal(team, now);
      if (t.hand.length && !api.human(team) && now - t.openT > (t.aiT ||= (1 + api.rnd() * 3) * (1.3 - t.skill))) { pick(team, aiChoose(team), now); t.aiT = 0; }
    }
    // Siegpunkte: Rückstand bei den Bohrtürmen kostet Punkte
    const own = {}; for (const d of api.derricks()) if (d.owner) own[d.owner] = (own[d.owner] || 0) + 1;
    for (const [team, t] of Object.entries(S.teams)) {
      const mine = own[team] || 0, most = Math.max(0, ...Object.keys(S.teams).filter(o => !api.allied(o, team)).map(o => own[o] || 0));
      if (most > mine) t.pts = Math.max(0, t.pts - CARD_DRAIN * (most - mine) * (1 + Math.max(0, now - CARD_OVERTIME) / 120) * dt);
    }
    for (const [team, t] of Object.entries(S.teams)) if (t.pts <= 0) { api.lose(team); return; }
    if ((S.frontT -= dt) <= 0) { S.frontT = 1; for (const team of Object.keys(S.teams)) front(team); }
  }
  // Kamerapunkt: die vordersten eigenen Einheiten (Richtung Gegner), sonst das Ziel
  function focus(team) {
    const t = S && T(team); if (!t) return null; const foe = api.units().find(u => u.alive && u.type === 'hq' && !api.allied(u.team, team)), hq = hqOf(team);
    const list = army(team).filter(u => u.def.dom !== 'air' && !api.stowed(u)); if (!list.length || !foe) return t.obj || (hq && { x: hq.pos.x, z: hq.pos.z });
    list.sort((a, b) => api.dist(a.pos, foe.pos) - api.dist(b.pos, foe.pos)); const k = list.slice(0, 5);
    return { x: k.reduce((a, u) => a + u.pos.x, 0) / k.length, z: k.reduce((a, u) => a + u.pos.z, 0) / k.length };
  }
  return { start, tick, pick, reroll, rerollCost, focus, state: () => S, stop() { S = null; }, team: T, army };
}
