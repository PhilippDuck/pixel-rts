# Balance des Radarturms: dieselben Karten mit und ohne Radar (Blau wählt zufällig, Rot per KI).
# Gemessen: Siegquote Blau, Partiedauer, Anteil der Zeit, die der Sieger den Radar hielt. Vorher: bash build.sh
# Aufruf: python3 radar-balance.py [Anzahl Seeds]
import asyncio, subprocess, time, json, sys
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const out = [];
 for (const seed of cfg.seeds) for (const radar of [false, true]) {
   Object.assign(career, { wins: 3, deck: startDeck(), offer: null, tutDone: true, specialSeen: { radar: true } });
   Object.assign(mapOpts, { size: 96, format: 2.2, type: 'front', split: 0, biome: 'grassland', baseAccess: true, landforms: true, landformStyle: 2, urbanStyle: 2, sea: 1, radar });
   const r0 = Math.random, g = seeded(seed * 31 + 7); Math.random = () => g();
   try { startCards(seed); params.paused = false; const rd = derricks.find(d => d.radar), held = { blue: 0, red: 0 }; let t = simTime, picks = 0;
     for (let i = 0; i < 5000 && !eco.over; i++) { simStep(0.1); t += 0.1; if (i % 5 === 0) updateFog(); if (rd && rd.owner) held[rd.owner] += 0.1;
       const b = cards.team('blue'); if (b.hand.length && simTime - b.openT > 2 && !b.queued) { cards.pick('blue', Math.floor(Math.random() * b.hand.length), simTime); picks++; } }
     out.push({ seed, radar, hatRadar: !!rd, ende: eco.over, siegBlau: !!stats.win, zeit: Math.round(simTime), held: { blue: Math.round(held.blue), red: Math.round(held.red) } });
   } finally { Math.random = r0; } }
 return JSON.stringify(out); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 20
    seeds = list(range(101, 101 + n)); res = []
    srv = subprocess.Popen(['python3','-m','http.server','8753'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            for i in range(0, len(seeds), 5):  # je 5 Seeds eine frische Seite
                pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
                await pg.goto('http://localhost:8753/index.html'); await pg.wait_for_timeout(1500)
                r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {'seeds': seeds[i:i+5]}]); await pg.close()
                if r.startswith('ERR') or errs: print(r[:400], errs[:2]); raise SystemExit(1)
                res += json.loads(r); print(f'{len(res)} Partien …', flush=True)
            await b.close()
    finally: srv.terminate()
    pairs = [(a, b) for a in res for b in res if a['seed'] == b['seed'] and not a['radar'] and b['radar'] and b['hatRadar']]
    off = [a for a, _ in pairs]; on = [b for _, b in pairs]
    q = lambda xs: f"{sum(x['siegBlau'] for x in xs)}/{len(xs)}"
    avg = lambda xs: round(sum(x['zeit'] for x in xs) / max(1, len(xs)))
    same = sum(a['siegBlau'] == b['siegBlau'] for a, b in pairs)
    holder = [b for b in on if b['held']['blue'] + b['held']['red'] > 0]
    winner_held_more = sum((b['held']['blue'] > b['held']['red']) == b['siegBlau'] for b in holder)
    print(json.dumps({'paare': len(pairs), 'siegBlauOhne': q(off), 'siegBlauMit': q(on), 'gleicherSieger': f'{same}/{len(pairs)}',
                      'dauerOhne': avg(off), 'dauerMit': avg(on), 'siegerHieltRadarLaenger': f'{winner_held_more}/{len(holder)}',
                      'unentschieden': sum(not x['ende'] for x in res)}, ensure_ascii=False))
asyncio.run(main())
