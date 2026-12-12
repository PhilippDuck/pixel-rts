import { fbm, smooth } from './math.js';
// Wetter im Rush (v318): Sturm und Nebel mit Vorwarnung. Gilt für die ganze Karte und alle Seiten gleich.
// Ablauf: ruhig → Vorwarnung (WEATHER.warn s) → Wetter (WEATHER[art].dur s) → ruhig (Pause) → nächstes Wetter (abwechselnd).
// Nebel (seit v319) liegt nicht gleichmäßig auf der Karte, sondern zieht in treibenden Schwaden auf und löst sich fleckweise (fogAt).
// Logik im Simulationsschritt (step), Anzeige über render(realDt). G = Getter auf die Live-Werte von game.js.

export const WEATHER = {
  first: [90, 140], gap: [160, 240], warn: 15, chance: 0.6, // Spielsekunden (bei 1× doppelt so lang); chance: Anteil der Partien mit Wetter (seit v322 seltener)
  storm: { dur: 35, grounded: ['drone', 'heli', 'plane'], acc: 0.25, boat: 0.65 }, // leichte Flieger landen, schwere treffen schlechter, kleine Boote im Seegang langsamer
  // Nebel zieht in Schwaden auf (rise), liegt dicht und löst sich fleckweise wieder auf (fall); dur schließt beides ein.
  // sight/air: Sichtweite im dichten Nebel am Boden bzw. gegen Flieger (Radar und Raketeneinschlag sehen durch)
  fog: { dur: 60, rise: 22, fall: 22, sight: 3.5, air: 6, scale: 11, drift: [0.35, 0.18], hill: 2.4 },
  // Sandsturm (Wüste, seit v321): breite Sandwand zieht in dur Sekunden einmal längs über die Karte. Darin: Fahrzeuge langsamer
  // und nehmen Schaden (dmg Leben/s bei voller Dichte), Sicht wie im Nebel begrenzt. Infanterie und Flieger nur in der Sicht betroffen.
  sand: { dur: 75, width: 16, slow: 0.55, dmg: 1.4, sight: 4, air: 7, wobble: 5 },
  // Wirbelsturm (Grasland, seit v323): setzt an einem angekündigten Punkt auf und schlingert dur Sekunden übers Feld.
  // Kern r: Schaden (dmg Leben/s, Flieger air), leichte Einheiten (fling) fliegen ein Stück weg. Truppen in flee Feldern weichen von selbst aus.
  tornado: { dur: 38, speed: 1.1, turn: 0.9, r: 3, core: 1.4, dmg: 30, air: 45, flee: 6, fleeSpeed: 0.75, fling: ['soldier', 'atinf', 'sniper', 'pioneer', 'medtruck'], flingDist: [3, 5], keepOut: 9 },
};
// Welche Wetterarten je Landschaft ausgelost werden
export const WEATHER_KINDS = { desert: ['sand'], grassland: ['storm', 'fog', 'tornado'], default: ['storm', 'fog'] };
export const WEATHER_NAME = { storm: 'Sturm', fog: 'Nebel', sand: 'Sandsturm', tornado: 'Wirbelsturm' };
const SMALL_BOAT = new Set(['speedboat', 'transport', 'lander']);

