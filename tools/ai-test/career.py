# Karriere im Kartenmodus: Belohnung nach Sieg, keine nach Niederlage, späte Karriere mit allen Karten, Galerie. Vorher: bash build.sh (setzt den Karrierestand im Test-Browser zurück)
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 const R={};
 Object.assign(career,{wins:0,games:0,unlocked:[],offer:null});
 R.deck0=playerDeck().length; R.ai0=aiDeck().length;
 startCards(7); endGame(true); R.angebot=career.offer && career.offer.length; R.endReward=document.querySelectorAll('#endReward [data-reward]').length;
 const pickId=career.offer[0]; document.querySelector(`#endReward [data-reward="${pickId}"]`).click(); R.freigeschaltet=career.unlocked.includes(pickId) && !career.offer; R.deck1=playerDeck().length;
 R.gespeichert=JSON.parse(localStorage.getItem('pixelrts-career')).unlocked.length;
 // Niederlage: keine Belohnung
 startCards(8); endGame(false); R.nachNiederlage=!career.offer && career.wins===1;
 // Späte Karriere: alles freigeschaltet, KI mit vielen Karten
 Object.assign(career,{wins:12,unlocked:[...CARD_UNLOCKS],offer:null}); R.aiSpaet=aiDeck().length; R.skill=aiSkill();
 startCards(9); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 const used={}; for(let i=0;i<500&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&simTime-b.openT>2){ const r=cards.pick('blue',Math.floor(Math.random()*b.hand.length),simTime); if(r) used[r.id]=(used[r.id]||0)+1; } }
 R.ende=eco.over; R.zeit=Math.round(simTime); R.genutzt=used;
 R.typenRot=[...new Set(units.filter(u=>u.team==='red').map(u=>u.type))];
 R.typenBlau=[...new Set(units.filter(u=>u.team==='blue').map(u=>u.type))];
 document.getElementById('gallery').hidden=false; renderGallery(); R.galerie={karten:document.querySelectorAll('#galGrid .card').length, gesperrt:document.querySelectorAll('#galGrid .locked').length, zeile:document.getElementById('galCount').textContent};
 return JSON.stringify(R); } catch(e) { return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8719'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':780}); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8719/index.html'); await pg.wait_for_timeout(1500); print('load', errs)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs)
            await pg.screenshot(path='/tmp/gallery.png')
    finally: srv.terminate()
asyncio.run(main())
