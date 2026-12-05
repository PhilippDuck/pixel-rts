# Rush-Drohne: kreist beim nächsten Gegner außerhalb der Flak-Reichweite, flieht vor feindlichen Jets. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); startCards(); params.paused=false; revealAll&&revealAll(); for (const u of units) if (!u.def.building) kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq');
 const mx=(hq.pos.x+rhq.pos.x)/2, mz=(hq.pos.z+rhq.pos.z)/2; const at=(x,z,t)=>{ const p=freeSpot(x,z,t,8,false); const u=spawn(t,'red',p[0],p[1]); u.built=1; return u; };
 const tk=at(mx,mz,'tank'), aa=at(mx+1.5,mz,'aa');
 const d=spawn('drone','blue',mx-14,mz); d.built=1; d.state='fly'; d.pos.y=11;
 for(let n=0;n<30;n++){ simStep(0.1); updateFog(); }
 const safe=TYPES.aa.range*0.7+3; R.anker=Math.round(Math.hypot(d.anchor.x-aa.pos.x,d.anchor.z-aa.pos.z)*10)/10+' (sicher ab '+safe+')'; R.nahAmGegner=Math.round(Math.hypot(d.anchor.x-tk.pos.x,d.anchor.z-tk.pos.z));
 const j=spawn('fighter','red',d.pos.x+6,d.pos.z); j.built=1; j.state='fly'; j.pos.y=8; const before=Math.hypot(d.anchor.x-j.pos.x,d.anchor.z-j.pos.z);
 for(let n=0;n<12;n++) simStep(0.1); R.flucht=Math.round(Math.hypot(d.anchor.x-j.pos.x,d.anchor.z-j.pos.z))+' statt '+Math.round(before);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8753'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8753/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
