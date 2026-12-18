# Sammlung v365: Wechsel Erweitert → Einfach zeigt einen Hinweis, wenn die eigene Exemplar-Auswahl wegfallen würde. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8766'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':780}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8766/index.html'); await pg.wait_for_timeout(1500)
            ev = lambda s: pg.evaluate('s => __P.ev(s)', s)
            await ev("(()=>{ Object.assign(career,{wins:3,deck:Object.assign(startDeck(),{tank:4,soldier:4}),deckSettings:{mode:'simple',priorities:{},counts:{}}}); delete career.deckDraft; saveCareer(); openDeck(); return 1; })")
            st = lambda: ev("(()=>JSON.stringify({modus:career.deckSettings.mode, warn:!document.getElementById('deckModeWarn').hidden}))")
            R = {}
            await pg.click('#deckMode [data-mode="manual"]'); await pg.wait_for_timeout(200); R['erweitert']=await st()
            await pg.click('#deckMode [data-mode="simple"]'); await pg.wait_for_timeout(200); R['ohneAenderung']=await st()
            await pg.click('#deckMode [data-mode="manual"]'); await pg.wait_for_timeout(200)
            await pg.click('[data-deck-step="-1"]:not([disabled])'); await pg.wait_for_timeout(200)
            await pg.click('#deckMode [data-mode="simple"]'); await pg.wait_for_timeout(200); R['mitAenderung']=await st()
            await pg.screenshot(path='/tmp/deckwarn.png')
            await pg.click('#deckModeKeep'); await pg.wait_for_timeout(200); R['bleiben']=await st()
            await pg.click('#deckMode [data-mode="simple"]'); await pg.click('#deckModeGo'); await pg.wait_for_timeout(200); R['wechseln']=await st()
            print(R, errs[:3])
    finally: srv.terminate()
asyncio.run(main())
