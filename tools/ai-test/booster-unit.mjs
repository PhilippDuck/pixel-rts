// Booster-Animationen sind unabhängig vom Akkusparprofil; Systempräferenz bleibt erhalten.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../booster.js', import.meta.url), 'utf8');
const createPack = new Function('document', 'matchMedia', 'addEventListener', 'setTimeout', source.replace('export function openPack', 'function openPack') + '\nreturn openPack;');
for (const [effects, reduced, expected] of [
  ['save', false, 'balanced'], ['balanced', false, 'balanced'], ['quality', false, 'quality'],
  ['save', true, 'save'], ['balanced', true, 'save'], ['quality', true, 'save']
]) {
  const sounds = [], classes = [], timers = [], elements = new Map();
  const element = () => ({
    dataset: {}, isConnected: true, textContent: '',
    setAttribute() {}, addEventListener(type, fn) { this[type] = fn; },
    classList: { add(...names) { classes.push(...names); } },
    remove() {}, get firstElementChild() { return element(); },
    querySelector(selector) { if (!elements.has(selector)) elements.set(selector, element()); return elements.get(selector); }
  });
  const root = element();
  const doc = { getElementById: () => null, createElement: () => root, body: { appendChild() {} } };
  const openPack = createPack(doc, () => ({ matches: reduced }), () => {}, (fn, ms) => timers.push(ms));
  openPack({ pack: [{ id: 'tank' }], tile: () => '', packImg: '', effects, sfx: kind => sounds.push(kind) });
  assert.equal(root.dataset.effects, expected);
  elements.get('.pk-pack').click({ stopPropagation() {} });
  assert.equal(classes.includes('shake'), !reduced);
  assert.equal(sounds.includes('packShake'), !reduced);
  assert.equal(timers.includes(750), !reduced);
}
console.log('Booster: alle Grafikprofile und Bewegungsreduktion bestanden.');
