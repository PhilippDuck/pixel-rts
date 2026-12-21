// AR-Zuschauen auf der Meta Quest (WebXR, v375): stellt das laufende Gefecht als Miniatur in den Raum.
// Reine Darstellung. game.js lädt dieses Modul nur, wenn der Quest-Browser AR unterstützt (graphics.js `arSupported`).
// `G` liefert Live-Werte aus game.js. Der Pixel-Shader läuft hier nicht (er braucht die feste Kamera des Spiels),
// deshalb zeichnet dieses Modul den Kriegsnebel als eigene Geometrie.
//
// Bedienung: kneifen (oder Trigger) und ziehen = verschieben, mit beiden Händen = drehen und zoomen.

export const AR = { length: 1.3, ahead: 0.95, below: 0.6, minScale: 0.002, maxScale: 0.08, fogEvery: 0.4, panelEvery: 0.5, run: 6, cover: 1.2 };

// Zwei-Hand-Griff: neue Lage aus Lage und Handpunkten beim Zugreifen. Punkte { x, y, z }, Lage { x, y, z, rot, scale }.
export function twoHandPose(start, a0, b0, a1, b1, min = AR.minScale, max = AR.maxScale) {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y, b0.z - a0.z), d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y, b1.z - a1.z);
  const scale = Math.min(max, Math.max(min, start.scale * (d0 > 0.01 ? d1 / d0 : 1))), k = scale / start.scale;
  const flat0 = Math.hypot(b0.x - a0.x, b0.z - a0.z), flat1 = Math.hypot(b1.x - a1.x, b1.z - a1.z);
  // Hände fast übereinander: Drehwinkel wäre zufällig
  const turn = flat0 < 0.03 || flat1 < 0.03 ? 0 : Math.atan2(b1.x - a1.x, b1.z - a1.z) - Math.atan2(b0.x - a0.x, b0.z - a0.z);
  const m0 = [(a0.x + b0.x) / 2, (a0.y + b0.y) / 2, (a0.z + b0.z) / 2], m1 = [(a1.x + b1.x) / 2, (a1.y + b1.y) / 2, (a1.z + b1.z) / 2];
  const dx = (start.x - m0[0]) * k, dy = (start.y - m0[1]) * k, dz = (start.z - m0[2]) * k, c = Math.cos(turn), s = Math.sin(turn);
  return { x: m1[0] + dx * c + dz * s, y: m1[1] + dy, z: m1[2] - dx * s + dz * c, rot: start.rot + turn, scale };
}

// Unerforschte Kacheln zu kurzen Streifen zusammenfassen: [x0, z, Breite, Höhe], begrenzt, damit die Abdeckung dem Gelände folgt
export function coverRuns({ N, X0, X1, Z0, Z1 }, hidden, height, maxRun = AR.run) {
  const out = [];
  for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) {
    if (!hidden(j * N + i)) continue;
    let n = 0, h = 0;
    while (n < maxRun && i + n < X1 && hidden(j * N + i + n)) { h = Math.max(h, height(j * N + i + n)); n++; }
    out.push([i, j, n, h]); i += n - 1;
  }
  return out;
}

