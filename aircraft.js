// Erwartete Zeit innerhalb einer kreisförmigen Feuerzone auf einem Flugabschnitt.
function exposure(a, b, t, r) {
  const dx=b.x-a.x, dz=b.z-a.z, len=Math.hypot(dx,dz);
  if (!len) return 0;
  const x=t.x-a.x, z=t.z-a.z, along=(x*dx+z*dz)/len, side2=Math.max(0,x*x+z*z-along*along);
  if (side2 >= r*r) return 0;
  const half=Math.sqrt(r*r-side2);
  return Math.max(0,Math.min(len,along+half)-Math.max(0,along-half));
}
function bomberRisk(u, threats) {
  const target=u.attack?.pos, home=u.home?.pos;
  if (!target || !home || !u.home.alive || !threats.length || (u.ammo ?? u.def.bombs)<1) return false;
  const sp=u.def.speed, turnTime=Math.PI/(u.def.turn ?? 2.4);
  if (u.cd > Math.hypot(target.x-u.pos.x,target.z-u.pos.z)/sp + 2) return false;
  let danger=false, damage=0;
  for (const t of threats) {
    if (exposure(u.pos,target,t,t.r+2)>0 || Math.hypot(target.x-t.x,target.z-t.z)<t.r+2) danger=true;
    const r=t.fireRange ?? t.r;
    const approach=exposure(u.pos,target,t,r), exit=exposure(target,home,t,r);
    const atTarget=Math.hypot(target.x-t.x,target.z-t.z)<r+1;
    if (approach+exit>0 || atTarget) damage += (t.dps ?? 12)*((approach+exit)/sp + (atTarget ? turnTime+1 : .4));
  }
  return danger && u.hp-damage*1.25>u.def.hp*.25;
}
// Jagdbomber: Dauerangriff ohne Flak, gerichteter Flugpass in gefährlicher Umgebung.
const jaboPriority={cruiser:22,destroyer:18,carrier:16,tank:15,arty:14,mrls:14,ifv:12,medtruck:8,aa:2,sam:2,soldier:0};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function planJaboPass(u,target,threats){
  const p=target.pos,range=u.def.range,lead=range+2.6,offset=range*.30;
  let best=null;
  for(let i=0;i<12;i++){
    const angle=i*Math.PI/6,dx=Math.cos(angle),dz=Math.sin(angle);
    for(const side of [-1,1]){
      const entry={x:-dx*lead-dz*offset*side,z:-dz*lead+dx*offset*side};
      const exit={x:dx*(lead+2)-dz*offset*side,z:dz*(lead+2)+dx*offset*side};
      const a={x:p.x+entry.x,z:p.z+entry.z},b={x:p.x+exit.x,z:p.z+exit.z};
      let damage=0,zones=0;
      for(const t of threats){
        const r=t.fireRange??t.r,length=exposure(u.pos,a,t,r)+exposure(a,b,t,r);
        if(length>0){zones++;damage+=(t.dps??12)*length/u.def.speed;}
      }
      const turn=Math.abs(Math.atan2(Math.sin(Math.atan2(a.x-u.pos.x,a.z-u.pos.z)-u.heading),Math.cos(Math.atan2(a.x-u.pos.x,a.z-u.pos.z)-u.heading)));
      const score=damage*1.6+distance(u.pos,a)*.65+turn*3;
      // Bei einer Feuerzone riskanter, bei überlappender Flugabwehr konservativer.
      const budget=u.hp*(zones<=1&&u.hp>=u.def.hp*.6?1.05:.62);
      if(damage<=budget&&(!best||score<best.score))best={entry,exit,damage,zones,score};
    }
  }
  return best;
}

