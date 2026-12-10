# Pixelfront Rush – Umsetzungsplan für Coding-Agenten

Stand: v303. Ziel: eine abwechslungsreiche, prozedurale Rush-Kampagne mit unabhängigen Landschaften, Missionszielen und Gegnerprofilen. Bestehende Spielstände, mobile Bedienung, Kartenbesitz und die Eroberungsmission bleiben erhalten.

## Arbeitsregeln

- Vor jeder Aufgabe AGENTS.md und diesen Plan lesen; den jeweiligen Abschnitt ausdrücklich als erledigt, teilweise oder offen markieren.
- Kleine, überprüfbare Commits. Nicht parallel dieselben Kernbereiche von game.js bearbeiten. Keine ungefragten Balance- oder Grafikänderungen.
- Keine neue Laufzeitabhängigkeit, kein Bundler. Deutsch in der UI; Touch-Ziele ab 44 px. Alle neuen Laufzeitmodule in sw.js und ggf. tools/ai-test/build.sh aufnehmen.
- Spielversion und Service-Worker-Cache zusammen erhöhen; alten Spielstand ohne neue Felder mit Defaults laden.
- Karten per Seed und expliziter Konfiguration reproduzierbar halten. Keine ungespeicherte Zufallsentscheidung während einer Revanche.
- Tests vor Merge: gezielte Node-Tests, Referenzkarten, Browser auf 390×780 und Desktop, PWA-Offline-Update; Ergebnisse und bekannte Fehler dokumentieren.

## Phase 1 – Kartengrundlage und Labor [implementiert in v271, Browser-Abnahme offen]

- Reine Funktion `generateTerrain(opts, startCount, previewOnly)` in terrain/generator.js. Rückgabe: Dimensionen N/W/D/HALF/X0… sowie TH (Höhe), WD (Wassertiefe), WALL, FOREST, initial leere BLOCK/WRECK/BRIDGE/BY/BH/TRAP und mapInfo (Starts, Land-Bohrtürme).
- game.js verwaltet weiterhin die laufende Partie, Bauplätze, Brücken, Wasser-Bohrtürme, Geometrie und Nebenwirkungen.
- terrain/config.js enthält Standardwerte und Validierung für das Labor. Wasser-/Wald-/Relief-/Gebirgsregler ändern nur isolierte Testdaten.
- Kartenlabor: Hauptmenü, F9 oder fünf Tippaktionen innerhalb sechs Sekunden auf die gesamte Versionszeile; alternativ URL-Parameter ?dev=1. Eindeutige 2D-Rastervorschau, Messwerte und JSON-Import/Export. Kein Zugriff auf Karriere oder gespeicherte Partie.
- Abnahme: `node tools/ai-test/terrain-unit.mjs` (neun bitgenaue Referenzen aus v270 + Regler/Extremfälle). Reine Daten ohne Three.js testbar. `node tools/ai-test/terrain-lab-unit.mjs` prüft die Labor-Bedienlogik. Der reale Browser-Smoke-Test ist noch offen: Chromium konnte in der Entwicklungsumgebung nicht starten.
- Einschränkung: Labor zeigt den Generator vor Missionsaufbau; künstliche Brücken und Wasser-Bohrtürme werden erst in game.js hinzugefügt. Noch kein spielbarer Labormodus. Seit v274 zusätzlich echte 3D-Weltvorschau über den Kommando-Kameramodus mit Land-/Wasserbohrtürmen und vorgesehenen Rush-Brücken, ohne Spielstart oder Speicherung.

## Phase 2 – Biome und vollständige Weltvorschau [implementiert, Browser-Abnahme offen]

### Paket 2A: Biome-Vertrag [umgesetzt]
- v273: Profile grassland und desert, gemeinsame Farbwahl, deterministische Parameter und Labor-Auswahl. Weitere IDs erst bei Umsetzung ergänzen.
- Neues terrain/biomes.js mit IDs grassland, desert, winter, forest, später urban.
- Biome (Klima/Material/Vegetation) strikt getrennt von Kartentopologie (front, islands, mountains etc.). Grasland als kompatibler Default.
- Biome liefert Generatorparameter und Farb-/Vegetationspalette, keine Missionslogik. Echte Kartenparameter und Palette in Labor und Renderer gemeinsam nutzen; keine zweite künstliche Kartengenerierung.
- Konfiguration normalisieren, eindeutig speichern, Laborauswahl + Tests ergänzen.
- Abnahme: Default-Referenzen unverändert, pro Biome gleiche Seeds reproduzierbar, Vorschau und Spiel verwenden dasselbe Profil.

