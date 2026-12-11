import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rockTransition,terrainColor,biomeProfile} from '../../terrain/biomes.js';
const game=readFileSync(new URL('../../game.js',import.meta.url),'utf8')+readFileSync(new URL('../../gallery.js',import.meta.url),'utf8'), // Sammlung seit v305 in gallery.js
  html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const els={tContinue:{},tCards:{classList:{toggle(k,v){this[k]=v;}}},tSaveInfo:{}};
const code=game.slice(game.indexOf('const cleanMapName ='),game.indexOf("$('titleBrandIcon').src"));
const set=new Function('$',code+';return setContinueAvailable;')(id=>els[id]);
set(true,'Rush · Stufe 4');assert.equal(els.tContinue.hidden,false);assert.equal(els.tCards.classList.primary,false);assert.equal(els.tSaveInfo.textContent,'Stufe 4');
set(false);assert.equal(els.tContinue.hidden,true);assert.equal(els.tCards.classList.primary,true);
assert(!html.includes('id="tGallery"'));assert(!html.includes('id="tContIco"'));assert(html.includes('id="titleBrandIcon"'));
assert.match(html, /<h1 class="logo titleBrand"><img id="titleBrandIcon" src="\.\/wordmark\.png" alt="Pixel Front"><\/h1>/);
const wordmark=readFileSync(new URL('../../wordmark.png',import.meta.url));
assert(wordmark.readUInt32BE(16)>wordmark.readUInt32BE(20)*4);
assert.equal(wordmark[25],6); // PNG mit Alphakanal
assert.match(game,/\$\('tDeck'\).addEventListener\('click',\(\)=>openCollection\(\)\)/);
assert.match(html,/data-view="collection"/);assert.match(html,/data-view="deck"/);
assert.match(html,/id="sTut">Einführung wiederholen/);assert.match(html,/id="sReset">Spiel zurücksetzen/);
for(const [file,dim] of [['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512]]){
 const png=readFileSync(new URL('../../'+file,import.meta.url));assert.equal(png.readUInt32BE(16),dim);assert.equal(png.readUInt32BE(20),dim);
}
const N=11,TH=new Float32Array(N*N).fill(1),WALL=new Uint8Array(N*N);WALL[5*N+5]=1;
const blend=rockTransition({N,TH,WALL,mapInfo:{}}),p=biomeProfile('grassland').palette;
for(let x=6;x<9;x++)assert(blend[5*N+x]>blend[5*N+x+1]);
assert.equal(blend[5*N+10],0);
assert.notEqual(terrainColor(p,1,0,false,false,false,blend[5*N+6]),p.ground[0]);
assert.equal(rockTransition({N,TH,WALL,mapInfo:{biome:'winter'}}),null);
assert.equal(TH[5*N+6],1);assert.equal(WALL[5*N+6],0);
console.log('Menü-Fortsetzen, Deck/Sammlung, Branding, PWA-Abmessungen und Felsfarbverlauf geprüft.');
