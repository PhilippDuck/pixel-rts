# Rush-Inselkarten (ohne Brücke): Transportschiffe setzen beide Seiten automatisch über; Vormerken der nächsten Hand. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={maps:[]};
 const hqc = team => { const h=units.find(u=>u.team===team&&u.type==='hq'); return h?compOf(tileAt(h.pos.x,h.pos.z)):-9; };
 for (let m=0;m<5;m++) { Object.assign(career,{wins:5+m,deck:startDeck(),offer:null}); cardSplit = () => -1; startCards();
   R.maps.push([W+'x'+D, cards.state().islands, hqc('blue'), hqc('red'), units.filter(u=>u.type==='transport'&&u.team==='blue').length, units.filter(u=>u.type==='transport'&&u.team==='red').length]); }
 // Partie: Spieler merkt vor, KI spielt normal
 Object.assign(career,{wins:6,deck:startDeck(),offer:null}); cardSplit = () => -1; startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 const cb=hqc('blue'), cr=hqc('red'), over={blue:new Set(),red:new Set()}; R.vorgemerkt=0;
 for(let i=0;i<600&&!eco.over;i++){ run(1); const b=cards.team('blue');
   if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime);
   if(b.queued&&b.pre==null){ cards.preselect('blue',0); R.vorgemerkt++; } // wird beim vollen Balken automatisch gespielt (pre wieder null)
   for(const u of units) if(u.alive&&u.def.dom==='ground'&&u.def.speed&&u.state!=='cargo'){ const c=compOf(tileAt(u.pos.x,u.pos.z)); if(u.team==='blue'&&c===cr) over.blue.add(u.uid??(u.uid=Math.random())); if(u.team==='red'&&c===cb) over.red.add(u.uid??(u.uid=Math.random())); } }
 R.uebergesetzt={blue:over.blue.size, red:over.red.size}; R.ende=eco.over; R.zeit=Math.round(simTime);
 R.tuerme=derricks.filter(d=>d.owner==='blue').length+':'+derricks.filter(d=>d.owner==='red').length;
 R.faehren=units.filter(u=>u.alive&&u.type==='transport').map(u=>u.team[0]+':'+u.ferry).join(' ');
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8731'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8731/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
