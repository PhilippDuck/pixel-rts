"""Browser-Integration: Vorrat, Zielpause, ungültiger Tipp, Luftbrücke und Abwurf."""
import asyncio
import os
import subprocess
from playwright.async_api import async_playwright

JS = r"""() => {
  const check = (ok, text) => { if (!ok) throw new Error(text); };
  Object.assign(career, { wins: 8, deck: startDeck(), tutDone: true });
  Object.assign(mapOpts, { size: 180, sea: 1, split: 0 });
  startCards(1234);
  params.rushAuto = false;
  setPaused(false);
  const hq = units.find(u => u.team === ME && u.type === 'hq');
  // Zielwahl wie auf bereits erkundeter Karte.
  memories[players[ME].side].exploredAt.fill(simTime);
  const land = autoDropTarget(ME, 'airbridge', hq.pos);
  check(land, 'Keine geeignete Landefläche');
  const t = cards.team(ME);
  t.hand = ['airbridge', 'inf', 'tank']; t.queued = false;
  const r = cards.pick(ME, 0, simTime); cardPlayed(ME, r);
  check(r.stash && t.stash.includes('airbridge'), 'Karte fehlt im Vorrat');
  stashKey(t.stash.indexOf('airbridge'));
  check(params.paused && rushAim?.kind === 'airbridge', 'Zielpause fehlt');
  check(document.getElementById('aimTxt').textContent.includes('Luftbrücke'), 'Falscher Zielhinweis');
  const water = findTile(hq.pos.x, hq.pos.z, k => TH[k] < 0, 80, false);
  let target = new THREE.Vector3(water[0], 0, water[1]); groundHit = () => target;
  rushTap(0, 0);
  check(rushAim && !pendingDrops(ME), 'Ungültiges Ziel verbraucht Karte');
  target = new THREE.Vector3(land.x, 0, land.z); rushTap(0, 0);
  check(!rushAim && !params.paused && pendingDrops(ME) === 3, 'Gültiges Ziel startet nicht');
  const before = units.filter(u => u.team === ME && !u.def.building).length;
  const st = strikes.find(s => s.kind === 'airbridge');
  check(st && JSON.stringify(snapshot().rushAir.strikes.at(-1).payload) === JSON.stringify(CARDS.airbridge.drop), 'Spielstand verliert Nutzlast');
  renderAirStrikes(st.release + 0.1);
  check(airMeshes.has(st), 'Abwurf-Animation fehlt');
  simTime = st.t + 0.01; updateStrikes();
  check(units.filter(u => u.team === ME && !u.def.building).length === before + 3, 'Luftbrücke unvollständig');
  check(!pendingDrops(ME), 'Reservierung nicht aufgelöst');
  check(units.slice(-3).map(u => u.type).join(',') === 'tank,aa,soldier', 'Falsche Verstärkung');
  check(!airMeshes.has(st), 'Abwurfmodell nicht entfernt');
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
                await page.evaluate("script => __P.ev(script)", JS)
                assert not errors, errors
                await browser.close()
        finally:
            server.terminate()
    print("Luftbrücke: Vorrat, Zielpause, Landung und Animation geprüft.")

asyncio.run(main())
