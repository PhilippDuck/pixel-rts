// Wetter im Rush (v318): Sturm und Nebel mit Vorwarnung. Gilt für die ganze Karte und alle Seiten gleich.
// Ablauf: ruhig → Vorwarnung (WEATHER.warn s) → Wetter (WEATHER.dur s) → ruhig (Pause) → nächstes Wetter (abwechselnd).
// Logik im Simulationsschritt (step), Anzeige über render(realDt). G = Getter auf die Live-Werte von game.js.

export const WEATHER = {
  first: [55, 85], gap: [55, 85], warn: 15, dur: 35, // Spielsekunden (bei 1× doppelt so lang)
  storm: { grounded: ['drone', 'heli', 'plane'], acc: 0.25, boat: 0.65 }, // leichte Flieger landen, schwere treffen schlechter, kleine Boote im Seegang langsamer
  fog: { sight: 3.5, air: 6 }, // Sichtweite am Boden bzw. gegen Flieger (Radar und Raketeneinschlag sehen durch)
};
export const WEATHER_NAME = { storm: 'Sturm', fog: 'Nebel' };
const SMALL_BOAT = new Set(['speedboat', 'transport', 'lander']);

// Reine Ablaufsteuerung (ohne DOM, testbar)
export function weatherPlan(now, rnd, last = null) {
  const kinds = Object.keys(WEATHER_NAME), pool = kinds.filter(k => k !== last), kind = pool[Math.floor(rnd() * pool.length)];
  const [a, b] = last ? WEATHER.gap : WEATHER.first; const at = now + a + rnd() * (b - a);
  return { kind, phase: 'idle', warnAt: at, onAt: at + WEATHER.warn, offAt: at + WEATHER.warn + WEATHER.dur };
}
export function weatherPhase(w, now) { return !w ? 'idle' : now >= w.offAt ? 'over' : now >= w.onAt ? 'on' : now >= w.warnAt ? 'warn' : 'idle'; }

export function createWeather(G) {
  let W = null, shown = { kind: null, phase: null, key: '' }, fxK = 0;
  const active = kind => !!W && W.phase === 'on' && (!kind || W.kind === kind);
  function start() { W = weatherPlan(G.simTime, G.rnd); }
  function reset() { W = null; G.$('weatherFx')?.classList.remove('storm', 'fog', 'on'); const el = G.$('rushWeather'); if (el) el.hidden = true; fxK = 0; }
  function announce(phase) {
    const n = WEATHER_NAME[W.kind];
    if (phase === 'warn') { G.toast(W.kind === 'storm' ? `Sturm zieht auf: in ${Math.round(WEATHER.warn * 2)} s müssen leichte Flieger landen` : `Nebel zieht auf: in ${Math.round(WEATHER.warn * 2)} s sinkt die Sicht`, 'select'); G.hint?.(W.kind); }
    else if (phase === 'on') G.toast(W.kind === 'storm' ? 'Sturm: Drohnen, Hubschrauber und Jagdbomber bleiben am Boden' : 'Nebel: Sicht stark eingeschränkt (Radar sieht durch)', 'lost');
    else if (phase === 'over') G.toast(W.kind === 'storm' ? 'Sturm vorbei: alle Flieger starten wieder' : 'Nebel lichtet sich', 'ready');
  }
  function step() {
    if (!W) return;
    const ph = weatherPhase(W, G.simTime);
    if (ph !== W.phase) { W.phase = ph; announce(ph); if (ph === 'over') { const last = W.kind; W = weatherPlan(G.simTime, G.rnd, last); } }
    if (active('storm')) for (const u of G.units) if (u.alive && grounded(u) && u.state && u.state !== 'parked' && u.state !== 'rtb' && u.state !== 'final' && u.state !== 'cargo') G.returnToBase(u); // leichte Flieger kehren um
  }
  // ---------- Wirkung (von game.js abgefragt) ----------
  const grounded = u => active('storm') && WEATHER.storm.grounded.includes(u.type);
  const accPenalty = u => active('storm') && u.def?.dom === 'air' ? WEATHER.storm.acc : 0;
  const speedK = u => active('storm') && u.def?.dom === 'sea' && (SMALL_BOAT.has(u.type) || (u.def.hp || 0) < 300) ? WEATHER.storm.boat : active('storm') && u.afloat ? WEATHER.storm.boat : 1;
  // Nebel: Augen begrenzen (außer clear: Radar, Raketeneinschlag)
  function eyes(list) { if (!active('fog')) return list; for (const e of list) if (!e.clear) { e.range = Math.min(e.range, WEATHER.fog.sight); e.airRange = Math.min(e.airRange ?? e.range, WEATHER.fog.air); } return list; }
  // ---------- Anzeige ----------
  function render(realDt) {
    const fx = G.$('weatherFx'), el = G.$('rushWeather'); if (!fx || !el) return;
    const on = !!W && G.cardMode && !G.eco.over, ph = on ? W.phase : 'idle';
    const target = ph === 'on' ? 1 : ph === 'warn' ? Math.max(0, Math.min(0.35, (G.simTime - W.warnAt) / WEATHER.warn * 0.35)) : 0;
    fxK += (target - fxK) * Math.min(1, realDt * 0.8); if (Math.abs(target - fxK) < 0.01) fxK = target;
    fx.className = W && fxK > 0.01 ? W.kind : ''; fx.style.opacity = fxK.toFixed(3);
    const show = on && (ph === 'warn' || ph === 'on'); el.hidden = !show; if (!show) return;
    const left = Math.max(0, Math.ceil(((ph === 'warn' ? W.onAt : W.offAt) - G.simTime) / G.gameSpeed)), mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const key = `${W.kind}|${ph}|${mm}`; if (key === shown.key) return; shown.key = key;
    el.className = `${W.kind} ${ph}`; el.innerHTML = `${ICON[W.kind]}<span>${WEATHER_NAME[W.kind]}${ph === 'warn' ? ` in ${mm}` : ` · noch ${mm}`}</span>`;
  }
  const save = () => W ? { ...W } : null;
  const load = s => { W = s && s.kind ? { ...s } : null; if (!W && G.cardMode) start(); };
  const state = () => W;
  // Für Tests und das Labor: Wetter sofort setzen (phase 'warn' oder 'on')
  function force(kind, phase = 'on') { const t = G.simTime; W = { kind, phase: 'idle', warnAt: phase === 'warn' ? t : t - WEATHER.warn, onAt: phase === 'warn' ? t + WEATHER.warn : t, offAt: (phase === 'warn' ? t + WEATHER.warn : t) + WEATHER.dur }; step(); }
  return { start, reset, step, render, grounded, accPenalty, speedK, eyes, save, load, state, force, active };
}
// Pixel-Symbole (Inline-SVG, keine Emojis)
const ICON = {
  storm: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 1h4v1h1v1h1v2H1V4H0V2h2z" fill="#c8d2de"/><path d="M4 6h2L5 7h1L4 9V8H3z" fill="#ffe14d"/><path d="M1 6h1v1H1zM7 6h1v1H7zM2 8h1v1H2z" fill="#7fb0ff"/></svg>',
  fog: '<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 2h6v1H1zM0 4h8v1H0zM2 6h7v1H2zM1 8h5v1H1z" fill="#dfe6ee"/></svg>',
};
