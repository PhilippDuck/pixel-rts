# Übersetzen (v314): Getroffene Boote gehen samt Einheit unter und verschwinden; beim Anlanden sinkt das leere Boot.
# Vorher: bash build.sh ; Aufruf: python3 raftsink.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""() => { try { const R = {};
 Object.assign(career, { wins: 4, deck: startDeck(), offer: null, tutDone: true }); startCards(); params.paused = true;
 const hq = units.find(u => u.team === ME && u.type === 'hq'), x = hq.pos.x, z = hq.pos.z;
 const run = (n) => { for (let i = 0; i < n; i++) updateWrecks(0.1); };
 for (const type of ['tank', 'soldier']) { const u = spawn(type, ME, x, z); u.built = 1; setAfloat(u, true); const w0 = wrecks.length; kill(u); const w = wrecks[wrecks.length - 1];
   const y0 = w.pos.y; run(20); const y1 = w.g.position.y; run(30);
   R[type] = { art: w.kind, raft: !!u.raft, sinkt: y1 < y0 - 0.5, weg: !wrecks.includes(w), blutlache: !!w.pool }; }
 { const u = spawn('tank', ME, x, z); u.built = 1; setAfloat(u, true); const n0 = wrecks.length; setAfloat(u, false); const w = wrecks.find(w => w.type === 'raft');
   const y0 = w?.pos.y; run(12); const y1 = w?.g.position.y; run(20); R.anlanden = { boot: !!w, versteckt: !u.raft.visible, sinkt: y1 < y0 - 0.3, weg: !wrecks.includes(w) }; }
 { const u = spawn('tank', ME, x, z); u.built = 1; kill(u); const w = wrecks[wrecks.length - 1]; run(60); R.landWrack = { art: w.kind, bleibt: wrecks.includes(w) }; }
 return JSON.stringify(R); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8767'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8767/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('(s) => __P.ev(s)', JS); print(r, errs[:3])
            if r.startswith('ERR'): raise SystemExit(1)
            d = json.loads(r)
            checks = {f'{t} sinkt': d[t]['art'] == 'ship' and d[t]['sinkt'] and d[t]['weg'] and not d[t]['blutlache'] for t in ('tank', 'soldier')}
            checks.update({'Boot beim Anlanden sinkt': all(d['anlanden'].values()), 'Wrack an Land bleibt': d['landWrack']['art'] == 'tank' and d['landWrack']['bleibt'], 'keine Seitenfehler': not errs})
            bad = [k for k, v in checks.items() if not v]
            print('FEHLER: ' + ', '.join(bad) if bad else 'Boote: alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
    finally: srv.terminate()
asyncio.run(main())
