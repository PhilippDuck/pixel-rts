# Rush: Werft und Flugplatz dürfen den Landweg aus der Basis nicht versperren (viele Karten). Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={maps:[]}; const tank={type:'tank',def:TYPES.tank};
 const reach=(hq)=>{ const s0=findTile(hq.pos.x,hq.pos.z,k=>tileOk(tank,k),6,false); if(!s0) return 0; const st=tileAt(s0[0],s0[1]); const seen=new Uint8Array(N*N), q=[st]; seen[st]=1; for(let h=0;h<q.length;h++){ const k=q[h],i=k%N,j=(k/N)|0; for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){ if(!inMap(i+di,j+dj)) continue; const n=k+dj*N+di; if(!seen[n]&&stepOk(tank,k,n)){seen[n]=1;q.push(n);} } } return q.length; };
 let worst=0; for (let m=0;m<16;m++) { Object.assign(career,{wins:m,deck:startDeck(),offer:null}); startCards();
   for (const team of ['blue','red']) { const hq=units.find(u=>u.team===team&&u.type==='hq'); const bs=units.filter(u=>u.team===team&&(u.type==='yard'||u.type==='airfield'));
     const a=reach(hq); for(const b of bs) setBlock(b.pos.x,b.pos.z,1,-1); const b0=reach(hq); for(const b of bs) setBlock(b.pos.x,b.pos.z,1,1);
     const lost=b0-a-bs.length*9; worst=Math.max(worst,lost); if(lost>20) R.maps.push([m,team,W+'x'+D,mapOpts.split,a,b0]); } }
 R.schlimmsterVerlust=worst; return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8745'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8745/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
