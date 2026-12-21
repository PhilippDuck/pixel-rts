# AGENTS.md – Pixelfront

Hinweise für KI-Agenten und Mitwirkende, die an diesem Repository arbeiten.

## Projekt in Kürze

Pixelfront (bis v137 „Pixel-RTS“) ist ein Echtzeitstrategiespiel im 3D-Pixel-Look für Handy und PC. Es basiert auf Three.js und wird als PWA ausgeliefert.

- Live auf GitHub Pages (Branch `main`): https://philippduck.github.io/pixel-rts/
- Der Besitzer beschreibt Wünsche auf Deutsch, der Agent schreibt den Code.

**Designziele**
- Kurze Runden, bewusst nicht hektisch
- Aktive Pause, später ein Roguelike-Modus
- Schere-Stein-Papier: Panzer → Infanterie → Flak-Wagen → Jets → Panzer
- Angreifen soll schwerer sein als Verteidigen

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Spieloberfläche und HTML-Einstieg |
| `game.css` | Oberflächenstile und responsive Layouts |
| `game.js` | Spielinitialisierung, Simulation, Renderer, Welt, Teamaufklärung (`senseTeam`), Eingabe und Bildschirme |
| `game-data.js` | Statische Einheitendaten, Karten, Teams, KI-Profile, Balancewerte und `VERSION` |
| `cards.js` | Kartenmodus (intern „Rush“, `createCardMode`): Hände, Stapel, Kartenwahl der KI, Siegpunkte, Frontlogik der Einheiten |
| `deck.js` | Kartenbesitz, aktives Deck, Deckgrenzen |
| `booster.js`, `booster-rewards.js` | Booster-Oberfläche bzw. reine Booster-Zusammenstellung |
| `coins.js` | Sold (Spielwährung, intern coins) je Partie (`matchCoins`) und Shop-Angebote (`SHOP`, `BOOSTER_PRICE`) |
| `ai.js` | KI-Controller des Kommando-Modus `createController` (Strategie, Basisbau, Operationen, Aufklärung) |
| `audio.js` | Ton: prozedurales WebAudio, Effekte, Motorgeräusche, Oberflächenklänge (`createAudio`) |
| `overlay.js` | 2D-Overlay: Symbole, Lebensbalken, Wegpunkte, Auswahlrahmen, KI-Debug (`createOverlay`) |
| `orders/` | Transparente Befehlssymbole (64×64 PNG), in sw.js für den Offlinebetrieb gelistet |
| `card-art.js` | Kartengrafik: Pixel-Symbole, Kartentexte, Seltenheiten, Kartenkacheln (`createCardArt`) |
| `gallery.js` | Kartensammlung und Deckbau (`createGallery`) |
| `rush-controls.js` | Rush-Bedienung: Einführung, Tastatur, Vorrat, Auto-Pause, Hand/Haltungen antippen, Kartenwirkung (`createRushControls`) |
| `minimap.js` | Minikarte am Desktop-Pult im Rush: Gelände/Nebel, Türme, Einheiten, Kamerarahmen, Klick setzt Kamera (`createMinimap`) |
| `rush-score.js` | Rush-Punkteanzeige mit Restzeit-Prognose (`createRushScore`) |
| `special-towers.js` | Besondere Türme der zweiten Welle: Raketensilo mit Atompilz, Abhörstation, Störsender, Söldnerposten mit neutralem Team (`createSpecialTowers`) |
| `weather.js` | Wetter im Rush: Sturm, Nebel, (Wüste) Sandsturm und (Grasland) Wirbelsturm mit Vorwarnung, Wirkung auf Flieger, Fahrzeuge, Boote und Sicht (`createWeather`) |
| `weather-fx.js` | Wetter-Optik: Regen, Blitze mit Donner, gedimmtes Licht, raue See, Sandschlieren, Wirbelsturm-Trichter (`createWeatherFx`) |
| `endboard.js` | Endbildschirm: Punkte, Tabelle, Verlaufsgraph, Teilen, Nachspiel-Link (`createEndBoard`) |
| `aircraft.js` | Flugzustände, Flugzeug-Zielwahl, Jabo-Angriffsflug, Umfliegen von Flugabwehr |
| `pathfinding.js` | A*-Wegfindung und Gruppen-Zielkacheln |
| `graphics.js` | Grafikprofile, Bildtakt, Rush-Statussymbole (nur Darstellung) |
| `ar.js` | AR-Zuschauen auf der Meta Quest (WebXR, `createArView`): Miniatur im Raum, Handgriffe, eigener Kriegsnebel, Anzeigetafel; wird nur im Quest-Browser geladen |
| `missions/` | Register und reine Missionsregeln (Eroberung, Verteidigung) |
| `terrain/` | Reiner Kartengenerator (`generator.js`), Biome, Felsen (`landforms.js`), Stadt (`urban.js`), Sichtblocker (`occlusion.js`), Weltplan (`world-plan.js`), Kartenlabor (`config.js`, `lab.js`) |
| `math.js` | Seeded Zufall, Rauschen, Heap und allgemeine Rechenhilfen |
| `storage.js` | IndexedDB und localStorage für Spielstände |
| `sw.js` | Service Worker, cacht App-Module und Three.js vom CDN |
| `manifest.json`, `icon-*.png`, `brand.png`, `wordmark.png` | PWA-Manifest, Icons und gemeinsames Spiellogo bzw. Hauptmenü-Schriftzug |
| `tools/ai-test/` | Tests (Node-Unit-Tests `*-unit.mjs`, Browser-Tests `*.py`), `build.sh` für die Testkopie |
| `docs/ARCHITECTURE.md` | Abschnitte von game.js, Zustände und Mechaniken im Detail (Nachschlagewerk) |
| `docs/CHANGELOG.md` | Versionshistorie mit Funktionsnamen und Testergebnissen |
| `docs/CAMPAIGN_PLAN.md` | Verbindlicher Fahrplan: Biome, Missionssystem, Kampagne, Boss-Stufen |
| `README.md` | Beschreibung für Spieler mit Link zur Pages-Version |

