# Rush-Stellungskarten: Spieler wählt den Bohrturm (bzw. das Ufer) per Tipp; falscher Ort wird abgelehnt. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { Object.assign(career,{wins:2,deck:startDeck(),offer:null}); cardSplit=()=>0; startCards(); cards.state().noStash=true; cards.tick=()=>{}; const R={}; const bhq=units.find(u=>u.team==='blue'&&u.type==='hq'); const own=derricks.filter(d=>!d.water).sort((a,c)=>Math.hypot(a.pos.x-bhq.pos.x,a.pos.z-bhq.pos.z)-Math.hypot(c.pos.x-bhq.pos.x,c.pos.z-bhq.pos.z)); own[0].owner='blue'; own[1].owner='blue'; const b=cards.team('blue'); b.hand=['cannon','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); R.ziel=rushAim&&rushAim.kind+':'+rushAim.build; renderCards(true); R.hinweis=document.getElementById('cardBank').textContent; const hq=units.find(u=>u.team==='red'&&u.type==='hq'); groundHit=()=>new THREE.Vector3(hq.pos.x,0,hq.pos.z); rushTap(0,0); R.falscherOrt=!!rushAim; groundHit=()=>new THREE.Vector3(own[1].pos.x+1,0,own[1].pos.z); rushTap(0,0); const c=units.find(u=>u.alive&&u.type==='cannon'&&u.team==='blue'); R.gebaut=!!c&&Math.round(Math.hypot(c.pos.x-own[1].pos.x,c.pos.z-own[1].pos.z)); R.fertig=!rushAim; b.hand=['coastgun','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); renderCards(true); R.hinweis2=document.getElementById('cardBank').textContent; return JSON.stringify(R); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8739'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844})
            await pg.goto('http://localhost:8739/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}])); await pg.screenshot(path='/tmp/hand.png')
    finally: srv.terminate()
asyncio.run(main())