// Der enge Kampfkreis bleibt innerhalb der Waffenreichweite. Nur wenn auch
// der Anflug und der ganze Kreis frei von Flak sind, lohnt sich Dauerfeuer.
function jaboSafeCircle(u,target,threats){
  const r=u.def.range*.62,p=target.pos;
  return !threats.some(t=>{
    const fire=t.fireRange??t.r;
    return distance(p,t)<fire+r+1||exposure(u.pos,p,t,fire+1)>0;
  });
}
function jaboCircleAim(u,target){
  const p=target.pos,r=u.def.range*.62,dx=u.pos.x-p.x,dz=u.pos.z-p.z,n=Math.hypot(dx,dz);
  if(n>r+1.5)return {x:p.x+dx/n*r,z:p.z+dz/n*r};
  // Ein fester Drehsinn und ein vorausliegender Kreispunkt verhindern Zickzack.
  const a=n>.1?Math.atan2(dz,dx):Math.atan2(Math.cos(u.heading),Math.sin(u.heading));
  return {x:p.x+Math.cos(a+.9)*r,z:p.z+Math.sin(a+.9)*r};
}
function jaboAim(u,dt,foes,threats,valid){
  const clear=()=>{u.jaboRun=null;u.attack=null;};
  let run=u.jaboRun;
  if(run?.phase!=='exit'&&run&&!valid(run.target)){
    if(run.phase==='strike'){run.phase='exit';run.exitPoint={x:u.pos.x+Math.sin(u.heading)*10,z:u.pos.z+Math.cos(u.heading)*10};run.age=0;u.attack=null;}
    else{clear();run=null;}
  }
  if(run?.phase==='sustain'&&!jaboSafeCircle(u,run.target,threats)){clear();run=null;u.jaboWait=0;}
  // Eine nicht mehr geschützte Angriffsfläche nicht unnötig verlassen.
  if(run&&run.phase!=='exit'&&run.phase!=='sustain'&&jaboSafeCircle(u,run.target,threats)){run.phase='sustain';run.age=0;}
  if(!run){
    u.jaboWait=Math.max(0,(u.jaboWait||0)-dt);
    if(u.jaboWait>0)return null;
    u.jaboWait=.6;
    const candidates=foes.filter(f=>valid(f)&&(!u.defenseUnit||u.defenseAirGoal===f)).sort((a,b)=>score(b)-score(a)).slice(0,8);
    function score(f){return (u.defenseUnit?0:(jaboPriority[f.type]??5))-distance(u.pos,f.pos)*.7;}
    for(const target of candidates){
      if(jaboSafeCircle(u,target,threats)){run=u.jaboRun={target,phase:'sustain',age:0};break;}
      const plan=planJaboPass(u,target,threats);
      if(plan){run=u.jaboRun={...plan,target,phase:'approach',age:0,shots:0,lastShot:u.shotT};break;}
    }
    if(!run){u.attack=null;return null;}
  }
  run.age+=dt;
  if(run.phase==='sustain'){u.attack=run.target;return jaboCircleAim(u,run.target);}
  if(run.phase==='exit'){
    u.attack=null;
    if(distance(u.pos,run.exitPoint)<2.6||run.age>5){clear();u.jaboWait=0;return null;}
    return run.exitPoint;
  }
  const p=run.target.pos,entry={x:p.x+run.entry.x,z:p.z+run.entry.z},exit={x:p.x+run.exit.x,z:p.z+run.exit.z};
  u.attack=run.target;
  if(run.phase==='approach'){
    // Neu entdeckte Flugabwehr auf dem Anflug: Plan verwerfen und neu wählen
    run.check=(run.check||0)-dt;
    if(run.check<=0){
      run.check=.5;
      let dmg=0,zones=0;
      for(const t of threats){const r=t.fireRange??t.r,len=exposure(u.pos,entry,t,r)+exposure(entry,exit,t,r);if(len>0){zones++;dmg+=(t.dps??12)*len/u.def.speed;}}
      if(dmg>u.hp*(zones<=1&&u.hp>=u.def.hp*.6?1.05:.62)){clear();u.jaboWait=0;return null;}
    }
    if(distance(u.pos,entry)<2.5){run.phase='strike';run.age=0;}
    else if(run.age>12){clear();return null;}
    else return entry;
  }
  if(u.shotT!==run.lastShot){run.lastShot=u.shotT;run.shots++;}
  if(run.shots>=2||distance(u.pos,exit)<2.5||run.age>5){
    run.phase='exit';run.age=0;run.exitPoint=exit;u.attack=null;
  }
  return exit;
}

