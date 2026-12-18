// Minikarte (v372): nur am Desktop-Pult im Rush (body.deskpult). Gelände und Nebel als Pixelbild je Kachel, darüber Bohrtürme in
// Teamfarbe, sichtbare Einheiten und der Kamerarahmen. Dreht sich mit der Kamera (oben = Bildschirm oben). Klick/Ziehen setzt die Kamera.
// `G` liefert die Live-Werte aus game.js (Getter); `camUserT` wird zurückgeschrieben.
import { TEAM } from './game-data.js';
import { VOID } from './terrain/generator.js';

export function createMinimap(G) {
  const cv = G.$('miniMap'), ctx = cv.getContext('2d'), base = document.createElement('canvas'), bctx = base.getContext('2d');
  let baseKey = '', baseT = 0, drawT = 0, view = null, drag = false;
  const SIZE = 220;
  const PAL = {
    grass: [[78, 138, 52], [98, 160, 62], [124, 178, 78], [150, 160, 120]],
    desert: [[196, 166, 104], [214, 186, 120], [226, 204, 142], [170, 140, 100]],
    snow: [[196, 210, 220], [214, 226, 234], [236, 242, 246], [160, 170, 180]]
  };
  const pal = () => PAL[G.biome === 'desert' ? 'desert' : G.biome === 'snow' || G.biome === 'winter' ? 'snow' : 'grass'];
  // Grundbild: eine Kachel = ein Pixel. Unerkundet dunkel, Wasser nach Tiefe, Land nach Höhe.
  function buildBase() {
    const N = G.N, TH = G.TH, WD = G.WD, ex = G.explored, all = G.revealAll, p = pal();
    if (base.width !== N) { base.width = N; base.height = N; }
    const img = bctx.createImageData(N, N), d = img.data;
    let maxH = 0.01; for (let k = 0; k < N * N; k++) if (TH[k] !== VOID && TH[k] > maxH) maxH = TH[k];
    for (let k = 0, o = 0; k < N * N; k++, o += 4) {
      const h = TH[k]; if (h === VOID) { d[o + 3] = 0; continue; }
      let c;
      if (!all && !ex[k]) c = [18, 28, 46];
      else if (h < 0) c = WD[k] >= 3 ? [36, 92, 164] : WD[k] >= 2 ? [52, 120, 196] : [86, 160, 214];
      else { const t = h / maxH; c = t > .78 ? p[3] : t > .5 ? p[2] : t > .22 ? p[1] : p[0]; }
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    bctx.putImageData(img, 0, 0);
  }
  // Abbildung Welt (x, z) ↔ Minikarte: Mitte der Karte in die Mitte, um die Kamera gedreht, passend skaliert
  function frameOf() {
    const yaw = G.yaw, W = G.X1 - G.X0, D = G.Z1 - G.Z0, th = -Math.PI / 2 - Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
    const c = Math.abs(Math.cos(th)), s = Math.abs(Math.sin(th)), sc = Math.min(SIZE / (W * c + D * s), SIZE / (W * s + D * c)) * .96;
    return { th, sc, cx: G.X0 + W / 2 - G.HALF, cz: G.Z0 + D / 2 - G.HALF };
  }
  const toMini = (f, x, z) => { const dx = (x - f.cx) * f.sc, dz = (z - f.cz) * f.sc, c = Math.cos(f.th), s = Math.sin(f.th); return [SIZE / 2 + dx * c - dz * s, SIZE / 2 + dx * s + dz * c]; };
  const fromMini = (f, mx, my) => { const dx = mx - SIZE / 2, dy = my - SIZE / 2, c = Math.cos(-f.th), s = Math.sin(-f.th); return [f.cx + (dx * c - dy * s) / f.sc, f.cz + (dx * s + dy * c) / f.sc]; };
  function draw() {
    const dpr = Math.min(2, devicePixelRatio || 1); if (cv.width !== SIZE * dpr) { cv.width = cv.height = SIZE * dpr; }
    const f = view = frameOf();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, SIZE, SIZE); ctx.imageSmoothingEnabled = false;
    ctx.save(); ctx.translate(SIZE / 2, SIZE / 2); ctx.rotate(f.th); ctx.scale(f.sc, f.sc); ctx.translate(-(f.cx + G.HALF), -(f.cz + G.HALF));
    ctx.drawImage(base, 0, 0); ctx.restore();
    // Bohrtürme: Teamfarbe bzw. grau, nur erkundete
    for (const d of G.derricks) {
      const k = G.tileAt(d.pos.x, d.pos.z); if (!G.revealAll && (k < 0 || !G.explored[k])) continue;
      const [x, y] = toMini(f, d.pos.x, d.pos.z); ctx.fillStyle = '#0b1322'; ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.fillStyle = d.owner ? TEAM[d.owner]?.main || '#ccc' : '#c9d3e0'; ctx.fillRect(x - 3, y - 3, 6, 6);
    }
    // Einheiten: eigene und verbündete immer, fremde nur sichtbare
    for (const u of G.units) {
      if (!u.alive || G.stowed(u)) continue; const mine = G.allied(u.team, G.ME); if (!mine && !u.shown && !G.revealAll) continue;
      const [x, y] = toMini(f, u.pos.x, u.pos.z), big = u.def.building ? 4 : 2;
      ctx.fillStyle = TEAM[u.team]?.main || '#fff'; ctx.fillRect(x - big / 2, y - big / 2, big, big);
    }
    // Kamerarahmen: Bildschirmecken auf den Boden (über dem Pult)
    const pts = G.viewCorners(); if (pts) { ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 1.5; ctx.beginPath(); pts.forEach(([x, z], i) => { const [mx, my] = toMini(f, x, z); i ? ctx.lineTo(mx, my) : ctx.moveTo(mx, my); }); ctx.closePath(); ctx.stroke(); }
  }
  // Pro Bild aufgerufen: Grundbild höchstens 1×/s neu (Nebel lichtet sich), Zeichnen etwa 12×/s
  function frame() {
    const on = document.body.classList.contains('deskpult') && G.cardMode && !G.over; cv.hidden = !on; if (!on) return;
    const now = performance.now(), key = G.N + '|' + G.mapSeed + '|' + G.revealAll;
    if (key !== baseKey || now - baseT > 1000) { baseKey = key; baseT = now; buildBase(); }
    if (now - drawT > 80) { drawT = now; draw(); }
  }
  function jump(e) {
    if (!view) return; const r = cv.getBoundingClientRect(), [x, z] = fromMini(view, (e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height);
    G.jumpTo(Math.max(G.X0 - G.HALF, Math.min(G.X1 - G.HALF, x)), Math.max(G.Z0 - G.HALF, Math.min(G.Z1 - G.HALF, z))); G.camUserT = performance.now(); drawT = 0;
  }
  cv.addEventListener('pointerdown', e => { drag = true; cv.setPointerCapture(e.pointerId); jump(e); e.preventDefault(); e.stopPropagation(); });
  cv.addEventListener('pointermove', e => { if (drag) jump(e); });
  for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, () => { drag = false; });
  cv.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  return { frame };
}