// Reine Ablaufsteuerung (ohne DOM, testbar)
export function weatherPlan(now, rnd, last = null, kinds = WEATHER_KINDS.default) {
  const pool = kinds.length > 1 ? kinds.filter(k => k !== last) : kinds, kind = pool[Math.floor(rnd() * pool.length)];
  const [a, b] = last ? WEATHER.gap : WEATHER.first; const at = now + a + rnd() * (b - a);
  return { kind, phase: 'idle', warnAt: at, onAt: at + WEATHER.warn, offAt: at + WEATHER.warn + WEATHER[kind].dur, seed: Math.floor(rnd() * 1e4), dir: rnd() < 0.5 ? 1 : -1 };
}
// Nebeldecke 0…1: wächst nach dem Aufziehen, bleibt, schwindet vor dem Ende
export function fogCover(w, now) {
  if (!w || w.kind !== 'fog' || now < w.onAt || now >= w.offAt) return 0;
  const F = WEATHER.fog; return Math.max(0, Math.min(1, (now - w.onAt) / F.rise, (w.offAt - now) / F.fall));
}
// Nebeldichte an einem Ort: Rauschfeld, das mit dem Wind treibt; je höher die Decke, desto mehr Flecken sind zu (Schwaden)
export function fogAt(w, now, x, z, ground = 0) {
  const c = fogCover(w, now); if (c <= 0) return 0;
  const F = WEATHER.fog, n = fbm((x - F.drift[0] * now) / F.scale + (w.seed || 0) * 0.37, (z - F.drift[1] * now) / F.scale + (w.seed || 0) * 0.71);
  const u = 1 / (1 + Math.exp(-(n - 0.5) / 0.075)), th = 1.08 - c * 1.16, m = smooth(th - 0.08, th + 0.08, u); // u ≈ gleichverteilt: Anteil der Schwaden wächst etwa wie die Decke; c = 1: überall dicht
  return m * Math.max(0, Math.min(1, 1.25 - ground / F.hill)); // auf Hügeln dünner
}
// Sandsturm: Dichte 0…1 an einem Ort. ext = { x0, x1, z0, z1 } (Kartenrand in Weltkoordinaten); die Wand zieht längs der langen Achse
export function sandAt(w, now, x, z, ext) {
  if (!w || w.kind !== 'sand' || now < w.onAt || now >= w.offAt || !ext) return 0;
  const S = WEATHER.sand, alongX = ext.x1 - ext.x0 >= ext.z1 - ext.z0, a0 = alongX ? ext.x0 : ext.z0, a1 = alongX ? ext.x1 : ext.z1, len = a1 - a0;
  const k = (now - w.onAt) / S.dur, start = w.dir > 0 ? a0 - S.width : a1 + S.width, c = start + w.dir * k * (len + 2 * S.width);
  const p = alongX ? x : z, q = alongX ? z : x, wob = (fbm(q / 9 + (w.seed || 0) * 0.3, now * 0.04) - 0.5) * 2 * S.wobble; // ausgefranste, wandernde Front
  const d = Math.abs(p - c + wob), edge = smooth(S.width / 2 + 3, S.width / 2 - 3, d);
  return edge * (0.75 + 0.25 * fbm((x + w.dir * now * 2) / 5, z / 5)); // Böen: dichter und lichter
}
export function weatherPhase(w, now) { return !w ? 'idle' : now >= w.offAt ? 'over' : now >= w.onAt ? 'on' : now >= w.warnAt ? 'warn' : 'idle'; }

