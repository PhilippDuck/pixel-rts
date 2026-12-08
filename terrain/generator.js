import { biomeId } from './biomes.js';
import { generateUrban } from './urban.js';
import { addLandforms } from './landforms.js';
import { terrainParameters } from './config.js';
import { hash, vnoise, fbm, smooth, seeded, makeHeap, N4 } from '../math.js';

// Reine, deterministische Kartenerzeugung. Keine Renderer-, DOM- oder Spielzustandsabhängigkeit.
// Standardkonfiguration ohne Regler reproduziert die bisherigen Karten bitgenau.
export const VOID = -99;
export function generateTerrain(mapOpts, startCount = 0, previewOnly = false) {
  const { waterBias, forestDensity, reliefScale, mountainScale } = terrainParameters(mapOpts);
  let N, HALF, W, D, HX, HZ, X0, X1, Z0, Z1, TH, WD, WALL, BLOCK, FOREST, WRECK, BRIDGE, BY, BH, TRAP;
  const inMap = (i, j) => i >= X0 && j >= Z0 && i < X1 && j < Z1;
  const tc = i => i - HALF + 0.5, ti = x => Math.floor(x + HALF);
  const tileAt = (x, z) => { const i = ti(x), j = ti(z); return inMap(i, j) ? j * N + i : -1; };

function findTile(x0, z0, ok, maxR = 20, fallback = true) { const ci = ti(x0), cj = ti(z0); for (let r = 0; r < maxR; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const a = ci + di, b = cj + dj; if (inMap(a, b) && ok(b * N + a)) return [tc(a), tc(b)]; } return fallback ? [x0, z0] : null; }
const walkable = (a, b) => (TH[b] > 0 || BRIDGE[b]) && !WALL[b] && Math.abs((BRIDGE[a] ? BH[a] : TH[a]) - (BRIDGE[b] ? BH[b] : TH[b])) <= 0.5;
function groundConnected(a, b, walk = walkable) {
  const seen = new Uint8Array(N * N), q = [a]; seen[a] = 1;
  for (let h = 0; h < q.length; h++) { const k = q[h]; if (k === b) return true; const i = k % N, j = (k / N) | 0;
    for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (!seen[n] && walk(k, n)) { seen[n] = 1; q.push(n); } } }
  return false;
}
const vehWalk = (a, b) => walkable(a, b) && !FOREST[b];
// Landverbindung zwischen zwei Standorten als natürliche Landzunge: mäandernd, mal schmal, mal breit, mit ausgefransten Ufern
function carveLink(a, b, seed = 1) {
  const off = (seed % 977) * 1.37, dist = new Float64Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), hp = makeHeap(); dist[a] = 0; hp.push(0, a);
  while (hp.h.length) { const [d, k] = hp.pop(); if (d > dist[k]) continue; if (k === b) break; const i = k % N, j = (k / N) | 0;
    for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x;
      const nd = d + (walkable(k, n) ? 1 : 2.5 + 7 * fbm(x * 0.13 + off, y * 0.13 - off)); if (nd < dist[n]) { dist[n] = nd; from[n] = k; hp.push(nd, n); } } }
  const path = []; for (let k = b; k !== -1; k = from[k]) path.push(k); path.reverse();
  let prev = TH[a];
  for (const k of path) {
    let h = TH[k] > 0 && !WALL[k] ? TH[k] : prev; h = Math.max(0.5, Math.min(prev + 0.5, Math.max(prev - 0.5, h)));
    TH[k] = h; WALL[k] = 0; prev = h;
  }
  // Breite entlang des Wegs variieren (Engstellen und flache Buchten), Ränder per Rauschen ausfransen
  path.forEach((k, t) => {
    const ci = k % N, cj = (k / N) | 0, taper = Math.min(1, t / 6, (path.length - 1 - t) / 6);
    const w = (0.9 + 3.1 * smooth(0.25, 0.8, fbm(t * 0.07 + off, off * 0.3))) * (0.45 + 0.55 * taper), r = Math.ceil(w) + 1;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const x = ci + di, y = cj + dj; if (!inMap(x, y)) continue; const n = y * N + x, d = Math.hypot(di, dj);
      if (TH[n] > 0) { if (WALL[n] && d <= w * 0.7) WALL[n] = 0; continue; }
      if (d <= w * (0.62 + 0.55 * hash(x * 3 + 1, y * 5 + 2))) TH[n] = d < w * 0.45 ? Math.max(1, Math.min(TH[k], 1.5)) : 0.5;
    }
  });
}
// Jede Startinsel benutzt dieselbe Küstenform, gespiegelt je nach Lage auf der Karte.
function startRegions(count, random) {
  let rows = 1, best = -Infinity;
  for (let n = 1; n <= count; n++) {
    const width = W / Math.ceil(count / n), depth = D / n;
    const score = Math.min(width, depth) - Math.abs(width - depth) * 0.1;
    if (score > best) { best = score; rows = n; }
  }
  const cellW = W / Math.ceil(count / rows), cellD = D / rows;
  const rx = Math.floor(cellW * 0.39), rz = Math.floor(cellD * 0.39);
  const regions = [];
  for (let row = 0; row < rows; row++) {
    const cols = Math.floor(count / rows) + (row < count % rows ? 1 : 0);
    for (let col = 0; col < cols; col++) {
      const cx = tc(Math.floor((col + 0.5) * W / cols)), cz = tc(Z0 + Math.floor((row + 0.5) * cellD));
      const sign = cx < 0 ? 1 : -1, phase = random() * Math.PI * 2;
      const size = 0.88 + random() * 0.24, aspect = 0.9 + random() * 0.2;
      const islandRx = Math.max(5, Math.round(rx * size * aspect)), islandRz = Math.max(5, Math.round(rz * size / aspect));
      // Das HQ liegt nahe genug an der Außenküste für eine erste Werft.
      const outerShore = 0.91 - 0.05 * Math.sin(phase) - 0.035 * Math.cos(phase);
      const x = cx - sign * Math.max(0, Math.round(islandRx * outerShore) - 6);
      regions.push({cx, cz, x, z: cz, sign, rx: islandRx, rz: islandRz, phase, mountains: random() < 0.55, cw: W / cols, cd: cellD});
    }
  }
  return regions;
}

