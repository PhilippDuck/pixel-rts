import { generateTerrain } from './generator.js';
import { biomeProfile, terrainColor, rockTransition } from './biomes.js';
import { hash, vnoise } from '../math.js';
import { planOilSpots, planFrontBridges } from './world-plan.js';
import { defenseAllTowers, defenseMapOptions, DEFENSE_MAP_SIZE } from '../missions/defense.js';
import { PION } from '../game-data.js';
import { labConfig, labBattleConfig } from './config.js';

// Eigenständiges Kartenlabor: arbeitet nur mit neuen Arrays und berührt weder Partie noch Karriere.
export function setupTerrainLab(root, onPreview = null, onBattle = null) {
  const form = root.querySelector('form'), canvas = root.querySelector('canvas');
  const status = root.querySelector('[data-lab-status]'), output = root.querySelector('textarea');
  const ctx = canvas.getContext('2d');
  let lastFocus = null, lastConfig = labConfig();
  const mission=()=>root.querySelector('[data-lab-mission]')?.value;
  const read = () => {const opts=Object.fromEntries(new FormData(form));return labConfig(mission()==='defense'?defenseMapOptions(opts):{...opts,baseAccess:opts.type==='front'});};
  const write = config => {
    for (const [key, value] of Object.entries(config)) if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
    for(const key of ['type','format','sea','split','waterBias']){const el=form.elements.namedItem(key);if(el)el.disabled=mission()==='defense';}
    const forestSlider = form.elements.namedItem('forestDensity'); if(forestSlider) forestSlider.disabled = ['desert','urban'].includes(config.biome);
    for (const slider of form.querySelectorAll('input[type=range]')) slider.nextElementSibling.value = slider.value;
  };
  const mark = (x,z,color,kind,r) => {
    const px=x+r.HALF-r.X0, py=z+r.HALF-r.Z0;
    ctx.fillStyle = '#111b2b'; ctx.fillRect(px-1.8,py-1.8,3.6,3.6);
    ctx.fillStyle = color;
    if (kind === 'start') ctx.fillRect(px-1.4,py-1.4,2.8,2.8);
    else { ctx.beginPath(); ctx.arc(px,py,1.25,0,Math.PI*2); ctx.fill(); }
  };
  function draw(r,config) {
    canvas.width = r.W; canvas.height = r.D;
    const pixels = ctx.createImageData(r.W,r.D), data = pixels.data;
    let wet=0, forest=0, walls=0, dry=0;
    const profile=biomeProfile(r.mapInfo.biome),palette=profile.palette;
    const rockBlend=rockTransition(r);
    const legend=root.querySelector('[data-lab-forest]');if(legend)legend.style.background=palette.crowns[0];
    for(let j=r.Z0;j<r.Z1;j++) for(let i=r.X0;i<r.X1;i++) {
      const k=j*r.N+i,h=r.TH[k];
      if(h<=0)wet++;else {dry++;if(r.WALL[k])walls++;else if(r.FOREST[k])forest++;}
      const color = r.urban?.blocked[k] ? '#646169' : r.urban?.road[k] ? '#555b61' : terrainColor(palette,h,r.WD[k],r.WALL[k],r.WALL[k]?hash(i,j)>.5:vnoise(i*.3,j*.3)>.5,r.FOREST[k],rockBlend?.[k]||0);
      const rgb = parseInt(color.slice(1),16);
      const p=((j-r.Z0)*r.W+(i-r.X0))*4; data.set([rgb>>16,(rgb>>8)&255,rgb&255,255],p);
    }
    ctx.putImageData(pixels,0,0);
    for(const t of r.urban?.trees||[]){ctx.fillStyle='#547b3e';ctx.fillRect(t.x+r.HALF-r.X0-.5,t.z+r.HALF-r.Z0-.5,1,1);}
    const all=[...r.mapInfo.sites.blue,...r.mapInfo.sites.red];
    all.forEach(([x,z],i)=>mark(x,z,i<r.mapInfo.sites.blue.length?'#78b7ff':'#ff7570','start',r));
    const defending=mission()==='defense'&&config.startCount===2;
    const p0=all[0],p1=all[1],planned=defending&&p0&&p1?defenseAllTowers(r,{x:p0[0],z:p0[1]},{x:p1[0],z:p1[1]}):null;
    const oil=defending?(planned||[]).map(p=>[p.x,p.z,-1,false,p.side]):planOilSpots(r,config,config.startCount);
    const bridges=config.type==='front'&&config.split>0?planFrontBridges(r,config.split,PION.bridgeMax):[];
    for(const p of bridges)for(const k of p.water){ctx.fillStyle='#c39969';ctx.fillRect(k%r.N-r.X0,Math.floor(k/r.N)-r.Z0,1,1);}
    for(const [x,z,,water,side] of oil)mark(x,z,defending?(side===0?'#77aaff':'#ff7777'):water?'#8ce5ef':'#ffe05b','oil',r);
    const pct=(a,b)=>Math.round(a/Math.max(1,b)*100);
    const forms=(r.mapInfo.landforms||[]).map(f=>({canyon:'Canyon',rocks:'Felsfeld',mountains:'Gebirgszug'}[f.kind])).join(', ');
    status.textContent = `${defending?'Landschlacht · ':''}${profile.name} · ${r.W} × ${r.D} · ${wet? pct(wet,wet+dry):0} % Wasser · ${pct(forest,dry)} % Wald auf Land · ${pct(walls,dry)} % Fels · ${all.length} Starts · ${oil.filter(p=>!p[3]).length} Land- / ${oil.filter(p=>p[3]).length} Wasser-Bohrtürme · ${bridges.length} Brücken · ${r.mapInfo.allLinked?'Landverbindung':'Teils getrennt'}${forms?' · '+forms:''}${r.urban?' · '+r.urban.buildings.length+' Gebäude · '+r.urban.trees.length+' Bäume':''}`;
  }
  function generate() {
    const config=read(); write(config);
    try {
      const {startCount,...opts}=config;
      const terrain=generateTerrain(opts,startCount);
      draw(terrain,config); lastConfig=config; output.value=JSON.stringify(config,null,2);
      return config;
    } catch(err) { status.textContent='Erzeugung fehlgeschlagen: '+err.message; }
  }
  form.addEventListener('submit', e=>{e.preventDefault();generate();});
  form.addEventListener('input',e=>{
    if(e.target.name==='biome') { const config=read(); write({...config,...biomeProfile(config.biome).parameters}); }
    if(e.target.type==='range')e.target.nextElementSibling.value=e.target.value;
    status.textContent='Parameter geändert – mit „Karte erzeugen“ übernehmen.';
  });
  root.querySelector('[data-lab-random]').addEventListener('click',()=>{form.elements.seed.value=Math.floor(Math.random()*1000000);generate();});
  root.querySelector('[data-lab-reset]').addEventListener('click',()=>{write(labConfig());generate();});
  root.querySelector('[data-lab-copy]').addEventListener('click',async()=>{
    try {await navigator.clipboard.writeText(output.value);status.textContent='Konfiguration kopiert.';}
    catch {output.focus();output.select();status.textContent='Konfiguration markiert – manuell kopieren.';}
  });
  root.querySelector('[data-lab-import]').addEventListener('click',()=>{try{write(labConfig(JSON.parse(output.value)));generate();}catch{status.textContent='Ungültiges Konfigurations-JSON.';}});
  root.querySelector('[data-lab-3d]')?.addEventListener('click',()=>{const config=generate();if(config&&onPreview)onPreview({...config,...(mission()==='defense'?{testMission:'defense'}:{})});});
  root.querySelector('[data-lab-mission]')?.addEventListener('change',()=>{if(mission()==='defense'){form.elements.format.value='1';form.elements.size.value=String(DEFENSE_MAP_SIZE);}generate();});
  root.querySelector('[data-lab-battle]')?.addEventListener('click',()=>{
    const config=generate();if(!config||!onBattle)return;
    if(config.startCount!==2){status.textContent='Testkampf unterstützt derzeit genau zwei Startplätze.';return;}
    const battle=labBattleConfig({mission:root.querySelector('[data-lab-mission]')?.value,stage:root.querySelector('[data-lab-stage]')?.value,deck:root.querySelector('[data-lab-deck]')?.value});
    onBattle({...config},battle);
  });
  function close(){root.hidden=true;lastFocus?.focus();}
  root.querySelector('[data-lab-close]').addEventListener('click',close);
  root.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'||e.key==='F9'){e.preventDefault();close();}else if(e.key==='Tab'){const focusable=[...root.querySelectorAll('button,select,input,textarea')].filter(el=>!el.disabled);const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
  return {
    open(){if(!root.hidden)return; lastFocus=document.activeElement;root.hidden=false;write(lastConfig);generate();root.querySelector('[data-lab-close]').focus();},
    close,
    toggle(){if(root.hidden)this.open();else close();}
  };
}


// Großzügiges Zeitfenster für fünf echte Taps auf derselben Versionszeile.
export function createDevTapCounter(open, now = () => performance.now()) {
  let taps = [], lastTarget = null;
  return target => {
    const t = now();
    if (target !== lastTarget) { taps = []; lastTarget = target; }
    taps = taps.filter(x => t - x < 6000);
    taps.push(t);
    if (taps.length >= 5) { taps = []; open(); }
  };
}
