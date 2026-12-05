# Karriere im Kartenmodus (Stapel mit Kopien): Booster nach Sieg (neu + verstärken, aussortieren), keine Belohnung nach Niederlage, KI-Stapel wächst, Stapel-Durchgänge, Galerie mit Zählern. Vorher: bash build.sh (setzt den Karrierestand im Test-Browser zurück)
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 const R={};
 Object.assign(career,{wins:0,games:0,deck:startDeck(),ai:startDeck(),offer:null});
 R.deck0=deckSize(career.deck); R.ai0=aiDeck().length;
 startCards(7); endGame(true); const o=career.offer; R.angebot={neu:o.fresh&&o.fresh.length, verstaerken:o.known&&o.known.length}; R.knoepfe=document.querySelectorAll('#endReward [data-reward]').length;
 const f=o.fresh[0], k=o.known[0], k0=career.deck[k]; document.querySelector(`#endReward [data-reward="fresh:${f}"]`).click(); document.querySelector(`#endReward [data-reward="known:${k}"]`).click();
 R.neuImStapel=career.deck[f]===1; R.verstaerkt=career.deck[k]===k0+1; R.angebotWeg=!career.offer; R.deck1=deckSize(career.deck); R.kiWaechst=deckSize(career.ai)-R.deck0;
 R.gespeichert=deckSize(JSON.parse(localStorage.getItem('pixelrts-career-2')).deck);
 // Aussortieren
 startCards(8); endGame(true); document.querySelector('#endReward [data-reward="swap:1"]')?.click(); const rm=Object.keys(career.deck).find(id=>career.deck[id]>1&&!CARDS[id].stance); const before=career.deck[rm]; document.querySelector(`#endReward [data-reward="remove:${rm}"]`)?.click(); R.aussortiert=career.deck[rm]===before-1;
 // Niederlage: keine Belohnung
 career.offer=null; startCards(9); endGame(false); R.nachNiederlage=!career.offer;
 // Stapel im Spiel: jede Karte kommt pro Durchgang genau so oft wie im Stapel
 startCards(10); const t=cards.team('blue'); const seen={}; let deals=0; const n=deckSize(career.deck); while(deals<n){ t.discard.push(...t.hand); t.hand=[]; t.queued=false; t.nextT=0; cards.tick(0.001,simTime); for(const id of t.hand) seen[id]=(seen[id]||0)+1; deals++; }
 R.durchgaenge=Object.entries(career.deck).filter(([id])=>!CARDS[id].stance).every(([id,c])=>Math.abs((seen[id]||0)-3*c)<=3);
 // Späte Karriere
 Object.assign(career,{wins:12,deck:Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1])),offer:null}); R.skill=aiSkill();
 startCards(11); params.paused=false; let tt=simTime; const run=s=>{ for(const e=tt+s;tt<e&&!eco.over;){ tt+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 for(let i=0;i<200&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*b.hand.length),simTime); }
 R.zeit=Math.round(simTime);
 document.getElementById('gallery').hidden=false; renderGallery(); R.galerie={karten:document.querySelectorAll('#galGrid .card').length, zaehler:document.querySelectorAll('#galGrid .cnt').length, zeile:document.getElementById('galCount').textContent};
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
