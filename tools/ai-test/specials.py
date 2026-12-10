# Besondere Türme (Rush, v308 Radar, v312 Funk- und Flakturm, v316 Auslosung aller sieben Arten; Wirkung der neuen in specials2.py): Auslosung (~30 % ohne, nie zweimal derselbe hintereinander),
# faire Lage in der Mitte, kein Startturm; Radar-Sicht, Funkturm verkürzt die Kartenwartezeit, Flakturm schießt auf Flieger und
# wird von Fliegern als Bedrohung umflogen; einmaliger Hinweis je Turmart, Speichern/Laden und Revanche behalten den Turm.
# Vorher: bash build.sh ; Aufruf: python3 specials.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async () => { try { const R = {};
 const fresh = (seed, wins = 4) => { Object.assign(career, { wins, deck: startDeck(), offer: null, tutDone: true, specialSeen: { radar: true, radio: true, flak: true, silo: true, listen: true, jammer: true, merc: true } }); const r0 = Math.random, g = seeded(seed); Math.random = () => g(); try { startCards(); } finally { Math.random = r0; } };
 const find = (kind, s = 7001) => { do { fresh(s++); } while (!derricks.some(d => d.special === kind)); return derricks.find(d => d.special === kind); };
 // 1) Auslosung und Lage über viele neue Partien
 let n = 0, ohne = 0, gleich = 0, unfair = 0, start = 0, wasser = 0, mehrere = 0, landFehlt = 0, offs = [0], last; const K7 = ['radar', 'radio', 'flak', 'silo', 'listen', 'jammer', 'merc'], art = Object.fromEntries(K7.map(k => [k, 0])), gebaut = Object.fromEntries(K7.map(k => [k, 0]));
 career.lastSpecial = undefined;
 for (let s = 1; s <= 180; s++) { fresh(7000 + s, s % 12); n++; const k = mapOpts.special; if (!k) ohne++; else { art[k]++; if (k === last) gleich++; last = k; }
   const rs = derricks.filter(d => d.special); if (k && mapOpts.split === 0 && !rs.length) landFehlt++; if (rs.length > 1) mehrere++; const d = rs[0]; if (!d) continue; gebaut[d.special]++;
   if (d.special !== k) throw new Error('Turmart passt nicht zu mapOpts.special');
   const [a, b] = units.filter(u => u.type === 'hq'), off = Math.abs(Math.hypot(d.pos.x - a.pos.x, d.pos.z - a.pos.z) - Math.hypot(d.pos.x - b.pos.x, d.pos.z - b.pos.z));
   offs.push(Math.round(off * 10) / 10); if (off > 6) unfair++; if (d.site >= 0) start++; if (d.water) wasser++; }
 R.auslosung = { partien: n, ohne, art, gebaut, gleichHintereinander: gleich, landFehlt, unfair, startturm: start, wasser, mehrere, groessterVersatz: Math.max(...offs) };
 const me = players[ME].side;
 // 2) Radar-Sicht: roter Panzer 15 Felder weg (weit außerhalb der normalen 5)
 { const d = find('radar'); const spot = findTile(d.pos.x + 13, d.pos.z + 6, k => tileOk({ type: 'tank', def: TYPES.tank }, k), 6, false);
   const foe = spawn('tank', 'red', spot[0], spot[1]); foe.built = 1; for (const u of units) if (u.team === ME && !u.def.building && Math.hypot(u.pos.x - foe.pos.x, u.pos.z - foe.pos.z) < 12) kill(u, true);
   d.owner = d.claim = null; updateFog(true); const ohneR = !!foe.visNow; d.owner = d.claim = ME; d.prog = 1; updateFog(true); R.radar = { ohne: ohneR, mit: !!foe.visNow }; }
 // 3) Funkturm: Wartezeit auf die nächste Karte (2 s Spielzeit ticken, Uhr steht)
 { const d = find('radio'); const t = cards.state().teams[ME], wait = own => { d.owner = d.claim = own; t.queued = true; t.nextT = simTime + 10; for (let i = 0; i < 40; i++) cards.tick(0.05, simTime); return +(simTime + 10 - t.nextT).toFixed(2); };
   R.funk = { ohne: wait(null), eigen: wait(ME), gegner: wait('red') }; }
 // 4) Flakturm: roter Jabo kreist über dem Turm (festgehalten), Schaden in 4 s; Bedrohung für rote Flieger
 { const d = find('flak'); for (const u of units) if (!u.def.building) kill(u, true); params.paused = false;
   const shoot = own => { d.owner = d.claim = own; d.prog = 1; d.gun = null; const p = spawn('plane', 'red', d.pos.x + 4, d.pos.z + 2); p.built = 1; p.state = 'fly'; p.home = null; p.pos.y = 8; const hp0 = p.hp;
     for (let i = 0; i < 80; i++) { p.pos.set(d.pos.x + 4, 8, d.pos.z + 2); p.attack = null; simStep(0.05); updateFx(0.05, 0.05); } const lost = Math.round(hp0 - (p.alive ? p.hp : 0)); if (p.alive) kill(p, true); return lost; };
   const ohneF = shoot(null), mitF = shoot(ME); d.owner = d.claim = ME;
   const red = spawn('plane', 'red', d.pos.x + 30, d.pos.z); red.built = 1; red.state = 'fly'; red.wave = true; const rs = players.red ? players.red.side : players[Object.keys(players).find(k => !allied(k, ME))].side;
   memories[rs].towers.delete(d); const vorher = rushAirThreats(red, [], true).some(t => Math.hypot(t.x - d.pos.x, t.z - d.pos.z) < 1);
   memories[rs].towers.set(d, ME); const nachher = rushAirThreats(red, [], true).some(t => Math.hypot(t.x - d.pos.x, t.z - d.pos.z) < 1); kill(red, true);
   R.flak = { schadenOhne: ohneF, schadenMit: mitF, bedrohungUnbekannt: vorher, bedrohungBekannt: nachher }; }
 // 5) Hinweis je Turmart (pausiert, Titel passt, Verstanden merkt es sich, nur einmal)
 R.hinweis = {}; const box = document.getElementById('tutBox'), ok = document.getElementById('tutOk');
 for (const kind of ['radar', 'radio', 'flak']) { const d = find(kind); career.specialSeen = {}; params.paused = false; memories[me].towers.set(d, d.owner); updateUi();
   const h = { sichtbar: !box.hidden, titel: document.getElementById('tutT').textContent, pausiert: params.paused }; ok.click(); updateUi();
   Object.assign(h, { zu: box.hidden && !params.paused, gemerkt: !!career.specialSeen[kind], gespeichert: !!JSON.parse(localStorage.getItem('pixelrts-career-2')).specialSeen?.[kind] }); updateUi(); h.nurEinmal = box.hidden; R.hinweis[kind] = h; }
 // 6) Speichern/Laden und Revanche (Flakturm)
 { const d = find('flak'); d.owner = d.claim = ME; d.prog = 1; params.paused = true; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
   const idx = derricks.indexOf(d); startDemo(); await continueGame(); params.paused = true;
   R.laden = { gespeichert: sv?.derricks?.[idx]?.special, nachLaden: derricks.filter(x => x.special).length, gleicherTurm: derricks[idx]?.special, besitzer: derricks[idx]?.owner };
   const seed = mapOpts.seed; startCards(seed); R.revanche = derricks.filter(x => x.special === 'flak').length; }
 return JSON.stringify(R); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8751'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport=dict(width=390, height=780)); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8751/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('(s) => __P.ev(s)', JS); print(r, errs[:3])
            if r.startswith('ERR'): raise SystemExit(1)
            d = json.loads(r); a = d['auslosung']; f = d['funk']; fl = d['flak']
            checks = {'15–45 % ohne Turm': 0.15 <= a['ohne'] / a['partien'] <= 0.45, 'jede Art kommt vor': all(v >= 9 for v in a['art'].values()), 'nie zweimal gleich': a['gleichHintereinander'] == 0,
                 'auf Land immer': a['landFehlt'] == 0, 'faire Lage': a['unfair'] == 0, 'kein Startturm': a['startturm'] == 0, 'kein Wasser': a['wasser'] == 0, 'höchstens einer': a['mehrere'] == 0,
                 'Radar-Sicht': not d['radar']['ohne'] and d['radar']['mit'], 'Funk wirkt nur für Besitzer': f['ohne'] == 0 and f['gegner'] == 0 and 0.3 <= f['eigen'] <= 0.42,
                 'Flak schießt nur besetzt': fl['schadenOhne'] == 0 and fl['schadenMit'] > 20, 'Flak als Bedrohung nur bekannt': not fl['bedrohungUnbekannt'] and fl['bedrohungBekannt'],
                 'Hinweise': all(h['sichtbar'] and h['pausiert'] and h['zu'] and h['gemerkt'] and h['gespeichert'] and h['nurEinmal'] for h in d['hinweis'].values()),
                 'Hinweistitel': d['hinweis']['radio']['titel'].endswith('Funkturm') and d['hinweis']['flak']['titel'].endswith('Flakturm'),
                 'Laden': d['laden']['gespeichert'] == 'flak' and d['laden']['gleicherTurm'] == 'flak' and d['laden']['nachLaden'] == 1, 'Revanche': d['revanche'] == 1, 'keine Seitenfehler': not errs}
            bad = [k for k, v in checks.items() if not v]
            print('FEHLER: ' + ', '.join(bad) if bad else 'Besondere Türme: alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
    finally: srv.terminate()
asyncio.run(main())
