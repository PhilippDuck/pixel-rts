// Wetter-Optik im Rush (v320): Regen als fallende Striche in der Welt, Blitze mit Donner, dunkleres Licht,
// raue See (Schaumkronen, dunkleres Wasser, Gischt und schaukelnde Schiffe). Reine Darstellung pro Bild, keine Spiellogik.
// G = Getter auf die Live-Werte von game.js (THREE, scene, target, sun, hemi, seaMesh, waterTiles, units, ...).

export const STORM_FX = { rain: 420, box: 26, top: 14, fall: 26, foam: 160, flashEvery: [4, 11], dim: 0.42, sea: '#8a97a6', dust: 360, dustSpeed: 16, sandDim: 0.25 };

export function createWeatherFx(G) {
  const T = () => G.THREE;
  let twist = null, kt = 0, rain = null, foam = null, bolt = null, dust = null, grains = [], ks = 0, drops = [], caps = [], k = 0, nextFlash = 3, flash = null, base = null, seaTinted = false;
  const rnd = Math.random; let M = null, R = null, V = null;
  const mix = (a, b, f) => { const h = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), A = h(a), B = h(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * Math.min(1, Math.max(0, f))).toString(16).padStart(2, '0')).join(''); };
  // Schiffe schaukeln: u.roll wird in renderInterp zur Neigung addiert (kleine Boote stärker)
  function roll(k, now) { for (const u of G.units) if (u.def.dom === 'sea' || u.afloat) u.roll = k ? k * (u.def.hp < 300 || u.afloat ? 0.2 : 0.09) * Math.sin(now * (1.4 + (u.uid % 5) * 0.12) + (u.uid || 0)) : 0; }
  function build() {
    const THREE = T(); M = new THREE.Matrix4(); R = new THREE.Matrix4(); V = new THREE.Vector3();
    rain = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.75, 0.035), new THREE.MeshBasicMaterial({ color: '#b9c8da', transparent: true, opacity: 0.55, depthWrite: false }), STORM_FX.rain);
    rain.layers.set(1); rain.frustumCulled = false; rain.renderOrder = 6; G.scene.add(rain);
    drops = Array.from({ length: STORM_FX.rain }, () => ({ x: 0, y: -1, z: 0, v: 0 }));
    foam = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.04, 0.16), new THREE.MeshBasicMaterial({ color: '#eef4f8' }), STORM_FX.foam);
    foam.frustumCulled = false; G.scene.add(foam); caps = Array.from({ length: STORM_FX.foam }, () => ({ x: 0, z: 0, t: 1, life: 1, s: 1 }));
    bolt = new THREE.Group(); bolt.visible = false; G.scene.add(bolt);
    // Sandsturm: flache, ockerfarbene Schlieren, die waagerecht mit dem Sturm über den Boden jagen
    dust = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.04, 0.05), new THREE.MeshBasicMaterial({ color: '#d9b77e', transparent: true, opacity: 0.6, depthWrite: false }), STORM_FX.dust);
    dust.layers.set(1); dust.frustumCulled = false; dust.renderOrder = 6; G.scene.add(dust); grains = Array.from({ length: STORM_FX.dust }, () => ({ x: 0, y: 0, z: 0, t: 1, life: 1, on: false }));
  }
  // Blitz: Zickzack aus dünnen, hellen Balken vom Himmel bis zum Boden; Donner je nach Entfernung später und dumpfer
  function strike() {
    const THREE = T(), tg = G.target, x = tg.x + (rnd() - 0.5) * 22, z = tg.z + (rnd() - 0.5) * 22, gy = G.surfAt(x, z);
    while (bolt.children.length) { const c = bolt.children.pop(); c.geometry.dispose(); c.material.dispose(); }
    let px = x + (rnd() - 0.5) * 3, py = gy + 20, pz = z + (rnd() - 0.5) * 3; const mat = () => new THREE.MeshBasicMaterial({ color: '#f4f8ff' });
    const seg = (ax, ay, az, bx, by, bz, w) => { const L = Math.hypot(bx - ax, by - ay, bz - az), m = new THREE.Mesh(new THREE.BoxGeometry(w, L, w), mat()); m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); m.lookAt?.(bx, by, bz); m.rotateX?.(Math.PI / 2); m.layers.set(1); bolt.add(m); };
    for (let i = 0; i < 9; i++) { const f = (i + 1) / 9, nx = i === 8 ? x : x + (px - x) * (1 - f) + (rnd() - 0.5) * 1.6, ny = gy + 20 * (1 - f), nz = i === 8 ? z : z + (pz - z) * (1 - f) + (rnd() - 0.5) * 1.6; seg(px, py, pz, nx, ny, nz, 0.12); if (i === 3 || i === 5) seg(nx, ny, nz, nx + (rnd() - 0.5) * 3, ny - 2.5, nz + (rnd() - 0.5) * 3, 0.06); px = nx; py = ny; pz = nz; }
    bolt.visible = true; const near = Math.min(1, Math.hypot(x - tg.x, z - tg.z) / 16);
    flash = { t: 0, near }; G.thunder?.({ x, y: gy, z }, near);
    if (G.visibleAt({ x, y: gy, z })) G.puff({ x, y: gy + 0.3, z }, '#fff3c4', 0.5, 0.5, 0.6);
  }
  // sand: { at(x, z) Dichte 0…1, dir: [dx, dz] Zugrichtung } oder null
  function update(dt, realDt, storm, wind = [0.35, 0.18], sand = null, tw = null) {
    if (!rain) build();
    k += ((storm ? 1 : 0) - k) * Math.min(1, realDt * 0.6); if (Math.abs(k - (storm ? 1 : 0)) < 0.01) k = storm ? 1 : 0;
    const on = k > 0.01; rain.visible = foam.visible = on;
    // Licht: dunkler im Sturm, kurze Blitzhelligkeit
    if (!base || G.sun.intensity !== base.setSun || G.hemi.intensity !== base.setHemi) base = { sun: G.sun.intensity, hemi: G.hemi.intensity }; // von außen geändert (oder erstes Bild): neue Grundhelligkeit
    const here = sand ? sand.at(G.target.x, G.target.z) : 0; ks += (here - ks) * Math.min(1, realDt * 1.2); if (ks < 0.005) ks = 0;
    let lk = 1 - STORM_FX.dim * k - STORM_FX.sandDim * ks;
    if (flash) { flash.t += realDt; const f = flash.t; const b = f < 0.06 ? 1 : f < 0.12 ? 0.2 : f < 0.2 ? 0.8 : f < 0.32 ? 0.15 : 0; lk += b * (1.6 - flash.near * 0.8); if (f > 0.32) { flash = null; bolt.visible = false; } }
    G.sun.intensity = base.setSun = base.sun * lk; G.hemi.intensity = base.setHemi = base.hemi * Math.max(0.5, lk);
    // Wasser: dunkler und grauer
    if (G.seaMesh) { const want = k > 0.05; if (want || seaTinted) { G.seaMesh.material.color.set(mix('#ffffff', STORM_FX.sea, k)); seaTinted = want; } }
    sandDust(realDt, sand); kt = tornadoFx(realDt, tw, dt <= 0);
    if (!on) { roll(0); return; }
    // Regen: Striche fallen schräg mit dem Wind in einem Kasten um die Kameramitte
    const tg = G.target, B = STORM_FX.box, sx = wind[0] * 18, sz = wind[1] * 18, n = Math.round(STORM_FX.rain * k); R.makeRotationFromEuler(new (T().Euler)(sz * 0.02, 0, -sx * 0.02)); // eine Neigung für alle Striche
    for (let i = 0; i < drops.length; i++) { const d = drops[i];
      if (i >= n) { M.makeScale(0, 0, 0); rain.setMatrixAt(i, M); continue; }
      if (d.y < G.surfAt(d.x, d.z) || d.v === 0) { d.x = tg.x + (rnd() - 0.5) * B; d.z = tg.z + (rnd() - 0.5) * B; d.y = STORM_FX.top * (0.4 + rnd() * 0.8); d.v = STORM_FX.fall * (0.85 + rnd() * 0.3); }
      d.y -= d.v * realDt; d.x += sx * realDt; d.z += sz * realDt;
      M.copy(R); M.setPosition(d.x, d.y, d.z); rain.setMatrixAt(i, M); }
    rain.instanceMatrix.needsUpdate = true; rain.material.opacity = 0.55 * k;
    // Schaumkronen: entstehen auf dem Wasser, strecken sich mit dem Wind und vergehen
    const W = G.waterTiles(); const nf = W.length ? Math.round(STORM_FX.foam * k) : 0, ang = Math.atan2(sx, sz);
    for (let i = 0; i < caps.length; i++) { const c = caps[i];
      if (i >= nf) { M.makeScale(0, 0, 0); foam.setMatrixAt(i, M); continue; }
      c.t += realDt / c.life; if (c.t >= 1) { const t = W[(rnd() * W.length) | 0]; c.x = t[0] + (rnd() - 0.5); c.z = t[1] + (rnd() - 0.5); c.t = 0; c.life = 0.9 + rnd() * 1.4; c.s = 0.6 + rnd() * 0.9; }
      c.x += sx * 0.05 * realDt; c.z += sz * 0.05 * realDt; const g = Math.sin(c.t * Math.PI) * c.s;
      M.makeRotationY(ang); M.scale(V.set(g * (0.8 + c.t), 1, g)); M.setPosition(c.x, 0.03, c.z); foam.setMatrixAt(i, M); }
    foam.instanceMatrix.needsUpdate = true;
    // Schiffe schaukeln, kleine Boote mehr; gelegentlich Gischt am Bug
    const now = performance.now() / 1000; roll(k, now);
    if (dt > 0 && rnd() < realDt * 6 * k) { const ships = G.units.filter(u => u.alive && u.def.dom === 'sea' && u.g.visible && u.moving); const u = ships[(rnd() * ships.length) | 0]; if (u) G.puff({ x: u.pos.x + Math.sin(u.heading) * 0.8, y: 0.35, z: u.pos.z + Math.cos(u.heading) * 0.8 }, '#e8f1f6', 0.28, 0.7, 0.6, 1.2); }
    // Blitze in unregelmäßigen Abständen (nur bei vollem Sturm und laufendem Spiel)
    if (k > 0.8 && dt > 0 && (nextFlash -= realDt) <= 0) { const [a, b] = STORM_FX.flashEvery; nextFlash = a + rnd() * (b - a); strike(); }
  }
  // Wirbelsturm: Trichter aus gestapelten, gegeneinander drehenden Ringen, unten schmal und schlingernd, dazu kreisende Trümmer,
  // eine Staubwalze am Boden und in der Vorwarnung ein pulsierender Ring am Aufsetzpunkt. tw = weather.tornadoAt() oder null.
  const TW = { layers: 11, h: 13, debris: 30 };
  function buildTwister() {
    const THREE = T(), g = new THREE.Group(), mat = (c, o) => { const m = G.toon ? G.toon(c, { transparent: true, opacity: o, depthWrite: false, flatShading: true }) : new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false }); return m; };
    const rings = []; for (let i = 0; i < TW.layers; i++) { const f = i / (TW.layers - 1), r0 = 0.3 + Math.pow(f, 1.6) * 3.2, r1 = 0.3 + Math.pow(Math.min(1, f + 1 / TW.layers), 1.6) * 3.2;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, TW.h / TW.layers * 1.15, 7, 1, true), mat(i % 2 ? '#7d858d' : '#6a7279', 0.62 + 0.2 * (1 - f))); m.material.side = THREE.DoubleSide; m.position.y = (i + 0.5) * TW.h / TW.layers; m.layers.set(1); g.add(m); rings.push(m); }
    const debris = []; for (let i = 0; i < TW.debris; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.12 + Math.random() * 0.2, 0.08, 0.12 + Math.random() * 0.15), new THREE.MeshBasicMaterial({ color: ['#4a3b2a', '#5d636b', '#3d5a2a', '#6b5a44'][i % 4] })); m.userData = { a: Math.random() * 6.3, h: Math.random(), r: 0.6 + Math.random() * 0.8, s: 2 + Math.random() * 2.5 }; m.layers.set(1); g.add(m); debris.push(m); }
    const dustRing = []; for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), mat('#9a8a70', 0.55)); m.userData = { a: i / 10 * Math.PI * 2 }; m.layers.set(1); g.add(m); dustRing.push(m); }
    const warn = new THREE.Mesh(new THREE.RingGeometry(2.6, 3, 40), new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); warn.rotation.x = -Math.PI / 2; warn.layers.set(1);
    G.scene.add(g); G.scene.add(warn); return { g, rings, debris, dustRing, warn };
  }
  function tornadoFx(realDt, tw, paused) {
    if (!tw) { if (twist) { twist.g.visible = false; twist.warn.visible = false; } kt = Math.max(0, kt - realDt); return 0; }
    twist ||= buildTwister(); const now = performance.now() / 1000, y0 = G.surfAt(tw.x, tw.z);
    twist.warn.visible = !tw.on; twist.warn.position.set(tw.x, Math.max(0, y0) + 0.08, tw.z); twist.warn.material.opacity = 0.35 + 0.35 * Math.abs(Math.sin(now * 3)); twist.warn.scale.setScalar(1 + 0.08 * Math.sin(now * 6));
    const grow = tw.on ? Math.min(1, tw.t / 3, Math.max(0, tw.left) / 3) : 0; twist.g.visible = grow > 0.02; if (!twist.g.visible) return 0;
    const spin = paused ? 0 : realDt; twist.g.position.set(tw.x, Math.max(0, y0), tw.z);
    twist.rings.forEach((m, i) => { const f = i / (twist.rings.length - 1); m.rotation.y += spin * (5 - f * 3) * (i % 2 ? 1 : -0.6); m.position.x = Math.sin(now * 1.3 + f * 2.2) * f * 0.9; m.position.z = Math.cos(now * 1.1 + f * 1.7) * f * 0.7; m.scale.set(grow, grow, grow); m.position.y = (i + 0.5) * TW.h / TW.layers * grow; });
    twist.debris.forEach(m => { const u = m.userData; u.a += spin * u.s; const h = u.h * TW.h * 0.75 * grow, r = (0.5 + u.h * 2.6) * u.r * grow; m.position.set(Math.sin(u.a) * r, h, Math.cos(u.a) * r); m.rotation.x += spin * 7; m.rotation.y += spin * 5; });
    twist.dustRing.forEach(m => { const u = m.userData; u.a += spin * 3; const r = 1.6 + Math.sin(now * 2 + u.a) * 0.4; m.position.set(Math.sin(u.a) * r * grow, 0.4, Math.cos(u.a) * r * grow); m.scale.setScalar(0.7 * grow + 0.2); });
    if (!paused && Math.random() < realDt * 8 * grow) G.puff({ x: tw.x + (Math.random() - 0.5) * 3, y: Math.max(0, y0) + 0.3, z: tw.z + (Math.random() - 0.5) * 3 }, '#a8977a', 0.5, 1.1, 0.8, 1.2);
    return grow * Math.max(0, 1 - Math.hypot(tw.x - G.target.x, tw.z - G.target.z) / 26); // Lautstärke: nah an der Kameramitte lauter
  }
  function sandDust(realDt, sand) {
    const show = !!sand && sand.active; dust.visible = show; if (!show) return;
    const tg = G.target, B = STORM_FX.box, [dx, dz] = sand.dir, ang = Math.atan2(dx, dz) + Math.PI / 2;
    for (let i = 0; i < grains.length; i++) { const g = grains[i];
      g.t += realDt / g.life;
      if (g.t >= 1) { g.x = tg.x + (Math.random() - 0.5) * B; g.z = tg.z + (Math.random() - 0.5) * B; g.y = G.surfAt(g.x, g.z) + 0.1 + Math.random() * 2.2; g.t = 0; g.life = 0.5 + Math.random() * 0.7; const d = sand.at(g.x, g.z); g.on = Math.random() < d * 1.2; g.s = 0.6 + d * 0.9; }
      g.x += dx * STORM_FX.dustSpeed * realDt; g.z += dz * STORM_FX.dustSpeed * realDt; g.y += Math.sin(g.t * 9 + i) * 0.4 * realDt;
      const sc = g.on ? Math.sin(g.t * Math.PI) * g.s : 0; M.makeRotationY(ang); M.scale(V.set(sc * 1.4, 1, sc)); M.setPosition(g.x, g.y, g.z); dust.setMatrixAt(i, M); }
    dust.instanceMatrix.needsUpdate = true;
  }
  function reset() { kt = 0; if (twist) { twist.g.visible = false; twist.warn.visible = false; } k = 0; flash = null; if (bolt) bolt.visible = false; if (rain) rain.visible = foam.visible = dust.visible = false; ks = 0; if (base) { G.sun.intensity = base.setSun = base.sun; G.hemi.intensity = base.setHemi = base.hemi; } if (G.seaMesh && seaTinted) { G.seaMesh.material.color.set('#ffffff'); seaTinted = false; } if (G.units) roll(0); nextFlash = 3; }
  return { update, reset, strike, level: () => k, sandLevel: () => ks, tornadoLevel: () => kt };
}
