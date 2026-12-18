# KI nutzt Turmbefehle und Gattungs-Haltungen (v364): ganze Partien wie cards.py, gezählt werden die Befehle der roten KI. Aufruf: python3 cards.py SEED [SEED …]. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 startCards(cfg.seed); params.paused=false; const R={W, D, sites:previewSlots.length};
 R.flugplaetze=units.filter(u=>u.type==='airfield').length; R.controller=Object.keys(controllers).length;
 let t=simTime; const run=(s)=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 // Blau wählt immer die erste Karte (wie ein unaufmerksamer Spieler), Rot über die KI
 const log=[]; let picks=0; const ord={}, dom={}; const seen=new Set();
 for(let i=0;i<900&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length && simTime-b.openT>2){ cards.pick('blue', cfg.pickBest? 0 : Math.floor(Math.random()*3), simTime); picks++; }
   { const r=cards.team('red'); for(const o of r.orders||[]) if(!seen.has(o.id)){ seen.add(o.id); ord[o.kind]=(ord[o.kind]||0)+1; } for(const [k,v] of Object.entries(r.domStance||{})) dom[k+':'+v]=(dom[k+':'+v]||0)+1; }
   if(i%60===0){ const st=cards.state().teams; log.push([Math.round(simTime), Math.round(st.blue.pts), Math.round(st.red.pts), cards.army('blue').length, cards.army('red').length, derricks.filter(d=>d.owner==='blue').length+':'+derricks.filter(d=>d.owner==='red').length]); } }
 R.befehle=ord; R.gattung=dom; R.ende=eco.over; R.sieg=stats.win; R.zeit=Math.round(simTime); R.picks=picks; R.log=log;
 R.typen={blau:[...new Set(cards.army('blue').map(u=>u.type))], rot:[...new Set(cards.army('red').map(u=>u.type))]};
 R.flugzeugeRot=units.filter(u=>u.team==='red'&&u.def.dom==='air').map(u=>u.state);
 renderCards(true); R.ui={hand:document.querySelectorAll('#cardHand .card').length, oil:document.getElementById('oil').textContent.slice(0,60)};
 return JSON.stringify(R); } catch(e) { return 'ERR '+e.stack; } }"""
async def run(seed):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':780}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.goto('http://localhost:8719/index.html'); await pg.wait_for_timeout(1500); print('load', errs)
        r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {'seed':seed}]); print(seed, r); print('errors', errs[:3])
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8719'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        import sys
        await asyncio.gather(*[run(int(s)) for s in (sys.argv[1:] or ['11'])])
    finally: srv.terminate()
asyncio.run(main())