Es gibt keinen Build-Schritt und keinen Bundler. Die JavaScript-Dateien verwenden native ES-Module. Die einzige externe Abhängigkeit ist Three.js `0.170.0` als ES-Modul von jsDelivr.

## Regeln

- **Module:** Oberfläche und unabhängige Spielbereiche liegen in den passenden Dateien. Vermeide neue Abhängigkeiten zwischen Modulen, wenn ein klarer Funktionsaufruf genügt. game.js wird schrittweise weiter getrennt; Muster für ausgelagerte Abschnitte (Fabrikfunktion mit `env` bzw. Getter-Objekt `G`) in `docs/ARCHITECTURE.md`. Viele Unit-Tests schneiden Code per Textmarke aus game.js (`source.indexOf('// ---------- …')`): Vor dem Verschieben mit `grep -l 'Markenname' tools/ai-test/*.mjs` prüfen und Tests mit anpassen.
- **Sprache:** Oberfläche, Texte, Toasts und Code-Kommentare sind auf Deutsch.
- **Keine Emojis als Symbole**, auch nicht für Pause oder Play. Symbole sind Inline-SVG.
- **Mobil zuerst:** Touch-Ziele mindestens 44 px. Am Handy darf nichts überlaufen, besonders oben links die Öl-Anzeige.
- **PC-Steuerung klassisch:** Links auswählen, rechts befehlen.
- **Kamera:** Zoom in festen Stufen mit weichem Übergang, Drehung in 45°-Schritten. Kein freies Zoomen oder Drehen.
- **Ton:** Alles prozedural mit WebAudio, keine Audiodateien. Die Lautstärke hängt von Zoom und Bildschirmposition ab.
- **Service Worker und Version:** Bei jeder Änderung, die Spieler erreichen soll, den Cache-Namen in `sw.js` (`pixel-rts-v1` → `v2` …) **und** `VERSION` in `game-data.js` (Anzeige „Spielversion“) auf dieselbe Nummer hochzählen. Sonst bekommen installierte Versionen das Update erst spät bzw. die Anzeige bleibt alt. Der Service Worker lädt bei der Installation mit `cache: 'reload'` am Browser-Cache vorbei (GitHub Pages cacht 10 min).
- **Simulationstakt:** Die Simulation läuft nur in festen Schritten `simStep(SIM_DT)` (0,05 s Spielzeit: `updateUnits`, `updateMission`, danach `captureInterp`). Die Hauptschleife sammelt Spielzeit in `simAcc` und zeichnet dazwischen interpoliert (`renderInterp`: Modelle, Türme, Geschosse über `placeShot`). Effekte (Explosionen, Rauch, Glitzern) laufen pro Bild in `updateFx(dt, realDt)`. Overlay-Positionen über `vp(u)` statt `u.pos`, sonst ruckeln Balken und Symbole. Neue Spiellogik gehört in den Schritt, reine Optik in `updateFx`/`renderInterp`. Testskripte rufen `updateFx` selbst auf.
- **Lokaler Spieler und Menschen:** `ME` (game.js oben) ist das Team, das diese Oberfläche steuert: Sicht, Auswahl, Meldungen (`tell`), Anzeige. `human(team)` sagt, ob ein Platz von einem Menschen gespielt wird (Roster-Feld `human: true`, alte Spielstände: blau ohne Stufe). KI-Automatik (Controller, `subAuto`, `focusScore`, Auto-Eroberung nach dem Ausbilden, KI-Flugverhalten über `isAI` in aircraft.js) nur für `!human(team)`. Kassen über `wallet(team)`: `ME` = `eco`, weitere Menschen `humanWallets`, KI im Controller. Nie wieder `'blue'` für „der Spieler“ schreiben; `'blue'`/`'red'` nur noch als Kennung der Startplätze in der Kartenerzeugung.
- **Befehle:** Jede Spieler-Eingabe, die den Spielzustand ändert, läuft als Befehl über `command(c)` → `applyCommand(team, c)` (Tabelle `CMD` im Abschnitt „Befehle“ in game.js). Befehle sind reine Daten, Einheiten werden über `uid` adressiert (`idOf`, `unitById`, `own(team, ids)` prüft Besitz). Die Oberfläche löst nur Tippen/Klicken auf (Ziel, Einheit, Kachel) und gibt Rückmeldung (Marker, Klick-Ton); Meldungen zum Ergebnis über `tell(team, …)`. Neue Eingaben nie direkt an Einheiten schreiben, sondern als neuen Eintrag in `CMD` (Grundlage für den Mehrspielermodus, siehe Projekt-Dokument „Multiplayer-Plan“). Test: `tools/ai-test/commands.py`.
- **Spielstände:** Neue Zustände, die ein Laden überleben sollen, in `snapshot()` **und** `continueGame()` ergänzen. Alte Spielstände ohne das neue Feld dürfen nicht abstürzen.
- **Commits:** Commit-Nachrichten auf Deutsch.
- **Dokumentation:** Jede Version bekommt einen Eintrag am Ende von `docs/CHANGELOG.md` (was, wichtigste Namen, Testergebnis). Neue Abschnitte, Zustände oder Mechaniken in `docs/ARCHITECTURE.md` nachtragen. Diese Datei hier nur bei neuen Dateien oder Regeln ändern, damit sie kurz bleibt.
- **Neue Module:** in `sw.js` (Cache-Liste) aufnehmen; `tools/ai-test/build.sh` kopiert alle `*.js` im Hauptordner sowie `terrain/` und `missions/` automatisch.

