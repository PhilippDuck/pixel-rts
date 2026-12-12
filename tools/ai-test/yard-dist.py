# Werft-Abstand zum HQ und Basis-Abschneiden auf Rush-Karten (feste Seeds). Vorher: bash build.sh ; Aufruf: python3 yard-dist.py [Seeds je Stufe]
# Vorher: bash build.sh ; Aufruf: python3 basepath-scan.py [Seeds je Stufe]
import asyncio, subprocess, time, sys, json
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={maps:[],n:0,worst:0,dist:[],far:[]}; const tank={type:'tank',def:TYPES.tank};
 const reach=(hq)=>{ const s0=findTile(hq.pos.x,hq.pos.z,k=>tileOk(tank,k),6,false); if(!s0) return 0; const st=tileAt(s0[0],s0[1]); const seen=new Uint8Array(N*N), q=[st]; seen[st]=1; for(let h=0;h<q.length;h++){ const k=q[h],i=k%N,j=(k/N)|0; for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){ if(!inMap(i+di,j+dj)) continue; const n=k+dj*N+di; if(!seen[n]&&stepOk(tank,k,n)){seen[n]=1;q.push(n);} } } return q.length; };
 for (let m=0;m<16;m++) for (let s=cfg.from||1;s<(cfg.from||1)+cfg.seeds;s++) { const seed=1000*m+s; Object.assign(career,{wins:m,deck:startDeck(),offer:null}); const rnd0=Math.random, g=seeded(seed); Math.random=()=>g(); try { startCards(); } finally { Math.random=rnd0; } R.n++; // wie eine neue Partie, aber reproduzierbar
   for (const team of ['blue','red']) { const hq=units.find(u=>u.team===team&&u.type==='hq'); const bs=units.filter(u=>u.team===team&&(u.type==='yard'||u.type==='airfield'));
     const a=reach(hq); for(const b of bs) setBlock(b.pos.x,b.pos.z,1,-1); const b0=reach(hq); for(const b of bs) setBlock(b.pos.x,b.pos.z,1,1);
     const lost=b0-a-bs.length*9; const y=bs.find(b=>b.type==='yard'); if(y){ // Wegstrecke (Fahrzeug) vom HQ bis neben die Werft statt Luftlinie
   const s0=findTile(hq.pos.x,hq.pos.z,k=>tileOk(tank,k),6,false), dist=new Int32Array(N*N).fill(-1), st=s0?tileAt(s0[0],s0[1]):-1, q=[st]; let dd=999; if(st>=0){dist[st]=0;
   for(let h=0;h<q.length;h++){const k=q[h],i=k%N,j=(k/N)|0; if(Math.hypot(tc(i)-y.pos.x,tc(j)-y.pos.z)<=2.6){dd=dist[k];break;} for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){ if(!inMap(i+di,j+dj))continue; const n=k+dj*N+di; if(dist[n]<0&&stepOk(tank,k,n)){dist[n]=dist[k]+1;q.push(n);} } } } R.dist.push(dd); if(dd>18)R.far.push({stufe:m+1,seed,team,dist:dd,split:mapOpts.split});} R.worst=Math.max(R.worst,lost);
     if(lost>20){ const per=bs.map(b=>{ setBlock(b.pos.x,b.pos.z,1,-1); const r=reach(hq); setBlock(b.pos.x,b.pos.z,1,1); return [b.type, Math.round(Math.hypot(b.pos.x-hq.pos.x,b.pos.z-hq.pos.z)), r-a]; });
       R.maps.push({stufe:m+1,seed,team,karte:W+'x'+D,biom:mapOpts.biome,split:mapOpts.split,zugang:mapOpts.baseAccess,verlust:lost,gebaeude:per}); } } }
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    srv = subprocess.Popen(['python3','-m','http.server','8748'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8748/index.html'); await pg.wait_for_timeout(1500)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {'seeds': seeds, 'from': int(sys.argv[2]) if len(sys.argv) > 2 else 1}])
            if r.startswith('ERR'): print(r); raise SystemExit(1)
            d = json.loads(r); ds=sorted(d['dist']); print(f"{d['n']} Karten, Werften {len(ds)}, Abstand Median {ds[len(ds)//2]}, 90 % {ds[int(len(ds)*.9)]}, max {ds[-1]}, >18: {len(d['far'])}; schlimmster Verlust {d['worst']} Felder, betroffen: {len(d['maps'])}")
            for m in d['far'][:12]: print('  weit', m)
            for m in d['maps']: print(' ', m)
            print('Seitenfehler:', errs[:3]); raise SystemExit(1 if d['maps'] or errs else 0)
    finally: srv.terminate()
asyncio.run(main())