### Paket 2B: Wüste, Winter, Wald und Stadt [implementiert, Browser-Abnahme offen]
- Wüste in v273: ab Stufe 5 jede vierte Rush-Stufe; ältere Spielstände ohne Biome bleiben Grasland; Revanche nutzt das gespeicherte Profil. 16 Wüstenkarten und neun unveränderte Referenzkarten automatisiert getestet. Sichtprüfung im Browser und vollständige Spiel-/Hafenprüfung offen.
- Wüste: weniger Vegetation, Sandpalette, sanfte Höhen und offene Sicht; Wasser bleibt optional je Topologie.
- v282: natürlichere Felsformationen mit sanften Vorbergen und reduzierten relativen Felskanten, alte Karten reproduzierbar.
- v281: zusätzliche Felsfelder, trockene Canyons und Gebirgszüge im Grasland; Landverbindungen werden geprüft, alte Karten behalten ihre Konfiguration.
- v279: Wüste ohne Waldflächen; seltene, rein dekorative Kakteen, Felsbrocken, tote Bäume und Uferpalmen.
- v277: Landschaftsrotation zum Testen bereits ab Stufe 2 (Wüste, Winter, Wald, Grasland).
- v275: Winter und Wald in Kartenlabor und 3D-Vorschau integriert. Rush ab Stufe 5 rotiert Wüste, Winter, Wald, Grasland; Revanche und bestehende Speicherstände behalten das Profil. 32 neue Referenzkonfigurationen geprüft, Browser-Abnahme offen.
- Winter: Schnee-/Fels-/Nadelbaumpalette; Engpässe zunächst durch bewährte Gebirgsprofile, nicht durch ungetestete Mobilitätsmodifikatoren.
- Wald: mehr Deckung, immer erreichbare Startplätze und sinnvolle Fahrzeugwege.
- Tests: mehrere Seeds, Größe 48/84/144/192, Land-/Wasserziele erreichbar, keine ungültigen Startfelder; Revanche und Speicherkompatibilität.
- v286 Stadtgestaltung: dichtere Häuserblöcke, höhere Gebäude, Satteldächer, Fassadenvarianten und Einzelbäume; alte Grundrisse bleiben kompatibel.
- v287: Felsen und Häuser blockieren direkte Sicht und Schüsse, Artillerie/Luftangriffe höhenabhängig; freie Feuerpositionen über A*.
- v284 Stadtgebiet: deterministische Gebäude-/Straßen-/Deckungsdaten, passierbare Straßen, statische Gebäudehindernisse, Wegfindung und Sicht-/Deckungsregeln. Visuelle Abnahme und Performance im echten Browser offen.

### Paket 2C: Weltaufbau extrahieren [implementiert in v288, Browser-Abnahme offen]
- v274: Labor nutzt die bestehende Weltgenerierung und Kamera; 2D-Rohdatenansicht bleibt erhalten. Startpositionen markiert, keine Simulations- oder Speicheraktionen. Integrationstests ohne WebGL bestanden; visuelle Abnahme offen.
- v288: Bohrturmplanung inklusive Wasser, Brückenauswahl und Startzuordnung als reine Funktionen in terrain/world-plan.js. Keine Renderer-Objekte im Plan; 40 Weltpläne getestet.
- Labor zeigt Land-/Wasserziele und geplante Brücken bereits im 2D-Raster, dazu die 3D-Welt. Isolierte Eroberung mit zwei Starts, exaktem Seed, Stufe 1–50, Startdeck/eigenem Deck/allen Karten, gezieltem Kartenvorrat, Sichtwechsel und Neustart. Keine Speicherung/Belohnung; bei fehlender Landverbindung Transporter.
- Abnahme: gleicher Seed/Config → gleiche Welt und Startpositionen; Spielstände und Revanche behalten ihre bisherige Welt.

## Phase 3 – Missionssystem [Eroberung v291, Verteidigungs-Prototyp v292 im Labor]

