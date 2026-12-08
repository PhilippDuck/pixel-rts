# Radarturm (Rush, v308): Münzwurf ~50 % (Insel-/Brückenkarten ohne faire Landmitte: keiner), faire Lage in der Mitte, kein Startturm, große Sicht für den Besitzer,
# einmaliger Hinweis beim ersten Sehen, Speichern/Laden und Revanche behalten ihn.
# Vorher: bash build.sh ; Aufruf: python3 radar.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async () => { try { const R = {};
 const fresh = (seed, wins = 4) => { Object.assign(career, { wins, deck: startDeck(), offer: null, tutDone: true, specialSeen: { radar: true } }); const r0 = Math.random, g = seeded(seed); Math.random = () => g(); try { startCards(); } finally { Math.random = r0; } };
 // 1) Häufigkeit und Lage über viele neue Partien
 let n = 0, mit = 0, unfair = 0, start = 0, wasser = 0, mehrere = 0, offs = [], muenze = 0, landFehlt = 0;
 for (let s = 1; s <= 60; s++) { fresh(7000 + s, s % 12); n++; if (mapOpts.radar) muenze++; const rs = derricks.filter(d => d.radar); if (mapOpts.radar && !(mapOpts.split !== 0) && !rs.length) landFehlt++; /* durchgehendes Land: Radar muss da sein */ if (rs.length > 1) mehrere++; const d = rs[0]; if (!d) continue; mit++;
   const [a, b] = units.filter(u => u.type === 'hq'), off = Math.abs(Math.hypot(d.pos.x - a.pos.x, d.pos.z - a.pos.z) - Math.hypot(d.pos.x - b.pos.x, d.pos.z - b.pos.z));
   offs.push(Math.round(off * 10) / 10); if (off > 6) unfair++; if (d.site >= 0) start++; if (d.water) wasser++; if (!mapOpts.radar) throw new Error('Radar ohne mapOpts.radar'); }
 R.haeufigkeit = { partien: n, muenze, mitRadar: mit, anteil: Math.round(mit / n * 100) + '%', landFehlt, unfair, startturm: start, wasser, mehrere, groessterVersatz: Math.max(...offs) };
 // 2) Sicht: Partie mit Radar suchen, Radar an Blau geben, roten Panzer in 15 Feldern Entfernung (weit außerhalb der normalen 5) prüfen
 let s = 7001; do { fresh(s++); } while (!derricks.some(d => d.radar));
 const d = derricks.find(d => d.radar), me = players[ME].side;
 const spot = findTile(d.pos.x + 13, d.pos.z + 6, k => tileOk({ type: 'tank', def: TYPES.tank }, k), 6, false);
 const foe = spawn('tank', 'red', spot[0], spot[1]); foe.built = 1; const dist = Math.round(Math.hypot(foe.pos.x - d.pos.x, foe.pos.z - d.pos.z));
 for (const u of units) if (u.team === ME && !u.def.building && Math.hypot(u.pos.x - foe.pos.x, u.pos.z - foe.pos.z) < 12) kill(u, true);
 d.owner = d.claim = null; updateFog(true); const ohne = !!foe.visNow;
 d.owner = d.claim = ME; d.prog = 1; updateFog(true); const mit2 = !!foe.visNow;
 const eye = teamEyes(me).find(e => e.range === 18);
 R.sicht = { abstand: dist, ohneRadar: ohne, mitRadar: mit2, auge: eye ? Math.round((eye.pos.y - d.pos.y) * 10) / 10 : null };
 // 3) Hinweis beim ersten Sehen (Spiel pausiert, Box sichtbar, Verstanden schließt und merkt es sich)
 career.specialSeen = {}; params.paused = false; memories[me].towers.set(d, ME); updateUi();
 const box = document.getElementById('tutBox'), ok = document.getElementById('tutOk');
 R.hinweis = { sichtbar: !box.hidden, titel: document.getElementById('tutT').textContent, pausiert: params.paused };
 ok.click(); updateUi(); R.hinweis.nachOk = { sichtbar: !box.hidden, pausiert: params.paused, gemerkt: !!career.specialSeen.radar, gespeichert: !!JSON.parse(localStorage.getItem('pixelrts-career-2')).specialSeen?.radar };
 updateUi(); R.hinweis.nichtNochmal = box.hidden;
 // 4) Speichern und Laden
 params.paused = true; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
 const idx = derricks.indexOf(d); startDemo(); await continueGame(); params.paused = true;
 R.laden = { gespeichert: !!sv?.derricks?.[idx]?.radar, radarNachLaden: derricks.filter(x => x.radar).length, gleicherTurm: !!derricks[idx]?.radar, besitzer: derricks[idx]?.owner };
 // 5) Revanche (gleicher Seed, gleiche Optionen) behält den Radarturm
 const seed = mapOpts.seed; startCards(seed); R.revanche = derricks.filter(x => x.radar).length;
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
            d = json.loads(r); h = d['haeufigkeit']
            bad = [k for k, v in {'Münzwurf 30–70 %': 0.3 <= h['muenze'] / h['partien'] <= 0.7, 'auf Land immer': h['landFehlt'] == 0, 'faire Lage': h['unfair'] == 0, 'kein Startturm': h['startturm'] == 0, 'kein Wasser': h['wasser'] == 0, 'höchstens einer': h['mehrere'] == 0,
                 'Sicht ohne Radar nein': not d['sicht']['ohneRadar'], 'Sicht mit Radar ja': d['sicht']['mitRadar'], 'Hinweis': d['hinweis']['sichtbar'] and d['hinweis']['pausiert'], 'Hinweis schließt': not d['hinweis']['nachOk']['sichtbar'] and not d['hinweis']['nachOk']['pausiert'] and d['hinweis']['nachOk']['gespeichert'],
                 'nur einmal': d['hinweis']['nichtNochmal'], 'Laden': d['laden']['gespeichert'] and d['laden']['gleicherTurm'] and d['laden']['radarNachLaden'] == 1, 'Revanche': d['revanche'] == 1, 'keine Seitenfehler': not errs}.items() if not v]
            print('FEHLER: ' + ', '.join(bad) if bad else 'Radarturm: alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
            await b.close()
    finally: srv.terminate()
asyncio.run(main())
