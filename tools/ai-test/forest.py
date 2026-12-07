# Rush: Panzer durchqueren Wald langsam, ohne ihn zu roden. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:4,deck:startDeck(),offer:null}); startCards(); params.paused=false; for (const u of units) if (!u.def.building) kill(u,true);
 const tank={type:'tank',def:TYPES.tank}; let fk=-1; for(let k=0;k<N*N;k++){ if(FOREST[k]!==1) continue; const i=k%N,j=(k/N)|0; let all=true; for(let d=-2;d<=2;d++) if(!inMap(i+d,j)||FOREST[j*N+i+d]!==1) all=false; if(all){fk=k;break;} }
 if(fk<0) return 'kein Wald'; const i=fk%N,j=(fk/N)|0; R.befahrbar=tileOk(tank,fk);
 const st=findTile(tc(i),tc(j),k=>tileOk(tank,k)&&!FOREST[k],12,false); const t=spawn('tank','blue',st[0],st[1]); t.built=1; t.wave=false;
 t.path=findPath(t,tc(i),tc(j)); R.wegDurchWald=(t.path||[]).filter(p=>FOREST[tileAt(p.x,p.y)]).length;
 cards.tick=()=>{}; const before=[...FOREST].filter(v=>v===1).length; for(let n=0;n<3000&&t.path&&t.path.length;n++) simStep(0.1); R.angekommen=Math.round(Math.hypot(t.pos.x-tc(i),t.pos.z-tc(j))*10)/10; R.gerodet=before-[...FOREST].filter(v=>v===1).length; if(R.gerodet!==0) throw new Error("Wald wurde gerodet");
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8749'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8749/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