function shapeStartRegions(regions, islands, previewOnly = false) {
  for (const {cx, cz, x, z, sign, rx, rz, phase, mountains} of regions) {
    for (let j = ti(cz)-rz; j <= ti(cz)+rz; j++) for (let i = ti(cx)-rx; i <= ti(cx)+rx; i++) {
      const dx = (tc(i)-cx)*sign/rx, dz = (tc(j)-cz)/rz, angle = Math.atan2(dz, dx);
      const coast = fbm(dx * 3.2 + Math.cos(phase) * 8, dz * 3.2 + Math.sin(phase) * 8);
      const shore = 0.82 + 0.055*Math.sin(3*angle+phase) + 0.04*Math.cos(5*angle-phase) + (coast - 0.5) * 0.24;
      const depth = shore - Math.hypot(dx,dz);
      if (depth < 0) continue;
      const k = j*N+i;
      const homeDist = Math.hypot(tc(i) - x, tc(j) - z);
      if (previewOnly && !islands && homeDist <= 7 && TH[k] <= 0) {
        // In der Vorschau bleibt die Startumgebung hügelig statt als flache Bauplatte erkennbar.
        const relief = fbm(i * 0.17 + phase * 9, j * 0.17 - phase * 7);
        TH[k] = Math.max(0.5, Math.round((0.5 + relief * 2.5) * 2) / 2); WALL[k] = 0;
      } else if (!previewOnly && homeDist <= 5) {
        // Nur den unmittelbaren HQ-Bauplatz ebnen; die alte gerade Landzunge entfällt.
        TH[k] = 1; WALL[k] = 0;
      }
    }
  }
}