export function createArView(G) {
  const { THREE, renderer, scene } = G;
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 30); cam.layers.enable(1); // Ebene 1: Regen, Bauvorschau usw.
  const pose = { x: 0, y: 0, z: 0, rot: 0, scale: 0.01 }, head = new THREE.Vector3(), look = new THREE.Vector3();
  const hands = [0, 1].map(i => {
    const c = renderer.xr.getController(i), h = { c, held: false };
    c.addEventListener('selectstart', () => { h.held = true; grab = null; });
    for (const ev of ['selectend', 'disconnected']) c.addEventListener(ev, () => { h.held = false; grab = null; });
    return h;
  });
  let session = null, placed = false, grab = null, fog = null, fogT = 0, panel = null, panelT = 0, frames = 0, fps = 0, fpsT = 0, rings = [], before = null;

  renderer.xr.addEventListener('sessionend', stop); // erst wenn Three.js Auflösung und Bildtakt zurückgestellt hat

  async function start() {
    if (session) return;
    const s = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] });
    session = s; placed = false; grab = null; fogT = panelT = fpsT = frames = fps = 0; for (const h of hands) h.held = false;
    before = { background: scene.background };
    try {
      renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
      await renderer.xr.setSession(s); renderer.xr.setFoveation(1);
      if (session !== s) return; // während des Starts schon wieder beendet
      scene.background = null; // Kamerabild scheint durch
      G.onStart();
    } catch (e) { await s.end().catch(() => {}); stop(); throw e; }
  }
  function stop() {
    if (!session) return; session = null;
    renderer.xr.enabled = false;
    scene.background = before.background; scene.position.set(0, 0, 0); scene.rotation.set(0, 0, 0); scene.scale.setScalar(1); scene.updateMatrixWorld(true);
    dropFog(); dropRings(); if (panel) { scene.remove(panel.mesh); panel.mesh.geometry.dispose(); panel.mesh.material.dispose(); panel.tex.dispose(); panel = null; }
    G.onStop();
  }

  // Erstes Bild: Karte vor den Betrachter stellen, lange Seite quer
  function place() {
    const w = G.X1 - G.X0, d = G.Z1 - G.Z0;
    look.set(0, 0, -1).applyQuaternion(cam.quaternion); look.y = 0; if (look.lengthSq() < 1e-4) look.set(0, 0, -1); look.normalize();
    pose.scale = AR.length / Math.max(w, d);
    pose.x = head.x + look.x * AR.ahead; pose.z = head.z + look.z * AR.ahead; pose.y = Math.max(0.25, head.y - AR.below);
    pose.rot = Math.atan2(-look.x, -look.z) + (d > w ? Math.PI / 2 : 0);
    placed = true;
  }
  function gestures() {
    const held = hands.filter(h => h.held && h.c.visible);
    if (!held.length) { grab = null; return; }
    if (!grab || grab.n !== held.length) grab = { n: held.length, pose: { ...pose }, at: held.map(h => h.c.position.clone()) };
    const at = held.map(h => h.c.position), s = grab.pose;
    if (grab.n === 1) { pose.x = s.x + at[0].x - grab.at[0].x; pose.y = s.y + at[0].y - grab.at[0].y; pose.z = s.z + at[0].z - grab.at[0].z; }
    else Object.assign(pose, twoHandPose(s, grab.at[0], grab.at[1], at[0], at[1]));
  }

  // ---------- Kriegsnebel: dunkle Blöcke über Unerforschtem, Schleier auf erkundeten Kacheln außer Sicht, Wetterschwaden ----------
  function dropFog() { if (!fog) return; scene.remove(fog.veil, fog.cover); fog.veil.geometry.dispose(); fog.veil.material.dispose(); fog.tex.dispose(); fog.cover.geometry.dispose(); fog.cover.material.dispose(); fog.cover.dispose(); fog = null; }
  function buildFog() {
    dropFog();
    const { N, X0, X1, Z0, Z1, HALF, TH, WALL } = G, pos = [], uv = [], idx = []; let v = 0;
    for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) {
      const k = j * N + i, x = i - HALF, z = j - HALF, flat = TH[k] <= 0 ? 0 : WALL[k] ? G.surfAt(x + 0.5, z + 0.5) : null, h = flat == null ? G.cornerH(i, j) : [flat, flat, flat, flat];
      pos.push(x, h[0] + 0.06, z, x + 1, h[1] + 0.06, z, x + 1, h[2] + 0.06, z + 1, x, h[3] + 0.06, z + 1);
      for (let n = 0; n < 4; n++) uv.push((i + 0.5) / N, (j + 0.5) / N); // Kachelmitte: jede Kachel hat genau eine Farbe
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2); v += 4;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    const data = new Uint8Array(N * N * 4), tex = new THREE.DataTexture(data, N, N); tex.minFilter = tex.magFilter = THREE.NearestFilter;
    const veil = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })); veil.renderOrder = 1;
    const cover = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#141d30' }), Math.max(1, (X1 - X0) * (Z1 - Z0))); cover.count = 0; cover.frustumCulled = false;
    scene.add(veil, cover); fog = { veil, cover, data, tex, src: G.fogData, ver: G.landVer, hiddenN: -1 };
  }
  function updateFog() {
    if (!fog || fog.src !== G.fogData || fog.ver !== G.landVer) buildFog();
    const on = G.fogOn, mist = G.mist(), src = G.fogData, { N, HALF, TH } = G, { data } = fog; let hiddenN = 0;
    for (let k = 0, o = 0; k < N * N; k++, o += 4) {
      const seen = !on || src[o] > 0, dim = on && seen && !src[o + 1] ? 0.5 : 0; if (!seen) hiddenN++;
      const m = mist && seen ? Math.min(0.85, mist.data[(((k / N) | 0) / mist.cell | 0) * mist.n * 4 + ((k % N) / mist.cell | 0) * 4] / 255) : 0, a = dim + m * (1 - dim), f = a ? m * (1 - dim * 0.5) / a : 0;
      data[o] = f * (mist?.col[0] ?? 0) * 255; data[o + 1] = f * (mist?.col[1] ?? 0) * 255; data[o + 2] = f * (mist?.col[2] ?? 0) * 255; data[o + 3] = a * 255;
    }
    fog.tex.needsUpdate = true;
    if (hiddenN === fog.hiddenN) return; fog.hiddenN = hiddenN; // Erkundung nimmt nur zu
    const m = new THREE.Matrix4(), runs = on ? coverRuns(G, k => !src[k * 4], k => Math.max(0, TH[k]) * G.RELIEF) : [];
    runs.forEach(([i, j, n, h], q) => { const H = h + AR.cover; m.makeScale(n, H, 1); m.setPosition(i - HALF + n / 2, H / 2 - 0.02, j - HALF + 0.5); fog.cover.setMatrixAt(q, m); });
    fog.cover.count = runs.length; fog.cover.instanceMatrix.needsUpdate = true;
  }

  // ---------- Ringe um die Bohrtürme in der Farbe des bekannten Besitzers ----------
  function dropRings() { for (const r of rings) { if (r.hid) r.d.g.visible = true; scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); } rings = []; }
  function updateRings() {
    const ds = G.derricks;
    if (rings.length !== ds.length || rings.some((r, i) => r.d !== ds[i])) {
      dropRings();
      rings = ds.map(d => { const m = new THREE.Mesh(new THREE.RingGeometry(1.5, 2, 24), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.set(d.pos.x, G.surfAt(d.pos.x, d.pos.z) + 0.35, d.pos.z); scene.add(m); return { d, m }; });
    }
    for (const r of rings) { const { d, m } = r, known = !G.fogOn || G.fogData[G.tileAt(d.pos.x, d.pos.z) * 4] > 0;
      if (!known && d.g.visible) { d.g.visible = false; r.hid = true; } else if (known && r.hid) { d.g.visible = true; r.hid = false; } // unerforschte Türme ragen sonst aus dem Nebel
      m.visible = d.g.visible; m.material.color.set(G.teamColor(d.shownOwner) || '#9aa1a8'); }
  }

  // ---------- Anzeigetafel hinter der Karte ----------
  function buildPanel() {
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 256;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 1), new THREE.MeshBasicMaterial({ map: tex })); mesh.frustumCulled = false; scene.add(mesh);
    panel = { cv, tex, mesh };
  }
  function drawPanel(calls) {
    const x = panel.cv.getContext('2d'), i = G.info(); x.fillStyle = '#101c30'; x.fillRect(0, 0, 768, 256); x.strokeStyle = '#3a5683'; x.lineWidth = 8; x.strokeRect(4, 4, 760, 248);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '600 40px "Pixelify Sans", sans-serif'; x.fillStyle = '#ffe14d'; x.fillText(i.title, 384, 48, 720);
    if (i.points) { x.font = '600 76px "Pixelify Sans", sans-serif'; x.fillStyle = i.points[0].color; x.fillText(i.points[0].pts, 220, 126); x.fillStyle = i.points[1].color; x.fillText(i.points[1].pts, 548, 126); x.fillStyle = '#dfe8f5'; x.fillText(':', 384, 122); }
    else { x.font = '34px "Pixelify Sans", sans-serif'; x.fillStyle = '#dfe8f5'; x.fillText('Ziehen: verschieben', 384, 104, 720); x.fillText('Beide Hände: drehen und zoomen', 384, 146, 720); }
    x.font = '28px "Pixelify Sans", sans-serif'; x.fillStyle = '#9fb3cf'; x.fillText(`${fps} Bilder/s · ${calls} Zeichenaufrufe · v${G.version}`, 384, 216, 720);
    panel.tex.needsUpdate = true;
  }

  function frame(dt) {
    if (!session || !renderer.xr.isPresenting) return;
    // Kopfposition kommt aus dem letzten Bild; für Platzierung und Tafel reicht das
    renderer.xr.updateCamera(cam); head.copy(cam.position);
    if (!placed && head.lengthSq() > 1e-6) place();
    gestures();
    scene.visible = placed; scene.position.set(pose.x, pose.y, pose.z); scene.rotation.set(0, pose.rot, 0); scene.scale.setScalar(pose.scale);
    if ((fogT -= dt) <= 0) { fogT = AR.fogEvery; updateFog(); updateRings(); }
    if (!panel) buildPanel();
    const w = G.X1 - G.X0, d = G.Z1 - G.Z0, s = Math.max(w, d) * 0.12, far = Math.min(w, d) / 2 + s * 0.4;
    // Tafel an die Längsseite, die vom Betrachter abgewandt ist
    const c = Math.cos(pose.rot), n = Math.sin(pose.rot), hx = head.x - pose.x, hz = head.z - pose.z, lx = hx * c - hz * n, lz = hx * n + hz * c;
    panel.mesh.scale.setScalar(s); panel.mesh.position.set(d > w ? -Math.sign(lx || 1) * far : 0, s * 0.8 + 4, d > w ? 0 : -Math.sign(lz || 1) * far);
    panel.mesh.rotation.set(0, Math.atan2(lx / pose.scale - panel.mesh.position.x, lz / pose.scale - panel.mesh.position.z), 0);
    renderer.render(scene, cam); scene.visible = true;
    frames++; fpsT += dt; if (fpsT >= 1) { fps = Math.round(frames / fpsT); frames = fpsT = 0; }
    if ((panelT -= dt) <= 0) { panelT = AR.panelEvery; drawPanel(renderer.info.render.calls); }
  }
  return { start, frame, end: () => session?.end(), get active() { return !!session; }, pose };
}
