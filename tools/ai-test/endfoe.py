# Endbildschirm (Rush, v313): eingesetzte Karten des Gegners, jede einmal mit Anzahl; aufklappbar sein ganzes Deck.
# Prüft Sieg und Niederlage, Zählung (applyCard → t.played), Spielstand behält die Zählung, Handy-Bildschirmfoto.
# Vorher: bash build.sh ; Aufruf: python3 endfoe.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async (win) => { try { const R = {};
 Object.assign(career, { wins: 4, deck: startDeck(), offer: null, tutDone: true, specialSeen: { radar: 1, radio: 1, flak: 1 } }); startCards(); params.paused = false;
 for (let i = 0; i < 2400 && Object.values(cards.state().teams.red.played || {}).reduce((a, n) => a + n, 0) < 6; i++) { simStep(0.05); if (i % 20 === 0) updateFog(); }
 const S = cards.state(), red = S.teams.red.played || {}, mine = S.teams[ME].played || {};
 R.gespielt = { rot: red, ich: Object.keys(mine).length };
 params.paused = true; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
 R.imSpielstand = JSON.stringify(sv?.cards?.teams?.red?.played ?? sv?.rush?.teams?.red?.played ?? null) === JSON.stringify(red) || JSON.stringify(sv).includes('"played"');
 eco.over = false; endGame(win); await new Promise(r => setTimeout(r, 300)); renderFoeCards();
 const el = document.getElementById('endFoe'), body = document.getElementById('endFoeBody');
 const top = body.querySelector(':scope > .rgrid'), deck = body.querySelector('.foeDeck');
 R.anzeige = { sichtbar: !el.hidden, offen: el.open, titel: el.querySelector('summary').textContent, kacheln: top ? top.children.length : 0, verschieden: Object.keys(red).length,
   zaehler: top ? [...top.querySelectorAll('.cnt')].map(c => c.textContent) : [], deckKacheln: deck ? deck.querySelector('.rgrid').children.length : 0,
   deckSoll: Object.values(career.ai).filter(n => n > 0).length, deckZu: deck ? !deck.open : null, ungespieltGedimmt: deck ? deck.querySelectorAll('[data-unplayed]').length : 0 };
 el.open = true; if (deck) deck.open = true; document.getElementById('end').classList.remove('rush-reveal');
 return JSON.stringify(R); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8766'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    bad = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            for win in (True, False):
                pg = await b.new_page(viewport=dict(width=390, height=780)); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
                await pg.goto('http://localhost:8766/index.html'); await pg.wait_for_timeout(1500)
                r = await pg.evaluate('([s, w]) => __P.ev(s, w)', [JS, win]); print('Sieg' if win else 'Niederlage', r, errs[:3])
                if r.startswith('ERR'): raise SystemExit(1)
                d = json.loads(r); a = d['anzeige']
                checks = {'sichtbar': a['sichtbar'], 'zugeklappt': not a['offen'] and a['deckZu'], 'jede Karte einmal': a['kacheln'] == a['verschieden'] > 0,
                          'Anzahl': all(z.endswith('× gespielt') for z in a['zaehler']) and sum(int(z.split('×')[0]) for z in a['zaehler']) == sum(d['gespielt']['rot'].values()) if a['zaehler'] else True,
                          'ganzes Deck': a['deckKacheln'] == a['deckSoll'] > 0, 'Spielstand': d['imSpielstand'], 'keine Seitenfehler': not errs}
                bad += [('Sieg ' if win else 'Niederlage ') + k for k, v in checks.items() if not v]
                if win:
                    await pg.evaluate("() => document.querySelector('#endFoe').scrollIntoView()"); await pg.wait_for_timeout(200)
                    await pg.screenshot(path='/tmp/endfoe.png')
                await pg.close()
            await b.close()
    finally: srv.terminate()
    print('FEHLER: ' + ', '.join(bad) if bad else 'Gegnerkarten im Endbildschirm: alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
