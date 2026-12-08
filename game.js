import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { store } from './storage.js';
import { biomeId, biomeProfile, terrainColor, rushBiome, desertDecorations, rockTransition } from './terrain/biomes.js';
import { planOilSpots, planBridgeTiles, planFrontBridges, assignStarts } from './terrain/world-plan.js';
import { traceBarrier, makeBarrierHeights } from './terrain/occlusion.js';
import { generateTerrain, VOID } from './terrain/generator.js';
import { setupTerrainLab, createDevTapCounter } from './terrain/lab.js';
import { FIELD_CARDS, CARDS, RUSH_ACTIVE_LIMITS, CARD_START, CARD_UNLOCKS, STANCES, PION, VERSION, FOREST_VEHICLE_SPEED, TEAM, colorNames, TYPES, SHOT, PRODUCE, BUILD, UPGRADE, UPKEEP, STARVE, SUPPLY, ACC, CARGO, SLOT, ZONE, REACH, DMG_SCALE, MULT, HANGAR, AI_LEVELS, SIGHT, MAP_NAMES } from './game-data.js';
import { hash, vnoise, fbm, smooth, seeded, N4 } from './math.js';
import { createAircraftSystem, scoutRun, airRunPosition } from './aircraft.js';
import { createPathfindingSystem } from './pathfinding.js';
import { createController } from './ai.js';
import { openPack } from './booster.js';
import { packFor, starBonus } from './booster-rewards.js';
import { deckCardCap, deckStats, resolveDeck, playableDeck, deckLimit, adaptMissionDeck, missionDeckValid } from './deck.js';
import { GRAPHICS, defaultGraphics, isGraphicsProfile, createFramePacer, advanceSimulation, trackRushIndicators, rushIndicatorState } from './graphics.js';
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
const human = team => players[team] ? !!(players[team].human ?? team === 'blue') : team === ME; // alte Spielstände: blau war der Mensch
const GAME_SPEED = 0.5; // 1× im Spiel entspricht dem früheren ½×
const ZSCALE = innerWidth < 700 ? 2 : 3; // Bildschirmmaßstab der Zoomstufen, unabhängig von der Pixel-Stärke
const PX_LEVELS = [0, 2, 3, 4, 5], PX_NAMES = ['Aus', 'Fein', 'Mittel', 'Grob', 'Sehr grob'];
const params = { graphics: defaultGraphics(navigator, matchMedia('(pointer: coarse)').matches && innerWidth < 1000), pixLvl: ZSCALE === 2 ? 1 : 2, px: ZSCALE, icons: true, paused: false, speed: 1, autoPause: false, rushAuto: true, mode: 'pan' };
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
const renderer = new THREE.WebGLRenderer({ antialias: false });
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
const { tileOk, stepOk, findPath, goalTiles } = createPathfindingSystem({
  getMap: () => ({ N, TH, WD, WALL, BLOCK, FOREST, WRECK, BRIDGE, BH, TRAP, ROAD: urban?.road, COVER: urban?.cover, CRUSH: cardMode }), inMap, tileAt, tc, ti,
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
scene.add(new THREE.HemisphereLight('#dcefff', '#6a5a48', 1.35));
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
let deepTiles = [], sparks = null;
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
  const sea = new THREE.InstancedMesh(tileGeo, toon('#ffffff'), Math.max(1, waterN)); sea.receiveShadow = true;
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
      m4.makeTranslation(x, 0, z); sea.setMatrixAt(wi, m4);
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
    const m = new THREE.Mesh(g, toon(col, { flatShading: true })); m.position.y = y - h / 2; worldGroup.add(m); y -= h; sc *= f * 0.97;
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
  aa(t) { const g = new THREE.Group(); part(g, B(0.6, 0.24, 0.95), TEAM[t].dark, 0, 0.17); for (const s of [-1, 1]) part(g, B(0.15, 0.2, 1.0), '#2d2f33', s * 0.32, 0.1);
    const tur = new THREE.Group(); tur.position.y = 0.29; g.add(tur); part(tur, B(0.38, 0.18, 0.38), TEAM[t].main, 0, 0.09); for (const s of [-1, 1]) { const b = part(tur, barrel(0.55, 0.035), '#3a3d42', s * 0.1, 0.16, 0.05); b.rotation.x = -0.65; } return { g, tur }; },
  factory(t) { const g = new THREE.Group(); part(g, B(2.1, 0.7, 1.7), '#9aa0a8', 0, 0.35); for (const i of [-1, 0, 1]) { const r = part(g, B(0.66, 0.22, 1.7), i ? TEAM[t].dark : '#7d848c', i * 0.7, 0.81); r.rotation.z = 0.35; }
    part(g, B(0.24, 1.0, 0.24), '#5b5049', 0.75, 1.0, -0.55); part(g, B(0.7, 0.45, 0.06), '#3a3d42', 0, 0.23, 0.86); return { g }; },
  airfield(t) { const g = new THREE.Group(); part(g, B(2.6, 0.08, 1.1), '#55595f', 0, 0.04, 0.45); for (let i = -2; i <= 2; i++) part(g, B(0.32, 0.012, 0.07), '#e8e0c0', i * 0.5, 0.086, 0.45);
    part(g, B(1.0, 0.5, 0.75), '#9aa0a8', -0.6, 0.25, -0.75); part(g, B(1.05, 0.1, 0.8), TEAM[t].dark, -0.6, 0.55, -0.75); part(g, B(0.6, 0.35, 0.04), '#3a3d42', -0.6, 0.18, -0.36);
    part(g, B(0.24, 0.8, 0.24), '#a7b0ba', 0.85, 0.4, -0.8); part(g, B(0.36, 0.16, 0.36), '#cfe8ff', 0.85, 0.88, -0.8); part(g, B(0.04, 0.4, 0.04), '#3a3d42', 1.05, 1.15, -0.8); return { g }; },
  outpost(t) { const g = new THREE.Group(); part(g, B(1.4, 0.25, 1.4), '#8f8676', 0, 0.12); for (const [x, z] of [[-0.55, 0], [0.55, 0], [0, -0.55], [0, 0.55]]) part(g, B(x ? 0.25 : 1.1, 0.22, z ? 0.25 : 1.1), '#b8a77e', x, 0.36, z);
    part(g, B(0.5, 0.9, 0.5), '#9a8f7e', 0, 0.7, 0); part(g, B(0.7, 0.1, 0.7), TEAM[t].dark, 0, 1.2, 0); part(g, B(0.04, 0.7, 0.04), '#3a3d42', 0.25, 1.55, 0.25); part(g, B(0.32, 0.2, 0.03), TEAM[t].main, 0.42, 1.8, 0.25); return { g }; },
  yard(t) { const g = new THREE.Group(); part(g, B(2.0, 0.22, 2.0), '#8a6a48', 0, 0.11); for (let i = -2; i <= 2; i++) part(g, B(0.04, 0.01, 2.0), '#6b5238', i * 0.4, 0.225);
    part(g, B(0.6, 0.6, 0.6), '#a7b0ba', -0.55, 0.52, -0.55); part(g, B(0.12, 1.7, 0.12), TEAM[t].main, 0.6, 1.07, 0.6); part(g, B(1.3, 0.1, 0.1), TEAM[t].main, 0.15, 1.9, 0.6); part(g, B(0.03, 0.6, 0.03), '#3a3d42', -0.35, 1.55, 0.6); return { g }; },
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
  carrier(t) { const g = new THREE.Group(); part(g, B(1.5, 0.5, 5.6), '#7f8a96', 0, 0.15); part(g, bow(1.5, 0.5, 1.2), '#7f8a96', 0, 0.15, 3.4); part(g, B(1.7, 0.06, 5.9), '#4d535a', 0, 0.43, 0.15); part(g, B(0.06, 0.012, 5), '#e8e0c0', 0, 0.465, 0.15);
    part(g, B(0.3, 0.6, 1.0), '#a7b0ba', 0.65, 0.75, 0.4); part(g, B(0.34, 0.02, 0.34), TEAM[t].main, -0.4, 0.47, -2.3); return { g }; },
  drone(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.16, 0.13, 1.0), '#c9ced6'); part(g, B(1.9, 0.04, 0.2), TEAM[t].main, 0, 0.04, 0.08); part(g, B(0.05, 0.05, 0.05), TEAM[t].dark, 0.95, 0.06, 0.08); part(g, B(0.05, 0.05, 0.05), TEAM[t].dark, -0.95, 0.06, 0.08); const v1 = part(g, B(0.04, 0.22, 0.16), TEAM[t].dark, 0.1, 0.1, -0.44), v2 = part(g, B(0.04, 0.22, 0.16), TEAM[t].dark, -0.1, 0.1, -0.44); if (v1) v1.rotation.z = -0.6; if (v2) v2.rotation.z = 0.6; part(g, B(0.14, 0.1, 0.14), '#24303f', 0, -0.1, 0.28); part(g, B(0.2, 0.06, 0.04), '#5a6270', 0, 0, -0.52); return { g }; },
  fighter(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.14, 0.13, 1.25), TEAM[t].main); part(g, bow(0.14, 0.13, 0.3), TEAM[t].main, 0, 0, 0.76); part(g, delta(1.0, 0.86, 0.05), TEAM[t].dark, 0, -0.02, -0.3); part(g, delta(0.42, 0.26, 0.03), TEAM[t].dark, 0, 0, 0.42); // Deltaflügel + kleine Entenflügel vorn
    for (const x of [-0.1, 0.1]) { const f = part(g, B(0.03, 0.22, 0.2), TEAM[t].main, x, 0.12, -0.5); if (f) f.rotation.z = x * 2.5; } part(g, B(0.09, 0.07, 0.26), '#cfe8ff', 0, 0.09, 0.3); part(g, B(0.12, 0.1, 0.06), '#2d2f33', 0, 0, -0.64); return { g }; },
  bomber(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.3, 0.26, 1.9), TEAM[t].main); part(g, B(2.6, 0.06, 0.42), TEAM[t].dark, 0, 0.02, 0.1); part(g, B(0.9, 0.05, 0.26), TEAM[t].dark, 0, 0.04, -0.86); part(g, B(0.05, 0.36, 0.3), TEAM[t].main, 0, 0.2, -0.86);
    for (const x of [-1.0, -0.55, 0.55, 1.0]) part(g, B(0.13, 0.13, 0.34), '#3a3d42', x, -0.04, 0.2); part(g, B(0.22, 0.12, 0.18), '#cfe8ff', 0, 0.06, 0.92); part(g, B(0.16, 0.05, 0.5), '#2d2f33', 0, -0.15, 0.05); return { g }; },
  plane(t) { const g = new THREE.Group(); g.rotation.order = 'YXZ'; part(g, B(0.18, 0.15, 1.1), TEAM[t].main); part(g, B(1.2, 0.05, 0.3), TEAM[t].dark, 0, 0, 0.05); part(g, B(0.46, 0.04, 0.18), TEAM[t].dark, 0, 0, -0.45); part(g, B(0.04, 0.2, 0.18), TEAM[t].main, 0, 0.1, -0.45); part(g, B(0.1, 0.07, 0.22), '#cfe8ff', 0, 0.1, 0.22); return { g }; },
  derrick(water = false) { const g = new THREE.Group(), baseY = water ? 0.48 : 0;
    if (water) { part(g, B(2, 0.18, 2), '#6b6259', 0, baseY, 0); for (const x of [-0.72, 0.72]) for (const z of [-0.72, 0.72]) part(g, B(0.14, 1.25, 0.14), '#555b5d', x, -0.18, z); }
    else part(g, B(1.3, 0.14, 1.3), '#6b6259', 0, 0.07);
    const tw = new THREE.ConeGeometry(0.42, 1.5, 4); tw.rotateY(Math.PI / 4); tw.translate(0, baseY + 0.85, 0); part(g, tw, '#3a3633');
    const arm = new THREE.Group(); arm.position.set(0.1, baseY + 0.6, 0); g.add(arm); part(arm, B(1.0, 0.09, 0.12), '#2d2a28'); part(arm, B(0.12, 0.25, 0.14), '#2d2a28', 0.5, -0.1);
    part(g, B(0.05, 0.5, 0.05), '#3a3d42', -0.5, baseY + 1.6, -0.5); const flag = part(g, B(0.38, 0.24, 0.03), '#9aa1a8', -0.3, baseY + 1.75, -0.5); return { g, arm, flag }; },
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
const eco = { oil: 150, income: 1, over: false };
let lastAutoPause = -99, toastT = 0;
const RUSH_TOAST = /Bohrturm|Bohrinsel|Nachschubstützpunkt|^Stufe |Zu wenige Punkte|^Gegner setzt|^Luftnachschub/; // Rush: nur Turm-Meldungen und direkte Rückmeldung, sonst keine Einblendungen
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
  for (const d of derricks) if (d.zone) scene.remove(d.zone); units = []; shots = []; booms = []; decals = []; derricks = []; for (const p of puffs) scene.remove(p.m); puffs = []; for (const w of wrecks) { scene.remove(w.g); if (w.pool) { scene.remove(w.pool); w.pool.material.dispose(); } } wrecks = []; selected.clear();
}
function addDerrick(x,z,site,water=false,previewOnly=false){
  const {g,arm,flag}=MODELS.derrick(water);g.position.set(x,surfAt(x,z),z);g.visible=!previewOnly;scene.add(g);
  const d={pos:new THREE.Vector3(x,surfAt(x,z),z),owner:null,prog:0,site,water,g,arm,flag};
  derricks.push(d);if(!water)setBlock(x,z,0,1);return d;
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
const canHit = (a, b) => !rushProtected(b) && a.def.hits.includes(b.def.dom) && (!a.def.targetTypes || a.def.targetTypes.includes(b.type)) && !submerged(b);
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
const WRECK_CAP = 30, poolGeo = new THREE.CircleGeometry(0.5, 10);
function spawnWreck(u) {
  const d = u.def; if (d.building || u.state === 'cargo') return;
  const g = u.g; if(d.dom==='air')markAirFog(g,false);g.position.copy(u.pos); scene.add(g); if (u.sandbags) u.sandbags.visible = false;
  const dark = d.dom === 'sea' ? 0.45 : d.dom === 'air' ? 0.25 : u.type === 'soldier' ? 1 : 0.3;
  if (dark !== 1) g.traverse(o => { if (o.isMesh && o.material && o.material.color) o.material.color.multiplyScalar(dark); });
  const k = tileAt(u.pos.x, u.pos.z), w = { g, type: u.type, team: u.team, tur: u.tur, t: 0, k, pos: u.pos.clone(), kind: 'tank', fx: 0 };
  if (u.type === 'soldier') {
    w.kind = 'man'; const pool = new THREE.Mesh(poolGeo, new THREE.MeshBasicMaterial({ color: '#6e1010', transparent: true, opacity: 0.85, depthWrite: false })); pool.rotation.x = -Math.PI / 2; pool.position.set(u.pos.x, surfAt(u.pos.x, u.pos.z) + 0.03, u.pos.z); pool.scale.setScalar(0.01); scene.add(pool); w.pool = pool;
  } else if (d.dom === 'sea') { w.kind = 'ship'; w.shallow = k >= 0 && WD[k] <= 2; if (w.shallow) { WRECK[k]++; w.blocks = true; } w.roll = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3); }
  else if (d.dom === 'air') {
    if (u.pos.y > surfAt(u.pos.x, u.pos.z) + 0.6 && u.state !== 'parked') { w.kind = 'crash'; const sp = (d.speed || 6) * 0.7; w.vx = Math.sin(u.heading) * sp; w.vz = Math.cos(u.heading) * sp; w.vy = 0; w.spin = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2); }
    else w.kind = 'burn';
  } else { if (d.veh && k >= 0 && !cardMode) { WRECK[k]++; w.blocks = true; } g.rotation.z += (Math.random() - 0.5) * 0.12; if (u.tur) u.tur.rotation.y += (Math.random() - 0.5) * 1.2; } // Kartenmodus: Wracks bleiben als Spur der Schlacht liegen, sperren aber nicht (kein Pionier zum Räumen)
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
    } else if (w.kind === 'tank') { if (vis) burnFx(w, dt, 22, 50); }
    else if (w.kind === 'burn') { if (vis) burnFx(w, dt, 25, 45); if (w.t > 50) removeWreck(w); }
    else if (w.kind === 'ship') {
      const dur = w.shallow ? 5 : 9, e = Math.min(1, w.t / dur), ty = w.shallow ? -0.5 : -3.6;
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
const baseRangeAgainst = (u, t) => t.def.dom === 'air' ? (u.def.rangeAir ?? u.def.range) : u.def.range;
const effRange = (u, t) => baseRangeAgainst(u, t) * (buff(u.team, 'range') ? 1.3 : 1) * (heightEdge(u, t) > 0 ? 1.25 : 1) * (t.def.high && u.def.dom !== 'air' && u.type !== 'sam' ? HIGH_RANGE : 1); // Jets und Raketen-Flak erreichen hoch fliegende Ziele voll
// Im Baubereich einer gegnerischen Basis kann man sich nicht eingraben (dort liegt man unter ihrem Feuer)
const underEnemyBase = u => units.some(b => b.alive && (b.type === 'hq' || (b.type === 'outpost' && b.built >= 1)) && !allied(b.team, u.team) && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.z) < ZONE);
const holdingRush = u => cardMode && cards.state()?.teams[u.team]?.stance === 'hold';
const entrenchTime = u => holdingRush(u) ? 2 : ENTRENCH_TIME;
const entrenched = u => u.def.dom === 'ground' && !u.def.building && u.def.speed && (!holdingRush(u) || !u.moving) && (u.stillT || 0) >= entrenchTime(u) && !u.noDig;
const defenseDamage = u => (buff(u.team, 'armor') ? 0.6 : 1) * (holdingRush(u) && entrenched(u) ? .7 : 1);
// Sammeln lässt nur kurze Gefechte nahe dem Sammelpunkt zu; Halten verfolgt am Boden/auf See niemanden.
function rushPursuitAllowed(u, target) {
  if (!cardMode) return true;
  const t = cards.state()?.teams[u.team], st = t?.stance;
  if (u.type === 'speedboat' && target.def.dom === 'air') return false; // leichte Flak feuert im Vorbeifahren, verfolgt keine Flugzeuge
  if (u.type === 'sniper') return false; // Feuerziel und defensive Bewegung getrennt halten
  if (u.type === 'cruiser') return false; // Feuerziel nie mit dem taktischen Seeweg verwechseln
  if (u.type === 'speedboat' && u.captureRig && u.captureRig.owner !== u.team && (st === 'advance' || st === 'assault')) return false; // schießt weiter, verlässt aber nicht seinen Eroberungsauftrag
  if (st !== 'hold' && st !== 'gather') return true;
  if (u.def.dom === 'air') {
    const at = t.obj || u.anchor; return !at || Math.hypot(target.pos.x - at.x, target.pos.z - at.z) <= (st === 'hold' ? 12 : 14);
  }
  if (st === 'hold') return false;
  return hd(u, target) <= effRange(u, target) || (t.obj && Math.hypot(target.pos.x - t.obj.x, target.pos.z - t.obj.z) < 7 && hd(u, target) <= effRange(u, target) + 2);
}
// Trefferchance: Grundwert der Waffe, schlechter auf Distanz, gegen bewegte, kleine oder gedeckte Ziele, besser von oben und gegen große
function hitChance(u, t, key = u.type, range = baseRangeAgainst(u, t)) {
  let a = ACC[key] ?? 0.8; const k = hd(u, t) / Math.max(1, range);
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
    shots.push({ m, from: from.clone(), dir, team: u.team, t: 0, delay: n * (sp.stagger || 0), started: false, vis, dur: sp.bombDrop ? Math.max(1.5, Math.hypot(dist, from.y - t.pos.y - 0.3) / sp.speed) : Math.max(0.15, dist / sp.speed), arc: sp.arc * Math.min(1, dist / 6), off, sp, target: t, dmg: n ? 0 : dmg, trailT: 0, side: Math.random() < 0.5 ? -1 : 1, splash: !n && sp.splash ? { key, per, r: sp.splash } : null });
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
  shots.push({ m, from, dir, team: u.team, t: 0, delay, started: false, vis, dur: Math.max(0.8, dist / sp.speed), arc: sp.arc * Math.min(1, 0.4 + dist / 24), off: new THREE.Vector3(), sp, target: pt, dmg: 0, trailT: 0, splash: { key, per: (w || u.def).dmg * DMG_SCALE, r: sp.splash, ff: true } });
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
    const support = rushGround && defensiveFlak(u, cards.state()?.teams[u.team]?.stance);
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
    if (cardMode && !support && tgt && rushPursuitAllowed(u, tgt) && u.attack && tgt !== u.attack && !d.bombs && counterTier(u, tgt) > counterTier(u, u.attack)) {
      u.attack = tgt; u.repath = 0; // im Rush auch die Verfolgung auf den besseren Konter umstellen
    }
    if (u.attack && stowed(u.attack)) u.attack = null;
    if (d.shell) { u.cdB = (u.cdB ?? 0) - dt; artyStep(u, foes, d.shell); }
    if (d.arty) artyStep(u, foes); else if (tgt && u.cd <= 0 && (d.dom !== 'air' || u.state === 'fly') && u.built >= 1 && !u.upTo && !u.off && !(u.type === 'sub' && (u.sup < SUPPLY.sub.shot || (u.diveK ?? 0) > 0.1)) && !(d.bombs && ((u.ammo ?? d.bombs) < 1 || hd(u, tgt) > 1.6))) fire(u, tgt); // Bomben erst fast senkrecht über dem Ziel
    if (d.aux && u.built >= 1 && !u.off) { // Zweitwaffe (Flak am Hauptquartier)
      u.cd2 = (u.cd2 ?? 0) - dt;
      let best = null, bs = Infinity, bt = -1;
      for (const f of foes) if (f.alive && !stowed(f) && d.aux.hits.includes(f.def.dom) && !submerged(f) && seenBy(u, f)) {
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
        u.marchK = rushGround ? rushMarchFactor(u, foes, ownHq, tgt) : 1;
        const sp = SUPPLY[u.type], dry = sp && u.sup <= 0, step = Math.min(dist, d.speed * dt * Math.max(u.marchK, buff(u.team, 'speed') ? 1.5 : 1) * (u.starved ? 0.3 : 1) * (u.dive ? SUB_DIVE_SPEED : 1) * (dry ? (d.dom === 'sea' ? 0.3 : 0.4) : 1) * (inForest ? FOREST_VEHICLE_SPEED : 1) * roadSpeed); if (sp && !demo) u.sup = Math.max(0, u.sup - sp.move * dt); u.pos.x += dx / dist * step; u.pos.z += dz / dist * step; u.moving = true;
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
    for (const [u, sx] of [[a, -wa], [b, 1 - wa]]) { if (!u.def.speed || !sx) continue; const from = tileAt(u.pos.x, u.pos.z), to = tileAt(u.pos.x + px * sx, u.pos.z + pz * sx); if (to === from || stepOk(u, from, to)) { u.pos.x += px * sx; u.pos.z += pz * sx; } }
  }
  for (const u of units) {
    if (!u.alive) continue;
    if (u.state === 'cargo') continue;
    if (u.sandbags) { u.stillT = u.moving ? 0 : (u.stillT || 0) + dt; if ((u.digT = (u.digT || 0) - dt) <= 0) { u.digT = 1; u.noDig = underEnemyBase(u); } u.sandbags.visible = entrenched(u); }
    if (u.def.dom === 'ground') { const ty = surfAt(u.pos.x, u.pos.z); u.pos.y += (ty - u.pos.y) * Math.min(1, dt * 12); u.g.position.copy(u.pos); if (u.type === 'soldier' && u.moving) u.g.position.y += Math.abs(Math.sin(time * 12)) * 0.05; }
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
        v.lastBy = s.team; v.hp -= defenseDamage(v) * s.splash.per * (MULT[s.splash.key]?.[v.type] ?? 1) * (ff ? Math.max(0.25, 1 - dd / s.splash.r * 0.75) : 0.5); v.hitAt = simTime; updateMembers(v); if (v.hp <= 0) kill(v); }
        if (ff && s.m.visible) { boom(to, s.sp.boom, false); sfxHit(to, true); }
        if (ff) for (const [cid, c] of Object.entries(controllers)) if (!allied(cid, s.team)) c.noteShell(to.x, to.z, s.dir.x, s.dir.z);
        if (!demo) damageBridges(to.x, to.z, s.splash.r, s.splash.per * (ff ? 1 : 0.5)); }
      if (!s.dmg || submerged(s.target)) { if (!s.sp.bombDrop && s.m.visible && s.target.alive) { impactFx(s.sp, to, onWater); if (s.sp.missBoom) boom(to, s.sp.missBoom, false); } continue; } // Rakete daneben: kleine Explosion // abgetaucht, bevor das Geschoss ankam
      if (s.target.alive) { if (!rushProtected(s.target) && !(demo && s.target.def.building)) { s.target.lastBy = s.team; s.target.hp -= s.dmg * defenseDamage(s.target); s.target.hitAt = simTime; updateMembers(s.target); } if (!s.sp.bombDrop && visibleAt(to)) { boom(to, s.sp.boom, false); impactFx(s.sp, to, onWater); sfxHit(to, s.target.def.veh || s.target.def.dom !== 'ground' || s.target.def.building); } if (s.target.hp <= 0) kill(s.target); } }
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
const MOD_GLYPH = { cover: ['#####', '# # #', '# # #', ' ### ', '  #  '], march: [' # # ', '  # #', '   ##', '  # #', ' # # '], high: ['  #  ', ' ### ', '#####', '  #  ', '  #  '], low: ['  #  ', '  #  ', '#####', ' ### ', '  #  '], wood: [' ### ', '#####', '#####', ' ### ', '  #  '],
  dug: ['#####', '#####', '#####', ' ### ', '  #  '], nodig: ['#####', '#   #', '#   #', ' # # ', '  #  '], dry: ['  #  ', ' # # ', '#   #', '#   #', ' ### '],
  eye: ['     ', ' ### ', '# # #', ' ### ', '     '], hid: ['     ', '#   #', ' ### ', ' # # ', '     '], dive: ['# # #', ' # # ', '     ', '# # #', ' # # '] };
