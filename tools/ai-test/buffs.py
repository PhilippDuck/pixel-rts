# Kurzzeit-Befehle und Einsätze im Kartenmodus: Präzision, Weitsicht, Nebelwand, Sperrfeuer, Funkstörung, Moral. Vorher: bash build.sh
import asyncio, subprocess, time
from playwright.async_api import async_playwright
JS = r"""(cfg) => { try {
 Object.assign(career,{wins:0,deck:Object.fromEntries([...CARD_START,...CARD_UNLOCKS].map(id=>[id,1])),offer:null});
 startCards(5); cards.state().noStash=true; params.paused=false; let t=simTime; const run=s=>{ for(const e=t+s;t<e&&!eco.over;){ t+=0.1; simStep(0.1); updateFx(0.1,0.1); updateFog(); } };
 const R={}; run(1);
 const tk=spawn('tank','blue',0,0); const e=spawn('tank','red',3,0); tk.built=e.built=1;
 const h0=hitChance(tk,e), r0=effRange(tk,e);
 cards.team('blue').hand=['aim','inf','tank']; cards.pick('blue',0,simTime); R.praezision=[+h0.toFixed(2), +hitChance(tk,e).toFixed(2)];
 cards.team('blue').hand=['reach','inf','tank']; cards.pick('blue',0,simTime); R.reichweite=[r0, +effRange(tk,e).toFixed(1)];
 cards.team('blue').hand=['smoke','inf','tank']; cards.pick('blue',0,simTime); R.nebelGegnerTrifft=+hitChance(e,tk).toFixed(2);
 run(11); R.nachAblauf=+hitChance(tk,e).toFixed(2);
 // Sperrfeuer auf eine gesehene rote Gruppe
 const grp=[0,1,2].map(i=>{const u=spawn('soldier','red',10+i*0.6,4); u.built=1; return u;}); const sp=spawn('drone','blue',10,4); sp.state='fly'; sp.pos.y=11; sp.fuel=99; sp.anchor.set(10,0,4);
 run(1); const hp0=grp.reduce((a,u)=>a+u.hp,0); cards.team('blue').hand=['barrage','inf','tank']; cards.pick('blue',0,simTime); run(3); R.sperrfeuerSchaden=Math.round(hp0-grp.reduce((a,u)=>a+(u.alive?u.hp:0),0));
 // Funkstörung
 const nt=cards.team('red').nextT; cards.team('blue').hand=['jam','inf','tank']; cards.pick('blue',0,simTime); R.rotVerzoegert=+(cards.team('red').nextT-Math.max(nt,simTime)).toFixed(1);
 const p0=cards.team('blue').pts; cards.team('blue').hand=['morale','inf','tank']; cards.pick('blue',0,simTime); R.moral=Math.round(cards.team('blue').pts-p0);
 // ganze Partie: KI mit allen Karten gegen zufälliges Blau
 const usedR={}, origPick=cards.pick; let n=0;
 for(let i=0;i<700&&!eco.over;i++){ run(1); const b=cards.team('blue'); if(b.hand.length&&simTime-b.openT>2) cards.pick('blue',Math.floor(Math.random()*3),simTime); }
 R.ende=eco.over; R.zeit=Math.round(simTime); R.aktiveBuffsRot=Object.keys(cards.team('red').buffs);
 return JSON.stringify(R); } catch(e) { return 'ERR '+e.stack; } }"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8721'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(); errs=[]
            pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            await pg.goto('http://localhost:8721/index.html'); await pg.wait_for_timeout(1500); print('load', errs)
            r = await pg.evaluate('([s,c]) => __P.ev(s, c)', [JS, {}]); print(r); print('errors', errs[:3])
    finally: srv.terminate()
asyncio.run(main())
