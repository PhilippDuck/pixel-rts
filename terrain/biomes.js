import { hash } from '../math.js';

// Klima und Material sind unabhängig von der Kartentopologie und Missionsregeln.
const palette = (p) => Object.freeze({...p, crowns:Object.freeze(p.crowns), ground:Object.freeze(p.ground), rock:Object.freeze(p.rock), water:Object.freeze(p.water), strata:Object.freeze(p.strata)});
export const BIOMES = Object.freeze({
  grassland: Object.freeze({name:'Grasland', parameters:Object.freeze({waterBias:0,forestDensity:1,reliefScale:1,mountainScale:1}), palette:palette({
    shore:'#ead59c', ground:['#6aae44','#7cc04f'], high:'#8c8378', peak:'#eef2f5', rock:['#776d64','#857a70'], water:['#78c8ef','#58b0e3','#3b8fd1'],
    crowns:['#3f8f3a','#4ea343','#2f7a3a'], trunk:'#6b4a2f', strata:['#2f78b8','#a08a62','#7a5f45'], vegetationScale:1
  })}),
  desert: Object.freeze({name:'Wüste', parameters:Object.freeze({waterBias:0,forestDensity:0,reliefScale:.75,mountainScale:.85}), palette:palette({
    shore:'#f1d9a0', ground:['#d5af70','#e5c58a'], high:'#b78a5c', peak:'#a47853', rock:['#9b704d','#b18860'], water:['#77c6d7','#539dbf','#397fa9'],
    crowns:['#74834b','#8c9450','#697639'], trunk:'#8d6745', strata:['#347da3','#c09862','#a97b4e'], vegetationScale:.65
  })}),
  winter: Object.freeze({name:'Winterlandschaft', parameters:Object.freeze({waterBias:0,forestDensity:.85,reliefScale:1.15,mountainScale:1.25}), palette:palette({
    shore:'#d8e5e9', ground:['#d5e4e9','#f0f5f7'], high:'#c0cad2', peak:'#fafcfe', rock:['#768391','#9eabb2'], water:['#8bc5d8','#639eb9','#3d7398'],
    crowns:['#497368','#6a8b83','#b9cbd0'], trunk:'#695a50', strata:['#477e9d','#a3a7a0','#7b8588'], vegetationScale:1.05
  })}),
  urban: Object.freeze({name:'Stadtgebiet', parameters:Object.freeze({waterBias:-.12,forestDensity:0,reliefScale:.55,mountainScale:.75}), palette:palette({
    shore:'#b1a9a1', ground:['#a5a298','#b5b0a4'], high:'#888783', peak:'#d4d0ca', rock:['#777572','#8d8a82'], water:['#83a9b9','#5d899f','#436c83'],
    crowns:['#607648','#718655','#526842'], trunk:'#6b5945', strata:['#3d7189','#91867b','#746b62'], vegetationScale:.8
  })}),
  forest: Object.freeze({name:'Waldgebiet', parameters:Object.freeze({waterBias:0,forestDensity:1.65,reliefScale:.95,mountainScale:1}), palette:palette({
    shore:'#c9b88b', ground:['#597c40','#72934f'], high:'#858579', peak:'#d9e0da', rock:['#696b60','#85867b'], water:['#71baca','#4d99b5','#356f97'],
    crowns:['#254c32','#3a6d3d','#2e5a35'], trunk:'#60452e', strata:['#326f9d','#8c7753','#6c533b'], vegetationScale:1.15
  })})
});
export const biomeId = id => Object.hasOwn(BIOMES,id) ? id : 'grassland';
export const biomeProfile = id => BIOMES[biomeId(id)];
// Farbwahl ist für 3D-Welt und Labor identisch. Waldfläche wird in 3D separat durch Modelle dargestellt.
export function terrainColor(p, h, depth, wall, variation, forest = false, rockBlend = 0) {
  if(h<=0)return p.water[depth===1?0:depth===2?1:2];
  if(wall)return p.rock[variation?1:0];
  if(forest)return p.crowns[0];
  const base=h<=.5?p.shore:h<3?p.ground[variation?1:0]:h<3.75?p.high:p.peak;
  if(!rockBlend)return base;
  const a=parseInt(base.slice(1),16),b=parseInt(p.rock[variation?1:0].slice(1),16);
  return '#'+[16,8,0].map(s=>Math.round(((a>>s)&255)*(1-rockBlend)+((b>>s)&255)*rockBlend).toString(16).padStart(2,'0')).join('');

}
// Biome-Abwechslung: ab Stufe 2 rotieren Wüste, Winter, Wald, Stadt und Grasland.
// Die spätere Kampagne ersetzt diese Auswahl durch den gespeicherten MissionDescriptor.
export const rushBiome = stage => stage >= 2 ? ['desert','winter','forest','urban','grassland'][(stage-2)%5] : 'grassland';

