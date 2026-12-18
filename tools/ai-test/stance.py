# Rush-Haltungen als feste Knöpfe (seit v367 nur Vorrücken, Halten, Rückzug): Auswahl, keine Haltungskarten in der Hand, KI wechselt selbst. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:8,deck:Object.assign(startDeck(),{hold:1,retreat:1}),offer:null}); startCards(); params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 R.knoepfe=cards.stances('blue'); renderCards(true); R.dom=[...document.querySelectorAll('#cardStance button')].map(b=>b.textContent+(b.classList.contains('on')?'*':''));
 document.querySelector('#cardStance [data-stance="hold"]').click(); R.ohneSammelnKnopf=!document.querySelector('#cardStance [data-stance="gather"]'); R.nachKlick=cards.team('blue').stance; R.gesperrt=cards.setStance('blue','foo',simTime);
 if(!eco.over){ cards.setStance('blue','advance',simTime); const hb=units.find(u=>u.team==='blue'&&u.type==='hq'); for(let k=0;k<6;k++){ const u=spawn('tank','blue',hb.pos.x+(k%3)*1.5-1.5,hb.pos.z+3+Math.floor(k/3)*1.5); u.wave=true; } run(40); R.panzer=cards.army('blue').filter(u=>u.type==='tank').map(u=>Math.round(Math.hypot(u.pos.x-hb.pos.x,u.pos.z-hb.pos.z))).join(); cards.setStance('blue','retreat',simTime); run(0.3); const hq=units.find(u=>u.team==='blue'&&u.type==='hq'); const g=cards.army('blue').filter(u=>u.def.dom==='ground'&&u.def.speed&&u.state!=='cargo');
   R.sofortZurueck=g.filter(u=>u.path&&u.path.length&&Math.hypot(u.path[u.path.length-1].x-hq.pos.x,u.path[u.path.length-1].y-hq.pos.z)<8).length+'/'+g.filter(u=>Math.hypot(u.pos.x-hq.pos.x,u.pos.z-hq.pos.z)>8).length; }
 cards.setStance('blue','advance',simTime); run(1.2); { const b=cards.team('blue'), o1=b.obj, tk=cards.army('blue').find(u=>u.type==='tank'&&u.path&&u.path.length);
   if (o1&&o1.rig&&tk) { o1.rig.owner=o1.rig.claim='blue'; o1.rig.prog=1; run(1.2); const o2=b.obj, e=tk.path&&tk.path[tk.path.length-1]; R.umgeplant=[Math.round(o1.x)+','+Math.round(o1.z), Math.round(o2.x)+','+Math.round(o2.z), e?Math.round(Math.hypot(e.x-o2.x,e.y-o2.z)):-1]; } else R.umgeplant='kein Ziel'; }
 let stHand=0; const red=new Set(); for(let i=0;i<300&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.some(id=>CARDS[id].stance)||cards.team('red').hand.some(id=>CARDS[id].stance)) stHand++; if(b.hand.length&&!b.queued&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime); red.add(cards.team('red').stance); }
 R.haltungskartenInHand=stHand; R.rotHaltungen=[...red]; R.zeit=Math.round(simTime);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8735'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8735/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
