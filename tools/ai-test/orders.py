# Befehlskarten im Kartenmodus: Hand-Regel (≥ 2 Truppen, ≤ 1 Befehl), Sammeln, Rückzug, Erkunden, ganze Partien. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 Object.assign(career,{wins:cfg.wins,unlocked:cfg.wins?[...CARD_UNLOCKS]:[],offer:null});
 startCards(cfg.seed); cards.state().noStash=true; params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 const R={}, hands=[]; let bad=0;
 // Hand-Regel prüfen
 for(let i=0;i<300;i++){ { const tb=cards.state().teams.blue; tb.discard.push(...tb.hand); tb.hand=[]; tb.queued=false; tb.nextT=0; } /* Karten zurück in den Kreislauf (seit v196) */ cards.tick(0.01, simTime); const h=cards.team('blue').hand; const units=h.filter(id=>CARDS[id].units).length, orders=h.filter(id=>cards.isOrder(id)).length; if(units<2||orders>1) bad++; }
 R.handRegelVerletzt=bad;
 // Haltungen testen: Blau bekommt Truppen, dann Sammeln / Rückzug / Halten
 cards.team('blue').hand=['tank','tank','inf']; cards.pick('blue',0,simTime); cards.team('blue').hand=['inf','tank','inf']; cards.pick('blue',0,simTime);
 run(40); const hq=units.find(u=>u.team==='blue'&&u.type==='hq'); const d=u=>Math.round(Math.hypot(u.pos.x-hq.pos.x,u.pos.z-hq.pos.z));
 const own=()=>cards.army('blue').filter(u=>u.def.dom==='ground');
 R.vorAbstand=own().map(d); cards.team('blue').hand=['gather','inf','tank']; cards.pick('blue',0,simTime); run(20); R.sammelnAbstand=own().map(d); R.haltung=cards.team('blue').stance;
 cards.team('blue').hand=['retreat','inf','tank']; cards.pick('blue',0,simTime); run(40); R.rueckzugAbstand=own().map(d);
 cards.team('blue').hand=['scout','inf','tank']; const n0=units.filter(u=>u.team==='blue'&&u.type==='drone').length; cards.pick('blue',0,simTime); run(2); R.drohne=units.filter(u=>u.team==='blue'&&u.type==='drone').length-n0; run(30); R.drohneWeg=units.filter(u=>u.team==='blue'&&u.type==='drone').length===n0;
 // Ganze Partie, beide Seiten mit Befehlskarten (Blau zufällig)
 const used={}; for(let i=0;i<600&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&simTime-b.openT>2){ const r=cards.pick('blue',Math.floor(Math.random()*3),simTime); if(r) used[r.id]=(used[r.id]||0)+1; } }
 R.ende=eco.over; R.sieg=stats.win; R.zeit=Math.round(simTime); R.rotHaltungen=cards.state().teams.red.stance;
 R.blauKarten=used;
 return JSON.stringify(R); } catch(e) { return 'ERR '+e.stack; } }"""
async def run(b, seed, wins):
    pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    await pg.goto('http://localhost:8720/index.html'); await pg.wait_for_timeout(1500)
    r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {'seed':seed,'wins':wins}]); print(seed, wins, r); print('errors', errs[:3])
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8720'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            await asyncio.gather(run(b, 11, 0), run(b, 4, 10))
    finally: srv.terminate()
asyncio.run(main())
