# Rush-Haltungen als feste Knöpfe: Auswahl, keine Haltungskarten in der Hand, KI wechselt selbst. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:8,unlocked:['hold','retreat'],offer:null}); startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 R.knoepfe=cards.stances('blue'); renderCards(true); R.dom=[...document.querySelectorAll('#cardStance button')].map(b=>b.textContent+(b.classList.contains('on')?'*':''));
 document.querySelector('#cardStance [data-stance="gather"]').click(); R.nachKlick=cards.team('blue').stance; R.gesperrt=cards.setStance('blue','foo',simTime);
 let stHand=0; const red=new Set(); for(let i=0;i<300&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.some(id=>CARDS[id].stance)||cards.team('red').hand.some(id=>CARDS[id].stance)) stHand++; if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime); red.add(cards.team('red').stance); }
 R.haltungskartenInHand=stHand; R.rotHaltungen=[...red]; R.zeit=Math.round(simTime);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8735'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8735/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
