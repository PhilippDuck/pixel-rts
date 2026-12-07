import { seeded } from '../math.js';
import { VOID } from './generator.js';

// Reiner Weltplan: keine Szene, keine Spielobjekte, keine Änderungen der Eingabedaten.
export function planOilSpots({N,HALF,W,HX,HZ,X0,X1,Z0,Z1,TH,WD,WALL,FOREST,mapInfo},mapOpts,startCount=0,fixed=null) {
  if(fixed) return fixed.map(d=>[d.x,d.z,d.site??-1,!!d.water]);
  const inMap=(i,j)=>i>=X0&&i<X1&&j>=Z0&&j<Z1;
  const tc=i=>i-HALF+.5, ti=x=>Math.floor(x+HALF);
  const tileAt=(x,z)=>inMap(ti(x),ti(z))?ti(z)*N+ti(x):-1;
  const occupied=new Set(), deepTiles=[];
  for(let k=0;k<N*N;k++)if(TH[k]<0&&TH[k]!==VOID&&WD[k]>=3)deepTiles.push(k);
  const freeLand=k=>TH[k]>0&&!WALL[k]&&!occupied.has(k)&&(occupied.add(k),true);
  function findTile(x0,z0,ok){
    const ci=ti(x0),cj=ti(z0);
    for(let r=0;r<20;r++)for(let dj=-r;dj<=r;dj++)for(let di=-r;di<=r;di++){
      if(Math.max(Math.abs(di),Math.abs(dj))!==r)continue;
      const a=ci+di,b=cj+dj;if(inMap(a,b)&&ok(b*N+a))return [tc(a),tc(b)];
    }
    return [x0,z0];
  }
  const R = seeded(mapOpts.seed + 7), sites = [...mapInfo.sites.blue, ...mapInfo.sites.red];
  for (const [sx, sz] of sites) for (let d = -2; d <= 2; d++) for (let e = -2; e <= 2; e++) occupied.add(tileAt(sx + d, sz + e));
  let spots = mapInfo.oilSpots.map(p=>[...p]);
  if (!startCount) {
    spots = sites.map(([sx, sz], idx) => { const p = findTile(sx - Math.sign(sx) * 5, sz + (R() < 0.5 ? -3 : 3), freeLand); return [p[0], p[1], idx]; });
    const want = W >= 192 ? 10 : W >= 144 ? 6 : W >= 96 ? 3 : W >= 72 ? 2 : 1;
    const coastal = k => { const i = k % N, j = (k / N) | 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (inMap(i + di, j + dj) && TH[(j + dj) * N + i + di] <= 0) return true; return false; };
    for (let t = 0; t < 1500 && spots.length < sites.length + want; t++) {
      const x = (R() - 0.5) * HX * 0.9, z = (R() - 0.5) * HZ * 1.6, k = tileAt(x, z);
      if (k < 0 || TH[k] <= 0.4 || WALL[k] || FOREST[k] || occupied.has(k)) continue;
      if (!mapInfo.allLinked && !coastal(k)) continue;
      if (spots.some(([px, pz]) => Math.hypot(px - tc(k % N), pz - tc((k / N) | 0)) < 9) || sites.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 10)) continue;
      occupied.add(k); spots.push([tc(k % N), tc((k / N) | 0), -1]);
    }
  }
  let waterCount = W >= 192 ? 4 : W >= 144 ? 3 : W >= 96 ? 2 : 1; const waterSpots = [];
  const P = startCount ? sites.length : 0;
  if (P > 1 && (spots.length + waterCount) % P === 0) waterCount++; // Gesamtzahl nicht gleichmäßig aufteilbar
  // Bohrinseln: bei echten Partien möglichst gleich weit von allen Starts (sonst zufällig)
  const wcand = []; for (let t = 0; t < 600 && deepTiles.length; t++) { const k = deepTiles[Math.floor(R() * deepTiles.length)], x = tc(k % N), z = tc((k / N) | 0);
    const ds = sites.map(([sx, sz]) => Math.hypot(x - sx, z - sz)), mean = ds.reduce((a, b) => a + b, 0) / ds.length; wcand.push([x, z, P > 1 ? (Math.max(...ds) - Math.min(...ds)) / mean : R()]); }
  wcand.sort((a, b) => a[2] - b[2]);
  for (const [x, z, sc] of wcand) { if (waterSpots.length >= waterCount) break; if (P > 1 && sc > 0.15) break; // lieber weniger Bohrinseln als ungerechte
    if (sites.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 10) || spots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < Math.max(9, W / 10)) || waterSpots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < Math.max(12, W / 8))) continue;
    waterSpots.push([x, z, -1, true]); }
  // Kartenmodus-Karte (Meer auf einer Längsseite): Bohrinseln spiegelgleich zwischen den Basen erzwingen (Mitte, auf großen Karten zusätzlich ein Paar)
  if (mapOpts.type === 'front' && P === 2) {
    const sz = (mapOpts.sea || 1) * HZ * 0.55, want = W >= 120 ? [0, -W * 0.2, W * 0.2] : [0];
    for (const tx of want) { if (waterSpots.some(([x]) => Math.abs(x - tx) < 8)) continue; let best = null, bd = 1e9;
      for (let j = Z0; j < Z1; j++) for (let i = X0; i < X1; i++) { const k = j * N + i; if (!(TH[k] < 0 && WD[k] >= 2 && WD[k] !== 255)) continue; const x = tc(i), z = tc(j), d = Math.abs(x - tx) * 3 + Math.abs(z - sz); if (d < bd) { bd = d; best = [x, z]; } }
      if (best && !spots.some(([x, z]) => Math.hypot(x - best[0], z - best[1]) < 7)) waterSpots.push([best[0], best[1], -1, true]); }
  }
  const midWater = waterSpots.length;
  // Keine fair gelegene Mitte auf dem Wasser (oft bei 3+ Spielern): jeder bekommt eine Bohrinsel in gleicher Entfernung
  if (P > 2 && midWater < waterCount) {
    const all = []; for (let t = 0; t < 1500 && deepTiles.length; t++) { const k = deepTiles[Math.floor(R() * deepTiles.length)], x = tc(k % N), z = tc((k / N) | 0); const ds = sites.map(([sx, sz]) => Math.hypot(x - sx, z - sz)); all.push([x, z, ds]); }
    for (const r of [16, 20, 24, 28, 32]) { const got = [];
      for (let i = 0; i < P; i++) { const c = all.find(([x, z, ds]) => Math.abs(ds[i] - r) <= 2.5 && ds.every((d, j) => j === i || d > ds[i] * 1.3) && !spots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < Math.max(9, W / 10)) && ![...waterSpots, ...got].some(([sx, sz]) => Math.hypot(x - sx, z - sz) < Math.max(12, W / 8))); if (!c) break; got.push([c[0], c[1], -1, true]); }
      if (got.length === P) { waterSpots.push(...got); break; } }
  }
  if (P > 1 && (spots.length + waterSpots.length) % P === 0 && midWater && mapOpts.type !== 'front') waterSpots.splice(midWater - 1, 1); // Gesamtzahl nicht aufteilbar (Kartenmodus: Bohrinseln bleiben, Gleichstand kostet dort keine Punkte)
  spots.push(...waterSpots);
  return spots;
}

