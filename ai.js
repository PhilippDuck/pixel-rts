// KI-Controller: je KI-Teilnehmer ein Controller mit eigenem Gedächtnis, eigener Wirtschaft und eigenen Operationen.
// Aus game.js ausgelagert (v126). Die Simulation (Einheiten, Karte, Wegfindung) liegt weiter in game.js und wird hier
// nur gelesen bzw. über deren Funktionen (queueUnit, placeBuilding, findPath …) gesteuert – die KI hat keine Sonderrechte
// beim Befehlen. game.js importiert createController; der Rückimport aus game.js ist zirkulär, aber unkritisch, weil
// hier auf oberster Ebene nichts aus game.js benutzt wird (nur innerhalb von Funktionen, zur Laufzeit).
//
// Aufbau von createController (grob in Schichten):
//   Strategie: chooseStrategy (Plan-Katalog mit gelernter Bewertung), reviewStrategy (Charakterwechsel), wantMix (Armee-Mischung)
//   Basis/Wirtschaft: manageBase (Bauen, Produktion, Expansion zu Bohrtürmen)
//   Taktik: threatMap/pickTarget/planRoute, launchOp und die Op-Schleife (gather, board, sail, go, retreat, siege, fleet)
//   Aufklärung und Abwehr: scoutTick, artyReact
//   Spielstand: saveOrders/restoreOrders
import { AI_CHARS, AI_LEVELS, TYPES, MULT, SLOT, CARGO, ZONE, PION, SUPPLY, SHOT } from './game-data.js';
import { seeded, N4 } from './math.js';
import {
  THREE, mapOpts, sites, TH, WALL, tc, N, landVer, simTime, allied, tileAt, inMap,
  walkable, HALF, IC, units, ti, canPlace, canKeep, placeBuilding, derricks, rnd, findPath, mines,
  tileOk, findTile, startTakeoff, WRECK, wrecks, clearable, cargoOf, goalTiles, returnToBase, unload, hd, groundConnected,
  nearSea, queueUnit as queueUnitRaw, startUpgrade, teamCount, buoys, WD, BRIDGE
} from './game.js';