// Seltene Wüstendekoration: nur optisch, keine Walddeckung, keine Wegsperren.
// Seed und Kachel bestimmen die Auswahl; keine Änderung an den Geländerasterdaten.
export function desertDecorations({N,HALF,X0,X1,Z0,Z1,TH,WALL,BLOCK,mapInfo}, seed) {
  if (mapInfo.biome !== 'desert') return [];
  const out = [], sites = [...mapInfo.sites.blue,...mapInfo.sites.red], wells = mapInfo.oilSpots || [];
  for(let j=Z0;j<Z1;j++) for(let i=X0;i<X1;i++) {
    const k=j*N+i, h=TH[k], x=i-HALF+.5, z=j-HALF+.5;
    if(h<=0 || WALL[k] || BLOCK[k]) continue;
    const r=hash(k,seed+913);
    if(r>=.035) continue;
    if(sites.some(([a,b])=>Math.hypot(x-a,z-b)<8) || wells.some(([a,b])=>Math.hypot(x-a,z-b)<3)) continue;
    let coastal=false;
    for(let dj=-2;dj<=2;dj++) for(let di=-2;di<=2;di++){
      if(Math.abs(di)+Math.abs(dj)>2 || i+di<X0 || i+di>=X1 || j+dj<Z0 || j+dj>=Z1) continue;
      const nh=TH[(j+dj)*N+i+di]; if(nh<=0 && nh>-99) coastal=true;
    }
    const kind = coastal && r<.007 ? 'palm' : r<.017 ? 'rock' : r<.031 ? 'cactus' : 'dead';
    if(kind!=='rock' && h>=3) continue;
    if(out.some(p=>Math.hypot(x-p.x,z-p.z)<(kind==='palm'&&p.kind==='palm'?7:2))) continue;
    out.push({kind,x,z,scale:.75+hash(k,seed+917)*.4,yaw:hash(k,seed+919)*Math.PI*2});
  }
  return out;
}

// Farbliche Vorberge im Grasland: felsiges Material läuft über vier Landkacheln aus.
export function rockTransition({N,TH,WALL,mapInfo}) {
  if(biomeId(mapInfo.biome)!=='grassland')return null;
  const dist=new Uint8Array(N*N).fill(255),q=[],blend=new Float32Array(N*N);
  for(let k=0;k<WALL.length;k++)if(WALL[k]&&TH[k]>0){dist[k]=0;q.push(k);}
  for(let at=0;at<q.length;at++){
    const k=q[at],d=dist[k],i=k%N,j=(k/N)|0;
    if(d>=4)continue;
    for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=i+di,z=j+dj,n=z*N+x;
      if(x<0||x>=N||z<0||z>=N||TH[n]<=0||dist[n]!==255)continue;
      dist[n]=d+1;q.push(n);
      blend[n]=Math.max(0,[0,.88,.61,.34,.13][d+1]+(hash(x,z)-.5)*.10);
    }
  }return blend;
}
