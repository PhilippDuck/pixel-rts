# Karriere im Kartenmodus (Stapel mit Kopien): Coins nach Sieg/Niederlage, Booster im Shop kaufen (seit v358) (1 neue + 3 reguläre Karten, eine reguläre ablehnbar, mit Animation in booster.js), keine Belohnung nach Niederlage, KI-Stapel wächst, Stapel-Durchgänge, Galerie mit Zählern. Vorher: bash build.sh (setzt den Karrierestand im Test-Browser zurück)
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""async (cfg) => { try { const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const R={};
 Object.assign(career,{wins:0,games:0,deck:startDeck(),ai:startDeck(),offer:null,coins:0,packs:0});
 R.deck0=expand(career.deck).length; R.ai0=aiDeck().length;
 startCards(7); endGame(true); R.coinsSieg=career.coins; R.shop=!!document.querySelector('#endReward [data-shop="standard"]:not(:disabled)'); R.coinZeile=!!document.querySelector('#endReward .coinEarn'); career.coins=Math.max(career.coins,100); renderReward(); document.querySelector('#endReward [data-shop="standard"]').click(); await wait(50); const o=career.offer; R.coinsNachKauf=career.coins; R.angebot={karten:o.pack.length, neu:o.pack.filter(p=>p.kind==='new').length, regulaer:o.pack.filter(p=>p.kind==='more').length}; R.knoepfe=document.querySelectorAll('#endReward [data-reward]').length;
 // Booster öffnen (Ablauf seit v248/v261): Enter öffnet und deckt auf, Pfeil rechts blättert, in der Übersicht übernimmt Enter alle Karten
 const before={...career.deck}; await wait(300);
 const key=k=>dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true})); key('Enter'); await wait(1600);
 for(let i=0;i<40&&!document.querySelector('#pack.sum');i++){ key('Enter'); await wait(900); key('ArrowRight'); await wait(700); }
 R.uebersicht=!!document.querySelector('#pack.sum'); key('Enter'); await wait(600);
 const nw=o.pack.find(p=>p.kind==='new').id; R.neuImStapel=career.deck[nw]===1; R.verstaerkt=o.pack.filter(p=>p.kind==='more').every(p=>career.deck[p.id]===before[p.id]+1);
 R.angebotWeg=!career.offer&&!document.getElementById('pack'); R.deck1=expand(career.deck).length; R.kiWaechst=expand(career.ai).length-R.deck0;
 R.gespeichert=expand(JSON.parse(localStorage.getItem('pixelrts-career-2')).deck).length;
 // alte Belohnung (fresh/known) wird zum Booster
 career.offer={fresh:['napalm','sam'],known:['tank']}; renderReward(); R.altesAngebot=JSON.stringify(career.offer.pack.map(p=>p.id+':'+p.kind));
 // Niederlage: keine Belohnung
 career.offer=null; const c0=career.coins; startCards(9); endGame(false); R.nachNiederlage=!career.offer; R.coinsNiederlage=career.coins-c0;
 // Stapel im Spiel: jede Karte kommt pro Durchgang genau so oft wie im Stapel
 startCards(10); const t=cards.team('blue'); const seen={}; let deals=0; const n=expand(career.deck).length; while(deals<n){ t.discard.push(...t.hand); t.hand=[]; t.queued=false; t.nextT=0; cards.tick(0.001,simTime); for(const id of t.hand) seen[id]=(seen[id]||0)+1; deals++; }
 R.durchgaenge=Object.entries(career.deck).filter(([id])=>!CARDS[id].stance).every(([id,c])=>Math.abs((seen[id]||0)-3*c)<=3);
 // Späte Karriere
 Object.assign(career,{wins:12,deck:Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1])),offer:null}); R.skill=rushDifficulty(career.wins).skill; // seit v245 über rushDifficulty statt aiSkill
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
