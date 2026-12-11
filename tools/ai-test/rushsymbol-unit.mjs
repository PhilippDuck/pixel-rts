// Das Rush-Logo muss wie die übrigen Symbole als gerastertes Bild vorliegen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const game = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const art = readFileSync(new URL('../../card-art.js', import.meta.url), 'utf8');
const booster = readFileSync(new URL('../../booster.js', import.meta.url), 'utf8');
const pixels = [];
const ctx = { fillRect(x, y, w, h) { pixels.push([x, y, w, h, this.fillStyle]); } };
const canvas = { getContext: () => ctx, toDataURL: () => 'data:image/png;base64,pixel' };
const document = { createElement(tag) { assert.equal(tag, 'canvas'); return canvas; } };
globalThis.document = document;
const { symbol } = await import('../../card-art.js'); // seit v305 eigenes Modul statt Textausschnitt aus game.js
assert.match(symbol('rushTank'), /^data:image\/png/);
assert.equal(canvas.width, 128); assert.equal(canvas.height, 128);
assert(pixels.length > 50);
assert(pixels.every(([x, y, w, h]) => x % 4 === 0 && y % 4 === 0 && w === 4 && h === 4));
assert(pixels.some(p => p[4] === '#1899f5'));
assert(pixels.some(p => p[4] === '#ff7418'));
assert.match(game, /packImg: '\.\/brand\.png'/);
assert.match(game, /titleBrandIcon'\)\.src = '\.\/wordmark\.png'/);
assert.equal(readFileSync(new URL('../../brand.png', import.meta.url)).subarray(1,4).toString(), 'PNG');
assert.match(booster, /class="pk-back"><img src="\$\{packImg\}"/);
assert.match(art, /rush: 'bolt'/);
console.log('Rush-Pixelraster, Kartenrückseite und separates Eilmarsch-Symbol bestanden.');
