# Rush v363: Gattungs-Schalter (Haltung je Land/Luft/See) und Turmbefehle (Ausschreibung). Vorher: bash build.sh
import asyncio, subprocess, time, sys
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try { const R={};
 const run=s=>{ for(let n=0;n<s*10;n++){ for(const u of units) if(u.team!=='blue'&&!u.def.building&&u.alive) kill(u,true); simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 Object.assign(career,{wins:4,deck:Object.assign(startDeck(),{hold:1}),offer:null}); cardSplit=()=>0; startCards(); params.paused=false; for (const u of units) if (!u.def.building) kill(u,true);
 revealAll=true; const hq=units.find(u=>u.team==='blue'&&u.type==='hq'), dh=d=>Math.hypot(d.pos.x-hq.pos.x,d.pos.z-hq.pos.z);
 const mk=(type,x,z,team='blue')=>{ const p=freeSpot(x,z,type,8,false); const u=spawn(type,team,p[0],p[1]); u.built=1; u.wave=true; return u; };
 // Gattungs-Schalter
 const tk=[0,1,2,3,4,5].map(i=>mk('tank',hq.pos.x+4+(i%3)*1.3,hq.pos.z+Math.floor(i/3)*1.3));
 const pl=[0,1].map(i=>{ const u=mk('plane',hq.pos.x+2,hq.pos.z+i*2); return u; });
 renderCards(true); R.leisteSichtbar=!$('cardDom').hidden; R.leisteKnoepfe=[...$('cardDom').querySelectorAll('button')].map(b=>b.textContent).join('|');
 rushDom='air'; stancePress('hold'); const t=cards.team('blue');
 R.haltungen={alle:t.stance,land:cards.stanceOf('blue','land'),luft:cards.stanceOf('blue','air')}; R.einheit={panzer:cards.unitStance(tk[0]),jabo:cards.unitStance(pl[0])};
 renderCards(true); R.knopfAn=$('cardStance').querySelector('.on')?.dataset.stance;
 rushDom='all'; stancePress('advance'); R.alleSetztZurueck=cards.stanceOf('blue','air');
 // Turmbefehl: weiter entfernter fremder Turm
 const land=derricks.filter(d=>!d.water&&d.owner!=='blue').sort((a,b)=>dh(a)-dh(b)); const far=land[Math.min(2,land.length-1)], rig=derricks.indexOf(far);
 far.owner=null; far.claim=null; far.prog=0;
 R.optionen=cards.orderOptions('blue',rig).map(o=>o.kind+':'+o.free).join(',');
 R.befehl=command({t:'towerOrder',rig,kind:'capture'}); R.auftrag=tk.filter(u=>u.order).length; R.anzeige=towerOrderLabel(far);
 R.bomben=command({t:'towerOrder',rig,kind:'bomb'}); R.jabos=pl.filter(u=>u.order).length;
 // Menü über Tippen
 const [sx,sy]=toScreen(tmp.copy(far.pos).setY(far.pos.y+0.6)); rushTap(sx,sy); R.menue=!$('towerMenu').hidden; R.menueKnoepfe=[...$('towerMenu').querySelectorAll('[data-tm]')].map(b=>b.dataset.tm+':'+(b.dataset.kind||'')).join(','); closeTowerMenu();
 // Spielstand
 const snap=JSON.stringify(snapshot()); R.gespeichert=snap.includes('"orders"');
 const t0=simTime; while(simTime-t0<120 && far.owner!=='blue'){ run(2); }
 R.erobert=far.owner==='blue'; R.dauer=Math.round(simTime-t0); run(2); R.auftraegeDanach=(t.orders||[]).filter(o=>o.kind==='capture').length; R.frei=tk.filter(u=>u.alive&&!u.order).length; R.dbg=JSON.stringify((t.orders||[]).map(o=>[o.id,o.kind,o.rig,o.n,o.refill]))+' '+tk.map(u=>u.alive?u.order:'x').join(',');
 // Abbrechen
 const own=derricks.filter(d=>!d.water&&d.owner==='blue')[0], ri=derricks.indexOf(own);
 R.verteidigen=command({t:'towerOrder',rig:ri,kind:'defend'}); R.abbrechen=command({t:'towerCancel',rig:ri,kind:'defend'}); R.nachAbbruch=tk.filter(u=>u.order).length;
 // Bedarf wächst mit der Abwehr: 3 gegnerische Panzer am Turm
 const t2=land.find(d=>d!==far&&d.owner!=='blue'); if(t2){ const ri2=derricks.indexOf(t2); const more=[0,1,2,3,4,5].map(i=>mk('tank',hq.pos.x+6+(i%3)*1.3,hq.pos.z+3+Math.floor(i/3)*1.3)); for(let i=0;i<3;i++) mk('tank',t2.pos.x+i,t2.pos.z+2,'red'); for(let n=0;n<10;n++){ simStep(0.1); updateFog(); } R.mitAbwehr=command({t:'towerOrder',rig:ri2,kind:'capture'})&&cards.army('blue').filter(u=>u.order).length; }
 return JSON.stringify(R); } catch(e){ return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8763'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':780}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://localhost:8763/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]), errs[:3])
    finally: srv.terminate()
asyncio.run(main())
