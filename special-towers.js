// Besondere Türme, zweite Welle (Rush, v316): Raketensilo, Abhörstation, Störsender, Söldnerposten.
// Spiellogik läuft im Simulationsschritt (step), reine Optik pro Bild (fx). G = Getter auf die Live-Werte von game.js.
import { TYPES } from './game-data.js';

// Raketensilo: lädt, solange ein Team es hält (Besitzwechsel = Ladung weg). Voll: Interkontinentalrakete auf die lohnendste
// gegnerische Stelle ohne eigene Truppen. Einschlag: schwerer Schaden im Umkreis (nicht am HQ, nicht an festen Rush-Bauten),
// gegnerische Bohrtürme im Umkreis werden neutral. Die Einschlagstelle ist für alle kurz vorher und nachher aufgedeckt.
export const SILO = { charge: 50, flight: 6, r: 6, dmg: 520, reveal: 8, before: 3.5, warn: 0.85 };
// Störsender: eigene Einheiten im Umkreis sieht der Gegner nur aus nächster Nähe (auch Radar und Drohnen nicht weiter).
export const JAM = { r: 8, close: 3 };
// Söldnerposten: startet mit neutraler Besatzung (grau), danach stellt er dem Besitzer regelmäßig leichte Truppen.
export const MERC = { every: 28, cap: 4, pool: ['soldier', 'soldier', 'atinf'] };
export const NEUTRAL = 'gray';

