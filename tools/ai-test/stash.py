# Rush-Vorrat: Befehle, Einsätze und Stellungen landen rechts und werden per Tipp ausgelöst (Ziel-Karten pausieren). Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { Object.assign(career,{wins:2,deck:startDeck(),offer:null,tutDone:true}); cardSplit=()=>0; startCards(); const R={}; const b=cards.team('blue'); b.hand=['napalm','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); b.hand=['aim','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); renderCards(true); R.vorrat=b.stash.join(','); R.knoepfe=document.querySelectorAll('#cardStash button').length; R.zielt=!!rushAim; params.paused=false; document.querySelector('#cardStash [data-stash="1"]').click(); R.praezisionAktiv=cards.buffOn('blue','acc'); document.querySelector('#cardStash [data-stash="0"]').click(); R.napalmZielt=rushAim&&rushAim.kind; R.pausiert=params.paused; R.rest=b.stash.length; return JSON.stringify(R); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8739'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844})
            await pg.goto('http://localhost:8739/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}])); await pg.screenshot(path='/tmp/stash.png')
    finally: srv.terminate()
asyncio.run(main())
