// v325: Einsatz-Leiste (Einsätze als aufladende Knöpfe statt Stapelkarten) und Konter-Garantie in der Hand.
import assert from 'node:assert/strict';
import { createCardMode } from '../../cards.js';
import { TYPES, CARDS, GEAR_CD, GEAR_START, GEAR_MAX, isGear } from '../../game-data.js';
import { deckStats, autoDeck, deckCardCap } from '../../deck.js';

const bases = ['blue', 'red'].map((team, i) => ({ team, type: 'hq', alive: true, def: TYPES.hq, pos: { x: i ? 30 : -30, z: 0 }, hp: TYPES.hq.hp }));
let seen = {}, derricks = [], now = 0;
const mk = human => createCardMode({ units: () => bases, allied: (a, b) => a === b, human: t => human.includes(t), rnd: () => 0.3, now: () => now,
  derricks: () => derricks, seenTypes: () => seen, seenFoes: () => [], hasYard: () => false, spawn: () => null, noteBuilt: () => {}, used: () => {}, played: () => {}, specialOwner: () => null, over: () => false,
  dist: (a, b) => Math.hypot(a.x - b.x, a.z - b.z), freeSpot: () => null, autoDropTarget: () => null, lineStrike: () => true, strike: () => {} });

const createCardModeWithYard = () => createCardMode({ units: () => bases, allied: (a, b) => a === b, human: t => t === 'blue', rnd: () => 0.3, now: () => now, derricks: () => [], seenTypes: () => seen, seenFoes: () => [], hasYard: () => true, spawn: () => null, noteBuilt: () => {}, used: () => {}, played: () => {}, specialOwner: () => null, over: () => false, dist: (a, b) => Math.hypot(a.x - b.x, a.z - b.z) });

// Deckregeln: Einsätze je einmal, höchstens GEAR_MAX verschiedene
assert.equal(deckCardCap('napalm'), 1); assert.equal(deckCardCap('heal'), 1); assert.equal(deckCardCap('aim'), 1); assert.equal(deckCardCap('inf'), 4);
assert(isGear('napalm') && isGear('heal') && isGear('scout') && isGear('aim') && isGear('medic') && !isGear('inf') && !isGear('gather') && !isGear('bunker')); // v326: Kurzzeit-Befehle gehören zur Leiste
for (const id of Object.keys(CARDS)) if (isGear(id)) assert(GEAR_CD[id] > 0, 'Ladezeit fehlt: ' + id);
const four = { inf: 2, tank: 2, aa: 2, jabo: 2, napalm: 1, bombrun: 1, smoke: 1, trapline: 1 };
assert(deckStats(four, 20).errors.some(e => e.includes('Einsätze')));
const auto = autoDeck({ inf: 4, tank: 4, aa: 4, jabo: 4, atinf: 4, napalm: 3, bombrun: 3, smoke: 3, trapline: 3, minefield: 3 }, { napalm: 'preferred' }, 20);
assert(Object.keys(auto).filter(isGear).length <= GEAR_MAX && auto.napalm === 1, 'autoDeck: höchstens 3 Einsätze');