// ---------- Umfliegen von Flugabwehr ----------
// Überlappende Feuerzonen zu einem umschließenden Kreis zusammenfassen: der Pulk wird
// als Ganzes umflogen, und der Wegegraph bleibt klein.
function clusterThreats(threats){
  const out=threats.map(t=>({x:t.x,z:t.z,fireRange:t.fireRange??t.r,dps:t.dps??12}));
  for(let merged=true;merged;){
    merged=false;
    for(let i=0;i<out.length&&!merged;i++)for(let j=i+1;j<out.length;j++){
      const a=out[i],b=out[j],d=Math.hypot(a.x-b.x,a.z-b.z);
      if(d>Math.min(a.fireRange,b.fireRange)*.7)continue;
      const R=Math.max(a.fireRange,b.fireRange,(d+a.fireRange+b.fireRange)/2),k=d>0?(R-a.fireRange)/d:0;
      out[i]={x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k,fireRange:R,dps:Math.max(a.dps,b.dps)+Math.min(a.dps,b.dps)*.5};
      out.splice(j,1);merged=true;break;
    }
  }
  return out;
}
function legDamage(a,b,zones,speed){
  let dmg=0;
  for(const z of zones){const e=exposure(a,b,z,z.fireRange+.5);if(e>0)dmg+=z.dps*e/speed;}
  return dmg;
}
// Kürzester Weg um bekannte Feuerzonen: Knoten auf Ringen knapp außerhalb jeder Zone,
// Kosten = Strecke + erwarteter Schaden (gewichtet nach Restleben). Liefert Wegpunkte bis zum Ziel.
export function airRoute(pos,goal,threats,speed,hp,zones=clusterThreats(threats)){
  if(!zones.length||legDamage(pos,goal,zones,speed)<=0)return [goal];
  // Nur Zonen im Korridor um die Direktverbindung berücksichtigen (Umweg höchstens etwa die halbe Strecke seitlich)
  const L=Math.hypot(goal.x-pos.x,goal.z-pos.z);
  zones=zones.filter(z=>exposure(pos,goal,z,z.fireRange+L*.6+4)>0||Math.hypot(z.x-pos.x,z.z-pos.z)<z.fireRange+4);
  const nodes=[{x:pos.x,z:pos.z},{x:goal.x,z:goal.z}],K=12;
  for(const z of zones){
    const rr=z.fireRange+2.2;
    for(let i=0;i<K;i++){const a=i/K*Math.PI*2;nodes.push({x:z.x+Math.cos(a)*rr,z:z.z+Math.sin(a)*rr});}
  }
  const W=45/Math.max(15,hp),n=nodes.length,cost=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),done=new Uint8Array(n);
  cost[0]=0;
  for(let it=0;it<n;it++){
    let i=-1,best=Infinity;
    for(let k=0;k<n;k++)if(!done[k]&&cost[k]<best){best=cost[k];i=k;}
    if(i<0||i===1)break;
    done[i]=1;
    for(let k=1;k<n;k++){
      if(done[k])continue;
      const a=nodes[i],b=nodes[k],len=Math.hypot(b.x-a.x,b.z-a.z);
      if(cost[i]+len>=cost[k])continue;
      const dmg=legDamage(a,b,zones,speed),c=cost[i]+len+dmg*W+(dmg>=hp?1e4:0);
      if(c<cost[k]){cost[k]=c;prev[k]=i;}
    }
  }
  if(prev[1]<0)return [goal];
  const path=[];for(let k=1;k>0;k=prev[k])path.unshift(nodes[k]);
  return path;
}
// Gecachte Route je Flugzeug; liefert den nächsten Wegpunkt Richtung Ziel.
export function routeTarget(u,goal,threats,dt){
  if(!threats.length){u.airRoute=null;return goal;}
  const zones=clusterThreats(threats);
  if(legDamage(u.pos,goal,zones,u.def.speed)<=0){u.airRoute=null;return goal;}
  let r=u.airRoute;
  if(r)r.t-=dt;
  if(!r||r.t<=0||Math.hypot(r.gx-goal.x,r.gz-goal.z)>3)
    r=u.airRoute={gx:goal.x,gz:goal.z,t:.8,pts:airRoute(u.pos,goal,threats,u.def.speed,u.hp,zones)};
  while(r.pts.length>1&&Math.hypot(r.pts[0].x-u.pos.x,r.pts[0].z-u.pos.z)<2)r.pts.shift();
  r.pts[r.pts.length-1]=goal;
  return r.pts[0];
}
// Flugzustände und Zielwahl für Jets
const HELI_CLEAR = 1.8; // Mindestabstand des Hubschraubers über dem Gelände
export const AIR_CLEAR = 2.2, AIR_LOOK = [0, 1.5, 3, 5, 8]; // Flugzeuge: Abstand über Bergen, Blick voraus
// Höchster Boden unter und vor dem Flugzeug plus Abstand: so hoch muss es mindestens fliegen.
export const skyFloor = (surfAt, x, z, h, look = AIR_LOOK) => { const sx = Math.sin(h), sz = Math.cos(h); let g = 0; for (const k of look) g = Math.max(g, surfAt(x + sx * k, z + sz * k)); return g + AIR_CLEAR; };
export function createAircraftSystem({ THREE, angDiff, hd, landPoint, runway, returnToBase, tell, isAI, seenBy, canHit, stowed, surfAt, counterTier = () => 0, rushAirThreats = () => [], pursuitAllowed = () => true, jaboActive = () => false }) {
  return function updateAircraft(u, dt, foes, ownHq, enemyHq, demo) {
    const d = u.def;
    if (d.dom !== 'air') return false;
    // Über Berge steigen: schnell hoch, wenn Gelände kommt, danach langsam zurück auf die Reiseflughöhe
    const climb = cruise => { const want = surfAt ? Math.max(cruise, skyFloor(surfAt, u.pos.x, u.pos.z, u.heading)) : cruise, dy = want - u.pos.y;
      if (Math.abs(dy) > 0.01) u.pos.y += dy * Math.min(1, dt * (dy > 0 ? 2.5 : 0.6));
      if (surfAt) u.pos.y = Math.max(u.pos.y, surfAt(u.pos.x, u.pos.z) + 1.2); };
    const jabo=u.type==='plane'&&jaboActive(u)&&!demo&&!u.retreat;
    u.jaboControlled=jabo;
    if(!jabo||u.state!=='fly'){u.jaboRun=null;u.jaboWait=0;}
    if (u.state !== 'fly') {
      const h = u.home;
      if (!h || !h.alive) { u.state = 'fly'; u.pos.y = Math.max(u.pos.y, d.alt ?? 8); }
      else if (u.state === 'parked') {
        const [lx, ly, lz] = landPoint(h); u.pos.set(lx, ly, lz);
        if (u.hp < d.hp) { u.hp = Math.min(d.hp, u.hp + d.hp * 0.06 * dt); if (u.hp >= d.hp) tell(u.team, `${d.name} im Hangar repariert`, 'ready'); }
        return true;
      } else if (u.state === 'takeoff') {
        u.tT += dt; const k = Math.min(1, u.tT / 2.5), sp = d.speed * (0.25 + 0.75 * k);
        u.pos.x += Math.sin(u.heading) * sp * dt; u.pos.z += Math.cos(u.heading) * sp * dt; u.pos.y = u.baseY + (8 - u.baseY) * k * k; if (surfAt && k > 0.4) u.pos.y = Math.max(u.pos.y, skyFloor(surfAt, u.pos.x, u.pos.z, u.heading, [1.5, 3, 5]) - 1);
        u.g.rotation.x = -0.35 * Math.sin(Math.min(1, k * 1.4) * Math.PI); if (k >= 1) { u.state = 'fly'; u.g.rotation.x = 0; }
        return true;
      } else if (u.state === 'rtb' || u.state === 'final' || u.state === 'roll') {
        const rw = runway(h);
        if (u.state === 'roll') { // auf der Bahn ausrollen, dann in den Hangar
          u.tT += dt; const sp = d.speed * 0.45 * Math.max(0, 1 - u.tT / 1.2);
          u.pos.x += rw.dx * sp * dt; u.pos.z += rw.dz * sp * dt; u.pos.y = rw.y; u.heading = Math.atan2(rw.dx, rw.dz); u.g.rotation.x = 0; u.g.rotation.z = 0;
          if (u.tT >= 1.2) { u.state = 'parked'; u.autoRtb = false; }
          return true;
        }
        // erst zum Anflugpunkt 12 Felder vor der Bahn auf deren Achse, dann gerade hinunter zum Aufsetzpunkt
        const tx = u.state === 'rtb' ? rw.x - rw.dx * 12 : rw.x, tz = u.state === 'rtb' ? rw.z - rw.dz * 12 : rw.z;
        const dx = tx - u.pos.x, dz = tz - u.pos.z, dist = Math.hypot(dx, dz);
        // Rückflug: bekannte Flugabwehr großräumig umfliegen statt quer hindurch
        const wp = u.state === 'rtb' ? routeTarget(u, { x: tx, z: tz }, rushAirThreats(u, foes, true), dt) : { x: tx, z: tz };
        const turn = THREE.MathUtils.clamp(angDiff(u.heading, Math.atan2(wp.x - u.pos.x, wp.z - u.pos.z)), -2.6 * dt, 2.6 * dt); u.heading += turn;
        const sp = d.speed * (u.state === 'final' ? 0.6 : 1); u.pos.x += Math.sin(u.heading) * sp * dt; u.pos.z += Math.cos(u.heading) * sp * dt;
        u.g.rotation.z = THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-3) * 0.25, -0.7, 0.7);
        if (u.state === 'rtb') { climb(8); u.g.rotation.x = 0; if (dist < 2.5) u.state = 'final'; }
        else { u.pos.y = rw.y + (8 - rw.y) * Math.min(1, dist / 12); if (surfAt && dist > 2) u.pos.y = Math.max(u.pos.y, surfAt(u.pos.x, u.pos.z) + 1.2); u.g.rotation.x = 0.12; if (dist < 0.8) { u.state = 'roll'; u.tT = 0; } else if (dist > 20) u.state = 'rtb'; }
        return true;
      }
    }
    // KI-Jets drehen schon bei halber Lebensenergie zur Reparatur ab, Spieler-Jets bei 30 %
    if (d.dom === 'air' && u.home && u.home.alive && !u.autoRtb && u.hp < d.hp * (jabo ? .35 : isAI(u.team) && !demo && !u.riskBomb ? 0.5 : 0.3)) { u.autoRtb = true; returnToBase(u); tell(u.team, `${d.name} beschädigt – fliegt zur Reparatur`); return true; }
    if (d.dom === 'air') {
      if (demo && u.wave) { let best = enemyHq || null, bd = 1e9; for (const f of foes) if (f.alive && f.def.dom !== 'air') { const dd = hd(u, f); if (dd < bd) { bd = dd; best = f; } } u.attack = best; }
      // KI im Einsatz: Ziele mit Flugabwehr nur, wenn nichts anderes da ist (oder sie das Einsatzziel sind)
      else if (!jabo && !u.defenseUnit && isAI(u.team) && u.wave && !u.retreat) { // nur bekannte, sichtbare Ziele in der Nähe angreifen, sonst über dem Einsatzziel kreisen
        let best = null, bd = 14, bt = -1; for (const f of foes) if (f.alive && !stowed(f) && canHit(u, f) && pursuitAllowed(u, f) && seenBy(u, f)) { const dd = hd(u, f) + ((f.def.hits.includes('air') || f.def.aux?.hits.includes('air')) && f !== u.op?.target?.ref ? (d.bombs && u.wave ? 3 : 13) : 0) - (f.def.dom === 'air' && d.hits.includes('air') ? 8 : 0); const tier = counterTier(u, f); if (dd < 14 && (tier > bt || (tier === bt && dd < bd))) { bd = dd; bt = tier; best = f; } } u.attack = best; // Konter in Reichweite des Einsatzes zuerst
        if (!best && u.op && u.op.phase !== 'gather') u.anchor.set(u.op.target.x, 0, u.op.target.z); }
      else if (!jabo && !u.defenseUnit && isAI(u.team) && ownHq && !u.scouting && !u.retreat && d.range > 0) { let best = null, bd = 22, bt = -1; for (const f of foes) if (f.alive && (f.def.dom !== 'air' || d.hits.includes('air')) && canHit(u, f) && pursuitAllowed(u, f) && !stowed(f) && seenBy(u, f)) { const dd = Math.hypot(f.pos.x - ownHq.pos.x, f.pos.z - ownHq.pos.z) - (f.def.dom === 'air' ? 6 : 0); const tier = counterTier(u, f); if (dd < 22 && (tier > bt || (tier === bt && dd < bd))) { bd = dd; bt = tier; best = f; } } u.attack = best; }
      if (u.wps && u.wps.length && !u.attack && !(u.anchorUnit && u.anchorUnit.alive) && Math.hypot(u.pos.x - u.anchor.x, u.pos.z - u.anchor.z) < 2.5) u.anchor.copy(u.wps.shift());
      const threats = u.wave ? rushAirThreats(u, foes) : [];
      const pass=jabo?jaboAim(u,dt,foes,threats,f=>f.alive&&!stowed(f)&&canHit(u,f)&&seenBy(u,f)&&pursuitAllowed(u,f)&&distance(u.pos,f.pos)<30):null;
      const a = u.attack ? u.attack.pos : u.anchorUnit && u.anchorUnit.alive ? u.anchorUnit.pos : u.anchor;
      const R = u.wps && u.wps.length && !u.attack ? 0.6 : d.hover ? 1.2 : d.recon ? 6 : d.bombs && u.attack ? 0.9 : u.attack && u.attack.def.dom === 'air' ? 1.2 : 4.5; u.ang += dt * d.speed / R * 0.85; // Bomber überfliegen ihr Ziel, Luftkampf: dem Gegner direkt nach
      let cx = a.x + Math.cos(u.ang) * R, cz = a.z + Math.sin(u.ang) * R;
      // Im Rush bekannte Flugabwehr umfliegen. Die Projektion bezieht den Orbit-Radius mit ein,
      // damit nicht nur der Kreismittelpunkt, sondern auch die Flugbahn außerhalb der Reichweite bleibt.
      u.riskBomb = !!(d.bombs && u.wave && bomberRisk(u, threats));
      if(pass){cx=pass.x;cz=pass.z;}
      else if (u.riskBomb) { cx=a.x; cz=a.z; } // direkter Anflug, keine Warteschleife im Feuerbereich
      if (!pass&&!u.riskBomb) for (let it = 0; it < 5; it++) for (const threat of threats) {
        const dx = cx - threat.x, dz = cz - threat.z, dist = Math.hypot(dx, dz), safe = threat.r + R + 1.5;
        if (dist < safe) {
          const ax = dist > 0.1 ? dx / dist : u.pos.x - threat.x, az = dist > 0.1 ? dz / dist : u.pos.z - threat.z, n = Math.hypot(ax, az) || 1;
          cx = threat.x + ax / n * safe; cz = threat.z + az / n * safe;
        }
      }
      // Liegt Flugabwehr zwischen Flugzeug und Ziel, außen herum fliegen.
      let detour = false;
      if (!pass && !u.riskBomb && threats.length) { const wp = routeTarget(u, { x: cx, z: cz }, threats, dt); detour = wp.x !== cx || wp.z !== cz; cx = wp.x; cz = wp.z; }
      else u.airRoute = null;
      // Gerät das Flugzeug in eine bekannte Feuerzone, steuert es erst aus dieser heraus.
      const danger = threats.filter(t => Math.hypot(u.pos.x - t.x, u.pos.z - t.z) < t.r + 1)
        .sort((x, y) => Math.hypot(u.pos.x - x.x, u.pos.z - x.z) - Math.hypot(u.pos.x - y.x, u.pos.z - y.z))[0];
      if (danger && !pass && !u.riskBomb && !detour) {
        const dx = u.pos.x - danger.x, dz = u.pos.z - danger.z, n = Math.hypot(dx, dz) || 1;
        cx = danger.x + dx / n * (danger.r + 3); cz = danger.z + dz / n * (danger.r + 3);
      }
      const turn = THREE.MathUtils.clamp(angDiff(u.heading, Math.atan2(cx - u.pos.x, cz - u.pos.z)), -(d.turn ?? 2.4) * dt, (d.turn ?? 2.4) * dt);
      u.heading += turn; u.roll += (-turn / Math.max(dt, 1e-3) * 0.3 - u.roll) * Math.min(1, dt * 5);
      u.pos.x += Math.sin(u.heading) * d.speed * dt; u.pos.z += Math.cos(u.heading) * d.speed * dt;
      if (d.hover && surfAt) { // Hubschrauber folgt dem Gelände: Boden unter sich und kurz voraus, steigt schnell, sinkt langsam
        const sx = Math.sin(u.heading), sz = Math.cos(u.heading); let g = 0;
        for (const k of [0, 1, 2, 3.5]) g = Math.max(g, surfAt(u.pos.x + sx * k, u.pos.z + sz * k));
        const want = Math.max(d.alt, g + HELI_CLEAR), dy = want - u.pos.y;
        u.pos.y += dy * Math.min(1, dt * (dy > 0 ? 3 : 0.8));
        u.pos.y = Math.max(u.pos.y, surfAt(u.pos.x, u.pos.z) + 0.9); // nie in den Hang
      }
      else climb(d.alt ?? 8); // Reiseflughöhe halten, über Berge steigen
      u.g.rotation.z = THREE.MathUtils.clamp(u.roll, -0.8, 0.8);
      return true;
    }
    return false;
  };
}

// Einmaliger Aufklärungsüberflug im Rush: entlang der langen Kartenachse.
// Der Sichtradius deckt auch bei großen Karten beide Seiten der Flugschneise ab.
export function scoutRun(team, now, hq, foe, width, depth) {
  const dx = foe.x >= hq.x ? 1 : -1;
  const entry = width / 2 + 5, speed = Math.max(8, width / 12);
  const a = {x:0,z:0}, pass = now + entry / speed;
  return {team,kind:'scout',a,b:a,dx,dz:0,speed,start:now,pass,end:pass+entry/speed,entry,sight:Math.ceil(depth/2)+3};
}
export function airRunPosition(run,time) {
  const d = Math.max(-run.entry, (Math.min(time,run.end)-run.pass)*run.speed);
  return {x:run.a.x+run.dx*d,z:run.a.z+run.dz*d};
}
