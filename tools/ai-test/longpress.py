# Langes Drücken auf eine Rush-Karte: Infofenster bleibt beim Wackeln und nach dem Loslassen, Karte wird nicht gespielt. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""async (cfg) => { const R={}; Object.assign(career,{wins:3,deck:startDeck(),offer:null}); startCards(); params.paused=false; await new Promise(r=>setTimeout(r,2500));
 const el=document.querySelector('#cardHand [data-card="2"]'); const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
 const ev=(t,dx=0,target=el)=>target.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerType:'touch',clientX:x+dx,clientY:y,pointerId:5}));
 ev('pointerdown'); await new Promise(r=>setTimeout(r,800)); R.nachHalten=!document.getElementById('tip').hidden;
 ev('pointermove',3); await new Promise(r=>setTimeout(r,1500)); R.nachWackeln=!document.getElementById('tip').hidden;
 ev('pointerup',3); document.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'touch'})); el.click(); R.keinSpiel=cards.team('blue').hand.length===3;
 await new Promise(r=>setTimeout(r,2500)); R.nachLoslassen=!document.getElementById('tip').hidden; R.text=document.getElementById('tip').textContent.slice(0,40);
 ev('pointerdown',0,document.body); R.nachTippen=!document.getElementById('tip').hidden; return JSON.stringify(R); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8741'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8741/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