function modsOf(u) {
  const m = []; if (!u.alive || u.def.building || stowed(u)) return m;
  if (cardMode && allied(u.team, ME)) {
    const v = rushIndicatorState(u, simTime, defensiveFlak(u, cards.state()?.teams[u.team]?.stance));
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
  if (type === 'yard' && !nearSea(x, z)) return 'Die Werft muss an die Küste';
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
function placeBuilding(team, type, x, z) { if (!demo) { const s = stT(team); s.bldN++; s.builtV += TYPES[type].cost; } levelTerrain(x, z); const b = spawn(type, team, x, z, 0); b.built = 0; b.g.scale.y = 0.15; if (!allied(team, ME)) b.g.visible = false; return b; }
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
  const p = def.dom === 'air' ? [b.pos.x, b.pos.z] : freeSpot(b.pos.x, b.pos.z + (def.dom === 'ground' ? 2 : 0), type, def.dom === 'sea' ? 12 : 8, false);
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
    for (const u of units) trackRushIndicators(u, simTime, defensiveFlak(u, teams?.[u.team]?.stance));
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
    g.rotation.x = a[3] + angDiff(a[3], b[3]) * f; g.rotation.y = a[4] + angDiff(a[4], b[4]) * f; g.rotation.z = a[5] + angDiff(a[5], b[5]) * f;
    if (u.tur) u.tur.rotation.y = a[6] + angDiff(a[6], b[6]) * f; if (u.tur2) u.tur2.rotation.y = a[7] + angDiff(a[7], b[7]) * f; }
  for (const s of shots) if (s.started && !s.done && !(s.delay > 0)) placeShot(s, Math.min(1, s.t + f * SIM_DT / s.dur));
  renderAirStrikes(simTime - (1 - f) * SIM_DT);
}
// Effekte pro Bild: dt = Spielzeit (0 in der Pause), realDt = echte Zeit (Wegmarken laufen auch in der Pause aus)
function updateFx(dt, realDt) {
  for (const b of booms) {
    b.t += (b.marker ? realDt : dt) / b.dur; const k = Math.min(1, b.t);
    b.m.scale.setScalar(b.size * Math.sin(k * Math.PI * 0.5) * (1 - k * 0.3)); b.m.material.opacity = 1 - k * k;
    if (!b.marker) { b.m.material.color.set(k < 0.3 ? '#ffe066' : k < 0.6 ? '#ff8a3d' : '#5a5550'); b.m.position.y += dt * 0.6; }
    if (b.t >= 1) { scene.remove(b.m); if (!b.marker) b.m.geometry.dispose(); b.m.material.dispose(); b.done = true; }
  }
  booms = booms.filter(b => !b.done);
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
function fieldPlan(team,kind,a,b=a){
  const cfg=FIELD_CARDS[kind];if(!cfg||!a||!b||!fieldAvailable(team,kind))return null;
  const sea=kind==='seamines',trap=kind==='trapline',side=players[team]?.side,eyes=teamEyes(side),omni=memories[side]?.omni;
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);if(!Number.isFinite(len))return null;
  const scale=Math.min(1,cfg.length/(len||1)),steps=Math.max(1,Math.ceil(len*scale/(trap?.25:cfg.spacing))),ks=[];
  for(let i=0;i<=steps;i++){const t=i/steps*scale,k=tileAt(a.x+dx*t,a.z+dz*t);if(!ks.includes(k))ks.push(k);}
  if(ks.length>cfg.max)ks.length=cfg.max;
  const count=trap?teamCount(traps,team):mines.filter(m=>!m.dead&&m.team===team&&!!m.sea===sea).length,cap=trap?PION.trapMax:sea?PION.seaMineMax:PION.mineMax;
  if(count+ks.length>cap)return null;
  for(const k of ks){
    if(k<0||WALL[k]||BLOCK[k]||BRIDGE[k]||TRAP[k]||WRECK[k]||(sea?TH[k]>=0||WD[k]<2||WD[k]===255:TH[k]<=0)||trap&&FOREST[k])return null;
    const [x,z]=tileXZ(k);
    if(!omni&&!eyes.some(e=>Math.hypot(e.pos.x-x,e.pos.z-z)<=e.range))return null;
    if(derricks.some(d=>Math.hypot(d.pos.x-x,d.pos.z-z)<1.5)||units.some(u=>u.alive&&!stowed(u)&&u.def.dom!=='air'&&Math.hypot(u.pos.x-x,u.pos.z-z)<u.def.r+.65))return null;
    if(!trap&&mines.some(m=>m.team===team&&!!m.sea===sea&&tileAt(m.x,m.z)===k))return null;
  }
  return ks;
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
function renderAirStrikes(time) {
  for (const run of airRuns) {
    let g = airMeshes.get(run);
    if (!g) {
      g = (run.kind === 'scout' ? MODELS.drone(run.team) : MODELS.bomber(run.team)).g; g.scale.setScalar(run.kind === 'scout' ? 1.5 : dropPayload(run.kind) ? 1.6 : 1.35);
      g.rotation.y = Math.atan2(run.dx, run.dz); markAirFog(g);scene.add(g); airMeshes.set(run, g);
    }
    const p = airRunPosition(run,time);
    g.position.set(p.x, run.kind === 'scout' ? TYPES.drone.alt : AIR_STRIKE_ALT, p.z);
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
const cards = createCardMode({ played: (team, r) => cardPlayed(team, r), used: (team, id) => { if (!allied(team, ME)) toast(`Gegner setzt ${CARDS[id].name} ein`); }, units: () => units, derricks: () => derricks, spawn, freeSpot, goalTiles, findPath: (u, x, z) => findPath(u, x, z), startTakeoff, canHit, allied, stowed, hangarFree,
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
// Stapel = Anzahl je Karte. Start: Einheiten 2×, Befehle/Haltungen 1×. Neue Kopien sind nach Seltenheit begrenzt.
const startDeck = () => Object.fromEntries(CARD_START.map(id => [id, CARDS[id].units ? 2 : 1]));
career.deck ??= startDeck(); career.ai ??= startDeck();
career.pity ??= {}; career.aiPity ??= {}; career.rewardQueue ??= [];
career.deckSettings ??= { mode: 'simple', priorities: {}, counts: {} };
career.recentCards ??= []; // Karten aus dem zuletzt übernommenen Booster
const RARITIES = { common: 'Gewöhnlich', rare: 'Selten', epic: 'Episch', legendary: 'Legendär' };
const cardCap = deckCardCap;
const expand = deck => Object.entries(deck).flatMap(([id, n]) => CARDS[id] ? Array(n).fill(id) : []);
const saveCareer = () => { if(labBattleState)return; try { localStorage.setItem(CAREER_KEY, JSON.stringify(career)); } catch {} };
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
  const token = ++ratingAnimation;
  if (!animated) { if (win) uiSfx('ratingStar' + Math.ceil(stars)); return; }
  const nodes = [...el.querySelectorAll('.ratingStar')], counter = el.querySelector('.ratingScore b'), startAt = performance.now();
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
    if (!finish && elapsed < 3500) schedule();
    else end.classList.remove('rush-reveal');
  }
  schedule();
}
function cardEnd(win) {
  const result = rushRating(win); renderRushRating(result);
  career.games++; lastPack = null; // Anzeige des letzten Boosters gehört nur zum abgeschlossenen Sieg
  if (win) { career.wins++; if (packOffer()) career.rewardQueue.push({ wins: career.wins, stars: result.stars }); else career.offer = packFor(career.deck, career.pity, career.wins, result.stars); aiBooster(); } // nur Siege werden belohnt
  saveCareer(); renderReward();
  if (win && result.stars > 1 && career.rewardQueue.length) $('endRating').querySelector('.ratingDetails').insertAdjacentHTML('beforeend', `<div class="ratingBonus"><b>Bonus für diesen Sieg</b><span>${bonusText(result.stars)}</span></div>`);
  // Rush-Ende: Leistungswertung, Belohnung und nächste Stufe
  $('end').classList.add('rush'); $('endSub').textContent = `Dauer ${fmtT(simTime)}`;
  $('again').innerHTML = `${win ? 'Nächste Stufe' : 'Nochmal'}<small style="display:block;font-size:12px;opacity:.8">Stufe ${career.wins + 1}</small>`; $('again').classList.add('primary'); $('endShare').classList.remove('primary');
}
function aiBooster() { const o = packFor(career.ai, career.aiPity, career.wins); if (!o) return; for (const p of o.pack) career.ai[p.id] = p.kind === 'new' ? 1 : Math.min(cardCap(p.id), (career.ai[p.id] || 0) + 1); }
// alte Belohnung (Wahl aus „fresh“/„known“) in einen Booster umwandeln
function packOffer() { const o = career.offer; if (!o) return null; if (Array.isArray(o)) { career.offer = null; return null; } if (!o.pack) { const pack = [...(o.known || []).filter(id => (career.deck[id] || 0) < cardCap(id)).map(id => ({ id, kind: 'more' })), ...(o.fresh ? [{ id: o.fresh[0], kind: 'new' }] : [])]; career.offer = pack.length ? { pack } : null; saveCareer(); } return career.offer; }
let lastPack = null; // zuletzt geöffneter Booster (für die Anzeige im Endfenster)
const packLabel = p => p.kind === 'new' ? 'neu' : `×${career.deck[p.id] || 0} → ×${(career.deck[p.id] || 0) + 1}`;
function rewardHtml(showReceived = true) {
  const o = packOffer();
  const button = o ? `<button class="packBtn" data-reward="open"><span class="pbIco"><img src="${symbol('rushTank')}" alt=""></span><span><b>Booster öffnen</b><small>${o.pack.length} Karten${o.pack.some(p => p.kind === 'new') ? ' · ' + o.pack.filter(p=>p.kind==='new').length + ' davon neu' : ''}${career.rewardQueue.length ? ' · ' + career.rewardQueue.length + ' weitere Booster warten' : ''}</small>${(o.stars || 1) > 1 ? '<small class="rewardBonus">' + bonusText(o.stars) + '</small>' : ''}</span></button>` : '';
  const received = showReceived && lastPack ? `<b class="rt">Neu in deiner Sammlung:</b><div class="rgrid rgot">${lastPack.map(p => cardTile(p.id, '', false, p.label, true)).join('')}</div>` : '';
  return button + received;
}
function renderReward() { const el = $('endReward'); el.hidden = !cardMode; if (!cardMode) return; el.innerHTML = (stats.win ? rewardHtml() : '') || `<span class="rt">Keine Belohnung – gewinne, um deine Sammlung auszubauen.</span>`; el.insertAdjacentHTML('beforeend', `<span class="rt rinfo">Stufe ${career.wins + 1} · Deck ${activeDeckSize()} Karten</span>`); }
function takeReward(key) {
  if (key !== 'open') return; const o = packOffer(); if (!o) return;
  openPack({ pack: o.pack.map(p => ({ ...p, rarity: CARDS[p.id].rarity, label: packLabel(p) })), tile: (id, label) => cardTile(id, '', false, label, true), detail: id => cardDetail(id).split('\n').slice(1).join('\n'), packImg: symbol('rushTank'), sfx: uiSfx, effects: params.graphics,
    onDone: action => {
      const got = [];
      o.pack.forEach(p => { const label = packLabel(p); if (p.kind === 'new') career.deck[p.id] = Math.max(1, career.deck[p.id] || 0); else if ((career.deck[p.id] || 0) < cardCap(p.id)) career.deck[p.id]++; else return; got.push({ id: p.id, label }); });
      career.offer = null; while (!career.offer && career.rewardQueue.length) { const q = career.rewardQueue.shift(); career.offer = packFor(career.deck, career.pity, typeof q === 'number' ? q : q.wins, typeof q === 'number' ? 1 : q.stars); } lastPack = got; career.recentCards = got.map(p => p.id); saveCareer(); refreshReward(); renderRushTitle();
      if (action === 'deck') openDeck();
    } });
}
function refreshReward() { renderReward(); if (!$('gallery').hidden) renderGallery(); }
document.addEventListener('click', e => { const b = e.target.closest?.('[data-reward]'); if (b && !b.disabled) takeReward(b.dataset.reward); });
// Ausführlicher Kartentext für Tooltip (Maus) bzw. langes Drücken (Touch): erste Zeile = Titel, Rest = Erklärung
const cardActiveLimit = c => c.build ? RUSH_ACTIVE_LIMITS[c.build] : c.units?.length === 1 ? RUSH_ACTIVE_LIMITS[c.units[0][0]] : null;
function cardDetail(id) {
  const c = CARDS[id]; let t = c.desc || c.info;
  if (c.units) t = c.units.map(([ty, n]) => { const d = TYPES[ty]; return `${n}× ${d.name}: ${d.info}. Leben ${d.hp}, Reichweite ${d.range}${d.rangeAir ? ' / Luft ' + d.rangeAir : ''}, Tempo ${d.speed}.`; }).join(' ') + (c.units.some(([ty]) => TYPES[ty].dom === 'sea') ? ' Kommt an der eigenen Werft ins Wasser.' : TYPES[c.units[0][0]].dom === 'air' ? ' Startet vom eigenen Flugplatz.' : ' Kommt an der eigenen Basis.');
  if (c.build === 'supplypost') t = c.desc;
  else if (c.build) t = `${TYPES[c.build].name}: ${TYPES[c.build].info}. Wird am vordersten eigenen Bohrturm gebaut (normale Bauzeit).`;
  const limit = cardActiveLimit(c);
  if (limit) t += c.build === 'supplypost' ? ' Maximal 1 aktiver Stützpunkt; ein Neubau ersetzt den bisherigen nach Fertigstellung.' : ` Maximal ${limit} gleichzeitig im Einsatz. Alle lebenden Einheiten zählen, auch geparkte Flugzeuge. Bei erreichtem Limit wird die Karte nicht gezogen.`;
  return `${c.name}\n${RARITIES[c.rarity]} · ${t}${c.slow ? ` Nächste Hand: ${Math.round((c.slow - 1) * 100)} % längere Grundwartezeit.` : ''}`;
}
const cardIcon = c => c.units ? c.units[0][0] : c.icon || c.build || 'pioneer';
// Pixel-Symbole für Befehls-, Einsatz- und Haltungskarten (statt Einheitenbildern): 16×16 aus Grundformen, automatisch dunkel umrandet
const SYMS = {}, SYMBOL = {trapline:'trapline',minefield:'minefield',seamines:'seamines', gather: 'flag', assault: 'up', hold: 'wall', retreat: 'down', scout: 'eye', aim: 'target', reach: 'binoc', rush: 'bolt', armor: 'shield', rapid: 'ammo', smoke: 'cloud', medic: 'cross', heal: 'heart', barrage: 'blast', jam: 'jam', morale: 'star', advance: 'go', napalm: 'fire', bombrun: 'bomb', airdrop: 'chute', tankdrop: 'chuteTank', airassault: 'chuteInf', aadrop: 'chuteAA', airbridge: 'chuteMix' };
function symbol(name) {
  if (SYMS[name] !== undefined) return SYMS[name];
  const G = name === 'rushTank' ? 32 : 16, px = Array.from({ length: G * G }, () => null), set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < G && y < G) px[y * G + x] = c; };
  const each = (f, c) => { for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (f(x + 0.5, y + 0.5)) px[y * G + x] = c; };
  const disc = (cx, cy, r, c) => each((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, c), rect = (x0, y0, w, h, c) => each((x, y) => x > x0 && x < x0 + w && y > y0 && y < y0 + h, c);
  const ring = (cx, cy, r, w, c) => each((x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) <= w / 2, c);
  const line = (x0, y0, x1, y1, c, w = 1) => each((x, y) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2; }, c);
  const poly = (pts, c) => each((x, y) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }, c);
  const Y = '#ffe14d', O = '#ff8f3a', R = '#e8453c', W = '#f2f4f7', S = '#9aa6b5', D = '#4a5566', B = '#5b9dff', C = '#8fe0ff', N = '#b87a45', L = '#d8dde4';
  switch (name) {
    case 'flag': rect(2.5, 1.5, 1.5, 13, S); poly([[4, 2], [14, 2], [11.5, 5], [14, 8], [4, 8]], Y); rect(0.5, 13.5, 6, 2, D); break;
    case 'up': line(2.5, 8, 8, 2.5, R, 2.4); line(8, 2.5, 13.5, 8, R, 2.4); line(2.5, 14, 8, 8.5, R, 2.4); line(8, 8.5, 13.5, 14, R, 2.4); break;
    case 'down': line(2.5, 2, 8, 7.5, B, 2.4); line(8, 7.5, 13.5, 2, B, 2.4); line(2.5, 8, 8, 13.5, B, 2.4); line(8, 13.5, 13.5, 8, B, 2.4); break;
    case 'go': line(2, 8, 13, 8, Y, 2.4); poly([[9, 3], [15, 8], [9, 13]], Y); break;
    case 'trapline': for(const x of [4,12]){line(x-3,4,x+3,12,D,3);line(x+3,4,x-3,12,S,2);}break;
    case 'minefield': case 'seamines': for(const [x,y] of [[4,5],[12,5],[8,12]]){disc(x,y,3,D);disc(x,y,2,name==='seamines'?'#6ac3df':'#9eaf68');rect(x-1,y-3,2,2,S);}break;
    case 'wall': rect(0.5, 5.5, 15, 9, N); for (const y of [8, 11]) rect(0.5, y - 1, 15, 1, '#7a4f2c'); for (const [x, y0] of [[5, 5.5], [11, 5.5], [2, 8], [8, 8], [14, 8], [5, 11], [11, 11]]) rect(x - 1, y0, 1, 2.6, '#7a4f2c'); rect(0.5, 5, 15, 1.2, '#d49a62'); break;
    case 'shield': poly([[2, 2], [14, 2], [14, 8], [8, 14.5], [2, 8]], S); poly([[8, 3], [13, 3], [13, 8], [8, 13]], L); break;
    case 'target': ring(8, 8, 5.6, 1.6, R); ring(8, 8, 2.6, 1.3, R); rect(7.3, 0.5, 1.4, 4, W); rect(7.3, 11.5, 1.4, 4, W); rect(0.5, 7.3, 4, 1.4, W); rect(11.5, 7.3, 4, 1.4, W); break;
    case 'binoc': rect(2.5, 3.5, 4, 6, D); rect(9.5, 3.5, 4, 6, D); rect(6, 5.5, 4, 2.5, S); disc(4.5, 11, 3.2, D); disc(11.5, 11, 3.2, D); disc(4.5, 11, 1.7, C); disc(11.5, 11, 1.7, C); break;
    // Rush-Logo: zwei aufeinandertreffende Frontlinien aus dem freigegebenen Entwurf Nr. 2.
    case 'rushTank': {
      const arrow = (mirror, light, dark) => {
        const X = x => mirror ? 31-x : x;
        // Zwei gestaffelte Winkel mit klarer Trennung und transparentem Hintergrund.
        for(let y=2;y<30;y++){
          const d=Math.min(y-2,29-y), outer=Math.floor(d*.86);
          for(let x=1+outer;x<=Math.min(14,6+outer);x++)
            set(X(x),y,light);
        }
        for(let y=10;y<22;y++){
          const d=Math.min(y-10,21-y), outer=Math.floor(d*.86);
          for(let x=1+outer;x<=Math.min(10,5+outer);x++)
            set(X(x),y,dark);
        }
      };
      arrow(false,'#1899f5','#0875d1');
      arrow(true,'#ff7418','#e95b08');
      break;
    }
    case 'bolt': poly([[10, 0.5], [3, 9], [7.5, 9], [5, 15.5], [13, 6], [8.5, 6]], Y); break;
    case 'ammo': for (const x of [3, 8, 13]) { rect(x - 1.7, 6, 3.4, 8.5, '#d9a441'); disc(x, 6, 1.7, O); rect(x - 1.7, 12.5, 3.4, 2, '#a8772c'); } break;
    case 'cloud': disc(4.5, 9.5, 3.2, L); disc(8, 7, 4.3, L); disc(11.8, 9, 3.4, L); rect(1.3, 9.5, 13.9, 3.6, L); rect(1.3, 12, 13.9, 1.4, S); disc(6.5, 5.8, 1.2, W); break;
    case 'cross': disc(8, 8, 7, W); rect(6, 2.5, 4, 11, R); rect(2.5, 6, 11, 4, R); break;
    case 'heart': disc(5, 6, 3.4, R); disc(11, 6, 3.4, R); poly([[1.7, 7], [14.3, 7], [8, 14.5]], R); disc(4.5, 5, 1, '#ff9b92'); break;
    case 'blast': for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.2; line(8, 8, 8 + Math.cos(a) * 7.2, 8 + Math.sin(a) * 7.2, O, 2.2); } disc(8, 8, 4, O); disc(8, 8, 2.6, Y); break;
    case 'jam': rect(7.3, 6, 1.4, 8.5, S); rect(4.5, 13.5, 7, 2, D); disc(8, 5.5, 1.5, W); ring(8, 5.5, 4, 1.1, C); line(1.5, 14.5, 14.5, 1.5, R, 2); break;
    case 'eye': each((x, y) => (x - 8) ** 2 / 50 + (y - 8) ** 2 / 14 < 1, W); disc(8, 8, 3, B); disc(8, 8, 1.4, '#141824'); set(9, 7, W); break;
    case 'base': rect(1.5, 8, 13, 6.5, S); poly([[0.5, 8.5], [8, 3.5], [15.5, 8.5]], B); rect(6.5, 10.5, 3, 4, D); rect(2.5, 10, 2.5, 2, C); rect(11, 10, 2.5, 2, C); rect(7.4, 0.5, 1.2, 4, D); poly([[8.6, 0.5], [13, 1.6], [8.6, 2.8]], R); break;
    case 'cards': poly([[2, 5], [8, 3.5], [10.5, 13], [4.5, 14.5]], L); poly([[6, 2.5], [12.5, 2.5], [12.5, 12.5], [6, 12.5]], W); rect(7.5, 4, 3.5, 3.5, B); rect(7.5, 8.5, 3.5, 1, S); rect(7.5, 10.2, 2.5, 1, S); break;
    case 'fire': poly([[8, 0.5], [12.5, 7], [13, 11], [10.5, 15], [5.5, 15], [3, 11], [4, 6.5], [6, 8.5]], O); poly([[8.5, 5.5], [11, 10], [10, 14], [6.5, 14], [5.5, 11], [7, 9]], Y); rect(1, 14.4, 14, 1.2, R); break;
    case 'bomb': poly([[8, 1], [10.5, 4], [10.5, 11], [8, 14], [5.5, 11], [5.5, 4]], D); poly([[5.5, 1], [10.5, 1], [9.5, 3], [6.5, 3]], S); rect(5.5, 6.5, 5, 1.2, Y); line(8, 14, 8, 15.5, O, 1.2); disc(8, 15.2, 0.9, Y); break;
    case 'chute': case 'chuteTank': case 'chuteInf': case 'chuteAA': case 'chuteMix':
      each((x, y) => y < 8 && (x - 8) ** 2 / 49 + (y - 8) ** 2 / 36 < 1 && y > 1.5, name === 'chuteAA' ? C : name === 'chuteMix' ? Y : W);
      for (const x of [3, 8, 13]) line(x, 7.5, 8, 12, S, 0.9);
      if (name === 'chuteTank' || name === 'chuteAA') { rect(3, 12, 10, 3, N); rect(5, 10, 6, 3, B); line(8, 11, name === 'chuteAA' ? 12 : 14, name === 'chuteAA' ? 9 : 11, S, 1.5); }
      else if (name === 'chuteInf' || name === 'chuteMix') { rect(3, 11, 4, 4, B); rect(9, 11, 4, 4, name === 'chuteMix' ? Y : O); }
      else rect(6.5, 11.5, 3, 4, B);
      break;
    case 'star': { const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.2 : 7.6; pts.push([8 + Math.cos(a) * r, 8.4 + Math.sin(a) * r]); } poly(pts, Y); break; }
  }
  const K = '#141824', out = px.slice(); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (name !== 'rushTank' && !px[y * G + x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < G && y + dy < G && px[(y + dy) * G + x + dx] && px[(y + dy) * G + x + dx] !== K)) out[y * G + x] = K;
  try { const cv = document.createElement('canvas'), sc = 4; cv.width = cv.height = G * sc; const ctx = cv.getContext('2d'); for (let i = 0; i < out.length; i++) if (out[i]) { ctx.fillStyle = out[i]; ctx.fillRect((i % G) * sc, ((i / G) | 0) * sc, sc, sc); } SYMS[name] = cv.toDataURL(); } catch (_) { SYMS[name] = ''; }
  return SYMS[name];
}
const cardImg = c => { const id = Object.keys(CARDS).find(k => CARDS[k] === c), sy = SYMBOL[id]; return sy && !c.units && !c.build ? symbol(sy) : thumb(cardIcon(c)); };
function cardTile(id, attr = '', locked = false, count = null, asDiv = false, recent = false) { const c = CARDS[id], n = c.units ? c.units.reduce((a, [, k]) => a + k, 0) : 0;
  const limit = cardActiveLimit(c);
  const inner = `${locked ? '<span class="galLockedBadge">Gesperrt</span>' : recent ? '<span class="galNewBadge">Neu</span>' : ''}${count != null && !c.stance ? `<span class="cnt${!count && !locked ? ' new' : ''}">${locked ? '×0' : typeof count === 'string' ? count : count ? '×' + count : 'neu'}</span>` : ''}<span class="ci"><img src="${cardImg(c)}" alt=""><b>${(n > 1 ? n + '× ' : '') + c.name}</b><small>${c.info}</small><span class="rarity-label">${RARITIES[c.rarity]}</span>${limit ? `<span class="cardLimit">Max. ${limit} aktiv</span>` : ''}</span>`, cls = `card rarity-${c.rarity}${locked ? ' locked' : ''}${isOrderCard(c) ? ' order' : ''}`;
  const tip = ` data-tip="${(cardDetail(id) + (locked ? ' Noch nicht freigeschaltet – gewinne, um diese Karte zu sammeln.' : '')).replace(/"/g, '&quot;')}"`;
  return attr && !asDiv ? `<button class="${cls}" ${attr}${tip}>${inner}</button>` : asDiv ? `<div class="${cls}" ${attr}${tip}>${inner}</div>` : `<div class="${cls}"${tip}>${inner}</div>`; } // Sammlung: div statt button (Safari rechnet Flex-Inhalt in Buttons falsch)
