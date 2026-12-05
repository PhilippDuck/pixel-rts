# Rush-Inselkarte: beschossener Transporter ruft Geleitschutz (Kriegsschiffe greifen den Angreifer an), leerer Transporter weicht aus. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:6,deck:Object.assign(startDeck(),{destroyer:1}),offer:null}); cardSplit=()=>-1; startCards(); params.paused=false; if(!cards.state().islands) return 'keine Insel';
 const t=units.find(u=>u.alive&&u.team==='red'&&u.type==='transport'); const d=spawn('destroyer','red',t.pos.x+4,t.pos.z); d.built=1; const p=freeSpot(t.pos.x-3,t.pos.z+2,'speedboat',8,false); const e=spawn('speedboat','blue',p[0],p[1]); e.built=1;
 t.hitAt=simTime; R.vorher=!!d.attack; for(let k=0;k<12;k++) simStep(0.1); R.geleit=d.attack===e||!e.alive; R.ausweichen=t.hideT>simTime; R.weg=t.path?t.path.length:0;
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8747'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8747/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
