// Besondere Türme, zweite Welle (Rush, v316): Raketensilo, Abhörstation, Störsender, Söldnerposten.
// Spiellogik läuft im Simulationsschritt (step), reine Optik pro Bild (fx). G = Getter auf die Live-Werte von game.js.
import { TYPES } from './game-data.js';

// Raketensilo: lädt, solange ein Team es hält (Besitzwechsel = Ladung weg). Voll: Interkontinentalrakete auf die lohnendste
// gegnerische Stelle ohne eigene Truppen. Einschlag: schwerer Schaden im Umkreis (nicht am HQ, nicht an festen Rush-Bauten),
// gegnerische Bohrtürme im Umkreis werden neutral. Die Einschlagstelle ist für alle kurz vorher und nachher aufgedeckt.
// flight: Flugzeit (v324: 6 → 11 s, damit man die Rakete kommen sieht), before: Einschlagstelle so lange vorher aufgedeckt und markiert
export const SILO = { charge: 50, flight: 11, r: 6, dmg: 520, reveal: 8, before: 5, warn: 0.85, siren: 7, whistle: 1.8 };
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
    G.sfxLaunch?.(from); G.sfxSiren?.(SILO.siren); G.shake?.(0.6, 2.5); // Start: Triebwerksgrollen, Luftschutzsirene für alle, leichtes Beben
    camGlide = { x: to.x, z: to.z, from: t0 + SILO.flight * 0.55, until: t0 + SILO.flight + 4 };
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
    blasts.push({ x, z, y: p.y, t: 0, parts: null }); G.shake?.(9, 2.6); G.flash?.(1);
    if (G.sfxNuke) G.sfxNuke(p); else { G.sfxBoom(p, 3); setTimeout(() => G.sfxBoom(p, 2.4), 180); }
  }
  function siloStep(d, dt) {
    if (!owned(d)) { d.charge = 0; d.chargeBy = null; return; }
    if (d.chargeBy !== d.owner) { d.charge = 0; d.chargeBy = d.owner; d.warned = false; } // neuer Besitzer: Ladung beginnt von vorn
    if (missiles.some(m => m.silo === d)) return;
    d.charge = Math.min(1, (d.charge || 0) + dt / SILO.charge);
    if (d.charge >= SILO.warn && !d.warned) { d.warned = true; G.toast(G.allied(d.owner, G.ME) ? 'Rakete fast startklar' : 'Gegnerische Rakete fast startklar – Silo einnehmen!', 'select'); }
    if (d.charge >= 1 && (d.retryT = (d.retryT || 0) - dt) <= 0) { d.retryT = 1; const to = nukeTarget(d.owner); if (to) { d.warned = false; launch(d, to); } }
  }
  function missilePos(m, now) { // k0^1.6: schwerfälliger Start, im Sturzflug schneller
    const k0 = Math.min(1, Math.max(0, (now - m.t0) / m.dur)), k = Math.pow(k0, 1.6), a = (1 - k) * (1 - k), b = 2 * k * (1 - k), c = k * k;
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
    for (const m of [...missiles]) {
      if (!m.whistled && G.simTime - m.t0 >= m.dur - SILO.whistle) { m.whistled = true; G.sfxIncoming?.(SILO.whistle); } // Pfeifen im Sturzflug
      if (G.simTime - m.t0 >= m.dur) { missiles.splice(missiles.indexOf(m), 1); impact(m); dropMissile(m); }
    }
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
  // Atompilz: Blitz, Feuerball, Druckring und Staubwalze am Boden, dicker Stiel, Pilzkappe in drei Lagen.
  // Glut innen bleibt einige Sekunden orange, außen wird der Rauch braun-grau, danach verweht alles.
  const mix = (a, b, f) => { const h = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), A = h(a), B = h(b); f = Math.min(1, Math.max(0, f)); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * f).toString(16).padStart(2, '0')).join(''); };
  function blastParts(b) {
    const T3 = G.THREE, mk = (geo, c, o = 1, lit = false) => { const opt = { color: c, transparent: true, opacity: o, depthWrite: false }; const m = new T3.Mesh(geo, lit && G.toon ? G.toon(c, opt) : new T3.MeshBasicMaterial(opt)); G.scene.add(m); return m; };
    const ball = () => new T3.IcosahedronGeometry(1, 1);
    const p = { flash: mk(new T3.SphereGeometry(1, 14, 10), '#ffffff'), fire: mk(ball(), '#ffd24a'), ring: mk(new T3.RingGeometry(0.85, 1, 40), '#fff1c4', 0.8), scorch: mk(new T3.CircleGeometry(1, 24), '#1c1916', 0.7), stem: [], cap: [], dust: [] };
    p.ring.rotation.x = p.scorch.rotation.x = -Math.PI / 2; p.ring.material.side = T3.DoubleSide; p.ring.position.set(b.x, b.y + 0.15, b.z); p.scorch.position.set(b.x, b.y + 0.03, b.z); p.scorch.scale.setScalar(0.01);
    p.flash.position.set(b.x, b.y + 1, b.z); p.fire.position.set(b.x, b.y + 0.8, b.z);
    for (let i = 0; i < 9; i++) p.stem.push(Object.assign(mk(ball(), '#ff8a3d', 0.95, true), { userData: { i } }));
    for (const [n, r, h] of [[14, 1, 0], [10, 0.62, 0.55], [6, 0.3, 1.0]]) for (let i = 0; i < n; i++) p.cap.push(Object.assign(mk(ball(), '#ff9a40', 0.95, true), { userData: { a: i / n * Math.PI * 2 + h, r, h } }));
    p.cap.push(Object.assign(mk(ball(), '#ffb050', 0.95, true), { userData: { a: 0, r: 0, h: 1.25 } }));
    for (let i = 0; i < 12; i++) p.dust.push(Object.assign(mk(ball(), '#f0dcb4', 0.75, true), { userData: { a: i / 12 * Math.PI * 2 } }));
    return p;
  }
  const BLAST_T = 11; // Sekunden Spielzeit bis der Pilz verweht
  const blastMeshes = p => [p.flash, p.fire, p.ring, p.scorch, ...p.stem, ...p.cap, ...p.dust];
  function blastFx(b, dt) {
    b.t += dt; const t = b.t, p = b.parts ||= blastParts(b), col = (m, c) => m.material.color.set(c);
    const fade = Math.max(0, 1 - Math.max(0, t - BLAST_T * 0.62) / (BLAST_T * 0.38));
    p.flash.scale.setScalar(t < 0.6 ? 2 + t * 16 : 0.01); p.flash.material.opacity = Math.max(0, 1 - t / 0.6);
    const fk = Math.min(1, t / 1.1); p.fire.scale.setScalar(4.6 * Math.sin(fk * Math.PI / 2) * (t < 1.8 ? 1 : Math.max(0.01, 1 - (t - 1.8) / 1.6))); p.fire.material.opacity = Math.max(0, 1 - Math.max(0, t - 1.6) / 1.8); col(p.fire, t < 0.5 ? '#fffbe0' : t < 1.2 ? '#ffd24a' : '#ff7a2a');
    const rk = Math.min(1, t / 2.2); p.ring.scale.setScalar(1 + rk * SILO.r * 2.6); p.ring.material.opacity = 0.8 * (1 - rk);
    p.scorch.scale.setScalar(Math.min(1, t / 0.8) * SILO.r * 1.1); p.scorch.material.opacity = 0.7 * Math.min(1, 2 * fade + 0.3);
    const rise = 1 - Math.pow(1 - Math.min(1, t / 5), 2), top = b.y + 2 + rise * 10, glow = Math.min(1, Math.max(0, (t - 2) / 4)); // glow 0 = glühend, 1 = Rauch
    p.stem.forEach(s => { const { i } = s.userData, f = (i + 0.5) / p.stem.length, wob = Math.sin(t * 0.8 + i * 1.7) * 0.12;
      s.position.set(b.x + wob, b.y + 0.4 + (top - b.y - 1.6) * f, b.z - wob); s.scale.setScalar((1.9 - f * 0.9) * Math.min(1, t / 0.9));
      s.material.opacity = 0.95 * fade; col(s, mix(f > 0.5 ? '#ffb050' : '#ff7a2a', '#8c7d70', glow * (1.2 - f * 0.5))); });
    const capR = 1.8 + rise * 3.0;
    p.cap.forEach(s => { const { a, r, h } = s.userData, w = t * 0.3 + a;
      s.position.set(b.x + Math.sin(w) * capR * r, top + h * 1.3 * (0.6 + rise * 0.6) - (r === 1 ? 0.5 : 0), b.z + Math.cos(w) * capR * r);
      s.scale.setScalar((1.4 + rise * 1.5) * (r === 1 ? 1 : r ? 1.15 : 1.5) * Math.min(1, t / 1.3)); s.material.opacity = 0.95 * fade;
      col(s, r === 1 ? mix('#ff8a3d', '#7c6e62', glow * 1.1) : mix(h > 0.9 ? '#ffd27a' : '#ffa04a', h > 0.9 ? '#b0a496' : '#958676', glow)); }); // Unterseite glüht am längsten
    const dk = 1 - Math.pow(1 - Math.min(1, t / 2.8), 2);
    p.dust.forEach(s => { const { a } = s.userData, R = 0.8 + dk * SILO.r * 1.15; s.position.set(b.x + Math.sin(a + t * 0.05) * R, b.y + 0.35 + dk * 0.3, b.z + Math.cos(a + t * 0.05) * R);
      s.scale.setScalar((0.6 + dk * 1.0) * Math.min(1, t / 0.4)); s.material.opacity = 0.75 * fade * Math.max(0, 1 - Math.max(0, t - 5) / 5); col(s, mix('#f0dcb4', '#bcae9c', dk)); });
    if (t >= BLAST_T) { for (const m of blastMeshes(p)) { G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } return false; }
    return true;
  }
  function dropMissile(m) { for (const o of [m.mesh, m.mark]) if (o) { G.scene.remove(o); o.traverse?.(c => { c.geometry?.dispose(); c.material?.dispose(); }); } m.mesh = m.mark = null; }
  // Zielmarkierung am Boden: roter Ring mit Fadenkreuz, pulsiert schneller, je näher der Einschlag
  function markMesh(m) {
    const T3 = G.THREE, g = new T3.Group(), mat = () => new T3.MeshBasicMaterial({ color: '#ff3b2e', transparent: true, opacity: 0.7, depthWrite: false, side: T3.DoubleSide });
    const ring = new T3.Mesh(new T3.RingGeometry(SILO.r - 0.3, SILO.r, 48), mat()), inner = new T3.Mesh(new T3.RingGeometry(1.1, 1.4, 24), mat());
    for (const o of [ring, inner]) { o.rotation.x = -Math.PI / 2; g.add(o); }
    for (let i = 0; i < 4; i++) { const b = new T3.Mesh(new T3.PlaneGeometry(0.22, SILO.r * 0.55), mat()); b.rotation.x = -Math.PI / 2; b.rotation.z = i * Math.PI / 2; const a = i * Math.PI / 2; b.position.set(Math.sin(a) * SILO.r * 0.55, 0, Math.cos(a) * SILO.r * 0.55); b.rotation.set(-Math.PI / 2, 0, a); g.add(b); }
    g.position.set(m.to.x, G.surfAt(m.to.x, m.to.z) + 0.2, m.to.z); g.renderOrder = 5; G.scene.add(g); return g;
  }
  function fx(dt, realDt) {
    const now = G.simTime + G.simAcc;
    for (const m of missiles) {
      const left = m.t0 + m.dur - now;
      if (left <= SILO.before) { m.mark ||= markMesh(m); const pulse = 0.5 + 0.5 * Math.sin(now * (6 + (SILO.before - left) * 3)); m.mark.children.forEach(c => { c.material.opacity = 0.35 + 0.55 * pulse; }); m.mark.rotation.y += realDt * 0.6; m.mark.scale.setScalar(1 + 0.04 * pulse); }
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
    for (const m of missiles) dropMissile(m);
    for (const b of blasts) if (b.parts) for (const m of blastMeshes(b.parts)) G.scene.remove(m);
    missiles = []; blasts = []; reveals = []; camGlide = null;
  }
  // Spielstand: fliegende Rakete wird nicht gespeichert, das Silo startet nach dem Laden sofort neu
  const saveCharge = d => d.special === 'silo' ? (missiles.some(m => m.silo === d) ? 1 : d.charge || 0) : undefined;
  const state = () => ({ missiles, blasts, reveals });
  return { step, fx, eyes, jamLimit, listening, label, garrison, reset, saveCharge, state, nukeTarget, launch };
}
