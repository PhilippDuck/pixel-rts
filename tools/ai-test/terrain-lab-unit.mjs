// Prüft die Bedienlogik ohne WebGL und Browser: erzeugen, JSON übernehmen, schließen.
import assert from 'node:assert/strict';
import { setupTerrainLab, createDevTapCounter } from '../../terrain/lab.js';
const controls=Object.fromEntries(['biome','type','size','format','startCount','seed','sea','split','waterBias','forestDensity','reliefScale','mountainScale'].map(name=>[name,{name,value:'',nextElementSibling:{value:''}}]));
const sliders=['waterBias','forestDensity','reliefScale','mountainScale'].map(k=>controls[k]);
const listeners={};
const form={elements:{...controls,namedItem:n=>controls[n]},querySelectorAll:()=>sliders,addEventListener:(name,fn)=>listeners[name]=fn};
const status={textContent:''},textarea={value:''};
const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},fillRect(){},beginPath(){},arc(){},fill(){}};
const canvas={getContext:()=>ctx},buttons={};
for(const name of ['close','random','reset','copy','import','3d','battle'])buttons['[data-lab-'+name+']']={addEventListener:(e,fn)=>listeners[name]=fn,focus(){}};
const root={hidden:true,querySelector:q=>({form,canvas,textarea,'[data-lab-status]':status,...buttons})[q],addEventListener:(name,fn)=>listeners[name]=fn};
let focused=false;
globalThis.document={activeElement:{focus(){focused=true}}};
globalThis.FormData=class{*[Symbol.iterator](){for(const [k,v] of Object.entries(controls))yield[k,v.value]}};
let previewConfig,battleConfig;const lab=setupTerrainLab(root,c=>{previewConfig=c},(c,b)=>{battleConfig={c,b}});
lab.open();
assert.equal(root.hidden,false);assert.equal(canvas.width,84);assert.match(status.textContent,/84 × 36/);
assert.equal(JSON.parse(textarea.value).type,'front');
controls.biome.value='desert';listeners.input({target:controls.biome});assert.equal(Number(controls.forestDensity.value),0);assert(controls.forestDensity.disabled);listeners.submit({preventDefault(){}});assert.match(status.textContent,/Wüste/);assert.equal(JSON.parse(textarea.value).biome,'desert');
controls.seed.value='789';listeners['3d']();assert.equal(previewConfig.seed,789);assert.equal(previewConfig.biome,'desert');
listeners.battle();assert.equal(battleConfig.c.seed,789);assert.equal(battleConfig.b.deck,'all');
for(const [id,label,density] of [['winter','Winterlandschaft',.85],['forest','Waldgebiet',1.65],['urban','Stadtgebiet',0]]){controls.biome.value=id;listeners.input({target:controls.biome});assert.equal(Number(controls.forestDensity.value),density);assert.equal(controls.forestDensity.disabled,id==='urban');listeners.submit({preventDefault(){}});assert.match(status.textContent,new RegExp(label));assert.equal(JSON.parse(textarea.value).biome,id);}
controls.type.value='mountains';controls.forestDensity.value='0';
listeners.submit({preventDefault(){}});
assert.equal(JSON.parse(textarea.value).type,'mountains');assert.match(status.textContent,/0 % Wald/);
textarea.value='{"type":"islands","seed":17,"size":72,"format":1,"startCount":2}';
listeners.import();assert.equal(canvas.width,72);assert.equal(canvas.height,72);
textarea.value='nicht JSON';listeners.import();assert.match(status.textContent,/Ungültig/);
listeners.reset();assert.equal(JSON.parse(textarea.value).type,'front');
listeners.keydown({key:'Escape',preventDefault(){},stopPropagation(){}});
assert(root.hidden&&focused);
console.log('Kartenlabor: Öffnen, Regler, Import, Reset, Vorschau und Schließen bestanden.');

let clock=0, opens=0;const hit=createDevTapCounter(()=>opens++,()=>clock);
for(let i=0;i<5;i++){hit('version');clock+=900;}assert.equal(opens,1);
for(let i=0;i<4;i++){hit('version');clock+=100;}hit('other');assert.equal(opens,1);
clock+=7000;for(let i=0;i<5;i++){hit('other');clock+=1100;}assert.equal(opens,2);
console.log('Versteckter Mehrfach-Tap mit erweitertem Zeitfenster bestanden.');
