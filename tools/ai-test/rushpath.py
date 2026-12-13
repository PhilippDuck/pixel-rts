# Rush-Panzer am Ufer: Brücke nutzen, nicht zum Schiff im Wasser fahren, ohne Brücke übersetzen.
import asyncio
import os
import subprocess

from playwright.async_api import async_playwright


JS = r"""() => {
  const check = (ok, text) => { if (!ok) throw new Error(text); };
  Object.assign(career, { wins: 3, deck: startDeck(), tutDone: true });
  Object.assign(mapOpts, { size: 120, sea: 1, split: 0 });
  startCards(1234);
  for (const u of units) scene.remove(u.g);
  units = [];
  for (const grid of [BLOCK, FOREST, WALL, BRIDGE, BH, BY, WRECK, TRAP]) grid.fill(0);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!inMap(i, j)) continue;
    const k = j * N + i, water = Math.abs(tc(i)) < 3;
    TH[k] = water ? -1 : 0.5; // Strandhöhe wie in echten Karten (0,5er-Stufen), damit übergesetzt werden kann
    WD[k] = water ? 3 : 0;
  }
  buildVH();
  spawn('hq', 'blue', -25.5, 0.5).off = true;
  spawn('hq', 'red', 25.5, 0.5).off = true;
  const rig = derricks[0];
  derricks = [rig];
  rig.pos.set(7.5, 0, -8.5);
  Object.assign(rig, { water: false, owner: null, claim: null, prog: 0 });
  const tick = () => {
    simTime += SIM_DT;
    cards.tick(SIM_DT, simTime);
    updateUnits(SIM_DT, simTime);
    rushCapture(rig, SIM_DT);
  };
  for (const team of ['blue', 'red']) Object.assign(cards.team(team), { nextT: Infinity, stanceAt: Infinity });

  const tank = spawn('tank', 'blue', -6.5, -8.5);
  const decoy = spawn('transport', 'red', 2.5, -8.5);
  decoy.visNow = true;
  // Seit v309 ist das andere Ufer ohne Brücke erreichbar: der Weg führt übers Wasser (Übersetzen) und endet an Land
  const swimPath = findPath(tank, rig.pos.x, rig.pos.z, tank.pos.x, tank.pos.z, null, 3);
  check(swimPath?.some(p => isWater(tileAt(p.x, p.y))) && !isWater(tileAt(swimPath.at(-1).x, swimPath.at(-1).y)),
    'Ohne Brücke führt kein Weg übers Wasser zum anderen Ufer.');
  // Weit entfernte Brücke (18 Felder seitlich): seit v355 trotzdem über die Brücke, Übersetzen nur ganz ohne Landweg
  const bridgeAt = (z, on) => { for (let x = -2.5; x <= 2.5; x++) { const k = tileAt(x, z); BRIDGE[k] = on ? 1 : 0; BH[k] = BY[k] = on ? 0.6 : 0; } buildVH(); };
  bridgeAt(9.5, true);
  const farPath = findPath(tank, rig.pos.x, rig.pos.z, tank.pos.x, tank.pos.z, null, 3);
  check(farPath && !farPath.some(p => isWater(tileAt(p.x, p.y))) && farPath.some(p => BRIDGE[tileAt(p.x, p.y)]), 'Bei weit entfernter Brücke wird übergesetzt statt die Brücke zu nehmen.');
  // Brücke nahe der direkten Linie: sie wird genommen, nicht das Boot
  bridgeAt(9.5, false); bridgeAt(-6.5, true);
  tick();
  check(!tank.attack && tank.path?.some(p => BRIDGE[tileAt(p.x, p.y)]) && !tank.path.some(p => isWater(tileAt(p.x, p.y))),
    'Der Panzer nimmt die nahe Brücke nicht, wenn ein Schiff außer Reichweite liegt.');
  kill(decoy, true);
  for (let n = 0; n < 1800 && rig.owner !== 'blue'; n++) tick();
  check(tank.pos.x > 3 && rig.owner === 'blue',
    `Der Panzer erreicht den Bohrturm hinter der Brücke nicht (${tank.pos.x}, ${tank.pos.z}; Ziel: ${rig.owner}).`);

  kill(tank, true);
  BRIDGE.fill(0);
  buildVH();
  cards.state().islands = true;
  Object.assign(rig, { owner: null, claim: null, prog: 0 });
  // Seit v309 keine Fähren: ohne Brücke setzt der Panzer selbst im Boot über und erobert den Turm
  const passenger = spawn('tank', 'blue', -6.5, -8.5);
  let swam = false;
  for (let n = 0; n < 1200 && rig.owner !== 'blue'; n++) {
    tick();
    swam ||= !!passenger.afloat;
  }
  check(swam && !passenger.afloat && passenger.pos.x > 3 && rig.owner === 'blue', 'Der Panzer setzt nicht selbst zum Bohrturm über.');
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
                browser = await playwright.chromium.launch(
                    executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"],
                )
                page = await browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(f"http://127.0.0.1:{port}/index.html")
                await page.wait_for_function("window.__P")
                await page.evaluate("script => __P.ev(script)", JS)
                assert not errors, errors
                await browser.close()
        finally:
            server.terminate()
    print("Rush-Panzer: Brücke, Küstenziel und Übersetzen ohne Brücke erfolgreich geprüft.")


asyncio.run(main())
