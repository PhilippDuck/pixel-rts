# Neue Rush-Karten 2: Landungsboot setzt Trupp ab, Küsten-Raketenstellung am Ufer trifft Schiffe, Kampfhubschrauber gegen Panzer. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10&&!eco.over;n++){ simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 const setup=()=>{ Object.assign(career,{wins:2,deck:startDeck(),offer:null}); cardSplit=()=>0; startCards(); cards.state().noStash=true; params.paused=false; for (const u of units) if (!u.def.building) kill(u,true); };
 // 1) Landungsboot
 setup(); const b=cards.team('blue'); b.hand=['lcraft','inf','tank']; b.queued=false; const r=cards.pick('blue',0,simTime,true); const lc=units.find(u=>u.alive&&u.type==='lcraft'); R.landung={gespielt:!!r, boot:!!lc, anBord:units.filter(u=>u.alive&&u.state==='cargo'&&u.carrier===lc).length};
 run(70); const sq=units.filter(u=>u.alive&&u.team==='blue'&&u.type==='soldier'); R.landung.abgesetzt=sq.filter(u=>u.state!=='cargo').length; R.landung.bootLebt=lc.alive; R.landung.trupp=sq.map(u=>Math.round(u.pos.x)+','+Math.round(u.pos.z)).join(' '); R.landung.boot=Math.round(lc.pos.x)+','+Math.round(lc.pos.z)+' '+(lc.path?lc.path.length:0)+(lc.autoUnload?'U':'');
 // 2) Küsten-Raketenstellung
 setup(); const b2=cards.team('blue'); b2.hand=['coastgun','inf','tank']; b2.queued=false; cards.pick('blue',0,simTime,true); const cg=units.find(u=>u.alive&&u.type==='coastgun'); R.kueste={gebaut:!!cg};
 if(cg){ cg.built=1; const p=findTile(cg.pos.x,cg.pos.z,k=>tileOk({type:'destroyer',def:TYPES.destroyer},k)&&Math.hypot(tc(k%N)-cg.pos.x,tc((k/N)|0)-cg.pos.z)>9,16,false); const ds=spawn('destroyer','red',p[0],p[1]); ds.built=1; ds.wave=false; const h0=ds.hp; R.kueste.abstand=Math.round(Math.hypot(p[0]-cg.pos.x,p[1]-cg.pos.z)); ds.hp=TYPES.destroyer.hp; run(20); R.kueste.schaden=Math.round(h0-(ds.alive?ds.hp:0)); R.kueste.versenkt=!ds.alive; }
 // 3) Kampfhubschrauber gegen 2 Panzer
 setup(); cards.tick=()=>{}; const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=units.find(u=>u.team==='red'&&u.type==='hq'); const m={x:(hq.pos.x+rhq.pos.x)/2,z:(hq.pos.z+rhq.pos.z)/2};
 const tk=[0,1].map(i=>{ const p=freeSpot(m.x+3,m.z+i*1.5,'tank',8,false); const u=spawn('tank','red',p[0],p[1]); u.built=1; u.wave=false; return u; }); const h=spawn('heli','blue',m.x-6,m.z); h.built=1; h.state='fly'; h.pos.y=2.6; h.anchor.set(m.x,0,m.z); h.wave=true;
 run(30); R.heliSchaden=tk.map(u=>Math.round(TYPES.tank.hp-Math.max(0,u.hp))).join('/'); R.heli={panzerTot:tk.filter(u=>!u.alive).length, heliLebt:h.alive, hoehe:Math.round(h.pos.y*10)/10};
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8757'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8757/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
