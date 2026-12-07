// Durchquert alle Kacheln eines 3D-Segments, auch bei schnellen Geschossen.
// Rückgabe: erster Treffer als Anteil der Strecke (0 bis 1), sonst null.
export function traceBarrier(heights, N, half, a, b) {
  if (!heights) return null;
  const x = a.x + half, z = a.z + half, dx = b.x-a.x, dz = b.z-a.z, dy = b.y-a.y;
  let i = Math.floor(x), j = Math.floor(z), t = 0;
  const sx = Math.sign(dx), sz = Math.sign(dz);
  const tx = Math.abs(1/dx), tz = Math.abs(1/dz);
  let nx = sx ? ((sx > 0 ? i+1 : i)-x)/dx : Infinity;
  let nz = sz ? ((sz > 0 ? j+1 : j)-z)/dz : Infinity;
  while (t <= 1) {
    const end = Math.min(nx,nz,1);
    const h = i>=0 && i<N && j>=0 && j<N ? heights[j*N+i] : 0;
    if (h > 0 && Math.min(a.y+dy*t,a.y+dy*end) <= h) {
      return a.y+dy*t <= h ? t : Math.max(t,(h-a.y)/dy);
    }
    if (end === 1) break;
    if (nx === end) { i += sx; nx += tx; }
    if (nz === end) { j += sz; nz += tz; }
    t = end;
  }
  return null;
}

// Felswände und statische Häuser nutzen dieselbe Kachelmaske wie die Wegfindung.
export function makeBarrierHeights(N, half, TH, WALL, urban, relief, houseTop) {
  const heights = new Float32Array(N*N);
  let any = false;
  for (let k=0;k<heights.length;k++) if (WALL[k] && TH[k]>0) { heights[k]=TH[k]*relief; any=true; }
  for (const b of urban?.buildings || []) {
    const top = houseTop(b);
    for (let j=Math.floor(b.z-b.d/2+half);j<Math.ceil(b.z+b.d/2+half);j++)
      for (let i=Math.floor(b.x-b.w/2+half);i<Math.ceil(b.x+b.w/2+half);i++)
        if (i>=0&&i<N&&j>=0&&j<N) { const k=j*N+i; heights[k]=Math.max(heights[k],top); any=true; }
  }
  return any ? heights : null;
}
