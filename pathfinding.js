import { makeHeap } from './math.js';

// A*-Wegfindung für Boden-, See- und Lufteinheiten.
export function createPathfindingSystem({ getMap, inMap, tileAt, tc, ti, getUnits, Vector2 }) {
  function tileOk(u, k) {
    const { TH, WALL, BLOCK, FOREST, WRECK, BRIDGE, TRAP, CRUSH } = getMap();
    if (k < 0) return false;
    if (u.def.dom === 'ground') return (TH[k] > 0 || (BRIDGE && BRIDGE[k])) && !WALL[k] && !BLOCK[k] && !(FOREST[k] && u.def.veh && !CRUSH) && !(WRECK && WRECK[k] && u.def.veh) && !(TRAP && TRAP[k] && u.def.veh); // Fahrzeugwracks und Panzersperren versperren Fahrzeugen den Weg
    if (u.def.dom === 'sea') return TH[k] < 0 && getMap().WD[k] >= (u.type === 'carrier' ? 3 : 2) && !(WRECK && WRECK[k]) && !(BRIDGE && BRIDGE[k] === 2); // Schiffswracks im Flachen und niedrige Brücken sperren Schiffe
    return true;
  }
  function stepOk(u, a, b) {
    const { TH, BRIDGE, BH } = getMap(), h = k => BRIDGE && BRIDGE[k] ? BH[k] : TH[k];
    return tileOk(u, b) && (u.def.dom !== 'ground' || Math.abs(h(a) - h(b)) <= 0.5);
  }
  function findPath(u, gx, gz, sx = u.pos.x, sz = u.pos.z, cost = null, radius = 0) {
    const { N, FOREST, CRUSH } = getMap(), crush = CRUSH && u.def.veh, infantryCover = CRUSH && (u.type === 'soldier' || u.type === 'atinf'); // Rush: Fahrzeuge brechen langsam durch den Wald, Infanterie nutzt ihn als leichte Deckung
    const start = tileAt(sx, sz), goal = tileAt(gx, gz);
    if (start < 0 || goal < 0) return null;
    const g = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
    const gi = goal % N, gj = (goal / N) | 0;
    const distance = k => Math.hypot(tc(k % N) - gx, tc((k / N) | 0) - gz);
    // Beim Bereichsziel zählt der Weg bis an den Rand, nicht bis zur Mitte.
    const heuristic = k => {
      if (radius) return Math.max(0, distance(k) - radius);
      const dx = Math.abs(k % N - gi), dz = Math.abs(((k / N) | 0) - gj);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const heap = makeHeap();
    const busy = new Set();
    for (const other of getUnits()) if (other !== u && other.alive && other.def.dom === u.def.dom && !(other.path && other.path.length)) busy.add(tileAt(other.pos.x, other.pos.z));
    g[start] = 0; heap.push(heuristic(start), start);
    let best = radius ? -1 : start, bestHeuristic = heuristic(start);
    while (heap.h.length) {
      const [, k] = heap.pop();
      if (closed[k]) continue;
      closed[k] = 1;
      if (radius ? distance(k) < radius && tileOk(u, k) : k === goal) { best = k; break; }
      const i = k % N, j = (k / N) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (!inMap(a, b)) continue;
        const next = b * N + a;
        if (closed[next] || !stepOk(u, k, next)) continue;
        if (di && dj && (!stepOk(u, k, j * N + a) || !stepOk(u, k, b * N + i))) continue;
        const nextCost = g[k] + (di && dj ? 1.414 : 1) + (next !== goal && busy.has(next) ? 3 : 0) + (cost ? cost[next] : 0) + (crush && FOREST[next] === 1 ? 4 : 0) + (infantryCover && !FOREST[next] ? 0.18 : 0);
        if (nextCost < g[next]) {
          g[next] = nextCost; from[next] = k;
          const h = heuristic(next);
          heap.push(nextCost + h, next);
          if (!radius && h < bestHeuristic) { bestHeuristic = h; best = next; }
        }
      }
    }
    if (best < 0) return null;
    const path = [];
    if (radius && best === start && Math.hypot(sx - gx, sz - gz) >= radius) path.push(new Vector2(tc(start % N), tc((start / N) | 0)));
    for (let k = best; k !== start && k >= 0; k = from[k]) path.push(new Vector2(tc(k % N), tc((k / N) | 0)));
    return path.reverse();
  }
  function goalTiles(list, x, z) {
    const { N } = getMap(), ci = ti(x), cj = ti(z), taken = new Set(), seaTaken = [], out = new Map();
    for (const u of list) {
      search: for (let r = 0; r < 16; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const a = ci + di, b = cj + dj;
        if (!inMap(a, b)) continue;
        const k = b * N + a;
        if (taken.has(k) || !tileOk(u, k)) continue;
        if (u.def.dom === 'sea' && seaTaken.some(([px, pz]) => Math.max(Math.abs(px - a), Math.abs(pz - b)) < (u.type === 'carrier' ? 5 : 3))) continue;
        taken.add(k);
        if (u.def.dom === 'sea') seaTaken.push([a, b]);
        out.set(u, [tc(a), tc(b)]);
        break search;
      }
    }
    return out;
  }
  return { tileOk, stepOk, findPath, goalTiles };
}