- v291: Registry in missions/index.js, Eroberung in missions/conquest.js. Vertrag: id, version, setup, startPoints, tick(dt,state,world,now), outcome, capture, hqOutcome, objective, forecast, serialize/restore und objectiveLabel. Spielzustand enthält mission: {id,version}; alte Saves ohne Feld werden als conquest geladen. Keine Regeländerung. Karten, Belohnungen und Darstellung bleiben getrennt.
- Bohrturmeroberung, Punktabfluss, Nachspielzeit, Zielwahl, HQ-Ausgang und Prognose ausgelagert; Karten- und Karriereverwaltung unverändert. Automatisierte Tests inkl. Legacy-Spielstand erfolgreich; Browser-Abnahme offen. Keine direkte DOM-Manipulation in Missionslogik.
- v292 defense ausschließlich im Labor: fünf Wellen, 3/2/3/3/4 freie Auswahlen aus je drei Karten, +1 für 100 P, 500 Startpunkte, Neuwürfeln 15/30/60 P, +50 und +20 pro gehaltenem Turm nach einer Welle. Pausierte Aufstellungsphasen, dauerhafte Anker beider Seiten, Überlebende vollständig heilen (HQ ausgenommen), Gegnerverstärkungen erst beim Start sichtbar trotz offener Karte. Welle endet bei Vernichtung oder nach 75 Spielsekunden (=150 s bei 1×); bei Ablauf bleiben lebende Gegner erhalten. Deckauswahl: Einheiten und Stellungen, Befehle/Einsätze und Nachschubstützpunkt für erste Fassung ausgenommen. Karten mit begehbarer Landverbindung erforderlich, kein Eingriff in Karriere. Separates Tutorial.
- v293: quadratische Verteidigungskarten; zwei Bohrtürme links/rechts neben dem eigenen HQ, als gegnerische Angriffsziele. Dauerhaftes Aufstellungsregister: auch zerstörte Einheiten und Stellungen erscheinen in Folgewellen wieder vollständig geheilt, für beide Seiten. Alte Feinde sind in der Aufstellungsphase sichtbar, ausschließlich neue Verstärkungen verdeckt. HQ-Schäden bleiben. 2D-/3D-Labor zeigen Verteidigungstürme.
- v294: Verteidigung standardmäßig 48×48 (Labor 48–60), größere Turmabstände (Ziel ±12 statt ±7, Gelände begrenzt). Flugzeuge überall auf eigener Hälfte aufstellbar, auch ohne Flugplatz. Beide Seiten rücken automatisch auf nächste erreichbare Gegner, Türme oder HQ vor; stationäre Bauten bleiben. Gegner-HQ angreifbar, bei Zerstörung vor Folgewelle wiederhergestellt; Spieler-HQ bleibt Sieg-/Niederlagekriterium. Aufstellungsanker unverändert.
- v295: reine Land-Verteidigung ohne Wasserflächen, alle fünf Biome. Temporäres Missionsdeck vor Start: inkompatible See-/Küstenkarten und nicht unterstützte Befehle ausschließen, aus gewähltem Bestand automatisch ergänzen und manuell anpassen. Mindestens drei verschiedene geeignete Karten. Normales Deck/Kartenbesitz unverändert; ausschließlich im Labor. Maritime Variante bleibt offen.
- v296: vier Türme, zwei je Seite, kein HQ/Fabrik. Je ein Flugplatz erforderlich und Start der Flugzeuge auf der Bahn. Wellenende ausschließlich vollständige Eroberung aller vier Türme; fünf Wellen, Mehrheit entscheidet. Ohne mobile Bodeneinheiten beiderseits gleiche Welle erneut vorbereiten. Neue Geschwindigkeiten 4× und 8× nur im Modus. Adaptive gegnerische Kartenauswahl und Positionierung anhand der sichtbaren Aufstellung aus früheren Wellen noch offen.
- v297: adaptive Verteidigungs-KI liest abgeschlossene Aufstellungsanker, kontert Einheitenklassen und Flanken, begrenztes Budget/Verstärkungsgröße; noch keine praktische Balanceabnahme. Eroberung: umkämpfte Schnellboot-Aufträge nähern sich Gegnern, neue Frontkarten haben breitere reservierte HQ-Ausgänge (baseAccess). 90 Karten und gezielte KI-/Boot-Tests.
- v298: vorzeitiges Wellenende bei sicherer kampfloser Eroberung aller übrigen Türme (gegnerische Einheiten und Geschosse berücksichtigt, Reichweite per Wegfindung). Flugzeuge/Helikopter starten an ihren Aufstellungsankern und fliegen auch Türme an; nur Landtruppen erobern. Flugplatz bleibt Rückkehrbasis.
- v299: Jagdbomber-Angriffsflug mit Zielbindung, seitlicher Risikoabwägung, bis zwei Feuerstößen je Pass, Abflug und Neuplanung; Flak bleibt gefährlich. Gezielter Simulationstest vorhanden, praktische Balanceabnahme offen.
- v300: Luftsicht und Bodennebel im Renderer getrennt. Sichtbare Flugkörper über dunklem/unerkundetem Gelände und außerhalb der Karte bleiben normal gefärbt; Flugabwehr-Luftreichweite getrennt von Bodensicht. Gezielte Sicht-/Maskenpass-Tests, WebGL-Abnahme offen.
- v301: Jagdbomber bleiben ohne Flugabwehr im engen Angriffskreis in Waffenreichweite und feuern im regulären Takt; kurze Flugpässe nur bei Risiko. Dynamischer Wechsel, keine Schadensänderung.
- v302: taktische Geländekarten in Eroberung: Panzersperren, Land- und Seeminenfelder mit Linienwerkzeug, Sicht-/Belegungsprüfung, KI-Platzierung, Räumung und Speichervertrag. Defense nicht verändert.
- v303: Flieger umfliegen bekannte Flak auf Rück- und Anflug (Wegegraph um Feuerzonen), Flak-Gedächtnis 90 s inkl. Leuchtspur-Aufdeckung; Jabo-Anflug wird bei neu entdeckter Flak verworfen.
- Anschließend einzeln: breakthrough (Zielzone halten), siege (befestigtes Ziel), convoy (Begleiten), naval (maritime Kontrolle).
- Pro Mission: Zielvorschau, sichtbarer Fortschritt, Sieg/Niederlage, KI-Zielwahl, Save/Load, Revanche, faire Karte und Testfälle für Grenzwerte.
- Agenten dürfen erst nach stabilem Missionsvertrag unabhängige Missionen parallel implementieren. Nicht ohne abgestimmten Integrations-PR game.js ändern.

