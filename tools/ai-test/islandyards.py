# Rush-Inselkarten: beide Seiten haben eine Werft oder wenigstens zwei Transporter (16 Karten). Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { const R=[]; for(let m=0;m<16;m++){ Object.assign(career,{wins:5+m,deck:startDeck(),offer:null}); cardSplit=()=>-1; startCards(); R.push([mapOpts.split, cards.state().islands, units.filter(u=>u.type==='yard').map(u=>u.team).join('/'), units.filter(u=>u.type==='transport').map(u=>u.team[0]).join('')]); } return JSON.stringify(R); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8739'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844})
            await pg.goto('http://localhost:8739/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}])); await pg.screenshot(path='/tmp/hand.png')
    finally: srv.terminate()
asyncio.run(main())
