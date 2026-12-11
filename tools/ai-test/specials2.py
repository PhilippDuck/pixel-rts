# Besondere Türme, zweite Welle (Rush, v316): Raketensilo, Abhörstation, Störsender, Söldnerposten.
# Silo: lädt nur beim Halten, Besitzwechsel löscht die Ladung, Ziel nie bei eigenen Truppen, Einschlag trifft Gegner, verschont HQ,
# macht gegnerische Türme neutral, Einschlagstelle für beide Seiten aufgedeckt, Atompilz läuft ohne Fehler ab.
# Abhörstation: gegnerische Truppenwahl kurz als Bild nur für den Besitzer, Einsätze immer. Störsender: Truppen des Besitzers
# im Kreis nur aus der Nähe sichtbar. Söldnerposten: graue Besatzung hält den Turm, bleibt stehen, zählt nirgends mit;
# nach der Eroberung Nachschub bis zur Obergrenze. Speichern/Laden behält Ladung, Söldner und neutrales Team.
# Vorher: bash build.sh ; Aufruf: python3 specials2.py
import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
JS = r"""async () => { try { const R = {};
 const seen = { radar: true, radio: true, flak: true, silo: true, listen: true, jammer: true, merc: true };
 const fresh = (seed, wins = 4) => { Object.assign(career, { wins, deck: startDeck(), offer: null, tutDone: true, specialSeen: seen }); const r0 = Math.random, g = seeded(seed); Math.random = () => g(); try { startCards(); } finally { Math.random = r0; } };
 const find = (kind, s = 9001) => { do { fresh(s++); } while (!derricks.some(d => d.special === kind)); return derricks.find(d => d.special === kind); };
 const tank = { type: 'tank', def: TYPES.tank }, spot = (x, z, r = 4) => findTile(x, z, k => tileOk(tank, k) && !units.some(o => Math.hypot(o.pos.x - tc(k % N), o.pos.z - tc((k / N) | 0)) < 1), r, false);
 const put = (type, team, x, z) => { const p = spot(x, z, 6); if (!p) throw new Error('kein Platz für ' + type); const u = spawn(type, team, p[0], p[1]); u.built = 1; return u; };
 const clearArmy = () => { for (const u of units) if (!u.def.building && u.alive) kill(u, true); };
 let pin = []; const run = (sec) => { for (let i = 0; i < sec / 0.05; i++) { for (const [u, x, z] of pin) { u.pos.x = x; u.pos.z = z; u.path = null; } simStep(0.05); updateFx(0.05, 0.05); } }; // pin: Einheiten festhalten
 const hold = () => { cards.state().teams.blue.nextT = cards.state().teams.red.nextT = 1e9; cards.state().teams.blue.hand = []; cards.state().teams.red.hand = []; }; // keine Karten, keine neuen Truppen
 params.paused = false;
 // 1) Raketensilo
 { const d = find('silo'); clearArmy(); hold(); const hqB = units.find(u => u.type === 'hq' && u.team === ME), hqR = units.find(u => u.type === 'hq' && u.team === 'red');
   d.owner = d.claim = ME; d.prog = 1; d.charge = 0; run(2); const laden = +d.charge.toFixed(3);
   d.owner = d.claim = 'red'; run(0.1); const wechsel = d.charge; d.owner = d.claim = ME; run(0.1);
   // Gegnerischer Trupp weit weg vom Silo, ein gegnerischer Turm (kein Startturm) daneben
   const rig = derricks.filter(o => o !== d && o.site < 0 && !o.water).sort((a, b) => Math.hypot(b.pos.x - hqB.pos.x, b.pos.z - hqB.pos.z) - Math.hypot(a.pos.x - hqB.pos.x, a.pos.z - hqB.pos.z))[0];
   rig.owner = rig.claim = 'red'; rig.prog = 1; const foes = [0, 1, 2].map(i => put(i ? 'tank' : 'soldier', 'red', rig.pos.x + 2, rig.pos.z + i - 1)); pin = [...foes].map(u => [u, u.pos.x, u.pos.z]);
   const friend = put('tank', ME, d.pos.x + 2, d.pos.z); pin.push([friend, friend.pos.x, friend.pos.z]); // eigene Einheit am Silo (weit weg vom Ziel)
   const near = put('tank', ME, rig.pos.x - 2, rig.pos.z - 1); const zielMitEigenen = specials.nukeTarget(ME); kill(near, true);
   const ziel = specials.nukeTarget(ME); const amTrupp = !!ziel && Math.hypot(ziel.x - rig.pos.x, ziel.z - rig.pos.z) < 5;
   d.charge = 0.999; run(0.2); const st = specials.state(), flug = st.missiles.length; const hp0 = foes.map(f => f.hp), fr0 = friend.hp, hq0 = hqR.hp;
   const sideB = players[ME].side, sideR = players.red.side; const ev = (side) => teamEyes(side).some(e => e.clear && Math.hypot(e.pos.x - ziel.x, e.pos.z - ziel.z) < 1);
   const vorher = ev(sideB); run(SILO_T - 3); const kurzVor = { blau: ev(sideB), rot: ev(sideR) }; run(3.2);
   R.silo = { laden, wechsel, zielMitEigenen, amTrupp, flug, vorherAufgedeckt: vorher, kurzVor, nachher: { blau: ev(sideB), rot: ev(sideR) }, flugNach: specials.state().missiles.length, pilz: specials.state().blasts.length,
     gegnerTot: foes.filter(f => !f.alive).length, eigeneHeil: friend.alive && friend.hp === fr0, hqHeil: hqR.alive && hqR.hp === hq0, turmNeutral: rig.owner === null, ladungNull: d.charge < 0.05 };
   pin = []; run(12); R.silo.pilzWeg = specials.state().blasts.length === 0; R.silo.aufdeckungWeg = !ev(sideB); }
 // 2) Abhörstation (v331): gegnerische Truppenwahl kurz als Bild oben rechts, Einsätze immer
 { const d = find('listen'); hold(); const t = cards.state().teams.red, box = document.getElementById('foeIntel');
   const unitCard = Object.keys(CARDS).find(id => CARDS[id].units && cards.canDeployCard('red', id)), order = 'morale';
   const pickRed = id => { box.innerHTML = ''; t.hand = [id, id, id]; t.queued = false; cards.pick('red', 0, simTime); return { n: box.children.length, txt: box.textContent }; };
   d.owner = d.claim = null; const ohne = pickRed(unitCard).n === 0;
   d.owner = d.claim = 'red'; const gegner = pickRed(unitCard).n === 0;
   d.owner = d.claim = ME; const m = pickRed(unitCard);
   const useRed = () => { box.innerHTML = ''; t.gear = [{ id: order, c: 1 }]; t.pendingAim = null; cards.useGear('red', 0, simTime); return { n: box.children.length, txt: box.textContent }; }; // Einsatz von der Leiste
   const einsatz = useRed(); d.owner = d.claim = null; const einsatzOhne = useRed();
   R.abhoer = { ohne, gegner, mit: { sichtbar: m.n === 1, karten: m.n }, meldung: /Abgehört/.test(m.txt) && m.txt.includes(CARDS[unitCard].name), karte: unitCard, ohneMeldung: ohne && gegner, einsatz: einsatz.n === 1 && einsatzOhne.n === 1 && /Gegner setzt ein/.test(einsatzOhne.txt) }; }
 // 3) Störsender
 { const d = find('jammer'); clearArmy(); hold(); for (const o of derricks) if (o !== d && o.owner === ME && Math.hypot(o.pos.x - d.pos.x, o.pos.z - d.pos.z) < 12) o.owner = o.claim = null;
   const foe = put('tank', 'red', d.pos.x + 3, d.pos.z); let me = null; for (let a = 0; a < 16 && !me; a++) { const p = spot(foe.pos.x + Math.cos(a * 0.4) * 4, foe.pos.z + Math.sin(a * 0.4) * 4, 1); if (p && Math.hypot(p[0] - foe.pos.x, p[1] - foe.pos.z) > 3.5 && barrierHit(raised({ x: p[0], y: surfAt(p[0], p[1]), z: p[1] }, .7), raised(foe.pos, .5)) === null) { me = spawn('tank', ME, p[0], p[1]); me.built = 1; } } if (!me) throw new Error("keine freie Sichtlinie"); /* freie Sichtlinie, gut 4 Felder */ me.stance = foe.stance = 'hold';
   const look = () => { updateFog(true); return !!foe.visNow; };
   d.owner = d.claim = null; const frei = look(); d.owner = d.claim = 'red'; d.prog = 1; const gestoert = look();
   const back = { x: me.pos.x, z: me.pos.z }; const p2 = [foe.pos.x + (me.pos.x - foe.pos.x) * 0.45, foe.pos.z + (me.pos.z - foe.pos.z) * 0.45]; /* auf der Sichtlinie näher heran */ me.pos.x = p2[0]; me.pos.z = p2[1]; const nah = look(); me.pos.x = back.x; me.pos.z = back.z;
   const rot = memories[players.red.side]; d.owner = d.claim = ME; senseTeam(players.red.side, rot); const eigenGestoert = !rot.visible.has(me); // auch umgekehrt: rot sieht blau im Kreis nicht
   R.stoer = { frei, gestoert, nah, eigenGestoert, abstand: +Math.hypot(back.x - foe.pos.x, back.z - foe.pos.z).toFixed(1), sicht: SIGHT.tank }; }
 // 4) Söldnerposten
 { const d = find('merc'); const gar = units.filter(u => u.alive && u.team === 'gray');
   R.merc = { besitzer: d.owner, besatzung: gar.length, neutral: !!players.gray?.neutral, nichtInKarten: !cards.state().teams.gray, endZeilen: Object.keys(players).filter(id => !players[id].neutral).length };
   hold(); const start = gar.map(u => ({ x: u.pos.x, z: u.pos.z })); run(12); R.merc.stehenBleiben = Math.max(...gar.map((u, i) => Math.hypot(u.pos.x - start[i].x, u.pos.z - start[i].z)));
   // Speichern/Laden mit Besatzung
   params.paused = true; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
   startDemo(); await continueGame(); params.paused = false; hold(); const d2 = derricks.find(o => o.special === 'merc');
   R.merc.laden = { neutral: !!players.gray?.neutral, besatzung: units.filter(u => u.alive && u.team === 'gray').length, besitzer: d2?.owner };
   // Erobern: Besatzung besiegt, Turm gehört Blau, dann Nachschub bis zur Obergrenze
   for (const u of units) if (u.alive && u.team === 'gray') kill(u); clearArmy(); d2.owner = d2.claim = ME; d2.prog = 1; d2.mercT = 0.01;
   for (let i = 0; i < 6; i++) { d2.mercT = 0.01; run(0.1); } const mine = units.filter(u => u.alive && u.team === ME && u.merc);
   R.merc.nachschub = mine.length; R.merc.leicht = mine.every(u => ['soldier', 'atinf'].includes(u.type)); }
 // 5) Silo-Ladung übersteht Speichern/Laden
 { const d = find('silo'); hold(); d.owner = d.claim = ME; d.prog = 1; d.charge = 0.42; d.chargeBy = ME; params.paused = true; await store.del('save'); saveGame(); let sv; for (let i = 0; i < 60 && !(sv = await store.get('save')); i++) await new Promise(r => setTimeout(r, 50));
   startDemo(); await continueGame(); R.siloLaden = +(derricks.find(o => o.special === 'silo')?.charge ?? -1).toFixed(2); }
 return JSON.stringify(R); } catch (e) { return 'ERR ' + e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8752'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport=dict(width=390, height=780)); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8752/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('(s) => __P.ev(s)', JS.replace('SILO_T', '11')); print(r, errs[:3])
            if r.startswith('ERR'): raise SystemExit(1)
            d = json.loads(r); s = d['silo']; a = d['abhoer']; j = d['stoer']; m = d['merc']
            checks = {'Silo lädt nur beim Halten': 0.035 < s['laden'] < 0.045 and s['wechsel'] < 0.005, 'Ziel nie bei eigenen Truppen': s['zielMitEigenen'] is None,
                 'Ziel am gegnerischen Trupp': s['amTrupp'], 'Rakete fliegt': s['flug'] == 1 and s['flugNach'] == 0 and s['pilz'] == 1,
                 'Aufdeckung nur kurz vor/nach': not s['vorherAufgedeckt'] and s['kurzVor']['blau'] and s['kurzVor']['rot'] and s['nachher']['blau'] and s['aufdeckungWeg'],
                 'Einschlag wirkt': s['gegnerTot'] >= 2 and s['eigeneHeil'] and s['hqHeil'] and s['turmNeutral'] and s['ladungNull'], 'Pilz verweht': s['pilzWeg'],
                 'Abhörstation': a['ohne'] and a['gegner'] and a['mit']['sichtbar'] and a['meldung'] and a['ohneMeldung'] and a['einsatz'],
                 'Störsender': j['frei'] and not j['gestoert'] and j['nah'] and j['eigenGestoert'],
                 'Söldner Start': m['besitzer'] == 'gray' and m['besatzung'] >= 4 and m['neutral'] and m['nichtInKarten'] and m['endZeilen'] == 2,
                 'Söldner bleiben stehen': m['stehenBleiben'] < 1.5, 'Söldner nach Laden': m['laden']['neutral'] and m['laden']['besatzung'] == m['besatzung'] and m['laden']['besitzer'] == 'gray',
                 'Söldner-Nachschub': m['nachschub'] == 4 and m['leicht'], 'Silo-Ladung gespeichert': d['siloLaden'] == 0.42, 'keine Seitenfehler': not errs}
            bad = [k for k, v in checks.items() if not v]
            print('FEHLER: ' + ', '.join(bad) if bad else 'Besondere Türme (zweite Welle): alle Prüfungen bestanden'); raise SystemExit(1 if bad else 0)
    finally: srv.terminate()
asyncio.run(main())
