"""Rush-Marschtempo: Bewegung, Gebiet, Kampf, Einheitenarten, KI und alte Modi."""
import asyncio
import os
import subprocess
from playwright.async_api import async_playwright

JS = r"""() => {
  const check = (ok, text) => { if (!ok) throw new Error(text); };
  Object.assign(career, { wins: 8, deck: startDeck(), tutDone: true });
  Object.assign(mapOpts, { size: 180, sea: 1, split: 0 });
  startCards(1234);
  for (const u of units) scene.remove(u.g);
  units = [];
  for (const grid of [BLOCK, FOREST, WALL, BRIDGE, BH, BY, WRECK, TRAP]) grid.fill(0);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!inMap(i, j)) continue;
    const k = j * N + i;
    TH[k] = tc(j) > 20 ? -1 : 0.6;
    WD[k] = TH[k] < 0 ? 3 : 0;
  }
  landVer++; buildVH();
  const hq = spawn('hq', 'blue', -75.5, 0.5);
  const redHq = spawn('hq', 'red', 75.5, 0.5);
  hq.off = redHq.off = true;
  derricks = [-45.5, -15.5, 14.5, 44.5].map((x, i) => {
    const d = derricks[i]; d.pos.set(x, 0, 0.5);
    Object.assign(d, { water: false, owner: i < 3 ? 'blue' : 'red', claim: i < 3 ? 'blue' : 'red', prog: 1 }); return d;
  });
  const tank = spawn('tank', 'blue', -70.5, 0.5);
  tank.path = [new THREE.Vector2(9.5, 0.5)];
  const factor = (u = tank, foes = [], own = hq, target = null) => rushMarchFactor(u, foes, own, target);
  const width = W;
  for (const [w, k] of [[84, 1.5], [108, 1.5], [120, 2], [144, 2], [156, 2.5], [180, 2.5]]) {
    W = w; check(factor() === k, 'Falsches Marschtempo bei Breite ' + w);
  }
  W = width;
  check(Math.abs(factor() - 2.5) < 1e-9, 'Sicherer Marsch nicht aktiv');
  const step = () => { simTime += SIM_DT; updateUnits(SIM_DT, simTime); };
  const start = simTime;
  for (let i = 0; i < 1000 && tank.pos.x < 9.3; i++) step();
  const elapsed = simTime - start;
  check(elapsed <= 20.5 && tank.pos.x >= 9.3, '80 Felder sollten bei 2,5× etwa 20 Spielsekunden dauern: ' + elapsed);
  tank.pos.set(-60.5, 0.6, 0.5); tank.path = [new THREE.Vector2(-45.5, 0.5)];
  const enemy = spawn('tank', 'red', -51.5, 0.5); enemy.visNow = false;
  check(factor(tank, [enemy]) === 2.5, 'Versteckter Feind verrät sich über Tempo');
  enemy.visNow = true;
  check(factor(tank, [enemy]) === 1, 'Sichtbarer Gegner muss Marschtempo sofort abschalten');
  enemy.visNow = false;
  tank.hitAt = simTime; check(factor() === 1, 'Treffer beendet Marschtempo');
  tank.hitAt = simTime - 6; tank.shotT = simTime - 2;
  check(factor() === 1, 'Schuss beendet Marschtempo');
  tank.shotT = simTime - 6; check(factor(tank, [], hq, enemy) === 1, 'Kampfziel beendet Bonus');
  check(factor() === 2.5, 'Nach Kampf wieder Marschtempo');
  tank.board = enemy; check(factor() === 1, 'Kein Bonus beim Einsteigen'); tank.board = null;
  tank.state = 'cargo'; check(factor() === 1, 'Kein Bonus im Transporter'); tank.state = null;
  const k = tileAt(tank.pos.x, tank.pos.z); BRIDGE[k] = 1;
  check(factor() === 1, 'Kein Bonus auf Brücken'); BRIDGE[k] = 0;
  tank.pos.set(39.5, 0.6, 0.5); check(factor() === 1, 'Kein Bonus beim fremden Turm');
  tank.pos.set(-45.5, 0.6, 0.5); derricks[0].owner = null;
  check(factor() === 1, 'Kein Bonus beim neutralen Turm'); derricks[0].owner = 'blue';
  tank.pos.set(-60.5, 0.6, 0.5);
  const air = spawn('heli', 'blue', -60.5, 0.5), sea = spawn('speedboat', 'blue', -60.5, 24.5);
  for (const u of [air, sea, hq]) { u.path = [new THREE.Vector2(-45.5, 0.5)]; check(factor(u) === 1, 'Kein Bonus für ' + u.type); }
  hq.path = null;
  const red = spawn('soldier', 'red', 70.5, 0.5); red.path = [new THREE.Vector2(60.5, 0.5)];
  check(factor(red, [], redHq) === 2.5, 'KI erhält gleichen Bonus');
  cards.team('blue').buffs.speed = simTime + 100;
  const x = tank.pos.x; step();
  check(Math.abs(tank.pos.x - x - TYPES.tank.speed * SIM_DT * 2.5) < 1e-6, 'Eilmarsch darf Bonus nicht multiplizieren');
  cardMode = false;
  check(factor() === 1, 'Kommando bleibt unverändert');
  return { elapsed, width };
}"""

async def main():
    with subprocess.Popen(
        ["python3", "-m", "http.server", "0", "--bind", "127.0.0.1"],
        cwd="/tmp/pixel-rts-test", stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, env={**os.environ, "PYTHONUNBUFFERED": "1"},
    ) as server:
        try:
            port = server.stdout.readline().split("port ")[1].split()[0]
            async with async_playwright() as playwright:
                browser = await playwright.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
                page = await browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(f"http://127.0.0.1:{port}/index.html")
                await page.wait_for_function("window.__P")
                result = await page.evaluate("script => __P.ev(script)", JS)
                assert not errors, errors
                print("Rush-Marschtempo:", result)
                await browser.close()
        finally:
            server.terminate()

asyncio.run(main())
