import { hash, seeded, N4 } from '../math.js';

// Zusätzliche trockene Felsformationen, unabhängig von Küste und Kartengröße.
export function addLandforms({N,HALF,X0,X1,Z0,Z1,TH,WALL}, sites, seed, biome) {
  const R=seeded(seed*37+821), W=X1-X0,D=Z1-Z0;
  const inMap=(i,j)=>i>=X0&&i<X1&&j>=Z0&&j<Z1;
  const free=k=>TH[k]>0&&!WALL[k];
  const labels=()=>{
    const ids=new Int32Array(N*N).fill(-1);let id=0;
    for(let j=Z0;j<Z1;j++)for(let i=X0;i<X1;i++){
      const k=j*N+i;if(!free(k)||ids[k]>=0)continue;
      const q=[k];ids[k]=id;
      for(let at=0;at<q.length;at++){
        const p=q[at],x=p%N,z=(p/N)|0;
        for(const [dx,dz] of N4){const a=x+dx,b=z+dz,n=b*N+a;
          if(inMap(a,b)&&ids[n]<0&&free(n)&&Math.abs(TH[p]-TH[n])<=.5){ids[n]=id;q.push(n);}
        }
      }id++;
    }return ids;
  };
  let before=labels();
  const preserves=after=>{
    const seen=new Map();
    for(let k=0;k<before.length;k++)if(before[k]>=0&&after[k]>=0){
      const old=before[k],next=after[k];
      if(seen.has(old)&&seen.get(old)!==next)return false;
      seen.set(old,next);
    }
    return true;
  };
  const desert=biome==='desert', target=Math.max(1,Math.min(4,Math.round(W*D/2600)));
  const placed=[];
  for(let n=0;n<target;n++){
    const preferCanyon=desert&&R()<.55;
    for(let attempt=0;attempt<40;attempt++){
      const canyon=preferCanyon&&attempt<28;
      const cx=X0+3+R()*(W-6),cz=Z0+3+R()*(D-6),a=R()*Math.PI;
      const len=Math.min(D*.65,8+R()*9), half=len/2;
      if(placed.some(p=>Math.hypot(cx-p.x,cz-p.z)<len+3))continue;
      const cs=Math.cos(a),sn=Math.sin(a), radius=canyon?1.4:1.5+R();
      const rock=[], floor=[], sides=[0,0];let bad=false;
      const bound=Math.ceil(half+radius+5);
      for(let j=Math.floor(cz)-bound;j<=cz+bound;j++)for(let i=Math.floor(cx)-bound;i<=cx+bound;i++){
        const dx=i-cx,dz=j-cz,t=dx*cs+dz*sn,v=-dx*sn+dz*cs-Math.sin(t*.38)*1.2;
        if(Math.abs(t)>half)continue;
        const taper=Math.min(1,(half-Math.abs(t))*.7+.25);
        const edge=radius*taper+(hash(i,j)-.5)*.65;
        const wall=canyon?Math.abs(Math.abs(v)-3.2)<edge:Math.abs(v)<edge;
        const bed=canyon&&Math.abs(v)<1.35&&Math.abs(t)<half-1;
        if(!wall&&!bed)continue;
        if(!inMap(i,j)){if(canyon)bad=true;continue;}
        const k=j*N+i,x=i-HALF+.5,z=j-HALF+.5;
        if(!free(k)||sites.some(([sx,sz])=>Math.hypot(x-sx,z-sz)<9)){if(canyon)bad=true;continue;}
        if(wall){rock.push(k);sides[v<0?0:1]++;}
        else if(bed)floor.push(k);
      }
      if(bad||rock.length<(canyon?16:9)||(canyon&&(Math.min(...sides)<7||floor.length<6)))continue;
      const old=rock.map(k=>TH[k]), oldFloor=floor.map(k=>TH[k]);
      for(const k of rock){WALL[k]=1;TH[k]=Math.max(TH[k],desert?3.5:3.8);}
      // Canyonboden vorsichtig absenken, ohne zusätzliche unpassierbare Stufen.
      for(const k of floor){
        const i=k%N,j=(k/N)|0;
        let h=Math.max(.5,TH[k]-.5);
        for(const [di,dj] of N4)if(inMap(i+di,j+dj)&&free(k+dj*N+di))h=Math.max(h,TH[k+dj*N+di]-.5);
        TH[k]=Math.min(TH[k],h);
      }
      const after=labels();
      if(!preserves(after)){rock.forEach((k,i)=>{WALL[k]=0;TH[k]=old[i];});floor.forEach((k,i)=>TH[k]=oldFloor[i]);continue;}
      before=after;placed.push({kind:canyon?'canyon':desert?'rocks':'mountains',x:cx,z:cz,tiles:rock.length});break;
    }
  }
  return placed.map(({kind,x,z,tiles})=>({kind,x:x-HALF+.5,z:z-HALF+.5,tiles}));
}
