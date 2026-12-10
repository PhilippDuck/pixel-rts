import { fbm, smooth } from './math.js';
// Wetter im Rush (v318): Sturm und Nebel mit Vorwarnung. Gilt für die ganze Karte und alle Seiten gleich.
// Ablauf: ruhig → Vorwarnung (WEATHER.warn s) → Wetter (WEATHER[art].dur s) → ruhig (Pause) → nächstes Wetter (abwechselnd).
// Nebel (seit v319) liegt nicht gleichmäßig auf der Karte, sondern zieht in treibenden Schwaden auf und löst sich fleckweise (fogAt).
// Logik im Simulationsschritt (step), Anzeige über render(realDt). G = Getter auf die Live-Werte von game.js.

export const WEATHER = {
  first: [55, 85], gap: [55, 85], warn: 15, // Spielsekunden (bei 1× doppelt so lang)
  storm: { dur: 35, grounded: ['drone', 'heli', 'plane'], acc: 0.25, boat: 0.65 }, // leichte Flieger landen, schwere treffen schlechter, kleine Boote im Seegang langsamer
  // Nebel zieht in Schwaden auf (rise), liegt dicht und löst sich fleckweise wieder auf (fall); dur schließt beides ein.
  // sight/air: Sichtweite im dichten Nebel am Boden bzw. gegen Flieger (Radar und Raketeneinschlag sehen durch)
  fog: { dur: 60, rise: 22, fall: 22, sight: 3.5, air: 6, scale: 11, drift: [0.35, 0.18], hill: 2.4 },
};
export const WEATHER_NAME = { storm: 'Sturm', fog: 'Nebel' };
const SMALL_BOAT = new Set(['speedboat', 'transport', 'lander']);

