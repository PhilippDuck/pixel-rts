# Rush: Sammel- und Angriffspunkt (seit v367 über das Menü: Gelände/HQ antippen); Truppen ziehen dorthin, Markierung bleibt. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 Object.assign(career,{wins:2,deck:startDeck(),offer:null}); startCards(); params.paused=false; const hq=units.find(u=>u.team==='blue'&&u.type==='hq');
 for(let k=0;k<6;k++){ const u=spawn('tank','blue',hq.pos.x+(k%3)*1.5-1.5,hq.pos.z+4+Math.floor(k/3)*1.5); u.built=1; u.wave=true; }
 const p=findTile(hq.pos.x+12,hq.pos.z+6,k=>TH[k]>0&&!WALL[k]&&!FOREST[k],10,false);
 cards.setStance('blue','gather',simTime); cards.setMark('blue','gather',{x:p[0],z:p[1]}); for(let n=0;n<5;n++) simStep(0.1);
 const t=cards.team('blue'); R.ziel=[Math.round(t.obj.x-p[0]),Math.round(t.obj.z-p[1])];
 const tanks=cards.army('blue').filter(u=>u.type==='tank'); R.wegeZumPunkt=tanks.filter(u=>u.path&&u.path.length&&Math.hypot(u.path[u.path.length-1].x-p[0],u.path[u.path.length-1].y-p[1])<6).length+'/'+tanks.length;
 renderCards(true); R.flagge=!!(rushMarkMesh&&rushMarkMesh.visible);
 // v367: Sammeln und Großangriff über das Menü (Gelände bzw. gegnerisches HQ antippen)
 cards.setStance('blue','advance',simTime); groundHit=()=>new THREE.Vector3(p[0],0,p[1]); pickDerrick=()=>null; pickUnit=()=>null; rushTap(200,300);
 R.menue=[...document.querySelectorAll('#towerMenu [data-tm]')].map(b=>b.dataset.tm).join(','); document.querySelector('#towerMenu [data-tm=gather]').click(); simStep(0.1);
 R.sammelnPerMenue=t.stance+':'+Math.round(Math.hypot(t.obj.x-p[0],t.obj.z-p[1])); R.flaggeMenue=!!rushMarkMesh.visible;
 rushTap(200,300); R.aufhebenAngeboten=!!document.querySelector('#towerMenu [data-tm=stop]'); document.querySelector('#towerMenu [data-tm=stop]').click(); R.nachAufheben=t.stance; R.flaggeWeg=!rushMarkMesh.visible;
 const fh=units.find(u=>u.team==='red'&&u.type==='hq'); pickUnit=()=>fh; rushTap(200,300); document.querySelector('#towerMenu [data-tm=assault]').click(); simStep(0.1); R.grossangriff=t.stance+':'+!!(t.obj&&t.obj.hq===fh);
 const rd=derricks.find(d=>d.owner==='red'&&!d.water)||derricks.find(d=>!d.water); cards.setStance('blue','assault',simTime); cards.setMark('blue','assault',{x:rd.pos.x+2,z:rd.pos.z+1}); simStep(0.1); R.angriffAufTurm=!!(t.obj.rig===rd);
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8751'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8751/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
