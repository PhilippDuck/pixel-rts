# Angriffsziel verliert die Sicht (Drohne weg): Panzer zieht zur letzten bekannten Stelle und greift wieder an. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 demo=false; mode='game'; Object.assign(mapOpts,{size:96,format:2,type:'pangaea',seed:5}); lobby=defaultRoster(); generateWorld(2); previewSlots=chooseStarts(lobby); startGame(); params.paused=false; eco.over=false;
 let t=0; const run=(s,stop)=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simTime=t; updateUnits(0.1,t); updateMission(0.1,t); updateFx(0.1,0.1); updateFog(); if(stop&&stop()) return true; } return false; };
 const bh=units.find(u=>u.team==='blue'&&u.type==='hq'), rh=units.find(u=>u.team==='red'&&u.type==='hq');
 // Ziel: rote Artillerie mitten auf der Karte, Blau sieht sie nur durch eine Drohne
 let mx=(bh.pos.x+rh.pos.x)/2, mz=(bh.pos.z+rh.pos.z)/2; const p=freeSpot(mx,mz,'tank',12,false); mx=p[0]; mz=p[1];
 const e=spawn('arty','red',mx,mz); e.built=1;
 const dr=spawn('drone','blue',mx,mz); dr.built=1; dr.state='fly'; dr.pos.y=11; dr.fuel=999; dr.anchor.set(mx,0,mz);
 const tp=freeSpot(bh.pos.x+3,bh.pos.z,'tank',8,false); const tk=spawn('tank','blue',tp[0],tp[1]); tk.built=1;
 run(0.3); const R={sichtbar:seenBy(tk,e), abstand:Math.round(hd(tk,e))};
 command({t:'attack',ids:[idOf(tk)],target:idOf(e)}); run(3); R.greiftAn=tk.attack===e;
 kill(dr,true); run(0.5); R.nachDrohne={attack:!!tk.attack, hunt:!!tk.hunt, pfad:!!(tk.path&&tk.path.length)};
 const d0=hd(tk,e); run(8); R.naeherGekommen=+(d0-hd(tk,e)).toFixed(1);
 const done=run(120,()=>tk.attack===e||!e.alive); R.wiederAngriff=tk.attack===e||!e.alive; R.zielTot=!e.alive; R.zeit=Math.round(t);
 // Neuer Befehl beendet die Verfolgung
 const e2=spawn('soldier','red',mx+2,mz+2); e2.built=1; tk.hunt={ref:e2,x:mx,z:mz}; command({t:'move',ids:[idOf(tk)],x:bh.pos.x,z:bh.pos.z}); R.befehlBeendet=!tk.hunt;
 return JSON.stringify(R); } catch(err) { return 'ERR '+err.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8716'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8716/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs)
    finally: srv.terminate()
asyncio.run(main())
