# Rush: Pionier-Panzer baut auf Inselkarten eine Brücke und repariert Fahrzeuge; Luftlandung per Tipp und KI. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 Object.assign(career,{wins:6,deck:startDeck(),offer:null}); cardSplit=()=>-1; startCards(); cards.state().noStash=true; params.paused=false; for (const u of units) if (!u.def.building && u.type!=='transport') kill(u,true);
 const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq'); R.inseln=compOf(tileAt(hq.pos.x,hq.pos.z))!==compOf(tileAt(rhq.pos.x,rhq.pos.z));
 for(const d of derricks) if(!d.water&&compOf(tileAt(d.pos.x,d.pos.z))===compOf(tileAt(hq.pos.x,hq.pos.z))){ d.owner=d.claim='blue'; d.prog=1; } const b=cards.team('blue'); b.hand=['engtank','inf','tank']; b.queued=false; cards.pick('blue',0,simTime,true); const e=units.find(u=>u.alive&&u.type==='engtank'); const br0=bridges.length;
 run(90); R.bruecke={neu:bridges.length-br0, fertig:bridges.filter(x=>x.team==='blue').map(x=>x.built+'/'+x.tiles.length).join(' '), verbunden:compOf(tileAt(hq.pos.x,hq.pos.z))===compOf(tileAt(rhq.pos.x,rhq.pos.z)), plan:!!(e.bplan&&e.bplan.pl), lebt:e.alive};
 // Reparatur
 const tk=spawn('tank','blue',e.pos.x+1,e.pos.z); tk.hp=50; tk.wave=false; run(5); R.repariert=Math.round(tk.hp);
 // Luftlandung per Tipp
 b.hand=['airdrop','inf','tank']; b.queued=false; cardPlayed('blue',cards.pick('blue',0,simTime,true)); R.zielmodus=rushAim&&rushAim.kind; renderCards(true); R.hinweis=document.getElementById('cardBank').textContent;
 const tgt=derricks.find(d=>!d.water&&compOf(tileAt(d.pos.x,d.pos.z))===compOf(tileAt(rhq.pos.x,rhq.pos.z))); groundHit=()=>new THREE.Vector3(tgt.pos.x+2,0,tgt.pos.z); const n0=units.filter(u=>u.alive&&u.team==='blue'&&u.type==='soldier').length; rushTap(0,0); run(3);
 R.gelandet=units.filter(u=>u.alive&&u.team==='blue'&&u.type==='soldier').length-n0;
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8763'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8763/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
