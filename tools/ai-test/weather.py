# Wetter im Rush (v318): Sturm und Nebel mit Vorwarnung.
# Prüft: Auslosung zu Partiebeginn (seit v322 etwa 40 % der Partien ohne Wetter, erste Vorwarnung nach 90–140 s, abwechselnd), Vorwarnung mit Anzeige und einmaligem Hinweis,
# Sturm: leichte Flieger starten nicht und kehren um, Jets/Bomber starten weiter, Trefferchance der Flieger sinkt, kleine Boote langsamer;
# Nebel: Sicht begrenzt, Radar sieht durch; Ende und nächstes Wetter; Speichern/Laden; Schleier nur im Rush; keine Seitenfehler.
# Vorher: bash build.sh ; Aufruf: python3 weather.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async () => { try { const R = {};
 const seen = { radar: true, radio: true, flak: true, silo: true, listen: true, jammer: true, merc: true, storm: true, fog: true, sand: true };
 const fresh = (seed, sp = seen, wins = 4) => { Object.assign(career, { wins, deck: startDeck(), offer: null, tutDone: true, specialSeen: sp }); const r0 = Math.random, g = seeded(seed); Math.random = () => g(); try { startCards(); } finally { Math.random = r0; } };
 const hold = () => { for (const t of Object.values(cards.state().teams)) { t.nextT = 1e9; t.hand = []; } };
 const run = sec => { for (let i = 0; i < sec / 0.05; i++) { simStep(0.05); updateFx(0.05, 0.05); } };
 // 1) Auslosung
 const plans = []; let ohne = 0; for (let s = 1; s <= 60; s++) { fresh(400 + s); const w = weather.state(); if (!w) { ohne++; continue; } plans.push([w.kind, Math.round(w.warnAt - simTime)]); }
 R.plan = { ohne, arten: [...new Set(plans.map(p => p[0]))].sort(), minWarn: Math.min(...plans.map(p => p[1])), maxWarn: Math.max(...plans.map(p => p[1])) };
 // 2) Vorwarnung: Anzeige, Hinweis (einmal), Schleier deutet sich an
 fresh(77, { ...seen, storm: false }); hold(); params.paused = false; weather.force('storm', 'warn'); updateUi(); weather.render(0.1);
 const el = document.getElementById('rushWeather'), box = document.getElementById('tutBox');
 R.warn = { anzeige: !el.hidden && /Sturm in/.test(el.textContent), hinweis: !box.hidden && /Sturm/.test(document.getElementById('tutT').textContent), pausiert: params.paused };
 document.getElementById('tutOk').click(); R.warn.gemerkt = !!career.specialSeen.storm; params.paused = false;
 // 3) Sturm: Starts, Umkehr, Treffer, Boote
 { fresh(78); hold(); params.paused = false; for (const u of units) if (!u.def.building && u.alive) kill(u, true);
   const field = units.find(u => u.team === ME && u.type === 'airfield'); const mk = type => { const u = spawn(type, ME, field.pos.x, field.pos.z); u.built = 1; u.home = field; u.state = 'parked'; u.fuel = u.def.fuel; return u; };
   const jabo = mk('plane'), bomber = mk('bomber'), heli = mk('heli'); const flyer = mk('plane'); startTakeoff(flyer); flyer.state = 'fly';
   const foe = spawn('tank', 'red', field.pos.x + 3, field.pos.z); foe.built = 1; const hc0 = hitChance(bomber, foe, 'bomber'); const ship0 = spawn('speedboat', ME, 0, 0);
   weather.force('storm', 'on'); simStep(0.05);
   R.sturm = { jaboStart: startTakeoff(jabo) !== false && jabo.state === 'takeoff', heliStart: startTakeoff(heli) !== false && heli.state === 'takeoff', bomberStart: startTakeoff(bomber) !== false, umkehr: flyer.state === 'rtb',
     treffer: +(hitChance(bomber, foe, 'bomber') - hc0).toFixed(2), boot: weather.speedK(ship0), panzer: weather.speedK(foe), anzeige: /noch/.test(el.textContent) || (weather.render(0.1), /noch/.test(el.textContent)), schleier: (weather.render(5), document.getElementById('weatherFx').className) };
   weatherFx.reset(); sun.intensity = 2.7; hemi.intensity = 1.35; weather.reset(); updateFx(0.05, 0.05); weather.force('storm', 'on'); const sun0 = sun.intensity; for (let i = 0; i < 80; i++) updateFx(0.05, 0.1); weatherFx.strike(); for (let i = 0; i < 12; i++) updateFx(0.05, 0.05); renderInterp(0.5);
   R.sturm.fx = { stufe: +weatherFx.level().toFixed(2), dunkler: sun.intensity < sun0, roll: ship0.roll !== 0 && ship0.roll != null };
   run(36); for (let i = 0; i < 120; i++) updateFx(0.05, 0.1); R.sturm.fxDanach = { stufe: weatherFx.level(), licht: Math.abs(sun.intensity - sun0) < 0.01, roll: ship0.roll || 0 };
   R.sturm.danach = { phase: weather.state().phase, art: weather.state().kind, jaboStart: startTakeoff(jabo) !== false }; }
 // 4) Nebel: Sicht, Radar
 { let s = 7001; do { fresh(s++); } while (!derricks.some(d => d.special === 'radar')); hold(); params.paused = false; for (const u of units) if (!u.def.building && u.alive) kill(u, true);
   const tank = { type: 'tank', def: TYPES.tank }; const d = derricks.find(d => d.special === 'radar'); d.owner = d.claim = null;
   let me = null, foe = null; for (let a = 0; a < 24 && !foe; a++) { const p = findTile(d.pos.x + 6 + Math.cos(a) * 3, d.pos.z + Math.sin(a) * 3, k => tileOk(tank, k), 3, false); if (!p) continue; const q = findTile(p[0] + 5, p[1], k => tileOk(tank, k), 2, false);
     if (q && barrierHit(raised({ x: p[0], y: surfAt(p[0], p[1]), z: p[1] }, .7), raised({ x: q[0], y: surfAt(q[0], q[1]), z: q[1] }, .5)) === null && Math.hypot(q[0] - p[0], q[1] - p[1]) > 4.3) { me = spawn('tank', ME, p[0], p[1]); foe = spawn('tank', 'red', q[0], q[1]); me.built = foe.built = 1; } }
   if (!foe) throw new Error('kein Testplatz für Nebel');
   for (const o of derricks) if (o.owner === ME && Math.hypot(o.pos.x - foe.pos.x, o.pos.z - foe.pos.z) < 8) o.owner = o.claim = null;
   const look = () => { updateFog(true); return !!foe.visNow; };
   weather.reset(); const klar = look(); weather.force('fog', 'on'); const nebel = look();
   const r = spot => findTile(spot.x, spot.z, k => tileOk(tank, k), 4, false); d.owner = d.claim = ME; d.prog = 1; const radar = Math.hypot(d.pos.x - foe.pos.x, d.pos.z - foe.pos.z) < 17 ? look() : 'zu weit';
   weather.render(5); updateMist(1); R.nebel = { klar, nebel, radar, schleier: document.getElementById('weatherFx').className, shader: post.uniforms.uMistOn.value, abstand: +hd(me, foe).toFixed(1) };
   // Schwaden: Anteil dichter Zellen beim Aufziehen, voll, beim Auflösen; Muster treibt mit dem Wind
   const share = () => { let n = 0, k = 0; for (let x = -30; x <= 30; x += 3) for (let z = -15; z <= 15; z += 3) { k++; if (weather.mist(x, z) > 0.5) n++; } return +(n / k).toFixed(2); };
   const F = 22, D = 60; weather.force('fog', 'on', 2); const anfang = share(); weather.force('fog', 'on', F * 0.5); const halb = share(); weather.force('fog', 'on', F + 5); const voll = share();
   weather.force('fog', 'on', D - F * 0.5); const lichtet = share(); weather.force('fog', 'on', D - 1); const fastWeg = share();
   weather.force('fog', 'on', F * 0.5); const a0 = [3, 9, 15].map(x => weather.mist(x, 3)); { const st = weather.state(); st.onAt += 20; st.offAt += 20; } simTime += 20; const a1 = [3, 9, 15].map(x => weather.mist(x, 3)); simTime -= 20;
   R.schwaden = { anfang, halb, voll, lichtet, fastWeg, treibt: a0.some((v, i) => Math.abs(v - a1[i]) > 0.05) }; }
 // 4b) Sandsturm (Wüste): Auslosung, Wanderung, Fahrzeuge langsamer und beschädigt, Infanterie nicht, Sicht, Farbe
 { let s = 500; do { fresh(s, seen, s % 12); s++; } while ((mapInfo.biome !== 'desert' || !weather.state()) && s < 900); R.sand = { wueste: mapInfo.biome === 'desert', art: weather.state()?.kind };
   hold(); params.paused = false; for (const u of units) if (!u.def.building && u.alive) kill(u, true);
   const ext = { x0: tc(X0), x1: tc(X1 - 1) }, mid = (ext.x0 + ext.x1) / 2, tank = { type: 'tank', def: TYPES.tank };
   const center = () => { let best = null, bv = 0; for (let x = ext.x0; x <= ext.x1; x += 1) { const v = weather.sand(x, 0); if (v > bv) { bv = v; best = x; } } return best; };
   weather.force('sand', 'on', 15); const c1 = center(); weather.force('sand', 'on', 55); const c2 = center(); R.sand.wandert = c1 != null && c2 != null && Math.abs(c2 - c1) > 15;
   weather.force('sand', 'on', 0); const c = () => center(); let tries = 0; while ((c() == null || Math.abs(c() - mid) > 3) && tries++ < 300) { const st = weather.state(); st.onAt -= 0.25; st.offAt -= 0.25; }
   const x = c(), p = findTile(x, 0, k => tileOk(tank, k), 6, false), q = findTile(x, 3, k => tileOk(tank, k) && Math.hypot(tc(k % N) - p[0], tc((k / N) | 0) - p[1]) > 1.2, 6, false);
   const tk = spawn('tank', 'red', p[0], p[1]), inf = spawn('soldier', 'red', q[0], q[1]); tk.built = inf.built = 1; const far = spawn('tank', 'red', x > mid ? ext.x0 + 3 : ext.x1 - 3, 0); far.built = 1;
   const hp0 = [tk.hp, inf.hp, far.hp]; R.sand.dichte = +weather.sand(tk.pos.x, tk.pos.z).toFixed(2); R.sand.tempo = +weather.speedK(tk).toFixed(2); R.sand.tempoFern = weather.speedK(far); R.sand.tempoInf = weather.speedK(inf);
   const pin = [[tk, tk.pos.x, tk.pos.z], [inf, inf.pos.x, inf.pos.z], [far, far.pos.x, far.pos.z]]; const st = weather.state();
   for (let i = 0; i < 100; i++) { for (const [u, a, b] of pin) { u.pos.x = a; u.pos.z = b; u.path = null; } st.onAt += 0.05; st.offAt += 0.05; simStep(0.05); } // Sturm „anhalten“, damit er über dem Panzer bleibt
   R.sand.schaden = { panzer: +(hp0[0] - tk.hp).toFixed(1), infanterie: +(hp0[1] - inf.hp).toFixed(1), fern: +(hp0[2] - far.hp).toFixed(1) };
   R.sand.sicht = weather.mistLimit(tk) < 8 && weather.mistLimit(far) === Infinity; updateMist(1); R.sand.farbe = weather.mistColor()[0] > 0.7 && weather.mistColor()[2] < 0.4 && post.uniforms.uMistOn.value === 1;
   target.x = tk.pos.x; target.z = tk.pos.z; for (let i = 0; i < 60; i++) updateFx(0.05, 0.1); R.sand.fx = +weatherFx.sandLevel().toFixed(2); }
 // 4c) Wirbelsturm (Grasland): Auslosung, Aufsetzpunkt, Bahn, Schaden, Herumwirbeln, Ausweichen, Flieger, Optik
 { let s = 900; const arten = new Set(); for (let i = 0; i < 40; i++) { fresh(s + i, seen, i % 2 ? 0 : 5); if (biomeId(mapInfo.biome) === 'grassland') { weather.state() && arten.add(weather.state().kind); } }
   R.tornado = { arten: [...arten].sort() }; let t0 = 0; do { fresh(1200 + t0++, seen, 5); } while (biomeId(mapInfo.biome) !== 'grassland' && t0 < 50);
   hold(); params.paused = false; for (const u of units) if (!u.def.building && u.alive) kill(u, true);
   weather.force('tornado', 'warn'); const w = weather.state(); const hqs = units.filter(u => u.type === 'hq'); R.tornado.punkt = { land: TH[tileAt(w.x, w.z)] > 0, abstandHQ: Math.round(Math.min(...hqs.map(h => Math.hypot(h.pos.x - w.x, h.pos.z - w.z)))) };
   for (let i = 0; i < 4; i++) updateFx(0.05, 0.1); R.tornado.warnRing = weather.tornadoAt()?.on === false;
   weather.force('tornado', 'on', 4); const w2 = weather.state(); const tank = { type: 'tank', def: TYPES.tank };
   const put = (type, team, dx, dz) => { const p = findTile(w2.x + dx, w2.z + dz, k => tileOk({ type, def: TYPES[type] }, k), 3, false); if (!p) return null; const u = spawn(type, team, p[0], p[1]); u.built = 1; return u; };
   const inf = put('soldier', 'red', 0.4, 0), tk = put('tank', 'blue', 1.8, 0.5), flee = put('tank', 'red', -4.5, 0), pl = spawn('plane', 'blue', w2.x + 1, w2.z); pl.built = 1; pl.state = 'fly'; pl.pos.y = 8; pl.home = null;
   const hp = u => u ? u.hp : null, h0 = [hp(tk), hp(pl)], s0 = { x: w2.x, z: w2.z }, f0 = flee && { x: flee.pos.x, z: flee.pos.z }, i0 = inf && { x: inf.pos.x, z: inf.pos.z };
   const sp0 = WEATHER.tornado.speed; WEATHER.tornado.speed = 0; // für die Messung auf der Stelle
   let flog = false; for (let i = 0; i < 40; i++) { if (pl.alive) { pl.pos.x = weather.state().x + 1; pl.pos.z = weather.state().z; } simStep(0.05); updateFx(0.05, 0.05); if (inf?.fling) flog = true; }
   WEATHER.tornado.speed = sp0; const w3 = weather.state(); for (let i = 0; i < 40; i++) simStep(0.05); R.tornado.wandert = Math.hypot(weather.state().x - s0.x, weather.state().z - s0.z) > 1;
   R.tornado.wirbel = { geflogen: flog || !inf?.alive, weg: inf ? (!inf.alive || Math.hypot(inf.pos.x - i0.x, inf.pos.z - i0.z) > 2) : 'kein Platz' };
   R.tornado.schaden = { panzer: tk ? Math.round(h0[0] - (tk.alive ? tk.hp : 0)) : 'kein Platz', flieger: Math.round(h0[1] - (pl.alive ? pl.hp : 0)) };
   R.tornado.ausweichen = flee ? (() => { const ax = f0.x - s0.x, az = f0.z - s0.z, L = Math.hypot(ax, az); return +(((flee.pos.x - f0.x) * ax + (flee.pos.z - f0.z) * az) / L).toFixed(1); })() : 'kein Platz'; // Weg vom Aufsetzpunkt weg
   R.tornado.fx = +weatherFx.tornadoLevel().toFixed(2); run(40); R.tornado.ende = weather.state()?.kind !== 'tornado' || weather.state().phase !== 'on'; }
 // 5) Speichern/Laden
 { fresh(91); hold(); weather.force('fog', 'warn', 0); params.paused = true; const w0 = { ...weather.state() }; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
   startDemo(); const demoLeer = !weather.state(); await continueGame(); const w1 = weather.state(); R.laden = { demoLeer, art: w1?.kind === w0.kind, zeit: Math.abs((w1?.onAt ?? 0) - w0.onAt) < 0.01 }; }
 // 6) Kommando-Modus: kein Wetter
 { startDemo(); weather.render(1); R.kommando = { zustand: weather.state(), schleier: document.getElementById('weatherFx').className, anzeige: document.getElementById('rushWeather').hidden }; }
 return JSON.stringify(R); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8754'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport=dict(width=390, height=780)); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8754/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('(s) => __P.ev(s)', JS); print(r, errs[:3])
            if r.startswith('ERR'): raise SystemExit(1)
            d = json.loads(r); pl = d['plan']; w = d['warn']; s = d['sturm']; n = d['nebel']
            checks = {'Auslosung (seltener, oft ohne)': 12 <= pl['ohne'] <= 36 and pl['arten'] == ['fog', 'storm'] and pl['minWarn'] >= 90 and pl['maxWarn'] <= 140,
                 'Vorwarnung mit Anzeige und Hinweis': w['anzeige'] and w['hinweis'] and w['pausiert'] and w['gemerkt'],
                 'Sturm: leichte Flieger am Boden': not s['jaboStart'] and not s['heliStart'] and s['umkehr'], 'Sturm: Bomber startet': s['bomberStart'],
                 'Sturm: Flieger treffen schlechter': s['treffer'] <= -0.1, 'Sturm: Boote langsamer, Panzer nicht': s['boot'] < 1 and s['panzer'] == 1,
                 'Sturm: Anzeige und Schleier': s['anzeige'] and s['schleier'] == 'storm',
                 'Sturm-Optik: Regen, Licht, Schaukeln, Blitz': s['fx']['stufe'] > 0.9 and s['fx']['dunkler'] and s['fx']['roll'] and s['fxDanach']['stufe'] == 0 and s['fxDanach']['licht'] and s['fxDanach']['roll'] == 0, 'Sturm endet, Nebel folgt': s['danach']['phase'] == 'idle' and s['danach']['art'] == 'fog' and s['danach']['jaboStart'],
                 'Nebel: Sicht begrenzt': n['klar'] and not n['nebel'] and n['schleier'] == '' and n['shader'] == 1,
                 'Nebel in Schwaden': d['schwaden']['anfang'] < 0.25 and 0.15 < d['schwaden']['halb'] < 0.9 and d['schwaden']['voll'] > 0.8 and 0.15 < d['schwaden']['lichtet'] < 0.9 and d['schwaden']['fastWeg'] < 0.25 and d['schwaden']['treibt'], 'Nebel: Radar sieht durch': n['radar'] is True,
                 'Sandsturm: nur in der Wüste': d['sand']['wueste'] and d['sand']['art'] == 'sand', 'Sandsturm wandert': d['sand']['wandert'],
                 'Sandsturm: Fahrzeuge langsam': d['sand']['dichte'] > 0.4 and d['sand']['tempo'] < 0.8 and d['sand']['tempoFern'] == 1 and d['sand']['tempoInf'] == 1,
                 'Sandsturm: Schaden nur an Fahrzeugen darin': d['sand']['schaden']['panzer'] > 3 and d['sand']['schaden']['infanterie'] == 0 and d['sand']['schaden']['fern'] == 0,
                 'Sandsturm: Sicht und Farbe': d['sand']['sicht'] and d['sand']['farbe'], 'Sandsturm: Optik': d['sand']['fx'] > 0.2,
                 'Wirbelsturm nur im Grasland, mit den anderen': 'tornado' in d['tornado']['arten'], 'Wirbelsturm: Aufsetzpunkt auf Land, weg vom HQ': d['tornado']['punkt']['land'] and d['tornado']['punkt']['abstandHQ'] >= 9 and d['tornado']['warnRing'],
                 'Wirbelsturm: wandert und endet': d['tornado']['wandert'] and d['tornado']['ende'], 'Wirbelsturm: wirbelt Infanterie': d['tornado']['wirbel']['geflogen'] and d['tornado']['wirbel']['weg'] is not False,
                 'Wirbelsturm: Schaden': (d['tornado']['schaden']['panzer'] == 'kein Platz' or d['tornado']['schaden']['panzer'] > 10) and d['tornado']['schaden']['flieger'] > 20,
                 'Wirbelsturm: Ausweichen': d['tornado']['ausweichen'] == 'kein Platz' or d['tornado']['ausweichen'] > 0.3,
                 'Laden': d['laden']['demoLeer'] and d['laden']['art'] and d['laden']['zeit'], 'Kommando ohne Wetter': d['kommando']['zustand'] is None and d['kommando']['schleier'] == '' and d['kommando']['anzeige'],
                 'keine Seitenfehler': not errs}
            bad = [k for k, v in checks.items() if not v]
            print('FEHLER: ' + ', '.join(bad) if bad else 'Wetter: alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
    finally: srv.terminate()
asyncio.run(main())
