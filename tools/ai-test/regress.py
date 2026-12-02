#!/usr/bin/env python3
"""KI-Regressionstest: spielt die Szenarien aus SCENARIOS gegen den Test-Bot (bot.js) und prüft grobe Erwartungen.
Aufruf: tools/ai-test/regress.py [Namensfilter]   (Voraussetzung: playwright, google-chrome; baut zuerst die Testkopie)
Das Ergebnis des Bots (bot.js) ist ein Dict mit u. a. 'win' (Bot gewinnt), 'over' (Spiel beendet), 't' (Sekunden); die Prüfung liegt in `check`."""
import asyncio, subprocess, sys, json, os, time
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.environ.get('OUT', '/tmp/pixel-rts-test')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
# name, Größe, Karte, Seed, KI-Stufe, Dauer (s) – Erwartung: die KI besiegt den Test-Bot (Bot: `stats.win` = False) spätestens nach `max_t` Sekunden (None = nur Fehlerfreiheit); Spielverlauf ist zufällig, deshalb großzügige Grenzen
# Stand v119 (gemessen): continents 358 s, pangaea-brutal 344 s, pangaea-normal 409 s, islands-normal 724 s, islands-hard 701 s
SCENARIOS = [
    ('land-normal',   dict(size=72, type='continents', seed=5, level='normal', T=900), dict(max_t=650)),
    ('pangaea-brutal', dict(size=96, type='pangaea', seed=5, level='brutal', T=900), dict(max_t=550)),
    ('pangaea-normal', dict(size=96, type='pangaea', seed=5, level='normal', T=900), dict(max_t=650)),
    ('islands-normal', dict(size=96, type='islands', seed=4, level='normal', T=900), dict(max_t=None)),
    ('islands-hard',   dict(size=96, type='islands', seed=7, level='hard', T=900), dict(max_t=None)),
    ('narrow-normal',  dict(size=96, type='continents', seed=2, level='normal', T=700), dict(max_t=None)),  # HQ auf schmaler Landzunge: Bauplätze nur per Rastersuche
    ('raid-normal',    dict(size=72, type='continents', seed=5, level='normal', T=900, raid=True), dict(max_t=650)),
]
async def run(name, cfg, port, bot):
    srv = subprocess.Popen(['python3', '-m', 'http.server', str(port)], cwd=OUT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); pg = await b.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto(f'http://localhost:{port}/index.html'); await pg.wait_for_timeout(1500)
            r = json.loads(await pg.evaluate('s => __P.ev(s)', bot.replace('__CFG__', json.dumps(cfg)))); await b.close()
            return name, r, errs
    finally: srv.terminate()
def check(r, exp, errs):
    bad = list(errs)
    if r.get('win'): bad.append('Bot hat gewonnen')
    elif exp['max_t'] and not (r.get('over') and r.get('t', 1e9) <= exp['max_t']): bad.append(f"KI brauchte zu lange (>{exp['max_t']} s)")
    return bad
async def main():
    flt = sys.argv[1] if len(sys.argv) > 1 else ''
    subprocess.run([os.path.join(HERE, 'build.sh')], check=True, env={**os.environ, 'OUT': OUT})
    bot = open(os.path.join(HERE, 'bot.js')).read(); sc = [s for s in SCENARIOS if flt in s[0]]
    res = await asyncio.gather(*[run(n, c, 8900 + i, bot) for i, (n, c, e) in enumerate(sc)])
    fail = 0
    for (n, r, errs), (_, _, exp) in zip(res, sc):
        bad = check(r, exp, errs); fail += bool(bad)
        print(('FEHLER ' if bad else 'ok     ') + n, {k: v for k, v in r.items() if k != 'log'}, bad or ''); [print('   ', l) for l in (r.get('log') or []) if 'ROT ' in str(l)] if os.environ.get('SHOWLOG') else None
    sys.exit(1 if fail else 0)
asyncio.run(main())