export function createSpecialTowers(G) {
  let missiles = [], blasts = [], reveals = [], camGlide = null;
  const owned = d => d.owner && d.owner !== NEUTRAL && G.players[d.owner];
  const alive = u => u.alive && !G.stowed(u);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  // ---------- Raketensilo ----------
  function nukeTarget(team) {
    const R = SILO.r, foes = G.units.filter(u => alive(u) && !G.allied(u.team, team) && !u.def.building), mine = G.units.filter(u => alive(u) && G.allied(u.team, team) && u.type !== 'hq' && !G.rushProtected(u)); // HQ und feste Bauten nimmt die Rakete ohnehin aus
    const cand = [...foes.map(u => u.pos), ...G.derricks.filter(d => d.owner && !G.allied(d.owner, team) && d.site < 0).map(d => d.pos)];
    let best = null, bs = 0;
    for (const c of cand) {
      if (mine.some(u => dist(u.pos, c) < R + 1.5)) continue; // nie auf eigene Truppen
      let s = 0; for (const u of foes) { const dd = dist(u.pos, c); if (dd < R) s += (TYPES[u.type].cost || 80) * (1 - 0.5 * dd / R); }
      for (const d of G.derricks) if (d.owner && !G.allied(d.owner, team) && d.site < 0 && dist(d.pos, c) < R) s += 260;
      if (s > bs) { bs = s; best = { x: c.x, z: c.z }; }
    }
    return best;
  }
  function launch(d, to) {
    const team = d.owner, t0 = G.simTime, from = { x: d.pos.x, y: d.pos.y + 0.4, z: d.pos.z }, H = Math.max(16, dist(from, to) * 0.55);
    const m = { team, from, to, ctl: { x: from.x + (to.x - from.x) * 0.1, y: from.y + H * 2, z: from.z + (to.z - from.z) * 0.1 }, t0, dur: SILO.flight, silo: d, mesh: null, puffT: 0 };
    missiles.push(m); d.charge = 0; d.lidT = t0;
    reveals.push({ x: to.x, z: to.z, r: SILO.r + 4, from: t0 + SILO.flight - SILO.before, until: t0 + SILO.flight + SILO.reveal });
    G.toast(G.allied(team, G.ME) ? 'Rakete gestartet! Einschlag in wenigen Sekunden' : 'Achtung: gegnerische Rakete im Anflug!', G.allied(team, G.ME) ? 'ready' : 'lost');
    G.sfxBoom(from, 1.4); camGlide = { x: to.x, z: to.z, from: t0 + SILO.flight * 0.45, until: t0 + SILO.flight + 3 };
  }
  function impact(m) {
    const { x, z } = m.to, R = SILO.r, p = { x, y: G.surfAt(x, z), z };
    for (const v of G.units) {
      if (!alive(v) || v.type === 'hq' || G.rushProtected(v)) continue;
      const dd = dist(v.pos, p); if (dd >= R) continue;
      v.lastBy = m.team; v.hp -= SILO.dmg * (1 - 0.6 * dd / R); v.hitAt = G.simTime; G.updateMembers(v); if (v.hp <= 0) G.kill(v);
    }
    for (const d of G.derricks) if (d.owner && !G.allied(d.owner, m.team) && d.site < 0 && dist(d.pos, p) < R) { const was = d.owner; d.owner = d.claim = null; d.prog = 0; if (was === G.ME) G.toast('Bohrturm durch die Rakete verloren', 'lost'); }
    G.damageFieldWorks(x, z, R, 300);
    blasts.push({ x, z, y: p.y, t: 0, parts: null }); G.shake?.(1.2);
    G.sfxBoom(p, 3); setTimeout(() => G.sfxBoom(p, 2.4), 180); setTimeout(() => G.sfxBoom(p, 1.8), 520);
  }
  function siloStep(d, dt) {
    if (!owned(d)) { d.charge = 0; d.chargeBy = null; return; }
    if (d.chargeBy !== d.owner) { d.charge = 0; d.chargeBy = d.owner; d.warned = false; } // neuer Besitzer: Ladung beginnt von vorn
    if (missiles.some(m => m.silo === d)) return;
    d.charge = Math.min(1, (d.charge || 0) + dt / SILO.charge);
    if (d.charge >= SILO.warn && !d.warned) { d.warned = true; G.toast(G.allied(d.owner, G.ME) ? 'Rakete fast startklar' : 'Gegnerische Rakete fast startklar – Silo einnehmen!', 'select'); }
    if (d.charge >= 1 && (d.retryT = (d.retryT || 0) - dt) <= 0) { d.retryT = 1; const to = nukeTarget(d.owner); if (to) { d.warned = false; launch(d, to); } }
  }
  function missilePos(m, now) {
    const k0 = Math.min(1, Math.max(0, (now - m.t0) / m.dur)), k = Math.pow(k0, 1.35), a = (1 - k) * (1 - k), b = 2 * k * (1 - k), c = k * k;
    const P = { x: a * m.from.x + b * m.ctl.x + c * m.to.x, y: a * m.from.y + b * m.ctl.y + c * (G.surfAt(m.to.x, m.to.z)), z: a * m.from.z + b * m.ctl.z + c * m.to.z };
    const T = { x: 2 * (1 - k) * (m.ctl.x - m.from.x) + 2 * k * (m.to.x - m.ctl.x), y: 2 * (1 - k) * (m.ctl.y - m.from.y) + 2 * k * (G.surfAt(m.to.x, m.to.z) - m.ctl.y), z: 2 * (1 - k) * (m.ctl.z - m.from.z) + 2 * k * (m.to.z - m.ctl.z) };
    return { P, T, k: k0 };
  }

  // ---------- Söldnerposten ----------
  function garrison(d, stage = 1) {
    G.addNeutral();
    d.owner = d.claim = NEUTRAL; d.prog = 1; d.flag.material.color.set('#8d9197');
    const types = ['soldier', 'soldier', 'soldier', 'tank', ...(stage >= 6 ? ['tank'] : []), ...(stage >= 10 ? ['atinf'] : [])];
    for (const type of types) { const p = G.freeSpot(d.pos.x, d.pos.z, type, 4, false); if (!p) continue; const u = G.spawn(type, NEUTRAL, p[0], p[1]); u.built = 1; u.garrison = true; }
  }
  function mercStep(d, dt) {
    if (!owned(d)) { d.mercT = 6; return; }
    if ((d.mercT = (d.mercT ?? 6) - dt) > 0) return; d.mercT = MERC.every;
    const team = d.owner, mine = G.units.filter(u => u.alive && u.team === team && !u.def.building);
    if (mine.filter(u => u.merc).length >= MERC.cap || mine.length >= G.CARD_CAP) return;
    const type = MERC.pool[Math.floor(G.rnd() * MERC.pool.length)], p = G.freeSpot(d.pos.x, d.pos.z, type, 6, false); if (!p) return;
    const u = G.spawn(type, team, p[0], p[1]); u.built = 1; u.merc = true; u.wave = true;
    if (G.visibleAt(u.pos)) G.puff({ x: u.pos.x, y: u.pos.y + 0.6, z: u.pos.z }, '#c8c0a8', 0.35, 0.9, 0.4);
    if (team === G.ME) G.toast(`Söldner schließen sich an: ${TYPES[type].name}`);
  }

  // ---------- Simulationsschritt ----------
  function step(dt) {
    for (const d of G.derricks) { if (d.special === 'silo') siloStep(d, dt); else if (d.special === 'merc') mercStep(d, dt); }
    for (const m of [...missiles]) if (G.simTime - m.t0 >= m.dur) { missiles.splice(missiles.indexOf(m), 1); impact(m); if (m.mesh) { G.scene.remove(m.mesh); m.mesh = null; } }
    reveals = reveals.filter(r => G.simTime < r.until);
  }

  // ---------- Sicht ----------
  // Atomschlag: für alle Seiten kurz vor und nach dem Einschlag aufgedeckt
  const eyes = () => reveals.filter(r => G.simTime >= r.from).map(r => ({ pos: { x: r.x, y: 6, z: r.z }, range: r.r, airRange: r.r, clear: true }));
  // Störsender: Sichtgrenze für Einheit f aus Sicht der Seite side (Infinity = keine Störung)
  function jamLimit(f, side) {
    for (const d of G.derricks) if (d.special === 'jammer' && owned(d) && G.players[d.owner].side !== side && G.allied(f.team, d.owner) && dist(f.pos ?? f, d.pos) <= JAM.r) return JAM.close;
    return Infinity;
  }
  const listening = team => G.derricks.some(d => d.special === 'listen' && owned(d) && G.allied(d.owner, team));

  // ---------- Darstellung ----------
  function label(d) {
    if (d.special === 'silo') { if (missiles.some(m => m.silo === d)) return 'Start!'; return owned(d) ? `Silo ${Math.floor((d.charge || 0) * 100)} %` : 'Silo'; }
    return null;
  }
  function missileMesh(m) {
    const T3 = G.THREE, g = new T3.Group(), col = G.TEAM[m.team]?.main || '#ccc';
    const body = new T3.Group(); g.add(body); // Rakete zeigt entlang +y, wird in Flugrichtung gedreht
    const mat = c => new T3.MeshBasicMaterial({ color: c });
    const add = (geo, c, y) => { const o = new T3.Mesh(geo, mat(c)); o.position.y = y; body.add(o); return o; };
    add(new T3.CylinderGeometry(0.22, 0.24, 1.5, 8), '#e9ebe6', 0); add(new T3.ConeGeometry(0.22, 0.55, 8), '#d0463a', 1.02); add(new T3.CylinderGeometry(0.235, 0.235, 0.18, 8), col, 0.45);
    for (let i = 0; i < 4; i++) { const f = add(new T3.BoxGeometry(0.04, 0.4, 0.34), '#5d636b', -0.6); f.rotation.y = i * Math.PI / 2; f.position.x = Math.sin(i * Math.PI / 2) * 0.22; f.position.z = Math.cos(i * Math.PI / 2) * 0.22; }
    const flame = add(new T3.ConeGeometry(0.2, 0.9, 7), '#ffd04d', -1.15); flame.rotation.x = Math.PI; m.flame = flame;
    g.scale.setScalar(1.25); G.scene.add(g); return g;
  }
  // Atompilz: Blitz, Feuerball, Druckwelle am Boden, Stiel und Pilzkappe aus Rauchkugeln, die aufsteigen und dunkler werden
  function blastParts(b) {
    const T3 = G.THREE, mk = (geo, c, o = 1) => { const m = new T3.Mesh(geo, new T3.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); G.scene.add(m); return m; };
    const p = { flash: mk(new T3.SphereGeometry(1, 14, 10), '#ffffff'), fire: mk(new T3.IcosahedronGeometry(1, 1), '#ffd24a'), ring: mk(new T3.RingGeometry(0.85, 1, 40), '#fff1c4', 0.8), scorch: mk(new T3.CircleGeometry(1, 24), '#1c1916', 0.7), stem: [], cap: [] };
    p.ring.rotation.x = p.scorch.rotation.x = -Math.PI / 2; p.ring.material.side = T3.DoubleSide; p.ring.position.set(b.x, b.y + 0.15, b.z); p.scorch.position.set(b.x, b.y + 0.03, b.z); p.scorch.scale.setScalar(0.01);
    p.flash.position.set(b.x, b.y + 1, b.z); p.fire.position.set(b.x, b.y + 0.8, b.z);
    for (let i = 0; i < 6; i++) p.stem.push(mk(new T3.IcosahedronGeometry(1, 1), '#ff8a3d', 0.95));
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, s = mk(new T3.IcosahedronGeometry(1, 1), '#ff9a40', 0.95); s.userData = { a, r: i % 2 ? 1 : 0.65, h: i % 3 * 0.25 }; p.cap.push(s); }
    p.cap.push(Object.assign(mk(new T3.IcosahedronGeometry(1, 1), '#ffb050', 0.95), { userData: { a: 0, r: 0, h: 0.5 } }));
    return p;
  }
  const BLAST_T = 9; // Sekunden Spielzeit bis der Pilz verweht
  function blastFx(b, dt) {
    b.t += dt; const t = b.t, p = b.parts ||= blastParts(b), col = (m, c) => m.material.color.set(c);
    const fade = Math.max(0, 1 - Math.max(0, t - BLAST_T * 0.6) / (BLAST_T * 0.4));
    p.flash.scale.setScalar(t < 0.6 ? 2 + t * 14 : 0.01); p.flash.material.opacity = Math.max(0, 1 - t / 0.6);
    const fk = Math.min(1, t / 1.2); p.fire.scale.setScalar(4.2 * Math.sin(fk * Math.PI / 2) * (t < 2 ? 1 : Math.max(0.01, 1 - (t - 2) / 1.5))); p.fire.material.opacity = Math.max(0, 1 - Math.max(0, t - 1.5) / 2); col(p.fire, t < 0.5 ? '#fffbe0' : t < 1.2 ? '#ffd24a' : '#ff7a2a');
    const rk = Math.min(1, t / 2.2); p.ring.scale.setScalar(1 + rk * SILO.r * 2.6); p.ring.material.opacity = 0.8 * (1 - rk);
    p.scorch.scale.setScalar(Math.min(1, t / 0.8) * SILO.r * 1.1); p.scorch.material.opacity = 0.7 * Math.min(1, 2 * fade + 0.3);
    const rise = Math.min(1, t / 4.5), top = b.y + 1 + rise * 9, smoke = Math.min(1, Math.max(0, (t - 1.2) / 3)), c = smoke < 0.5 ? '#ff8a3d' : '#8a7f74';
    p.stem.forEach((s, i) => { const f = (i + 1) / p.stem.length; s.position.set(b.x + Math.sin(t * 0.7 + i) * 0.08, b.y + 0.6 + (top - b.y - 1.2) * f, b.z); s.scale.setScalar((1.25 - f * 0.45) * Math.min(1, t / 1)); s.material.opacity = 0.95 * fade; col(s, i < 2 && smoke < 0.7 ? '#c06a3a' : c); });
    const capR = 1.6 + rise * 2.6; p.cap.forEach(s => { const { a, r, h } = s.userData, w = t * 0.35 + a; s.position.set(b.x + Math.sin(w) * capR * r, top + h * 1.2 - r * 0.4, b.z + Math.cos(w) * capR * r); s.scale.setScalar((1.3 + rise * 1.4) * (r ? 1 : 1.4) * Math.min(1, t / 1.4)); s.material.opacity = 0.95 * fade; col(s, smoke < 0.35 ? '#ffb050' : smoke < 0.7 ? '#b9714a' : '#8a7f74'); });
    if (t >= BLAST_T) { for (const m of [p.flash, p.fire, p.ring, p.scorch, ...p.stem, ...p.cap]) { G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } return false; }
    return true;
  }
  function fx(dt, realDt) {
    const now = G.simTime + G.simAcc;
    for (const m of missiles) {
      const { P, T, k } = missilePos(m, now); m.mesh ||= missileMesh(m); m.mesh.visible = true;
      m.mesh.position.set(P.x, P.y, P.z); const L = Math.hypot(T.x, T.y, T.z) || 1; m.mesh.lookAt?.(P.x + T.x / L, P.y + T.y / L, P.z + T.z / L); m.mesh.rotateX?.(Math.PI / 2); // +y der Rakete zeigt in Flugrichtung
      if (m.flame) m.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
      if (dt > 0 && (m.puffT -= dt) <= 0) { m.puffT = 0.04; G.puff({ x: P.x - T.x / L * 1.4, y: P.y - T.y / L * 1.4, z: P.z - T.z / L * 1.4 }, k < 0.2 ? '#f2ede4' : '#d9d4cc', 0.45 + k * 0.3, 1.6, 0, 1.6); }
    }
    for (const d of G.derricks) if (d.special === 'silo' && d.arm) { const open = d.lidT != null && G.simTime - d.lidT < 6; for (const h of d.arm.children) if (h.userData?.s) h.rotation.z += ((open ? h.userData.s * 1.9 : 0) - h.rotation.z) * Math.min(1, realDt * 4); const nose = d.g.userData?.nose; if (nose) nose.visible = !missiles.some(m => m.silo === d) && (d.charge || 0) > 0.5; }
    for (const d of G.derricks) if (d.special === 'jammer') jamRing(d, realDt);
    blasts = blasts.filter(b => blastFx(b, dt));
    if (camGlide && G.simTime >= camGlide.from) { // Kamera gleitet zum Einschlag, damit man das Spektakel sieht
      if (G.simTime > camGlide.until || G.eco.over) camGlide = null;
      else if (!G.params.paused && !G.rushAim) { G.camUserT = performance.now(); const tg = G.target, f = Math.min(1, realDt * 2.4); tg.x += (camGlide.x - tg.x) * f; tg.z += (camGlide.z - tg.z) * f; }
    }
  }
  function jamRing(d, realDt) {
    const T3 = G.THREE;
    if (!d.jamRing) { const m = new T3.Mesh(new T3.RingGeometry(JAM.r - 0.12, JAM.r, 56), new T3.MeshBasicMaterial({ color: '#8fe0ff', transparent: true, opacity: 0.3, depthWrite: false, side: T3.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.set(d.pos.x, d.pos.y + 0.12, d.pos.z); m.renderOrder = 4; G.scene.add(m); d.jamRing = m; }
    const own = d.shownOwner ?? null; d.jamRing.visible = !!own && own !== NEUTRAL && d.g.visible; if (own && G.TEAM[own]) d.jamRing.material.color.set(G.TEAM[own].main);
    d.jamRing.material.opacity = 0.18 + 0.12 * Math.sin(performance.now() / 300);
    if (d.arm) d.arm.rotation.y += realDt * (own ? 2.2 : 0);
  }
  function reset() {
    for (const m of missiles) if (m.mesh) G.scene.remove(m.mesh);
    for (const b of blasts) if (b.parts) for (const m of [b.parts.flash, b.parts.fire, b.parts.ring, b.parts.scorch, ...b.parts.stem, ...b.parts.cap]) G.scene.remove(m);
    missiles = []; blasts = []; reveals = []; camGlide = null;
  }
  // Spielstand: fliegende Rakete wird nicht gespeichert, das Silo startet nach dem Laden sofort neu
  const saveCharge = d => d.special === 'silo' ? (missiles.some(m => m.silo === d) ? 1 : d.charge || 0) : undefined;
  const state = () => ({ missiles, blasts, reveals });
  return { step, fx, eyes, jamLimit, listening, label, garrison, reset, saveCharge, state, nukeTarget, launch };
}
