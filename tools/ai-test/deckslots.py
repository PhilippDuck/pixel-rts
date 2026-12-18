# Sammlung v366: mehrere benannte Decks (neu mit Vorlage, wechseln, umbenennen, löschen, Startbildschirm, Neuladen). Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8767'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':780}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8767/index.html'); await pg.wait_for_timeout(1500)
            ev = lambda s: pg.evaluate('s => __P.ev(s)', s)
            st = lambda: ev("(()=>JSON.stringify({decks:career.decks.map(d=>d.name), aktiv:career.deckActive, prio:career.deckSettings.priorities, modus:career.deckSettings.mode, titel:!document.getElementById('tDeckRow').hidden}))")
            await ev("(()=>{ Object.assign(career,{wins:3,deck:Object.assign(startDeck(),{tank:4,soldier:4,jabo:3})}); career.deckSettings={mode:'manual',priorities:{},counts:{tank:3,soldier:3,aa:2,jabo:2}}; delete career.decks; initDeckSlots(career); saveCareer(); renderRushTitle(); openDeck(); return 1; })")
            R = {'start': await st()}
            await pg.click('#deckNew'); await pg.fill('#deckSlotName', 'Luftwaffe'); await pg.select_option('#deckSlotTpl', 'air'); await pg.screenshot(path='/tmp/deckslot-new.png'); await pg.click('#deckSlotOk'); await pg.wait_for_timeout(200)
            R['neu'] = await st(); await pg.screenshot(path='/tmp/deckslot.png')
            await pg.select_option('#deckSlot', '0'); await pg.wait_for_timeout(200); R['zurueck'] = await st()
            await pg.click('#deckRename'); await pg.fill('#deckSlotName', 'Panzerwalze'); await pg.press('#deckSlotName', 'Enter'); await pg.wait_for_timeout(200); R['umbenannt'] = await st()
            await ev("(()=>{ document.getElementById('bGalClose').click(); return 1; })")
            await pg.select_option('#tDeckSel', '1'); await pg.wait_for_timeout(200); R['titelWahl'] = await st()
            await pg.reload(); await pg.wait_for_timeout(1500); R['nachNeuladen'] = await st()
            await ev("(()=>{ openDeck(); return 1; })"); await pg.click('#deckDelete'); await pg.click('#deckSlotOk'); await pg.wait_for_timeout(200); R['geloescht'] = await st()
            R['loeschenGesperrt'] = await ev("(()=>document.getElementById('deckDelete').disabled)")
            for k, v in R.items(): print(k, v)
            print('errors', errs[:3])
    finally: srv.terminate()
asyncio.run(main())