## Mehr Details

- Aufbau von game.js, alle Mechaniken und Zustände: `docs/ARCHITECTURE.md`
- Was sich wann warum geändert hat: `docs/CHANGELOG.md` (bei Fragen zu einem Feld oder einer Regel dort nach dem Namen suchen)

## Testen

Headless mit Node (reine Module) und mit Chrome + Playwright gegen eine Testkopie mit Three.js-Mock.

- **Nach Umbauten:** `python3 tools/ai-test/smoke.py` (nach `build.sh`): Handy und Desktop, Ton, Overlay, Rush, Kommando, Endbildschirm – keine Seitenfehler.
- **Schnelle Tests:** `bash tools/ai-test/run-unit.sh` startet alle `tools/ai-test/*-unit.mjs` (Node, ohne Browser, unter einer Minute). Vor jedem Push ausführen.
- **Browser-Tests:** `bash tools/ai-test/build.sh` baut die Testkopie nach `/tmp/pixel-rts-test` (CDN-Import → `three-mock.js`, `window.__P.ev(code, arg)` führt Code im Modulbereich von game.js aus). Danach die passenden `tools/ai-test/*.py` (Playwright, Chrome unter `/usr/bin/google-chrome`).
- **Regressionstest Kommando-KI:** `regress.py [Filter]` lässt die KI gegen `bot.js` spielen (parallele Szenarien) und prüft: keine Seitenfehler, Bot gewinnt nicht, KI gewinnt vor `max_t`. Nach jeder KI-Änderung (ca. 6–8 Minuten).

**Was geprüft werden sollte**
- Keine `pageerror`
- Speichern, Laden und Weiterspielen funktionieren
- Pfade gibt es für Gruppen, die KI baut und greift auf allen Kartentypen an, Landungen klappen auf Inselkarten
- UI am Handy (390×780) und am Desktop (1280×800)

Visuelle Feinheiten wie Shader, Pixel-Look und Klang lassen sich nur im echten Browser beurteilen.
