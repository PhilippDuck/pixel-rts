import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { store } from './storage.js';
import { biomeId, biomeProfile, terrainColor, rushBiome, desertDecorations, rockTransition } from './terrain/biomes.js';
import { planOilSpots, planBridgeTiles, planFrontBridges, assignStarts } from './terrain/world-plan.js';
import { traceBarrier, makeBarrierHeights } from './terrain/occlusion.js';
import { generateTerrain, VOID } from './terrain/generator.js';
import { setupTerrainLab, createDevTapCounter } from './terrain/lab.js';
import { SPECIAL_UNLOCK, WEATHER_UNLOCK, unlockedAt, FIELD_CARDS, CARDS, RUSH_ACTIVE_LIMITS, CARD_START, CARD_UNLOCKS, STANCES, PION, VERSION, FOREST_VEHICLE_SPEED, TEAM, colorNames, TYPES, SHOT, PRODUCE, BUILD, UPGRADE, UPKEEP, STARVE, SUPPLY, ACC, CARGO, SLOT, ZONE, REACH, DMG_SCALE, MULT, HANGAR, AI_LEVELS, SIGHT, MAP_NAMES } from './game-data.js';
import { hash, vnoise, fbm, smooth, seeded, N4 } from './math.js';
import { createAircraftSystem, scoutRun, airRunPosition, skyFloor } from './aircraft.js';
import { createAudio } from './audio.js';
import { createOverlay } from './overlay.js';
import { createEndBoard } from './endboard.js';
import { RARITIES, cardActiveLimit, cardDetail, cardIcon, SYMBOL, symbol, isOrderCard, createCardArt } from './card-art.js';
import { createGallery } from './gallery.js';
import { createRushControls } from './rush-controls.js';
import { createRushScore } from './rush-score.js';
import { createMinimap } from './minimap.js';
import { createSpecialTowers, NEUTRAL } from './special-towers.js';
import { createWeather, WEATHER } from './weather.js';
import { createWeatherFx } from './weather-fx.js';
import { createPathfindingSystem, boatSpeed } from './pathfinding.js';
import { createController } from './ai.js';
import { openPack } from './booster.js';
import { packFor, starBonus } from './booster-rewards.js';
import { matchCoins, SHOP, BOOSTER_PRICE, COIN_SVG } from './coins.js';
import { deckCardCap, deckStats, resolveDeck, playableDeck, deckLimit, adaptMissionDeck, missionDeckValid, initDeckSlots, storeActiveDeck, selectDeck } from './deck.js';
import { GRAPHICS, defaultGraphics, isGraphicsProfile, createFramePacer, advanceSimulation, trackRushIndicators, rushIndicatorState, arSupported, isQuest } from './graphics.js';
import { drawDefenseHand, defenseRerollCost, rerollDefense, extraDefensePick, chooseDefenseCard, commitDefenseCard, skipDefensePick, launchDefense, tickDefense, defenseUnopposedWinner, inDefenseZone, defensePolygon, lockDeployment, registerDeployment, missingDeployments, defenseAllTowers, planDefenseReinforcements, defenseMapOptions, defenseGoals, isDeploymentCard, resetDeployment } from './missions/defense.js';
import { createCardMode, CARD_DECIDE, CARD_EVERY, WAIT_GAIN, WAIT_CAP, waitRate, RUSH_ZONE, CARD_CAP, defensiveFlak } from './cards.js';

const $ = id => document.getElementById(id);
const terrainLab = setupTerrainLab($('terrainLab'), openLab3d, openLabBattle);
// Öl-Symbol: Tropfen statt des Wortes in Zahlenangaben; oilHtml macht aus Klartext (Toast, Tooltip) HTML mit Tropfen
// Öltropfen als Pixelgrafik (7×9 Raster) passend zum Pixel-Kommandopult
const OIL = '<svg class="oil" viewBox="0 0 7 9" width="9" height="12" shape-rendering="crispEdges" aria-hidden="true"><path d="M3 0h1v2H3zM2 2h3v2H2zM1 4h5v1H1zM0 5h7v2H0zM1 7h5v1H1zM2 8h3v1H2z" fill="currentColor"/><path d="M1 5h1v2H1z" fill="#fff6c8"/></svg>';
const CROSS = '<svg class="hpx" viewBox="0 0 5 5" width="10" height="10" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 0h1v2h2v1H3v2H2V3H0V2h2z" fill="currentColor"/></svg>'; // Lebens-Symbol
const oilHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/Öl(?![a-zäöüß])/g, OIL).replace(/\bLP\b|Leben(?![a-zäöüß])/g, CROSS).replace(/\n/g, '<br>');
let demo = false, mode = 'title', labBattleState = null;
// Lokaler Spieler: sein Team steuert diese Oberfläche, Sicht und Meldungen. Menschen-Plätze tragen im Roster human: true (bis zu 6 im Mehrspieler).
let ME = 'blue';
let cardMode = false; // Kartenmodus „Frontlinie“ (cards.js): nur Kartenwahl, alle Einheiten automatisch
const autoCtl = team => !human(team) || demo || cardMode; // Einheiten steuern sich selbst (KI, Demo, Kartenmodus)
let arOn = false; // AR-Zuschauen (ar.js) läuft: im Rush übernimmt so lange die KI die eigene Kartenwahl
const human = team => arOn && cardMode && team === ME ? false : players[team] ? !!(players[team].human ?? team === 'blue') : team === ME; // alte Spielstände: blau war der Mensch
const GAME_SPEED = 0.5; // 1× im Spiel entspricht dem früheren ½×
const ZSCALE = innerWidth < 700 ? 2 : 3; // Bildschirmmaßstab der Zoomstufen, unabhängig von der Pixel-Stärke
const PX_LEVELS = [0, 2, 3, 4, 5], PX_NAMES = ['Aus', 'Fein', 'Mittel', 'Grob', 'Sehr grob'];
const params = { graphics: defaultGraphics(navigator, matchMedia('(pointer: coarse)').matches && innerWidth < 1000), pixLvl: ZSCALE === 2 ? 1 : 2, px: ZSCALE, icons: true, paused: false, speed: 2, autoPause: false, rushAuto: true, lefty: false, mode: 'pan' };
const graphics = () => GRAPHICS[params.graphics];
let graphicsDirty = true, shadowDirty = true, visualInputUntil = 0;
const markGraphicsDirty = () => { graphicsDirty = true; visualInputUntil = performance.now() + 350; };
// Zoom = Auflösung: feste Stufen in Pixeln pro Kachel, die Bildschirm-Pixelgröße bleibt immer gleich
// Feine Zoomstufen (Pixel pro Kachel); dazwischen wird weich übergeblendet, im Stillstand bleibt das Bild pixelgenau
const ZOOMS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32], Z_DEFAULT = 9;
// ab dieser Stufe (Pixel pro Kachel) und weiter draußen: Symbole statt 3D-Einheiten
const ICON_ZOOM = 7; // Einheiten werden ab dieser Zoomstufe zu Symbolen; große Modelle (Träger, Schiffe) erst viel weiter draußen, Infanterie zuerst
const iconZoom = u => { if (u.def.building) return ICON_ZOOM; const z = ICON_ZOOM * 0.42 / Math.max(0.42, u.def.r); return u.type === 'soldier' || u.def.dom === 'air' ? ZOOMS.find(s => s > z) ?? z : z; }; // Infanterie und Jets eine Stufe früher
const iconFor = u => params.icons && ZOOMS[zi] <= iconZoom(u);
let zi = Z_DEFAULT, T = 1 / ZOOMS[zi], Tt = T;

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: isQuest(navigator) });
renderer.setPixelRatio(Math.min(devicePixelRatio, graphics().dpr));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !!graphics().shadowSize;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;
const ov = $('ov'), ctx = ov.getContext('2d');

// ---------- Rauschen ----------
const rnd = Math.random;
// ---------- Kartengenerator ----------
let urban = null;
let BLOCK = new Uint8Array(1), FOREST = new Uint8Array(1), WRECK = new Uint8Array(1), BRIDGE = new Uint8Array(1), BY = new Float32Array(1), BH = new Float32Array(1), TRAP = new Uint8Array(1);
let N = 72, HALF = 36, W = 72, D = 72, HX = 36, HZ = 36, X0 = 0, X1 = 72, Z0 = 0, Z1 = 72, TH = new Float32Array(1), WD = new Uint8Array(1), WALL = new Uint8Array(1);
const mapOpts = { biome: 'grassland', landforms: false, landformStyle: 2, urbanStyle: 2, size: 72, format: 1, type: 'continents', ai: 'normal', seed: (Math.random() * 1e6) | 0 };
let mapInfo = { blue: [-22, 0], red: [22, 0], sites: { blue: [], red: [] }, type: 'continents', groundLink: true, allLinked: true };
const inMap = (i, j) => i >= X0 && j >= Z0 && i < X1 && j < Z1;
const tc = i => i - HALF + 0.5, ti = x => Math.floor(x + HALF);
const tileAt = (x, z) => { const i = ti(x), j = ti(z); return inMap(i, j) ? j * N + i : -1; };
const hAt = (x, z) => { const k = tileAt(x, z); return k < 0 ? -1 : TH[k]; };
// Geländehöhe mit Rampen: jede Kachelecke hat die gemittelte Höhe der angrenzenden festen Kacheln (Felswände bleiben Klippen)
const terrainEdits = new Map(), terrainFlat = [], bridgeFlat = new Set(); let terrainDirty = false; // Planier-Änderungen am Gelände (Index → Höhe), werden mitgespeichert
const RELIEF = 1.7; // Höhenüberhöhung nur in der Darstellung: Rampen und Felswände wirken plastischer
let VH = null;
function buildVH() {
  landVer++;
  VH = new Float32Array((N + 1) * (N + 1));
  for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
    let sum = 0, cnt = 0, wet = false;
    for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) { const i = a + di, j = b + dj; if (!inMap(i, j)) { wet = true; continue; } const k = j * N + i; if (TH[k] > 0 && !WALL[k]) { sum += TH[k]; cnt++; } else if (TH[k] <= 0) wet = true; }
    // Ufer läuft flach ins Wasser aus statt als hohe Kante
    VH[b * (N + 1) + a] = cnt ? (wet ? Math.min(sum / cnt * RELIEF, 0.18) : sum / cnt * RELIEF) : 0;
  }
  // planierte Bauplätze: die 4×4 Eckpunkte um das 3×3-Feld liegen exakt auf Zielhöhe, damit nichts im Hang steckt
  // Brückenköpfe: Uferfeld eben auf seiner Höhe (Kaimauer zum Wasser), damit die Auffahrt bündig aufliegt
  for (const k of bridgeFlat) { const ci = k % N, cj = (k / N) | 0, h = TH[k] * RELIEF; for (let b = cj; b <= cj + 1; b++) for (let a = ci; a <= ci + 1; a++) VH[b * (N + 1) + a] = h; }
  for (const [ci, cj] of terrainFlat) { const h = TH[cj * N + ci] * RELIEF; for (let b = cj; b <= cj + 3; b++) for (let a = ci; a <= ci + 3; a++) VH[b * (N + 1) + a] = h; }
}
const cornerH = (i, j) => { const w = N + 1; return [VH[j * w + i], VH[j * w + i + 1], VH[(j + 1) * w + i + 1], VH[(j + 1) * w + i]]; }; // c00, c10, c11, c01
const tileTop = (i, j) => Math.max(...cornerH(i, j));
const surfAt = (x, z) => {
  const k = tileAt(x, z); if (k >= 0 && BRIDGE[k]) return BY[k]; if (k < 0 || TH[k] <= 0) return 0; if (WALL[k] || !VH) return TH[k] * RELIEF;
  const i = k % N, j = (k / N) | 0, u = Math.min(1, Math.max(0, x - (i - HALF))), v = Math.min(1, Math.max(0, z - (j - HALF))), [c00, c10, c11, c01] = cornerH(i, j);
  return u >= v ? c00 + u * (c10 - c00) + v * (c11 - c10) : c00 + u * (c11 - c01) + v * (c01 - c00);
};
const { tileOk, stepOk, findPath, goalTiles, isWater } = createPathfindingSystem({
  getMap: () => ({ N, TH, WD, WALL, BLOCK, FOREST, WRECK, BRIDGE, BH, TRAP, ROAD: urban?.road, COVER: urban?.cover, CRUSH: cardMode, SWIM: cardMode }), inMap, tileAt, tc, ti,
  getUnits: () => units, Vector2: THREE.Vector2
});
const walkable = (a, b) => (TH[b] > 0 || BRIDGE[b]) && !WALL[b] && !urban?.blocked[b] && Math.abs((BRIDGE[a] ? BH[a] : TH[a]) - (BRIDGE[b] ? BH[b] : TH[b])) <= 0.5;
function groundConnected(a, b, walk = walkable) {
  const seen = new Uint8Array(N * N), q = [a]; seen[a] = 1;
  for (let h = 0; h < q.length; h++) { const k = q[h]; if (k === b) return true; const i = k % N, j = (k / N) | 0;
    for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!inMap(x, y)) continue; const n = y * N + x; if (!seen[n] && walk(k, n)) { seen[n] = 1; q.push(n); } } }
  return false;
}
const playerLimit = () => mapOpts.size < 72 ? 2 : mapOpts.size < 96 ? 4 : 6;

// Übernimmt ausschließlich die erzeugten Daten; Laufzeitänderungen bleiben beim Spiel.
function generateMap(startCount = 0, previewOnly = false) {
  const result = generateTerrain(mapOpts, startCount, previewOnly);
  terrainEdits.clear(); terrainFlat.length = 0; bridgeFlat.clear(); terrainDirty = false;
  ({ N, HALF, W, D, HX, HZ, X0, X1, Z0, Z1, TH, WD, WALL, BLOCK, FOREST, WRECK, BRIDGE, BY, BH, TRAP, mapInfo } = result);
  urban = result.urban || null;
  buildVH();
}

const gm = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]), 3, 1);
gm.minFilter = gm.magFilter = THREE.NearestFilter; gm.needsUpdate = true;
const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: gm, ...extra });

// ---------- Szene ----------
const scene = new THREE.Scene();
const SKY = new THREE.Color('#0f1626'); scene.background = SKY; // Leere um die schwebende Insel
const hemi = new THREE.HemisphereLight('#dcefff', '#6a5a48', 1.35); scene.add(hemi); // Sturm dimmt (weather-fx.js)
const sun = new THREE.DirectionalLight('#fff1d6', 2.7);
sun.position.set(-20, 40, 18); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 1, far: 120 });
sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), vv = new THREE.Vector3(), ss = new THREE.Vector3(), c = new THREE.Color();
const colGeo = new THREE.BoxGeometry(1, 1, 1); colGeo.translate(0, -0.5, 0);
const tileGeo = new THREE.PlaneGeometry(1, 1); tileGeo.rotateX(-Math.PI / 2);
const trunkG = new THREE.CylinderGeometry(0.07, 0.1, 0.4, 5); trunkG.translate(0, 0.2, 0);
const crownG = new THREE.ConeGeometry(0.42, 0.9, 6); crownG.translate(0, 0.8, 0);
const sparkGeo = new THREE.PlaneGeometry(0.38, 0.1); sparkGeo.rotateX(-Math.PI / 2);
const decorBox = new THREE.BoxGeometry(1,1,1), decorRock = new THREE.IcosahedronGeometry(0.5,0);
const SHARED = new Set([colGeo, tileGeo, trunkG, crownG, sparkGeo, decorBox, decorRock]);
// Wenige gemeinsame Instanz-Meshes halten die Wüstendekoration auch mobil günstig.
function buildDesertDecor() {
  const spots = desertDecorations({N,HALF,X0,X1,Z0,Z1,TH,WALL,BLOCK,mapInfo},mapOpts.seed);
  const batches = new Map(), rotation = new THREE.Euler();
  for(const {kind,x,z,scale:s,yaw:a} of spots) {
    const y=surfAt(x,z), cs=Math.cos(a), sn=Math.sin(a);
    const add=(color,dx,dy,dz,w,h,d,rz=0,turn=0,geo=decorBox)=>{
      const key=color+(geo===decorRock?'rock':'box');
      if(!batches.has(key)) batches.set(key,{color,geo,matrices:[]});
      const t=a+turn;
      m4.compose(vv.set(x+s*(dx*cs+dz*sn),y+s*dy,z+s*(-dx*sn+dz*cs)),qq.setFromEuler(rotation.set(0,t,rz,'YXZ')),ss.set(w*s,h*s,d*s));
      batches.get(key).matrices.push(m4.clone());
    };
    if(kind==='rock') {
      add('#91795f',0,.18,0,.75,.45,.63,.15,0,decorRock);
      add('#b19a78',.28,.1,.18,.35,.24,.31,-.1,.5,decorRock);
    } else if(kind==='cactus') {
      add('#587c47',0,.46,0,.16,.92,.17);
      add('#668c50',-.15,.41,0,.23,.12,.13);
      add('#668c50',-.25,.53,0,.12,.35,.13);
      add('#587c47',.15,.3,0,.23,.12,.13);
      add('#587c47',.25,.43,0,.12,.36,.13);
    } else if(kind==='dead') {
      add('#806045',0,.42,0,.13,.84,.13,.1);
      add('#947455',-.17,.57,0,.09,.42,.09,.75);
      add('#806045',.17,.69,0,.08,.38,.08,-.65);
    } else {
      add('#93764e',0,.66,0,.15,1.32,.15);
      for(let n=0;n<5;n++) {
        const t=n*Math.PI*2/5, dx=Math.cos(t), dz=-Math.sin(t);
        add(n%2?'#718745':'#597638',dx*.25,1.34,dz*.25,.57,.075,.19,-.24,t);
        add('#597638',dx*.51,1.24,dz*.51,.24,.06,.13,-.55,t);
      }
    }
  }
  for(const {color,geo,matrices} of batches.values()){
    const mesh=new THREE.InstancedMesh(geo,toon(color,{flatShading:true}),matrices.length);
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m)); mesh.instanceMatrix.needsUpdate=true;
    mesh.castShadow=mesh.receiveShadow=true; worldGroup.add(mesh);
  }
}
// Dreiecksprisma für Satteldächer; alle Häuser teilen dieselbe Geometrie.
const roofGeo = new THREE.BufferGeometry();
{
  const a=[-.5,0,-.5],b=[0,1,-.5],c=[.5,0,-.5],d=[-.5,0,.5],e=[0,1,.5],f=[.5,0,.5];
  roofGeo.setAttribute('position',new THREE.Float32BufferAttribute([a,b,c,d,f,e,a,d,e,a,e,b,b,e,f,b,f,c,a,c,f,a,f,d].flat(),3));
  roofGeo.computeVertexNormals();SHARED.add(roofGeo);
}
// Häuser sind statisches Gelände, keine angreifbaren Produktionsgebäude.
let barrierHeights = null;
const houseGable = b => b.height < 3.3 && hash(tileAt(b.x,b.z),mapOpts.seed+43)<.55;
const barrierHit = (a,b) => traceBarrier(barrierHeights,N,HALF,a,b);
const raised = (p,h) => ({x:p.x,y:(p.y ?? surfAt(p.x,p.z))+h,z:p.z});
function shotClear(u,t,w=null,pos=u.pos) {
  if (!barrierHeights || (!w && u.def.arty)) return true;
  const key=w?.key || u.type, sp=SHOT[key] || SHOT.tank;
  const a=raised(pos,key==='sub'?.08:.35), b=raised(t.pos,.3);
  const arc=sp.arc*Math.min(1,Math.hypot(a.x-b.x,a.z-b.z)/6);
  if (!arc && !sp.bombDrop) return barrierHit(a,b)===null;
  let prev=a;
  for(let i=1;i<=12;i++){
    const k=i/12, q={x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k,y:a.y+(b.y-a.y)*(sp.bombDrop?k**1.45:k)+Math.sin(k*Math.PI)*arc};
    if(barrierHit(prev,q)!==null)return false;
    prev=q;
  }
  return true;
}
function buildUrbanDecor() {
  if(!urban)return;
  const batches=new Map();
  const piece=(color,x,y,z,w,h,d,geo=decorBox)=>{
    const key=color+(geo===roofGeo?'roof':geo===decorRock?'rock':'box');
    if(!batches.has(key))batches.set(key,{color,geo,matrices:[]});
    m4.makeScale(w,h,d);m4.setPosition(x,y,z);
    batches.get(key).matrices.push(m4.clone());
  };
  const walls=['#b67759','#aab2b7','#d3b98c','#a55e49','#91aaa2','#c4aaa8'];
  for(const b of urban.buildings){
    const y=surfAt(b.x,b.z), h=b.height, c=walls[b.tone%walls.length];
    if(b.ruin){
      piece(c,b.x-b.w*.36,y+h*.38,b.z,.28,h*.76,b.d*.9);
      piece(c,b.x,y+h*.27,b.z+b.d*.36,b.w*.85,h*.54,.28);
      piece('#77736c',b.x+.37,y+.12,b.z-.3,.65,.24,.52);
    }else{
      piece(c,b.x,y+h*.5,b.z,b.w*.9,h,b.d*.9);
      const gable=houseGable(b);
      if(gable)piece(b.tone%2?'#62636b':'#985442',b.x,y+h,b.z,b.w*.99,.58,b.d*.99,roofGeo);
      else piece('#575a5e',b.x,y+h+.09,b.z,b.w*.96,.18,b.d*.96);
      for(let row=.42;row<h-.12;row+=.68)for(const dx of [-.43,.43])
        for(const side of [-1,1])piece('#3b4651',b.x+dx,y+row,b.z+side*b.d*.454,.29,.24,.025);
      // Ein paar Mörtelfugen und Ziegelbänder betonen die roten Backsteinhäuser.
      if(b.tone===0||b.tone===3)for(let row=.69;row<h-.15;row+=.68)
        for(const side of [-1,1])piece('#c18f73',b.x,y+row,b.z+side*b.d*.455,b.w*.89,.035,.025);
    }
  }
  for(const t of urban.trees||[]){
    const k=tileAt(t.x,t.z);if(k<0||TH[k]<=0||BLOCK[k])continue;
    const y=surfAt(t.x,t.z),s=t.scale;
    piece('#74573d',t.x,y+.28*s,t.z,.12*s,.56*s,.12*s);
    piece('#547b3e',t.x,y+.88*s,t.z,.78*s,.92*s,.76*s,decorRock);
    piece('#78a055',t.x+.13*s,y+1.13*s,t.z-.05*s,.48*s,.55*s,.5*s,decorRock);
  }
  for(const {color,geo,matrices} of batches.values()){
    const m=new THREE.InstancedMesh(geo,toon(color,{flatShading:true,side:THREE.DoubleSide}),matrices.length);
    matrices.forEach((v,i)=>m.setMatrixAt(i,v));m.instanceMatrix.needsUpdate=true;
    m.castShadow=m.receiveShadow=true;worldGroup.add(m);
  }
}
const worldGroup = new THREE.Group(); scene.add(worldGroup);
let deepTiles = [], sparks = null, seaMesh = null, waterSpots = [];
const sparkLife = Array.from({ length: 60 }, () => ({ x: 0, z: 0, t: rnd() * 3 }));
function buildWorld() {
  barrierHeights=makeBarrierHeights(N,HALF,TH,WALL,urban,RELIEF,b=>surfAt(b.x,b.z)+(b.ruin?b.height*.76:b.height+(houseGable(b)?.58:.18)));
  const palette = biomeProfile(mapInfo.biome).palette;
  const rockBlend = rockTransition({N,TH,WALL,mapInfo});
  graphicsDirty = shadowDirty = true;
  worldGroup.traverse(o => { if (o.isMesh) { if (!SHARED.has(o.geometry)) o.geometry.dispose(); o.material.dispose(); if (o.isInstancedMesh) o.dispose(); } });
  worldGroup.clear();
  let landN = 0, waterN = 0; for (let k = 0; k < N * N; k++) if (TH[k] !== VOID) { if (TH[k] > 0) { if (WALL[k]) landN++; } else waterN++; }
  const land = new THREE.InstancedMesh(colGeo, toon('#ffffff'), Math.max(1, landN)); land.castShadow = land.receiveShadow = true;
  const sea = new THREE.InstancedMesh(tileGeo, toon('#ffffff'), Math.max(1, waterN)); sea.receiveShadow = true; seaMesh = sea; waterSpots = []; // Sturm: dunkleres Wasser, Schaumkronen
  const treeSpots = [], allSites = [...mapInfo.sites.blue, ...mapInfo.sites.red];
  const pos = [], col = [], tint = new THREE.Color();
  // Hangschattierung: Flächen zur Sonne hin heller, abgewandte dunkler, damit die Rampen räumlich wirken
  const SUN = [-0.4, 0.8, 0.36], shaded = new THREE.Color();
  const tri = (p, q, r, cc, relief = false, vm = null) => {
    pos.push(...p, ...q, ...r); let f = 1;
    if (relief) { const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      f = Math.min(1.35, Math.max(0.5, 1 + ((nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) / l - 0.8) * 2.1)); }
    for (let n = 0; n < 3; n++) { const m = f * (vm ? vm[n] : 1); col.push(cc.r * m, cc.g * m, cc.b * m); }
  };
  for (let j = Z0, li = 0, wi = 0; j < Z1; j++) for (let i = X0; i < X1; i++) {
    const k = j * N + i, h = TH[k], x = tc(i), z = tc(j);
    if (h > 0) {
      if (WALL[k]) {
        m4.makeScale(1, h * RELIEF + 2.5, 1); m4.setPosition(x, h * RELIEF, z); land.setMatrixAt(li, m4);
        c.set(terrainColor(palette,h,WD[k],true,hash(i,j)>.5)); c.offsetHSL(0, 0, (hash(i, j + 99) - 0.5) * 0.04); land.setColorAt(li++, c);
        continue;
      }
      c.set(urban?.road[k] ? (hash(i,j)>.5?'#555b61':'#5c6267') : terrainColor(palette,h,WD[k],false,vnoise(i*.3,j*.3)>.5,false,rockBlend?.[k]||0));
      c.offsetHSL(0, 0, (hash(i, j + 99) - 0.5) * 0.04);
      // Oberfläche als zwei Dreiecke mit den Eckhöhen
      const [c00, c10, c11, c01] = cornerH(i, j), x0 = x - 0.5, x1 = x + 0.5, z0 = z - 0.5, z1 = z + 0.5;
      const P00 = [x0, c00, z0], P10 = [x1, c10, z0], P11 = [x1, c11, z1], P01 = [x0, c01, z1];
      // Stufenkanten: am Fuß einer Stufe dunkler, an der Oberkante heller (weiche Konturen)
      const cf = [1, 1, 1, 1], edge = (a, b, ni, nj, v0, v1) => { if (!inMap(ni, nj)) return; const nk = nj * N + ni; if (TH[nk] <= 0 || WALL[nk] || Math.abs(TH[nk] - h) < 0.5) return; const m = TH[nk] > h ? 0.78 : 1.1; cf[v0] *= m; cf[v1] *= m; };
      edge(0, 0, i, j - 1, 0, 1); edge(0, 0, i + 1, j, 1, 2); edge(0, 0, i, j + 1, 3, 2); edge(0, 0, i - 1, j, 0, 3);
      tri(P00, P11, P10, c, true, [cf[0], cf[2], cf[1]]); tri(P00, P01, P11, c, true, [cf[0], cf[3], cf[2]]);
      // Seitenwände zum Wasser bzw. Kartenrand, damit unter der Küste kein Loch bleibt
      tint.copy(c).multiplyScalar(0.72);
      const open = (a, b) => !inMap(a, b) || TH[b * N + a] <= 0;
      const side = (A, B) => { const lo = -0.5; tri(A, [A[0], lo, A[2]], B, tint); tri(B, [A[0], lo, A[2]], [B[0], lo, B[2]], tint); };
      if (open(i, j - 1)) side(P00, P10); if (open(i + 1, j)) side(P10, P11); if (open(i, j + 1)) side(P11, P01); if (open(i - 1, j)) side(P01, P00);
      if (FOREST[k]) for (const [dx, dz] of [[-0.22 + (hash(i, j) - 0.5) * 0.2, -0.18 + (hash(j, i) - 0.5) * 0.2], [0.22 + (hash(i + 7, j) - 0.5) * 0.2, 0.2 + (hash(j, i + 7) - 0.5) * 0.2]]) treeSpots.push([x + dx, surfAt(x + dx, z + dz), z + dz]);
    } else {
      m4.makeTranslation(x, 0, z); sea.setMatrixAt(wi, m4); if (WD[k] >= 2) waterSpots.push([x, z]);
      c.set(terrainColor(palette,h,WD[k],false,false)); sea.setColorAt(wi++, c);
    }
  }
  const terrain = new THREE.BufferGeometry(); terrain.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); terrain.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); terrain.computeVertexNormals();
  const ground = new THREE.Mesh(terrain, toon('#ffffff', { vertexColors: true, flatShading: true, side: THREE.DoubleSide })); ground.castShadow = ground.receiveShadow = true; worldGroup.add(ground);
  if (land.instanceColor) land.instanceColor.needsUpdate = true; if (sea.instanceColor) sea.instanceColor.needsUpdate = true;
  if (!landN) land.count = 0; if (!waterN) sea.count = 0;
  worldGroup.add(land, sea);
  // Schwebende Insel: Wasserkörper, Erdschichten und Felsunterseite
  const layer = (h, y, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(W - 0.04, h, D - 0.04), toon(color)); m.position.y = y - h / 2; m.receiveShadow = true; worldGroup.add(m); };
  layer(0.8, -0.02, palette.strata[0]); layer(1.0, -0.82, palette.strata[1]); layer(1.6, -1.82, palette.strata[2]);
  let y = -3.42, sc = 1;
  for (const [h, f, col] of [[2.5, 0.86, '#5b5049'], [3, 0.66, '#544a44'], [3.5, 0.42, '#4b433e'], [4, 0.16, '#423b37']]) {
    const g = new THREE.CylinderGeometry(sc / Math.SQRT2, sc * f / Math.SQRT2, h, 4); g.rotateY(Math.PI / 4); g.scale(W - 0.04, 1, D - 0.04);
    const m = new THREE.Mesh(g, toon(col, { flatShading: true })); m.position.y = y - h / 2; m.userData.underside = true; m.visible = !arOn; worldGroup.add(m); y -= h; sc *= f * 0.97;
  }
  const trunks = new THREE.InstancedMesh(trunkG, toon(palette.trunk), Math.max(1, treeSpots.length));
  const crowns = new THREE.InstancedMesh(crownG, toon('#ffffff', { flatShading: true }), Math.max(1, treeSpots.length));
  treeSpots.forEach(([x, h, z], i) => { const s = (0.8 + hash(i, 5) * 0.45) * palette.vegetationScale; m4.compose(vv.set(x, h, z), qq.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, hash(i, 9) * 6), ss.set(s, s, s)); trunks.setMatrixAt(i, m4); crowns.setMatrixAt(i, m4); crowns.setColorAt(i, c.set(palette.crowns[i % 3])); });
  if (!treeSpots.length) trunks.count = crowns.count = 0; else crowns.instanceColor.needsUpdate = true;
  for (const im of [trunks, crowns]) { im.castShadow = im.receiveShadow = true; worldGroup.add(im); }
  if(mapInfo.biome === 'desert') buildDesertDecor();
  if(urban) buildUrbanDecor();
  deepTiles = []; for (let k = 0; k < N * N; k++) if (TH[k] < 0 && TH[k] !== VOID && WD[k] >= 3) deepTiles.push(k);
  sparks = new THREE.InstancedMesh(sparkGeo, new THREE.MeshBasicMaterial({ color: '#cfeeff' }), 60); worldGroup.add(sparks); sparks.visible = graphics().sparks;
  const e = Math.max(HX, HZ) * 1.3; Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e }); sun.shadow.camera.updateProjectionMatrix();
}

// ---------- Einheiten-Modelle ----------
const defaultRoster = () => [{ id: 'blue', side: 1, human: true }, { id: 'red', side: 2, level: mapOpts.ai }];
// Spielstatistik je Team (für das Ende-Board): Werte in Öl, Verläufe alle 10 s
let stats = { teams: {}, samples: [], nextT: 0 };
const stT = id => stats.teams[id] ??= { builtN: 0, builtV: 0, bldN: 0, lostN: 0, lostV: 0, killN: 0, killB: 0, killV: 0, oilIn: 0, upkeep: 0, peak: 0 };
function sampleStats() {
  const row = { t: Math.round(simTime) };
  for (const id of Object.keys(players)) { const mine = units.filter(u => u.alive && u.team === id), army = mine.filter(u => !u.def.building).reduce((a, u) => a + TYPES[u.type].cost, 0);
    row[id] = { army, inc: Math.round((econ[id]?.income || 0) * 10) / 10, n: mine.filter(u => !u.def.building).length, tw: derricks.filter(d => d.owner === id).length, ...(cardMode && cards.state() ? { pts: cards.team(id)?.pts } : {}) }; stT(id).peak = Math.max(stT(id).peak, army); }
  stats.samples.push(row);
}
let lobby = defaultRoster(), players = {}, memories = {}, controllers = {};
const allied = (a, b) => !!a && !!b && (a === b || (!demo && players[a] && players[a].side === players[b]?.side));
const sites = () => [...mapInfo.sites.blue, ...mapInfo.sites.red];

function part(parent, geo, color, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, toon(color)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; }
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function barrel(len, r = 0.045) { const g = new THREE.CylinderGeometry(r, r, len, 6); g.rotateX(Math.PI / 2); g.translate(0, 0, len / 2); return g; }
// flacher Dreiecksflügel: Spitze nach vorn (+z), Hinterkante bei −len/3 … Spannweite span, Länge len, Dicke h
function delta(span, len, h) { const g = new THREE.ConeGeometry(0.5, h, 3); g.scale(span / 0.866, 1, len / 0.75); g.translate(0, 0, -len / 6); return g; }
function bow(w, h, len) { const g = new THREE.ConeGeometry(0.5, len, 4); g.rotateY(Math.PI / 4); g.rotateX(Math.PI / 2); g.scale(w / 0.707, h / 0.707, 1); return g; }
const MODELS = {
  tank(t) { const g = new THREE.Group(); part(g, B(0.62, 0.26, 1.0), TEAM[t].dark, 0, 0.18); for (const s of [-1, 1]) part(g, B(0.16, 0.2, 1.06), '#2d2f33', s * 0.33, 0.1);
    const tur = new THREE.Group(); tur.position.y = 0.31; g.add(tur); part(tur, B(0.42, 0.18, 0.46), TEAM[t].main, 0, 0.09); part(tur, barrel(0.6), '#3a3d42', 0, 0.1, 0.15); return { g, tur }; },
  ifv(t) { const g = new THREE.Group();
    part(g, B(0.65, 0.29, 1.16), TEAM[t].dark, 0, 0.2);
    for (const side of [-1, 1]) {
      part(g, B(0.16, 0.21, 1.2), '#2d2f33', side * 0.35, 0.12);
      part(g, B(0.12, 0.13, 1.04), TEAM[t].main, side * 0.37, 0.27);
      for (const z of [-0.4, -0.2, 0, 0.2, 0.4]) part(g, B(0.035, 0.12, 0.13), '#555b60', side * 0.435, 0.11, z);
    }
    const nose = part(g, B(0.58, 0.15, 0.36), TEAM[t].main, 0, 0.31, 0.44); nose.rotation.x = 0.22;
    part(g, B(0.32, 0.035, 0.44), TEAM[t].main, 0, 0.36, -0.32);
    part(g, B(0.32, 0.18, 0.035), '#454b50', 0, 0.22, -0.59);
    const tur = new THREE.Group(); tur.position.set(0, 0.35, 0.12); g.add(tur);
    part(tur, B(0.33, 0.17, 0.34), TEAM[t].main, 0, 0.08);
    part(tur, B(0.10, 0.10, 0.12), '#3a3d42', 0, 0.1, 0.17);
    part(tur, barrel(0.47, 0.026), '#3a3d42', 0, 0.1, 0.20);
    return { g, tur }; },
  soldier(t) { const g = new THREE.Group(), members = [];
    for (const [x, z] of [[0, 0.2], [-0.2, -0.13], [0.2, -0.13]]) { const s = new THREE.Group(); s.position.set(x, 0, z); g.add(s); members.push(s);
      part(s, new THREE.CylinderGeometry(0.08, 0.09, 0.24, 6), TEAM[t].main, 0, 0.12); part(s, new THREE.SphereGeometry(0.075, 6, 4), '#f0c8a0', 0, 0.31); part(s, B(0.035, 0.035, 0.26), '#2d2f33', 0.09, 0.18, 0.06); }
    return { g, members }; },
  sniper(t) { const g=new THREE.Group(),tur=new THREE.Group();g.add(tur);
    part(tur,B(.15,.16,.19),'#526344',0,.19,-.025);
    part(tur,B(.13,.14,.14),TEAM[t].main,0,.12,-.08);
    part(tur,B(.12,.12,.13),'#d5b28f',0,.31,.015);
    part(tur,B(.16,.075,.17),'#46583b',0,.37,.005);
    part(tur,B(.06,.07,.15),'#394934',-.045,.07,-.1);
    part(tur,B(.06,.07,.15),'#394934',.045,.07,-.1);
    part(tur,B(.055,.055,.46),'#303331',.085,.23,.18);
    part(tur,B(.05,.045,.12),'#202624',.085,.28,.16);
    return {g,tur}; },
  pioneer(t) { const g = new THREE.Group(); part(g, B(0.5, 0.2, 0.86), TEAM[t].dark, 0, 0.2); part(g, B(0.44, 0.18, 0.36), TEAM[t].main, 0, 0.38, -0.05); part(g, B(0.4, 0.1, 0.03), '#9fd3ff', 0, 0.42, 0.14);
    for (const [x, z] of [[-0.27, 0.28], [0.27, 0.28], [-0.27, -0.28], [0.27, -0.28]]) part(g, B(0.1, 0.18, 0.2), '#2d2f33', x, 0.09, z);
    part(g, B(0.62, 0.16, 0.06), '#c9a227', 0, 0.12, 0.5); const tur = new THREE.Group(); tur.position.set(0, 0.32, -0.3); g.add(tur); part(tur, B(0.1, 0.1, 0.1), '#c9a227', 0, 0.05); const arm = part(tur, B(0.06, 0.06, 0.5), '#c9a227', 0, 0.2, -0.12); arm.rotation.x = 0.6; return { g, tur }; },
  arty(t) { const g = new THREE.Group(); part(g, B(0.66, 0.22, 1.05), TEAM[t].dark, 0, 0.16); for (const s of [-1, 1]) part(g, B(0.17, 0.2, 1.1), '#2d2f33', s * 0.36, 0.1);
    const tur = new THREE.Group(); tur.position.y = 0.3; g.add(tur); part(tur, B(0.46, 0.2, 0.5), TEAM[t].main, 0, 0.1); const b = part(tur, barrel(1.15, 0.065), '#3a3d42', 0, 0.2, 0.05); b.rotation.x = -0.75; part(tur, B(0.18, 0.12, 0.22), '#5b5049', 0, 0.12, -0.3); return { g, tur }; },
  sam(t) { const g = new THREE.Group(); part(g, B(0.6, 0.24, 0.95), TEAM[t].dark, 0, 0.17); for (const s of [-1, 1]) part(g, B(0.15, 0.2, 1.0), '#2d2f33', s * 0.32, 0.1);
    const tur = new THREE.Group(); tur.position.y = 0.29; g.add(tur); part(tur, B(0.3, 0.14, 0.3), TEAM[t].main, 0, 0.07); const box = new THREE.Group(); box.position.set(0, 0.22, -0.05); box.rotation.x = -0.5; tur.add(box);
    for (const [x, y] of [[-0.09, 0], [0.09, 0], [-0.09, 0.13], [0.09, 0.13]]) { part(box, B(0.13, 0.12, 0.62), '#5b6470', x, y, 0); part(box, B(0.08, 0.07, 0.02), '#e8453c', x, y, 0.31); } return { g, tur }; },
  atinf(t) { const g = new THREE.Group(), members = [];
    for (const [x, z] of [[0, 0.2], [-0.2, -0.13], [0.2, -0.13]]) { const s = new THREE.Group(); s.position.set(x, 0, z); g.add(s); members.push(s);
      part(s, new THREE.CylinderGeometry(0.08, 0.09, 0.24, 6), TEAM[t].main, 0, 0.12); part(s, new THREE.SphereGeometry(0.075, 6, 4), '#f0c8a0', 0, 0.31); const tube = part(s, B(0.06, 0.06, 0.36), '#4a5a3a', 0.08, 0.3, 0); part(s, B(0.075, 0.075, 0.05), '#e8453c', 0.08, 0.3, 0.19); }
    return { g, members }; },
  mrls(t) { const g = new THREE.Group(); part(g, B(0.62, 0.22, 1.05), TEAM[t].dark, 0, 0.16); for (const s of [-1, 1]) part(g, B(0.16, 0.2, 1.08), '#2d2f33', s * 0.35, 0.1); part(g, B(0.5, 0.2, 0.3), TEAM[t].main, 0, 0.36, 0.34);
    const tur = new THREE.Group(); tur.position.set(0, 0.3, -0.15); g.add(tur); const box = part(tur, B(0.5, 0.26, 0.72), '#5b6470', 0, 0.16, 0); box.rotation.x = -0.45;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const c = part(tur, B(0.08, 0.08, 0.02), '#2d2f33', -0.17 + i * 0.113, 0.1 + j * 0.11 + 0.15, 0.36 - j * 0.05); c.rotation.x = -0.45; } return { g, tur }; },
  medtruck(t) { const g = new THREE.Group(); part(g, B(0.56, 0.36, 0.95), '#e8ecf0', 0, 0.3); part(g, B(0.5, 0.26, 0.3), TEAM[t].main, 0, 0.3, 0.52); part(g, B(0.4, 0.1, 0.03), '#9fd3ff', 0, 0.36, 0.68);
    for (const [x, z] of [[-0.28, 0.36], [0.28, 0.36], [-0.28, -0.3], [0.28, -0.3]]) part(g, B(0.1, 0.2, 0.22), '#2d2f33', x, 0.1, z);
    part(g, B(0.4, 0.02, 0.12), '#e8453c', 0, 0.49, -0.05); part(g, B(0.12, 0.02, 0.4), '#e8453c', 0, 0.49, -0.05); part(g, B(0.03, 0.14, 0.12), '#e8453c', 0.285, 0.32, -0.05); part(g, B(0.03, 0.14, 0.12), '#e8453c', -0.285, 0.32, -0.05); return { g }; },
  lcraft(t) { const g = new THREE.Group(); part(g, B(0.7, 0.24, 1.3), '#7d8a7a', 0, 0.08); part(g, B(0.7, 0.34, 0.08), '#6b7769', 0, 0.2, 0.66); part(g, B(0.06, 0.24, 1.2), '#6b7769', -0.33, 0.28, -0.04); part(g, B(0.06, 0.24, 1.2), '#6b7769', 0.33, 0.28, -0.04);
    part(g, B(0.3, 0.26, 0.26), TEAM[t].main, 0, 0.33, -0.5); for (const [x, z] of [[-0.14, 0.2], [0.14, 0.2], [0, -0.05]]) { part(g, new THREE.CylinderGeometry(0.07, 0.08, 0.2, 6), TEAM[t].main, x, 0.3, z); part(g, new THREE.SphereGeometry(0.065, 6, 4), '#f0c8a0', x, 0.45, z); } return { g }; },
  coastgun(t) { const g = new THREE.Group(); part(g, B(1.3, 0.34, 1.3), '#8a8478', 0, 0.17); part(g, B(1.4, 0.08, 1.4), TEAM[t].dark, 0, 0.38);
    const tur = new THREE.Group(); tur.position.y = 0.42; g.add(tur); part(tur, B(0.5, 0.16, 0.5), TEAM[t].main, 0, 0.08); const box = new THREE.Group(); box.position.set(0, 0.3, 0); box.rotation.x = -0.35; tur.add(box);
    for (const x of [-0.16, 0.16]) { part(box, B(0.22, 0.2, 0.95), '#5b6470', x, 0, 0); part(box, B(0.14, 0.12, 0.02), '#e8453c', x, 0, 0.48); } return { g, tur }; },
  heli(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.32, 0.3, 0.75), TEAM[t].main, 0, 0, 0.05); part(g, B(0.24, 0.16, 0.2), '#cfe8ff', 0, 0.06, 0.42); part(g, B(0.08, 0.08, 0.8), TEAM[t].dark, 0, 0.05, -0.65); part(g, B(0.04, 0.22, 0.14), TEAM[t].dark, 0, 0.14, -1.0);
    for (const s of [-1, 1]) { part(g, B(0.3, 0.04, 0.1), TEAM[t].dark, s * 0.26, -0.04, 0.05); part(g, B(0.08, 0.08, 0.3), '#3a3d42', s * 0.4, -0.08, 0.08); part(g, B(0.03, 0.03, 0.6), '#2d2f33', s * 0.14, -0.22, 0.05); }
    const rotor = new THREE.Group(); rotor.position.y = 0.24; g.add(rotor); part(rotor, B(0.06, 0.08, 0.06), '#2d2f33', 0, -0.03); part(rotor, B(1.7, 0.02, 0.08), '#2d2f33'); part(rotor, B(0.08, 0.02, 1.7), '#2d2f33'); g.userData.rotor = rotor; return { g }; },
  engtank(t) { const g = new THREE.Group(); part(g, B(0.66, 0.26, 1.05), TEAM[t].dark, 0, 0.17); for (const s of [-1, 1]) part(g, B(0.17, 0.2, 1.1), '#2d2f33', s * 0.36, 0.1);
    part(g, B(0.82, 0.24, 0.08), '#c9a227', 0, 0.16, 0.6); part(g, B(0.44, 0.22, 0.4), TEAM[t].main, 0, 0.41, 0.05);
    const tur = new THREE.Group(); tur.position.set(0, 0.38, -0.3); g.add(tur); part(tur, B(0.12, 0.12, 0.12), '#c9a227', 0, 0.06); const arm = part(tur, B(0.07, 0.07, 0.6), '#c9a227', 0, 0.24, -0.1); arm.rotation.x = 0.7; return { g, tur }; },
  // Flak-Wagen: Lastwagen mit offener Zwillingsflak auf der Ladefläche, Besatzung ungeschützt (darum verwundbar für Infanterie und Panzer)
  aa(t) { const g = new THREE.Group();
    part(g, B(0.5, 0.1, 1.05), '#3a3d42', 0, 0.16, -0.02); for (const s of [-1, 1]) for (const z of [0.36, -0.12, -0.36]) part(g, B(0.1, 0.2, 0.2), '#24272c', s * 0.28, 0.1, z); // Rahmen, Räder
    part(g, B(0.46, 0.28, 0.3), TEAM[t].main, 0, 0.35, 0.38); part(g, B(0.4, 0.1, 0.02), '#9fd3ff', 0, 0.42, 0.535); part(g, B(0.46, 0.04, 0.3), TEAM[t].dark, 0, 0.5, 0.38); // Führerhaus mit Scheibe
    part(g, B(0.56, 0.05, 0.66), TEAM[t].dark, 0, 0.24, -0.18); for (const s of [-1, 1]) part(g, B(0.03, 0.08, 0.66), TEAM[t].dark, s * 0.27, 0.3, -0.18); // Ladefläche mit Bordwand
    const tur = new THREE.Group(); tur.position.set(0, 0.27, -0.2); g.add(tur);
    part(tur, B(0.2, 0.08, 0.2), '#4a4f56', 0, 0.04); part(tur, B(0.3, 0.16, 0.03), '#6d7782', 0, 0.16, 0.09); // Lafette, kleiner Schutzschild
    for (const s of [-1, 1]) { const b = part(tur, barrel(0.5, 0.03), '#2d2f33', s * 0.07, 0.17, 0.08); b.rotation.x = -0.6; }
    for (const s of [-1, 1]) { part(tur, B(0.09, 0.15, 0.08), '#5c6b45', s * 0.17, 0.12, -0.12); part(tur, B(0.09, 0.05, 0.09), '#3f4a30', s * 0.17, 0.22, -0.12); } // Besatzung mit Helm
    return { g, tur }; },
  factory(t) { const g = new THREE.Group(); part(g, B(2.1, 0.7, 1.7), '#9aa0a8', 0, 0.35); for (const i of [-1, 0, 1]) { const r = part(g, B(0.66, 0.22, 1.7), i ? TEAM[t].dark : '#7d848c', i * 0.7, 0.81); r.rotation.z = 0.35; }
    part(g, B(0.24, 1.0, 0.24), '#5b5049', 0.75, 1.0, -0.55); part(g, B(0.7, 0.45, 0.06), '#3a3d42', 0, 0.23, 0.86); return { g }; },
  airfield(t) { const g = new THREE.Group(); part(g, B(2.6, 0.08, 1.1), '#55595f', 0, 0.04, 0.45); for (let i = -2; i <= 2; i++) part(g, B(0.32, 0.012, 0.07), '#e8e0c0', i * 0.5, 0.086, 0.45);
    part(g, B(1.0, 0.5, 0.75), '#9aa0a8', -0.6, 0.25, -0.75); part(g, B(1.05, 0.1, 0.8), TEAM[t].dark, -0.6, 0.55, -0.75); part(g, B(0.6, 0.35, 0.04), '#3a3d42', -0.6, 0.18, -0.36);
    part(g, B(0.24, 0.8, 0.24), '#a7b0ba', 0.85, 0.4, -0.8); part(g, B(0.36, 0.16, 0.36), '#cfe8ff', 0.85, 0.88, -0.8); part(g, B(0.04, 0.4, 0.04), '#3a3d42', 1.05, 1.15, -0.8); return { g }; },
  outpost(t) { const g = new THREE.Group(); part(g, B(1.4, 0.25, 1.4), '#8f8676', 0, 0.12); for (const [x, z] of [[-0.55, 0], [0.55, 0], [0, -0.55], [0, 0.55]]) part(g, B(x ? 0.25 : 1.1, 0.22, z ? 0.25 : 1.1), '#b8a77e', x, 0.36, z);
    part(g, B(0.5, 0.9, 0.5), '#9a8f7e', 0, 0.7, 0); part(g, B(0.7, 0.1, 0.7), TEAM[t].dark, 0, 1.2, 0); part(g, B(0.04, 0.7, 0.04), '#3a3d42', 0.25, 1.55, 0.25); part(g, B(0.32, 0.2, 0.03), TEAM[t].main, 0.42, 1.8, 0.25); return { g }; },
  // Werft: Kai an Land, Trockendock zur Wasserseite (lokal +z, siehe yardDock), Portalkran über dem Dock, Rumpf im Bau (yardFx)
  yard(t) { const g = new THREE.Group(), C = '#9ca1a7', D = '#6f757c';
    part(g, B(2.5, 0.24, 2.3), C, 0, 0.12, -0.1); part(g, B(2.5, 0.03, 0.09), '#e8c23a', 0, 0.255, 1.0); // Kaifläche mit gelber Kante
    for (const x of [-0.95, 0.95]) part(g, B(0.08, 0.01, 2.0), '#7f858c', x, 0.245, -0.1);
    part(g, B(1.05, 0.72, 0.85), '#b4bcc5', -0.62, 0.6, -0.62); part(g, B(1.12, 0.09, 0.92), TEAM[t].main, -0.62, 1.0, -0.62); part(g, B(0.42, 0.42, 0.02), '#3c4148', -0.62, 0.45, -0.185); // Halle
    for (let i = 0; i < 3; i++) part(g, B(0.3, 0.22, 0.3), ['#c98a3a', '#5f86b8', '#7aa05a'][i], 0.45 + (i % 2) * 0.34, 0.35 + (i > 1 ? 0.22 : 0), -0.75 + (i > 1 ? 0 : 0)); // Lagerkisten
    const piers = []; for (const x of [-0.66, 0.66]) { const pr = part(g, B(0.28, 1, 2.2), C, x, 0, 2.1); piers.push(pr); for (const z of [1.3, 2.1, 2.9]) part(g, B(0.08, 0.1, 0.08), '#3a3d42', x + Math.sign(x) * 0.06, 0.3, z); } // Dockmauern (Höhe in yardFit)
    const gate = part(g, B(1.04, 1, 0.12), D, 0, 0, 3.14); piers.push(gate);
    for (const x of [-0.66, 0.66]) for (const z of [1.25, 2.95]) part(g, B(0.1, 1.55, 0.1), TEAM[t].dark, x, 1.02, z); // Kranstützen
    for (const x of [-0.66, 0.66]) part(g, B(0.1, 0.1, 1.85), TEAM[t].dark, x, 1.82, 2.1);
    const crane = new THREE.Group(); crane.position.set(0, 1.82, 1.4); g.add(crane); part(crane, B(1.5, 0.13, 0.16), TEAM[t].main, 0, 0.04); part(crane, B(0.26, 0.16, 0.24), '#e8c23a', 0, -0.08);
    const hook = part(crane, B(0.02, 1, 0.02), '#2d2f33', 0, -0.6); part(crane, B(0.1, 0.08, 0.1), '#2d2f33', 0, -1.12);
    const hull = new THREE.Group(); hull.position.set(0, 0, 2.1); g.add(hull); hull.visible = false;
    const keel = part(hull, B(0.46, 0.12, 1.7), '#5d656e', 0, 0.06); const ribs = []; for (let i = 0; i < 6; i++) { const r = part(hull, B(0.62, 0.34, 0.05), '#8c97a3', 0, 0.22, -0.72 + i * 0.29); ribs.push(r); }
    const plates = part(hull, B(0.6, 0.3, 1.55), '#8c97a3', 0, 0.23, 0); const deck = part(hull, B(0.56, 0.04, 1.4), TEAM[t].main, 0, 0.4, -0.05); const bowP = part(hull, bow(0.6, 0.3, 0.45), '#8c97a3', 0, 0.08, 0.98);
    const spark = new THREE.Mesh(B(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: '#fff3a8' })); spark.visible = false; hull.add(spark);
    g.userData.yard = { crane, hook, hull, keel, ribs, plates, deck, bowP, spark, piers }; return { g }; },
  destroyer(t) { const g = new THREE.Group(); part(g, B(0.7, 0.32, 2.6), '#8c97a3', 0, 0.1); part(g, bow(0.7, 0.32, 0.8), '#8c97a3', 0, 0.1, 1.7); part(g, B(0.3, 0.02, 1.4), TEAM[t].main, 0, 0.27, -0.3); part(g, B(0.42, 0.32, 0.6), '#b9c2cc', 0, 0.42, -0.2);
    const tur = new THREE.Group(); tur.position.set(0, 0.27, 0.8); g.add(tur); part(tur, B(0.24, 0.12, 0.28), '#6d7782', 0, 0.06); part(tur, barrel(0.45, 0.035), '#3a3d42', 0, 0.07, 0.1);
    const tur2 = new THREE.Group(); tur2.position.set(0, 0.27, -0.95); g.add(tur2); part(tur2, B(0.22, 0.08, 0.22), '#6d7782', 0, 0.04); part(tur2, B(0.14, 0.1, 0.14), TEAM[t].main, 0, 0.13); for (const x of [-0.045, 0.045]) part(tur2, barrel(0.3, 0.02), '#3a3d42', x, 0.14, 0.05); return { g, tur, tur2 }; },
  sub(t) { const g = new THREE.Group(); part(g, B(0.5, 0.26, 2.0), '#59636e', 0, 0.02); part(g, bow(0.5, 0.26, 0.6), '#59636e', 0, 0.02, 1.25); part(g, B(0.3, 0.02, 1.3), TEAM[t].main, 0, 0.16, -0.1); part(g, B(0.24, 0.26, 0.4), '#6c7783', 0, 0.28, 0.1); part(g, B(0.04, 0.2, 0.04), '#2d2f33', 0, 0.46, 0.18); return { g }; },
  speedboat(t) { const g = new THREE.Group(); part(g, B(0.5, 0.2, 1.4), '#8c97a3', 0, 0.08); part(g, bow(0.5, 0.2, 0.55), '#8c97a3', 0, 0.08, 0.95); part(g, B(0.36, 0.02, 0.9), TEAM[t].main, 0, 0.19, -0.1); part(g, B(0.28, 0.2, 0.32), '#b9c2cc', 0, 0.3, -0.35); part(g, B(0.3, 0.04, 0.12), '#9fd3ff', 0, 0.34, -0.2);
    const tur = new THREE.Group(); tur.position.set(0, 0.19, 0.3); g.add(tur); part(tur, B(0.14, 0.1, 0.14), '#6d7782', 0, 0.05); tur.userData.gun = part(tur, barrel(0.26, 0.022), '#3a3d42', 0, 0.07, 0.05); return { g, tur }; },
  cruiser(t) { const g = new THREE.Group(); part(g, B(1.0, 0.4, 4.0), '#8c97a3', 0, 0.12); part(g, bow(1.0, 0.4, 1.1), '#8c97a3', 0, 0.12, 2.5); part(g, B(0.6, 0.02, 2.6), TEAM[t].main, 0, 0.33, -0.2);
    part(g, B(0.6, 0.4, 0.9), '#b9c2cc', 0, 0.55, -0.35); part(g, B(0.46, 0.3, 0.5), '#a7b0ba', 0, 0.9, -0.3); part(g, B(0.3, 0.1, 0.34), '#9fd3ff', 0, 0.98, -0.1); part(g, B(0.2, 0.5, 0.2), '#7d8791', 0, 0.6, -1.15);
    const tur = new THREE.Group(); tur.position.set(0, 0.33, 1.2); g.add(tur); part(tur, B(0.46, 0.18, 0.5), '#6d7782', 0, 0.09); for (const x of [-0.1, 0.1]) part(tur, barrel(0.8, 0.045), '#3a3d42', x, 0.11, 0.15);
    const aft = new THREE.Group(); aft.position.set(0, 0.33, -1.35); aft.rotation.y = Math.PI; g.add(aft); part(aft, B(0.4, 0.16, 0.44), '#6d7782', 0, 0.08); for (const x of [-0.08, 0.08]) part(aft, barrel(0.6, 0.04), '#3a3d42', x, 0.1, 0.12);
    const tur2 = new THREE.Group(); tur2.position.set(0, 1.12, -0.3); g.add(tur2); part(tur2, B(0.5, 0.03, 0.08), '#3a3d42', 0, 0.02); part(tur2, B(0.04, 0.12, 0.04), '#3a3d42', 0, 0.06); return { g, tur, tur2 }; },
  salvage(t) { const g = new THREE.Group(); part(g, B(0.9, 0.3, 2.0), '#7d8a7a', 0, 0.1); part(g, bow(0.9, 0.3, 0.5), '#7d8a7a', 0, 0.1, 1.25); part(g, B(0.7, 0.04, 1.3), '#4a5148', 0, 0.27, 0.2);
    part(g, B(0.5, 0.4, 0.45), '#b9c2cc', 0, 0.46, -0.7); part(g, B(0.56, 0.06, 0.5), TEAM[t].main, 0, 0.68, -0.7); part(g, B(0.4, 0.05, 0.05), '#e0a23a', 0, 0.3, -0.45);
    part(g, B(0.1, 0.8, 0.1), '#e0a23a', 0, 0.7, 0.35); const boom = part(g, B(0.07, 0.07, 1.0), '#e0a23a', 0, 1.05, 0.7); boom.rotation.x = -0.35; part(g, B(0.03, 0.4, 0.03), '#3a3d42', 0, 0.82, 1.1); part(g, B(0.12, 0.08, 0.12), '#3a3d42', 0, 0.6, 1.1); return { g }; },
  transport(t) { const g = new THREE.Group(); part(g, B(0.95, 0.3, 2.2), '#7d8a7a', 0, 0.1); part(g, bow(0.95, 0.3, 0.5), '#7d8a7a', 0, 0.1, 1.35); part(g, B(0.75, 0.04, 1.5), '#4a5148', 0, 0.27, 0.15);
    for (const s of [-1, 1]) part(g, B(0.06, 0.16, 1.6), '#8f9c8b', s * 0.45, 0.33, 0.15); part(g, B(0.8, 0.2, 0.06), TEAM[t].dark, 0, 0.34, 0.95);
    part(g, B(0.55, 0.42, 0.45), '#b9c2cc', 0, 0.46, -0.85); part(g, B(0.6, 0.06, 0.5), TEAM[t].main, 0, 0.7, -0.85); part(g, B(0.04, 0.35, 0.04), '#3a3d42', 0.15, 0.9, -0.95); return { g }; },
  // Flugzeugträger: Rumpf mit roter Wasserlinie, Flugdeck mit Markierungen (Mittellinie, Ränder, Fangseile, Katapulte, Aufzüge),
  // Insel mit Brücke, Schornstein und drehendem Radar (g.userData.spin, siehe yardFx), Flak-Nahbereichsgeschütze, Schlepper an Deck
  carrier(t) { const g = new THREE.Group(), H = '#7f8a96', DK = '#4a5058', W = '#e8e0c0';
    part(g, B(1.5, 0.5, 5.6), H, 0, 0.15); part(g, bow(1.5, 0.5, 1.2), H, 0, 0.15, 3.4); part(g, B(1.52, 0.1, 5.62), '#8a3b34', 0, -0.06); // Rumpf, Wasserlinie
    for (const x of [-0.78, 0.78]) part(g, B(0.08, 0.18, 4.2), '#6f7984', x, 0.32, -0.2); // Seitenwülste unter dem Deckrand
    part(g, B(1.8, 0.07, 6.0), DK, 0.05, 0.43, 0.2); part(g, B(1.2, 0.07, 1.0), DK, 0, 0.43, 3.55); // Flugdeck mit Bugspitze
    for (let i = 0; i < 9; i++) part(g, B(0.05, 0.012, 0.32), W, 0, 0.47, -2.5 + i * 0.62); // Mittellinie gestrichelt
    for (const x of [-0.82, 0.86]) part(g, B(0.03, 0.012, 5.6), W, x, 0.47, 0.2); // Deckränder
    for (let i = 0; i < 3; i++) part(g, B(1.1, 0.01, 0.025), '#c9ccd1', -0.05, 0.47, -2.2 + i * 0.22); // Fangseile hinten
    for (const x of [-0.3, 0.25]) part(g, B(0.035, 0.012, 1.6), '#a9b0b8', x, 0.47, 2.6); // Katapulte vorn
    for (const [x, z] of [[-0.55, -0.9], [-0.55, 1.1]]) { part(g, B(0.42, 0.008, 0.42), '#5d646d', x, 0.47, z); part(g, B(0.44, 0.012, 0.03), '#e8c23a', x, 0.475, z - 0.21); } // Aufzüge
    part(g, B(0.36, 0.012, 0.36), TEAM[t].main, -0.4, 0.475, -2.75); part(g, B(0.6, 0.012, 0.12), TEAM[t].main, 0.2, 0.475, 3.2); // Teamzeichen
    // Insel
    part(g, B(0.34, 0.5, 1.15), '#a7b0ba', 0.68, 0.72, 0.35); part(g, B(0.4, 0.2, 0.62), '#b9c2cc', 0.68, 1.07, 0.55); part(g, B(0.41, 0.06, 0.6), '#24303f', 0.68, 1.1, 0.55); // Brücke mit Fensterband
    part(g, B(0.26, 0.3, 0.32), '#8d96a0', 0.68, 1.1, 0.0); part(g, B(0.2, 0.04, 0.26), '#2d2f33', 0.68, 1.27, 0.0); part(g, B(0.35, 0.05, 1.16), TEAM[t].main, 0.68, 0.99, 0.35); // Schornstein, Streifen
    part(g, B(0.05, 0.55, 0.05), '#4a4f56', 0.68, 1.44, 0.6); part(g, B(0.3, 0.03, 0.03), '#4a4f56', 0.68, 1.55, 0.6);
    const radar = new THREE.Group(); radar.position.set(0.68, 1.75, 0.6); g.add(radar); part(radar, B(0.36, 0.14, 0.04), '#d0d5db', 0, 0, 0.03); part(radar, B(0.05, 0.08, 0.05), '#4a4f56', 0, -0.07, 0);
    for (const [x, z] of [[0.8, 2.6], [-0.82, -2.5], [0.84, -2.4]]) { part(g, B(0.16, 0.14, 0.16), '#cfd4da', x, 0.53, z); part(g, barrel(0.18, 0.02), '#3a3d42', x, 0.56, z + 0.06); } // Nahbereichsgeschütze
    for (const [x, z] of [[0.35, -1.5], [0.4, 1.6]]) { part(g, B(0.14, 0.07, 0.2), '#e8c23a', x, 0.5, z); } // Schlepper
    g.userData.spin = radar; return { g }; },
  drone(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.16, 0.13, 1.0), '#c9ced6'); part(g, B(1.9, 0.04, 0.2), TEAM[t].main, 0, 0.04, 0.08); part(g, B(0.05, 0.05, 0.05), TEAM[t].dark, 0.95, 0.06, 0.08); part(g, B(0.05, 0.05, 0.05), TEAM[t].dark, -0.95, 0.06, 0.08); const v1 = part(g, B(0.04, 0.22, 0.16), TEAM[t].dark, 0.1, 0.1, -0.44), v2 = part(g, B(0.04, 0.22, 0.16), TEAM[t].dark, -0.1, 0.1, -0.44); if (v1) v1.rotation.z = -0.6; if (v2) v2.rotation.z = 0.6; part(g, B(0.14, 0.1, 0.14), '#24303f', 0, -0.1, 0.28); part(g, B(0.2, 0.06, 0.04), '#5a6270', 0, 0, -0.52); return { g }; },
  fighter(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.14, 0.13, 1.25), TEAM[t].main); part(g, bow(0.14, 0.13, 0.3), TEAM[t].main, 0, 0, 0.76); part(g, delta(1.0, 0.86, 0.05), TEAM[t].dark, 0, -0.02, -0.3); part(g, delta(0.42, 0.26, 0.03), TEAM[t].dark, 0, 0, 0.42); // Deltaflügel + kleine Entenflügel vorn
    for (const x of [-0.1, 0.1]) { const f = part(g, B(0.03, 0.22, 0.2), TEAM[t].main, x, 0.12, -0.5); if (f) f.rotation.z = x * 2.5; } part(g, B(0.09, 0.07, 0.26), '#cfe8ff', 0, 0.09, 0.3); part(g, B(0.12, 0.1, 0.06), '#2d2f33', 0, 0, -0.64); return { g }; },
  bomber(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.3, 0.26, 1.9), TEAM[t].main); part(g, B(2.6, 0.06, 0.42), TEAM[t].dark, 0, 0.02, 0.1); part(g, B(0.9, 0.05, 0.26), TEAM[t].dark, 0, 0.04, -0.86); part(g, B(0.05, 0.36, 0.3), TEAM[t].main, 0, 0.2, -0.86);
    for (const x of [-1.0, -0.55, 0.55, 1.0]) part(g, B(0.13, 0.13, 0.34), '#3a3d42', x, -0.04, 0.2); part(g, B(0.22, 0.12, 0.18), '#cfe8ff', 0, 0.06, 0.92); part(g, B(0.16, 0.05, 0.5), '#2d2f33', 0, -0.15, 0.05); return { g }; },
  plane(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.18, 0.15, 1.1), TEAM[t].main); part(g, B(1.2, 0.05, 0.3), TEAM[t].dark, 0, 0, 0.05); part(g, B(0.46, 0.04, 0.18), TEAM[t].dark, 0, 0, -0.45); part(g, B(0.04, 0.2, 0.18), TEAM[t].main, 0, 0.1, -0.45); part(g, B(0.1, 0.07, 0.22), '#cfe8ff', 0, 0.1, 0.22); return { g }; },
  derrick(water = false) { const g = new THREE.Group(), steel = '#c99a2e', dark = '#34383d', iron = '#5d636b';
    // Gittermast: vier nach oben zusammenlaufende Beine, Querstreben und Diagonalen, oben der Rollenblock mit Fahne
    const mast = (cx, cz, y0, h, w0, w1) => { const a = Math.atan((w0 - w1) / 2 / h);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = part(g, B(0.07, h / Math.cos(a), 0.07), steel, cx + sx * (w0 + w1) / 4, y0 + h / 2, cz + sz * (w0 + w1) / 4); l.rotation.set(-sz * a, 0, sx * a); }
      for (let i = 0; i < 4; i++) { const f0 = i / 4, f1 = (i + 1) / 4, wa = w0 + (w1 - w0) * f0, wb = w0 + (w1 - w0) * f1, y = y0 + h * f1, w = wb, dy = h / 4, wm = (wa + wb) / 2;
        part(g, B(w, 0.04, 0.04), steel, cx, y, cz + w / 2); part(g, B(w, 0.04, 0.04), steel, cx, y, cz - w / 2); part(g, B(0.04, 0.04, w), steel, cx + w / 2, y, cz); part(g, B(0.04, 0.04, w), steel, cx - w / 2, y, cz);
        const L = Math.hypot(wm, dy), r = Math.atan2(dy, wm) * (i % 2 ? 1 : -1); for (const sz of [-1, 1]) part(g, B(L, 0.03, 0.03), '#a8822a', cx, y - dy / 2, cz + sz * wm / 2).rotation.z = r; for (const sx of [-1, 1]) part(g, B(0.03, 0.03, L), '#a8822a', cx + sx * wm / 2, y - dy / 2, cz).rotation.x = -r; }
      const top = y0 + h; part(g, B(w1 + 0.14, 0.12, w1 + 0.14), dark, cx, top + 0.06, cz); // Rollenblock
      part(g, B(0.015, h * 0.45, 0.015), '#222', cx, top - h * 0.22, cz); part(g, B(0.12, 0.16, 0.1), steel, cx, top - h * 0.45, cz); // Seil und Flaschenzug
      part(g, B(0.04, 0.5, 0.04), dark, cx, top + 0.37, cz); return part(g, B(0.4, 0.25, 0.03), '#9aa1a8', cx + 0.22, top + 0.5, cz); };
    const tank = (x, z, y, r, h) => { part(g, new THREE.CylinderGeometry(r, r, h, 10), '#d9d3c5', x, y + h / 2, z); part(g, new THREE.CylinderGeometry(r + 0.01, r + 0.01, 0.06, 10), '#8a8172', x, y + h * 0.7, z); part(g, new THREE.ConeGeometry(r, 0.1, 10), '#9a948a', x, y + h + 0.05, z); };
    if (!water) {
      part(g, B(1.5, 0.12, 1.5), '#6e675d', 0, 0.06); part(g, B(0.5, 0.02, 0.5), '#4a453f', -0.25, 0.125, -0.25); // Betonplatte, Bohrkeller
      part(g, B(0.86, 0.08, 0.86), '#4a4f56', -0.25, 0.5, -0.25); for (const x of [-0.6, 0.1]) for (const z of [-0.6, 0.1]) part(g, B(0.08, 0.38, 0.08), iron, x, 0.31, z); // Bohrbühne
      const flag = mast(-0.25, -0.25, 0.54, 1.8, 0.7, 0.2);
      // Pferdekopfpumpe: Kufe, A-Bock, Getriebe mit Kurbel, wippender Balken (arm) mit Pferdekopf und Gegengewicht
      part(g, B(1.05, 0.06, 0.26), dark, 0.08, 0.15, 0.45);
      for (const s of [-1, 1]) for (const z of [0.37, 0.53]) part(g, B(0.05, 0.62, 0.05), iron, s * 0.1, 0.46, z).rotation.z = s * 0.3;
      part(g, B(0.2, 0.2, 0.22), dark, -0.36, 0.28, 0.45); part(g, new THREE.CylinderGeometry(0.13, 0.13, 0.05, 8).rotateX(Math.PI / 2), '#c8463a', -0.36, 0.3, 0.6);
      const arm = new THREE.Group(); arm.position.set(0, 0.78, 0.45); g.add(arm);
      part(arm, B(1.04, 0.08, 0.1), steel); part(arm, B(0.12, 0.32, 0.14), steel, 0.54, -0.08); part(arm, B(0.06, 0.06, 0.16), dark, 0.6, -0.22); part(arm, B(0.18, 0.16, 0.18), dark, -0.5, -0.06);
      part(arm, B(0.015, 0.38, 0.015), '#222', 0.62, -0.42); part(g, B(0.07, 0.26, 0.07), iron, 0.62, 0.3, 0.45); part(g, B(0.14, 0.03, 0.14), '#d07a2a', 0.62, 0.36, 0.45); // Seil, Bohrlochkopf
      tank(0.48, -0.45, 0.12, 0.22, 0.5); for (const [x, z] of [[0.22, -0.66], [0.06, -0.66]]) part(g, new THREE.CylinderGeometry(0.07, 0.07, 0.18, 8), '#4f6f5a', x, 0.21, z); // Öltank, Fässer
      for (const z of [0.1, 0.17]) part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6).rotateZ(Math.PI / 2), '#7b828b', 0.3, 0.16, z); // Rohre
      return { g, arm, flag };
    }
    // Bohrinsel: gelbe Stelzen mit Streben, Deck mit Warnkante, Bohrmast, Wohnblock mit Hubschrauberdeck, Kran (arm) und Fackel
    for (const x of [-0.75, 0.75]) for (const z of [-0.75, 0.75]) part(g, new THREE.CylinderGeometry(0.09, 0.12, 1.3, 8), steel, x, -0.1, z);
    for (const y of [-0.15, 0.25]) for (const s of [-0.75, 0.75]) { part(g, B(1.5, 0.05, 0.05), '#8a7a50', 0, y, s); part(g, B(0.05, 0.05, 1.5), '#8a7a50', s, y, 0); }
    part(g, B(2.0, 0.14, 2.0), '#585e66', 0, 0.55); part(g, B(1.9, 0.02, 1.9), '#6a7078', 0, 0.63);
    for (const s of [-1, 1]) { part(g, B(2.0, 0.06, 0.05), steel, 0, 0.66, s * 0.98); part(g, B(0.05, 0.06, 2.0), steel, s * 0.98, 0.66, 0); }
    const flag = mast(-0.42, -0.42, 0.62, 1.7, 0.7, 0.2); part(g, B(0.8, 0.06, 0.8), '#4a4f56', -0.42, 0.95, -0.42);
    part(g, B(0.8, 0.36, 0.7), '#e4e0d6', 0.5, 0.82, 0.52); part(g, B(0.82, 0.06, 0.72), '#4a6a85', 0.5, 0.86, 0.52); // Wohnblock mit Fensterband
    part(g, B(0.9, 0.05, 0.9), '#3b4f45', 0.5, 1.03, 0.52); for (const x of [0.38, 0.62]) part(g, B(0.07, 0.03, 0.4), '#f2f2f2', x, 1.07, 0.52); part(g, B(0.24, 0.03, 0.07), '#f2f2f2', 0.5, 1.07, 0.52); // Hubschrauberdeck mit H
    part(g, B(0.16, 0.42, 0.16), steel, 0.6, 0.84, -0.6); const arm = new THREE.Group(); arm.position.set(0.6, 1.08, -0.6); g.add(arm); // Kran
    part(arm, B(0.2, 0.16, 0.2), steel, 0, 0.05); const boom = part(arm, B(0.95, 0.07, 0.07), steel, 0.43, 0.22); boom.rotation.z = 0.4; part(arm, B(0.015, 0.45, 0.015), '#222', 0.86, 0.17); part(arm, B(0.08, 0.06, 0.08), dark, 0.86, -0.07); // Ausleger übers Wasser
    part(g, B(0.75, 0.06, 0.06), iron, 1.3, 0.82, -0.1).rotation.z = 0.4; part(g, new THREE.ConeGeometry(0.13, 0.36, 6), '#ff7a1e', 1.65, 1.17, -0.1); part(g, new THREE.ConeGeometry(0.07, 0.22, 6), '#ffe14d', 1.65, 1.12, -0.1); // Fackelausleger
    tank(-0.55, 0.55, 0.62, 0.18, 0.32); return { g, arm, flag }; },
  radar() { const g = new THREE.Group(); part(g, B(1.5, 0.16, 1.5), '#5f6670', 0, 0.08); // Fundament
    for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) { const l = part(g, B(0.1, 2.0, 0.1), '#8c96a3', x * 0.8, 1.08, z * 0.8); l.rotation.set(-z * 0.12, 0, x * 0.12); } // Gittermast, nach oben schmaler
    for (const y of [0.6, 1.2, 1.75]) { const w = 0.78 - y * 0.18; part(g, B(w, 0.06, 0.06), '#aab4c0', 0, y, w / 2); part(g, B(w, 0.06, 0.06), '#aab4c0', 0, y, -w / 2); part(g, B(0.06, 0.06, w), '#aab4c0', w / 2, y, 0); part(g, B(0.06, 0.06, w), '#aab4c0', -w / 2, y, 0); } // Querstreben
    part(g, B(0.72, 0.1, 0.72), '#4a5160', 0, 2.1); part(g, B(0.38, 0.3, 0.38), '#d8dde4', 0, 2.3); // Plattform und Gerätehaus
    const arm = new THREE.Group(); arm.position.set(0, 2.5, 0); g.add(arm); // drehende Radarschüssel
    part(arm, B(0.1, 0.24, 0.1), '#3a3d42', 0, 0.06); const dish = part(arm, B(1.3, 0.62, 0.07), '#eef2f6', 0, 0.36, 0.12); dish.rotation.x = -0.28;
    part(arm, B(1.36, 0.05, 0.1), '#9aa6b5', 0, 0.68, 0.04); part(arm, B(0.06, 0.06, 0.4), '#3a3d42', 0, 0.32, 0.36); part(arm, B(0.12, 0.12, 0.12), '#e8453c', 0, 0.32, 0.56);
    part(g, B(0.05, 0.55, 0.05), '#3a3d42', 0.62, 0.36, 0.62); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', 0.82, 0.55, 0.62); return { g, arm, flag }; },
  radio() { const g = new THREE.Group(), steel = '#b8c0c8'; part(g, B(1.5, 0.12, 1.5), '#6e675d', 0, 0.06); // Funkturm: schlanker Gittermast mit Abspannseilen, Richtfunkschüsseln, Funkhütte
    const h = 2.7, a = Math.atan(0.1 / h); for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(g, B(0.05, h, 0.05), steel, sx * 0.1, 0.12 + h / 2, sz * 0.1).rotation.set(-sz * a, 0, sx * a);
    for (let i = 1; i <= 9; i++) { const y = 0.12 + h * i / 9, w = 0.26 - 0.08 * i / 9, c = i % 3 ? '#e8e8e8' : '#d0463a'; for (const sd of [-1, 1]) { part(g, B(w, 0.04, 0.03), c, 0, y, sd * w / 2); part(g, B(0.03, 0.04, w), c, sd * w / 2, y, 0); } } // Querrahmen, jeder dritte rot
    for (const [x, z] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) { const hy = 1.9, L = Math.hypot(0.7, hy - 0.12), w = part(g, B(0.015, L, 0.015), '#2a2a2a', x / 2, (hy + 0.12) / 2, z / 2); w.rotation.set(z ? -Math.atan2(z, hy - 0.12) : 0, 0, x ? Math.atan2(x, hy - 0.12) : 0); part(g, B(0.08, 0.06, 0.08), '#4a453f', x, 0.15, z); }
    for (const [y, r] of [[1.5, 0], [2.0, 2.1]]) { const dsh = part(g, new THREE.CylinderGeometry(0.15, 0.1, 0.06, 10).rotateX(Math.PI / 2), '#eef2f6', Math.sin(r) * 0.17, y, Math.cos(r) * 0.17); dsh.rotation.y = r; }
    part(g, B(0.5, 0.36, 0.42), '#d9d3c5', 0.45, 0.3, -0.45); part(g, B(0.56, 0.05, 0.48), '#5d636b', 0.45, 0.5, -0.45); part(g, B(0.03, 0.03, 0.3), '#555', 0.24, 0.62, -0.45); // Funkhütte mit Kabelbrücke
    const arm = new THREE.Group(); arm.position.set(0, 0.12 + h + 0.08, 0); g.add(arm); part(arm, B(0.03, 0.3, 0.03), '#888', 0, 0.1); part(arm, B(0.12, 0.12, 0.12), '#ff3b30', 0, 0.28); // blinkende Spitze
    part(g, B(0.04, 0.5, 0.04), '#3a3d42', -0.55, 0.37, 0.55); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', -0.35, 0.52, 0.55); return { g, arm, flag }; },
  flaktower() { const g = new THREE.Group(), con = '#8d8a82'; part(g, B(1.5, 0.12, 1.5), '#6e675d', 0, 0.06); // Flakturm: Betonturm mit Eckkanzeln und Zwillingsflak oben
    part(g, B(1.1, 1.0, 1.1), con, 0, 0.6); part(g, B(1.24, 0.1, 1.24), '#77746c', 0, 1.13);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { part(g, B(0.28, 0.22, 0.28), '#7d7a72', sx * 0.6, 1.25, sz * 0.6); part(g, B(0.29, 0.04, 0.29), '#4f6b3a', sx * 0.6, 1.37, sz * 0.6); } // Eckkanzeln
    for (const y of [0.45, 0.8]) for (const s of [-1, 1]) { part(g, B(0.5, 0.06, 0.02), '#2a2a2a', 0, y, s * 0.56); part(g, B(0.02, 0.06, 0.5), '#2a2a2a', s * 0.56, y, 0); } // Sehschlitze
    part(g, B(0.28, 0.4, 0.04), '#3a3d42', 0, 0.3, 0.56); // Tor
    const arm = new THREE.Group(); arm.position.set(0, 1.2, 0); g.add(arm); part(arm, B(0.52, 0.14, 0.52), '#5b6b45', 0, 0.07); part(arm, B(0.34, 0.18, 0.3), '#4f5d3c', 0, 0.22, -0.04);
    for (const s of [-1, 1]) { const b = part(arm, barrel(0.75, 0.035), '#2d2f33', s * 0.09, 0.3, 0.12); b.rotation.x = -0.8; }
    part(g, B(0.04, 0.5, 0.04), '#3a3d42', 0.6, 1.62, -0.6); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', 0.8, 1.77, -0.6); return { g, arm, flag }; },
  silo() { const g = new THREE.Group(), con = '#8f8c84'; part(g, B(1.7, 0.12, 1.7), '#6e675d', 0, 0.06); // Raketensilo: Betonring mit zweiflügeliger Klappe, Warnstreifen, Leitstand
    part(g, new THREE.CylinderGeometry(0.62, 0.7, 0.36, 12), con, 0, 0.3); part(g, new THREE.CylinderGeometry(0.48, 0.48, 0.02, 12), '#1a1c1f', 0, 0.49); // Schacht (dunkel)
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; part(g, B(0.16, 0.03, 0.12), i % 2 ? '#1f1f1f' : '#f2c230', Math.sin(a) * 0.62, 0.49, Math.cos(a) * 0.62).rotation.y = a; } // Warnring
    const nose = part(g, new THREE.ConeGeometry(0.2, 0.42, 8), '#e8e8e4', 0, 0.42); g.userData.nose = nose; part(g, B(0.09, 0.09, 0.02), '#d0463a', 0, 0.38, 0.17); // Raketenspitze im Schacht
    const arm = new THREE.Group(); arm.position.set(0, 0.5, 0); g.add(arm); // Klappe: zwei Flügel, die beim Start aufschwenken
    for (const s of [-1, 1]) { const h = new THREE.Group(); h.position.x = s * 0.5; arm.add(h); h.userData.s = s; part(h, B(0.5, 0.07, 1.0), '#6f7a5c', -s * 0.25, 0.035); part(h, B(0.06, 0.08, 1.0), '#4d5640', -s * 0.47, 0.04); }
    part(g, B(0.5, 0.32, 0.4), '#7d7a72', 0.55, 0.28, -0.6); part(g, B(0.54, 0.05, 0.44), '#5d636b', 0.55, 0.46, -0.6); part(g, B(0.2, 0.06, 0.02), '#ffb020', 0.55, 0.3, -0.39); // Leitstand mit Lampe
    part(g, B(0.04, 0.5, 0.04), '#3a3d42', -0.66, 0.37, 0.66); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', -0.46, 0.52, 0.66); return { g, arm, flag }; },
  listen() { const g = new THREE.Group(); part(g, B(1.5, 0.12, 1.5), '#6e675d', 0, 0.06); // Abhörstation: Turm mit weißer Radarkuppel, kleiner Richtantenne und Baracke
    part(g, B(0.7, 1.1, 0.7), '#a7a196', 0, 0.67); part(g, B(0.8, 0.08, 0.8), '#6c6a64', 0, 1.25); for (const y of [0.5, 0.9]) part(g, B(0.72, 0.05, 0.02), '#2a2a2a', 0, y, 0.36); // Turm mit Fensterbändern
    part(g, new THREE.SphereGeometry(0.52, 12, 9), '#f1f1ec', 0, 1.72); part(g, new THREE.CylinderGeometry(0.5, 0.5, 0.1, 12), '#d8d8d2', 0, 1.33); // Kuppel
    const arm = new THREE.Group(); arm.position.set(0.55, 0.95, 0.55); g.add(arm); part(arm, B(0.05, 0.3, 0.05), '#3a3d42', 0, 0.15); const dsh = part(arm, new THREE.CylinderGeometry(0.2, 0.06, 0.06, 10).rotateX(Math.PI / 2), '#e4e8ec', 0, 0.36, 0.06); dsh.rotation.x = -0.4; // drehende Antenne
    part(g, B(0.6, 0.3, 0.4), '#8b8f78', -0.4, 0.27, -0.5); part(g, B(0.64, 0.04, 0.44), '#5d636b', -0.4, 0.44, -0.5); // Baracke
    part(g, B(0.04, 0.5, 0.04), '#3a3d42', -0.6, 0.37, 0.6); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', -0.4, 0.52, 0.6); return { g, arm, flag }; },
  jammer() { const g = new THREE.Group(), steel = '#a9b0b8'; part(g, B(1.5, 0.12, 1.5), '#6e675d', 0, 0.06); // Störsender: Gerätecontainer mit Antennenwald und gekreuzten Störantennen
    part(g, B(0.9, 0.45, 0.55), '#55603f', 0, 0.34, 0.25); part(g, B(0.94, 0.05, 0.59), '#3e4630', 0, 0.58, 0.25); for (const x of [-0.25, 0.05, 0.3]) part(g, B(0.12, 0.08, 0.02), '#ffb020', x, 0.42, 0.53); // Container mit Kontrolllampen
    for (const [x, z, h] of [[-0.55, -0.45, 1.5], [0.55, -0.45, 1.3], [-0.55, 0.62, 1.1], [0.55, 0.62, 1.2]]) { part(g, B(0.04, h, 0.04), steel, x, 0.12 + h / 2, z); for (let i = 1; i <= 3; i++) part(g, B(0.3 - i * 0.06, 0.025, 0.025), steel, x, 0.12 + h * (0.45 + i * 0.16), z); } // Antennenmasten mit Querstäben
    part(g, B(0.08, 1.7, 0.08), '#6b7480', 0, 0.97, -0.25); const arm = new THREE.Group(); arm.position.set(0, 1.85, -0.25); g.add(arm); // Hauptmast, oben drehende Störantenne
    for (const r of [0, Math.PI / 2]) { const bar = part(arm, B(1.0, 0.05, 0.05), '#d8dde4', 0, 0); bar.rotation.y = r; for (const s of [-1, 1]) part(arm, B(0.05, 0.22, 0.05), '#d0463a', Math.cos(r) * s * 0.5, 0.08, -Math.sin(r) * s * 0.5); }
    part(g, B(0.04, 0.5, 0.04), '#3a3d42', 0.66, 0.37, 0.05); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', 0.86, 0.52, 0.05); return { g, arm, flag }; },
  merc() { const g = new THREE.Group(), wood = '#7a5a3a', dark = '#5a4028'; part(g, B(1.7, 0.1, 1.7), '#6d6250', 0, 0.05); // Söldnerposten: Holz-Wachturm, Zelte, Sandsäcke, Lagerfeuer
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(g, B(0.08, 1.5, 0.08), wood, sx * 0.26, 0.8, sz * 0.26); part(g, B(0.7, 0.07, 0.7), dark, 0, 1.4); for (const s of [-1, 1]) { part(g, B(0.7, 0.18, 0.04), wood, 0, 1.52, s * 0.33); part(g, B(0.04, 0.18, 0.7), wood, s * 0.33, 1.52, 0); } // Wachturm mit Brüstung
    const roof = part(g, new THREE.ConeGeometry(0.55, 0.32, 4), '#4f5a3a', 0, 1.86); roof.rotation.y = Math.PI / 4; for (const y of [0.45, 0.95]) part(g, B(0.56, 0.04, 0.04), dark, 0, y, 0.27).rotation.z = 0.7; // Dach, Kreuzstreben
    for (const [x, z, r] of [[-0.55, 0.55, 0.3], [0.58, 0.5, -0.4]]) { const t = part(g, new THREE.ConeGeometry(0.34, 0.42, 4), '#6f6a4e', x, 0.31, z); t.rotation.y = r + Math.PI / 4; } // Zelte
    for (let i = 0; i < 6; i++) { const a = -0.4 + i * 0.32; part(g, B(0.2, 0.12, 0.13), '#b8a77e', Math.sin(a) * 0.75 - 0.05, 0.16, -Math.cos(a) * 0.75).rotation.y = a; } // Sandsackwall
    part(g, B(0.24, 0.05, 0.24), '#3a332c', -0.5, 0.12, -0.15); part(g, new THREE.ConeGeometry(0.09, 0.2, 5), '#ff8a2a', -0.5, 0.24, -0.15); // Lagerfeuer
    const arm = new THREE.Group(); arm.position.set(0.22, 1.62, -0.22); g.add(arm); part(arm, B(0.12, 0.1, 0.16), '#3a3d42', 0, 0); part(arm, B(0.09, 0.08, 0.03), '#fff3b0', 0, 0, 0.09); // Suchscheinwerfer
    part(g, B(0.04, 0.6, 0.04), '#3a3d42', 0, 2.2, 0); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', 0.2, 2.38, 0); return { g, arm, flag }; },
  bunker(t) { const g = new THREE.Group(); part(g, B(1.3, 0.42, 1.3), '#8a8478', 0, 0.21); part(g, B(1.45, 0.1, 1.45), '#6f6a60', 0, 0.47);
    for (const [x, z] of [[-0.75, 0], [0.75, 0], [0, -0.75]]) part(g, B(x ? 0.2 : 1.5, 0.18, z ? 0.2 : 1.5), '#b8a77e', x, 0.09, z);
    const tur = new THREE.Group(); tur.position.y = 0.52; g.add(tur); part(tur, B(0.5, 0.16, 0.5), TEAM[t].dark, 0, 0.08); part(tur, barrel(0.5, 0.03), '#2d2f33', 0, 0.1, 0.12); part(tur, B(0.34, 0.1, 0.03), '#3a3d42', 0, 0.12, 0.26); return { g, tur }; },
  cannon(t) { const g = new THREE.Group(); part(g, B(1.3, 0.42, 1.3), '#8a8478', 0, 0.21); part(g, B(1.45, 0.1, 1.45), '#6f6a60', 0, 0.47);
    for (const [x, z] of [[-0.75, 0], [0.75, 0], [0, -0.75]]) part(g, B(x ? 0.2 : 1.5, 0.18, z ? 0.2 : 1.5), '#b8a77e', x, 0.09, z);
    const tur = new THREE.Group(); tur.position.y = 0.52; g.add(tur); part(tur, B(0.62, 0.22, 0.62), TEAM[t].dark, 0, 0.11); part(tur, barrel(0.95, 0.06), '#2d2f33', 0, 0.16, 0.2); part(tur, B(0.2, 0.14, 0.12), '#3a3d42', 0, 0.16, 0.2); return { g, tur }; },
  flak(t) { const g = new THREE.Group(); part(g, B(1.4, 0.16, 1.4), '#8f8676', 0, 0.08); for (const [x, z] of [[-0.62, 0], [0.62, 0], [0, -0.62], [0, 0.62]]) part(g, B(x ? 0.16 : 1.4, 0.24, z ? 0.16 : 1.4), '#b8a77e', x, 0.28, z);
    const tur = new THREE.Group(); tur.position.y = 0.2; g.add(tur); part(tur, B(0.5, 0.2, 0.5), TEAM[t].main, 0, 0.1); for (const s of [-1, 1]) { const b = part(tur, barrel(0.7, 0.035), '#3a3d42', s * 0.12, 0.25, 0.08); b.rotation.x = -0.85; } return { g, tur }; },
  hq(t) { const g = new THREE.Group(); part(g, B(1.8, 0.8, 1.8), '#d2cab6', 0, 0.4); part(g, B(2.0, 0.12, 2.0), TEAM[t].dark, 0, 0.86); part(g, B(0.05, 1.0, 0.05), '#3a3d42', 0.7, 1.4, 0.7); part(g, B(0.4, 0.25, 0.03), TEAM[t].main, 0.5, 1.75, 0.7); const tur = new THREE.Group(); tur.position.set(-0.45, 0.92, -0.45); g.add(tur); part(tur, B(0.6, 0.26, 0.6), TEAM[t].dark, 0, 0.13); part(tur, barrel(1.05, 0.07), '#2d2f33', 0, 0.17, 0.22);
    const tur2 = new THREE.Group(); tur2.position.set(0.45, 0.92, -0.4); g.add(tur2); part(tur2, B(0.46, 0.14, 0.46), '#8f8676', 0, 0.07); part(tur2, B(0.34, 0.18, 0.34), TEAM[t].main, 0, 0.2); for (const s of [-1, 1]) { const b = part(tur2, barrel(0.62, 0.035), '#3a3d42', s * 0.09, 0.27, 0.06); b.rotation.x = -0.85; } return { g, tur, tur2 }; }
};
MODELS.supplypost = t => { const g = new THREE.Group(); part(g, B(1.6, 0.18, 1.5), '#756b5a', 0, 0.1); part(g, B(1.2, 0.52, 0.9), '#9a8f7e', 0, 0.43, -0.12); part(g, B(1.35, 0.12, 1.05), TEAM[t].dark, 0, 0.76, -0.12);
  for (const [x, z, c] of [[-0.46, 0.38, '#b78c55'], [0.42, 0.38, '#8e7654'], [-0.38, -0.58, '#a78b63'], [0.42, -0.58, '#7f7058']]) { part(g, B(0.42, 0.38, 0.38), c, x, 0.28, z); part(g, B(0.44, 0.04, 0.4), '#d0b985', x, 0.49, z); }
  part(g, B(0.04, 0.72, 0.04), '#3a3d42', 0.63, 1.15, 0.43); part(g, B(0.34, 0.2, 0.03), TEAM[t].main, 0.8, 1.38, 0.43); return { g }; };
// Was wo entsteht
// Transportschiff: begrenzter Laderaum
const stowed = u => u.state === 'parked' || u.state === 'cargo';
const canBoard = u => SLOT[u.type] !== undefined && !stowed(u);
const cargoOf = t => units.filter(c => c.alive && c.state === 'cargo' && c.carrier === t);
const cargoUse = t => cargoOf(t).reduce((n, c) => n + SLOT[c.type], 0);
function boardOrder(list, t) { let n = 0; for (const u of list) if (canBoard(u) && u.team === t.team) { u.board = t; u.attack = null; u.path = null; u.repath = 0; n++; } return n; }
function loadUnit(u, t) { u.state = 'cargo'; u.carrier = t; u.board = null; u.path = null; u.attack = null; u.moving = false; setSelected(u, false); u.g.visible = false; u.pos.copy(t.pos); }
function unload(t) {
  const list = cargoOf(t), taken = new Set(); let n = 0;
  for (const c of list) {
    const p = findTile(t.pos.x, t.pos.z, k => !taken.has(k) && tileOk(c, k) && (t.dropComp == null || compOf(k) === t.dropComp), 5, false); if (!p) continue; // Rush-Fähre: nur auf der Zielinsel
    taken.add(tileAt(p[0], p[1])); c.state = null; c.carrier = null; c.pos.set(p[0], surfAt(p[0], p[1]), p[1]); c.g.position.copy(c.pos); c.stillT = 0; c.path = null; n++;
  }
  if (n && t.team === ME) { uiSfx('ready'); updateUi(); }
  return n;
}
// Baubereich um HQ/Außenposten; Außenposten nur in Reichweite eines bestehenden Stützpunkts
// Globaler Schadensfaktor: Gefechte dauern länger, man hat Zeit zu reagieren
// Schadensfaktoren Angreifer -> Ziel (Schere-Stein-Papier)



// ---------- Spielzustand ----------
let units = [], shots = [], booms = [], decals = [], derricks = [], puffs = [], wrecks = [];
// Wetter im Rush (weather.js): Sturm und Nebel mit Vorwarnung, Logik im Schritt, Anzeige pro Bild
const weather = createWeather({
  get simTime() { return simTime; }, get units() { return units; }, get cardMode() { return cardMode; }, get eco() { return eco; }, get gameSpeed() { return GAME_SPEED * (params.speed || 1); },
  get simAcc() { return simAcc; }, biome: () => biomeId(mapInfo.biome), extent: () => ({ x0: tc(X0), x1: tc(X1 - 1), z0: tc(Z0), z1: tc(Z1 - 1) }), stowed: u => stowed(u), kill: u => kill(u), updateMembers: u => updateMembers(u), isLand: (x, z) => { const k = tileAt(x, z); return k >= 0 && TH[k] > 0; }, hqs: () => units.filter(u => u.alive && u.type === 'hq'),
  landing: (u, x, z) => freeSpot(x, z, u.type, 4, false), canStand: (u, x, z) => { const k = tileAt(x, z); return k >= 0 && tileOk(u, k); }, groundAt: (x, z) => Math.max(0, surfAt(x, z)), $: id => $(id), rnd: () => Math.random(), toast: (m, s) => toast(m, s), returnToBase: u => returnToBase(u), hint: k => weatherHint(k),
});
// Sandsturm für die Optik: Dichte am Ort und Zugrichtung (längs der langen Kartenachse)
const sandFx = { active: true, at: (x, z) => weather.sand(x, z), get dir() { const w = weather.state(), d = w?.dir || 1; return (X1 - X0) >= (Z1 - Z0) ? [d, 0] : [0, d]; } };
// Sturm-Optik (weather-fx.js): Regen, Blitz und Donner, dunkles Licht, raue See
const weatherFx = createWeatherFx({
  THREE, toon: (c, o) => toon(c, o), get scene() { return scene; }, get target() { return target; }, get units() { return units; }, get seaMesh() { return seaMesh; }, waterTiles: () => waterSpots,
  sun, hemi, surfAt: (x, z) => surfAt(x, z), visibleAt: p => visibleAt(p), puff: (p, c, s, l, vy, g) => puff(p, c, s, l, vy, g), thunder: (p, near) => sfxThunder(near),
});
// Besondere Türme der zweiten Welle (special-towers.js): Logik im Simulationsschritt, Optik pro Bild
const specials = createSpecialTowers({
  THREE, TEAM, CARD_CAP, toon: (c, extra) => toon(c, extra), get scene() { return scene; }, get units() { return units; }, get derricks() { return derricks; }, get players() { return players; }, get ME() { return ME; },
  get simTime() { return simTime; }, get simAcc() { return simAcc; }, get params() { return params; }, get eco() { return eco; }, get rushAim() { return rushAim; }, get target() { return target; },
  get camUserT() { return camUserT; }, set camUserT(v) { camUserT = v; },
  allied: (a, b) => allied(a, b), stowed: u => stowed(u), rushProtected: u => rushProtected(u), surfAt: (x, z) => surfAt(x, z), updateMembers: u => updateMembers(u), kill: (u, q) => kill(u, q),
  damageFieldWorks: (x, z, r, d) => damageFieldWorks(x, z, r, d), sfxBoom: (p, s) => sfxBoom(p, s), toast: (m, s) => toast(m, s), puff: (p, c, s, l, vy, g) => puff(p, c, s, l, vy, g),
  freeSpot: (...a) => freeSpot(...a), spawn: (...a) => spawn(...a), visibleAt: p => visibleAt(p), rnd: () => rnd(), addNeutral: () => addNeutral(),
  shake: (a, d) => camShake(a, d), flash: s => screenFlash(s), sfxSiren: d => sfxSiren(d), sfxIncoming: d => sfxIncoming(d),
  sfxLaunch: p => sfxLaunch(new THREE.Vector3(p.x, p.y, p.z)), sfxNuke: p => sfxNuke(new THREE.Vector3(p.x, p.y, p.z)),
});
const eco = { oil: 150, income: 1, over: false };
let lastAutoPause = -99, toastT = 0;
const RUSH_TOAST = /Bohrturm|Bohrinsel|Nachschubstützpunkt|^Stufe |Zu wenige Punkte|^Gegner setzt|^Luftnachschub|Rakete|^Abgehört|^Söldner|^Sturm|^Nebel/; // Rush: nur Turm-Meldungen und direkte Rückmeldung, sonst keine Einblendungen
function toast(msg, sfx) { if (demo || (cardMode && !RUSH_TOAST.test(msg))) return; if (sfx) uiSfx(sfx); const t = $('toast'); t.innerHTML = oilHtml(msg); t.hidden = false; toastT = 3; }
let rushAutoHeld = false, rushAutoKey = null; // Rush-Autopause: Spiel hält an, solange eine Kartenwahl offen ist
function setPaused(p, reason = 'Pause') { if(!p&&defenseState()?.phase==='prepare')return; graphicsDirty = true; rushAutoHeld = false; params.paused = p; $('paused').hidden = !p; $('paused').textContent = p ? reason : 'Pause'; $('bPause').innerHTML = p ? '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M4 2 L14 8 L4 14 Z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><rect x="3" y="2" width="4" height="12" fill="currentColor"/><rect x="9" y="2" width="4" height="12" fill="currentColor"/></svg>'; $('bPause').setAttribute('aria-label', p ? 'Weiter' : 'Pause'); }
function autoPause(msg, sfx) { if (demo) return; toast(msg, sfx); if (cardMode) return; if (params.autoPause && !params.paused && performance.now() / 1000 - lastAutoPause > 6) { lastAutoPause = performance.now() / 1000; setPaused(true, 'Auto-Pause'); } }
const selected = new Set();
const ringGeo = new THREE.RingGeometry(0.85, 1, 24); ringGeo.rotateX(-Math.PI / 2);
const ringMat = new THREE.MeshBasicMaterial({ color: '#ffe14d', side: THREE.DoubleSide });
function findTile(x0, z0, ok, maxR = 20, fallback = true) { const ci = ti(x0), cj = ti(z0); for (let r = 0; r < maxR; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const a = ci + di, b = cj + dj; if (inMap(a, b) && ok(b * N + a)) return [tc(a), tc(b)]; } return fallback ? [x0, z0] : null; }
const flat3 = k => { const i = k % N, j = (k / N) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!inMap(i + di, j + dj) || TH[(j + dj) * N + i + di] !== TH[k] || TH[k] <= 0) return false; } return true; };
const worldData=()=>({N,HALF,W,HX,HZ,X0,X1,Z0,Z1,TH,WD,WALL,FOREST,BRIDGE,mapInfo});
function setBlock(x, z, r, v) { for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const k = tileAt(x + di, z + dj); if (k >= 0) BLOCK[k] = Math.max(0, BLOCK[k] + v); } }
const footprint = type => type === 'outpost' || type === 'supplypost' || type === 'bunker' || type === 'cannon' || type === 'flak' ? 0 : 1;
// Objekte in der Luft bleiben in der normalen Szene, erhalten zusätzlich eine
// eigene Kennung für den Nebel-Maskenpass (Sichtprüfung erfolgt weiterhin separat).
const AIR_FOG_LAYER=2;
function markAirFog(g,on=true){g.traverse(o=>{if(o.isMesh){if(on)o.layers.enable(AIR_FOG_LAYER);else o.layers.disable(AIR_FOG_LAYER);}});}
function spawn(type, team, x, z, heading = team === 'blue' ? Math.PI / 2 : -Math.PI / 2) {
  const def = TYPES[type], model = MODELS[type](team), g = model.g, tur = model.tur, tur2 = model.tur2;
  const u = { type, team, def, hp: def.hp, g, tur, tur2, heading, pos: new THREE.Vector3(x, def.dom === 'air' ? (def.alt ?? 8) : def.dom === 'ground' ? surfAt(x, z) : 0, z), path: null, attack: null, cd: rnd() * def.cd, repath: 0, alive: true, ring: null, anchor: new THREE.Vector3(x, 0, z), anchorUnit: null, ang: rnd() * 6.28, roll: 0, moving: false, state: def.dom === 'air' ? 'fly' : null, home: null, tT: 0, baseY: 0, wave: false, group: 0, seen: false, visNow: allied(team, ME), shown: allied(team, ME), queue: [], prodT: 0, built: 1, rally: null };
  if(def.dom==='air')markAirFog(g);
  u.members = model.members || null; if (def.fuel) u.fuel = def.fuel; if (SUPPLY[type]) u.sup = SUPPLY[type].sup;
  g.position.copy(u.pos); g.rotation.y = heading; scene.add(g); units.push(u);
  if (def.dom === 'ground' && !def.building && def.speed) { const sb = new THREE.Group(), R = def.r + 0.12; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, m = part(sb, B(0.22, 0.1, 0.12), '#b8a77e', Math.cos(a) * R, 0.05, Math.sin(a) * R); m.rotation.y = -a; } sb.visible = false; g.add(sb); u.sandbags = sb; }
  if (def.building) setBlock(x, z, footprint(type), 1); return u;
}
function clearGame() {
  graphicsDirty = shadowDirty = true;
  clearAirStrikes();
  revealAll = devView === 1; $('endBack').hidden = true; inspect = null; inspRing = null; pionMode = null;
  for (const o of [...bridges, ...mines, ...traps]) scene.remove(o.g); bridges = []; mines = []; traps = []; for (const b of buoys) scene.remove(b.g); buoys = []; canalTiles = []; forestCut = [];
  $('army').hidden = true;
  waitList = []; renderWait();
  $('build').hidden = true; $('bBuild').setAttribute('aria-expanded', false);
  for (const u of units) scene.remove(u.g);
  pruneDecals(0);
  for (const o of [...shots.map(s => s.m), ...booms.map(b => b.m)]) scene.remove(o);
  for (const d of derricks) {
    scene.remove(d.g);
    d.g.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }
  specials.reset(); weather.reset(); weatherFx.reset(); for (const d of derricks) { if (d.zone) scene.remove(d.zone); if (d.jamRing) scene.remove(d.jamRing); } units = []; shots = []; booms = []; decals = []; derricks = []; for (const p of puffs) scene.remove(p.m); puffs = []; for (const w of wrecks) { scene.remove(w.g); if (w.pool) { scene.remove(w.pool); w.pool.material.dispose(); } } wrecks = []; selected.clear();
}
// ---------- Übersetzen (Rush): Bodeneinheiten werden am Ufer zu Booten ----------
// Schlauchboot für Infanterie, Ponton mit Schwimmern für Fahrzeuge; das Boot ist ein Teil des Einheitenmodells und wird nur eingeblendet.
const INF_BOAT = new Set(['soldier', 'atinf', 'sniper']);
function raftModel(u) {
  const g = new THREE.Group(), r = u.def.r || 0.5;
  if (INF_BOAT.has(u.type)) { part(g, B(0.62, 0.16, 1.05), '#3d4248', 0, -0.06); part(g, B(0.7, 0.06, 1.12), '#e8732c', 0, 0.03); part(g, B(0.08, 0.14, 0.12), '#2a2d31', 0, 0.02, -0.56); } // Schlauchboot mit Außenborder
  else { const w = Math.max(1.1, r * 2.3), l = Math.max(1.5, r * 3); part(g, B(w, 0.1, l), '#6d7258', 0, -0.02); for (const s of [-1, 1]) part(g, B(0.22, 0.2, l * 1.05), '#3f4a3a', s * w / 2, -0.06); part(g, B(w * 0.9, 0.04, 0.12), '#b8a77e', 0, 0.04, l / 2); } // Ponton mit zwei Schwimmern
  return g;
}
function setAfloat(u, on) {
  if (!!u.afloat === on) return;
  u.afloat = on; if (on) u.stillT = 0; // im Boot nicht verschanzt
  if (on && !u.raft) { u.raft = raftModel(u); u.g.add(u.raft); }
  if (u.raft) u.raft.visible = on;
  if (!on && u.alive && u.raft) leaveRaft(u);
}
// Angelandet: das leere Boot bleibt hinter der Einheit im Wasser zurück und geht unter (Wrack-Art 'ship', nicht gespeichert)
function leaveRaft(u) {
  const g = raftModel(u), bx = u.pos.x - Math.sin(u.heading) * 0.5, bz = u.pos.z - Math.cos(u.heading) * 0.5; g.position.set(bx, 0.1, bz); g.rotation.y = u.heading; scene.add(g);
  wrecks.push({ g, type: 'raft', team: u.team, t: 0, k: tileAt(bx, bz), pos: new THREE.Vector3(bx, 0.1, bz), kind: 'ship', shallow: false, dur: 2.5, depth: -0.7, roll: (Math.random() - 0.5) * 0.5, fx: 0 });
}
function addDerrick(x,z,site,water=false,previewOnly=false){
  const {g,arm,flag}=MODELS.derrick(water);g.position.set(x,surfAt(x,z),z);g.visible=!previewOnly;scene.add(g);
  const d={pos:new THREE.Vector3(x,surfAt(x,z),z),owner:null,prog:0,site,water,g,arm,flag};
  derricks.push(d);if(!water)setBlock(x,z,0,1);return d;
}
// ---------- Besondere Türme (Rush): ein ausgeloster Bohrturm in der Mitte, zählt normal und hat eine Fähigkeit ----------
// Radar: sein Besitzer sieht weit. Funkturm: Karten kommen schneller. Flakturm: schießt selbst auf gegnerische Flieger.
// Seit v316 (special-towers.js): Raketensilo (Atomrakete), Abhörstation (gegnerische Truppenwahl sehen), Störsender (eigene Truppen verborgen), Söldnerposten (neutrale Besatzung, danach Nachschub).
const RADAR_SIGHT = 18, RADAR_EYE = 2.6; // Sichtweite in Feldern (sieht auch hinter Häuser und Felsen), Augenhöhe über dem Boden
const FLAK_TOWER = { range: 8, top: 1.45 }; // Flakturm: Reichweite gegen Flieger, Höhe der Geschütze
const SPECIALS = ['radar', 'radio', 'flak', 'silo', 'listen', 'jammer', 'merc'], SPECIAL_NONE = 0.3; // 30 % der Partien ohne besonderen Turm
const SPECIAL_LABEL = { radar: 'Radar', radio: 'Funk', flak: 'Flak', silo: 'Silo', listen: 'Abhör', jammer: 'Störer', merc: 'Söldner' }, SPECIAL_TOP = { radar: 3.3, radio: 3.3, flak: 2.2, silo: 1.2, listen: 2.5, jammer: 2.3, merc: 2.7 };
const SPECIAL_MODEL = { flak: 'flaktower' };
// Neue Partie: nur in der Karriere freigeschaltete Türme (SPECIAL_UNLOCK). Ein neu freigeschalteter Turm kommt in der
// nächsten Partie sicher (Einführung, career.seen); sonst kein Turm oder ein freigeschalteter, nie zweimal derselbe hintereinander
function rollSpecial(stage = career.wins + 1) {
  const open = SPECIALS.filter(k => unlockedAt(SPECIAL_UNLOCK, stage).includes(k)), fresh = open.find(k => !career.seen.includes(k));
  if (fresh) { career.lastSpecial = fresh; career.introNow = fresh; return fresh; }
  if (!open.length || Math.random() < SPECIAL_NONE) return null;
  const pool = open.length > 1 ? open.filter(k => k !== career.lastSpecial) : open, k = pool[Math.floor(Math.random() * pool.length)];
  career.lastSpecial = k; return k;
}
function makeSpecial(d, kind) {
  if (d.special === kind) return d;
  scene.remove(d.g); d.g.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  const { g, arm, flag } = MODELS[SPECIAL_MODEL[kind] || kind](); g.position.copy(d.g.position); g.visible = d.g.visible; scene.add(g);
  flag.material.color.set(d.owner ? TEAM[d.owner].main : '#9aa1a8'); return Object.assign(d, { g, arm, flag, special: kind, radar: kind === 'radar' });
}
const makeRadar = d => makeSpecial(d, 'radar');
const specialOwner = kind => derricks.find(d => d.special === kind)?.owner ?? null;
// Land-Bohrturm, der von beiden Hauptquartieren gleich weit entfernt und der Mitte am nächsten ist (kein Startturm); sonst keiner
function pickSpecial(kind) {
  const hqs = units.filter(u => u.type === 'hq'); if (hqs.length !== 2) return null;
  const [a, b] = hqs, mx = (a.pos.x + b.pos.x) / 2, mz = (a.pos.z + b.pos.z) / 2, span = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  let best = null, bestS = Infinity;
  for (const d of derricks) {
    if (d.water || d.owner || d.site >= 0) continue;
    const da = Math.hypot(d.pos.x - a.pos.x, d.pos.z - a.pos.z), db = Math.hypot(d.pos.x - b.pos.x, d.pos.z - b.pos.z), off = Math.abs(da - db);
    if (off > Math.max(4, span * 0.08)) continue; // nur faire Lage: kaum näher an einer Seite
    const sc = off * 2 + Math.hypot(d.pos.x - mx, d.pos.z - mz); if (sc < bestS) { bestS = sc; best = d; }
  }
  if (best) return specialReady(makeSpecial(best, kind));
  // Kein passender Turm: neuen besonderen Turm auf freies Land möglichst genau in die Mitte setzen (nie unfair, sonst keiner)
  const tank = { type: 'tank', def: TYPES.tank }, fair = (x, z) => Math.abs(Math.hypot(x - a.pos.x, z - a.pos.z) - Math.hypot(x - b.pos.x, z - b.pos.z)) <= 3;
  const p = findTile(mx, mz, k => { const x = tc(k % N), z = tc((k / N) | 0); return TH[k] > 0 && !WALL[k] && !FOREST[k] && !BLOCK[k] && !urban?.blocked?.[k] && tileOk(tank, k) && fair(x, z) && !derricks.some(o => Math.hypot(o.pos.x - x, o.pos.z - z) < 7); }, Math.ceil(span * 0.3), false);
  return p ? specialReady(makeSpecial(addDerrick(p[0], p[1], -1), kind)) : null;
}
// Söldnerposten: neutrale Besatzung aufstellen (graues Team, gehört dem Turm zu Beginn)
const specialReady = d => { if (d.special === 'merc') specials.garrison(d, career.wins + 1); return d; };
// Neutrales Team (Söldner): eigener Platz mit eigener Sicht, ohne Karten, Kasse oder KI-Controller; zählt in keiner Wertung
function addNeutral() {
  if (players[NEUTRAL]) return players[NEUTRAL];
  const side = 9, RC = Math.ceil(N / IC); players[NEUTRAL] = { id: NEUTRAL, side, neutral: true };
  memories[side] ??= { RC, exploredAt: new Float32Array(RC * RC).fill(-1), seen: new Map(), visible: new Set(), towers: new Map(), senseT: 0 };
  return players[NEUTRAL];
}
const pickRadar = () => pickSpecial('radar');
// Flakturm: feuert wie eine Flak-Stellung auf den nächsten gegnerischen Flieger in Reichweite (Schütze ist ein Hilfsobjekt, keine Einheit)
function flakTowerTick(d, dt) {
  if (!d.owner) { d.gun = null; return; }
  const gun = d.gun?.team === d.owner ? d.gun : (d.gun = { team: d.owner, type: 'flak', def: TYPES.flak, pos: new THREE.Vector3(d.pos.x, d.pos.y + FLAK_TOWER.top, d.pos.z), alive: true, built: 1, cd: 0, shown: false, tower: d });
  gun.shown = d.g.visible; gun.cd -= dt;
  let best = null, bd = FLAK_TOWER.range;
  for (const u of units) if (u.alive && u.def.dom === 'air' && !allied(u.team, d.owner) && !stowed(u) && ['fly', 'rtb', 'takeoff', 'final'].includes(u.state ?? 'fly') && !rushProtected(u)) { const dd = Math.hypot(u.pos.x - d.pos.x, u.pos.z - d.pos.z); if (dd < bd) { bd = dd; best = u; } }
  if (best) d.arm.rotation.y += angDiff(d.arm.rotation.y, Math.atan2(best.pos.x - d.pos.x, best.pos.z - d.pos.z)) * Math.min(1, dt * 6);
  if (best && gun.cd <= 0) fire(gun, best);
}
// Karte erzeugen: Gelände, Bohrtürme (an allen möglichen Standorten + umkämpfte) – noch keine Basen
function generateWorld(startCount = 0, previewOnly = false, fixed = null) {
  clearGame(); generateMap(startCount, previewOnly);
  if(fixed && mapInfo.biome === 'desert') mapInfo.oilSpots = fixed.filter(d=>!d.water).map(d=>[d.x,d.z,d.site??-1]);
  buildWorld();
  const spots=planOilSpots(worldData(),mapOpts,startCount,fixed);
  for (const [x,z,site,water=false] of spots) addDerrick(x,z,site,water,previewOnly);
  Object.assign(eco, { over: false });
}
// Spielstart an den markierten Standorten mit Hauptquartier und Startkapital
function startGame(defending=false) {
  const slots = previewSlots;
  const roster = lobby.map((p, i) => ({ ...p, site: slots[i] }));
  simTime = 0;
  setupMatch(roster);
  Object.assign(eco, { oil: 300, over: false, income: 3 });
  placing = null; refreshPlaceTiles();
  for (const p of roster) {
    const pos = sites()[p.site];
    if(!defending)spawn('hq', p.id, ...pos);
    const d = derricks.find(d => d.site === p.site);
    d.owner = d.claim = p.id; d.prog = 1; d.flag.material.color.set(TEAM[p.id].main);
  }
  mapInfo.blue = sites()[roster[0].site];
  resetFog(); updateFog(true);
  $('end').hidden = true; setPaused(false); updateUi();
}
function setSelected(u, on) {
  if (on && cardMode) return; // Kartenmodus: keine Auswahl
  if (on && !u.ring) { u.ring = new THREE.Mesh(ringGeo, ringMat); u.ring.scale.setScalar(u.def.r + 0.25); u.ring.position.y = 0.04; u.g.add(u.ring); selected.add(u); }
  if (on && (u.def.arty || u.def.shell) && !u.rangeRing) { const aw = u.def.shell || u.def, g = new THREE.Group(); for (const [R, o] of [[aw.range, 0.55], [aw.minRange, 0.3]]) { const m = new THREE.Mesh(new THREE.RingGeometry(R - 0.07, R, 72), new THREE.MeshBasicMaterial({ color: o > 0.4 ? '#ffe14d' : '#ff6a5a', transparent: true, opacity: o, side: THREE.DoubleSide, depthTest: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 5; g.add(m); } g.position.y = 0.12; u.g.add(g); u.rangeRing = g; }
  if (!on && u.rangeRing) { u.g.remove(u.rangeRing); u.rangeRing = null; }
  if (!on && u.ring) { u.g.remove(u.ring); u.ring = null; selected.delete(u); }
  if (!on) syncCross(u);
}
// Rotes Kreuz am Bombardierungsziel, solange die Artillerie gewählt ist
const crossGeo = new THREE.BoxGeometry(1, 0.05, 0.14), crossMat = new THREE.MeshBasicMaterial({ color: '#ff3b30', depthTest: false });
function syncCross(u) {
  const want = u.alive && u.bomb && u.ring;
  if (!want) { if (u.crossM) { scene.remove(u.crossM); u.crossM = null; } return; }
  if (!u.crossM) { const g = new THREE.Group(); for (const a of [Math.PI / 4, -Math.PI / 4]) { const m = new THREE.Mesh(crossGeo, crossMat); m.rotation.y = a; m.renderOrder = 6; g.add(m); } scene.add(g); u.crossM = g; }
  u.crossM.position.set(u.bomb.x, surfAt(u.bomb.x, u.bomb.z) + 0.15, u.bomb.z); u.crossM.scale.setScalar(1.1 + 0.15 * Math.sin(simTime * 6));
}
// Tauchfahrt: getauchte U-Boote (u.dive, ab 70 % abgetaucht) sind für Waffen unerreichbar, nur Seeminen treffen sie noch
const submerged = u => u.type === 'sub' && (u.diveK ?? 0) > 0.7;
// Feste Produktionsgebäude im Rush bleiben für beide Seiten erhalten; andere Bauten sind angreifbar.
const rushProtected = u => cardMode && (u.type === 'factory' || u.type === 'airfield' || u.type === 'yard');
const canHit = (a, b) => !rushProtected(b) && a.def.hits.includes(domOf(b)) && (!a.def.targetTypes || a.def.targetTypes.includes(b.type)) && !submerged(b);
const domOf = u => u.afloat ? 'sea' : u.def.dom; /* im Boot (Übersetzen) ist eine Bodeneinheit ein Seeziel */
const hd = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function pruneDecals(cap = graphics().decalCap) {
  while (decals.length > cap) { const d = decals.shift(); scene.remove(d); d.geometry.dispose(); d.material.dispose(); }
}
function boom(pos, size, ground) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true }));
  m.position.copy(pos); m.scale.setScalar(0.01); scene.add(m); booms.push({ m, t: 0, dur: 0.25 + size * 0.25, size });
  if (ground) { const d = new THREE.Mesh(new THREE.CircleGeometry(size * 0.8, 8), new THREE.MeshBasicMaterial({ color: '#2a2622', transparent: true, opacity: 0.5, depthWrite: false })); d.rotation.x = -Math.PI / 2; d.position.set(pos.x, surfAt(pos.x, pos.z) + 0.02, pos.z); scene.add(d); decals.push(d); pruneDecals(); }
}
function visibleAt(pos) {
  if (demo || mode !== 'game') return true;
  const k = tileAt(pos.x, pos.z);
  return k >= 0 && !!visTile[k];
}
// ---------- Wracks ----------
// Panzer: brennen, bleiben liegen und sperren Fahrzeugen den Weg. Schiffe sinken (im Flachen bleibt das Wrack), Flugzeuge rauchen, stürzen brennend ab.
// Infanterie kippt um, hinterlässt eine Blutlache und verschwindet nach kurzer Zeit.
const WRECK_CAP = 30, WRECK_FADE = 25, WRECK_SINK = 4, poolGeo = new THREE.CircleGeometry(0.5, 10);
function spawnWreck(u) {
  const d = u.def; if (d.building || u.state === 'cargo') return;
  const g = u.g; if(d.dom==='air')markAirFog(g,false);g.position.copy(u.pos); scene.add(g); if (u.sandbags) u.sandbags.visible = false;
  const dark = d.dom === 'sea' ? 0.45 : d.dom === 'air' ? 0.25 : u.type === 'soldier' ? 1 : 0.3;
  if (dark !== 1) g.traverse(o => { if (o.isMesh && o.material && o.material.color) o.material.color.multiplyScalar(dark); });
  const k = tileAt(u.pos.x, u.pos.z), w = { g, type: u.type, team: u.team, tur: u.tur, t: 0, k, pos: u.pos.clone(), kind: 'tank', fx: 0 };
  const sunk = d.dom === 'ground' && (u.afloat || (cardMode && u.state === 'parked' && isWater(k))); // im Boot getroffen (oder so geladen): Boot samt Einheit geht unter
  if (sunk) { w.kind = 'ship'; w.shallow = false; w.dur = 4; w.depth = -1.4; w.roll = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3); if (u.raft) u.raft.visible = true; }
  else if (u.type === 'soldier') {
    w.kind = 'man'; const pool = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ color: '#6e1010', transparent: true, opacity: 0.85, depthWrite: false })); pool.rotation.x = -Math.PI / 2; pool.position.set(u.pos.x, surfAt(u.pos.x, u.pos.z) + 0.03, u.pos.z); pool.scale.setScalar(0.01); scene.add(pool); w.pool = pool;
  } else if (d.dom === 'sea') { w.kind = 'ship'; w.shallow = k >= 0 && WD[k] <= 2; if (w.shallow) { WRECK[k]++; w.blocks = true; } w.roll = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3); }
  else if (d.dom === 'air') {
    if (u.pos.y > surfAt(u.pos.x, u.pos.z) + 0.6 && u.state !== 'parked') { w.kind = 'crash'; const sp = (d.speed || 6) * 0.7; w.vx = Math.sin(u.heading) * sp; w.vz = Math.cos(u.heading) * sp; w.vy = 0; w.spin = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2); }
    else w.kind = 'burn';
  } else { if (d.veh && k >= 0 && !cardMode) { WRECK[k]++; w.blocks = true; } g.rotation.z += (Math.random() - 0.5) * 0.12; if (u.tur) u.tur.rotation.y += (Math.random() - 0.5) * 1.2; } // Kartenmodus: Wracks bleiben kurz als Spur der Schlacht liegen, sperren aber nicht (kein Pionier zum Räumen) und versinken nach WRECK_FADE s
  wrecks.push(w);
  const tw = wrecks.filter(x => x.blocks); if (tw.length > WRECK_CAP) removeWreck(tw[0]);
}
function restoreWreck(d) { // Wrack aus dem Spielstand wieder aufstellen
  if (!MODELS[d.type] || !TYPES[d.type]) return; const model = MODELS[d.type](d.team), def = TYPES[d.type], gy = surfAt(d.x, d.z);
  model.g.rotation.y = d.h; const fake = { type: d.type, team: d.team, def, g: model.g, tur: model.tur, pos: new THREE.Vector3(d.x, def.dom === 'air' ? gy : def.dom === 'ground' ? gy : 0, d.z), heading: d.h, state: 'parked', sandbags: null };
  spawnWreck(fake); const w = wrecks[wrecks.length - 1]; if (!w) return; w.t = d.t || 0; if (d.roll != null) w.roll = d.roll; if (w.tur) w.tur.rotation.y = d.tur || 0;
  w.g.rotation.set(d.rot[0], d.rot[1], d.rot[2]); w.g.position.y = d.y; w.hidden = false;
}
function removeWreck(w) { scene.remove(w.g); if (w.pool) { scene.remove(w.pool); w.pool.material.dispose(); } if (w.blocks && w.k >= 0) WRECK[w.k] = Math.max(0, WRECK[w.k] - 1); w.done = true; }
const jit = () => (Math.random() - 0.5) * 0.3, fp = new THREE.Vector3();
function burnFx(w, dt, fireT, smokeT) { // Feuer, danach Rauch
  if (w.t > smokeT || (w.fx -= dt) > 0) return; const p = fp.set(w.pos.x + jit(), w.g.position.y + 0.3, w.pos.z + jit());
  if (w.t < fireT) { w.fx = 0.14; puff(p, Math.random() < 0.5 ? '#ff7a2a' : '#ffc34a', 0.2, 0.45, 0.9, 0.3); puff(fp.setY(p.y + 0.15), '#2b2b2b', 0.28, 1.1, 0.9, 1.3); } else { w.fx = 0.3; puff(p, '#7a7a80', 0.22, 1.3, 0.6, 1.2); }
}
function updateWrecks(dt) {
  for (const w of wrecks) {
    w.t += dt; const vis = demo || mode !== 'game' || visibleAt(w.pos); w.g.visible = vis && !w.hidden; if (w.pool) w.pool.visible = vis;
    if (w.kind === 'man') {
      const e = Math.min(1, w.t / 0.45); w.g.rotation.x = -Math.PI / 2 * e * (2 - e); w.pool.scale.setScalar(Math.max(0.01, Math.min(1, w.t / 0.9)) * 0.9);
      if (w.t > 5) w.g.position.y = w.pos.y - (w.t - 5) * 0.2;
      if (w.t > 9 && !w.hidden) { w.hidden = true; w.g.visible = false; }
      if (w.t > 8) w.pool.material.opacity = 0.85 * Math.max(0, 1 - (w.t - 8) / 6);
      if (w.t > 14) removeWreck(w);
    } else if (w.kind === 'tank') {
      if (vis) burnFx(w, dt, 22, 50);
      if (!w.blocks && w.t > WRECK_FADE) { // nicht sperrende Wracks (Rush) versinken langsam im Boden, damit das Schlachtfeld übersichtlich bleibt
        if (w.y0 == null) w.y0 = w.g.position.y; const e = Math.min(1, (w.t - WRECK_FADE) / WRECK_SINK); w.g.position.y = w.y0 - 1.2 * e * e; if (e >= 1) removeWreck(w);
      }
    }
    else if (w.kind === 'burn') { if (vis) burnFx(w, dt, 25, 45); if (w.t > (cardMode ? WRECK_FADE : 50)) removeWreck(w); }
    else if (w.kind === 'ship') {
      const dur = w.dur ?? (w.shallow ? 5 : 9), e = Math.min(1, w.t / dur), ty = w.depth ?? (w.shallow ? -0.5 : -3.6);
      w.g.position.y = w.pos.y + (ty - w.pos.y) * e; w.g.rotation.z = w.roll * e; w.g.rotation.x = 0.25 * e;
      if (vis && w.t < dur && (w.fx -= dt) <= 0) { w.fx = 0.2; puff(fp.set(w.pos.x + jit() * 2, 0.05, w.pos.z + jit() * 2), '#e8f6ff', 0.14, 0.7, 0.4, 0.8); }
      if (vis && w.shallow && w.t > dur) burnFx(w, dt, 0, 18);
      if (!w.shallow && e >= 1) removeWreck(w);
    } else if (w.kind === 'crash' || w.kind === 'sink') {
      if (w.kind === 'sink') { const e = Math.min(1, w.t / 2.5); w.g.position.y = w.pos.y - 1.6 * e; if (e >= 1) removeWreck(w); continue; }
      w.vy -= 9 * dt; w.pos.x += w.vx * dt; w.pos.z += w.vz * dt; w.pos.y += w.vy * dt; w.g.position.copy(w.pos); w.g.rotation.x = Math.min(1.2, w.t * 1.1); w.g.rotation.z += w.spin * dt;
      if (vis && (w.fx -= dt) <= 0) { w.fx = 0.04; puff(w.pos, Math.random() < 0.5 ? '#ff7a2a' : '#ffc34a', 0.22, 0.4, 0.2, 0.3); puff(fp.copy(w.pos), '#2b2b2b', 0.3, 1, 0.3, 1.2); }
      const gy = surfAt(w.pos.x, w.pos.z);
      if (w.pos.y <= gy + 0.1) {
        if (gy > 0) { w.kind = 'burn'; w.t = 0; w.pos.y = gy + 0.1; w.g.position.copy(w.pos); w.g.rotation.set(0.4, w.g.rotation.y, 0.3); if (vis) { boom(w.pos.clone().setY(gy + 0.3), 0.9, true); sfxBoom(w.pos, 0.9); } }
        else { w.kind = 'sink'; w.t = 0; w.pos.y = 0; if (vis) for (let i = 0; i < 6; i++) puff(fp.set(w.pos.x + jit(), 0.05, w.pos.z + jit()), i % 2 ? '#ffffff' : '#bfe4f7', 0.18, 0.6, 1.6, 0.6); }
      }
    }
  }
  wrecks = wrecks.filter(w => !w.done);
  for (const u of units) { // schwer beschädigte Flugzeuge rauchen, kurz vor dem Ende brennen sie
    if (!u.alive || u.def.dom !== 'air' || u.state === 'parked' || (u.hp > u.def.hp * 0.4 && !u.burnT)) continue;
    if ((u.smokeT = (u.smokeT || 0) - dt) > 0) continue; const low = u.hp < u.def.hp * 0.2 || u.burnT; u.smokeT = low ? 0.05 : 0.09;
    if (!(allied(u.team, ME) || visibleAt(u.pos))) continue;
    puff(u.pos, u.burnT ? '#2e3033' : '#55585c', u.burnT ? 0.3 : 0.22, 0.9, 0.2, 1); if (low) puff(u.pos, '#ff7a2a', u.burnT ? 0.22 : 0.13, 0.3, 0.2, 0.3); if (u.burnT) puff(u.pos, '#ffd166', 0.12, 0.25, 0.1, 0.2); // brennend: dunkler Rauch, Flammen
  }
}
function kill(u, quiet = false) {
  if (!u.alive || rushProtected(u)) return;
  const observed = !quiet && (allied(u.team, ME) || visibleAt(u.pos));
  u.alive = false; setSelected(u, false); scene.remove(u.g); if (!quiet) spawnWreck(u);
  if (!quiet && !demo && players[u.team]) { const v = TYPES[u.type].cost, l = stT(u.team); l.lostN++; l.lostV += v; if (u.lastBy && players[u.lastBy] && !allied(u.lastBy, u.team)) { const k = stT(u.lastBy); k.killV += v; if (u.def.building) k.killB++; else k.killN++; } }
  if (cardMode && !u.def.building && !quiet && !demo) cards.noteKill(u.team); // Kampfgeist: Siegpunkte für Abschüsse
  if (!u.def.building && !quiet) { if (controllers[u.team]) { controllers[u.team].state.lost++; controllers[u.team].noteLoss(u); } for (const [cid, c] of Object.entries(controllers)) if (cid !== u.team && !allied(cid, u.team)) c.state.kills++; } if (u.def.building) setBlock(u.pos.x, u.pos.z, footprint(u.type), -1); if (observed) { boom(u.pos.clone().setY(u.pos.y + 0.3), u.def.r * 1.3 + 0.4, u.def.dom === 'ground'); sfxBoom(u.pos, u.def.r * 1.3 + 0.4); }
  if (u.type === 'transport' || u.def.carry) { const lost = cargoOf(u); for (const c of lost) { c.alive = false; setSelected(c, false); scene.remove(c.g); } if (lost.length && u.team === ME) { autoPause(`Transportschiff mit ${lost.length} Einheiten versenkt`, 'lost'); return; } }
  if (HANGAR[u.type]) for (const p of units) if (p.alive && p.home === u) {
    if (p.state === 'parked') kill(p);
    else { p.home = units.find(o => o.alive && o !== u && o.team === p.team && HANGAR[o.type] && o.built >= 1 && hangarUse(o) < HANGAR[o.type]) || null; if (['rtb', 'final', 'roll'].includes(p.state) && !p.home) { p.state = 'fly'; p.pos.y = 8; } }
  }
  if (u.type === 'hq' && !demo) {
    const bases = units.filter(b => b.alive && b.type === 'hq');
    const result=cardMode?cards.hqOutcome(u.team,ME):!bases.some(b=>allied(b.team,ME))?{win:false}:bases.every(b=>allied(b.team,ME))?{win:true}:!bases.some(b=>allied(b.team,u.team))?{eliminated:u.team}:null;
    if(result?.win!==undefined)endGame(result.win);
    else if(result?.eliminated) {
      for (const b of units.filter(b => b.alive && allied(b.team, u.team))) kill(b);
      for (const d of derricks) if (allied(d.claim, u.team)) { d.owner = d.claim = null; d.prog = 0; d.flag.material.color.set('#9aa1a8'); }
    }
  }
  else if (u.team === ME) autoPause(`${u.def.name} verloren`, 'lost');
}
function endGame(win) { if (eco.over || demo) return; eco.over = true; clearRushForecast(); sampleStats(); stats.win = win; $('endT').textContent = win ? 'Sieg!' : 'Niederlage'; $('end').classList.toggle('win', !!win); $('end').classList.toggle('lose', !win); renderEnd(); $('end').hidden = false; if(labBattleState){if(defenseState()){$('defensePanel').hidden=true;renderDefense();} $('endT').textContent=win?'Testsieg':'Testniederlage';$('endSub').textContent+=' · Ohne Belohnung';$('endReward').hidden=true;$('endRating').hidden=true;$('end').classList.remove('rush','rush-reveal');$('again').textContent='Test neu starten';$('endMenu').textContent='Zum Kartenlabor';return;} store.del('save'); if (cardMode) cardEnd(win); else { $('endReward').hidden = true; $('endRating').hidden = true; $('end').classList.remove('rush-reveal'); } }
const shotGeos = {}, shotMats = {}, puffGeo = new THREE.IcosahedronGeometry(1, 0), puffMats = {};
const shotGeo = t => shotGeos[t] ||= B(SHOT[t].size, SHOT[t].size, SHOT[t].len), shotMat = c => shotMats[c] ||= new THREE.MeshBasicMaterial({ color: c });
const farZoom = () => params.icons && ZOOMS[zi] <= ICON_ZOOM && !demo;
// Kleine Effektwölkchen (Mündungsfeuer, Spuren, Staub, Gischt): geteilte Geometrie, schrumpfen bis zum Ende
let puffSeq = 0;
function puff(pos, color, size, life, vy = 0, grow = 0) {
  const g = graphics();
  if (puffs.length >= g.puffCap || farZoom() || (++puffSeq % g.puffEvery !== 0)) return;
  const m = new THREE.Mesh(puffGeo, puffMats[color] ||= new THREE.MeshBasicMaterial({ color })); m.position.copy(pos); m.scale.setScalar(size); scene.add(m); puffs.push({ m, t: 0, life, size, vy, grow });
}
// Bomber-Einschlag: kurze Feuerkugel, aufsteigende Rauchsäule und pilzförmige Kappe.
function bomberImpact(pos, onWater) {
  const p = new THREE.Vector3(pos.x, Math.max(0, surfAt(pos.x, pos.z)) + .25, pos.z);
  boom(p, 1.9, !onWater); sfxBoom(p, 1.6);
  const rich = params.graphics === 'quality', reduced = params.graphics === 'save';
  const stem = reduced ? 4 : rich ? 9 : 6, cap = reduced ? 4 : rich ? 12 : 8;
  for (let i = 0; i < stem; i++) {
    const h = i / Math.max(1, stem - 1);
    puff(p.clone().add(new THREE.Vector3(0, h * 1.6, 0)), i < 2 ? '#9a6650' : '#55504d', .38 + h * .18, 3.6 + h * 1.4, .32 + h * .24, .75);
  }
  for (let i = 0; i < cap; i++) {
    const a = i * Math.PI * 2 / cap;
    puff(p.clone().add(new THREE.Vector3(Math.cos(a) * .55, 1.65 + (i % 2) * .18, Math.sin(a) * .55)), i % 3 ? '#69635f' : '#8a8178', .65, 4.6 + (i % 3) * .45, .44, 1.1);
  }
  if (!reduced) for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5;
    puff(p.clone().add(new THREE.Vector3(Math.cos(a) * .7, .1, Math.sin(a) * .7)), '#a09584', .55, 1.8, .09, .9);
  }
}
function impactFx(sp, pos, onWater) {
  const p = new THREE.Vector3(); const r = () => (Math.random() - 0.5) * 0.3;
  if (onWater) { for (let i = 0; i < 5; i++) puff(p.set(pos.x + r(), pos.y, pos.z + r()), i % 2 ? '#ffffff' : '#bfe4f7', 0.16, 0.5, 1.4 + Math.random()); return; }
  if (sp.impact === 'dust') for (let i = 0; i < 4; i++) puff(p.set(pos.x + r(), pos.y, pos.z + r()), '#8a7a62', 0.2, 0.55, 0.5, 0.5);
  else if (sp.impact === 'air') for (let i = 0; i < 3; i++) puff(p.set(pos.x + r(), pos.y + 0.1, pos.z + r()), '#7c7f86', 0.18, 0.5, 0.3, 0.6);
  else if (sp.impact === 'blast') for (let i = 0; i < 6; i++) puff(p.set(pos.x + r(), pos.y, pos.z + r()), i % 2 ? '#ff8a3d' : '#4a4540', 0.26, 0.7, 0.8, 0.7);
  else for (let i = 0; i < 2; i++) puff(p.set(pos.x + r() * 0.5, pos.y, pos.z + r() * 0.5), '#ffd84a', 0.07, 0.18, 0.8);
}
function updateMembers(u) { if (!u.members) return; const n = Math.max(1, Math.ceil(u.hp / u.def.hp * u.members.length)); u.members.forEach((m, i) => m.visible = i < n); }
// Verteidigungsvorteile: Höhe, Verschanzen, Heilung nahe eigener Stützpunkte
const ENTRENCH_TIME = 5, HEAL_RANGE = 10, HEAL_FAST_RANGE = 8, HEAL_AT = { tank: ['factory'], aa: ['factory'], arty: ['factory'], pioneer: ['factory'], plane: ['airfield', 'carrier'], fighter: ['airfield', 'carrier'], bomber: ['airfield'], drone: ['airfield', 'carrier'] };
const groundH = u => u.def.dom === 'ground' ? surfAt(u.pos.x, u.pos.z) : u.def.dom === 'sea' ? 0 : null;
function heightEdge(u, t) { const a = groundH(u), b = groundH(t); if (a === null || b === null) return 0; return a - b >= 0.5 ? 1 : b - a >= 0.5 ? -1 : 0; }
// Sehr hoch fliegende Ziele (Aufklärungsdrohne): Flak erreicht sie nur auf HIGH_RANGE der Reichweite und trifft um HIGH_ACC seltener
const HIGH_RANGE = 0.7, HIGH_ACC = 0.3;
const buff = (team, k) => cardMode && cards.buffOn(team, k); // Kurzzeit-Befehl im Kartenmodus aktiv?
// Konter-Garantie (v327): vernichteten Wert je Angreifer-Einheitentyp mitzählen (verlorene LP anteilig zu den Kosten des Opfers)
function noteHurt(v, s, hp0) { if (!cardMode || !s.by || allied(v.team, s.team)) return; const lost = Math.min(hp0, hp0 - v.hp); if (lost > 0) cards.noteDamage(v.team, s.by, lost / v.def.hp * (v.def.cost || 80), simTime); }
const baseRangeAgainst = (u, t) => t.def.dom === 'air' ? (u.def.rangeAir ?? u.def.range) : u.def.range;
const effRange = (u, t) => baseRangeAgainst(u, t) * (buff(u.team, 'range') ? 1.3 : 1) * (heightEdge(u, t) > 0 ? 1.25 : 1) * (t.def.high && u.def.dom !== 'air' && u.type !== 'sam' ? HIGH_RANGE : 1); // Jets und Raketen-Flak erreichen hoch fliegende Ziele voll
// Im Baubereich einer gegnerischen Basis kann man sich nicht eingraben (dort liegt man unter ihrem Feuer)
const underEnemyBase = u => units.some(b => b.alive && (b.type === 'hq' || (b.type === 'outpost' && b.built >= 1)) && !allied(b.team, u.team) && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.z) < ZONE);
const holdingRush = u => cardMode && cards.unitStance(u) === 'hold';
const entrenchTime = u => holdingRush(u) ? 2 : ENTRENCH_TIME;
const entrenched = u => u.def.dom === 'ground' && !u.afloat && !u.def.building && u.def.speed && (!holdingRush(u) || !u.moving) && (u.stillT || 0) >= entrenchTime(u) && !u.noDig;
const AFLOAT_DAMAGE = 1.6; /* im Boot (Übersetzen): ohne Panzerung und Deckung verwundbarer */
const defenseDamage = u => (buff(u.team, 'armor') ? 0.6 : 1) * (holdingRush(u) && entrenched(u) ? .7 : 1) * (u.afloat ? AFLOAT_DAMAGE : 1);
// Sammeln lässt nur kurze Gefechte nahe dem Sammelpunkt zu; Halten verfolgt am Boden/auf See niemanden.
function rushPursuitAllowed(u, target) {
  if (!cardMode) return true;
  const t = cards.state()?.teams[u.team], st = cards.unitStance(u);
  if (u.order) return true; // Turmbefehl: darf sich wehren und Ziele dort bekämpfen
  if (u.type === 'speedboat' && target.def.dom === 'air') return false; // leichte Flak feuert im Vorbeifahren, verfolgt keine Flugzeuge
  if (u.type === 'sniper') return false; // Feuerziel und defensive Bewegung getrennt halten
  if (u.type === 'cruiser') return false; // Feuerziel nie mit dem taktischen Seeweg verwechseln
  if (u.type === 'speedboat' && u.captureRig && u.captureRig.owner !== u.team && (st === 'advance' || st === 'assault')) return false; // schießt weiter, verlässt aber nicht seinen Eroberungsauftrag
  if (st !== 'hold' && st !== 'gather') return true;
  if (u.def.dom === 'air') {
    const at = cards.objFor(u) || u.anchor; return !at || Math.hypot(target.pos.x - at.x, target.pos.z - at.z) <= (st === 'hold' ? 12 : 14);
  }
  if (st === 'hold') return false;
  return hd(u, target) <= effRange(u, target) || (t.obj && Math.hypot(target.pos.x - t.obj.x, target.pos.z - t.obj.z) < 7 && hd(u, target) <= effRange(u, target) + 2);
}
// Trefferchance: Grundwert der Waffe, schlechter auf Distanz, gegen bewegte, kleine oder gedeckte Ziele, besser von oben und gegen große
function hitChance(u, t, key = u.type, range = baseRangeAgainst(u, t)) {
  let a = (ACC[key] ?? 0.8) - (cardMode ? weather.accPenalty(u) : 0); const k = hd(u, t) / Math.max(1, range); // Sturm: Flieger treffen schlechter
  a -= Math.max(0, k - 0.4) / 0.6 * 0.2;
  if (t.def.dom === 'air') { if (key !== 'aa' && key !== 'flak' && key !== 'hqflak' && key !== 'dflak' && key !== 'sam') a -= 0.15; } else if (t.moving) a -= 0.15;
  if (t.def.building) a += 0.2; else if (t.def.r >= 1.3) a += 0.15; else if (t.type === 'soldier') a -= 0.05;
  a += [-0.1, 0, 0.1][heightEdge(u, t) + 1];
  if (entrenched(t)) a -= holdingRush(t) ? 0.25 : 0.15; if (inCover(t)) a -= 0.25;
  if (key === 'fighter' || key === 'sam') a += { bomber: 0.3, drone: 0.2, plane: 0, fighter: -0.05 }[t.type] ?? 0; // Lenkraketen: träge Ziele leicht, wendige schwer
  if (buff(u.team, 'acc')) a += 0.25; if (buff(t.team, 'smoke')) a -= 0.25; if (zones.length) { if (inSmoke(t)) a -= 0.35; if (inSmoke(u)) a -= 0.15; } // Nebelwand
  if (t.def.high && u.def.dom !== 'air' && key !== 'sam') return Math.min(0.98, Math.max(0.08, a - HIGH_ACC));
  return Math.min(0.98, Math.max(0.15, a));
}
// w = Zweitwaffe (z. B. Flak des Hauptquartiers) mit eigenem Schlüssel für Schuss, Trefferchance und Schadenstabelle
function fire(u, t, w = null) {
  if (rushProtected(t) || (!w && !canHit(u,t)) || !shotClear(u,t,w)) return;
  const key = w ? w.key : u.type, base = w ? w.dmg : u.def.dmg;
  if (allied(u.team, ME) || u.shown || demo) sfxShot(w ? { type: key, pos: u.pos } : u); u.firedAt = performance.now(); u.shotT = simTime;
  const torp = key === 'sub', sp = SHOT[key] || SHOT.tank, from = u.pos.clone().setY(u.pos.y + (torp ? 0.08 : 0.35)), dist = hd(u, t), vis = allied(u.team, ME) || visibleAt(from);
  const hit = demo || rnd() < (torp ? (t.moving ? 0.5 : 0.95) : hitChance(u, t, key, w ? w.range : baseRangeAgainst(u, t))); // Torpedo: stehende Ziele fast sicher
  if (t.def.dom === 'air' && u.def.dom !== 'air') noteAA(t.team, u); // Leuchtspur verrät die Flugabwehr dem beschossenen Team
  if (torp) u.spotUntil = simTime + 7; // der Schuss verrät das U-Boot kurz // Schaden ausgleichen: im Schnitt so viel wie vorher
  const per = base / Math.max(0.45, (ACC[key] ?? 0.8) - 0.12) * DMG_SCALE; // Grundschaden je Treffer (für Splitter)
  const dmg = torp ? (hit ? t.def.hp * (t.def.hp >= 400 ? 0.55 : 1.3) : 0) : hit ? base / Math.max(0.45, (ACC[key] ?? 0.8) - 0.12) * (MULT[key]?.[t.type] ?? 1) * DMG_SCALE * [0.9, 1, 1.1][heightEdge(u, t) + 1] : 0;
  const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z, l = Math.hypot(dx, dz) || 1, dir = new THREE.Vector3(dx / l, 0, dz / l);
  for (let n = 0; n < sp.count; n++) {
    const m = new THREE.Mesh(shotGeo(key in SHOT ? key : 'tank'), shotMat(sp.color)); m.position.copy(from); m.visible = false; scene.add(m);
    const off = n ? new THREE.Vector3((Math.random() - 0.5) * 2 * sp.spread, (Math.random() - 0.5) * sp.spread, (Math.random() - 0.5) * 2 * sp.spread) : new THREE.Vector3();
    if (!hit) { const a = Math.random() * 6.283, r = 0.7 + t.def.r * 0.8 + Math.random() * 0.8; off.x += Math.cos(a) * r; off.z += Math.sin(a) * r; if (t.def.dom === 'air') off.y += (Math.random() - 0.3) * 1.2; else off.y -= 0.3; } // daneben
    shots.push({ m, from: from.clone(), dir, team: u.team, by: u.type, t: 0, delay: n * (sp.stagger || 0), started: false, vis, dur: sp.bombDrop ? Math.max(1.5, Math.hypot(dist, from.y - t.pos.y - 0.3) / sp.speed) : Math.max(0.15, dist / sp.speed), arc: sp.arc * Math.min(1, dist / 6), off, sp, target: t, dmg: n ? 0 : dmg, trailT: 0, side: Math.random() < 0.5 ? -1 : 1, splash: !n && sp.splash ? { key, per, r: sp.splash } : null });
  }
  if (w) { u.cd2 = w.cd * (0.8 + rnd() * 0.4) * (u.starved ? 2 : 1); return; }
  if (u.def.bombs) { u.ammo = (u.ammo ?? u.def.bombs) - 1; if (u.ammo < 1 || (cardMode && u.riskBomb)) { const risky = u.riskBomb; u.riskBomb = false; u.attack = null; returnToBase(u); if (u.team === ME) toast(risky ? 'Bomber: Bombe abgeworfen – Rückflug aus der Feuerzone' : `${u.def.name}: Bomben abgeworfen – fliegt zum Nachladen`); } }
  const su = SUPPLY[u.type]; if (su && !demo && !cardMode) { if (u.sup <= 0) u.dry = true; u.sup = Math.max(0, u.sup - su.shot * (u.def.mag ? u.def.cd : 1)); } // Dauerfeuer: Nachschub je Sekunde Feuer statt je Schuss
  u.cd = u.def.cd * (0.8 + rnd() * 0.4) * (buff(u.team, 'rapid') ? 0.6 : 1) * (u.starved ? 2 : 1) * (su && u.sup <= 0 ? 2.5 : 1); // ohne Treibstoff/Nachschub seltener
  const mg = u.def.mag; if (mg) { // Flak: Dauerfeuer aus dem Magazin (15 s Spielzeit), dann Nachladen; Pause ≥ Nachladezeit füllt das Magazin wieder
    if (simTime - (u.lastShot ?? -99) > mg.reload + 0.5) u.magLeft = mg.fire; u.lastShot = simTime; u.magLeft = (u.magLeft ?? mg.fire) - u.cd;
    if (u.magLeft <= 0) { u.cd = mg.reload; u.magLeft = mg.fire; u.reloadUntil = simTime + mg.reload; } }
}

// Artillerie: Granate auf einen Punkt; Splitter treffen jede Einheit und jedes Gebäude im Umkreis, auch eigene
function fireArty(u, x, z, w = null) { // w = Artilleriegeschütz eines Schiffs (Kreuzer `shell`), sonst die Landartillerie; Raketenwerfer: Salve aus mehreren Raketen
  const salvo = !w && u.def.salvo; if (salvo) { for (let i = 0; i < salvo; i++) fireShell(u, x, z, null, i * 0.14, i > 0); return; } fireShell(u, x, z, w, 0, false);
}
function fireShell(u, x, z, w, delay, quiet) {
  const key = !w && SHOT[u.type] && u.def.arty ? u.type : 'arty', sp = SHOT[key], from = u.pos.clone().setY(u.pos.y + 0.5), dist = Math.hypot(x - u.pos.x, z - u.pos.z), sc = (0.35 + dist * 0.045) * (u.def.salvo ? 2.2 : 1), a = rnd() * 6.283, r = Math.sqrt(rnd()) * sc;
  const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, pt = { pos: new THREE.Vector3(px, surfAt(px, pz), pz), alive: true, def: { dom: 'ground', r: 0.1 } };
  if (!quiet && (allied(u.team, ME) || u.shown || demo)) sfxShot(u); u.firedAt = performance.now(); u.shotT = simTime;
  const dx = px - u.pos.x, dz = pz - u.pos.z, l = Math.hypot(dx, dz) || 1, dir = new THREE.Vector3(dx / l, 0, dz / l), vis = allied(u.team, ME) || visibleAt(from);
  const m = new THREE.Mesh(shotGeo(key), shotMat(sp.color)); m.position.copy(from); m.visible = false; scene.add(m);
  shots.push({ m, from, dir, team: u.team, by: u.type, t: 0, delay, started: false, vis, dur: Math.max(0.8, dist / sp.speed), arc: sp.arc * Math.min(1, 0.4 + dist / 24), off: new THREE.Vector3(), sp, target: pt, dmg: 0, trailT: 0, splash: { key, per: (w || u.def).dmg * DMG_SCALE, r: sp.splash, ff: true } });
  if (quiet) return; const su = w ? SUPPLY[u.type] : SUPPLY[u.type] || SUPPLY.arty; if (!demo && !cardMode) { if (u.sup <= 0) u.dry = true; u.sup = Math.max(0, u.sup - su.shot); }
  const cdv = (w || u.def).cd * (0.9 + rnd() * 0.2) * (buff(u.team, 'rapid') ? 0.6 : 1) * (u.starved ? 2 : 1) * (u.sup <= 0 ? 2.5 : 1); if (w) u.cdB = cdv; else u.cd = cdv;
}
// Artillerie-Zielwahl: Bombardierungspunkt > befohlenes Ziel > nächster sichtbarer Feind (nie nahe eigener Truppen)
const artilleryTargetSafe = (u,x,z) => !units.some(o => o.alive && o !== u && allied(o.team,u.team) && o.def.dom !== 'air' && !stowed(o) && Math.hypot(o.pos.x-x,o.pos.z-z)<SHOT.arty.splash+o.def.r+0.5);
function artyStep(u, foes, w = null) {
  const d = w || u.def; u.artyAim = null; syncCross(u); if (u.built < 1 || u.off || u.upTo) return;
  let tx = null, tz = null, auto = false;
  if (u.bomb) { tx = u.bomb.x; tz = u.bomb.z; }
  else if (!autoCtl(u.team) && u.attack && u.attack.alive && seenBy(u, u.attack)) { tx = u.attack.pos.x; tz = u.attack.pos.z; }
  else { let bd = 1e9, bt = -1; for (const f of foes) if (f.alive && !stowed(f) && canHit(u, f) && seenBy(u, f)) { const dd = hd(u, f), k = u.defenseUnit?0:counterTier(u, f, w ? 'arty' : u.type); if (dd >= d.minRange && dd <= d.range && (!w || !cardMode || artilleryTargetSafe(u,f.pos.x,f.pos.z)) && (k > bt || (k === bt && dd < bd))) { bd = dd; bt = k; tx = f.pos.x; tz = f.pos.z; } } auto = tx !== null; }
  if (tx === null) return;
  const dist = Math.hypot(tx - u.pos.x, tz - u.pos.z); u.artyAim = { x: tx, z: tz };
  if (u.moving || dist > d.range || dist < d.minRange || (w ? u.cdB : u.cd) > 0) return;
  if (auto && units.some(o => o.alive && o !== u && allied(o.team, u.team) && o.def.dom !== 'air' && o.state !== 'cargo' && Math.hypot(o.pos.x - tx, o.pos.z - tz) < SHOT.arty.splash + o.def.r + 0.5)) return;
  fireArty(u, tx, tz, w);
  if (u.bomb && u.team === ME) marker({ x: tx, z: tz }, '#ff5a4a');
}

// Tauchfahrt: Ab- und Auftauchen dauert SUB_DIVE s, getaucht fährt das U-Boot mit SUB_DIVE_SPEED des Tempos und kann nicht schießen
const SUB_DIVE = 2.5, SUB_DIVE_SPEED = 0.55;
const subSpotted = u => simTime - (u.seenT ?? -99) < 0.8; // gerade von einem Gegner gesehen
// KI-U-Boote: tauchen, wenn sie entdeckt sind und nichts zum Versenken in Reichweite ist, bei wenig Leben oder ohne Torpedos; sonst auftauchen (mit 4 s Sperre gegen Flattern)
function subAuto(u, foes) {
  if (simTime - (u.diveSet ?? -99) < 4) return;
  const ammo = u.sup >= SUPPLY.sub.shot, prey = ammo && foes.some(f => f.alive && f.def.dom === 'sea' && !submerged(f) && !stowed(f) && seenBy(u, f) && hd(u, f) <= u.def.range + 1);
  const want = u.hp < u.def.hp * 0.35 || !ammo || (subSpotted(u) && !prey);
  if (want !== !!u.dive) { u.dive = want; u.diveSet = simTime; }
}
// Zielwertung der KI-Einheiten: nah, gut zu kontern (MULT), schon angeschlagen und Artillerie bevorzugt (kleiner = besser)
// Konter haben Vorrang vor neutralen oder schlechten Zielen, unabhängig von deren Entfernung.
function counterTier(u, f, key = u.type) {
  const m = MULT[key]?.[f.type] ?? 1;
  if ((key === 'aa' || key === 'flak' || key === 'sam' || key === 'hqflak' || key === 'dflak') && f.def.dom === 'air') return 10 + m;
  return m > 1 ? 2 + m : m === 1 ? 1 : 0;
}
function selectFireTarget(u, foes) {
  const d = u.def, ordered = u.attack, valid = f => f?.alive && !stowed(f) && canHit(u, f) && seenBy(u, f) && hd(u, f) >= (d.minRange || 0) && hd(u, f) <= effRange(u, f) && shotClear(u,f);
  if(u.jaboControlled){const run=u.jaboRun,f=run?.target;if(!valid(f))return null;if(run.phase==='sustain')return f;if(run.phase!=='strike')return null;const aim=Math.atan2(f.pos.x-u.pos.x,f.pos.z-u.pos.z);return Math.cos(aim-u.heading)>.35?f:null;}
  if(u.defenseUnit&&!d.bombs){let closest=null,dist=Infinity;for(const f of foes)if(valid(f)&&hd(u,f)<dist){closest=f;dist=hd(u,f);}return closest;}
  let best = valid(ordered) ? ordered : null;
  // Im Kommando bleiben explizite Spielerangriffe bindend; Bomber behalten ihren Anflug.
  if ((best && !autoCtl(u.team)) || (d.bombs && ordered)) return best;
  let tier = best ? counterTier(u, best) : -1, score = best ? focusScore(u, best, hd(u, best)) : Infinity;
  for (const f of foes) {
    if (!valid(f) || (d.bombs && f.type === 'soldier')) continue;
    const k = counterTier(u, f), sc = focusScore(u, f, hd(u, f));
    if (k > tier || (k === tier && best !== ordered && sc < score)) { best = f; tier = k; score = sc; }
  }
  return best;
}
function focusScore(u, f, dd) { const m = MULT[u.type]?.[f.type] ?? 1; return dd - 3 * (m - 1) - 3 * (1 - f.hp / f.def.hp) - (f.def.arty ? 4 : 0); }
// Rush: beschleunigter Nachschub im eigenen Hinterland, nicht beim Kampf oder Erobern.
function rushMarchFactor(u, foes, ownHq, tgt) {
  if (!cardMode || u.def.dom !== 'ground' || u.def.building || !u.def.speed || stowed(u) || u.board || !u.path?.length || tgt || u.attack || u.artyAim || u.bomb) return 1;
  if (simTime - Math.max(u.shotT ?? -99, u.hitAt ?? -99) < 5) return 1;
  // Nur sichtbare Gegner auswerten; der Bonus darf keine versteckten Gegner verraten.
  for (const f of foes) {
    if (!f.alive || stowed(f)) continue;
    const threat = Math.max(12, f.def.hits.includes('ground') ? f.def.range * 1.25 + 2 : 0,
      f.def.shell?.hits?.includes('ground') ? f.def.shell.range + 2 : 0);
    if (hd(u, f) <= threat && seenBy(u, f)) return 1;
  }
  // Landgebiet anhand des nächsten Land-Bohrturms bzw. HQs auf derselben Landfläche.
  // Neutrale und fremde Türme zählen gleichermaßen nicht als eigenes Gebiet.
  const k = tileAt(u.pos.x, u.pos.z), comp = compOf(k);
  if (comp < 0 || BRIDGE[k]) return 1;
  let best = 36, safe = false; // nicht unbeschränkt in unerschlossenes Land hinein beschleunigen
  if (ownHq && compOf(tileAt(ownHq.pos.x, ownHq.pos.z)) === comp && hd(u, ownHq) < best) { best = hd(u, ownHq); safe = true; }
  for (const d of derricks) {
    if (d.water || compOf(tileAt(d.pos.x, d.pos.z)) !== comp) continue;
    const dist = hd(u, d), own = allied(d.owner, u.team);
    if (!own && dist < 8) return 1; // normale Geschwindigkeit am Eroberungsziel
    if (dist < best) { best = dist; safe = own; }
    else if (dist === best && !own) safe = false;
  }
  if (!safe) return 1;
  return W >= 156 ? 2.5 : W >= 120 ? 2 : 1.5;
}
function updateUnits(dt, time) {
  const factions = new Set(units.map(u => u.team));
  const enemies = new Map([...factions].map(id => [id, units.filter(u => !allied(id, u.team) && !rushProtected(u))]));
  const bases = new Map(units.filter(u => u.type === 'hq' && u.alive).map(u => [u.team, u]));
  for (const u of units) {
    if (!u.alive) continue;
    u.marchK = 1; // abgeleitet pro Simulationsschritt, auch bei Stillstand und Verladung
    if (u.state === 'cargo') { if (u.carrier && u.carrier.alive) u.pos.copy(u.carrier.pos); continue; }
    const foes = enemies.get(u.team), d = u.def;
    // Angriffsziel aus der Sicht verloren (z. B. Drohne weg): Spieler-Einheiten ziehen zur letzten bekannten Stelle weiter und greifen wieder an, sobald sie es sehen
    if (u.attack && human(u.team) && !demo && !cardMode && u.attack.alive && !submerged(u.attack) && !seenBy(u, u.attack) && u.def.speed) {
      const t = u.attack; u.hunt = { ref: t, x: t.pos.x, z: t.pos.z }; u.attack = null;
      if (d.dom === 'air') { u.anchor.set(t.pos.x, 0, t.pos.z); u.anchorUnit = null; u.wps = []; } else { u.path = findPath(u, t.pos.x, t.pos.z); u.repath = 1e9; }
    }
    if (u.attack && (!u.attack.alive || rushProtected(u.attack) || !seenBy(u, u.attack) || submerged(u.attack))) { u.attack = null; u.path = null; }
    if (u.hunt) { const h = u.hunt;
      if (!h.ref.alive || rushProtected(h.ref) || u.bomb || u.board) u.hunt = null;
      else if (seenBy(u, h.ref) && canHit(u, h.ref)) { u.attack = h.ref; u.hunt = null; u.path = null; u.repath = 0; } // wieder in Sicht: Angriff fortsetzen
      else if (Math.hypot(u.pos.x - h.x, u.pos.z - h.z) < 2 || (d.dom !== 'air' && !(u.path && u.path.length))) u.hunt = null; // angekommen (oder kein Weg): Ziel aufgeben, in Reichweite feuert die Einheit selbst
    }
    const ownHq = bases.get(u.team), enemyHq = demo && foes.find(f => f.type === 'hq');
    const rushGround = cardMode && d.dom === 'ground' && !d.building;
    const holding = holdingRush(u);
    if (u.attack && !rushPursuitAllowed(u, u.attack)) { u.attack = null; if (!holding || !u.holdGoal) u.path = null; u.repath = 0; }
    const support = rushGround && defensiveFlak(u, cards.unitStance(u));
    if (support && u.attack) { u.attack = null; u.repath = 0; } // Feuerziel getrennt vom taktischen Marsch
    if (!defenseState() && !holding && !support && autoCtl(u.team) && d.range > 0 && d.dom !== 'air' && !d.building && !(rushGround && (d.arty || d.shell)) && !u.board && !u.retreat && (!u.attack || u.attack.type === 'hq') && (u.wave || !u.path)) {
      let best = null, bs = 1e9, bt = -1; for (const f of foes) if (f.alive && !f.def.building && !stowed(f) && canHit(u, f) && seenBy(u, f) && rushPursuitAllowed(u, f)) {
        const dd = hd(u, f), sc = focusScore(u, f, dd);
        const tier = counterTier(u, f);
        if (dd > Math.max(12, d.rangeAir && f.def.dom === 'air' ? effRange(u, f) : 12) || tier < bt || (tier === bt && sc >= bs)) continue;
        // Ein Gegner im Wasser oder am anderen Ufer darf einen Rush-Marsch nur unterbrechen, wenn er in Schussweite ist.
        if (rushGround && dd > effRange(u, f) && (u.repath > 0 || f.def.dom !== 'ground' || compOf(tileAt(u.pos.x, u.pos.z)) !== compOf(tileAt(f.pos.x, f.pos.z)))) continue;
        bs = sc; bt = tier; best = f;
      }
      if (best && best !== u.attack) { u.attack = best; u.repath = 0; }
      else if (!best && !u.attack && u.wave && enemyHq && demo) { u.attack = enemyHq; u.repath = 0; }
    }
    u.cd -= dt; u.repath -= dt;
    if (u.type === 'sub') { if (autoCtl(u.team)) subAuto(u, foes); const k = u.diveK ?? 0; u.diveK = u.dive ? Math.min(1, k + dt / SUB_DIVE) : Math.max(0, k - dt / SUB_DIVE); }
    if (u.board) { // zum Transportschiff laufen und einsteigen
      const t = u.board;
      if (!t.alive) u.board = null;
      else if (hd(u, t) <= t.def.r + 2.1) { if (cargoUse(t) + SLOT[u.type] <= CARGO) { loadUnit(u, t); if (u.team === ME) updateUi(); continue; } u.board = null; if (u.team === ME) toast('Transportschiff ist voll', 'error'); }
      else if (u.repath <= 0) {
        u.repath = 2;
        if (rushGround) {
          const path = findPath(u, t.pos.x, t.pos.z, u.pos.x, u.pos.z, null, t.def.r + 1.9);
          if (path?.length) u.path = path;
        } else {
          const p = findTile(t.pos.x, t.pos.z, k => tileOk(u, k), 6, false);
          if (!p) { if (!(t.path && t.path.length)) t.path = findPath(t, u.pos.x, u.pos.z); }
          else if (Math.hypot(p[0] - u.pos.x, p[1] - u.pos.z) > 0.6) u.path = findPath(u, p[0], p[1]);
          else if (!(t.path && t.path.length)) t.path = findPath(t, u.pos.x, u.pos.z); // am Ufer angekommen, Schiff kommt heran
        }
      }
    }
    if(u.type==='plane')u.jaboControlled=cardMode&&u.wave&&!demo&&!u.retreat;
    const tgt = d.range > 0 ? selectFireTarget(u, foes) : null;
    if (cardMode && !support && !u.afloat && tgt && rushPursuitAllowed(u, tgt) && u.attack && tgt !== u.attack && !d.bombs && counterTier(u, tgt) > counterTier(u, u.attack)) {
      u.attack = tgt; u.repath = 0; // im Rush auch die Verfolgung auf den besseren Konter umstellen
    }
    if (u.attack && stowed(u.attack)) u.attack = null;
    if (d.shell) { u.cdB = (u.cdB ?? 0) - dt; artyStep(u, foes, d.shell); }
    if (u.afloat) {} // im Boot: keine Schüsse
    else if (d.arty) artyStep(u, foes); else if (tgt && u.cd <= 0 && (d.dom !== 'air' || u.state === 'fly') && u.built >= 1 && !u.upTo && !u.off && !(u.type === 'sub' && (u.sup < SUPPLY.sub.shot || (u.diveK ?? 0) > 0.1)) && !(d.bombs && ((u.ammo ?? d.bombs) < 1 || hd(u, tgt) > 1.6))) fire(u, tgt); // Bomben erst fast senkrecht über dem Ziel
    if (d.aux && u.built >= 1 && !u.off && !u.afloat) { // Zweitwaffe (Flak am Hauptquartier)
      u.cd2 = (u.cd2 ?? 0) - dt;
      let best = null, bs = Infinity, bt = -1;
      for (const f of foes) if (f.alive && !stowed(f) && d.aux.hits.includes(domOf(f)) && !submerged(f) && seenBy(u, f)) {
        const dd = hd(u, f), k = counterTier(u, f, d.aux.key), score = dd - 3 * ((MULT[d.aux.key]?.[f.type] ?? 1) - 1);
        if (dd <= d.aux.range * (f.def.high ? HIGH_RANGE : 1) && shotClear(u,f,d.aux) && (k > bt || (k === bt && score < bs))) { bt = k; bs = score; best = f; }
      }
      u.auxTgt = best; if (best && u.cd2 <= 0) fire(u, best, d.aux); }
    if (u.tur2) { const t2 = u.auxTgt && u.auxTgt.alive ? u.auxTgt : null, want = t2 ? Math.atan2(t2.pos.x - u.pos.x, t2.pos.z - u.pos.z) - u.heading : u.tur2.rotation.y + dt * 0.4; u.tur2.rotation.y += angDiff(u.tur2.rotation.y, want) * Math.min(1, dt * 8); }
    if (u.type === 'speedboat' && u.tur?.userData.gun) { const gun = u.tur.userData.gun, pitch = tgt?.def.dom === 'air' ? -Math.atan2(tgt.pos.y - u.pos.y, Math.max(.1, hd(u, tgt))) : 0; gun.rotation.x += (pitch - gun.rotation.x) * Math.min(1, dt * 8); }
    if (u.tur) { const ap = d.arty ? u.artyAim : tgt && tgt.pos, want = ap ? Math.atan2(ap.x - u.pos.x, ap.z - u.pos.z) - u.heading : 0; u.tur.rotation.y += angDiff(u.tur.rotation.y, want) * Math.min(1, dt * 6); }
    if (updateAircraft(u, dt, foes, ownHq, enemyHq, demo)) continue;
    if (!d.speed) continue;
    if ((d.arty || d.shell) && u.bomb) {
      if (Math.hypot(u.bomb.x - u.pos.x, u.bomb.z - u.pos.z) <= (d.shell ? d.shell.range : d.range) * 0.95) { if (u.bomb.go) { u.path = null; u.bomb.go = false; } }
      else if (u.repath <= 0 && !(u.path && u.path.length)) { u.path = findPath(u, u.bomb.x, u.bomb.z); u.repath = 3; u.bomb.go = true; }
    }
    if (u.afloat && u.attack) u.attack = null; // im Boot nicht anhalten, um zu kämpfen: erst übersetzen
    if (u.attack) {
      if (rushGround) {
        if (hd(u, u.attack) <= effRange(u, u.attack) && shotClear(u,u.attack)) u.path = null;
        else if (u.repath <= 0) {
          const path = findPath(u, u.attack.pos.x, u.attack.pos.z, u.pos.x, u.pos.z, null, effRange(u, u.attack) * 0.9, (x,z)=>shotClear(u,u.attack,null,{x,z,y:surfAt(x,z)}));
          if (path?.length) u.path = path;
          else u.attack = null;
          u.repath = 1.2;
        }
      } else if (hd(u, u.attack) <= baseRangeAgainst(u, u.attack) * 0.85 && shotClear(u,u.attack)) u.path = null;
      else if (u.repath <= 0) { u.path = barrierHeights ? findPath(u, u.attack.pos.x, u.attack.pos.z,u.pos.x,u.pos.z,null,baseRangeAgainst(u,u.attack)*.85,(x,z)=>shotClear(u,u.attack,null,{x,z,y:surfAt(x,z)})) : findPath(u,u.attack.pos.x,u.attack.pos.z); u.repath = 1.2; }
    }
    u.moving = false;
    if (u.path && u.path.length) {
      if (d.dom === 'ground' && (u.blkT = (u.blkT || 0) - dt) <= 0) { u.blkT = 0.5; const nk = tileAt(u.path[0].x, u.path[0].y); if (nk >= 0 && !tileOk(u, nk) && nk !== tileAt(u.pos.x, u.pos.z)) { const g = u.path[u.path.length - 1]; u.path = findPath(u, g.x, g.y); if (!u.path || !u.path.length) u.path = [new THREE.Vector2(u.pos.x, u.pos.z)]; } }
      const wp = u.path[0], dx = wp.x - u.pos.x, dz = wp.y - u.pos.z, dist = Math.hypot(dx, dz);
      if (dist < (u.path.length === 1 ? 0.15 : 0.45)) u.path.shift();
      else { const ck = tileAt(u.pos.x, u.pos.z), roadSpeed = d.veh && typeof urban !== 'undefined' && urban?.road[ck] ? 1.2 : 1, inForest = cardMode && d.dom === 'ground' && d.veh && ck >= 0 && FOREST[ck] === 1; // Rush: Wald bremst Fahrzeuge dauerhaft, ohne Deckung zu zerstören
        u.marchK = rushGround && !u.afloat ? rushMarchFactor(u, foes, ownHq, tgt) : 1;
        const sp = SUPPLY[u.type], dry = sp && u.sup <= 0, step = Math.min(dist, d.speed * dt * Math.max(u.marchK, buff(u.team, 'speed') ? 1.5 : 1) * (u.starved ? 0.3 : 1) * (u.dive ? SUB_DIVE_SPEED : 1) * (dry ? (d.dom === 'sea' ? 0.3 : 0.4) : 1) * (inForest ? FOREST_VEHICLE_SPEED : 1) * (u.afloat ? boatSpeed(d) / d.speed : 1) * roadSpeed * (cardMode ? weather.speedK(u) : 1)); if (sp && !demo) u.sup = Math.max(0, u.sup - sp.move * dt); u.pos.x += dx / dist * step; u.pos.z += dz / dist * step; u.moving = true;
        if (inForest) u.stuckForest = true; // Auch beim Verlassen des Waldes langsamen Fortschritt berücksichtigen.
        u.heading += angDiff(u.heading, Math.atan2(dx, dz)) * Math.min(1, dt * (d.dom === 'sea' ? 2.5 : 9)); }
      // Feststecken: kaum Fortschritt -> neu planen, nahe am Ziel -> als angekommen werten
      if (dt > 0 && (u.stuckT = (u.stuckT || 0) + dt) > 1.2) {
        const moved = Math.hypot(u.pos.x - (u.lastX ?? u.pos.x + 1), u.pos.z - (u.lastZ ?? u.pos.z));
        const stuckFactor = u.stuckForest ? FOREST_VEHICLE_SPEED * (u.starved ? 0.3 : 1) * (SUPPLY[u.type] && u.sup <= 0 ? 0.4 : 1) : 1;
        if (moved < 0.3 * d.speed * stuckFactor && u.path && u.path.length) {
          const goal = u.path[u.path.length - 1]; u.stuck = (u.stuck || 0) + 1;
          if (u.stuck > 3 || Math.hypot(goal.x - u.pos.x, goal.y - u.pos.z) < 1.8) { u.path = null; u.stuck = 0; }
          else u.path = findPath(u, goal.x, goal.y);
        } else u.stuck = 0;
        u.stuckT = 0; u.stuckForest = false; u.lastX = u.pos.x; u.lastZ = u.pos.z;
      }
    }
    if (u.autoUnload && !(u.path && u.path.length)) { u.autoUnload = false; const n = unload(u), left = cargoOf(u).length; u.unloadedAt = simTime; if (u.team === ME) toast(n ? `${n} Einheiten entladen` + (left ? `, ${left} noch an Bord` : '') : 'Keine Küste in der Nähe – näher ans Ufer fahren', n ? null : 'error'); }
  }
  // Abstand halten, ohne in verbotene Kacheln zu schieben
  for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
    const a = units[i], b = units[j];
    if (!a.alive || !b.alive || a.def.dom !== b.def.dom || a.def.dom === 'air' || a.state === 'cargo' || b.state === 'cargo') continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, dist = Math.hypot(dx, dz) || 0.01, min = a.def.r + b.def.r;
    if (dist >= min) continue;
    const am = a.path && a.path.length, bm = b.path && b.path.length;
    let wa = a.def.speed ? (b.def.speed ? (am && !bm ? 0.2 : bm && !am ? 0.8 : 0.5) : 1) : 0;
    const push = min - dist, px = dx / dist * push, pz = dz / dist * push;
    for (const [u, sx] of [[a, -wa], [b, 1 - wa]]) { if (!u.def.speed || !sx) continue; const from = tileAt(u.pos.x, u.pos.z), to = tileAt(u.pos.x + px * sx, u.pos.z + pz * sx); if (to === from || (stepOk(u, from, to) && !(u.def.dom === 'ground' && !isWater(from) && isWater(to)))) { /* nie vom Ufer ins Wasser schieben */ u.pos.x += px * sx; u.pos.z += pz * sx; } }
  }
  for (const u of units) {
    if (!u.alive) continue;
    if (u.state === 'cargo') continue;
    if (u.sandbags) { u.stillT = u.moving ? 0 : (u.stillT || 0) + dt; if ((u.digT = (u.digT || 0) - dt) <= 0) { u.digT = 1; u.noDig = underEnemyBase(u); } u.sandbags.visible = entrenched(u); }
    if (u.def.dom === 'ground') { { const wet = cardMode && u.def.speed > 0 && isWater(tileAt(u.pos.x, u.pos.z)); u.wetT = wet === !!u.afloat ? 0 : (u.wetT || 0) + dt; if (u.wetT > (wet ? 0.4 : 0.2)) { setAfloat(u, wet); u.wetT = 0; } } /* kurzes Streifen der Küste löst kein Boot aus */ const ty = u.afloat ? 0.12 + Math.sin(time * 2.2 + u.pos.x) * 0.03 : surfAt(u.pos.x, u.pos.z); u.pos.y += (ty - u.pos.y) * Math.min(1, dt * 12); u.g.position.copy(u.pos); if (u.type === 'soldier' && u.moving) u.g.position.y += Math.abs(Math.sin(time * 12)) * 0.05; }
    else { if (u.def.dom === 'sea') u.pos.y = Math.sin(time * 1.6 + u.pos.x) * 0.04; u.g.position.copy(u.pos); if (u.type === 'sub') { const k = u.diveK ?? 0; u.g.position.y -= 0.34 * k; if (u.ring) u.ring.position.y = 0.04 + 0.34 * k; } }
    u.g.rotation.y = u.heading;
  }
  for (const s of shots) {
    if (s.delay > 0) { s.delay -= dt; if (s.delay > 0) continue; }
    if (!s.started) { s.started = true; if (s.vis && s.sp.flash) puff(tmp.copy(s.from).addScaledVector(s.dir, 0.5), '#fff2a0', s.sp.flash, 0.09); }
    s.t += dt / s.dur; const to = placeShot(s, Math.min(1, s.t));
    // Render-Interpolation darf die letzte echte Simulationsposition nicht überschreiben.
    const prev=s.travelPos || s.from, collision=barrierHit(prev,s.m.position);
    if(collision!==null){
      s.m.position.lerpVectors(prev,s.m.position,collision);
      if(allied(s.team,ME)||visibleAt(s.m.position)){impactFx(s.sp,s.m.position,false);boom(s.m.position,s.sp.boom,false);sfxHit(s.m.position,true);}
      scene.remove(s.m);s.done=true;continue;
    }
    if(s.travelPos)s.travelPos.copy(s.m.position);else s.travelPos=s.m.position.clone();
    s.m.visible = allied(s.team, ME) || visibleAt(s.m.position);
    if (s.m.visible && s.sp.trail && (s.trailT -= dt) <= 0) { s.trailT = s.sp.trail === 'smoke' ? 0.05 : 0.025; if (s.sp.trail === 'smoke') puff(s.m.position, '#8c8c90', 0.14, 0.6, 0.25, 0.9); else puff(s.m.position, '#ff9d3a', 0.05, 0.16); }
    if (s.t >= 1) { scene.remove(s.m); s.done = true;
      const onWater = s.target.def.dom === 'sea';
      if (s.sp.bombDrop && (s.m.visible || visibleAt(to))) bomberImpact(to, onWater);
      // Sprenggranate: Splitter treffen alle Gegner im Umkreis des Einschlags (halber Schaden), auch bei Fehlschuss
      if (s.splash && !demo) { const ff = s.splash.ff; for (const v of units) if (v.alive && !rushProtected(v) && v !== (s.dmg ? s.target : null) && (ff || !v.def.building) && v.def.dom !== 'air' && v.state !== 'cargo' && !stowed(v) && !submerged(v) && (ff || !allied(v.team, s.team))) {
        const dd = Math.hypot(v.pos.x - to.x, v.pos.z - to.z); if (dd >= s.splash.r + (ff && v.def.building ? v.def.r : 0) || barrierHit(raised(to,.15),raised(v.pos,.3))!==null) continue;
        v.lastBy = s.team; const hp0 = v.hp; v.hp -= defenseDamage(v) * s.splash.per * (MULT[s.splash.key]?.[v.type] ?? 1) * (ff ? Math.max(0.25, 1 - dd / s.splash.r * 0.75) : 0.5); noteHurt(v, s, hp0); v.hitAt = simTime; updateMembers(v); if (v.hp <= 0) kill(v); }
        if (ff && s.m.visible) { boom(to, s.sp.boom, false); sfxHit(to, true); }
        if (ff) for (const [cid, c] of Object.entries(controllers)) if (!allied(cid, s.team)) c.noteShell(to.x, to.z, s.dir.x, s.dir.z);
        if (!demo) damageBridges(to.x, to.z, s.splash.r, s.splash.per * (ff ? 1 : 0.5)); }
      if (!s.dmg || submerged(s.target)) { if (!s.sp.bombDrop && s.m.visible && s.target.alive) { impactFx(s.sp, to, onWater); if (s.sp.missBoom) boom(to, s.sp.missBoom, false); } continue; } // Rakete daneben: kleine Explosion // abgetaucht, bevor das Geschoss ankam
      if (s.target.alive) { if (!rushProtected(s.target) && !(demo && s.target.def.building)) { s.target.lastBy = s.team; const hp0 = s.target.hp; s.target.hp -= s.dmg * defenseDamage(s.target); noteHurt(s.target, s, hp0); s.target.hitAt = simTime; updateMembers(s.target); } if (!s.sp.bombDrop && visibleAt(to)) { boom(to, s.sp.boom, false); impactFx(s.sp, to, onWater); sfxHit(to, s.target.def.veh || s.target.def.dom !== 'ground' || s.target.def.building); } if (s.target.hp <= 0) kill(s.target); } }
  }
  shots = shots.filter(s => !s.done);
  updateWrecks(dt);
  units = units.filter(u => u.alive);
}

// ---------- Nebel des Krieges: Wolken über Unerforschtem, Gegner nur in Sichtweite ----------
const CS = 3; let CN = 1, explored = new Uint8Array(1), cloudFade = new Float32Array(1), cloudGone = new Uint8Array(1), fogFade = new Float32Array(1), visCell = new Uint8Array(1);
let clouds = null, fogClouds = null, cloudBase = [], fogBase = [];
const cloudGeo = new THREE.IcosahedronGeometry(1, 0), cloudMat = toon('#f4f7fb', { flatShading: true });
// Sichtnebel: graue, halbtransparente Wolken über Erkundetem, das gerade niemand sieht (eigene Ebene, nicht im Kanten-Pass)
const fogMat = toon('#b4bccb', { flatShading: true, transparent: true, opacity: 0.28, depthWrite: false });
function cloudMatrix(i, f) { const b = cloudBase[i]; m4.compose(vv.set(b.x, b.y + (1 - f) * 0.8, b.z), qq.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.rot), ss.set(b.sx * f, b.sy * f, b.sx * f)); clouds.setMatrixAt(i, m4); }
function fogMatrix(i, f) { const b = fogBase[i]; m4.compose(vv.set(b.x, b.y, b.z), qq.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.rot), ss.set(b.sx * f, b.sy * f, b.sx * f)); fogClouds.setMatrixAt(i, m4); }
function buildFog() {
  if (clouds) { scene.remove(clouds, fogClouds); clouds.dispose(); fogClouds.dispose(); }
  CN = N / CS; explored = new Uint8Array(N * N); cloudFade = new Float32Array(CN * CN).fill(1); cloudGone = new Uint8Array(CN * CN); fogFade = new Float32Array(CN * CN); visCell = new Uint8Array(CN * CN);
  clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, CN * CN * 2);
  fogClouds = new THREE.InstancedMesh(cloudGeo, fogMat, CN * CN * 2); fogClouds.layers.set(1); fogClouds.renderOrder = 2;
  cloudBase = []; for (let c = 0; c < CN * CN; c++) for (let p = 0; p < 2; p++) { const ci = c % CN, cj = (c / CN) | 0; cloudBase.push({ x: tc(ci * CS + 1) + (rnd() - 0.5) * 1.6, y: 4.6 + rnd() * 0.7, z: tc(cj * CS + 1) + (rnd() - 0.5) * 1.6, sx: 2.4 + rnd() * 0.6, sy: 0.9 + rnd() * 0.4, rot: rnd() * 6 }); }
  fogBase = cloudBase.map(b => ({ x: b.x + (rnd() - 0.5), y: 3.2 + rnd() * 0.6, z: b.z + (rnd() - 0.5), sx: b.sx + 0.4, sy: 0.6 + rnd() * 0.3, rot: b.rot + 1 }));
  for (let i = 0; i < cloudBase.length; i++) { cloudMatrix(i, 1); fogMatrix(i, 0); }
  for (let c = 0; c < CN * CN; c++) if (!inMap((c % CN) * CS + 1, ((c / CN) | 0) * CS + 1)) { cloudGone[c] = 1; cloudFade[c] = 0; cloudMatrix(c * 2, 0); cloudMatrix(c * 2 + 1, 0); }
  // Wolken werden nicht mehr gezeigt: Nebel liegt jetzt als Kachel-Textur direkt auf dem Boden (im Pixel-Shader)
  visTile = new Uint8Array(N * N); fogData = new Uint8Array(N * N * 4);
  if (fogTex) fogTex.dispose(); fogTex = new THREE.DataTexture(fogData, N, N); fogTex.minFilter = fogTex.magFilter = THREE.NearestFilter; fogTex.needsUpdate = true;
  post.uniforms.uFog.value = fogTex; post.uniforms.uMapN.value = N; post.uniforms.uHalfMap.value = HALF;
  // Nebelschwaden (Wetter): grobe Zellen à 2 Felder, linear gefiltert, damit die Ränder weich wirken
  MISTN = Math.ceil(N / MIST_CELL); mistData = new Uint8Array(MISTN * MISTN * 4);
  if (mistTex) mistTex.dispose(); mistTex = new THREE.DataTexture(mistData, MISTN, MISTN); mistTex.minFilter = mistTex.magFilter = THREE.LinearFilter; mistTex.needsUpdate = true;
  post.uniforms.uMist.value = mistTex; post.uniforms.uMistN.value = MISTN * MIST_CELL; post.uniforms.uMistOn.value = 0;
}
const MIST_CELL = 2; let MISTN = 1, mistData = new Uint8Array(4), mistTex = null, mistT = 0;
// Nebelschwaden in die Textur schreiben (5× pro Sekunde reicht, die Schwaden treiben langsam)
function updateMist(realDt) {
  const on = cardMode && mode === 'game' && !!mistTex && weather.veil(); post.uniforms.uMistOn.value = on ? 1 : 0; if (!on) return;
  const mc = weather.mistColor(); post.uniforms.uMistCol.value.set(mc[0], mc[1], mc[2]); // Nebel grau, Sand ocker
  if ((mistT -= realDt) > 0) return; mistT = 0.2;
  if (weather.fillMist(mistData, MISTN, MIST_CELL, HALF)) mistTex.needsUpdate = true;
}
let sightedGroups = new Set(), fogTex = null, fogData = new Uint8Array(4), visTile = new Uint8Array(1);
function resetFog() { buildFog(); sightedGroups = new Set(); }
function knownHQ(u) { return !allied(u.team, ME) && u.type === 'hq' && u.seen; }
let revealAll = false; // nach Spielende: ganze Karte ohne Nebel ansehen
// Versteckter Entwicklermodus (F9 oder 5× schnell auf die Versionsnummer tippen): 0 aus, 1 Karte für mich aufgedeckt, 2+ Sicht der jeweiligen KI (Nebel und Sichtbarkeit nach deren Wissen)
let devView = 0;
const devTeams = () => Object.keys(controllers);
function cycleDevView() {
  if (mode !== 'game' || demo) return; const n = devTeams().length; if (!n) return toast('Keine KI im Spiel', 'error');
  devView = (devView + 1) % (2 + n); revealAll = devView === 1; if (!revealAll && clouds) clouds.visible = fogClouds.visible = false;
  toast(devView === 0 ? 'Dev: normale Sicht' : devView === 1 ? 'Dev: Karte aufgedeckt (KI sieht nur ihr Wissen)' : `Dev: Sicht der KI (${devTeams()[devView - 2]})`); updateFog(true);
}
// Sicht: Spiellogik und Anzeige sind getrennt.
//  u.visNow = sieht der Spieler (Blau) die Einheit gerade wirklich? Daran hängen Zielwahl und Feuer der eigenen Truppen (seenBy).
//  u.shown  = wird die Einheit gerade angezeigt? Im Dev-Modus „aufgedeckt“ alles, in „Sicht der KI“ nach deren Wissen.
// Erkundung (explored) und Gedächtnis des Spielers laufen immer weiter, auch im Dev-Modus – sonst fehlt nach dem Laden das Erkundete.
function updateFog(instant) {
  if (instant) graphicsDirty = true;
  if (devView >= 2 + devTeams().length) { devView = 0; revealAll = false; }
  if (demo || mode !== 'game') { post.uniforms.uFogOn.value = 0; for (const u of units) { u.visNow = u.shown = true; u.g.visible = true; } return; }
  // 1) Spieler: Sinne, Erkundung, Kontakte – unabhängig von der Ansicht
  const memory = memories[players[ME].side], eyes = teamEyes(players[ME].side);
  senseTeam(players[ME].side, memory, eyes);
  const viewers = eyes.map(e => [e.pos.x, e.pos.z, e.range]);
  if (memory.omni) viewers.push([0, 0, N]);
  for (const [x, z, r] of viewers) {
    const ci = ti(x), cj = ti(z);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (di * di + dj * dj > r * r) continue; const a = ci + di, b = cj + dj; if (!inMap(a, b)) continue;
      const k = b * N + a; if (explored[k]) continue; explored[k] = 1;
      const c = ((b / CS) | 0) * CN + ((a / CS) | 0); if (!cloudGone[c]) { cloudGone[c] = 1; if (instant) { cloudFade[c] = 0; cloudMatrix(c * 2, 0); cloudMatrix(c * 2 + 1, 0); clouds.instanceMatrix.needsUpdate = true; } }
    }
  }
  let newContact = false;
  for (const u of units) {
    if (allied(u.team, ME)) { u.visNow = true; continue; }
    const vis = memory.visible.has(u); u.visNow = vis;
    if (vis && !u.seen) { u.seen = true; const group = u.team + '/' + u.group; if (!sightedGroups.has(group)) { sightedGroups.add(group); newContact = true; } }
  }
  // 2) Anzeige je nach Ansicht
  const aiId = devView >= 2 ? devTeams()[devView - 2] : null;
  if (revealAll || defenseState()) {
    if (clouds) clouds.visible = fogClouds.visible = false; post.uniforms.uFogOn.value = 0; visTile.fill(1);
    for (const u of units) { u.shown = !defenseHidden(u); u.g.visible = u.shown&&!stowed(u); }
    for (const d of derricks) { d.shownOwner = d.owner; d.flag.material.color.set(d.owner ? TEAM[d.owner].main : '#9aa1a8'); } // aufgedeckt: echte Besitzer
  } else {
    post.uniforms.uFogOn.value = 1;
    const vmem = aiId ? memories[players[aiId].side] : memory;
    let vview = viewers;
    if (aiId) { const ae = teamEyes(players[aiId].side); vview = ae.map(e => [e.pos.x, e.pos.z, e.range]); if (vmem.omni) vview.push([0, 0, N]); } // KI-Gedächtnis aktualisiert der Controller selbst
    visTile.fill(0);
    for (const [x, z, r] of vview) { const ci = ti(x), cj = ti(z); for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (di * di + dj * dj > r * r) continue; const a = ci + di, b = cj + dj; if (inMap(a, b)) visTile[b * N + a] = 1; } }
    for (let k = 0, o = 0; k < N * N; k++, o += 4) { fogData[o] = (aiId ? vmem.exploredAt[(((((k / N) | 0) + 0.5) / IC) | 0) * vmem.RC + ((((k % N) + 0.5) / IC) | 0)] >= 0 : explored[k]) ? 255 : 0; fogData[o + 1] = visTile[k] ? 255 : 0; }
    if (fogTex) fogTex.needsUpdate = true;
    for (const u of units) {
      if (aiId) { const own = allied(u.team, aiId) || allied(u.team, ME); u.shown = own || vmem.visible.has(u); u.g.visible = u.shown && !stowed(u); }
      else { u.shown = u.visNow; u.g.visible = allied(u.team, ME) ? !stowed(u) : u.visNow || knownHQ(u); }
    }
    for (const d of derricks) { const owner = vmem.towers.get(d) ?? null; d.shownOwner = owner; d.flag.material.color.set(owner ? TEAM[owner].main : '#9aa1a8'); } // nur bekannter Besitzer (Fahne und Pumpenarm)
  }
  if (newContact && !instant && !devView) autoPause('Feind gesichtet!', 'alarm');
}
function updateClouds(dt) {
  return; // Wolken-Nebel abgelöst durch Boden-Nebel im Shader
  let changed = false;
  for (let c = 0; c < CN * CN; c++) if (cloudGone[c] && cloudFade[c] > 0) { cloudFade[c] = Math.max(0, cloudFade[c] - dt * 1.2); cloudMatrix(c * 2, cloudFade[c]); cloudMatrix(c * 2 + 1, cloudFade[c]); changed = true; }
  if (changed) clouds.instanceMatrix.needsUpdate = true;
  let fc = false;
  for (let c = 0; c < CN * CN; c++) {
    const want = cloudGone[c] && cloudFade[c] < 0.3 && !visCell[c] && inMap((c % CN) * CS + 1, ((c / CN) | 0) * CS + 1) ? 1 : 0;
    if (fogFade[c] !== want) { fogFade[c] = want > fogFade[c] ? Math.min(1, fogFade[c] + dt * 1.5) : Math.max(0, fogFade[c] - dt * 2.5); fogMatrix(c * 2, fogFade[c]); fogMatrix(c * 2 + 1, fogFade[c]); fc = true; }
  }
  if (fc) fogClouds.instanceMatrix.needsUpdate = true;
}
// Walddeckung: Infanterie im Wald ist erst aus der Nähe zu erkennen
const COVER_SIGHT = 3.5;
// ---------- Vor- und Nachteile (Anzeige) ----------
// Liefert die gerade wirksamen Geländevorteile und Nachteile einer Einheit für Overlay-Symbole und Auswahlmenü.
// Höhe: die Spielregel vergleicht Schütze und Ziel (heightEdge); für die Anzeige zählt die Lage zum Umland (8 Punkte im Abstand 5), alle 0,5 s neu.
function reliefOf(u) {
  if (u.def.dom !== 'ground' || u.def.building) return 0;
  if (simTime - (u.reliefT ?? -9) < 0.5 && u.reliefAt && Math.hypot(u.reliefAt[0] - u.pos.x, u.reliefAt[1] - u.pos.z) < 0.3) return u.relief;
  const h = surfAt(u.pos.x, u.pos.z); let s = 0, n = 0;
  for (let a = 0; a < 8; a++) { const x = u.pos.x + Math.cos(a * 0.785) * 5, z = u.pos.z + Math.sin(a * 0.785) * 5; if (!inMap(x, z)) continue; s += Math.max(0, surfAt(x, z)); n++; }
  const d = n ? h - s / n : 0; u.relief = d >= 0.5 ? 1 : d <= -0.5 ? -1 : 0; u.reliefT = simTime; u.reliefAt = [u.pos.x, u.pos.z]; return u.relief;
}
const MOD_GLYPH = { cover: ['#####', '# # #', '# # #', ' ### ', '  #  '], march: ['  #  ', '   # ', '#####', '   # ', '  #  '], high: ['  #  ', ' ### ', '#####', '  #  ', '  #  '], low: ['  #  ', '  #  ', '#####', ' ### ', '  #  '], wood: [' ### ', '#####', '#####', ' ### ', '  #  '],
  dug: ['#####', '#####', '#####', ' ### ', '  #  '], nodig: ['#####', '#   #', '#   #', ' # # ', '  #  '], dry: ['  #  ', ' # # ', '#   #', '#   #', ' ### '],
  eye: ['     ', ' ### ', '# # #', ' ### ', '     '], hid: ['     ', '#   #', ' ### ', ' # # ', '     '], dive: ['# # #', ' # # ', '     ', '# # #', ' # # '] };
function modsOf(u) {
  const m = []; if (!u.alive || u.def.building || stowed(u)) return m;
  if (cardMode && allied(u.team, ME)) {
    const v = rushIndicatorState(u, simTime, defensiveFlak(u, cards.unitStance(u)));
    // Deckung zuerst, damit das Schild nicht seitlich springt, wenn das Marschsymbol hinzukommt.
    if (v.cover) m.push({ k: 'cover', info: true, name: 'Deckung', text: 'Flugabwehr hält sich hinter Panzern oder weicht gefährlichen Bodentruppen aus' });
    if (v.march > 1) m.push({ k: 'march', good: true, name: 'Marschtempo', text: `Sicheres Hinterland: ${Math.round(v.march * 100)} % Bewegungstempo` });
  }
  const r = reliefOf(u);
  if (r > 0) m.push({ k: 'high', good: true, name: 'Anhöhe', text: 'gegen tiefer stehende Gegner +25 % Reichweite, 10 % mehr Treffer und Schaden' });
  if (inCover(u)) m.push({ k: 'wood', good: true, name: urban?.cover[tileAt(u.pos.x,u.pos.z)] ? 'Stadtdeckung' : 'Wald', text: `Gegner treffen 25 % seltener, sichtbar erst aus ${COVER_SIGHT.toLocaleString('de-DE')} Feldern` });
  if (entrenched(u)) m.push({ k: 'dug', good: true, name: 'Verschanzt', text: holdingRush(u) ? 'Halten: 30 % weniger Schaden, Gegner treffen 25 Prozentpunkte seltener (nach 2 s Stillstand)' : 'Gegner treffen 15 Prozentpunkte seltener (nach 5 s Stillstand)' });
  if (r < 0) m.push({ k: 'low', good: false, name: 'Senke', text: 'höher stehende Gegner: +25 % Reichweite, 10 % mehr Treffer und Schaden' });
  if (u.def.dom === 'ground' && u.def.speed && u.noDig && (u.stillT || 0) >= entrenchTime(u)) m.push({ k: 'nodig', good: false, name: 'Kein Eingraben', text: 'im Baubereich einer gegnerischen Basis nicht möglich' });
  if (u.type === 'sub') {
    if (allied(u.team, ME)) m.push(subSpotted(u) ? { k: 'eye', good: false, name: 'Entdeckt', text: 'ein Gegner sieht das U-Boot gerade' + (submerged(u) ? ' (getaucht trotzdem nicht angreifbar)' : '') }
      : { k: 'hid', good: true, name: 'Unentdeckt', text: 'kein Gegner sieht das U-Boot (Flugzeuge, Drohnen, Schnellboote, Sonarbojen und eigene Torpedoschüsse decken es auf)' });
    if (u.dive) m.push({ k: 'dive', info: true, name: (u.diveK ?? 0) < 1 ? 'Taucht ab' : 'Tauchfahrt', text: `nicht angreifbar außer durch Seeminen, kann nicht schießen, ${Math.round(SUB_DIVE_SPEED * 100)} % Tempo` });
    else if ((u.diveK ?? 0) > 0) m.push({ k: 'dive', info: true, name: 'Taucht auf', text: 'gleich wieder feuerbereit' });
  }
  if (SUPPLY[u.type] && u.sup <= 0) m.push({ k: 'dry', good: false, name: 'Ohne Nachschub', text: `${u.def.dom === 'sea' ? '30' : '40'} % Tempo, lädt 2,5× langsamer nach; auffüllen an ${u.def.dom === 'sea' ? 'Werft oder eigener Bohrinsel' : 'HQ, Außenposten oder Fabrik'}` });
  return m;
}
const inCover = u => (['soldier','atinf','sniper'].includes(u.type)) && (FOREST[tileAt(u.pos.x, u.pos.z)] === 1 || (typeof urban !== 'undefined' && urban?.cover[tileAt(u.pos.x,u.pos.z)] === 1));
const seenBy = (u, f) => defenseState()?.phase==='battle' ? true : demo ? !(inCover(f) && hd(u, f) > COVER_SIGHT)
  : allied(u.team, ME) ? f.visNow : memories[players[u.team].side].visible.has(f);

// ---------- Mission: Bohrtürme, Öl, Nachschub, Wellen ----------
function freeSpot(x, z, type, maxR = 20, fallback = true, allowed = () => true) { const u = { type, def: TYPES[type] }, gap = u.def.dom === 'sea' ? 3 : 0.9; return findTile(x, z, k => tileOk(u, k) && allowed(k) && !units.some(o => o.def.dom === u.def.dom && Math.hypot(o.pos.x - tc(k % N), o.pos.z - tc((k / N) | 0)) < Math.max(gap, o.def.r + 0.5)), maxR, fallback); }
// ---------- Gebäude und Produktion ----------
let placing = null, rallyPlacing = null, bombPlacing = false, cmdFor = null;
// Werft: Richtung zum Wasser (dx, dz) – die Reihe direkt vor der Bauflächen-Kante und zwei Felder weiter müssen Wasser sein (Trockendock), sonst null
function yardDock(x, z) { let best = null, bs = 0;
  for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { let ok = true, sc = 0;
    for (let d = 2; d <= 4 && ok; d++) for (let l = -1; l <= 1; l++) { const k = tileAt(x + dx * d + dz * l, z + dz * d + dx * l), w = k >= 0 && TH[k] < 0 && !BRIDGE[k]; if (d <= 3 && !w) { ok = false; break; } if (w) sc += 1 + (WD[k] >= 2 ? 1 : 0); }
    if (ok && sc > bs) { bs = sc; best = [dx, dz]; } }
  return best; }
const yardHeading = d => Math.atan2(d[0], d[1]);
// Ausrichtung auch ohne volles Dock (Werften aus älteren Spielständen): Richtung mit dem nächsten Wasser entlang der Achse
function yardFace(x, z) { const d = yardDock(x, z); if (d) return d; let best = null, bd = Infinity;
  for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (let s = 2; s <= 10; s++) { let w = 0; for (let l = -1; l <= 1; l++) { const k = tileAt(x + dx * s + dz * l, z + dz * s + dx * l); if (k >= 0 && TH[k] < 0) w++; } if (w) { const sc = s - w * 0.1; if (sc < bd) { bd = sc; best = [dx, dz]; } break; } }
  return best; }
const nearSea = (x, z) => { for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) { const k = tileAt(x + di, z + dj); if (k >= 0 && TH[k] < 0 && WD[k] >= 2) return true; } return false; };
// Landzusammenhang (Bodentruppen, inkl. Brücken), neu berechnet nach jeder Geländeänderung
let landComp = null, landVer = 0, landCompVer = -1;
function compOf(k) {
  if (landCompVer !== landVer || !landComp || landComp.length !== N * N) { landCompVer = landVer; landComp = new Int32Array(N * N).fill(-1); let id = 0;
    for (let s = 0; s < N * N; s++) { if (landComp[s] >= 0 || !(TH[s] > 0 || BRIDGE[s]) || WALL[s] || urban?.blocked[s]) continue; const q = [s]; landComp[s] = id;
      for (let h = 0; h < q.length; h++) { const c = q[h], i = c % N, j = (c / N) | 0; for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = c + dj * N + di; if (landComp[n] < 0 && walkable(c, n)) { landComp[n] = id; q.push(n); } } }
      id++; } }
  return k >= 0 ? landComp[k] : -1;
}
function canPlace(team, type, x, z, bases) {
  const k = tileAt(x, z); if (k < 0 || TH[k] <= 0 || WALL[k]) return 'Nur auf festem Boden';
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const n = tileAt(x + di, z + dj); if (n >= 0 && FOREST[n]) return 'Im Wald kann nicht gebaut werden'; if(n>=0&&urban?.blocked[n])return 'Hier steht ein Gebäude'; }
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const n = tileAt(x + di, z + dj); if (n < 0 || TH[n] <= 0 || WALL[n] || Math.abs(TH[n] - TH[k]) > 1) return 'Zu uneben oder zu nah am Wasser'; }
  const anchors = bases || units.filter(u => u.team === team && (u.type === 'hq' || (u.type === 'outpost' && u.built >= 1)));
  if (type === 'supplypost') {
    if (!derricks.some(d => !d.water && d.owner === team && compOf(tileAt(d.pos.x, d.pos.z)) === compOf(k) && Math.hypot(d.pos.x - x, d.pos.z - z) <= 7)) return 'Nur innerhalb von 7 Feldern um einen eigenen Land-Bohrturm';
  } else if (type === 'outpost') {
    const ships = units.filter(u => u.team === team && u.alive && u.type === 'transport');
    const reachable = [...anchors, ...ships];
    if (!reachable.some(a => Math.hypot(a.pos.x - x, a.pos.z - z) <= REACH && (a.type === 'transport' ? nearSea(x, z) : compOf(tileAt(a.pos.x, a.pos.z)) === compOf(k)))) return 'Außenposten nur auf Land, das vom Stützpunkt aus erreichbar ist – oder per Transportschiff an der Küste';
    if (anchors.some(a => Math.hypot(a.pos.x - x, a.pos.z - z) < 6)) return 'Zu nah an einem anderen Stützpunkt';
  } else if (!anchors.some(a => Math.hypot(a.pos.x - x, a.pos.z - z) <= ZONE)) return 'Außerhalb des Baubereichs';
  const small = t => t === 'bunker' || t === 'cannon' || t === 'flak';
  if (units.some(u => u.def.building && Math.hypot(u.pos.x - x, u.pos.z - z) < (small(type) && small(u.type) ? 2 : small(type) || small(u.type) ? 2.6 : 3.2))) return 'Zu nah an einem Gebäude';
  if (derricks.some(d => Math.hypot(d.pos.x - x, d.pos.z - z) < 2.5)) return 'Zu nah am Bohrturm';
  if (type === 'yard' && (!nearSea(x, z) || !yardDock(x, z))) return 'Die Werft muss direkt ans Wasser (Platz für das Dock)';
  return null;
}
// Planieren: Gelände unter dem Gebäude (3×3) wird eingeebnet, Ränder laufen in Rampen aus (nie neue Klippen für Bodentruppen)
function levelTerrain(x, z) {
  const ci = ti(x), cj = ti(z), old = new Map(), mutable = k => TH[k] > 0 && !WALL[k] && !BLOCK[k] && !derricks.some(d => Math.abs(ti(d.pos.x) - (k % N)) <= 1 && Math.abs(ti(d.pos.z) - ((k / N) | 0)) <= 1);
  let sum = 0, cnt = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { sum += TH[(cj + dj) * N + ci + di]; cnt++; }
  const target = Math.max(0.5, Math.round(sum / cnt * 2) / 2), q = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = (cj + dj) * N + ci + di; if (TH[k] !== target) { old.set(k, TH[k]); TH[k] = target; } q.push(k); }
  for (let h = 0; h < q.length; h++) { const n = q[h], ni = n % N, nj = (n / N) | 0; if (Math.abs(ni - ci) > 8 || Math.abs(nj - cj) > 8) continue;
    for (const [di, dj] of N4) { const a = ni + di, b = nj + dj; if (!inMap(a, b)) continue; const k = b * N + a; if (q.includes(k) || !mutable(k)) continue;
      const wasN = old.has(n) ? old.get(n) : TH[n], wasOk = Math.abs(TH[k] - wasN) <= 0.5;
      if (wasOk && Math.abs(TH[k] - TH[n]) > 0.5) { if (!old.has(k)) old.set(k, TH[k]); TH[k] = Math.max(0.5, Math.min(TH[n] + 0.5, Math.max(TH[n] - 0.5, TH[k]))); q.push(k); } } }
  let changed = false; for (const [k, was] of old) if (TH[k] !== was) { terrainEdits.set(k, TH[k]); changed = true; }
  terrainFlat.push([ci - 1, cj - 1]); buildVH(); terrainDirty = true;
}
function placeBuilding(team, type, x, z) { if (!demo) { const s = stT(team); s.bldN++; s.builtV += TYPES[type].cost; } levelTerrain(x, z); const dk = type === 'yard' ? yardFace(x, z) : null, b = spawn(type, team, x, z, dk ? yardHeading(dk) : 0); b.built = 0; b.g.scale.y = 0.15; if (!allied(team, ME)) b.g.visible = false; return b; }
// Bebaubare Felder beim Platzieren blau umrandet markieren (eigene Ebene, ohne Kantenerkennung)
const placeGeo = new THREE.PlaneGeometry(0.9, 0.9); placeGeo.rotateX(-Math.PI / 2);
// Kachelrahmen mit hellem Rand und blauer Füllung: hebt sich von Gras, Sand und Fels ab
const placeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  x.fillStyle = 'rgba(40,190,255,0.5)'; x.fillRect(0, 0, 32, 32); x.strokeStyle = '#ffffff'; x.lineWidth = 4; x.strokeRect(2, 2, 28, 28);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; return t; })();
const placeMat = new THREE.MeshBasicMaterial({ map: placeTex, transparent: true, opacity: 0.85, depthWrite: false });
// Geisterbild des Gebäudes am Mauszeiger (nur mit Maus), grün = Bauplatz frei, rot = nicht möglich
let ghost = null, ghostType = null;
function dropGhost() { if (ghost) { scene.remove(ghost); ghost.traverse(o => { if (o.isMesh && o.material) o.material.dispose(); }); ghost = null; ghostType = null; } }
const pionGhost = { mine: null, trap: null };
function pionHover(t) {
  const m = pionMode && !pionMode.pending && (pionMode.m === 'mine' || pionMode.m === 'trap' || ((pionMode.m === 'bridge' || pionMode.m === 'canal') && pionMode.first != null)) ? pionMode.m : null;
  for (const [k, g] of Object.entries(pionGhost)) if (g && k !== m) g.visible = false;
  if (!m || !mouseIn || pts.size || $('cmd').matches(':hover')) { for (const g of Object.values(pionGhost)) if (g) g.visible = false; if (m === 'bridge' || m === 'canal') pionHoverLine = null; return; }
  const p = groundHit(mouseX, mouseY); if (!p) return; const k = tileAt(p.x, p.z); if (k < 0) return;
  if (m === 'bridge' || m === 'canal') { if (pionHoverLine === k) return; pionHoverLine = k; const keep = pionMark; pionMark = null;
    const pl = m === 'bridge' ? planBridge(pionMode.first, k) : planCanal(pionMode.first, k); if (pionPrev) { scene.remove(pionPrev); pionPrev = null; }
    if (!pl.err) { const g0 = pionMark; pionPreview(m, m === 'bridge' ? pl.water : pl.tiles, m === 'bridge' ? bridgeYs(pl) : null, true); } pionMark = keep; return; }
  let g = pionGhost[m]; if (!g) { g = m === 'mine' ? new THREE.Mesh(mineGeo, new THREE.MeshBasicMaterial({ color: '#9dff8a', transparent: true, opacity: 0.7 })) : placeTrap(ME, 0, 0).g; if (m === 'trap') { traps.pop(); g.traverse(o => { if (o.isMesh) { o.material = new THREE.MeshBasicMaterial({ color: '#9dff8a', transparent: true, opacity: 0.6 }); } }); } scene.add(g); pionGhost[m] = g; }
  const ok = m === 'mine' ? TH[k] > 0 && !WALL[k] && !BRIDGE[k] && explored[k] : TH[k] > 0 && !WALL[k] && !BLOCK[k] && !TRAP[k] && !BRIDGE[k] && !FOREST[k] && explored[k];
  const [x, z] = m === 'mine' ? [p.x, p.z] : tileXZ(k); g.visible = true; g.position.set(x, surfAt(x, z) + 0.04 + Math.sin(t * 5) * 0.03, z); g.scale.set(1, 1, 1);
  g.traverse(o => { if (o.isMesh) o.material.color.set(ok ? '#9dff8a' : '#ff6a5a'); });
}
let pionHoverLine = null;
// Aufträge des gewählten Pioniers anzeigen: Bäume zum Fällen, Räumbereiche, geplante Minen, Sperren, Kanal- und Brückenfelder
let jobOverlay = null, jobOvT = 0;
const ovMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
function updateJobOverlay(t) {
  if (t - jobOvT < 0.3) return; jobOvT = t;
  if (jobOverlay) { scene.remove(jobOverlay); jobOverlay.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); jobOverlay = null; }
  const ps = [...selected].filter(u => u.def.pion && u.team === ME && u.jobs && u.jobs.length); if (!ps.length) return;
  const g = new THREE.Group(), add = (geo, c, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, ovMat(c)); m.position.set(x, y, z); m.rotation.x = rx; m.renderOrder = 6; g.add(m); return m; };
  let n = 0;
  for (const u of ps) for (const j of u.jobs) {
    if (j.kind === 'cut') for (const k of rectTiles(j.r)) if (FOREST[k] && n++ < 300) { const [x, z] = tileXZ(k), y = surfAt(x, z) + 1.25; add(new THREE.BoxGeometry(0.5, 0.06, 0.1), '#ff9a3a', x, y, z).rotation.y = 0.785; add(new THREE.BoxGeometry(0.5, 0.06, 0.1), '#ff9a3a', x, y, z).rotation.y = -0.785; }
    if (j.kind === 'clear' || j.kind === 'dismantle' || j.kind === 'cut') { const x0 = j.r.i0 - HALF, x1 = j.r.i1 + 1 - HALF, z0 = j.r.j0 - HALF, z1 = j.r.j1 + 1 - HALF, y = surfAt((x0 + x1) / 2, (z0 + z1) / 2) + 0.08, c = j.kind === 'cut' ? '#ff9a3a' : j.kind === 'clear' ? '#ffe14d' : '#9fd3ff';
      for (const [cx, cz, w, d] of [[(x0 + x1) / 2, z0, x1 - x0, 0.06], [(x0 + x1) / 2, z1, x1 - x0, 0.06], [x0, (z0 + z1) / 2, 0.06, z1 - z0], [x1, (z0 + z1) / 2, 0.06, z1 - z0]]) add(new THREE.BoxGeometry(w, 0.04, d), c, cx, y, cz); }
    if (j.kind === 'mine' && !j.done) add(new THREE.RingGeometry(0.2, 0.3, 12), '#ff5a4a', j.x, surfAt(j.x, j.z) + 0.06, j.z, -Math.PI / 2);
    if (j.kind === 'trap' && !j.done) { const [x, z] = tileXZ(j.k); add(new THREE.BoxGeometry(0.8, 0.04, 0.8), '#ffd166', x, surfAt(x, z) + 0.06, z); }
    if (j.kind === 'canal') for (const k of j.tiles) if (TH[k] > 0 || WD[k] < 2) { const [x, z] = tileXZ(k); add(new THREE.BoxGeometry(0.9, 0.04, 0.9), '#58b0e3', x, Math.max(0.05, surfAt(x, z)) + 0.06, z); }
    if (j.kind === 'bridge' && j.b && !j.b.dead) for (let i = j.b.built; i < j.b.tiles.length; i++) { const [x, z] = tileXZ(j.b.tiles[i]); add(new THREE.BoxGeometry(0.9, 0.08, 0.9), j.b.ys[i] >= PION.clearance ? '#9dff8a' : '#ffd166', x, j.b.ys[i], z); }
  }
  scene.add(g); jobOverlay = g;
}
function updateGhost(t) {
  pionHover(t); updateJobOverlay(t); updateConfirm();
  if (!placing || !mouseIn || demo || menuOpen || pts.size || $('cmd').matches(':hover')) { if (ghost) ghost.visible = false; if (!placing) dropGhost(); return; }
  if (ghostType !== placing) {
    dropGhost(); ghost = MODELS[placing](ME).g; ghostType = placing;
    ghost.traverse(o => { o.layers.set(1); o.castShadow = o.receiveShadow = false; if (o.isMesh) { o.material = o.material.clone(); o.userData.base = o.material.color ? o.material.color.clone().multiplyScalar(0.45) : null; Object.assign(o.material, { transparent: true, opacity: 0.55, depthWrite: false }); o.renderOrder = 4; } });
    scene.add(ghost);
  }
  const p = groundHit(mouseX, mouseY); if (!p) { ghost.visible = false; return; }
  const x = tc(ti(p.x)), z = tc(ti(p.z)), ok = !canPlace(ME, placing, x, z);
  ghost.visible = true; ghost.scale.y = 1; ghost.position.set(x, surfAt(x, z) + 0.12 + Math.sin(t * 5) * 0.05, z); ghost.rotation.y = Math.PI / 2;
  const tint = ok ? 0x9dff8a : 0xff6a5a;
  ghost.traverse(o => { if (o.isMesh && o.userData.base) o.material.color.setHex(tint).multiplyScalar(0.55).add(o.userData.base); });
}
let placeMesh = null;
function refreshPlaceTiles() {
  if (placeMesh) { scene.remove(placeMesh); placeMesh.dispose(); placeMesh = null; }
  if (!placing) return;
  const R = placing === 'outpost' ? REACH : ZONE, seen = new Set(), list = [];
  for (const a of units) {
    if (a.team !== ME || !(a.type === 'hq' || (a.type === 'outpost' && a.built >= 1) || (placing === 'outpost' && a.type === 'transport' && a.alive))) continue;
    const ci = ti(a.pos.x), cj = ti(a.pos.z);
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = ci + di, j = cj + dj; if (!inMap(i, j)) continue; const k = j * N + i; if (seen.has(k)) continue; seen.add(k);
      if (!canPlace(ME, placing, tc(i), tc(j))) list.push([tc(i), tileTop(i, j), tc(j)]);
    }
  }
  placeMesh = new THREE.InstancedMesh(placeGeo, placeMat, Math.max(1, list.length)); placeMesh.layers.set(1); placeMesh.renderOrder = 3;
  list.forEach(([x, y, z], n) => { m4.makeTranslation(x, y + 0.04, z); placeMesh.setMatrixAt(n, m4); }); placeMesh.count = list.length;
  scene.add(placeMesh);
}
// ---------- Baumenü ----------
const BUILD_LIST = BUILD.hq; // später nach Kategorien unterteilbar
// Tooltip für Bau- und Rekrutierungsknöpfe: Beschreibung und Werte des Typs
const escAttr = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function tipFor(t) {
  const d = TYPES[t], st = [`Leben ${d.hp}`]; if (d.dmg) st.push(`Schaden ${d.dmg}`); if (d.range) st.push(`Reichweite ${d.range}`); if (d.speed) st.push(`Tempo ${d.speed}`); st.push(`Sicht ${SIGHT[t] || 6}`);
  return escAttr(`${d.name}: ${d.info}. ${st.join(' · ')}. Unterhalt ${UPKEEP[t] || 0} Öl/s · Bauzeit ${d.bt} s`);
}
// Kurznamen für die kompakten Kaufkacheln auf schmalen Schirmen (die Pixelschrift ist breit)
const SHORT = { plane: 'Jabo', fighter: 'Jet', bomber: 'Bomber', drone: 'Drohne', soldier: 'Infanterie', aa: 'Flak', arty: 'Artillerie', destroyer: 'Zerstörer', carrier: 'Träger', transport: 'Transport', speedboat: 'Schnellboot', salvage: 'Bergung', factory: 'Fabrik', outpost: 'Posten', cannon: 'Kanone', flak: 'Flak' };
const nameHtml = t => `<span class="nm">${TYPES[t].name}</span><span class="nm s">${SHORT[t] || TYPES[t].name}</span>`;
const qSmall = t => eco.oil < TYPES[t].cost ? `Zur Warteschlange hinzufügen · ${TYPES[t].cost} ${OIL}` : `${TYPES[t].cost} ${OIL} · −${UPKEEP[t]} ${OIL}/s · ${TYPES[t].bt} s`;
function renderBuild() { $('buildBtns').innerHTML = BUILD_LIST.map(t => `<button data-b="${t}" data-cost="${TYPES[t].cost}" data-tip="${tipFor(t)}"><img src="${thumb(t)}" alt="">${nameHtml(t)}<small class="full">${TYPES[t].cost} ${OIL} · −${UPKEEP[t]} ${OIL}/s · ${TYPES[t].bt} s</small><small class="cost">${TYPES[t].cost} ${OIL}</small></button>`).join(''); updateBuild(); }
function updateBuild() { if ($('build').hidden) return; for (const btn of $('buildBtns').querySelectorAll('button')) btn.disabled = eco.oil < TYPES[btn.dataset.b].cost; }
function toggleBuild(open = $('build').hidden) { $('build').hidden = !open; $('bBuild').setAttribute('aria-expanded', open); if (open) { if (!$('army').hidden) toggleArmy(false); if (placing) cancelPlace(); clearSel(); updateUi(); renderCmd(true); renderBuild(); } }
$('bBuild').addEventListener('click', () => toggleBuild());
$('bBuildClose').addEventListener('click', () => toggleBuild(false));
// ---------- Übersicht: alle eigenen Einheiten, Gebäude und Bohrtürme mit Filtern; Klick wählt aus und springt hin ----------
const army = { tab: 'units', types: new Set(), state: 'all', touchT: 0, t: 0 };
const ARMY_STATES = { units: [['all', 'Alle'], ['idle', 'Untätig'], ['hurt', 'Beschädigt'], ['starved', 'Ohne Treibstoff']], bld: [['all', 'Alle'], ['busy', 'Produziert'], ['idle', 'Leerlauf'], ['hurt', 'Beschädigt'], ['inactive', 'Aus / Mangel']], oil: [] };
const isIdle = u => !u.def.building && !u.attack && !(u.path && u.path.length) && !(u.wps && u.wps.length) && !u.op && !u.moving && (u.def.dom !== 'air' || u.state === 'parked' || u.state === 'fly');
function unitStatus(u) {
  if (u.off) return 'abgeschaltet'; if (u.starved) return 'ohne Treibstoff';
  if (u.def.building) return u.built < 1 ? `im Bau ${Math.floor(u.built * 100)} %` : u.upTo ? `Ausbau ${Math.floor(u.upT / TYPES[u.upTo].bt * 100)} %` : u.queue?.length ? `baut ${TYPES[u.queue[0]].name}${u.queue.length > 1 ? ` (+${u.queue.length - 1})` : ''}` : HANGAR[u.type] ? `Hangar ${hangarUse(u)}/${HANGAR[u.type]}` : PRODUCE[u.type] ? 'Leerlauf' : 'bereit';
  if (u.state === 'cargo') return 'an Bord'; if (u.def.dom === 'air' && u.state === 'parked') return u.fuel < u.def.fuel ? `tankt ${Math.floor(u.fuel / u.def.fuel * 100)} %` : 'im Hangar, bereit'; if (u.bingo && u.state !== 'fly') return 'fliegt zum Tanken';
  if (SUPPLY[u.type] && u.sup <= 0) return 'ohne Nachschub';
  return u.attack ? 'im Kampf' : u.path && u.path.length || u.moving ? 'unterwegs' : entrenched(u) ? 'verschanzt' : 'wartet';
}
function armyMatch(u) {
  const s = army.state;
  if (s === 'idle') return u.def.building ? u.built >= 1 && !inactive(u) && PRODUCE[u.type] && !u.queue.length : isIdle(u);
  if (s === 'hurt') return u.hp < u.def.hp * 0.999; if (s === 'starved') return u.starved; if (s === 'inactive') return inactive(u);
  if (s === 'busy') return u.queue && u.queue.length; return true;
}
function renderArmy() {
  if ($('army').hidden) return; army.t = 0;
  const eb = econ[ME], inc = eb?.income ?? eco.income, need = eb?.need ?? 0, bal = Math.round((inc - need) * 10) / 10, f = v => (Math.round(v * 10) / 10).toLocaleString('de-DE');
  $('armyBal').innerHTML = `${OIL} ${Math.floor(eco.oil)} · Einnahmen <span class="pos">+${f(inc)}</span> · Unterhalt <span class="neg">−${f(need)}</span> · Bilanz <span class="${bal < 0 ? 'neg' : 'pos'}">${bal >= 0 ? '+' : '−'}${f(Math.abs(bal))} ${OIL}/s</span>`;
  for (const b of document.querySelectorAll('.atabs button')) b.setAttribute('aria-selected', b.dataset.tab === army.tab);
  const list = $('armyList');
  if (army.tab === 'oil') {
    $('armyTypes').innerHTML = ''; $('armyState').innerHTML = '';
    const mine = derricks.filter(d => d.owner === ME), lost = derricks.filter(d => d.owner && d.owner !== ME && d.claim === ME);
    list.innerHTML = `<div class="agrp"><div class="agh"><b>Grundeinkommen</b><span class="inc">+1/s</span></div></div>` +
      `<div class="agrp"><div class="agh"><b>Eigene Bohrtürme ×${mine.length}</b><span class="inc">+${mine.length * 2}/s</span></div><div class="arows">${mine.map(d => `<button class="arow" data-goto="${d.pos.x},${d.pos.z}"><span>${d.water ? 'Bohrinsel' : 'Bohrturm'}</span><small>+2 ${OIL}/s${d.prog < 1 ? ' · wird erobert' : ''}</small></button>`).join('')}</div></div>` +
      `<div class="agrp"><div class="agh"><b>Freie oder fremde Bohrtürme ×${derricks.length - mine.length}</b><span>je +2/s möglich</span></div></div>`;
    return;
  }
  const bld = army.tab === 'bld', pool = units.filter(u => u.alive && u.team === ME && !!u.def.building === bld && (bld || u.state !== 'cargo' || true));
  const types = [...new Set(pool.map(u => u.type))];
  for (const t of [...army.types]) if (!types.includes(t)) army.types.delete(t);
  $('armyTypes').innerHTML = types.map(t => `<button data-ft="${t}" aria-pressed="${army.types.has(t)}"><img src="${thumb(t)}" alt="">${TYPES[t].name} ${pool.filter(u => u.type === t).length}</button>`).join('');
  $('armyState').innerHTML = ARMY_STATES[army.tab].map(([k, n]) => `<button data-fs="${k}" aria-pressed="${army.state === k}">${n}</button>`).join('');
  const shown = pool.filter(u => (!army.types.size || army.types.has(u.type)) && armyMatch(u));
  if (!shown.length) { list.innerHTML = `<div class="aempty">${pool.length ? 'Nichts passt zum Filter.' : bld ? 'Keine Gebäude.' : 'Keine Einheiten.'}</div>`; return; }
  list.innerHTML = types.filter(t => shown.some(u => u.type === t)).map(t => {
    const us = shown.filter(u => u.type === t), up = us.reduce((a, u) => a + upkeepOf(u), 0);
    return `<div class="agrp"><div class="agh"><img src="${thumb(t)}" alt=""><b>${TYPES[t].name} ×${us.length}</b>${up ? '<span class="up">−' + f(up) + '/s</span>' : '<span>kein Unterhalt</span>'}${bld ? '' : `<button data-all="${t}">Alle wählen</button>`}</div><div class="arows">${us.map((u, n) => {
      const hp = Math.max(0, u.hp / u.def.hp), i = units.indexOf(u);
      return `<button class="arow${u.starved ? ' bad' : ''}${u.off ? ' off' : ''}" data-u="${i}" aria-label="${TYPES[t].name} ${n + 1}, ${unitStatus(u)}"><img src="${thumb(t)}" alt=""><span class="an">${TYPES[t].name} ${n + 1}</span><small>${unitStatus(u)}</small><span class="hp" title="${Math.ceil(Math.max(0, u.hp))} / ${u.def.hp} LP"><i style="width:${Math.round(hp * 100)}%;background:${hp > 0.6 ? '#7cdc5a' : hp > 0.3 ? '#ffd23f' : '#ff5a4a'}"></i></span><span class="lp">${Math.ceil(Math.max(0, u.hp))} ${CROSS}</span><span class="au">${UPKEEP[t] ? '−' + f(upkeepOf(u)) + '/s' : ''}</span></button>`;
    }).join('')}</div></div>`;
  }).join('');
}
function toggleArmy(open = $('army').hidden) { $('army').hidden = !open; $('bArmy').setAttribute('aria-expanded', open); if (open) { toggleBuild(false); renderArmy(); } }
function jumpTo(x, z) { target.set(x, 0, z); }
$('bArmy').addEventListener('click', () => toggleArmy());
$('bArmyClose').addEventListener('click', () => toggleArmy(false));
$('army').addEventListener('pointerdown', e => { army.touchT = performance.now(); if (e.target === $('army')) toggleArmy(false); });
$('army').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tab) { army.tab = b.dataset.tab; army.types.clear(); army.state = 'all'; }
  else if (b.dataset.ft) { const t = b.dataset.ft; army.types.has(t) ? army.types.delete(t) : army.types.add(t); }
  else if (b.dataset.fs) army.state = b.dataset.fs;
  else if (b.dataset.goto) { const [x, z] = b.dataset.goto.split(',').map(Number); jumpTo(x, z); toggleArmy(false); return; }
  else if (b.dataset.u) { const u = units[+b.dataset.u]; if (u && u.alive) { clearSel(); setSelected(u, true); jumpTo(u.pos.x, u.pos.z); uiSfx('select'); updateUi(); } toggleArmy(false); return; }
  else if (b.dataset.all) { const us = units.filter(u => u.alive && u.team === ME && u.type === b.dataset.all && u.state !== 'cargo' && (!army.types.size || army.types.has(u.type)) && armyMatch(u)); clearSel(); for (const u of us) setSelected(u, true);
    if (us.length) { const c = us.reduce((a, u) => a.add(u.pos), new THREE.Vector3()).divideScalar(us.length); jumpTo(c.x, c.z); uiSfx('select'); } updateUi(); toggleArmy(false); return; }
  renderArmy();
});

$('buildBtns').addEventListener('click', e => { const btn = e.target.closest('button[data-b]'); if (btn && !btn.disabled) startPlace(btn.dataset.b); });
function startPlace(type) { if (cardMode) return; if (eco.oil < TYPES[type].cost) return toast('Nicht genug Öl', 'error'); toggleBuild(false); placing = type; toast(`${TYPES[type].name}: blaues Feld antippen`); renderCmd(true); refreshPlaceTiles(); }
function cancelPlace() { placing = null; dropGhost(); renderCmd(true); refreshPlaceTiles(); }
function placeAt(cx, cy) {
  const p = groundHit(cx, cy); if (!p) return;
  const x = tc(ti(p.x)), z = tc(ti(p.z)), why = canPlace(ME, placing, x, z);
  if (why) return toast(why, 'error');
  if (eco.oil < TYPES[placing].cost) { cancelPlace(); return toast('Nicht genug Öl', 'error'); }
  const b = unitById(command({ t: 'build', type: placing, x, z })); if (!b) return; marker(b.pos, '#7cdc5a'); uiSfx('place');
  placing = null; dropGhost(); refreshPlaceTiles(); clearSel(); setSelected(b, true); updateUi(); renderCmd(true);
}
// ---------- Hangar: Kapazität, Start, Landung ----------
const hangarUse = b => units.filter(p => p.alive && p.home === b && !p.def.hover).length + b.queue.filter(t => TYPES[t].dom === 'air').length;
const parkedAt = b => units.filter(p => p.alive && p.home === b && p.state === 'parked');
let planeSig = '', uidSeq = 0, demoArm = null, dismissArm = 0;
const hangarPlanes = b => units.filter(p => p.alive && p.home === b && p.def.dom === 'air').map(p => (p.uid ??= ++uidSeq, p));
const PLANE_STATE = { parked: 'im Hangar', takeoff: 'startet', rtb: 'fliegt zurück', final: 'im Landeanflug', roll: 'landet', fly: 'im Einsatz' };
function landPoint(h) { return h.type === 'carrier' ? [h.pos.x, 0.6, h.pos.z] : [h.pos.x - 1.0, surfAt(h.pos.x, h.pos.z) + 0.15, h.pos.z + 0.45]; }
// Landebahn: Aufsetzpunkt und Richtung (Flugplatz entlang +x, Träger entlang seines Kurses vom Heck zum Bug)
function runway(h) {
  if (h.type === 'carrier') { const dx = Math.sin(h.heading), dz = Math.cos(h.heading); return { x: h.pos.x - dx * 2.2, y: 0.6, z: h.pos.z - dz * 2.2, dx, dz }; }
  return { x: h.pos.x - 1.25, y: surfAt(h.pos.x, h.pos.z) + 0.15, z: h.pos.z + 0.45, dx: 1, dz: 0 };
}
function startTakeoff(u) {
  if (cardMode && weather.grounded(u)) return false; // Sturm: leichte Flieger bleiben am Boden
  if (u.starved && u.state === 'parked') return false;
  if (u.state === 'parked' && u.def.fuel && u.fuel < u.def.fuel * 0.5) return false; // erst halb voll tanken
  const h = u.home; if (!h || !h.alive) { u.state = 'fly'; return; }
  if (h.type === 'carrier') { u.heading = h.heading; u.pos.set(h.pos.x - Math.sin(h.heading) * 2, 0.6, h.pos.z - Math.cos(h.heading) * 2); }
  else { u.heading = Math.PI / 2; u.pos.set(h.pos.x - 1.1, surfAt(h.pos.x, h.pos.z) + 0.15, h.pos.z + 0.45); }
  u.baseY = u.pos.y; u.tT = 0; u.state = 'takeoff'; u.g.rotation.x = 0; u.bingo = false; return true;
}
// nächster eigener Landeplatz (Flugplatz oder Träger; Bomber nur Flugplatz) – im Rush ohne Platzgrenze
function nearHome(u) { let best = null, bd = 1e9; for (const o of units) { if (!o.alive || o.team !== u.team || !HANGAR[o.type] || o.built < 1 || (o.type === 'carrier' && u.def.bombs)) continue; const d = Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z); if (d < bd) { bd = d; best = o; } } return best; }
function returnToBase(u) { if (u.home && u.home.alive && u.state !== 'parked') { u.state = 'rtb'; u.attack = null; u.jaboRun=null;u.jaboWait=0; u.riskBomb = false; u.wps = []; } }
// Gedächtnis der Piloten je Team: gesehene Flugabwehr und Schützen, deren Leuchtspur sie getroffen hat
const aaMem = new Map();
function noteAA(team, f) { if (!cardMode || !f?.alive) return; let m = aaMem.get(team); if (!m) aaMem.set(team, m = new Map()); m.set(f, { x: f.pos.x, z: f.pos.z, t: simTime }); }
const AA_MEMORY = 90; // Spielsekunden (bei 1× drei Minuten)
const rushAirThreats = (u, foes, rtb) => {
  if (!cardMode || (!u.wave && !rtb)) return [];
  const threats = [], mem = aaMem.get(u.team);
  if (mem) for (const [f, m] of mem) if (!f.alive || simTime < m.t || simTime - m.t > AA_MEMORY) mem.delete(f);
  for (const f of foes) {
    if (!f.alive || stowed(f)) continue;
    const seen = seenBy(u, f), m = !seen && mem?.get(f);
    if (!seen && !m) continue; // kein Ausweichen vor unbekannten Gegnern
    const px = seen ? f.pos.x : m.x, pz = seen ? f.pos.z : m.z;
    const add = (range, type, weapon) => {
      if (!(range > 0) || f.built < 1 || f.off || (f.def.dom === 'air' && f.state !== 'fly')) return;
      const effective = type === f.type ? effRange(f,u) : range * (u.def.high ? HIGH_RANGE : 1);
      const acc = Math.min(.98, Math.max(.15, (ACC[type] ?? .8) + (type === 'sam' || type === 'fighter' ? .3 : 0) - (u.def.high && f.def.dom !== 'air' && type !== 'sam' ? HIGH_ACC : 0) + (buff(f.team,'acc') ? .25 : 0)));
      const dps = weapon.dmg / Math.max(.45,(ACC[type] ?? .8)-.12) * (MULT[type]?.[u.type] ?? 1) * DMG_SCALE * acc / Math.max(.1,weapon.cd * (buff(f.team,'rapid') ? .6 : 1));
      threats.push({ x: px, z: pz, r: effective + 2.5, fireRange: effective, dps });
      if (seen) noteAA(u.team, f);
    };
    if (f.type !== 'speedboat' && f.def.hits?.includes('air')) add(f.def.rangeAir ?? f.def.range, f.type, f.def);
    if (f.def.aux?.hits?.includes('air')) add(f.def.aux.range, f.def.aux.key, f.def.aux);
  }
  // Flakturm: bekannt, sobald das Team ihn mit gegnerischem Besitzer gesehen hat (Gedächtnis der Türme)
  const tw = memories[players[u.team]?.side]?.towers; for (const d of derricks) if (d.special === 'flak' && tw?.has(d)) { const ow = tw.get(d); if (ow && !allied(ow, u.team)) threats.push({ x: d.pos.x, z: d.pos.z, r: FLAK_TOWER.range + 2.5, fireRange: FLAK_TOWER.range, dps: TYPES.flak.dmg / Math.max(.45, (ACC.flak ?? .8) - .12) * (MULT.flak?.[u.type] ?? 1) * DMG_SCALE * (ACC.flak ?? .8) / TYPES.flak.cd }); }
  return threats;
};
const updateAircraft = createAircraftSystem({ THREE, angDiff, hd, landPoint, runway, returnToBase, tell: (...a) => tell(...a), isAI: team => autoCtl(team), seenBy, canHit, stowed, surfAt, counterTier, rushAirThreats, pursuitAllowed: rushPursuitAllowed,jaboActive:u=>cardMode&&u.wave });
function queueUnit(b, type) {
  if (TYPES[type].dom === 'air' && HANGAR[b.type] && hangarUse(b) >= HANGAR[b.type]) return b.team === ME ? toast(`Hangar voll (${HANGAR[b.type]} Plätze)`, 'error') : null;
  if (b.built < 1) return b.team === ME ? toast('Gebäude ist noch im Bau', 'error') : null;
  if (b.queue.length >= 5) return b.team === ME ? toast('Warteschlange voll', 'error') : null;
  const cost = TYPES[type].cost;
  if (human(b.team)) { const w = wallet(b.team); if (w.oil < cost) return tell(b.team, 'Nicht genug Öl', 'error'); w.oil -= cost; if (b.team === ME) uiSfx('queue'); } else { const wallet = controllers[b.team].state; if (wallet.oil < cost || !canKeep(b.team, type) || (wallet.navLock && !['destroyer', 'plane', 'fighter', 'cruiser', 'sub'].includes(type))) return; wallet.oil -= cost; }
  b.queue.push(type); if (b.team === ME) updateUi();
}
// Warteliste: Aufträge, die noch nicht bezahlt sind. Sie rücken nach, sobald Öl und Platz in der Warteschlange da sind
let waitList = [];
let waitEntries = [], waitKey = '';
// Anzeige: erst was gerade gebaut wird (mit Ladeanimation), dann die Warteschlangen der Gebäude, zuletzt die unbezahlte Warteliste
function waitItems() {
  const prod = [], rest = [];
  for (const b of units) if (b.alive && b.team === ME && b.queue.length) b.queue.forEach((type, i) => (i ? rest : prod).push({ kind: 'q', b, i, type }));
  return [...prod, ...rest, ...waitList.map((w, i) => ({ kind: 'w', b: w.b, i, type: w.type }))];
}
function renderWait() {
  const el = $('wait'); if (!el) return; waitEntries = waitItems(); el.hidden = !waitEntries.length;
  const key = waitEntries.map(w => w.kind + w.type + (w.i === 0 && w.kind === 'q' ? '*' : '')).join(',');
  if (key !== waitKey) {
    waitKey = key;
    el.innerHTML = waitEntries.map((w, k) => `<button data-k="${k}" class="${w.kind === 'q' && w.i === 0 ? 'next' : w.kind === 'w' ? 'wt' : ''}" title="${TYPES[w.type].name} · ${w.kind === 'w' ? 'wartet auf ' + TYPES[w.type].cost + ' Öl' : w.i === 0 ? 'wird gebaut' : 'in der Schlange'} (${w.b.def.name}) – klicken zum Entfernen" aria-label="${TYPES[w.type].name} entfernen"><img src="${thumb(w.type)}" alt=""><i></i></button>`).join('');
  }
  waitEntries.forEach((w, k) => { const bar = el.children[k]?.lastChild; if (bar) bar.style.height = w.kind === 'q' && w.i === 0 ? (100 - Math.min(100, w.b.prodT / TYPES[w.type].bt * 100)) + '%' : '0'; });
}
function enqueueOrWait(b, type) {
  const full = b.queue.length >= 5, cost = TYPES[type].cost;
  if (b.built < 1 || (TYPES[type].dom === 'air' && HANGAR[b.type] && hangarUse(b) >= HANGAR[b.type]) || (!full && !waitList.length && eco.oil >= cost)) return queueUnit(b, type);
  if (waitList.length >= 12) return toast('Warteliste voll', 'error');
  waitList.push({ b, type }); uiSfx('queue'); toast(`${TYPES[type].name} auf der Warteliste`); renderWait();
}
function updateWaitList() {
  let changed = false;
  for (let i = 0; i < waitList.length;) {
    const w = waitList[i];
    if (!w.b.alive) { waitList.splice(i, 1); changed = true; continue; }
    if (w.b.queue.length >= 5 || (TYPES[w.type].dom === 'air' && HANGAR[w.b.type] && hangarUse(w.b) >= HANGAR[w.b.type])) { i++; continue; }
    if (eco.oil < TYPES[w.type].cost) break; // der Reihe nach: erst der vordere Auftrag
    waitList.splice(i, 1); queueUnit(w.b, w.type); changed = true;
  }
  if (changed) renderWait();
}
function produce(b, type) {
  const def = TYPES[type];
  const dock = def.dom === 'sea' && b.type === 'yard' ? [Math.round(Math.sin(b.heading)) * 4, Math.round(Math.cos(b.heading)) * 4] : [0, 0]; // Schiffe laufen aus dem Dock aus
  const p = def.dom === 'air' ? [b.pos.x, b.pos.z] : freeSpot(b.pos.x + dock[0], b.pos.z + dock[1] + (def.dom === 'ground' ? 2 : 0), type, def.dom === 'sea' ? 12 : 8, false);
  if (!p) return null;
  const u = spawn(type, b.team, p[0], p[1]); if (!demo) { const s = stT(b.team); s.builtN++; s.builtV += def.cost; } if (!allied(b.team, ME)) u.g.visible = false; if (b.team === ME) uiSfx('ready');
  if (def.dom === 'air') { if (b.type === 'carrier') u.anchorUnit = b; else u.anchor.set(b.pos.x, 0, b.pos.z); if (HANGAR[b.type]) { u.home = b; u.state = 'parked'; if (b.team === ME) toast(`${def.name} im Hangar bereit – „Starten“ am ${b.type === 'carrier' ? 'Träger' : 'Flugplatz'}`); } }
  if (b.rally) { if (def.dom === 'air') { u.anchor.copy(b.rally); u.anchorUnit = null; } else u.path = findPath(u, b.rally.x, b.rally.z); }
  else if (!demo && !human(b.team) && def.dom !== 'air' && type !== 'transport' && !def.pion && rnd() < (econ[b.team] && econ[b.team].income - econ[b.team].need < 1.5 ? 1 : AI_LEVELS[players[b.team].level].capture)) { // Nächsten passenden Bohrturm anlaufen
    const mem = memories[players[b.team].side], bases = [...mem.seen.values()].filter(m => m.type === 'hq' && !allied(m.team, b.team));
    let best = null, bd = 1e9; for (const d of derricks) if (mem.towers.has(d) && !!d.water === (def.dom === 'sea') && !allied(b.team, mem.towers.get(d)) && !(d.site >= 0 && mem.towers.get(d)) && !bases.some(m => Math.hypot(m.x - d.pos.x, m.z - d.pos.z) < 13)) { /* nicht allein unter die Kanone einer Basis */ const dd = Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z); if (dd < bd) { bd = dd; best = d; } }
    if (best) { u.path = findPath(u, best.pos.x, best.pos.z); u.capt = best; }
  }
  return u;
}
// Treibstoff der Jets: leert sich im Flug, rechtzeitig zurück zum Hangar (direkter Weg), dort volltanken; ohne Hangar Absturz bei leerem Tank
function updateFuel(dt) {
  // Nachschub für Panzer (an HQ, Außenposten, Fabrik) und Schiffe (an Werft oder eigener Bohrinsel)
  const depots = units.filter(b => b.alive && b.built >= 1 && !inactive(b) && (b.type === 'hq' || b.type === 'outpost' || b.type === 'factory' || b.type === 'yard'));
  for (const u of units) {
    const sp = SUPPLY[u.type]; if (!u.alive || !sp || u.state === 'cargo') continue;
    const sea = u.def.dom === 'sea', near = sea ? depots.some(b => b.type === 'yard' && allied(b.team, u.team) && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.z) < 9) || derricks.some(d => d.water && d.owner && allied(d.owner, u.team) && Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z) < 6)
      : depots.some(b => b.type !== 'yard' && allied(b.team, u.team) && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.z) < 9);
    if (near && u.sup < sp.sup) { u.sup = Math.min(sp.sup, u.sup + (sea ? 25 : 12) * dt); u.resupply = false; }
    if (u.sup <= 0 && !u.dryMsg) { u.dryMsg = true; if (u.team === ME && simTime > (updateFuel.msgT || 0)) { updateFuel.msgT = simTime + 20; toast(`${u.def.name} ohne Nachschub – zurück zu ${sea ? 'Werft oder Bohrinsel' : 'Basis oder Außenposten'}`, 'error'); } }
    if (u.sup > sp.sup * 0.3) u.dryMsg = false;
  }
  for (const u of units) {
    if (!u.alive || !u.def.fuel) continue; const max = u.def.fuel;
    if (u.state === 'parked' && u.def.bombs && !u.starved) u.ammo = Math.min(u.def.bombs, (u.ammo ?? u.def.bombs) + dt / 4); // Bomben nachladen (4 s je Bombe)
    if (u.state === 'parked') { if (!u.starved && u.fuel < max) { u.fuel = Math.min(max, u.fuel + max / 8 * dt); if (u.fuel >= max && u.team === ME && u.bingoMsg) { u.bingoMsg = false; toast(`${u.def.name} vollgetankt`); } } continue; }
    if (u.state === 'cargo') continue;
    u.fuel = Math.max(0, u.fuel - dt);
    if (cardMode && u.state === 'fly') { const h = nearHome(u); if (h) u.home = h; } // Rush: immer zum nächsten Flugplatz bzw. Träger zurück (keine Platzgrenze)
    if (!u.home || !u.home.alive) { u.home = units.find(o => o.alive && o.team === u.team && HANGAR[o.type] && o.built >= 1 && hangarUse(o) < HANGAR[o.type]) || null; if (u.home && u.bingo) returnToBase(u); }
    if (u.state === 'fly' && u.home && u.home.alive) {
      const rw = runway(u.home), back = Math.hypot(rw.x - rw.dx * 12 - u.pos.x, rw.z - rw.dz * 12 - u.pos.z) / u.def.speed + 12 / (u.def.speed * 0.6) + 9;
      if (u.fuel <= back) { u.bingo = true; returnToBase(u); if (u.team === ME && !u.bingoMsg) { u.bingoMsg = true; toast(`${u.def.name} fliegt zum Tanken`); } }
    }
    if (u.fuel <= 0 && (u.state === 'fly' || !u.home || !u.home.alive)) { if (u.team === ME) autoPause(`${u.def.name} ohne Treibstoff abgestürzt`, 'lost'); kill(u); }
  }
}
function updateHealing(dt) {
  const anchors = units.filter(a => a.alive && !inactive(a) && (a.type === 'hq' || (a.type === 'outpost' && a.built >= 1)));
  for (const u of units) {
    if ((defenseState()&&u.type==='hq') || !u.alive || (u.def.building && inactive(u)) || u.hp >= u.def.hp || u.built < 1 || simTime - (u.hitAt ?? -99) < 4) continue;
    // Heilung: in Reichweite von HQ/Außenposten langsam (1,5 %/s), am passenden Gebäude dreimal so schnell: Fahrzeuge in der Fabrik, Schiffe in der Werft, Jets am Flugplatz oder Träger
    const home = HEAL_AT[u.type] || (u.def.dom === 'sea' ? ['yard'] : null), fast = home && !u.def.building && units.some(a => a.alive && a.team === u.team && home.includes(a.type) && a.built >= 1 && !inactive(a) && Math.hypot(a.pos.x - u.pos.x, a.pos.z - u.pos.z) <= HEAL_FAST_RANGE);
    if (!fast && !anchors.some(a => a.team === u.team && Math.hypot(a.pos.x - u.pos.x, a.pos.z - u.pos.z) <= HEAL_RANGE)) continue;
    u.hp = Math.min(u.def.hp, u.hp + u.def.hp * (fast ? 0.045 : 0.015) * dt); updateMembers(u); u.healing = simTime;
  }
}
// ---------- Pionier: Reparatur, Räumen, Abholzen, Minen, Panzersperren, Brücken, Kanäle ----------
let buoys = [], bridges = [], mines = [], traps = [], canalTiles = [], forestCut = [], bridgeSeq = 0;
const effH = k => BRIDGE[k] ? BH[k] : TH[k];
const tileXZ = k => [tc(k % N), tc((k / N) | 0)];
const mineGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.06, 8), trapGeo = new THREE.BoxGeometry(0.12, 0.42, 0.12);
// Wracks, die liegen bleiben (Fahrzeuge, Schiffe im Flachen), können geräumt werden
const clearable = w => !w.done && (w.kind === 'tank' || (w.kind === 'ship' && w.shallow && w.t > 6));
function teamCount(list, team) { return list.filter(o => !o.dead && o.team === team).length; }
// Stellplatz für den Pionier neben einem Arbeitsfeld (Weg muss erreichbar sein)
function reachNear(u, x, z, r = 1.6) {
  const p = findPath(u, x, z); const e = p && p.length ? p[p.length - 1] : { x: u.pos.x, y: u.pos.z };
  return Math.hypot(e.x - x, e.y - z) <= r ? p : null;
}
// ---- Minen ----
function placeMine(team, x, z, sea = false, cardPlaced = false) {
  const g = new THREE.Mesh(mineGeo, new THREE.MeshBasicMaterial({ color: sea ? '#2f3b45' : '#3a3d33' })); g.position.set(x, sea ? 0.05 : surfAt(x, z) + 0.03, z); if (sea) g.scale.set(1.3, 2, 1.3); scene.add(g);
  g.visible=allied(team,ME);const m = { x, z, team, g, sea, cardPlaced, seen: new Set([players[team]?.side]) }; mines.push(m); return m;
}
// ---- Sonarbojen: vom Bergungsschiff gelegt, decken U-Boote in der Nähe auf, Gegner können sie finden und zerstören ----
const buoyGeo = new THREE.CylinderGeometry(0.07, 0.1, 0.34, 8);
function placeBuoy(team, x, z) {
  const g = new THREE.Group(), body = new THREE.Mesh(buoyGeo, new THREE.MeshBasicMaterial({ color: '#ffb02e' })), top = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff5a4a' }));
  body.position.y = 0.12; top.position.y = 0.34; g.add(body, top); g.position.set(x, 0.05, z); scene.add(g);
  const b = { x, z, team, g, hp: PION.buoyHp, seen: new Set([players[team]?.side]) }; buoys.push(b); return b;
}
const buoyAt = (b, f, r) => Math.hypot(f.pos.x - b.x, f.pos.z - b.z) < r;
function updateBuoys(dt) {
  for (const b of [...buoys]) {
    const side = players[b.team]?.side;
    for (const u of units) if (u.alive && players[u.team] && players[u.team].side !== side && u.def.dom !== 'building' && !u.def.building && u.state !== 'cargo' && buoyAt(b, u, u.def.dom === 'air' ? 4 : 3.2)) {
      b.seen.add(players[u.team].side);
      // bewaffnete Schiffe und Flugzeuge in der Nähe zerstören die entdeckte Boje
      if (u.type === 'destroyer' || u.type === 'speedboat' || u.type === 'cruiser' || (u.def.dom === 'air' && u.def.range > 0)) b.hp -= PION.buoyHit * dt;
    }
    if (b.hp <= 0) { const p = new THREE.Vector3(b.x, 0.2, b.z); if (allied(b.team, ME) || visibleAt(p)) { boom(p, 0.5, true); sfxBoom(p, 0.5); } if (b.team === ME) toast('Sonarboje zerstört', 'error'); scene.remove(b.g); buoys = buoys.filter(o => o !== b); continue; }
    b.g.visible = !!players[ME] && b.seen.has(players[ME].side) && (allied(b.team, ME) || visibleAt(b) || revealAll);
    b.g.position.y = 0.05 + Math.sin(simTime * 2 + b.x) * 0.02;
  }
}
function removeMine(m) { m.dead = true; scene.remove(m.g); mines = mines.filter(o => o !== m); }
function updateMines() {
  for (const m of [...mines]) {
    const side = players[m.team]?.side;
    // Pioniere entdecken Minen in ihrer Nähe
    for (const u of units) if (u.alive && (u.def.pion||cardMode&&u.type==='engtank') && players[u.team] && players[u.team].side !== side && Math.hypot(u.pos.x - m.x, u.pos.z - m.z) < 4) m.seen.add(players[u.team].side);
    const v = units.find(u => u.alive && u.def.dom === (m.sea ? 'sea' : 'ground') && !u.def.building && !u.def.pion && !(cardMode&&u.type==='engtank') && u.state !== 'cargo' && !allied(u.team, m.team) && Math.hypot(u.pos.x - m.x, u.pos.z - m.z) < (m.sea ? 0.9 : 0.55));
    if (v) { const p = new THREE.Vector3(m.x, surfAt(m.x, m.z), m.z); if (allied(m.team, ME) || visibleAt(p)) { boom(p.setY(p.y + 0.2), 0.9, true); sfxBoom(p, 0.9); }
      // Seemine versenkt das auslösende Schiff sofort, Schiffe daneben nehmen Splitterschaden
      for (const o of units) if (o.alive && o.def.dom === (m.sea ? 'sea' : 'ground') && !o.def.building && o.state !== 'cargo' && (!m.cardPlaced||!allied(o.team,m.team)) && Math.hypot(o.pos.x - m.x, o.pos.z - m.z) < (m.sea ? 1.6 : 1.2)) { o.lastBy = m.team; o.hp -= m.sea && o === v ? (m.cardPlaced?180:o.def.hp * 2) : PION.mineDmg * (o.def.veh || m.sea ? 1 : 0.5) * (o === v ? 1 : 0.4); o.hitAt = simTime; updateMembers(o); if (o.hp <= 0) kill(o); }
      if (controllers[v.team]) controllers[v.team].noteShell(m.x, m.z);
      removeMine(m); continue; }
    m.g.visible = !!players[ME] && m.seen.has(players[ME].side) && (allied(m.team, ME) || visibleAt(m) || revealAll);
    if (m.g.visible) m.g.material.color.set(allied(m.team, ME) ? '#3a3d33' : '#a33a2a');
  }
}
// ---- Panzersperren: sperren Fahrzeuge, Infanterie kommt durch ----
function placeTrap(team, k, built = 0, cardPlaced = false, hp = 120) {
  const [x, z] = tileXZ(k), g = new THREE.Group(); for (const [dx, dz] of [[-0.25, -0.2], [0.22, -0.18], [0, 0.24]]) { const a = new THREE.Mesh(trapGeo, toon('#6d6f72')), b = a.clone(); a.position.set(dx, 0.15, dz); b.position.copy(a.position); a.rotation.set(0.6, 0, 0.6); b.rotation.set(-0.6, 0, 0.6); g.add(a, b); }
  g.position.set(x, surfAt(x, z), z); g.scale.y = 0.15 + 0.85 * built; scene.add(g);
  const t = { k, team, g, built, cardPlaced, hp }; traps.push(t); if (built >= 1) TRAP[k] = 1; return t;
}
function removeTrap(t) { t.dead = true; scene.remove(t.g); TRAP[t.k] = 0; traps = traps.filter(o => o !== t); }
// ---- Wald ----
function cutForest(k) { if (!FOREST[k]) return; FOREST[k] = 0; forestCut.push(k); terrainDirty = true; }
// ---- Kanäle: flaches Land wird zu befahrbarem Wasser ----
const canalOk = k => k >= 0 && TH[k] > 0 && TH[k] <= 1.5 && !WALL[k] && !BLOCK[k] && !BRIDGE[k] && !derricks.some(d => tileAt(d.pos.x, d.pos.z) === k);
// Gelände hat sich geändert: Bodeneinheiten, deren geplanter Weg über das Feld führt, planen neu (sonst liefen sie über frisches Wasser)
function repathThrough(ks) {
  const set = new Set(ks);
  for (const u of units) if (u.alive && u.def.dom === 'ground' && !u.def.building && u.path && u.path.length && u.path.some(p => set.has(tileAt(p.x, p.y)))) { const g = u.path[u.path.length - 1]; u.path = findPath(u, g.x, g.y); }
}
function digCanal(k, depth = 2) {
  if (TH[k] <= 0) { WD[k] = Math.max(WD[k], depth); canalTiles.push([k, depth]); terrainDirty = true; landVer++; return; }
  TH[k] = -0.5; WD[k] = depth; FOREST[k] = 0; terrainEdits.set(k, TH[k]); canalTiles.push([k, depth]); WRECK[k] = 0;
  for (const u of units) if (u.alive && u.def.dom === 'ground' && !u.def.building && tileAt(u.pos.x, u.pos.z) === k) { const p = findTile(u.pos.x, u.pos.z, n => tileOk(u, n), 4, false); if (p) { u.pos.x = p[0]; u.pos.z = p[1]; u.path = null; } else kill(u); }
  buildVH(); terrainDirty = true; repathThrough([k]);
}
// Kanal planen: Mittellinie zwischen zwei Wasserflächen, Breite 1 (Tiefe 2: Zerstörer, Transporter) oder 3 (Tiefe 3: auch Flugzeugträger).
// Flaches Land wird ausgehoben, zu seichtes Wasser an den Enden ausgebaggert.
// Offenes Meer für Schiffe: zusammenhängende Wasserfläche mit Tiefe ≥ need und genug Größe (kein Tümpel); neu berechnet nach Geländeänderung
const seaComps = {};
function seaRegions(need) {
  let c = seaComps[need];
  if (!c || c.ver !== landVer || c.comp.length !== N * N) { const comp = new Int32Array(N * N).fill(-1), size = []; let id = 0;
    const navigable = k => TH[k] < 0 && TH[k] !== VOID && WD[k] >= need && BRIDGE[k] !== 2;
    for (let s0 = 0; s0 < N * N; s0++) { if (comp[s0] >= 0 || !navigable(s0)) continue; const q = [s0]; comp[s0] = id;
      for (let h = 0; h < q.length; h++) { const cc = q[h], i = cc % N, j = (cc / N) | 0; for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = cc + dj * N + di; if (comp[n] < 0 && navigable(n)) { comp[n] = id; q.push(n); } } }
      size.push(q.length); id++; }
    c = seaComps[need] = { ver: landVer, comp, size }; }
  return c;
}
function bigSea(k, need) { const { comp, size } = seaRegions(need); return comp[k] >= 0 && size[comp[k]] >= 30; }
function planCanal(a, b, w = 1) {
  const ai = a % N, aj = (a / N) | 0, bi = b % N, bj = (b / N) | 0, n = Math.max(Math.abs(bi - ai), Math.abs(bj - aj)), line = [];
  for (let s = 0; s <= n; s++) { const k = Math.round(aj + (bj - aj) * s / (n || 1)) * N + Math.round(ai + (bi - ai) * s / (n || 1)); if (!line.includes(k)) line.push(k); }
  const land = line.filter(k => TH[k] > 0);
  if (!land.length) { // nur Wasser: zu flache Stellen ausbaggern (z. B. die Enden eines vorhandenen Kanals)
    const need0 = w >= 3 ? 3 : 2, half0 = (w - 1) / 2, horiz0 = Math.abs(bi - ai) >= Math.abs(bj - aj), perp0 = horiz0 ? [0, 1] : [1, 0], out0 = new Map();
    for (const k of line) for (let o = -half0; o <= half0; o++) { const i = k % N + perp0[0] * o, j = ((k / N) | 0) + perp0[1] * o; if (!inMap(i, j)) continue; const t = j * N + i; if (TH[t] <= 0 && WD[t] < need0) out0.set(t, o); }
    if (!out0.size) return { err: 'Hier ist das Wasser schon tief genug' };
    return { tiles: [...out0.keys()], lanes: out0, land: 0, w, need: need0, half: half0, perp: perp0, mid: tileXZ(line[Math.floor(line.length / 2)]) };
  }
  if (land.length > PION.canalMax) return { err: `Kanal zu lang (höchstens ${PION.canalMax} Felder Land)` };
  const need = w >= 3 ? 3 : 2, half = (w - 1) / 2, horiz = Math.abs(bi - ai) >= Math.abs(bj - aj), perp = horiz ? [0, 1] : [1, 0], si = Math.sign(bi - ai), sj = Math.sign(bj - aj);
  const out = new Map(); // Feld → Spur (Versatz zur Mittellinie)
  const addLane = (k, o) => { const i = k % N + perp[0] * o, j = ((k / N) | 0) + perp[1] * o; if (!inMap(i, j)) return 'Zu nah am Kartenrand'; const t = j * N + i; if (TH[t] > 0 ? !canalOk(t) : WD[t] >= need) return TH[t] > 0 ? 'Nur flaches, freies Land lässt sich ausheben' : null; out.set(t, o); return null; };
  const first = line.indexOf(land[0]), last = line.indexOf(land[land.length - 1]);
  for (let q = first; q <= last; q++) for (let o = -half; o <= half; o++) { const e = addLane(line[q], o); if (e) return { err: e }; }
  // an beiden Enden jede Spur bis zu ausreichend tiefem Wasser verlängern
  for (const [k0, di, dj] of [[land[0], -si, -sj], [land[land.length - 1], si, sj]]) for (let o = -half; o <= half; o++) {
    let i = k0 % N + perp[0] * o, j = ((k0 / N) | 0) + perp[1] * o, ok = false;
    for (let t = 0; t < 12; t++) { i += di; j += dj; if (!inMap(i, j)) break; const k = j * N + i; if (TH[k] <= 0 && WD[k] >= need && bigSea(k, need)) { ok = true; break; } if (TH[k] > 0 && !canalOk(k)) break; out.set(k, o); }
    if (!ok) return { err: w >= 3 ? 'Zu wenig tiefes Wasser für einen breiten Kanal' : 'Ein Kanal muss zwei Wasserflächen verbinden' }; }
  const tiles = [...out.keys()], landN = tiles.filter(k => TH[k] > 0).length, mid = line[Math.floor((first + last) / 2)];
  return { tiles, lanes: out, land: landN, w, need, half, perp, mid: tileXZ(mid) };
}
// ---- Brücken: Höhe wächst mit der Länge; Schiffe passen dort durch, wo der Bogen hoch genug ist ----
function bridgePeak(L) { return Math.min(2.2, 0.5 + 0.3 * L); }
function planBridge(a,b) { return planBridgeTiles(worldData(),a,b,PION.bridgeMax); }
// Bogen über die ganze Strecke: s = 0 Mitte Startufer … L+1 Mitte Zielufer; Scheitel über dem Wasser = bridgePeak(L)
function bridgeCurve(plan) {
  const L = plan.water.length, yA = TH[plan.a] * RELIEF, yB = TH[plan.b] * RELIEF, bump = Math.max(0.15, bridgePeak(L) - (yA + yB) / 2);
  return s => yA + (yB - yA) * s / (L + 1) + bump * Math.sin(Math.PI * s / (L + 1));
}
function bridgeYs(plan) { const f = bridgeCurve(plan); return plan.water.map((k, n) => f(n + 1)); }
function makeBridge(team, plan) {
  const ys = bridgeYs(plan), ya = TH[plan.a] * RELIEF, yb = TH[plan.b] * RELIEF;
  bridgeFlat.add(plan.a); bridgeFlat.add(plan.b); buildVH(); terrainDirty = true;
  const b = { id: ++bridgeSeq, team, a: plan.a, b: plan.b, tiles: plan.water, dir: plan.dir, ys, ya, yb, built: 0, prog: 0, hp: PION.bridgeHp, g: new THREE.Group(), parts: [] };
  scene.add(b.g); bridges.push(b); return b;
}
// Fahrbahnstück zwischen s0 und s1 entlang der Brücke (geneigt, schließt nahtlos an die Nachbarn an)
function bridgeSeg(b, f, s0, s1, g) {
  const [ax, az] = tileXZ(b.a), [dx, dz] = b.dir, y0 = f(s0), y1 = f(s1), len = Math.hypot(s1 - s0, y1 - y0), ang = Math.atan2(y1 - y0, s1 - s0), sm = (s0 + s1) / 2;
  const x = ax + dx * sm, z = az + dz * sm, y = (y0 + y1) / 2;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(dx ? len : 0.86, 0.1, dx ? 0.86 : len), toon('#8a6a48'));
  if (dx) deck.rotation.z = ang * dx; else deck.rotation.x = -ang * dz; deck.position.set(x, y, z); g.add(deck);
  for (const sd of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(dx ? len : 0.06, 0.12, dx ? 0.06 : len), toon('#5b4636')); r.rotation.copy(deck.rotation); r.position.set(x + (dx ? 0 : sd * 0.43), y + 0.1, z + (dx ? sd * 0.43 : 0)); g.add(r); }
}
function bridgePost(b, f, s, h0, g, w = 0.12) {
  const [ax, az] = tileXZ(b.a), [dx, dz] = b.dir, y = f(s), h = y - h0;
  for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), toon('#6d6f72')); p.position.set(ax + dx * s + (dx ? 0 : sd * 0.36), h0 + h / 2, az + dz * s + (dx ? sd * 0.36 : 0)); g.add(p); }
}
// Brückenfeld fertigstellen: begehbar, Höhe für Wegfindung = Mittel der Ufer, Schiffe nur bei genug Durchfahrtshöhe
function finishBridgeTile(b, n) {
  landVer++; const k = b.tiles[n], L = b.tiles.length; BRIDGE[k] = b.ys[n] >= PION.clearance ? 1 : 2; BY[k] = b.ys[n]; BH[k] = Math.max(0.5, (TH[b.a] + TH[b.b]) / 2);
  const f = bridgeCurve({ a: b.a, b: b.b, water: b.tiles }), g = new THREE.Group();
  bridgeSeg(b, f, n + 0.5, n + 1.5, g);
  if (n === 0) { bridgeSeg(b, f, 0, 0.5, g); bridgePost(b, f, 0.5, -0.6, g, 0.2); } // Auffahrt am Startufer mit Widerlager
  if (n === L - 1) { bridgeSeg(b, f, L + 0.5, L + 1, g); bridgePost(b, f, L + 0.5, -0.6, g, 0.2); } // Auffahrt am Zielufer
  if (b.ys[n] < PION.clearance) bridgePost(b, f, n + 1, -0.6, g); /* hohe Felder ohne Pfeiler, damit Schiffe frei durchfahren */
  b.g.add(g); b.parts.push(g); b.built = n + 1;
}
function destroyBridge(b) {
  if (b.dead) return; landVer++; b.dead = true; scene.remove(b.g); bridges = bridges.filter(o => o !== b);
  for (let n = 0; n < b.built; n++) { const k = b.tiles[n]; BRIDGE[k] = 0; BY[k] = 0; BH[k] = 0; const [x, z] = tileXZ(k); if (visibleAt({ x, z })) boom(new THREE.Vector3(x, 0.3, z), 0.6, false);
    for (const u of units) if (u.alive && u.def.dom === 'ground' && !u.def.building && u.state !== 'cargo' && tileAt(u.pos.x, u.pos.z) === k) kill(u); }
  repathThrough(b.tiles); if (b.team === ME) toast('Brücke zerstört', 'lost');
}
// Splitterschaden trifft auch Brücken (Artillerie, schwere Kanonen)
function damageBridges(x, z, r, dmg) { damageFieldWorks(x,z,r,dmg); for (const b of [...bridges]) for (let n = 0; n < b.built; n++) { const [bx, bz] = tileXZ(b.tiles[n]); if (Math.hypot(bx - x, bz - z) < r + 0.5) { b.hp -= dmg; if (b.hp <= 0) destroyBridge(b); break; } } }
// ---- Aufträge des Pioniers ----
const JOB_NAME = { dismantle: 'baut ab', clear: 'räumt', cut: 'fällt Wald', mine: 'legt Mine', trap: 'baut Sperre', bridge: 'baut Brücke', canal: 'hebt Kanal aus' };
function rectTiles(r) { const out = []; for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) if (inMap(i, j)) out.push(j * N + i); return out; }
function nextWork(u, job) {
  const dist = k => { const [x, z] = tileXZ(k); return Math.hypot(x - u.pos.x, z - u.pos.z); };
  const bad = job.bad ||= new Set();
  if (job.kind === 'clear') {
    const sea = u.def.dom === 'sea', ws = wrecks.filter(w => clearable(w) && (!sea || w.kind === 'ship') && !bad.has(w) && w.k >= 0 && w.k % N >= job.r.i0 && w.k % N <= job.r.i1 && ((w.k / N) | 0) >= job.r.j0 && ((w.k / N) | 0) <= job.r.j1).map(w => ({ w, k: w.k }));
    const ts = sea ? [] : traps.filter(t => !allied(t.team, u.team) && !bad.has(t) && rectTiles(job.r).includes(t.k)).map(t => ({ trap: t, k: t.k }));
    const ms = mines.filter(m => !!m.sea === sea && !allied(m.team, u.team) && m.seen.has(players[u.team].side) && !bad.has(m) && tileAt(m.x, m.z) >= 0 && rectTiles(job.r).includes(tileAt(m.x, m.z))).map(m => ({ mine: m, k: tileAt(m.x, m.z) }));
    return [...ws, ...ts, ...ms].sort((a, b) => dist(a.k) - dist(b.k))[0] || null;
  }
  if (job.kind === 'dismantle') { const rt = rectTiles(job.r); return [...(u.def.dom === 'sea' ? [] : traps).filter(t => allied(t.team, u.team) && !bad.has(t) && rt.includes(t.k)).map(t => ({ trap: t, k: t.k, own: true })), ...mines.filter(m => !!m.sea === (u.def.dom === 'sea') && allied(m.team, u.team) && !bad.has(m) && rt.includes(tileAt(m.x, m.z))).map(m => ({ mine: m, k: tileAt(m.x, m.z), own: true }))].sort((a, b) => dist(a.k) - dist(b.k))[0] || null; }
  if (job.kind === 'cut') return rectTiles(job.r).filter(k => FOREST[k] && !bad.has(k)).sort((a, b) => dist(a) - dist(b)).map(k => ({ k }))[0] || null;
  if (job.kind === 'canal') { const lane = k => job.side && job.lanes ? (job.lanes[k] ?? 0) * job.side : 0; const k = job.tiles.filter(k => (TH[k] > 0 || WD[k] < (job.depth || 2)) && !bad.has(k)).sort((a, b) => (lane(a) - lane(b)) * 20 + dist(a) - dist(b))[0]; /* ferne Spur zuerst, damit nichts als Insel stehen bleibt */ return k !== undefined ? { k } : null; }
  if (job.kind === 'bridge') return job.b.dead || job.b.built >= job.b.tiles.length ? null : { k: job.b.tiles[job.b.built], bridge: true };
  if (job.kind === 'mine') return job.done ? null : { k: tileAt(job.x, job.z), mine: true };
  if (job.kind === 'trap') return job.done || TRAP[job.k] ? null : { k: job.k, trapNew: true };
  return null;
}
const workTime = (job, w) => w.w ? PION.clearT : w.trap || w.mine && (job.kind === 'clear' || job.kind === 'dismantle') ? 2 : { cut: PION.cutT, canal: PION.canalT, bridge: PION.bridgeT, mine: PION.mineT, trap: PION.trapT }[job.kind];
function payJob(u, job) { const c = { bridge: PION.bridgeCost, canal: PION.canalCost, mine: job.buoy ? PION.buoyCost : job.sea ? PION.seaMineCost : PION.mineCost, trap: PION.trapCost }[job.kind] || 0; if (!c) return true; const w = wallet(u.team); if (!w || w.oil < c) return false; w.oil -= c; return true; }
function finishWork(u, job, w) {
  const wl = wallet(u.team);
  if (w.w) { removeWreck(w.w); const r = Math.round(TYPES[w.w.type].cost * PION.clearRefund); if (wl) wl.oil += r; if (u.team === ME) toast(`Wrack geräumt, +${r} Öl`); }
  else if (w.trap) { removeTrap(w.trap); if (w.own && wl) wl.oil += Math.round(PION.trapCost / 2); }
  else if (w.mine && (job.kind === 'clear' || job.kind === 'dismantle')) { removeMine(w.mine); if (w.own && wl) wl.oil += Math.round((w.mine.sea ? PION.seaMineCost : PION.mineCost) / 2); }
  else if (job.kind === 'cut') { cutForest(w.k); if (wl) wl.oil += PION.cutWood; }
  else if (job.kind === 'canal') digCanal(w.k, job.depth || 2);
  else if (job.kind === 'bridge') finishBridgeTile(job.b, job.b.built);
  else if (job.kind === 'mine') { if (job.buoy) placeBuoy(u.team, job.x, job.z); else placeMine(u.team, job.x, job.z, !!job.sea); job.done = true; }
  else if (job.kind === 'trap') { const t = traps.find(t => t.k === job.k && !t.dead) || placeTrap(u.team, job.k, 0); t.built = 1; t.g.scale.y = 1; TRAP[job.k] = 1; job.done = true; }
}
function updatePioneers(dt) {
  for (const u of units) {
    if (!u.alive || !(u.def.pion||cardMode&&u.type==='engtank'&&u.jobs?.length) || u.state === 'cargo' || u.built < 1) continue;
    // Reparatur: steht der Pionier, heilt er das am stärksten beschädigte eigene Fahrzeug oder Gebäude in der Nähe
    // Das Bergungsschiff repariert Schiffe lautlos (kein Reparaturgeräusch für Schiffe)
    if (u.type!=='engtank'&&!u.moving && !u.off) { let best = null, bf = 1; for (const o of units) if (o.alive && o !== u && allied(o.team, u.team) && (o.def.veh || o.def.building || o.def.dom === 'sea') && o.built >= 1 && o.hp < o.def.hp && Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z) <= PION.repairR + o.def.r) { const f = o.hp / o.def.hp; if (f < bf) { bf = f; best = o; } }
      if (best) { best.hp = Math.min(best.def.hp, best.hp + best.def.hp * PION.repair * dt * (u.starved ? 0.5 : 1)); best.healing = simTime; u.repairing = best; if ((u.rsn = (u.rsn || 0) - dt) <= 0) { u.rsn = WORK_SND.repair; if (u.def.dom !== 'sea' && (allied(u.team, ME) || u.shown)) sfxWork('repair', best.pos); } if (Math.random() < dt * 3 && (allied(u.team, ME) || visibleAt(best.pos))) puff(tmp.copy(best.pos).setY(best.pos.y + 0.5), '#ffe066', 0.06, 0.25, 0.8); } else u.repairing = null; }
    const job = u.jobs && u.jobs[0]; if (!job) { u.work = null; continue; }
    if (u.work && u.work.job !== job) u.work = null;
    if (!u.work) {
      const w = nextWork(u, job); if (!w) { u.jobs.shift(); if (u.team === ME && !u.jobs.length) toast(`Pionier: Auftrag erledigt`, 'ready'); continue; }
      const [x, z] = w.w ? [w.w.pos.x, w.w.pos.z] : w.mine && job.kind === 'mine' ? [job.x, job.z] : tileXZ(w.k);
      let stand = job.kind === 'mine' ? 0.8 : job.kind === 'bridge' ? 1.2 : job.kind === 'canal' ? 3.3 + 2 * (job.half || 0) : 1.6, px = x, pz = z, path = null;
      if (job.kind === 'canal' && TH[w.k] <= 0) stand = 8; // Ausbaggern geht auch vom Ufer aus etwas weiter draußen
      else if (job.kind === 'canal' && job.side) { const o = job.lanes ? job.lanes[w.k] ?? 0 : 0, d = job.side * ((job.half || 0) + 1) - o; px = x + job.perp[0] * d; pz = z + job.perp[1] * d; path = reachNear(u, px, pz, 0.8); if (path) stand = 1.2; else { px = x; pz = z; } }
      if (!path) path = reachNear(u, x, z, stand);
      if (!path) { (job.bad ||= new Set()).add(w.w || w.trap || w.mine || w.k); if (job.kind === 'bridge' || job.kind === 'mine' || job.kind === 'trap') { u.jobs.shift(); if (u.team === ME) toast('Pionier kommt nicht hin', 'error'); } continue; }
      u.path = path; u.work = { job, w, x, z, px, pz, t: 0, paid: false, stand };
    }
    const wk = u.work;
    if (u.path && u.path.length) continue;
    if (Math.hypot(wk.px - u.pos.x, wk.pz - u.pos.z) > wk.stand + 0.4) { u.work = null; continue; }
    if (!wk.paid) { if (!payJob(u, job)) { if (u.team === ME && simTime - (u.noOilT || -99) > 8) { u.noOilT = simTime; toast('Pionier wartet: nicht genug Öl', 'error'); } continue; } wk.paid = true; if (job.kind === 'trap' && !traps.some(t => t.k === job.k && !t.dead)) placeTrap(u.team, job.k, 0); }
    u.heading += angDiff(u.heading, Math.atan2(wk.x - u.pos.x, wk.z - u.pos.z)) * Math.min(1, dt * 6);
    wk.t += dt * (u.starved ? 0.5 : 1); const T = workTime(job, wk.w);
    if (job.kind === 'trap') { const t = traps.find(t => t.k === job.k && !t.dead); if (t) t.g.scale.y = 0.15 + 0.85 * Math.min(1, wk.t / T); }
    if ((allied(u.team, ME) || u.shown) && Math.random() < dt * 4) puff(tmp.set(wk.x + (Math.random() - 0.5) * 0.6, surfAt(wk.x, wk.z) + 0.2, wk.z + (Math.random() - 0.5) * 0.6), job.kind === 'cut' ? '#6b4a2f' : job.kind === 'canal' ? '#9a8a6a' : '#c9c2b0', 0.08, 0.4, 0.6);
    const snd = job.kind === 'clear' || job.kind === 'dismantle' ? (wk.w.mine ? 'dig' : wk.w.trap ? 'weld' : 'scrap') : job.kind === 'mine' ? 'dig' : job.kind === 'trap' ? 'weld' : job.kind, vis = allied(u.team, ME) || u.shown;
    if (vis && (wk.sn = (wk.sn ?? 0) - dt) <= 0) { wk.sn = WORK_SND[snd] || 0.6; sfxWork(snd, tmp.set(wk.x, surfAt(wk.x, wk.z) + 0.3, wk.z)); }
    if (wk.t >= T) { if (vis) sfxWork(snd, tmp.set(wk.x, surfAt(wk.x, wk.z) + 0.3, wk.z), true); finishWork(u, job, wk.w); u.work = null; }
  }
  updateMines();
  updateBuoys(dt);
}
function updateProduction(dt) {
  updatePioneers(dt); updateFuel(dt); updatePatrol(); updateHealing(dt); if (waitList.length) updateWaitList(); renderWait();
  for (const b of units) {
    if (!b.alive) continue;
    if (b.built < 1) { b.built = Math.min(1, b.built + dt / b.def.bt); b.g.scale.y = 0.15 + 0.85 * b.built; if (b.built >= 1) {
      if (b.type === 'supplypost') for (const old of units) if (old !== b && old.alive && old.team === b.team && old.type === 'supplypost' && old.built >= 1) kill(old, true);
      if (b.team === ME) toast(`${b.def.name} fertig`, 'built');
    } continue; }
    if (inactive(b) || econ[b.team]?.short) continue; // stillgelegt oder Ölmangel: keine Produktion, kein Ausbau
    if (b.upTo) { b.upT += dt; if (b.upT >= TYPES[b.upTo].bt) morph(b, b.upTo); else b.g.scale.y = 0.4 + 0.6 * b.upT / TYPES[b.upTo].bt; }
    if (!b.queue.length) continue;
    b.prodT += dt; const type = b.queue[0];
    if (b.prodT >= TYPES[type].bt) { if (produce(b, type)) { b.queue.shift(); b.prodT = 0; } else b.prodT = TYPES[type].bt; }
  }
}
// Ausbau: Gebäude behält Platz und Lebensanteil, bekommt Typ, Werte und Modell der Stufe
// ---- Patrouille: Jets und Kriegsschiffe fahren eine Route im Kreis; bei wenig Treibstoff/Nachschub zum Tanken, danach weiter ----
let patrolMode = null;
const patrolOk = u => human(u.team) && !u.def.building && (u.def.range > 0 || u.def.recon) && ((u.def.dom === 'air' && !!u.def.fuel) || (u.def.dom === 'sea' && u.type !== 'carrier' && u.type !== 'transport' && !u.def.pion));
function patrolTap(cx, cy) {
  const p = groundHit(cx, cy); if (!p) return; const k = tileAt(p.x, p.z); if (k < 0) return;
  if ([...selected].some(u => u.def.dom === 'sea') && !(TH[k] < 0 && WD[k] >= 2)) return toast('Schiffe patrouillieren nur auf Wasser', 'error');
  if (patrolMode.pts.length >= 12) return toast('Höchstens 12 Punkte', 'error');
  patrolMode.pts.push({ x: p.x, z: p.z }); marker(p, '#6fe3ff'); uiSfx('move'); renderCmd(true);
}
function patrolStart() {
  const pts = patrolMode.pts; if (pts.length < 2) return toast('Mindestens 2 Punkte antippen', 'error');
  command({ t: 'patrol', ids: idsOf([...selected].filter(patrolOk)), pts });
  patrolMode = null; toast('Patrouille gestartet'); uiSfx('queue'); renderCmd(true);
}
function updatePatrol() {
  for (const u of units) {
    const P = u.patrol; if (!P) continue; if (!u.alive) { u.patrol = null; continue; } if (u.state === 'cargo') continue;
    const n = P.length; u.patI = (u.patI || 0) % n;
    if (u.def.dom === 'air') {
      if (u.state === 'parked') { if (!u.starved && u.fuel >= u.def.fuel * 0.95 && startTakeoff(u)) { u.bingo = false; u.attack = null; u.anchorUnit = null; u.wps = []; u.anchor.set(P[u.patI].x, 0, P[u.patI].z); } continue; }
      if (u.state !== 'fly' || u.bingo || u.attack) continue;
      if (Math.hypot(u.pos.x - P[u.patI].x, u.pos.z - P[u.patI].z) < 2.5) u.patI = (u.patI + 1) % n;
      const q = P[u.patI]; if (Math.hypot(u.anchor.x - q.x, u.anchor.z - q.z) > 0.01 || u.anchorUnit) { u.anchorUnit = null; u.wps = []; u.anchor.set(q.x, 0, q.z); }
      continue;
    }
    const sp = SUPPLY[u.type];
    if (u.patReturn) { if (!sp || u.sup >= sp.sup * 0.95) { u.patReturn = false; u.patGo = false; u.path = null; } else { if (!(u.path && u.path.length) && !u.attack && simTime > (u.patT || 0)) { u.patT = simTime + 5; const yd = units.filter(b => b.alive && b.type === 'yard' && b.built >= 1 && allied(b.team, u.team)).sort((a, b) => hd(u, a) - hd(u, b))[0]; const t = yd && hd(u, yd) > 7 ? findTile(yd.pos.x, yd.pos.z, k => tileOk(u, k), 7, false) : null; if (t) u.path = findPath(u, t[0], t[1]); } continue; } }
    else if (sp && u.sup <= sp.sup * 0.3) {
      const yd = units.filter(b => b.alive && b.type === 'yard' && b.built >= 1 && allied(b.team, u.team)).sort((a, b) => hd(u, a) - hd(u, b))[0], t = yd && findTile(yd.pos.x, yd.pos.z, k => tileOk(u, k), 7, false);
      if (t) { u.patReturn = true; u.attack = null; u.path = findPath(u, t[0], t[1]); if (u.team === ME) toast(`${u.def.name} fährt zum Nachschub`); continue; }
    }
    if (u.attack) continue;
    if (!(u.path && u.path.length)) { if (u.patGo) { u.patI = (u.patI + 1) % n; } const q = P[u.patI]; u.patGo = true; u.path = findPath(u, q.x, q.z); if (!(u.path && u.path.length)) { u.patI = (u.patI + 1) % n; u.patGo = false; } }
  }
}
function startUpgrade(b, to) {
  if (!b.alive || b.built < 1 || b.upTo || !(UPGRADE[b.type] || []).includes(to)) return false;
  b.upTo = to; b.upT = 0; return true;
}
function morph(b, to) {
  const ratio = b.hp / b.def.hp, wasSel = selected.has(b); if (wasSel) setSelected(b, false);
  const def = TYPES[to], model = MODELS[to](b.team), vis = b.g.visible;
  scene.remove(b.g); b.g.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  b.g = model.g; b.tur = model.tur; b.g.position.copy(b.pos); b.g.rotation.y = b.heading; b.g.visible = vis; scene.add(b.g);
  b.type = to; b.def = def; b.hp = def.hp * ratio; b.upTo = null; b.upT = 0; b.cd = def.cd; b.attack = null;
  if (b.team === ME) { toast(`${def.name} fertig`, 'built'); uiSfx('ready'); }
  if (wasSel) { setSelected(b, true); renderCmd(true); }
}
// Gebäude: abschalten (kein Unterhalt, keine Produktion, kein Feuer, keine Reparatur) und abreißen (Teil-Erstattung)
// Befehlsleiste für das ausgewählte Gebäude
let cmdKey = null;
// Info-Texte im Auswahlmenü: hinter dem i-Knopf. Standard: auf Handy/Touch eingeklappt, am PC offen; die Wahl wird gemerkt
let infoOpen = (() => { try { const v = localStorage.getItem('pixelrts-info'); if (v === '1' || v === '0') return v === '1'; } catch (e) {} return matchMedia('(min-width: 761px) and (pointer: fine)').matches; })();
function syncInfo() { const has = !!$('cmdBtns').querySelector('.uinfo.long'), bi = $('bInfo'); bi.hidden = !has; $('cmd').classList.toggle('infoOpen', infoOpen);
  bi.setAttribute('aria-pressed', infoOpen); bi.title = bi.ariaLabel = infoOpen ? 'Infos ausblenden' : 'Infos einblenden'; }
$('bInfo').addEventListener('click', e => { e.stopPropagation(); infoOpen = !infoOpen; try { localStorage.setItem('pixelrts-info', infoOpen ? '1' : '0'); } catch (err) {} uiSfx('select'); syncInfo(); });
function renderCmd(force) {
  if (selected.size && !$('build').hidden) toggleBuild(false); // Auswahl schließt das Baumenü, damit sich nichts stapelt
  const sel = [...selected], one = sel.length === 1 ? sel[0] : null, b = one && (PRODUCE[one.type] || BUILD[one.type]) ? one : null;
  const rallyButton = $('bRally'); rallyButton.hidden = !(b && PRODUCE[b.type]); rallyButton.setAttribute('aria-pressed', rallyPlacing === b); rallyButton.setAttribute('aria-label', rallyPlacing === b ? 'Sammelpunkt-Platzierung abbrechen' : 'Sammelpunkt setzen');
  const mg = !placing && one && one.def.building && one.team === ME && one.type !== 'hq' ? one : null, tg = $('bToggle'), dm = $('bDemo');
  tg.hidden = dm.hidden = !mg;
  const ownU = !placing && sel.length && sel.every(u => u.team === ME && !u.def.building); $('bStop').hidden = $('bDismiss').hidden = !ownU;
  if (ownU) { const r = sel.reduce((a, u) => a + refundOf(u), 0); $('bDismiss').title = $('bDismiss').ariaLabel = `Entlassen: +${r} Öl, spart ${Math.round(sel.reduce((a, u) => a + (UPKEEP[u.type] || 0), 0) * 10) / 10} Öl/s`; }
  if (mg) { tg.setAttribute('aria-pressed', !!mg.off); tg.classList.toggle('off', !!mg.off); tg.title = tg.ariaLabel = mg.off ? `Einschalten (kostet ${UPKEEP[mg.type]} Öl/s)` : `Abschalten (spart ${UPKEEP[mg.type]} Öl/s)`; dm.title = dm.ariaLabel = `Abreißen (+${refundOf(mg)} Öl)`; }
  const key = placing ? 'place:' + placing : one || (sel.length ? 'multi:' + sel.map(u => u.type).sort().join(',') : inspect ? inspect : null);
  if (!force && key === cmdKey) return updateCmd();
  cmdKey = key; cmdFor = b; const el = $('cmd');
  if (!key) { el.hidden = true; return; }
  el.hidden = false; const btns = [];
  if (!placing && !sel.length && inspect) {
    const o = inspect;
    if (o.def) { const own = players[o.team]; $('cmdName').innerHTML = `${o.def.name} <small style="color:${TEAM[o.team].main}">${colorNames[o.team]}${own && !allied(o.team, ME) ? ' · Gegner' : ''}</small>`;
      btns.push(`<div class="uinfo long">${o.def.info}<br>${o.def.dmg ? `Schaden ${o.def.dmg} · Reichweite ${o.def.range}${o.def.rangeAir ? ' / Luft ' + o.def.rangeAir : ''}` : 'unbewaffnet'}${o.def.speed ? ` · Tempo ${o.def.speed}` : ''} · Sicht ${SIGHT[o.type] || 6}</div>`); }
    else { $('cmdName').textContent = o.water ? 'Bohrinsel' : 'Bohrturm'; btns.push(`<div class="uinfo long">${o.water ? 'Ölförderung auf dem Wasser, wird von Schiffen eingenommen' : 'Ölförderung an Land, wird von Bodentruppen eingenommen'}; bringt dem Besitzer +2 ${OIL}/s. Einnehmen: eigene Truppen danebenstellen, solange keine gegnerischen in der Nähe sind.</div>`); }
    $('cmdBtns').innerHTML = btns.join(''); modsSlot(); syncInfo(); updateCmd(); return;
  }
  if (placing) { $('cmdName').textContent = `${TYPES[placing].name} platzieren`; btns.push('<button data-cancel="1">Abbrechen</button>'); }
  else if (!b) {
    // Einheiten: Infos, Befehle, Platz für spätere Upgrades
    if (one) { const d = one.def; $('cmdName').textContent = d.name; btns.push(`<div class="uinfo long">${d.info}<br>${d.dmg ? `Schaden ${d.dmg} · Reichweite ${d.range}` : 'unbewaffnet'}${d.building ? (one.built < 1 ? ` · im Bau ${Math.floor(one.built * 100)} %` : '') : ` · Tempo ${d.speed}`} · Sicht ${SIGHT[one.type] || 6} ${one.def.fuel ? ` · Tank ${Math.ceil(one.fuel)} / ${one.def.fuel} s` : ''}${one.def.bombs ? ` · Bomben ${Math.floor(one.ammo ?? one.def.bombs)} / ${one.def.bombs}` : ''}${SUPPLY[one.type] ? ` · Nachschub ${Math.round(one.sup / SUPPLY[one.type].sup * 100)} %` : ''} · Unterhalt ${UPKEEP[one.type] || 0} ${OIL}/s${d.veh ? ' · kommt nicht durch Wald' : ''}${one.type === 'soldier' ? ' · im Wald getarnt, schwerer zu treffen' : ''}</div>`);
      if (one.starved || one.off) btns.push(`<div class="uinfo">${[one.starved && '<b class="bad">ohne Treibstoff</b>', one.off && '<b class="bad">abgeschaltet</b>'].filter(Boolean).join(' · ')}</div>`); }
    else { const c = {}; for (const u of sel) c[u.type] = (c[u.type] || 0) + 1; $('cmdName').textContent = `${sel.length} Einheiten`;
      for (const [t, n] of Object.entries(c)) btns.push(`<button class="chip" data-only="${t}" aria-label="Nur ${TYPES[t].name} auswählen"><img src="${thumb(t)}" alt="">${n}× ${TYPES[t].name}</button>`); }
    if (sel.some(u => u.def.pion && u.team === ME)) { const pm = pionMode && pionMode.m;
      const onlySea = sel.filter(u => u.def.pion && u.team === ME).every(u => u.def.dom === 'sea');
      btns.push(`<div class="ptools">${PION_TOOLS.filter(t => !onlySea || ['clear', 'mine', 'buoy', 'dismantle'].includes(t[0])).map(([m, t, ic]) => `<button class="ptool" data-pion="${m}" aria-pressed="${pm === m}" aria-label="${t}" title="${t} – ${pionCost(m)}"><svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="${ic}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`).join('')}</div>`);
      if (pionMode && pionMode.pending) { const pd = pionMode.pending; btns.push(`<div class="uinfo">${pd.text} · ${pd.cost} ${OIL} – bestätigen oder abbrechen direkt auf der Karte</div>`); }
      else if (pm) btns.push(`<div class="uinfo"><b>${PION_TOOLS.find(t => t[0] === pm)[1]}</b> · ${PION_HINT[pm]} · ${pionCost(pm)}</div>`); }
    if (patrolMode && !(sel.length && sel.every(patrolOk))) patrolMode = null;
    if (patrolMode) btns.push(`<button data-patgo="1">Start<small>${patrolMode.pts.length} Punkte – weitere Punkte antippen</small></button><button data-patcancel="1">Abbrechen</button>`);
    else if (sel.length && sel.every(patrolOk)) { if (sel.some(u => u.patrol)) btns.push('<button data-patstop="1">Patrouille beenden<small>Einheiten bleiben stehen</small></button>'); btns.push('<button data-patrol="1">Patrouille<small>Route antippen, tankt automatisch</small></button>'); }
    if (sel.some(u => u.def.arty || u.def.shell)) btns.push(bombPlacing ? '<button data-bomb="1" aria-pressed="true">Abbrechen<small>Ziel antippen oder hier tippen</small></button>' : '<button data-bomb="1">Bombardieren<small>Ziel auf erkundeter Karte markieren</small></button>');
    const mySubs = sel.filter(u => u.type === 'sub' && u.team === ME);
    if (mySubs.length) btns.push(mySubs.every(u => u.dive) ? `<button data-dive="0" aria-pressed="true">Auftauchen<small>wieder feuerbereit, volles Tempo</small></button>` : `<button data-dive="1">Tauchfahrt<small>unangreifbar außer Seeminen · kein Feuer · ${Math.round(SUB_DIVE_SPEED * 100)} % Tempo</small></button>`);
    if (one && one.type === 'transport') btns.push('<button data-unload="1">Entladen<small>an der nächsten Küste</small></button>');
    if (sel.some(u => canBoard(u)) && units.some(t => t.alive && t.team === ME && t.type === 'transport')) btns.push('<button data-board="1">Einsteigen<small>nächstes Transportschiff</small></button>');
    if (sel.some(u => u.def.dom === 'air' && u.home && u.home.alive)) btns.push('<button data-rtb="1">Landen<small>reparieren im Hangar</small></button>');
    if (one && one.team === ME && UPGRADE[one.type]) for (const t of UPGRADE[one.type]) btns.push(`<button data-up="${t}" data-cost="${TYPES[t].cost}" data-tip="${tipFor(t)}"><img src="${thumb(t)}" alt="">${TYPES[t].name}<small>Ausbau · ${TYPES[t].cost} ${OIL} · −${UPKEEP[t]} ${OIL}/s · ${TYPES[t].bt} s</small></button>`);
  }
  else {
    $('cmdName').textContent = b.def.name;
    for (const t of PRODUCE[b.type] || []) btns.push(`<button data-q="${t}" data-cost="${TYPES[t].cost}" data-tip="${tipFor(t)}" class="${eco.oil < TYPES[t].cost ? 'poor' : ''}"><img src="${thumb(t)}" alt="">${nameHtml(t)}<small class="full">${qSmall(t)}</small><small class="cost">${TYPES[t].cost} ${OIL}</small></button>`);
    if (HANGAR[b.type]) { const ps = hangarPlanes(b); planeSig = ps.map(p => p.uid).join(','); btns.push(`<div class="ptiles">${ps.map((p, i) => `<button class="ptile" data-launch1="${p.uid}" aria-label="${p.def.name} ${i + 1} starten"><img src="${thumb(p.type)}" alt=""><i class="bar hp"><u></u></i><i class="bar fu"><u></u></i><small></small></button>`).join('')}</div>`); }
  }
  $('cmdBtns').innerHTML = btns.join(''); modsSlot(); syncInfo(); updateCmd();
}
// Platz für die Vor-/Nachteile-Zeile direkt unter der Info-Zeile einer einzelnen Einheit
const modsTarget = () => selected.size === 1 ? [...selected][0] : !selected.size && inspect && inspect.def ? inspect : null;
function modsSlot() { const t = modsTarget(), ui = $('cmdBtns').querySelector('.uinfo'); if (t && ui && !t.def.building) ui.insertAdjacentHTML('afterend', '<div class="uinfo mods" id="cmdMods" hidden></div>'); }
function updateMods() { const el = $('cmdMods'), t = modsTarget(); if (!el || !t) return; const md = modsOf(t), h = md.map(m => `<b class="${m.info ? 'minfo' : m.good ? 'mgood' : 'mbad'}">${m.name}</b>: ${m.text}`).join('<br>');
  if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; el.hidden = !h; } }
function updateCmd() { updateMods();
  const b = cmdFor;
  if (!placing && !selected.size && inspect) { const o = inspect;
    if (o.def ? (!o.alive || !(o.shown || knownHQ(o) || revealAll)) : false) { setInspect(null); renderCmd(true); return; }
    if (o.def) $('cmdState').innerHTML = `${Math.ceil(Math.max(0, o.hp))} / ${o.def.hp} ${CROSS}${o.def.building && o.built < 1 ? ' · im Bau' : ''}${entrenched(o) ? ' · verschanzt' : ''}`;
    else { const k = tileAt(o.pos.x, o.pos.z), vis = revealAll || (k >= 0 && visTile[k]), ow = vis ? o.owner : memories[players[ME]?.side]?.towers.get(o) ?? null;
      $('cmdState').textContent = (ow ? (allied(ow, ME) ? 'eigener' : colorNames[ow]) : 'frei') + (vis && o.prog > 0 && o.prog < 1 && o.claim ? ` · wird eingenommen ${Math.floor(o.prog * 100)} %` : '') + (vis && o.fight ? ' · umkämpft' : '') + (vis ? '' : ' · zuletzt gesehen'); }
    return; }
  if (!placing && !b && selected.size) { let hp = 0, max = 0; for (const u of selected) { hp += Math.max(0, u.hp); max += u.def.hp; } $('cmdState').innerHTML = selected.size === 1 ? `${Math.ceil(hp)} / ${max} ${CROSS}${entrenched([...selected][0]) ? ' · verschanzt' : ''}${simTime - ([...selected][0].healing ?? -99) < 0.5 ? ' · heilt' : ''}${[...selected][0].type === 'transport' ? ` · Ladung ${cargoUse([...selected][0])}/${CARGO}` : ''}${[...selected][0].board ? ' · steigt ein' : ''}${[...selected][0].bomb ? ' · bombardiert' : ''}${[...selected][0].jobs?.length ? ` · ${JOB_NAME[[...selected][0].jobs[0].kind]}${[...selected][0].jobs.length > 1 ? ` (+${[...selected][0].jobs.length - 1})` : ''}` : [...selected][0].repairing ? ' · repariert' : ''}` : `${Math.round(hp / max * 100)} % LP`;
    if (selected.size === 1) { const u = [...selected][0]; if (u.upTo) $('cmdState').textContent = `Ausbau ${Math.floor(u.upT / TYPES[u.upTo].bt * 100)} %`; for (const btn of $('cmdBtns').querySelectorAll('button[data-up]')) btn.disabled = !!u.upTo || u.built < 1 || eco.oil < TYPES[btn.dataset.up].cost; }
    const ub = $('cmdBtns').querySelector('[data-unload]'); if (ub) ub.disabled = ![...selected].some(t => t.type === 'transport' && cargoOf(t).length); return; }
  if (placing || !b) { $('cmdState').textContent = placing ? 'Bauplatz antippen' : ''; return; }
  $('cmdState').textContent = b.built < 1 ? `im Bau ${Math.floor(b.built * 100)} %` : b.queue.length ? `${TYPES[b.queue[0]].name} ${Math.floor(b.prodT / TYPES[b.queue[0]].bt * 100)} % · ${b.queue.length} in Auftrag` : (b.rally ? 'Sammelpunkt gesetzt' : '');
  for (const btn of $('cmdBtns').querySelectorAll('button[data-q],button[data-b]')) { const t = btn.dataset.q || btn.dataset.b; if (btn.dataset.q) { const poor = eco.oil < TYPES[t].cost; if (btn.classList.contains('poor') !== poor) { btn.classList.toggle('poor', poor); btn.querySelector('small.full').innerHTML = qSmall(t); } } btn.disabled = (btn.dataset.b && eco.oil < TYPES[t].cost) || b.built < 1 || (t === 'plane' && HANGAR[b.type] && hangarUse(b) >= HANGAR[b.type]); }
  if (HANGAR[b.type] && b.built >= 1) { const ps = hangarPlanes(b); if (ps.map(p => p.uid).join(',') !== planeSig) return renderCmd(true);
    for (const p of ps) { const t = $('cmdBtns').querySelector(`[data-launch1="${p.uid}"]`); if (!t) continue; const low = p.state === 'parked' && p.fuel < p.def.fuel * 0.5, st = p.state === 'parked' ? (p.starved ? 'kein Sprit' : low ? 'tankt' : 'bereit') : (p.state === 'rtb' || p.state === 'final' || p.state === 'roll' ? 'landet' : 'Einsatz'), hp = Math.round(p.hp / p.def.hp * 100), fu = Math.round((p.fuel ?? 0) / p.def.fuel * 100);
      t.querySelector('.hp u').style.width = hp + '%'; t.querySelector('.fu u').style.width = fu + '%'; t.querySelector('small').textContent = st; t.disabled = p.state !== 'parked' || low || !!p.starved; t.title = `${PLANE_STATE[p.state] || p.state} · LP ${hp} % · Tank ${fu} %`; } }
  if (HANGAR[b.type] && b.built >= 1) { const n = parkedAt(b).length; $('cmdState').textContent += ` · Hangar ${hangarUse(b)}/${HANGAR[b.type]}`; const lb = $('cmdBtns').querySelector('[data-launch]'); if (lb) { lb.disabled = !n; lb.firstChild.textContent = `Starten (${n})`; } }
}
const cmdClick = e => {
  const btn = e.target.closest('button'); if (!btn) return;
  if (btn.dataset.cancel) return cancelPlace();
  if (btn.dataset.only) { for (const u of [...selected]) if (u.type !== btn.dataset.only) setSelected(u, false); uiSfx('select'); updateUi(); return; }
  if (btn.dataset.unload) { command({ t: 'unload', ids: idsOf(selected) }); uiSfx('move'); return; }
  if (btn.dataset.board) { if (command({ t: 'boardAny', ids: idsOf(selected) })) uiSfx('move'); return; }
  if (btn.dataset.rtb) { command({ t: 'rtb', ids: idsOf(selected) }); uiSfx('move'); clearSel(); updateUi(); return; }
  if (btn.dataset.launch1 && cmdFor) { if (command({ t: 'launch', id: idOf(cmdFor), plane: +btn.dataset.launch1 })) uiSfx('ready'); updateCmd(); return; }
  if (btn.dataset.launch && cmdFor) { if (command({ t: 'launch', id: idOf(cmdFor) })) uiSfx('ready'); updateCmd(); return; }
  if (btn.dataset.up) { const u = [...selected][0]; if (u && command({ t: 'upgrade', id: idOf(u), to: btn.dataset.up })) uiSfx('ready'); updateCmd(); return; }
  if (btn.dataset.dismiss && !(dismissArm && performance.now() - dismissArm < 3500)) { dismissArm = performance.now(); btn.classList.add('armed'); toast(`Nochmal tippen: ${selected.size} Einheit${selected.size > 1 ? 'en' : ''} entlassen`); setTimeout(() => btn.classList.remove('armed'), 3500); return; }
  if (btn.dataset.dismiss) { dismissArm = 0; btn.classList.remove('armed'); if (command({ t: 'dismiss', ids: idsOf(selected) })) uiSfx('select'); clearSel(); updateUi(); renderCmd(true); return; }
  if (btn.dataset.toggle) { const b = cmdFor || [...selected][0]; if (b && command({ t: 'toggle', id: idOf(b) })) uiSfx('select'); renderCmd(true); return; }
  if (btn.dataset.demolish) { const b = cmdFor || [...selected][0];
    if (b && b.type !== 'hq' && !(demoArm && demoArm.b === b && performance.now() - demoArm.t < 3500)) { demoArm = { b, t: performance.now() }; btn.classList.add('armed'); toast(`Nochmal tippen: ${b.def.name} abreißen (+${refundOf(b)} Öl)`); setTimeout(() => btn.classList.remove('armed'), 3500); return; }
    demoArm = null; btn.classList.remove('armed'); if (b && command({ t: 'demolish', id: idOf(b) })) uiSfx('place'); clearSel(); updateUi(); renderCmd(true); return; }
  if (btn.dataset.pion) { const m = btn.dataset.pion; pionClearPreview(); pionMode = pionMode && pionMode.m === m ? null : { m }; renderCmd(true); return; }
  if (btn.dataset.dive) { const on = btn.dataset.dive === '1'; command({ t: 'dive', ids: idsOf([...selected].filter(u => u.type === 'sub')), on }); uiSfx('move'); toast(on ? 'U-Boot taucht ab' : 'U-Boot taucht auf'); renderCmd(true); return; }
  if (btn.dataset.bomb) { bombPlacing = !bombPlacing; if (bombPlacing) toast('Bombardierung: Ziel auf der erkundeten Karte antippen – Splitter treffen auch eigene Truppen'); renderCmd(true); return; }
  if (btn.dataset.patrol) { patrolMode = { pts: [] }; pionMode = null; bombPlacing = false; toast('Patrouille: Punkte nacheinander antippen, dann „Start“'); renderCmd(true); return; }
  if (btn.dataset.patgo) { patrolStart(); return; }
  if (btn.dataset.patcancel) { patrolMode = null; renderCmd(true); return; }
  if (btn.dataset.patstop) { command({ t: 'patstop', ids: idsOf(selected) }); uiSfx('move'); renderCmd(true); return; }
  if (btn.dataset.stop) { command({ t: 'stop', ids: idsOf(selected) }); uiSfx('move'); return; }
  if (btn.dataset.q && cmdFor) command({ t: 'enqueue', id: idOf(cmdFor), type: btn.dataset.q });
  if (btn.dataset.b) startPlace(btn.dataset.b);
  updateCmd();
};
$('cmdBtns').addEventListener('click', cmdClick); for (const b of ['bToggle', 'bDemo', 'bStop', 'bDismiss']) $(b).addEventListener('click', cmdClick);
$('wait').addEventListener('click', e => { const bt = e.target.closest('button[data-k]'); if (!bt) return; const w = waitEntries[+bt.dataset.k]; if (!w) return;
  if (w.kind === 'w') command({ t: 'cancel', wait: true, i: w.i });
  else command({ t: 'cancel', id: idOf(w.b), i: w.i });
  uiSfx('select'); renderWait(); });
$('bRally').addEventListener('click', () => { rallyPlacing = rallyPlacing === cmdFor ? null : cmdFor; if (rallyPlacing) toast('Sammelpunkt: Ziel auf der Karte antippen'); renderCmd(true); });
$('bCmdClose').addEventListener('click', () => { if (placing) { placing = null; refreshPlaceTiles(); } clearSel(); updateUi(); renderCmd(true); });
// ---------- Fester Simulationstakt ----------
// Die Simulation rechnet in festen Schritten SIM_DT (Spielzeit); dazwischen werden Einheiten und Geschosse für die Anzeige interpoliert.
// Effekte (Explosionen, Rauch, Glitzern) laufen pro Bild. So rechnen Einzelspieler und später der Server gleich.
const SIM_DT = 0.05; let simAcc = 0;
function placeShot(s, k) { const to = s.target.pos.clone().setY(s.target.pos.y + 0.3).add(s.off); s.m.position.lerpVectors(s.from, to, k); if (s.sp.bombDrop) s.m.position.y = THREE.MathUtils.lerp(s.from.y, to.y, k ** 1.45); if (s.arc) s.m.position.y += Math.sin(k * Math.PI) * s.arc;
  if (s.sp.wiggle) { const w = Math.sin(k * Math.PI) * s.sp.wiggle * (s.side || 1), dx = to.x - s.from.x, dz = to.z - s.from.z, l = Math.hypot(dx, dz) || 1; s.m.position.x += -dz / l * w; s.m.position.z += dx / l * w; s.m.position.y += Math.sin(k * Math.PI * 2) * 0.15; } // Lenkrakete: Bogen zur Seite, folgt dem Ziel
  s.m.lookAt(to); return to; }
// Lage jeder Einheit nach einem Schritt merken (ip0 = vorheriger, ip1 = letzter Schritt)
function captureInterp() {
  for (const u of units) { const g = u.g; if (!g) continue; const a = u.ip0 || new Array(8); u.ip0 = u.ip1 || null; u.ip1 = a;
    a[0] = g.position.x; a[1] = g.position.y; a[2] = g.position.z; a[3] = g.rotation.x; a[4] = g.rotation.y; a[5] = g.rotation.z; a[6] = u.tur ? u.tur.rotation.y : 0; a[7] = u.tur2 ? u.tur2.rotation.y : 0; }
}
// Rauchende Flieger (unter 40 % Leben): alle 3 s Spielzeit Prüfung, ob sie Feuer fangen (je weniger Leben, desto wahrscheinlicher, 10–35 %); brennend stürzen sie nach 3–5 s ab
function updateBurn(dt) {
  for (const u of units) { if (!u.alive || u.def.dom !== 'air' || u.def.building) continue; if (u.state === 'parked' || u.state === 'cargo') { u.burnT = 0; continue; } // gelandet: Brand gelöscht
    if (u.burnT) { if (simTime >= u.burnT) kill(u); continue; }
    if (u.hp > u.def.hp * 0.4) { u.burnCheck = 0; continue; }
    if ((u.burnCheck = (u.burnCheck || 3) - dt) > 0) continue; u.burnCheck = 3;
    if (rnd() < 0.1 + 0.25 * (1 - u.hp / (u.def.hp * 0.4))) { u.burnT = simTime + 3 + rnd() * 2; if (u.team === ME) toast(`${u.def.name} brennt!`); }
  }
}
function simStep(dt) {
  if(defenseState()?.phase==='prepare'||defenseState()?.phase==='done')return;
  simTime += dt; updateUnits(dt, simTime); updateBurn(dt); updateMission(dt, simTime);
  if (cardMode) {
    const teams = cards.state()?.teams;
    for (const u of units) trackRushIndicators(u, simTime, defensiveFlak(u, teams?.[u.team] ? cards.unitStance(u) : undefined));
  }
  captureInterp();
}
// Anzeige zwischen zwei Schritten: f = 0 … 1 Anteil des nächsten Schritts
// Anzeigeposition für Overlay (Balken, Symbole): x/z wie das gleitende Modell, Höhe aus der Simulation
const vp = u => u.ip0 && u.g ? tmp.set(u.g.position.x, u.pos.y, u.g.position.z) : tmp.copy(u.pos);
function renderInterp(f) {
  for (const u of units) { const a = u.ip0, b = u.ip1, g = u.g; if (g && g.userData.rotor) g.userData.rotor.rotation.y = performance.now() * (u.state === 'parked' ? 0.004 : 0.03); if (!a || !b || !g) continue; // Hubschrauber-Rotor
    if (Math.abs(b[0] - a[0]) + Math.abs(b[2] - a[2]) > 3) continue; // Sprung (Ausladen, Start): nicht gleiten
    g.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
    g.rotation.x = a[3] + angDiff(a[3], b[3]) * f; g.rotation.y = a[4] + angDiff(a[4], b[4]) * f; g.rotation.z = a[5] + angDiff(a[5], b[5]) * f + (u.roll || 0); // u.roll: Schaukeln im Sturm
    if (u.tur) u.tur.rotation.y = a[6] + angDiff(a[6], b[6]) * f; if (u.tur2) u.tur2.rotation.y = a[7] + angDiff(a[7], b[7]) * f; }
  for (const s of shots) if (s.started && !s.done && !(s.delay > 0)) placeShot(s, Math.min(1, s.t + f * SIM_DT / s.dur));
  renderAirStrikes(simTime - (1 - f) * SIM_DT);
}
// Effekte pro Bild: dt = Spielzeit (0 in der Pause), realDt = echte Zeit (Wegmarken laufen auch in der Pause aus)
// Werft: Dockmauern bis ins Wasser, Rumpf im Dock wächst, solange ein Schiff in Arbeit ist (Kommando: Bauauftrag; Rush: vorgemerkte Schiffskarte)
function yardWork(b) {
  if (!cardMode) { const ty = b.queue?.[0]; return ty && TYPES[ty].dom === 'sea' ? Math.min(1, b.prodT / TYPES[ty].bt) : null; }
  const t = cards.state() && cards.team(b.team); if (!t || !t.queued || t.pre == null) return null;
  const c = CARDS[t.hand[t.pre]]; if (!c?.units?.some(([ty]) => TYPES[ty]?.dom === 'sea')) return null;
  return Math.max(0, Math.min(1, 1 - (t.nextT - simTime) / (t.waitLen || CARD_EVERY)));
}
function yardFx(realDt) {
  for (const u of units) if (u.alive && u.g.userData.spin) u.g.userData.spin.rotation.y += realDt * 1.8; // Radar auf dem Flugzeugträger
  for (const b of units) { const Y = b.alive && b.type === 'yard' && b.g.userData.yard; if (!Y) continue;
    if (!Y.dir) { Y.dir = true; const dk = yardFace(b.pos.x, b.pos.z); if (dk) { b.heading = yardHeading(dk); b.g.rotation.y = b.heading; } } // auch alte Spielstände: Dock zum Wasser drehen
    if (Y.fitY !== b.pos.y) { Y.fitY = b.pos.y; const top = 0.27, bot = -b.pos.y - 0.45, h = top - bot; for (const p of Y.piers) { p.scale.y = h; p.position.y = (top + bot) / 2; } Y.hull.position.y = -b.pos.y + 0.02; }
    const p = b.built >= 1 ? yardWork(b) : null, on = p != null; Y.hull.visible = on;
    const cz = on ? 2.1 + Math.sin(time * 0.9) * 0.6 : 1.4; Y.crane.position.z += (cz - Y.crane.position.z) * Math.min(1, realDt * 2);
    const hl = on ? 0.55 + Math.sin(time * 1.7) * 0.2 : 0.4; Y.hook.scale.y = hl * 2; Y.hook.position.y = -0.1 - hl;
    if (!on) { Y.spark.visible = false; continue; }
    const n = Math.ceil(p * 8); Y.ribs.forEach((r, i) => { r.visible = i < n; }); // erst Spanten, dann Beplankung, zuletzt Deck und Bug
    Y.plates.visible = p > 0.45; Y.plates.scale.z = Math.min(1, Math.max(0.05, (p - 0.45) / 0.35)); Y.plates.position.z = -0.775 + 0.775 * Y.plates.scale.z;
    Y.deck.visible = Y.bowP.visible = p > 0.8; Y.keel.visible = true;
    Y.spark.visible = Math.sin(time * 23 + b.pos.x) > 0.2; if (Y.spark.visible) Y.spark.position.set((Math.random() - 0.5) * 0.5, 0.42, -0.7 + Math.random() * 1.4 * Math.max(0.2, p));
  }
}
function updateFx(dt, realDt) {
  yardFx(realDt);
  for (const b of booms) {
    b.t += (b.marker ? realDt : dt) / b.dur; const k = Math.min(1, b.t);
    b.m.scale.setScalar(b.size * Math.sin(k * Math.PI * 0.5) * (1 - k * 0.3)); b.m.material.opacity = 1 - k * k;
    if (!b.marker) { b.m.material.color.set(k < 0.3 ? '#ffe066' : k < 0.6 ? '#ff8a3d' : '#5a5550'); b.m.position.y += dt * 0.6; }
    if (b.t >= 1) { scene.remove(b.m); if (!b.marker) b.m.geometry.dispose(); b.m.material.dispose(); b.done = true; }
  }
  booms = booms.filter(b => !b.done);
  if (cardMode) specials.fx(dt, realDt); // Rakete, Atompilz, Silo-Klappe, Störsender-Kreis
  weather.render(realDt); updateMist(realDt); weatherFx.update(dt, realDt, cardMode && mode === 'game' && weather.active('storm'), WEATHER.fog.drift, cardMode && mode === 'game' && weather.active('sand') ? sandFx : null, cardMode && mode === 'game' ? weather.tornadoAt() : null); // Sturm: Bildschirmschleier; Nebel: Schwaden im Pixel-Shader; Anzeige
  for (const p of puffs) { p.t += dt / p.life; const k = Math.min(1, p.t); p.m.scale.setScalar(p.size * (1 + p.grow * k) * (1 - k * k)); p.m.position.y += p.vy * dt; if (p.t >= 1) { scene.remove(p.m); p.done = true; } }
  puffs = puffs.filter(p => !p.done);
  // Glitzern
  if (graphics().sparks && dt > 0 && deepTiles.length) sparkLife.forEach((s, i) => {
    s.t -= dt; if (s.t <= 0) { const k = deepTiles[(rnd() * deepTiles.length) | 0]; s.x = tc(k % N) + (rnd() - 0.5) * 0.6; s.z = tc((k / N) | 0) + (rnd() - 0.5) * 0.6; s.t = 1.2 + rnd() * 2; }
    const on = s.t < 0.6 ? 1 : 0; m4.makeScale(on, 1, on); m4.setPosition(s.x, 0.01, s.z); sparks.setMatrixAt(i, m4);
  });
  if (sparks) { sparks.visible = graphics().sparks; if (graphics().sparks && dt > 0) sparks.instanceMatrix.needsUpdate = true; }
}
// ---------- Kartenmodus (Steuerung und Oberfläche; Regeln in cards.js) ----------
// Sperrfeuer: n Einschläge über einige Sekunden Spielzeit verteilt (läuft mit der Simulation, steht in der Pause), Schaden an Gegnern im Umkreis r (nicht an Flugzeugen)
const strikes = [], airRuns = [], airMeshes = new WeakMap();
function startScoutFlight(team, now, hq, foe) {
  const run = scoutRun(team, now, hq, foe, W, D);
  airRuns.push(run); return run;
}
// Ziel-Einsätze entlang einer Linie (Rush): Napalm (brennender Streifen), Luftschlag (Bombenreihe), Nebelwand (Nebel, beide Seiten treffen schlechter)
let zones = []; const LINE_MAX = 12;
const NAPALM_M = { sniper: 2.0, ifv: 0.4, soldier: 2.0, atinf: 2.0, pioneer: 1.2, aa: 0.5, sam: 0.5, tank: 0.3, arty: 0.6, mrls: 0.6, medtruck: 0.6, bunker: 0.3, cannon: 0.2, flak: 0.3, coastgun: 0.2 };
const BOMB_M = { sniper: 0.55, ifv: 1.5, tank: 1.5, aa: 1.5, sam: 1.5, arty: 1.5, mrls: 1.5, medtruck: 1.5, pioneer: 1.5, bunker: 1.4, cannon: 1.4, flak: 1.4, coastgun: 1.4, soldier: 0.55, atinf: 0.55 };
const segDist = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)); return Math.hypot(x - a.x - t * dx, z - a.z - t * dz); };
const inSmoke = u => zones.some(z => z.kind === 'smoke' && simTime < z.end && segDist(u.pos.x, u.pos.z, z.a, z.b) < 1.8);
function strikeEnd(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, k = Math.min(1, LINE_MAX / (Math.hypot(dx, dz) || 1));
  return { x: a.x + dx * k, z: a.z + dz * k };
}
// Luftnachschub: Nutzlasten stammen aus CARDS; alte Spielstände mit drop:true enthalten zwei Soldaten.
const dropPayload = kind => CARDS[kind]?.drop;
const savedDropPayload = st => st.payload || (st.kind === 'airassault' ? ['soldier', 'atinf'] : st.kind === 'airdrop' || !st.kind ? ['soldier', 'soldier'] : dropPayload(st.kind)) || ['soldier', 'soldier'];
const pendingDrops = team => strikes.reduce((n, st) => n + (st.drop && st.team === team ? savedDropPayload(st).length : 0), 0);
const dropSlots = team => CARD_CAP - units.filter(u => u.alive && u.team === team && !u.def.building).length - pendingDrops(team);
function dropExplored(team, k) {
  const m = memories[players[team]?.side];
  return k >= 0 && !!m && (m.omni || m.exploredAt[Math.floor(Math.floor(k / N) / IC) * m.RC + Math.floor((k % N) / IC)] >= 0);
}
function dropKnownUnits(team) {
  const m = memories[players[team]?.side];
  return units.filter(u => u.alive && (allied(team, u.team) || m?.visible.has(u)));
}
function dropHQDanger(team, x, z, actual = false) {
  // Bei der Zielwahl nur bekannte HQ-Positionen nutzen (kein Aufklärungs-Orakel).
  if (actual && units.some(u => u.alive && u.type === 'hq' && !allied(u.team, team) && Math.hypot(u.pos.x - x, u.pos.z - z) < 9)) return true;
  const m = memories[players[team]?.side];
  return [...(m?.seen.values() || [])].some(f => f.type === 'hq' && !allied(f.team, team) && Math.hypot(f.x - x, f.z - z) < 9);
}
function dropTileOk(team, kind, type, k, actual = false) {
  if (k < 0 || TH[k] <= 0 || WALL[k] || BRIDGE[k]) return false;
  const legacy = kind === 'airdrop';
  if (!legacy && (!dropExplored(team, k) || (TYPES[type].veh && FOREST[k]))) return false;
  if (!legacy && dropHQDanger(team, ...tileXZ(k), actual)) return false;
  if (actual || legacy) return tileOk({ type, def: TYPES[type] }, k);
  // Belegte Kacheln im Nebel erst bei Ankunft neu prüfen, nicht beim Zielen verraten.
  const [x, z] = tileXZ(k), m = memories[players[team]?.side];
  const knownBuilding = dropKnownUnits(team).some(u => u.def.building && Math.hypot(u.pos.x - x, u.pos.z - z) < u.def.r + 0.75)
    || [...(m?.seen.values() || [])].some(f => f.building && Math.hypot(f.x - x, f.z - z) < TYPES[f.type].r + 0.75);
  return !knownBuilding && (!teamEyes(players[team]?.side).some(e => Math.hypot(e.pos.x - x, e.pos.z - z) <= e.range) || tileOk({ type, def: TYPES[type] }, k));
}
function dropPlan(team, kind, at, payload = dropPayload(kind), actual = false) {
  if (!payload?.length || !at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return null;
  const k = tileAt(at.x, at.z);
  if (k < 0 || TH[k] <= 0 || WALL[k] || BRIDGE[k]) return null;
  // Neue Karten brauchen einen legalen, erkundeten Zielpunkt; bei Ankunft wird auch bei neu belegtem Ziel in der Umgebung gesucht.
  if (!actual && kind !== 'airdrop' && !payload.every(type => dropTileOk(team, kind, type, k))) return null;
  const comp = compOf(k), known = actual ? units : dropKnownUnits(team), out = [];
  if (comp < 0) return null;
  for (const type of payload) {
    const p = findTile(at.x, at.z, n => {
      if (compOf(n) !== comp || !dropTileOk(team, kind, type, n, actual)) return false;
      const [x, z] = tileXZ(n), r = TYPES[type].r;
      if (Math.hypot(x - at.x, z - at.z) > 7) return false;
      return !out.some(o => Math.hypot(o.x - x, o.z - z) < TYPES[o.type].r + r + 0.4) &&
        !known.some(u => u.alive && !stowed(u) && u.def.dom === 'ground' && Math.hypot(u.pos.x - x, u.pos.z - z) < u.def.r + r + 0.35);
    }, 8, false);
    if (!p) return null; out.push({ type, x: p[0], z: p[1] });
  }
  return out;
}
function autoDropTarget(team, kind, obj) {
  const hq = units.find(u => u.alive && u.team === team && u.type === 'hq');
  if (!hq || dropSlots(team) < dropPayload(kind).length) return null;
  // Bisherige Luftlandung behält ihre freie Zielwahl (auch unerforschtes Land).
  if (kind === 'airdrop' && obj && dropPlan(team, kind, obj)) return { x: obj.x, z: obj.z };
  const own = units.filter(u => u.alive && u.team === team && u.def.dom === 'ground' && !u.def.building && !stowed(u));
  own.sort((a, b) => obj ? Math.hypot(a.pos.x - obj.x, a.pos.z - obj.z) - Math.hypot(b.pos.x - obj.x, b.pos.z - obj.z) : 0);
  const known = [...(memories[players[team]?.side]?.seen.values() || [])].filter(f => simTime - (f.t ?? simTime) < 20 && !allied(f.team, team));
  let best = null, bestScore = -Infinity;
  const centers = [obj, ...own.slice(0, 2).map(u => u.pos), hq.pos].filter(Boolean);
  for (const c of centers) for (const r of [0, 3, 6, 9]) for (let i = 0; i < (r ? 8 : 1); i++) {
    const at = { x: c.x + Math.cos(i * Math.PI / 4) * r, z: c.z + Math.sin(i * Math.PI / 4) * r };
    const dist = obj ? Math.hypot(at.x - obj.x, at.z - obj.z) : 0;
    const danger = known.reduce((n, f) => n + (TYPES[f.type].hits.includes('ground') && Math.hypot(at.x - f.x, at.z - f.z) < Math.max(6, TYPES[f.type].range) ? TYPES[f.type].cost : 0), 0);
    const score = -dist - danger * 0.18;
    if (score <= bestScore || !dropPlan(team, kind, at)) continue;
    best = at; bestScore = score;
  }
  return best;
}
function dropFallback(team) {
  cards.healAll(team, true); const t = cards.team(team); if (t) t.healFx = simTime + 3;
  if (team === ME) toast('Luftnachschub: Kein geeigneter Platz – Armee geheilt.', 'ready');
}
// Gemeinsame Vorschau und tatsächliche Platzierung: keine Teilverlegung bei ungültiger Linie.
function fieldAvailable(team,kind){
  const sea=kind==='seamines',count=kind==='trapline'?teamCount(traps,team):mines.filter(m=>!m.dead&&m.team===team&&!!m.sea===sea).length;
  const cap=kind==='trapline'?PION.trapMax:sea?PION.seaMineMax:PION.mineMax;
  return count<cap&&(!sea||WD.some((d,k)=>d>=2&&d!==255&&TH[k]<0));
}
// Feldkarten verteilen immer die volle Anzahl: lange Linie = weiter gestreut, kurze Linie oder Tippen = engmaschig
// (Minen füllen dann Nachbarfelder um die Linie auf). Ungültige Felder (Wand, Einheit, falsches Gelände, keine Sicht)
// werden übersprungen statt die ganze Verlegung zu verwerfen; die Teamobergrenze kürzt höchstens auf den Rest.
function fieldPlan(team,kind,a,b=a){
  const cfg=FIELD_CARDS[kind];if(!cfg||!a||!b||!fieldAvailable(team,kind))return null;
  const sea=kind==='seamines',trap=kind==='trapline',side=players[team]?.side,eyes=teamEyes(side),omni=memories[side]?.omni;
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);if(!Number.isFinite(len))return null;
  const count=trap?teamCount(traps,team):mines.filter(m=>!m.dead&&m.team===team&&!!m.sea===sea).length,cap=trap?PION.trapMax:sea?PION.seaMineMax:PION.mineMax;
  const want=Math.min(cfg.max,cap-count);if(want<=0)return null;
  const ok=k=>{
    if(k<0||WALL[k]||BLOCK[k]||BRIDGE[k]||TRAP[k]||WRECK[k]||(sea?TH[k]>=0||WD[k]<2||WD[k]===255:TH[k]<=0)||trap&&FOREST[k])return false;
    const [x,z]=tileXZ(k);
    if(!omni&&!eyes.some(e=>Math.hypot(e.pos.x-x,e.pos.z-z)<=e.range))return false;
    if(derricks.some(d=>Math.hypot(d.pos.x-x,d.pos.z-z)<1.5)||units.some(u=>u.alive&&!stowed(u)&&u.def.dom!=='air'&&Math.hypot(u.pos.x-x,u.pos.z-z)<u.def.r+.65))return false;
    return trap||!mines.some(m=>m.team===team&&!!m.sea===sea&&tileAt(m.x,m.z)===k);
  };
  // Felder entlang der Linie (auf cfg.length gekürzt), in Reihenfolge
  const L=Math.min(len,cfg.length),ux=len?dx/len:0,uz=len?dz/len:0,steps=Math.max(1,Math.ceil(L/.25)),line=[];
  for(let i=0;i<=steps;i++){const t=i/steps*L,k=tileAt(a.x+ux*t,a.z+uz*t);if(!line.includes(k))line.push(k);}
  const good=line.filter(ok);let ks;
  if(good.length>=want)ks=want===1?[good[good.length>>1]]:Array.from({length:want},(_,i)=>good[Math.round(i*(good.length-1)/(want-1))]);
  else{
    ks=[...good];
    if(!trap){ // Minen: engmaschig mit Nachbarfeldern dicht an der Linie auffüllen
      const seg=(x,z)=>{const t=Math.max(0,Math.min(L,(x-a.x)*ux+(z-a.z)*uz));return Math.hypot(a.x+ux*t-x,a.z+uz*t-z);};
      const near=[];for(const k0 of line){if(k0<0)continue;const [x0,z0]=tileXZ(k0);for(let oz=-2;oz<=2;oz++)for(let ox=-2;ox<=2;ox++){const k=tileAt(x0+ox,z0+oz);if(k<0||line.includes(k)||near.includes(k))continue;const [x,z]=tileXZ(k);if(seg(x,z)<=2.3&&ok(k))near.push(k);}}
      near.sort((p,q)=>seg(...tileXZ(p))-seg(...tileXZ(q)));
      for(const k of near){if(ks.length>=want)break;ks.push(k);}
    }
  }
  return ks.length?ks:null;
}
function placeField(team,kind,a,b){
  const ks=fieldPlan(team,kind,a,b);if(!ks?.length)return false;
  for(const k of ks){const [x,z]=tileXZ(k);if(kind==='trapline')placeTrap(team,k,1,true);else placeMine(team,x,z,kind==='seamines',true);}
  if(kind==='trapline')repathThrough(ks);
  graphicsDirty=shadowDirty=true;return true;
}
function autoFieldLine(team,kind){
  if(!fieldAvailable(team,kind))return null;
  const sea=kind==='seamines',hq=units.find(u=>u.alive&&u.team===team&&u.type==='hq'),foe=units.find(u=>u.alive&&!allied(u.team,team)&&u.type==='hq');
  if(!hq||!foe)return null;
  const dx=foe.pos.x-hq.pos.x,dz=foe.pos.z-hq.pos.z,n=Math.hypot(dx,dz)||1;
  const centers=derricks.filter(d=>!!d.water===sea&&allied(d.owner,team)).map(d=>d.pos);
  if(!sea)centers.push(hq.pos);
  for(const c of centers)for(const distance of [3,5,-3])for(const width of [3,2,1]){
    const x=c.x+dx/n*distance,z=c.z+dz/n*distance,a={x:x-dz/n*width,z:z+dx/n*width},b={x:x+dz/n*width,z:z-dx/n*width};
    if(fieldPlan(team,kind,a,b))return {a,b};
  }
  return null;
}
function clearField(u){
  if(u.jobs?.length)return true;
  const ds=(x,z)=>Math.hypot(x-u.pos.x,z-u.pos.z),side=players[u.team]?.side;
  const candidates=[...traps.filter(t=>!allied(t.team,u.team)).map(t=>({k:t.k})),...mines.filter(m=>!m.sea&&!allied(m.team,u.team)&&m.seen.has(side)).map(m=>({k:tileAt(m.x,m.z)}))].filter(o=>o.k>=0&&ds(...tileXZ(o.k))<6).sort((a,b)=>ds(...tileXZ(a.k))-ds(...tileXZ(b.k)));
  for(const {k} of candidates){if(!reachNear(u,...tileXZ(k)))continue;const i=k%N,j=(k/N)|0;u.jobs=[{kind:'clear',r:{i0:i,i1:i,j0:j,j1:j}}];u.attack=null;u.path=null;return true;}
  return false;
}
function damageFieldWorks(x,z,r,dmg){
  if(!Number.isFinite(dmg)||dmg<30)return;
  for(const t of [...traps])if(t.cardPlaced&&Math.hypot(t.g.position.x-x,t.g.position.z-z)<r){t.hp-=dmg;if(t.hp<=0)removeTrap(t);}
  for(const m of [...mines])if(m.cardPlaced&&Math.hypot(m.x-x,m.z-z)<r)removeMine(m);
}
function lineStrike(team, kind, a, b) {
  if(FIELD_CARDS[kind])return placeField(team,kind,a,b);
  const inside = p => ({ x: Math.max(X0 - HALF + 0.1, Math.min(X1 - HALF - 0.1, p.x)),
    z: Math.max(Z0 - HALF + 0.1, Math.min(Z1 - HALF - 0.1, p.z)) });
  const payload = dropPayload(kind), point = !!payload;
  if (point) {
    a = b || a;
    if (dropSlots(team) < payload.length || !dropPlan(team, kind, a)) return false;
    a = inside(a);
  } else { a = inside(a); b = strikeEnd(a, inside(b)); }
  const hq = units.find(u => u.alive && u.team === team && u.type === 'hq');
  let dx = point ? a.x - (hq?.pos.x ?? a.x - 1) : b.x - a.x;
  let dz = point ? a.z - (hq?.pos.z ?? a.z) : b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length) { dx /= length; dz /= length; } else dx = 1;
  // Die Linie des Einsatzes bis über beide Kartenränder verlängern.
  const edge = (x, z) => Math.min(
    x ? ((x > 0 ? X1 : X0) - HALF - a.x) / x : Infinity,
    z ? ((z > 0 ? Z1 : Z0) - HALF - a.z) / z : Infinity,
  ) + 4;
  const entry = edge(-dx, -dz), exit = edge(dx, dz);
  const speed = Math.max(12, entry / 3), pass = simTime + entry / speed;
  airRuns.push({ team, kind, a, b: point ? a : b, dx, dz, speed, start: simTime, pass, end: pass + exit / speed, entry });
  if (point) { strikes.push({ team, kind, x: a.x, z: a.z, release: pass, t: pass + 1.5, drop: true, payload: payload.slice() }); return true; }
  const count = kind === 'bombrun' ? 7 : 4;
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1), release = pass + length * f / speed;
    const payload = { team, kind, x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, release, t: release + 0.65 };
    if (kind === 'bombrun') Object.assign(payload, { r: 1.9, dmg: 120, exact: true, mult: BOMB_M });
    else if (i === 0) Object.assign(payload, { a, b });
    strikes.push(payload);
  }
  return true;
}
function strikeZone(team, kind, a, b) {
  zones.push({ team, kind, a, b, t0: simTime, end: simTime + (kind === 'smoke' ? 20 : 7), fx: 0 });
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
  if (kind === 'napalm') for (let i = 0; i <= steps; i++) { const k = tileAt(a.x + (b.x - a.x) * i / steps, a.z + (b.z - a.z) * i / steps); if (k >= 0) cutForest(k); }
}
const AIR_STRIKE_ALT = 9;
function removeAirMesh(data) {
  const g = airMeshes.get(data);
  if (!g) return;
  scene.remove(g); g.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  airMeshes.delete(data);
}
function clearAirStrikes() {
  for (const data of [...airRuns, ...strikes]) removeAirMesh(data);
  airRuns.length = strikes.length = zones.length = 0;
}
// Luftschläge und Aufklärer fliegen gerade über die Karte: vor und über Bergen höher
const runAlt = (run, p) => { const n = Math.hypot(run.dx, run.dz) || 1, h = Math.atan2(run.dx / n, run.dz / n); return Math.max(run.kind === 'scout' ? TYPES.drone.alt : AIR_STRIKE_ALT, skyFloor(surfAt, p.x, p.z, h, [-6, -3, 0, 3, 6, 9])); };
function renderAirStrikes(time) {
  for (const run of airRuns) {
    let g = airMeshes.get(run);
    if (!g) {
      g = (run.kind === 'scout' ? MODELS.drone(run.team) : MODELS.bomber(run.team)).g; g.scale.setScalar(run.kind === 'scout' ? 1.5 : dropPayload(run.kind) ? 1.6 : 1.35);
      g.rotation.y = Math.atan2(run.dx, run.dz); markAirFog(g);scene.add(g); airMeshes.set(run, g);
    }
    const p = airRunPosition(run,time);
    g.position.set(p.x, runAlt(run, p), p.z);
    g.visible = allied(run.team, ME) || airVisibleAt(g.position);
  }
  for (const st of strikes) {
    if (st.release == null || time < st.release) continue;
    let g = airMeshes.get(st);
    if (!g) {
      g = new THREE.Group();
      if (st.drop) {
        const payload = savedDropPayload(st);
        for (const [i, type] of payload.entries()) {
          const x = (i - (payload.length - 1) / 2) * 2.4, vehicle = TYPES[type].veh;
          part(g, B(vehicle ? 0.85 : 0.25, vehicle ? 0.35 : 0.38, vehicle ? 0.9 : 0.25), TEAM[st.team].main, x);
          if (vehicle) part(g, B(0.55, 0.25, 0.55), type === 'aa' ? '#b7d5a2' : '#89949f', x, 0.26);
          part(g, B(0.04, 0.65, 0.04), '#c8cdd4', x, 0.45);
          part(g, new THREE.SphereGeometry(0.55, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#f3edc8', x, 0.75);
        }
      } else part(g, B(0.25, 0.38, 0.25), st.kind === 'napalm' ? '#ff8a3d' : '#c8cdd4');
      scene.add(g); airMeshes.set(st, g);
    }
    let f = Math.max(0, Math.min(1, (time - st.release) / (st.t - st.release)));
    if (!st.drop) f *= f;
    g.position.set(st.x, AIR_STRIKE_ALT * (1 - f) + (surfAt(st.x, st.z) + 0.2) * f, st.z);
    g.visible = allied(st.team, ME) || visibleAt(g.position);
  }
}
function updateZones(dt) {
  for (const z of zones) { if (simTime >= z.end) continue; const len = Math.hypot(z.b.x - z.a.x, z.b.z - z.a.z), lit = z.kind === 'napalm' ? Math.min(1, (simTime - z.t0) / 1.2) : 1;
    z.fx -= dt; if (z.fx <= 0) { z.fx = z.kind === 'smoke' ? 0.5 : 0.15; const k = Math.random() * lit, p = new THREE.Vector3(z.a.x + (z.b.x - z.a.x) * k + (Math.random() - 0.5), 0, z.a.z + (z.b.z - z.a.z) * k + (Math.random() - 0.5)); p.y = surfAt(p.x, p.z) + 0.2;
      if (visibleAt(p)) { if (z.kind === 'smoke') puff(p, '#c8cdd4', 0.9 + Math.random() * 0.5, 4, 0.15, 1.2); else puff(p, Math.random() < 0.5 ? '#ff7a2a' : '#ffd166', 0.35, 0.7, 1.2, 0.8); } }
    if (z.kind !== 'napalm') continue; const e = { x: z.a.x + (z.b.x - z.a.x) * lit, z: z.a.z + (z.b.z - z.a.z) * lit };
    for (const v of units) if (v.alive && !rushProtected(v) && !allied(v.team, z.team) && v.def.dom === 'ground' && !stowed(v) && segDist(v.pos.x, v.pos.z, z.a, e) < 1.4) { v.lastBy = z.team; v.hp -= 26 * (NAPALM_M[v.type] ?? 1) * dt * defenseDamage(v); v.hitAt = simTime; updateMembers(v); if (v.hp <= 0) kill(v); } }
  zones = zones.filter(z => simTime < z.end);
}
// Pionier-Panzer (Rush, Inselkarte): sucht am eigenen Ufer die kürzeste gerade Brückenstelle Richtung Ziel, fährt hin und baut Feld für Feld (1,5 s je Feld)
function engineerStep(u, obj) {
  const oc = compOf(tileAt(obj.x, obj.z)), sc = compOf(tileAt(u.pos.x, u.pos.z)); if (oc < 0 || sc < 0 || oc === sc) { u.bplan = null; return false; }
  if (u.bridge) { if (u.bridge.dead) u.bridge = null; else { if (simTime >= u.bridgeT) { finishBridgeTile(u.bridge, u.bridge.built); u.bridgeT = simTime + 1.5; if (u.bridge.built >= u.bridge.tiles.length) u.bridge = null; } u.path = null; return true; } }
  if (!u.bplan || u.bplan.key !== `${sc}|${oc}`) { let best = null, bs = 1e9; const mx = (u.pos.x + obj.x) / 2, mz = (u.pos.z + obj.z) / 2, keep = PION.bridgeMax; PION.bridgeMax = 12;
    for (let dj = -40; dj <= 40; dj++) for (let di = -40; di <= 40; di++) { const k = tileAt(mx + di, mz + dj); if (k < 0 || TH[k] <= 0 || WALL[k] || compOf(k) !== sc) continue;
      for (const [a, b] of N4) { const i = k % N + a, j = ((k / N) | 0) + b; if (!inMap(i, j) || TH[j * N + i] > 0) continue; const pl = planBridge(k, j * N + i); if (pl.err || compOf(pl.b) !== oc) continue;
        const [x, z] = tileXZ(k), sc2 = pl.water.length * 3 + Math.hypot(x - u.pos.x, z - u.pos.z) * 0.3 + Math.hypot(x - obj.x, z - obj.z) * 0.3; if (sc2 < bs) { bs = sc2; best = pl; } } }
    PION.bridgeMax = keep; u.bplan = best ? { key: `${sc}|${oc}`, pl: best } : { key: `${sc}|${oc}`, pl: null }; }
  const pl = u.bplan.pl; if (!pl || BRIDGE[pl.water[0]]) return false; const [ax, az] = tileXZ(pl.a);
  if (Math.hypot(u.pos.x - ax, u.pos.z - az) < 1.3) { u.bridge = makeBridge(u.team, pl); u.bridgeT = simTime + 1.5; u.path = null; return true; }
  if (!(u.path && u.path.length)) u.path = findPath(u, ax, az); return true;
}
// Stellungskarte mit gewähltem Ort: Küstenstellung ans eigene Ufer beim Tipp, sonst an den eigenen Bohrturm beim Tipp (Richtung Gegner versetzt)
function buildAt(team, type, p) {
  if (type === 'supplypost') {
    const d = derricks.filter(d => !d.water && d.owner === team && Math.hypot(d.pos.x - p.x, d.pos.z - p.z) < 1.8).sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) - Math.hypot(b.pos.x - p.x, b.pos.z - p.z))[0];
    return d ? cardSupplyPlace(team, d) : false;
  }
  if (TYPES[type].hits.includes('sea') && !TYPES[type].hits.includes('ground')) return coastBuild(team, type, p);
  const d = derricks.filter(d => !d.water && d.owner === team && Math.hypot(d.pos.x - p.x, d.pos.z - p.z) < 7).sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) - Math.hypot(b.pos.x - p.x, b.pos.z - p.z))[0]; if (!d) return false;
  const foe = units.find(u => u.alive && u.type === 'hq' && !allied(u.team, team)), dx = foe ? Math.sign(foe.pos.x - d.pos.x) * 2 : 0, dz = foe ? Math.sign(foe.pos.z - d.pos.z) * 2 : 0;
  const q = freeSpot(d.pos.x + dx, d.pos.z + dz, type, 8, false); return q ? placeBuilding(team, type, q[0], q[1]) : null;
}
function cardSupplyPlace(team, d) {
  if (units.some(u => u.alive && u.team === team && u.type === 'supplypost' && (u.built < 1 || u.supplyDerrick === d))) return null;
  const comp = compOf(tileAt(d.pos.x, d.pos.z)), foes = [...(memories[players[team]?.side]?.visible || [])].filter(u => u.alive && !allied(u.team, team) && !stowed(u));
  const p = findTile(d.pos.x, d.pos.z, k => {
    const x = tc(k % N), z = tc((k / N) | 0); if (compOf(k) !== comp || Math.hypot(x - d.pos.x, z - d.pos.z) > 7 || canPlace(team, 'supplypost', x, z)) return false;
    return !foes.some(f => Math.hypot(f.pos.x - x, f.pos.z - z) < 8) && !units.some(u => u.alive && !u.def.building && !stowed(u) && u.def.dom === 'ground' && Math.hypot(u.pos.x - x, u.pos.z - z) < 1.5);
  }, 8, false);
  if (!p) return null; const b = placeBuilding(team, 'supplypost', p[0], p[1]); b.supplyDerrick = d; return b;
}
function cardSupplyBuild(team) {
  const foe = units.find(u => u.alive && u.type === 'hq' && !allied(u.team, team));
  const ds = derricks.filter(d => !d.water && d.owner === team).sort((a, b) => foe ? Math.hypot(a.pos.x - foe.pos.x, a.pos.z - foe.pos.z) - Math.hypot(b.pos.x - foe.pos.x, b.pos.z - foe.pos.z) : 0);
  for (const d of ds) { const b = cardSupplyPlace(team, d); if (b) return b; }
  return null;
}
function cardStrike(team, x, z, r, dmg, n) { for (let i = 0; i < n; i++) strikes.push({ team, x, z, r, dmg, t: simTime + 0.4 + i * 0.4 }); }
function updateStrikes() {
  for (let i = airRuns.length - 1; i >= 0; i--) {
    if (simTime < airRuns[i].end) continue;
    removeAirMesh(airRuns[i]); airRuns.splice(i, 1);
  }
  for (let i = strikes.length - 1; i >= 0; i--) { const st = strikes[i]; if (simTime < st.t) continue; strikes.splice(i, 1);
    removeAirMesh(st);
    if (st.drop) {
      const payload = savedDropPayload(st), plan = dropSlots(st.team) >= payload.length && dropPlan(st.team, st.kind || 'airdrop', st, payload, true);
      cards.noteDelivery(st.team, payload.length, plan ? plan.length : 0);
      if (!plan) { dropFallback(st.team); continue; }
      for (const q of plan) {
        const u = spawn(q.type, st.team, q.x, q.z); u.wave = true;
        const stats = stT(st.team); stats.builtN++; stats.builtV += TYPES[q.type].cost;
        if (visibleAt(u.pos)) puff(u.pos.clone().setY(u.pos.y + 1.5), '#e8ecf0', 0.5, 1.2, -0.6);
      }
      continue;
    }
    if (st.kind === 'smoke' || st.kind === 'napalm') { if (st.a) strikeZone(st.team, st.kind, st.a, st.b); continue; }
    const sc = st.exact ? 0.4 : st.r, px = st.x + (rnd() - 0.5) * sc, pz = st.z + (rnd() - 0.5) * sc, p = new THREE.Vector3(px, surfAt(px, pz), pz);
    damageFieldWorks(px,pz,st.r,st.dmg);
    if (visibleAt(p)) { boom(p, 1.1, false); sfxBoom(p, 1); }
    for (const v of units) if (v.alive && !rushProtected(v) && !allied(v.team, st.team) && v.def.dom !== 'air' && !stowed(v)) { const d = Math.hypot(v.pos.x - px, v.pos.z - pz); if (d < st.r && barrierHit(raised(p,.3),raised(v.pos,.3))===null) { v.lastBy = st.team; v.hp -= st.dmg * (st.mult ? st.mult[v.type] ?? 1 : 1) * (1 - d / st.r * 0.6) * defenseDamage(v); v.hitAt = simTime; updateMembers(v); if (v.hp <= 0) kill(v); } }
  }
}
const hangarFree = f => (HANGAR[f.type] || 0) - units.filter(p => p.alive && p.home === f && !p.def.hover).length; // Hubschrauber stehen neben dem Hangar und belegen keinen Platz
const cards = createCardMode({ specialOwner, played: (team, r) => cardPlayed(team, r), used: (team, id) => { if (allied(team, ME)) return; if (!CARDS[id].units) foeIntel(id, false); else if (specials.listening(ME)) foeIntel(id, true); }, /* Befehle und Einsätze immer, Truppenkarten nur mit Abhörstation */ units: () => units, derricks: () => derricks, spawn, freeSpot, goalTiles, findPath: (u, x, z) => findPath(u, x, z), startTakeoff, tell: (team, msg, sfx) => tell(team, msg, sfx), isWater: (x, z) => { const k = tileAt(x, z); return k >= 0 && TH[k] <= 0; }, canHit, allied, stowed, hangarFree,
  rnd: () => rnd(), human, placeBuilding, supplyBuild: cardSupplyBuild, groundSpot: (x, z, type, radius, comp) => freeSpot(x, z, type, radius, false, k => compOf(k) === comp), hasYard: team => units.some(b => b.alive && b.team === team && b.type === 'yard'),
  rigReachable: (d,u) => { const {comp}=seaRegions(2), id=comp[tileAt(u.pos.x,u.pos.z)]; return id>=0 && rigWaters(d,2).has(id); },
  artilleryTargetSafe, seaSpot: rushSeaSpot, launchSpot: rushLaunchSpot, deepWater: (x, z, ship) => { const { comp } = seaRegions(ship.type === 'carrier' ? 3 : 2), id = comp[tileAt(ship.pos.x, ship.pos.z)], k = tileAt(x, z); return id != null && id >= 0 && k >= 0 && comp[k] === id; },
  findPathInRange: (u, x, z, radius, cost = null, target = null) => findPath(u, x, z, u.pos.x, u.pos.z, cost, radius, target && barrierHeights ? (x,z)=>shotClear(u,target,null,{x,z,y:surfAt(x,z)}) : null), attackRange: effRange, shotClear, coverAt:(x,z)=>{const k=tileAt(x,z);return k<0?0:FOREST[k]===1?2:urban?.cover[k]?1:0;},
  now: () => simTime, compAt: (x, z) => compOf(tileAt(x, z)), engineer: (u, obj) => engineerStep(u, obj), boardOrder, cargoUse, coastSpot, loadUnit, coastBuild, pendingDrops, autoDropTarget, fieldAvailable,autoFieldLine,clearField, scoutFlight: startScoutFlight, lineStrike: (...a) => lineStrike(...a), strike: cardStrike,
  visibleFoes: team => [...(memories[players[team]?.side]?.visible || [])].filter(u => u.alive && !rushProtected(u) && !allied(team, u.team) && !stowed(u)),
  seenFoes: team => { const mem = memories[players[team]?.side]; return mem ? [...mem.seen.values()].filter(m => !rushProtected(m) && !allied(m.team, team) && TYPES[m.type].dom !== 'air' && simTime - (m.t ?? simTime) < 20) : []; }, remove: u => kill(u, true), returnToBase, noteBuilt: (team, type) => { const st = stT(team); st.builtN++; st.builtV += TYPES[type].cost; }, over: () => eco.over, dist: (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
  seenTypes: team => { const mem = memories[players[team]?.side], c = {}; if (mem) for (const m of mem.seen.values()) if (!allied(m.team, team) && !TYPES[m.type].building) c[m.type] = (c[m.type] || 0) + 1; return c; },
  lose: team => endGame(!allied(team, ME)) });
// Karriere: Startdeck + nach jedem Sieg eine neue Karte (Wahl aus 3). Die KI bekommt mit den Siegen mehr Karten und wählt geschickter. Speicherung je Gerät.
const CAREER_KEY = 'pixelrts-career-2'; // v2: Kartenstapel mit Kopien – alte Karrieren (pixelrts-career) werden verworfen (Neustart für alle)
try { if (localStorage.getItem('pixelrts-career')) { localStorage.removeItem('pixelrts-career'); store.get('save').then(sv => { if (sv && sv.rush) store.del('save'); }); } } catch {}
const career = (() => { try { return JSON.parse(localStorage.getItem(CAREER_KEY)) || {}; } catch { return {}; } })();
career.wins ??= 0; career.games ??= 0; career.offer ??= null;
// Bereits eingeführte Türme/Wetter; alte Karrieren: alles bis zur erreichten Stufe gilt als bekannt (keine Einführungswelle)
career.seen ??= [...unlockedAt(SPECIAL_UNLOCK, career.wins), ...unlockedAt(WEATHER_UNLOCK, career.wins)];
// Stapel = Anzahl je Karte. Start: Einheiten 2×, Befehle/Haltungen 1×. Neue Kopien sind nach Seltenheit begrenzt.
const startDeck = () => Object.fromEntries(CARD_START.map(id => [id, CARDS[id].units ? 2 : 1]));
career.deck ??= startDeck(); career.ai ??= startDeck();
for (const id of ['hold', 'retreat']) { career.deck[id] ||= 1; career.ai[id] ||= 1; } // seit v368 alle drei Haltungen von Anfang an (auch für die KI)
career.pity ??= {}; career.aiPity ??= {}; career.rewardQueue ??= [];
career.deckSettings ??= { mode: 'simple', priorities: {}, counts: {} };
initDeckSlots(career); // mehrere benannte Decks (v366), das aktive bleibt career.deckSettings
career.recentCards ??= []; // Karten aus dem zuletzt übernommenen Booster
career.coins ??= 0; // Sold für den Booster-Shop (seit v358 statt Booster je Sieg, Feldname bleibt „coins“)
career.packs ??= career.wins; // gekaufte/erhaltene Booster (Einsatz-Garantie der ersten Booster)
const cardCap = deckCardCap;
const expand = deck => Object.entries(deck).flatMap(([id, n]) => CARDS[id] ? Array(Math.min(n, deckCardCap(id))).fill(id) : []); // Kartengrenze gilt auch für ältere KI-Stapel
const saveCareer = () => { if(labBattleState)return; storeActiveDeck(career); try { localStorage.setItem(CAREER_KEY, JSON.stringify(career)); } catch {} };
const playerDeck = () => playableDeck(career.deck, career.deckSettings, career.wins + 1);
const activeDeckSize = () => playerDeck().filter(id => !CARDS[id].stance).length;
const aiDeck = () => expand(career.ai); // eigener Stapel der KI: wächst bei jedem Sieg des Spielers nach denselben Regeln (1 neue Karte, 1 Verstärkung)
// Einstieg bewusst langsamer: Kartenrhythmus und Reaktionszeit steigen mit der Karrierestufe.
const rushDifficulty = wins => ({
  skill: [0.05, 0.12, 0.45, 0.58, 0.68, 0.78, 0.88, 0.96][wins] ?? 1,
  aiTempo: [1.7, 1.45, 1.02][wins] ?? 1,
  aiStart: [8, 6][wins] ?? 1,
  playerDrain: [0.7, 0.82][wins] ?? 1,
});
// Karte wächst behutsam: Stufe 1–4 = 84 × 36, alle vier Siege +6 Felder auf der langen Seite, maximal 180; Tiefe wächst im 6er-Raster.
// Kartenform je Stufe: 0 = durchgehendes Land, 1/2 = Meeresarm mit 1 bzw. 2 Brücken (ab Stufe 3), -1 = zwei Inseln ohne Brücke (später, mit Transportschiffen)
function cardSplit() { const v = career.wins < 3 ? [0] : career.wins < 6 ? [0, 0, 1, 2] : [0, 1, 2, -1, -1]; return v[Math.floor(Math.random() * v.length)]; } // -1 = Inseln ohne Brücke (Transportschiffe)
// Brücken über den Meeresarm bei x ≈ 0: Reihen, in denen Land – Wasser (≤ Brückenlänge) – Land quer liegt; bei zwei Brücken möglichst weit auseinander
function cardBridges(n) {
  const pick=planFrontBridges(worldData(),n,PION.bridgeMax);
  for (const pl of pick) { const b = makeBridge(null, pl); for (let t = 0; t < pl.water.length; t++) finishBridgeTile(b, t); b.hp = 1e9; } // im Rush unzerstörbar
}
function cardLinked() { const [a, b] = previewSlots.map(i => sites()[i]); if (!a || !b) return false; const u = { type: 'tank', def: TYPES.tank, pos: new THREE.Vector3(a[0], 0, a[1]) }, p = findPath(u, b[0], b[1], a[0], a[1]); const e = p && p[p.length - 1]; return !!e && Math.hypot(e.x - b[0], e.y - b[1]) < 4; }
const cardMapSize = () => Math.min(180, 84 + 6 * Math.floor(career.wins / 4));
const lockedCards = () => CARD_UNLOCKS.filter(id => !career.deck[id]);
// Rush-Wertung: Punkte und Dauer sind relativ zur Karte, Kontrolle aus dem zeitlichen Verlauf.
const bonusText = stars => { const [e, l] = starBonus(stars); return `+${Math.round(e * 100)} % Chance auf episch · +${Math.round(l * 100)} % auf legendär`; };
const ratingClamp = n => Math.max(0, Math.min(100, n));
function rushRating(win) {
  const s = stT(ME), t = cards.team(ME), r = t.rating || {}, start = cards.startPts(), total = Math.max(1, derricks.length);
  const samples = stats.samples, share = row => (row[ME]?.tw || 0) / total;
  let area = 0, elapsed = 0;
  for (let i = 1; i < samples.length; i++) {
    const dt = Math.max(0, samples[i].t - samples[i - 1].t);
    area += dt * (share(samples[i]) + share(samples[i - 1])) / 2; elapsed += dt;
  }
  const finalShare = derricks.filter(d => d.owner === ME).length / total;
  const control = elapsed ? area / elapsed : finalShare;
  const points = ratingClamp(100 * t.pts / start);
  const ratio = s.lostV ? s.killV / s.lostV : s.killV ? Infinity : null;
  const combat = ratio === null ? 80 : ratingClamp(ratio <= 1 ? 60 * ratio : 60 + 20 * (ratio - 1));
  const target = 240 * (cards.state().scale || 1) * (cards.state().islands ? 1.35 : 1);
  const time = ratingClamp(100 * target / Math.max(1, simTime));
  // Keine Strafe für Abwarten. Nur tatsächlich abgewickelte Verstärkungen zählen.
  const picked = r.picked || 0, used = r.used || 0, requested = r.requested || 0, delivered = r.delivered || 0;
  const delivery = requested ? ratingClamp(100 * delivered / requested) : 100;
  const utilization = picked ? ratingClamp(100 * used / picked) : 100;
  const rerolls = r.rerolls || 0, rerollScore = 100 * (picked + 3) / (picked + 3 + rerolls);
  const efficiency = r.picked == null ? 80 : .6 * delivery + .25 * utilization + .15 * rerollScore;
  const metrics = [
    { name: 'Gebietskontrolle', weight: 30, value: ratingClamp(control * 100), detail: `${Math.round(control * 100)} % der Bohrtürme im Mittel` },
    { name: 'Siegpunkte', weight: 25, value: points, detail: `${Math.round(t.pts)} / ${start} Punkte` },
    { name: 'Kampfeffizienz', weight: 20, value: combat, detail: `${Math.round(s.killV)} zerstört / ${Math.round(s.lostV)} verloren (Wert)` },
    { name: 'Spieldauer', weight: 15, value: time, detail: `${fmtT(simTime)} · Ziel ${fmtT(target)}` },
    { name: 'Karteneffizienz', weight: 10, value: efficiency, detail: r.picked == null ? 'Keine vollständigen Kartendaten' : `${picked} gewählt · ${used} genutzt${requested ? ' · ' + delivered + '/' + requested + ' Verstärkungen' : ''} · ${rerolls} neu gewürfelt · ${t.stash?.length || 0} im Vorrat${r.partial ? ' (seit Laden)' : ''}` }
  ];
  const score = Math.round(metrics.reduce((sum, m) => sum + m.value * m.weight / 100, 0));
  const stars = !win ? 0 : score >= 85 ? 3 : score >= 70 ? 2.5 : score >= 55 ? 2 : score >= 40 ? 1.5 : 1;
  const title = ({ 0: 'Niederlage', 1: 'Hart erkämpfter Sieg', 1.5: 'Solider Sieg', 2: 'Guter Sieg', 2.5: 'Souveräner Sieg', 3: 'Überragender Sieg' })[stars];
  const minPts = samples.reduce((min, row) => Math.min(min, row[ME]?.pts ?? start), r.minPts ?? start);
  const awards = win ? [
    [finalShare >= .8, 'Gebietsherrscher', 'Mindestens 80 % der Bohrtürme am Ende kontrolliert'],
    [points >= 90, 'Unaufhaltsam', 'Mindestens 90 % der Startpunkte behalten'],
    [minPts <= start * .2, 'Comeback', 'Mit höchstens 20 % der Startpunkte noch gesiegt'],
    [simTime <= target * .65, 'Blitzsieg', 'Deutlich unter der Zielzeit gewonnen'],
    [s.killV > 0 && s.killV >= 3 * s.lostV, 'Taktikmeister', 'Mindestens dreifacher zerstörter Einheitenwert'],
    [s.builtV > 0 && s.lostV <= .2 * s.builtV, 'Lebensretter', 'Höchstens 20 % des gebauten Werts verloren']
  ].filter(a => a[0]) : [];
  return { win, score, stars, title, metrics, awards };
}
let ratingAnimation = 0;
function renderRushRating(result) {
  const el = $('endRating'), { win, score, stars, title, metrics, awards } = result;
  const animated = win && !matchMedia('(prefers-reduced-motion: reduce)').matches, light = params.graphics === 'save';
  const best = metrics.reduce((a, b) => b.value > a.value ? b : a), worst = metrics.reduce((a, b) => b.value < a.value ? b : a);
  const end = $('end'); end.classList.toggle('rush-reveal', animated);
  const path = 'M32 2 41 21 62 24 47 39 51 61 32 51 13 61 17 39 2 24 23 21Z';
  el.hidden = false; el.dataset.fx = animated ? params.graphics : 'save';
  el.innerHTML = `<div class="ratingStars" role="img" aria-label="${stars.toLocaleString('de-DE')} von 3 Sternen">${[0, 1, 2].map(i => { const fill = Math.max(0, Math.min(1, stars - i)); return `<span class="ratingStar${!animated && fill ? ' landed' : ''}" data-fill="${fill}"><svg viewBox="0 0 64 64" aria-hidden="true"><path class="starBase" d="${path}"/><path class="starGold" d="${path}" style="clip-path:inset(0 ${(1-fill)*100}% 0 0)"/></svg></span>`; }).join('')}</div>
    <b class="ratingTitle">${title}</b><div class="ratingScore"><b>${animated ? 0 : score}</b> / 100</div>
    <details class="ratingDetails"><summary>Rundenanalyse${awards.length ? ` · ${awards.length} Auszeichnung${awards.length === 1 ? '' : 'en'}` : ''}</summary><div class="ratingMetrics">${metrics.map(m => `<div class="ratingMetric"><div><b>${m.name}</b><span>${Math.round(m.value)} %</span></div><div class="ratingTrack"><i style="width:${m.value}%;--rating-color:${m.value >= 80 ? '#75cf8a' : m.value >= 50 ? '#e2b84a' : '#ef8175'}"></i></div><small>${m.detail}</small></div>`).join('')}</div>
    <div class="ratingFeedback">Stark: ${best.name} · Potenzial: ${worst.name}</div>
    ${awards.length ? `<div class="ratingAwards">${awards.map(a => `<span title="${a[2]}"><b>${a[1]}</b><small>${a[2]}</small></span>`).join('')}</div>` : ''}</details>`;
  const mh = el.querySelector('.ratingMetrics')?.outerHTML || '', fb = el.querySelector('.ratingFeedback')?.outerHTML || '';
  $('endAnalysis').innerHTML = `<b class="eaHead">Rundenanalyse</b>${mh}${fb}`; el.querySelector('.ratingDetails').open = matchMedia('(min-width:1024px) and (min-height:600px), (orientation:landscape) and (max-height:500px)').matches; // Breitbild und quer: Analyse als eigene Spalte, Auszeichnungen links
  const token = ++ratingAnimation;
  if (!animated) { if (win) { uiSfx('ratingStar' + Math.ceil(stars)); setTimeout(() => { if (token === ratingAnimation && !$('end').hidden) uiSfx('tada'); }, 420); } return; }
  const nodes = [...el.querySelectorAll('.ratingStar')], counter = el.querySelector('.ratingScore b'), startAt = performance.now(); let tada = false;
  const schedule = () => light ? setTimeout(() => frame(performance.now()), 100) : requestAnimationFrame(frame);
  function frame(now) {
    if (token !== ratingAnimation) return;
    const elapsed = now - startAt, finish = $('end').hidden || document.hidden;
    const progress = Math.max(0, Math.min(1, (elapsed - 800) / 2500));
    const value = finish ? score : Math.round(score * progress); if (counter.textContent !== String(value)) counter.textContent = value;
    nodes.forEach((node, i) => {
      if (+node.dataset.fill && !node.classList.contains('landed') && (finish || elapsed >= 750 + 850 * i)) {
        node.classList.add('landed');
        if (!finish) uiSfx('ratingStar' + (i + 1));
      }
    });
    // Nach dem letzten Stern ein kurzes Tada (einmal je Endbildschirm)
    if (!finish && !tada && nodes.filter(n => +n.dataset.fill).every(n => n.classList.contains('landed'))) { tada = true; setTimeout(() => { if (token === ratingAnimation && !$('end').hidden) uiSfx('tada'); }, 420); }
    if (!finish && elapsed < 3500) schedule();
    else end.classList.remove('rush-reveal');
  }
  schedule();
}
function cardEnd(win) {
  const result = rushRating(win); renderRushRating(result);
  career.games++; lastPack = null; // Anzeige des letzten Boosters gehört nur zum abgeschlossenen Sieg
  // Sold nach Ergebnis und Leistung statt Booster je Sieg; Booster gibt es im Shop. Die KI wächst weiter mit jedem Sieg des Spielers.
  lastCoins = matchCoins({ win, stars: result.stars, score: result.score, awards: result.awards?.length || 0, foeLeft: rushFoeLeft() });
  if (win) lastCoins.label = result.title;
  career.coins = (career.coins || 0) + lastCoins.coins;
  if (win) { career.wins++; aiBooster(); }
  saveCareer(); renderReward(); renderFoeCards();
  // Rush-Ende: Leistungswertung, Belohnung und nächste Stufe
  $('end').classList.add('rush'); $('endSub').textContent = `Dauer ${fmtT(simTime)}`;
  $('again').innerHTML = `${win ? 'Nächste Stufe' : 'Nochmal'}<small style="display:block;font-size:12px;opacity:.8">Stufe ${career.wins + 1}</small>`; $('again').classList.add('primary'); $('endShare').classList.remove('primary');
}
// Restpunkte des stärksten Gegners relativ zum Start (wenig = Gegner fast besiegt = knappe Niederlage)
function rushFoeLeft() { try { const S = cards.state(), start = cards.startPts() || 1; const left = Object.keys(S.teams || {}).filter(t => !allied(t, ME)).map(t => S.teams[t].pts / start); return left.length ? Math.max(...left) : 1; } catch { return 1; } }
function aiBooster() { const o = packFor(career.ai, career.aiPity, career.wins); if (!o) return; for (const p of o.pack) career.ai[p.id] = p.kind === 'new' ? 1 : Math.min(cardCap(p.id), (career.ai[p.id] || 0) + 1); }
// alte Belohnung (Wahl aus „fresh“/„known“) in einen Booster umwandeln
function packOffer() { const o = career.offer; if (!o) return null; if (Array.isArray(o)) { career.offer = null; return null; } if (!o.pack) { const pack = [...(o.known || []).filter(id => (career.deck[id] || 0) < cardCap(id)).map(id => ({ id, kind: 'more' })), ...(o.fresh ? [{ id: o.fresh[0], kind: 'new' }] : [])]; career.offer = pack.length ? { pack } : null; saveCareer(); } return career.offer; }
let lastPack = null; // zuletzt geöffneter Booster (für die Anzeige im Endfenster)
let lastCoins = null; // Sold der zuletzt beendeten Partie (Anzeige im Endfenster)
const packLabel = p => p.kind === 'new' ? 'neu' : `×${career.deck[p.id] || 0} → ×${(career.deck[p.id] || 0) + 1}`;
const coinFmt = n => `${COIN_SVG}<b>${Math.round(n).toLocaleString('de-DE')}</b><small>Sold</small>`;
// Booster-Shop: Kontostand, Fortschritt zum nächsten Booster und Kaufknöpfe. Ein offener (alter) Booster wird zuerst geöffnet.
function shopHtml() {
  const coins = career.coins || 0, full = !packFor(career.deck, { ...career.pity }, Math.max(1, career.wins), 1, Math.random, career.packs + 1);
  const fill = Math.min(100, 100 * coins / BOOSTER_PRICE);
  const items = SHOP.map(it => `<button class="shopBuy${it.epic ? ' elite' : ''}" data-shop="${it.id}" ${!full && coins >= it.price ? '' : 'disabled'}><span class="sbName"><b>${it.name}</b><small>${it.desc}</small></span><span class="sbPrice">${COIN_SVG}${it.price}</span></button>`).join('');
  return `<div class="shopBox" aria-label="Booster-Shop"><div class="shopHead"><b>Booster-Shop</b><span class="shopCoins" aria-label="${coins} Sold">${coinFmt(coins)}</span></div>`
    + (full ? '<small class="shopNote">Sammlung vollständig – nichts mehr zu kaufen.</small>' : `<div class="shopTrack" role="progressbar" aria-valuemin="0" aria-valuemax="${BOOSTER_PRICE}" aria-valuenow="${Math.min(coins, BOOSTER_PRICE)}"><i style="width:${fill}%"></i></div><small class="shopNote">${coins >= BOOSTER_PRICE ? `Reicht für ${Math.floor(coins / BOOSTER_PRICE)} Booster` : `Noch ${BOOSTER_PRICE - coins} Sold bis zum nächsten Booster`}</small>`)
    + `<div class="shopItems">${items}</div></div>`;
}
function rewardHtml(showReceived = true) {
  const o = packOffer();
  const button = o ? `<button class="packBtn" data-reward="open"><span class="pbIco"><img src="./brand.png" alt=""></span><span><b>Booster öffnen</b><small>${o.pack.length} Karten${o.pack.some(p => p.kind === 'new') ? ' · ' + o.pack.filter(p=>p.kind==='new').length + ' davon neu' : ''}${career.rewardQueue.length ? ' · ' + career.rewardQueue.length + ' weitere Booster warten' : ''}</small>${(o.stars || 1) > 1 ? '<small class="rewardBonus">' + bonusText(o.stars) + '</small>' : ''}</span></button>` : shopHtml();
  const received = showReceived && lastPack ? `<b class="rt">Neu in deiner Sammlung:</b><div class="rgrid rgot">${lastPack.map(p => cardTile(p.id, '', false, p.label, true)).join('')}</div>` : '';
  return button + received;
}
// Endfenster: verdienter Sold dieser Partie
function earnedHtml() {
  const c = lastCoins; if (!c) return '';
  return `<div class="coinEarn${stats.win ? ' win' : ''}"><span class="ceAmount">+${c.coins}${COIN_SVG}<small>Sold</small></span><span class="ceText"><b>${c.label}</b><small>${c.bonus ? `${c.base} Grundbetrag + ${c.bonus} für Auszeichnungen` : stats.win ? 'Sold für den Sieg' : 'Sold für den Einsatz – je knapper, desto mehr'}</small></span></div>`;
}
function renderReward() { const el = $('endReward'); el.hidden = !cardMode; if (!cardMode) return; el.innerHTML = earnedHtml() + rewardHtml(); el.insertAdjacentHTML('beforeend', `<span class="rt rinfo">Stufe ${career.wins + 1} · Deck ${activeDeckSize()} Karten</span>`); }
function takeReward(key) {
  if (key !== 'open') return; const o = packOffer(); if (!o) return;
  openPack({ pack: o.pack.map(p => ({ ...p, rarity: CARDS[p.id].rarity, label: packLabel(p) })), tile: (id, label) => cardTile(id, '', false, label, true), detail: id => cardDetail(id).split('\n').slice(1).join('\n'), packImg: './brand.png', sfx: uiSfx, effects: params.graphics,
    onDone: action => {
      const got = [];
      o.pack.forEach(p => { const label = packLabel(p); if (p.kind === 'new') career.deck[p.id] = Math.max(1, career.deck[p.id] || 0); else if ((career.deck[p.id] || 0) < cardCap(p.id)) career.deck[p.id]++; else return; got.push({ id: p.id, label }); });
      career.offer = null; while (!career.offer && career.rewardQueue.length) { const q = career.rewardQueue.shift(); career.offer = packFor(career.deck, career.pity, typeof q === 'number' ? q : q.wins, typeof q === 'number' ? 1 : q.stars); } lastPack = got; career.recentCards = got.map(p => p.id); saveCareer(); refreshReward(); renderRushTitle();
      if (action === 'deck') openDeck();
    } });
}
// Endbildschirm: eingesetzte Karten des Gegners (jede Karte einmal, mit Anzahl), aufklappbar dazu sein ganzes Deck
function renderFoeCards() {
  const el = $('endFoe'), S = cardMode && cards.state(); el.hidden = !S?.teams; if (el.hidden) return;
  const foes = Object.keys(S.teams).filter(t => !allied(t, ME)), played = {};
  for (const t of foes) for (const [id, n] of Object.entries(S.teams[t].played || {})) if (CARDS[id]) played[id] = (played[id] || 0) + n;
  const byUse = Object.entries(played).sort((a, b) => b[1] - a[1] || CARDS[a[0]].name.localeCompare(CARDS[b[0]].name));
  const total = byUse.reduce((a, [, n]) => a + n, 0), deck = foes.some(t => !human(t)) ? Object.entries(career.ai).filter(([id, n]) => CARDS[id] && n > 0) : [];
  const order = (a, b) => (played[b[0]] ? 1 : 0) - (played[a[0]] ? 1 : 0) || CARDS[a[0]].name.localeCompare(CARDS[b[0]].name);
  el.querySelector('summary').textContent = `Karten des Gegners (${byUse.length} verschiedene)`;
  $('endFoeBody').innerHTML = (byUse.length ? `<span class="rt">${total} Karten eingesetzt, jede nur einmal gezeigt</span><div class="rgrid">${byUse.map(([id, n]) => cardTile(id, '', false, n + '× gespielt', true)).join('')}</div>` : '<span class="rt">Der Gegner hat keine Karte eingesetzt.</span>')
    + (deck.length ? `<details class="foeDeck"><summary>Ganzes Deck des Gegners (${deck.length} Karten)</summary><span class="rt">Alle Karten, die der Gegner besitzt – auch die, die er diesmal nicht gespielt hat.</span><div class="rgrid">${deck.sort(order).map(([id, n]) => cardTile(id, played[id] ? '' : 'data-unplayed="1"', false, n + '× im Deck', true)).join('')}</div></details>` : '');
}
function refreshReward() { renderReward(); if (!$('gallery').hidden) renderGallery(); }
document.addEventListener('click', e => { const b = e.target.closest?.('[data-reward]'); if (b && !b.disabled) takeReward(b.dataset.reward); const s = e.target.closest?.('[data-shop]'); if (s && !s.disabled) buyPack(s.dataset.shop); });
// Booster kaufen: Sold abziehen, Booster zusammenstellen und sofort öffnen. Der Elite-Booster erzwingt die Epik-Garantie.
function buyPack(id) {
  const it = SHOP.find(x => x.id === id); if (!it || packOffer() || (career.coins || 0) < it.price) return;
  const pity = it.epic ? { ...career.pity, epic: Math.max(4, career.pity.epic || 0) } : career.pity;
  const o = packFor(career.deck, pity, Math.max(1, career.wins), it.stars, Math.random, career.packs + 1); if (!o) return;
  if (it.epic) career.pity = pity;
  career.coins -= it.price; career.packs++; career.offer = o; saveCareer(); refreshReward(); renderRushTitle(); takeReward('open');
}

// Ausführlicher Kartentext für Tooltip (Maus) bzw. langes Drücken (Touch): erste Zeile = Titel, Rest = Erklärung
const { cardImg, cardTile } = createCardArt(thumb); // Kartengrafik in card-art.js
// Kartensammlung und Deckbau (gallery.js)
const { openDeck, openCollection, renderGallery, deckStage } = createGallery({
  get $() { return $; },
  get activeDeckSize() { return activeDeckSize; },
  get cardCap() { return cardCap; },
  get cardTile() { return cardTile; },
  get career() { return career; },
  get renderReward() { return renderReward; },
  get renderRushTitle() { return renderRushTitle; },
  get rewardHtml() { return rewardHtml; },
  get saveCareer() { return saveCareer; },
  get cardImg() { return cardImg; },
  get uiSfx() { return uiSfx; }
});
const realSec = gs => Math.ceil(gs / (GAME_SPEED * params.speed));
function cardTimers(ct) {
  const out = Object.entries(ct.buffs).filter(([, t]) => t > simTime).map(([k, t]) => `<span>${BUFF_NAMES[k]} ${realSec(t - simTime)} s</span>`);
  const sc = airRuns.filter(r => r.kind === 'scout' && r.team === ME && r.end > simTime).sort((a,b)=>b.end-a.end)[0]; if (sc) out.push(`<span>Erkunden ${realSec(sc.end - simTime)} s</span>`);
  return out.join('');
}
const BUFF_SYM = { acc: 'target', range: 'binoc', speed: 'bolt', armor: 'shield', rapid: 'ammo', spirit: 'star' }, SYM_IMG = {};
function symImg(k) { const n = BUFF_SYM[k] || k; if (!(n in SYM_IMG)) { const src = symbol(n); SYM_IMG[n] = null; if (src) { const im = new Image(); im.onload = () => { SYM_IMG[n] = im; }; im.src = src; } } return SYM_IMG[n]; }
function buffFx(g, us) { // welche Befehls-Symbole gerade über dieser Gruppe stehen
  const out = [], shot = us.some(u => simTime - (u.shotT ?? -99) < 1.2), moving = us.some(u => rushIndicatorState(u, simTime, false).moving);
  for (const k of ['acc', 'rapid']) if (shot && cards.buffOn(g.team, k)) out.push(k);
  if (moving && cards.buffOn(g.team, 'speed')) out.push('speed');
  for (const k of ['armor', 'range']) if (cards.buffOn(g.team, k)) out.push(k);
  return out;
}
const BUFF_NAMES = { acc: 'Präzision', range: 'Weitsicht', speed: 'Eilmarsch', armor: 'Panzerung', rapid: 'Schnellfeuer', smoke: 'Nebel', regen: 'Sanitäter', spirit: 'Kampfgeist' };
let camUserT = 0; // letzte Kamerabewegung durch den Spieler (Frontkamera pausiert 8 s)
// Verteidigung im Labor: Engine-Adapter für den reinen Missionszustand.
let defenseMoveId=null,defenseUiKey='',defenseMessage='',defenseIntroStep=0;
function defenseState(){return labBattleState?.battle?.mission==='defense'&&cards.state()?.mission?.id==='defense'?cards.state().mission:null;}
function defenseHidden(u){return !!(defenseState()?.phase==='prepare'&&u.defenseNewEnemy);}
let defenseBases={};
const defenseHome=team=>defenseBases[team];
const defenseAirfield=team=>units.find(u=>u.alive&&u.type==='airfield'&&u.team===team&&u.built>=1);
const defenseEnemy=()=>Object.keys(players).find(t=>!allied(t,ME));
const defenseDeck=()=>cards.team(ME).deck;
function setupDefenseTowers(){
  const h=defenseHome(ME),e=defenseHome(defenseEnemy());if(!h||!e)throw Error('Verteidigung: Startplätze fehlen.');
  for(const d of derricks){
    if(!d.water)setBlock(d.pos.x,d.pos.z,0,-1);
    scene.remove(d.g);if(d.zone)scene.remove(d.zone);
    d.g.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
  }
  derricks=[];
  const comp=compOf(tileAt(h.pos.x,h.pos.z));
  const positions=defenseAllTowers({...worldData(),BLOCK,urban},h.pos,e.pos,k=>compOf(k)===comp);
  if(!positions)throw Error('Kein Platz für vier Bohrtürme – bitte anderen Seed wählen.');
  for(const p of positions){
    FOREST[tileAt(p.x,p.z)]=0;
    const d=addDerrick(p.x,p.z,-1);d.startOwner=p.side===0?ME:defenseEnemy();d.owner=d.claim=d.startOwner;d.prog=1;d.flag.material.color.set(TEAM[d.owner].main);
  }
  mapInfo.oilSpots=positions.map(p=>[p.x,p.z,-1]);terrainDirty=true;
  for(const m of Object.values(memories))m.towers.clear();
}
function defenseUsable(id){
  const c=CARDS[id];if(!c||!isDeploymentCard(id))return false;
  const list=units.filter(u=>u.alive&&u.team===ME&&!u.def.building);
  if(c.units){
    if(list.length+c.units.reduce((n,[,qty])=>n+qty,0)>CARD_CAP)return false;
    for(const [type,qty] of c.units){
      const d=TYPES[type],limit=RUSH_ACTIVE_LIMITS[type];
      if(limit&&list.filter(u=>u.type===type).length+qty>limit)return false;
      if(d.dom==='air'&&!defenseAirfield(ME))return false;
    }
  }
  return true;
}
function defenseZone(p,team){
  const home=defenseHome(team),other=defenseHome(team===ME?defenseEnemy():ME);
  return !!home&&!!other&&inDefenseZone(p,home.pos,other.pos);
}
function defensePositionOk(type,team,x,z,skip=null,planned=[]){
  const k=tileAt(x,z),def=TYPES[type],p={x,z};
  if(k<0||!defenseZone(p,team)||def.dom==='air'&&!defenseAirfield(team))return false;
  if(def.dom!=='air'&&!tileOk({type,def},k))return false;
  if(def.dom==='ground'&&compOf(k)!==compOf(tileAt(defenseHome(team).pos.x,defenseHome(team).pos.z)))return false;
  if(def.building&&(FOREST[k]||BRIDGE[k]))return false;
  const others=units.filter(u=>u.alive&&u!==skip).map(u=>({type:u.type,def:u.def,x:u.pos.x,z:u.pos.z}));
  return ![...others,...planned].some(o=>(o.def.dom===def.dom||o.def.building&&def.dom==='ground')&&Math.hypot(o.x-x,o.z-z)<o.def.r+def.r+.25);
}
function defensePlan(types,team,x,z,exact=false){
  const out=[];
  for(const type of types){
    let spot=null;
    const ci=ti(x),cj=ti(z),max=exact?1:5;
    search:for(let r=0;r<max;r++)for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
      if(Math.max(Math.abs(i),Math.abs(j))!==r)continue;
      const px=tc(ci+i),pz=tc(cj+j);
      if(defensePositionOk(type,team,px,pz,null,out)){spot={type,def:TYPES[type],x:px,z:pz};break search;}
    }
    if(!spot)return null;out.push(spot);
  }
  return out;
}
function defenseSpawn(type,team,x,z,count=true){
  const u=spawn(type,team,x,z);u.defenseUnit=true;
  if(u.def.dom==='air'){u.home=defenseAirfield(team);u.pos.y=Math.max(u.def.alt??8,surfAt(x,z)+1);u.g.position.copy(u.pos);}
  if(count){const stat=stT(team);if(u.def.building)stat.bldN++;else stat.builtN++;stat.builtV+=u.def.cost;}
  return u;
}
function placeDefenseCard(x,z){
  const s=defenseState(),id=s?.selected,c=CARDS[id];
  if(s?.phase!=='prepare'||!c||!defenseUsable(id))return false;
  const list=c.units?c.units.flatMap(([type,n])=>Array(n).fill(type)):[c.build];
  if(!defensePositionOk(list[0],ME,tc(ti(x)),tc(ti(z))))return false;
  const plan=defensePlan(list,ME,x,z);if(!plan)return false;
  for(const p of plan)defenseSpawn(p.type,ME,p.x,p.z);
  commitDefenseCard(s,defenseDeck(),defenseUsable);defenseMoveId=null;defenseMessage='';updateFog(true);graphicsDirty=shadowDirty=true;return true;
}
function moveDefenseUnit(u,x,z){
  if(defenseState()?.phase!=='prepare'||!u||u.team!==ME||!u.defenseUnit||u.def.building||u.deployment)return false;
  x=tc(ti(x));z=tc(ti(z));if(!defensePositionOk(u.type,ME,x,z,u))return false;
  u.pos.set(x,u.def.dom==='air'?Math.max(u.def.alt??8,surfAt(x,z)+1):u.def.dom==='sea'?0:surfAt(x,z),z);u.g.position.copy(u.pos);u.anchor.set(x,0,z);u.ip0=u.ip1=null;defenseMoveId=null;graphicsDirty=shadowDirty=true;return true;
}
function defenseReinforcements(){
  const s=defenseState(),team=defenseEnemy(),a=defenseHome(team),b=defenseHome(ME);
  if(!a||!b)return;
  const plan=planDefenseReinforcements(s,team,ME,a.pos,b.pos,D);
  for(const {type,x,z} of plan){
    if(TYPES[type].dom==='air'&&!defenseAirfield(team))continue;
    if(units.filter(u=>u.alive&&u.team===team&&u.defenseUnit).length>=CARD_CAP)break;
    const p=findTile(x,z,k=>defensePositionOk(type,team,tc(k%N),tc((k/N)|0)),Math.max(W,D),false);
    if(!p)continue;
    const u=defenseSpawn(type,team,p[0],p[1]);u.defenseNewEnemy=true;u.shown=false;u.g.visible=false;registerDeployment(s,u);
  }
}
function resetDefenseUnits(){
  for(const shot of shots)scene.remove(shot.m);shots=[];clearAirStrikes();
  for(const w of wrecks){scene.remove(w.g);if(w.pool){scene.remove(w.pool);w.pool.material.dispose();}}wrecks=[];WRECK.fill(0);
  const s=defenseState();
  for(const r of missingDeployments(s,units)){
    const u=defenseSpawn(r.type,r.team,r.anchor.x,r.anchor.z,false);
    u.defenseId=r.id;u.deployment={...r.anchor};u.defenseNewEnemy=false;u.shown=true;
  }
  for(const u of units)if(resetDeployment(u)){
    const p=u.deployment;u.pos.set(p.x,u.def.dom==='air'?Math.max(u.def.alt??8,surfAt(p.x,p.z)+1):u.def.dom==='sea'?0:surfAt(p.x,p.z),p.z);u.g.position.copy(u.pos);u.g.rotation.set(0,p.heading,0);u.anchor.set(p.x,0,p.z);u.anchorUnit=null;
    u.state=u.def.dom==='air'?'fly':null;if(u.def.dom==='air')u.home=defenseAirfield(u.team);if(SUPPLY[u.type])u.sup=SUPPLY[u.type].sup;u.ip0=u.ip1=null;updateMembers(u);
  }
  for(const t of Object.values(cards.state().teams))t.buffs={};
  graphicsDirty=shadowDirty=true;
}
function prepareDefense(retry=false){
  setPaused(true,'Vorbereitung');defenseMoveId=null;defenseMessage=retry?'Keine Bodentruppen mehr – gleiche Welle erneut aufstellen.':'';
  for(const d of derricks){d.owner=d.claim=d.startOwner;d.prog=1;d.fight=false;}
  resetDefenseUnits();if(!retry)defenseReinforcements();
  drawDefenseHand(defenseState(),defenseDeck(),defenseUsable);updateFog(true);renderDefense(true);
}
function initDefense(){
  document.body.classList.add('defensemode');$('labDefenseIntro').hidden=false;$('cards').hidden=true;$('defenseScore').hidden=false;
  cards.team(ME).stance='advance';cards.team(defenseEnemy()).stance='advance';
  for(const u of units)lockDeployment(u);
  prepareDefense();
  let seen=false;try{seen=localStorage.getItem('pixelrts-defense-intro-v5')==='1';}catch{}
  if(!seen){defenseIntroStep=0;showDefenseIntro();}
}
function startDefenseWave(){
  const s=defenseState();
  if(!s||!$('defenseIntro').hidden||defenseMoveId||!launchDefense(s))return false;
  for(const u of units)if(u.alive){lockDeployment(u);registerDeployment(s,u);u.defenseNewEnemy=false;u.wave=true;}
  resetDefenseUnits(); // Flugzeuge starten an ihrem Aufstellungsanker; Flugplatz bleibt ihre Rückkehrbasis.
  s.repathAt=0;simAcc=0;setPaused(false);updateFog(true);renderDefense(true);return true;
}
function defenseStep(dt){
  const s=defenseState();if(s?.phase!=='battle'||eco.over)return;
  const team=defenseEnemy();
  if(simTime>=(s.repathAt??0)){
    s.repathAt=simTime+1.5;
    const winner=defenseUnopposedWinner(units,derricks,[ME,team],(u,d)=>{
      if(stowed(u))return false;
      const radius=RUSH_ZONE.land-.3;
      if(hd(u,d)<radius)return true;
      const route=findPathInRangeDefense(u,d.pos.x,d.pos.z,radius);
      const end=route?.at(-1);
      return !!end&&Math.hypot(end.x-d.pos.x,end.y-d.pos.z)<RUSH_ZONE.land;
    },team=>shots.some(shot=>shot.team===team));
    if(winner){
      // Die verbleibende kampflose Eroberung wird übersprungen und vollständig gewertet.
      for(const d of derricks){d.owner=d.claim=winner;d.prog=1;d.fight=false;}
      updateFog(true);
    }
    if(!winner)for(const u of units)if(u.alive&&u.defenseUnit&&!u.def.building&&(!stowed(u)||u.def.dom==='air'&&u.state==='parked')){
      const goals=defenseGoals(u,units,derricks,canHit,stowed,allied);
      if(u.def.dom==='air'){
        const target=goals[0];u.defenseAirGoal=target?.target??null;
        if(target){u.anchor.set(target.pos.x,0,target.pos.z);u.attack=target.target??null;}else u.attack=null;
        if(u.state==='parked'&&u.fuel>=u.def.fuel*.95&&(!u.def.bombs||u.ammo>=u.def.bombs))startTakeoff(u);
        continue;
      }
      // Die normale Zielwahl feuert selbstständig. Marschziel ist der nächste erreichbare Gegner oder unbesetzte bzw. gegnerische Turm.
      u.attack=null;u.wave=true;
      if(!u.def.speed)continue;
      let route=null;
      const candidates=goals;
      for(const goal of candidates){
        const target=goal.target,range=target?Math.max(1,baseRangeAgainst(u,target)*.85):goal.kind==='rig'?2.4:3;
        const distance=Math.hypot(u.pos.x-goal.pos.x,u.pos.z-goal.pos.z);
        if(target&&distance<=effRange(u,target)&&distance>=(u.def.minRange||0)&&shotClear(u,target)){route=[];break;}
        if(!target&&distance<range){route=[];break;}
        const path=findPathInRangeDefense(u,goal.pos.x,goal.pos.z,range,target);
        if(path?.length){route=path;break;}
      }
      u.path=route;
    }
  }
  const ground=units.some(u=>u.alive&&u.defenseUnit&&u.def.dom==='ground'&&!u.def.building&&u.def.speed);
  const result=tickDefense(s,dt,{heldTowers:derricks.filter(d=>d.owner===ME&&d.prog>=1).length,enemyTowers:derricks.filter(d=>d.owner===team&&d.prog>=1).length,bothWithoutGround:!ground});
  if(result?.retry)prepareDefense(true);else if(result?.prepare)prepareDefense();else if(result?.win!==undefined)endGame(result.win);
}
function findPathInRangeDefense(u,x,z,r,t=null){
  return findPath(u,x,z,u.pos.x,u.pos.z,null,r,t?(px,pz)=>Math.hypot(px-x,pz-z)>=(u.def.minRange||0)&&shotClear(u,t,null,{x:px,z:pz,y:u.def.dom==='sea'?0:surfAt(px,pz)}):null);
}
function drawDefenseZone(){
  const home=defenseHome(ME),other=defenseHome(defenseEnemy());if(!home||!other)return;
  const poly=defensePolygon({x0:X0-HALF,z0:Z0-HALF,x1:X1-HALF,z1:Z1-HALF},home.pos,other.pos);
  if(!poly.length)return;ctx.save();ctx.beginPath();
  poly.forEach((p,i)=>{const [x,y]=toScreen(tmp.set(p.x,surfAt(p.x,p.z)+.08,p.z));i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
  ctx.closePath();ctx.fillStyle='rgba(74,127,224,.15)';ctx.fill();ctx.strokeStyle='#8cbcff';ctx.lineWidth=2;ctx.setLineDash([6,5]);ctx.stroke();ctx.restore();
}
function defenseTap(cx,cy){
  const s=defenseState();if(s?.phase!=='prepare'||!$('defenseIntro').hidden)return;
  const p=groundHit(cx,cy);if(!p)return;
  if(s.selected||defenseMoveId){
    const ok=command(s.selected?{t:'defensePlace',x:p.x,z:p.z}:{t:'defenseMove',id:defenseMoveId,x:p.x,z:p.z});
    marker(p,ok?'#7cdc5a':'#ff5a4a');defenseMessage=ok?'':'Hier ist kein geeigneter Platz in deiner Aufstellungszone.';
  }else{
    const u=pickUnit(cx,cy);
    if(u?.team===ME&&u.defenseUnit&&!u.def.building&&!u.deployment){defenseMoveId=idOf(u);defenseMessage='Neue Position für '+u.def.name+' wählen.';}
    else if(u?.team===ME&&u.deployment)defenseMessage='Diese Position ist bereits dauerhaft gebunden.';
    else defenseMessage='Wähle zuerst eine Karte.';
  }
  renderDefense(true);
}
function renderDefense(force=false){
  const s=defenseState();if(!s)return;
  const prep=s.phase==='prepare',done=s.phase==='done'||eco.over;
  $('defenseScore').hidden=false;$('defenseWave').textContent='Verteidigung · Welle '+(s.wave+1)+' / '+s.waves.length;
  $('defensePoints').textContent=s.points+' P · Türme '+derricks.filter(d=>d.owner===ME&&d.prog>=1).length+'/4 · Runden '+s.wins+':'+s.losses;
  $('defenseStatus').textContent=prep?'Aufstellung · Spiel pausiert':done?'Mission beendet':'Alle 4 Türme erobern · '+units.filter(u=>u.alive&&u.defenseUnit&&u.team!==ME).length+' Gegner';
  $('defensePanel').hidden=!prep||done;$('bPause').disabled=prep;
  $('labDefenseIntro').disabled=!prep;
  if(!prep||done)return;
  const key=s.hand.join(',')+'|'+s.selected;
  if(force||defenseUiKey!==key){defenseUiKey=key;$('defenseHand').innerHTML=s.hand.map(id=>cardTile(id,'data-defense-card="'+id+'" aria-pressed="'+(id===s.selected)+'"')).join('');}
  $('defenseHint').textContent=defenseMessage||(s.selected?'Karte ausgewählt – freie Position antippen.':s.hand.length?s.picks+' Auswahl'+(s.picks===1?'':'en')+' übrig · neue Einheiten platzieren':s.picks?'Keine passende Karte verfügbar – Welle starten.':'Aufstellung bereit – Welle starten oder Zusatzkarte kaufen.');
  $('defenseReroll').textContent='Neu würfeln −'+defenseRerollCost(s)+' P';$('defenseReroll').disabled=!s.picks||!s.hand.length||s.points<defenseRerollCost(s);
  $('defenseExtra').textContent='Zusatzkarte −100 P';$('defenseExtra').disabled=s.picks>0||s.extra||s.points<100||!defenseDeck().some(id=>defenseUsable(id)&&(CARDS[id]?.units||CARDS[id]?.build));
  $('defenseSkip').disabled=!s.picks||!!s.selected;$('defenseCancel').hidden=!s.selected&&!defenseMoveId;$('defenseLaunch').disabled=!!s.selected||!!defenseMoveId||!$('defenseIntro').hidden||(s.picks>0&&s.hand.length>0);
}
const DEFENSE_INTRO=[
  ['Verteidigung','Gewinne die Mehrheit von fünf Gefechten. Beide Seiten starten mit zwei Bohrtürmen. Eine Runde endet, wenn eine Seite alle vier besitzt oder keine Gegenwehr mehr vorhanden ist und Bodentruppen alle übrigen Türme erreichen können.'],
  ['Karten auswählen','Pro Vorbereitung erhältst du drei Karten zur Auswahl. Wähle eine und tippe auf die blau markierte Kartenhälfte. Neuwürfeln kostet Punkte; nach den freien Auswahlen kannst du eine Zusatzkarte kaufen.'],
  ['Feste Aufstellung','Flugzeuge und Helikopter starten an ihrer gewählten Position. Zum Tanken, Nachladen und Reparieren brauchen sie ihren Flugplatz. Nur neue mobile Einheiten dürfen vor ihrem ersten Einsatz verschoben werden. Beim Wellenstart rücken beide Seiten automatisch vor. Ihre Aufstellungsplätze bleiben für die Folgewellen gebunden.'],
  ['Wellen und Sicht','Auch Lufteinheiten fliegen gegnerische Türme an, können diese aber nicht einnehmen. Die Karte ist offen. Neue Feinde werden erst beim Start sichtbar. Alle aufgestellten Einheiten beider Seiten kehren nach der Welle vollständig geheilt an ihre Anker zurück, auch zerstörte. Die Türme werden für jede Welle zurückgesetzt. Es gibt kein Zeitlimit und kein HQ. Mit der Geschwindigkeits-Taste kannst du bis 8× vorspulen.']
];
function showDefenseIntro(){const [title,body]=DEFENSE_INTRO[defenseIntroStep];$('defenseIntroTitle').textContent=title;$('defenseIntroText').textContent=body;$('defenseIntroNext').textContent=defenseIntroStep===DEFENSE_INTRO.length-1?'Verstanden':'Weiter';$('defenseIntro').hidden=false;renderDefense(true);}
function closeDefenseIntro(){$('defenseIntro').hidden=true;try{localStorage.setItem('pixelrts-defense-intro-v5','1');}catch{}renderDefense(true);}
function resetDefenseUi(){if(params.speed>2){params.speed=2;$('bSpeed').textContent='2×';}defenseBases={};$('labDefenseIntro').hidden=true;document.body.classList.remove('defensemode');$('defensePanel').hidden=$('defenseScore').hidden=$('defenseIntro').hidden=true;$('bPause').disabled=false;$('labGrant').disabled=false;defenseMoveId=null;defenseUiKey='';}
$('defenseIntroNext').addEventListener('click',()=>{if(++defenseIntroStep>=DEFENSE_INTRO.length)closeDefenseIntro();else showDefenseIntro();});
$('defenseIntroSkip').addEventListener('click',closeDefenseIntro);
$('labDefenseIntro').addEventListener('click',()=>{if(defenseState()?.phase==='prepare'){$('opts').hidden=true;$('bOpts').setAttribute('aria-expanded','false');defenseIntroStep=0;showDefenseIntro();}});
$('defenseHand').addEventListener('click',e=>{const b=e.target.closest('[data-defense-card]');if(b&&command({t:'defenseChoose',id:b.dataset.defenseCard})){defenseMoveId=null;defenseMessage='';renderDefense(true);}});
$('defenseCancel').addEventListener('click',()=>{const s=defenseState();if(s?.selected)command({t:'defenseChoose',id:s.selected});defenseMoveId=null;defenseMessage='';renderDefense(true);});
$('defenseReroll').addEventListener('click',()=>{if(command({t:'defenseReroll'})){defenseMoveId=null;defenseMessage='';renderDefense(true);}});
$('defenseSkip').addEventListener('click',()=>{if(command({t:'defenseSkip'})){defenseMessage='';renderDefense(true);}});
$('defenseExtra').addEventListener('click',()=>{if(command({t:'defenseExtra'})){defenseMessage='';renderDefense(true);}});
$('defenseLaunch').addEventListener('click',()=>command({t:'defenseStart'}));

function startCards(seed, test = null) {
  rushHist = []; tut = null;
  cardMode = true; demo = false; mode = 'game'; document.body.classList.add('cardmode');
  if(test){const {startCount,...opts}=test.config;Object.assign(mapOpts,opts,{baseAccess:test.battle.mission!=='defense'&&opts.type==='front'});if(test.battle.mission==='defense')Object.assign(mapOpts,defenseMapOptions(opts));}
  else Object.assign(mapOpts, { baseAccess:seed==null?true:!!mapOpts.baseAccess, size: seed != null ? mapOpts.size : cardMapSize(), format: 2.2, type: 'front', landforms: seed == null ? true : !!mapOpts.landforms, landformStyle: seed == null ? 2 : mapOpts.landformStyle, urbanStyle: seed == null ? 2 : mapOpts.urbanStyle, biome: seed != null ? biomeId(mapOpts.biome) : rushBiome(career.wins + 1), sea: seed != null ? mapOpts.sea : Math.random() < 0.5 ? 1 : -1, split: seed != null ? mapOpts.split : cardSplit(), seed: seed ?? (Math.random() * 1e6) | 0, special: seed != null ? (mapOpts.special ?? (mapOpts.radar ? 'radar' : null)) : rollSpecial(), radar: undefined }); // Revanche: gleiche Karte und Größe (auch Radarturm ja/nein)
  lobby = [{ id: 'blue', side: 1, human: true }, { id: 'red', side: 2, level: 'normal' }];
  for (let tries = 0; ; tries++) { // Karte mit Brücken: beide Basen müssen für Fahrzeuge verbunden sein, sonst neuer Seed (höchstens 6 Versuche, dann ohne Meeresarm)
    generateWorld(2); if (mapOpts.type==='front' && mapOpts.split > 0) cardBridges(mapOpts.split); previewSlots = chooseStarts(lobby) || [];
    if(test)break; // Exakter Labor-Seed, auch wenn eine geplante Brücke nicht möglich ist.
    if (!(mapOpts.split > 0) || cardLinked()) break;
    if (tries >= 5) { mapOpts.split = 0; } else mapOpts.seed = (mapOpts.seed + 7919) % 1e6;
  }
  const isl = test ? !cardLinked() : mapOpts.split < 0;
  if(test?.battle.mission==='defense'&&isl)throw Error('Verteidigung benötigt eine durchgehende Landverbindung. Wähle einen anderen Seed.'); // vor Spielstart die Landverbindung prüfen
  const defending=test?.battle.mission==='defense';
  startGame(defending); showGameUi();
  if(defending){defenseBases=Object.fromEntries(Object.entries(players).map(([team,p])=>{const [x,z]=sites()[p.site];return [team,{pos:{x,z}}];}));setupDefenseTowers();
    for(const team of Object.keys(players)){const home=defenseHome(team),p=cardBuildSpot(team,'airfield',home,16,true,(x,z)=>defenseZone({x,z},team));if(!p)throw Error('Kein Platz für einen Flugplatz – bitte anderen Seed wählen.');const f=placeBuilding(team,'airfield',p[0],p[1]);f.built=1;}}
  if(!defending)for (const team of ['blue', 'red']) { const hq = units.find(u => u.team === team && u.type === 'hq'), p = hq && cardBuildWide(team, 'airfield', hq); if (p) { const f = placeBuilding(team, 'airfield', p[0], p[1]); f.built = 1; }
    const y = test?.battle.mission==='defense'?null:hq && cardYardSpot(team, hq); if (y) { const b = placeBuilding(team, 'yard', y[0], y[1]); b.built = 1; } }
  for (const u of units) if (u.def.building && u.built >= 1) u.g.scale.y = 1; // fertig gesetzte Start-Gebäude (Werft, Flugplatz) nicht im gestauchten Baustellen-Zustand lassen
  if (!defending && !test && mapOpts.special && !pickSpecial(mapOpts.special)) career.introNow = null; // besonderer Turm in der Mitte (ab Stufe 3 freigeschaltet, siehe rollSpecial)
  if (!defending && !test) { // Wetter mit Vorwarnung, erst ab WEATHER_UNLOCK; neue Wetterart nur, wenn diese Partie keinen neuen Turm einführt
    const st = career.wins + 1, intro = weather.start({ allow: unlockedAt(WEATHER_UNLOCK, st), seen: career.seen, intro: !career.introNow });
    for (const k of [career.introNow, intro]) if (k && !career.seen.includes(k)) career.seen.push(k);
    career.introNow = null; saveCareer();
  }
  const stage=test?test.battle.stage:career.wins+1;
  const difficulty = rushDifficulty(stage-1);
  cards.start(['blue', 'red'], { blue: test ? test.decks.blue : playerDeck(), red: test ? test.decks.red : aiDeck() }, { red: difficulty.skill }, { islands: isl, scale: mapOpts.size / 84, difficulty, stage, mission:test?.battle.mission??'conquest',seed:mapOpts.seed });
  $('endReward').hidden = $('endFoe').hidden = true; // keine Start-Transportschiffe mehr: Bodentruppen setzen selbst über (seit v309)
  const me = defending?defenseHome(ME):units.find(u => u.team === ME && u.type === 'hq'), foe = defending?defenseHome(defenseEnemy()):units.find(u => u.team !== ME && u.type === 'hq');
  if (me && foe) { const a = Math.atan2(-(foe.pos.x - me.pos.x), -(foe.pos.z - me.pos.z)); yaw = yawTarget = Math.round(a / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4; target.set(me.pos.x, 0, me.pos.z); } // schräg (45°) mit Blick Richtung Gegner
  let zi0 = 0; for (let i = 0; i < ZOOMS.length; i++) if (ZOOMS[i] * ZSCALE * (D + 4) <= innerWidth * 1.15) zi0 = i; setZoom(Math.max(zi0 + 4, 10), true); // deutlich näher als die ganze Kartenbreite (Front im Blick, Rest per Wischen)
  camUserT = 0; if(defenseState())initDefense();else {renderRushScore(cards.state()); renderCards(true);}
  if(!defenseState())toast(`Stufe ${stage} · ${biomeProfile(mapInfo.biome).name}\nKarte ${W} × ${D} · ${derricks.length} Bohrtürme${bridges.length ? ` · ${bridges.length} Brücke${bridges.length > 1 ? 'n' : ''}` : ''}\n${cards.startPts()} Siegpunkte je Seite${isl ? '\nInseln: Transportschiffe setzen über' : ''}`);
  if (!test && !career.tutDone) tutStart();
  else if (!test && !career.orderHint) { career.orderHint = true; saveCareer(); setTimeout(() => toast('Neu: Tippe auf einen Bohrturm für Aufträge (Erobern, Luftangriff, Besetzen …). Mit Fliegern oder Schiffen kannst du Land, Luft und See eigene Haltungen geben.', 'ready'), 1500); } // Hinweis für Spieler mit fertiger Einführung (v364)
  if(test) { $('labBattleTools').hidden=false; $('bMain').textContent='Test verlassen'; $('labBattleStatus').textContent=defenseState()?'Verteidigung: Karte offen, neue Gegner bis Wellenstart verborgen.':isl?'Keine Landverbindung: Transporter aktiv.':'Test läuft – keine Karrierebelohnung.'; $('labGrant').disabled=!!defenseState(); }
}
// Rush: Küstenstellung am eigenen Ufer, möglichst nah an der nächsten nicht eigenen Bohrinsel (sonst am Ufer vor dem HQ)
function coastBuild(team, type, near = null) {
  const hq = units.find(u => u.alive && u.team === team && u.type === 'hq'); if (!hq) return null; const hc = compOf(tileAt(hq.pos.x, hq.pos.z));
  const rig = derricks.filter(d => d.water && d.owner !== team).sort((a, b) => Math.hypot(a.pos.x - hq.pos.x, a.pos.z - hq.pos.z) - Math.hypot(b.pos.x - hq.pos.x, b.pos.z - hq.pos.z))[0], at = near ? near : rig ? rig.pos : hq.pos;
  const probe = { type, def: TYPES[type] }, p = findTile(at.x, at.z, k => { const x = tc(k % N), z = tc((k / N) | 0); return TH[k] > 0 && tileOk(probe, k) && !FOREST[k] && compOf(k) === hc && nearSea(x, z) && !units.some(o => o.alive && o.def.building && Math.hypot(o.pos.x - x, o.pos.z - z) < 2.6); }, 60, false);
  return p ? placeBuilding(team, type, p[0], p[1]) : null;
}
// Rush-Inselkarte: Wasserfeld fürs Transportschiff mit Land der Insel comp in Reichweite (ab Punkt x/z nach außen gesucht)
function coastSpot(x, z, comp, ship, maxR = 45) {
  const need = ship.type === 'carrier' ? 3 : 2, water = seaRegions(need).comp;
  const id = ship.pos ? water[tileAt(ship.pos.x, ship.pos.z)] : -1;
  const harbor = ship.pos ? null : rushHarborWaters(need);
  return findTile(x, z, k => { if (!tileOk(ship, k) || (harbor ? !harbor.has(water[k]) : water[k] !== id)) return false; const i = k % N, j = (k / N) | 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { if (!inMap(i + di, j + dj)) continue; const n = (j + dj) * N + i + di; if (TH[n] > 0 && compOf(n) === comp) return true; } return false; }, maxR, false);
}
const rushRigWaters = new WeakMap();
function rigWaters(d, need) {
  const { comp } = seaRegions(need), cached = rushRigWaters.get(d);
  if (cached?.comp === comp) return cached.ids;
  const ids = new Set(), ci = ti(d.pos.x), cj = ti(d.pos.z);
  for (let j = cj - RUSH_ZONE.water; j <= cj + RUSH_ZONE.water; j++) for (let i = ci - RUSH_ZONE.water; i <= ci + RUSH_ZONE.water; i++) {
    if (!inMap(i, j) || Math.hypot(tc(i) - d.pos.x, tc(j) - d.pos.z) >= RUSH_ZONE.water - 0.4) continue;
    const id = comp[j * N + i]; if (id >= 0) ids.add(id);
  }
  rushRigWaters.set(d, { comp, ids });
  return ids;
}
function rushHarborWaters(need) {
  const { size } = seaRegions(need);
  const targets = new Set();
  for (const d of derricks) if (d.water) {
    for (const id of rigWaters(d, need)) if (size[id] >= 30) targets.add(id);
  }
  if (!targets.size) {
    const largest = size.indexOf(Math.max(30, ...size));
    if (largest >= 0) targets.add(largest);
  }
  return targets;
}
function rushLaunchSpot(x, z, type) {
  const need = type === 'carrier' ? 3 : 2, { comp } = seaRegions(need), yd = units.find(b => b.alive && b.type === 'yard' && b.pos.x === x && b.pos.z === z);
  if (yd) { const hx = Math.round(Math.sin(yd.heading)), hz = Math.round(Math.cos(yd.heading)); x += hx * 4; z += hz * 4; } // vor der Dockausfahrt
  const targets = rushHarborWaters(need);
  const harbor = findTile(x, z, k => targets.has(comp[k]), 18, false);
  if (!harbor) return null;
  const id = comp[tileAt(...harbor)];
  return freeSpot(x, z, type, 18, false, k => comp[k] === id);
}
function rushSeaSpot(x, z, ship, radius = 18) {
  const { comp } = seaRegions(ship.type === 'carrier' ? 3 : 2), id = comp[tileAt(ship.pos.x, ship.pos.z)];
  if (id == null || id < 0) return null;
  return freeSpot(x, z, ship.type, radius, false, k => comp[k] === id);
}
// Werft am Fahrwasser zu den Bohrinseln suchen, bei Bedarf weiter außerhalb der Basis.
function cardYardSpot(team, hq) {
  const targets = rushHarborWaters(2), { comp } = seaRegions(2);
  if (!targets.size) return null;
  const onRoute = (x, z) => {
    const shore = findTile(x, z, k => comp[k] >= 0, 4, false);
    return shore && targets.has(comp[tileAt(...shore)]);
  };
  return cardBuildWide(team, 'yard', hq, onRoute);
}
// Rush-Gebäude (Werft, Flugplatz) nahe dem HQ, aber nie so, dass sie den Landweg aus der Basis versperren (z. B. auf einem schmalen Strand)
function cardBuildScan(team, type, hq, R = 16, anyZone = false, allowed = () => true, clearForest = false, lane = true) {
  // hinter das HQ (vom Feind abgewandt) und mit Abstand, damit vorne Platz zum Ausrücken bleibt
  const foe = units.find(u => u.type === 'hq' && u.team !== team), fx = foe ? foe.pos.x - hq.pos.x : 0, fz = foe ? foe.pos.z - hq.pos.z : 0, fn = Math.hypot(fx, fz) || 1;
  const c = []; for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) { const x = tc(ti(hq.pos.x + dx)), z = tc(ti(hq.pos.z + dz)), d = Math.hypot(dx, dz); if (d < 5 || (anyZone && compOf(tileAt(x, z)) !== compOf(tileAt(hq.pos.x, hq.pos.z)))) continue; if (lane&&mapOpts.baseAccess&&mapOpts.type==='front'&&dx*(hq.pos.x<0?1:-1)>=1&&dx*(hq.pos.x<0?1:-1)<=15&&Math.abs(dz)<=4)continue; const bases = anyZone ? [{ type: 'hq', pos: { x, z } }] : undefined; let why = canPlace(team, type, x, z, bases), wood = null;
    if (why && clearForest && why === 'Im Wald kann nicht gebaut werden') { wood = []; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const n = tileAt(x + di, z + dj); if (n >= 0 && FOREST[n]) { wood.push([n, FOREST[n]]); FOREST[n] = 0; } } why = canPlace(team, type, x, z, bases); for (const [n, v] of wood) FOREST[n] = v; } // probeweise gerodet
    if (!why && allowed(x, z)) c.push([x, z, d + Math.max(0, (dx * fx + dz * fz) / fn) * (type === 'yard' ? 0.4 : 1.5) + (wood ? wood.length * 0.5 : 0), wood]); } // Werft: kaum Strafe nach vorn, sonst landet sie unnötig weit hinten an fernen Ufern (Weg frei hält die Erreichbarkeitsprüfung)
  c.sort((a, b) => a[2] - b[2]); if (!c.length) return null;
  const tank = { type: 'tank', def: TYPES.tank }, s0 = findTile(hq.pos.x, hq.pos.z, k => tileOk(tank, k), 6, false); if (!s0) return { p: c[0], ok: false, lost: Infinity };
  const reach = () => { const st = tileAt(s0[0], s0[1]); if (!tileOk(tank, st)) return 0; const seen = new Uint8Array(N * N), q = [st]; seen[st] = 1;
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (!seen[n] && stepOk(tank, k, n)) { seen[n] = 1; q.push(n); } } } return q.length; };
  const base = reach(), r = footprint(type), need = base - (2 * r + 1) ** 2 - 4; let best = null;
  // Die nächsten Plätze zuerst; passt keiner, den mit dem kleinsten Verlust (vorher: einfach den nächsten, der die Basis abschneiden konnte)
  for (const p of c.slice(0, 160)) { const [x, z] = p; setBlock(x, z, r, 1); const n = reach(); setBlock(x, z, r, -1); if (n >= need) return { p, ok: true, lost: 0 }; if (!best || n > best.n) best = { p, n }; }
  return { p: best.p, ok: false, lost: need - best.n };
}
// Rush-Basis: Suchradius schrittweise vergrößern, solange kein Platz den Landweg aus der Basis frei lässt; sonst der beste Kompromiss
// Findet sich so kein Platz (z. B. kleine Waldinsel), darf Wald unter dem Gebäude gerodet werden (wie die Schneisen der Panzer).
function cardBuildWide(team, type, hq, allowed = () => true) {
  let best = null; const far = Math.ceil(Math.hypot(W, D)), take = p => { for (const [n] of p[3] || []) cutForest(n); return p; };
  // Werft: liegt die nächste Küste in der freigehaltenen Ausfahrt vor dem HQ, lieber dort (Erreichbarkeit wird geprüft) als weit weg an einem fernen Ufer
  const steps = [[16, false, false], ...(type === 'yard' ? [[16, false, false, false], [24, false, false, false]] : []), [40, true, false], [far, true, false], [16, false, true], [40, true, true], [far, true, true]];
  for (const [R, any, wood, lane = true] of steps) {
    const res = cardBuildScan(team, type, hq, R, any, allowed, wood, lane); if (!res) continue;
    if (res.ok) return take(res.p); if (!best || res.lost < best.lost) best = res;
  }
  return best ? take(best.p) : null;
}
// Bauplatz oder null ohne Bewertung (Verteidigungsmodus)
function cardBuildSpot(team, type, hq, R, anyZone, allowed) { return cardBuildScan(team, type, hq, R, anyZone, allowed)?.p ?? null; }
function stopCards() { resetDefenseUi(); clearRushForecast(); rushAutoKey = null; kb.pointing = false; tutEnd(false); $('aimBar').hidden = true; $('cardStash').hidden = true; $('cardGear').hidden = true; $('foeIntel').innerHTML = ''; rushHist = []; $('cardHist').hidden = true; if (rushMarkMesh) rushMarkMesh.visible = false; if (rushSeaMesh) rushSeaMesh.visible = false; clearAirStrikes(); rushAim = null; cardMode = false; weather.reset(); cards.stop(); document.body.classList.remove('cardmode'); placeRushDock(false); $('cards').hidden = true; }
// Desktop-Pult (v369): ab 1100 px Breite mit Maus liegt die Kartenleiste als flaches Pult über die ganze Breite unten.
// Einsatz-Leiste und Vorrat ziehen dann ins Pult (#cardSide), die Haltungen werden zur Tabelle Land/Luft/See.
const DESK_MQ = matchMedia('(hover:hover) and (pointer:fine) and (min-width:1100px) and (min-height:600px)');
// Tablet quer (v373): Touch ab 1024 px Breite bekommt das Desktop-Pult, aber Haltungen als große Knöpfe mit langem Drücken (body.touchpult)
const TAB_MQ = matchMedia('(pointer:coarse) and (min-width:1024px) and (min-height:600px) and (orientation:landscape)');
const deskPult = () => (DESK_MQ.matches || TAB_MQ.matches) && cardMode && !defenseState();
const touchPult = () => !DESK_MQ.matches && TAB_MQ.matches;
// Handy-Pult (v370): im Hochformat bis 699 px. Hand unten in der Daumenzone, darüber eine Zeile mit Haltungen (nur Symbole,
// langes Drücken = Gattung wählen über #domFan), Einsätzen und dem Vorrat als ein Knopf (#stashBtn klappt #cardStash auf).
// Wisch nach unten klappt das Pult ein (body.pultMin, gemerkt in localStorage).
const MOB_MQ = matchMedia('(max-width:1099px) and (orientation:portrait)'); // v373: auch Tablet hochkant
// Querformat (v371): Handy quer bis 500 px Höhe. Gleiches Pult, aber Haltungen und Einsätze als Leiste links (linker Daumen),
// Hand, Würfel und Vorrat als flache Zeile unten (rechter Daumen). Kein Einklappen.
const QUER_MQ = matchMedia('(orientation:landscape) and (max-height:500px)');
const mobPult = () => !DESK_MQ.matches && !TAB_MQ.matches && (MOB_MQ.matches || QUER_MQ.matches) && cardMode && !defenseState();
let pultMin = false; try { pultMin = localStorage.getItem('pixelfront.pultMin') === '1'; } catch (e) {}
function setPultMin(on) { pultMin = !!on; try { localStorage.setItem('pixelfront.pultMin', pultMin ? '1' : '0'); } catch (e) {} closeStanceFan(); document.body.classList.remove('stashOpen'); if (cardMode && cards.state()) { renderCards(true); renderStash(); } }
function placeRushDock(on = deskPult(), mob = !on && mobPult()) {
  const b = document.body.classList, quer = mob && QUER_MQ.matches; b.toggle('deskpult', on); b.toggle('touchpult', on && touchPult()); b.toggle('mobpult', mob); b.toggle('querpult', quer); b.toggle('pultMin', mob && !quer && pultMin); if (!mob && !(on && touchPult())) { b.remove('stashOpen'); closeStanceFan(); }
  const side = $('cardSide'), dock = on || mob; $('pultOpen').hidden = !(mob && !quer && pultMin);
  for (const id of ['cardGear', 'cardStash']) { const el = $(id); if (dock && el.parentNode !== side) side.insertBefore(el, $('stashBtn')); else if (!dock && el.parentNode === side) document.body.insertBefore(el, $('aimBar')); }
}
DESK_MQ.addEventListener('change', () => { if (cardMode && cards.state()) renderCards(true); });
TAB_MQ.addEventListener('change', () => { if (cardMode && cards.state()) { renderCards(true); renderStash(); } });
MOB_MQ.addEventListener('change', () => { if (cardMode && cards.state()) { renderCards(true); renderStash(); } });
QUER_MQ.addEventListener('change', () => { if (cardMode && cards.state()) { renderCards(true); renderStash(); } });
// Kartenleiste: 3 Karten, Entscheidungsbalken, Neu würfeln; ohne Hand: Balken bis zur nächsten Hand
let cardsKey = '', stanceKey = '';
const STANCE_SHORT = { advance: 'Vorrücken', gather: 'Sammeln', assault: 'Angriff', hold: 'Halten', retreat: 'Rückzug' };
// Gattungs-Schalter (v363): Haltung für Alle oder nur Land, Luft, See. Erscheint, sobald man Flieger oder Schiffe hat (bleibt dann stehen).
const DOM_NAME = { all: 'Alle', land: 'Land', air: 'Luft', sea: 'See' };
let rushDom = 'all', rushDomSeen = false, rushDomFor = null, rushHave = { land: true, air: false, sea: false };
// Kleine Gattungssymbole auf den Haltungsknöpfen (v367): wer hat gerade diese Haltung? (Inline-SVG, keine Emojis)
const DOM_ICON = {
  land: '<svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 4h10v3H1zM3 2h5v2H3zM8 2.5h4v1H8z" fill="currentColor"/></svg>',
  air: '<svg viewBox="0 0 12 8" aria-hidden="true"><path d="M5 0h2v8H5zM0 3h12v2H0zM3 6.5h6V8H3z" fill="currentColor"/></svg>',
  sea: '<svg viewBox="0 0 12 8" aria-hidden="true"><path d="M0 4h12l-2 3.5H2zM4 1h4v3H4zM5.5 0h1v1h-1z" fill="currentColor"/></svg>',
};
function stanceIcons(st) { if (!rushDomSeen) return ''; const doms = ['land', 'air', 'sea'].filter(d => rushHave[d] && cards.stanceOf(ME, d) === st); return doms.length ? `<span class="stDoms" aria-label="${doms.map(d => DOM_NAME[d]).join(', ')}">${doms.map(d => `<i data-dom="${d}">${DOM_ICON[d]}</i>`).join('')}</span>` : ''; }
const rushDomArg = () => rushDom === 'all' ? null : rushDom;
function renderDomBar(t) {
  if (rushDomFor !== cards.state()) { rushDomFor = cards.state(); rushDom = 'all'; rushDomSeen = false; }
  const have = rushHave = { land: false, air: false, sea: false }; for (const u of cards.army(ME)) have[cards.domOf(u)] = true;
  if (!rushDomSeen && (have.air || have.sea || Object.keys(t.domStance || {}).length)) { rushDomSeen = true; if (!career.domHint) { career.domHint = true; saveCareer(); toast('Neu: Wähle Land, Luft oder See – die nächste Haltung gilt dann nur für diese Truppen. Türme antippen für Aufträge.', 'ready'); } }
  const el = $('cardDom'); el.hidden = !rushDomSeen; if (!rushDomSeen) return '';
  if (rushDom !== 'all' && !have[rushDom] && !t.domStance?.[rushDom]) rushDom = 'all';
  const key = rushDom + '|' + JSON.stringify(have) + '|' + JSON.stringify(t.domStance || {}) + '|' + t.stance;
  if (el.dataset.k === key) return key; el.dataset.k = key;
  el.innerHTML = Object.keys(DOM_NAME).map(d => { const own = d === 'all' ? t.stance : cards.stanceOf(ME, d), off = d !== 'all' && !have[d] && !t.domStance?.[d], diff = d !== 'all' && t.domStance?.[d];
    return `<button data-dom="${d}" class="${rushDom === d ? 'sel' : ''}${diff ? ' diff' : ''}" ${off ? 'disabled' : ''} aria-pressed="${rushDom === d}" data-tip="${d === 'all' ? 'Haltung gilt für die ganze Armee (setzt eigene Haltungen der Gattungen zurück)' : 'Haltung nur für ' + { land: 'Bodentruppen', air: 'Flieger', sea: 'Schiffe' }[d]}"><b>${DOM_NAME[d]}</b><small>${STANCE_SHORT[own] || ''}</small></button>`; }).join('');
  return key;
}
// Desktop-Pult: Haltung als Tabelle (Zeilen Land/Luft/See, Spalten Haltungen). Spaltenkopf = ganze Armee (Tasten 4–6),
// Zelle = nur diese Gattung. Gattungen ohne Einheiten sind ausgegraut.
const DOM_LONG = { land: 'Bodentruppen', air: 'Flieger', sea: 'Schiffe' };
function stanceMatrix(t) {
  const sts = cards.stances(ME), doms = ['land', 'air', 'sea'], live = doms.filter(d => rushHave[d]);
  const head = sts.map((st, i) => { const c = Object.values(CARDS).find(k => k.stance === st), all = live.length ? live.every(d => cards.stanceOf(ME, d) === st) : t.stance === st;
    return `<button class="stHead${all ? ' on' : ''}" data-stance="${st}" data-key="${4 + i}" data-tip="Ganze Armee: ${(c ? c.desc || c.info : 'Truppen rücken zum nächsten Bohrturm vor, der nicht euch gehört').replace(/"/g, '&quot;')}"><img src="${symbol(SYMBOL[st])}" alt="">${STANCE_SHORT[st]}</button>`; }).join('');
  const rows = doms.map(d => { const off = !rushHave[d] && !t.domStance?.[d], own = cards.stanceOf(ME, d);
    return `<span class="stRow${off ? ' off' : ''}"><i>${DOM_ICON[d]}</i>${DOM_NAME[d]}</span>` + sts.map(st => `<button class="stCell${own === st ? ' on' : ''}" data-mstance="${st}" data-mdom="${d}" ${off ? 'disabled' : ''} aria-pressed="${own === st}" aria-label="${DOM_NAME[d]}: ${STANCE_SHORT[st]}" data-tip="${off ? 'Noch keine ' + DOM_LONG[d] : STANCE_SHORT[st] + ' nur für ' + DOM_LONG[d]}">${own === st ? '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>' : ''}</button>`).join(''); }).join('');
  return `<span class="stCorner">Haltung</span>${head}${rows}`;
}
// Handy-Pult: langes Drücken auf eine Haltung öffnet den Fächer „<Haltung> für … Alle · Land · Luft · See“.
let fanSt = null, fanT = 0, fanXY = null, pultSkipClick = false;
function closeStanceFan() { fanSt = null; clearTimeout(fanT); fanT = 0; const f = $('domFan'); if (f) f.hidden = true; }
function openStanceFan(btn) {
  const st = btn.dataset.stance, t = cards.team(ME); if (!st || !t) return; fanSt = st;
  const c = Object.values(CARDS).find(k => k.stance === st), desc = c ? c.desc || c.info : 'Truppen rücken zum nächsten Bohrturm vor, der nicht euch gehört';
  const all = ['land', 'air', 'sea'].filter(d => rushHave[d]).every(d => cards.stanceOf(ME, d) === st);
  const b = (d, lbl, icon, on, off) => `<button data-fdom="${d}" class="${on ? 'on' : ''}" ${off ? 'disabled' : ''}>${icon ? `<i>${icon}</i>` : ''}${lbl}</button>`;
  const f = $('domFan'); f.innerHTML = `<b>${STANCE_SHORT[st]} für …</b><div>${b('all', 'Alle', '', all, false)}${['land', 'air', 'sea'].map(d => b(d, DOM_NAME[d], DOM_ICON[d], !all && rushHave[d] && cards.stanceOf(ME, d) === st, !rushHave[d])).join('')}</div><small>${desc}</small>`;
  f.hidden = false; const br = btn.getBoundingClientRect(), cr = $('cards').getBoundingClientRect();
  if (document.body.classList.contains('querpult')) { f.style.left = ''; f.style.top = `${Math.max(8, Math.min(innerHeight - f.offsetHeight - 8, br.top - 8))}px`; uiSfx('select'); return; }
  f.style.top = ''; f.style.left = `${Math.max(6, Math.min(cr.width - f.offsetWidth - 6, br.left - cr.left - 8))}px`; f.style.setProperty('--arrow', `${br.left - cr.left + br.width / 2 - parseFloat(f.style.left)}px`); uiSfx('select');
}
$('cardStance').addEventListener('pointerdown', e => { if (!document.body.classList.contains('mobpult') && !document.body.classList.contains('touchpult')) return; const b = e.target.closest('[data-fan]'); if (!b) return; clearTimeout(fanT); fanXY = [e.clientX, e.clientY];
  fanT = setTimeout(() => { fanT = 0; pultSkipClick = true; openStanceFan(b); }, 420); });
$('cardStance').addEventListener('pointermove', e => { if (fanT && fanXY && Math.hypot(e.clientX - fanXY[0], e.clientY - fanXY[1]) > 10) { clearTimeout(fanT); fanT = 0; } });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('cardStance').addEventListener(ev, () => { clearTimeout(fanT); fanT = 0; });
$('cardStance').addEventListener('contextmenu', e => { if (document.body.classList.contains('mobpult') || document.body.classList.contains('touchpult')) e.preventDefault(); });
$('domFan').addEventListener('click', e => { const b = e.target.closest('[data-fdom]'); if (!b || b.disabled || !fanSt) return; const d = b.dataset.fdom;
  if (command({ t: 'rushStance', st: fanSt, dom: d === 'all' ? null : d })) uiSfx('move'); closeStanceFan(); renderRushMark(); renderCards(true); });
// Vorrat am Handy-Pult: ein Knopf, Antippen klappt die Felder nach oben auf
$('stashBtn').addEventListener('click', () => { document.body.classList.toggle('stashOpen'); closeStanceFan(); uiSfx('select'); });
$('cardStash').addEventListener('click', () => { if (document.body.classList.contains('mobpult') || document.body.classList.contains('touchpult')) setTimeout(() => document.body.classList.remove('stashOpen'), 0); });
// Antippen außerhalb schließt Fächer und Vorrat; ein Klick direkt nach langem Drücken oder Wischen wird geschluckt
document.addEventListener('pointerdown', e => { if (!document.body.classList.contains('mobpult') && !document.body.classList.contains('touchpult')) return;
  if (fanSt && !e.target.closest?.('#domFan')) closeStanceFan();
  if (document.body.classList.contains('stashOpen') && !e.target.closest?.('#cardStash,#stashBtn')) document.body.classList.remove('stashOpen'); }, true);
document.addEventListener('click', e => { if (pultSkipClick) { pultSkipClick = false; if (e.target.closest?.('#cards')) { e.preventDefault(); e.stopPropagation(); } } }, true);
// Wisch nach unten auf dem Pult klappt es ein, nach oben (oder der Knopf) wieder auf
let pultSwipe = null;
$('cards').addEventListener('pointerdown', e => { if (document.body.classList.contains('mobpult') && !document.body.classList.contains('querpult') && e.pointerType !== 'mouse') pultSwipe = [e.clientX, e.clientY]; });
$('cards').addEventListener('pointerup', e => { if (!pultSwipe || fanSt) { pultSwipe = null; return; } const dx = e.clientX - pultSwipe[0], dy = e.clientY - pultSwipe[1]; pultSwipe = null;
  if (Math.abs(dy) > 40 && Math.abs(dx) < 60 && (dy > 0) !== pultMin) { pultSkipClick = true; setTimeout(() => { pultSkipClick = false; }, 60); setPultMin(dy > 0); uiSfx('select'); } });
$('cards').addEventListener('pointercancel', () => { pultSwipe = null; });
$('pultOpen').addEventListener('click', () => setPultMin(false));
// ---------- Rush: Aufträge an Türmen (Menü am Turm) ----------
let towerMenuRig = -1, towerMenuKey = null, orderFlash = null, towerTapped = false;
const ORDER_TIP = { capture: 'Bodentruppen nehmen den Turm ein', defend: 'Bodentruppen bleiben am Turm (60 s)', bomb: 'Flieger greifen die Abwehr am Turm an (45 s)', cover: 'Flieger kreisen über dem Turm (60 s)', shell: 'Schiffe beschießen den Turm von der Küste aus (60 s)' };
function closeTowerMenu() { towerMenuRig = -1; towerMenuKey = null; const el = $('towerMenu'); if (el) el.hidden = true; }
// Menü am Turm, am gegnerischen HQ oder im Gelände (v367): Aufträge, „Sammeln hier“ und „Großangriff“ (früher Haltungen), laufendes Sammeln/Angriff aufheben
const DOM_ARG = (sea) => rushDom === 'all' ? (sea ? 'sea' : null) : rushDom; // Alle + Wasser: nur die Schiffe sammeln dort
function openRushMenu(target, cx, cy, p) {
  const d = target.rig, hq = target.hq, rig = d ? derricks.indexOf(d) : -1, key = d ? 'r' + rig : hq ? 'hq' : 'p';
  if (towerMenuRig !== -1 && towerMenuKey === key && key !== 'p') { closeTowerMenu(); return true; } // erneut tippen schließt
  const t = cards.team(ME), all = cards.allStances(ME), sea = d ? d.water : !!target.sea, dom = DOM_ARG(sea);
  const opts = d ? cards.orderOptions(ME, rig) : [];
  const canGather = all.includes('gather') && (!d || d.owner === ME) && !hq, canAssault = all.includes('assault') && !!hq;
  const running = ['land', 'air', 'sea'].filter(g => ['gather', 'assault'].includes(cards.stanceOf(ME, g)) && cards.army(ME).some(u => cards.domOf(u) === g));
  if (!opts.length && !canGather && !canAssault && !running.length) return false;
  const who = dom ? DOM_NAME[dom] : 'Alle';
  const el = $('towerMenu'); towerMenuRig = rig < 0 ? -2 : rig; towerMenuKey = key;
  el.innerHTML = `<div class="tmHead">${d ? (d.owner === ME ? 'Eigener Turm' : d.owner ? 'Gegnerischer Turm' : 'Freier Turm') : hq ? 'Gegnerisches HQ' : sea ? 'Wasser' : 'Gelände'}</div>` + opts.map(o => o.active != null
      ? `<div class="tmRow"><button data-tm="more" data-kind="${o.kind}" data-tip="Doppelter Bedarf: mehr Einheiten hinschicken"><b>${o.name}</b><small>${o.active} unterwegs · Mehr schicken</small></button><button class="sq" data-tm="cancel" data-kind="${o.kind}" aria-label="${o.name} abbrechen"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3 L13 13 M13 3 L3 13" stroke="currentColor" stroke-width="2"/></svg></button></div>`
      : `<button data-tm="order" data-kind="${o.kind}" data-tip="${ORDER_TIP[o.kind]}"><b>${o.name}</b><small>${DOM_NAME[o.dom]} · ${o.free} bereit</small></button>`).join('')
    + (canGather ? `<button data-tm="gather" data-tip="Truppen sammeln sich hier und warten, bis du eine Haltung wählst"><b>Sammeln hier</b><small>${who} · bis zur nächsten Haltung</small></button>` : '')
    + (canAssault ? `<button data-tm="assault" data-tip="Alle ziehen gemeinsam los, Nachzügler werden abgewartet"><b>Großangriff</b><small>${who} · auf das HQ</small></button>` : '')
    + running.map(g => `<button data-tm="stop" data-dom="${g}"><b>${STANCE_SHORT[cards.stanceOf(ME, g)]} aufheben</b><small>${DOM_NAME[g]} · zurück auf Vorrücken</small></button>`).join('')
    + (document.body.classList.contains('mobpult') ? '<button class="tmClose" data-tm="close">Schließen</button>' : ''); // Handy-Pult: Menü als Blatt von unten (v372)
  el.hidden = false; el._p = { x: p.x, z: p.z, sea, dom };
  const r = el.getBoundingClientRect(), x = Math.max(8, Math.min(innerWidth - r.width - 8, cx - r.width / 2)), y = Math.max(8, Math.min(innerHeight - r.height - 8, cy - r.height - 24));
  el.style.left = x + 'px'; el.style.top = y + 'px'; uiSfx('select'); return true;
}
function towerMenuPress(b) {
  const rig = towerMenuRig, kind = b.dataset.kind, act = b.dataset.tm, el = $('towerMenu'), m = el._p; if (rig === -1) return;
  if (act === 'close') { closeTowerMenu(); return; }
  if (act === 'gather' || act === 'assault') { if (command({ t: 'rushStance', st: act, dom: m.dom, mark: { x: m.x, z: m.z, sea: m.sea } })) { marker(m, act === 'assault' ? '#ff5a4a' : '#ffe14d'); uiSfx('move'); } renderRushMark(); renderCards(true); }
  else if (act === 'stop') { if (command({ t: 'rushStance', st: 'advance', dom: cards.team(ME).domStance?.[b.dataset.dom] ? b.dataset.dom : null })) uiSfx('move'); renderRushMark(); renderCards(true); }
  else if (rig < 0) {}
  else if (act === 'cancel') { if (command({ t: 'towerCancel', rig, kind })) { uiSfx('move'); toast('Auftrag aufgehoben'); } }
  else if (!command({ t: 'towerOrder', rig, kind }) && act === 'order') toast('Keine passenden Einheiten erreichen diesen Turm', 'error');
  closeTowerMenu();
}
function towerOrderFeedback(rig, r) {
  const d = derricks[rig]; if (!d || !r.n) return;
  orderFlash = { rig, until: performance.now() + 2500 }; marker(d.pos, r.kind === 'defend' || r.kind === 'cover' ? '#7cdc5a' : '#ff5a4a'); uiSfx('move');
  toast(`${{ capture: 'Erobern', defend: 'Besetzen', bomb: 'Luftangriff', cover: 'Luftschirm', shell: 'Beschießen' }[r.kind]}: ${r.n} ${r.n === 1 ? 'Einheit' : 'Einheiten'} unterwegs${r.weak ? ' – eher zu schwach' : ''}`);
}
// Für das Overlay: Zähler am Turm und kurze Linien zu den Ausgewählten
const towerOrderLabel = d => cardMode && cards.state() ? cards.orderLabel(ME, derricks.indexOf(d)) : null;
function orderLines() {
  if (!orderFlash || performance.now() > orderFlash.until || !cards.state()) return null; const d = derricks[orderFlash.rig]; if (!d) return null;
  const ids = new Set(cards.ordersAt(ME, orderFlash.rig).map(o => o.id)); return { d, us: cards.army(ME).filter(u => ids.has(u.order)) };
}
// Kartenbalken: Anteil bei gegebener Spielzeit. In der Bildschleife mit interpolierter Zeit (simTime + simAcc) aufgerufen,
// damit er flüssig läuft statt alle 0,3 s zu springen.
function cardBarFrame(t, at) {
  const wait = !t.hand.length || t.queued, f = !wait ? Math.max(0, 1 - (at - t.openT) / CARD_DECIDE) : Math.max(0, Math.min(1, 1 - (t.nextT - at) / (t.waitLen || CARD_EVERY)));
  const bank = !wait && at - t.openT > CARD_DECIDE; // Balken abgelaufen: Abwarten sammelt Punkte
  return { wait, bank, pct: bank ? 100 : Math.min(100, f * 100) };
}
let cardBarEl = null, cardBarLast = -1;
function smoothCardBar(rate) {
  if (!cardMode || eco.over || defenseState()) return;
  const S = cards.state(); if (!S) return; const t = cards.team(ME); if (!t) return;
  const { bank, pct } = cardBarFrame(t, simTime + (rate > 0 ? simAcc : 0)); if (bank) return; // Zustand „Punkte sammeln“ hält renderCards
  const w = Math.round(pct * 10) / 10; if (w === cardBarLast) return; cardBarLast = w; (cardBarEl ||= $('cardBar')).style.width = `${w}%`;
}
function renderCards(force) {
  placeRushDock();
  if(defenseState()){ $('cards').hidden=true;renderDefense(force);return; }
  renderCardHist(); renderStash();
  const el = $('cards'); if (!cardMode || !cards.state()) { el.hidden = true; closeTowerMenu(); return; }
  const t = cards.team(ME); el.hidden = eco.over;
  const key = t.hand.join(',') + '|' + (t.counter?.id || '') + '|' + cards.rerollCost(ME) + '|' + !!t.queued + '|' + t.pre + '|' + t.pile.length; // ohne Punktestand: sonst wird die Hand ständig neu gebaut (stört langes Drücken)
  const touch = document.body.classList.contains('touchpult'), desk = document.body.classList.contains('deskpult') && !touch, mob = document.body.classList.contains('mobpult') || touch; if (desk || (mob && !touch)) rushDom = 'all'; // am Pult wählt die Tabelle bzw. das lange Drücken die Gattung; Tablet (v374): sichtbare Gattungs-Leiste
  const dk = renderDomBar(t), cur = cards.stanceOf(ME, rushDomArg());
  const sk = desk + '|' + mob + '|' + t.stance + '|' + dk + '|' + JSON.stringify(rushHave) + '|' + JSON.stringify(t.domStance || {}) + '|' + cards.stances(ME).join(',') + '|' + JSON.stringify(t.marks || {}); renderRushMark();
  if (force || sk !== stanceKey) { stanceKey = sk; // Haltung: feste Knöpfe statt Karten
    if (desk) $('cardStance').innerHTML = stanceMatrix(t); else
    $('cardStance').innerHTML = cards.stances(ME).map(st => { const c = Object.values(CARDS).find(k => k.stance === st); return `<button data-stance="${st}" data-key="${4 + cards.stances(ME).indexOf(st)}" class="${cur === st ? 'on' : ''}" aria-label="${STANCE_SHORT[st]}" ${mob ? 'data-fan="1"' : `data-tip="${(rushDom !== 'all' ? 'Nur ' + DOM_NAME[rushDom] + ': ' : '') + (c ? c.desc || c.info : 'Truppen rücken zum nächsten Bohrturm vor, der nicht euch gehört') }"`}><img src="${symbol(SYMBOL[st])}" alt="">${STANCE_SHORT[st]}${stanceIcons(st)}</button>`; }).join(''); }
  if (force || key !== cardsKey) { cardsKey = key;
    $('cardHand').classList.toggle('queued', !!t.queued);
    $('cardHand').innerHTML = t.hand.length ? t.hand.map((id, i) => cardTile(id, `data-card="${i}" data-key="${i + 1}"${t.pre === i ? ' data-pre="1"' : ''}${t.counter?.id === id && t.hand.indexOf(id) === i ? ` data-counter="Konter: ${TYPES[t.counter.vs]?.name || ''}"` : ''}`)).join('')
      : '<div class="cardWait">Nächste Karten kommen …</div>';
    const cost = cards.rerollCost(ME); $('cardReroll').hidden = !t.hand.length; const pi = cards.pileInfo(ME); $('cardReroll').innerHTML = `<svg class="rrI" viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="5" y="5" width="2" height="2" fill="currentColor"/><rect x="9" y="9" width="2" height="2" fill="currentColor"/></svg><span class="rrT">Neu würfeln</span><small>−${cost}<span class="rrP"> Punkte · Stapel ${pi ? pi.pile : 0}</span></small>`; $('cardReroll').setAttribute('aria-label', `Neu würfeln, kostet ${cost} Punkte`); 
  }
  $('cardReroll').disabled = !!rushAim || t.pts <= cards.rerollCost(ME) + 1;
  const { wait, bank } = cardBarFrame(t, simTime); // Breite setzt cardBarFrame, hier nur Zustand und Klassen
  cardBarLast = -1; $('cardBar').style.width = `${cardBarFrame(t, simTime).pct}%`; $('cardBar').classList.toggle('wait', wait); $('cardBar').classList.toggle('bank', !!bank);
  $('cardBank').hidden = !bank && !t.queued; $('cardBank').classList.toggle('pre', !!t.queued); $('cardBank').classList.toggle('hint', !!(t.queued && t.pre == null && !rushAim && !kb.pointing && !(rushAutoHeld && params.paused)));
  $('paused').classList.toggle('auto', !!(rushAutoHeld && params.paused)); $('cards').classList.toggle('held', !!(rushAutoHeld && params.paused));
  if (rushAim) { $('cardBank').hidden = false; $('cardBank').classList.add('pre'); $('cardBank').textContent = rushAim.kind === 'build' ? `${TYPES[rushAim.build].name}: ${TYPES[rushAim.build].hits.includes('ground') || TYPES[rushAim.build].hits.includes('air') ? 'eigenen Bohrturm antippen' : 'Stelle am eigenen Ufer antippen'}` : AIM_POINT.has(rushAim.kind) ? `${AIM_NAMES[rushAim.kind]}: Landepunkt auf der Karte antippen` : `${AIM_NAMES[rushAim.kind]}: ${rushAim.a ? 'jetzt das Ende der Linie antippen' : 'Anfang der Linie auf der Karte antippen'}`; }
  else if (kb.pointing) { $('cardBank').hidden = false; $('cardBank').classList.add('pre'); $('cardBank').textContent = 'Punkt wählen: Pfeile bewegen (Umschalt = schnell), Enter setzt, Esc bricht ab'; }
  else if (rushAutoHeld && params.paused) { $('cardBank').hidden = false; $('cardBank').classList.add('pre'); $('cardBank').textContent = 'Auto-Pause – wartet auf deine Kartenwahl'; }
  else if (t.queued) $('cardBank').textContent = t.pre != null ? `Vorgemerkt: ${CARDS[t.hand[t.pre]].name} – kommt, sobald der Balken voll ist` : 'Nächste Karten – antippen zum Vormerken';
  else if (bank) $('cardBank').textContent = t.pts >= cards.waitCap() ? `Abwarten: Höchststand ${cards.waitCap()} erreicht` : `Abwarten: +${Math.floor(t.banked || 0)} Punkte (${(Math.round(waitRate(t, simTime) * GAME_SPEED * params.speed * 100) / 100).toLocaleString('de-DE')}/s)`;
}
// zuletzt gespielte Karten (links über der Kartenleiste, neueste unten, ältere verblassen nach oben)
let rushHist = [];
// Vorrat (rechts): gesammelte Befehle, Einsätze und Stellungen; Antippen löst sie aus
function renderStash() {
  renderGear();
  const el = $('cardStash'), t = cardMode && cards.state() && cards.team(ME), st = (t && t.stash) || []; el.hidden = !st.length; if (el.hidden) { $('stashBtn').hidden = true; document.body.classList.remove('stashOpen'); return; }
  const key = st.join(','); if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = st.map((id, i) => `<button data-stash="${i}" data-key="⇧${i + 1}" class="${CARDS[id].drop ? 'airDrop ' : ''}rarity-${CARDS[id].rarity} ${isOrderCard(CARDS[id]) ? 'order' : ''}" data-tip="${cardDetail(id).replace(/"/g, '&quot;')}"><img src="${cardImg(CARDS[id])}" alt=""></button>`).join(''); }
  el.style.bottom = `${innerHeight - $('cards').getBoundingClientRect().top + 8}px`;
  const sb = $('stashBtn'), sk = st.join(',') + '|' + st.length; sb.hidden = !document.body.classList.contains('mobpult') && !document.body.classList.contains('touchpult');
  if (sb.dataset.k !== sk) { sb.dataset.k = sk; sb.innerHTML = `<img src="${cardImg(CARDS[st[st.length - 1]])}" alt=""><b>${st.length}</b>`; sb.setAttribute('aria-label', `Vorrat öffnen (${st.length})`); }
}
// Einsatz-Leiste (rechts, links neben dem Vorrat): feste Einsätze mit Ladeanzeige (dunkler Vorhang); voll = gelber Rahmen, Antippen löst aus
const GEAR_KEYS = ['X', 'C', 'V'];
function renderGear() {
  const el = $('cardGear'), t = cardMode && !defenseState() && cards.state() && cards.team(ME), gs = (t && t.gear) || []; el.hidden = !gs.length || eco.over; if (el.hidden) return;
  const key = gs.map(g => g.id).join(','); if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = gs.map((g, i) => `<button data-gear="${i}" data-key="${GEAR_KEYS[i]}" class="${CARDS[g.id].drop ? 'airDrop ' : ''}rarity-${CARDS[g.id].rarity}"><img src="${cardImg(CARDS[g.id])}" alt=""><i></i></button>`).join(''); }
  const sp = GAME_SPEED * (params.speed || 1);
  gs.forEach((g, i) => { const b = el.children[i]; if (!b) return; const ready = cards.gearReady(ME, i), full = g.c >= 1, left = Math.ceil((1 - g.c) * cards.gearTime(g.id) / sp);
    b.classList.toggle('ready', ready); b.classList.toggle('blocked', full && !ready); b.children[1].style.height = `${Math.round((1 - g.c) * 100)}%`;
    b.dataset.tip = `${cardDetail(g.id)}\n${full ? (ready ? 'Bereit – antippen zum Auslösen.' : 'Geladen, gerade nicht einsetzbar.') : `Lädt noch etwa ${left} s.`} Liegst du bei den Bohrtürmen hinten, lädt es schneller.`; });
  const stash = $('cardStash'); el.style.right = `calc(${stash.hidden ? 10 : 68}px + env(safe-area-inset-right))`;
  el.style.bottom = `${innerHeight - $('cards').getBoundingClientRect().top + 8}px`;
}
// Gegnerische Karten (v331): Einsätze/Befehle immer, Truppenkarten nur mit Abhörstation – kurz als Bild oben rechts unter den Knöpfen
const FOE_INTEL_MS = 5000, FOE_INTEL_MAX = 3;
function foeIntel(id, heard) {
  const el = $('foeIntel'); if (!el || demo || !cardMode || defenseState()) return; const c = CARDS[id];
  const d = document.createElement('div'); d.className = `rarity-${c.rarity}${heard ? ' heard' : ''}`; d.dataset.id = id;
  d.innerHTML = `<img src="${cardImg(c)}" alt=""><span><small>${heard ? 'Abgehört' : 'Gegner setzt ein'}</small>${c.name}</span>`;
  el.prepend(d); while (el.children.length > FOE_INTEL_MAX) el.lastChild.remove();
  el.style.top = `${$('ctl').getBoundingClientRect().bottom + 8}px`;
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, FOE_INTEL_MS);
}
function renderCardHist() {
  const el = $('cardHist'); el.hidden = !cardMode || !rushHist.length; if (el.hidden) return; const key = rushHist.join(',');
  if (el.dataset.k !== key) el.dataset.k = key, el.innerHTML = rushHist.map((id, i) => `<div class="rarity-${CARDS[id].rarity} ${isOrderCard(CARDS[id]) ? 'order' : ''}" style="opacity:${[0.35, 0.65, 1][i + 3 - rushHist.length]}" data-tip="${CARDS[id].name}"><img src="${cardImg(CARDS[id])}" alt=""></div>`).join('');
  el.style.bottom = `${innerHeight - $('cards').getBoundingClientRect().top + 8}px`;
}
// ---------- Rush-Bedienung (rush-controls.js) ----------
let tut = null; // laufende Einführung (Schritt), von Tests und updateUi gelesen
const { weatherHint, specialTick, PC, tutStart, tutTick, tutPlace, tutEnd, stashKey, rushAutoTick, kb, kbShow, kbReset, rushKey, cardPlayed, cardEffect, handCard, stancePress, rerollKey } = createRushControls({
  get memories() { return memories; }, get players() { return players; }, get jumpTo() { return jumpTo; },
  get $() { return $; },
  get thumb() { return thumb; },
  get ME() { return ME; },
  get aimAuto() { return aimAuto; },
  get aimCancel() { return aimCancel; },
  get aimStart() { return aimStart; },
  get camUserT() { return camUserT; }, set camUserT(v) { camUserT = v; },
  get cardMode() { return cardMode; },
  get cards() { return cards; },
  get career() { return career; },
  get command() { return command; },
  get defenseState() { return defenseState; },
  get derricks() { return derricks; },
  get eco() { return eco; },
  get marker() { return marker; },
  get params() { return params; },
  get renderCardHist() { return renderCardHist; },
  get renderCards() { return renderCards; },
  get renderDefense() { return renderDefense; },
  get renderRushMark() { return renderRushMark; },
  get renderRushTitle() { return renderRushTitle; },
  get renderStash() { return renderStash; },
  get rushAim() { return rushAim; },
  get rushAutoHeld() { return rushAutoHeld; }, set rushAutoHeld(v) { rushAutoHeld = v; },
  get rushAutoKey() { return rushAutoKey; }, set rushAutoKey(v) { rushAutoKey = v; },
  get rushHist() { return rushHist; }, set rushHist(v) { rushHist = v; },
  get rushTap() { return rushTap; },
  get rushDom() { return rushDom; }, set rushDom(v) { rushDom = v; },
  get closeTowerMenu() { return closeTowerMenu; }, get towerMenuRig() { return towerMenuRig; }, get towerMenuPress() { return towerMenuPress; }, get towerTapped() { return towerTapped; },
  get saveCareer() { return saveCareer; },
  get setContinueAvailable() { return setContinueAvailable; },
  get setPaused() { return setPaused; },
  get simTime() { return simTime; },
  get startDeck() { return startDeck; },
  get toast() { return toast; },
  get tut() { return tut; }, set tut(v) { tut = v; },
  get uiSfx() { return uiSfx; }
});
// ---------- Befehle ----------
// Jede Eingabe, die den Spielzustand ändert, wird als Befehl (reine Daten, Einheiten über uid) an applyCommand(team, c) gegeben.
// Die Oberfläche löst nur Tippen/Klicken in Ziele auf und ruft command(c). Später geht derselbe Befehl übers Netz an den Server.
const idOf = u => (u.uid ??= ++uidSeq);
const unitById = id => units.find(u => u.uid === id && u.alive) || null;
const idsOf = list => [...list].map(idOf);
const own = (team, ids) => (ids || []).map(unitById).filter(u => u && u.team === team);
const tell = (team, msg, sfx) => { if (team === ME) toast(msg, sfx); };
const cmdLog = []; // letzte Befehle (Fehlersuche, später Wiederholungen)
function command(c) { cmdLog.push({ t: simTime, c }); if (cmdLog.length > 200) cmdLog.shift(); return applyCommand(ME, c); }
function applyCommand(team, c) { const f = c && CMD[c.t]; if(defenseState()&&!String(c?.t).startsWith('defense'))return false; if (!f || eco.over) return false; if (c.ids) for (const u of own(team, c.ids)) u.hunt = null; return f(team, c) ?? true; } // neuer Befehl beendet die Verfolgung
const stopPatrol = list => { for (const u of list) if (u.patrol) { u.patrol = null; u.patReturn = false; } };
const CMD = {
  // Rush (v363): Haltung für alle oder eine Gattung (Land, Luft, See); Turmbefehl über die Ausschreibung
  rushStance(team, { st, dom, mark }) { if (!cardMode) return false; let ok = false; if (mark && ['gather', 'assault'].includes(st)) ok = cards.setMark(team, mark.sea ? st + 'Sea' : st, { x: mark.x, z: mark.z }); return cards.setStance(team, st, simTime, dom) || ok; }, // Sammeln/Großangriff mit Punkt (v367)
  towerOrder(team, { rig, kind }) { if (!cardMode) return false; const r = cards.towerOrder(team, rig, kind, simTime); if (r && team === ME) towerOrderFeedback(rig, r); return !!r?.n; },
  towerCancel(team, { rig, kind }) { return cardMode && cards.cancelOrder(team, rig, kind); },
  defenseChoose(team,{id}){const st=defenseState();return team===ME&&st&&chooseDefenseCard(st,id);},
  defensePlace(team,{x,z}){return team===ME&&placeDefenseCard(x,z);},
  defenseMove(team,{id,x,z}){return team===ME&&moveDefenseUnit(unitById(id),x,z);},
  defenseReroll(team){const st=defenseState();return team===ME&&st&&rerollDefense(st,defenseDeck(),defenseUsable);},
  defenseSkip(team){const st=defenseState();return team===ME&&st&&skipDefensePick(st,defenseDeck(),defenseUsable);},
  defenseExtra(team){const st=defenseState();return team===ME&&st&&extraDefensePick(st,defenseDeck(),defenseUsable);},
  defenseStart(team){return team===ME&&startDefenseWave();},

  // Bewegen: Bodentruppen und Schiffe per Wegfindung auf Zielkacheln, Flugzeuge kreisen am Punkt; queue = Wegpunkt anhängen
  move(team, { ids, x, z, queue }) {
    const sel = own(team, ids); if (!sel.length) return false; stopPatrol(sel);
    const list = sel.filter(u => u.def.dom !== 'air' && u.def.speed), goals = goalTiles(list, x, z), oid = ++orderSeq;
    for (const u of list) { u.orderId = oid; u.bomb = null; if (u.jobs && !queue) { u.jobs = []; u.work = null; } }
    for (const u of list) {
      const gt = goals.get(u); if (!gt) continue;
      if (queue && !u.attack && u.path && u.path.length) { const last = u.path[u.path.length - 1]; u.path = u.path.concat(findPath(u, gt[0], gt[1], last.x, last.y) || []); }
      else { u.attack = null; u.board = null; u.path = findPath(u, gt[0], gt[1]); }
      if (u.type === 'transport') u.autoUnload = TH[tileAt(x, z)] > 0 && cargoOf(u).length > 0;
    }
    for (const u of sel) if (u.def.dom === 'air') {
      if (queue && !u.attack) (u.wps ||= []).push(new THREE.Vector3(x, 0, z));
      else { u.wps = []; u.anchor.set(x, 0, z); u.anchorUnit = null; u.attack = null; }
    }
    return true;
  },
  attack(team, { ids, target }) {
    const sel = own(team, ids), t = unitById(target); if (!sel.length || !t || allied(t.team, team)) return false; stopPatrol(sel);
    for (const s of sel) if (s.def.range > 0 && canHit(s, t)) { s.attack = t; s.bomb = null; s.path = null; s.repath = 0; } else if (s.def.recon) { s.attack = t; s.patrol = null; s.wps = []; s.anchorUnit = null; }
    return true;
  },
  // Einsteigen in ein bestimmtes eigenes Transportschiff; Ergebnis = Zahl der Einheiten
  board(team, { ids, ship }) {
    const t = unitById(ship); if (!t || t.team !== team || t.type !== 'transport') return 0;
    const sel = own(team, ids).filter(u => u !== t); stopPatrol(sel); const n = boardOrder(sel, t);
    if (n) tell(team, `${n} Einheiten steigen ein`); return n;
  },
  // Einsteigen-Knopf: jede Einheit ins nächste Transportschiff mit Platz
  boardAny(team, { ids }) {
    const list = own(team, ids).filter(canBoard); let n = 0;
    for (const u of list) { let best = null, bd = 1e9; for (const t of units) if (t.alive && t.team === team && t.type === 'transport') { const free = CARGO - cargoUse(t) - list.filter(o => o.board === t).reduce((a, o) => a + SLOT[o.type], 0); if (free < SLOT[u.type]) continue; const dd = hd(u, t); if (dd < bd) { bd = dd; best = t; } } if (best) n += boardOrder([u], best); }
    if (n) tell(team, `${n} Einheiten steigen ein`); else tell(team, 'Kein Transportschiff mit freiem Platz', 'error'); return n;
  },
  unload(team, { ids }) { for (const t of own(team, ids)) if (t.type === 'transport') { t.path = null; t.autoUnload = true; } },
  rtb(team, { ids }) { for (const u of own(team, ids)) if (u.def.dom === 'air') returnToBase(u); },
  // Start aus dem Hangar: ein bestimmtes Flugzeug (plane) oder alle startbereiten
  launch(team, { id, plane }) {
    const b = unitById(id); if (!b || b.team !== team) return 0; let n = 0, wait = 0;
    const list = plane != null ? [unitById(plane)].filter(p => p && p.home === b && p.state === 'parked') : parkedAt(b);
    for (const p of list) { if (startTakeoff(p)) { n++; if (b.rally) { p.anchor.copy(b.rally); p.anchorUnit = null; } } else wait++; }
    if (wait) tell(team, plane != null ? `${list[0].def.name} tankt noch` : `${wait} Flugzeug${wait > 1 ? 'e' : ''} tankt noch`, plane != null ? 'error' : undefined); return n;
  },
  upgrade(team, { id, to }) { const u = unitById(id), w = wallet(team); if (!u || u.team !== team || !w || w.oil < TYPES[to].cost || !startUpgrade(u, to)) return false; w.oil -= TYPES[to].cost; return true; },
  dismiss(team, { ids }) {
    const w = wallet(team); let r = 0, n = 0;
    for (const u of own(team, ids)) { if (u.def.building) continue; if (u.type === 'transport' && cargoOf(u).length) { tell(team, 'Erst entladen', 'error'); continue; } r += refundOf(u); kill(u, true); n++; }
    if (w) w.oil += r; if (n) tell(team, `${n} Einheiten entlassen, +${r} Öl`); return n;
  },
  toggle(team, { id }) { const b = unitById(id); if (!b || b.team !== team) return false; b.off = !b.off; if (b.off) b.starved = false; tell(team, `${b.def.name} ${b.off ? 'abgeschaltet' : 'eingeschaltet'}`); return true; },
  demolish(team, { id }) { const b = unitById(id), w = wallet(team); if (!b || b.team !== team || b.type === 'hq' || rushProtected(b)) return false; const r = refundOf(b); if (w) w.oil += r; kill(b, true); tell(team, `${b.def.name} abgerissen, +${r} Öl`); return true; },
  dive(team, { ids, on }) { for (const u of own(team, ids)) if (u.type === 'sub') { u.dive = !!on; u.diveSet = simTime; if (on && u.attack) u.attack = null; } },
  patrol(team, { ids, pts }) {
    if (!pts || pts.length < 2) return false;
    for (const u of own(team, ids)) if (patrolOk(u)) { u.patrol = pts.map(p => ({ x: p.x, z: p.z })); u.patI = 0; u.patGo = false; u.patReturn = false; u.attack = null; u.bomb = null; u.path = null; u.wps = []; if (u.def.dom === 'air') u.anchorUnit = null; }
    return true;
  },
  patstop(team, { ids }) { for (const u of own(team, ids)) if (u.patrol) { u.patrol = null; u.path = null; u.patReturn = false; if (u.def.dom === 'air') { u.anchor.set(u.pos.x, 0, u.pos.z); u.anchorUnit = null; } } },
  stop(team, { ids }) { for (const u of own(team, ids)) { u.patrol = null; u.path = null; u.attack = null; u.bomb = null; u.jobs = []; u.work = null; u.wps = []; if (u.def.dom === 'air') { u.anchor.set(u.pos.x, 0, u.pos.z); u.anchorUnit = null; } } },
  // Ausbilden: sofort in die Gebäude-Warteschlange oder auf die Warteliste (nur lokales Team)
  enqueue(team, { id, type }) { const b = unitById(id); if (!b || b.team !== team || !(PRODUCE[b.type] || []).includes(type)) return false; if (team === ME) enqueueOrWait(b, type); else queueUnit(b, type); return true; },
  // Abbrechen: Eintrag i der Warteliste (wait) oder Platz i der Gebäude-Warteschlange (Öl zurück)
  cancel(team, { id, i, wait }) {
    if (wait) { if (team !== ME || !waitList[i]) return false; waitList.splice(i, 1); return true; }
    const b = unitById(id), w = wallet(team); if (!b || b.team !== team || !b.queue[i]) return false; const type = b.queue[i];
    b.queue.splice(i, 1); if (w) w.oil += TYPES[type].cost; if (i === 0) b.prodT = 0; tell(team, `${TYPES[type].name} abgebrochen, Öl erstattet`); return true;
  },
  // Bauen: Ergebnis ist die uid des neuen Gebäudes (oder 0)
  build(team, { type, x, z }) {
    const w = wallet(team); if (!w || !BUILD_LIST.includes(type)) return 0; const why = canPlace(team, type, x, z);
    if (why) { tell(team, why, 'error'); return 0; } if (w.oil < TYPES[type].cost) { tell(team, 'Nicht genug Öl', 'error'); return 0; }
    w.oil -= TYPES[type].cost; return idOf(placeBuilding(team, type, x, z));
  },
  rally(team, { id, x, z }) { const b = unitById(id); if (!b || b.team !== team) return false; b.rally = new THREE.Vector3(x, surfAt(x, z), z); return true; },
  bomb(team, { ids, x, z }) { for (const u of own(team, ids)) if (u.def.arty || u.def.shell) { u.bomb = { x, z }; syncCross(u); u.attack = null; u.board = null; u.path = null; u.repath = 0; } },
  // Pionier-Auftrag (Räumen, Abholzen, Abbauen für alle; Mine/Sperre/Boje/Brücke/Kanal für einen); Brücke kommt als Plan {a, b}
  job(team, { ids, job, shift }) {
    const all = own(team, ids).filter(u => u.def.pion);
    if (job.kind === 'bridge' && job.plan) { if (!all.some(u => canJob(u, job))) return tell(team, 'Dafür braucht es den Pionier an Land', 'error'), false; const pl = planBridge(job.plan.a, job.plan.b); if (pl.err) return tell(team, pl.err, 'error'), false; job = { kind: 'bridge', b: makeBridge(team, pl) }; }
    const ps = all.filter(u => canJob(u, job)); if (!ps.length) return tell(team, job.sea ? 'Seeminen legt das Bergungsschiff' : 'Dafür braucht es den Pionier an Land', 'error'), false;
    const area = ['clear', 'cut', 'dismantle'].includes(job.kind), u = ps.length === 1 || job.kind === 'mine' || job.kind === 'trap' ? ps.reduce((a, b) => (a.jobs?.length || 0) <= (b.jobs?.length || 0) ? a : b) : ps[0];
    for (const p of area ? ps : [u]) { if (!shift && job.kind !== 'mine' && job.kind !== 'trap') { p.jobs = []; p.work = null; } (p.jobs ||= []).push(area ? { ...job } : job); p.attack = null; p.bomb = null; }
    return true;
  },
};
// ---------- Miniaturen: Einheiten/Gebäude im Pixel-Look klein rendern ----------
const MINI = 56, miniRT = new THREE.WebGLRenderTarget(MINI, MINI, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
const GAMMA = new Uint8Array(256).map((_, i) => Math.round(255 * Math.pow(i / 255, 1 / 2.2))); // Render-Target ist linear -> für die Anzeige umrechnen
const miniScene = new THREE.Scene(), miniCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60), miniBuf = new Uint8Array(MINI * MINI * 4);
miniScene.add(new THREE.HemisphereLight('#dcefff', '#6a5a48', 1.5)); { const l = new THREE.DirectionalLight('#fff1d6', 2.8); l.position.set(-3, 6, 4); miniScene.add(l); }
let miniModel = null;
function miniDraw(type, team, angle, canvas) {
  if (!miniModel || miniModel.type !== type || miniModel.team !== team) {
    if (miniModel) { miniScene.remove(miniModel.g); miniModel.g.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
    const { g } = MODELS[type](team); miniScene.add(g); miniModel = { type, team, g };
  }
  const def = TYPES[type], E = Math.max(0.55, def.r * 1.25, def.top * 0.75), cy = def.top * 0.42;
  miniModel.g.rotation.y = angle;
  Object.assign(miniCam, { left: -E, right: E, top: E, bottom: -E }); miniCam.updateProjectionMatrix();
  miniCam.position.set(8, 7 + cy, 8); miniCam.lookAt(0, cy, 0);
  renderer.setRenderTarget(miniRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(miniScene, miniCam);
  renderer.readRenderTargetPixels(miniRT, 0, 0, MINI, MINI, miniBuf); renderer.setRenderTarget(null);
  // spiegeln (WebGL zählt von unten) und dunklen Pixel-Umriss ziehen
  const c2 = canvas.getContext('2d'), img = c2.createImageData(MINI, MINI), d = img.data, A = (x, y) => x >= 0 && y >= 0 && x < MINI && y < MINI && miniBuf[((MINI - 1 - y) * MINI + x) * 4 + 3] > 40;
  for (let y = 0; y < MINI; y++) for (let x = 0; x < MINI; x++) {
    const o = (y * MINI + x) * 4, src = ((MINI - 1 - y) * MINI + x) * 4;
    if (A(x, y)) { d[o] = GAMMA[miniBuf[src]]; d[o + 1] = GAMMA[miniBuf[src + 1]]; d[o + 2] = GAMMA[miniBuf[src + 2]]; d[o + 3] = 255; }
    else if (A(x + 1, y) || A(x - 1, y) || A(x, y + 1) || A(x, y - 1)) { d[o] = 13; d[o + 1] = 22; d[o + 2] = 38; d[o + 3] = 255; }
  }
  c2.putImageData(img, 0, 0);
}
// Dieselbe Miniatur für Truppenkarten und Luftabwürfe nur einmal rendern.
const thumbs = new Map();
function thumb(type) { return miniature(type)?.url || ''; }
function miniature(type) {
  const key = ME + ':' + (Array.isArray(type) ? 'drop:' + type.join(',') : type);
  if (!thumbs.has(key)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = MINI;
    try {
      if (Array.isArray(type)) drawDrop(cv.getContext('2d'), type);
      else miniDraw(type, ME, 0, cv);
      thumbs.set(key, { canvas: cv, url: cv.toDataURL() });
    } catch (_) { return null; }
  }
  return thumbs.get(key);
}

function drawDrop(ctx, units) {
  ctx.imageSmoothingEnabled = false;
  // Positionen im 56er Raster: Hintergrund zuerst, Vordergrund zuletzt.
  const layout = units.length === 1 ? [[0, 0, 0, 56]]
    : units.length === 2 ? [[1, -3, -4, 42], [0, 16, 16, 42]]
    : [[1, -2, -4, 37], [2, 27, 14, 32], [0, -1, 20, 40]];
  for (const [index, x, y, size] of layout) {
    const model = miniature(units[index]);
    if (model) ctx.drawImage(model.canvas, x, y, size, size);
  }
  // Weißer Fallschirm mit dunkler Kontur, auch auf hellen Karten lesbar.
  const badge = [
    '....####....', '..##WWWW##..', '.#WWWWWWWW#.', '#WWWWWWWWWW#',
    '#WWWWWWWWWW#', '#W###WW###W#', '.#W#.WW.#W#.', '..#W#WW#W#..',
    '...#WWWW#...', '....#WW#....', '.....##.....'
  ];
  badge.forEach((row, y) => [...row].forEach((pixel, x) => {
    if (pixel === '.') return;
    ctx.fillStyle = pixel === 'W' ? '#fff' : '#0d1626';
    ctx.fillRect(MINI - row.length * 2 + x * 2, y * 2, 2, 2);
  }));
}
let portraitFor = null, portraitT = 0;
function updatePortrait(dt) {
  const cv = $('portrait'), one = !placing && selected.size === 1 ? [...selected][0] : !placing && !selected.size && inspect && inspect.def ? inspect : null;
  cv.hidden = !one; if (!one) { portraitFor = null; return; }
  if (one !== portraitFor) { portraitFor = one; try { miniDraw(one.type, one.team, 0, cv); } catch (e) { console.warn('Porträt', e); } }
}

// ---------- KI: Profile, Teamaufklärung und Angriffe je Teilnehmer ----------
const IC = 6;
function teamEyes(side) {
  const eyes = units.filter(u => players[u.team].side === side && u.alive && !stowed(u)).map(u => {
    const range=SIGHT[u.type]||6,d=u.def;
    const airRange=Math.max(range,d.sightAir||0,d.hits?.includes('air')?(d.rangeAir??d.range):0,d.aux?.hits?.includes('air')?d.aux.range:0);
    return {pos:u.pos,range,airRange};
  });
  for (const run of airRuns) if (run.kind === 'scout' && players[run.team]?.side === side && simTime < run.end) eyes.push({pos:{...airRunPosition(run,simTime),y:TYPES.drone.alt},range:run.sight});
  if (cardMode) eyes.push(...specials.eyes()); // Raketeneinschlag: für alle kurz aufgedeckt
  for (const d of derricks) if (d.owner && players[d.owner].side === side) eyes.push(d.radar ? { pos: { x: d.pos.x, y: d.pos.y + RADAR_EYE, z: d.pos.z }, range: RADAR_SIGHT, airRange: RADAR_SIGHT, clear: true } : d.special === 'flak' ? { pos: d.pos, range: 5, airRange: FLAK_TOWER.range + 1 } : { pos: d.pos, range: 5 });
  return cardMode ? weather.eyes(eyes) : eyes; // Nebel begrenzt die Sicht (Radar nicht)
}
// Luftkontakte (auch Kartenrand) benötigen keine erkundete Bodenkachel.
function airVisibleAt(pos){
  if(demo||mode!=='game'||revealAll||defenseState())return true;
  const side=players[ME]?.side;if(side==null)return false;
  return !!memories[side]?.omni||teamEyes(side).some(e=>Math.hypot(e.pos.x-pos.x,e.pos.z-pos.z)<=(e.airRange??e.range)&&(e.clear||barrierHit(raised(e.pos,.7),raised(pos,.5))===null));
}
// U-Boote sind getaucht kaum zu sehen; Jets im Flug (6), Schnellboote (4) und Sonarbojen (PION.buoyR) decken sie auf, nach einem Torpedoschuss ist es kurz sichtbar
const buoyed = (f, side) => f.type === 'sub' && buoys.some(b => players[b.team].side === side && Math.hypot(b.x - f.pos.x, b.z - f.pos.z) < PION.buoyR);
function stealthLimit(f, side) {
  if (f.type !== 'sub') return Infinity; if (f.spotUntil > simTime) return Infinity;
  for (const e of units) if (e.alive && players[e.team].side === side && ((e.def.dom === 'air' && e.state === 'fly' && hd(e, f) < 6) || (e.type === 'speedboat' && hd(e, f) < 4))) { f.spotUntil = simTime + 8; return Infinity; }
  return 2.5;
}
const jamLimit = (f, side) => cardMode ? specials.jamLimit(f, side) : Infinity; // Störsender (Rush)
function senseTeam(side, memory, eyes = teamEyes(side)) {
  const width = memory.RC;
  memory.visible.clear();
  const sees = (p, limit = Infinity, air = false, fog = Infinity) => memory.omni || eyes.some(e => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) <= Math.min(air ? (e.airRange ?? e.range) : e.range, limit, e.clear ? Infinity : fog) && (e.clear || barrierHit(raised(e.pos,.7),raised(p,.5))===null)); // clear: Radar sieht durch Hindernisse und Nebel
  const fogLim = f => cardMode ? weather.mistLimit(f) : Infinity; // Nebelschwaden (Rush): Ziel im Nebel nur aus der Nähe
  if (memory.omni) memory.exploredAt.fill(simTime);
  else for (const e of eyes) {
    const cx = Math.floor((e.pos.x + HALF) / IC), cz = Math.floor((e.pos.z + HALF) / IC), r = Math.ceil(e.range / IC);
    for (let z = Math.max(0, cz-r); z < Math.min(width, cz+r+1); z++) for (let x = Math.max(0, cx-r); x < Math.min(width, cx+r+1); x++)
      if (Math.hypot((x+0.5)*IC-HALF-e.pos.x, (z+0.5)*IC-HALF-e.pos.z) <= e.range) memory.exploredAt[z*width+x] = simTime;
  }
  for (const f of units) if (!defenseHidden(f) && players[f.team].side !== side && f.alive && !stowed(f) && (buoyed(f, side) || sees(f.pos, Math.min(inCover(f) ? COVER_SIGHT : stealthLimit(f, side), jamLimit(f, side)), f.def.dom === 'air', fogLim(f)))) {
    if (f.type === 'sub') f.seenT = simTime; // für die Augen-Anzeige: irgendein Gegner sieht das U-Boot
    memory.visible.add(f); memory.seen.set(f, { x: f.pos.x, z: f.pos.z, y: f.pos.y, type: f.type, team: f.team, t: simTime, building: !!f.def.building });
  }
  for (const [f, m] of memory.seen) if (!memory.visible.has(f) && sees(m, Math.min((['soldier','atinf','sniper'].includes(m.type) && (FOREST[tileAt(m.x,m.z)] || urban?.cover[tileAt(m.x,m.z)])) ? COVER_SIGHT : Infinity, jamLimit(m, side)), TYPES[m.type]?.dom === 'air', fogLim(m))) memory.seen.delete(f);
  for (const d of derricks) if (sees(d.pos)) memory.towers.set(d, d.owner);
}
function setupMatch(roster) {
  aaMem.clear();
  players = Object.fromEntries(roster.map(p => [p.id, p])); memories = {}; controllers = {}; for (const k in humanWallets) delete humanWallets[k]; for (const k in econ) delete econ[k]; stats = { teams: {}, samples: [], nextT: 0 };
  for (const p of roster) {
    const RC = Math.ceil(N / IC);
    const memory = memories[p.side] ??= { RC, exploredAt: new Float32Array(RC*RC).fill(-1), seen: new Map(), visible: new Set(), towers: new Map(), senseT: 0 };
    if (p.level && AI_LEVELS[p.level].sight) memory.omni = true;
    if (!human(p.id) && !cardMode) controllers[p.id] = createController(p, memory, roster);
  }
}
let demoT = 0;
function demoTick(dt) {
  if ((demoT -= dt) > 0) return; demoT = 4;
  for (const team of ['blue', 'red']) {
    const hq = units.find(u => u.team === team && u.type === 'hq'); if (!hq || units.filter(u => u.team === team && u.def.speed).length >= 12) continue;
    for (let i = 0; i < 2; i++) {
      const type = ['tank', 'tank', 'aa', 'soldier', 'soldier', 'plane'][Math.floor(rnd() * 6)];
      const p = type === 'plane' ? [hq.pos.x, hq.pos.z] : freeSpot(hq.pos.x + (team === 'blue' ? 3 : -3), hq.pos.z, type, 10, false); if (!p) continue;
      const u = spawn(type, team, p[0], p[1]); u.wave = true; u.visNow = u.shown = true; if (type === 'plane') u.anchor.set(hq.pos.x, 0, hq.pos.z);
    }
  }
}
// ---------- Unterhalt: jede Einheit kostet laufend Öl; bei leerem Vorrat und negativer Bilanz wird stillgelegt ----------
const econ = {}; // je Team: income, need (aktiver Unterhalt), short (Mangel), warnT
// Kasse: lokaler Spieler = eco (Anzeige), weitere Menschen (Mehrspieler) eigene Kasse, KI im Controller
const humanWallets = {};
const wallet = team => team === ME ? eco : human(team) || !controllers[team] ? (humanWallets[team] ??= { oil: 300, income: 3 }) : controllers[team].state;
const upkeepOf = u => u.alive && u.built >= 1 && !u.off && !u.starved ? UPKEEP[u.type] || 0 : 0;
const inactive = u => !!(u.off || u.starved);
function refundRate() { const lv = Object.values(players).filter(p => p.level).map(p => AI_LEVELS[p.level].refund); return lv.length ? Math.min(...lv) : 0.5; }
const refundOf = u => Math.floor(TYPES[u.type].cost * refundRate() * Math.max(0, u.hp) / u.def.hp);
// Kann sich das Team diesen Typ dauerhaft leisten? (KI: Puffer je Schwierigkeit, brutal fährt knapp)
function canKeep(team, type) {
  const e = econ[team]; if (!e) return true;
  const lv = players[team]?.level, margin = { easy: 0.8, normal: 0.3, hard: 0, brutal: -0.4 }[lv] ?? 0;
  return e.income - e.need - (UPKEEP[type] || 0) >= margin || (wallet(team)?.oil ?? 0) > 400;
}
function updateEconomy(dt, counts) {
  for (const id of Object.keys(players)) {
    const w = wallet(id); if (!w) continue;
    const e = econ[id] ??= { income: 0, need: 0, short: false, warnT: 0, tick: 0 };
    e.income = human(id) ? 1 + 2 * (counts[id] || 0) : (1.2 + 2 * (counts[id] || 0)) * AI_LEVELS[players[id].level].income;
    const mine = units.filter(u => u.alive && u.team === id);
    e.need = mine.reduce((a, u) => a + upkeepOf(u), 0);
    w.oil = Math.max(0, w.oil + (e.income - e.need) * dt); { const s = stT(id); s.oilIn += e.income * dt; s.upkeep += e.need * dt; }
    if (human(id)) w.income = Math.round(e.income * 10) / 10;
    if ((e.tick -= dt) > 0) continue; e.tick = 1;
    const starved = mine.filter(u => u.starved);
    if (w.oil <= 0.5 && e.income < e.need) {
      // stilllegen nach Stufe, innerhalb der Stufe teure zuerst, bis die Bilanz wieder trägt
      const cand = mine.filter(u => upkeepOf(u) > 0 && STARVE[u.type] !== undefined).sort((a, b) => STARVE[a.type] - STARVE[b.type] || UPKEEP[b.type] - UPKEEP[a.type]);
      let n = 0; for (const u of cand) { if (e.income >= e.need) break; u.starved = true; e.need -= UPKEEP[u.type]; n++; if (u.def.dom === 'air' && u.state !== 'parked') returnToBase(u); }
      if (n && id === ME && !e.short) autoPause('Ölmangel: Einheiten und Gebäude stillgelegt', 'lost');
      e.short = true;
    } else if (starved.length) {
      // wieder anfahren in umgekehrter Reihenfolge, solange die Bilanz es trägt (oder der Vorrat groß ist)
      starved.sort((a, b) => STARVE[b.type] - STARVE[a.type] || UPKEEP[a.type] - UPKEEP[b.type]);
      let one = w.oil > 150;
      for (const u of starved) { const up = UPKEEP[u.type]; if (e.income - e.need - up >= 0 || one) { u.starved = false; e.need += up; one = false; } else break; }
      e.short = mine.some(u => u.starved);
      if (!e.short && id === ME) toast('Versorgung wiederhergestellt', 'built');
    } else e.short = false;
    // Vorwarnung für den Spieler
    if (id === ME) { const left = e.need > e.income ? w.oil / (e.need - e.income) : Infinity; if (left < 30 && left > 0 && simTime > e.warnT) { e.warnT = simTime + 60; toast(`Öl reicht noch ${Math.ceil(left)} s – Bilanz negativ`, 'error'); } }
  }
}
// Rush: Bohrturm hat einen kleinen (unsichtbaren) Eroberungskreis; die Seite mit mehr Einheiten darin nimmt ihn ein, auch mitten im Gefecht (Gleichstand: nichts passiert)
function rushCapture(d, dt) {
  const change=cards.capture(d,dt);
  if(change){if(change.owner===ME)toast('Bohrturm erobert','capture');else if(change.before===ME)toast('Bohrturm verloren','lost');}
}
// Sanitätswagen/Pionier-Panzer (Rush): 5 Leben/s Spielzeit im jeweiligen Radius.
function medHeal(dt) {
  for (const m of units) {
    if (!m.alive || !(m.def.heals || m.def.repairs) || stowed(m)) continue;
    const R = m.def.heals || m.def.repairs;
    for (const u of units) {
      if (u === m || !u.alive || u.team !== m.team || u.def.dom !== 'ground' || u.def.building || stowed(u) ||
          (!m.def.heals && !u.def.veh) || u.hp >= u.def.hp || hd(u,m) >= R) continue;
      u.hp = Math.min(u.def.hp, u.hp + 5 * dt);
      u.healing = simTime; // dasselbe grüne Kreuz wie bei Basisheilung und Pionier-Reparaturen
      updateMembers(u);
      if (Math.random() < dt * 0.6 && visibleAt(u.pos)) puff(u.pos.clone().setY(u.pos.y + 0.5), '#7cdc5a', 0.12, 0.5, 0.8);
    }
  }
}
function updateMission(dt, time) {
  if (demo) { demoTick(dt); for (const d of derricks) if (d.owner && !d.special) d.arm.rotation.z = Math.sin(time * 2 + d.pos.x) * 0.25; return; }
  if (eco.over) return;
  if (!dt || mode !== 'game') return;
  const counts = {};
  for (const d of derricks) {
    if (cardMode) { rushCapture(d, dt); if (d.owner) counts[d.owner] = (counts[d.owner] || 0) + 1; if (d.radar) d.arm.rotation.y = d.owner ? time * 1.6 : 0; else if (d.special === 'radio') d.arm.visible = !d.owner || time % 1.2 < 0.6; else if (d.special === 'flak') flakTowerTick(d, dt); else if (d.special === 'listen') d.arm.rotation.y = d.owner && d.owner !== NEUTRAL ? time * 0.9 : 0; else if (d.special === 'merc') d.arm.rotation.y = Math.sin(time * 0.8) * 1.2; else if (d.special === 'silo' || d.special === 'jammer') {} else d.arm.rotation.z = d.owner ? Math.sin(time * 2 + d.pos.x) * 0.25 : 0; continue; }
    const nearby = units.filter(u => u.alive && !u.def.building && !stowed(u) && (d.water ? u.def.dom === 'sea' : u.def.dom !== 'air' && !['carrier','transport'].includes(u.type)) && hd(u, d) < (d.water ? 4.5 : u.def.dom === 'sea' ? 3.6 : 2.6));
    const present = nearby[0]?.team, before = d.owner;
    const fighting = nearby.some(u => simTime - (u.shotT ?? -99) < 4 || simTime - (u.hitAt ?? -99) < 4); // im Gefecht wird nicht erobert
    d.fight = fighting;
    if (present && !fighting && nearby.every(u => allied(present, u.team))) {
      if (d.claim && !allied(d.claim, present)) {
        d.prog = Math.max(0, d.prog - dt * 0.15);
        if (!d.prog) d.owner = d.claim = null;
      } else {
        d.claim ??= present; d.prog = Math.min(1, d.prog + dt * 0.15);
        if (d.prog >= 1) d.owner = d.claim;
      }
    }
    if (d.owner !== before) { if (d.owner === ME) toast('Bohrturm erobert', 'capture'); else if (before === ME) autoPause('Bohrturm verloren', 'lost'); }
    if (d.owner) counts[d.owner] = (counts[d.owner] || 0) + 1;
    d.arm.rotation.z = (d.shownOwner === undefined ? d.owner : d.shownOwner) ? Math.sin(time * 2 + d.pos.x) * 0.25 : 0; // Pumpe bewegt sich nur, wenn der Besitz bekannt ist (sonst verrät sie ihn)
  }
  if (cardMode) { if(defenseState())defenseStep(dt);else { cards.tick(dt, simTime); specials.step(dt); weather.step(dt); } updateStrikes(); updateZones(dt); medHeal(dt); if (rushAim && !params.paused && simTime - rushAim.t0 > 15) aimAuto(); } else updateEconomy(dt, counts); if (simTime >= stats.nextT) { stats.nextT = simTime + 10; sampleStats(); } // Ziel nicht gewählt (Spiel lief weiter): nach 15 s selbst zielen
  for (const [side, memory] of Object.entries(memories)) if (+side !== players[ME].side && (memory.senseT -= dt) <= 0) {
    senseTeam(+side, memory); memory.senseT = 0.2;
  }
  updateProduction(dt);
  for (const [id, controller] of Object.entries(controllers)) if (units.some(u => u.alive && u.team === id)) controller.tick(dt, counts[id] || 0);
}

// ---------- Render-Targets und Post-Shader ----------
const M = 2;
let rtColor, rtNormal, lowW, lowH, tW, tH;
const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
// Alpha des Normalpuffers kennzeichnet ausschließlich sichtbare Flugkörper.
// NoBlending schreibt den Marker unvermischt, der vorhandene Tiefenpuffer bleibt erhalten.
const airNormalMat=new THREE.MeshNormalMaterial({side:THREE.DoubleSide,opacity:.25,transparent:true,blending:THREE.NoBlending,depthWrite:false});
function renderAirFogMask(){
  if(!post.uniforms.uFogOn.value||!units.some(u=>u.alive&&u.def.dom==='air'&&u.g.visible)&&!airRuns.some(r=>airMeshes.get(r)?.visible))return;
  const mask=cam.layers.mask,clear=renderer.autoClear;
  cam.layers.set(AIR_FOG_LAYER);renderer.autoClear=false;scene.overrideMaterial=airNormalMat;
  try{renderer.render(scene,cam);}finally{scene.overrideMaterial=normalMat;renderer.autoClear=clear;cam.layers.mask=mask;}
}
const post = new THREE.ShaderMaterial({
  uniforms: { tColor: { value: null }, tNormal: { value: null }, tDepth: { value: null }, uSize: { value: new THREE.Vector2() }, uOffset: { value: new THREE.Vector2() },
    uPx: { value: 1 }, uNear: { value: 1 }, uFar: { value: 1 }, uTexel: { value: T }, uDepthEdge: { value: 0.5 }, uNormalEdge: { value: 0.35 },
    uFog: { value: null }, uFogOn: { value: 0 }, uMist: { value: null }, uMistOn: { value: 0 }, uMistN: { value: 72 }, uMistCol: { value: new THREE.Vector3(.8, .84, .88) }, uCamWorld: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2() }, uMapN: { value: 72 }, uHalfMap: { value: 36 }, uVoid: { value: new THREE.Vector3() } },
  vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `
    uniform sampler2D tColor, tNormal, tDepth, uFog, uMist;
    uniform float uFogOn, uMapN, uHalfMap, uMistOn, uMistN;
    uniform vec3 uMistCol;
    uniform mat4 uCamWorld;
    uniform vec2 uHalf;
    uniform vec3 uVoid;
    uniform vec2 uSize, uOffset;
    uniform float uPx, uNear, uFar, uTexel, uDepthEdge, uNormalEdge;
    float dep(vec2 c){ return uNear + texture2D(tDepth, c / uSize).r * (uFar - uNear); }
    vec3 nor(vec2 c){ return normalize(texture2D(tNormal, c / uSize).rgb * 2. - 1.); }
    float nEdge(vec2 c, vec2 o, float d, vec3 n){
      vec3 nn = nor(c + o); float dd = dep(c + o) - d;
      float ni = clamp(smoothstep(-.01, .01, dot(n - nn, vec3(1.))), 0., 1.);
      return (1. - dot(n, nn)) * step(-0.02, dd) * ni;
    }
    void main(){
      vec2 p = gl_FragCoord.xy / uPx + uOffset;
      vec2 c = floor(p) + .5;
      vec3 col = texture2D(tColor, c / uSize).rgb;
      float d = dep(c); vec3 n = nor(c);
      float dd = clamp(dep(c + vec2(1,0)) - d, 0., 2.) + clamp(dep(c - vec2(1,0)) - d, 0., 2.)
               + clamp(dep(c + vec2(0,1)) - d, 0., 2.) + clamp(dep(c - vec2(0,1)) - d, 0., 2.);
      float de = floor(smoothstep(1.8 * uTexel, 3.2 * uTexel, dd) * 2.) / 2.;
      float ne = step(.1, nEdge(c, vec2(1,0), d, n) + nEdge(c, vec2(-1,0), d, n) + nEdge(c, vec2(0,1), d, n) + nEdge(c, vec2(0,-1), d, n));
      col *= de > 0. ? 1. - uDepthEdge * de : 1. + uNormalEdge * ne;
      if (uMistOn > .5) { // Nebelschwaden (Wetter): weich gefilterte Dichte je Ort, unten dicht, auf Hügeln und in der Luft dünner
        float mz = dep(c);
        if (mz < uFar - 1.) {
          vec2 mn = c / uSize * 2. - 1.;
          vec4 mw = uCamWorld * vec4(mn.x * uHalf.x, mn.y * uHalf.y, -mz, 1.);
          float m = texture2D(uMist, (mw.xz + uHalfMap) / uMistN).r * clamp(1.3 - mw.y * .32, 0., 1.);
          float g = fract(sin(dot(floor(mw.xz * 2.), vec2(12.9898, 78.233))) * 43758.5453) * .08; // leichte Körnung im Pixel-Look
          col = mix(col, uMistCol, clamp(m * .82 + g * m, 0., .9));
        }
      }
      if (uFogOn > .5 && texture2D(tNormal, c / uSize).a > .75) {
        float dz = dep(c);
        if (dz < uFar - 1.) {
          vec2 ndc = c / uSize * 2. - 1.;
          vec4 w = uCamWorld * vec4(ndc.x * uHalf.x, ndc.y * uHalf.y, -dz, 1.);
          // Seitenwände eindeutig ihrer eigenen Kachel zuordnen: Prüfpunkt leicht gegen die Flächennormale nach innen ziehen
          vec3 nw = (uCamWorld * vec4(nor(c), 0.)).xyz;
          vec4 f = texture2D(uFog, (w.xz - nw.xz * 0.2 + uHalfMap) / uMapN);
          if (f.r < .5) col = uVoid;                                   // unerforscht: schwarz
          else if (f.g < .5) { float l = dot(col, vec3(.299, .587, .114)); col = mix(vec3(l), col, .5) * .5; } // erkundet, nicht im Blick
        }
      }
      gl_FragColor = vec4(pow(max(col, 0.), vec3(1. / 2.2)), 1.);
    }`,
  depthTest: false, depthWrite: false
});
const postScene = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post); quad.frustumCulled = false; postScene.add(quad);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
function makeTargets() {
  graphicsDirty = true;
  lowW = Math.ceil(innerWidth / params.px); lowH = Math.ceil(innerHeight / params.px); tW = lowW + 2 * M; tH = lowH + 2 * M;
  if (rtColor) { rtColor.depthTexture.dispose(); rtColor.dispose(); rtNormal.dispose(); }
  const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  rtColor = new THREE.WebGLRenderTarget(tW, tH, { ...nearest, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(tW, tH) });
  rtNormal = new THREE.WebGLRenderTarget(tW, tH, nearest);
  const u = post.uniforms; u.tColor.value = rtColor.texture; u.tDepth.value = rtColor.depthTexture; u.tNormal.value = rtNormal.texture;
  u.uSize.value.set(tW, tH); u.uPx.value = params.px * renderer.getPixelRatio();
  const dpr = renderer.getPixelRatio(); ov.width = Math.round(innerWidth * dpr); ov.height = Math.round(innerHeight * dpr);
}
let BASE_PX = params.px;
// Zoomstufe = Bildschirmgröße einer Kachel. Weit draußen wird mit kleineren Pixeln gerendert, damit es nicht zu grob wirkt.
function setZoom(i, instant = false) {
  graphicsDirty = true;
  zi = THREE.MathUtils.clamp(i, 0, ZOOMS.length - 1);
  // weit draußen bis hinunter auf echte Gerätepixel (auf hochauflösenden Displays feiner als 1 CSS-Pixel)
  // ohne Pixel-Look immer in voller Geräteauflösung rendern
  BASE_PX = PX_LEVELS[params.pixLvl];
  const S = ZOOMS[zi] * ZSCALE, dev = 1 / renderer.getPixelRatio(), px = !BASE_PX ? dev : S >= 16 ? BASE_PX : S >= 10 ? Math.max(1, Math.round(BASE_PX * 0.6)) : S >= 6 ? Math.max(1, Math.round(BASE_PX * 0.33)) : dev;
  if (px !== params.px) { T *= px / params.px; params.px = px; if (typeof rtColor !== 'undefined' && rtColor) makeTargets(); }
  Tt = px / S; if (instant) T = Tt;
}

// ---------- Kamera (steil, Pixel-Snapping, feste Pixelgröße) ----------
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 300); cam.layers.enable(1);
const PITCH = THREE.MathUtils.degToRad(60), DIST = 120;
let yaw = Math.PI / 4, yawTarget = yaw; // 45°-Stufen
const target = new THREE.Vector3(-17, 0, 0);
const right = new THREE.Vector3(), up = new THREE.Vector3(), off = new THREE.Vector3(), tmp = new THREE.Vector3();
// Kamerawackeln (z. B. Atomeinschlag): Stärke in Bildpunkten der Pixelgrafik, klingt über dur Sekunden ab; reine Optik
let shakeA = 0, shakeT0 = 0, shakeDur = 1;
const shakeTmp = new THREE.Vector3();
function camShake(a, dur = 1.5) { const left = shakeNow(); if (a < left) return; shakeA = a; shakeDur = dur; shakeT0 = performance.now(); }
function shakeNow() { const e = (performance.now() - shakeT0) / 1000; return e >= shakeDur ? 0 : shakeA * (1 - e / shakeDur) ** 2; }
// Greller Bildschirmblitz (Atomeinschlag); s = Stärke 0..1
function screenFlash(s = 1) { const f = $('nukeFlash'); if (!f) return; f.style.setProperty('--flash', Math.min(1, s).toFixed(2)); f.hidden = false; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); clearTimeout(screenFlash.t); screenFlash.t = setTimeout(() => { f.hidden = true; f.classList.remove('go'); }, 1700); }
function updateCamera() {
  const sa = shakeNow(), e = performance.now() / 1000;
  const tgt = sa ? shakeTmp.copy(target).addScaledVector(right, (Math.sin(e * 53) + Math.sin(e * 97) * 0.6) * sa * T).addScaledVector(up, (Math.sin(e * 61 + 1) + Math.sin(e * 89) * 0.6) * sa * T) : target;
  off.set(Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(yaw) * Math.cos(PITCH)).multiplyScalar(DIST);
  cam.position.copy(off); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
  const rx = tgt.dot(right), uy = tgt.dot(up), sx = Math.round(rx / T) * T, sy = Math.round(uy / T) * T;
  cam.position.copy(tgt).addScaledVector(right, sx - rx).addScaledVector(up, sy - uy).add(off); cam.updateMatrixWorld();
  const hw = tW / 2 * T, hh = tH / 2 * T;
  Object.assign(cam, { left: -hw, right: hw, top: hh, bottom: -hh }); cam.updateProjectionMatrix();
  const u = post.uniforms;
  u.uOffset.value.set(M + (lowW - innerWidth / params.px) / 2 + (rx - sx) / T, M + (lowH - innerHeight / params.px) / 2 + (uy - sy) / T);
  u.uNear.value = cam.near; u.uFar.value = cam.far; u.uTexel.value = T; u.uCamWorld.value.copy(cam.matrixWorld); u.uHalf.value.set(hw, hh); u.uVoid.value.set(SKY.r, SKY.g, SKY.b);
}
// Minikarte: Bodenpunkte der Bildschirmecken auf Höhe 0 (oberhalb des Pults)
function groundFlat(cx, cy) { const o = post.uniforms.uOffset.value; ndc.set((cx / params.px + o.x) / tW * 2 - 1, ((innerHeight - cy) / params.px + o.y) / tH * 2 - 1); ray.setFromCamera(ndc, cam); groundPlane.set(THREE.Object3D.DEFAULT_UP, 0); return ray.ray.intersectPlane(groundPlane, new THREE.Vector3()); }
function viewCorners() { const bot = $('cards').hidden ? innerHeight : $('cards').getBoundingClientRect().top, ps = [[0, 0], [innerWidth, 0], [innerWidth, bot], [0, bot]].map(([x, y]) => groundFlat(x, y)); return ps.every(Boolean) ? ps.map(p => [p.x, p.z]) : null; }
function toScreen(v) { tmp.copy(v).project(cam); const o = post.uniforms.uOffset.value; return [((tmp.x + 1) / 2 * tW - o.x) * params.px, innerHeight - ((tmp.y + 1) / 2 * tH - o.y) * params.px]; }
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane();
function groundHit(cx, cy) {
  const o = post.uniforms.uOffset.value; ndc.set((cx / params.px + o.x) / tW * 2 - 1, ((innerHeight - cy) / params.px + o.y) / tH * 2 - 1); ray.setFromCamera(ndc, cam);
  // Strahl durch die Kacheln laufen lassen: erste Kachel, deren Oberkante getroffen wird
  const p = new THREE.Vector3();
  for (let h = 4.5 * RELIEF; h >= 0; h -= 0.25) { groundPlane.set(THREE.Object3D.DEFAULT_UP, -h); if (ray.ray.intersectPlane(groundPlane, p) && surfAt(p.x, p.z) >= h) return p; }
  groundPlane.set(THREE.Object3D.DEFAULT_UP, 0); return ray.ray.intersectPlane(groundPlane, p);
}

// ---------- Overlay (overlay.js) ----------
const { drawAiDebug, drawOverlay } = createOverlay({
  get towerOrderLabel() { return towerOrderLabel; }, get orderLines() { return orderLines; },
  get ICON_ZOOM() { return ICON_ZOOM; },
  get ME() { return ME; },
  get MOD_GLYPH() { return MOD_GLYPH; },
  get PX_LEVELS() { return PX_LEVELS; },
  get ZOOMS() { return ZOOMS; },
  get allied() { return allied; },
  get box() { return box; },
  get buffFx() { return buffFx; },
  get cardMode() { return cardMode; },
  get controllers() { return controllers; },
  get ctx() { return ctx; },
  get defenseState() { return defenseState; },
  get demo() { return demo; },
  SPECIAL_LABEL, SPECIAL_TOP, specialText: d => specials.label(d),
  get derricks() { return derricks; },
  get devTeams() { return devTeams; },
  get devView() { return devView; },
  get drawDefenseZone() { return drawDefenseZone; },
  get expand() { return expand; },
  get iconFor() { return iconFor; },
  get iconGroups() { return iconGroups; }, set iconGroups(v) { iconGroups = v; },
  get inactive() { return inactive; },
  get knownHQ() { return knownHQ; },
  get lab3dState() { return lab3dState; },
  get mapInfo() { return mapInfo; },
  get mapOpts() { return mapOpts; },
  get memories() { return memories; },
  get menuOpen() { return menuOpen; },
  get mode() { return mode; },
  get modsOf() { return modsOf; },
  get params() { return params; },
  get parkedAt() { return parkedAt; },
  get patrolMode() { return patrolMode; },
  get placing() { return placing; },
  get players() { return players; },
  get renderer() { return renderer; },
  get simTime() { return simTime; },
  get stowed() { return stowed; },
  get surfAt() { return surfAt; },
  get symImg() { return symImg; },
  get tileAt() { return tileAt; },
  get tmp() { return tmp; },
  get toScreen() { return toScreen; },
  get units() { return units; },
  get visTile() { return visTile; },
  get vp() { return vp; },
  get zi() { return zi; }
}, THREE);
// ---------- Befehle ----------
function marker(p, color) { graphicsDirty = true; const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide })); m.position.set(p.x, surfAt(p.x, p.z) + 0.05, p.z); scene.add(m); booms.push({ m, t: 0, dur: 0.6, size: 1.2, marker: true }); }
function pickUnit(cx, cy) {
  let best = null, bd = 32;
  for (const u of units) { if (!u.shown || stowed(u)) continue; const iconMode = iconFor(u); const [sx, sy] = toScreen(vp(u).setY(u.pos.y + (iconMode ? u.def.top : 0.2))); const d = Math.hypot(sx - cx, sy - (iconMode ? cy + 8 : cy)) / (1 + u.def.r * 0.4); if (d < bd) { bd = d; best = u; } }
  return best;
}
// Info-Auswahl: gegnerische Einheit oder Bohrturm nur ansehen (roter bzw. weißer Ring, keine Befehle)
let inspect = null, inspRing = null;
function setInspect(o) {
  if (inspRing) { inspRing.parent?.remove(inspRing); inspRing = null; } inspect = o || null;
  if (o) { inspRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: o.def ? '#ff5a4a' : '#e8e8e8', side: THREE.DoubleSide })); inspRing.scale.setScalar(o.def ? o.def.r + 0.25 : 1.3); inspRing.position.y = 0.06; o.g.add(inspRing); uiSfx('select'); }
}
function pickDerrick(cx, cy) {
  let best = null, bd = 30;
  for (const d of derricks) { const k = tileAt(d.pos.x, d.pos.z); if (!d.g.visible || (k >= 0 && !explored[k] && !revealAll)) continue; const [sx, sy] = toScreen(tmp.copy(d.pos).setY(d.pos.y + 0.6)); const dd = Math.hypot(sx - cx, sy - cy); if (dd < bd) { bd = dd; best = d; } }
  return best;
}
function clearSel() { setInspect(null); patrolMode = null; rallyPlacing = null; bombPlacing = false; pionMode = null; pionClearPreview(); $('pconf').hidden = true; for (const u of [...selected]) setSelected(u, false); }
// Tippen: eigene Einheit wählt nur diese aus, Leere hebt die Auswahl auf
let pionMode = null, pionMark = null;
const PION_HINT = { clear: 'Bereich aufziehen oder Stelle antippen', cut: 'Bereich aufziehen oder Wald antippen', bridge: 'erst Ufer, dann gegenüberliegendes Ufer antippen', canal: 'Anfang und Ende antippen', mine: 'Stellen antippen, bleibt aktiv (Wasser: Seemine durch das Bergungsschiff)', trap: 'Felder antippen, bleibt aktiv', buoy: 'im Wasser antippen, deckt U-Boote in der Nähe auf', dismantle: 'eigene Minen und Sperren: Bereich aufziehen oder antippen' };
const PION_TOOLS = [['clear', 'Räumen', 'M3 13l6-6M7 3l6 6-2 2-6-6zM2 14h4'], ['cut', 'Abholzen', 'M3 14l8-8M9 2c3 0 5 2 5 5l-3 1-3-3z'], ['bridge', 'Brücke', 'M1 11h14M2 11c2-6 10-6 12 0M5 11V8M8 11V6M11 11V8'], ['canal', 'Kanal', 'M1 6c2-2 4 2 6 0s4-2 6 0 2 0 2 0M1 11c2-2 4 2 6 0s4-2 6 0'],
  ['mine', 'Mine', 'M8 4.5a3.5 3.5 0 1 0 .01 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4'], ['buoy', 'Sonarboje', 'M8 2v6M5 8h6l1 5H4zM6 14h4'], ['trap', 'Panzersperre', 'M3 13L13 3M3 3l10 10M2 14.5h12'], ['dismantle', 'Abbauen', 'M10 2a3 3 0 0 0-3 4L2 11l3 3 5-5a3 3 0 0 0 4-3l-2 1-2-2z']];
const pionCost = m => ({ clear: 'kostenlos, Wracks bringen Öl', cut: `+${PION.cutWood} Öl je Feld`, bridge: `${PION.bridgeCost} Öl je Feld, max ${PION.bridgeMax}`, canal: `${PION.canalCost} Öl je Feld, max ${PION.canalMax}`, mine: `${PION.mineCost} Öl · ${mines.filter(m => !m.dead && m.team === ME && !m.sea).length} gelegt`, trap: `${PION.trapCost} Öl · ${teamCount(traps, ME)}/${PION.trapMax}`, buoy: `${PION.buoyCost} Öl · ${teamCount(buoys, ME)}/${PION.buoyMax}`, dismantle: 'halbe Kosten zurück' })[m];
// Vorschau für Brücke und Kanal vor dem Bestätigen
let pionPrev = null;
// Kanal-Vorschau mit Breite und Seite neu berechnen; Seite = wo der Pionier arbeitet und am Ende steht
function canalPending() {
  const pd = pionMode.pending, pl = planCanal(pd.a, pd.b, pd.w);
  if (pl.err) { toast(pl.err, 'error'); if (pd.w > 1) { pd.w = 1; return canalPending(); } return false; }
  Object.assign(pd, { plan: pl, cost: pl.tiles.length * PION.canalCost, mid: pl.mid, midY: 0.2, text: `${pl.land ? 'Kanal' : 'Flachwasser ausbaggern'}, Breite ${pl.w}: ${pl.land ? `${pl.land} Felder Land` : `${pl.tiles.length} Felder`}${pl.land && pl.tiles.length > pl.land ? `, ${pl.tiles.length - pl.land} ausbaggern` : ''} · ${pl.w >= 3 ? 'auch für Flugzeugträger' : 'für Zerstörer und Transporter'}` });
  pionPreview('canal', pl.tiles, null, true);
  const d = pd.side * (pl.half + 1.4), mk = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 4), new THREE.MeshBasicMaterial({ color: '#ffe14d' })), mx = pl.mid[0] + pl.perp[0] * d, mz = pl.mid[1] + pl.perp[1] * d;
  mk.position.set(mx, surfAt(mx, mz) + 0.5, mz); mk.rotation.x = Math.PI; pionPrev.add(mk); return true;
}
function pionConfirm() {
  const pd = pionMode && pionMode.pending; if (!pd) return; pionClearPreview();
  if (pd.kind === 'bridge') { const pl = planBridge(pd.plan.a, pd.plan.b); if (pl.err) toast(pl.err, 'error'); else giveJob({ kind: 'bridge', plan: { a: pd.plan.a, b: pd.plan.b } }, false); }
  else { const pl = planCanal(pd.a, pd.b, pd.w); if (pl.err) toast(pl.err, 'error'); else giveJob({ kind: 'canal', tiles: pl.tiles, depth: pl.need, half: pl.half, perp: pl.perp, side: pd.side, lanes: Object.fromEntries(pl.lanes) }, false); }
  pionMode = null; renderCmd(true); updateConfirm();
}
function pionCancel() { pionClearPreview(); if (pionMode) pionMode = { m: pionMode.m }; renderCmd(true); updateConfirm(); }
// Bestätigen direkt auf der Karte: schwebt über der Mitte von Brücke bzw. Kanal
function updateConfirm() {
  const el = $('pconf'), pd = pionMode && pionMode.pending; el.hidden = !pd; if (!pd) return;
  if (el.dataset.key !== JSON.stringify([pd.kind, pd.cost, pd.w, pd.side])) { el.dataset.key = JSON.stringify([pd.kind, pd.cost, pd.w, pd.side]);
    el.innerHTML = `<button data-pc="ok" class="ok" aria-label="Bauen für ${pd.cost} Öl"><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M2 8.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>${pd.cost}</button>` + (pd.kind === 'canal' ? `<button data-pc="w" aria-label="Breite wechseln">↔ ${pd.w}</button><button data-pc="side" aria-label="Seite des Pioniers wechseln">Seite ⇅</button>` : '') + `<button data-pc="no" class="no" aria-label="Abbrechen"><svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="2.4"/></svg></button>`;
    el.title = pd.text; }
  const [sx, sy] = toScreen(tmp.set(pd.mid[0], (pd.midY || 0.2) + 0.6, pd.mid[1])); el.style.left = Math.round(sx) + 'px'; el.style.top = Math.round(sy) + 'px';
}
$('pconf').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !pionMode || !pionMode.pending) return; const pd = pionMode.pending;
  if (b.dataset.pc === 'ok') return pionConfirm(); if (b.dataset.pc === 'no') return pionCancel();
  if (b.dataset.pc === 'w') { pd.w = pd.w === 1 ? 3 : 1; canalPending(); } if (b.dataset.pc === 'side') { pd.side = -pd.side; canalPending(); } renderCmd(true); updateConfirm(); });
function pionClearPreview() { if (pionPrev) { scene.remove(pionPrev); pionPrev = null; } if (pionMark) { scene.remove(pionMark); pionMark = null; } }
function pionPreview(kind, tiles, ys, ok) {
  pionClearPreview(); pionPrev = new THREE.Group();
  tiles.forEach((k, n) => { const [x, z] = tileXZ(k), y = ys ? ys[n] : Math.max(0.05, surfAt(x, z)) + 0.05, m = new THREE.Mesh(new THREE.BoxGeometry(0.94, ys ? 0.1 : 0.04, 0.94), new THREE.MeshBasicMaterial({ color: !ok ? '#ff6a5a' : kind === 'canal' ? '#58b0e3' : ys && y >= PION.clearance ? '#9dff8a' : '#ffd166', transparent: true, opacity: 0.6, depthWrite: false }));
    m.position.set(x, y, z); m.renderOrder = 5; pionPrev.add(m); });
  scene.add(pionPrev);
}
const pions = () => [...selected].filter(u => u.def.pion && u.team === ME);
const canJob = (u, job) => u.def.dom === 'sea' ? (job.kind === 'mine' ? !!job.sea : ['clear', 'dismantle'].includes(job.kind)) : !job.sea;
function giveJob(job, shift) { if (command({ t: 'job', ids: idsOf(pions()), job, shift })) uiSfx('move'); renderCmd(true); updateCmd(); }
function areaJob(kind, r, shift) { giveJob({ kind, r }, shift); }
function pionRect(b, shift) {
  const pts = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => groundHit(x, y)).filter(Boolean); if (pts.length < 2) return;
  const r = { i0: ti(Math.min(...pts.map(p => p.x))), i1: ti(Math.max(...pts.map(p => p.x))), j0: ti(Math.min(...pts.map(p => p.z))), j1: ti(Math.max(...pts.map(p => p.z))) };
  areaJob(pionMode.m, r, shift); pionMode = null; renderCmd(true);
}
function pionTap(cx, cy, shift) {
  const p = groundHit(cx, cy); if (!p) return; const k = tileAt(p.x, p.z); if (k < 0) return; const m = pionMode.m;
  if (!explored[k]) return toast('Dieses Gelände ist noch nicht erkundet', 'error');
  if (m === 'clear' || m === 'cut') { const R = m === 'clear' ? 3 : 1; areaJob(m, { i0: ti(p.x) - R, i1: ti(p.x) + R, j0: ti(p.z) - R, j1: ti(p.z) + R }, shift); marker(p, '#ffe14d'); pionMode = null; renderCmd(true); return; }
  if (m === 'mine') { const queued = units.filter(u => u.team === ME && u.jobs).reduce((a, u) => a + u.jobs.filter(j => j.kind === 'mine' && !j.sea).length, 0);
    if (TH[k] <= 0) { // Seemine: Bergungsschiff, im offenen Wasser
      if (!pions().some(u => u.def.dom === 'sea')) return toast('Seeminen legt das Bergungsschiff', 'error');
      if (WD[k] <= 0.5 || BRIDGE[k] || WRECK[k]) return toast('Hier passt keine Seemine', 'error');
      const qs = units.filter(u => u.team === ME && u.jobs).reduce((a, u) => a + u.jobs.filter(j => j.kind === 'mine' && j.sea && !j.buoy).length, 0);
      if (mines.filter(m => !m.dead && m.team === ME && m.sea).length + qs >= PION.seaMineMax) return toast(`Höchstens ${PION.seaMineMax} Seeminen`, 'error');
      giveJob({ kind: 'mine', x: p.x, z: p.z, sea: true }, true); marker(p, '#ff5a4a'); return; }
    if (WALL[k] || BRIDGE[k]) return toast('Minen nur auf festem Boden', 'error'); if (mines.filter(m => !m.dead && m.team === ME && !m.sea).length + queued >= PION.mineMax) return toast(`Höchstens ${PION.mineMax} Minen`, 'error');
    giveJob({ kind: 'mine', x: p.x, z: p.z }, true); marker(p, '#ff5a4a'); return; }
  if (m === 'buoy') {
    if (TH[k] > 0) return toast('Sonarboje nur im Wasser', 'error');
    if (!pions().some(u => u.def.dom === 'sea')) return toast('Sonarbojen legt das Bergungsschiff', 'error');
    if (WD[k] <= 0.5 || BRIDGE[k] || WRECK[k]) return toast('Hier passt keine Boje', 'error');
    const qb = units.filter(u => u.team === ME && u.jobs).reduce((a, u) => a + u.jobs.filter(j => j.buoy).length, 0);
    if (teamCount(buoys, ME) + qb >= PION.buoyMax) return toast(`Höchstens ${PION.buoyMax} Sonarbojen`, 'error');
    giveJob({ kind: 'mine', x: p.x, z: p.z, sea: true, buoy: true }, true); marker(p, '#ffb02e'); return; }
  if (m === 'trap') { const queued = units.filter(u => u.team === ME && u.jobs).reduce((a, u) => a + u.jobs.filter(j => j.kind === 'trap').length, 0);
    if (TH[k] <= 0 || WALL[k] || BLOCK[k] || TRAP[k] || BRIDGE[k] || FOREST[k]) return toast('Hier passt keine Panzersperre', 'error'); if (teamCount(traps, ME) + queued >= PION.trapMax) return toast(`Höchstens ${PION.trapMax} Panzersperren`, 'error');
    giveJob({ kind: 'trap', k }, true); marker({ x: tc(k % N), z: tc((k / N) | 0) }, '#ffe14d'); return; }
  // Brücke und Kanal: zwei Punkte
  if (pionMode.pending) return;
  if (m === 'dismantle') { areaJob('dismantle', { i0: ti(p.x) - 2, i1: ti(p.x) + 2, j0: ti(p.z) - 2, j1: ti(p.z) + 2 }, shift); marker(p, '#ffe14d'); pionMode = null; renderCmd(true); return; }
  if (!pionMode.first) { pionMode.first = k; if (pionMark) scene.remove(pionMark); pionMark = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffe14d', side: THREE.DoubleSide })); pionMark.position.set(tc(k % N), surfAt(tc(k % N), tc((k / N) | 0)) + 0.06, tc((k / N) | 0)); pionMark.scale.setScalar(0.6); scene.add(pionMark); toast(m === 'bridge' ? 'Jetzt das gegenüberliegende Ufer antippen' : 'Jetzt das andere Ende antippen'); return; }
  const a = pionMode.first; if (pionMark) { scene.remove(pionMark); pionMark = null; } pionMode.first = null;
  if (m === 'bridge') { const pl = planBridge(a, k); if (pl.err) return toast(pl.err, 'error'); const L = pl.water.length, ys = bridgeYs(pl), pass = ys.filter(y => y >= PION.clearance).length;
    pionPreview('bridge', pl.water, ys, true); pionMode.pending = { kind: 'bridge', plan: { a: pl.a, b: pl.b }, mid: tileXZ(pl.water[Math.floor(L / 2)]), midY: Math.max(...ys), cost: L * PION.bridgeCost, text: `Brücke über ${L} Wasserfelder, Scheitel ${Math.max(...ys).toFixed(1)} · ${pass ? `Schiffe passen an ${pass} Feld${pass > 1 ? 'ern' : ''} durch (grün)` : 'zu niedrig für Schiffe (gelb)'}` }; renderCmd(true); return; }
  if (m === 'canal') { pionMode.pending = { kind: 'canal', a, b: k, w: 1, side: 1 }; if (!canalPending()) pionMode.pending = null; renderCmd(true); }
}
function bombAt(cx, cy) {
  const p = groundHit(cx, cy); if (!p) return;
  const k = tileAt(p.x, p.z); if (k < 0 || !explored[k]) return toast('Dieses Gelände ist noch nicht erkundet', 'error');
  const list = [...selected].filter(u => (u.def.arty || u.def.shell) && u.team === ME); bombPlacing = false;
  command({ t: 'bomb', ids: idsOf(list), x: p.x, z: p.z });
  marker(p, '#ff5a4a'); uiSfx('attack'); renderCmd(true); updateCmd();
}
// Sammelpunkt per Flaggen-Taste: nächster Tipp oder Klick setzt ihn (auch auf Einheiten), Maus und Touch gleich
// Rush: bei Sammeln/Angriff setzt ein Tipp auf die Karte den Punkt (dauerhaft markiert); in anderen Haltungen passiert nichts
let rushMarkMesh = null, rushSeaMesh = null, rushAim = null;
// Zielen pausiert das Spiel; oben steht, was zu tun ist, „Automatisch“ lässt das Spiel den Ort wählen
function aimStart(a) { rushAim = { ...a, t0: simTime, wasPaused: params.paused }; kbReset(); setPaused(true); aimRender(); kbShow(); }
function aimDone() { const p = rushAim && !rushAim.wasPaused; if (rushAim) cards.completeAim(ME); rushAim = null; $('aimBar').hidden = true; kbShow(); if (p && !tut) setPaused(false); renderCards(true); }
function aimCancel() {
  if (!rushAim) return;
  const resume = !rushAim.wasPaused, where = cards.cancelAim(ME);
  rushAim = null; $('aimBar').hidden = true; kb.pointing = false; kbShow();
  if (resume && !tut) setPaused(false);
  renderStash(); renderCards(true); uiSfx('select');
  toast(where === 'gear' ? 'Einsatz abgebrochen – wieder geladen.' : where === 'stash' ? 'Einsatz abgebrochen – Karte wieder im Vorrat.' : where === 'discard' ? 'Einsatz abgebrochen – Karte zurück im Stapel.' : 'Einsatz abgebrochen.');
}
function aimRender() {
  if (!rushAim) { $('aimBar').hidden = true; return; } const k = rushAim.kind, b = rushAim.build, coast = b && !TYPES[b].hits.includes('ground') && !TYPES[b].hits.includes('air');
  const [title, what] = k === 'build' ? [`${TYPES[b].name} platzieren`, coast ? 'Tippe auf eine Stelle am eigenen Ufer.' : 'Tippe auf einen deiner Bohrtürme (gelb markiert).'] : dropPayload(k) ? [CARDS[k].name, k === 'airdrop' ? 'Landepunkt auf festem Boden wählen.' : 'Freien Landepunkt auf erkundetem Land wählen.'] : [AIM_NAMES[k], FIELD_CARDS[k]?(rushAim.a?'Ende der Sperrlinie wählen (max. 8 Felder).':'Start auf sichtbarem '+(k==='seamines'?'Wasser':'Land')+' wählen.'):rushAim.a ? 'Ende der Abwurflinie wählen.' : 'Start der Abwurflinie wählen.'];
  const bar = $('aimBar'); bar.style.setProperty('--aim-color', AIR_AIM_COLOR[k] || '#ffe14d');
  $('aimTxt').innerHTML = `<b>${title}</b>${what}${PC ? ' <i>Pfeile bewegen das Fadenkreuz. Enter bestätigt, Esc bricht ab.</i>' : rushAim.a ? ' Ziehen zeigt die Vorschau.' : ''}`;
  bar.hidden = false;
}
function aimAuto() { if (!rushAim) return; if (rushAim.kind === 'build') cards.buildCard(ME, rushAim.build); else { const l = cards.autoLine(ME, rushAim.kind), ok = l && lineStrike(ME, rushAim.kind, l.a, l.b); if(!ok&&FIELD_CARDS[rushAim.kind]){aimCancel();return;} if (!ok && dropPayload(rushAim.kind)) { cards.noteDelivery(ME, dropPayload(rushAim.kind).length, 0); dropFallback(ME); } } aimDone(); } // rushAim: Ziel-Einsatz wartet auf zwei Tipps (Anfang, Ende)
const DROP_IDS = Object.keys(CARDS).filter(id => dropPayload(id));
const AIM_NAMES = { ...Object.fromEntries(Object.keys(FIELD_CARDS).map(id=>[id,CARDS[id].name])), napalm: 'Napalm', bombrun: 'Luftschlag', smoke: 'Nebelwand', ...Object.fromEntries(DROP_IDS.map(id => [id, CARDS[id].name])) }, AIM_POINT = new Set([...DROP_IDS, 'build']);
const AIR_AIM_COLOR = {trapline:'#b6c3cc',minefield:'#efa962',seamines:'#73c9dc', napalm: '#ff9a54', bombrun: '#ff7470', smoke: '#a5dcff', ...Object.fromEntries(DROP_IDS.map(id => [id, '#b8ee88'])) };
const AIR_AIM_RADIUS = {trapline:.45,minefield:.45,seamines:.45, napalm: 1.4, bombrun: 1.9, smoke: 1.8, ...Object.fromEntries(DROP_IDS.map(id => [id, 1.5 + dropPayload(id).length * 0.6])) };
// Wirkungskreis oder Abwurfstreifen auf der Karte, auch während das Spiel pausiert ist.
function drawStrikeGuide(kind, a, b = a, invalid = false) {
  if(FIELD_CARDS[kind]&&!invalid){const plan=fieldPlan(ME,kind,a,b);if(plan){ctx.save();ctx.fillStyle=AIR_AIM_COLOR[kind];ctx.strokeStyle='#152137';ctx.lineWidth=2;for(const k of plan){const [x,z]=tileXZ(k),[sx,sy]=toScreen(tmp.set(x,surfAt(x,z)+.14,z));ctx.fillRect(sx-5,sy-5,10,10);ctx.strokeRect(sx-5,sy-5,10,10);}ctx.restore();return;}}
  const radius = AIR_AIM_RADIUS[kind], angle = Math.atan2(b.z - a.z, b.x - a.x);
  const project = (x, z) => toScreen(tmp.set(x, surfAt(x, z) + 0.14, z));
  ctx.save();
  ctx.beginPath();
  for (const [p, base] of [[a, angle + Math.PI / 2], [b, angle - Math.PI / 2]]) {
    for (let i = 0; i <= 8; i++) {
      const phi = base + Math.PI * i / 8;
      ctx.lineTo(...project(p.x + Math.cos(phi) * radius, p.z + Math.sin(phi) * radius));
    }
  }
  ctx.closePath();
  const color = invalid ? '#ff7470' : AIR_AIM_COLOR[kind];
  ctx.fillStyle = color; ctx.globalAlpha = 0.2; ctx.fill(); ctx.globalAlpha = 1;
  ctx.lineWidth = 4; ctx.strokeStyle = '#152137'; ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.setLineDash([6, 4]); ctx.stroke();
  ctx.setLineDash([]);
  const markers = FIELD_CARDS[kind] ? Math.min(FIELD_CARDS[kind].max,Math.max(1,Math.floor(Math.hypot(b.x-a.x,b.z-a.z)/FIELD_CARDS[kind].spacing)+1)) : kind === 'bombrun' && a !== b ? 7 : a === b ? 1 : 2;
  for (let i = 0; i < markers; i++) {
    const f = i / Math.max(1, markers - 1), [x, y] = project(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f);
    ctx.fillStyle = '#152137'; ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.fillStyle = color; ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  ctx.restore();
}
function drawRushAirAim() {
  if (!cardMode || mode !== 'game' || menuOpen || eco.over) return;
  for (const run of airRuns) if (run.kind !== 'scout' && run.team === ME && simTime < run.pass) drawStrikeGuide(run.kind, run.a, run.b);
  if (!rushAim || !AIR_AIM_COLOR[rushAim.kind]) return;
  const touch = pts.size === 1 && down && !down.mouse && (!down.moved || rushAim.a) ? pts.values().next().value : null;
  const p = touch ? groundHit(touch.x, touch.y) : rushAim.keyboard ? groundHit(kb.x, kb.y)
    : mouseIn && document.elementFromPoint(mouseX, mouseY) === canvas ? groundHit(mouseX, mouseY) : null;
  const tile = p ? tileAt(p.x, p.z) : -1;
  const a = rushAim.a || p;
  if (a) drawStrikeGuide(rushAim.kind, a, rushAim.a && tile >= 0 ? (FIELD_CARDS[rushAim.kind]?{x:a.x+(p.x-a.x)*Math.min(1,8/(Math.hypot(p.x-a.x,p.z-a.z)||1)),z:a.z+(p.z-a.z)*Math.min(1,8/(Math.hypot(p.x-a.x,p.z-a.z)||1))}:strikeEnd(a,p)) : a,
    !!p && (tile < 0 || (FIELD_CARDS[rushAim.kind]&&!fieldPlan(ME,rushAim.kind,a,p)) || (dropPayload(rushAim.kind) && (TH[tile] <= 0 || (rushAim.kind !== 'airdrop' && !dropPayload(rushAim.kind).every(type => dropTileOk(ME, rushAim.kind, type, tile)))))));
}
function rushTap(cx, cy) {
  if(defenseState())return defenseTap(cx,cy);
  const p = groundHit(cx, cy); if (!p) return;
  if (rushAim && rushAim.kind === 'build') { const b = buildAt(ME, rushAim.build, p); if (b === false) return toast('Tippe auf einen eigenen Bohrturm', 'error'); if (!b) { toast('Dort ist kein Platz', 'error'); return; } marker(p, '#ffe14d'); uiSfx('ready'); aimDone(); return; }
  if (rushAim && AIM_POINT.has(rushAim.kind)) {
    if (!lineStrike(ME, rushAim.kind, { x: p.x, z: p.z })) return toast('Luftnachschub: Bitte einen geeigneten freien Landepunkt wählen.', 'error');
    marker(p, '#ffe14d'); uiSfx('ready'); aimDone(); return;
  }
  if (rushAim) {
    if (tileAt(p.x, p.z) < 0) return toast('Wähle ein Ziel auf der Karte', 'error');
    const at = { x: p.x, z: p.z };
    if (!rushAim.a) { if(FIELD_CARDS[rushAim.kind]&&!fieldPlan(ME,rushAim.kind,at,at))return toast('Hier ist keine Verlegung möglich.','error');rushAim.a = at; uiSfx('select'); aimRender(); }
    else {
      if (Math.hypot(at.x - rushAim.a.x, at.z - rushAim.a.z) < 1) return toast('Ziehe die Abwurflinie mindestens ein Feld weit', 'error');
      if(!lineStrike(ME, rushAim.kind, rushAim.a, at))return toast('Linie nicht frei, sichtbar oder zu viele Hindernisse.','error'); uiSfx('ready'); aimDone();
    }
    renderCards(true); return;
  }
  const d = pickDerrick(cx, cy); if (d) { towerTapped = true; if (openRushMenu({ rig: d }, cx, cy, p)) return; toast('Für diesen Turm sind gerade keine passenden Truppen bereit', 'error'); closeTowerMenu(); return; }
  const u = pickUnit(cx, cy); if (u && u.type === 'hq' && !allied(u.team, ME) && openRushMenu({ hq: u }, cx, cy, u.pos)) return;
  const k = tileAt(p.x, p.z); if (k < 0) { closeTowerMenu(); return; }
  if (towerMenuRig !== -1) { closeTowerMenu(); return; } // offenes Menü: Tippen daneben schließt nur
  openRushMenu({ sea: TH[k] <= 0 }, cx, cy, p);
}
function flagMesh(buoy) { const g = new THREE.Group(); part(g, B(0.08, 1.6, 0.08), '#3a3d42', 0, 0.8, 0); g.userData.flag = part(g, B(0.7, 0.42, 0.05), '#ffe14d', 0.38, 1.35, 0); part(g, buoy ? new THREE.CylinderGeometry(0.4, 0.45, 0.3, 8) : B(0.9, 0.08, 0.9), buoy ? '#e8ecf0' : '#2d2f33', 0, buoy ? 0.1 : 0.04, 0); scene.add(g); return g; }
function renderRushMark() {
  const t = cardMode && cards.state() && cards.team(ME), st = t && cards.stanceOf(ME, 'land'), sst = t && cards.stanceOf(ME, 'sea');
  for (const [key, sea, kst] of [[st, false, st], [sst + 'Sea', true, sst]]) { const mk = t && t.marks && t.marks[key]; let m = sea ? rushSeaMesh : rushMarkMesh;
    if (!mk) { if (m) m.visible = false; continue; } if (!m) { m = flagMesh(sea); if (sea) rushSeaMesh = m; else rushMarkMesh = m; }
    if (!m.parent) scene.add(m); m.visible = true; m.position.set(mk.x, sea ? 0 : surfAt(mk.x, mk.z), mk.z); m.userData.flag.material.color.set(kst === 'assault' ? '#e8453c' : '#ffe14d'); }
}
function rallyAt(cx, cy) {
  const p = groundHit(cx, cy); if (!p) return;
  const b = rallyPlacing; if (!b.alive) { rallyPlacing = null; renderCmd(true); return; }
  command({ t: 'rally', id: idOf(b), x: p.x, z: p.z }); rallyPlacing = null; marker(p, '#7cdc5a'); uiSfx('move'); renderCmd(true); updateCmd();
}
function tap(cx, cy, mouse, shift = false) {
  if (cardMode) return rushTap(cx, cy);
  if (patrolMode) return patrolTap(cx, cy);
  if (pionMode) return pionTap(cx, cy, shift);
  if (bombPlacing) return bombAt(cx, cy);
  if (rallyPlacing) return rallyAt(cx, cy);
  const grp = pickGroup(cx, cy); if (grp) return selectGroup(grp, false);
  const u = pickUnit(cx, cy);
  if (placing) return placeAt(cx, cy);
  if (u && u.team === ME && u.type === 'transport' && [...selected].some(s => s !== u && canBoard(s))) return order(cx, cy);
  if (u && u.team === ME) { clearSel(); setSelected(u, true); uiSfx(u.def.building ? 'building' : 'select'); return updateUi(); }
  const own = [...selected].some(s => s.team === ME && !s.def.building);
  if (u && !allied(u.team, ME) && !own) { clearSel(); setInspect(u); return updateUi(); }
  if (!u && !own) { const d = pickDerrick(cx, cy); if (d) { clearSel(); setInspect(d); return updateUi(); } }
  if (mouse) { clearSel(); return updateUi(); } // Maus: Linksklick ins Leere hebt auf, Befehle per Rechtsklick
  if (selected.size === 1 && [...selected][0].def.building) { clearSel(); return updateUi(); }
  if (selected.size) order(cx, cy);
}
// Befehl (lange drücken / Rechtsklick): Feind angreifen oder Ziel anfahren
function order(cx, cy, queue = false) {
  if (!selected.size || cardMode) return false;
  const best = pickUnit(cx, cy), ids = idsOf(selected);
  if (best && best.team === ME && best.type === 'transport' && command({ t: 'board', ids, ship: idOf(best) })) { marker(best.pos, '#7cdc5a'); uiSfx('move'); return true; }
  if (best && !allied(best.team, ME)) { command({ t: 'attack', ids, target: idOf(best) }); marker(best.pos, '#ff5a4a'); uiSfx('attack'); return true; }
  const p = groundHit(cx, cy); if (!p) return false;
  command({ t: 'move', ids, x: p.x, z: p.z, queue });
  marker(p, '#ffe14d'); uiSfx('move'); updateCmd(); return true;
}
// Doppeltippen schaltet den Modus, einfaches Tippen wird kurz verzögert ausgeführt
let lastTap = null;
function setMode(m) { params.mode = m; $('bMode').innerHTML = m === 'pan' ? '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="vertical-align:-3px"><path d="M8 1 L10.5 4 H9 V7 H12 V5.5 L15 8 L12 10.5 V9 H9 V12 H10.5 L8 15 L5.5 12 H7 V9 H4 V10.5 L1 8 L4 5.5 V7 H7 V4 H5.5 Z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style="vertical-align:-3px"><rect x="2" y="2" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/></svg>'; toast(m === 'pan' ? 'Modus: Karte bewegen' : 'Modus: Rahmen-Auswahl'); }
let lastClick = null;
function selectType(u, add) {
  if (!add) clearSel();
  for (const o of units) { if (o.team !== ME || o.type !== u.type || stowed(o)) continue; const [sx, sy] = toScreen(tmp.copy(o.pos)); if (sx >= 0 && sy >= 0 && sx <= innerWidth && sy <= innerHeight) setSelected(o, true); }
  if (selected.size) uiSfx('select'); updateUi();
}
function handleTap(x, y, mouse, shift) {
  if (lab3dState) return; // nur Kamera, keine Spielaktionen
  if(defenseState())return defenseTap(x,y);
  if (cardMode && mouse) return rushTap(x, y); // Maus: sofort (Pause über Knopf oder Leertaste)
  if (!$('build').hidden) toggleBuild(false); // Tippen ins Spielfeld schließt das Baumenü
  const now = performance.now();
  if (mouse) {
    if (rallyPlacing && !placing) return rallyAt(x, y);
    const grp = pickGroup(x, y); if (grp) { lastClick = null; return selectGroup(grp, shift); }
    const u = pickUnit(x, y);
    if (placing) return placeAt(x, y);
    if (patrolMode) return patrolTap(x, y);
    if (bombPlacing) return bombAt(x, y);
    if (pionMode) return pionTap(x, y, shift);
    if (u && u.team === ME && !u.def.building && lastClick && lastClick.u && lastClick.u.type === u.type && now - lastClick.t < 400) {
      lastClick = null; return selectType(u, shift);
    }
    lastClick = { t: now, u };
    if (u && u.team === ME) { if (shift && !u.def.building) { setInspect(null); for (const o of [...selected]) if (o.def.building) setSelected(o, false); setSelected(u, !u.ring); } else { clearSel(); setSelected(u, true); } uiSfx(u.def.building ? 'building' : 'select'); return updateUi(); }
    if (u && !shift) { clearSel(); setInspect(u); return updateUi(); }
    const dk = !u && !shift && pickDerrick(x, y); if (dk) { clearSel(); setInspect(dk); return updateUi(); }
    if (!shift) { clearSel(); updateUi(); }
    return;
  }
  if (lastTap && now - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) { clearTimeout(lastTap.timer); lastTap = null; if (cardMode) { setPaused(!params.paused); return; } const u = pickUnit(x, y); if (placing) return placeAt(x, y); if (u && u.team === ME && !u.def.building) selectType(u, false); else setMode(params.mode === 'pan' ? 'select' : 'pan'); return; }
  lastTap = { t: now, x, y, timer: setTimeout(() => { lastTap = null; tap(x, y, mouse); }, 250) };
}
// Rahmen-Auswahl
let box = null, iconGroups = [], orderSeq = 0;
// Tippen auf ein zusammengefasstes Symbol wählt die ganze Gruppe
function pickGroup(x, y) { let best = null, bd = 20; for (const g of iconGroups) { if (g.team !== ME || g.us.length < 2) continue; const d = Math.hypot(g.x - x, g.y - 8 - y); if (d < bd) { bd = d; best = g; } } return best; }
function selectGroup(g, add) { if (!add) clearSel(); for (const u of g.us) if (u.alive) setSelected(u, true); uiSfx('select'); updateUi(); }
function boxSelect(b, add = false) {
  const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
  if (!add) clearSel();
  for (const u of units) { if (u.team !== ME || u.def.building || stowed(u)) continue; const [sx, sy] = toScreen(vp(u).setY(u.pos.y + 0.2)); if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) setSelected(u, true); }
  if (selected.size) uiSfx('select'); updateUi();
}
// Rush-Punkteanzeige (rush-score.js)
const { clearRushForecast, renderRushScore } = createRushScore({
  get $() { return $; },
  get GAME_SPEED() { return GAME_SPEED; },
  get ME() { return ME; },
  get allied() { return allied; },
  get cardMode() { return cardMode; },
  get cardTimers() { return cardTimers; },
  get cards() { return cards; },
  get defenseState() { return defenseState; },
  get demo() { return demo; },
  get derricks() { return derricks; },
  get eco() { return eco; },
  get menuOpen() { return menuOpen; },
  get params() { return params; },
  get renderDefense() { return renderDefense; },
  get simTime() { return simTime; },
  get uiSfx() { return uiSfx; },
  get units() { return units; },
  get visibleAt() { return visibleAt; }
});
function updateUi() {
  if(defenseState()){renderDefense();return;}
  if (cardMode && cards.state()) { renderRushScore(cards.state()); if (!arOn) { tutTick(); specialTick(); rushAutoTick(); } kbShow(); renderCards(); return; }
  const eb = econ[ME], bal = eb ? Math.round((eb.income - eb.need) * 10) / 10 : eco.income, left = eb && bal < 0 ? Math.floor(eco.oil / -bal) : -1;
  $('oil').innerHTML = `${OIL} ${Math.floor(eco.oil)} <b class="${bal < 0 || eb?.short ? 'neg' : 'pos'}">${bal >= 0 ? '+' : '−'}${Math.abs(bal).toLocaleString('de-DE')}/s${eb?.short ? ' · Mangel' : left >= 0 && left < 600 ? ` · leer in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}</b> ${$('title').getAttribute('aria-expanded') === 'true' ? '▴' : '▾'}`;
  if ($('title').getAttribute('aria-expanded') === 'true') {
    const memory = memories[players[ME]?.side];
    const contacts = memory ? [...memory.seen.values()] : [];
    $('score').textContent = Object.values(players).map(p => {
      const count = allied(ME, p.id) ? units.filter(u => u.alive && u.team === p.id).length : contacts.filter(m => m.team === p.id).length;
      return `${colorNames[p.id]} (T${p.side}): ${count}`;
    }).join(' · ');
    $('score2').innerHTML = `Einnahmen +${(eb?.income ?? 1).toLocaleString('de-DE')} · Unterhalt −${(Math.round((eb?.need ?? 0) * 10) / 10).toLocaleString('de-DE')} ${OIL}/s`;
  }
  $('bDesel').hidden = !selected.size;
  renderCmd(false);
}

// ---------- Ton (audio.js) ----------
const { audio, setVolume, unlockAudio, audioSleep, sfxShot, sfxBoom, sfxThunder, sfxSiren, sfxLaunch, sfxIncoming, sfxNuke, sfxWork, sfxHit, uiSfx, updateAudio, WORK_SND } = createAudio({
  zoom: () => ZOOMS[zi],
  toScreen: pos => toScreen(tmp.copy(pos)),
  units: () => units,
  weather: () => cardMode ? { rain: weatherFx.level(), wind: Math.max(weatherFx.level(), weatherFx.sandLevel() * 1.3, weatherFx.tornadoLevel() * 1.6) } : 0,
  running: () => !params.paused && !eco.over && !menuOpen && !(demo && (!$('settingsBox').hidden || !$('gallery').hidden)),
  onHidden: () => { if (!arOn && mode === 'game' && !demo && !eco.over && !params.paused) setPaused(true); },
});

// ---------- Eingabe ----------
const pts = new Map(); let pinch0 = 0, ang0 = 0, down = null, wheelAcc = 0;
const pdist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
const pang = () => { const [a, b] = [...pts.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
// Mitte des sichtbaren Bereichs (zwischen Kopfleiste und Kartenleiste) liegt nicht in der Bildschirmmitte: Verschiebung des Kameraziels, damit der Fokus dort erscheint
function visOffset() {
  const top = $('top').getBoundingClientRect().bottom, cb = !$('cards').hidden ? $('cards').getBoundingClientRect().top : innerHeight, d = innerHeight / 2 - (top + cb) / 2;
  const w = T / params.px * d / Math.sin(PITCH); return { x: Math.sin(yaw) * w, z: Math.cos(yaw) * w }; // −vorwärts × Abstand
}
function pan(dx, dy) { markGraphicsDirty(); camUserT = performance.now(); const w = T / params.px; tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw)); target.addScaledVector(right, -dx * w).addScaledVector(tmp, dy * w / Math.sin(PITCH)); target.x = THREE.MathUtils.clamp(target.x, -HX - 2, HX + 2); target.z = THREE.MathUtils.clamp(target.z, -HZ - 2, HZ + 2); }
let mid0 = null, holdTimer = 0;
const pmid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
function cancelHold() { clearTimeout(holdTimer); holdTimer = 0; }
canvas.addEventListener('pointerdown', e => {
  if (demo) return;
  canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) {
    down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, btn: e.button, used: false, mouse: e.pointerType === 'mouse' };
    if (mode === 'map' || (cardMode && e.button === 0)) { if (mode === 'map' || e.pointerType === 'mouse') down.pan = true; } // Kartenvorschau und Rush: Maus zieht die Karte (ein Klick ohne Ziehen tippt weiterhin)
    else if (e.button === 2) { down.used = true; if (placing) cancelPlace(); else order(e.clientX, e.clientY, e.shiftKey); }
    else if (e.button === 1) down.pan = true;
    else if (e.pointerType !== 'mouse' && mode === 'game') { const x = e.clientX, y = e.clientY; holdTimer = setTimeout(() => { holdTimer = 0; if (!down || down.moved) return; const u = pickUnit(x, y); if (!u || u.team !== ME || u.def.building) return; // Lang drücken: Einheit zur Auswahl hinzufügen oder entfernen
      down.used = true; if (lastTap) { clearTimeout(lastTap.timer); lastTap = null; } setInspect(null); for (const o of [...selected]) if (o.def.building) setSelected(o, false); setSelected(u, !u.ring); uiSfx('select'); navigator.vibrate?.(15); updateUi(); }, 450); }
  } else if (pts.size === 2) { cancelHold(); box = null; if (down) down.used = true; pinch0 = pdist(); ang0 = pang(); mid0 = pmid(); }
});
document.addEventListener('contextmenu', e => e.preventDefault()); // Rechtsklick ist Befehl, nie das Browsermenü
let tipAt = () => false;
// Sofort-Tooltips beim Überfahren mit der Maus (das eingebaute title erscheint erst nach einer Wartezeit)
{ const tip = document.createElement('div'); tip.id = 'tip'; tip.hidden = true; document.body.append(tip); let cur = null;
  const textOf = el => { if (el.title) { el.dataset.tip = el.title; el.removeAttribute('title'); } let t = el.dataset.tip || (el.matches('button') && !el.textContent.trim() ? el.getAttribute('aria-label') : '') || '';
    if (t && el.dataset.cost !== undefined) { const c = +el.dataset.cost, left = Math.floor(eco.oil) - c; t += left >= 0 ? `\nKostet ${c} Öl · danach noch ${left} Öl` : `\nKostet ${c} Öl · es fehlen ${-left} Öl${el.dataset.q ? ' (kommt auf die Warteschlange)' : ''}`; }
    return t; };
  const place = e => { const r = tip.getBoundingClientRect(); tip.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, e.clientX + 12)) + 'px'; tip.style.top = Math.max(4, Math.min(innerHeight - r.height - 4, e.clientY + 20 + r.height > innerHeight ? e.clientY - r.height - 10 : e.clientY + 20)) + 'px'; };
  const hide = () => { tip.hidden = true; cur = null; };
  document.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') { if (!lpShown) hide(); return; } const el = e.target.closest?.('[title],[data-tip],button[aria-label]'), t = el ? textOf(el) : ''; if (!t) return hide(); // Finger: kleines Wackeln beim langen Drücken schließt das Fenster nicht
    if (el !== cur || tip.dataset.t !== t) { cur = el; tip.dataset.t = t; { const [a, ...r] = t.split('\n'); tip.innerHTML = oilHtml(a) + (r.length ? `<br><span class="tipc">${oilHtml(r.join(' '))}</span>` : ''); } tip.classList.toggle('long', el.matches('.tinfo')); tip.hidden = false; } place(e); }, true);
  for (const ev of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(ev, hide, true); document.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); }, true);
  let lpT = 0, lpDown = null, lpShown = false, lpHide = 0;
  // Infofenster an einem Element anzeigen (langes Drücken, Info-Knöpfe im Titel)
  tipAt = el => { const t = textOf(el); if (!t) return false; const [a, ...r] = t.split('\n'); tip.innerHTML = oilHtml(a) + (r.length ? `<br><span class="tipc">${oilHtml(r.join(' '))}</span>` : ''); tip.classList.toggle('long', el.matches('.tinfo')); tip.hidden = false;
    const rr = tip.getBoundingClientRect(), br = el.getBoundingClientRect(); tip.style.left = Math.max(4, Math.min(innerWidth - rr.width - 4, br.left + br.width / 2 - rr.width / 2)) + 'px'; tip.style.top = Math.max(4, br.top - rr.height - 8) + 'px'; uiSfx('select'); return true; };
  const lpClear = () => { clearTimeout(lpT); lpT = 0; };
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; lpClear(); lpShown = false; const el = e.target.closest?.('[data-tip]'); if (!el || !el.closest('#cmd,#build,#cards,#defenseHand,#gallery,#endReward,#endFoe,#cardStash,#cardGear')) return; lpDown = [e.clientX, e.clientY];
    lpT = setTimeout(() => { if (tipAt(el)) { lpShown = true; clearTimeout(lpHide); } }, 420); }, true);
  document.addEventListener('pointermove', e => { if (lpT && lpDown && Math.hypot(e.clientX - lpDown[0], e.clientY - lpDown[1]) > 10) lpClear(); }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { lpClear(); if (lpShown) { clearTimeout(lpHide); lpHide = setTimeout(hide, 6000); } }, true); // bleibt nach dem Loslassen stehen, bis wieder getippt wird (höchstens 6 s)
  document.addEventListener('click', e => { if (lpShown) { lpShown = false; e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('#cmd,#build,#cards,#defenseHand,#gallery,#endReward,#endFoe,#cardStash,#cardGear')) e.preventDefault(); }, true);
  // eingebaute title-Tooltips (verzögert) komplett abschalten: jedes title wird sofort nach data-tip verschoben, auch bei späteren Änderungen
  const strip = el => { if (el.nodeType === 1) { if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); } for (const c of el.querySelectorAll('[title]')) { c.dataset.tip = c.getAttribute('title'); c.removeAttribute('title'); } } };
  strip(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes') strip(m.target); else for (const n of m.addedNodes) strip(n); } }).observe(document.body, { attributes: true, attributeFilter: ['title'], childList: true, subtree: true }); }
canvas.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pts.size === 1 && down && !down.used) {
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) { down.moved = true; cancelHold(); }
    if (rushAim?.a && !down.mouse) return; // Zweiten Punkt mit dem Finger ziehen, die Karte bleibt dabei stehen.
    if (down.moved && down.pan) pan(dx, dy);
    else if (down.moved && params.mode === 'pan' && !down.mouse) pan(dx, dy);
    else if (down.moved) box = { x0: down.x, y0: down.y, x1: e.clientX, y1: e.clientY };
  } else if (pts.size === 2 && pinch0 > 0) {
    const m = pmid(); pan(m.x - mid0.x, m.y - mid0.y); mid0 = m;
    camUserT = performance.now(); const r = pdist() / pinch0; if (r > 1.14) { setZoom(zi + 1); pinch0 = pdist(); } else if (r < 0.88) { setZoom(zi - 1); pinch0 = pdist(); }
    const a = angDiff(ang0, pang()); if (Math.abs(a) > 0.45) { rotate(a > 0 ? 1 : -1); ang0 = pang(); }
  }
});
canvas.addEventListener('pointerup', e => {
  cancelHold();
  if (pts.size === 1 && down && !down.used) { if (rushAim?.a && !down.mouse) rushTap(e.clientX, e.clientY); else if (box && pionMode && ['clear', 'cut', 'dismantle'].includes(pionMode.m)) pionRect(box, e.shiftKey); else if (box) boxSelect(box, e.shiftKey); else if (!down.moved) handleTap(e.clientX, e.clientY, e.pointerType === 'mouse', e.shiftKey); }
  box = null; pts.delete(e.pointerId);
  if (pts.size < 2) pinch0 = 0;
  if (pts.size === 0) down = null; else if (down) down.used = true;
});
canvas.addEventListener('pointercancel', e => { cancelHold(); pts.delete(e.pointerId); pinch0 = 0; box = null; if (!pts.size) down = null; });
let rotAcc = 0;
canvas.addEventListener('wheel', e => {
  e.preventDefault(); if (mode !== 'game' && mode !== 'map') return;
  if (e.ctrlKey) { rotAcc += e.deltaY; if (Math.abs(rotAcc) > 100) { rotate(rotAcc < 0 ? 1 : -1); rotAcc = 0; } return; } // Strg + Mausrad: drehen
  camUserT = performance.now(); wheelAcc += e.deltaY; if (Math.abs(wheelAcc) > 60) { setZoom(zi + (wheelAcc < 0 ? 1 : -1)); wheelAcc = 0; }
}, { passive: false });
function rotate(dir) { yawTarget += dir * Math.PI / 4; }
const keys = new Set();
const groups = {}; let lastGroup = { n: 0, t: 0 };
function recallGroup(n) {
  const g = (groups[n] || []).filter(u => u.alive); if (!g.length) return;
  clearSel(); for (const u of g) setSelected(u, true); updateUi();
  const now = performance.now();
  if (lastGroup.n === n && now - lastGroup.t < 400) { const c = g.reduce((a, u) => a.add(u.pos), new THREE.Vector3()).divideScalar(g.length); target.set(c.x, 0, c.z); }
  lastGroup = { n, t: now };
}
addEventListener('keydown', e => {
  if (mode !== 'game') return;
  if (cardMode && rushKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  const m = /^Digit([1-9])$/.exec(e.code);
  if (m) { e.preventDefault(); const n = m[1];
    if (e.ctrlKey || e.altKey || e.metaKey) { groups[n] = [...selected]; toast(`Gruppe ${n} gespeichert`); }
    else if (e.shiftKey) { groups[n] = [...new Set([...(groups[n] || []), ...selected])]; toast(`Zu Gruppe ${n} hinzugefügt`); }
    else recallGroup(n);
    return; }
  if (e.key === 'Escape' && !$('army').hidden) { toggleArmy(false); return; }
  if (e.key === 'Escape') { if (!$('build').hidden) toggleBuild(false); else if (placing) cancelPlace(); else { clearSel(); updateUi(); } }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); clearSel(); for (const u of units) if (u.team === ME && !u.def.building && !stowed(u)) setSelected(u, true); updateUi(); return; }
  if (e.key.toLowerCase() === 'p') setPaused(!params.paused);
});
// Kantenscrollen mit der Maus
let mouseX = -1, mouseY = -1, mouseIn = false;
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { if (rushAim) rushAim.keyboard = false; mouseX = e.clientX; mouseY = e.clientY; mouseIn = true; } });
document.documentElement.addEventListener('mouseleave', () => mouseIn = false);
addEventListener('blur', () => mouseIn = false);
addEventListener('keydown', e => { if (e.key === 'F9') { e.preventDefault(); if (mode === 'title') terrainLab.toggle(); else cycleDevView(); return; } if (mode !== 'game') return; const k = e.key.toLowerCase(); keys.add(k); if (k === ' ') { e.preventDefault(); setPaused(!params.paused); } if (k === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey) toggleBuild(); if (k === 'u' && !e.ctrlKey && !e.metaKey && !e.altKey) toggleArmy(); if (k === 'q') rotate(1); if (k === 'e') rotate(-1); if (k === '+') setZoom(zi + 1); if (k === '-') setZoom(zi - 1); });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
$('bPause').addEventListener('click', () => setPaused(!params.paused));
$('bDesel').addEventListener('click', () => { clearSel(); updateUi(); });
$('bMode').addEventListener('click', () => setMode(params.mode === 'pan' ? 'select' : 'pan'));
$('bSpeed').addEventListener('click', e => { const speeds=defenseState()?[0.5,1,2,4,8]:[0.5,1,2];params.speed=speeds[(speeds.indexOf(params.speed)+1)%speeds.length]; e.currentTarget.textContent = params.speed === 0.5 ? '½×' : params.speed + '×'; });
$('tSound').addEventListener('click', () => { audio.on = !audio.on; if (audio.on) unlockAudio(); else audioSleep(); saveSettings(); });
$('tAuto').addEventListener('click', () => { if (cardMode) params.rushAuto = !params.rushAuto; else params.autoPause = !params.autoPause; saveSettings(); });
$('again').addEventListener('click', () => labBattleState ? restartLabBattle() : cardMode ? startCards() : openMenu());
$('tCards').addEventListener('click', () => { $('titleScr').hidden = true; startCards(); });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); makeTargets(); if (menuOpen) fitPreview(); });

// ---------- Kartenmenü mit Live-Vorschau ----------
let menuOpen = false, previewSlots = [], lab3dState = null;
function chooseStarts(roster) { return assignStarts(sites(),roster); }
function renderRoster() {
  const max = playerLimit();
  previewSlots = chooseStarts(lobby) || [];
  const sizes = new Map();
  const option = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
  $('mRoster').innerHTML = lobby.map(p => {
    sizes.set(p.side, (sizes.get(p.side) || 0) + 1);
    const name = p.human ? 'Du' : colorNames[p.id];
    const teams = Array.from({length:6}, (_,i) => option(i+1, 'Team '+(i+1), p.side)).join('');
    const levels = Object.entries(AI_LEVELS).map(([k,v]) => option(k,v.name,p.level)).join('');
    return `<div class="playerRow" data-id="${p.id}"><b style="color:${TEAM[p.id].main}">${name}</b><select data-field="side" aria-label="Team für ${name}">${teams}</select>${p.human ? '' : `<select data-field="level" aria-label="Schwierigkeit für ${name}">${levels}</select><button aria-label="${name} entfernen"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2"/></svg></button>`}</div>`;
  }).join('');
  $('mAdd').disabled = lobby.length >= max;
  $('mStart').disabled = lobby.length > max || sizes.size < 2;
  const reason = lobby.length > max ? 'Teilnehmer entfernen oder Karte wechseln' : sizes.size < 2 ? 'Mindestens zwei Teams wählen' : [...sizes.values()].join(' gegen ');
  $('mMatch').textContent = `${lobby.length} von ${max} Startplätzen · ${reason}`;
}
$('mAdd').addEventListener('click', () => {
  const id = Object.keys(TEAM).find(id => id !== 'gray' && !lobby.some(p => p.id === id));
  if (id) lobby.push({id, side: [1,2,3,4,5,6].find(n => !lobby.some(p => p.side === n)), level: mapOpts.ai});
  preview();
});
$('mRoster').addEventListener('change', e => {
  const p = lobby.find(p => p.id === e.target.closest('.playerRow')?.dataset.id);
  if (!p) return;
  if (e.target.dataset.field === 'side') p.side = Number(e.target.value);
  else p.level = e.target.value;
  renderRoster();
});
$('mRoster').addEventListener('click', e => {
  const row = e.target.closest('button')?.closest('.playerRow'); if (!row) return;
  lobby = lobby.filter(p => p.id !== row.dataset.id); preview();
});
function syncMenu() {
  for (const b of document.querySelectorAll('#mSize button')) b.setAttribute('aria-pressed', +b.dataset.v === mapOpts.size);
  for (const b of document.querySelectorAll('#mType button')) b.setAttribute('aria-pressed', b.dataset.v === mapOpts.type);
  renderRoster();
  for (const b of document.querySelectorAll('#mFormat button')) b.setAttribute('aria-pressed', +b.dataset.v === mapOpts.format);
  $('mSeed').textContent = mapOpts.seed; $('mInfo').textContent = `${MAP_NAMES[mapInfo.type]} · ${W}×${D}` + (mapInfo.allLinked ? '' : ' · teils ohne Landweg') + ` · ${derricks.filter(d => !d.water).length} Bohrtürme, ${derricks.filter(d => d.water).length} Bohrinseln`;
}
function preview() { post.uniforms.uFogOn.value = 0; generateWorld(Math.min(lobby.length, playerLimit()), true); if (clouds) clouds.visible = fogClouds.visible = false; syncMenu(); fitPreview(); }
// Vorschau in den freien Bereich neben bzw. über dem Menü einpassen
function fitPreview() {
  const r = document.querySelector(lab3dState ? '#lab3d .lab3dPanel' : '#menu .sheet').getBoundingClientRect(), side = innerWidth >= innerHeight;
  const aw = side ? r.left - 16 : innerWidth - 16, ah = side ? innerHeight - 16 : r.top - 16, span = (W + D) / Math.SQRT2;
  let best = 0; for (let i = 0; i < ZOOMS.length; i++) if (span * ZOOMS[i] * ZSCALE <= aw * 0.95 && (span * Math.sin(PITCH) + 8) * ZOOMS[i] * ZSCALE <= ah * 0.95) best = i;
  setZoom(best, true); target.set(0, 0, 0); updateCamera();
  if (side) pan(-(innerWidth / 2 - (8 + aw / 2)), 0); else pan(0, -(innerHeight / 2 - (8 + ah / 2)));
}
// Labor-Vorschau ersetzt nur das Titel-Demogefecht, niemals eine laufende Partie.
// Der alte Kommando-Kameramodus, Renderer und die vollständige Weltgenerierung bleiben gemeinsam.
// Missionsdeck ist nur ein temporärer Entwurf; der normale Deckeditor speichert weiterhin unabhängig.
let missionBrief=null;
function openMissionBriefing(config,battle){
  const all=[...CARD_START,...CARD_UNLOCKS], own=battle.deck==='all'?Object.fromEntries(all.map(id=>[id,deckCardCap(id)])):battle.deck==='starter'?startDeck():career.deck;
  const source=battle.deck==='all'?all:battle.deck==='starter'?expand(own):playerDeck();
  const max=battle.deck==='all'?Math.max(deckLimit(battle.stage),all.filter(isDeploymentCard).length):deckLimit(battle.stage);
  const cfg=defenseMapOptions(config);
  missionBrief={config:cfg,battle:{...battle},source:[...source],owned:{...own},max,adapted:adaptMissionDeck(source,own,isDeploymentCard,max)};
  missionBrief.counts={...missionBrief.adapted.counts};
  terrainLab.close();$('missionBriefing').hidden=false;renderMissionBriefing();$('missionBriefBack').focus();
}
function renderMissionBriefing(){
  const b=missionBrief;if(!b)return;
  const {counts,adapted,max}=b,total=Object.values(counts).reduce((a,n)=>a+n,0);
  $('missionBriefInfo').textContent=biomeProfile(b.config.biome).name+' · '+b.config.size+' × '+b.config.size+' · 5 Wellen · 4 Bohrtürme · keine Wasserflächen';
  const excluded=adapted.excluded.length;
  $('missionBriefNote').textContent=excluded?excluded+' nicht einsetzbare See-/Küsten- oder Befehlskarten ausgeblendet. '+adapted.replaced+' passende Exemplare aus dem gewählten Bestand ergänzt.':'Alle ziehbaren Karten des gewählten Decks sind für diese Mission geeignet.';
  if(b.battle.deck==='all')$('missionBriefNote').textContent+=' Testbestand: auch noch nicht freigeschaltete Karten.';
  $('missionBriefCount').textContent=total+' / '+max+' Karten';
  $('missionBriefCards').innerHTML=Object.entries(adapted.available).map(([id,n])=>{
    const c=CARDS[id],count=counts[id]||0;
    return '<div class="missionBriefCard"><div class="name"><b>'+c.name+'</b><small>'+RARITIES[c.rarity]+' · Bestand '+n+'</small></div><button data-mission-card="'+id+'" data-delta="-1" aria-label="'+c.name+' entfernen" '+(count?'':'disabled')+'>−</button><span class="count">'+count+'</span><button data-mission-card="'+id+'" data-delta="1" aria-label="'+c.name+' hinzufügen" '+(count>=n||total>=max?'disabled':'')+'>+</button></div>';
  }).join('');
  const valid=missionDeckValid(counts,adapted.available,max);
  $('missionBriefError').textContent=valid?'':'Wähle mindestens drei verschiedene geeignete Karten.';
  $('missionBriefStart').disabled=!valid;
}
function closeMissionBriefing(){missionBrief=null;$('missionBriefing').hidden=true;terrainLab.open();}
$('missionBriefBack').addEventListener('click',closeMissionBriefing);
$('missionBriefReset').addEventListener('click',()=>{if(missionBrief){missionBrief.counts={...missionBrief.adapted.counts};renderMissionBriefing();}});
$('missionBriefCards').addEventListener('click',e=>{
  const b=e.target.closest('[data-mission-card]'),m=missionBrief;if(!b||!m)return;
  const id=b.dataset.missionCard,n=(m.counts[id]||0)+Number(b.dataset.delta),total=Object.values(m.counts).reduce((a,v)=>a+v,0);
  if(n<0||n>m.adapted.available[id]||(Number(b.dataset.delta)>0&&total>=m.max))return;
  if(n)m.counts[id]=n;else delete m.counts[id];renderMissionBriefing();
});
$('missionBriefStart').addEventListener('click',()=>{
  const m=missionBrief;if(!m||!missionDeckValid(m.counts,m.adapted.available,m.max))return;
  const deck=expand(m.counts),red=deck.slice();missionBrief=null;$('missionBriefing').hidden=true;beginLabBattle(m.config,m.battle,deck,red);
});
$('missionBriefing').addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();closeMissionBriefing();}});
// Testkämpfe verwenden den normalen Spielkern, aber einen ausschließlich flüchtigen Zustand.
function openLabBattle(config,battle) {
  if(mode!=='title'||lab3dState||labBattleState||config.startCount!==2)return;
  if(battle.mission==='defense')return openMissionBriefing(config,battle);
  const all=[...CARD_START,...CARD_UNLOCKS], deck=battle.deck==='all'?all:battle.deck==='starter'?CARD_START:playerDeck();
  const red=battle.deck==='all'?all:battle.deck==='starter'?CARD_START:aiDeck();
  beginLabBattle(config,battle,deck,red);
}
function beginLabBattle(config,battle,deck,red){
  const all=[...CARD_START,...CARD_UNLOCKS];
  labBattleState={opts:{...mapOpts},slots:[...previewSlots],lobby:lobby.map(p=>({...p})),config:{...config},battle:{...battle},devView,decks:{blue:[...deck],red:[...red]}};
  terrainLab.close();devView=0;revealAll=false;
  $('labCard').replaceChildren(...all.filter(id=>!CARDS[id].stance).map(id=>new Option(CARDS[id].name,id)));
  restartLabBattle();
}
function restartLabBattle(){
  if(!labBattleState)return;
  $('opts').hidden=true;$('bOpts').setAttribute('aria-expanded','false');
  try{stopCards();startCards(labBattleState.config.seed,labBattleState);}
  catch(err){console.error('Testkampf',err);leaveLabBattle();$('terrainLab').querySelector('[data-lab-status]').textContent=err.message||'Testkampf konnte nicht gestartet werden.';}
}
function leaveLabBattle(){if(!labBattleState)return;startDemo();terrainLab.open();}
$('labGrant').addEventListener('click',()=>{
  if(!labBattleState||eco.over||defenseState())return;
  const id=$('labCard').value;
  const ok=cards.labGrant(ME,id);
  $('labBattleStatus').textContent=ok?'Karte liegt im Vorrat.':'Vorrat belegt oder ein Zielauftrag ist noch aktiv.';
  if(ok)renderCards(true);
});
$('labReveal').addEventListener('click',()=>{if(labBattleState&&!defenseState()){devView=devView===1?0:1;revealAll=devView===1;updateFog(true);$('labBattleStatus').textContent=revealAll?'Karte aufgedeckt (nur Anzeige).':'Normale Sicht.';}});
$('labRestart').addEventListener('click',restartLabBattle);
function openLab3d(config) {
  if (mode !== 'title' || lab3dState) return;
  const {startCount,testMission,...opts} = config;
  lab3dState = {opts:{...mapOpts}, slots:[...previewSlots], settings:!$('settingsBox').hidden};
  terrainLab.close(); stopCards(); demo = false; mode = 'map'; menuOpen = true;
  $('titleScr').hidden = true; $('menu').hidden = true; $('hud').hidden = true; $('top').hidden = true; $('end').hidden = true; $('lab3d').hidden = false;
  Object.assign(mapOpts,opts);
  try {
    post.uniforms.uFogOn.value = 0;
    generateWorld(startCount,false);
    if (opts.type === 'front' && opts.split > 0) cardBridges(opts.split);
    if(testMission==='defense'&&startCount===2){
      for(const d of derricks){if(!d.water)setBlock(d.pos.x,d.pos.z,0,-1);scene.remove(d.g);d.g.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});}
      derricks=[];
      const [a,b]=sites(),home={x:a[0],z:a[1]},enemy={x:b[0],z:b[1]},comp=compOf(tileAt(home.x,home.z));
      const positions=defenseAllTowers({...worldData(),BLOCK,urban},home,enemy,k=>compOf(k)===comp);
      if(!positions)throw Error('Kein Platz für vier Verteidigungstürme.');
      for(const p of positions){FOREST[tileAt(p.x,p.z)]=0;const d=addDerrick(p.x,p.z,-1);d.owner=d.claim=p.side===0?'blue':'red';d.prog=1;d.flag.material.color.set(TEAM[d.owner].main);}
      mapInfo.oilSpots=positions.map(p=>[p.x,p.z,-1]);buildWorld();
    }

    if (clouds) clouds.visible = fogClouds.visible = false;
    yaw = yawTarget = Math.PI/4;
    $('lab3dInfo').textContent = `${biomeProfile(mapInfo.biome).name} · ${W}×${D} · Seed ${opts.seed} · ${derricks.filter(d=>!d.water).length} Land / ${derricks.filter(d=>d.water).length} Wasser · ${bridges.length} Brücken`;
    fitPreview(); markGraphicsDirty();
  } catch(err) { console.error('3D-Kartenlabor',err); closeLab3d(true); toast('3D-Vorschau konnte nicht erzeugt werden','error'); }
}
function closeLab3d(back = false) {
  if (!lab3dState) return;
  const old = lab3dState; lab3dState = null;
  $('lab3d').hidden = true;
  for (const key of Object.keys(mapOpts)) if (!(key in old.opts)) delete mapOpts[key];
  Object.assign(mapOpts,old.opts); previewSlots = old.slots;
  startDemo(); // keine Spielstandsänderung, nur die Titel-Demo neu aufbauen
  if (back) {
    if (old.settings) { $('mainBox').hidden = true; $('settingsBox').hidden = false; }
    terrainLab.open();
  }
}
$('lab3dBack').addEventListener('click',()=>closeLab3d(true));
$('lab3dExit').addEventListener('click',()=>closeLab3d(false));
$('lab3dZoomOut').addEventListener('click',()=>setZoom(zi-1));
$('lab3dZoomIn').addEventListener('click',()=>setZoom(zi+1));
$('lab3dRotate').addEventListener('click',()=>{rotate(1);markGraphicsDirty();});
$('lab3dFit').addEventListener('click',fitPreview);
addEventListener('keydown',e=>{if(lab3dState&&(e.key==='Escape'||e.key==='F9')){e.preventDefault();closeLab3d(true);}});
function openMenu(fresh = true) { stopCards(); if (fresh) { mapOpts.baseAccess=false; mapOpts.seed = (Math.random() * 1e6) | 0; mapOpts.biome = 'grassland'; mapOpts.landforms = true; mapOpts.landformStyle = 2; mapOpts.urbanStyle = 2; } demo = false; mode = 'map'; $('titleScr').hidden = true; menuOpen = true; $('menu').hidden = false; $('hud').hidden = true; $('top').hidden = true; $('end').hidden = true; clearSel(); preview(); }
function closeMenu() { generateWorld(Math.min(lobby.length, playerLimit())); menuOpen = false; mode = 'game'; startGame(); saveGame(); if (clouds) clouds.visible = fogClouds.visible = true; $('menu').hidden = true; $('hud').hidden = false; $('top').hidden = false; setZoom(Z_DEFAULT); target.set(mapInfo.blue[0] + 4, 0, mapInfo.blue[1]); toast(`${MAP_NAMES[mapInfo.type]} · ${W}×${D} · ${lobby.length} Teilnehmer`); }
for (const b of document.querySelectorAll('#mSize button')) b.addEventListener('click', () => { mapOpts.size = +b.dataset.v; const over = lobby.length - playerLimit(); if (over > 0) { lobby.splice(playerLimit()); toast(`${over} Teilnehmer entfernt – diese Karte hat nur ${playerLimit()} Startplätze`); } preview(); });
for (const b of document.querySelectorAll('#mType button')) b.addEventListener('click', () => { mapOpts.type = b.dataset.v; preview(); });
for (const b of document.querySelectorAll('#mFormat button')) b.addEventListener('click', () => { mapOpts.format = +b.dataset.v; preview(); });
$('mDice').addEventListener('click', () => { mapOpts.seed = (Math.random() * 1e6) | 0; preview(); });
$('mStart').addEventListener('click', closeMenu);
$('bMap').addEventListener('click', () => { if (cardMode) return; $('opts').hidden = true; $('bOpts').setAttribute('aria-expanded', 'false'); openMenu(); });
$('bOpts').addEventListener('click', e => { const o = $('opts'); o.hidden = !o.hidden; if (!o.hidden) syncMatchOptions(); e.currentTarget.setAttribute('aria-expanded', !o.hidden); });
$('title').addEventListener('click', e => { const t = e.currentTarget; t.setAttribute('aria-expanded', t.getAttribute('aria-expanded') !== 'true'); updateUi(); });

// ---------- Spielstand: IndexedDB, notfalls localStorage ----------

function snapshot() {
  const list = units.filter(u => u.alive), idx = new Map(list.map((u, i) => [u, i]));
  return {
    v: 2, startCount: mapInfo.startCount, roster: Object.values(players), at: Date.now(), opts: { ...mapOpts }, mapName: cardMode ? `Stufe ${career.wins + 1} · ${biomeProfile(mapInfo.biome).name} · ${W}×${D}` : `${MAP_NAMES[mapInfo.type]} · ${W}×${D}`, rush: cardMode ? cards.save() : undefined, weather: cardMode ? weather.save() : undefined, blue: mapInfo.blue, red: mapInfo.red, groundLink: mapInfo.groundLink,
    rushAir: cardMode ? { runs: [...airRuns], strikes: [...strikes], zones: [...zones], aim: rushAim } : undefined,
    eco: { oil: eco.oil, income: eco.income }, terrain: [...terrainEdits], flat: terrainFlat.slice(),
    pion: { canal: canalTiles.slice(), cut: forestCut.slice(), bridges: bridges.map(b => ({ id: b.id, team: b.team, a: b.a, b: b.b, tiles: b.tiles, dir: b.dir, ys: b.ys, ya: b.ya, yb: b.yb, built: b.built, hp: b.hp })),
      mines: mines.map(m => ({ x: m.x, z: m.z, team: m.team, sea: !!m.sea, cardPlaced:!!m.cardPlaced, seen: [...m.seen] })), traps: traps.map(t => ({ k: t.k, team: t.team, built: t.built,cardPlaced:!!t.cardPlaced,hp:t.hp })) },
    wrecks: wrecks.filter(w => w.kind === 'tank' || w.kind === 'burn' || (w.kind === 'ship' && w.shallow)).map(w => ({ type: w.type, team: w.team, kind: w.kind, x: w.pos.x, z: w.pos.z, y: w.g.position.y, h: w.g.rotation.y, rot: [w.g.rotation.x, w.g.rotation.y, w.g.rotation.z], tur: w.tur ? w.tur.rotation.y : 0, t: w.t, roll: w.roll })),
    orders: Object.fromEntries(Object.entries(controllers).map(([id,c]) => [id,c.saveOrders(idx)])),
    controllers: Object.fromEntries(Object.entries(controllers).map(([id,c]) => [id, {...c.state}])),
    wait: waitList.filter(w => idx.has(w.b)).map(w => ({ b: idx.get(w.b), type: w.type })),
    stats, simTime, sighted: [...sightedGroups], explored: explored.slice(),
    units: list.map(u => ({ type: u.type, team: u.team, x: u.pos.x, y: u.pos.y, z: u.pos.z, hp: u.hp, heading: u.heading, built: u.built, fuel: u.fuel, ammo: u.ammo, sup: u.sup, ...(cardMode ? { shotT: u.shotT, hitAt: u.hitAt, stillT: u.stillT, holdSet: u.holdSet, holdGoal: u.holdGoal, merc: u.merc || undefined, garrison: u.garrison || undefined } : {}), ...(u.supplyDerrick ? { supplyDerrick: derricks.indexOf(u.supplyDerrick) } : {}), off: !!u.off, starved: !!u.starved, upTo: u.upTo || null, upT: u.upT || 0, queue: [...u.queue], prodT: u.prodT, rally: u.rally ? [u.rally.x, u.rally.y, u.rally.z] : null,
      patrol: u.patrol ? u.patrol.map(p => [p.x, p.z]) : undefined, patI: u.patI, dive: u.dive || undefined, diveK: u.diveK || undefined, wave: u.wave, retreat: u.retreat, scoutWps: u.scoutWps, autoUnload: u.autoUnload, scoutCard: u.scoutCard, ferry: u.ferry, dropComp: u.dropComp, loadT: u.loadT, ferryT: u.ferryT, board: idx.get(u.board), group: u.group, seen: u.seen, anchor: [u.anchor.x, u.anchor.z], state: u.state, homeIdx: u.home && u.home.alive ? idx.get(u.home) ?? -1 : -1, wps: u.wps ? u.wps.map(p => [p.x, p.z]) : null, anchorIdx: u.anchorUnit && u.anchorUnit.alive ? idx.get(u.anchorUnit) ?? -1 : -1, carrierIdx: u.state === 'cargo' && u.carrier && u.carrier.alive ? idx.get(u.carrier) ?? -1 : -1, uid: u.uid, scouting: !!u.scouting, resupply: !!u.resupply, capt: u.capt ? derricks.indexOf(u.capt) : -1, bomb: u.bomb ? { x: u.bomb.x, z: u.bomb.z, unit: u.bomb.unit, until: u.bomb.until, ref: u.bomb.ref ? idx.get(u.bomb.ref) ?? -1 : -1 } : null, bombSince: u.bombSince, jobs: u.jobs && u.jobs.length ? u.jobs.map(j => ({ ...j, bad: undefined, b: j.b ? j.b.id : undefined })) : null, path: u.path ? u.path.map(p => [p.x, p.y]) : null })),
    derricks: derricks.map(d => ({ owner: d.owner, claim: d.claim, prog: d.prog, x: d.pos.x, z: d.pos.z, site: d.site, water: d.water, special: d.special || undefined, charge: specials.saveCharge(d), chargeBy: d.special === 'silo' ? d.chargeBy ?? undefined : undefined })),
    memories: Object.fromEntries(Object.entries(memories).map(([side,m]) => [side, {
      seen: [...m.seen].map(([f,v]) => [idx.get(f) ?? -1, v]), exploredAt: Array.from(m.exploredAt),
      towers: [...m.towers].map(([d, owner]) => [derricks.indexOf(d), owner])
    }])),
    cam: { x: target.x, z: target.z, zi, yaw: yawTarget }
  };
}
function saveGame() { if (labBattleState || mode !== 'game' || demo || eco.over) return; store.put('save', snapshot()); } // ein Spielstand: die zuletzt gespielte Partie (Kommando oder Rush)
async function continueGame() {
  const s = await store.get('save'); if (!s) return;
  stopCards(); demo = false; mode = 'game'; if (s.rush) { cardMode = true; document.body.classList.add('cardmode'); } Object.assign(mapOpts, s.opts, { baseAccess:!!s.opts.baseAccess, biome: biomeId(s.opts.biome), landforms: !!s.opts.landforms, landformStyle: s.opts.landformStyle ?? 1, urbanStyle: s.opts.urbanStyle ?? 1 }); generateWorld(s.startCount, false, s.derricks?.[0]?.x !== undefined ? s.derricks : null);
  if (s.terrain && s.terrain.length || s.flat && s.flat.length) { for (const [k, h] of s.terrain || []) { TH[k] = h; terrainEdits.set(k, h); } terrainFlat.push(...(s.flat || [])); buildVH(); buildWorld(); }
  if (s.pion) { const P = s.pion; for (const e of P.canal) { const [k, d] = Array.isArray(e) ? e : [e, 2]; WD[k] = Math.max(WD[k] === 255 ? 0 : WD[k], d); if (TH[k] > 0) TH[k] = -0.5; FOREST[k] = 0; canalTiles.push([k, d]); } for (const k of P.cut) { FOREST[k] = 0; forestCut.push(k); } if (P.cut.length || P.canal.length) { buildVH(); buildWorld(); }
    for (const d of P.bridges) { const b = makeBridge(d.team, { a: d.a, b: d.b, water: d.tiles, dir: d.dir }); Object.assign(b, { id: d.id, ys: d.ys, ya: d.ya, yb: d.yb, hp: d.hp }); bridgeSeq = Math.max(bridgeSeq, d.id); for (let n = 0; n < d.built; n++) finishBridgeTile(b, n); }
    for (const d of P.mines) { const m = placeMine(d.team, d.x, d.z, !!d.sea,!!d.cardPlaced); m.seen = new Set(d.seen); } for (const d of P.traps) placeTrap(d.team, d.k, d.built,!!d.cardPlaced,d.hp??120); }
  for (const d of s.wrecks || []) restoreWreck(d);
  Object.assign(mapInfo, { blue: s.blue, red: s.red, groundLink: s.groundLink });
  Object.assign(eco, s.eco, { over: false }); simTime = s.simTime; placing = null;
  const roster = (s.roster || defaultRoster().map(p => ({...p, site: sites().findIndex(([x,z]) => x === s[p.id][0] && z === s[p.id][1])}))).map(p => ({ ...p, human: p.human ?? (p.id === 'blue' && !p.level) })); // alte Spielstände: blau ohne Stufe war der Mensch
  setupMatch(roster); lobby = roster.map(({site,...p}) => p);
  for (const [id,c] of Object.entries(controllers)) Object.assign(c.state, s.controllers?.[id] || {
    oil: s.eco.redOil, nextWave: s.eco.nextWave, wave: s.eco.wave, buildT: s.eco.redBuild, nextScout: s.intel?.nextScout ?? 35
  });
  for (const c of Object.values(controllers)) c.applyChar();
  if (s.stats) stats = s.stats;
  const list = s.units.map(d => {
    const u = spawn(d.type, d.team, d.x, d.z, d.heading);
    Object.assign(u, { hp: rushProtected(u) ? u.def.hp : Math.min(d.hp, u.def.hp), built: d.built, ...(d.fuel !== undefined ? { fuel: d.fuel } : {}), ...(d.ammo != null ? { ammo: d.ammo } : {}), ...(d.sup !== undefined ? { sup: d.sup } : {}), off: !!d.off, starved: !!d.starved, upTo: d.upTo || null, upT: d.upT || 0, queue: d.queue, prodT: d.prodT, wave: d.wave && (s.v >= 2 || d.team === ME), retreat: d.retreat, scoutWps: d.scoutWps, autoUnload: d.autoUnload, scoutCard: d.scoutCard, ferry: d.ferry, dropComp: d.dropComp, loadT: d.loadT, ferryT: d.ferryT, group: d.group, seen: d.seen }); updateMembers(u); u.pos.y = d.y; u.g.position.copy(u.pos);
    if (cardMode) { u.shotT = d.shotT; u.hitAt = d.hitAt; u.stillT = d.stillT || 0; u.holdSet = !!d.holdSet; u.holdGoal = d.holdGoal || null; u.merc = !!d.merc; u.garrison = !!d.garrison; }
    u.anchor.set(d.anchor[0], 0, d.anchor[1]); if (d.dive) { u.dive = true; u.diveK = d.diveK ?? 1; } if (d.patrol) { u.patrol = d.patrol.map(p => ({ x: p[0], z: p[1] })); u.patI = d.patI || 0; } if (d.wps) u.wps = d.wps.map(p => new THREE.Vector3(p[0], 0, p[1])); if (d.rally) u.rally = new THREE.Vector3(...d.rally); if (d.path) u.path = d.path.map(p => new THREE.Vector2(p[0], p[1]));
    if (u.def.building) u.g.scale.y = 0.15 + 0.85 * u.built; if (!allied(u.team, ME)) { u.g.visible = false; u.visNow = u.shown = false; }
    return u;
  });
  s.units.forEach((d, i) => { const u = list[i]; if (d.uid) { u.uid = d.uid; uidSeq = Math.max(uidSeq, d.uid); } u.scouting = !!d.scouting; u.resupply = !!d.resupply; if (d.capt >= 0 && derricks[d.capt]) u.capt = derricks[d.capt]; if (d.supplyDerrick >= 0 && derricks[d.supplyDerrick]) u.supplyDerrick = derricks[d.supplyDerrick]; if (d.jobs) u.jobs = d.jobs.map(j => ({ ...j, b: j.b ? bridges.find(b => b.id === j.b) : undefined })).filter(j => j.kind !== 'bridge' || j.b); if (d.bomb) { u.bomb = { x: d.bomb.x, z: d.bomb.z, unit: d.bomb.unit, until: d.bomb.until, ref: d.bomb.ref >= 0 ? list[d.bomb.ref] : undefined }; u.bombSince = d.bombSince; } });
  s.units.forEach((d, i) => { if (d.board >= 0) list[i].board = list[d.board]; if (d.anchorIdx >= 0) list[i].anchorUnit = list[d.anchorIdx]; if (d.homeIdx >= 0) list[i].home = list[d.homeIdx]; if (d.state === 'cargo') { if (d.carrierIdx >= 0) { list[i].state = 'cargo'; list[i].carrier = list[d.carrierIdx]; list[i].g.visible = false; } } else if (d.state) { list[i].state = d.state === 'takeoff' ? 'fly' : d.state === 'final' || d.state === 'roll' ? 'rtb' : d.state; if (d.state === 'takeoff') list[i].pos.y = 8; } });
  waitList = (s.wait || []).filter(w => list[w.b]).map(w => ({ b: list[w.b], type: w.type })); renderWait();
  const savedMemories = s.memories || (s.intel ? {2:s.intel} : {});
  for (const [side,data] of Object.entries(savedMemories)) {
    const m = memories[side];
    if (data.exploredAt.length === m.exploredAt.length) m.exploredAt.set(data.exploredAt);
    for (const [i,v] of data.seen) { const f = list[i] || {type:v.type, team:v.team, alive:false}; m.seen.set(f, {...v, team:v.team ?? f.team}); }
    for (const [i,owner] of data.towers || []) if (derricks[i]) m.towers.set(derricks[i], owner);
  }
  s.derricks.forEach((d, i) => {
    const tower = derricks[i]; if (!tower) return; const kind = d.special || (d.radar ? 'radar' : null); if (kind) makeSpecial(tower, kind); // alte Spielstände: radar:true bzw. kein Feld
    tower.owner = d.owner; tower.prog = Math.abs(d.prog); tower.claim = d.claim ?? d.owner ?? (s.v === 1 && d.prog ? (d.prog > 0 ? 'blue' : 'red') : null);
    if (s.v === 1 && d.redKnown) memories[2].towers.set(tower,d.redKnown);
    tower.flag.material.color.set(d.owner ? TEAM[d.owner].main : '#9aa1a8');
    if (d.charge != null) { tower.charge = d.charge; tower.chargeBy = d.chargeBy ?? d.owner; } // Raketensilo: Ladung bleibt erhalten
  });
  for (const [side,m] of Object.entries(memories)) if (+side !== players[ME].side) senseTeam(+side,m);
  for (const [id,data] of Object.entries(s.orders || {})) controllers[id].restoreOrders(data,list);
  resetFog(); explored.set(s.explored.length === explored.length ? s.explored : explored);
  for (let c = 0; c < CN * CN; c++) { const ci = (c % CN) * CS, cj = ((c / CN) | 0) * CS; let seen = false; for (let j = cj; j < cj + CS && !seen; j++) for (let i = ci; i < ci + CS; i++) if (explored[j * N + i]) { seen = true; break; } if (seen) { cloudGone[c] = 1; cloudFade[c] = 0; cloudMatrix(c * 2, 0); cloudMatrix(c * 2 + 1, 0); } }
  clouds.instanceMatrix.needsUpdate = true; sightedGroups = new Set(s.v === 1 ? s.sighted.map(g => 'red/' + g) : s.sighted); updateFog(true);
  showGameUi(); setZoom(s.cam.zi, true); target.set(s.cam.x, 0, s.cam.z); yaw = yawTarget = s.cam.yaw; setPaused(true); toast('Spielstand geladen');
  if (s.rush) {
    const oldAim = s.rushAir?.aim;
    const oldAimId = oldAim && Object.keys(CARDS).find(id => oldAim.kind === 'build' ? CARDS[id].build === oldAim.build : CARDS[id].op === oldAim.kind);
    cards.load(s.rush, oldAimId ? { [ME]: oldAimId } : {}); weather.load(s.weather); // alte Spielstände: neues Wetter auslosen
    airRuns.push(...(s.rushAir?.runs || [])); strikes.push(...(s.rushAir?.strikes || [])); zones.push(...(s.rushAir?.zones || []));
    // Alte Erkundungsdrohnen in laufenden Spielständen durch einen neuen Überflug ersetzen.
    for (const u of list) if (u.alive && u.scoutCard) {
      u.alive=false; scene.remove(u.g);
      const hq=units.find(b=>b.alive&&b.type==='hq'&&b.team===u.team), foe=units.find(b=>b.alive&&b.type==='hq'&&!allied(b.team,u.team));
      if(hq&&foe) startScoutFlight(u.team,simTime,hq.pos,foe.pos);
    }
    updateFog(true);
    if (s.rushAir?.aim) { rushAim = { ...s.rushAir.aim, wasPaused: true }; kbReset(); aimRender(); kbShow(); }
    $('endReward').hidden = $('endFoe').hidden = true; camUserT = performance.now(); renderRushScore(cards.state()); renderCards(true); toast(`${cleanMapName(s.mapName)} · Spielstand geladen`);
  }
}
// ---------- Bildschirme: Titel mit Demo-Gefecht, Kartenmenü, Spiel ----------
function showGameUi() { $('titleScr').hidden = true; $('menu').hidden = true; $('hud').hidden = false; $('top').hidden = false; $('end').hidden = true; if (clouds) clouds.visible = fogClouds.visible = true; }
function startDemo() {
  if(labBattleState){
    const old=labBattleState;labBattleState=null;
    for(const key of Object.keys(mapOpts))if(!(key in old.opts))delete mapOpts[key];
    Object.assign(mapOpts,old.opts);lobby=old.lobby;previewSlots=old.slots;devView=old.devView;revealAll=devView===1;
    $('labBattleTools').hidden=true;$('bMain').textContent='Hauptmenü';$('endMenu').textContent='Hauptmenü';
    $('opts').hidden=true;$('bOpts').setAttribute('aria-expanded','false');
  }
  stopCards();
  keys.clear(); setPaused(false);
  demo = true; mode = 'title'; menuOpen = false; placing = null; refreshPlaceTiles(); clearSel();
  const keep = { ...mapOpts }; Object.assign(mapOpts, { size: 48, format: 1, type: 'pangaea', biome: 'grassland', landforms: false, seed: 4242 + Math.floor(rnd() * 99) });
  generateWorld(); Object.assign(mapOpts, keep);
  mapInfo.blue = mapInfo.sites.blue[1]; mapInfo.red = mapInfo.sites.red[1]; mapInfo.groundLink = true;
  Object.assign(eco, { over: false, oil: 0 });
  for (const team of ['blue', 'red']) { const [x, z] = mapInfo[team]; spawn('hq', team, x, z); const s = team === 'blue' ? 1 : -1;
    for (const [dx, dz] of [[0, 5], [0, -5], [s * 5, 4]]) { const px = tc(ti(x + dx)), pz = tc(ti(z + dz)); if (!canPlace(team, 'factory', px, pz)) { placeBuilding(team, 'factory', px, pz).built = 1; break; } } }
  for (const u of units) u.g.scale.y = 1;
  resetFog(); clouds.visible = fogClouds.visible = false; setPaused(false); demoT = 0;
  setZoom(innerWidth < 700 ? 11 : 13, true); target.set(0, 0, 0); demoFocus.set(0, 0, 0); yaw = yawTarget = Math.PI / 4;
  $('titleScr').hidden = false; $('mainBox').hidden = false; $('settingsBox').hidden = true;
  $('hud').hidden = true; $('top').hidden = true; $('menu').hidden = true; $('end').hidden = true;
  store.get('save').then(sv => setContinueAvailable(!!sv?.rush, sv?.mapName)); // Fortsetzen hat Vorrang vor einer neuen Partie
  renderRushTitle();
}
// Im Hauptmenü ist genau eine Spielaktion hervorgehoben.
const cleanMapName = name => String(name || '').replace(/^Rush\s*·\s*/i, '');
function setContinueAvailable(available, mapName = '') {
  $('tContinue').hidden = !available;
  $('tCards').classList.toggle('primary', !available);
  $('tSaveInfo').textContent = available ? cleanMapName(mapName) : '';
}
$('titleBrandIcon').src = './wordmark.png';
// Titel: Rush zeigt die nächste Stufe, die Sammlung den Stand
// Titel: Symbole in den Modus-Knöpfen, Info-Knöpfe (Tippen zeigt das Infofenster, Maus: Überfahren)
for (const [id, sym] of [['tNew', 'base'], ['tDeck','cards'], ['tShop','star']]) $(id).insertAdjacentHTML('afterbegin', `<img class="tico" src="${symbol(sym)}" alt="">`);
$('tShop').addEventListener('click', () => openCollection()); // Shop steckt oben in der Sammlung
for (const b of document.querySelectorAll('.tinfo')) b.addEventListener('click', e => { e.stopPropagation(); tipAt(b); });
// Deckwahl auf dem Startbildschirm (ab zwei Decks)
function renderTitleDeck() { const el = $('tDeckSel'), row = $('tDeckRow'); if (!el) return; row.hidden = career.decks.length < 2; el.innerHTML = career.decks.map((d, i) => `<option value="${i}"${i === career.deckActive ? ' selected' : ''}>${d.name}</option>`).join(''); }
$('tDeckSel').addEventListener('change', e => { if (selectDeck(career, +e.target.value)) { saveCareer(); uiSfx('select'); renderRushTitle(); } });
function renderRushTitle() { renderTitleDeck(); const all = Object.keys(CARDS).length; $('tRushInfo').textContent = `Stufe ${career.wins + 1} · ${all - lockedCards().length} / ${all} Karten${career.offer ? ' · Belohnung wartet' : ''}`; $('tShopInfo').textContent = `${career.coins || 0} Sold · ${(career.coins || 0) >= BOOSTER_PRICE ? 'Booster kaufbar' : 'Booster ' + BOOSTER_PRICE + ' Sold'}`; $('tDeckInfo').textContent = `${career.decks.length > 1 ? career.decks[career.deckActive].name + ' · ' : ''}${activeDeckSize()} / ${deckStats({},deckStage()).max} aktive Karten · ${career.deckSettings.mode==='manual'?'Manuell':Object.values(career.deckSettings.priorities||{}).some(p=>p!=='normal')?'Personalisiert':'Automatisch'}${career.deckDraft?' · Entwurf offen':''}${career.offer?' · Booster wartet':''}`; }
// Kamera im Titel folgt dem Gefecht: Schwerpunkt der Einheiten, die gerade schießen
const demoFocus = new THREE.Vector3();
function demoCam(dt) {
  const now = performance.now(); let n = 0, x = 0, z = 0;
  for (const u of units) if (u.def.speed && u.firedAt && now - u.firedAt < 2500) { x += u.pos.x; z += u.pos.z; n++; }
  if (!n) for (const u of units) if (u.def.speed && u.def.dom !== 'air') { x += u.pos.x; z += u.pos.z; n++; }
  if (n) demoFocus.set(x / n, 0, z / n);
  // im Querformat steht das Menü links: Gefecht in die Mitte des freien Bereichs rechts rücken
  const box = innerWidth >= innerHeight ? document.getElementById('mainBox').getBoundingClientRect() : null;
  const dx = box && box.width ? (box.right + innerWidth) / 2 - innerWidth / 2 : 0;
  tmp.copy(demoFocus).addScaledVector(right, -dx * T / params.px);
  target.lerp(tmp, Math.min(1, dt * 0.5));
}
// Einstellungen (dauerhaft in localStorage)
function loadSettings() { try { const s = JSON.parse(localStorage.getItem('pixelrts-settings') || '{}'); params.lefty = s.lefty === true; if (isGraphicsProfile(s.graphics)) params.graphics = s.graphics; if (s.sound === false) audio.on = false; if (Number.isFinite(s.vol)) setVolume(s.vol); if (s.autoPause === true) params.autoPause = true; if (s.rushAuto === false) params.rushAuto = false; if (s.pixel === false) params.pixLvl = 0; if (AI_LEVELS[s.ai]) mapOpts.ai = s.ai; if (Number.isInteger(s.pixLvl) && s.pixLvl >= 0 && s.pixLvl < PX_LEVELS.length) params.pixLvl = s.pixLvl; } catch (_) {} syncSettings(); }
function saveSettings() { try { localStorage.setItem('pixelrts-settings', JSON.stringify({ graphics: params.graphics, sound: audio.on, vol: audio.vol, autoPause: params.autoPause, rushAuto: params.rushAuto, pixLvl: params.pixLvl, lefty: params.lefty, ai: mapOpts.ai })); } catch (_) {} syncSettings(); }
// Pointerup statt Click: iOS fasst schnelle Taps auf Kleintext sonst gelegentlich zusammen.
const devTap = createDevTapCounter(() => { if (mode === 'title') terrainLab.open(); else cycleDevView(); });
for (const el of document.querySelectorAll('.version')) {
  el.addEventListener('pointerup', e => { if (e.isPrimary && e.button === 0) devTap(el); });
  el.addEventListener('click', e => { if (e.detail === 0) devTap(el); }); // Tastatur/Assistenz, kein doppeltes Zählen von Touch
}
function syncMatchOptions() {
  const stage = $('optsRushStage'); stage.hidden = !cardMode;
  if (cardMode) stage.textContent = ` · ${labBattleState?'Teststufe':'Stufe'} ${cards.state()?.stage ?? career.wins + 1}`;
  $('tAuto').setAttribute('aria-pressed', cardMode ? params.rushAuto : params.autoPause);
}
function syncSettings() { document.body.classList.toggle('lefty', !!params.lefty); for (const id of ['sLefty', 'tLefty']) $(id)?.setAttribute('aria-pressed', !!params.lefty); for (const id of ['sGraphics', 'tGraphics']) $(id).value = params.graphics; document.querySelectorAll('[data-version]').forEach(el => { el.textContent = VERSION; }); for (const id of ['sSound', 'tSound', 'tMute']) $(id).setAttribute('aria-pressed', audio.on);
  $('tMute').innerHTML = `<svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="M2 6 H5 L9 2.5 V13.5 L5 10 H2 Z" fill="currentColor"/>${audio.on ? '<path d="M11 5.5 Q13 8 11 10.5 M12.5 3.5 Q16 8 12.5 12.5" stroke="currentColor" stroke-width="1.5" fill="none"/>' : '<path d="M11 5.5 L15 10.5 M15 5.5 L11 10.5" stroke="currentColor" stroke-width="1.6"/>'}</svg>`; $('tMute').setAttribute('aria-label', audio.on ? 'Ton ausschalten' : 'Ton einschalten'); $('sAuto').setAttribute('aria-pressed', params.autoPause); syncMatchOptions(); $('sRushAuto').setAttribute('aria-pressed', params.rushAuto); for (const id of ['sVol', 'tVol']) { const el = $(id), t = `${audio.vol} %`; el.value = audio.vol; el.setAttribute('aria-valuetext', t); el.nextElementSibling.textContent = t; } for (const id of ['sPixel', 'tPixel']) { const el = $(id); el.value = params.pixLvl; el.setAttribute('aria-valuetext', PX_NAMES[params.pixLvl]); el.nextElementSibling.textContent = PX_NAMES[params.pixLvl]; } }
$('tNew').addEventListener('click', () => { $('titleScr').hidden = true; demo = false; mode = 'map'; openMenu(); });
$('tContinue').addEventListener('click', continueGame);
$('tSettings').addEventListener('click', () => { $('mainBox').hidden = true; $('settingsBox').hidden = false; });
$('sBack').addEventListener('click', () => { $('mainBox').hidden = false; $('settingsBox').hidden = true; });
// Linkshänder-Modus (v372): spiegelt Handy-Pult hoch und quer (CSS body.lefty)
for (const id of ['sLefty', 'tLefty']) $(id).addEventListener('click', () => { params.lefty = !params.lefty; saveSettings(); if (cardMode && cards.state()) { renderCards(true); renderStash(); } });
$('sSound').addEventListener('click', () => { audio.on = !audio.on; if (audio.on) unlockAudio(); else audioSleep(); saveSettings(); });
$('tMute').addEventListener('click', () => { audio.on = !audio.on; if (audio.on) unlockAudio(); else audioSleep(); saveSettings(); });
function applyGraphics() {
  const g = graphics();
  renderer.setPixelRatio(Math.min(devicePixelRatio, g.dpr));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !!g.shadowSize;
  renderer.shadowMap.autoUpdate = false;
  sun.castShadow = !!g.shadowSize;
  const size = g.shadowSize || 512;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.map?.dispose(); sun.shadow.map = null;
    sun.shadow.mapPass?.dispose(); sun.shadow.mapPass = null;
    sun.shadow.mapSize.set(size, size);
  }
  if (sparks) sparks.visible = g.sparks;
  pruneDecals();
  while (puffs.length > g.puffCap) scene.remove(puffs.shift().m);
  // Zoom und Pixel-Look bleiben erhalten, Renderziele reagieren auf die neue DPR.
  const previous = rtColor; setZoom(zi, true); if (rtColor === previous) makeTargets();
  graphicsDirty = shadowDirty = true;
}
function setGraphics(id) {
  if (!isGraphicsProfile(id) || params.graphics === id) return;
  params.graphics = id; applyGraphics(); saveSettings();
}
for (const id of ['sGraphics', 'tGraphics']) { $(id).addEventListener('change', e => setGraphics(e.target.value)); $(id).addEventListener('keydown', e => e.stopPropagation()); $(id).addEventListener('pointerdown', e => e.stopPropagation()); }
function setPixel(v) { v = THREE.MathUtils.clamp(Math.round(+v), 0, PX_LEVELS.length - 1); if (v === params.pixLvl) return; params.pixLvl = v; saveSettings(); setZoom(zi, true); }
// Lautstärke: live anpassen, kurzer Klick als Hörprobe; Regler über 0 schaltet den Ton wieder ein
function setVol(v) { setVolume(v); if (audio.vol > 0 && !audio.on) { audio.on = true; unlockAudio(); } saveSettings(); uiSfx('select'); }
for (const id of ['sVol', 'tVol']) { $(id).addEventListener('input', e => setVol(e.target.value)); $(id).addEventListener('pointerdown', e => e.stopPropagation()); $(id).addEventListener('keydown', e => e.stopPropagation()); }
for (const id of ['sPixel', 'tPixel']) { $(id).addEventListener('input', e => setPixel(e.target.value)); $(id).addEventListener('pointerdown', e => e.stopPropagation()); $(id).addEventListener('keydown', e => e.stopPropagation()); }
$('sAuto').addEventListener('click', () => { params.autoPause = !params.autoPause; saveSettings(); });
$('sRushAuto').addEventListener('click', () => { params.rushAuto = !params.rushAuto; saveSettings(); });
$('mBack').addEventListener('click', startDemo);
$('bMain').addEventListener('click', () => { $('opts').hidden = true; $('bOpts').setAttribute('aria-expanded', 'false'); if(labBattleState)return leaveLabBattle(); saveGame(); startDemo(); });
$('endMenu').addEventListener('click', () => labBattleState ? leaveLabBattle() : startDemo());
// ---------- Ende-Board (endboard.js) ----------
const { fmtT, readReplayLink, renderEnd } = createEndBoard({
  get $() { return $; },
  get D() { return D; },
  get ME() { return ME; },
  get OIL() { return OIL; },
  get W() { return W; },
  get allied() { return allied; },
  get cardMode() { return cardMode; },
  get chooseStarts() { return chooseStarts; },
  get closeMenu() { return closeMenu; },
  get controllers() { return controllers; },
  get human() { return human; },
  get labBattleState() { return labBattleState; },
  get lobby() { return lobby; }, set lobby(v) { lobby = v; },
  get mapInfo() { return mapInfo; },
  get mapOpts() { return mapOpts; },
  get openMenu() { return openMenu; },
  get players() { return players; },
  get previewSlots() { return previewSlots; }, set previewSlots(v) { previewSlots = v; },
  get restartLabBattle() { return restartLabBattle; },
  get revealAll() { return revealAll; }, set revealAll(v) { revealAll = v; },
  get saveGame() { return saveGame; },
  get simTime() { return simTime; },
  get stT() { return stT; },
  get startCards() { return startCards; },
  get stats() { return stats; },
  get toast() { return toast; },
  get updateFog() { return updateFog; }
});
// ---------- Loop ----------
const clock = new THREE.Clock(), framePacer = createFramePacer();
const miniMap = createMinimap({
  get $() { return $; }, get N() { return N; }, get HALF() { return HALF; }, get TH() { return TH; }, get WD() { return WD; }, get explored() { return explored; },
  get revealAll() { return revealAll; }, get biome() { return mapInfo.biome; }, get yaw() { return yaw; }, get X0() { return X0; }, get X1() { return X1; }, get Z0() { return Z0; }, get Z1() { return Z1; },
  get derricks() { return derricks; }, get units() { return units; }, get ME() { return ME; }, get allied() { return allied; }, get stowed() { return stowed; }, get tileAt() { return tileAt; },
  get viewCorners() { return viewCorners; }, get cardMode() { return cardMode && !defenseState(); }, get over() { return eco.over; }, get mapSeed() { return mapOpts.seed; },
  get jumpTo() { return jumpTo; }, get camUserT() { return camUserT; }, set camUserT(v) { camUserT = v; }
});
// ---------- AR-Zuschauen (ar.js, nur Meta Quest) ----------
let arView = null;
const arReady = () => !!arView && !menuOpen && !defenseState() && !tut && (demo || (cardMode && !!cards.state() && !eco.over));
function syncAr() { for (const id of ['tAr', 'bAr']) $(id).hidden = !arReady(); }
function arGraphics(on) {
  arOn = on; framePacer.reset(); graphicsDirty = shadowDirty = true;
  worldGroup.traverse(o => { if (o.userData.underside) o.visible = !on; }); // Miniatur steht auf dem Tisch, ohne Felsunterseite
  if (on) sun.castShadow = false; else applyGraphics();
}
async function startAr() {
  if (!arReady() || arOn) return;
  try { await arView.start(); } catch (e) { console.warn('AR', e); for (const id of ['tAr', 'bAr']) $(id).querySelector('small').textContent = 'Start nicht möglich – bitte Freigabe prüfen'; }
}
arSupported(navigator).then(ok => ok && import('./ar.js')).then(mod => { if (!mod) return;
  arView = mod.createArView({
    THREE, renderer, scene, surfAt, cornerH, tileAt, RELIEF, version: VERSION,
    get N() { return N; }, get HALF() { return HALF; }, get X0() { return X0; }, get X1() { return X1; }, get Z0() { return Z0; }, get Z1() { return Z1; }, get TH() { return TH; }, get WALL() { return WALL; }, get landVer() { return landVer; },
    get fogData() { return fogData; }, get fogOn() { return post.uniforms.uFogOn.value > 0.5; }, get derricks() { return derricks; }, teamColor: t => TEAM[t]?.main,
    mist: () => post.uniforms.uMistOn.value > 0.5 ? { data: mistData, n: MISTN, cell: MIST_CELL, col: post.uniforms.uMistCol.value.toArray() } : null,
    info: () => { const st = cardMode && cards.state(); return !st ? { title: 'Pixelfront' } : { title: eco.over ? (stats.win ? 'Sieg!' : 'Niederlage') : `Stufe ${st.stage ?? career.wins + 1} · KI spielt für dich`, points: Object.keys(st.teams).slice(0, 2).map(t => ({ pts: Math.max(0, Math.ceil(st.teams[t].pts)), color: TEAM[t].main })) }; },
    onStart() {
      $('opts').hidden = true; $('bOpts').setAttribute('aria-expanded', 'false');
      if (cardMode && cards.state()) {
        if (rushAim) aimAuto();
        const t = cards.team(ME); if (t?.queued) { t.discard.push(...t.hand); t.hand = []; t.queued = false; t.pre = null; } // schon sichtbare nächste Hand zurücklegen, sonst spielte die KI sie sofort
      }
      arGraphics(true); setPaused(false);
    },
    onStop() { arGraphics(false); if (mode === 'game' && !eco.over) { setPaused(true); renderCards(true); saveGame(); } }
  });
  syncAr();
}).catch(e => console.warn('AR', e));
for (const id of ['tAr', 'bAr']) $(id).addEventListener('click', startAr);
$('bOpts').addEventListener('click', syncAr);
let time = 0, uiT = 0, simTime = 0, fogT = 0, placeT = 0, saveT = 0, terrT = 0, audioT = 0;
let lastShadowAt = -Infinity, focusT = 0, focusCache = null, focusState = null, effectDt = 0, lastView = '';
// Eingaben und UI-Änderungen machen die ruhende Karte wieder zeichnungsbedürftig.
for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'keydown', 'keyup', 'click', 'change', 'resize']) addEventListener(ev, markGraphicsDirty, true);
document.addEventListener('visibilitychange', () => { framePacer.reset(); effectDt = 0; graphicsDirty = true; });
loadSettings(); applyGraphics(); lobby = defaultRoster(); startDemo();
if (new URLSearchParams(location.search).get('dev') === '1') terrainLab.open(); else readReplayLink();
renderer.setAnimationLoop(() => {
  const rawDt = Math.min(clock.getDelta(), 0.1);
  if (document.hidden && !arOn) { framePacer.reset(); effectDt = 0; return; }
  const g = graphics(), now = performance.now();
  const titleCovered = demo && (!$('settingsBox').hidden || !$('gallery').hidden || !$('terrainLab').hidden || !$('missionBriefing').hidden);
  const rate = params.paused || eco.over || menuOpen || titleCovered ? 0 : demo ? g.demoRate : params.speed * GAME_SPEED;
  // Physik und KI laufen weiterhin in 0,05-s-Schritten, auch wenn die GPU kein Bild zeichnet.
  simAcc = advanceSimulation(simAcc, rawDt, rate, SIM_DT, simStep);
  effectDt += rawDt * rate;
  // Spieler-Sicht nicht von der Bildrate abhängig machen (KI-Sicht bleibt im Simulationstakt).
  fogT += rawDt;
  if (fogT >= 0.2 && (rate > 0 || graphicsDirty)) { fogT %= 0.2; updateFog(false); }
  const staticView = params.paused || eco.over || menuOpen || titleCovered;
  const view = [mode, cardMode, staticView, titleCovered, params.graphics].join(':');
  if (view !== lastView) { graphicsDirty = true; lastView = view; }
  const interactive = now < visualInputUntil || T !== Tt || yaw !== yawTarget || graphicsDirty;
  const fps = staticView ? (interactive ? g.fps : g.idleFps) : demo ? g.demoFps : g.fps;
  const dt = framePacer.tick(rawDt, fps, arOn); // in AR gibt die Brille den Takt vor, jedes Bild muss gezeichnet werden
  if (dt == null) return;
  time += dt;
  if (demo && !titleCovered) demoCam(dt);
  // Die teure Frontsuche und DOM-Messung nicht pro Bild wiederholen, Kamera aber weich bewegen.
  if (cardMode && !defenseState() && !params.paused && !eco.over && now - camUserT > 8000) {
    if (focusState !== cards.state() || (focusT -= dt) <= 0) {
      focusState = cards.state(); focusT = g.focusInterval;
      const f = cards.focus(ME), o = f && visOffset(); focusCache = f && { x: f.x + o.x, z: f.z + o.z };
    }
    if (focusCache) { target.x += (focusCache.x - target.x) * Math.min(1, dt * 1.2); target.z += (focusCache.z - target.z) * Math.min(1, dt * 1.2); }
  } else { focusCache = null; focusT = 0; }
  if (mode === 'game' && !eco.over && (saveT += dt) > 20) { saveT = 0; saveGame(); }
  yaw += (yawTarget - yaw) * Math.min(1, dt * 9); if (Math.abs(yawTarget - yaw) < 0.002) yaw = yawTarget;
  const k = (keys.has('shift') ? 2000 : 1000) * dt;
  if (mode === 'game') {
  if (keys.has('a') || keys.has('arrowleft')) pan(k, 0); if (keys.has('d') || keys.has('arrowright')) pan(-k, 0);
  if (keys.has('w') || keys.has('arrowup')) pan(0, k); if (keys.has('s') || keys.has('arrowdown')) pan(0, -k);
  if (mouseIn && !pts.size && document.hasFocus()) { const E = 12, ke = 800 * dt;
    if (mouseX <= E) pan(ke, 0); else if (mouseX >= innerWidth - E) pan(-ke, 0);
    if (mouseY <= E) pan(0, ke); else if (mouseY >= innerHeight - E) pan(0, -ke); }
  }
  const hadMarkers = booms.some(b => b.marker);
  if (effectDt > 0 || hadMarkers) updateFx(effectDt, dt);
  effectDt = 0;
  if ((audioT += dt) >= g.audioInterval) { audioT = 0; updateAudio(); }
  miniMap.frame();
  if ((uiT += dt) > 0.3) { uiT = 0; updateUi(); updateBuild(); if (!$('army').hidden && (army.t += 0.3) >= 1.2 && performance.now() - army.touchT > 900) renderArmy(); }
  if (terrainDirty && (terrT += dt) > 0.15) { terrT = 0; terrainDirty = false; buildWorld(); }
  if (placing && (placeT += dt) > 0.5) { placeT = 0; refreshPlaceTiles(); }
  const renderNeeded = arOn || !staticView || graphicsDirty || interactive || hadMarkers || placing || T !== Tt || yaw !== yawTarget;
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
  if (!renderNeeded) return; // in ruhender Pause kein GPU-Durchlauf, UI bleibt bedienbar
  graphicsDirty = false;
  renderInterp(simAcc / SIM_DT); smoothCardBar(rate);
  if (placeMat) placeMat.opacity = 0.7 + Math.sin(now / 260) * 0.15; updateGhost(now / 1000);
  if (!arOn && !$('cmd').hidden) updatePortrait(dt);
  { for (const u of units) u.g.visible = !stowed(u) && (u.team === ME || u.shown || knownHQ(u) || demo) && !(!demo && !arOn && !u.def.building && iconFor(u)); }
  if (T !== Tt) { T = Math.exp(Math.log(T) + (Math.log(Tt) - Math.log(T)) * Math.min(1, dt * 14)); if (Math.abs(T / Tt - 1) < 0.004) T = Tt; }
  updateCamera();
  if (arOn) { arView.frame(dt); return; } // eigener Durchlauf je Auge, ohne Pixel-Shader und 2D-Overlay
  renderer.shadowMap.autoUpdate = false;
  if (g.shadowSize && (shadowDirty || now - lastShadowAt >= g.shadowInterval * 1000)) {
    renderer.shadowMap.needsUpdate = true; shadowDirty = false; lastShadowAt = now;
  }
  renderer.setRenderTarget(rtColor); renderer.render(scene, cam);
  scene.overrideMaterial = normalMat; scene.background = null; renderer.setClearColor(0x7f7fff, 1);
  cam.layers.disable(1); renderer.setRenderTarget(rtNormal); renderer.render(scene, cam); renderAirFogMask(); cam.layers.enable(1);
  scene.overrideMaterial = null; scene.background = SKY;
  renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  drawOverlay(); drawRushAirAim(); drawAiDebug();
});
$('msg').remove();
try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !location.hostname.endsWith('claude.ai') && !location.hostname.endsWith('claudeusercontent.com')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (_) {}

// Für ai.js (KI-Controller): Lesezugriff auf Simulation, Karte und Befehle
export {
  THREE, mapOpts, sites, TH, WALL, tc, N, landVer, simTime, allied, tileAt, inMap,
  walkable, HALF, IC, units, ti, canPlace, canKeep, placeBuilding, derricks, rnd, findPath, mines,
  tileOk, findTile, startTakeoff, WRECK, wrecks, clearable, cargoOf, goalTiles, returnToBase, unload, hd, groundConnected,
  nearSea, queueUnit, startUpgrade, teamCount, buoys, WD, BRIDGE
};