## Phase 4 – Kampagnengenerator und Missionsvorschau [offen]

- campaign/generator.js / progression.js: aus Stufe und persistiertem Seed einen MissionDescriptor {version, stage, seed, terrain, mission, opponent} erzeugen.
- Stufe 1–4 vertraute Eroberung; ab späteren Stufen neue Missionsarten dosiert freischalten. Terrain und Modus unabhängig kombinieren, aber inkompatible Kombinationen ausschließen.
- Vor dem Start kompakte Vorschau (Biome, Aufgabe, Land-/Wasseranteil, Gegnerhinweise) und Deckbearbeitung; Vorschau darf den Seed nicht neu würfeln.
- Alte Karriere fortsetzen, Besitz und Booster erhalten. Niederlage erzeugt keine neue Mission; nächste Stufe erst nach Sieg. Revanche gleiche Mission und Welt.
- Abnahme: deterministische Tests für Stufe 1–50, Speichern/Laden der Vorschau, Vorhersagbarkeit und faire Startdecks.

## Phase 5 – Boss-Stufen [offen]

- Alle zehn Stufen besondere, erkennbare Mission mit spezialisiertem Gegnerdeck, klaren Regeln und besonderen Belohnungen.
- Beispiel: Stufe 10 Gebirgsfestung (Belagerung), Stufe 20 maritime Blockade. Nicht schlicht immer mehr HP oder versteckte KI-Vorteile.
- Abnahme: mindestens zwei realistische Konterstrategien, erreichbare Missionsziele und korrekte Belohnungen.

## Phase 6 – Langzeitmotivation [offen]

- Deck-Voreinstellungen, Herausforderungssystem, Schlachtarchiv und Überschusskartentausch; keine ungefragte Migration bestehender Decks.
- Veteranenstatus erst nach Telemetrie/Balanceprüfung, um Schneeballeffekte zu vermeiden.

## Übergabe an den nächsten Agenten

Nächste konkrete Aufgabe: **Verteidigungsmission im Testlabor praktisch abnehmen und ausbalancieren** (Wellenstärke, mobile Platzierung, Deck-Verteilung, Befehle/Einsätze und getrennte Endwertung). Noch keine Kampagnenrotation. Keine Änderungen an conquest. Browser-Abnahme der bisherigen Arbeit weiterhin offen (Chromium startet in der Entwicklungsumgebung nicht). Bei aktiver paralleler Arbeit: je Paket eigener Branch, gemeinsamer Vertrag zuerst, Integration nacheinander.

## Entscheidung Dezember 2026 (v308)

Der Besitzer spielt Eroberung am liebsten; der Verteidigungsmodus macht weniger Spaß und ändert das Spielkonzept zu stark. Er bleibt im Labor, wird aber vorerst nicht weiterentwickelt. Statt neuer Modi wird Eroberung abwechslungsreicher: zuerst über **besondere Türme** (v308: Radarturm in etwa jeder zweiten Partie mit Landmitte). Nicht aufsummierende Effekte bevorzugen; Großturm und Depot wurden als zu stark verworfen bzw. zurückgestellt. Weitere Ideen: Versorgungslager (einmalige Karte beim ersten Erobern), befestigter Turm (Bunker wechselt die Seite), Startlagen, Wetter/Ereignisse, gegnerische Kommandeure, Risiko-Regeln, Feldzugkarte.

v312: Funkturm und Flakturm. v316: Raketensilo, Abhörstation, Störsender und Söldnerposten (neutrales Team). Offen aus der Ideenliste: Versorgungslager, befestigter Turm, Startlagen, Wetter/Ereignisse, gegnerische Kommandeure, Risiko-Regeln, Feldzugkarte.
