// Eichung der Coins (coins.js): Sieg ≈ 1 Booster, überragend ≈ 1,5, zwei Niederlagen ≈ 1, krasse Niederlage ≈ ⅓.
import assert from 'node:assert/strict';
import { matchCoins, BOOSTER_PRICE, LOSS_MIN, LOSS_MAX } from '../../coins.js';
const win = (stars, awards = 0) => matchCoins({ win: true, stars, awards }).coins;
const loss = (score, foeLeft) => matchCoins({ win: false, score, foeLeft });
assert.ok(win(1) < BOOSTER_PRICE && win(1.5) >= 90, 'hart erkämpfter Sieg knapp unter einem Booster');
assert.ok(win(2) >= BOOSTER_PRICE && win(2) < 1.25 * BOOSTER_PRICE, 'durchschnittlicher Sieg = ein Booster');
assert.ok(win(3) >= 1.4 * BOOSTER_PRICE && win(3, 9) <= 1.6 * BOOSTER_PRICE, 'überragender Sieg ≈ 1,5 Booster (Auszeichnungen gedeckelt)');
assert.equal(loss(0, 1).coins, LOSS_MIN); assert.ok(LOSS_MIN <= BOOSTER_PRICE / 3 + 5, 'krasse Niederlage ≈ ⅓ Booster');
const normal = loss(30, .5).coins; assert.ok(normal >= 45 && normal <= 55 && 2 * normal >= 90, 'zwei normale Niederlagen ≈ ein Booster: ' + normal);
assert.ok(loss(50, .05).coins >= 55 && loss(100, 0).coins === LOSS_MAX, 'knappe Niederlage mehr, gedeckelt');
assert.ok(loss(40, .2).coins > loss(40, .8).coins, 'je knapper, desto mehr');
assert.ok(loss(NaN, undefined).coins >= LOSS_MIN, 'fehlende Werte stürzen nicht ab');
console.log('Coins-Eichung bestanden:', { sieg1: win(1), sieg2: win(2), sieg3: win(3, 3), normal, knapp: loss(50, .1).coins, krass: loss(5, .95).coins });
