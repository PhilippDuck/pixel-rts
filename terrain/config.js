// Parameter des Kartengenerators. Alte Spielstände ohne diese Werte behalten das Originalverhalten.
export const TERRAIN_TYPES = ['front', 'continents', 'islands', 'pangaea', 'mountains', 'random'];
export const TERRAIN_DEFAULTS = Object.freeze({ waterBias: 0, forestDensity: 1, reliefScale: 1, mountainScale: 1 });
const clamp = (v, lo, hi, fallback) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : fallback;
export function terrainParameters(opts = {}) {
  return {
    waterBias: clamp(opts.waterBias ?? 0, -0.75, 0.75, 0),
    forestDensity: clamp(opts.forestDensity ?? 1, 0, 2, 1),
    reliefScale: clamp(opts.reliefScale ?? 1, 0.5, 1.5, 1),
    mountainScale: clamp(opts.mountainScale ?? 1, 0.5, 1.5, 1),
  };
}
// Nur für das Labor: begrenzte Eingaben, gerade Rastermaße und gültige Teilnehmerzahl.
export function labConfig(opts = {}) {
  const size = Math.round(clamp(opts.size ?? 84, 48, 192, 84) / 6) * 6;
  const format = [1, 1.5, 2, 2.2].includes(+opts.format) ? +opts.format : 2.2;
  const depth = size - 6 * Math.round(size * (1 - 1 / format) / 6);
  const maxPlayers = size < 72 || depth < 42 ? 2 : size < 96 || depth < 60 ? 4 : 6;
  return {
    size, format, type: TERRAIN_TYPES.includes(opts.type) ? opts.type : 'front',
    seed: Math.round(clamp(opts.seed ?? 12345, 0, 999999, 12345)),
    sea: +opts.sea === -1 ? -1 : 1,
    split: [-1, 0, 1, 2].includes(+opts.split) ? +opts.split : 0,
    startCount: Math.round(clamp(opts.startCount ?? 2, 2, maxPlayers, 2)),
    ...terrainParameters(opts),
  };
}
