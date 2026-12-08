# Einstellungen: Rush-Fortschritt zurücksetzen (zweimal tippen) – Stufe 1, Startstapel, Einführung wieder an. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8767'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8767/index.html'); await pg.wait_for_timeout(1500)
            ev = lambda s: pg.evaluate('s => __P.ev(s)', s)
            await ev("(()=>{ Object.assign(career,{wins:5,games:7,deck:Object.assign(startDeck(),{jet:2}),tutDone:true}); saveCareer(); return 1; })")
            await pg.click('#tSettings'); await pg.click('#sReset'); t1 = await pg.text_content('#sReset'); await pg.click('#sReset'); await pg.wait_for_timeout(300)
            r = await ev("(()=>JSON.stringify({wins:career.wins, deck:expand(career.deck).length, tut:career.tutDone, gespeichert:JSON.parse(localStorage.getItem('pixelrts-career-2')).wins}))")
            print(t1, r, errs[:3])
    finally: srv.terminate()
asyncio.run(main())