const isOrderCard = c => !!(c.stance || c.op || c.buff || c.heal); // Befehle, Einsätze, Haltungen (blauer Rahmen) – sonst Truppen/Stellungen
let galTab = 'troops', galRarity = 'all', galOwned = 'all', galView = 'collection', deckDraft = null;
const galPrefs = {collection:{tab:'troops',rarity:'all',owned:'all'},deck:{tab:'troops',rarity:'all',owned:'all'}};
const PRIORITIES = { preferred: 'Bevorzugt', normal: 'Normal', rare: 'Selten', off: 'Deaktiviert' };
const cloneDeckSettings = s => ({mode:s.mode||'simple',priorities:{...s.priorities},counts:{...s.counts}});
const copySettings = () => cloneDeckSettings(career.deckDraft || career.deckSettings);
const deckStage = () => career.wins + 1;
const prioritySelect = (id, settings) => {
  const p=settings.priorities[id]||'normal';
  return `<select data-deck-priority="${id}" data-priority="${p}" aria-label="Priorität für ${CARDS[id].name}">${Object.entries(PRIORITIES).map(([v,label])=>`<option value="${v}"${p===v?' selected':''}>${label}</option>`).join('')}</select>`;
};
// Jede gültige Änderung ist sofort aktiv. Ungültige Zwischenstände werden separat
// gespeichert, damit man auch bei Mindest-/Maximalgröße mehrere Karten tauschen kann.
function applyDeckDraft() {
  const stats=deckStats(resolveDeck(career.deck,deckDraft,deckStage()),deckStage());
  if(stats.errors.length)career.deckDraft=cloneDeckSettings(deckDraft);
  else {career.deckSettings=cloneDeckSettings(deckDraft);delete career.deckDraft;}
  saveCareer();renderRushTitle();renderReward();renderGallery();
}
function switchGallery(view,id=null) {
  galPrefs[galView]={tab:galTab,rarity:galRarity,owned:galOwned};
  galView=view;const pref=galPrefs[view];
  galTab=id?(isOrderCard(CARDS[id])?'orders':'troops'):pref.tab;
  galRarity=id?'all':pref.rarity;galOwned=pref.owned;
  deckDraft=view==='deck'?copySettings():null;
  $('gallery').hidden=false;$('galGrid').scrollTop=0;
  if(view==='deck'&&career.deckDraft&&!deckStats(resolveDeck(career.deck,deckDraft,deckStage()),deckStage()).errors.length)applyDeckDraft();
  else renderGallery();
  if(id)$('galGrid').querySelector(`[data-deck-id="${id}"]`)?.scrollIntoView({block:'nearest'});
}
function openDeck(id=null){switchGallery('deck',id);}
function openCollection(){switchGallery('collection');}
function renderGallery() {
  const editing=galView==='deck',settings=editing?deckDraft:career.deckSettings;
  $('gallery').dataset.view=galView;
  $('deckControls').hidden=!editing;$('galOwned').hidden=editing;
  $('galRarity').value=galRarity;$('galOwned').value=galOwned;
  for(const b of document.querySelectorAll('#galView button'))b.setAttribute('aria-selected',b.dataset.view===galView);
  for(const b of document.querySelectorAll('#deckMode button'))b.setAttribute('aria-selected',b.dataset.mode===settings.mode);
  for(const b of document.querySelectorAll('#galTabs button'))b.setAttribute('aria-selected',b.dataset.tab===galTab);
  const ids=[...CARD_START,...CARD_UNLOCKS],have=id=>!!career.deck[id],ownedCount=ids.filter(have).length;
  const deck=resolveDeck(career.deck,settings,deckStage()),stats=deckStats(deck,deckStage());
  $('galCount').textContent=`Stufe ${deckStage()} · ${ownedCount} von ${ids.length} entdeckt`;
  $('galCollectionTab').textContent=`${ownedCount}/${ids.length}`;
  $('galDeckTab').textContent=`${editing?stats.total:activeDeckSize()}/${stats.max}`;
  $('deckCapacity').textContent=`${stats.total} / ${stats.max} Karten`;
  $('deckUnitCount').textContent=`${stats.troops} Einheiten · ${stats.total-stats.troops} übrige`;
  $('deckMeterFill').style.width=Math.min(100,stats.total/stats.max*100)+'%';
  $('deckMeterFill').classList.toggle('invalid',!!stats.errors.length);
  $('deckStatus').textContent=stats.errors.length?`${stats.errors.join(' · ')}. Letztes gültiges Deck bleibt aktiv.`:settings.mode==='manual'?'✓ Automatisch gespeichert · Exemplare direkt wählen':'✓ Automatisch gespeichert · Priorität je Karte wählen';
  $('deckStatus').classList.toggle('invalid',!!stats.errors.length);
  $('deckRevert').hidden=!stats.errors.length;
  $('deckReset').hidden=settings.mode==='simple'&&!Object.values(settings.priorities||{}).some(p=>p!=='normal');
  const category=id=>isOrderCard(CARDS[id])?'orders':'troops';
  for(const [tab,el] of [['troops','galTroopCount'],['orders','galOrderCount']]){
    const list=ids.filter(id=>category(id)===tab);
    $(el).textContent=editing?list.reduce((n,id)=>n+(deck[id]||0),0):list.filter(have).length+'/'+list.length;
  }
  const all=ids.filter(id=>category(id)===galTab&&(galRarity==='all'||CARDS[id].rarity===galRarity));
  const recent=new Set(career.recentCards);
  const visible=all.filter(id=>editing?have(id):galOwned==='all'||(galOwned==='owned'&&have(id))||(galOwned==='locked'&&!have(id))||(galOwned==='new'&&have(id)&&recent.has(id)));
  $('galReward').innerHTML=editing?'':rewardHtml(false);
  const grid=$('galGrid'),scroll=grid.scrollTop;
  grid.classList.toggle('deckEditing',editing);
  grid.innerHTML=visible.map(id=>{
    const owned=career.deck[id]||0,count=deck[id]||0,c=CARDS[id];
    const tile=cardTile(id,'',!owned,owned,false,owned&&recent.has(id));
    if(!owned)return tile;
    if(c.stance)return `<div class="deckItem stanceItem" data-deck-id="${id}">${tile}<small class="deckNote">Haltung · immer verfügbar</small></div>`;
    const control=!editing?`<button class="deckEditOne" data-deck-open="${id}" aria-label="${c.name} im Deck bearbeiten"><span>${count?'×'+count+' im Deck':'Nicht im Deck'}</span><span aria-hidden="true">›</span></button>`:
      settings.mode==='manual'?`<div class="deckStepper"><button data-deck-step="-1" data-id="${id}" aria-label="${c.name} entfernen" ${count===0?'disabled':''}>−</button><b>${count}<small> / ${owned}</small></b><button data-deck-step="1" data-id="${id}" aria-label="${c.name} hinzufügen" ${count>=Math.min(owned,cardCap(id))?'disabled':''}>+</button></div>`:
      `<div class="deckPriority"><span class="deckNote">${count} im Deck</span>${prioritySelect(id,settings)}</div>`;
    return `<div class="deckItem ${editing&&!count?'inactiveCard':''}" data-deck-id="${id}">${tile}${control}</div>`;
  }).join('')||'<div class="galEmpty">Keine Karten für diese Auswahl.</div>';
  grid.scrollTop=scroll;
}
$('tDeck').addEventListener('click',()=>openCollection());
$('galView').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b&&b.dataset.view!==galView)switchGallery(b.dataset.view);});
$('deckMode').addEventListener('click',e=>{
  const b=e.target.closest('[data-mode]');if(!b||!deckDraft||b.dataset.mode===deckDraft.mode)return;
  if(b.dataset.mode==='manual')deckDraft.counts=resolveDeck(career.deck,deckDraft,deckStage());
  deckDraft.mode=b.dataset.mode;applyDeckDraft();
});
$('deckReset').addEventListener('click',()=>{deckDraft={mode:'simple',priorities:{},counts:{}};applyDeckDraft();});
$('deckRevert').addEventListener('click',()=>{deckDraft=cloneDeckSettings(career.deckSettings);applyDeckDraft();});
$('galGrid').addEventListener('click',e=>{
  const open=e.target.closest('[data-deck-open]');if(open){openDeck(open.dataset.deckOpen);return;}
  const b=e.target.closest('[data-deck-step]');if(!b||!deckDraft||b.disabled)return;
  const id=b.dataset.id,count=deckDraft.counts[id]||0;
  deckDraft.counts[id]=Math.max(0,Math.min(career.deck[id],cardCap(id),count+Number(b.dataset.deckStep)));applyDeckDraft();
});
$('galGrid').addEventListener('change',e=>{const b=e.target;if(b.dataset.deckPriority&&deckDraft){deckDraft.priorities[b.dataset.deckPriority]=b.value;applyDeckDraft();}});
$('galRarity').addEventListener('change',e=>{galRarity=e.target.value;$('galGrid').scrollTop=0;renderGallery();});
$('galOwned').addEventListener('change',e=>{galOwned=e.target.value;$('galGrid').scrollTop=0;renderGallery();});
$('galTabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){galTab=b.dataset.tab;$('galGrid').scrollTop=0;renderGallery();}});
$('bGalClose').addEventListener('click',()=>{$('gallery').hidden=true;deckDraft=null;renderRushTitle();});
// laufende Kurzzeit-Befehle mit Restzeit in echten Sekunden (bei der aktuellen Spielgeschwindigkeit), dazu ein laufender Aufklärungsflug
const realSec = gs => Math.ceil(gs / (GAME_SPEED * params.speed));
function cardTimers(ct) {
  const out = Object.entries(ct.buffs).filter(([, t]) => t > simTime).map(([k, t]) => `<span>${BUFF_NAMES[k]} ${realSec(t - simTime)} s</span>`);
  const sc = airRuns.filter(r => r.kind === 'scout' && r.team === ME && r.end > simTime).sort((a,b)=>b.end-a.end)[0]; if (sc) out.push(`<span>Erkunden ${realSec(sc.end - simTime)} s</span>`);
  return out.join('');
}
const BUFF_SYM = { acc: 'target', range: 'binoc', speed: 'bolt', armor: 'shield', rapid: 'ammo' }, SYM_IMG = {};
function symImg(k) { const n = BUFF_SYM[k] || k; if (!(n in SYM_IMG)) { const src = symbol(n); SYM_IMG[n] = null; if (src) { const im = new Image(); im.onload = () => { SYM_IMG[n] = im; }; im.src = src; } } return SYM_IMG[n]; }
function buffFx(g, us) { // welche Befehls-Symbole gerade über dieser Gruppe stehen
  const out = [], shot = us.some(u => simTime - (u.shotT ?? -99) < 1.2), moving = us.some(u => rushIndicatorState(u, simTime, false).moving);
  for (const k of ['acc', 'rapid']) if (shot && cards.buffOn(g.team, k)) out.push(k);
  if (moving && cards.buffOn(g.team, 'speed')) out.push('speed');
  for (const k of ['armor', 'range']) if (cards.buffOn(g.team, k)) out.push(k);
  return out;
}
const BUFF_NAMES = { acc: 'Präzision', range: 'Weitsicht', speed: 'Eilmarsch', armor: 'Panzerung', rapid: 'Schnellfeuer', smoke: 'Nebel', regen: 'Sanitäter' };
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
function resetDefenseUi(){if(params.speed>2){params.speed=1;$('bSpeed').textContent='1×';}defenseBases={};$('labDefenseIntro').hidden=true;document.body.classList.remove('defensemode');$('defensePanel').hidden=$('defenseScore').hidden=$('defenseIntro').hidden=true;$('bPause').disabled=false;$('labGrant').disabled=false;defenseMoveId=null;defenseUiKey='';}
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
  else Object.assign(mapOpts, { baseAccess:seed==null?true:!!mapOpts.baseAccess, size: seed != null ? mapOpts.size : cardMapSize(), format: 2.2, type: 'front', landforms: seed == null ? true : !!mapOpts.landforms, landformStyle: seed == null ? 2 : mapOpts.landformStyle, urbanStyle: seed == null ? 2 : mapOpts.urbanStyle, biome: seed != null ? biomeId(mapOpts.biome) : rushBiome(career.wins + 1), sea: seed != null ? mapOpts.sea : Math.random() < 0.5 ? 1 : -1, split: seed != null ? mapOpts.split : cardSplit(), seed: seed ?? (Math.random() * 1e6) | 0 }); // Revanche: gleiche Karte und Größe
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
  if(!defending)for (const team of ['blue', 'red']) { const hq = units.find(u => u.team === team && u.type === 'hq'), p = hq && cardBuildSpot(team, 'airfield', hq); if (p) { const f = placeBuilding(team, 'airfield', p[0], p[1]); f.built = 1; }
    const y = test?.battle.mission==='defense'?null:hq && cardYardSpot(team, hq); if (y) { const b = placeBuilding(team, 'yard', y[0], y[1]); b.built = 1; } }
  const stage=test?test.battle.stage:career.wins+1;
  const difficulty = rushDifficulty(stage-1);
  cards.start(['blue', 'red'], { blue: test ? test.decks.blue : playerDeck(), red: test ? test.decks.red : aiDeck() }, { red: difficulty.skill }, { islands: isl, scale: mapOpts.size / 84, difficulty, stage, mission:test?.battle.mission??'conquest',seed:mapOpts.seed });
  if (isl) for (const team of ['blue', 'red']) { const hq = units.find(u => u.team === team && u.type === 'hq'); for (let k = 0; k < 2; k++) cards.spawnShip(team, hq); } $('endReward').hidden = true;
  const me = defending?defenseHome(ME):units.find(u => u.team === ME && u.type === 'hq'), foe = defending?defenseHome(defenseEnemy()):units.find(u => u.team !== ME && u.type === 'hq');
  if (me && foe) { const a = Math.atan2(-(foe.pos.x - me.pos.x), -(foe.pos.z - me.pos.z)); yaw = yawTarget = Math.round(a / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4; target.set(me.pos.x, 0, me.pos.z); } // schräg (45°) mit Blick Richtung Gegner
  let zi0 = 0; for (let i = 0; i < ZOOMS.length; i++) if (ZOOMS[i] * ZSCALE * (D + 4) <= innerWidth * 1.15) zi0 = i; setZoom(Math.max(zi0 + 4, 10), true); // deutlich näher als die ganze Kartenbreite (Front im Blick, Rest per Wischen)
  camUserT = 0; if(defenseState())initDefense();else {renderRushScore(cards.state()); renderCards(true);}
  if(!defenseState())toast(`Stufe ${stage} · ${biomeProfile(mapInfo.biome).name}\nKarte ${W} × ${D} · ${derricks.length} Bohrtürme${bridges.length ? ` · ${bridges.length} Brücke${bridges.length > 1 ? 'n' : ''}` : ''}\n${cards.startPts()} Siegpunkte je Seite${isl ? '\nInseln: Transportschiffe setzen über' : ''}`);
  if (!test && !career.tutDone) tutStart();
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
  const need = type === 'carrier' ? 3 : 2, { comp } = seaRegions(need);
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
  return cardBuildSpot(team, 'yard', hq, 16, false, onRoute) || cardBuildSpot(team, 'yard', hq, 40, true, onRoute)
    || cardBuildSpot(team, 'yard', hq, Math.ceil(Math.hypot(W, D)), true, onRoute);
}
// Rush-Gebäude (Werft, Flugplatz) nahe dem HQ, aber nie so, dass sie den Landweg aus der Basis versperren (z. B. auf einem schmalen Strand)
function cardBuildSpot(team, type, hq, R = 16, anyZone = false, allowed = () => true) {
  // hinter das HQ (vom Feind abgewandt) und mit Abstand, damit vorne Platz zum Ausrücken bleibt
  const foe = units.find(u => u.type === 'hq' && u.team !== team), fx = foe ? foe.pos.x - hq.pos.x : 0, fz = foe ? foe.pos.z - hq.pos.z : 0, fn = Math.hypot(fx, fz) || 1;
  const c = []; for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) { const x = tc(ti(hq.pos.x + dx)), z = tc(ti(hq.pos.z + dz)), d = Math.hypot(dx, dz); if (d < 5 || (anyZone && compOf(tileAt(x, z)) !== compOf(tileAt(hq.pos.x, hq.pos.z)))) continue; if (mapOpts.baseAccess&&mapOpts.type==='front'&&dx*(hq.pos.x<0?1:-1)>=1&&dx*(hq.pos.x<0?1:-1)<=15&&Math.abs(dz)<=4)continue; if (!canPlace(team, type, x, z, anyZone ? [{ type: 'hq', pos: { x, z } }] : undefined) && allowed(x, z)) c.push([x, z, d + Math.max(0, (dx * fx + dz * fz) / fn) * 1.5]); }
  c.sort((a, b) => a[2] - b[2]); if (!c.length) return null;
  const tank = { type: 'tank', def: TYPES.tank }, s0 = findTile(hq.pos.x, hq.pos.z, k => tileOk(tank, k), 6, false); if (!s0) return c[0];
  const reach = () => { const st = tileAt(s0[0], s0[1]); if (!tileOk(tank, st)) return 0; const seen = new Uint8Array(N * N), q = [st]; seen[st] = 1;
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (const [di, dj] of N4) { if (!inMap(i + di, j + dj)) continue; const n = k + dj * N + di; if (!seen[n] && stepOk(tank, k, n)) { seen[n] = 1; q.push(n); } } } return q.length; };
  const base = reach(), r = footprint(type);
  for (const [x, z] of c.slice(0, 40)) { setBlock(x, z, r, 1); const n = reach(); setBlock(x, z, r, -1); if (n >= base - (2 * r + 1) ** 2 - 4) return [x, z]; }
  return c[0];
}
function stopCards() { resetDefenseUi(); clearRushForecast(); rushAutoKey = null; kb.pointing = false; tutEnd(false); $('aimBar').hidden = true; $('cardStash').hidden = true; rushHist = []; $('cardHist').hidden = true; if (rushMarkMesh) rushMarkMesh.visible = false; if (rushSeaMesh) rushSeaMesh.visible = false; clearAirStrikes(); rushAim = null; cardMode = false; cards.stop(); document.body.classList.remove('cardmode'); $('cards').hidden = true; }
// Kartenleiste: 3 Karten, Entscheidungsbalken, Neu würfeln; ohne Hand: Balken bis zur nächsten Hand
let cardsKey = '', stanceKey = '';
const STANCE_SHORT = { advance: 'Vorrücken', gather: 'Sammeln', assault: 'Angriff', hold: 'Halten', retreat: 'Rückzug' };
function renderCards(force) {
  if(defenseState()){ $('cards').hidden=true;renderDefense(force);return; }
  renderCardHist(); renderStash();
  const el = $('cards'); if (!cardMode || !cards.state()) { el.hidden = true; return; }
  const t = cards.team(ME); el.hidden = eco.over;
  const key = t.hand.join(',') + '|' + cards.rerollCost(ME) + '|' + !!t.queued + '|' + t.pre + '|' + t.pile.length; // ohne Punktestand: sonst wird die Hand ständig neu gebaut (stört langes Drücken)
  const sk = t.stance + '|' + cards.stances(ME).join(',') + '|' + JSON.stringify(t.marks || {}); renderRushMark();
  if (force || sk !== stanceKey) { stanceKey = sk; // Haltung: feste Knöpfe statt Karten
    $('cardStance').innerHTML = cards.stances(ME).map(st => { const c = Object.values(CARDS).find(k => k.stance === st); return `<button data-stance="${st}" data-key="${4 + cards.stances(ME).indexOf(st)}" class="${t.stance === st ? 'on' : ''}" data-tip="${(c ? c.desc || c.info : 'Truppen rücken zum nächsten Bohrturm vor, der nicht euch gehört') + (st === 'gather' || st === 'assault' ? '\nTipp aufs Land: Punkt für die Bodentruppen, Tipp aufs Wasser: Punkt für die Schiffe. Knopf erneut tippen: wieder automatisch.' : '')}"><img src="${symbol(SYMBOL[st])}" alt="">${STANCE_SHORT[st]}${t.marks && (t.marks[st] || t.marks[st + 'Sea']) ? ' •' : ''}</button>`; }).join(''); }
  if (force || key !== cardsKey) { cardsKey = key;
    $('cardHand').classList.toggle('queued', !!t.queued);
    $('cardHand').innerHTML = t.hand.length ? t.hand.map((id, i) => cardTile(id, `data-card="${i}" data-key="${i + 1}"${t.pre === i ? ' data-pre="1"' : ''}`)).join('')
      : '<div class="cardWait">Nächste Karten kommen …</div>';
    const cost = cards.rerollCost(ME); $('cardReroll').hidden = !t.hand.length; const pi = cards.pileInfo(ME); $('cardReroll').innerHTML = `Neu würfeln<small>−${cost} Punkte · Stapel ${pi ? pi.pile : 0}</small>`; 
  }
  $('cardReroll').disabled = !!rushAim || t.pts <= cards.rerollCost(ME) + 1;
  const wait = !t.hand.length || t.queued, f = !wait ? Math.max(0, 1 - (simTime - t.openT) / CARD_DECIDE) : Math.max(0, Math.min(1, 1 - (t.nextT - simTime) / (t.waitLen || CARD_EVERY)));
  const bank = !wait && simTime - t.openT > CARD_DECIDE; // Balken abgelaufen: Abwarten sammelt Punkte
  $('cardBar').style.width = `${bank ? 100 : Math.round(f * 100)}%`; $('cardBar').classList.toggle('wait', wait); $('cardBar').classList.toggle('bank', !!bank);
  $('cardBank').hidden = !bank && !t.queued; $('cardBank').classList.toggle('pre', !!t.queued);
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
  const el = $('cardStash'), t = cardMode && cards.state() && cards.team(ME), st = (t && t.stash) || []; el.hidden = !st.length; if (el.hidden) return;
  const key = st.join(','); if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = st.map((id, i) => `<button data-stash="${i}" data-key="⇧${i + 1}" class="rarity-${CARDS[id].rarity} ${isOrderCard(CARDS[id]) ? 'order' : ''}" data-tip="${cardDetail(id).replace(/"/g, '&quot;')}"><img src="${cardImg(CARDS[id])}" alt=""></button>`).join(''); }
  el.style.bottom = `${innerHeight - $('cards').getBoundingClientRect().top + 8}px`;
}
function renderCardHist() {
  const el = $('cardHist'); el.hidden = !cardMode || !rushHist.length; if (el.hidden) return; const key = rushHist.join(',');
  if (el.dataset.k !== key) el.dataset.k = key, el.innerHTML = rushHist.map((id, i) => `<div class="rarity-${CARDS[id].rarity} ${isOrderCard(CARDS[id]) ? 'order' : ''}" style="opacity:${[0.35, 0.65, 1][i + 3 - rushHist.length]}" data-tip="${CARDS[id].name}"><img src="${cardImg(CARDS[id])}" alt=""></div>`).join('');
  el.style.bottom = `${innerHeight - $('cards').getBoundingClientRect().top + 8}px`;
}
// ---------- Rush-Einführung: erste Partie, Spiel pausiert, ein Bedienelement hervorgehoben, Text mit Zweck; „Verstanden“ oder die verlangte Aktion führt weiter ----------
let tut = null;
const PC = matchMedia('(hover: hover) and (pointer: fine)').matches; // Maus und Tastatur: Texte für den PC
const TUT = [
  { t: 'Willkommen bei Pixelfront', p: 'Hier baust und steuerst du nichts selbst: Du wählst nur Karten, deine Armee kämpft von allein. Ziel: die <i>Bohrtürme</i> halten. Das Spiel ist pausiert, solange die Einführung erklärt.', at: null },
  { t: 'Punkte und Türme', p: 'Die Balken zeigen eure Punkte. Ein Pfeil zeigt, ob sie gerade steigen oder fallen. Wer weniger Türme hält, verliert laufend Punkte. Bei 0 ist die Partie verloren. Türme an Land und auf dem Wasser zählen gleich viel. Die Farbe zeigt den Besitzer. Grau heißt neutral.', at: '#rushScore' },
  { t: 'Karte wählen', p: 'Das ist deine Hand: immer zwei Einheiten und eine weitere Karte. <i>Tippe jetzt auf eine Karte</i> – die Truppen kommen sofort an deiner Basis heraus.', at: '#cardHand', wait: () => rushHist.length > 0 },
  { t: 'Der Balken', p: 'Nach jeder Wahl läuft der Balken, bis die nächste Hand kommt. Die nächsten Karten siehst du schon: <i>Antippen merkt eine vor</i> (gelber Rahmen), sie wird gespielt, sobald der Balken voll ist. Lässt du eine offene Hand liegen, sammelst du Punkte.', at: '.cardTrack' },
  { t: 'Neu würfeln', p: 'Gefällt dir keine Karte, kannst du für Punkte eine neue Hand ziehen. Jedes weitere Mal wird teurer. Daneben steht, wie viele Karten noch im <i>Stapel</i> liegen.', at: '#cardReroll' },
  { t: 'Haltungen', p: 'Diese Knöpfe sagen deiner Armee, was sie tun soll: <i>Vorrücken</i> zum nächsten Turm, <i>Sammeln</i> und warten, <i>Angriff</i> auf gegnerische Türme. Weitere Haltungen schaltest du später frei.', at: '#cardStance' },
  { t: 'Sammelpunkt setzen', p: '<i>Tippe auf „Sammeln“ und dann irgendwo aufs Land</i>. Dort steht dann eine Fahne, und deine Truppen sammeln sich da. Ein Tipp aufs Wasser setzt einen eigenen Punkt für Schiffe.', at: '#cardStance', wait: () => { const t = cards.team(ME); return !!(t && t.marks && (t.marks.gather || t.marks.gatherSea)); } },
  { t: 'Zurück auf Vorrücken', p: 'Den Haltungsknopf erneut tippen löscht den Punkt wieder. <i>Tippe jetzt auf „Vorrücken“</i>, damit deine Truppen weiterziehen.', at: '#cardStance', wait: () => cards.team(ME)?.stance === 'advance' },
  { t: 'Karten genauer ansehen', p: () => PC ? 'Fahr mit der Maus über eine Karte oder einen Knopf – dann siehst du, was sie genau kann.' : '<i>Lange drücken</i> auf eine Karte oder einen Knopf zeigt, was sie genau kann.', at: '#cardHand' },
  { t: 'Kamera und Pause', p: () => (PC ? 'Mit dem Mausrad zoomst du, mit gedrückter Maustaste verschiebst du die Karte.' : 'Mit zwei Fingern zoomst und drehst du, mit einem wischst du über die Karte.') + ' Die Kamera folgt sonst der Front – der Knopf mit dem Fadenkreuz holt sie zurück. ' + (PC ? 'Die <i>Leertaste</i> pausiert das Spiel.' : '<i>Doppeltippen</i> auf die Karte pausiert.'), at: '#cardFront' },
  { t: 'Der Vorrat', p: 'Befehle, Einsätze und Stellungen (blauer Rahmen) wirken nicht sofort: Sie landen rechts im <i>Vorrat</i>. Solange eine Karte dort wartet, kannst du sie nicht erneut ziehen. Hier liegt jetzt eine Präzision – <i>tippe sie an</i>, sie wirkt sofort. Karten mit Ziel (Napalm, Stellungen …) halten beim Antippen das Spiel an, bis du den Ort angetippt hast.', at: '#cardStash', enter: () => { const t = cards.team(ME); if (t) { cards.tutorialStash(ME, 'aim'); renderCards(true); renderStash(); } }, wait: () => !(cards.team(ME)?.stash || []).length },
  { t: 'Los geht’s!', p: 'Nach einem Sieg erhältst du Karten für deine Sammlung. Dein Deck kannst du zwischen den Partien bearbeiten. Viel Erfolg!', at: null, last: true },
];
function tutStart() { tut = { i: -1, waitHand: true }; }
function tutTick() {
  if (!tut) return; const t = cards.team(ME);
  if (tut.waitHand) { if (!t || !t.hand.length || t.queued) return; tut.waitHand = false; tutShow(0); return; } // erst, wenn die erste Hand liegt
  const st = TUT[tut.i]; if (!st) return;
  if (st.wait && st.wait()) tutShow(tut.i + 1); else tutPlace();
}
function tutShow(i) {
  if (i >= TUT.length) return tutEnd(true);
  if (TUT[i].t === 'Der Vorrat' && !cards.team(ME)?.deck.includes('aim')) return tutShow(i+1);
  tut.i = i; const st = TUT[i];
  if (st.enter) st.enter(); setPaused(true); $('tutT').textContent = st.t; $('tutP').innerHTML = typeof st.p === 'function' ? st.p() : st.p; $('tutN').textContent = `${i + 1} / ${TUT.length}`; $('tutOk').hidden = !!st.wait; $('tutOk').textContent = st.last ? 'Spiel starten' : 'Verstanden';
  $('tutBox').hidden = false; $('tutHole').hidden = false; tutPlace(); uiSfx('select');
}
function tutPlace() {
  const st = TUT[tut.i], el = st && st.at ? document.querySelector(st.at) : null, h = $('tutHole'), box = $('tutBox');
  if (!el || el.hidden || !el.getBoundingClientRect().width) { h.classList.add('none'); Object.assign(h.style, { left: '50%', top: '40%', width: '0px', height: '0px' }); box.style.top = '30%'; box.style.bottom = ''; return; }
  const r = el.getBoundingClientRect(); h.classList.remove('none'); Object.assign(h.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
  if (r.top > innerHeight / 2) { box.style.top = ''; box.style.bottom = `${innerHeight - r.top + 14}px`; } else { box.style.bottom = ''; box.style.top = `${r.bottom + 14}px`; }
}
function tutEnd(done) { if (!tut) return; tut = null; $('tutBox').hidden = true; $('tutHole').hidden = true; if (done !== false) { career.tutDone = true; saveCareer(); } if (cardMode && done) setPaused(false); }
$('tutOk').addEventListener('click', () => { if (!tut) return; const st = TUT[tut.i]; if (st.last) return tutEnd(true); setPaused(false); tutShow(tut.i + 1); });
$('tutSkip').addEventListener('click', () => tutEnd(true));
function stashKey(i) { if(defenseState())return; if (!cardMode || rushAim) return; const id = cards.team(ME)?.stash?.[i]; if (id && !cards.canDeployCard(ME, id)) return toast('Einsatzlimit erreicht', 'error'); const r = cards.useStash(ME, i, simTime); renderStash(); if (r) { if (!r.aim) uiSfx('ready'); cardEffect(r); } }
$('cardStash').addEventListener('click', e => { const b = e.target.closest('[data-stash]'); if (!b) return; stashKey(+b.dataset.stash); });
// Rush-Autopause: Öffnet sich eine neue Hand und der Spieler hat noch nicht gewählt, hält das Spiel an; mit der Wahl läuft es weiter
function rushAutoTick() { if(defenseState())return;
  if (!params.rushAuto || !cards.state() || eco.over || tut || rushAim || params.paused || !cards.team(ME)) return;
  const t = cards.team(ME); if (!t.hand.length || t.queued || rushAutoKey === t.openT) return;
  rushAutoKey = t.openT; setPaused(true, 'Auto-Pause'); rushAutoHeld = true; renderCards(true);
}
// ---------- Rush: Tastatur (PC) ----------
// 1–3 Karten (während die nächste Hand sichtbar ist: Vormerken), 4–8 Haltungen (von links), Umschalt+1–5 Vorrat, R neu würfeln, F Frontkamera, Pfeile/Enter/Esc zielen
const kb = { x: 0, y: 0, pointing: false };
function kbActive() { return cardMode && !!cards.state() && (!!rushAim || kb.pointing); }
function kbShow() { const el = $('kbCross'), on = kbActive(); el.hidden = !on; if (!on) return; if (!kb.x) kbReset(); el.style.transform = `translate(${kb.x}px, ${kb.y}px)`; }
function kbReset() { kb.x = Math.round(innerWidth / 2); kb.y = Math.round(($('cards').getBoundingClientRect().top + 80) / 2); }
function rushKey(e) {
  if (!cardMode || !cards.state() || eco.over || tut || e.ctrlKey || e.altKey || e.metaKey) return false;
  const code = e.code, t = cards.team(ME);
  if (kbActive()) {
    const st = e.shiftKey ? 48 : 14, mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[code];
    if (mv) { if (rushAim) rushAim.keyboard = true; kb.x = Math.max(8, Math.min(innerWidth - 8, kb.x + mv[0])); kb.y = Math.max(8, Math.min(innerHeight - 8, kb.y + mv[1])); kbShow(); return true; }
    if (code === 'Enter' || code === 'NumpadEnter') { if (kb.pointing && !rushAim) kb.pointing = false; rushTap(kb.x, kb.y); kbShow(); renderCards(true); return true; }
    if (code === 'Escape') { if (rushAim) aimCancel(); else { kb.pointing = false; renderCards(true); } kbShow(); return true; }
  }
  const dm = /^Digit([1-9])$/.exec(code); if (dm) { const n = +dm[1];
    if (e.shiftKey) { if (n <= 5 && !rushAim) stashKey(n - 1); return true; }
    if (rushAim) return true;
    if (n <= 3) { if (n <= t.hand.length) handCard(n - 1); } else { const sts = cards.stances(ME); if (sts[n - 4]) stancePress(sts[n - 4]); }
    return true; }
  if (code === 'KeyR') { if (!rushAim) rerollKey(); return true; }
  if (code === 'KeyF') { camUserT = 0; uiSfx('select'); return true; }
  if ((code === 'Enter' || code === 'NumpadEnter') && !rushAim && ['gather', 'assault'].includes(t.stance)) { kb.pointing = true; kbReset(); kbShow(); renderCards(true); return true; }
  return false;
}
$('aimAuto').addEventListener('click', () => { aimAuto(); uiSfx('ready'); });
$('aimCancel').addEventListener('click', aimCancel);
$('sTut').addEventListener('click', () => { career.tutDone = false; saveCareer(); toast('Die Einführung startet bei der nächsten Partie'); });
// Spiel zurücksetzen: zweimal tippen (Sicherheitsabfrage im Knopf), danach Stufe 1, Startstapel, Einführung, kein Rush-Spielstand
let resetArm = -1e9;
$('sReset').addEventListener('click', () => {
  const b = $('sReset'); if (performance.now() - resetArm > 4000) { resetArm = performance.now(); b.textContent = 'Wirklich? Stufe, Stapel und Sammlung gehen verloren – nochmal tippen'; b.classList.add('danger'); setTimeout(() => { if (performance.now() - resetArm >= 4000) { b.textContent = 'Spiel zurücksetzen'; b.classList.remove('danger'); } }, 4100); return; }
  resetArm = -1e9; delete career.deckDraft; Object.assign(career, { wins: 0, games: 0, deck: startDeck(), ai: startDeck(), offer: null, recentCards: [], deckSettings: { mode: 'simple', priorities: {}, counts: {} }, tutDone: false, pity: {}, aiPity: {}, rewardQueue: [] }); saveCareer();
  store.get('save').then(sv => { if (sv && sv.rush) { store.del('save'); setContinueAvailable(false); } }); b.textContent = 'Spiel zurücksetzen'; b.classList.remove('danger'); renderRushTitle(); toast('Spiel zurückgesetzt – die nächste Partie startet mit der Einführung');
});
addEventListener('resize', () => { if (tut && tut.i >= 0) tutPlace(); });
function cardPlayed(team, r) { if (team === ME && r) { rushHist = [...rushHist, r.id].slice(-3); renderCardHist(); } if (team !== ME || !r) return; if (r.stash) { uiSfx('queue'); renderStash(); renderCards(true); return; } cardEffect(r); }
// Wirkung einer gespielten oder aus dem Vorrat ausgelösten Karte (Ziel-Karten: pausieren und Ort wählen)
function cardEffect(r) { if (!r) return; if (r.heal && CARDS[r.id]?.drop) toast('Luftnachschub: Armee voll – alle Einheiten geheilt.', 'ready'); if (r.aim) { aimStart({ kind: r.aim, build: r.build, a: null }); if (r.aim === 'build' && !TYPES[r.build].hits.includes('sea') || (r.build && TYPES[r.build].hits.includes('ground'))) for (const d of derricks) if (!d.water && d.owner === ME) marker(d.pos, '#ffe14d'); uiSfx('select'); renderCards(true); return; } uiSfx(r.heal ? 'ready' : 'queue'); toast(r.order ? `Befehl: ${CARDS[r.id].name}` : r.heal ? (CARDS[r.id].heal ? 'Alle Einheiten geheilt' : 'Armee voll: alle Einheiten geheilt') : CARDS[r.id].build ? `${CARDS[r.id].name} wird gebaut` : `${CARDS[r.id].name} rücken aus`); renderCards(true); } // Stellung: eigene Bohrtürme kurz markieren
function handCard(i) { if(defenseState())return; if (!cardMode || !cards.state() || rushAim) return; const t = cards.team(ME); // kommende Hand
  if (t?.hand[i] && !cards.canDeployCard(ME, t.hand[i])) return toast('Einsatzlimit erreicht', 'error');
  if (t && t.queued) { if (cards.preselect(ME, i)) uiSfx('select'); renderCards(true); return; }
  if (rushAutoHeld) setPaused(false); cardPlayed(ME, cards.pick(ME, i, simTime)); renderCards(true); }
$('cardHand').addEventListener('click', e => { const b = e.target.closest('[data-card]'); if (!b || !cardMode) return; handCard(+b.dataset.card); });
function stancePress(st) { if(defenseState())return; if (!cardMode || !cards.state()) return; const t = cards.team(ME);
  if (t.stance === st && t.marks && (t.marks[st] || t.marks[st + 'Sea'])) { cards.setMark(ME, st, null); cards.setMark(ME, st + 'Sea', null); uiSfx('move'); } // erneut tippen: Markierung weg, wieder automatisch
  else if (cards.setStance(ME, st, simTime)) uiSfx('move'); renderRushMark(); renderCards(true); }
$('cardStance').addEventListener('click', e => { const b = e.target.closest('[data-stance]'); if (!b || !cardMode) return; stancePress(b.dataset.stance); });
function rerollKey() { if(defenseState()){command({t:'defenseReroll'});renderDefense(true);return;} if (rushAim) return; if (cards.reroll(ME, simTime)) uiSfx('select'); else toast('Zu wenige Punkte', 'error'); renderCards(true); }
$('cardReroll').addEventListener('click', rerollKey);
$('cardFront').addEventListener('click', () => { camUserT = 0; });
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
const thumbs = {};
function thumb(type) {
  if (!thumbs[type]) { const cv = document.createElement('canvas'); cv.width = cv.height = MINI; try { miniDraw(type, ME, 0, cv); thumbs[type] = cv.toDataURL(); } catch (_) { thumbs[type] = ''; } }
  return thumbs[type];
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
  for (const d of derricks) if (d.owner && players[d.owner].side === side) eyes.push({ pos: d.pos, range: 5 });
  return eyes;
}
// Luftkontakte (auch Kartenrand) benötigen keine erkundete Bodenkachel.
function airVisibleAt(pos){
  if(demo||mode!=='game'||revealAll||defenseState())return true;
  const side=players[ME]?.side;if(side==null)return false;
  return !!memories[side]?.omni||teamEyes(side).some(e=>Math.hypot(e.pos.x-pos.x,e.pos.z-pos.z)<=(e.airRange??e.range)&&barrierHit(raised(e.pos,.7),raised(pos,.5))===null);
}
// U-Boote sind getaucht kaum zu sehen; Jets im Flug (6), Schnellboote (4) und Sonarbojen (PION.buoyR) decken sie auf, nach einem Torpedoschuss ist es kurz sichtbar
const buoyed = (f, side) => f.type === 'sub' && buoys.some(b => players[b.team].side === side && Math.hypot(b.x - f.pos.x, b.z - f.pos.z) < PION.buoyR);
function stealthLimit(f, side) {
  if (f.type !== 'sub') return Infinity; if (f.spotUntil > simTime) return Infinity;
  for (const e of units) if (e.alive && players[e.team].side === side && ((e.def.dom === 'air' && e.state === 'fly' && hd(e, f) < 6) || (e.type === 'speedboat' && hd(e, f) < 4))) { f.spotUntil = simTime + 8; return Infinity; }
  return 2.5;
}
function senseTeam(side, memory, eyes = teamEyes(side)) {
  const width = memory.RC;
  memory.visible.clear();
  const sees = (p, limit = Infinity, air = false) => memory.omni || eyes.some(e => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) <= Math.min(air ? (e.airRange ?? e.range) : e.range, limit) && barrierHit(raised(e.pos,.7),raised(p,.5))===null);
  if (memory.omni) memory.exploredAt.fill(simTime);
  else for (const e of eyes) {
    const cx = Math.floor((e.pos.x + HALF) / IC), cz = Math.floor((e.pos.z + HALF) / IC), r = Math.ceil(e.range / IC);
    for (let z = Math.max(0, cz-r); z < Math.min(width, cz+r+1); z++) for (let x = Math.max(0, cx-r); x < Math.min(width, cx+r+1); x++)
      if (Math.hypot((x+0.5)*IC-HALF-e.pos.x, (z+0.5)*IC-HALF-e.pos.z) <= e.range) memory.exploredAt[z*width+x] = simTime;
  }
  for (const f of units) if (!defenseHidden(f) && players[f.team].side !== side && f.alive && !stowed(f) && (buoyed(f, side) || sees(f.pos, inCover(f) ? COVER_SIGHT : stealthLimit(f, side), f.def.dom === 'air'))) {
    if (f.type === 'sub') f.seenT = simTime; // für die Augen-Anzeige: irgendein Gegner sieht das U-Boot
    memory.visible.add(f); memory.seen.set(f, { x: f.pos.x, z: f.pos.z, y: f.pos.y, type: f.type, team: f.team, t: simTime, building: !!f.def.building });
  }
  for (const [f, m] of memory.seen) if (!memory.visible.has(f) && sees(m, (['soldier','atinf','sniper'].includes(m.type) && (FOREST[tileAt(m.x,m.z)] || urban?.cover[tileAt(m.x,m.z)])) ? COVER_SIGHT : Infinity, TYPES[m.type]?.dom === 'air')) memory.seen.delete(f);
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
  if (demo) { demoTick(dt); for (const d of derricks) if (d.owner) d.arm.rotation.z = Math.sin(time * 2 + d.pos.x) * 0.25; return; }
  if (eco.over) return;
  if (!dt || mode !== 'game') return;
  const counts = {};
  for (const d of derricks) {
    if (cardMode) { rushCapture(d, dt); if (d.owner) counts[d.owner] = (counts[d.owner] || 0) + 1; d.arm.rotation.z = d.owner ? Math.sin(time * 2 + d.pos.x) * 0.25 : 0; continue; }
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
  if (cardMode) { if(defenseState())defenseStep(dt);else cards.tick(dt, simTime); updateStrikes(); updateZones(dt); medHeal(dt); if (rushAim && !params.paused && simTime - rushAim.t0 > 15) aimAuto(); } else updateEconomy(dt, counts); if (simTime >= stats.nextT) { stats.nextT = simTime + 10; sampleStats(); } // Ziel nicht gewählt (Spiel lief weiter): nach 15 s selbst zielen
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
    uFog: { value: null }, uFogOn: { value: 0 }, uCamWorld: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector2() }, uMapN: { value: 72 }, uHalfMap: { value: 36 }, uVoid: { value: new THREE.Vector3() } },
  vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `
    uniform sampler2D tColor, tNormal, tDepth, uFog;
    uniform float uFogOn, uMapN, uHalfMap;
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
function updateCamera() {
  off.set(Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(yaw) * Math.cos(PITCH)).multiplyScalar(DIST);
  cam.position.copy(off); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
  const rx = target.dot(right), uy = target.dot(up), sx = Math.round(rx / T) * T, sy = Math.round(uy / T) * T;
  cam.position.copy(target).addScaledVector(right, sx - rx).addScaledVector(up, sy - uy).add(off); cam.updateMatrixWorld();
  const hw = tW / 2 * T, hh = tH / 2 * T;
  Object.assign(cam, { left: -hw, right: hw, top: hh, bottom: -hh }); cam.updateProjectionMatrix();
  const u = post.uniforms;
  u.uOffset.value.set(M + (lowW - innerWidth / params.px) / 2 + (rx - sx) / T, M + (lowH - innerHeight / params.px) / 2 + (uy - sy) / T);
  u.uNear.value = cam.near; u.uFar.value = cam.far; u.uTexel.value = T; u.uCamWorld.value.copy(cam.matrixWorld); u.uHalf.value.set(hw, hh); u.uVoid.value.set(SKY.r, SKY.g, SKY.b);
}
function toScreen(v) { tmp.copy(v).project(cam); const o = post.uniforms.uOffset.value; return [((tmp.x + 1) / 2 * tW - o.x) * params.px, innerHeight - ((tmp.y + 1) / 2 * tH - o.y) * params.px]; }
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane();
function groundHit(cx, cy) {
  const o = post.uniforms.uOffset.value; ndc.set((cx / params.px + o.x) / tW * 2 - 1, ((innerHeight - cy) / params.px + o.y) / tH * 2 - 1); ray.setFromCamera(ndc, cam);
  // Strahl durch die Kacheln laufen lassen: erste Kachel, deren Oberkante getroffen wird
  const p = new THREE.Vector3();
  for (let h = 4.5 * RELIEF; h >= 0; h -= 0.25) { groundPlane.set(THREE.Object3D.DEFAULT_UP, -h); if (ray.ray.intersectPlane(groundPlane, p) && surfAt(p.x, p.z) >= h) return p; }
  groundPlane.set(THREE.Object3D.DEFAULT_UP, 0); return ray.ray.intersectPlane(groundPlane, p);
}

// ---------- Overlay: Symbole und Lebensbalken ----------
// Dev-Modus: Absichten der KI sichtbar machen – Operationen (Linie zum Ziel), erkannte Bedrohungen, Käufe und Messwerte
const dbgV = new THREE.Vector3(), PLAN_DE = { land: 'Angriff', amphib: 'Landung', air: 'Luftschlag', naval: 'Flotte', siege: 'Belagerung', allin: 'Großer Schlag', rush: 'Sturm', fleet: 'Träger', strike: 'Gegenschlag', expand: 'Ausbreiten', defend: 'Abwehr' };
function drawAiDebug() {
  if (!devView || mode !== 'game' || demo) return;
  const ids = devView >= 2 ? [devTeams()[devView - 2]] : devTeams(); if (!ids[0]) return;
  const scr = (x, z) => toScreen(dbgV.set(x, surfAt(x, z) + 0.5, z));
  ctx.save(); ctx.font = '600 10px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'top';
  const lines = [];
  for (const id of ids) {
    const c = controllers[id]; if (!c || !c.debug) continue; const d = c.debug(), col = TEAM[id].main;
    for (const o of d.ops) {
      if (!o.n) continue; const [ax, ay] = scr(o.x, o.z), [bx, by] = scr(o.tx, o.tz);
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash(o.plan === 'defend' ? [2, 3] : [6, 4]); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeRect(bx - 4, by - 4, 8, 8);
      const label = `${PLAN_DE[o.plan] || o.plan}·${o.phase} ${o.n}E K${o.pow}${o.thr ? ' B' + o.thr : ''}`;
      ctx.lineWidth = 3; ctx.strokeStyle = '#0d1626'; ctx.strokeText(label, ax + 6, ay - 14); ctx.fillStyle = col; ctx.fillText(label, ax + 6, ay - 14);
    }
    for (const [x, z, n, type] of d.inc) { const [sx, sy] = scr(x, z); ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 18, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 3; ctx.strokeStyle = '#0d1626'; ctx.strokeText(`! ${n}`, sx - 8, sy - 30); ctx.fillStyle = '#ff8a7a'; ctx.fillText(`! ${n}`, sx - 8, sy - 30); }
    const t = d.tele;
    lines.push([col, `${colorNames[id]} · ${d.char} · ${AI_LEVELS[d.level]?.name || ''} · Öl ${d.oil} · Plan ${PLAN_DE[d.lastPlan] || '–'}`]);
    if (d.needs.length) lines.push([col, `Bedürfnisse: ${d.needs.map(([k, v]) => k + ' ' + v.toFixed(2)).join(' · ')}`]);
    if (d.wants.length) lines.push([col, `Wünsche: ${d.wants.map(([k, v]) => k + ' ' + v.toFixed(2)).join(' · ')}${d.need ? ' – ' + d.need : ''}`]);
    if (d.focus) lines.push([col, `Ziel-Turm${d.focus.water ? ' (Wasser)' : ''}: Abwehr ${d.focus.def.map(([k, v]) => (TYPES[k]?.name || k) + ' ' + v).join(', ') || 'keine bekannt'}`]);
    if (d.harbor) lines.push([col, `Hafen: ${d.harbor}`]);
    if (d.dom && d.dom.ground + d.dom.sea + d.dom.air > 0) lines.push([col, `Gefahr an der Basis: Boden ${d.dom.ground} · See ${d.dom.sea} · Luft ${d.dom.air}`]);
    if (d.buildFail) lines.push([col, `Bau gescheitert: ${d.buildFail[0]} (${d.buildFail[2]}) bei ${d.buildFail[1]}s`]);
    { const sc = d.scouts[d.scouts.length - 1]; lines.push([col, `Aufklärung: ${d.unknown} Bohrtürme unbekannt · Späher ${d.scoutNow.map(t => TYPES[t]?.name || t).join(', ') || '–'}${sc ? ' · letzter Auftrag ' + sc[0] + 's (' + (TYPES[sc[1]]?.name || sc[1]) + ')' : ''}`]); }
    lines.push([col, `Ops ${d.ops.map(o => (PLAN_DE[o.plan] || o.plan) + ':' + o.phase).join(', ') || '–'} · Bedrohungen ${d.inc.length}`]);
    lines.push([col, `Käufe ${d.buys.slice(-5).map(([tm, ty]) => (TYPES[ty]?.name || ty) + ' ' + tm + 's').join(', ') || '–'}`]);
    lines.push([col, `Öl brach ${t.idleOil}% · Armee untätig ${t.idleArmy}% · Türme Ø ${t.rigs}% · Abwehr ${t.defN}×${t.defReact != null ? ' Ø ' + t.defReact + 's' : ''}`]);
  }
  const x0 = 8, y0 = 64, lh = 13, w = Math.min(innerWidth - 16, Math.max(...lines.map(([, l]) => ctx.measureText(l).width)) + 12);
  ctx.fillStyle = 'rgba(13,22,38,.78)'; ctx.fillRect(x0, y0, w, lines.length * lh + 8);
  lines.forEach(([col, l], i) => { ctx.fillStyle = i % 4 === 0 ? col : '#dfe6f0'; ctx.fillText(l, x0 + 6, y0 + 4 + i * lh, w - 12); });
  ctx.restore();
}
function drawOverlay() {
  const dpr = renderer.getPixelRatio(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (menuOpen) {
    if (lab3dState) {
      for (const [team, points] of Object.entries(mapInfo.sites)) for (const [x,z] of points) {
        const [sx,sy] = toScreen(new THREE.Vector3(x,surfAt(x,z)+.35,z));
        ctx.fillStyle=TEAM[team].main;ctx.strokeStyle='#0c1325';ctx.lineWidth=2;ctx.fillRect(sx-5,sy-5,10,10);ctx.strokeRect(sx-5,sy-5,10,10);
      }
      return;
    }
    if (mapOpts.type === 'random') {
      const sheet = document.querySelector('#menu .sheet').getBoundingClientRect(), side = innerWidth >= innerHeight;
      const w = side ? Math.max(0, sheet.left - 16) : innerWidth, h = side ? innerHeight : Math.max(0, sheet.top - 16);
      ctx.fillStyle = '#182235'; ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `600 ${Math.min(200, Math.max(100, Math.min(w, h) * 0.42))}px "Silkscreen", "Pixelify Sans", sans-serif`;
      ctx.lineWidth = 8; ctx.strokeStyle = '#0d1626'; ctx.strokeText('?', w / 2, h / 2); ctx.fillStyle = '#ffe14d'; ctx.fillText('?', w / 2, h / 2); ctx.textAlign = 'start';
    }
    // Startplätze bleiben intern für den Spielstart reserviert, werden in der Vorschau aber nicht markiert.
    return;
  }
  const iconMode = params.icons && ZOOMS[zi] <= ICON_ZOOM, k = Math.max(1, Math.round(params.px));
  // Blasse Symbole markieren den letzten gemeldeten Standort im Nebel.
  if (defenseState()?.phase==='prepare')drawDefenseZone();
  if (mode === 'game' && !demo && !defenseState()) {
    const memory = memories[players[ME].side];
    ctx.globalAlpha = 0.48;
    for (const [f,m] of memory.seen) {
      if (memory.visible.has(f) || (f.alive && knownHQ(f))) continue;
      const [x,y] = toScreen(tmp.set(m.x, surfAt(m.x,m.z) + 0.5, m.z)), icon = TYPES[m.type].icon;
      ctx.fillStyle = TEAM[m.team]?.main || '#a0a5ad';
      icon.forEach((row,r) => { for (let c=0; c<row.length; c++) if (row[c] === '#') ctx.fillRect(Math.round(x-row.length+c*2),Math.round(y-icon.length+r*2),2,2); });
    }
    ctx.globalAlpha = 1;
  }
  // geplante Wege und Angriffsziele (immer bei Pause, sonst für Ausgewählte)
  ctx.lineWidth = Math.max(1, k * 0.75); ctx.setLineDash([k * 3, k * 3]);
  // Gruppen mit gemeinsamem Befehl: nur ein Truppenpfad vom Schwerpunkt aus, über den Weg der mittigsten Einheit
  const troops = new Map();
  for (const u of units) if (u.team === ME && (params.paused || u.ring) && !(u.attack && u.attack.alive) && u.path && u.path.length && u.orderId) { if (!troops.has(u.orderId)) troops.set(u.orderId, []); troops.get(u.orderId).push(u); }
  const drawnByTroop = new Set();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  for (const list of troops.values()) {
    if (list.length < 2) continue;
    const cx = list.reduce((a, u) => a + u.pos.x, 0) / list.length, cz = list.reduce((a, u) => a + u.pos.z, 0) / list.length;
    const rep = list.reduce((a, u) => Math.hypot(u.pos.x - cx, u.pos.z - cz) < Math.hypot(a.pos.x - cx, a.pos.z - cz) ? u : a);
    const [x0, y0] = toScreen(tmp.set(cx, surfAt(cx, cz), cz)); ctx.lineWidth = Math.max(2, k * 1.2); ctx.beginPath(); ctx.moveTo(x0, y0);
    for (const p of rep.path) { const [x1, y1] = toScreen(tmp.set(p.x, rep.def.dom === 'ground' ? surfAt(p.x, p.y) : 0, p.y)); ctx.lineTo(x1, y1); }
    ctx.stroke(); for (const u of list) drawnByTroop.add(u);
  }
  // Jets haben keinen Weg, sondern ein Ziel, über dem sie kreisen
  const wings = new Map();
  for (const u of units) {
    if (u.team !== ME || u.def.dom !== 'air' || !(params.paused || u.ring) || (u.attack && u.attack.alive)) continue;
    const a0 = u.anchorUnit && u.anchorUnit.alive ? u.anchorUnit.pos : u.anchor, pts = [a0, ...(u.wps || [])], a = pts[pts.length - 1];
    const key = pts.map(p => Math.round(p.x * 2) + ',' + Math.round(p.z * 2)).join('|');
    if (!wings.has(key)) wings.set(key, { a, pts, us: [] }); wings.get(key).us.push(u);
  }
  ctx.strokeStyle = 'rgba(160,220,255,.9)';
  for (const { a, pts, us } of wings.values()) {
    const cx = us.reduce((s, u) => s + u.pos.x, 0) / us.length, cz = us.reduce((s, u) => s + u.pos.z, 0) / us.length, gy = surfAt(a.x, a.z);
    ctx.lineWidth = Math.max(us.length > 1 ? 2 : 1, k * (us.length > 1 ? 1.2 : 0.75));
    if (pts.length > 1 || Math.hypot(cx - a.x, cz - a.z) > 5) { const [x0, y0] = toScreen(tmp.set(cx, gy, cz)); ctx.beginPath(); ctx.moveTo(x0, y0); for (const p of pts) { const [x1, y1] = toScreen(tmp.set(p.x, surfAt(p.x, p.z), p.z)); ctx.lineTo(x1, y1); } ctx.stroke(); }
    ctx.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40 * Math.PI * 2, [px, py] = toScreen(tmp.set(a.x + Math.cos(t) * 4.5, gy, a.z + Math.sin(t) * 4.5)); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(1, k * 0.75);
  for (const u of units) {
    if (u.team !== ME || !(params.paused || u.ring) || drawnByTroop.has(u)) continue;
    const [x0, y0] = toScreen(vp(u));
    if (u.attack && u.attack.alive) { const [x1, y1] = toScreen(tmp.copy(u.attack.pos)); ctx.strokeStyle = 'rgba(255,110,90,.9)'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    else if (u.path && u.path.length) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.moveTo(x0, y0); for (const p of u.path) { const [x1, y1] = toScreen(tmp.set(p.x, u.def.dom === 'ground' ? surfAt(p.x, p.y) : 0, p.y)); ctx.lineTo(x1, y1); } ctx.stroke(); }
  }
  for (const u of units) if (u.team === ME && u.ring && u.rally && PRODUCE[u.type]) { const [x0, y0] = toScreen(vp(u)), [x1, y1] = toScreen(tmp.copy(u.rally)); ctx.strokeStyle = 'rgba(124,220,90,.9)'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  { ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(111,227,255,.9)'; ctx.fillStyle = 'rgba(111,227,255,.95)'; ctx.lineWidth = Math.max(1, k * 0.75);
    const drawLoop = (pts, close) => { ctx.beginPath(); pts.forEach((p, i) => { const [x1, y1] = toScreen(tmp.set(p.x, surfAt(p.x, p.z), p.z)); i ? ctx.lineTo(x1, y1) : ctx.moveTo(x1, y1); }); if (close) { const [x1, y1] = toScreen(tmp.set(pts[0].x, surfAt(pts[0].x, pts[0].z), pts[0].z)); ctx.lineTo(x1, y1); } ctx.stroke(); pts.forEach(p => { const [x1, y1] = toScreen(tmp.set(p.x, surfAt(p.x, p.z), p.z)); ctx.fillRect(x1 - 3, y1 - 3, 6, 6); }); };
    const seenP = new Set(); for (const u of units) if (u.patrol && u.team === ME && (params.paused || u.ring) && !seenP.has(u.patrol)) { seenP.add(u.patrol); drawLoop(u.patrol, true); }
    if (patrolMode && patrolMode.pts.length) drawLoop(patrolMode.pts, false); ctx.setLineDash([]); }
  if (placing) {
    const R = placing === 'outpost' ? REACH : ZONE; ctx.strokeStyle = 'rgba(255,225,77,.85)'; ctx.lineWidth = 2;
    for (const a of units) { if (a.team !== ME || !(a.type === 'hq' || (a.type === 'outpost' && a.built >= 1) || (placing === 'outpost' && a.type === 'transport' && a.alive))) continue;
      ctx.beginPath(); for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2, [px, py] = toScreen(tmp.set(a.pos.x + Math.cos(t) * R, a.pos.y, a.pos.z + Math.sin(t) * R)); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke(); }
  }
  ctx.setLineDash([]);
  for (const u of units) {
    if (!u.shown || !(u.built < 1 || u.queue.length || u.upTo)) continue;
    const [x, y] = toScreen(vp(u).setY(u.pos.y + u.def.top * (u.built < 1 ? u.built : 1))), bw = 12 * Math.max(2, k), x0 = Math.round(x - bw / 2), y0 = Math.round(y + 6);
    const f = u.built < 1 ? u.built : u.upTo ? u.upT / TYPES[u.upTo].bt : u.prodT / TYPES[u.queue[0]].bt;
    ctx.fillStyle = '#0d1626'; ctx.fillRect(x0 - 2, y0 - 2, bw + 4, 6); ctx.fillStyle = '#ffd166'; ctx.fillRect(x0, y0, Math.round(bw * f), 2);
  }
  if (box) { const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1), w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0); ctx.fillStyle = 'rgba(255,225,77,.12)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); }
  for (const d of derricks) {
    if (!visTile[tileAt(d.pos.x, d.pos.z)]) continue;
    const [x, y] = toScreen(tmp.copy(d.pos).setY(d.pos.y + 2.1)); const bw = 12 * Math.max(k, 2), bh = Math.max(k, 2) * 1.5, x0 = Math.round(x - bw / 2), y0 = Math.round(y);
    ctx.fillStyle = '#0d1626'; ctx.fillRect(x0 - 2, y0 - 2, bw + 4, bh + 4); ctx.fillStyle = '#3a4252'; ctx.fillRect(x0, y0, bw, bh);
    ctx.fillStyle = d.claim ? TEAM[d.claim].main : '#9aa1a8'; ctx.fillRect(x0, y0, Math.round(d.prog * bw), bh);
    if (d.fight) { ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#0d1626'; ctx.strokeText('umkämpft', x, y0 - 8); ctx.fillStyle = '#ff8a7a'; ctx.fillText('umkämpft', x, y0 - 8); ctx.textAlign = 'start'; }

  }
  // Gruppen gleicher, nah beieinander stehender Einheiten zusammenfassen (nur in der Symbolansicht)
  const groups = [];
  for (const u of units) {
    if ((!u.shown && !knownHQ(u)) || stowed(u)) continue;
    const [x, y] = toScreen(vp(u).setY(u.pos.y + u.def.top)); if (x < -40 || y < -40 || x > innerWidth + 40 || y > innerHeight + 40) continue;
    const ic = iconFor(u), g = ic ? groups.find(c => c.ic && c.team === u.team && c.type === u.type && Math.hypot(c.x - x, c.y - y) < 24) : null;
    if (g) { g.us.push(u); g.sx += x; g.sy += y; g.x = g.sx / g.us.length; g.y = g.sy / g.us.length; }
    else groups.push({ team: u.team, type: u.type, def: u.def, us: [u], sx: x, sy: y, x, y, ic });
  }
  iconGroups = groups.filter(c => c.ic);
  ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const kb = PX_LEVELS[params.pixLvl] ? k : PX_LEVELS[1]; // Lebens- und Nachschubbalken: ohne Pixel-Look so groß wie bei „Fein“
  for (const g of groups) {
    const { x, y, us } = g, n = us.length, sel = us.some(u => u.ring), iconMode = g.ic;
    const hp = us.reduce((a, u) => a + Math.max(0, u.hp), 0), max = n * g.def.hp;
    let top = y;
    if (iconMode) {
      const ic = g.def.icon, w = ic[0].length, h = ic.length, s = 2, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s - 4);
      ctx.fillStyle = sel ? '#ffe14d' : '#0d1626';
      for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) if (ic[r][q] === '#') ctx.fillRect(x0 + q * s - s, y0 + r * s - s, s * 3, s * 3);
      ctx.fillStyle = us.some(u => u.shown) ? TEAM[g.team].main : TEAM[g.team].dark;
      for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) if (ic[r][q] === '#') ctx.fillRect(x0 + q * s, y0 + r * s, s, s);
      if (n > 1) { const tx = x0 + w * s + 4, ty = y0 + h * s / 2; ctx.lineWidth = 3; ctx.strokeStyle = '#0d1626'; ctx.strokeText('×' + n, tx, ty); ctx.fillStyle = '#ffffff'; ctx.fillText('×' + n, tx, ty); }
      top = y0 - s;
    }
    if (us.some(u => u.shown) && (sel || hp < max || n > 1)) {
      const bw = 10 * kb, bh = kb, x0 = Math.round(x - bw / 2), y0 = Math.round(top - bh - 4 - (iconMode ? 0 : kb)), f = hp / max;
      ctx.fillStyle = '#0d1626'; ctx.fillRect(x0 - kb, y0 - kb, bw + 2 * kb, bh + 2 * kb);
      ctx.fillStyle = f > 0.6 ? '#7cdc5a' : f > 0.3 ? '#ffd23f' : '#ff5a4a'; ctx.fillRect(x0, y0, Math.max(kb, Math.round(bw * f / kb) * kb), bh);
    }
    // Vor-/Nachteile: kleine Pixel-Symbole rechts neben dem Lebensbalken (grün = Vorteil, rot = Nachteil); Erklärung im Auswahlmenü
    if (!iconMode && n === 1 && us[0].shown) { const md = modsOf(us[0]); if (md.length) {
      const s = 2, bw = 10 * kb, yb = Math.round(top - kb - 4 - kb) + Math.round(kb / 2); let gx = Math.round(x + bw / 2 + kb + 4);
      for (const mo of md) { const gl = MOD_GLYPH[mo.k], gy = yb - 5;
        ctx.fillStyle = '#0d1626'; for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (gl[r][q] === '#') ctx.fillRect(gx + q * s - s, gy + r * s - s, s * 3, s * 3);
        ctx.fillStyle = mo.info ? '#6ec8ff' : mo.good ? '#7cdc5a' : '#ff5a4a'; for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (gl[r][q] === '#') ctx.fillRect(gx + q * s, gy + r * s, s, s);
        gx += 5 * s + 4; } } }
    // Heilung/Reparatur: grün pulsierendes Kreuz über dem Balken
    if (us.some(u => u.shown && simTime - (u.healing ?? -99) < 0.6)) {
      const ph = Math.sin(performance.now() / 1000 * 5), c = Math.round(13 + 3 * ph), t3 = Math.max(3, Math.round(c / 3.2)), cx = Math.round(x), cy = Math.round(top - kb * 2 - 4 - (iconMode ? 0 : kb) - 10 - c / 2);
      ctx.globalAlpha = 0.75 + 0.25 * ph; ctx.fillStyle = '#0d1626';
      ctx.fillRect(cx - c / 2 - 2, cy - t3 / 2 - 2, c + 4, t3 + 4); ctx.fillRect(cx - t3 / 2 - 2, cy - c / 2 - 2, t3 + 4, c + 4);
      ctx.fillStyle = '#5fe06a'; ctx.fillRect(cx - c / 2, cy - t3 / 2, c, t3); ctx.fillRect(cx - t3 / 2, cy - c / 2, t3, c); ctx.globalAlpha = 1;
    }
    // Rush: aktive Befehle als Pixel-Symbole über den Einheiten (beide Seiten) – Präzision/Schnellfeuer beim Schießen, Eilmarsch beim Fahren, Panzerung/Weitsicht dauerhaft
    if (cardMode && !g.def.building && us.some(u => u.shown)) { const fx = buffFx(g, us); if (fx.length) {
      const sz = 14, cy = Math.round(top - kb * 2 - 4 - (iconMode ? 0 : kb) - 10 - sz - (us.some(u => simTime - (u.healing ?? -99) < 0.6) ? 18 : 0)); let gx = Math.round(x - (fx.length * (sz + 2) - 2) / 2);
      for (const k of fx) { const im = symImg(k); if (im) { ctx.fillStyle = 'rgba(13,22,38,0.75)'; ctx.fillRect(gx - 1, cy - 1, sz + 2, sz + 2); ctx.drawImage(im, gx, cy, sz, sz); } gx += sz + 2; } } }
    // Tank- bzw. Nachschubanzeige für eigene Jets, Panzer und Schiffe (unter dem Symbol bzw. Modell)
    const cap = g.def.fuel || (cardMode ? 0 : SUPPLY[g.type]?.sup); // Rush: kein Nachschub, nur der Tank der Flieger
    if (cap && allied(g.team, ME)) { const fu = us.reduce((a, u) => a + (g.def.fuel ? u.fuel : u.sup), 0) / (n * cap); if (sel || fu < 0.999) {
      const bw = 10 * kb, x0 = Math.round(x - bw / 2), y0 = Math.round(iconMode ? y + 2 : y + 6); ctx.fillStyle = '#0d1626'; ctx.fillRect(x0 - kb, y0 - kb, bw + 2 * kb, 3 * kb);
      ctx.fillStyle = fu > 0.35 ? '#5cc8ff' : '#ff8a3d'; ctx.fillRect(x0, y0, Math.max(kb, Math.round(bw * fu / kb) * kb), kb); } }
  }
  // Stillgelegt (Ölmangel: rotes Kanister-Symbol) oder abgeschaltet (grauer Schalter)
  { const CAN = [' ### ', '#####', '## ##', '#####', '#####'], PWR = ['  #  ', '# # #', '#   #', '#   #', ' ### '];
    for (const u of units) { if (!u.alive || !inactive(u) || !(u.team === ME || u.shown) || stowed(u)) continue;
      const [x, y] = toScreen(vp(u).setY(u.pos.y + u.def.top)); if (x < -20 || y < -20 || x > innerWidth + 20 || y > innerHeight + 20) continue;
      const ic = u.off ? PWR : CAN, s = 2, x0 = Math.round(x + 8), y0 = Math.round(y - 22);
      ctx.fillStyle = '#0d1626'; ctx.fillRect(x0 - 2, y0 - 2, 14, 14); ctx.fillStyle = u.off ? '#a0a5ad' : '#ff6b5a';
      ic.forEach((row, r) => { for (let c = 0; c < 5; c++) if (row[c] === '#') ctx.fillRect(x0 + c * s, y0 + r * s, s, s); }); } }
  // Geparkte Jets am Flugplatz oder Träger anzeigen, ohne gegnerische Hangars aufzudecken.
  for (const h of units) {
    if (!allied(h.team, ME) || !HANGAR[h.type]) continue;
    const count = parkedAt(h).length; if (!count) continue;
    const [x, y] = toScreen(tmp.copy(h.pos).setY(h.pos.y + h.def.top));
    if (x < -48 || y < -32 || x > innerWidth + 48 || y > innerHeight + 32) continue;
    const icon = TYPES.plane.icon, s = 2, ix = Math.round(x + 12), iy = Math.round(y - 17);
    ctx.fillStyle = '#0d1626'; ctx.fillRect(ix - 3, iy - 3, 34, 17);
    ctx.fillStyle = TEAM[h.team].main;
    icon.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (row[c] === '#') ctx.fillRect(ix + c * s, iy + r * s, s, s); });
    ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; ctx.textAlign = 'left'; ctx.lineWidth = 3; ctx.strokeStyle = '#0d1626'; ctx.strokeText('×' + count, ix + 13, iy + 5);
    ctx.fillStyle = '#fff'; ctx.fillText('×' + count, ix + 13, iy + 5); ctx.textAlign = 'start';
  }
}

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
const pionCost = m => ({ clear: 'kostenlos, Wracks bringen Öl', cut: `+${PION.cutWood} Öl je Feld`, bridge: `${PION.bridgeCost} Öl je Feld, max ${PION.bridgeMax}`, canal: `${PION.canalCost} Öl je Feld, max ${PION.canalMax}`, mine: `${PION.mineCost} Öl · ${mines.filter(m => !m.dead && m.team === ME && !m.sea).length}/${PION.mineMax}`, trap: `${PION.trapCost} Öl · ${teamCount(traps, ME)}/${PION.trapMax}`, buoy: `${PION.buoyCost} Öl · ${teamCount(buoys, ME)}/${PION.buoyMax}`, dismantle: 'halbe Kosten zurück' })[m];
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
  toast(where === 'stash' ? 'Einsatz abgebrochen – Karte wieder im Vorrat.' : where === 'discard' ? 'Einsatz abgebrochen – Karte zurück im Stapel.' : 'Einsatz abgebrochen.');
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
  const t = cards.team(ME), st = t && t.stance; if (!t || !['gather', 'assault'].includes(st)) return;
  const k = tileAt(p.x, p.z); if (k < 0) return; const sea = TH[k] <= 0; // Wasser: eigener Punkt für die Schiffe
  cards.setMark(ME, sea ? st + 'Sea' : st, p); uiSfx('move'); renderRushMark(); renderCards(true);
}
function flagMesh(buoy) { const g = new THREE.Group(); part(g, B(0.08, 1.6, 0.08), '#3a3d42', 0, 0.8, 0); g.userData.flag = part(g, B(0.7, 0.42, 0.05), '#ffe14d', 0.38, 1.35, 0); part(g, buoy ? new THREE.CylinderGeometry(0.4, 0.45, 0.3, 8) : B(0.9, 0.08, 0.9), buoy ? '#e8ecf0' : '#2d2f33', 0, buoy ? 0.1 : 0.04, 0); scene.add(g); return g; }
function renderRushMark() {
  const t = cardMode && cards.state() && cards.team(ME), st = t && t.stance;
  for (const [key, sea] of [[st, false], [st + 'Sea', true]]) { const mk = t && t.marks && t.marks[key]; let m = sea ? rushSeaMesh : rushMarkMesh;
    if (!mk) { if (m) m.visible = false; continue; } if (!m) { m = flagMesh(sea); if (sea) rushSeaMesh = m; else rushMarkMesh = m; }
    if (!m.parent) scene.add(m); m.visible = true; m.position.set(mk.x, sea ? 0 : surfAt(mk.x, mk.z), mk.z); m.userData.flag.material.color.set(st === 'assault' ? '#e8453c' : '#ffe14d'); }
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
const rushName = team => team === ME ? 'Du' : colorNames[team];
let rushScoreView = null;
new ResizeObserver(([entry]) => {
  document.body.style.setProperty('--rush-score-height', `${entry.target.offsetHeight}px`);
}).observe($('rushScore'));
let rushForecastState = null, rushForecastAt = -Infinity, rushHeartAt = -Infinity, rushForecastMatch = null;
function clearRushForecast() {
  rushForecastState = null; rushForecastAt = rushHeartAt = -Infinity; rushForecastMatch = null;
  const el = $('rushForecast'), edge = $('rushEdge');
  el.hidden = true; edge.hidden = true; edge.className = '';
}
function renderRushForecast(state) {
  if (!cardMode || eco.over || menuOpen || demo) { clearRushForecast(); return; }
  const now = performance.now(), running = !params.paused && !document.hidden;
  if (rushForecastMatch !== state) { clearRushForecast(); rushForecastMatch = state; }
  if (now - rushForecastAt < 350) return;
  rushForecastAt = now;
  const prediction = cards.endForecast(simTime), speed = Math.max(.01, params.speed * GAME_SPEED);
  const eta = prediction ? prediction.seconds / speed : Infinity;
  const ownHq = units.find(u => u.alive && u.team === ME && u.type === 'hq');
  const enemyHq = units.find(u => u.alive && !allied(u.team, ME) && u.type === 'hq' && visibleAt(u.pos));
  const criticalHq = u => u && u.hp / u.def.hp <= .18 && simTime - (u.hitAt ?? -99) < 6;
  const near = eta <= (rushForecastState ? 55 : 40);
  let kind = null, critical = false, text = '';
  if (criticalHq(ownHq)) { kind = 'lose'; critical = true; text = 'Hauptquartier in Gefahr!'; }
  else if (near) {
    kind = allied(prediction.team, ME) ? 'lose' : 'win'; critical = eta <= 15;
    const seconds = Math.max(5, Math.ceil(eta / 5) * 5);
    text = kind === 'lose' ? `Niederlage droht · ca. ${seconds} s` : `Sieg in Sicht · ca. ${seconds} s`;
  } else if (criticalHq(enemyHq)) { kind = 'win'; critical = true; text = 'Gegnerisches HQ kurz vor Zerstörung!'; }
  const el = $('rushForecast'), edge = $('rushEdge'), previous = rushForecastState;
  if (!kind) { el.hidden = true; edge.hidden = true; edge.className = ''; rushForecastState = null; rushHeartAt = -Infinity; return; }
  const profile = params.graphics, reduced = profile === 'save' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.hidden = false; if (el.textContent !== text) el.textContent = text; if (el.dataset.kind !== kind) el.dataset.kind = kind;
  const edgeClass = kind + (critical ? ' critical' : '') + (reduced || !running ? ' still' : '');
  edge.hidden = false; if (edge.className !== edgeClass) edge.className = edgeClass;
  if (running && kind !== previous) { if (kind === 'win') uiSfx('rushWinNear'); else uiSfx('rushWarning'); }
  if (kind === 'lose' && critical && running && now - rushHeartAt >= 1700) { rushHeartAt = now; uiSfx('rushHeart'); }
  rushForecastState = kind;
}
function renderRushScore(state) {
  if(defenseState()){renderDefense();return;}
  const teams = Object.keys(state.teams).sort((a, b) => Number(b === ME) - Number(a === ME));
  if (rushScoreView?.state !== state) {
    const points = $('rushPoints');
    points.innerHTML = teams.map(team => `<div class="rushPoint" style="--side:${TEAM[team].main}">
      <span>${rushName(team)}</span><span class="rushValue">
        <span class="rushTrack" aria-hidden="true"><span class="rushFill"></span></span><b></b>
        <span class="rushTrend" role="img"><svg viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M6 1 11 6H8v5H4V6H1z"/></svg></span>
      </span></div>`).join('');
    rushScoreView = { state, rows: Array.from(points.children, el => ({
      el, fill: el.querySelector('.rushFill'), number: el.querySelector('b'), arrow: el.querySelector('.rushTrend'),
      trend: '', until: 0
    })) };
  }
  const now = performance.now(), scale = Math.max(cards.waitCap(), ...teams.map(team => state.teams[team].pts));
  for (const [i, team] of teams.entries()) {
    const row = rushScoreView.rows[i], pts = state.teams[team].pts;
    if (row.pts !== undefined && pts !== row.pts) {
      row.trend = pts > row.pts ? 'up' : 'down';
      row.until = now + 800;
    }
    row.pts = pts;
    const trend = now < row.until ? row.trend : '';
    if (row.el.dataset.trend !== trend) {
      row.el.dataset.trend = trend;
      row.arrow.setAttribute('aria-label', trend === 'up' ? 'Punkte steigen' : trend === 'down' ? 'Punkte fallen' : '');
    }
    row.fill.style.setProperty('--fill', pts / scale);
    const number = String(Math.ceil(pts));
    if (row.number.textContent !== number) row.number.textContent = number;
  }

  const towerKey = derricks.map(d => d.owner ?? '-').join(',');
  if (rushScoreView.towerKey !== towerKey) {
    rushScoreView.towerKey = towerKey;
    const icons = [], counts = [];
    for (const owner of [...teams, null]) {
      const n = derricks.filter(d => (d.owner || null) === owner).length;
      if (!n) continue;
      counts.push(`${owner ? rushName(owner) : 'Neutral'} ${n}`);
      const icon = `<svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"${owner ? ` style="color:${TEAM[owner].main}"` : ''}><path d="M3 1h6v2H8l2 8H8L7 7H5l-1 4H2l2-8H3zm2 4h2l-.5-2h-1z M1 11h10v2H1z" fill="currentColor"/></svg>`;
      icons.push(`<span class="rushTowerGroup">${icon.repeat(n)}<b class="rushTowerCount">${n}</b></span>`);
    }
    $('rushTowers').innerHTML = `<div class="rushTowerRow"><span aria-hidden="true">Türme</span><span class="rushTowerIcons" role="img" aria-label="Türme: ${counts.join(', ')}">${icons.join('')}</span></div>`;
  }
  renderRushForecast(state);
  const timers = cardTimers(state.teams[ME]);
  if (rushScoreView.timers !== timers) { rushScoreView.timers = timers; $('rushTimers').innerHTML = timers; }
}
function updateUi() {
  if(defenseState()){renderDefense();return;}
  if (cardMode && cards.state()) { renderRushScore(cards.state()); tutTick(); rushAutoTick(); kbShow(); renderCards(); return; }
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

// ---------- Ton: alles prozedural mit WebAudio, räumlich nach Bildschirmposition und Zoom ----------
const audio = { ctx: null, master: null, reverb: null, noise: null, loops: {}, on: true, last: {} };
function initAudio() {
  if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {}); return; }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); audio.ctx = ctx; const sr = ctx.sampleRate;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.25;
    audio.master = ctx.createGain(); audio.master.gain.value = 0.75; audio.master.connect(comp).connect(ctx.destination);
    const b = ctx.createBuffer(1, sr * 2, sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; audio.noise = b;
    // Hall: Impulsantwort aus abklingendem, nach hinten dumpfer werdendem Stereo-Rauschen (wie Echo über offenem Gelände)
    const len = Math.floor(sr * 1.8), ir = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { const k = i / len, a = 0.25 + 0.7 * k; lp = lp * a + (Math.random() * 2 - 1) * (1 - a); ch[i] = lp * Math.pow(1 - k, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1) * 2.2; } }
    const conv = ctx.createConvolver(); conv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.55; conv.connect(wet).connect(audio.master); audio.reverb = conv;
    const loop = (filterType, freq, q, osc, oscF, oscGain) => {
      const g = ctx.createGain(); g.gain.value = 0; const pan = ctx.createStereoPanner(); g.connect(pan).connect(audio.master);
      const send = ctx.createGain(); send.gain.value = 0.12; pan.connect(send).connect(conv);
      const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q; n.connect(f).connect(g); n.start();
      if (osc) { const o = ctx.createOscillator(); o.type = osc; o.frequency.value = oscF; const og = ctx.createGain(); og.gain.value = oscGain; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = oscF * 3; o.connect(of).connect(og).connect(g); o.start(); }
      return { g, pan, n };
    };
    const lfo = (type, f, depth, target) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const og = ctx.createGain(); og.gain.value = depth; o.connect(og).connect(target); o.start(); return o; };
    // Panzer: Motorbrummen + Kettenrasseln (getaktetes Bandpass-Rauschen)
    audio.loops.tank = loop('lowpass', 170, 0.7, 'sawtooth', 42, 0.35);
    { const L = audio.loops.tank, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.9; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 2.5;
      const gate = ctx.createGain(); gate.gain.value = 0.5; lfo('square', 11, 0.5, gate.gain); const lvl = ctx.createGain(); lvl.gain.value = 0.35; n.connect(f).connect(gate).connect(lvl).connect(L.g); n.start(0, 0.7); }
    // Jet: Rauschen + Turbinenpfeifen mit leichtem Vibrato
    audio.loops.plane = loop('bandpass', 950, 0.9, 'triangle', 210, 0.06);
    { const L = audio.loops.plane, o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2350; lfo('sine', 0.35, 30, o.frequency); const og = ctx.createGain(); og.gain.value = 0.035; o.connect(og).connect(L.g); o.start();
      const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; const ng = ctx.createGain(); ng.gain.value = 0.6; n.connect(f).connect(ng).connect(L.g); n.start(0, 1.1); }
    // Pionier: kleiner, hochdrehender Jeepmotor mit leisem Rattern
    audio.loops.pion = loop('lowpass', 300, 0.9, 'sawtooth', 74, 0.3);
    { const L = audio.loops.pion, o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 148; lfo('sine', 0.9, 6, o.frequency); const og = ctx.createGain(); og.gain.value = 0.05; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 520; o.connect(of).connect(og).connect(L.g); o.start();
      const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 800; f.Q.value = 1.8; const gate = ctx.createGain(); gate.gain.value = 0.5; lfo('square', 17, 0.5, gate.gain); const lvl = ctx.createGain(); lvl.gain.value = 0.16; n.connect(f).connect(gate).connect(lvl).connect(L.g); n.start(0, 0.4); }
    audio.loops.ship = loop('lowpass', 110, 0.7, 'sine', 52, 0.5);
    { const L = audio.loops.ship, n = ctx.createBufferSource(); n.buffer = b; n.loop = true; n.playbackRate.value = 0.5; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.6; const sw = ctx.createGain(); sw.gain.value = 0.15; lfo('sine', 0.18, 0.12, sw.gain); n.connect(f).connect(sw).connect(L.g); n.start(0, 0.3); }
  } catch (_) { audio.ctx = null; }
}
// iOS (auch als PWA): Ton nur nach echter Berührung (touchend/click). audioSession 'ambient': Spielton wie bei Spielen üblich –
// der Stummschalter schaltet ihn ab, Musik anderer Apps läuft weiter, und iOS zeigt keine Medienwiedergabe (Dynamic Island) an.
function unlockAudio() {
  if (!audio.on || document.hidden) { if (audio.ctx) audioSleep(); return; } // Ton aus oder App im Hintergrund: nichts starten
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) {}
  initAudio();
  const c = audio.ctx; if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  if (!audio.unlocked) { try { const b = c.createBuffer(1, 1, c.sampleRate), n = c.createBufferSource(); n.buffer = b; n.connect(c.destination); n.start(0); audio.unlocked = true; } catch (_) {} }
}
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, unlockAudio, true);
// Akku: Im Hintergrund (App gewechselt, Bildschirm aus) und bei ausgeschaltetem Ton wird der AudioContext angehalten.
// Die Motor-Schleifen (Rauschen, Oszillatoren, Hall) laufen sonst dauerhaft mit, auch wenn sie stumm geregelt sind.
function audioSleep() {
  try { if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend().catch(() => {}); } catch (_) {}
}
function audioWake() {
  if (!audio.on || document.hidden || !audio.ctx) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) {}
  if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
}
function syncAudio() { if (audio.on && !document.hidden) audioWake(); else audioSleep(); }
// Nach Hintergrund, Sperrbildschirm oder Anruf ist der Kontext oft 'suspended' oder 'interrupted'
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'game' && !demo && !eco.over && !params.paused) setPaused(true); // Spiel anhalten, damit es beim Zurückkommen nicht einfach weiterläuft
  syncAudio();
});
addEventListener('pagehide', audioSleep);
addEventListener('pageshow', syncAudio);
const zoomGain = () => Math.min(1, Math.pow(ZOOMS[zi] / 12, 1.5)); // weit herausgezoomt deutlich leiser (Zoom 8: gut die Hälfte, Zoom 2: kaum noch hörbar)
// far: 0 = direkt vor der Kamera, 1 = weit weg -> dumpfer und mehr Hall
function spatial(pos) {
  if (!pos.isVector3) return { vol: 1, pan: pos.pan || 0, far: 0 };
  const [sx, sy] = toScreen(tmp.copy(pos)), dx = (sx - innerWidth / 2) / (innerWidth / 2), dy = (sy - innerHeight / 2) / (innerHeight / 2), dd = Math.max(Math.abs(dx), Math.abs(dy));
  const att = dd < 1 ? 1 : Math.max(0, 1 - (dd - 1) * 1.5); if (att <= 0) return null;
  const far = THREE.MathUtils.clamp((1 - ZOOMS[zi] / 14) * 0.75 + Math.max(0, dd - 0.6) * 0.5, 0, 1);
  return { vol: att * zoomGain(), pan: THREE.MathUtils.clamp(dx * 0.8, -1, 1), far };
}
// Signalweg je Klang: Gain -> Luftdämpfung (Tiefpass) -> Panorama -> Master, plus Hall-Anteil
function voice(sp, delay = 0) {
  const ctx = audio.ctx, g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), far = sp.far || 0;
  f.type = 'lowpass'; f.frequency.value = 900 + 17000 * (1 - far) * (1 - far); f.Q.value = 0.5; p.pan.value = sp.pan;
  g.connect(f).connect(p).connect(audio.master);
  if (audio.reverb) { const s = ctx.createGain(); s.gain.value = 0.12 + far * 0.45; p.connect(s).connect(audio.reverb); }
  g.gain.value = 0; return { g, t: ctx.currentTime + delay };
}
function noiseBurst(sp, vol, type, f0, f1, dur, delay = 0, q = 1) {
  const ctx = audio.ctx, { g, t } = voice(sp, delay), n = ctx.createBufferSource(); n.buffer = audio.noise; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  n.connect(f).connect(g); n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
}
function thump(sp, vol, f0, f1, dur, type = 'sine', delay = 0) {
  const ctx = audio.ctx, { g, t } = voice(sp, delay), o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g); o.start(t); o.stop(t + dur + 0.05);
}
// Mündungsknall: sehr kurzer, heller Transient
function crack(sp, vol, delay = 0) { noiseBurst(sp, vol, 'highpass', 4200, 2200, 0.014 + (1 - (sp.far || 0)) * 0.01, delay, 0.7); }
function ping(sp, vol, delay = 0) { noiseBurst(sp, vol * 1.4, 'bandpass', 1100 + Math.random() * 300, 500, 0.04, delay, 1.6); thump(sp, vol * 0.5, 420 + Math.random() * 80, 260, 0.045, 'triangle', delay); } // Treffer auf Metall: kurzes, dumpfes Klacken statt Glockenklang
function canPlay(key, gap) { const now = audio.ctx.currentTime; if ((audio.last[key] || 0) > now - gap) return false; audio.last[key] = now; return true; }
function sfxShot(u) {
  if (!audio.ctx || !audio.on) return; const sp0 = spatial(u.pos); if (!sp0) return;
  const v = sp0.vol, sp = sp0, j = () => Math.random() * 0.012;
  switch (u.type) {
    case 'tank': case 'cannon': case 'hq': case 'arty': if (!canPlay(u.type, u.type === 'arty' ? 0.3 : 0.06)) return; // Kanone: Knall, Druckwelle, tiefer Wumms, Nachgrollen
      crack(sp, 0.45 * v); noiseBurst(sp, 0.6 * v, 'lowpass', 3200, 180, 0.55); thump(sp, 0.85 * v, 88, 30, 0.4); noiseBurst(sp, 0.14 * v, 'lowpass', 420, 70, 1.3, 0.05); break;
    case 'sniper': if (!canPlay('sniper',.1)) return; crack(sp,.55*v);noiseBurst(sp,.25*v,'bandpass',2400,700,.12);break;
    case 'soldier': if (!canPlay('soldier', 0.05)) return; // Gewehre des Trupps, leicht versetzt
      for (const dl of [0, 0.07 + Math.random() * 0.05, 0.17 + Math.random() * 0.08]) { crack(sp, 0.2 * v, dl); noiseBurst(sp, 0.16 * v, 'bandpass', 2000, 650, 0.09, dl, 1.2); thump(sp, 0.12 * v, 180, 70, 0.05, 'sine', dl); } break;
    case 'ifv': if (!canPlay('ifv', 0.08)) return;
      for (const dl of [0, 0.09]) { crack(sp, 0.18 * v, dl); thump(sp, 0.30 * v, 190, 80, 0.08, 'sine', dl); } break;
    case 'aa': case 'flak': case 'hqflak': case 'dflak': if (!canPlay(u.type, 0.08)) return; // Maschinenkanone: Pom-Pom-Pom
      for (let i = 0; i < 4; i++) { const dl = i * 0.12 + j(); crack(sp, 0.15 * v, dl); thump(sp, 0.42 * v, 170, 55, 0.12, 'sine', dl); noiseBurst(sp, 0.26 * v, 'lowpass', 2200, 260, 0.16, dl); } break;
    case 'bunker': if (!canPlay('bunker', 0.08)) return; // MG-Feuerstoß
      for (let i = 0; i < 6; i++) { const dl = i * 0.075 + j() * 0.5; crack(sp, 0.13 * v, dl); noiseBurst(sp, 0.15 * v, 'bandpass', 1500, 650, 0.065, dl, 1.4); thump(sp, 0.08 * v, 140, 60, 0.04, 'sine', dl); } break;
    case 'destroyer': if (!canPlay('destroyer', 0.1)) return; // Schiffsgeschütz
      crack(sp, 0.5 * v); noiseBurst(sp, 0.8 * v, 'lowpass', 2000, 100, 0.95); thump(sp, 0.95 * v, 62, 22, 0.65); noiseBurst(sp, 0.18 * v, 'lowpass', 300, 60, 1.8, 0.08); break;
    case 'cruiser': if (!canPlay('cruiser', 0.2)) return; // schwere Salve: doppelter Knall, tiefes Dröhnen, langes Nachgrollen
      for (const dl of [0, 0.09]) { crack(sp, 0.55 * v, dl); noiseBurst(sp, 0.85 * v, 'lowpass', 1800, 80, 1.1, dl); thump(sp, 1.0 * v, 52, 18, 0.8, 'sine', dl); } noiseBurst(sp, 0.24 * v, 'lowpass', 260, 50, 2.2, 0.12); break;
    case 'sub': if (!canPlay('sub', 0.25)) return; // Torpedoausstoß: dumpfer Druckstoß mit Blubbern
      thump(sp, 0.55 * v, 130, 40, 0.5); noiseBurst(sp, 0.3 * v, 'lowpass', 900, 150, 0.8); break;
    case 'speedboat': case 'lcraft': case 'engtank': if (!canPlay('speedboat', 0.06)) return; // leichtes MG, kurze Feuerstöße
      for (let i = 0; i < 3; i++) { const dl = i * 0.06 + j() * 0.5; crack(sp, 0.1 * v, dl); noiseBurst(sp, 0.12 * v, 'bandpass', 1900, 800, 0.05, dl, 1.4); } break;
    case 'bomber': if (!canPlay('bomber', 0.5)) return; thump(sp, 0.5 * v, 70, 28, 0.5); noiseBurst(sp, 0.2 * v, 'lowpass', 900, 120, 0.7); break; // Bombe klinkt aus, Einschlag kommt mit dem Treffer
    case 'mrls': if (!canPlay('mrls', 1)) return; for (let i = 0; i < 8; i++) { noiseBurst(sp, 0.11 * v, 'bandpass', 700, 2600, 0.4, i * 0.14, 1.1); thump(sp, 0.12 * v, 110, 60, 0.12, 'sine', i * 0.14); } break; // Salve: Zischen in schneller Folge
    case 'atinf': case 'heli': if (!canPlay('atinf', 0.12)) return; thump(sp, 0.35 * v, 140, 60, 0.15); noiseBurst(sp, 0.18 * v, 'bandpass', 1200, 2600, 0.3, 0.02, 1.2); break; // Panzerfaust: dumpfer Abschuss, Zischen
    case 'sam': case 'coastgun': case 'fighter': if (!canPlay('missile', 0.15)) return; noiseBurst(sp, 0.16 * v, 'bandpass', 900, 3200, 0.45, 0, 1.2); noiseBurst(sp, 0.08 * v, 'highpass', 2500, 1800, 0.25, 0.05, 0.8); break; // Lenkrakete: Zischen beim Start
    case 'plane': if (!canPlay('plane', 0.08)) return; // Bordkanone: schnelles Rattern
      for (let i = 0; i < 8; i++) { const dl = i * 0.042; noiseBurst(sp, 0.09 * v, 'bandpass', 2600, 1700, 0.035, dl, 2); thump(sp, 0.07 * v, 230, 120, 0.03, 'square', dl); } break;
  }
}
function sfxBoom(pos, size) {
  if (!audio.ctx || !audio.on || !canPlay('boom', 0.04)) return; const sp = spatial(pos); if (!sp) return;
  const dur = 0.6 + size * 0.4, v = sp.vol;
  crack(sp, 0.55 * v); noiseBurst(sp, Math.min(1, 0.5 + size * 0.2) * v, 'lowpass', 2600, 80, dur); thump(sp, 0.9 * v, 75, 20, dur * 0.8);
  noiseBurst(sp, 0.3 * v, 'lowpass', 220, 45, dur * 2.2, 0.04); // Nachgrollen
  for (let i = 0; i < 6 + size * 4; i++) noiseBurst(sp, (0.04 + Math.random() * 0.05) * v, 'highpass', 2500 + Math.random() * 3000, 1500, 0.02 + Math.random() * 0.03, 0.12 + Math.random() * dur * 0.9, 1); // Trümmer
}
// Metallklang mit unharmonischen Obertönen (Hammer auf Blech, Schraubenschlüssel)
function clang(sp, vol, f, delay = 0, dur = 0.22) { for (const [m, v] of [[1, 1], [2.76, 0.55], [5.4, 0.3]]) thump(sp, vol * v, f * m * (0.97 + Math.random() * 0.06), f * m * 0.96, dur / (1 + (m - 1) * 0.25), 'sine', delay); }
// Pionier-Arbeit: Takt der Schläge je Art und Abschlussklang
const WORK_SND = { scrap: 0.55, cut: 0.62, canal: 0.75, bridge: 0.42, dig: 0.7, weld: 0.3, repair: 0.5 };
function sfxWork(kind, pos, final) {
  if (!audio.ctx || !audio.on || !canPlay('w-' + kind + (final ? 'f' : ''), 0.06)) return; const sp = spatial(pos); if (!sp) return; const v = sp.vol;
  switch (kind) {
    case 'scrap': // Wrack zerlegen: Kratzen und dumpfe Blechschläge
      if (final) { noiseBurst(sp, 0.5 * v, 'lowpass', 1800, 150, 0.7); thump(sp, 0.6 * v, 110, 40, 0.35); clang(sp, 0.12 * v, 260, 0.02, 0.4); break; }
      noiseBurst(sp, 0.17 * v, 'bandpass', 1400, 500, 0.2, 0, 2.2); clang(sp, 0.1 * v, 330 + Math.random() * 120, 0.12); break;
    case 'cut': // Axthieb: Knacken im Holz; am Ende fällt der Baum
      if (final) { noiseBurst(sp, 0.35 * v, 'bandpass', 900, 180, 0.9, 0, 0.6); noiseBurst(sp, 0.3 * v, 'highpass', 3200, 1400, 0.6, 0.05); thump(sp, 0.65 * v, 90, 28, 0.5, 'sine', 0.35); noiseBurst(sp, 0.25 * v, 'lowpass', 700, 90, 0.5, 0.35); break; }
      crack(sp, 0.12 * v); thump(sp, 0.5 * v, 210, 80, 0.09, 'triangle'); noiseBurst(sp, 0.2 * v, 'bandpass', 1100, 400, 0.1, 0, 1.4); break;
    case 'canal': // Spaten und Bagger: Erde schaufeln; am Ende Wasser, das nachläuft
      if (final) { noiseBurst(sp, 0.3 * v, 'bandpass', 1500, 500, 0.7, 0, 0.8); noiseBurst(sp, 0.22 * v, 'highpass', 2600, 1200, 0.4, 0.1); thump(sp, 0.4 * v, 140, 45, 0.3); break; }
      noiseBurst(sp, 0.26 * v, 'lowpass', 900, 160, 0.3, 0, 0.9); thump(sp, 0.25 * v, 100, 50, 0.12, 'sine', 0.18); noiseBurst(sp, 0.1 * v, 'highpass', 2400, 1400, 0.1, 0.22); break;
    case 'bridge': // Nieten und Hämmern auf Stahl, am Ende ein satter Schlag
      if (final) { clang(sp, 0.3 * v, 300, 0, 0.45); thump(sp, 0.5 * v, 120, 40, 0.25); break; }
      clang(sp, 0.2 * v, 520 + Math.random() * 90); noiseBurst(sp, 0.08 * v, 'highpass', 3000, 2000, 0.02); clang(sp, 0.13 * v, 430 + Math.random() * 60, 0.17); break;
    case 'dig': // Mine vergraben: Scharren, am Ende zweimal scharf piepen (Zünder scharf)
      if (final) { thump(sp, 0.3 * v, 1500, 1500, 0.07, 'square'); thump(sp, 0.3 * v, 1500, 1500, 0.07, 'square', 0.16); thump(sp, 0.2 * v, 120, 60, 0.12); break; }
      noiseBurst(sp, 0.2 * v, 'bandpass', 800, 300, 0.22, 0, 1); noiseBurst(sp, 0.12 * v, 'lowpass', 500, 150, 0.12, 0.25); break;
    case 'weld': // Panzersperre: Funkenschweißen und schwere Schläge
      if (final) { clang(sp, 0.35 * v, 180, 0, 0.5); thump(sp, 0.7 * v, 80, 26, 0.4); noiseBurst(sp, 0.2 * v, 'highpass', 3500, 1800, 0.25); break; }
      noiseBurst(sp, 0.16 * v, 'highpass', 3500, 2600, 0.14, 0, 0.8); noiseBurst(sp, 0.1 * v, 'highpass', 4200, 3000, 0.07, 0.1); clang(sp, 0.09 * v, 230 + Math.random() * 70, 0.15); break;
    case 'repair': // Schraubenschlüssel: leises Ratschen und ein Ping
      noiseBurst(sp, 0.07 * v, 'bandpass', 3000, 2400, 0.03, 0, 3); noiseBurst(sp, 0.07 * v, 'bandpass', 3000, 2400, 0.03, 0.07, 3); clang(sp, 0.07 * v, 700 + Math.random() * 200, 0.16, 0.14); break;
  }
}
function sfxHit(pos, metal) {
  if (!audio.ctx || !audio.on || !canPlay('hit', 0.05)) return; const sp = spatial(pos); if (!sp) return;
  noiseBurst(sp, 0.13 * sp.vol, 'bandpass', 1800, 600, 0.09, 0, 1.2);
  if (metal && canPlay('ping', 0.25)) ping(sp, 0.05 * sp.vol); else noiseBurst(sp, 0.08 * sp.vol, 'lowpass', 600, 120, 0.15);
}
// Oberflächen-Klänge (nicht räumlich): Auswahl, Befehle, Bau, Alarm
function uiSfx(kind) {
  if (!audio.ctx || !audio.on || !canPlay('ui-' + kind, kind === 'alarm' ? 3 : kind === 'ready' || kind === 'lost' ? 0.6 : kind === 'deal' || kind === 'flip' ? 0.03 : 0.08)) return;
  const ctx = audio.ctx, t0 = ctx.currentTime;
  const tone = (f, at, dur, type = 'square', vol = 0.06, f2) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + at + dur);
    g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    o.connect(g).connect(audio.master); o.start(t0 + at); o.stop(t0 + at + dur + 0.03);
  };
  switch (kind) {
    case 'select': tone(880, 0, 0.05, 'square', 0.04); tone(1320, 0.045, 0.06, 'square', 0.035); break;
    case 'building': tone(294, 0, 0.12, 'triangle', 0.14); tone(440, 0.09, 0.14, 'triangle', 0.11); break;
    case 'move': tone(660, 0, 0.06, 'square', 0.04); tone(990, 0.055, 0.08, 'square', 0.04); break;
    case 'attack': tone(392, 0, 0.08, 'sawtooth', 0.05); tone(294, 0.07, 0.11, 'sawtooth', 0.05); break;
    case 'queue': tone(1046, 0, 0.05, 'triangle', 0.08); tone(1568, 0.045, 0.12, 'triangle', 0.07); break;
    case 'ready': tone(523, 0, 0.08, 'square', 0.04); tone(784, 0.08, 0.14, 'square', 0.04); break;
    case 'built': [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.1, 0.18, 'triangle', 0.09)); break;
    case 'place': tone(170, 0, 0.22, 'sine', 0.3, 60); noiseBurst({ pan: 0 }, 0.12, 'lowpass', 900, 120, 0.2); break;
    case 'error': tone(150, 0, 0.09, 'sawtooth', 0.06); tone(140, 0.11, 0.12, 'sawtooth', 0.06); break;
    case 'capture': [784, 988, 1175].forEach((f, i) => tone(f, i * 0.08, 0.16, 'triangle', 0.08)); break;
    case 'lost': tone(392, 0, 0.18, 'triangle', 0.09); tone(277, 0.16, 0.32, 'triangle', 0.09); break;
    // Booster öffnen
    case 'packShake': for (let k = 0; k < 6; k++) tone(90 + k * 25, k * 0.12, 0.1, 'sawtooth', 0.03 + k * 0.008); break;
    case 'packBurst': tone(180, 0, 0.25, 'square', 0.09, 60); tone(880, 0.02, 0.18, 'triangle', 0.06, 1760); tone(1320, 0.08, 0.3, 'triangle', 0.05); break;
    case 'deal': tone(520, 0, 0.04, 'square', 0.025, 780); break;
    case 'flip': tone(660, 0, 0.05, 'square', 0.04, 990); tone(1320, 0.05, 0.08, 'triangle', 0.035); break;
    case 'rushWarning': tone(175, 0, .18, 'triangle', .06); tone(130, .18, .25, 'triangle', .05); break;
    case 'rushHeart': tone(66, 0, .15, 'sine', .13); tone(53, .19, .2, 'sine', .10); break;
    case 'rushWinNear': [523, 659, 784].forEach((f, i) => tone(f, i * .12, .17, 'triangle', .045)); break;
    case 'ratingStar1': case 'ratingStar2': case 'ratingStar3': { const n = +kind.slice(-1), f = [0, 523, 659, 784][n]; tone(f, 0, .18, 'triangle', .075); tone(f * 2, .035, .22, 'triangle', .035); break; }
    case 'rareCard': tone(880, 0, 0.10, 'triangle', 0.055); tone(1320, 0.08, 0.14, 'triangle', 0.045); break;
    case 'epicCard': [440, 659, 880, 1320].forEach((f, k) => tone(f, k * 0.07, 0.19, 'triangle', 0.045)); break;
    case 'charge': tone(220, 0, 0.8, 'sawtooth', 0.04, 880); break;
    case 'newCard': [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.08, 0.16, 'square', 0.05)); tone(1047, 0.32, 0.5, 'triangle', 0.07); tone(1568, 0.32, 0.5, 'triangle', 0.04); break;
    case 'reject': tone(300, 0, 0.12, 'square', 0.04, 180); break;
    case 'done': tone(523, 0, 0.08, 'square', 0.04); tone(784, 0.08, 0.1, 'square', 0.04); tone(1047, 0.16, 0.2, 'square', 0.04); break;
    case 'warn': tone(523, 0, 0.25, 'triangle', 0.08); tone(523, 0.35, 0.25, 'triangle', 0.08); break;
    case 'alarm': for (let i = 0; i < 3; i++) { tone(420, i * 0.5, 0.25, 'sawtooth', 0.06, 640); tone(640, i * 0.5 + 0.25, 0.25, 'sawtooth', 0.06, 420); } break;
  }
}
function updateAudio() {
  if (!audio.ctx || !audio.on || document.hidden) return;
  if (audio.ctx.state !== 'running') {
    const now = performance.now();
    if (now - (audio.retryAt || 0) > 1000) { audio.retryAt = now; audio.ctx.resume().catch(() => {}); }
    return;
  }
  const t = audio.ctx.currentTime, run = audio.on && !params.paused && !eco.over && !menuOpen && !(demo && (!$('settingsBox').hidden || !$('gallery').hidden));
  for (const [kind, test] of [['tank', u => (u.type === 'tank' || u.type === 'ifv') && u.moving], ['plane', u => (u.type === 'plane' || u.type === 'fighter' || u.type === 'bomber') && u.state !== 'parked' && u.state !== 'cargo'], ['ship', u => u.def.dom === 'sea' && u.moving], ['pion', u => u.def.pion && u.moving]]) {
    let w = 0, px = 0;
    if (run) for (const u of units) { if (!u.shown || !test(u)) continue; const sp = spatial(u.pos); if (!sp) continue; w += sp.vol; px += sp.pan * sp.vol; }
    const L = audio.loops[kind], vol = w ? Math.min(1, Math.sqrt(w) * 0.3) * (kind === 'plane' ? 0.14 : kind === 'ship' ? 0.6 : kind === 'pion' ? 0.5 : 0.7) : 0;
    const pan = w ? THREE.MathUtils.clamp(px / w, -1, 1) : 0;
    if (L.lastVol == null || Math.abs(L.lastVol - vol) > 0.005) { L.g.gain.setTargetAtTime(vol, t, 0.15); L.lastVol = vol; }
    if (L.lastPan == null || Math.abs(L.lastPan - pan) > 0.01) { L.pan.pan.setTargetAtTime(pan, t, 0.15); L.lastPan = pan; }
  }
}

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
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; lpClear(); lpShown = false; const el = e.target.closest?.('[data-tip]'); if (!el || !el.closest('#cmd,#build,#cards,#defenseHand,#gallery,#endReward,#cardStash')) return; lpDown = [e.clientX, e.clientY];
    lpT = setTimeout(() => { if (tipAt(el)) { lpShown = true; clearTimeout(lpHide); } }, 420); }, true);
  document.addEventListener('pointermove', e => { if (lpT && lpDown && Math.hypot(e.clientX - lpDown[0], e.clientY - lpDown[1]) > 10) lpClear(); }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { lpClear(); if (lpShown) { clearTimeout(lpHide); lpHide = setTimeout(hide, 6000); } }, true); // bleibt nach dem Loslassen stehen, bis wieder getippt wird (höchstens 6 s)
  document.addEventListener('click', e => { if (lpShown) { lpShown = false; e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('#cmd,#build,#cards,#defenseHand,#gallery,#endReward,#cardStash')) e.preventDefault(); }, true);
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
  const id = Object.keys(TEAM).find(id => !lobby.some(p => p.id === id));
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
    v: 2, startCount: mapInfo.startCount, roster: Object.values(players), at: Date.now(), opts: { ...mapOpts }, mapName: cardMode ? `Stufe ${career.wins + 1} · ${biomeProfile(mapInfo.biome).name} · ${W}×${D}` : `${MAP_NAMES[mapInfo.type]} · ${W}×${D}`, rush: cardMode ? cards.save() : undefined, blue: mapInfo.blue, red: mapInfo.red, groundLink: mapInfo.groundLink,
    rushAir: cardMode ? { runs: [...airRuns], strikes: [...strikes], zones: [...zones], aim: rushAim } : undefined,
    eco: { oil: eco.oil, income: eco.income }, terrain: [...terrainEdits], flat: terrainFlat.slice(),
    pion: { canal: canalTiles.slice(), cut: forestCut.slice(), bridges: bridges.map(b => ({ id: b.id, team: b.team, a: b.a, b: b.b, tiles: b.tiles, dir: b.dir, ys: b.ys, ya: b.ya, yb: b.yb, built: b.built, hp: b.hp })),
      mines: mines.map(m => ({ x: m.x, z: m.z, team: m.team, sea: !!m.sea, cardPlaced:!!m.cardPlaced, seen: [...m.seen] })), traps: traps.map(t => ({ k: t.k, team: t.team, built: t.built,cardPlaced:!!t.cardPlaced,hp:t.hp })) },
    wrecks: wrecks.filter(w => w.kind === 'tank' || w.kind === 'burn' || (w.kind === 'ship' && w.shallow)).map(w => ({ type: w.type, team: w.team, kind: w.kind, x: w.pos.x, z: w.pos.z, y: w.g.position.y, h: w.g.rotation.y, rot: [w.g.rotation.x, w.g.rotation.y, w.g.rotation.z], tur: w.tur ? w.tur.rotation.y : 0, t: w.t, roll: w.roll })),
    orders: Object.fromEntries(Object.entries(controllers).map(([id,c]) => [id,c.saveOrders(idx)])),
    controllers: Object.fromEntries(Object.entries(controllers).map(([id,c]) => [id, {...c.state}])),
    wait: waitList.filter(w => idx.has(w.b)).map(w => ({ b: idx.get(w.b), type: w.type })),
    stats, simTime, sighted: [...sightedGroups], explored: explored.slice(),
    units: list.map(u => ({ type: u.type, team: u.team, x: u.pos.x, y: u.pos.y, z: u.pos.z, hp: u.hp, heading: u.heading, built: u.built, fuel: u.fuel, ammo: u.ammo, sup: u.sup, ...(cardMode ? { shotT: u.shotT, hitAt: u.hitAt, stillT: u.stillT, holdSet: u.holdSet, holdGoal: u.holdGoal } : {}), ...(u.supplyDerrick ? { supplyDerrick: derricks.indexOf(u.supplyDerrick) } : {}), off: !!u.off, starved: !!u.starved, upTo: u.upTo || null, upT: u.upT || 0, queue: [...u.queue], prodT: u.prodT, rally: u.rally ? [u.rally.x, u.rally.y, u.rally.z] : null,
      patrol: u.patrol ? u.patrol.map(p => [p.x, p.z]) : undefined, patI: u.patI, dive: u.dive || undefined, diveK: u.diveK || undefined, wave: u.wave, retreat: u.retreat, scoutWps: u.scoutWps, autoUnload: u.autoUnload, scoutCard: u.scoutCard, ferry: u.ferry, dropComp: u.dropComp, loadT: u.loadT, ferryT: u.ferryT, board: idx.get(u.board), group: u.group, seen: u.seen, anchor: [u.anchor.x, u.anchor.z], state: u.state, homeIdx: u.home && u.home.alive ? idx.get(u.home) ?? -1 : -1, wps: u.wps ? u.wps.map(p => [p.x, p.z]) : null, anchorIdx: u.anchorUnit && u.anchorUnit.alive ? idx.get(u.anchorUnit) ?? -1 : -1, carrierIdx: u.state === 'cargo' && u.carrier && u.carrier.alive ? idx.get(u.carrier) ?? -1 : -1, uid: u.uid, scouting: !!u.scouting, resupply: !!u.resupply, capt: u.capt ? derricks.indexOf(u.capt) : -1, bomb: u.bomb ? { x: u.bomb.x, z: u.bomb.z, unit: u.bomb.unit, until: u.bomb.until, ref: u.bomb.ref ? idx.get(u.bomb.ref) ?? -1 : -1 } : null, bombSince: u.bombSince, jobs: u.jobs && u.jobs.length ? u.jobs.map(j => ({ ...j, bad: undefined, b: j.b ? j.b.id : undefined })) : null, path: u.path ? u.path.map(p => [p.x, p.y]) : null })),
    derricks: derricks.map(d => ({ owner: d.owner, claim: d.claim, prog: d.prog, x: d.pos.x, z: d.pos.z, site: d.site, water: d.water })),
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
    if (cardMode) { u.shotT = d.shotT; u.hitAt = d.hitAt; u.stillT = d.stillT || 0; u.holdSet = !!d.holdSet; u.holdGoal = d.holdGoal || null; }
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
    const tower = derricks[i]; if (!tower) return;
    tower.owner = d.owner; tower.prog = Math.abs(d.prog); tower.claim = d.claim ?? d.owner ?? (s.v === 1 && d.prog ? (d.prog > 0 ? 'blue' : 'red') : null);
    if (s.v === 1 && d.redKnown) memories[2].towers.set(tower,d.redKnown);
    tower.flag.material.color.set(d.owner ? TEAM[d.owner].main : '#9aa1a8');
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
    cards.load(s.rush, oldAimId ? { [ME]: oldAimId } : {});
    airRuns.push(...(s.rushAir?.runs || [])); strikes.push(...(s.rushAir?.strikes || [])); zones.push(...(s.rushAir?.zones || []));
    // Alte Erkundungsdrohnen in laufenden Spielständen durch einen neuen Überflug ersetzen.
    for (const u of list) if (u.alive && u.scoutCard) {
      u.alive=false; scene.remove(u.g);
      const hq=units.find(b=>b.alive&&b.type==='hq'&&b.team===u.team), foe=units.find(b=>b.alive&&b.type==='hq'&&!allied(b.team,u.team));
      if(hq&&foe) startScoutFlight(u.team,simTime,hq.pos,foe.pos);
    }
    updateFog(true);
    if (s.rushAir?.aim) { rushAim = { ...s.rushAir.aim, wasPaused: true }; kbReset(); aimRender(); kbShow(); }
    $('endReward').hidden = true; camUserT = performance.now(); renderRushScore(cards.state()); renderCards(true); toast(`${cleanMapName(s.mapName)} · Spielstand geladen`);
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
$('titleBrandIcon').src = symbol('rushTank');
// Titel: Rush zeigt die nächste Stufe, die Sammlung den Stand
// Titel: Symbole in den Modus-Knöpfen, Info-Knöpfe (Tippen zeigt das Infofenster, Maus: Überfahren)
for (const [id, sym] of [['tNew', 'base'], ['tDeck','cards']]) $(id).insertAdjacentHTML('afterbegin', `<img class="tico" src="${symbol(sym)}" alt="">`);
for (const b of document.querySelectorAll('.tinfo')) b.addEventListener('click', e => { e.stopPropagation(); tipAt(b); });
function renderRushTitle() { const all = Object.keys(CARDS).length; $('tRushInfo').textContent = `Stufe ${career.wins + 1} · ${all - lockedCards().length} / ${all} Karten${career.offer ? ' · Belohnung wartet' : ''}`; $('tDeckInfo').textContent = `${activeDeckSize()} / ${deckStats({},deckStage()).max} aktive Karten · ${career.deckSettings.mode==='manual'?'Manuell':Object.values(career.deckSettings.priorities||{}).some(p=>p!=='normal')?'Personalisiert':'Automatisch'}${career.deckDraft?' · Entwurf offen':''}${career.offer?' · Booster wartet':''}`; }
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
function loadSettings() { try { const s = JSON.parse(localStorage.getItem('pixelrts-settings') || '{}'); if (isGraphicsProfile(s.graphics)) params.graphics = s.graphics; if (s.sound === false) audio.on = false; if (s.autoPause === true) params.autoPause = true; if (s.rushAuto === false) params.rushAuto = false; if (s.pixel === false) params.pixLvl = 0; if (AI_LEVELS[s.ai]) mapOpts.ai = s.ai; if (Number.isInteger(s.pixLvl) && s.pixLvl >= 0 && s.pixLvl < PX_LEVELS.length) params.pixLvl = s.pixLvl; } catch (_) {} syncSettings(); }
function saveSettings() { try { localStorage.setItem('pixelrts-settings', JSON.stringify({ graphics: params.graphics, sound: audio.on, autoPause: params.autoPause, rushAuto: params.rushAuto, pixLvl: params.pixLvl, ai: mapOpts.ai })); } catch (_) {} syncSettings(); }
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
function syncSettings() { for (const id of ['sGraphics', 'tGraphics']) $(id).value = params.graphics; document.querySelectorAll('[data-version]').forEach(el => { el.textContent = VERSION; }); for (const id of ['sSound', 'tSound', 'tMute']) $(id).setAttribute('aria-pressed', audio.on);
  $('tMute').innerHTML = `<svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="M2 6 H5 L9 2.5 V13.5 L5 10 H2 Z" fill="currentColor"/>${audio.on ? '<path d="M11 5.5 Q13 8 11 10.5 M12.5 3.5 Q16 8 12.5 12.5" stroke="currentColor" stroke-width="1.5" fill="none"/>' : '<path d="M11 5.5 L15 10.5 M15 5.5 L11 10.5" stroke="currentColor" stroke-width="1.6"/>'}</svg>`; $('tMute').setAttribute('aria-label', audio.on ? 'Ton ausschalten' : 'Ton einschalten'); $('sAuto').setAttribute('aria-pressed', params.autoPause); syncMatchOptions(); $('sRushAuto').setAttribute('aria-pressed', params.rushAuto); for (const id of ['sPixel', 'tPixel']) { const el = $(id); el.value = params.pixLvl; el.setAttribute('aria-valuetext', PX_NAMES[params.pixLvl]); el.nextElementSibling.textContent = PX_NAMES[params.pixLvl]; } }
