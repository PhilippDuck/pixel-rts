import { hash, seeded, N4 } from '../math.js';

// Stadtviertel aus zusammenhängenden Straßen, Häuserblöcken und offenen Plätzen.
// Gebäude werden erst nach den Missionszielen gesetzt und dürfen vorhandene Landwege nicht trennen.
export function generateUrban({N,HALF,X0,X1,Z0,Z1,TH,WALL,BLOCK,baseAccess},sites,wells,seed,style=2){
  const dense=style!==1;
  const road=new Uint8Array(N*N),blocked=new Uint8Array(N*N),cover=new Uint8Array(N*N),buildings=[];
  const R=seeded(seed*71+925),ox=Math.floor(R()*8),oz=Math.floor(R()*8);
  const inMap=(x,z)=>x>=X0&&x<X1&&z>=Z0&&z<Z1;
  const free=k=>TH[k]>0&&!WALL[k]&&!blocked[k];
  const mod=(x)=>((x%8)+8)%8;
  const protectedAt=(i,j)=>!!baseAccess?.[j*N+i]||sites.some(([x,z])=>Math.hypot(i-HALF+.5-x,j-HALF+.5-z)<9)||wells.some(([x,z])=>Math.hypot(i-HALF+.5-x,j-HALF+.5-z)<3.5);
  for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
    const k=j*N+i;
    if(free(k)&&(mod(i-ox)<2||mod(j-oz)<2))road[k]=1;
  }
  const labels=()=>{
    const ids=new Int32Array(N*N).fill(-1);let id=0;
    for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
      const k=j*N+i;if(!free(k)||ids[k]>=0)continue;
      const q=[k];ids[k]=id;
      for(let at=0;at<q.length;at++){
        const c=q[at],x=c%N,z=(c/N)|0;
        for(const [dx,dz] of N4){const a=x+dx,b=z+dz,n=b*N+a;
          if(inMap(a,b)&&ids[n]<0&&free(n)&&Math.abs(TH[c]-TH[n])<=.5){ids[n]=id;q.push(n);}
        }
      }id++;
    }return ids;
  };
  let baseline=labels();
  const preserve=()=>{
    const next=labels(),seen=new Map();
    for(let k=0;k<baseline.length;k++)if(baseline[k]>=0&&next[k]>=0){
      if(seen.has(baseline[k])&&seen.get(baseline[k])!==next[k])return false;
      seen.set(baseline[k],next[k]);
    }baseline=next;return true;
  };
  // Kleine Häusergruppen je Block; unbebaute Viertel ergeben Plätze und Parks.
  for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
    if(mod(i-ox)!==3||mod(j-oz)!==3||R()<(dense?.07:.23))continue;
    for(const [dx,dz] of [[0,0],[3,0],[0,3],[3,3]]){
      if(R()<(dense?.09:.22))continue;
      const x=i+dx,z=j+dz,w=2,h=2+(dz===0&&R()<.35?1:0),tiles=[];
      if(!inMap(x,z)||!inMap(x+w-1,z+h-1))continue;
      const base=TH[z*N+x];
      for(let dj=0;dj<h;dj++)for(let di=0;di<w;di++){
        const a=x+di,b=z+dj,k=b*N+a;
        if(free(k)&&!road[k]&&!protectedAt(a,b)&&Math.abs(TH[k]-base)<=.5)tiles.push(k);
      }
      if(tiles.length!==w*h)continue;
      tiles.forEach(k=>blocked[k]=1);
      if(!preserve()){tiles.forEach(k=>blocked[k]=0);continue;}
      tiles.forEach(k=>BLOCK[k]=1);
      const height=.9+R()*2.1,ruin=R()<(dense?.22:.3),tone=Math.floor(R()*(dense?6:3));
      const tall=dense&&!ruin&&hash(x+seed,z+17)<.25;
      buildings.push({x:x-HALF+w/2,z:z-HALF+h/2,w,d:h,height:tall?3.4+hash(x,z+seed)*2.1:height,ruin,tone});
    }
  }
  for(let k=0;k<blocked.length;k++)if(blocked[k]){
    const i=k%N,j=(k/N)|0;
    for(const [di,dj] of N4){const x=i+di,z=j+dj,n=z*N+x;if(inMap(x,z)&&free(n)&&!road[n])cover[n]=1;}
  }
  // Einzelbäume als Dekoration im Hof und am Straßenrand, ohne Wald-Mobilitätsregel.
  const trees=[];
  for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
    const k=j*N+i,x=i-HALF+.5,z=j-HALF+.5;
    if(!free(k)||road[k]||protectedAt(i,j)||hash(k,seed+521)>=.045)continue;
    if(trees.some(t=>Math.hypot(x-t.x,z-t.z)<3))continue;
    trees.push({x,z,scale:.75+hash(k,seed+523)*.35});
  }
  return {road,blocked,cover,buildings,trees};
}
