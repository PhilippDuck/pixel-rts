# Pixelfront

Echtzeitstrategie im 3D-Pixel-Look: kurze Gefechte auf schwebenden Inseln, für Handy und PC.

**▶ Jetzt spielen: [philippduck.github.io/pixel-rts](https://philippduck.github.io/pixel-rts/)**

Das Spiel läuft direkt im Browser und lässt sich als App installieren (PWA): am Handy über „Zum Startbildschirm hinzufügen“, am PC über das Installieren-Symbol in der Adressleiste.

## Spielprinzip

- Wähle Truppen- und Befehlskarten, während deine Armee automatisch kämpft.
- Erobere und halte Bohrtürme, um den Gegner unter Punktedruck zu setzen. Ein zerstörtes Hauptquartier entscheidet die Partie ebenfalls.
- Gewinne Stufen, schalte Karten frei, öffne Booster und passe dein Deck an.
- **Schere-Stein-Papier:** Panzer, Infanterie, Flugabwehr und Flugzeuge besitzen unterschiedliche Stärken.
- **Landschaften:** Grasland, Wüste, Winter, Wald und Stadtgebiet. Felsen und Häuser sind unpassierbar, Wälder bremsen Fahrzeuge, und Straßen beschleunigen sie.

**Marschtempo:** Bodentruppen marschieren im sicheren eigenen Hinterland je nach Kartengröße mit 150–250 % Tempo. Bei Feindkontakt und beim Erobern gilt wieder das normale Tempo. Luft- und Seeeinheiten bleiben unverändert.

**Luftnachschub:** Mit Panzerabwurf, Luftsturmtrupp, Flak-Nachschub und Luftbrücke kannst du Verstärkung aus dem Vorrat direkt auf erkundetem Land absetzen, auch auf anderen Inseln. Die bestehende Luftlandung bleibt verfügbar.

**Konter und Flugabwehr:** Automatische Angriffe priorisieren passende Konter. Flak-Panzer haben 8 Felder Boden- und 12 Felder Luftreichweite (hoch fliegende Ziele kürzer). Außerdem halten Flak-Panzer und Raketen-Flak außerhalb des Großangriffs Abstand zu gefährlichen Bodengegnern und suchen Deckung hinter Panzern.

**Grafikprofile:** Unter Einstellungen oder im Spielmenü kannst du zwischen Akku sparen (30 FPS, niedrige Renderauflösung, keine dynamischen Schatten), Ausgewogen (45 FPS, reduzierte Schatten) und Qualität (60 FPS, volle Schatten) wählen. Auf Mobilgeräten startet Akku sparen. Ruhende Pausen werden nur bei Bedarf neu gezeichnet; die Spielsimulation bleibt in allen Profilen gleich.

## Steuerung

| | PC | Handy |
|---|---|---|
| Auswählen | Linksklick, Rahmen ziehen, Doppelklick = alle dieses Typs | Antippen, Doppeltippen = alle dieses Typs, Rahmen im Auswahlmodus |
| Befehl / Angriff | Rechtsklick (Shift = Wegpunkte) | Ziel antippen |
| Kamera | WASD / Rand, Mausrad, Q / E drehen | Wischen, zwei Finger zoomen |
| Pause | Leertaste | Pause-Knopf oben |

## Technik

- Modulare JavaScript-Dateien ohne Build-Schritt, mit [Three.js](https://threejs.org/) vom CDN
- Oberfläche in `index.html` und `game.css`, Spielstart über `game.js`
- Spielregeln und Einheitendaten in `game-data.js`, Rechenhilfen in `math.js`
- Wegfindung in `pathfinding.js`, Flugzustände in `aircraft.js` und Speichern in `storage.js`
- Pixel-Look über ein niedrig aufgelöstes Render-Target mit Kantenfilter, Stärke einstellbar
- Alle Sounds werden im Browser erzeugt (WebAudio, `audio.js`), es gibt keine Audiodateien
- Spielstände werden im Browser gespeichert (IndexedDB)
- Offline-fähig über einen Service Worker (`sw.js`)
