# Rush: Tastatur (1–3 Karten/Vormerken, 4–8 Haltungen, Zielen mit Pfeilen/Enter) und Autopause bei offener Kartenwahl. Vorher: bash build.sh
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
START = r"""() => { Object.assign(career,{wins:2,deck:startDeck(),offer:null,tutDone:true}); params.rushAuto=true; startCards(); return 1; }"""
STATE = r"""() => { const t=cards.team('blue'); return JSON.stringify({paused:params.paused,held:rushAutoHeld,hand:t.hand.length,queued:!!t.queued,pre:t.pre,stance:t.stance,aim:rushAim&&rushAim.kind||null,aimA:!!(rushAim&&rushAim.a),cross:!$('kbCross').hidden,stash:(t.stash||[]).length,simT:Math.round(simTime*10)/10,stances:cards.stances('blue')}); }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8741'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    R = {}
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':1280,'height':800})
            pg.on('pageerror', lambda e: print('PAGEERROR', str(e)[:300]))
            await pg.goto('http://localhost:8741/index.html'); await pg.wait_for_timeout(1500)
            await pg.evaluate('s => __P.ev(s)', START)
            async def st(): return json.loads(await pg.evaluate('s => __P.ev(s)', STATE))
            for _ in range(40):
                await pg.wait_for_timeout(250); s = await st()
                if s['hand']: break
            await pg.wait_for_timeout(300); R['1_autopause'] = await st()
            await pg.keyboard.press('Digit1'); await pg.wait_for_timeout(300); R['2_nach_wahl'] = await st()
            await pg.keyboard.press('Digit2'); await pg.wait_for_timeout(300); R['3_vormerken'] = await st()
            await pg.evaluate('s => __P.ev(s)', "() => { const t=cards.team('blue'); t.hand=['napalm','inf','tank']; t.queued=false; t.openT=simTime+0.001; setPaused(false); rushAutoKey=t.openT; renderCards(true); return 1; }")
            await pg.keyboard.press('Digit1'); await pg.wait_for_timeout(300); R['4_vorrat'] = await st()
            await pg.keyboard.press('Shift+Digit1'); await pg.wait_for_timeout(300); R['4b_ziel_start'] = await st()
            await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); R['5_erster_punkt'] = await st()
            await pg.screenshot(path='/tmp/rushkeys_aim.png')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300); R['6_esc_auto'] = await st()
            sts = R['6_esc_auto']['stances']
            await pg.evaluate('s => __P.ev(s)', "() => { const t=cards.team('blue'); setPaused(false); return 1; }")
            if len(sts) > 1:
                await pg.keyboard.press('Digit5'); await pg.wait_for_timeout(300); R['7_haltung'] = await st()
            await pg.evaluate('s => __P.ev(s)', "() => { params.rushAuto=false; const t=cards.team('blue'); t.hand=['inf','tank','aa']; t.queued=false; t.openT=simTime+0.002; setPaused(false); return 1; }")
            await pg.wait_for_timeout(600); R['8_aus'] = await st()
            await pg.screenshot(path='/tmp/rushkeys.png')
    finally: srv.terminate()
    for k, v in R.items(): print(k, v)
asyncio.run(main())
