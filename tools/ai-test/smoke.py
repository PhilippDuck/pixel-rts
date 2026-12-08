# Schnelltest nach Umbauten: Seite laden (Handy 390×780 und Desktop 1280×800), Ton entsperren,
# alle Ton-Arten auslösen, Rush und Kommando kurz spielen, Menüs öffnen. Erwartet: keine Seitenfehler.
# Vorher: bash build.sh ; Aufruf: python3 smoke.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async () => { const R = {}; try {
 // Ton: nach dem Antippen muss ein AudioContext laufen, alle Klangarten dürfen nicht werfen
 R.ton = !!audio.ctx;
 for (const k of ['select','building','move','attack','queue','ready','built','place','error','capture','lost','packShake','packBurst','deal','flip','rushWarning','rushHeart','rushWinNear','ratingStar1','rareCard','epicCard','charge','newCard','reject','done','warn','alarm']) uiSfx(k);
 // Rush
 Object.assign(career,{wins:3,deck:startDeck(),offer:null}); startCards(); params.paused=false;
 for (let i=0;i<400&&!eco.over;i++){ simStep(0.05); updateFx(0.05,0.05); if(i%10===0){ updateFog(); updateAudio(); } const b=cards.team(ME); if(b.hand.length&&!b.queued&&i%40===0) cards.pick(ME,0,simTime); }
 const u=units.find(u=>u.alive&&u.team===ME&&!u.def.building);
 if (u) { sfxShot(u); sfxBoom(u.pos,1); sfxHit(u.pos,true); sfxWork('repair',u.pos,false); sfxWork('bridge',u.pos,true); }
 R.rush = { t: Math.round(simTime), einheiten: units.filter(u=>u.alive).length };
 updateUi && updateUi();
 // Menü auf und zu, Ton aus und an
 openMenu(); closeMenu(); audio.on=false; audioSleep(); audio.on=true; unlockAudio();
 // Kommando
 startDemo(); demo=false; mode='game'; Object.assign(mapOpts,{size:72,format:2,type:'pangaea',seed:5}); generateWorld(2); lobby=defaultRoster(); previewSlots=[0,mapInfo.sites.blue.length]; startGame(); params.paused=false;
 for (let i=0;i<300;i++){ simStep(0.05); updateFx(0.05,0.05); if(i%10===0){ updateFog(); updateAudio(); } }
 R.kommando = { t: Math.round(simTime), einheiten: units.filter(u=>u.alive).length, ki: Object.keys(controllers).length };
 startDemo(); for (let i=0;i<40;i++) demoTick ? demoTick(0.05) : 0;
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8771'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    bad = False
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
            for name, vp in [('Handy', dict(width=390, height=780)), ('Desktop', dict(width=1280, height=800))]:
                pg = await b.new_page(viewport=vp); errs = []
                pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
                await pg.goto('http://localhost:8771/index.html'); await pg.wait_for_timeout(1500)
                await pg.mouse.click(vp['width']//2, 40); await pg.wait_for_timeout(300)
                r = await pg.evaluate('(s) => __P.ev(s)', JS)
                ok = not errs and not r.startswith('ERR'); bad |= not ok
                print(('ok    ' if ok else 'FEHLER'), name, r, errs[:3]); await pg.close()
            await b.close()
    finally: srv.terminate()
    raise SystemExit(1 if bad else 0)
asyncio.run(main())
