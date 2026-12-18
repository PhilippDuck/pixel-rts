# Rush-Einführung in der ersten Partie: Schritte, Hervorhebung, Aktionen (Karte wählen, Sammelpunkt, Vorrücken, Turm antippen, Präzision auf der Einsatz-Leiste), Abschluss. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8765'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8765/index.html'); await pg.wait_for_timeout(1500)
            ev = lambda s: pg.evaluate('s => __P.ev(s)', s)
            await ev("(()=>{ Object.assign(career,{wins:0,games:0,deck:startDeck(),ai:startDeck(),offer:null,tutDone:false}); startCards(); params.paused=false; return 1; })")
            await pg.wait_for_timeout(2500)
            st = lambda: ev("(()=>JSON.stringify({i:tut&&tut.i, t:document.getElementById('tutT').textContent, box:!document.getElementById('tutBox').hidden, ok:!document.getElementById('tutOk').hidden, paused:params.paused}))")
            log=[await st()]
            await pg.click('#tutOk'); await pg.wait_for_timeout(400); log.append(await st())   # -> Punkte
            await pg.click('#tutOk'); await pg.wait_for_timeout(400); log.append(await st())   # -> Karte wählen
            await pg.click('#cardHand [data-card="1"]', force=True); await pg.wait_for_timeout(700); log.append(await st())  # -> Wer schlägt wen? (Schere-Stein-Papier-Kreis)
            await pg.screenshot(path='/tmp/tut-rps.png')
            await pg.click('#tutOk'); await pg.wait_for_timeout(400); log.append(await st())  # -> Balken
            await pg.click('#tutOk'); await pg.wait_for_timeout(400); await pg.click('#tutOk'); await pg.wait_for_timeout(400); log.append(await st())  # -> Haltungen
            await pg.click('#tutOk'); await pg.wait_for_timeout(400); log.append(await st())  # -> Sammelpunkt (Aktion)
            await pg.click('#cardStance [data-stance="gather"]', force=True); await pg.wait_for_timeout(300)
            await ev("(()=>{ const hq=units.find(u=>u.team==='blue'&&u.type==='hq'); const k=findTile(hq.pos.x+6,hq.pos.z,k=>TH[k]>0,10,false); groundHit=()=>new THREE.Vector3(k[0],0,k[1]); rushTap(0,0); return 1; })")
            await pg.wait_for_timeout(700); log.append(await st())  # -> Zurück auf Vorrücken
            await pg.click('#cardStance [data-stance="advance"]', force=True); await pg.wait_for_timeout(700); log.append(await st())
            await ev("(()=>{ const d=derricks.find(d=>!d.water&&d.owner!=='blue'); pickDerrick=()=>d; groundHit=()=>new THREE.Vector3(d.pos.x,0,d.pos.z); rushTap(0,0); closeTowerMenu(); return 1; })")  # -> Turmbefehle (Aktion)
            await pg.wait_for_timeout(700); log.append(await st())  # -> Land, Luft, See
            for _ in range(3): await pg.click('#tutOk'); await pg.wait_for_timeout(300)
            log.append(await st()); await pg.click('#cardGear [data-gear="0"]', force=True); await pg.wait_for_timeout(700); log.append(await st())
            await pg.click('#tutOk'); await pg.wait_for_timeout(300)
            log.append(await st())
            log.append(await ev("(()=>JSON.stringify({fertig:career.tutDone, laeuft:!params.paused, hand:cards.team('blue').hand.length}))"))
            print('\n'.join(log), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
