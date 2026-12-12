// Karriere-Freischaltung: besondere Türme und Wetter erst ab bestimmten Stufen, Einführung einer neuen Wetterart
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPECIAL_UNLOCK, WEATHER_UNLOCK, unlockedAt } from '../../game-data.js';
import { createWeather } from '../../weather.js';
import { seeded } from '../../math.js';
assert.deepEqual(unlockedAt(SPECIAL_UNLOCK, 1), []); assert.deepEqual(unlockedAt(SPECIAL_UNLOCK, 2), []);
assert.deepEqual(unlockedAt(SPECIAL_UNLOCK, 3), ['radar']); assert.deepEqual(unlockedAt(WEATHER_UNLOCK, 6), []);
assert(Math.min(...Object.values(SPECIAL_UNLOCK)) >= 3 && Math.min(...Object.values(WEATHER_UNLOCK)) >= 3);
// nie zwei Neuerungen auf derselben Stufe (Ausnahme: Sturm/Sandsturm, je nach Biom nur eine davon möglich)
const stages = [...Object.values(SPECIAL_UNLOCK), WEATHER_UNLOCK.storm, WEATHER_UNLOCK.fog, WEATHER_UNLOCK.tornado];
assert.equal(new Set(stages).size, stages.length);
let biome = 'grassland';
const G = { rnd: seeded(4), simTime: 0, biome: () => biome, extent: () => ({ x0: 0, x1: 80, z0: 0, z1: 40 }), isLand: () => true, hqs: () => [], $: () => null, toast() {} };
const w = createWeather(G);
assert.equal(w.start({ allow: [], seen: [] }), null); assert(!w.state()?.kind);
assert.equal(w.start({ allow: ['storm'], seen: [] }), 'storm'); assert.equal(w.state().kind, 'storm'); // Einführung sicher
assert.equal(w.start({ allow: ['storm'], seen: [], intro: false }), null); // Turm-Einführung in derselben Partie: keine Wetter-Einführung
for (let i = 0; i < 40; i++) { w.start({ allow: ['storm', 'sand'], seen: ['storm'] }); assert(!w.state()?.kind || w.state().kind === 'storm'); }
biome = 'desert'; assert.equal(w.start({ allow: ['storm', 'sand'], seen: ['storm'] }), 'sand');
biome = 'grassland'; w.start({ allow: ['storm', 'fog'], seen: ['storm', 'fog'] });
assert.deepEqual(w.save().allow, ['storm', 'fog']); // Folgewetter und Spielstand behalten die Freischaltung
const src = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
assert.match(src, /career\.seen \?\?= \[\.\.\.unlockedAt\(SPECIAL_UNLOCK, career\.wins\)/);
console.log('Freischaltung: Türme ab Stufe 3, Wetter ab Stufe 7, Einführung je Partie höchstens eine Neuerung, Biom und Folgewetter geprüft.');