export function planBridgeTiles({N,TH,WALL,BRIDGE,X0,X1,Z0,Z1},a,b,maxLength) {
  const inMap=(i,j)=>i>=X0&&i<X1&&j>=Z0&&j<Z1;
  const ai = a % N, aj = (a / N) | 0, bi = b % N, bj = (b / N) | 0;
  if (ai !== bi && aj !== bj) return { err: 'Brücken nur gerade (waagrecht oder senkrecht)' };
  const di = Math.sign(bi - ai), dj = Math.sign(bj - aj), water = []; let i = ai + di, j = aj + dj;
  if (TH[a] <= 0 || WALL[a]) return { err: 'Start muss am Ufer liegen' };
  while (inMap(i, j) && TH[j * N + i] <= 0) { const k = j * N + i; if (BRIDGE[k]) return { err: 'Dort steht schon eine Brücke' }; water.push(k); i += di; j += dj; }
  if (!inMap(i, j) || WALL[j * N + i]) return { err: 'Kein Ufer gegenüber' };
  const end = j * N + i; if (!water.length) return { err: 'Kein Wasser dazwischen' };
  if (water.length > maxLength) return { err: `Zu weit (höchstens ${maxLength} Felder Wasser)` };
  return { a, b: end, water, dir: [di, dj] };
}

export function planFrontBridges(map,n,maxLength) {
  const {N,HALF,TH,WALL,Z0,Z1}=map, ti=x=>Math.floor(x+HALF), tc=i=>i-HALF+.5;
  const cand = []; for (let j = Z0 + 2; j < Z1 - 2; j++) { let i = ti(-10); while (i < ti(10) && TH[j * N + i] <= 0) i++; for (; i < ti(10); i++) { const k = j * N + i; if (TH[k] > 0 && !WALL[k] && TH[k + 1] <= 0) { const pl = planBridgeTiles(map,k,k+1,maxLength); if (!pl.err && pl.water.length <= maxLength && tc((pl.b % N)) > 0 && tc(i) < 0) { cand.push({ j, pl }); break; } } } }
  if (!cand.length) return [];
  const mid = cand[Math.floor(cand.length / 2)], pick = n === 1 || cand.length < 8 ? [mid] : [cand[Math.floor(cand.length * 0.2)], cand[Math.floor(cand.length * 0.8)]];
  return pick.map(({pl})=>pl);
}

export function assignStarts(points,roster) {
   let best = null, bestScore = -Infinity;
  function assign(slots, picked, score) {
    if (!slots.length) { if (score > bestScore) { best = picked; bestScore = score; } return; }
    for (const i of slots) {
      let gain = 0;
      picked.forEach((j,k) => {
        const d = Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1]);
        gain += roster[k].side === roster[picked.length].side ? -d : Math.log(d)*15;
      });
      assign(slots.filter(j => j !== i), [...picked,i], score + gain);
    }
  }
  if (points.length === roster.length) assign(points.map((_,i) => i), [], 0);
  return best;
}