// Reine Ablaufsteuerung (ohne DOM, testbar)
export function weatherPlan(now, rnd, last = null) {
  const kinds = Object.keys(WEATHER_NAME), pool = kinds.filter(k => k !== last), kind = pool[Math.floor(rnd() * pool.length)];
  const [a, b] = last ? WEATHER.gap : WEATHER.first; const at = now + a + rnd() * (b - a);
  return { kind, phase: 'idle', warnAt: at, onAt: at + WEATHER.warn, offAt: at + WEATHER.warn + WEATHER[kind].dur, seed: Math.floor(rnd() * 1e4) };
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
export function weatherPhase(w, now) { return !w ? 'idle' : now >= w.offAt ? 'over' : now >= w.onAt ? 'on' : now >= w.warnAt ? 'warn' : 'idle'; }

export function createWeather(G) {
  let W = null, shown = { kind: null, phase: null, key: '' }, fxK = 0;
  const active = kind => !!W && W.phase === 'on' && (!kind || W.kind === kind);
  function start() { W = weatherPlan(G.simTime, G.rnd); }
  function reset() { W = null; G.$('weatherFx')?.classList.remove('storm', 'fog', 'on'); const el = G.$('rushWeather'); if (el) el.hidden = true; fxK = 0; }
  function announce(phase) {
    const n = WEATHER_NAME[W.kind];
    if (phase === 'warn') { G.toast(W.kind === 'storm' ? `Sturm zieht auf: in ${Math.round(WEATHER.warn * 2)} s müssen leichte Flieger landen` : `Nebel zieht auf: in ${Math.round(WEATHER.warn * 2)} s kommen die ersten Schwaden`, 'select'); G.hint?.(W.kind); }
    else if (phase === 'on') G.toast(W.kind === 'storm' ? 'Sturm: Drohnen, Hubschrauber und Jagdbomber bleiben am Boden' : 'Nebel zieht in Schwaden auf: Sicht darin stark eingeschränkt (Radar sieht durch)', 'lost');
    else if (phase === 'over') G.toast(W.kind === 'storm' ? 'Sturm vorbei: alle Flieger starten wieder' : 'Nebel hat sich verzogen', 'ready');
  }
  function step() {
    if (!W) return;
    const ph = weatherPhase(W, G.simTime);
    if (W.kind === 'fog' && ph === 'on' && !W.lifting && G.simTime >= W.offAt - WEATHER.fog.fall) { W.lifting = true; G.toast('Nebel lichtet sich langsam', 'ready'); }
    if (ph !== W.phase) { W.phase = ph; announce(ph); if (ph === 'over') { const last = W.kind; W = weatherPlan(G.simTime, G.rnd, last); } }
    if (active('storm')) for (const u of G.units) if (u.alive && grounded(u) && u.state && u.state !== 'parked' && u.state !== 'rtb' && u.state !== 'final' && u.state !== 'cargo') G.returnToBase(u); // leichte Flieger kehren um
  }
  // ---------- Wirkung (von game.js abgefragt) ----------
  const grounded = u => active('storm') && WEATHER.storm.grounded.includes(u.type);
  const accPenalty = u => active('storm') && u.def?.dom === 'air' ? WEATHER.storm.acc : 0;
  const speedK = u => active('storm') && u.def?.dom === 'sea' && (SMALL_BOAT.has(u.type) || (u.def.hp || 0) < 300) ? WEATHER.storm.boat : active('storm') && u.afloat ? WEATHER.storm.boat : 1;
  // Nebel: Augen begrenzen (außer clear: Radar, Raketeneinschlag)
  const mist = (x, z) => fogAt(W, G.simTime, x, z, G.groundAt ? G.groundAt(x, z) : 0);
  function eyes(list) {
    if (!active('fog')) return list; const F = WEATHER.fog;
    for (const e of list) if (!e.clear) { const m = mist(e.pos.x, e.pos.z); if (m <= 0) continue; const air = e.airRange ?? e.range; e.range += (Math.min(e.range, F.sight) - e.range) * m; e.airRange = air + (Math.min(air, F.air) - air) * m; }
    return list;
  }
  // Ziel im Nebel: nur aus der Nähe zu sehen (dichter = näher); Flieger hoch über dem Nebel nicht betroffen
  function mistLimit(f) {
    const p = f.pos ?? f; if (!active('fog') || f.def?.dom === 'air' || (p.y ?? 0) > 3) return Infinity; const m = mist(p.x, p.z); // f: Einheit oder Erinnerung {x, z, y}
    return m < 0.05 ? Infinity : WEATHER.fog.sight + (1 - m) * 10;
  }
  // Nebeldichte für die Darstellung (Textur im Pixel-Shader): data RGBA, n×n Zellen à cell Felder, Mitte der Karte bei half
  function fillMist(data, n, cell, half) {
    if (!W || W.kind !== 'fog') return false; const now = G.simTime + (G.simAcc || 0); if (fogCover(W, now) <= 0) { data.fill(0); return true; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = (i + 0.5) * cell - half, z = (j + 0.5) * cell - half, v = Math.round(fogAt(W, now, x, z, 0) * 255), k = (j * n + i) * 4; data[k] = v; data[k + 3] = 255; }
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
  const load = s => { W = s && s.kind ? { ...s } : null; if (!W && G.cardMode) start(); };
  const state = () => W;
  // Für Tests und das Labor: Wetter sofort setzen (phase 'warn' oder 'on')
  function force(kind, phase = 'on', into = kind === 'fog' ? WEATHER.fog.rise : 0) { const t = G.simTime, on = phase === 'warn' ? t + WEATHER.warn : t - into; W = { kind, phase: 'idle', warnAt: on - WEATHER.warn, onAt: on, offAt: on + WEATHER[kind].dur, seed: 7 }; step(); } // into: so viele Sekunden schon im Wetter (Nebel: voll aufgezogen)
  return { start, reset, step, render, grounded, accPenalty, speedK, eyes, mistLimit, fillMist, mist, save, load, state, force, active };
}
// Pixel-Symbole (Inline-SVG, keine Emojis)
const ICON = {
  storm: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 1h4v1h1v1h1v2H1V4H0V2h2z" fill="#c8d2de"/><path d="M4 6h2L5 7h1L4 9V8H3z" fill="#ffe14d"/><path d="M1 6h1v1H1zM7 6h1v1H7zM2 8h1v1H2z" fill="#7fb0ff"/></svg>',
  fog: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 2h6v1H1zM0 4h8v1H0zM2 6h7v1H2zM1 8h5v1H1z" fill="#dfe6ee"/></svg>',
};
