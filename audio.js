// Ton: alles prozedural mit WebAudio, räumlich nach Bildschirmposition und Zoom. Keine Audiodateien.
// Das Spiel übergibt seinen Zustand über `env` (nur Funktionen, die bei Bedarf gelesen werden):
//   zoom()        aktuelle Zoomstufe (Weltgröße der Bildschirmhöhe)
//   toScreen(pos) Bildschirmpunkt [x, y] einer Weltposition
//   units()       alle Einheiten (für Motorgeräusche, nur `u.shown`)
//   running()     läuft das Spiel sichtbar (keine Pause, kein Menü, kein Spielende)?
//   onHidden()    App geht in den Hintergrund (Spiel ggf. anhalten)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function createAudio(env) {
  const audio = { ctx: null, master: null, reverb: null, noise: null, loops: {}, on: true, vol: 100, last: {} };
  // Lautstärke-Regler 0–150 %: gehörrichtige Kurve, 100 % = bisherige Grundlautstärke
  const masterGain = () => 0.75 * Math.pow(clamp(audio.vol, 0, 150) / 100, 1.6);
  function setVolume(v) { audio.vol = clamp(Math.round(+v) || 0, 0, 150); if (audio.master) audio.master.gain.setTargetAtTime(masterGain(), audio.ctx.currentTime, 0.03); }
  function initAudio() {
    if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {}); return; }
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); audio.ctx = ctx; const sr = ctx.sampleRate;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.25;
      audio.master = ctx.createGain(); audio.master.gain.value = masterGain(); audio.master.connect(comp).connect(ctx.destination);
      const b = ctx.createBuffer(1, sr * 2, sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; audio.noise = b;
      // Hall: Impulsantwort aus abklingendem, nach hinten dumpfer werdendem Stereo-Rauschen (wie Echo über offenem Gelände)
      const len = Math.floor(sr * 1.8), ir = ctx.createBuffer(2, len, sr);
      for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { const k = i / len, a = 0.25 + 0.7 * k; lp = lp * a + (Math.random() * 2 - 1) * (1 - a); ch[i] = lp * Math.pow(1 - k, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1) * 2.2; } }
      const conv = ctx.createConvolver(); conv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.55; conv.connect(wet).connect(audio.master); audio.reverb = conv;
      const loop = (filterType, freq, q, osc, oscF, oscGain) => {
        const g = ctx.createGain(); g.gain.value = 0; const pan = ctx.createStereoPanner(); g.connect(pan).connect(audio.master);
        const send = ctx.createGain(); send.gain.value = 0.12; pan.connect(send).connect(conv);
        const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q; n.connect(f).connect(g); n.start();
        if (osc) { const o = ctx.createOscillator(); o.type = osc; o.frequency.value = oscF; const og = ctx.createGain(); og.gain.value = oscGain; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = oscF * 3; o.connect(of).connect(og).connect(g); o.start(); }
        return { g, pan, n };
      };
      const lfo = (type, f, depth, target) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const og = ctx.createGain(); og.gain.value = depth; o.connect(og).connect(target); o.start(); return o; };
      // Panzer: Motorbrummen + Kettenrasseln (getaktetes Bandpass-Rauschen)
      audio.loops.tank = loop('lowpass', 170, 0.7, 'sawtooth', 42, 0.35);
      { const L = audio.loops.tank, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.9; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 2.5;
        const gate = ctx.createGain(); gate.gain.value = 0.5; lfo('square', 11, 0.5, gate.gain); const lvl = ctx.createGain(); lvl.gain.value = 0.35; n.connect(f).connect(gate).connect(lvl).connect(L.g); n.start(0, 0.7); }
      // Jet: Rauschen + Turbinenpfeifen mit leichtem Vibrato
      audio.loops.plane = loop('bandpass', 950, 0.9, 'triangle', 210, 0.06);
      { const L = audio.loops.plane, o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2350; lfo('sine', 0.35, 30, o.frequency); const og = ctx.createGain(); og.gain.value = 0.035; o.connect(og).connect(L.g); o.start();
        const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; const ng = ctx.createGain(); ng.gain.value = 0.6; n.connect(f).connect(ng).connect(L.g); n.start(0, 1.1); }
      // Pionier: kleiner, hochdrehender Jeepmotor mit leisem Rattern
      audio.loops.pion = loop('lowpass', 300, 0.9, 'sawtooth', 74, 0.3);
      { const L = audio.loops.pion, o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 148; lfo('sine', 0.9, 6, o.frequency); const og = ctx.createGain(); og.gain.value = 0.05; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 520; o.connect(of).connect(og).connect(L.g); o.start();
        const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 800; f.Q.value = 1.8; const gate = ctx.createGain(); gate.gain.value = 0.5; lfo('square', 17, 0.5, gate.gain); const lvl = ctx.createGain(); lvl.gain.value = 0.16; n.connect(f).connect(gate).connect(lvl).connect(L.g); n.start(0, 0.4); }
      audio.loops.ship = loop('lowpass', 110, 0.7, 'sine', 52, 0.5);
      { const L = audio.loops.ship, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.5; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.6; const sw = ctx.createGain(); sw.gain.value = 0.15; lfo('sine', 0.18, 0.12, sw.gain); n.connect(f).connect(sw).connect(L.g); n.start(0, 0.3); }
      // Wetter: Regenrauschen (hell, dicht) und heulender Wind (Bandpass, dessen Tonhöhe langsam schwankt)
      audio.loops.rain = loop('highpass', 2400, 0.4);
      { const L = audio.loops.rain, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.7; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.5; const g2 = ctx.createGain(); g2.gain.value = 0.5; n.connect(f).connect(g2).connect(L.g); n.start(0, 0.4); }
      audio.loops.wind = loop('bandpass', 380, 3.5);
      { const L = audio.loops.wind, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.6; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 6; lfo('sine', 0.13, 260, f.frequency); const g2 = ctx.createGain(); g2.gain.value = 0.9; lfo('sine', 0.21, 0.45, g2.gain); n.connect(f).connect(g2).connect(L.g); n.start(0, 1.3); }
    } catch (_) { audio.ctx = null; }
  }
  // iOS (auch als PWA): Ton nur nach echter Berührung (touchend/click). audioSession 'ambient': Spielton wie bei Spielen üblich –
  // der Stummschalter schaltet ihn ab, Musik anderer Apps läuft weiter, und iOS zeigt keine Medienwiedergabe (Dynamic Island) an.
  function unlockAudio() {
    if (!audio.on || document.hidden) { if (audio.ctx) audioSleep(); return; } // Ton aus oder App im Hintergrund: nichts starten
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) {}
    initAudio();
    const c = audio.ctx; if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    if (!audio.unlocked) { try { const b = c.createBuffer(1, 1, c.sampleRate), n = c.createBufferSource(); n.buffer = b; n.connect(c.destination); n.start(0); audio.unlocked = true; } catch (_) {} }
  }
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, unlockAudio, true);
  // Akku: Im Hintergrund (App gewechselt, Bildschirm aus) und bei ausgeschaltetem Ton wird der AudioContext angehalten.
  // Die Motor-Schleifen (Rauschen, Oszillatoren, Hall) laufen sonst dauerhaft mit, auch wenn sie stumm geregelt sind.
  function audioSleep() {
    try { if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend().catch(() => {}); } catch (_) {}
  }
  function audioWake() {
    if (!audio.on || document.hidden || !audio.ctx) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) {}
    if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
  }
  function syncAudio() { if (audio.on && !document.hidden) audioWake(); else audioSleep(); }
  // Nach Hintergrund, Sperrbildschirm oder Anruf ist der Kontext oft 'suspended' oder 'interrupted'
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) env.onHidden(); // Spiel anhalten, damit es beim Zurückkommen nicht einfach weiterläuft
    syncAudio();
  });
  addEventListener('pagehide', audioSleep);
  addEventListener('pageshow', syncAudio);
  const zoomGain = () => Math.min(1, Math.pow(env.zoom() / 12, 1.5)); // weit herausgezoomt deutlich leiser (Zoom 8: gut die Hälfte, Zoom 2: kaum noch hörbar)
  // far: 0 = direkt vor der Kamera, 1 = weit weg -> dumpfer und mehr Hall
  function spatial(pos) {
    if (!pos.isVector3) return { vol: 1, pan: pos.pan || 0, far: 0 };
    const [sx, sy] = env.toScreen(pos), dx = (sx - innerWidth / 2) / (innerWidth / 2), dy = (sy - innerHeight / 2) / (innerHeight / 2), dd = Math.max(Math.abs(dx), Math.abs(dy));
    const att = dd < 1 ? 1 : Math.max(0, 1 - (dd - 1) * 1.5); if (att <= 0) return null;
    const far = clamp((1 - env.zoom() / 14) * 0.75 + Math.max(0, dd - 0.6) * 0.5, 0, 1);
    return { vol: att * zoomGain(), pan: clamp(dx * 0.8, -1, 1), far };
  }
  // Signalweg je Klang: Gain -> Luftdämpfung (Tiefpass) -> Panorama -> Master, plus Hall-Anteil
  function voice(sp, delay = 0) {
    const ctx = audio.ctx, g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), far = sp.far || 0;
    f.type = 'lowpass'; f.frequency.value = 900 + 17000 * (1 - far) * (1 - far); f.Q.value = 0.5; p.pan.value = sp.pan;
    g.connect(f).connect(p).connect(audio.master);
    if (audio.reverb) { const s = ctx.createGain(); s.gain.value = 0.12 + far * 0.45; p.connect(s).connect(audio.reverb); }
    g.gain.value = 0; return { g, t: ctx.currentTime + delay };
  }
  function noiseBurst(sp, vol, type, f0, f1, dur, delay = 0, q = 1) {
    const ctx = audio.ctx, { g, t } = voice(sp, delay), n = ctx.createBufferSource(); n.buffer = audio.noise; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    n.connect(f).connect(g); n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
  }
  function thump(sp, vol, f0, f1, dur, type = 'sine', delay = 0) {
    const ctx = audio.ctx, { g, t } = voice(sp, delay), o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g); o.start(t); o.stop(t + dur + 0.05);
  }
  // Mündungsknall: sehr kurzer, heller Transient
  function crack(sp, vol, delay = 0) { noiseBurst(sp, vol, 'highpass', 4200, 2200, 0.014 + (1 - (sp.far || 0)) * 0.01, delay, 0.7); }
  function ping(sp, vol, delay = 0) { noiseBurst(sp, vol * 1.4, 'bandpass', 1100 + Math.random() * 300, 500, 0.04, delay, 1.6); thump(sp, vol * 0.5, 420 + Math.random() * 80, 260, 0.045, 'triangle', delay); } // Treffer auf Metall: kurzes, dumpfes Klacken statt Glockenklang
  function canPlay(key, gap) { const now = audio.ctx.currentTime; if ((audio.last[key] || 0) > now - gap) return false; audio.last[key] = now; return true; }
  function sfxShot(u) {
    if (!audio.ctx || !audio.on) return; const sp0 = spatial(u.pos); if (!sp0) return;
    const v = sp0.vol, sp = sp0, j = () => Math.random() * 0.012;
    switch (u.type) {
      case 'tank': case 'cannon': case 'hq': case 'arty': if (!canPlay(u.type, u.type === 'arty' ? 0.3 : 0.06)) return; // Kanone: Knall, Druckwelle, tiefer Wumms, Nachgrollen
        crack(sp, 0.45 * v); noiseBurst(sp, 0.6 * v, 'lowpass', 3200, 180, 0.55); thump(sp, 0.85 * v, 88, 30, 0.4); noiseBurst(sp, 0.14 * v, 'lowpass', 420, 70, 1.3, 0.05); break;
      case 'sniper': if (!canPlay('sniper',.1)) return; crack(sp,.55*v);noiseBurst(sp,.25*v,'bandpass',2400,700,.12);break;
      case 'soldier': if (!canPlay('soldier', 0.05)) return; // Gewehre des Trupps, leicht versetzt
        for (const dl of [0, 0.07 + Math.random() * 0.05, 0.17 + Math.random() * 0.08]) { crack(sp, 0.2 * v, dl); noiseBurst(sp, 0.16 * v, 'bandpass', 2000, 650, 0.09, dl, 1.2); thump(sp, 0.12 * v, 180, 70, 0.05, 'sine', dl); } break;
      case 'ifv': if (!canPlay('ifv', 0.08)) return;
        for (const dl of [0, 0.09]) { crack(sp, 0.18 * v, dl); thump(sp, 0.30 * v, 190, 80, 0.08, 'sine', dl); } break;
      case 'aa': case 'flak': case 'hqflak': case 'dflak': if (!canPlay(u.type, 0.08)) return; // Maschinenkanone: Pom-Pom-Pom
        for (let i = 0; i < 4; i++) { const dl = i * 0.12 + j(); crack(sp, 0.15 * v, dl); thump(sp, 0.42 * v, 170, 55, 0.12, 'sine', dl); noiseBurst(sp, 0.26 * v, 'lowpass', 2200, 260, 0.16, dl); } break;
      case 'bunker': if (!canPlay('bunker', 0.08)) return; // MG-Feuerstoß
        for (let i = 0; i < 6; i++) { const dl = i * 0.075 + j() * 0.5; crack(sp, 0.13 * v, dl); noiseBurst(sp, 0.15 * v, 'bandpass', 1500, 650, 0.065, dl, 1.4); thump(sp, 0.08 * v, 140, 60, 0.04, 'sine', dl); } break;
      case 'destroyer': if (!canPlay('destroyer', 0.1)) return; // Schiffsgeschütz
        crack(sp, 0.5 * v); noiseBurst(sp, 0.8 * v, 'lowpass', 2000, 100, 0.95); thump(sp, 0.95 * v, 62, 22, 0.65); noiseBurst(sp, 0.18 * v, 'lowpass', 300, 60, 1.8, 0.08); break;
      case 'cruiser': if (!canPlay('cruiser', 0.2)) return; // schwere Salve: doppelter Knall, tiefes Dröhnen, langes Nachgrollen
        for (const dl of [0, 0.09]) { crack(sp, 0.55 * v, dl); noiseBurst(sp, 0.85 * v, 'lowpass', 1800, 80, 1.1, dl); thump(sp, 1.0 * v, 52, 18, 0.8, 'sine', dl); } noiseBurst(sp, 0.24 * v, 'lowpass', 260, 50, 2.2, 0.12); break;
      case 'sub': if (!canPlay('sub', 0.25)) return; // Torpedoausstoß: dumpfer Druckstoß mit Blubbern
        thump(sp, 0.55 * v, 130, 40, 0.5); noiseBurst(sp, 0.3 * v, 'lowpass', 900, 150, 0.8); break;
      case 'speedboat': case 'lcraft': case 'engtank': if (!canPlay('speedboat', 0.06)) return; // leichtes MG, kurze Feuerstöße
        for (let i = 0; i < 3; i++) { const dl = i * 0.06 + j() * 0.5; crack(sp, 0.1 * v, dl); noiseBurst(sp, 0.12 * v, 'bandpass', 1900, 800, 0.05, dl, 1.4); } break;
      case 'bomber': if (!canPlay('bomber', 0.5)) return; thump(sp, 0.5 * v, 70, 28, 0.5); noiseBurst(sp, 0.2 * v, 'lowpass', 900, 120, 0.7); break; // Bombe klinkt aus, Einschlag kommt mit dem Treffer
      case 'mrls': if (!canPlay('mrls', 1)) return; for (let i = 0; i < 8; i++) { noiseBurst(sp, 0.11 * v, 'bandpass', 700, 2600, 0.4, i * 0.14, 1.1); thump(sp, 0.12 * v, 110, 60, 0.12, 'sine', i * 0.14); } break; // Salve: Zischen in schneller Folge
      case 'atinf': case 'heli': if (!canPlay('atinf', 0.12)) return; thump(sp, 0.35 * v, 140, 60, 0.15); noiseBurst(sp, 0.18 * v, 'bandpass', 1200, 2600, 0.3, 0.02, 1.2); break; // Panzerfaust: dumpfer Abschuss, Zischen
      case 'sam': case 'coastgun': case 'fighter': if (!canPlay('missile', 0.15)) return; noiseBurst(sp, 0.16 * v, 'bandpass', 900, 3200, 0.45, 0, 1.2); noiseBurst(sp, 0.08 * v, 'highpass', 2500, 1800, 0.25, 0.05, 0.8); break; // Lenkrakete: Zischen beim Start
      case 'plane': if (!canPlay('plane', 0.08)) return; // Bordkanone: schnelles Rattern
        for (let i = 0; i < 8; i++) { const dl = i * 0.042; noiseBurst(sp, 0.09 * v, 'bandpass', 2600, 1700, 0.035, dl, 2); thump(sp, 0.07 * v, 230, 120, 0.03, 'square', dl); } break;
    }
  }
  function sfxBoom(pos, size) {
    if (!audio.ctx || !audio.on || !canPlay('boom', 0.04)) return; const sp = spatial(pos); if (!sp) return;
    const dur = 0.6 + size * 0.4, v = sp.vol;
    crack(sp, 0.55 * v); noiseBurst(sp, Math.min(1, 0.5 + size * 0.2) * v, 'lowpass', 2600, 80, dur); thump(sp, 0.9 * v, 75, 20, dur * 0.8);
    noiseBurst(sp, 0.3 * v, 'lowpass', 220, 45, dur * 2.2, 0.04); // Nachgrollen
    for (let i = 0; i < 6 + size * 4; i++) noiseBurst(sp, (0.04 + Math.random() * 0.05) * v, 'highpass', 2500 + Math.random() * 3000, 1500, 0.02 + Math.random() * 0.03, 0.12 + Math.random() * dur * 0.9, 1); // Trümmer
  }
  // Raketensilo: Luftschutzsirene (auf- und abschwellender Heulton, nicht räumlich – alle sollen sie hören)
  function sfxSiren(dur = 6, vol = 0.16) {
    if (!audio.ctx || !audio.on) return; const ctx = audio.ctx, sp = { vol: 1, pan: 0, far: 0.45 }, { g, t } = voice(sp), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200; f.connect(g);
    const per = 2.6, os = [['sawtooth', 1, 1], ['square', 1.006, 0.35]].map(([type, m, v]) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; og.gain.value = v; o.connect(og).connect(f);
      o.frequency.setValueAtTime(260 * m, t); for (let x = 0; x < dur; x += per) { o.frequency.linearRampToValueAtTime(820 * m, t + x + per * 0.55); o.frequency.linearRampToValueAtTime(300 * m, t + x + per); } o.start(t); o.stop(t + dur + 0.1); return o; });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.8); g.gain.setValueAtTime(vol, t + dur - 1.2); g.gain.linearRampToValueAtTime(0.0001, t + dur); return os;
  }
  // Raketenstart: tiefes Triebwerksgrollen, das langsam abklingt
  function sfxLaunch(pos) {
    if (!audio.ctx || !audio.on) return; const sp = spatial(pos) || { vol: 0.35, pan: 0, far: 0.7 }, v = Math.max(0.35, sp.vol);
    noiseBurst(sp, 0.7 * v, 'lowpass', 900, 90, 4.5, 0, 0.6); thump(sp, 0.7 * v, 55, 28, 3.2); noiseBurst(sp, 0.25 * v, 'bandpass', 1400, 400, 2.5, 0.1, 0.9);
  }
  // Anflug: fallender Pfeifton kurz vor dem Einschlag
  function sfxIncoming(dur = 1.8) {
    if (!audio.ctx || !audio.on) return; const ctx = audio.ctx, { g, t } = voice({ vol: 1, pan: 0, far: 0.2 }), o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(2300, t); o.frequency.exponentialRampToValueAtTime(380, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.05); noiseBurst({ vol: 1, pan: 0, far: 0.3 }, 0.12, 'bandpass', 3000, 900, dur, 0, 2);
  }
  // Atomeinschlag: greller Knall, Unterdruck-Wumms, minutenlang wirkendes Grollen – unabhängig vom Zoom laut
  function sfxNuke(pos) {
    if (!audio.ctx || !audio.on) return; const s0 = spatial(pos), near = s0 ? 1 - s0.far * 0.5 : 0.55, sp = { vol: 1, pan: s0?.pan || 0, far: s0 ? s0.far * 0.6 : 0.5 };
    crack(sp, 0.9 * near); noiseBurst(sp, 1 * near, 'lowpass', 4200, 60, 2.2, 0, 0.5); thump(sp, 1 * near, 48, 14, 2.6); thump(sp, 0.7 * near, 90, 22, 1.4, 'triangle', 0.05);
    noiseBurst(sp, 0.65, 'lowpass', 300, 35, 6.5, 0.25, 0.7); thump(sp, 0.55, 36, 18, 4.5, 'sine', 0.6); // Druckwelle und langes Nachgrollen
    for (let i = 0; i < 5; i++) noiseBurst(sp, 0.3 + Math.random() * 0.2, 'lowpass', 240 + Math.random() * 180, 40, 1.2 + Math.random(), 1 + i * (0.6 + Math.random() * 0.5), 0.8);
    for (let i = 0; i < 18; i++) noiseBurst(sp, (0.05 + Math.random() * 0.06) * near, 'highpass', 2000 + Math.random() * 3000, 1400, 0.03, 0.3 + Math.random() * 2.5, 1); // Trümmerregen
  }
  // Donner: near 0 = direkt über der Kamera (scharfer Knall, kurz nach dem Blitz), 1 = weit weg (spät, dumpfes Grollen)
  function sfxThunder(near = 0.5) {
    if (!audio.ctx || !audio.on || !canPlay('thunder', 0.8)) return; const sp = { vol: 1, pan: (Math.random() - 0.5) * 0.8, far: 0.3 + near * 0.6 }, d = 0.15 + near * 1.6;
    if (near < 0.5) { crack(sp, 0.7 * (1 - near), d); noiseBurst(sp, 0.8 * (1 - near), 'lowpass', 3200, 300, 0.5, d, 0.6); }
    noiseBurst(sp, 0.75 - near * 0.3, 'lowpass', 420, 40, 2.6 + near * 1.6, d + 0.05, 0.7); thump(sp, 0.6 - near * 0.2, 60, 24, 1.8, 'sine', d);
    for (let i = 0; i < 4; i++) noiseBurst(sp, 0.25 + Math.random() * 0.2, 'lowpass', 260 + Math.random() * 200, 50, 0.8 + Math.random(), d + 0.3 + i * (0.35 + Math.random() * 0.4), 0.8); // Nachrollen
  }
  // Metallklang mit unharmonischen Obertönen (Hammer auf Blech, Schraubenschlüssel)
  function clang(sp, vol, f, delay = 0, dur = 0.22) { for (const [m, v] of [[1, 1], [2.76, 0.55], [5.4, 0.3]]) thump(sp, vol * v, f * m * (0.97 + Math.random() * 0.06), f * m * 0.96, dur / (1 + (m - 1) * 0.25), 'sine', delay); }
  // Pionier-Arbeit: Takt der Schläge je Art und Abschlussklang
  const WORK_SND = { scrap: 0.55, cut: 0.62, canal: 0.75, bridge: 0.42, dig: 0.7, weld: 0.3, repair: 0.5 };
  function sfxWork(kind, pos, final) {
    if (!audio.ctx || !audio.on || !canPlay('w-' + kind + (final ? 'f' : ''), 0.06)) return; const sp = spatial(pos); if (!sp) return; const v = sp.vol;
    switch (kind) {
      case 'scrap': // Wrack zerlegen: Kratzen und dumpfe Blechschläge
        if (final) { noiseBurst(sp, 0.5 * v, 'lowpass', 1800, 150, 0.7); thump(sp, 0.6 * v, 110, 40, 0.35); clang(sp, 0.12 * v, 260, 0.02, 0.4); break; }
        noiseBurst(sp, 0.17 * v, 'bandpass', 1400, 500, 0.2, 0, 2.2); clang(sp, 0.1 * v, 330 + Math.random() * 120, 0.12); break;
      case 'cut': // Axthieb: Knacken im Holz; am Ende fällt der Baum
        if (final) { noiseBurst(sp, 0.35 * v, 'bandpass', 900, 180, 0.9, 0, 0.6); noiseBurst(sp, 0.3 * v, 'highpass', 3200, 1400, 0.6, 0.05); thump(sp, 0.65 * v, 90, 28, 0.5, 'sine', 0.35); noiseBurst(sp, 0.25 * v, 'lowpass', 700, 90, 0.5, 0.35); break; }
        crack(sp, 0.12 * v); thump(sp, 0.5 * v, 210, 80, 0.09, 'triangle'); noiseBurst(sp, 0.2 * v, 'bandpass', 1100, 400, 0.1, 0, 1.4); break;
      case 'canal': // Spaten und Bagger: Erde schaufeln; am Ende Wasser, das nachläuft
        if (final) { noiseBurst(sp, 0.3 * v, 'bandpass', 1500, 500, 0.7, 0, 0.8); noiseBurst(sp, 0.22 * v, 'highpass', 2600, 1200, 0.4, 0.1); thump(sp, 0.4 * v, 140, 45, 0.3); break; }
        noiseBurst(sp, 0.26 * v, 'lowpass', 900, 160, 0.3, 0, 0.9); thump(sp, 0.25 * v, 100, 50, 0.12, 'sine', 0.18); noiseBurst(sp, 0.1 * v, 'highpass', 2400, 1400, 0.1, 0.22); break;
      case 'bridge': // Nieten und Hämmern auf Stahl, am Ende ein satter Schlag
        if (final) { clang(sp, 0.3 * v, 300, 0, 0.45); thump(sp, 0.5 * v, 120, 40, 0.25); break; }
        clang(sp, 0.2 * v, 520 + Math.random() * 90); noiseBurst(sp, 0.08 * v, 'highpass', 3000, 2000, 0.02); clang(sp, 0.13 * v, 430 + Math.random() * 60, 0.17); break;
      case 'dig': // Mine vergraben: Scharren, am Ende zweimal scharf piepen (Zünder scharf)
        if (final) { thump(sp, 0.3 * v, 1500, 1500, 0.07, 'square'); thump(sp, 0.3 * v, 1500, 1500, 0.07, 'square', 0.16); thump(sp, 0.2 * v, 120, 60, 0.12); break; }
        noiseBurst(sp, 0.2 * v, 'bandpass', 800, 300, 0.22, 0, 1); noiseBurst(sp, 0.12 * v, 'lowpass', 500, 150, 0.12, 0.25); break;
      case 'weld': // Panzersperre: Funkenschweißen und schwere Schläge
        if (final) { clang(sp, 0.35 * v, 180, 0, 0.5); thump(sp, 0.7 * v, 80, 26, 0.4); noiseBurst(sp, 0.2 * v, 'highpass', 3500, 1800, 0.25); break; }
        noiseBurst(sp, 0.16 * v, 'highpass', 3500, 2600, 0.14, 0, 0.8); noiseBurst(sp, 0.1 * v, 'highpass', 4200, 3000, 0.07, 0.1); clang(sp, 0.09 * v, 230 + Math.random() * 70, 0.15); break;
      case 'repair': // Schraubenschlüssel: leises Ratschen und ein Ping
        noiseBurst(sp, 0.07 * v, 'bandpass', 3000, 2400, 0.03, 0, 3); noiseBurst(sp, 0.07 * v, 'bandpass', 3000, 2400, 0.03, 0.07, 3); clang(sp, 0.07 * v, 700 + Math.random() * 200, 0.16, 0.14); break;
    }
  }
  function sfxHit(pos, metal) {
    if (!audio.ctx || !audio.on || !canPlay('hit', 0.05)) return; const sp = spatial(pos); if (!sp) return;
    noiseBurst(sp, 0.13 * sp.vol, 'bandpass', 1800, 600, 0.09, 0, 1.2);
    if (metal && canPlay('ping', 0.25)) ping(sp, 0.05 * sp.vol); else noiseBurst(sp, 0.08 * sp.vol, 'lowpass', 600, 120, 0.15);
  }
  // Oberflächen-Klänge (nicht räumlich): Auswahl, Befehle, Bau, Alarm
  function uiSfx(kind) {
    if (!audio.ctx || !audio.on || !canPlay('ui-' + kind, kind === 'alarm' ? 3 : kind === 'ready' || kind === 'lost' ? 0.6 : kind === 'deal' || kind === 'flip' ? 0.03 : 0.08)) return;
    const ctx = audio.ctx, t0 = ctx.currentTime;
    const tone = (f, at, dur, type = 'square', vol = 0.06, f2) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + at + dur);
      g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      o.connect(g).connect(audio.master); o.start(t0 + at); o.stop(t0 + at + dur + 0.03);
    };
    switch (kind) {
      case 'select': tone(880, 0, 0.05, 'square', 0.04); tone(1320, 0.045, 0.06, 'square', 0.035); break;
      case 'building': tone(294, 0, 0.12, 'triangle', 0.14); tone(440, 0.09, 0.14, 'triangle', 0.11); break;
      case 'move': tone(660, 0, 0.06, 'square', 0.04); tone(990, 0.055, 0.08, 'square', 0.04); break;
      case 'attack': tone(392, 0, 0.08, 'sawtooth', 0.05); tone(294, 0.07, 0.11, 'sawtooth', 0.05); break;
      case 'queue': tone(1046, 0, 0.05, 'triangle', 0.08); tone(1568, 0.045, 0.12, 'triangle', 0.07); break;
      case 'ready': tone(523, 0, 0.08, 'square', 0.04); tone(784, 0.08, 0.14, 'square', 0.04); break;
      case 'built': [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.1, 0.18, 'triangle', 0.09)); break;
      case 'place': tone(170, 0, 0.22, 'sine', 0.3, 60); noiseBurst({ pan: 0 }, 0.12, 'lowpass', 900, 120, 0.2); break;
      case 'error': tone(150, 0, 0.09, 'sawtooth', 0.06); tone(140, 0.11, 0.12, 'sawtooth', 0.06); break;
      case 'capture': [784, 988, 1175].forEach((f, i) => tone(f, i * 0.08, 0.16, 'triangle', 0.08)); break;
      case 'lost': tone(392, 0, 0.18, 'triangle', 0.09); tone(277, 0.16, 0.32, 'triangle', 0.09); break;
      // Booster öffnen
      case 'packShake': for (let k = 0; k < 6; k++) tone(90 + k * 25, k * 0.12, 0.1, 'sawtooth', 0.03 + k * 0.008); break;
      case 'packBurst': tone(180, 0, 0.25, 'square', 0.09, 60); tone(880, 0.02, 0.18, 'triangle', 0.06, 1760); tone(1320, 0.08, 0.3, 'triangle', 0.05); break;
      case 'deal': tone(520, 0, 0.04, 'square', 0.025, 780); break;
      case 'flip': tone(660, 0, 0.05, 'square', 0.04, 990); tone(1320, 0.05, 0.08, 'triangle', 0.035); break;
      case 'rushWarning': tone(175, 0, .18, 'triangle', .06); tone(130, .18, .25, 'triangle', .05); break;
      case 'rushHeart': tone(66, 0, .15, 'sine', .13); tone(53, .19, .2, 'sine', .10); break;
      case 'rushWinNear': [523, 659, 784].forEach((f, i) => tone(f, i * .12, .17, 'triangle', .045)); break;
      case 'ratingStar1': case 'ratingStar2': case 'ratingStar3': { const n = +kind.slice(-1), f = [0, 523, 659, 784][n]; tone(f, 0, .18, 'triangle', .075); tone(f * 2, .035, .22, 'triangle', .035); break; }
      case 'tada': { // Ta-daa: Vorschlag G–G, dann C-Dur-Akkord mit Oktave und leichtem Glitzern
        tone(784, 0, .07, 'square', .035); tone(784, .09, .07, 'square', .035);
        for (const f of [523, 659, 784, 1047]) { tone(f, .2, .75, 'triangle', .05); tone(f * 1.005, .2, .75, 'square', .012); }
        tone(2093, .24, .35, 'triangle', .02); tone(2637, .32, .3, 'triangle', .016); break; }
      case 'rareCard': tone(880, 0, 0.10, 'triangle', 0.055); tone(1320, 0.08, 0.14, 'triangle', 0.045); break;
      case 'epicCard': [440, 659, 880, 1320].forEach((f, k) => tone(f, k * 0.07, 0.19, 'triangle', 0.045)); break;
      case 'charge': tone(220, 0, 0.8, 'sawtooth', 0.04, 880); break;
      case 'newCard': [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.08, 0.16, 'square', 0.05)); tone(1047, 0.32, 0.5, 'triangle', 0.07); tone(1568, 0.32, 0.5, 'triangle', 0.04); break;
      case 'reject': tone(300, 0, 0.12, 'square', 0.04, 180); break;
      case 'done': tone(523, 0, 0.08, 'square', 0.04); tone(784, 0.08, 0.1, 'square', 0.04); tone(1047, 0.16, 0.2, 'square', 0.04); break;
      case 'warn': tone(523, 0, 0.25, 'triangle', 0.08); tone(523, 0.35, 0.25, 'triangle', 0.08); break;
      case 'alarm': for (let i = 0; i < 3; i++) { tone(420, i * 0.5, 0.25, 'sawtooth', 0.06, 640); tone(640, i * 0.5 + 0.25, 0.25, 'sawtooth', 0.06, 420); } break;
    }
  }
  function updateAudio() {
    if (!audio.ctx || !audio.on || document.hidden) return;
    if (audio.ctx.state !== 'running') {
      const now = performance.now();
      if (now - (audio.retryAt || 0) > 1000) { audio.retryAt = now; audio.ctx.resume().catch(() => {}); }
      return;
    }
    const t = audio.ctx.currentTime, run = audio.on && env.running();
    for (const [kind, test] of [['tank', u => (u.type === 'tank' || u.type === 'ifv') && u.moving], ['plane', u => (u.type === 'plane' || u.type === 'fighter' || u.type === 'bomber') && u.state !== 'parked' && u.state !== 'cargo'], ['ship', u => u.def.dom === 'sea' && u.moving], ['pion', u => u.def.pion && u.moving]]) {
      let w = 0, px = 0;
      if (run) for (const u of env.units()) { if (!u.shown || !test(u)) continue; const sp = spatial(u.pos); if (!sp) continue; w += sp.vol; px += sp.pan * sp.vol; }
      const L = audio.loops[kind], vol = w ? Math.min(1, Math.sqrt(w) * 0.3) * (kind === 'plane' ? 0.14 : kind === 'ship' ? 0.6 : kind === 'pion' ? 0.5 : 0.7) : 0;
      const pan = w ? clamp(px / w, -1, 1) : 0;
      if (L.lastVol == null || Math.abs(L.lastVol - vol) > 0.005) { L.g.gain.setTargetAtTime(vol, t, 0.15); L.lastVol = vol; }
      if (L.lastPan == null || Math.abs(L.lastPan - pan) > 0.01) { L.pan.pan.setTargetAtTime(pan, t, 0.15); L.lastPan = pan; }
    }
    // Wetter-Geräusche: Stärke 0…1 aus dem Spiel (Sturm), leiser weit herausgezoomt
    const w = env.weather?.() || 0, rain = typeof w === 'number' ? w : w.rain || 0, wind = typeof w === 'number' ? w : w.wind || 0, zg = run ? 0.4 + 0.6 * zoomGain() : 0; // Sturm: Regen und Wind, Sandsturm: nur (stärkerer) Wind
    for (const [kind, vol] of [['rain', rain * zg * 0.32], ['wind', wind * zg * 0.24]]) { const L = audio.loops[kind]; if (!L) continue; if (L.lastVol == null || Math.abs(L.lastVol - vol) > 0.005) { L.g.gain.setTargetAtTime(vol, t, 0.6); L.lastVol = vol; } }
  }

  return { audio, setVolume, initAudio, unlockAudio, audioSleep, audioWake, syncAudio, spatial, sfxShot, sfxBoom, sfxThunder, sfxSiren, sfxLaunch, sfxIncoming, sfxNuke, sfxWork, sfxHit, uiSfx, updateAudio, WORK_SND };
}
