# KI-Vorrat: hebt Feldlazarett auf und setzt es bei Schaden ein, Ansage + Symbole. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { Object.assign(career,{wins:2,deck:startDeck(),offer:null,tutDone:true}); cardSplit=()=>0; startCards(); const R={}; const r=cards.team("red"); r.skill=0.8; r.hand=["tank","inf"]; r.queued=false; cards.pick("red",0,simTime,true); r.hand=["heal","inf","tank"]; r.queued=false; const res=cards.pick("red",0,simTime,true); R.aufgehoben=!!(res&&res.stash); R.vorrat=(r.stash||[]).join(","); const army=cards.army("red"); R.einheiten=army.length; for(const u of army) u.hp=u.def.hp*0.3; r.useAt=0; cards.tick(0.05,simTime+1); R.vorratDanach=(r.stash||[]).length; R.geheilt=army.every(u=>u.hp===u.def.hp); R.toast=document.getElementById("toast").textContent; R.kreuz=army.some(u=>u.healing>simTime); r.buffs.acc=simTime+10; const u=army[0]; u.shown=true; u.shotT=simTime; R.symbole=buffFx({team:"red",def:u.def},[u]).join(","); return JSON.stringify(R); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8739'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844})
            await pg.goto('http://localhost:8739/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}])); await pg.screenshot(path='/tmp/aistash.png')
    finally: srv.terminate()
asyncio.run(main())
