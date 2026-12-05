// Grafikprofile: nur Darstellung/Audio und Titel-Demo; kein Einfluss auf die Spielsimulation.
export const GRAPHICS = {
  save: { name: 'Akku sparen', fps: 30, dpr: 1, shadowSize: 0, shadowInterval: Infinity, puffCap: 80, puffEvery: 2, decalCap: 48, sparks: false, demoFps: 15, demoRate: 0.5, idleFps: 8, focusInterval: 0.2, audioInterval: 0.1 },
  balanced: { name: 'Ausgewogen', fps: 45, dpr: 1.5, shadowSize: 1024, shadowInterval: 0.1, puffCap: 180, puffEvery: 1, decalCap: 128, sparks: true, demoFps: 24, demoRate: 0.75, idleFps: 12, focusInterval: 0.1, audioInterval: 0.075 },
  quality: { name: 'Qualität', fps: 60, dpr: 2, shadowSize: 2048, shadowInterval: 0, puffCap: 320, puffEvery: 1, decalCap: 320, sparks: true, demoFps: 30, demoRate: 1, idleFps: 15, focusInterval: 0.05, audioInterval: 0.05 },
};
export function defaultGraphics(nav = {}, coarse = false) {
  return /iPhone|iPad|iPod|Android/i.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1) || coarse ? 'save' : 'quality';
}
export const isGraphicsProfile = id => Object.hasOwn(GRAPHICS, id);

// RAF kann schneller als die gewünschte Bildrate laufen. Restzeit mitnehmen, damit
// z. B. 45 FPS auf einem 60-Hz-Display nicht versehentlich auf 30 FPS fallen.
export function createFramePacer() {
  let credit = 0, elapsed = 0, previousFps = 0;
  return {
    reset() { credit = elapsed = previousFps = 0; },
    tick(dt, fps, immediate = false) {
      if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(fps) || fps <= 0) return null;
      const interval = 1 / fps;
      if (fps !== previousFps) { credit = Math.min(credit, interval); previousFps = fps; }
      credit += dt; elapsed += dt;
      if (!immediate && credit + 0.00025 < interval) return null;
      credit = immediate ? 0 : Math.max(0, credit - interval) % interval;
      const spent = elapsed; elapsed = 0; return spent;
    }
  };
}
// Fester Spieltakt, unabhängig davon, ob in diesem RAF ein Bild gezeichnet wird.
export function advanceSimulation(acc, dt, rate, step, run) {
  acc = Math.min(acc + dt * rate, step * 6);
  while (acc + 1e-9 >= step) { acc = Math.max(0, acc - step); run(step); }
  return acc;
}
