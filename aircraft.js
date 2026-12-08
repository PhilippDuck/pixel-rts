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
// Flugzustände und Zielwahl für Jets
const HELI_CLEAR = 1.8; // Mindestabstand des Hubschraubers über dem Gelände
export function createAircraftSystem({ THREE, angDiff, hd, landPoint, runway, returnToBase, tell, isAI, seenBy, canHit, stowed, surfAt, counterTier = () => 0, rushAirThreats = () => [], pursuitAllowed = () => true }) {
  return function updateAircraft(u, dt, foes, ownHq, enemyHq, demo) {
    const d = u.def;
    if (d.dom !== 'air') return false;
    if (u.state !== 'fly') {
      const h = u.home;
      if (!h || !h.alive) { u.state = 'fly'; u.pos.y = Math.max(u.pos.y, d.alt ?? 8); }
      else if (u.state === 'parked') {
        const [lx, ly, lz] = landPoint(h); u.pos.set(lx, ly, lz);
        if (u.hp < d.hp) { u.hp = Math.min(d.hp, u.hp + d.hp * 0.06 * dt); if (u.hp >= d.hp) tell(u.team, `${d.name} im Hangar repariert`, 'ready'); }
        return true;
      } else if (u.state === 'takeoff') {
        u.tT += dt; const k = Math.min(1, u.tT / 2.5), sp = d.speed * (0.25 + 0.75 * k);
        u.pos.x += Math.sin(u.heading) * sp * dt; u.pos.z += Math.cos(u.heading) * sp * dt; u.pos.y = u.baseY + (8 - u.baseY) * k * k;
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
        const turn = THREE.MathUtils.clamp(angDiff(u.heading, Math.atan2(dx, dz)), -2.6 * dt, 2.6 * dt); u.heading += turn;
        const sp = d.speed * (u.state === 'final' ? 0.6 : 1); u.pos.x += Math.sin(u.heading) * sp * dt; u.pos.z += Math.cos(u.heading) * sp * dt;
        u.g.rotation.z = THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-3) * 0.25, -0.7, 0.7);
        if (u.state === 'rtb') { u.pos.y += (8 - u.pos.y) * Math.min(1, dt * 2); u.g.rotation.x = 0; if (dist < 2.5) u.state = 'final'; }
        else { u.pos.y = rw.y + (8 - rw.y) * Math.min(1, dist / 12); u.g.rotation.x = 0.12; if (dist < 0.8) { u.state = 'roll'; u.tT = 0; } else if (dist > 20) u.state = 'rtb'; }
        return true;
      }
    }
    // KI-Jets drehen schon bei halber Lebensenergie zur Reparatur ab, Spieler-Jets bei 30 %
    if (d.dom === 'air' && u.home && u.home.alive && !u.autoRtb && u.hp < d.hp * (isAI(u.team) && !demo && !u.riskBomb ? 0.5 : 0.3)) { u.autoRtb = true; returnToBase(u); tell(u.team, `${d.name} beschädigt – fliegt zur Reparatur`); return true; }
    if (d.dom === 'air') {
      if (demo && u.wave) { let best = enemyHq || null, bd = 1e9; for (const f of foes) if (f.alive && f.def.dom !== 'air') { const dd = hd(u, f); if (dd < bd) { bd = dd; best = f; } } u.attack = best; }
      // KI im Einsatz: Ziele mit Flugabwehr nur, wenn nichts anderes da ist (oder sie das Einsatzziel sind)
      else if (!u.defenseUnit && isAI(u.team) && u.wave && !u.retreat) { // nur bekannte, sichtbare Ziele in der Nähe angreifen, sonst über dem Einsatzziel kreisen
        let best = null, bd = 14, bt = -1; for (const f of foes) if (f.alive && !stowed(f) && canHit(u, f) && pursuitAllowed(u, f) && seenBy(u, f)) { const dd = hd(u, f) + ((f.def.hits.includes('air') || f.def.aux?.hits.includes('air')) && f !== u.op?.target?.ref ? (d.bombs && u.wave ? 3 : 13) : 0) - (f.def.dom === 'air' && d.hits.includes('air') ? 8 : 0); const tier = counterTier(u, f); if (dd < 14 && (tier > bt || (tier === bt && dd < bd))) { bd = dd; bt = tier; best = f; } } u.attack = best; // Konter in Reichweite des Einsatzes zuerst
        if (!best && u.op && u.op.phase !== 'gather') u.anchor.set(u.op.target.x, 0, u.op.target.z); }
      else if (!u.defenseUnit && isAI(u.team) && ownHq && !u.scouting && !u.retreat && d.range > 0) { let best = null, bd = 22, bt = -1; for (const f of foes) if (f.alive && (f.def.dom !== 'air' || d.hits.includes('air')) && canHit(u, f) && pursuitAllowed(u, f) && !stowed(f) && seenBy(u, f)) { const dd = Math.hypot(f.pos.x - ownHq.pos.x, f.pos.z - ownHq.pos.z) - (f.def.dom === 'air' ? 6 : 0); const tier = counterTier(u, f); if (dd < 22 && (tier > bt || (tier === bt && dd < bd))) { bd = dd; bt = tier; best = f; } } u.attack = best; }
      if (u.wps && u.wps.length && !u.attack && !(u.anchorUnit && u.anchorUnit.alive) && Math.hypot(u.pos.x - u.anchor.x, u.pos.z - u.anchor.z) < 2.5) u.anchor.copy(u.wps.shift());
      const a = u.attack ? u.attack.pos : u.anchorUnit && u.anchorUnit.alive ? u.anchorUnit.pos : u.anchor;
      const R = u.wps && u.wps.length && !u.attack ? 0.6 : d.hover ? 1.2 : d.recon ? 6 : d.bombs && u.attack ? 0.9 : u.attack && u.attack.def.dom === 'air' ? 1.2 : 4.5; u.ang += dt * d.speed / R * 0.85; // Bomber überfliegen ihr Ziel, Luftkampf: dem Gegner direkt nach
      let cx = a.x + Math.cos(u.ang) * R, cz = a.z + Math.sin(u.ang) * R;
      // Im Rush bekannte Flugabwehr umfliegen. Die Projektion bezieht den Orbit-Radius mit ein,
      // damit nicht nur der Kreismittelpunkt, sondern auch die Flugbahn außerhalb der Reichweite bleibt.
      const threats = u.wave ? rushAirThreats(u, foes) : [];
      u.riskBomb = !!(d.bombs && u.wave && bomberRisk(u, threats));
      if (u.riskBomb) { cx=a.x; cz=a.z; } // direkter Anflug, keine Warteschleife im Feuerbereich
      if (!u.riskBomb) for (let it = 0; it < 5; it++) for (const threat of threats) {
        const dx = cx - threat.x, dz = cz - threat.z, dist = Math.hypot(dx, dz), safe = threat.r + R + 1.5;
        if (dist < safe) {
          const ax = dist > 0.1 ? dx / dist : u.pos.x - threat.x, az = dist > 0.1 ? dz / dist : u.pos.z - threat.z, n = Math.hypot(ax, az) || 1;
          cx = threat.x + ax / n * safe; cz = threat.z + az / n * safe;
        }
      }
      // Gerät das Flugzeug in eine bekannte Feuerzone, steuert es erst aus dieser heraus.
      const danger = threats.filter(t => Math.hypot(u.pos.x - t.x, u.pos.z - t.z) < t.r + 1)
        .sort((x, y) => Math.hypot(u.pos.x - x.x, u.pos.z - x.z) - Math.hypot(u.pos.x - y.x, u.pos.z - y.z))[0];
      if (danger && !u.riskBomb) {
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
      else if (d.alt && Math.abs(u.pos.y - d.alt) > 0.01) u.pos.y += (d.alt - u.pos.y) * Math.min(1, dt * 0.6); // auf Reiseflughöhe steigen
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
