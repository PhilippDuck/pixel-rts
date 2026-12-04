() => {
 const CFG = __CFG__;
 demo=false; mode='game'; Object.assign(mapOpts,{size:CFG.size,format:2,type:CFG.type,seed:CFG.seed}); generateWorld(2); lobby=defaultRoster(); const rl=lobby.find(p=>p.id!=='blue'); rl.level=CFG.level; previewSlots=[0,mapInfo.sites.blue.length]; startGame();
 params.paused=false; eco.over=false;
 const red=controllers.red, bh=units.find(u=>u.team==='blue'&&u.type==='hq'), rh=units.find(u=>u.team==='red'&&u.type==='hq');
 const sgn=bh.pos.x<0?1:-1; const ok=k=>TH[k]>0&&!WALL[k]&&!FOREST[k]&&!BLOCK[k];
 const mine=(t)=>units.filter(u=>u.team==='blue'&&u.alive&&u.type===t), enemies=()=>units.filter(u=>u.team==='red'&&u.alive);
 const log=[]; const L=(t,m)=>log.push(Math.round(t)+'s '+m);
 let seenOps=new Set(), lastOpState={}; let atk=false, nextThink=0, build={fac:0,can:0,flak:0,air:0}, kills0=0;
 const place=(type,dx,dz)=>{ const c=TYPES[type].cost; if(eco.oil<c) return null; const f=findTile(bh.pos.x+sgn*dx,bh.pos.z+dz,ok,7,false); if(!f) return null; eco.oil-=c; const b=placeBuilding('blue',type,f[0],f[1]); return b; };
 const q=(b,t)=>{ if(b&&b.built>=1&&b.queue.length<3&&eco.oil>=TYPES[t].cost) queueUnit(b,t); };
 let t=0, res=null;
 while(t<CFG.T && !eco.over){
   t+=0.2; simTime=t; updateUnits(0.2,t,0.2); updateMission(0.2,t); updateFx(0.2,0.2);
   if(t>=nextThink){ nextThink=t+3;
     const facs=mine('factory'), sold=mine('soldier'), tanks=mine('tank'), aas=mine('aa'), arts=mine('arty'), pio=mine('pioneer');
     const en=enemies(), near=en.filter(e=>Math.hypot(e.pos.x-bh.pos.x,e.pos.z-bh.pos.z)<26 && !e.def.building);
     const eAir=en.filter(e=>e.def.dom==='air').length;
     // Wirtschaft: Infanterie sammelt Bohrinseln
     const taken=new Set(); for(const s of sold) if(s.dTgt&&s.dTgt.owner!=='blue') taken.add(s.dTgt);
     for(const s of sold){ if(s.path&&s.path.length) continue; if(s.dTgt&&s.dTgt.owner!=='blue'&&Math.hypot(s.dTgt.pos.x-s.pos.x,s.dTgt.pos.z-s.pos.z)<2.5) continue; const d=derricks.filter(d=>!d.water&&d.owner!=='blue'&&!taken.has(d)).sort((a,b)=>Math.hypot(a.pos.x-s.pos.x,a.pos.z-s.pos.z)-Math.hypot(b.pos.x-s.pos.x,b.pos.z-s.pos.z))[0]; if(d){ s.dTgt=d; taken.add(d); const g=findTile(d.pos.x,d.pos.z,ok,3,false); if(g) s.path=findPath(s,g[0],g[1]); } }
     if(sold.length+(bh.queue.filter(x=>x==='soldier').length)<CFG.sold && (derricks.filter(d=>!d.water&&d.owner!=='blue').length>taken.size||t<30)) q(bh,'soldier');
     // Aufbau
     if(facs.length+build.fac<1 && t>2){ if(place('factory',5,4)) build.fac++; }
     else if(t>60 && facs.length<2 && facs.every(f=>f.built>=1) && eco.oil>260){ if(place('factory',6,-5)) build.fac++; }
     if(t>150 && mine('cannon').length<2 && eco.oil>300){ place('cannon',-2,5); place('cannon',-2,-5); }
     if(eAir>0 && mine('flak').length<2 && eco.oil>200) place('flak',3,0);
     // Produktion
     for(const f of facs){ if(eAir>1 && aas.length<3 && f.queue.length<2) q(f,'aa'); else if(arts.length<2 && tanks.length>8 && f.queue.length<1) q(f,'arty'); else q(f,'tank'); }
     // Verteidigung: Armee bleibt, wenn Feind nah
     const army=[...tanks,...aas,...arts].filter(u=>u.alive);
     if(near.length>=1 && !atk){ for(const u of army){ const tg=near[0]; if(!u.attack&&!(u.path&&u.path.length)){ u.path=findPath(u,Math.round(tg.pos.x),Math.round(tg.pos.z)); } } }
     // Überfall-Modus (CFG.raid): alle 45 s drei Panzer zum nächsten roten Land-Bohrturm – prüft, ob die KI ihre Türme verteidigt
     if(CFG.raid && !atk && t>150 && t>=(build.raidT||0)){ build.raidT=t+45; const rd=derricks.filter(d=>!d.water&&d.owner==='red').sort((a,b)=>Math.hypot(a.pos.x-bh.pos.x,a.pos.z-bh.pos.z)-Math.hypot(b.pos.x-bh.pos.x,b.pos.z-bh.pos.z))[0]; const sq=tanks.filter(u=>u.alive&&!u.raid&&!(u.path&&u.path.length)).slice(0,3); if(rd&&sq.length>=2){ for(const u of sq){ u.raid=true; const g=findTile(rd.pos.x,rd.pos.z,ok,3,false); if(g) u.path=findPath(u,g[0],g[1]); } L(t,'ÜBERFALL auf Bohrturm @'+Math.round(rd.pos.x)+','+Math.round(rd.pos.z)); } }
     for(const u of tanks) if(u.raid&&!(u.path&&u.path.length)&&!u.attack&&!derricks.some(d=>d.owner==='red'&&Math.hypot(d.pos.x-u.pos.x,d.pos.z-u.pos.z)<4)) u.raid=false;
     // Angriff: ab 10 Panzern
     if(!atk && tanks.length>=CFG.rush){ atk=true; L(t,'ANGRIFF mit '+tanks.length+' Panzern, rote Einheiten='+en.length); }
     if(atk){ for(const u of army){ if(u.attack) continue; if(!(u.path&&u.path.length)){ const tgt=en.filter(e=>e.def.building||true).sort((a,b)=>Math.hypot(a.pos.x-u.pos.x,a.pos.z-u.pos.z)-Math.hypot(b.pos.x-u.pos.x,b.pos.z-u.pos.z))[0]; const g=tgt?findTile(tgt.pos.x,tgt.pos.z,ok,4,false):null; if(g) u.path=findPath(u,g[0],g[1]); } }
       if(army.filter(u=>u.type==='tank').length<3){ atk=false; L(t,'Angriff abgebrochen'); } }
   }
   // Log der KI-Operationen
   if(Math.round(t*5)%5===0){ for(const o of red.orders.ops){ const k=o.id; const st=o.plan+':'+o.phase+':'+o.units.length; if(lastOpState[k]!==st){ const lead=o.units[0]; L(t,'KI-Op#'+k+' '+st+(o.target?(' Ziel '+(o.target.type||'')+'@'+Math.round(o.target.x)+','+Math.round(o.target.z)):'')+(lead?(' lead@'+Math.round(lead.pos.x)+','+Math.round(lead.pos.z)+' path='+(lead.path?lead.path.length:'-')+' typ='+o.units.map(u=>u.type[0]).join('')):'')+' ops='+red.orders.ops.length); lastOpState[k]=st; } } for(const k of Object.keys(lastOpState)) if(!red.orders.ops.some(o=>String(o.id)===k)) { L(t,'KI-Op#'+k+' beendet'); delete lastOpState[k]; } }
   if(Math.round(t*5)%(5*60)===0 && red.debug){ const d=red.debug(), c={}; for(const u of units) if(u.team==='red'&&u.alive) c[u.type]=(c[u.type]||0)+1; L(t,'ROT '+d.char+' oel='+d.oil+' plan='+(d.lastPlan||'-')+' ops='+d.ops.length+' will='+(d.wants[0]||[]).join(':')+' '+(d.need||'')+(d.harbor?' HAFEN '+d.harbor:'')+(d.focus?' FOKUS '+JSON.stringify(d.focus.def):'')+' '+JSON.stringify(c).replace(/[{}"]/g,'')); }
   if(Math.round(t*5)%(5*60)===0){ const cnt=(team)=>{ const c={}; for(const u of units) if(u.team===team&&u.alive&&!u.def.building) c[u.type]=(c[u.type]||0)+1; return JSON.stringify(c).replace(/[{}"]/g,''); }; const bl=(team)=>{ const c={}; for(const u of units) if(u.team===team&&u.alive&&u.def.building) c[u.type]=(c[u.type]||0)+1; return JSON.stringify(c).replace(/[{}"]/g,''); };
     L(t,'DER '+derricks.map(d=>(d.water?'w':'l')+(d.owner||'-')[0]+Math.round(Math.hypot(d.pos.x-bh.pos.x,d.pos.z-bh.pos.z))).join(' ')); L(t,`BLAU oil=${Math.round(eco.oil)} inc=${eco.income.toFixed?eco.income.toFixed(1):eco.income} [${cnt('blue')}] bld[${bl('blue')}] | ROT oil=${Math.round(red.state.oil)} [${cnt('red')}] bld[${bl('red')}] char=${red.tempName()} bohr=${derricks.filter(d=>d.owner==='red').length}/${derricks.filter(d=>d.owner==='blue').length}`); }
 }
 const tk=units.find(u=>u.team==='red'&&u.type==='tank'&&u.alive&&u.pos.x>25); let dump=[]; if(tk){ const p=findPath(tk,bh.pos.x,bh.pos.z); dump.push('pathEnd '+(p&&p.length?[p.length,p[p.length-1].x,p[p.length-1].y]:'none')); const p5=findPath(tk,0,12); dump.push('toMid '+(p5&&p5.length?[p5.length,p5[p5.length-1].x,p5[p5.length-1].y]:'none')); const p6=findPath(tk,tk.pos.x-6,tk.pos.z); dump.push('west6 '+(p6&&p6.length?p6.length:'none')); const bi=tileAt(rh.pos.x,rh.pos.z)%N-14, bj=(tileAt(rh.pos.x,rh.pos.z)/N)|0; dump.push('tank@'+tk.pos.x.toFixed(1)+','+tk.pos.z.toFixed(1)+' start '+tileAt(tk.pos.x,tk.pos.z)+' tok '+(TH[tileAt(tk.pos.x,tk.pos.z)])); const tks=units.filter(u=>u.team==='red'&&u.alive&&u.type==='tank'); dump.push('tanks pos '+tks.map(u=>Math.round(u.pos.x)+','+Math.round(u.pos.z)).join(' ')); for(let j=bj-12;j<=bj+12;j++){ let row=''; for(let i=bi-8;i<=bi+16;i++){ const k=j*N+i; row+= TH[k]<=0?'~':WALL[k]?'#':BLOCK[k]?'B':FOREST[k]?'f':units.some(u=>u.alive&&u.team==='red'&&tileAt(u.pos.x,u.pos.z)===k)?(units.find(u=>u.alive&&tileAt(u.pos.x,u.pos.z)===k&&u.team==='red').def.building?'R':'t'):'.'; } dump.push(row); } { let w=[]; for(let k=0;k<N*N;k++) if(WRECK[k]) w.push(((k%N)-HALF)+','+(((k/N)|0)-HALF)); dump.push('WRECKS '+w.length+': '+w.join(' ')); } dump.push('blds '+units.filter(u=>u.team==='blue'&&u.def.building).map(u=>u.type+'@'+Math.round(u.pos.x)+','+Math.round(u.pos.z)).join(' ')); }
 { const bw=red.state.blockW; const pi=units.filter(u=>u.team==='red'&&u.alive&&u.type==='pioneer'); let w=[]; for(let k=0;k<N*N;k++) if(WRECK[k]) w.push(((k%N)-HALF)+','+(((k/N)|0)-HALF)); L(t,'BW '+(bw?('t='+Math.round(bw.t)+' n='+bw.list.length+' '+bw.list.map(x=>Math.round(x.pos.x)+','+Math.round(x.pos.z)+((x.done?'d':'o'))).join(' ')):'none')+' | pion '+pi.map(p=>Math.round(p.pos.x)+','+Math.round(p.pos.z)+' jobs='+(p.jobs?p.jobs.length:0)+' path='+(p.path?p.path.length:0)+' work='+!!p.work).join(' ; ')+' | WRECK '+w.join(' ')); }
 L(t,'blockN='+(red.state.blockN||0)+' '+dump.join('\n'));

 const tele=red.debug?red.debug().tele:null; const rigB=derricks.filter(d=>d.owner==='blue').length, rigR=derricks.filter(d=>d.owner==='red').length;
 return JSON.stringify({over:eco.over, win:stats.win, t:Math.round(t), hpB:Math.round(bh.hp), hpR:Math.round(rh.hp), rigs:rigR+':'+rigB, tele, log});
}
