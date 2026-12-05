# Rush-Karten mit Meeresarm und 1–2 Brücken: Verbindung der Basen, ganze Partie. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={maps:[]};
 for (const sp of [1,2,1,2,1,2]) { Object.assign(career,{wins:3+R.maps.length,deck:startDeck(),offer:null}); cardSplit = () => sp; startCards();
   const hb=units.find(u=>u.team==='blue'&&u.type==='hq'), hr=units.find(u=>u.team==='red'&&u.type==='hq'); const tk=spawn('tank','blue',hb.pos.x+3,hb.pos.z); tk.built=1;
   const path=findPath(tk, hr.pos.x, hr.pos.z); R.maps.push([W+'x'+D, sp, bridges.length, bridges.map(b=>b.tiles.length), path?path.length:0, derricks.length]); kill(tk,true); }
 // Partie über Brücken
 Object.assign(career,{wins:5,deck:startDeck(),offer:null}); cardSplit = () => 2; startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 for(let i=0;i<700&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime); }
 R.ende=eco.over; R.zeit=Math.round(simTime); R.brueckenHeil=bridges.length;
 R.tuermeAmEnde=derricks.filter(d=>d.owner==='blue').length+':'+derricks.filter(d=>d.owner==='red').length;
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8729'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8729/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
