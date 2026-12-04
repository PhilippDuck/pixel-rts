# Zwei menschliche Plätze (blau, rot) plus KI (grün): Kassen, Befehle mit Besitzprüfung, keine KI-Automatik für Menschen. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:'pangaea',seed:5});
 lobby=[{id:'blue',side:1,human:true},{id:'red',side:2,human:true},{id:'green',side:3,level:'normal'}]; generateWorld(Math.min(lobby.length, playerLimit())); previewSlots=chooseStarts(lobby); if(previewSlots.length<3) return JSON.stringify({sites:sites().length, slots:previewSlots, lim:playerLimit()}); startGame(); params.paused=false; eco.over=false;
 const R={}; R.controller=Object.keys(controllers); R.humans=Object.keys(players).filter(human);
 let t=0; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.2; simTime=t; updateUnits(0.2,t); updateMission(0.2,t); updateFx(0.2,0.2); } };
 const rh=units.find(u=>u.team==='red'&&u.type==='hq'); const w=wallet('red'); R.rotKasseStart=w.oil;
 run(10); R.rotKasse10s=Math.round(w.oil); R.rotEinnahmen=w.income;
 // Befehle für Rot (zweiter Mensch)
 const o0=w.oil; applyCommand('red',{t:'enqueue',id:idOf(rh),type:'soldier'}); R.rotAusbilden=rh.queue.length===1 && w.oil<o0;
 R.blauDarfRotNicht=applyCommand('blue',{t:'enqueue',id:idOf(rh),type:'soldier'})===false;
 let spot=null; for(let r=3;r<12&&!spot;r++) for(let a=0;a<24&&!spot;a++){ const x=tc(ti(rh.pos.x+Math.cos(a/24*6.28)*r)), z=tc(ti(rh.pos.z+Math.sin(a/24*6.28)*r)); if(!canPlace('red','factory',x,z)) spot=[x,z]; }
 w.oil+=500; R.rotBaut=!!unitById(applyCommand('red',{t:'build',type:'factory',x:spot[0],z:spot[1]}));
 run(30); const rs=units.filter(u=>u.team==='red'&&u.type==='soldier'); R.rotSoldaten=rs.length;
 // Soldat von Rot bleibt stehen (keine KI-Automatik für Menschen)
 if(rs[0]){ const p0={x:rs[0].pos.x,z:rs[0].pos.z}; run(20); R.rotSoldatSteht=Math.hypot(rs[0].pos.x-p0.x,rs[0].pos.z-p0.z)<2; applyCommand('red',{t:'move',ids:[idOf(rs[0])],x:rh.pos.x+6,z:rh.pos.z+6}); R.rotBewegt=!!(rs[0].path&&rs[0].path.length); }
 // Grün (KI) arbeitet
 run(120); R.gruenEinheiten=units.filter(u=>u.team==='green'&&!u.def.building).length; R.blauKasse=Math.round(eco.oil);
 return JSON.stringify(R);
 } catch(e) { return "ERR "+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8715'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8715/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs)
    finally: srv.terminate()
asyncio.run(main())