export function createController(player, memory, roster) {
  const id = player.id, keys = Object.keys(AI_CHARS);
  const pick = seeded(mapOpts.seed * 17 + [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)); // Charakter aus dem Seed: gleiche Karte = gleiche Gegner
  const c0 = keys[Math.floor(pick() * keys.length)];
  const state = { oil: 300, wave: 0, buildT: 3, warned: false, char: c0, char0: c0, charSince: 0, lost: 0, kills: 0, reviewT: 60 };
  // Kauf-Protokoll für das Dev-Overlay: was wurde wann gekauft (die letzten 8)
  const logBuy = type => { const l = (state.buyLog ||= []); l.push([Math.round(simTime), type]); if (l.length > 8) l.shift(); };
  const queueUnit = (b, type) => { const n = b.queue.length; const r = queueUnitRaw(b, type); if (b.queue.length > n) logBuy(type); return r; };
  // Wirksames Profil = Schwierigkeitsstufe, verändert durch den aktuellen Charakter
  let AI = AI_LEVELS[player.level];
  function applyChar() {
    const c = AI_CHARS[state.char] || AI_CHARS.balanced, base = AI_LEVELS[player.level]; AI = { ...base };
    for (const [k, f] of Object.entries(c.mul || {})) AI[k] = base[k] * f;
    for (const [k, v] of Object.entries(c.add || {})) AI[k] = Math.max(0, base[k] + v);
  }
  applyChar(); Object.assign(state, { nextWave: AI.firstWave, nextScout: 12 / Math.max(0.5, AI.scout / AI_LEVELS[player.level].scout), decisionT: AI.firstWave });
  const orders = { ops: [], scout: null, opId: 0 };
  const home = sites()[player.site];
  // Landweg zum Gegner nach eigenem Wissen: Karte wie zu Spielbeginn (Küstenlinie kennt jeder), Änderungen wie Kanäle oder Brücken
  // nur dort, wo die KI schon aufgeklärt hat. Ziel: gesehene gegnerische HQs, sonst noch nicht erkundete Startplätze.
  // Neu berechnet bei Geländeänderung und alle 8 s (Aufklärung wächst).
  const baseTH = TH.slice(), baseWALL = WALL.slice(); let glVer = -1, glAt = -99, glVal = true;
  const known = k => { const x = tc(k % N), z = tc((k / N) | 0), c = icell(x, z); return c >= 0 && memory.exploredAt[c] >= 0; };
  const GL = () => {
    if (glVer === landVer && simTime - glAt < 8) return glVal; glVer = landVer; glAt = simTime;
    const hqs = [...memory.seen.values()].filter(m => m.type === 'hq' && !allied(m.team, id)).map(m => [m.x, m.z]);
    let tg = hqs.length ? hqs : guesses.filter(([x, z]) => { const c = icell(x, z); return c >= 0 && memory.exploredAt[c] < 0; }); if (!tg.length) tg = guesses;
    const goal = new Set(tg.map(([x, z]) => tileAt(x, z)).filter(k => k >= 0)), start = tileAt(...home);
    const seen = new Uint8Array(N * N), q = [start]; seen[start] = 1; glVal = false;
    for (let h = 0; h < q.length && !glVal; h++) { const k = q[h]; if (goal.has(k)) { glVal = true; break; } const i = k % N, j = (k / N) | 0;
      for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (seen[n]) continue;
        if (known(n) ? walkable(k, n) : baseTH[n] > 0 && !baseWALL[n] && Math.abs(baseTH[k] - baseTH[n]) <= 0.5) { seen[n] = 1; q.push(n); } } }
    return glVal; };
  const guesses = sites().filter((p, i) => !roster.some(other => other.side === player.side && other.site === i));
  const icell = (x, z) => { const i = Math.floor((x + HALF) / IC), j = Math.floor((z + HALF) / IC); return i >= 0 && j >= 0 && i < memory.RC && j < memory.RC ? j * memory.RC + i : -1; };
  const icenter = c => [(c % memory.RC + 0.5) * IC - HALF, (((c / memory.RC) | 0) + 0.5) * IC - HALF];
  function aiPlace(type, cx, cz, maxR = 10) {
    const hq = units.find(u => u.team === id && u.type === 'hq'); if (!hq) return false;
    if (cx === undefined) { cx = hq.pos.x; cz = hq.pos.z; }
    for (let r = ['outpost', 'bunker', 'cannon', 'flak'].includes(type) ? 0 : 4; r <= maxR; r++) for (let a = 0; a < 16; a++) {
      const ang = a / 16 * Math.PI * 2, x = tc(ti(cx + Math.cos(ang) * r)), z = tc(ti(cz + Math.sin(ang) * r));
      if (!canPlace(id, type, x, z)) { if (!canKeep(id, type) && type !== 'factory' && type !== 'yard') return false; state.oil -= TYPES[type].cost; placeBuilding(id, type, x, z); logBuy(type); return true; }
    }
    return false;
  }
  // Kampfkraft und Bedrohungskarte aus dem Gedächtnis
  // Verlustkarte: wo eigene Truppen sterben, wird als teuer in die Wegsuche gerechnet (verblasst mit der Zeit)
  const lossMap = new Float32Array(memory.RC * memory.RC); let lossTile = null, lossVer = 0, lossBuilt = -1, lossAt = -99;
  // Wer beim Anlaufen eines Bohrturms fällt, sperrt ihn (und Türme in 8 Feldern Umkreis) für 150 s × Zahl der Fehlschläge: keine Trupps mehr einzeln in dieselbe Verteidigung schicken
  function noteRigLoss(u) {
    if (u.type !== 'soldier') return; const fails = (state.rigFails ||= new Map()), bad = (state.badRig ||= new Map());
    for (const d of derricks) if (!d.water && !allied(id, d.owner) && (d === u.capt || Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z) < 8)) { const n = (fails.get(d) || 0) + 1; fails.set(d, n); bad.set(d, simTime + 150 * n); }
  }
  function noteLoss(u) { if (u.def.building) return; noteRigLoss(u); const c = icell(u.pos.x, u.pos.z); if (c < 0) return; lossMap[c] += TYPES[u.type].cost / 100; lossVer++; }
  function lossCost() {
    if (lossBuilt === lossVer && simTime - lossAt < 15) return lossTile; lossBuilt = lossVer; lossAt = simTime;
    let any = false; for (let i = 0; i < lossMap.length; i++) if (lossMap[i] > 0.05) { any = true; break; } if (!any) return (lossTile = null);
    lossTile = new Float32Array(N * N); for (let k = 0; k < N * N; k++) { const c = icell(tc(k % N), tc((k / N) | 0)); if (c >= 0) lossTile[k] = Math.min(8, lossMap[c]) * 1.5; }
    return lossTile;
  }
  const pathLoss = path => { const lt = lossCost(); let mx = 0; if (lt && path) for (const p of path) { const k = tileAt(p.x, p.y); if (k >= 0) mx = Math.max(mx, lt[k]); } return mx * 3; };
  const domOf = list => list.length && list.every(u => u.def.dom === 'air') ? 'air' : list.length && list.every(u => u.def.dom === 'sea') ? 'sea' : 'ground';
  const fails = () => (state.failT ||= []).filter(t => simTime - t < 300).length; // gescheiterte Landangriffe der letzten 5 Minuten
  const noteFail = op => { if (op.failed || op.dom !== 'ground' || op.phase === 'gather' || op.plan === 'defend' || op.recalled) return; op.failed = true; (state.failT ||= []).push(simTime); };
  const POWER = t => { const d = TYPES[t]; return d.range > 0 ? d.dmg / d.cd * Math.sqrt(d.hp / 100) * (d.arty ? 0.3 : 1) : 0; };
  function threatMap(dom = 'ground') {
    const m = new Float32Array(N * N);
    for (const [, e] of memory.seen) { const d0 = TYPES[e.type]; for (const d of [d0, d0.aux]) { if (!d || !d.range || !d.hits.includes(dom)) continue; const key = d === d0 ? e.type : d.key; // auch Zweitwaffen (Flak am HQ)
      const p = d.dmg / d.cd * Math.sqrt(d0.hp / 100) * (MULT[key]?.[dom === 'air' ? 'plane' : 'tank'] ?? 1), R = d.range + 1.5, ci = ti(e.x), cj = ti(e.z), r = Math.ceil(R);
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (di * di + dj * dj > R * R) continue; const a = ci + di, b = cj + dj; if (inMap(a, b)) m[b * N + a] += p; } } }
    return m;
  }
  const threatAt = (tm, x, z) => { const k = tileAt(x, z); return k < 0 ? 0 : tm[k]; };
  const pathThreat = (tm, path) => { let mx = 0; if (path) for (const p of path) mx = Math.max(mx, threatAt(tm, p.x, p.y)); return mx; };
  const forcePower = list => list.reduce((s, u) => s + POWER(u.type) * Math.max(0.1, u.hp / u.def.hp), 0);
  const HQ_THREAT = TYPES.hq.dmg / TYPES.hq.cd * Math.sqrt(TYPES.hq.hp / 100) * MULT.hq.tank;
  const VALUE = { arty: 60, hq: 100, factory: 60, airfield: 55, yard: 50, outpost: 45, flak: 18, cannon: 22, bunker: 14 };
  // Lohnendes Ziel mit der schwächsten bekannten Verteidigung wählen
  function pickTarget(force, from, tm) {
    const cands = [];
    const navalForce = force.length > 0 && force.every(u => u.def.dom === 'sea');
    for (const [f, m] of memory.seen) if (VALUE[m.type] && !navalForce) cands.push({ x: m.x, z: m.z, ref: f, value: VALUE[m.type], type: m.type });
    for (const d of derricks) if (!!d.water === navalForce && memory.towers.has(d) && !allied(id, memory.towers.get(d))) cands.push({ x: d.pos.x, z: d.pos.z, derrick: d, value: memory.towers.get(d) ? 42 : 34, type: 'derrick' });
    if (navalForce && !cands.length) return null;
    if (!navalForce && !cands.some(c => c.type === 'hq')) for (const [x, z] of guesses) { const c = icell(x, z); if (c >= 0 && memory.exploredAt[c] < 0) cands.push({ x, z, value: 70, type: 'guess' }); }
    if (!cands.length && !navalForce) cands.push({ x: guesses[0][0], z: guesses[0][1], value: 60, type: 'guess' });
    const power = forcePower(force), tac = AI.tactics; let best = null, bs = -1e9;
    const hqKnown = [...memory.seen.values()].some(m => m.type === 'hq' && !allied(m.team, id)), hqGuess = hqKnown ? [] : guesses.filter(([x, z]) => { const c = icell(x, z); return c >= 0 && memory.exploredAt[c] < 0; });
    for (const c of cands) {
      // vermutete Basis: mit der Abwehr eines Hauptquartiers rechnen, auch wenn sie noch nicht gesehen wurde
      const th = threatAt(tm, c.x, c.z) + (c.type === 'guess' || hqGuess.some(([x, z]) => Math.hypot(c.x - x, c.z - z) < 12.5) ? HQ_THREAT : 0), odds = power / (power + th * 1.2 + 1), dist = Math.hypot(c.x - from.x, c.z - from.z);
      const score = c.value * (0.25 + 0.75 * Math.min(1, odds * 2)) * (1 - tac + tac * odds * 1.8) - dist * 0.3 * tac + (c.type === 'hq' && odds > 0.45 ? 25 * (1 - tac) : 0) + rnd() * 12;
      if (score > bs) { bs = score; best = c; best.threat = th; }
    }
    return best;
  }
  const tactPath = (u, x, z, sx, sz, tm) => { if (!tm || AI.tactics < 0.3) return findPath(u, x, z, sx, sz); const c = new Float32Array(N * N), lt = lossCost(); const k = 0.12 * AI.tactics; for (let i = 0; i < c.length; i++) c[i] = tm[i] * k + (lt ? lt[i] : 0); for (const m of mines) if (!allied(m.team, id) && m.seen.has(player.side)) { const t = tileAt(m.x, m.z); if (t >= 0) c[t] += 40; } return findPath(u, x, z, sx, sz, c); };
  const reached = (path, x, z, r = 4) => path && path.length && Math.hypot(path[path.length - 1].x - x, path[path.length - 1].y - z) < r;
  // Landestelle: Ufer nahe am Ziel, möglichst wenig Abwehr, für das Schiff erreichbar
  function findLanding(target, ship, lead, tm) {
    const ci = ti(target.x), cj = ti(target.z), cands = [];
    for (let r = 2; r <= 14; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const a = ci + di, b = cj + dj; if (!inMap(a, b)) continue; const k = b * N + a;
      if (!tileOk(lead, k)) continue; let w = -1;
      for (let q = -2; q <= 2 && w < 0; q++) for (let o = -2; o <= 2; o++) { if (!inMap(a + o, b + q)) continue; const n = (b + q) * N + a + o; if (tileOk(ship, n)) { w = n; break; } }
      if (w < 0) continue; cands.push({ k, w, score: tm[k] * 3 + r * 0.8 + rnd() });
    }
    cands.sort((p, q) => p.score - q.score);
    for (const c of cands.slice(0, 24)) {
      const wx = tc(c.w % N), wz = tc((c.w / N) | 0), lx = tc(c.k % N), lz = tc((c.k / N) | 0);
      const sea = findPath(ship, wx, wz); if (!reached(sea, wx, wz, 1.6)) continue;
      const land = findPath(lead, target.x, target.z, lx, lz); if (!reached(land, target.x, target.z)) continue;
      return { water: [wx, wz], land: [lx, lz], threat: Math.max(c.score, pathThreat(tm, land)) };
    }
    return null;
  }
  // Neue Operation: sammeln, Weg wählen (Land oder See), angreifen, ggf. zurückziehen
  function launchOp(force, opts = {}) {
    const hq = units.find(u => u.team === id && u.type === 'hq'); if (!hq) return false;
    const dom = domOf(force), tm = threatMap(dom), target = opts.target || pickTarget(force, hq.pos, tm); if (!target) return false;
    const anchors = units.filter(u => u.team === id && u.alive && (u.type === 'hq' || (u.type === 'outpost' && u.built >= 1)));
    const front = anchors.reduce((a, o) => Math.hypot(o.pos.x - target.x, o.pos.z - target.z) < Math.hypot(a.pos.x - target.x, a.pos.z - target.z) ? o : a, hq);
    const dx = target.x - front.pos.x, dz = target.z - front.pos.z, d = Math.hypot(dx, dz) || 1;
    const probe = force.find(u => u.def.dom === 'ground' && u.def.veh) || { type: 'soldier', def: TYPES.soldier }, rp = findTile(front.pos.x + dx / d * 4, front.pos.z + dz / d * 4, k => tileOk(probe, k), 8);
    state.lastLaunchT = simTime;
    const op = { id: ++orders.opId, dom, plan: opts.plan || 'land', pref: opts.pref, siege: opts.siege, fleet: opts.fleet, taken: 0, born: simTime, units: force, target, phase: 'gather', rally: { x: rp[0], z: rp[1] }, t0: simTime - (force.length <= 4 || opts.fast ? 35 : 0), fixed: !!opts.target && !opts.siege && !opts.fleet, start: forcePower(force), tm, transports: [] };
    if (opts.direct) { op.phase = 'go'; op.lastProg = simTime; } // Abwehr: ohne Sammeln direkt hin
    const gt = opts.direct ? goalTiles(force.filter(u => u.def.dom === 'ground'), target.x, target.z) : null;
    for (const u of force) { if (u.state === 'parked') startTakeoff(u); u.wave = true; u.group = id + op.id; u.op = op; u.attack = null; u.retreat = false; u.board = null; u.resupply = false;
      const ax = opts.direct ? target.x : op.rally.x, az = opts.direct ? target.z : op.rally.z;
      if (u.def.dom === 'air') { u.anchor.set(ax, 0, az); u.anchorUnit = null; u.wps = []; }
      else if (u.def.dom === 'ground') { const g = gt && gt.get(u); u.path = g ? findPath(u, g[0], g[1]) : findPath(u, ax, az); }
      else if (opts.direct) { const g = goalTiles([u], ax, az).get(u); if (g) u.path = findPath(u, g[0], g[1]); } }
    orders.ops.push(op); state.wave++; return true;
  }
  // Sperren Fahrzeugwracks den Landweg (z. B. an einer Landenge nach einem Gefecht)? Dann merkt sich die KI die Wracks auf dem Weg ohne Wracks;
  // ihre Pioniere räumen sie bevorzugt (auch außerhalb des eigenen Gebiets), und es wird ein Pionier gebaut, falls keiner da ist.
  function noteWreckBlock(lead, tgt) {
    if (!WRECK.some(Boolean)) return; const keep = WRECK.slice(); WRECK.fill(0); let p; try { p = findPath(lead, tgt.x, tgt.z); } finally { WRECK.set(keep); }
    if (!reached(p, tgt.x, tgt.z)) return;
    const ks = new Set(); for (const q of p) { const i = ti(q.x), j = ti(q.y); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) ks.add((j + dj) * N + i + di); }
    const bl = wrecks.filter(w => clearable(w) && w.k >= 0 && ks.has(w.k) && keep[w.k]);
    if (bl.length) { state.blockW = { t: simTime, list: bl }; state.blockN = (state.blockN || 0) + 1; }
  }
  function planRoute(op) {
    const ground = op.units.filter(u => u.alive && u.def.dom === 'ground'); if (!ground.length) return 'go';
    const lead = ground.find(u => u.def.veh) || ground[0], tm = op.tm;
    let land = tactPath(lead, op.target.x, op.target.z, op.rally.x, op.rally.z, tm), landOk = reached(land, op.target.x, op.target.z);
    if (!landOk) { land = tactPath(lead, op.target.x, op.target.z, lead.pos.x, lead.pos.z, tm); landOk = reached(land, op.target.x, op.target.z); } // Sammelpunkt unpassend (z. B. im Wald): Weg von der Position des Anführers
    const landThreat = landOk ? pathThreat(tm, land) + pathLoss(land) : Infinity;
    const ships = units.filter(t => t.team === id && t.alive && t.type === 'transport' && !t.op && !cargoOf(t).length);
    const f = fails(), wantSea = op.pref === 'sea';
    if (ships.length && (!landOk || wantSea || rnd() < Math.max(AI.naval, f >= 2 ? 0.85 : 0))) {
      const L = findLanding(op.target, ships[0], lead, tm);
      const straight = Math.hypot(op.target.x - op.rally.x, op.target.z - op.rally.z);
      if (L && (!landOk || wantSea || f >= 2 || L.threat < landThreat * 0.6 - 2 || (land.length > straight * 2.2 && L.threat <= landThreat))) {
        op.landing = L; let cap = 0; const bySize = [...ground].sort((a, b) => SLOT[b.type] - SLOT[a.type]);
        for (const t of ships) { if (cap >= ground.reduce((n, u) => n + SLOT[u.type], 0)) break; t.op = op; op.transports.push(t); cap += CARGO; }
        // Sammelpunkt am Wasser: Schiffe fahren zum nächsten Ufer beim Sammelpunkt
        for (const t of op.transports) { const g = goalTiles([t], op.rally.x, op.rally.z).get(t); if (g) t.path = findPath(t, g[0], g[1]); }
        const free = new Map(op.transports.map(t => [t, CARGO]));
        for (const u of bySize) { const t = op.transports.find(t => free.get(t) >= SLOT[u.type]); if (t) { free.set(t, free.get(t) - SLOT[u.type]); u.board = t; u.path = null; } else if (!landOk) { u.wave = false; u.op = null; } }
        op.units = op.units.filter(u => u.op === op); return 'board';
      }
    }
    if (!landOk && !wantSea) noteWreckBlock(lead, op.target); // Fahrzeugwracks als Sperre? Dann einen Pionier zum Räumen schicken
    if (!landOk || wantSea) { for (const u of ground) { u.wave = false; u.op = null; } op.units = op.units.filter(u => u.op === op); }
    for (const u of ground) if (u.op === op) u.path = tactPath(u, op.target.x, op.target.z, undefined, undefined, tm);
    return 'go';
  }
  function nextTarget(op) {
    const alive = op.units.filter(u => u.alive); if (!alive.length) return;
    const c = alive.reduce((a, u) => (a.x += u.pos.x / alive.length, a.z += u.pos.z / alive.length, a), { x: 0, z: 0 });
    op.tm = threatMap(domOf(alive)); const t = pickTarget(alive, c, op.tm); if (!t) { if (op.dom === 'sea') op.done = true; return; }
    op.target = t; for (const u of alive) { u.attack = null; if (u.def.dom === 'ground') u.path = tactPath(u, t.x, t.z, undefined, undefined, op.tm); else if (u.def.dom === 'air') { u.anchor.set(t.x, 0, t.z); u.wps = []; } }
  }
  function targetDone(t) { if (t.ref) return !memory.seen.has(t.ref); if (t.derrick) return allied(id, memory.towers.get(t.derrick)); return false; }
  // Marsch im Verband: Schnelle warten auf die Langsamen, damit die Truppe geschlossen ankommt statt als Kette (nicht im Gefecht, nicht kurz vor dem Ziel, höchstens ~90 s je Auftrag)
  function marchTick(op, ground) {
    const set = ground.filter(u => u.alive && u.state !== 'cargo' && !u.def.arty);
    // Schwer angeschlagene Fahrzeuge verlassen den Verband und fahren heim (Pioniere reparieren dort), solange der Trupp groß genug bleibt
    const hq0 = units.find(u => u.team === id && u.type === 'hq' && u.alive);
    if (hq0 && op.plan !== 'defend' && op.units.length >= 5) for (const u of set) if (u.def.veh && u.hp < u.def.hp * 0.25 && op.units.length >= 5) {
      op.units = op.units.filter(x => x !== u); u.op = null; u.hold = false; u.attack = null; u.wave = false;
      const g = goalTiles([u], hq0.pos.x, hq0.pos.z).get(u); if (g) u.path = findPath(u, g[0], g[1]);
    }
    const set2 = set.filter(u => u.op === op); set.length = 0; set.push(...set2);
    if (set.length < 3 || !op.target || op.plan === 'strike' || op.plan === 'rush') { for (const u of set) u.hold = false; return; }
    const rem = u => Math.hypot(u.pos.x - op.target.x, u.pos.z - op.target.z);
    const rear = Math.max(...set.filter(u => !u.attack).map(rem), 0), gap = 7, near = 22;
    op.holdLeft ??= 90;
    let held = false;
    for (const u of set) {
      const r = rem(u), want = op.holdLeft > 0 && !u.attack && r > near && r < rear - gap;
      if (want) { if (!u.hold) { u.hold = true; u.path = null; } held = true; }
      else if (u.hold) { u.hold = false; u.path = null; }
    }
    if (held) op.holdLeft -= AI.think;
  }
  function opTick() {
    const hq = units.find(u => u.team === id && u.type === 'hq');
    for (const op of orders.ops) {
      op.units = op.units.filter(u => u.alive); const ground = op.units.filter(u => u.def.dom === 'ground'), air = op.units.filter(u => u.def.dom === 'air');
      if (!op.units.length) { noteFail(op); op.done = true; continue; }
      // Rückzug, wenn die Welle zu stark geschwächt ist
      const cutOff = op.dom === 'ground' && op.phase === 'go' && op.plan !== 'defend' && !op.transports.length && simTime - (op.lcT ?? -99) > 10 && ((op.lcT = simTime), (() => { const l = op.units.find(u => u.alive && u.def.dom === 'ground' && u.state !== 'cargo'); return !!l && !GL(); })()); // Kanal oder zerstörte Brücke kappt den Landweg (nach Wissen der KI)
      const stale = cutOff || op.phase === 'go' && op.dom !== 'air' && simTime - (op.lastProg ?? op.born) > 260; // kein Fortschritt: abbrechen und daraus lernen
      if (op.phase !== 'gather' && op.phase !== 'retreat' && (stale || (AI.retreat > 0 && forcePower(op.units) < op.start * AI.retreat))) {
        noteFail(op); op.phase = 'retreat'; op.t0 = simTime; for (const u of op.units) if (u.bomb) u.bomb = null;
        for (const u of op.units) { u.retreat = true; u.attack = null; u.board = null; if (u.def.dom === 'air') { if (u.home && u.home.alive) returnToBase(u); else if (hq) u.anchor.set(hq.pos.x, 0, hq.pos.z); } else if (hq && u.state !== 'cargo') { const g = u.def.dom === 'sea' ? goalTiles([u], hq.pos.x, hq.pos.z).get(u) : [hq.pos.x, hq.pos.z]; if (g) u.path = findPath(u, g[0], g[1]); } }
        for (const t of op.transports) if (t.alive) { t.autoUnload = false; if (hq) { const g = goalTiles([t], hq.pos.x, hq.pos.z).get(t); if (g) t.path = findPath(t, g[0], g[1]); t.retreatHome = true; } }
      }
      if (op.dom === 'air' && op.phase === 'go' && simTime - op.born > 200) { for (const u of op.units) if (u.home && u.home.alive) returnToBase(u); op.done = true; continue; }
      // Kriegsschiffe begleiten die Operation auf dem Wasser
      for (const u of op.units) if (u.def.dom === 'sea' && !u.attack && !(u.path && u.path.length)) {
        const goal = op.phase === 'retreat' ? hq?.pos : op.phase === 'gather' ? op.rally : (op.landing ? { x: op.landing.water[0], z: op.landing.water[1] } : op.target);
        if (goal && Math.hypot(u.pos.x - goal.x, u.pos.z - goal.z) > 7) { const g = goalTiles([u], goal.x, goal.z).get(u); if (g) u.path = findPath(u, g[0], g[1]); }
      }
      if (op.phase === 'gather') {
        const near = ground.filter(u => Math.hypot(u.pos.x - op.rally.x, u.pos.z - op.rally.z) < 6).length;
        for (const u of ground) if (!u.attack && !(u.path && u.path.length) && Math.hypot(u.pos.x - op.rally.x, u.pos.z - op.rally.z) > 4) u.path = findPath(u, op.rally.x, op.rally.z);
        if (near >= ground.length * 0.8 || simTime - op.t0 > 35) {
          if (op.fleet) { op.phase = 'fleetMove'; op.t0 = simTime; }
          else if (op.siege) { op.phase = 'siegeMove'; op.t0 = simTime; const gt = goalTiles(ground, op.siege.stage.x, op.siege.stage.z); for (const u of ground) { const g = gt.get(u); if (g) u.path = findPath(u, g[0], g[1]); } }
          else {
          op.tm = threatMap(domOf(op.units)); const t = op.fixed ? null : pickTarget(op.units, op.rally, op.tm); if (t) op.target = t;
          op.phase = planRoute(op); op.t0 = simTime; }
          for (const u of air) { u.anchor.set(op.target.x, 0, op.target.z); u.wps = []; }
        }
      } else if (op.phase === 'fleetMove') {
        const car = op.units.find(u => u.type === 'carrier' && u.alive);
        if (!car) fleetEnd(op); else if (Math.hypot(car.pos.x - op.fleet.station.x, car.pos.z - op.fleet.station.z) < 6 || simTime - op.t0 > 240) { op.phase = 'fleet'; op.t0 = simTime; op.sorties = 0; }
      } else if (op.phase === 'fleet') {
        const car = op.units.find(u => u.type === 'carrier' && u.alive), escorts = op.units.filter(u => u.alive && u.type !== 'carrier'), active = orders.ops.some(o => o.fleetOf === op && !o.done);
        if (!car || car.hp < car.def.hp * 0.4 || (!escorts.length && simTime - op.t0 > 30) || simTime - op.t0 > 420 || (op.sorties >= 4 && !active)) fleetEnd(op);
        else if (!active) { const planes = parkedAtCarrier(car); if (planes.length >= 2) { const T = pickTarget(planes, car.pos, threatMap('air')); if (T && T.type !== 'guess' && forcePower(planes) / (forcePower(planes) + (T.threat || 0) * 1.2 + 1) > 0.5 && launchOp(planes, { plan: 'air', target: T, fast: true })) { orders.ops[orders.ops.length - 1].fleetOf = op; op.sorties++; } } else if (!planes.length && simTime - op.t0 > 90) fleetEnd(op); }
      } else if (op.phase === 'siegeMove') {
        const arts = ground.filter(u => u.def.arty), st = op.siege.stage;
        if (!arts.length) siegeEnd(op);
        else {
          for (const u of ground) if (!u.attack && !(u.path && u.path.length) && Math.hypot(u.pos.x - st.x, u.pos.z - st.z) > 4) u.path = findPath(u, st.x, st.z);
          if (arts.filter(u => Math.hypot(u.pos.x - st.x, u.pos.z - st.z) < 5).length >= Math.ceil(arts.length * 0.7) || simTime - op.t0 > 140) { op.phase = 'siege'; op.siegeT = simTime; op.idle = 0; op.skip = new Set(); }
        }
      } else if (op.phase === 'siege') {
        const arts = ground.filter(u => u.def.arty);
        if (!arts.length || simTime - op.siegeT > 220 || siegeAssign(op, arts) === 0 && ++op.idle >= 2) siegeEnd(op);
      } else if (op.phase === 'board') {
        const waiting = ground.filter(u => u.board && u.board.alive);
        if (!waiting.length || simTime - op.t0 > 50) {
          for (const u of waiting) u.board = null;
          const ships = op.transports.filter(t => t.alive && cargoOf(t).length);
          if (!ships.length) { op.phase = 'go'; nextTarget(op); continue; }
          for (const t of ships) { t.path = findPath(t, op.landing.water[0], op.landing.water[1]); t.autoUnload = true; }
          for (const u of ground) if (u.state !== 'cargo') { u.path = tactPath(u, op.target.x, op.target.z, undefined, undefined, op.tm); if (!reached(u.path, op.target.x, op.target.z)) { u.wave = false; u.op = null; } }
          op.phase = 'sail'; op.t0 = simTime;
        }
      } else if (op.phase === 'sail') {
        const loaded = op.transports.filter(t => t.alive && cargoOf(t).length);
        if (!loaded.some(t => t.autoUnload) || simTime - op.t0 > 150) {
          for (const t of loaded) unload(t);
          for (const t of op.transports) if (t.alive) { t.op = null; t.autoUnload = false; const home = units.find(y => y.team === id && y.type === 'yard' && y.alive) || hq; if (home) { const g = goalTiles([t], home.pos.x, home.pos.z).get(t); if (g) t.path = findPath(t, g[0], g[1]); } }
          op.transports = []; op.phase = 'go';
          for (const u of op.units) if (u.def.dom === 'ground' && u.state !== 'cargo') u.path = tactPath(u, op.target.x, op.target.z, undefined, undefined, op.tm);
        }
      } else if (op.phase === 'go' && op.plan === 'defend') { defendGo(op, ground);
      } else if (op.phase === 'go') {
        if ((op.plan === 'strike' || op.plan === 'expand') && (simTime - op.born > (op.plan === 'expand' ? 300 : 120) || targetDone(op.target) || (!op.target.ref && op.units.some(u => Math.hypot(u.pos.x - op.target.x, u.pos.z - op.target.z) < 5)))) { if (targetDone(op.target)) op.taken++; op.done = true; }
        else if (targetDone(op.target)) { op.taken = (op.taken || 0) + 1; op.lastProg = simTime; nextTarget(op); } else if (op.target.type === 'guess' && op.units.some(u => Math.hypot(u.pos.x - op.target.x, u.pos.z - op.target.z) < 4)) nextTarget(op);
        marchTick(op, ground);
        for (const u of ground) if (!u.hold && !u.attack && !(u.path && u.path.length) && u.state !== 'cargo') { if (Math.hypot(u.pos.x - op.target.x, u.pos.z - op.target.z) > 3) u.path = findPath(u, op.target.x, op.target.z); else if (memory.visible.has(op.target.ref)) { u.attack = op.target.ref; u.repath = 0; } }
      } else if (op.phase === 'retreat') {
        if (simTime - op.t0 > 40 || !hq || op.units.every(u => u.def.dom === 'air' || Math.hypot(u.pos.x - hq.pos.x, u.pos.z - hq.pos.z) < 10)) op.done = true;
      }
    }
    for (const op of orders.ops) if (op.done) { finishOp(op); for (const u of op.units) { u.bomb = null; u.op = null; u.wave = false; u.retreat = false; u.hold = false; } for (const t of op.transports) { t.op = null; t.autoUnload = false; } }
    orders.ops = orders.ops.filter(o => !o.done);
  }
  // Aufklärung: Jet (bevorzugt) oder Trupp erkundet unbekannte oder lange nicht gesehene Gegenden nahe den möglichen Startplätzen
  function scoutTick() {
    // Späher: Platz 1 immer, Platz 2 zusätzlich solange mindestens 3 Bohrtürme unbekannt sind (andere Richtung)
    const follow = slot => { const s = orders[slot]; if (!(s && s.alive && s.scouting)) { if (s) orders[slot] = null; return false; }
      if (s.def.dom === 'air') { if (!(s.wps && s.wps.length) && Math.hypot(s.pos.x - s.anchor.x, s.pos.z - s.anchor.z) < 3) { s.scouting = false; if (s.home && s.home.alive) returnToBase(s); orders[slot] = null; return false; } }
      else { // streift der Späher einen Bohrturm, den er gerade einnimmt, bleibt er und wird zum Eroberer
        const dc = derricks.find(d => !d.water && d.claim && allied(id, d.claim) && !allied(id, d.owner) && hd(s, { pos: d.pos }) < 2.6);
        if (dc) { s.capt = dc; s.scouting = false; s.path = null; s.scoutWps = []; orders[slot] = null; return false; }
        if (!(s.path && s.path.length)) { if (s.scoutWps && s.scoutWps.length) { const w = s.scoutWps.shift(); s.path = findPath(s, w[0], w[1]); } else { s.scouting = false; orders[slot] = null; return false; } } }
      return true; };
    const a1 = follow('scout'), a2 = follow('scout2'), wantTwo = derricks.length - memory.towers.size >= 3 && simTime < 420 && AI.scout >= 1;
    if ((a1 && (a2 || !wantTwo))) return;
    const slot = a1 ? 'scout2' : 'scout';
    if (simTime < state.nextScout || AI.scout <= 0) return;
    const free = units.filter(u => u.team === id && u.alive && !u.op && !u.scouting && (u.type === 'plane' || (u.type === 'soldier' && !u.capt)) && u.state !== 'cargo' && !(u.def.dom === 'air' && u.state !== 'fly' && u.state !== 'parked'));
    const s = free.find(u => u.type === 'plane' && u.hp > u.def.hp * 0.7) || free.find(u => u.type === 'soldier'); if (!s) return;
    // Lagebild: Anzahl der Bohrtürme ist bekannt; solange welche unentdeckt sind, wird abwechselnd das Umland (Expansion) und der Gegner erkundet.
    // Bekannte Bohrtürme, deren Besitzer lange nicht geprüft wurde, werden bevorzugt wieder angeschaut.
    const hqS = units.find(u => u.team === id && u.type === 'hq' && u.alive) || s, missing = derricks.length - memory.towers.size;
    const home = missing > 0 && (state.scoutMode = !state.scoutMode), dcell = new Set(derricks.filter(d => memory.towers.has(d) && !allied(id, memory.towers.get(d))).map(d => icell(d.pos.x, d.pos.z)));
    const sk = tileAt(s.pos.x, s.pos.z), cells = [];
    for (let c = 0; c < memory.RC * memory.RC; c++) { const [x, z] = icenter(c); const k = tileAt(x, z); if (k < 0 || (TH[k] <= 0 && s.def.dom !== 'air')) continue;
      const age = memory.exploredAt[c] < 0 ? 400 : simTime - memory.exploredAt[c]; if (age < 45) continue;
      if (s.def.dom === 'ground' && !groundConnected(sk, k)) continue;
      const near = Math.min(...guesses.map(([gx, gz]) => Math.hypot(gx - x, gz - z))), own = Math.hypot(x - hqS.pos.x, z - hqS.pos.z);
      const o1 = orders.scout && orders.scout.alive && slot === 'scout2' ? orders.scout : null; cells.push({ x, z, score: age + (dcell.has(c) && age > 100 ? 150 : 0) - (home ? own * 1.6 : near * 2.2) - (o1 ? Math.max(0, 45 - Math.hypot(x - o1.pos.x, z - o1.pos.z)) * 4 : 0) + rnd() * 20 }); }
    if (!cells.length) { state.nextScout = simTime + 30; return; }
    cells.sort((a, b) => b.score - a.score); const pick = cells.slice(0, s.def.dom === 'air' ? 4 : 2);
    // Reihenfolge: jeweils nächstgelegenen Punkt anfliegen
    const route = []; let px = s.pos.x, pz = s.pos.z; while (pick.length) { let bi = 0, bd = 1e9; pick.forEach((c, i) => { const d = Math.hypot(c.x - px, c.z - pz); if (d < bd) { bd = d; bi = i; } }); const c = pick.splice(bi, 1)[0]; route.push([c.x, c.z]); px = c.x; pz = c.z; }
    s.scouting = true; orders[slot] = s; state.nextScout = simTime + (wantTwo && slot === 'scout' ? 4 : missing > 0 ? 28 : 70) / Math.max(0.2, AI.scout);
    if (s.def.dom === 'air') { if (s.state === 'parked') startTakeoff(s); s.attack = null; s.anchorUnit = null; s.anchor.set(route[0][0], 0, route[0][1]); s.wps = route.slice(1).map(([x, z]) => new THREE.Vector3(x, 0, z)); }
    else { s.scoutWps = route.slice(1); s.path = findPath(s, route[0][0], route[0][1]); s.attack = null; }
  }
  // Bekannte gegnerische Einheiten zählen und das Gegenstück bauen (Schere-Stein-Papier)
  function wantMix() {
    const k = { soldier: 0, tank: 0, aa: 0, plane: 0, destroyer: 0, cruiser: 0, speedboat: 0 }; for (const [, m] of memory.seen) if (k[m.type] !== undefined) k[m.type]++;
    const base = { ...(AI_CHARS[state.char] || AI_CHARS.balanced).mix }, tot = k.soldier + k.tank + k.aa + k.plane + k.destroyer + k.cruiser;
    const ctr = { tank: k.soldier + k.aa * 0.6, plane: k.tank + k.destroyer * 0.5 + k.cruiser * 0.5, // Zerstörer haben Flak: Jets allein sind kein gutes Mittel gegen Verbände
       aa: k.plane * 1.4, soldier: k.aa + k.tank * 0.15 }, cs = ctr.tank + ctr.plane + ctr.aa + ctr.soldier || 1;
    const c = Math.min(0.7, AI.counter * Math.min(1, tot / 4)), mix = {};
    // Charakter bleibt erkennbar, passt sich aber an den sichtbaren Gegner an
    for (const t in base) mix[t] = base[t] * (1 - c) + ctr[t] / cs * c;
    if (!GL() && !units.some(u => u.team === id && u.alive && u.type === 'factory')) { mix.soldier = (mix.soldier || 0) + (mix.tank || 0) + (mix.aa || 0); mix.tank = mix.aa = 0; } // ohne Panzerfabrik: Infanterie statt Fahrzeuge
    if (simTime - (state.shelledT ?? -999) < 150) mix.plane = (mix.plane || 0) + 0.2; // unter Artilleriebeschuss: Jets zum Aufspüren
    const mine = units.filter(u => u.team === id && u.alive && base[u.type] !== undefined), n = mine.length || 1, def = {};
    for (const t in base) def[t] = mix[t] - mine.filter(u => u.type === t).length / n;
    return { def, known: k };
  }
  // Gibt es im Baubereich einen Platz an der Küste für eine Werft?
  function nearSeaSpot(hq) { for (let r = 3; r <= ZONE; r++) for (let a = 0; a < 16; a++) { const x = hq.pos.x + Math.cos(a / 16 * 6.283) * r, z = hq.pos.z + Math.sin(a / 16 * 6.283) * r; if (nearSea(x, z)) return true; } return false; }
  function manageBase() {
    const mine = units.filter(u => u.team === id), has = t => mine.find(u => u.type === t && u.alive);
    const hq = has('hq'); if (!hq) return;
    scoutTick(); artyReact(hq);
    for (const t of mine) if (t.type === 'transport' && t.alive && !t.op && !(t.path && t.path.length) && cargoOf(t).length) unload(t);
    const fac = has('factory'), yard = has('yard'), car = has('carrier'), air = has('airfield');
    const { def, known } = wantMix(), P = AI_CHARS[state.char] || AI_CHARS.balanced;
    const navFoe = known.destroyer + 2 * known.cruiser + 0.5 * known.speedboat, navAlarm = !!state.shellSea && simTime - (state.hqShelledT ?? -999) < 150, nDesAll = mine.filter(u => u.type === 'destroyer' && u.alive).length, navWar = (navFoe >= 2 || navAlarm) && nDesAll < 2 && !!yard && yard.built >= 1; // Feindflotte vor der Tür, aber kaum eigene Kriegsschiffe
    // Seebedrohung (Kreuzer/Zerstörer in Sicht oder HQ beschossen): Werft zählt nur, solange sie lebt; sonst sind Jets der Konter (Kreuzer außer Reichweite aller Bodenwaffen)
    const seaThreat = (navFoe >= 2 || navAlarm) && AI.naval >= 0.9;
    if (yard) state.hadYard = true; else if (state.hadYard) { state.hadYard = false; state.yardLost = (state.yardLost || 0) + 1; state.yardLostT = simTime; }
    const yardOk = !!(yard && yard.built >= 1), airOk = !!(air && air.built >= 1), navSave = seaThreat && (yardOk ? nDesAll < 3 : mine.filter(u => u.type === 'plane' && u.alive).length < 3); // Öl für Zerstörer bzw. Jets/Flugplatz sparen: keine Soldaten/Panzer/Flak gegen Schiffe (queueUnit sperrt sie über state.navLock)
    if (!navSave) state.navLockT0 = undefined; else if (state.navLockT0 === undefined && simTime - (state.navLockEnd ?? -999) >= 150) state.navLockT0 = simTime;
    if (state.navLockT0 !== undefined && simTime - state.navLockT0 >= 150) { state.navLockT0 = undefined; state.navLockEnd = simTime; }
    state.navLock = state.navLockT0 !== undefined;
    const gIdle = mine.filter(u => u.alive && u.def.dom === 'ground' && !u.def.pion && !u.def.arty && u.def.speed && !u.op && !u.capt && u.state !== 'cargo').length, landLock = (!GL() && gIdle >= 8) || gIdle >= 14; state.landLock = landLock; // Inselkarte: Landarmee staut sich, weil nur wenige Transporter pendeln – dann keine weiteren Bodentruppen, sondern Transporter
    const yardDown = (state.yardLost || 0) >= 1 && simTime - (state.yardLostT ?? -999) < 240;
    if (seaThreat && !(yard && yard.built >= 1)) {
      const nPl = mine.filter(u => u.type === 'plane' && u.alive).length, wantPl = Math.min(6, 2 + Math.floor(navFoe));
      if (!air && state.oil >= 220) aiPlace('airfield');
      else if (air && air.built >= 1 && !air.queue.length && nPl < wantPl && state.oil >= 110) queueUnit(air, 'plane');
    }
    // Charaktere mit frühen Bauten (Außenposten, Bunker) sparen dafür Öl, statt alles in Truppen zu stecken
    const outs0 = mine.filter(u => u.type === 'outpost'), bunk0 = mine.filter(u => u.type === 'bunker' || u.type === 'cannon' || u.type === 'flak').length;
    // Sparen nur begrenzt: findet sich 70 s lang kein Platz, wird die Reserve freigegeben
    const cnt = outs0.length * 100 + bunk0;
    if (state.resCnt !== cnt) { state.resCnt = cnt; state.resT = simTime; }
    const resOn = simTime - Math.max(state.resT || 0, Math.max(P.outpostT || 0, P.bunkT || 0)) < 70;
    const sReserve = !resOn ? 0 : Math.max(P.outpostT && simTime > P.outpostT && outs0.length < (P.maxOutposts || 3) ? P.outpostOil : 0, P.bunkT && simTime > P.bunkT && bunk0 < (2 + outs0.length) * AI.defense ? P.bunkOil : 0);
    const planeFirst = P.airFirst && air && air.built >= 1 && def.plane > 0 ? 130 : 0; // Flieger-Charakter kauft zuerst Jets
    // Inselkarte: ohne Landweg liegt das Einkommen auf anderen Inseln/Wasser → Werft zuerst, Schnellboot als Späher, Transporter für Land-Bohrtürme
    const myRigs = derricks.filter(d => d.owner && allied(d.owner, id)).length, rigsOpen = derricks.length - memory.towers.size > 0 || derricks.some(d => memory.towers.has(d) && !(memory.towers.get(d) && allied(id, memory.towers.get(d))) && !(d.site >= 0 && memory.towers.get(d)));
    // Fundament für jeden Charakter: 1 Sicht (Bohrtürme finden), 2 Einkommen (mehr Bohrtürme als der Gegner), erst danach zählt die Vorliebe des Charakters; Schwierigkeit (`capture`) bestimmt, wie früh und wie entschlossen
    const incomeNeed = simTime > 10 / Math.max(0.3, AI.capture) && myRigs < Math.ceil(derricks.length / 2) + 1 && rigsOpen, expNeed = !GL() && incomeNeed;
    const nf = fails(), yardTime = expNeed ? 12 : derricks.some(d => d.water && memory.towers.has(d) && !(memory.towers.get(d) && allied(id, memory.towers.get(d)))) ? 30 : GL() && nf < 2 ? 90 - AI.naval * 30 : 40, coast = [hq, ...mine.filter(u => u.type === 'outpost' && u.alive && u.built >= 1)].find(b => nearSeaSpot(b)), wantYard = !yard && (fac || !GL()) && simTime > yardTime && !!coast && !(seaThreat && yardDown);
    if (!fac && GL() && (!P.airFirst || air) && state.oil >= 200) aiPlace('factory');
    else if (!air && !(expNeed && !yard && coast) && !(incomeNeed && simTime < 45) && (fac || !GL() || P.airFirst) && state.oil >= 220 + (simTime > 120 ? 0 : sReserve) && simTime > (P.airFirst ? 12 : GL() ? 50 : 10)) aiPlace('airfield');
    // Insel ohne Küstenbauplatz: Außenposten an die nächste Küste setzen, damit eine Werft möglich wird
    const rigSeaOpen = derricks.some(d => d.water && memory.towers.has(d) && !(d.owner && allied(d.owner, id)) && !(memory.towers.get(d) && allied(id, memory.towers.get(d))));
    if ((!GL() || rigSeaOpen || wantYard) && !yard && (!coast || state.noYardSite) && simTime > 30 && state.oil >= TYPES.outpost.cost && !mine.some(u => u.type === 'outpost' && u.alive && u.built < 1) && simTime > (state.coastT || 0)) {
      state.coastT = simTime + 30; const probe = { type: 'soldier', def: TYPES.soldier }; let best = null, bd = 1e9;
      for (let r = 6; r <= 30 && !best; r += 2) for (let a = 0; a < 24; a++) { const x = hq.pos.x + Math.cos(a / 24 * 6.283) * r, z = hq.pos.z + Math.sin(a / 24 * 6.283) * r, k = tileAt(x, z); if (k < 0 || !tileOk(probe, k) || !nearSea(x, z) || !groundConnected(k, tileAt(hq.pos.x, hq.pos.z))) continue; if (r < bd) { bd = r; best = [x, z]; } }
      if (best) aiPlace('outpost', best[0], best[1], 4); }
    if (wantYard && (fac || air || !GL()) && state.oil >= 250 && !aiPlace('yard', coast.pos.x, coast.pos.z, ZONE) && simTime > (state.yardScanT || 0)) { // Rastersuche über alle Stützpunkte: die 16 Richtungen der Ringsuche finden an engen Küsten oft keinen Platz
      state.yardScanT = simTime + 20; let site = null, sd = 1e9;
      for (const b of [hq, ...mine.filter(u => u.type === 'outpost' && u.alive && u.built >= 1)]) for (let dj = -ZONE; dj <= ZONE; dj++) for (let di = -ZONE; di <= ZONE; di++) { const d = Math.hypot(di, dj); if (d > ZONE || d >= sd) continue; const x = tc(ti(b.pos.x) + di), z = tc(ti(b.pos.z) + dj); if (!nearSea(x, z) || canPlace(id, 'yard', x, z)) continue; sd = d; site = [x, z]; }
      state.noYardSite = !site; if (site) { state.oil -= TYPES.yard.cost; placeBuilding(id, 'yard', site[0], site[1]); logBuy('yard'); } }
    const reserve = (expNeed || rigSeaOpen) && !yard && coast ? 260 : P.airFirst && !air ? 220 : !fac && GL() ? 200 : !air && !P.noReserve && simTime < 160 ? 220 : wantYard ? 250 : 0; // Sparen für den Flugplatz nur begrenzt: sonst liegt das Öl minutenlang brach
    const myInf = mine.filter(u => u.type === 'soldier').length, needBoat = !GL() && yard && yard.built >= 1 && !mine.some(u => u.type === 'transport' && u.alive) && myInf >= 2, boatRes = needBoat ? 150 : 0;
    const outs = mine.filter(u => u.type === 'outpost'), knownHq = [...memory.seen.entries()].find(([, m]) => m.type === 'hq')?.[1];
    const goal = knownHq || { x: guesses[0][0], z: guesses[0][1] };
    if ((fac || P.spam) && outs.length < (P.maxOutposts || 3) && outs.every(o => o.built >= 1) && state.oil >= (P.outpostOil || 320) && simTime > (P.outpostT || 120)) {
      const front = [hq, ...outs].reduce((a, o) => Math.hypot(o.pos.x - goal.x, o.pos.z - goal.z) < Math.hypot(a.pos.x - goal.x, a.pos.z - goal.z) ? o : a);
      const dx = goal.x - front.pos.x, dz = goal.z - front.pos.z, d = Math.hypot(dx, dz) || 1;
      if (d > 22) aiPlace('outpost', front.pos.x + dx / d * 13, front.pos.z + dz / d * 13, 4);
    }
    // Verteidigung nach Profil: Flak gegen bekannte Jets, Bunker Richtung Gegner
    const DEF = ['bunker', 'cannon', 'flak'], posts = mine.filter(u => DEF.includes(u.type)), myBunk = posts.length;
    const nOf = t => posts.filter(u => u.type === t || u.upTo === t).length, myFlak = nOf('flak'), myCannon = nOf('cannon');
    // Ausbau: MG-Bunker werden je nach gesehenem Gegner zu Flak (gegen Jets) oder Kanone (gegen Panzer)
    const plain = posts.find(u => u.type === 'bunker' && u.built >= 1 && !u.upTo);
    if (plain) {
      const needFlak = known.plane >= 2 && myFlak < Math.min(3, known.plane / 2 + 1) * AI.defense, needCan = (known.tank >= 2 || state.char === 'defense' || state.char === 'armor') && myCannon < Math.max(1, myBunk / 2);
      const to = needFlak ? 'flak' : needCan ? 'cannon' : null;
      if (to && state.oil >= TYPES[to].cost + sReserve && canKeep(id, to) && startUpgrade(plain, to)) state.oil -= TYPES[to].cost;
    }
    if (fac && simTime > (P.bunkT || 90) && myBunk < (2 + outs.length) * AI.defense && state.oil >= (P.bunkOil || 300)) { const o = [hq, ...outs][Math.floor(rnd() * (outs.length + 1))]; const dx = goal.x - o.pos.x, dz = goal.z - o.pos.z, d = Math.hypot(dx, dz) || 1; aiPlace('bunker', o.pos.x + dx / d * 5, o.pos.z + dz / d * 5, 4); }
    // Müßige Kriegsschiffe sichern Bohrinseln (frei oder gegnerisch), jede Insel nur von einem Schiff
    { const claimed = new Set(mine.map(m => m.capt).filter(Boolean)), enemyHqs = [...memory.seen.values()].filter(m => m.type === 'hq' && !allied(m.team, id));
      const unseen = derricks.length - memory.towers.size;
      for (const u of mine) { if (!u.alive || u.def.dom !== 'sea' || u.def.pion || u.type === 'carrier' || (u.type === 'transport' && (unseen <= 0 || cargoOf(u).length || u.retreatHome)) || u.op || u.resupply || u.attack || (u.path && u.path.length)) continue;
        if (u.capt && !allied(id, memory.towers.get(u.capt)) && hd(u, { pos: u.capt.pos }) < 4.5) continue;
        let best = null, bd = 1e9; for (const d of derricks) if (d.water && memory.towers.has(d) && !allied(id, memory.towers.get(d)) && !claimed.has(d) && !enemyHqs.some(m => Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 13)) { const dd = Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z); if (dd < bd) { bd = dd; best = d; } }
        if (best && u.type !== 'transport') { const pth = findPath(u, best.pos.x, best.pos.z); if (reached(pth, best.pos.x, best.pos.z, 5)) { u.path = pth; u.capt = best; claimed.add(best); continue; } }
        // nichts zu sichern: alte oder unerkundete Wasserflächen abfahren (Lagebild aktuell halten)
        if (simTime < (u.exploreT || 0) || AI.scout <= 0) continue; u.exploreT = simTime + 45 / AI.scout; let bc = null, bsc = -1e9;
        for (let c = 0; c < memory.RC * memory.RC; c++) { const [x, z] = icenter(c), k = tileAt(x, z); if (k < 0 || !tileOk(u, k)) continue; const age = memory.exploredAt[c] < 0 ? 400 : simTime - memory.exploredAt[c]; if (age < 60) continue;
          const sc = age - Math.hypot(x - u.pos.x, z - u.pos.z) * 2 - (enemyHqs.some(m => Math.hypot(m.x - x, m.z - z) < 14) ? 300 : 0) + rnd() * 20; if (sc > bsc) { bsc = sc; bc = [x, z]; } }
        if (bc) { const pth = findPath(u, bc[0], bc[1]); if (reached(pth, bc[0], bc[1], 4)) u.path = pth; } } }
    // Ausbreiten: bekannte freie Bohrtürme an Land besetzen – zu Fuß, sonst mit dem Transportschiff
    for (const u of mine) if (u.capt && u.def.dom === 'ground') {
      if (allied(id, u.capt.owner)) { u.capt = null; u.captTry = 0; continue; }
      // Angekommen, aber zu weit weg (Weg endet vor dem Turm, z. B. im Wald): näher ranlaufen, nach 2 Versuchen aufgeben und den Turm 90 s meiden
      if (!(u.path && u.path.length) && !u.board && u.state !== 'cargo') { if (hd(u, { pos: u.capt.pos }) <= 2.5) u.captTry = 0; else if ((u.captTry = (u.captTry || 0) + 1) <= 2) u.path = findPath(u, u.capt.pos.x, u.capt.pos.z); else { (state.badRig ||= new Map()).set(u.capt, simTime + 90); u.capt = null; u.captTry = 0; } }
    }
    if (simTime > 25 && simTime > (state.expandT || 0)) { state.expandT = simTime + 15;
      const eh = [...memory.seen.values()].filter(m => m.type === 'hq' && !allied(m.team, id));
      const tmX = threatMap('ground'), foeRig = d => !!memory.towers.get(d) && !allied(id, memory.towers.get(d)), thr = d => threatAt(tmX, d.pos.x, d.pos.z);
      const free = derricks.filter(d => !d.water && (state.badRig?.get(d) ?? 0) < simTime && memory.towers.has(d) && (!memory.towers.get(d) || (foeRig(d) && thr(d) < 1)) && !(d.site >= 0 && d.owner && !allied(d.owner, id) && memory.towers.has(d)) && !mine.some(u => u.alive && u.capt === d) && !orders.ops.some(o => o.target.derrick === d) && !eh.some(m => Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 13) && !(memory.towers.get(d) === undefined && guesses.some(([x, z]) => Math.hypot(x - d.pos.x, z - d.pos.z) < 15))).sort((a, b) => (foeRig(a) ? 1 : 0) + thr(a) * 2 + hd({ pos: a.pos }, hq) / 60 - ((foeRig(b) ? 1 : 0) + thr(b) * 2 + hd({ pos: b.pos }, hq) / 60)); // erst freie, dann die am schwächsten verteidigten gegnerischen Bohrtürme
      for (const d of free) {
        const idle = mine.filter(u => u.alive && u.type === 'soldier' && !u.op && !u.scouting && !u.capt && !u.board && u.state !== 'cargo' && !(u.path && u.path.length));
        if (idle.length < 2) break; idle.sort((a, b) => hd(a, { pos: d.pos }) - hd(b, { pos: d.pos }));
        const pth = findPath(idle[0], d.pos.x, d.pos.z);
        if (reached(pth, d.pos.x, d.pos.z, 3)) { idle[0].path = pth; idle[0].capt = d; if (foeRig(d)) { const p2 = findPath(idle[1], d.pos.x, d.pos.z); if (reached(p2, d.pos.x, d.pos.z, 3)) idle[1].path = p2; } continue; }
        if (units.some(t => t.team === id && t.alive && t.type === 'transport' && !t.op && !cargoOf(t).length) && idle.length >= 2) { launchOp(idle.slice(0, 2), { plan: 'expand', pref: 'sea', fast: true, target: { x: d.pos.x, z: d.pos.z, derrick: d, value: 34, type: 'derrick' } }); break; }
      } }
    // Pioniere: bauen (ab Normal), reparieren an der Basis, räumen Wracks im eigenen Gebiet, verminen Stellen mit vielen Verlusten (ab Schwer)
    { const pi = mine.filter(u => u.alive && u.def.pion && u.def.dom !== 'sea'), maxP = Math.max(AI.arty >= 3 ? 2 : AI.arty >= 2 ? 1 : 0, state.blockW && simTime - state.blockW.t < 150 ? 1 : 0);
      { const blk = state.blockW && simTime - state.blockW.t < 150; if (fac && fac.built >= 1 && (blk ? fac.queue.length < 2 : !fac.queue.length) && pi.length < maxP && (blk || simTime > 140) && state.oil >= TYPES.pioneer.cost + (blk ? 0 : 80 + boatRes) && canKeep(id, 'pioneer')) { if (blk && fac.queue.length) fac.queue.unshift(...[]); queueUnit(fac, 'pioneer'); } }
      const bases = mine.filter(b => b.alive && (b.type === 'hq' || b.type === 'outpost'));
      for (const p of pi) { if (p.state === 'cargo' || (p.jobs && p.jobs.length) || (p.path && p.path.length)) continue;
        const near = (x, z, r) => bases.some(b => Math.hypot(b.pos.x - x, b.pos.z - z) < r), tmG = threatMap('ground');
        const dmg = mine.filter(o => o.alive && o !== p && (o.def.veh || o.def.building) && o.built >= 1 && o.hp < o.def.hp * 0.7 && near(o.pos.x, o.pos.z, ZONE + 6) && threatAt(tmG, o.pos.x, o.pos.z) < 1).sort((a, b) => a.hp / a.def.hp - b.hp / b.def.hp)[0];
        if (dmg && hd(p, dmg) > PION.repairR) { const g = findTile(dmg.pos.x, dmg.pos.z, k => tileOk(p, k), 3, false); if (g) { p.path = findPath(p, g[0], g[1]); continue; } }
        if (dmg) continue;
        if (state.blockW && simTime - state.blockW.t < 150) { const bw = state.blockW.list.filter(w => clearable(w) && w.k >= 0 && WRECK[w.k] && threatAt(tmG, w.pos.x, w.pos.z) < 3).sort((a, b) => hd(p, a) - hd(p, b))[0];
          if (bw) { const i = ti(bw.pos.x), j = ti(bw.pos.z); p.jobs = [{ kind: 'clear', r: { i0: i - 3, i1: i + 3, j0: j - 3, j1: j + 3 } }]; continue; } }
        const w = wrecks.filter(w => clearable(w) && w.k >= 0 && near(w.pos.x, w.pos.z, ZONE + 8) && threatAt(tmG, w.pos.x, w.pos.z) < 1).sort((a, b) => hd(p, a) - hd(p, b))[0];
        if (w) { const i = ti(w.pos.x), j = ti(w.pos.z); p.jobs = [{ kind: 'clear', r: { i0: i - 2, i1: i + 2, j0: j - 2, j1: j + 2 } }]; continue; }
        if (AI.react >= 1 && teamCount(mines, id) < 6 && state.oil >= PION.mineCost + 150) { let best = null, bv = 1.5; for (let c = 0; c < lossMap.length; c++) if (lossMap[c] > bv) { const [x, z] = icenter(c); if (near(x, z, ZONE + 10) && !near(x, z, 4)) { bv = lossMap[c]; best = [x, z]; } }
          if (best) { const f = findTile(best[0] + (rnd() - 0.5) * 4, best[1] + (rnd() - 0.5) * 4, k => tileOk(p, k) && !mines.some(m => tileAt(m.x, m.z) === k), 4, false); if (f && threatAt(tmG, f[0], f[1]) < 1) { p.jobs = [{ kind: 'mine', x: f[0], z: f[1] }]; continue; } } }
        const home = bases[0]; if (home && hd(p, home) > 6) { const g = findTile(home.pos.x + 2, home.pos.z + 3, k => tileOk(p, k), 4, false); if (g) p.path = findPath(p, g[0], g[1]); } } }
    // Bergungsschiff legt Sonarbojen: bei gesehenem U-Boot, ab Schwer auch vorsorglich an den Zufahrten zum eigenen Hafen (zum Gegner hin zuerst)
    { if ([...memory.visible].some(f => f.alive && f.type === 'sub' && !allied(f.team, id))) state.subSeenT = simTime;
      const hot = state.subSeenT !== undefined && simTime - state.subSeenT < 300, cap = hot ? (AI.naval >= 0.9 ? 6 : 3) : AI.naval >= 0.9 ? 4 : 0, yd = has('yard');
      if (cap > 0 && yd && yd.built >= 1 && simTime > 120) for (const u of mine) {
        if (!u.alive || u.type !== 'salvage' || u.state === 'cargo' || (u.jobs && u.jobs.length) || (u.path && u.path.length) || u.op || u.resupply) continue;
        const own = buoys.filter(b => b.team === id).concat(mine.flatMap(m => (m.jobs || []).filter(j => j.buoy)));
        if (own.length >= cap || state.oil < PION.buoyCost + 90) continue;
        const gx = goal.x - yd.pos.x, gz = goal.z - yd.pos.z, ga = Math.atan2(gz, gx); let best = null, bs = -1e9;
        for (const R of [8, 13]) for (let i = 0; i < 12; i++) { const an = i * Math.PI / 6, x = yd.pos.x + Math.cos(an) * R, z = yd.pos.z + Math.sin(an) * R, k = tileAt(x, z); if (k < 0 || TH[k] > 0 || WD[k] < 2 || WRECK[k] || BRIDGE[k]) continue;
          if (own.some(b => Math.hypot((b.x ?? b.pos?.x) - x, (b.z ?? b.pos?.z) - z) < 5)) continue;
          const d = Math.abs(Math.atan2(Math.sin(an - ga), Math.cos(an - ga))); const sc = -d * 3 - R * 0.05 + rnd(); if (sc > bs) { bs = sc; best = [x, z]; } }
        if (best) { const pth = findPath(u, best[0], best[1]); if (reached(pth, best[0], best[1], 2)) u.jobs = [{ kind: 'mine', x: best[0], z: best[1], sea: true, buoy: true }]; } } }
    // Träger ohne Auftrag kehren zur Werft zurück
    { const yd = has('yard'); if (yd && yd.built >= 1) for (const u of mine) if (u.alive && u.type === 'carrier' && !u.op && !(u.path && u.path.length) && hd(u, yd) > 10) { const g = goalTiles([u], yd.pos.x, yd.pos.z).get(u); if (g) u.path = findPath(u, g[0], g[1]); } }
    // Nachschub: leere Fahrzeuge und Schiffe ohne Einsatz fahren zum nächsten Depot
    for (const u of mine) { const sp = SUPPLY[u.type]; if (!u.alive || !sp || u.resupply || u.state === 'cargo' || u.op || u.sup > sp.sup * 0.2) continue;
      const sea = u.def.dom === 'sea', dep = mine.filter(b => b.alive && b.built >= 1 && (sea ? b.type === 'yard' : ['hq', 'outpost', 'factory'].includes(b.type))).sort((a, b) => hd(u, a) - hd(u, b))[0];
      const p = dep && findTile(dep.pos.x, dep.pos.z, k => tileOk(u, k), 7, false); if (p) { u.resupply = true; u.attack = null; u.path = findPath(u, p[0], p[1]); } }
    // Jets: vollgetankte im Hangar starten, wenn sie zu einem laufenden Einsatz gehören oder Gegner nahe der Basis sind
    { const threat = [...memory.visible].some(f => f.alive && !allied(f.team, id) && Math.hypot(f.pos.x - hq.pos.x, f.pos.z - hq.pos.z) < 24);
      for (const p of mine) if (p.alive && p.type === 'plane' && p.state === 'parked' && p.fuel >= p.def.fuel * 0.95 && (p.op || threat))
        if (startTakeoff(p)) { if (p.op) p.anchor.set(p.op.target.x, 0, p.op.target.z); else p.anchor.set(hq.pos.x, 0, hq.pos.z); } }
    // Produktion nach Bedarf
    if (P.spam) for (const o of outs) if (o.built >= 1 && !o.queue.length && state.oil >= 90 + (fac ? 0 : 60) + (wantYard ? 250 : 0) + boatRes) queueUnit(o, 'soldier');
    // Infanterie ist kein Ölauffangbecken: Nicht-Spam-Charaktere halten höchstens so viele untätige Trupps, wie sie sinnvoll einsetzen können (Landkarte: Wellen; Insel: nur was Transporter tragen) – das Öl geht dann an den dringlichsten Bedarf
    const idleInf = mine.filter(u => u.alive && u.type === 'soldier' && !u.op && !u.capt && !u.scouting && u.state !== 'cargo').length, boats = mine.filter(u => u.type === 'transport' && u.alive).length;
    const infCap = P.spam || !GL() ? 99 : 3 + Math.round(AI.defense * 2), infOk = idleInf < infCap;
    state.need = !infOk ? `Infanterie-Grenze ${idleInf}/${infCap}: Öl für anderes` : needBoat ? 'Transporter (Infanterie wartet)' : wantYard ? 'Werft' : (!fac && GL()) ? 'Panzerfabrik' : (!air && !P.noReserve && simTime < 160) ? 'Flugplatz' : null;
    if (!hq.queue.length && !needBoat && !(navSave && myInf >= 2) && !(landLock && myInf >= 4) && ((incomeNeed && (yard || GL()) && myInf < 4 && state.oil >= 90) || (myInf < 2 + AI.defense + (incomeNeed ? 2 : 0) && state.oil >= 90 + reserve) || (P.spam && state.oil >= 90 + sReserve + (wantYard ? 250 : 0)) || (infOk && ((def.soldier > 0.05 && state.oil >= 90 + reserve) || state.oil > 450 + reserve)))) queueUnit(hq, 'soldier');
    if (fac && fac.built >= 1 && !fac.queue.length && !navSave && !landLock) { const myArty = mine.filter(u => u.type === 'arty' && u.alive).length, nTank = mine.filter(u => u.type === 'tank' && u.alive).length, fortK = (enemyProfile().bunker || 0) + (enemyProfile().cannon || 0) * 1.5 + (enemyProfile().flak || 0);
      if (AI.arty > 0 && myArty < AI.arty && simTime > 150 && nTank >= 3 + myArty * 3 && (fortK >= 2 || fails() >= 1 || state.char === 'armor' || state.char === 'defense') && rnd() < 0.5 && canKeep(id, 'arty') && state.oil >= TYPES.arty.cost + sReserve) queueUnit(fac, 'arty'); }
    if (fac && fac.built >= 1 && !fac.queue.length) { const myAa = mine.filter(u => u.type === 'aa' && u.alive).length, t = def.aa > def.tank && myAa < Math.max(2, Math.ceil(known.plane * 1.2) + 1) ? 'aa' : 'tank'; if (state.oil >= TYPES[t].cost + sReserve + ((wantYard || (rigSeaOpen && !yard && coast)) ? 250 : 0) + planeFirst + (!air && simTime > 50 && simTime < 160 && !P.noReserve ? 220 : 0)) queueUnit(fac, t); }
    const idleJets = mine.filter(u => u.type === 'plane' && u.alive && !u.op && u.state === 'parked').length, jetCap = (P.airFirst ? 4 : 2) + (simTime - (state.lastLaunchT ?? 0) < 120 ? 2 : 0) + (state.hqShelledT !== undefined && simTime - state.hqShelledT < 150 ? 2 : 0); // Jets, die nie eingesetzt werden, fressen nur Unterhalt
    if (air && air.built >= 1 && !air.queue.length && !mine.some(u => u.type === 'plane' && u.alive) && derricks.length - memory.towers.size >= 2 && state.oil >= 120 + boatRes) queueUnit(air, 'plane'); // Aufklärer
    else if (air && air.built >= 1 && !air.queue.length && !navWar && idleJets < jetCap && !(incomeNeed && simTime < 150 && state.oil < 400) && state.oil >= 120 + sReserve + boatRes + (wantYard && (!P.airFirst || expNeed) ? 250 : 0) && (def.plane > -0.05 || state.oil > 400)) queueUnit(air, 'plane');
    if (yard && yard.built >= 1 && !yard.queue.length) {
      const nTr = mine.filter(u => u.type === 'transport' && u.alive).length;
      const nDes = mine.filter(u => u.type === 'destroyer' && u.alive).length;
      const nSub = mine.filter(u => u.type === 'sub' && u.alive).length, nSalv = mine.filter(u => u.type === 'salvage' && u.alive).length, nCru = mine.filter(u => u.type === 'cruiser' && u.alive).length;
      const wantSalv = nSalv === 0 && nDes >= 2 && (AI.naval >= 0.9 || (state.subSeenT !== undefined && simTime - state.subSeenT < 300) || wrecks.some(w => w.kind === 'ship' && clearable(w) && Math.hypot(w.pos.x - hq.pos.x, w.pos.z - hq.pos.z) < 45)), wantCru = AI.naval > 0 && nDes >= 3 && nCru < 1 + (nf >= 2 ? 1 : 0) && canKeep(id, 'cruiser');
      const freeRig = derricks.some(d => d.water && memory.towers.has(d) && !allied(id, memory.towers.get(d)));
      const wantDes = 2 + Math.round(3 * AI.naval) + Math.ceil(navFoe) + (navAlarm ? 2 : 0) + (nf >= 2 ? 2 : 0);
      // Feindliche Flotte oder Beschuss vom Meer: zuerst eigene Kriegsschiffe (Zerstörer mit Flak und Kanone), ab drei Zerstörern ein Kreuzer
      const nSb = mine.filter(u => u.type === 'speedboat' && u.alive).length, waterFree = derricks.filter(d => d.water && memory.towers.has(d) && !(memory.towers.get(d) && allied(id, memory.towers.get(d))) && !(d.owner && allied(d.owner, id))).length, rigSea = waterFree > 0, t = (navFoe >= 2 || navAlarm) && nDes < wantDes ? 'destroyer' : (expNeed || rigSea) && nSb < (rigSea ? Math.min(2, waterFree) : 1) && canKeep(id, 'speedboat') ? 'speedboat' : needBoat || (landLock && nTr < Math.min(5, 2 + Math.floor(gIdle / 6))) ? 'transport' : (navFoe >= 3 || navAlarm) && nDes >= 3 && nCru < 2 && canKeep(id, 'cruiser') ? 'cruiser' : (navFoe >= 3 || (AI.naval >= 0.9 && nDes >= 3)) && nDes >= 2 && nSub < (navFoe >= 3 ? 2 : 1) && canKeep(id, 'sub') ? 'sub' : freeRig && nDes === 0 ? 'destroyer' : nTr < (GL() ? 1 + (nf >= 2 ? 1 : 0) : 2) && rnd() < AI.naval + (GL() ? 0 : 0.5) + (nf >= 2 ? 0.5 : 0) ? 'transport' : !car && state.oil >= 300 && rnd() < (Math.hypot(goal.x - hq.pos.x, goal.z - hq.pos.z) > 45 ? 0.7 : 0.4) ? 'carrier' : nDes < wantDes ? 'destroyer' : wantSalv ? 'salvage' : wantCru ? 'cruiser' : null;
      if (t && state.oil >= TYPES[t].cost + (t === 'cruiser' ? 150 : 0)) queueUnit(yard, t);
    }
    // Bergungsschiff: räumt Wracks in Küstennähe der Basis, sonst repariert es beschädigte Schiffe
    for (const p of mine) { if (!p.alive || !p.def.pion || p.def.dom !== 'sea' || p.state === 'cargo' || (p.jobs && p.jobs.length) || (p.path && p.path.length)) continue;
      const w = wrecks.filter(w => w.kind === 'ship' && clearable(w) && w.k >= 0 && Math.hypot(w.pos.x - hq.pos.x, w.pos.z - hq.pos.z) < 45).sort((a, b) => hd(p, a) - hd(p, b))[0];
      if (w) { const i = ti(w.pos.x), j = ti(w.pos.z); p.jobs = [{ kind: 'clear', r: { i0: i - 2, i1: i + 2, j0: j - 2, j1: j + 2 } }]; continue; }
      const dm = mine.filter(o => o.alive && o !== p && o.def.dom === 'sea' && o.built >= 1 && o.hp < o.def.hp * 0.7).sort((a, b) => a.hp / a.def.hp - b.hp / b.def.hp)[0];
      if (dm && hd(p, dm) > PION.repairR) { const g = findTile(dm.pos.x, dm.pos.z, k => tileOk(p, k), 3, false); if (g) p.path = findPath(p, g[0], g[1]); } }
    if (car && !car.queue.length && state.oil >= 120 && def.plane > -0.1) queueUnit(car, 'plane');
  }
  // Strategie prüfen: erkennbar schlechte Paarung oder erfolglose Linie führen zum Wechsel des Charakters
  const COUNTER = { tank: 'air', soldier: 'armor', aa: 'infantry', plane: 'defense' }, MAIN = { air: 'plane', armor: 'tank', infantry: 'soldier' }, BEATS = { plane: 'aa', tank: 'plane', soldier: 'tank' };
  function reviewStrategy() {
    if (simTime < 120) return;
    const { known } = wantMix(), enemyN = known.soldier + known.tank + known.aa + known.plane;
    const dom = ['soldier', 'tank', 'aa', 'plane'].reduce((a, t) => known[t] > known[a] ? t : a, 'soldier'), main = MAIN[state.char];
    let next = null; const nf = fails();
    if (nf >= 3 && state.char !== 'air' && known.aa < 2 && simTime - (state.failSwitchT ?? -999) > 400) { next = 'air'; state.failSwitchT = simTime; } // Landweg scheitert immer wieder: Luft und See
    else if (main && enemyN >= 4 && known[BEATS[main]] >= 3 && known[BEATS[main]] >= enemyN * 0.45) next = COUNTER[BEATS[main]] || 'balanced'; // Mein Schwerpunkt wird vom Gegner gekontert
    else if (state.lost >= 4 && state.lost > 1.8 * (state.kills + 1)) next = enemyN >= 4 ? COUNTER[dom] : 'defense'; // Verluste ohne Erfolg: Gegenstück zum Gegner oder erst sammeln
    else if (simTime - state.charSince > 240 && state.kills === 0 && state.lost === 0 && ['defense', 'scout'].includes(state.char)) next = ['armor', 'air', 'infantry'][Math.floor(Math.random() * 3)]; // keine Berührung: aktiver werden
    if (!next || next === state.char) return;
    state.char = next; state.charSince = simTime; state.lost = state.kills = 0; applyChar(); state.decisionT = Math.min(state.decisionT, 15);
  }
  // ---- Plan-Katalog: Landangriff, Landung, Jet-Schlag, Schiffe, Belagerung. Jeder Plan hat eine gelernte Erfolgsbewertung ----
  const planStat = n => ((state.plans ||= {})[n] ||= { avg: 0.5, n: 0, t: 0 });
  function enemyProfile() { const k = {}; for (const [, m] of memory.seen) if (!allied(m.team, id)) k[m.type] = (k[m.type] || 0) + 1; return k; }
  function finishOp(op) {
    if (op.fleetOf) op.fleetOf.taken = (op.fleetOf.taken || 0) + (op.taken || 0);
    if (!op.plan || op.recalled) return; // zurückgerufen (Heimatabwehr): kein Urteil über den Plan
    const alive = op.units.filter(u => u.alive), ret = op.start ? Math.min(1, forcePower(alive) / op.start) : 0;
    const score = Math.min(1.5, (op.taken || 0) * 0.45 + ret * 0.5 - 0.25 - (alive.length ? 0 : 0.1)), st = planStat(op.plan);
    st.avg = st.avg * 0.65 + score * 0.35; st.n++; st.t = simTime; const log = (state.planLog ||= []); log.push([Math.round(simTime), op.plan, +score.toFixed(2)]); if (log.length > 30) log.shift();
  }
  function landPlan(candidates, hq, nf) {
    if (candidates.length < 2) return false;
    const tm = threatMap('ground'), target = pickTarget(candidates, hq.pos, tm); if (!target) return false;
    const power = forcePower(candidates), threat = Math.max(0, target.threat || threatAt(tm, target.x, target.z));
    const odds = power / (power + threat * 1.2 + 1);
    const massReady = candidates.length >= Math.max(5, AI.waveMin + 1) && power >= 3.2 / Math.max(0.75, AI.tactics + 0.4);
    const gap = odds > (AI.tactics > 0.8 ? 0.48 : 0.58) && (target.value >= 42 || threat < 0.8);
    if (nf >= 2) { const land = candidates.filter(u => u.def.dom === 'ground'); if (land.length && !(massReady && odds > 0.7 && land.length >= 8) && !units.some(t => t.team === id && t.alive && t.type === 'transport' && !t.op)) return false; } // Landweg blockiert: ohne Schiffe nur noch riesige Wellen
    if (massReady && odds > 0.42) return launchOp(candidates, { plan: 'land' }); // auch große Wellen nur, wenn das Ziel zu knacken ist
    // Schnelle Vorstöße nutzen schwach verteidigte Ziele; keine lange Sammelphase.
    if (gap && power >= 1.1) {
      // Vorstöße bündeln: höhere Stufen schicken größere Trupps; nach Verlusten wird erst aufgefüllt, statt Einzelne zu opfern
      const want = 2 + Math.floor(AI.tactics * 2) + (AI.tactics > 0.8 ? 2 : 0) + (nf >= 1 ? 1 : 0);
      if (nf >= 1 && candidates.length < want && target.value < 60) return false;
      const raid = [...candidates].sort((a, b) => POWER(b.type) - POWER(a.type)).slice(0, Math.min(candidates.length, want));
      return launchOp(raid, { plan: 'land' });
    }
    // Bei mittlerer Stärke prüft die KI gelegentlich, ob ein begrenzter Angriff trägt.
    if (candidates.length >= 3 && odds > 0.68 && rnd() < 0.35 * AI.tactics) return launchOp(candidates.slice(0, Math.ceil(candidates.length * 0.6)), { plan: 'land' });
    return false;
  }
  const hqSeen = () => { for (const [f, m] of memory.seen) if (m.type === 'hq' && !allied(m.team, id)) return { x: m.x, z: m.z, ref: f }; return null; };
  function chooseStrategy() {
    if (state.hqShelledT !== undefined && simTime - state.hqShelledT < 30 && AI.react >= 0.6) return false; // Hauptquartier unter Beschuss: Kräfte zuerst für die Abwehr behalten
    const free = units.filter(u => u.team === id && u.alive && u.def.speed && !u.op && !u.scouting && !u.capt && !u.def.pion && !['carrier', 'transport'].includes(u.type) && u.state !== 'cargo');
    const keep = free.filter(u => u.type === 'soldier').slice(0, Math.ceil(1 + AI.defense));
    const ships = GL() || units.some(t => t.team === id && t.alive && t.type === 'transport' && !t.op);
    const candidates = free.filter(u => !keep.includes(u) && !u.def.arty && (ships || u.def.dom !== 'ground'));
    const hq0 = units.find(u => u.team === id && u.type === 'hq' && u.alive); if (!hq0) return false;
    const nf = fails(), ground = candidates.filter(u => u.def.dom === 'ground'), arty = free.filter(u => u.def.arty && u.hp > u.def.hp * 0.5);
    const airs = free.filter(u => u.def.dom === 'air' && u.hp > u.def.hp * 0.6 && (u.fuel ?? 99) > u.def.fuel * 0.6), seas = free.filter(u => u.def.dom === 'sea' && !u.resupply);
    const trans = units.filter(t => t.team === id && t.alive && t.type === 'transport' && !t.op && !cargoOf(t).length);
    const fleetCarrier = units.find(t => t.team === id && t.alive && t.type === 'carrier' && t.built >= 1 && !t.op);
    const plans = [
      { n: 'land', ok: candidates.length >= 2, run: () => landPlan(candidates, hq0, nf) },
      { n: 'amphib', ok: trans.length > 0 && ground.length >= 3, run: () => { let cap = trans.length * CARGO; const go = ground.filter(u => (cap -= SLOT[u.type] ?? 1) >= 0); return launchOp(go.length >= 3 ? go : ground.slice(0, 3), { plan: 'amphib', pref: 'sea' }); } },
      { n: 'air', ok: airs.length >= 2, run: () => { const tg = pickTarget(airs, hq0.pos, threatMap('air')), pw = forcePower(airs); return !!tg && pw / (pw + (tg.threat || 0) * 1.2 + 1) > 0.5 && launchOp(airs, { plan: 'air' }); } },
      { n: 'naval', ok: seas.length >= 1, run: () => !!pickTarget(seas, hq0.pos, threatMap('sea')) && launchOp(seas, { plan: 'naval' }) },
      { n: 'siege', ok: arty.length >= 1 && ground.length >= 3, run: () => siegeLaunch(arty, ground) },
      // Großer Schlag: lange kein Einsatz, aber Jets/Schiffe stehen herum → alles zugleich auf das bekannte gegnerische HQ (Flak und Kanonen werden so überlastet)
      { n: 'allin', ok: airs.length + seas.length >= 4 && simTime - (state.lastLaunchT ?? 0) > 150 && simTime > 300 && !!hqSeen(), run: () => { const m = hqSeen(), tg = { x: m.x, z: m.z, value: 100, type: 'hq', ref: m.ref }; let any = false;
          if (airs.length >= 3) any = !!launchOp(airs, { plan: 'air', target: tg, fast: true }) || any;
          if (seas.length >= 3) any = !!launchOp(seas, { plan: 'naval', target: tg }) || any; return any; } },
      { n: 'rush', ok: ground.length >= 10 && simTime - (state.lastLaunchT ?? 0) > 150, run: () => launchOp(ground, { plan: 'land' }) }, // Armee steht seit Minuten herum: trotz mäßiger Erfolgsaussicht geschlossen losschicken
      { n: 'fleet', ok: !!fleetCarrier && seas.length >= 1 && parkedAtCarrier(fleetCarrier).length >= 2, run: () => fleetLaunch(fleetCarrier, seas) }
    ].filter(p => p.ok);
    if (!plans.length) return false;
    // Gegnerprofil verschiebt die Gewichte: befestigter Gegner -> Belagerung, viel Flak -> weniger Jets, Schiffe beim Gegner -> weniger See
    const prof = enemyProfile(), flak = (prof.flak || 0) + (prof.aa || 0) * 0.5, fort = (prof.bunker || 0) + (prof.cannon || 0) * 1.5 + (prof.flak || 0), bias = (AI_CHARS[state.char] || AI_CHARS.balanced).plans || {};
    const mod = { land: fort >= 4 ? 0.8 : 1, air: flak >= 4 ? 0.5 : 1.2, siege: fort >= 2 ? 1.5 : 0.6, fleet: (prof.destroyer || 0) >= 2 ? 0.6 : 1.1, amphib: (prof.destroyer || 0) >= 2 ? 0.6 : 1.1, naval: (prof.destroyer || 0) >= 2 ? 0.6 : 1.1 };
    for (const p of plans) { const st = planStat(p.n); p.w = (bias[p.n] ?? 1) * (mod[p.n] ?? 1) * Math.exp(2.5 * (st.avg - 0.5)); if (p.n === 'allin' || p.n === 'rush') p.w *= 3; if (p.n === 'amphib' && state.landLock) p.w *= 3; }
    for (const n of Object.keys(state.plans || {})) { const st = state.plans[n]; st.avg += (0.5 - st.avg) * 0.05; } // alte Erfahrungen verblassen
    let pool = [...plans]; const order = [];
    if (rnd() < AI.explore) { while (pool.length) order.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]); }
    else while (pool.length) { let r = rnd() * pool.reduce((a, p) => a + p.w, 0), k = 0; while (k < pool.length - 1 && (r -= pool[k].w) > 0) k++; order.push(pool.splice(k, 1)[0]); }
    for (const p of order) if (p.run()) { state.lastPlan = p.n; return true; }
    return false;
  }
  // ---- Abwehr gegnerischer Artillerie: Einschläge erkennen, ausweichen, aufklären, zurückschlagen ----
  const shells = []; let spotter = null, spotUntil = 0, strikeAt = -99;
  function noteShell(x, z, dx = 0, dz = 0) { // dx, dz: Flugrichtung der Granate – daraus schließt die KI auf die Richtung des Schützen (nicht auf seinen Ort)
    if (!units.some(u => u.team === id && u.alive && Math.hypot(u.pos.x - x, u.pos.z - z) < 10)) return;
    const hq = units.find(u => u.team === id && u.type === 'hq' && u.alive); if (hq && Math.hypot(hq.pos.x - x, hq.pos.z - z) < 14) state.hqShelledT = simTime; // Alarm: das Hauptquartier wird beschossen
    shells.push({ x, z, dx, dz, t: simTime }); if (shells.length > 12) shells.shift(); state.shelledT = simTime;
  }
  function artyEstimate(hq) {
    const rec = shells.filter(sh => simTime - sh.t < 30); if (rec.length < 2) return null;
    const c = rec.reduce((a, sh) => (a.x += sh.x / rec.length, a.z += sh.z / rec.length, a), { x: 0, z: 0 });
    const g = [...memory.seen.values()].find(m => m.type === 'hq' && !allied(m.team, id)) || { x: guesses[0][0], z: guesses[0][1] };
    const mx = rec.reduce((a, sh) => a + (sh.dx || 0), 0), mz = rec.reduce((a, sh) => a + (sh.dz || 0), 0), ml = Math.hypot(mx, mz);
    if (ml > rec.length * 0.6) { const r = 17; return { x: c.x - mx / ml * r, z: c.z - mz / ml * r }; } // gleichmäßige Flugrichtung: Schütze liegt entgegen, etwa 17 Felder entfernt
    const dx = g.x - c.x, dz = g.z - c.z, d = Math.hypot(dx, dz) || 1, r = Math.min(TYPES.arty.range * 0.75, d * 0.6);
    return { x: c.x + dx / d * r, z: c.z + dz / d * r };
  }
  function artyReact(hq) {
    if (AI.react <= 0) return;
    const recent = shells.filter(sh => simTime - sh.t < 12), knownArty = [...memory.seen].filter(([, m]) => (m.type === 'arty' || m.type === 'cruiser') && simTime - m.t < 60);
    // 1) Ausweichen: Truppen im Einschlagbereich verlassen ihn, statt stehen zu bleiben
    for (const u of units) if (u.team === id && u.alive && !u.def.building && u.def.dom === 'ground' && u.state !== 'cargo' && !u.board && simTime > (u.dodgeT || 0)) {
      const sh = recent.find(q => Math.hypot(u.pos.x - q.x, u.pos.z - q.z) < 4.5); if (!sh) continue;
      const dx = u.pos.x - sh.x, dz = u.pos.z - sh.z, d = Math.hypot(dx, dz) || 1, p = findTile(sh.x + dx / d * 9, sh.z + dz / d * 9, k => tileOk(u, k), 5, false);
      if (p) { u.path = findPath(u, p[0], p[1]); u.dodgeT = simTime + 6; if (u.attack && u.attack.type !== 'hq') u.attack = null; }
    }
    if (AI.react < 0.6 || !hq) return;
    const est = artyEstimate(hq), foe = knownArty[0];
    if (est) { const ek = tileAt(est.x, est.z); state.shellSea = ek >= 0 && TH[ek] <= 0; } // kommt der Beschuss vom Wasser?
    // 2) Aufspüren: ein Jet überfliegt das vermutete Gebiet
    if (spotter && (!spotter.alive || simTime > spotUntil)) { if (spotter.alive) { spotter.scouting = false; if (spotter.home && spotter.home.alive) returnToBase(spotter); } spotter = null; }
    if (est && !foe && !spotter) {
      const j = units.find(u => u.team === id && u.alive && u.type === 'plane' && !u.op && !u.scouting && u.hp > u.def.hp * 0.6 && (u.fuel ?? 99) > u.def.fuel * 0.6 && (u.state === 'parked' || u.state === 'fly'));
      if (j) { if (j.state === 'parked') startTakeoff(j); j.scouting = true; j.attack = null; j.anchorUnit = null; j.wps = []; j.anchor.set(est.x, 0, est.z); spotter = j; spotUntil = simTime + 40; }
    }
    const alarm = state.hqShelledT !== undefined && simTime - state.hqShelledT < 45;
    // 3) Gegenschlag: gegen sichtbare Artillerie, sonst gegen das vermutete Gebiet (nur Schwer und höher)
    const tgt = foe ? { x: foe[1].x, z: foe[1].z, ref: foe[0], value: 90, type: foe[1].type } : (est && AI.react >= 1 && (memory.seen.size || alarm) ? { x: est.x, z: est.z, value: 60, type: 'guess' } : null);
    // Alarm (Hauptquartier beschossen): Gegenschlag früher, Artillerie als Gegenbatterie nachbauen, keine Fernangriffe, solange die Kräfte gebraucht werden
    if (alarm) { const fac = units.find(u => u.team === id && u.type === 'factory' && u.alive && u.built >= 1), myArty = units.filter(u => u.team === id && u.alive && u.def.arty).length;
      if (fac && !fac.queue.length && myArty < Math.max(1, AI.arty) && state.oil >= TYPES.arty.cost + 40 && canKeep(id, 'arty')) queueUnit(fac, 'arty'); }
    if (tgt && simTime - strikeAt > (alarm ? (state.shellSea ? 8 : 25) : 60) && !orders.ops.some(o => o.plan === 'strike')) {
      const tk = tileAt(tgt.x, tgt.z), wet = tk >= 0 && TH[tk] <= 0;
      const free = units.filter(u => u.team === id && u.alive && u.def.speed && !u.op && !u.scouting && !u.capt && !u.def.arty && !u.def.pion && u.state !== 'cargo' && !['carrier', 'transport'].includes(u.type) && !(u.type === 'soldier'));
      const airs = free.filter(u => u.def.dom === 'air' && u.hp > u.def.hp * 0.6 && (u.fuel ?? 99) > u.def.fuel * 0.5), tanks = free.filter(u => u.type === 'tank'), seas = free.filter(u => u.def.dom === 'sea' && u.def.range > 0 && !u.resupply);
      let did = false;
      // Jets zuerst: Artillerie und Schiffsgeschütze haben keine Flugabwehr
      const foeShips = [...memory.seen.values()].filter(m => (m.type === 'destroyer' || m.type === 'cruiser') && !allied(m.team, id) && Math.hypot(m.x - tgt.x, m.z - tgt.z) < 14 && simTime - m.t < 90).length, needAir = 2 + Math.min(2, foeShips); // Schiffsverband mit Flak: nicht mit zwei Jets hineinfliegen
      if (airs.length >= needAir && launchOp(airs.slice(0, Math.max(4, needAir)), { plan: 'strike', target: tgt, fast: true })) did = true;
      if (wet) { if (seas.length >= Math.max(2, Math.ceil(foeShips * 0.75)) && launchOp(seas.slice(0, 6), { plan: 'strike', target: tgt, fast: !!alarm })) did = true; } // Schütze auf dem Wasser: Kriegsschiffe sammeln sich und fahren geschlossen
      else if (tanks.length >= (alarm ? 3 : 4)) {
        // Zangenangriff: Hauptgruppe geradeaus, Flankengruppe von der Seite mit weniger Abwehr; beide sammeln sich vorher (kein Einzelschicken)
        const hq0 = units.find(u => u.team === id && u.type === 'hq' && u.alive), nMain = Math.ceil(tanks.length * 0.6), main = tanks.slice(0, nMain), flank = tanks.slice(nMain);
        did = launchOp(main, { plan: 'strike', target: tgt }) || did;
        if (flank.length >= 2 && hq0) {
          const hx = hq0.pos.x - tgt.x, hz = hq0.pos.z - tgt.z, hl = Math.hypot(hx, hz) || 1, px = -hz / hl, pz = hx / hl, tmG = threatMap('ground'); let best = null, bt = 1e9;
          for (const sg of [1, -1]) { const f = findTile(tgt.x + px * sg * 14, tgt.z + pz * sg * 14, k => tileOk(flank[0], k), 5, false); if (f) { const th = threatAt(tmG, f[0], f[1]); if (th < bt) { bt = th; best = f; } } }
          if (best) launchOp(flank, { plan: 'strike', target: { x: best[0], z: best[1], value: 60, type: 'guess' } });
        }
      }
      if (did) strikeAt = simTime;
    }
    // 4) Gegenfeuer: eigene freie Artillerie beschießt den vermuteten Standort
    for (const a of units) if (a.team === id && a.alive && a.def.arty && !a.op && AI.react >= 1) {
      if (a.bomb && a.bomb.until && simTime > a.bomb.until) a.bomb = null;
      const at = foe ? foe[1] : est; if (!at || a.bomb) continue; const d = Math.hypot(at.x - a.pos.x, at.z - a.pos.z);
      if (d >= TYPES.arty.minRange + 1 && d <= TYPES.arty.range - 1) { a.bomb = { x: at.x, z: at.z, until: simTime + 30 }; a.attack = null; }
    }
  }
  // ---- Trägerverband: Träger fährt mit Zerstörern auf Sichtweite zum Feind und startet dort Jet-Schläge (spart Flugstrecke und Sprit) ----
  const parkedAtCarrier = c => units.filter(p => p.alive && p.home === c && p.state === 'parked' && p.fuel >= p.def.fuel * 0.9 && p.hp > p.def.hp * 0.6);
  function fleetLaunch(car, seas) {
    const planes = parkedAtCarrier(car), tm = threatMap('air'), T = pickTarget(planes, car.pos, tm);
    if (!T || T.type === 'guess' || Math.hypot(T.x - car.pos.x, T.z - car.pos.z) < 40) return false;
    const pw = forcePower(planes); if (pw / (pw + (T.threat || 0) * 1.2 + 1) <= 0.5) return false; // gegen starke Flak lohnt kein Verband // nahe Ziele schafft der Flugplatz allein
    const sea = threatMap('sea'); let best = null, bs = 1e9;
    for (const r of [18, 22, 26]) {
      const dx = car.pos.x - T.x, dz = car.pos.z - T.z, d = Math.hypot(dx, dz) || 1, p = findTile(T.x + dx / d * r, T.z + dz / d * r, k => tileOk(car, k), 8, false); if (!p) continue;
      const th = threatAt(sea, p[0], p[1]); if (th >= bs) continue;
      const path = findPath(car, p[0], p[1]); if (!reached(path, p[0], p[1], 3) || path.length > Math.hypot(p[0] - car.pos.x, p[1] - car.pos.z) * 2.6 + 10) continue; bs = th; best = p;
    }
    if (!best) return false;
    return launchOp([car, ...seas.slice(0, 3)], { plan: 'fleet', fleet: { station: { x: best[0], z: best[1] } }, target: { x: best[0], z: best[1], type: 'stage', value: 0 }, fast: true });
  }
  function fleetEnd(op) {
    const home = units.find(y => y.team === id && y.type === 'yard' && y.alive) || units.find(y => y.team === id && y.type === 'hq' && y.alive);
    for (const u of op.units) if (u.alive && home) { const g = goalTiles([u], home.pos.x, home.pos.z).get(u); if (g) u.path = findPath(u, g[0], g[1]); }
    op.done = true;
  }
  // ---- Belagerung: Artillerie bezieht Stellung außerhalb der Reichweite, Begleiter schützen sie, dann werden bekannte Stellungen beschossen ----
  const SIEGE_PRI = { arty: 4, cannon: 3.5, bunker: 2.5, flak: 2.2, hq: 2, outpost: 1.6, factory: 1.2, airfield: 1.2, yard: 1.2 };
  function siegeLaunch(arty, ground) {
    const hq = units.find(u => u.team === id && u.type === 'hq' && u.alive); if (!hq) return false;
    const R = TYPES.arty.range, cands = [...memory.seen].filter(([, m]) => m.building && SIEGE_PRI[m.type]);
    if (!cands.length) return false;
    cands.sort((a, b) => (SIEGE_PRI[b[1].type] * 10 - Math.hypot(b[1].x - hq.pos.x, b[1].z - hq.pos.z) * 0.4) - (SIEGE_PRI[a[1].type] * 10 - Math.hypot(a[1].x - hq.pos.x, a[1].z - hq.pos.z) * 0.4));
    const lead = arty[0], D = R * 0.8;
    for (const [ref, m] of cands.slice(0, 4)) {
      const dx = hq.pos.x - m.x, dz = hq.pos.z - m.z, d = Math.hypot(dx, dz) || 1, px = m.x + dx / d * Math.min(D, d), pz = m.z + dz / d * Math.min(D, d);
      const p = findTile(px, pz, k => tileOk(lead, k), 7, false); if (!p) continue;
      if (Math.hypot(p[0] - m.x, p[1] - m.z) < TYPES.arty.minRange + 2) continue;
      const path = findPath(lead, p[0], p[1]); if (!reached(path, p[0], p[1], 3)) continue;
      const escorts = [...ground].sort((a, b) => POWER(b.type) - POWER(a.type)).slice(0, 6), force = [...arty.slice(0, 3), ...escorts];
      return launchOp(force, { plan: 'siege', siege: { stage: { x: p[0], z: p[1] }, ref }, target: { x: p[0], z: p[1], type: 'stage', value: 0 } });
    }
    return false;
  }
  // Ziele der Artillerie wählen: gefährliche Stellungen und sichtbare Truppenansammlungen, nie nahe eigener Begleiter; gibt die Zahl der Beschäftigten zurück
  function siegeAssign(op, arts) {
    const R = TYPES.arty.range, minR = TYPES.arty.minRange, escorts = op.units.filter(u => u.alive && !u.def.arty && u.def.dom !== 'air'), rec = new Map(); let busy = 0;
    for (const a of arts) {
      const b = a.bomb;
      if (b && b.ref) {
        if (!memory.seen.has(b.ref)) { op.taken++; op.lastProg = simTime; a.bomb = null; }
        else if (simTime - a.bombSince > (b.unit ? 20 : memory.visible.has(b.ref) ? 90 : 45)) { if (!b.unit) op.skip.add(b.ref); a.bomb = null; }
      }
      if (!a.bomb) {
        let best = null, bs = -1e9;
        for (const [ref, m] of memory.seen) {
          if (op.skip.has(ref) || m.type === 'plane' || m.type === 'transport') continue;
          const unit = !m.building; if (unit && !memory.visible.has(ref)) continue;
          const d = Math.hypot(m.x - a.pos.x, m.z - a.pos.z); if (d < minR + 1 || d > R - 1) continue;
          if (escorts.some(e => Math.hypot(e.pos.x - m.x, e.pos.z - m.z) < TYPES.arty.range * 0 + SHOT.arty.splash + 1.5)) continue;
          let pri = unit ? (m.type === 'arty' ? 4 : 1.5) : (SIEGE_PRI[m.type] || 1);
          if (unit) { const n = [...memory.seen.values()].filter(o => !o.building && Math.hypot(o.x - m.x, o.z - m.z) < 3).length; pri += Math.min(2, n * 0.5); if (n < 2 && m.type !== 'arty') continue; }
          const sc = pri * 10 - d * 0.3 - (rec.get(ref) || 0) * 8 + rnd(); if (sc > bs) { bs = sc; best = { ref, m, unit }; }
        }
        if (best) { a.bomb = { x: best.m.x, z: best.m.z, ref: best.ref, unit: best.unit }; a.bombSince = simTime; a.attack = null; a.path = null; }
      }
      if (a.bomb) { busy++; if (a.bomb.ref) rec.set(a.bomb.ref, (rec.get(a.bomb.ref) || 0) + 1); }
    }
    return busy;
  }
  // Belagerung beendet: Artillerie bleibt in Stellung (frei für den nächsten Plan), Begleiter ziehen als normale Landwelle weiter
  function siegeEnd(op) {
    for (const u of op.units) if (u.def.arty) { u.bomb = null; u.op = null; u.wave = false; u.group = null; }
    op.units = op.units.filter(u => u.op === op); op.siege = null; op.phase = 'go'; op.t0 = simTime; op.lastProg = simTime;
    if (op.units.length) nextTarget(op);
  }
  // ---- Verteidigung: Angriffe auf eigene Gebäude und Bohrtürme erkennen und mit passenden Truppen beantworten ----
  // Grundlage ist nur, was die KI sieht (memory.visible) bzw. dass eigene Gebäude getroffen werden. Abwehr hat Vorrang vor Angriffen.
  const DEF_VALUE = { hq: 100, factory: 70, airfield: 60, yard: 55, outpost: 50, derrick: 45, bunker: 25, cannon: 25, flak: 25 };
  const canHitT = (t, dom) => !!TYPES[t].range && TYPES[t].hits.includes(dom);
  // Kampfwert einer eigenen Einheit gegen eine bestimmte Gegnergruppe (Schere-Stein-Papier über MULT)
  function effVs(u, foes) {
    if (!foes.length) return 0; let m = 0;
    for (const f of foes) m += canHitT(u.type, f.def.dom) ? (MULT[u.type]?.[f.type] ?? 1) : 0;
    return POWER(u.type) * Math.max(0.1, u.hp / u.def.hp) * m / foes.length;
  }
  // Kampfwert der Gegnergruppe gegen das, was hier steht/kommt (grob: gegen Panzer bzw. gegen Jets)
  const foePower = foes => foes.reduce((s, f) => s + POWER(f.type) * Math.max(0.1, f.hp / f.def.hp), 0);
  function incidents() {
    const assets = [];
    for (const u of units) if (u.team === id && u.alive && u.def.building && DEF_VALUE[u.type]) assets.push({ x: u.pos.x, z: u.pos.z, r: 11, value: DEF_VALUE[u.type], type: u.type, key: 'b' + Math.round(u.pos.x) + ',' + Math.round(u.pos.z) });
    for (const d of derricks) { const own = allied(id, d.owner) || allied(id, d.claim), lost = (state.rigLost?.[derricks.indexOf(d)] ?? -999) > simTime - 150;
      if (!d.water && (own || lost)) assets.push({ x: d.pos.x, z: d.pos.z, r: 8, value: DEF_VALUE.derrick + (lost ? 10 : 0), type: 'derrick', derrick: d, key: 'd' + derricks.indexOf(d) }); }
    const foes = [...memory.visible].filter(f => f.alive && !allied(f.team, id) && !f.def.building && f.def.speed && f.state !== 'cargo' && (f.def.range > 0 || f.def.dom === 'ground'));
    const list = [];
    for (const a of assets) { const near = foes.filter(f => Math.hypot(f.pos.x - a.x, f.pos.z - a.z) < a.r); if (near.length) list.push({ ...a, foes: near }); }
    // nahe beieinanderliegende Vorfälle zusammenfassen (wertvollstes Objekt bleibt der Anker)
    list.sort((p, q) => q.value - p.value); const out = [];
    for (const I of list) { const o = out.find(J => Math.hypot(J.x - I.x, J.z - I.z) < 12); if (o) { for (const f of I.foes) if (!o.foes.includes(f)) o.foes.push(f); } else out.push(I); }
    return out;
  }
  // Wer kann helfen? Freie Kampfeinheiten, die den Ort erreichen (Boden: gleiches Landstück)
  function defenders(I) {
    const k = tileAt(I.x, I.z), airFoe = I.foes.some(f => f.def.dom === 'air');
    return units.filter(u => u.team === id && u.alive && u.def.speed && u.def.range > 0 && !u.def.arty && !u.def.pion && !u.op && !u.scouting && !u.resupply && u.state !== 'cargo' && !u.board
      && !(u.capt && u.type === 'soldier') && !['carrier', 'transport'].includes(u.type)
      && (u.def.dom === 'air' ? (u.state === 'parked' || u.state === 'fly') && (u.fuel ?? 99) > u.def.fuel * 0.5 && u.hp > u.def.hp * 0.5
        : u.def.dom === 'ground' ? groundConnected(tileAt(u.pos.x, u.pos.z), k) && Math.hypot(u.pos.x - I.x, u.pos.z - I.z) < 55
        : I.derrick ? false : Math.hypot(u.pos.x - I.x, u.pos.z - I.z) < 30) // Schiffe nur für nahe Küstenziele
      && (airFoe || u.def.dom !== 'air' || I.foes.some(f => canHitT(u.type, f.def.dom))));
  }
  function defenseTick(hq) {
    const inc = incidents(), seen = (state.incSeen ||= {}); state.incN = inc.length; state.incList = inc.map(I => [Math.round(I.x), Math.round(I.z), I.foes.length, I.type]);
    for (const k of Object.keys(seen)) if (!inc.some(I => I.key === k) && simTime - seen[k] > 30) delete seen[k];
    // Bohrturm-Verluste merken: was eben noch uns gehörte und jetzt dem Gegner, wird zurückgeholt
    const rl = (state.rigLost ||= {}), own = (state.rigOwn ||= {});
    derricks.forEach((d, i) => { const o = memory.towers.get(d); if (o && allied(id, o)) own[i] = 1; else if (own[i] && o && !allied(id, o)) { rl[i] = simTime; own[i] = 0; } else if (!o) own[i] = 0; });
    for (const I of inc) {
      seen[I.key] ??= simTime;
      const need = foePower(I.foes) * (1.15 + 0.35 * AI.tactics);
      // Was steht schon da? Eigene Stellungen in Reichweite und eine laufende Abwehr am selben Ort
      const local = units.filter(u => u.team === id && u.alive && u.def.building && u.def.range > 0 && u.built >= 1 && Math.hypot(u.pos.x - I.x, u.pos.z - I.z) < u.def.range + 3).reduce((s, u) => s + effVs(u, I.foes), 0) * 0.8;
      let op = orders.ops.find(o => o.plan === 'defend' && !o.done && Math.hypot(o.target.x - I.x, o.target.z - I.z) < 12);
      const have = local + (op ? op.units.filter(u => u.alive).reduce((s, u) => s + effVs(u, I.foes), 0) : 0);
      if (have >= need) continue;
      const cand = defenders(I).map(u => ({ u, e: effVs(u, I.foes), t: Math.hypot(u.pos.x - I.x, u.pos.z - I.z) / (u.def.speed || 1) })).filter(c => c.e > 0.05).sort((a, b) => b.e / (1 + b.t / 25) - a.e / (1 + a.t / 25));
      const pick = []; let sum = have;
      for (const c of cand) { if (sum >= need * 1.1 || pick.length >= 10) break; pick.push(c.u); sum += c.e; }
      // Aussichtslos und nicht lebenswichtig: niemanden opfern (Stellungen/Produktion regeln das)
      if (sum < need * 0.6 && I.value < 60 && !op) continue;
      // Hauptquartier oder Fabrik ernsthaft bedroht und zu wenig da: laufende Angriffe zurückrufen
      if (sum < need && I.value >= 70 && I.foes.length >= 3) for (const o of orders.ops) if (!o.recalled && ['land', 'rush', 'amphib', 'siege'].includes(o.plan) && (o.phase === 'gather' || o.phase === 'go') && !o.transports.length) {
        o.recalled = true; o.phase = 'retreat'; o.t0 = simTime; for (const u of o.units) if (u.alive && u.def.dom === 'ground') { u.retreat = true; u.attack = null; u.bomb = null; u.path = findPath(u, I.x, I.z); }
      }
      if (!pick.length) continue;
      if (op) { for (const u of pick) { if (u.state === 'parked') startTakeoff(u); u.op = op; u.wave = true; u.group = id + op.id; u.attack = null; if (u.def.dom === 'air') { u.anchor.set(I.x, 0, I.z); u.wps = []; } else u.path = findPath(u, I.x, I.z); op.units.push(u); } op.start += pick.reduce((s, u) => s + POWER(u.type), 0); }
      else if (launchOp(pick, { plan: 'defend', direct: true, fast: true, target: { x: I.x, z: I.z, type: 'defend', value: I.value, derrick: I.derrick } })) {
        const t = (state.tele ||= {}); t.defN = (t.defN || 0) + 1; t.defReact = (t.defReact || 0) + (simTime - seen[I.key]);
      }
    }
  }
  // Abwehr-Op: zu den Eindringlingen, kämpfen, danach den Bohrturm (falls verloren) zurückerobern; Ende, wenn es ruhig ist
  function defendGo(op, ground) {
    const t = op.target, foes = [...memory.visible].filter(f => f.alive && !allied(f.team, id) && !f.def.building && f.state !== 'cargo' && Math.hypot(f.pos.x - t.x, f.pos.z - t.z) < 14);
    if (foes.length) {
      op.quietT = undefined; op.lastProg = simTime;
      const c = foes.reduce((a, f) => (a.x += f.pos.x / foes.length, a.z += f.pos.z / foes.length, a), { x: 0, z: 0 });
      for (const u of ground) if (!u.attack && !(u.path && u.path.length) && Math.hypot(u.pos.x - c.x, u.pos.z - c.z) > 5) u.path = findPath(u, c.x, c.z);
      for (const u of op.units) if (u.def.dom === 'air') u.anchor.set(c.x, 0, c.z);
      return;
    }
    op.quietT ??= simTime;
    const d = t.derrick, retake = d && !allied(id, d.owner);
    if (retake) { op.lastProg = simTime; for (const u of ground) if (!(u.path && u.path.length) && hd(u, { pos: d.pos }) > 2.2) u.path = findPath(u, d.pos.x, d.pos.z); }
    if ((!retake && simTime - op.quietT > 8) || simTime - op.born > (retake ? 180 : 150)) { op.taken = (op.taken || 0) + (retake ? 0 : 1); op.done = true; for (const u of op.units) if (u.def.dom === 'air' && u.home && u.home.alive) returnToBase(u); }
  }
  // Messwerte je Partie (für Dev-Overlay und Regressionstest): brachliegendes Öl, untätige Armee, Bohrturm-Anteil, Abwehr-Reaktionszeit
  function teleTick() {
    const t = (state.tele ||= {}), dt = simTime - (t.at ?? simTime); t.at = simTime; if (dt <= 0) return;
    t.time = (t.time || 0) + dt;
    if (state.oil > 400) t.idleOil = (t.idleOil || 0) + dt;
    const army = units.filter(u => u.team === id && u.alive && u.def.speed && u.def.range > 0 && !u.def.building);
    t.armyT = (t.armyT || 0) + army.length * dt; t.idleArmyT = (t.idleArmyT || 0) + army.filter(u => !u.op && !u.scouting && !u.capt && !(u.path && u.path.length) && !u.attack).length * dt;
    t.rigT = (t.rigT || 0) + derricks.filter(d => allied(id, d.owner)).length / Math.max(1, derricks.length) * dt;
  }
  // Zusammenfassung für das Dev-Overlay
  function debug() {
    const t = state.tele || {}, pc = (a, b) => b ? Math.round(100 * (a || 0) / b) : 0;
    return { id, char: (AI_CHARS[state.char] || AI_CHARS.balanced).name, level: player.level, oil: Math.round(state.oil), lastPlan: state.lastPlan, need: state.need, buys: state.buyLog || [], inc: state.incList || [],
      ops: orders.ops.map(o => { const al = o.units.filter(u => u.alive), c = al.reduce((a, u) => (a.x += u.pos.x / al.length, a.z += u.pos.z / al.length, a), { x: 0, z: 0 }); return { plan: o.plan, phase: o.phase, n: al.length, x: c.x, z: c.z, tx: o.target.x, tz: o.target.z, ttype: o.target.type, pow: +forcePower(al).toFixed(1), thr: +(o.target.threat || 0).toFixed(1) }; }),
      tele: { idleOil: pc(t.idleOil, t.time), idleArmy: pc(t.idleArmyT, t.armyT), rigs: pc(t.rigT, t.time), defN: t.defN || 0, defReact: t.defN ? +(t.defReact / t.defN).toFixed(1) : null } };
  }
  function tick(dt, towers) {
    state.buildT -= dt; if ((state.reviewT -= dt) <= 0) { state.reviewT = 40; reviewStrategy(); }
    if (state.buildT <= 0) { state.buildT = AI.think; const hq = units.find(u => u.team === id && u.type === 'hq' && u.alive); if (hq) defenseTick(hq); manageBase(); opTick(); teleTick(); }
    state.decisionT = (state.decisionT ?? state.nextWave ?? AI.firstWave) - dt;
    if (state.decisionT <= 0) { chooseStrategy(); state.decisionT = Math.max(12, AI.waveGap * (0.65 + rnd() * 0.55)); }
  }
  function saveOrders(idx) {
    return { scout: idx.get(orders.scout), scout2: idx.get(orders.scout2), opId: orders.opId, ops: orders.ops.map(op => ({
      id: op.id, phase: op.phase, rally: op.rally, t0: op.t0, start: op.start, landing: op.landing,
      plan: op.plan, pref: op.pref, taken: op.taken, born: op.born, lastProg: op.lastProg, fixed: op.fixed, siegeT: op.siegeT, idle: op.idle, sorties: op.sorties, fleet: op.fleet, fleetOf: op.fleetOf ? op.fleetOf.id : null, failed: op.failed, recalled: op.recalled, quietT: op.quietT,
      siege: op.siege ? { stage: op.siege.stage, ref: idx.get(op.siege.ref) ?? -1 } : null,
      target: { ...op.target, ref: idx.get(op.target.ref), derrick: derricks.indexOf(op.target.derrick) },
      units: op.units.filter(u => idx.has(u)).map(u => idx.get(u)), transports: op.transports.filter(u => idx.has(u)).map(u => idx.get(u))
    })), lossMap: Array.from(lossMap, v => Math.round(v * 100) / 100), shells: shells.slice(-6) };
  }
  function restoreOrders(saved, list) {
    orders.opId = saved.opId; orders.scout = list[saved.scout];
    if (orders.scout) orders.scout.scouting = true;
    orders.scout2 = list[saved.scout2]; if (orders.scout2) orders.scout2.scouting = true;
    for (const data of saved.ops) {
      const op = { ...data, target: { ...data.target, ref: list[data.target.ref], derrick: derricks[data.target.derrick] },
        tm: threatMap(), units: data.units.map(i => list[i]), transports: data.transports.map(i => list[i]) };
      if (data.siege) op.siege = { stage: data.siege.stage, ref: list[data.siege.ref] }; else if (op.phase === 'siege' || op.phase === 'siegeMove') op.phase = 'go';
      op.skip = new Set(); op.taken ??= 0; op.born ??= simTime;
      op.dom = domOf(op.units.filter(Boolean));
      for (const u of [...op.units, ...op.transports]) u.op = op;
      orders.ops.push(op);
    }
    for (const op of orders.ops) if (op.fleetOf != null) op.fleetOf = orders.ops.find(o => o.id === op.fleetOf) || null;
    if (saved.lossMap && saved.lossMap.length === lossMap.length) { lossMap.set(saved.lossMap); lossVer++; }
    if (saved.shells) shells.push(...saved.shells);
  }
  return { state, tick, saveOrders, restoreOrders, applyChar, orders, noteLoss, noteShell, debug };
}
