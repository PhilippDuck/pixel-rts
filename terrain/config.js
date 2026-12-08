import { biomeId, biomeProfile } from './biomes.js';
// Parameter des Kartengenerators. Alte Spielstände ohne diese Werte behalten das Originalverhalten.
export const TERRAIN_TYPES = ['front', 'continents', 'islands', 'pangaea', 'mountains', 'random'];
export const TERRAIN_DEFAULTS = Object.freeze({ waterBias: 0, forestDensity: 1, reliefScale: 1, mountainScale: 1 });
const clamp = (v, lo, hi, fallback) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : fallback;
export function terrainParameters(opts = {}) {
  const d = biomeProfile(opts.biome).parameters;
  return {
    waterBias: clamp(opts.waterBias ?? d.waterBias, -0.75, 0.75, d.waterBias),
    forestDensity: ['desert','urban'].includes(biomeId(opts.biome)) ? 0 : clamp(opts.forestDensity ?? d.forestDensity, 0, 2, d.forestDensity),
    reliefScale: clamp(opts.reliefScale ?? d.reliefScale, 0.5, 1.5, d.reliefScale),
    mountainScale: clamp(opts.mountainScale ?? d.mountainScale, 0.5, 1.5, d.mountainScale),
  };
}
// Nur für das Labor: begrenzte Eingaben, gerade Rastermaße und gültige Teilnehmerzahl.
export function labConfig(opts = {}) {
  const size = Math.round(clamp(opts.size ?? 84, 48, 192, 84) / 6) * 6;
  const format = [1, 1.5, 2, 2.2].includes(+opts.format) ? +opts.format : 2.2;
  const depth = size - 6 * Math.round(size * (1 - 1 / format) / 6);
  const maxPlayers = size < 72 || depth < 42 ? 2 : size < 96 || depth < 60 ? 4 : 6;
  return {
    size, format, ...(opts.baseAccess===true||opts.baseAccess==='true'?{baseAccess:true}:{}), ...(opts.landOnly===true||opts.landOnly==='true'?{landOnly:true}:{}), urbanStyle: Number(opts.urbanStyle) === 1 ? 1 : 2, landformStyle: Number(opts.landformStyle) === 1 ? 1 : 2, landforms: opts.landforms !== false && opts.landforms !== 'false', biome: biomeId(opts.biome), type: TERRAIN_TYPES.includes(opts.type) ? opts.type : 'front',
    seed: Math.round(clamp(opts.seed ?? 12345, 0, 999999, 12345)),
    sea: +opts.sea === -1 ? -1 : 1,
    split: [-1, 0, 1, 2].includes(+opts.split) ? +opts.split : 0,
    startCount: Math.round(clamp(opts.startCount ?? 2, 2, maxPlayers, 2)),
    ...terrainParameters(opts),
  };
}

// Die Testparameter gehören nicht zur Geländekonfiguration oder zum Spielstand.
export function labBattleConfig(opts={}) {
  return {mission:opts.mission==='defense'?'defense':'conquest',stage:Math.round(clamp(opts.stage ?? 5,1,50,5)),deck:['current','starter','all'].includes(opts.deck)?opts.deck:'all'};
}