// Leiste: Einsätze aus dem Deck sind Knöpfe, nicht im Stapel; Startladung, Aufladung, Auslösen
{
  const c = mk(['blue']); now = 0;
  c.start(['blue', 'red'], { blue: ['inf', 'inf', 'tank', 'aa', 'jabo', 'napalm', 'barrage', 'morale', 'heal'], red: ['inf', 'tank', 'aa', 'barrage'] });
  const t = c.team('blue');
  assert.equal(t.gear.length, GEAR_MAX); assert(t.gear.every(g => g.c === GEAR_START));
  assert(!t.pile.some(id => t.gear.some(g => g.id === id)), 'Leisten-Einsätze dürfen nicht im Stapel liegen');
  assert.equal(c.useGear('blue', 0, 0), null, 'nicht geladen = kein Einsatz');
  const id = t.gear[0].id, need = GEAR_CD[id] * (1 - GEAR_START);
  for (let s = 0; s < need - 1; s += 0.05) { now = s; c.tick(0.05, now); }
  assert(t.gear[0].c < 1 && !c.gearReady('blue', 0));
  for (let s = 0; s < 2; s += 0.05) { now += 0.05; c.tick(0.05, now); }
  assert.equal(t.gear[0].c, 1); assert(c.gearReady('blue', 0));
  const r = c.useGear('blue', 0, now);
  assert(r && r.gear && r.id === id); assert.equal(t.gear[0].c, 0); if (r.aim) c.completeAim('blue');
  // Ziel-Einsatz: Abbruch gibt die Ladung zurück, Abschluss verbraucht sie
  const ni = t.gear.findIndex(g => g.id === 'napalm'); if (ni >= 0) {
    t.gear[ni].c = 1; const a = c.useGear('blue', ni, now); assert.equal(a.aim, 'napalm'); assert.equal(t.pendingGear, ni);
    assert.equal(c.cancelAim('blue'), 'gear'); assert.equal(t.gear[ni].c, 1); assert.equal(t.pendingAim, null);
    c.useGear('blue', ni, now); c.completeAim('blue'); assert.equal(t.gear[ni].c, 0); assert(!t.discard.includes('napalm'));
  }
  // Spielstand: Leiste bleibt; alte Stände ohne Leiste bekommen sie, Einsätze verlassen den Stapel
  const sv = c.save(); const c2 = mk(['blue']); c2.load(sv); assert.deepEqual(c2.team('blue').gear.map(g => g.id), t.gear.map(g => g.id));
  const old = c.save(); delete old.teams.blue.gear; old.teams.blue.pile.push('napalm'); const c3 = mk(['blue']); c3.load(old);
  assert(c3.team('blue').gear.length && !c3.team('blue').pile.includes('napalm'));
  // Spielstand von v325: Präzision lag noch im Stapel, Leiste hatte nur Einsätze → wird ergänzt, Ladung bleibt
  const c4 = mk(['blue']); now = 0; c4.start(['blue', 'red'], { blue: ['inf', 'tank', 'aa', 'aim', 'napalm'], red: ['inf'] }); const v = c4.save(); v.teams.blue.gear = [{ id: 'napalm', c: 0.8 }]; v.teams.blue.pile.push('aim');
  const c5 = mk(['blue']); c5.load(v); const g5 = c5.team('blue').gear; assert(g5.some(g => g.id === 'aim') && g5.find(g => g.id === 'napalm').c === 0.8 && !c5.team('blue').pile.includes('aim'));
}

// Rückstand bei den Türmen beschleunigt die Aufladung
{
  const c = mk(['blue']); now = 0; c.start(['blue', 'red'], { blue: ['inf', 'tank', 'aa', 'barrage'], red: ['inf', 'tank', 'aa'] });
  derricks = [{ owner: 'red', pos: { x: 0, z: 0 } }, { owner: 'red', pos: { x: 1, z: 0 } }];
  const a = c.team('blue').gear[0].c; c.tick(1, 1); const fast = c.team('blue').gear[0].c - a;
  derricks = []; const b = c.team('blue').gear[0].c; c.tick(1, 2); const slow = c.team('blue').gear[0].c - b;
  assert(fast > slow * 1.2, `Aufholen: ${fast} gegen ${slow}`);
}

// KI nutzt geladene Einsätze
{
  const c = mk([]); now = 0; c.start(['blue', 'red'], { blue: ['inf', 'tank', 'aa', 'morale'], red: ['inf', 'tank', 'aa'] });
  const t = c.team('blue'); t.gear[0].c = 1; t.gear[0].fullT = 0; const p0 = t.pts;
  for (let s = 0; s < 40; s += 0.5) { now = s; c.tick(0.5, now); }
  assert(t.pts > p0 + 30 || t.gear[0].c < 1, 'KI hat Moral nicht genutzt');
}

