# Flugzeuge über hohen Bergen: Jets, Jabos, Bomber, Drohnen und Hubschrauber fliegen quer über den
# höchsten Gipfel einer Karte. Gemessen: kleinster Abstand über dem Gelände (muss > 0.8 bleiben),
# auch beim Rückflug und bei Luftschlägen/Aufklärern (runAlt).
# Karten (Stufe, Seed) mit Gipfeln von 6,8 bis 9,1.
# Vorher: bash build.sh ; Aufruf: python3 air-terrain.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={karten:[]};
 for (const [wins,seed] of cfg.maps) {
  Object.assign(career,{wins,deck:startDeck(),offer:null}); const r0=Math.random, g=seeded(seed); Math.random=()=>g(); try { startCards(); } finally { Math.random=r0; }
  params.paused=false; for (const u of units) if (!u.def.building) kill(u,true); cards.state().teams?.red && (cards.state().teams.red.handT=1e9); cards.state().teams?.blue && (cards.state().teams.blue.handT=1e9);
  let px=0,pz=0,ph=-1; for(let x=-W/2+12;x<W/2-12;x+=0.5) for(let z=-D/2+12;z<D/2-12;z+=0.5){ const h=surfAt(x,z); if(h>ph){ph=h;px=x;pz=z;} }
  const K={karte:seed, gipfel:+ph.toFixed(1), min:{}};
  for (const [dx,dz] of [[1,0],[0,1],[0.7,-0.7]]) {
   for (const u of units) if (!u.def.building) kill(u,true);
   const tp=freeSpot(px+dx*14,pz+dz*14,'tank',10,false); if(!tp) continue; const tgt=spawn('tank','red',tp[0],tp[1]); tgt.built=1; tgt.hp=tgt.def.hp=1e9;
   const air=[]; for (const [i,type] of ['fighter','plane','bomber','drone','heli'].entries()) { const sx=px-dx*16-dz*(i-2)*1.2, sz=pz-dz*16+dx*(i-2)*1.2;
     const a=spawn(type,'blue',sx,sz); a.built=1; a.state='fly'; a.home=null; a.pos.y=Math.max(a.def.alt??8, surfAt(sx,sz)+2.5); a.heading=Math.atan2(dx,dz); a.wave=true;
     if (type==='drone') { a.anchor.set(px+dx*16,0,pz+dz*16); } else a.attack=tgt; a.hp=a.def.hp=1e9; air.push(a); }
   for (let t=0;t<cfg.T;t+=0.05) { simStep(0.05); for (const a of air) if (a.alive) { const c=a.pos.y-surfAt(a.pos.x,a.pos.z); K.min[a.type]=Math.min(K.min[a.type]??99,+c.toFixed(2)); } }
  }
  // Rückflug über den Gipfel: Flugplatz liegt hinter dem Berg
  const fld=units.find(u=>u.team==='blue'&&u.type==='airfield');
  if (fld) { for (const u of units) if (!u.def.building) kill(u,true); const ax=fld.pos.x-px, az=fld.pos.z-pz, L=Math.hypot(ax,az)||1;
    const p=spawn('plane','blue',px-ax/L*12,pz-az/L*12); p.built=1; p.home=fld; p.state='rtb'; p.autoRtb=true; p.pos.y=8; p.heading=Math.atan2(ax,az); p.hp=p.def.hp=1e9;
    for (let t=0;t<cfg.T*2&&p.alive&&p.state!=='parked';t+=0.05) { simStep(0.05); if(p.state==='rtb'){ const c=p.pos.y-surfAt(p.pos.x,p.pos.z); K.min.rtb=Math.min(K.min.rtb??99,+c.toFixed(2)); } } }
  // Luftschlag / Aufklärer quer über den Gipfel
  let ms=99; for (const kind of ['bomb','scout']) for (let s=-30;s<=30;s+=0.25) { const q={x:px+s,z:pz}; ms=Math.min(ms, runAlt({kind,dx:1,dz:0},q)-surfAt(q.x,q.z)); }
  K.min.lauf=+ms.toFixed(2); R.karten.push(K);
 }
 R.schlecht=R.karten.filter(k=>Object.values(k.min).some(v=>v<0.8)).length; return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8763'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8763/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {'maps': [[5, 5002], [15, 15001], [15, 15002], [11, 11001], [2, 2003], [7, 7002]], 'T': 14}])
            if r.startswith('ERR'): print(r); raise SystemExit(1)
            d = json.loads(r)
            for k in d['karten']: print(' ', k)
            ok = d['schlecht'] == 0 and not errs
            print(('ok    ' if ok else 'FEHLER'), 'Karten mit Geländeberührung:', d['schlecht'], 'Seitenfehler:', errs[:3]); raise SystemExit(0 if ok else 1)
    finally: srv.terminate()
asyncio.run(main())
