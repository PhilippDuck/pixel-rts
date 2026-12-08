# Rush speichern und weiterspielen (ein Spielstand: zuletzt gespielte Partie). Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""async (cfg) => { try { const R={};
 Object.assign(career,{wins:6,deck:Object.assign(startDeck(),{boats:1,hold:1}),offer:null}); cardSplit=()=>-1; startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 for(let i=0;i<60&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',0,simTime); }
 const before={n:units.filter(u=>u.alive).length, pts:Math.round(cards.team('blue').pts), hand:cards.team('blue').hand.join(), st:cards.team('blue').stance, isl:cards.state().islands, ships:units.filter(u=>u.alive&&u.type==='transport').length, t:Math.round(simTime)};
 // Luftlandung auf einen Bohrturm, an dem sie erlaubt ist (Platz frei, erkundet); sonst ist der Test nicht aussagekräftig
 cards.state().noStash=true; const okDrop=derricks.filter(d=>!d.water).some(d=>lineStrike(ME,'airdrop',{x:d.pos.x,z:d.pos.z}));
 if (!okDrop) throw new Error('Keine Luftlandung möglich (Testaufbau)');
 const release=strikes.at(-1).release;
 params.paused=true; await store.del('save'); saveGame(); let sv; for (let i=0;i<60&&!(sv=await store.get('save'));i++) await new Promise(r=>setTimeout(r,50)); // IndexedDB schreibt asynchron: warten, bis der Spielstand da ist R.info=sv&&sv.mapName; // pausiert: die echte Spielschleife darf den Abwurf nicht vor der Prüfung landen lassen
 startDemo(); R.demoCard=cardMode; await continueGame();
 // Gespeichert sein muss der laufende Abwurf; nach dem Laden läuft das Spiel (continueGame hebt die Pause auf),
 // daher darf die Landung bis zur Prüfung auch schon regulär stattgefunden haben.
 if (!(sv.rushAir?.strikes||[]).some(s=>s.drop&&s.release===release)) throw new Error('Der laufende Abwurf fehlt im Spielstand.');
 const pending = airRuns.some(f=>f.kind==='airdrop') && strikes.some(s=>s.drop&&s.release===release);
 if (!pending && simTime < release) throw new Error('Der laufende Abwurf fehlt nach dem Laden.');
 const after={n:units.filter(u=>u.alive).length, pts:Math.round(cards.team('blue').pts), hand:cards.team('blue').hand.join(), st:cards.team('blue').stance, isl:cards.state().islands, ships:units.filter(u=>u.alive&&u.type==='transport').length, t:Math.round(simTime)};
 R.before=before; R.after=after; R.cardMode=cardMode; R.ui=!document.getElementById('cards').hidden;
 params.paused=false; t=simTime; for(let i=0;i<60&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',0,simTime); } R.weiter=Math.round(simTime);
 eco.over=false; endGame(true); await new Promise(r=>setTimeout(r,300)); R.nachEnde=!!(await store.get('save'));
 openMenu(); closeMenu(); R.kommandoCard=cardMode; params.paused=false; t=simTime; run(30); const nb=units.filter(u=>u.alive).length; await store.del('save'); saveGame(); for (let i=0;i<60&&!(await store.get('save'));i++) await new Promise(r=>setTimeout(r,50));
 R.kommandoInfo=(await store.get('save')).mapName; startDemo(); await continueGame(); R.kommando=[nb, units.filter(u=>u.alive).length, cardMode, !!Object.keys(controllers).length]; params.paused=false; t=simTime; run(20); R.kommandoWeiter=Math.round(simTime);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8737'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8737/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