// Konter-Garantie: gegen gesehene Panzer liegt immer eine Panzerjäger- oder Jagdbomberkarte in der Hand
{
  derricks = []; let hits = 0, runs = 0;
  for (let k = 0; k < 20; k++) {
    seen = { tank: 4, soldier: 1 }; const c = mk(['blue']); now = 0;
    c.start(['blue', 'red'], { blue: ['inf', 'inf', 'inf', 'aa', 'aa', 'aa', 'ifv', 'atinf'], red: ['inf', 'tank', 'aa'] });
    for (let i = 0; i < 6; i++) { const t = c.team('blue'); if (!t.hand.length) { now += 20; c.tick(0.05, now); continue; } runs++;
      if (t.hand.some(id => CARDS[id].units?.some(([u]) => ['atinf', 'plane'].includes(u)))) hits++; assert.equal(t.counter?.vs, 'tank');
      c.pick('blue', 0, now); now += 40; c.tick(0.05, now); }
  }
  assert.equal(hits, runs, `Konter fehlte in ${runs - hits} von ${runs} Händen`);
  // ohne gesehene Gegner keine Garantie
  seen = {}; const c = mk(['blue']); now = 0; c.start(['blue', 'red'], { blue: ['inf', 'tank', 'aa', 'atinf'], red: ['inf'] }); now = 2; c.tick(0.05, now);
  assert.equal(c.team('blue').counter, null);
}
// v327: Bedrohung nach angerichtetem Schaden – fünf Panzer gesehen, aber der Kreuzer vernichtet den meisten Wert
{
  seen = { tank: 5, cruiser: 1 }; derricks = []; const c = mk(['blue']); now = 0;
  c.start(['blue', 'red'], { blue: ['inf', 'inf', 'aa', 'aa', 'atinf', 'coastgun', 'jabo'], red: ['inf'] });
  assert.equal(c.topThreat('blue'), 'tank', 'ohne Gefecht zählt der gesehene Wert');
  c.noteDamage('blue', 'tank', 60, 0); c.noteDamage('blue', 'cruiser', 400, 0);
  assert.equal(c.topThreat('blue'), 'cruiser');
  const t = c.team('blue'); t.hand = []; t.nextT = 0; now = 1; c.tick(0.05, now);
  assert.equal(t.counter?.vs, 'cruiser'); assert(['jabo', 'coastgun'].includes(t.counter?.id), 'Jagdbomber oder Küstenstellung gegen den Kreuzer: ' + t.hand);
  assert(t.hand.filter(id => CARDS[id].units).length >= 2, 'Hand behält zwei Einheitenkarten');
  // ohne Jagdbomber im Deck: Küstenstellung ersetzt die dritte Karte; mit Werft: U-Boot (Torpedos) als Konter
  { const c3 = mk(['blue']); now = 0; c3.start(['blue', 'red'], { blue: ['inf', 'inf', 'aa', 'aa', 'atinf', 'coastgun'], red: ['inf'] }); c3.noteDamage('blue', 'cruiser', 400, 0);
    const t3 = c3.team('blue'); t3.hand = []; t3.nextT = 0; c3.tick(0.05, 1); assert.equal(t3.counter?.id, 'coastgun', 'Küstenstellung: ' + t3.hand); assert.equal(t3.hand.filter(id => CARDS[id].units).length, 2); }
  { const c4 = createCardModeWithYard(); now = 0; c4.start(['blue', 'red'], { blue: ['inf', 'inf', 'aa', 'aa', 'atinf', 'sub'], red: ['inf'] }); c4.noteDamage('blue', 'cruiser', 400, 0);
    const t4 = c4.team('blue'); t4.hand = []; t4.nextT = 0; c4.tick(0.05, 1); assert.equal(t4.counter?.id, 'sub', 'U-Boot gegen den Kreuzer: ' + t4.hand); }
  // Schaden klingt ab: nach einigen Minuten ohne neue Treffer zählen wieder die gesehenen Panzer
  now = 400; assert.equal(c.topThreat('blue'), 'tank');
  // Spielstand behält die Schadensbilanz
  now = 1; const c2 = mk(['blue']); c2.load(c.save()); assert.equal(c2.topThreat('blue'), 'cruiser');
}
// v332: Konter berücksichtigt beide Richtungen – gegen Panzerjäger ist der Panzer kein Konter, Infanterie schon
{
  seen = {}; derricks = []; const c = mk(['blue']); now = 0;
  c.start(['blue', 'red'], { blue: ['tank', 'tank', 'aa', 'aa', 'inf', 'jabo'], red: ['inf'] }); c.noteDamage('blue', 'atinf', 300, 0);
  for (let i = 0; i < 8; i++) { const t = c.team('blue'); t.discard.push(...t.hand); t.hand = []; t.nextT = 0; now += 1; c.tick(0.05, now); assert.equal(t.counter?.vs, 'atinf', 'Runde ' + i + ' Hand ' + t.hand + ' Stapel ' + t.pile + ' Ablage ' + t.discard);
    assert.equal(t.counter?.id, 'inf', 'Konter gegen Panzerjäger muss Infanterie sein: ' + t.hand); }
}
console.log('Einsatz-Leiste und Konter-Garantie: Deckregeln, Aufladung, Aufholen, Zielabbruch, Spielstand, KI-Nutzung, Konter in jeder Hand und Bedrohung nach Schaden geprüft.');
