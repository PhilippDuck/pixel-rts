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

// Aufdecken: Hinweis erst nach dem Umdrehen, sofortiger Abbruch bei Berührung oder Weiter.
for(const reduced of [false,true]){
  const timers=[],classes=new Set(),elements=new Map();
  function element(){
    const el={dataset:{},isConnected:true,style:{setProperty(){}},textContent:'',classList:{add(...n){n.forEach(x=>el.classes.add(x));},remove(...n){n.forEach(x=>el.classes.delete(x));}},classes:new Set(),
      setAttribute(){},removeAttribute(){},addEventListener(t,f){this[t]=f;},appendChild(){},remove(){},getBoundingClientRect(){return {left:0,top:0,width:100,height:100};},
      querySelector(s){if(!elements.has(s))elements.set(s,element());return elements.get(s);}};
    return el;
  }
  const root=element(),card=element(),grid=root.querySelector('.pk-cards');grid.firstElementChild=card;card.classes=classes;
  const doc={getElementById:()=>null,createElement:()=>element(),body:{appendChild(){}}};
  doc.createElement=()=>root; // gemeinsame Mock-Elemente, keine echten Partikel nötig
  const openPack=createPack(doc,()=>({matches:reduced}),()=>{},(fn,ms)=>timers.push({fn,ms}));
  openPack({pack:[{id:'tank',rarity:'common'}],tile:()=>'',packImg:''});
  elements.get('.pk-pack').click({stopPropagation(){}});
  if(!reduced){timers.shift().fn();const deal=timers.find(t=>t.ms===260);deal.fn();}
  elements.get('.pk-next').click();
  assert(!classes.has('pk-swipe-hint'));
  if(!reduced)timers.find(t=>t.ms===550).fn();
  assert.equal(classes.has('pk-swipe-hint'),!reduced);
  grid.pointerdown({isPrimary:true,button:0,target:{closest:()=>card},pointerId:1,clientX:0,clientY:0});
  assert(!classes.has('pk-swipe-hint'));
}
console.log('Booster: Wisch-Hinweis nach Aufdecken und Abbruch bei Berührung geprüft.');
