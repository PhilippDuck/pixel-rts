# Kartenmodus mit Meer: Kartentyp front (Meerseite links/rechts), Werften, Bohrinseln, Schiffskarten. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={maps:[]};
 for (const w of [0,3,8]) for (const sd of [1,2,3]) { Object.assign(career,{wins:w,deck:Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1])),offer:null}); startCards(); const yb=units.find(u=>u.team==='blue'&&u.type==='yard'), yr=units.find(u=>u.team==='red'&&u.type==='yard');
   const land=TH.reduce((a,h)=>a+(h>0?1:0),0), sea=TH.reduce((a,h)=>a+(h<0&&h>-50?1:0),0);
   R.maps.push([w+1, W+'x'+D, mapOpts.sea, !!yb, !!yr, derricks.length, derricks.filter(d=>d.water).length, Math.round(land/(land+sea)*100)+'%']); }
 // Partie mit Schiffen: Blau spielt Schiffskarten bevorzugt
 Object.assign(career,{wins:4,deck:Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1])),offer:null}); startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 cards.team('blue').hand=['boats','destroyer','inf']; cards.pick('blue',0,simTime); cards.team('blue').hand=['destroyer','sub','inf']; cards.pick('blue',0,simTime);
 R.schiffe=units.filter(u=>u.team==='blue'&&u.def.dom==='sea').map(u=>u.type);
 run(60); R.schiffePfad=units.filter(u=>u.team==='blue'&&u.def.dom==='sea').map(u=>Math.round(Math.min(...derricks.filter(d=>d.water).map(d=>Math.hypot(d.pos.x-u.pos.x,d.pos.z-u.pos.z)))));
 run(60); R.inselnBlau=derricks.filter(d=>d.water&&d.owner==='blue').length; R.inselnRot=derricks.filter(d=>d.water&&d.owner==='red').length;
 for(let i=0;i<600&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime); }
 R.ende=eco.over; R.zeit=Math.round(simTime); R.rotSchiffe=[...new Set(units.filter(u=>u.team==='red'&&u.def.dom==='sea').map(u=>u.type))];
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8726'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8726/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