$('tNew').addEventListener('click', () => { $('titleScr').hidden = true; demo = false; mode = 'map'; openMenu(); });
$('tContinue').addEventListener('click', continueGame);
$('tSettings').addEventListener('click', () => { $('mainBox').hidden = true; $('settingsBox').hidden = false; });
$('sBack').addEventListener('click', () => { $('mainBox').hidden = false; $('settingsBox').hidden = true; });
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
for (const id of ['sPixel', 'tPixel']) { $(id).addEventListener('input', e => setPixel(e.target.value)); $(id).addEventListener('pointerdown', e => e.stopPropagation()); $(id).addEventListener('keydown', e => e.stopPropagation()); }
$('sAuto').addEventListener('click', () => { params.autoPause = !params.autoPause; saveSettings(); });
$('sRushAuto').addEventListener('click', () => { params.rushAuto = !params.rushAuto; saveSettings(); });
$('mBack').addEventListener('click', startDemo);
$('bMain').addEventListener('click', () => { $('opts').hidden = true; $('bOpts').setAttribute('aria-expanded', 'false'); if(labBattleState)return leaveLabBattle(); saveGame(); startDemo(); });
$('endMenu').addEventListener('click', () => labBattleState ? leaveLabBattle() : startDemo());
// ---------- Ende-Board: Punkte, Tabelle, Verlaufsgraph, Teilen und Nachspielen ----------
let endGraphKey = 'army';
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function scoreOf(id) { const s = stT(id), win = stats.win ? allied(id, ME) : !allied(id, ME); return Math.max(0, Math.round(s.killV + 0.5 * s.builtV + 0.3 * s.oilIn - 0.25 * s.lostV + (win ? 1500 : 0))); }
function teamLabel(id) {
  const p = players[id]; if (id === ME) return 'Du';
  const ch = controllers[id]?.tempName?.() || '';
  return `${colorNames[id]} · ${p?.level ? AI_LEVELS[p.level].name : ''}${ch ? ' · ' + ch : ''}`;
}
function replayUrl() {
  const q = new URLSearchParams({ seed: mapOpts.seed, type: mapOpts.type, biome: biomeId(mapOpts.biome), landforms: mapOpts.landforms ? '1' : '0', baseAccess:mapOpts.baseAccess?'1':'0', landformStyle: mapOpts.landformStyle, urbanStyle: mapOpts.urbanStyle, size: mapOpts.size, format: mapOpts.format, p: Object.values(players).map(p => `${p.id}:${p.side}:${p.level || ''}`).join(',') });
  return location.origin + location.pathname + '?' + q;
}
const endRows = () => Object.keys(players).sort((a, b) => scoreOf(b) - scoreOf(a));
function renderEnd() {
  if (!cardMode) { $('end').classList.remove('rush'); $('again').textContent = 'Neue Karte'; $('again').classList.remove('primary'); $('endShare').classList.add('primary'); }
  $('endSub').textContent = `${MAP_NAMES[mapInfo.type]} · ${W}×${D} · Seed ${mapOpts.seed} · Dauer ${fmtT(simTime)}`;
  const f = v => Math.round(v).toLocaleString('de-DE');
  $('endTable').innerHTML = `<thead><tr><th>Spieler</th><th>Punkte</th><th>Gebaut</th><th>Verloren</th><th>Zerstört</th><th>Gebäude zerst.</th><th>${OIL} gefördert</th><th>Max. Armee</th></tr></thead><tbody>${endRows().map(id => { const s = stT(id);
    return `<tr><td><span class="dot" style="background:${TEAM[id].main}"></span>${teamLabel(id)}</td><td class="pts">${f(scoreOf(id))}</td><td>${s.builtN + s.bldN}</td><td>${s.lostN}</td><td>${s.killN}</td><td>${s.killB}</td><td>${f(s.oilIn)}</td><td>${f(s.peak)}</td></tr>`; }).join('')}</tbody>`;
  for (const b of document.querySelectorAll('.etabs button')) b.setAttribute('aria-pressed', b.dataset.g === endGraphKey);
  const cv = $('endGraph'), cw = Math.max(300, Math.min(720, Math.round(innerWidth - 60))); cv.width = cw; cv.height = cw < 500 ? 200 : 220;
  drawGraph(cv.getContext('2d'), 0, 0, cv.width, cv.height, endGraphKey);
}
function drawGraph(c, X, Y, Wd, Ht, key) {
  const S = stats.samples, ids = Object.keys(players), L = 44, B = 22, T = 12, R = 10;
  c.fillStyle = '#0d1626'; c.fillRect(X, Y, Wd, Ht);
  if (S.length < 2) { c.fillStyle = '#a0a5ad'; c.font = '14px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText('Zu kurz für einen Verlauf', X + 16, Y + Ht / 2); return; }
  const tMax = S[S.length - 1].t || 1, vMax = Math.max(1, ...S.flatMap(r => ids.map(id => r[id]?.[key] || 0))) * 1.08;
  const px = t => X + L + (Wd - L - R) * t / tMax, py = v => Y + Ht - B - (Ht - B - T) * v / vMax;
  c.font = '11px "Silkscreen", "Pixelify Sans", sans-serif'; c.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) { const v = vMax / 1.08 * i / 4, y = Math.round(py(v)) + 0.5; c.strokeStyle = 'rgba(44,68,104,.6)'; c.beginPath(); c.moveTo(X + L, y); c.lineTo(X + Wd - R, y); c.stroke(); c.fillStyle = '#a0a5ad'; c.textAlign = 'right'; c.fillText(v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v * 10) / 10), X + L - 6, y); }
  c.textAlign = 'center'; for (let i = 0; i <= 4; i++) { const t = tMax * i / 4; c.fillText(fmtT(t), px(t), Y + Ht - B / 2); }
  for (const id of ids) { c.strokeStyle = TEAM[id].main; c.lineWidth = id === ME ? 3 : 2; c.beginPath(); S.forEach((r, i) => { const x = px(r.t), y = py(r[id]?.[key] || 0); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
  c.lineWidth = 1; c.textAlign = 'start';
}
// Teilbild: Titel, Karte, Tabelle in Kurzform, Graph
function shareImage() {
  const cv = document.createElement('canvas'), ids = endRows(); cv.width = 1080; cv.height = 300 + ids.length * 44 + 330; const c = cv.getContext('2d');
  c.fillStyle = '#16253f'; c.fillRect(0, 0, cv.width, cv.height); c.strokeStyle = '#ffe14d'; c.lineWidth = 8; c.strokeRect(4, 4, cv.width - 8, cv.height - 8);
  c.font = '600 64px "Silkscreen", "Pixelify Sans", sans-serif'; c.textAlign = 'center'; c.fillStyle = stats.win ? '#0c4a14' : '#5a0a0a'; c.fillText(stats.win ? 'Sieg!' : 'Niederlage', cv.width / 2 + 5, 105); c.fillStyle = stats.win ? '#4dff6a' : '#ff3b3b'; c.fillText(stats.win ? 'Sieg!' : 'Niederlage', cv.width / 2, 100);
  c.fillStyle = '#f4f7fb'; c.font = '28px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText(`Pixelfront · ${MAP_NAMES[mapInfo.type]} ${W}×${D} · Seed ${mapOpts.seed}`, cv.width / 2, 160);
  c.fillStyle = '#c9d3e0'; c.font = '24px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText(`Dauer ${fmtT(simTime)}`, cv.width / 2, 200);
  c.textAlign = 'left'; c.font = '26px "Silkscreen", "Pixelify Sans", sans-serif'; let y = 260;
  for (const id of ids) { const s = stT(id); c.fillStyle = TEAM[id].main; c.fillRect(60, y - 14, 20, 20); c.fillStyle = '#f4f7fb'; c.fillText(teamLabel(id), 96, y + 2);
    c.textAlign = 'right'; c.fillStyle = '#ffe14d'; c.fillText(`${scoreOf(id).toLocaleString('de-DE')} P`, 1020, y + 2); c.fillStyle = '#c9d3e0'; c.fillText(`${s.killN + s.killB} zerstört · ${s.lostN} verloren`, 840, y + 2); c.textAlign = 'left'; y += 44; }
  drawGraph(c, 40, y + 10, 1000, 300, endGraphKey);
  return cv;
}
$('end').addEventListener('click', e => { const b = e.target.closest('.etabs button'); if (b) { endGraphKey = b.dataset.g; renderEnd(); } });
$('endShare').addEventListener('click', async () => {
  const text = `Pixelfront: ${stats.win ? 'Sieg' : 'Niederlage'} nach ${fmtT(simTime)} mit ${scoreOf(ME).toLocaleString('de-DE')} Punkten (${MAP_NAMES[mapInfo.type]} ${W}×${D}, Seed ${mapOpts.seed}). Gleiche Karte nachspielen:`, url = replayUrl();
  const blob = await new Promise(r => shareImage().toBlob(r, 'image/png')), file = blob && new File([blob], 'pixelfront-ergebnis.png', { type: 'image/png' });
  try {
    if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: 'Pixelfront', text: `${text} ${url}` });
    if (navigator.share) return await navigator.share({ title: 'Pixelfront', text, url });
  } catch (err) { if (err?.name === 'AbortError') return; }
  if (blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pixelfront-ergebnis.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Bild gespeichert, Text mit Link kopiert'); } catch (_) { toast('Bild gespeichert'); }
});
$('endReveal').addEventListener('click', () => { revealAll = true; $('end').hidden = true; $('endBack').hidden = false; updateFog(true); toast('Ganze Karte aufgedeckt'); });
$('endBack').addEventListener('click', () => { $('endBack').hidden = true; $('end').hidden = false; });
$('endReplay').addEventListener('click', () => { if(labBattleState)return restartLabBattle(); if (cardMode) return startCards(mapOpts.seed); $('end').hidden = true; const ps = Object.values(players); lobby = ps.map(({ site, ...p }) => p); if (ps.every(p => p.site >= 0)) previewSlots = ps.map(p => p.site); else previewSlots = chooseStarts(lobby) || previewSlots; closeMenu(); }); // gleiche Startplätze, auch nach geladenem Spielstand
// Nachspiel-Link: ?seed=…&type=…&size=…&format=…&p=blue:1:,red:2:normal öffnet die Kartenwahl mit diesen Einstellungen
function readReplayLink() {
  const q = new URLSearchParams(location.search); if (!q.has('seed')) return false;
  Object.assign(mapOpts, { seed: +q.get('seed') | 0, type: q.get('type') || mapOpts.type, baseAccess:q.get('baseAccess')==='1', biome: biomeId(q.get('biome')), landforms: q.get('landforms') === '1', landformStyle: q.get('landformStyle') === '2' ? 2 : 1, urbanStyle: q.get('urbanStyle') === '2' ? 2 : 1, size: +q.get('size') || mapOpts.size, format: +q.get('format') || mapOpts.format });
  const ps = (q.get('p') || '').split(',').map(s => s.split(':')).filter(([id]) => TEAM[id]).map(([id, side, level]) => ({ id, side: +side || 1, ...(level && AI_LEVELS[level] ? { level } : { human: true }) }));
  if (ps.some(p => p.human) && ps.length >= 2) lobby = ps;
  history.replaceState(null, '', location.pathname); openMenu(false); toast('Karte aus Link geladen – Start drücken'); return true;
}

document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

// ---------- Loop ----------
const clock = new THREE.Clock(), framePacer = createFramePacer();
let time = 0, uiT = 0, simTime = 0, fogT = 0, placeT = 0, saveT = 0, terrT = 0, audioT = 0;
let lastShadowAt = -Infinity, focusT = 0, focusCache = null, focusState = null, effectDt = 0, lastView = '';
// Eingaben und UI-Änderungen machen die ruhende Karte wieder zeichnungsbedürftig.
for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'keydown', 'keyup', 'click', 'change', 'resize']) addEventListener(ev, markGraphicsDirty, true);
document.addEventListener('visibilitychange', () => { framePacer.reset(); effectDt = 0; graphicsDirty = true; });
loadSettings(); applyGraphics(); lobby = defaultRoster(); startDemo();
if (new URLSearchParams(location.search).get('dev') === '1') terrainLab.open(); else readReplayLink();
renderer.setAnimationLoop(() => {
  const rawDt = Math.min(clock.getDelta(), 0.1);
  if (document.hidden) { framePacer.reset(); effectDt = 0; return; }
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
  const dt = framePacer.tick(rawDt, fps);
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
  if ((uiT += dt) > 0.3) { uiT = 0; updateUi(); updateBuild(); if (!$('army').hidden && (army.t += 0.3) >= 1.2 && performance.now() - army.touchT > 900) renderArmy(); }
  if (terrainDirty && (terrT += dt) > 0.15) { terrT = 0; terrainDirty = false; buildWorld(); }
  if (placing && (placeT += dt) > 0.5) { placeT = 0; refreshPlaceTiles(); }
  const renderNeeded = !staticView || graphicsDirty || interactive || hadMarkers || placing || T !== Tt || yaw !== yawTarget;
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
  if (!renderNeeded) return; // in ruhender Pause kein GPU-Durchlauf, UI bleibt bedienbar
  graphicsDirty = false;
  renderInterp(simAcc / SIM_DT);
  if (placeMat) placeMat.opacity = 0.7 + Math.sin(now / 260) * 0.15; updateGhost(now / 1000);
  if (!$('cmd').hidden) updatePortrait(dt);
  { for (const u of units) u.g.visible = !stowed(u) && (u.team === ME || u.shown || knownHQ(u) || demo) && !(!demo && !u.def.building && iconFor(u)); }
  if (T !== Tt) { T = Math.exp(Math.log(T) + (Math.log(Tt) - Math.log(T)) * Math.min(1, dt * 14)); if (Math.abs(T / Tt - 1) < 0.004) T = Tt; }
  updateCamera();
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
