# Neue Rush-Einheiten: Raketen-Flak, Panzerjäger, Raketenwerfer, Sanitätswagen in kleinen Gefechten. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const setup=()=>{ Object.assign(career,{wins:0,deck:startDeck(),offer:null}); startCards(); params.paused=false; revealAll&&revealAll(); cards.tick=()=>{}; for (const u of units) if (!u.def.building) kill(u,true); };
 const hq=()=>units.find(u=>u.team==='blue'&&u.type==='hq'), rhq=()=>units.find(u=>u.team==='red'&&u.type==='hq');
 const mid=()=>({x:(hq().pos.x+rhq().pos.x)/2, z:(hq().pos.z+rhq().pos.z)/2});
 const put=(t,team,x,z)=>{ const p=freeSpot(x,z,t,10,false); const u=spawn(t,team,p[0],p[1]); u.built=1; u.wave=true; return u; };
 const run=s=>{ for(let n=0;n<s*10;n++){ simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 // 1) Raketen-Flak gegen 2 Bomber + 2 Jagdbomber
let m; R.samGegenFlieger=[]; R.panzerjaegerGegenPanzer=[]; R.panzerjaegerGegenInfanterie=[]; R.flakGegenFlieger=[]; for(let rep=0;rep<4;rep++){
 setup(); m=mid(); const sam=put('sam','blue',m.x,m.z); const air=['bomber','bomber','plane','plane'].map((t,i)=>{ const u=spawn(t,'red',m.x+11,m.z-3+i*2); u.built=1; u.state='fly'; u.pos.y=t==='bomber'?9:6; u.anchor.set(m.x,0,m.z); return u; });
 run(25); R.samGegenFlieger.push(air.filter(u=>!u.alive).map(u=>u.type[0]).join('')+(sam.alive?'+':'-'));
 setup(); m=mid(); const fl=put('aa','blue',m.x,m.z); const air2=['bomber','bomber','plane','plane'].map((t,i)=>{ const u=spawn(t,'red',m.x+11,m.z-3+i*2); u.built=1; u.state='fly'; u.pos.y=t==='bomber'?9:6; u.anchor.set(m.x,0,m.z); return u; }); run(25); R.flakGegenFlieger.push(air2.filter(u=>!u.alive).map(u=>u.type[0]).join('')+(fl.alive?'+':'-'));
 // 2) 2 Panzerjäger gegen 2 Panzer
 setup(); m=mid(); const at=[put('atinf','blue',m.x-3,m.z),put('atinf','blue',m.x-3,m.z+1.5)], tk=[put('tank','red',m.x+3,m.z),put('tank','red',m.x+3,m.z+1.5)];
 run(40); R.panzerjaegerGegenPanzer.push(at.filter(u=>u.alive).length+':'+tk.filter(u=>u.alive).length);
 // Gegenprobe: 2 Panzerjäger gegen 2 Infanterie
 setup(); m=mid(); const at2=[put('atinf','blue',m.x-3,m.z),put('atinf','blue',m.x-3,m.z+1.5)], inf=[put('soldier','red',m.x+3,m.z),put('soldier','red',m.x+3,m.z+1.5)];
 run(40); R.panzerjaegerGegenInfanterie.push(at2.filter(u=>u.alive).length+':'+inf.filter(u=>u.alive).length); }
 // 3) Raketenwerfer gegen Infanterie-Pulk in 14 Feldern
 setup(); m=mid(); const ml=put('mrls','blue',m.x-14,m.z); const sp=put('drone','blue',m.x-5,m.z); sp.state='fly'; sp.pos.y=11; sp.anchor.set(m.x-5,0,m.z); const pk=[0,1,2,3].map(i=>put('soldier','red',m.x+(i%2)*1.2,m.z+Math.floor(i/2)*1.2)); pk.forEach(u=>u.wave=false); const hp0=pk.reduce((a,u)=>a+u.hp,0);
 run(20); R.raketenwerfer={schaden:Math.round(hp0-pk.reduce((a,u)=>a+(u.alive?u.hp:0),0)), tot:pk.filter(u=>!u.alive).length, salven: ml.cd>0};
 // 4) Sanitätswagen heilt
 setup(); m=mid(); const md=put('medtruck','blue',m.x,m.z), hurt=put('tank','blue',m.x+1.5,m.z); hurt.hp=60; hurt.wave=false; md.wave=false; run(10); R.sani={vorher:60, nachher:Math.round(hurt.hp), abstand:Math.round(Math.hypot(md.pos.x-hurt.pos.x,md.pos.z-hurt.pos.z)*10)/10, lebt:md.alive&&hurt.alive};
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8755'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8755/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
