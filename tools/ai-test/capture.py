# Rush-Eroberung: Mehrheit im kleinen Kreis nimmt den Bohrturm, auch im Gefecht; Gleichstand = umkämpft. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:0,unlocked:[],offer:null}); startCards(); params.paused=false;
 for (const u of units) if (!u.def.building) kill(u,true);
 const d=derricks.find(d=>!d.water&&!d.owner), at=(team,type,n)=>{ const l=[]; for(let i=0;i<n;i++){ const u=spawn(type,team,d.pos.x+(i%2?1:-1)*1.2,d.pos.z+(i-1)*0.6); u.built=1; u.pin=u.pos.clone(); l.push(u);} return l; };
 const step=s=>{ for(let t=0;t<s;t+=0.1){ simStep(0.1); for(const u of units) if(u.pin){ u.pos.copy(u.pin); u.path=null; u.hp=u.def.hp; } } };
 const b=at('blue','soldier',3), r=at('red','soldier',2); for (const u of [...b,...r]) { u.shotT=simTime; } step(4); R.mehrheitBlau=[d.claim, Math.round(d.prog*100)/100, d.owner];
 step(6); R.nach10s=[d.owner, d.fight];
 at('red','soldier',1); step(0.1); R.gleichstand=d.fight;
 for (const u of units) if (!u.def.building) kill(u,true); at('red','tank',2); step(12); R.rotUebernimmt=[d.owner, d.claim, units.filter(u=>u.alive&&u.team==='red'&&!u.def.building).map(u=>Math.round(hd(u,d)*10)/10)];
 R.kreis=!!d.zone;
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8733'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8733/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
