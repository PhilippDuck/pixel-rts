# Rush-Inselkarten: beide Seiten haben eine Werft oder wenigstens zwei Transporter (16 Karten). Vorher: bash build.sh
import asyncio, os, subprocess, time
from playwright.async_api import async_playwright
JS = r"""() => {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  Object.assign(career, { wins: 5, deck: startDeck(), offer: null, tutDone: true });
  for (let m = 0; m < 16; m++) {
    Object.assign(mapOpts, { size: 144 + 12 * (m % 4), sea: m % 2 ? 1 : -1, split: -1 });
    startCards(1234 + m * 7919);
    check(cards.state().islands, 'Es wurde keine Inselkarte gestartet.');
    const water = seaRegions(2).comp, harbor = rushHarborWaters(2);
    for (const team of ['blue', 'red']) {
      const yard = units.find(u => u.team === team && u.type === 'yard');
      if (yard) {
        const shore = findTile(yard.pos.x, yard.pos.z, k => water[k] >= 0, 4, false);
        check(shore && harbor.has(water[tileAt(...shore)]), `Seed ${mapOpts.seed}: ${team} hat eine Werft am falschen Ufer.`);
      }
      const ships = units.filter(u => u.team === team && u.type === 'transport');
      check(ships.length === 2, `Seed ${mapOpts.seed}: ${team} hat ${ships.length} Fähren.`);
      check(ships.every(u => harbor.has(water[tileAt(u.pos.x, u.pos.z)])),
        `Seed ${mapOpts.seed}: ${team} hat eine Fähre ohne Zugang zum Meer.`);
    }
  }

  // Ein tiefer Teich liegt näher am HQ als die durch einen Strand getrennte Küste.
  units = [];
  for (const grid of [BLOCK, FOREST, WALL, BRIDGE, WRECK]) grid.fill(0);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (!inMap(i, j)) continue;
    const x = tc(i), z = tc(j), k = j * N + i;
    const wet = z >= 12.5 || (Math.abs(x) < 4 && z >= 0.5 && z <= 4.5);
    TH[k] = wet ? -1 : 0.6;
    WD[k] = wet ? 3 : 0;
  }
  buildVH();
  derricks = [{ water: true, pos: { x: 0.5, z: 20.5 } }];
  const hq = spawn('hq', 'blue', -7.5, -2.5);
  const yard = cardYardSpot('blue', hq);
  check(yard && yard[1] >= 9.5, 'Die neue Werft liegt am Teich statt an der Küste.');
  const ferry = cards.spawnShip('blue', hq);
  check(ferry && ferry.pos.z >= 12.5, 'Die Fähre ohne Werft liegt im Teich.');
  // Alter Spielstand mit bestehender Werft am Teich: neue Fähren starten trotzdem im Meer.
  spawn('yard', 'blue', 0.5, -1.5);
  const second = cards.spawnShip('blue', hq);
  check(second && second.pos.z >= 12.5, 'Die Fähre der alten Werft liegt im Teich.');
  check(rushSeaSpot(0.5, 2.5, second)?.[1] >= 12.5, 'Der Zielpunkt liegt im abgetrennten Teich.');
  return '16 Inselkarten und der abgetrennte Teich geprüft.';
}"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8739'], cwd='/tmp/pixel-rts-test', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox']); pg = await b.new_page(viewport={'width':390,'height':844})
            await pg.goto('http://localhost:8739/index.html'); await pg.wait_for_timeout(1500)
            print(await pg.evaluate('s => __P.ev(s)', JS))
    finally: srv.terminate()
asyncio.run(main())
