import { generateTerrain } from './generator.js';
import { labConfig } from './config.js';

// Eigenständiges Kartenlabor: arbeitet nur mit neuen Arrays und berührt weder Partie noch Karriere.
export function setupTerrainLab(root) {
  const form = root.querySelector('form'), canvas = root.querySelector('canvas');
  const status = root.querySelector('[data-lab-status]'), output = root.querySelector('textarea');
  const ctx = canvas.getContext('2d');
  let lastFocus = null, lastConfig = labConfig();
  const read = () => labConfig(Object.fromEntries(new FormData(form)));
  const write = config => {
    for (const [key, value] of Object.entries(config)) if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
    for (const slider of form.querySelectorAll('input[type=range]')) slider.nextElementSibling.value = slider.value;
  };
  const mark = (x,z,color,kind,r) => {
    const px=x+r.HALF-r.X0, py=z+r.HALF-r.Z0;
    ctx.fillStyle = '#111b2b'; ctx.fillRect(px-1.8,py-1.8,3.6,3.6);
    ctx.fillStyle = color;
    if (kind === 'start') ctx.fillRect(px-1.4,py-1.4,2.8,2.8);
    else { ctx.beginPath(); ctx.arc(px,py,1.25,0,Math.PI*2); ctx.fill(); }
  };
  function draw(r) {
    canvas.width = r.W; canvas.height = r.D;
    const pixels = ctx.createImageData(r.W,r.D), data = pixels.data;
    let wet=0, forest=0, walls=0, dry=0;
    for(let j=r.Z0;j<r.Z1;j++) for(let i=r.X0;i<r.X1;i++) {
      const k=j*r.N+i,h=r.TH[k]; let rgb;
      if(h<=0){ wet++; rgb=r.WD[k]<=1?[91,174,210]:r.WD[k]<=2?[59,142,188]:[39,96,149]; }
      else { dry++; if(r.WALL[k]) {walls++;rgb=[118,111,104];}
        else if(r.FOREST[k]) {forest++;rgb=[40,99,56];}
        else if(h<=.5)rgb=[222,203,148];
        else if(h>=3.75)rgb=[229,237,241];
        else if(h>=3)rgb=[149,144,134];
        else rgb=[98+Math.round(h*9),150+Math.round(h*9),67+Math.round(h*3)];}
      const p=((j-r.Z0)*r.W+(i-r.X0))*4; data.set([...rgb,255],p);
    }
    ctx.putImageData(pixels,0,0);
    const all=[...r.mapInfo.sites.blue,...r.mapInfo.sites.red];
    all.forEach(([x,z],i)=>mark(x,z,i<r.mapInfo.sites.blue.length?'#78b7ff':'#ff7570','start',r));
    for(const [x,z] of r.mapInfo.oilSpots)mark(x,z,'#ffe05b','oil',r);
    const pct=(a,b)=>Math.round(a/Math.max(1,b)*100);
    status.textContent = `${r.W} × ${r.D} · ${wet? pct(wet,wet+dry):0} % Wasser · ${pct(forest,dry)} % Wald auf Land · ${pct(walls,dry)} % Fels · ${all.length} Starts · ${r.mapInfo.oilSpots.length} Land-Bohrtürme · ${r.mapInfo.allLinked?'Landverbindung':'Teils getrennt'}`;
  }
  function generate() {
    const config=read(); write(config);
    try {
      const {startCount,...opts}=config;
      const terrain=generateTerrain(opts,startCount);
      draw(terrain); lastConfig=config; output.value=JSON.stringify(config,null,2);
    } catch(err) { status.textContent='Erzeugung fehlgeschlagen: '+err.message; }
  }
  form.addEventListener('submit', e=>{e.preventDefault();generate();});
  form.addEventListener('input',e=>{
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