// ---------- Inselkarten: Heimatinseln gleicher Größe, aber verschiedener Form, dazu viele neutrale Inseln ----------
// Küstenform: verzerrte Ellipse plus mehrstufiges Rauschen. Ergebnis > 0 ist Land, der Wert wächst nach innen.
function islandField(px, pz, rx, rz, turn, ph, warp) {
  const c = Math.cos(turn), s = Math.sin(turn), dx = (px * c + pz * s) / rx, dz = (-px * s + pz * c) / rz;
  const wx = (fbm(dx * 1.1 + ph, dz * 1.1 - ph * 0.7) - 0.5) * warp, wz = (fbm(dx * 1.1 - ph * 0.5 + 17, dz * 1.1 + ph + 9) - 0.5) * warp;
  const d = Math.hypot(dx + wx, dz + wz);
  const coast = (fbm(dx * 3.1 + ph * 1.7, dz * 3.1 - ph * 1.3) - 0.5) * 0.36 + (fbm(dx * 7.3 + ph, dz * 7.3 + ph * 0.3) - 0.5) * 0.12;
  return 0.95 - d + coast;
}
// Alle Kacheln einer Insel (ohne Randstreifen der Karte); clip beschränkt optional auf ein Rechteck
function rasterIsland(cx, cz, rx, rz, turn, ph, warp, clip = null) {
  const reach = Math.ceil(Math.max(rx, rz) * 1.7) + 2, tiles = [], ci = ti(cx), cj = ti(cz);
  for (let j = Math.max(Z0 + 2, cj - reach); j <= Math.min(Z1 - 3, cj + reach); j++) for (let i = Math.max(X0 + 2, ci - reach); i <= Math.min(X1 - 3, ci + reach); i++) {
    const x = tc(i), z = tc(j); if (clip && (Math.abs(x - clip.x) > clip.w || Math.abs(z - clip.z) > clip.d)) continue;
    const depth = islandField(x - cx, z - cz, rx, rz, turn, ph, warp); if (depth > 0) tiles.push([j * N + i, depth, i, j]);
  }
  return tiles;
}
function buildIslands(regions, R, previewOnly, ox, oz) {
  for (let j = Z0; j < Z1; j++) { TH.fill(-1, j * N + X0, j * N + X1); WALL.fill(0, j * N + X0, j * N + X1); }
  const land = new Uint8Array(N * N), near = new Uint8Array(N * N), GAP = 3, circles = [], neutral = [], F = 0.075;
  const markLand = tiles => { for (const [k, , i, j] of tiles) { land[k] = 1; for (let dj = -GAP; dj <= GAP; dj++) for (let di = -GAP; di <= GAP; di++) if (inMap(i + di, j + dj)) near[(j + dj) * N + i + di] = 1; } };
  const heights = (tiles, ph, mountain, amp, siteAt) => {
    for (const [k, depth, i, j] of tiles) {
      const x = tc(i), z = tc(j), n = fbm(x * F + ox, z * F + oz), inl = smooth(0, 0.32, depth);
      let h = 0.5 + inl * ((n - 0.38) * 5.6 * amp + 0.8);
      if (mountain) { const ridge = 1 - Math.abs(2 * fbm(x * F * 1.5 + ph * 3, z * F * 1.5 - ph * 2) - 1); h += Math.max(0, ridge - 0.6) * inl * 6.5; if (depth > 0.3 && ridge > 0.972 && (!siteAt || Math.hypot(x - siteAt[0], z - siteAt[1]) > 13)) WALL[k] = 1; }
      TH[k] = Math.min(4, Math.max(0.5, Math.round(h * reliefScale * 2) / 2));
    }
  };
  // Heimatinseln: gleiche Landfläche, aber jede mit eigener Form, Drehung und Streckung
  const cellArea = Math.min(...regions.map(r => r.cw * r.cd)), target = cellArea * 0.24 * (1 - waterBias * 0.35);
  const homes = regions.map(r => {
    const turn = R() * Math.PI, elong = 0.7 + R() * 0.65, ph = R() * 50, warp = 1.15 + R() * 0.5;
    const jx = (R() - 0.5) * r.cw * 0.14, jz = (R() - 0.5) * r.cd * 0.14, cx = r.cx + jx, cz = r.cz + jz;
    const clip = { x: r.cx, z: r.cz, w: r.cw / 2 - 2, d: r.cd / 2 - 2 };
    const make = sc => rasterIsland(cx, cz, sc * Math.sqrt(elong), sc / Math.sqrt(elong), turn, ph, warp, clip);
    let lo = 3, hi = Math.min(r.cw, r.cd) * 0.8, tiles = null;
    for (let it = 0; it < 9; it++) { const mid = (lo + hi) / 2; tiles = make(mid); if (tiles.length < target) lo = mid; else hi = mid; }
    tiles = make(hi);
    return { r, tiles, ph, cx, cz };
  });
  for (const hm of homes) markLand(hm.tiles);
  for (const hm of homes) {
    const { r, tiles, ph } = hm, inLand = new Set(tiles.map(t => t[0]));
    // Abstand zur Küste (Kachelschritte), um einen Hauptquartier-Platz mit Küstennähe zu finden
    const dist = new Map(), q = []; for (const [k, , i, j] of tiles) if (N4.some(([di, dj]) => !inLand.has((j + dj) * N + i + di))) { dist.set(k, 1); q.push(k); }
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (const [di, dj] of N4) { const n = (j + dj) * N + i + di; if (inLand.has(n) && !dist.has(n)) { dist.set(n, dist.get(k) + 1); q.push(n); } } }
    let best = null, bs = -1e9;
    for (const [k, , i, j] of tiles) {
      const d = dist.get(k); if (d < 5) continue;
      let cnt = 0; for (let dj = -8; dj <= 8; dj += 2) for (let di = -8; di <= 8; di += 2) if (di * di + dj * dj <= 64 && inLand.has((j + dj) * N + i + di)) cnt++;
      if (cnt < 36) continue; // zu wenig Bauland ringsum
      const score = -Math.abs(d - 6.5) * 1.1 - (tc(i) - hm.cx) * r.sign * 0.12 + cnt * 0.04 + R() * 0.5;
      if (score > bs) { bs = score; best = [tc(i), tc(j)]; }
    }
    if (!best) { const t = tiles.reduce((a, b) => dist.get(b[0]) > dist.get(a[0]) ? b : a); best = [tc(t[2]), tc(t[3])]; }
    r.x = best[0]; r.z = best[1]; r.rx = r.rz = Math.sqrt(tiles.length / Math.PI);
    const mountain = R() < 0.6, amp = 0.8 + R() * 0.5;
    heights(tiles, ph, mountain, amp, best);
    if (!previewOnly) for (const [k, , i, j] of tiles) if (Math.hypot(tc(i) - r.x, tc(j) - r.z) <= 5) { TH[k] = 1; WALL[k] = 0; }
    let br = 0; for (const [, , i, j] of tiles) br = Math.max(br, Math.hypot(tc(i) - hm.cx, tc(j) - hm.cz));
    circles.push({ x: hm.cx, z: hm.cz, r: br });
  }
  // Neutrale Inseln: deutlich mehr als Spieler, kleine, mittlere und große
  // Größte zuerst, damit sie Platz finden; mehr mittlere als kleine
  const wanted = Math.min(40, Math.max(regions.length + 3, Math.round(W * D / 750 * (1 - waterBias * 0.5))));
  const nL = Math.max(1, Math.round(wanted * 0.18)), nM = Math.round(wanted * 0.5), plan = [];
  for (let n = 0; n < wanted; n++) plan.push(n < nL ? 8.5 + R() * 5 : n < nL + nM ? 5 + R() * 3.5 : 2.6 + R() * 2);
  for (let pi = 0, attempt = 0; pi < plan.length; attempt++) {
    if (attempt >= 300) { pi++; attempt = 0; continue; } // kein Platz: nächste Insel
    const capR = Math.min(W, D) * 0.17, rr = Math.min(plan[pi] * (1 - Math.floor(attempt / 100) * 0.12), capR);
    const elong = 0.55 + R() * 1.0, turn = R() * Math.PI, ph = R() * 50, warp = 0.9 + R() * 0.7;
    const rx = rr * Math.sqrt(elong), rz = rr / Math.sqrt(elong), bound = Math.max(rx, rz) * 1.15;
    const cx = (R() - 0.5) * (W - 2 * (bound + 4)), cz = (R() - 0.5) * (D - 2 * (bound + 4));
    if (circles.some(c => Math.hypot(c.x - cx, c.z - cz) < c.r * 0.85 + bound * 0.8 + GAP)) continue;
    const tiles = rasterIsland(cx, cz, rx, rz, turn, ph, warp);
    if (tiles.length < 6 || tiles.some(t => near[t[0]])) continue;
    pi++; attempt = -1; markLand(tiles);
    const mountain = tiles.length > 90 && R() < 0.5, amp = 0.55 + R() * 0.9; heights(tiles, ph, mountain, tiles.length < 40 ? Math.min(amp, 0.8) : amp, null);
    let br = 0, sx = 0, sz = 0; for (const [, , i, j] of tiles) { br = Math.max(br, Math.hypot(tc(i) - cx, tc(j) - cz)); sx += tc(i); sz += tc(j); }
    circles.push({ x: cx, z: cz, r: br });
    const inner = tiles.reduce((a, b) => b[1] > a[1] ? b : a);
    neutral.push({ area: tiles.length, spot: [tc(inner[2]), tc(inner[3])], tiles });
  }
  return { neutral };
}
// ---------- Gebirgszüge ----------
// Zusammenhängende Gebirgsketten (wie der Ural): ein Hauptzug mit Verzweigungen, Pässen und auslaufenden Enden.
// Danach werden abgeschnittene Landstücke über Pässe wieder angebunden, damit es keine eingeschlossenen Gebiete gibt.
function buildRanges(all, startCount) {
  const RR = seeded(mapOpts.seed * 31 + startCount * 7 + 5);
  const near = (i, j) => all.some(([sx, sz]) => Math.hypot(tc(i) - sx, tc(j) - sz) < 10);
  const stamp = (px, pz, rad) => {
    if (rad < 0.45) return; const r = Math.ceil(rad + 1);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = Math.round(px) + di, j = Math.round(pz) + dj; if (!inMap(i, j)) continue;
      const k = j * N + i; if (TH[k] <= 0 || near(i, j)) continue;
      if (Math.hypot(i - px, j - pz) <= rad + (hash(i, j) - 0.5) * 1.1) WALL[k] = 1;
    }
  };
  const nz = RR() * 100;
  const walk = (x, z, th0, len, w0) => {
    const pts = []; let th = th0, pass = 10 + RR() * 12, gap = 0;
    for (let s = 0; s < len; s++) {
      th += (RR() - 0.5) * 0.4 - (th - th0) * 0.05; x += Math.cos(th); z += Math.sin(th);
      if (x < X0 - 2 || x > X1 + 2 || z < Z0 - 2 || z > Z1 + 2) { if (s > 8) break; continue; }
      const t = s / len, f = Math.min(1, t / 0.15, (1 - t) / 0.3);
      pts.push([x, z, th, s]);
      if (--pass <= 0) { gap = 3 + Math.floor(RR() * 3); pass = 14 + RR() * 12; }
      if (gap > 0) { gap--; continue; }
      stamp(x, z, w0 * mountainScale * f * (0.65 + 0.7 * vnoise(s * 0.13 + nz, w0 * 9)));
    }
    return pts;
  };
  let main;
  if (RR() < 0.65) main = walk(X0 + W * (0.32 + RR() * 0.36), Z0 - 1, Math.PI / 2 + (RR() - 0.5) * 0.7, D * 1.3, 2.3);
  else main = walk(X0 - 1, Z0 + D * (0.3 + RR() * 0.4), (RR() - 0.5) * 0.5, W * 1.2, 2.3);
  const branches = 1 + (W >= 96 ? 1 : 0) + (W >= 144 && RR() < 0.7 ? 1 : 0) + (RR() < 0.4 ? 1 : 0);
  for (let b = 0; b < branches && main.length > 20; b++) {
    const p = main[Math.floor(main.length * (0.2 + RR() * 0.6))];
    walk(p[0], p[1], p[2] + (RR() < 0.5 ? -1 : 1) * (0.5 + RR() * 0.6), main.length * (0.3 + RR() * 0.25), 1.6);
  }
  // abgeschnittene Landstücke anbinden: Pass durch den Wall zum Hauptland schlagen
  const comp = new Int32Array(N * N).fill(-1), sizes = [];
  const land = k => TH[k] > 0 && !WALL[k];
  for (let k0 = 0; k0 < N * N; k0++) { if (comp[k0] !== -1 || !land(k0)) continue;
    const id = sizes.length; let cnt = 0; const st = [k0]; comp[k0] = id;
    while (st.length) { const k = st.pop(), i = k % N, j = (k / N) | 0; cnt++;
      for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (comp[n] === -1 && land(n)) { comp[n] = id; st.push(n); } } }
    sizes.push(cnt); }
  const mainId = comp[tileAt(...all[0])];
  for (let id = 0; id < sizes.length; id++) { if (id === mainId) continue;
    // Breitensuche aus dem Stück, nur über Wall-Kacheln, bis ein Fremdstück erreicht wird
    const prev = new Map(), q = []; for (let k = 0; k < N * N; k++) if (comp[k] === id) q.push(k);
    for (const k of q) prev.set(k, -1);
    let hit = -1;
    for (let h = 0; h < q.length && hit < 0; h++) { const k = q[h], i = k % N, j = (k / N) | 0;
      for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (prev.has(n)) continue;
        if (WALL[n]) { prev.set(n, k); q.push(n); } else if (land(n) && comp[n] !== id) { prev.set(n, k); hit = n; break; } } }
    if (hit < 0) continue; // durch Wasser getrennt: natürliche Insel, bleibt
    for (let c = prev.get(hit); c !== -1 && prev.get(c) !== undefined; c = prev.get(c)) if (WALL[c]) { WALL[c] = 0; TH[c] = 2; }
    // Verbundene Stücke zählen jetzt zum Hauptland, sofern das Ziel dazugehört
    if (comp[hit] === mainId) for (let k = 0; k < N * N; k++) if (comp[k] === id) comp[k] = mainId;
  }
  // Vorberge: Hänge am Fuß der Kette, damit sie nicht wie eine Mauer auf Flachland steht
  const dist = new Int8Array(N * N).fill(99), q2 = [];
  for (let k = 0; k < N * N; k++) if (WALL[k]) { dist[k] = 0; q2.push(k); }
  for (let h = 0; h < q2.length; h++) { const k = q2[h]; if (dist[k] >= 3) continue; const i = k % N, j = (k / N) | 0;
    for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (dist[n] === 99) { dist[n] = dist[k] + 1; q2.push(n); } } }
  for (const k of q2) { const d = dist[k]; if (d === 0 || TH[k] <= 0) continue; const i = k % N, j = (k / N) | 0; if (near(i, j)) continue;
    const want = [0, 2.5, 2, 1.5][d] - (hash(i, j) < 0.35 ? 0.5 : 0); if (TH[k] < want) TH[k] = Math.round(want * 2) / 2; }
}
function generateMap() {
  const R = seeded(mapOpts.seed + startCount * 104729);
  const type = mapOpts.landOnly ? 'pangaea' : mapOpts.type === 'random' ? ['continents', 'islands', 'pangaea', 'mountains'][Math.floor(R() * 4)] : mapOpts.type;
  // Breite W (x) ist die lange Seite; Tiefe D so gewählt, dass der Rand auf das 3er-Wolkenraster fällt
  W = mapOpts.size; D = W - 6 * Math.round(W * (1 - 1 / mapOpts.format) / 6); N = W; HALF = N / 2; HX = W / 2; HZ = D / 2;
  X0 = 0; X1 = W; Z0 = (N - D) / 2; Z1 = Z0 + D;
  TH = new Float32Array(N * N).fill(VOID); WD = new Uint8Array(N * N).fill(255); WALL = new Uint8Array(N * N); BLOCK = new Uint8Array(N * N); FOREST = new Uint8Array(N * N); WRECK = new Uint8Array(N * N); BRIDGE = new Uint8Array(N * N); BY = new Float32Array(N * N); BH = new Float32Array(N * N); TRAP = new Uint8Array(N * N);
  const necks = []; for (let t = 0, nn = 1 + (R() < 0.5) + (W >= 120 && R() < 0.6); t < nn; t++) necks.push([(R() * 1.3 - 0.65) * HZ, D * (0.03 + R() * 0.035)]);
  const F = 0.054 * Math.sqrt(72 / W), ox = R() * 500, oz = R() * 500, ox2 = R() * 500, oz2 = R() * 500;
  if (!startCount || type !== 'islands') for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) {
    const k = j * N + i, x = tc(i), z = tc(j), u = x / HX, v = z / HZ, n = fbm(x * F + ox, z * F + oz);
    const wx = (fbm(x * F * 0.55 + ox2, z * F * 0.55 + oz2) - 0.5) * 0.52;
    const wz = (fbm(x * F * 0.55 + oz2 + 31, z * F * 0.55 + ox2 - 19) - 0.5) * 0.38;
    const edge = 1 - smooth(0.82, 1.1, Math.max(Math.abs(u + wx), Math.abs(v + wz)));
    let h;
    if (mapOpts.landOnly) { h = .8 + Math.max(0,n-.25)*4; }
    else if (type === 'continents') { const coastWarp = (fbm(x * F * 0.8 + ox2, z * F * 0.8 + oz2) - 0.5) * 0.5; let side = smooth(0.12, 0.43, Math.abs(u + coastWarp)) * edge;
      // natürliche Landengen: der Meeresarm zwischen den Kontinenten wird an ein bis drei Stellen flach und von Land überbrückt
      let neck = 0; for (const [zc, sg] of necks) neck = Math.max(neck, Math.exp(-(((z - zc - (fbm(x * 0.11 + zc, 7 + sg) - 0.5) * sg * 1.6) / sg) ** 2)));
      side = side + (1 - side) * neck * 0.95 * edge; h = -2.2 + ((n - 0.36) * 6 + 2.2) * side + Math.max(0, n - 0.6) * 13 * (1 - side) * edge; }
    else if (type === 'islands') { const n2 = fbm(x * F * 1.5 + ox2, z * F * 1.5 + oz2); h = -2 + ((n2 - 0.52) * 16 + 2) * edge; }
    else {
      h = -2.5 + ((n - 0.3) * 7 + 2.5) * edge;
      if (type === 'front') { h -= smooth(0.02, 0.4, v * (mapOpts.sea || 1) + wz * 0.5) * 7; // Rush: Meer auf einer Längsseite
        if (mapOpts.split && Math.abs(x + (fbm(z * 0.15 + ox, 3.3) - 0.5) * 3) < (mapOpts.split < 0 ? 4 : 2.6)) h = Math.min(h, -1.6); } // Inselkarte: breiter, damit Transporter durch den Arm fahren // Rush: Meeresarm quer durch die Mitte (Brücken bzw. Inseln)
      if (type === 'mountains' && edge > 0.6) {
        const river = 1 - Math.abs(2 * fbm(x * F * 0.6 + oz2 + 77, z * F * 0.6 + ox + 33) - 1);
        if (river > 0.955) h = -1;
      }
    }
    h -= waterBias;
    TH[k] = WALL[k] ? 4.5 : !mapOpts.landOnly && h < 0.25 ? -1 : Math.max(0.5, Math.min(4, Math.round(h * reliefScale * 2) / 2));
  }
  // Vorschau und Partie verwenden dieselben Standorte.
  const sites = { blue: [], red: [] };
  const regions = startCount ? startRegions(startCount, R) : []; let neutralIslands = [];
  if (startCount) {
    if (type === 'islands') neutralIslands = buildIslands(regions, R, previewOnly, ox, oz).neutral;
    else shapeStartRegions(regions, false, previewOnly);
    for (const r of regions) sites[r.cx < 0 ? 'blue' : 'red'].push([r.x,r.z]);
  } else {
    // Frühere Spielstände und das Titelgefecht verwenden die ursprüngliche Standortverteilung.
    for (const [team, s] of [['blue', -1], ['red', 1]]) for (let t = 0; t < 3; t++) {
      const x = Math.round(s * HX * (0.45 + R() * 0.3)) + 0.5, z = Math.round((t - 1) * HZ * 0.55 + (R() - 0.5) * HZ * 0.2) + 0.5;
      sites[team].push([x, z]);
    }
    const all = [...sites.blue, ...sites.red];
    for (const [bx, bz] of all) for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) { const d = Math.hypot(tc(i) - bx, tc(j) - bz), k = j * N + i; if (d <= 4.5) { TH[k] = 1; WALL[k] = 0; } else if (d <= 7 && (WALL[k] || TH[k] <= 0)) { WALL[k] = 0; TH[k] = 0.5; } }
  }
  const all = [...sites.blue, ...sites.red];
  if (type === 'mountains') buildRanges(all, startCount);
  // Hänge glätten (Felswände ausgenommen)
  const lim = new Float32Array(N * N); for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) lim[j * N + i] = fbm(i * 0.08 + ox2, j * 0.08 + oz) > 0.62 ? 1 : 0.5;
  for (let changed = true; changed;) { changed = false;
    for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) { const k = j * N + i; if (TH[k] <= 0 || WALL[k]) continue;
      for (const [di, dj] of N4) { const a = i + di, b = j + dj; if (!inMap(a, b)) continue; const n = b * N + a; if (WALL[n]) continue; const base = Math.max(0.5, TH[n]);
        if (TH[n] > 0 && TH[k] > base + lim[k]) { TH[k] = base + lim[k]; changed = true; } else if (TH[n] <= 0 && TH[k] > 0.5 + lim[k] * 2) { TH[k] = 0.5 + lim[k] * 2; changed = true; } } } }
  // Alle Standorte untereinander verbinden (außer bei Inseln)
  const c0 = tileAt(...all[0]); let allLinked = true;
  for (const p of all.slice(1)) { const k = tileAt(...p); if (!groundConnected(c0, k)) { if (type !== 'islands' && !(type === 'front' && mapOpts.split)) carveLink(c0, k, mapOpts.seed + k); else allLinked = false; } }
  const biome = biomeId(mapOpts.biome);
  const natural = mapOpts.landformStyle !== 1;
  const previousWalls = natural && mapOpts.landforms ? WALL.slice() : null;
  const landforms = mapOpts.landforms && ['grassland','desert'].includes(biome) && type !== 'mountains' && startCount
    ? addLandforms({N,HALF,X0,X1,Z0,Z1,TH,WALL},all,mapOpts.seed,biome,natural) : [];
  // Neue Eroberungskarten: ein breiter, sanft ansteigender Ausgang in Front-Richtung.
  // Der Küstenstreifen neben der Basis bleibt erhalten; nur die unmittelbare Ausfahrt wird verbreitert.
  const baseAccess=mapOpts.baseAccess&&type==='front'&&startCount===2?new Uint8Array(N*N):null;
  if(baseAccess){
    for(const [sx,sz] of all){
      const sign=sx<0?1:-1,reach=Math.min(14,Math.max(8,Math.floor(Math.abs(sx)-5)));
      const end=tileAt(sx+sign*reach,sz),endHeight=end>=0&&TH[end]>0&&!WALL[end]?Math.max(.5,Math.min(3,TH[end])):1;
      for(let d=1;d<=reach;d++)for(let lat=-4;lat<=4;lat++){
        const k=tileAt(sx+sign*d,sz+lat);if(k<0)continue;
        const core=Math.abs(lat)<=2,fringe=Math.abs(lat)===3&&d<=reach-2;
        if(!core&&!fringe&&!(d<=5&&Math.abs(lat)<=4))continue;
        const h=Math.round((1+(endHeight-1)*Math.max(0,d-4)/Math.max(1,reach-4))*2)/2;
        if(core){TH[k]=Math.max(.5,h);WALL[k]=0;baseAccess[k]=1;}
        else if(d<=5||TH[k]>0){TH[k]=Math.max(.5,Math.min(h+.5,Math.max(h-.5,TH[k])));WALL[k]=0;baseAccess[k]=1;}
      }
      // Übergang zum unveränderten Gelände am Ausgang ohne abrupte Kante.
      for(let lat=-2;lat<=2;lat++){
        const k=tileAt(sx+sign*(reach+1),sz+lat);if(k>=0&&TH[k]>0&&!WALL[k])TH[k]=Math.max(.5,Math.min(endHeight+.5,Math.max(endHeight-.5,TH[k])));
      }
    }
  }
  const q = []; for (let k = 0; k < N * N; k++) if (TH[k] > 0) { WD[k] = 0; q.push(k); }
  for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (WD[n] === 255) { WD[n] = WD[k] + 1; q.push(n); } } }
  // Wälder: für Fahrzeuge unpassierbar, Infanterie kommt durch
  for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) {
    const k = j * N + i, h = TH[k], x = tc(i), z = tc(j);
    if (forestDensity > 0 && !baseAccess?.[k] && !WALL[k] && h > 0.5 && h < 3 && fbm(i * 0.11 + ox2 * 0.7, j * 0.11 + oz * 0.7) > 0.58 + (1 - forestDensity) * 0.22 && (previewOnly || all.every(([sx, sz]) => Math.hypot(x - sx, z - sz) > 8))) FOREST[k] = 1;
  }
  // Fahrzeuge müssen alle Standorte erreichen können: nötigenfalls Schneisen schlagen
  for (const p of all.slice(1)) {
    const k = tileAt(...p); if (!groundConnected(c0, k) || groundConnected(c0, k, vehWalk)) continue;
    const dist = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), hp = makeHeap(); dist[c0] = 0; hp.push(0, c0);
    while (hp.h.length) { const [d, c] = hp.pop(); if (d > dist[c]) continue; if (c === k) break; const i = c % N, j = (c / N) | 0;
      for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (!walkable(c, n)) continue; const nd = d + (FOREST[n] ? 6 : 1); if (nd < dist[n]) { dist[n] = nd; from[n] = c; hp.push(nd, n); } } }
    for (let c = k; c !== -1; c = from[c]) { FOREST[c] = 0; const i = c % N, j = (c / N) | 0; if (inMap(i + 1, j)) FOREST[c + 1] = 0; }
  }
  const oilSpots = [], usedWells = [];
  if (startCount) {
    // Faire Ölverteilung: jeder Start bekommt Brunnen in gleichen Wegdistanzen, dazu umkämpfte Brunnen in der Mitte.
    // Die Gesamtzahl ist bewusst nicht durch die Spielerzahl teilbar, damit niemand nur durch Halten des Eigenen gleichzieht.
    const P = all.length, starts = all.map(p => tileAt(...p));
    const landDist = s => { const d = new Float32Array(N * N).fill(Infinity); d[s] = 0; const q = [s]; for (let h = 0; h < q.length; h++) { const c = q[h], i = c % N, j = (c / N) | 0; for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (d[n] !== Infinity || !walkable(c, n)) continue; d[n] = d[c] + 1; q.push(n); } } return d; };
    const dm = starts.map(landDist), eu = (k, i) => Math.hypot(tc(k % N) - all[i][0], tc((k / N) | 0) - all[i][1]);
    const GAP = W >= 120 ? 10 : 8; // Mindestabstand zwischen Bohrtürmen wächst mit der Karte, damit keine leicht zu haltenden Nester entstehen
    const roomyK = k => { const i = k % N, j = (k / N) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!inMap(i + di, j + dj)) return false; const n = (j + dj) * N + i + di; if (TH[n] <= 0 || WALL[n]) return false; } return true; }; // kein Turm auf einem Landhals (Turm-Feld ist gesperrt)
    const free = (k, gap = GAP) => !baseAccess?.[k] && TH[k] > 0 && !WALL[k] && !FOREST[k] && roomyK(k) && all.every(([sx, sz]) => Math.hypot(tc(k % N) - sx, tc((k / N) | 0) - sz) >= 7) && usedWells.every(([wx, wz]) => Math.hypot(tc(k % N) - wx, tc((k / N) | 0) - wz) >= gap);
    const land = []; for (let k = 0; k < N * N; k++) if (TH[k] > 0 && !WALL[k] && !FOREST[k]) land.push(k);
    const spreadPick = cand => { const sc = cand.map(k => [k, Math.min(...usedWells.map(([wx, wz]) => Math.hypot(tc(k % N) - wx, tc((k / N) | 0) - wz)))]).sort((a, b) => b[1] - a[1]); return sc[Math.floor(R() * Math.max(1, Math.ceil(sc.length * 0.2)))][0]; }; // weit weg von anderen Türmen bevorzugen
    const put = (k, idx = -1) => { const w = [tc(k % N), tc((k / N) | 0), idx]; oilSpots.push(w); usedWells.push(w); };
    // eigener Bohrturm direkt an der Basis
    // Nicht auf einen Engpass: ein Turm auf einem schmalen Landhals sperrt sonst den einzigen Weg aus der Basis (Turm-Felder sind blockiert).
    // Bevorzugt wie bisher 4 Felder südlich, sonst die erste Richtung, in der der Turm rundum Land hat.
    const roomy = (x, z) => { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = tileAt(x + di, z + dj); if (k < 0 || TH[k] <= 0 || WALL[k]) return false; } return true; };
    for (const [idx, [x, z]] of all.entries()) { const dirs = [[0, 4], [0, -4], [4, 0], [-4, 0], [3, 3], [-3, 3], [3, -3], [-3, -3], [0, 3], [0, -3], [3, 0], [-3, 0]], d = dirs.find(([dx, dz]) => roomy(x + dx, z + dz) && !baseAccess?.[tileAt(x+dx,z+dz)]) || dirs[0];
      const own = [x + d[0], z + d[1], idx]; oilSpots.push(own); usedWells.push(own); }
    // Ringe gleicher Wegdistanz: erster Ring nah (Hausbrunnen), weitere je nach Kartengröße; klar näher am eigenen Start als an jedem fremden
    let half = Infinity; for (let a = 0; a < P; a++) for (let b = a + 1; b < P; b++) half = Math.min(half, Math.hypot(all[a][0] - all[b][0], all[a][1] - all[b][1]) / 2);
    const m = neutralIslands.length ? 0 : W >= 192 ? 3 : W >= 144 ? 2 : W >= 96 ? 1 : 0;
    const radii = [8 + R() * 3]; for (let t = 0; t < m; t++) radii.push(Math.max(14, Math.min(half * 0.85, 14 + (half * 0.85 - 14) * (t + 0.35 + R() * 0.3) / m)));
    radii.forEach((r, t) => {
      const placed = [];
      for (let o = 0; o < P; o++) { const i = (o + t) % P; // Reihenfolge rotiert, damit niemand immer zuerst die besten Plätze bekommt
        let cand = []; for (const tol of [2.5, 4, 6]) { cand = land.filter(k => Math.abs(dm[i][k] - r) <= tol && dm.every((d, j) => j === i || d[k] * 0.8 > dm[i][k]) && free(k, t ? GAP : 6)); if (cand.length) break; }
        if (!cand.length) break; const k = spreadPick(cand); placed.push(k); put(k); }
      if (placed.length < P) for (let n = 0; n < placed.length; n++) { oilSpots.pop(); usedWells.pop(); } // Ring nur, wenn alle ihn bekommen
    });
    // Neutrale Inseln tragen Öl: größere meist, größte auch zweimal, so lohnt es sich, per Schiff dorthin zu setzen
    // Fair: Inseln in der Mitte (von allen etwa gleich weit) immer; die übrigen nur paarweise gleich verteilt (jeder gleich viele „eigene“ Nachbarinseln)
    const iDist = isl => all.map(([sx, sz]) => Math.hypot(isl.spot[0] - sx, isl.spot[1] - sz)), spread = ds => (Math.max(...ds) - Math.min(...ds)) / (ds.reduce((a, b) => a + b, 0) / ds.length);
    const midIsl = neutralIslands.filter(isl => isl.area >= 14 && spread(iDist(isl)) <= 0.12), side = all.map(() => []);
    for (const isl of neutralIslands) if (isl.area >= 14 && !midIsl.includes(isl)) { const ds = iDist(isl); side[ds.indexOf(Math.min(...ds))].push([isl, Math.min(...ds)]); }
    const per = Math.min(2, ...side.map(s => s.length)); side.forEach(s => s.sort((a, b) => a[1] - b[1]));
    const islSpot = isl => findTile(isl.spot[0], isl.spot[1], k => TH[k] > 0.5 && !WALL[k] && !FOREST[k] && isl.tiles.some(t => t[0] === k), 6, false);
    for (let t = 0; t < per; t++) { const ps = side.map(s => islSpot(s[t][0])); // Runde nur, wenn alle eine bekommen
      if (ps.every(p => p && !usedWells.some(([wx, wz]) => Math.hypot(p[0] - wx, p[1] - wz) < GAP * 0.75))) for (const p of ps) { oilSpots.push([p[0], p[1], -1]); usedWells.push([p[0], p[1]]); } }
    for (const isl of midIsl) {
      const fr = ([px, pz]) => findTile(px, pz, k => TH[k] > 0.5 && !WALL[k] && !FOREST[k] && isl.tiles.some(t => t[0] === k), 6, false);
      const p = fr(isl.spot); if (!p || usedWells.some(([wx, wz]) => Math.hypot(p[0] - wx, p[1] - wz) < GAP * 0.75)) continue;
      oilSpots.push([p[0], p[1], -1]); usedWells.push([p[0], p[1]]);
      if (isl.area >= 150 && midIsl.includes(isl)) { const q = isl.tiles.filter(t => Math.hypot(tc(t[2]) - p[0], tc(t[3]) - p[1]) > GAP && TH[t[0]] > 0.5 && !WALL[t[0]] && !FOREST[t[0]]); if (q.length) { const t = q[Math.floor(R() * q.length)]; oilSpots.push([tc(t[2]), tc(t[3]), -1]); usedWells.push([tc(t[2]), tc(t[3])]); } }
    }
    // Umkämpfte Mitte: Brunnen, die von allen Starts etwa gleich weit weg sind
    if (P > 1 && !neutralIslands.length) {
      let c = W >= 144 ? 3 : 1; if (c % P === 0) c++;
      const linked = k => dm.every(d => d[k] < Infinity), dist = (k, i) => linked(k) ? dm[i][k] : eu(k, i) * 1.3;
      const scored = land.map(k => { const ds = dm.map((_, i) => dist(k, i)), mean = ds.reduce((a, b) => a + b, 0) / P; return [k, (Math.max(...ds) - Math.min(...ds)) / mean, mean]; }).filter(([, s, mean]) => mean > 12);
      for (const lim of [0.08, 0.15, 0.25]) { const pool = scored.filter(([, s]) => s <= lim);
        while (c > 0) { const ok = pool.filter(([k]) => free(k, GAP + 2)).map(([k]) => k); if (!ok.length) break; put(spreadPick(ok)); c--; }
        if (!c) break; }
      // keine wirklich gleich weite Stelle (oft bei 3+ Spielern): wenigstens ein Brunnen an der zentralsten Stelle, damit die Zahl nicht aufgeht
      if (c > 0 && oilSpots.length % P === 0) { scored.sort((a, b) => a[1] - b[1]); const hit = scored.find(([k]) => free(k)); if (hit) put(hit[0]); }
    }
  }
  // Felswände ragen auf: höher als das angrenzende Gelände, innen höher als am Rand
  { const dep = new Int8Array(N * N), q = []; for (let k = 0; k < N * N; k++) if (WALL[k] && TH[k] > 0) { const i = k % N, j = (k / N) | 0; if (N4.some(([di, dj]) => inMap(i + di, j + dj) && !WALL[(j + dj) * N + i + di])) { dep[k] = 1; q.push(k); } }
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (WALL[n] && TH[n] > 0 && !dep[n]) { dep[n] = dep[k] + 1; q.push(n); } } }
    for (const k of q) { if (previousWalls && !previousWalls[k] && landforms.length) continue; const i = k % N, j = (k / N) | 0; let edge = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (!WALL[n] && TH[n] > 0) edge = Math.max(edge, TH[n]); }
      if (dep[k] > 1) { for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (dep[n] && dep[n] < dep[k]) edge = Math.max(edge, TH[n]); } TH[k] = Math.max(TH[k], Math.min(6, edge + 0.3 + hash(i, j) * 0.4)); }
      else TH[k] = Math.max(TH[k], Math.max(edge, 2) + 0.75 + hash(i, j) * 0.5); } }
  const urban = biome === 'urban' ? generateUrban({N,HALF,X0,X1,Z0,Z1,TH,WALL,BLOCK,baseAccess},all,oilSpots,mapOpts.seed,mapOpts.urbanStyle) : null;
  const mapInfo = { ...(biome !== 'grassland' ? { biome } : {}), ...(landforms.length ? {landforms} : {}), blue: all[0], red: sites.red[0] || all[0], sites, type, groundLink: allLinked, allLinked, startCount, oilSpots };
  return { N, HALF, W, D, HX, HZ, X0, X1, Z0, Z1, TH, WD, WALL, BLOCK, FOREST, WRECK, BRIDGE, BY, BH, TRAP, mapInfo, ...(urban ? {urban} : {}) };
}


return generateMap();
}