export function createWeather(G) {
  let W = null, shown = { kind: null, phase: null, key: '' }, fxK = 0;
  const active = kind => !!W && W.phase === 'on' && (!kind || W.kind === kind);
  const biomeKinds = () => WEATHER_KINDS[G.biome?.()] || WEATHER_KINDS.default;
  // allow: in der Karriere freigeschaltete Wetterarten (null = alle des Bioms); bleibt im Wetterzustand, damit Folgewetter und Spielstände sie behalten
  const kinds = (allow = W?.allow) => { const b = biomeKinds(), k = allow ? b.filter(x => allow.includes(x)) : b; return k.length ? k : null; };
  function place(w) { // Wirbelsturm: Aufsetzpunkt auf Land, nicht zu nah an einem HQ; Richtung zufällig
    if (w?.kind !== 'tornado') return w; const ext = G.extent(), T = WEATHER.tornado;
    for (let i = 0; i < 60; i++) { const x = ext.x0 + 6 + G.rnd() * (ext.x1 - ext.x0 - 12), z = ext.z0 + 4 + G.rnd() * (ext.z1 - ext.z0 - 8);
      if (G.isLand?.(x, z) === false || (G.hqs?.() || []).some(h => Math.hypot(h.pos.x - x, h.pos.z - z) < T.keepOut)) continue; w.x = x; w.z = z; break; }
    if (w.x == null) { w.x = (ext.x0 + ext.x1) / 2; w.z = (ext.z0 + ext.z1) / 2; } w.h = G.rnd() * Math.PI * 2; return w;
  }
  const plan = (last, allow = W?.allow ?? null, force = null) => { const k = force ? [force] : kinds(allow); if (!k) return { kind: null, none: true, phase: 'idle', allow }; const w = place(weatherPlan(G.simTime, G.rnd, last, k)); w.allow = allow; return w; };
  // Neue Partie. opts.allow: freigeschaltete Arten, opts.seen: schon eingeführte, opts.intro: neue Art darf eingeführt werden.
  // Ist eine freigeschaltete, noch nie erlebte Art im Biom möglich, kommt sie sicher (Einführung); sonst mit WEATHER.chance. Gibt die eingeführte Art zurück.
  function start(opts = {}) {
    const allow = opts.allow ?? null, avail = kinds(allow) || [], fresh = opts.intro === false ? [] : avail.filter(k => !(opts.seen || []).includes(k));
    if (fresh.length) { W = plan(null, allow, fresh[0]); return fresh[0]; }
    W = avail.length && G.rnd() < WEATHER.chance ? plan(null, allow) : { kind: null, none: true, phase: 'idle', allow }; // none: diese Partie bleibt ohne Wetter
    return null;
  }
  function reset() { W = null; G.$('weatherFx')?.classList.remove('storm', 'fog', 'on'); const el = G.$('rushWeather'); if (el) el.hidden = true; fxK = 0; }
  function announce(phase) {
    const n = WEATHER_NAME[W.kind];
    const T = { storm: [`Sturm zieht auf: in ${Math.round(WEATHER.warn * 2)} s müssen leichte Flieger landen`, 'Sturm: Drohnen, Hubschrauber und Jagdbomber bleiben am Boden', 'Sturm vorbei: alle Flieger starten wieder'],
      fog: [`Nebel zieht auf: in ${Math.round(WEATHER.warn * 2)} s kommen die ersten Schwaden`, 'Nebel zieht in Schwaden auf: Sicht darin stark eingeschränkt (Radar sieht durch)', 'Nebel hat sich verzogen'],
      tornado: [`Wirbelsturm! In ${Math.round(WEATHER.warn * 2)} s setzt er an der Markierung auf`, 'Wirbelsturm: Truppen weichen ihm aus – wer zu nah ist, wird herumgewirbelt', 'Der Wirbelsturm hat sich aufgelöst'],
      sand: [`Sandsturm im Anmarsch: in ${Math.round(WEATHER.warn * 2)} s zieht er über die Karte`, 'Sandsturm: darin sind Fahrzeuge langsam, nehmen Schaden und sehen wenig', 'Sandsturm hat die Karte verlassen'] }[W.kind];
    if (phase === 'warn') { G.toast(T[0], 'select'); G.hint?.(W.kind); }
    else if (phase === 'on') G.toast(T[1], 'lost');
    else if (phase === 'over') G.toast(T[2], 'ready');
  }
  function step(dt = 0) { // dt: Länge des Simulationsschritts (Spielzeit)
    if (!W) return;
    const ph = weatherPhase(W, G.simTime);
    if (W.kind === 'fog' && ph === 'on' && !W.lifting && G.simTime >= W.offAt - WEATHER.fog.fall) { W.lifting = true; G.toast('Nebel lichtet sich langsam', 'ready'); }
    if (ph !== W.phase) { W.phase = ph; announce(ph); if (ph === 'over') { const last = W.kind; W = plan(last); } }
    if (active('tornado')) twister(dt); flingStep(dt);
    if (active('sand')) for (const u of G.units) { // Sand schleift Fahrzeuge ab (Schaden je Dichte)
      if (!u.alive || !u.def.veh || u.def.building || u.def.dom !== 'ground' || G.stowed?.(u)) continue; const m = sand(u.pos.x, u.pos.z); if (m < 0.2) continue;
      u.hp -= WEATHER.sand.dmg * m * dt; u.sanded = G.simTime; G.updateMembers?.(u); if (u.hp <= 0) G.kill(u);
    }
    if (active('storm')) for (const u of G.units) if (u.alive && grounded(u) && u.state && u.state !== 'parked' && u.state !== 'rtb' && u.state !== 'final' && u.state !== 'cargo') G.returnToBase(u); // leichte Flieger kehren um
  }
  // ---------- Wirbelsturm ----------
  function twister(dt) {
    const T = WEATHER.tornado, ext = G.extent(); if (dt <= 0) return;
    // Bahn: schlingert, prallt am Kartenrand ab, meidet Wasser nicht (er zieht auch übers Meer)
    W.h += (G.rnd() - 0.5) * 2 * T.turn * dt * 2; let nx = W.x + Math.sin(W.h) * T.speed * dt, nz = W.z + Math.cos(W.h) * T.speed * dt;
    if (nx < ext.x0 + 3 || nx > ext.x1 - 3) { W.h = -W.h; nx = W.x; } if (nz < ext.z0 + 3 || nz > ext.z1 - 3) { W.h = Math.PI - W.h; nz = W.z; } W.x = nx; W.z = nz;
    for (const u of G.units) {
      if (!u.alive || u.def.building || u.type === 'hq' || G.stowed?.(u)) continue;
      const dx = u.pos.x - W.x, dz = u.pos.z - W.z, d = Math.hypot(dx, dz) || 0.01;
      if (u.fling) continue; // fliegt gerade (Bewegung über flingStep)
      if (u.def.dom === 'air') { if (d < T.r + 1 && u.state && u.state !== 'parked') { u.hp -= T.air * dt; if (u.hp <= 0) G.kill(u); } continue; }
      if (d < T.r) { u.hp -= T.dmg * (1 - 0.6 * d / T.r) * dt; G.updateMembers?.(u); if (u.hp <= 0) { G.kill(u); continue; }
        if (d < T.core + 0.6 && T.fling.includes(u.type) && !u.afloat) { const a = Math.atan2(dx, dz) + 1.2, L = T.flingDist[0] + G.rnd() * (T.flingDist[1] - T.flingDist[0]), to = G.landing?.(u, u.pos.x + Math.sin(a) * L, u.pos.z + Math.cos(a) * L);
          if (to) { u.fling = { x0: u.pos.x, z0: u.pos.z, x1: to[0], z1: to[1], t: 0, dur: 1.1 }; u.path = null; continue; } } }
      if (d < T.flee && u.def.speed && !u.afloat) { const step = T.fleeSpeed * dt * (1 - d / T.flee + 0.3), x = u.pos.x + dx / d * step, z = u.pos.z + dz / d * step; // ausweichen
        if (G.canStand?.(u, x, z) !== false) { u.pos.x = x; u.pos.z = z; } }
    }
  }
  // Herumgewirbelte Einheiten: Bogen durch die Luft, Landung auf freiem Feld (im Schritt nach updateUnits)
  function flingStep(dt) {
    for (const u of G.units) { const f = u.fling; if (!f) continue; if (!u.alive) { u.fling = null; continue; }
      f.t += dt / f.dur; const k = Math.min(1, f.t); u.pos.x = f.x0 + (f.x1 - f.x0) * k; u.pos.z = f.z0 + (f.z1 - f.z0) * k; u.pos.y = G.groundAt(u.pos.x, u.pos.z) + Math.sin(k * Math.PI) * 2.6; u.heading = (u.heading || 0) + dt * 12; u.path = null;
      if (k >= 1) { u.fling = null; u.pos.y = G.groundAt(u.pos.x, u.pos.z); u.hp -= 12; G.updateMembers?.(u); if (u.hp <= 0) G.kill(u); } }
  }
  const tornadoAt = () => W?.kind === 'tornado' && (W.phase === 'warn' || W.phase === 'on') ? { x: W.x, z: W.z, on: W.phase === 'on', t: G.simTime - W.onAt, left: W.offAt - G.simTime } : null;
  // ---------- Wirkung (von game.js abgefragt) ----------
  const grounded = u => active('storm') && WEATHER.storm.grounded.includes(u.type);
  const accPenalty = u => active('storm') && u.def?.dom === 'air' ? WEATHER.storm.acc : 0;
  const sand = (x, z) => sandAt(W, G.simTime, x, z, G.extent?.());
  const speedK = u => active('sand') && u.def?.veh && u.def.dom === 'ground' ? 1 - (1 - WEATHER.sand.slow) * Math.min(1, sand(u.pos.x, u.pos.z) * 1.3) : active('storm') && u.def?.dom === 'sea' && (SMALL_BOAT.has(u.type) || (u.def.hp || 0) < 300) ? WEATHER.storm.boat : active('storm') && u.afloat ? WEATHER.storm.boat : 1;
  // Nebel: Augen begrenzen (außer clear: Radar, Raketeneinschlag)
  const mist = (x, z) => W?.kind === 'sand' ? sand(x, z) : fogAt(W, G.simTime, x, z, G.groundAt ? G.groundAt(x, z) : 0); // Nebel oder Sand: Dichte am Ort
  const veiled = () => active('fog') || active('sand'), VEIL = () => W?.kind === 'sand' ? WEATHER.sand : WEATHER.fog;
  function eyes(list) {
    if (!veiled()) return list; const F = VEIL();
    for (const e of list) if (!e.clear) { const m = mist(e.pos.x, e.pos.z); if (m <= 0) continue; const air = e.airRange ?? e.range; e.range += (Math.min(e.range, F.sight) - e.range) * m; e.airRange = air + (Math.min(air, F.air) - air) * m; }
    return list;
  }
  // Ziel im Nebel: nur aus der Nähe zu sehen (dichter = näher); Flieger hoch über dem Nebel nicht betroffen
  function mistLimit(f) {
    const p = f.pos ?? f; if (!veiled() || f.def?.dom === 'air' || (p.y ?? 0) > 3) return Infinity; const m = mist(p.x, p.z); // f: Einheit oder Erinnerung {x, z, y}
    return m < 0.05 ? Infinity : VEIL().sight + (1 - m) * 10;
  }
  // Nebeldichte für die Darstellung (Textur im Pixel-Shader): data RGBA, n×n Zellen à cell Felder, Mitte der Karte bei half
  function fillMist(data, n, cell, half) {
    if (!W || (W.kind !== 'fog' && W.kind !== 'sand')) return false; const now = G.simTime + (G.simAcc || 0), ext = G.extent?.();
    if (W.kind === 'fog' && fogCover(W, now) <= 0) { data.fill(0); return true; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = (i + 0.5) * cell - half, z = (j + 0.5) * cell - half, v = Math.round((W.kind === 'sand' ? sandAt(W, now, x, z, ext) : fogAt(W, now, x, z, 0)) * 255), k = (j * n + i) * 4; data[k] = v; data[k + 3] = 255; }
    return true;
  }
  // ---------- Anzeige ----------
  function render(realDt) {
    const fx = G.$('weatherFx'), el = G.$('rushWeather'); if (!fx || !el) return;
    const on = !!W && G.cardMode && !G.eco.over, ph = on ? W.phase : 'idle';
    const target = ph === 'on' ? 1 : ph === 'warn' ? Math.max(0, Math.min(0.35, (G.simTime - W.warnAt) / WEATHER.warn * 0.35)) : 0;
    fxK += (target - fxK) * Math.min(1, realDt * 0.8); if (Math.abs(target - fxK) < 0.01) fxK = target;
    fx.className = W && W.kind === 'storm' && fxK > 0.01 ? 'storm' : ''; fx.style.opacity = fxK.toFixed(3); // Nebel liegt in der Landschaft (Pixel-Shader), nur der Sturm als Schleier
    const show = on && (ph === 'warn' || ph === 'on'); el.hidden = !show; if (!show) return;
    const left = Math.max(0, Math.ceil(((ph === 'warn' ? W.onAt : W.offAt) - G.simTime) / G.gameSpeed)), mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const key = `${W.kind}|${ph}|${mm}`; if (key === shown.key) return; shown.key = key;
    el.className = `${W.kind} ${ph}`; el.innerHTML = `${ICON[W.kind]}<span>${WEATHER_NAME[W.kind]}${ph === 'warn' ? ` in ${mm}` : ` · noch ${mm}`}</span>`;
  }
  const save = () => W ? { ...W } : null;
  const load = s => { W = s && (s.kind || s.none) ? { ...s } : null; if (!W && G.cardMode) start(); };
  const state = () => W?.none ? null : W;
  // Für Tests und das Labor: Wetter sofort setzen (phase 'warn' oder 'on')
  function force(kind, phase = 'on', into = kind === 'fog' ? WEATHER.fog.rise : 0) { const t = G.simTime, on = phase === 'warn' ? t + WEATHER.warn : t - into; W = place({ kind, phase: 'idle', warnAt: on - WEATHER.warn, onAt: on, offAt: on + WEATHER[kind].dur, seed: 7, dir: 1 }); step(); } // into: so viele Sekunden schon im Wetter (Nebel: voll aufgezogen)
  const mistColor = () => W?.kind === 'sand' ? [0.72, 0.52, 0.31] : [0.80, 0.84, 0.88]; // Farbe des Schleiers im Pixel-Shader
  const veil = () => veiled();
  return { tornadoAt, start, reset, step, render, grounded, accPenalty, speedK, eyes, mistLimit, fillMist, mist, sand, mistColor, veil, save, load, state, force, active };
}
// Pixel-Symbole (Inline-SVG, keine Emojis)
const ICON = {
  storm: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 1h4v1h1v1h1v2H1V4H0V2h2z" fill="#c8d2de"/><path d="M4 6h2L5 7h1L4 9V8H3z" fill="#ffe14d"/><path d="M1 6h1v1H1zM7 6h1v1H7zM2 8h1v1H2z" fill="#7fb0ff"/></svg>',
  tornado: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M0 0h9v1H0zM1 2h7v1H1zM2 4h5v1H2zM3 6h3v1H3zM4 8h2v1H4z" fill="#c8d2de"/><path d="M1 1h1v1H1zM6 3h1v1H6zM3 5h1v1H3zM5 7h1v1H5z" fill="#8a95a3"/></svg>',
  sand: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M0 1h5v1H0zM2 3h7v1H2zM0 5h6v1H0zM3 7h5v1H3z" fill="#e2c08a"/><path d="M6 1h1v1H6zM7 5h1v1H7z" fill="#b58a4e"/></svg>',
  fog: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 2h6v1H1zM0 4h8v1H0zM2 6h7v1H2zM1 8h5v1H1z" fill="#dfe6ee"/></svg>',
};
