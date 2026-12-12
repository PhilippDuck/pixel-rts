// Lebenspunkte pro Karte und bestehende Konterrelationen.
import assert from 'node:assert/strict';
import { TYPES, CARDS, MULT } from '../../game-data.js';
import { readFileSync } from 'node:fs';
const health = id => CARDS[id].units.reduce((sum, [type, n]) => sum + TYPES[type].hp * n, 0);
assert.equal(TYPES.soldier.hp, 140);
assert.equal(TYPES.tank.hp, 220);
assert.equal(health('inf'), 420);
assert.equal(health('tank'), 440);
assert.equal(TYPES.soldier.dmg, 15);
assert.equal(MULT.tank.soldier, 2.4);
assert.equal(MULT.soldier.tank, 0.08); assert(MULT.soldier.aa > 1); // seit v352: Gewehre gegen Panzer fast wirkungslos, Flak bleibt Infanterie-Ziel
const game = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
assert.match(game, /hp: rushProtected\(u\) \? u.def.hp : Math.min\(d.hp, u.def.hp\)/);
console.log('Infanterie- und Panzer-LP, Kartensummen, Konter und Ladegrenze bestanden.');
