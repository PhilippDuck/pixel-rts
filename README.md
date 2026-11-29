# Pixel-RTS

Echtzeitstrategie im 3D-Pixel-Look: kurze Gefechte auf schwebenden Inseln, für Handy und PC.

**▶ Jetzt spielen: [philippduck.github.io/pixel-rts](https://philippduck.github.io/pixel-rts/)**

Das Spiel läuft direkt im Browser und lässt sich als App installieren (PWA): am Handy über „Zum Startbildschirm hinzufügen“, am PC über das Installieren-Symbol in der Adressleiste.

## Spielprinzip

- **Schere-Stein-Papier:** Panzer schlagen Infanterie, Infanterie schlägt Flak-Panzer, Flak schlägt Jets, Jets schlagen Panzer.
- **Wirtschaft:** Bohrtürme erobern und halten, mit dem Öl Gebäude und Einheiten bezahlen.
- **Gebäude:** HQ, Panzerfabrik, Flugplatz, Werft, Außenposten, Bunker und Flak-Stellung.
- **Einheiten:** Infanterie, Panzer, Flak-Panzer, Jets, Zerstörer, Flugzeugträger und Transportschiffe für Landungen.
- **Verteidigung:** Eingegrabene Einheiten, Höhenvorteil, Infanterie im Wald und Reparatur nahe der Basis.
- **Gegner:** Vier Schwierigkeitsstufen. Die KI erkundet, merkt sich deine Verteidigung, sucht Lücken und landet notfalls über das Wasser.
- **Karten:** Zufallsgenerator mit Kontinenten, Inseln, Pangäa und Gebirge in verschiedenen Größen und Formaten.

## Steuerung

| | PC | Handy |
|---|---|---|
| Auswählen | Linksklick, Rahmen ziehen, Doppelklick = alle dieses Typs | Antippen, Doppeltippen = alle dieses Typs, Rahmen im Auswahlmodus |
| Befehl / Angriff | Rechtsklick (Shift = Wegpunkte) | Ziel antippen |
| Kamera | WASD / Rand, Mausrad, Q / E drehen | Wischen, zwei Finger zoomen |
| Pause | Leertaste | Pause-Knopf oben |

## Technik

- Eine einzige `index.html` mit [Three.js](https://threejs.org/), geladen vom CDN
- Pixel-Look über ein niedrig aufgelöstes Render-Target mit Kantenfilter, Stärke einstellbar
- Alle Sounds werden im Browser erzeugt (WebAudio), es gibt keine Audiodateien
- Spielstände werden im Browser gespeichert (IndexedDB)
- Offline-fähig über einen Service Worker (`sw.js`)
