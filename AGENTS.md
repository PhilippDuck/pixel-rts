# AGENTS.md – Pixel-RTS

Hinweise für KI-Agenten und Mitwirkende, die an diesem Repository arbeiten.

## Projekt in Kürze

Pixel-RTS ist ein Echtzeitstrategiespiel im 3D-Pixel-Look für Handy und PC. Es basiert auf Three.js und wird als PWA ausgeliefert.

- Live auf GitHub Pages (Branch `main`): https://philippduck.github.io/pixel-rts/
- Der Besitzer beschreibt Wünsche auf Deutsch, der Agent schreibt den Code.

**Designziele**
- Kurze Runden, bewusst nicht hektisch
- Aktive Pause, später ein Roguelike-Modus
- Schere-Stein-Papier: Panzer → Infanterie → Flak-Panzer → Jets → Panzer
- Angreifen soll schwerer sein als Verteidigen

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Spieloberfläche und HTML-Einstieg |
| `game.css` | Oberflächenstile und responsive Layouts |
| `game.js` | Spielinitialisierung, Simulation, Renderer, Welt, KI und Eingabe |
| `game-data.js` | Statische Einheitendaten, Teams, KI-Profile und Balancewerte |
| `math.js` | Seeded Zufall, Rauschen, Heap und allgemeine Rechenhilfen |
| `aircraft.js` | Flugzustände und Flugzeug-Zielwahl |
| `pathfinding.js` | A*-Wegfindung und Gruppen-Zielkacheln |
| `storage.js` | IndexedDB und localStorage für Spielstände |
| `sw.js` | Service Worker, cacht App-Module und Three.js vom CDN |
| `manifest.json`, `icon-*.png` | PWA-Manifest und Icons |
| `README.md` | Beschreibung für Spieler mit Link zur Pages-Version |

Es gibt keinen Build-Schritt und keinen Bundler. Die JavaScript-Dateien verwenden native ES-Module. Die einzige externe Abhängigkeit ist Three.js `0.170.0` als ES-Modul von jsDelivr.

## Regeln

- **Module:** Oberfläche und unabhängige Spielbereiche liegen in den passenden Dateien. Vermeide neue Abhängigkeiten zwischen Modulen, wenn ein klarer Funktionsaufruf genügt. Der Simulationskern in `game.js` wird schrittweise weiter getrennt.
- **Sprache:** Oberfläche, Texte, Toasts und Code-Kommentare sind auf Deutsch.
- **Keine Emojis als Symbole**, auch nicht für Pause oder Play. Symbole sind Inline-SVG.
- **Mobil zuerst:** Touch-Ziele mindestens 44 px. Am Handy darf nichts überlaufen, besonders oben links die Öl-Anzeige.
- **PC-Steuerung klassisch:** Links auswählen, rechts befehlen.
- **Kamera:** Zoom in festen Stufen mit weichem Übergang, Drehung in 45°-Schritten. Kein freies Zoomen oder Drehen.
- **Ton:** Alles prozedural mit WebAudio, keine Audiodateien. Die Lautstärke hängt von Zoom und Bildschirmposition ab.
- **Service Worker:** Bei jeder Änderung, die Spieler erreichen soll, den Cache-Namen in `sw.js` hochzählen (`pixel-rts-v1` → `v2` …). Sonst bekommen installierte Versionen das Update erst spät.
- **Spielstände:** Neue Zustände, die ein Laden überleben sollen, in `snapshot()` **und** `continueGame()` ergänzen. Alte Spielstände ohne das neue Feld dürfen nicht abstürzen.
- **Commits:** Commit-Nachrichten auf Deutsch.

## Aufbau des Spiels

`index.html` lädt `game.css` und startet `game.js`. Der Simulationskern enthält noch mehrere eng gekoppelte Abschnitte, die bei künftigen Refactorings einzeln entkoppelt werden.

## Abschnitte in `game.js`

Abschnitte sind mit `// ---------- Name ----------` markiert und stehen in dieser Reihenfolge:

1. **Renderer, Rauschen, Kartengenerator** in `game.js`
   - Kacheln in `TH` (Höhe; Wasser < 0; `VOID = -99` außerhalb der Karte), `WD` (Wassertiefe), `WALL`, `FOREST` und `BLOCK` (Gebäude)
   - Karte ist `N×N`, nutzbar ist das Rechteck `W×D`
   - `mapOpts` hält Größe, Format, Typ, Seed und KI-Stufe; `mapInfo` hält Startplätze und Landverbindung
   - Inselkarten: `buildIslands` rastert pro Spieler eine Heimatinsel (gleiche Fläche, eigene Form über `islandField`) und viele neutrale Inseln unterschiedlicher Größe (mehr als Spieler, mit Öl); Abstand `GAP`
   - Planieren: `levelTerrain` ebnet beim Bauen 3×3 ein (Ränder als Rampen, Bauen bis 1,0 Höhenunterschied); Änderungen in `terrainEdits`, im Spielstand als `terrain`
   - Gebirge: `buildRanges` zieht einen Hauptzug mit Verzweigungen (verrauschter Weg, Pässe, auslaufende Enden), bindet abgeschnittene Landstücke über Pässe an und legt Vorberge an
   - Kontinente: Landengen (`necks`) mit Rauschversatz, als Reserve `carveLink` (verrauschter Dijkstra mit `Float64Array`, nie `Float32Array` wegen Endlosschleife)
2. **Szene:** Gelände als Dreiecksfläche mit Rampen (Eckhöhen `VH`, `buildVH`, `surfAt` interpoliert; Felswände bleiben Klippen-Säulen), Bäume, schwebender Inselsockel
3. **Wegfindung** in `pathfinding.js`:
   - A* in `findPath(u, gx, gz, sx, sz, cost)`; das optionale `cost`-Array liefert Zusatzkosten je Kachel
   - Begehbarkeit prüfen `tileOk` und `stepOk`; `goalTiles` verteilt Gruppen auf Zielkacheln
4. **Einheiten-Modelle und Typen:** Modelle in `game.js`, statische Daten in `game-data.js`
   - `MODELS` baut die Modelle aus Quadern
   - In `TYPES` hat jeder Typ diese Felder: `name`, `info`, `cost`, `bt` (Bauzeit), `dom` (`ground`/`sea`/`air`), `hp`, `speed`, `range`, `dmg`, `cd`, `hits`, `r`, `top`, `icon`
   - `PRODUCE` sagt, was ein Gebäude ausbildet; `BUILD` sagt, was gebaut werden darf
   - `MULT` ist die Schadenstabelle Angreifer → Ziel
   - `SIGHT` legt die Sichtweite fest; `DMG_SCALE` ist der globale Schadensfaktor
5. **Spielzustand:** in `game.js` (Wracks: `spawnWreck`/`updateWrecks`, Fahrzeugwracks sperren Fahrzeuge über `WRECK` in `pathfinding.js`; Panzer- und Flachwasser-Wracks stehen im Spielstand unter `wrecks`) (Projektile je Einheit: Tabelle `SHOT` in `game-data.js`, `fire`, `puff`/`impactFx` für Mündungsfeuer, Spuren, Einschläge)
   - Daten in `units`, `shots`, `derricks` und `eco` (Öl, Wellen)
   - `spawn`, `kill`, `fire` und `updateUnits(dt)`: Bewegung, Zielwahl und Laderaum; Flugzustände liegen in `aircraft.js`
6. **Verteidigung:**
   - Eingraben nach `ENTRENCH_TIME` (−30 % Schaden), Höhenvorteil über `heightEdge`/`effRange`
   - Walddeckung (`inCover`: −40 % Schaden, erst aus `COVER_SIGHT` sichtbar), Heilen nahe HQ/Außenposten
7. **Nebel des Krieges:**
   - `updateFog` für das Spielteam; Unerforschtes ist schwarz, Gesehenes ohne Sicht abgedunkelt
   - Im Post-Shader über `fogTex` umgesetzt
8. **Gebäude und Produktion:** (Bauen läuft über das Baumenü `#build` mit Knopf `#bBuild` bzw. Taste B; Basis und Außenposten bilden nur Infanterie aus)
   - Baubereich `ZONE` um HQ und Außenposten, Außenposten innerhalb `REACH`
   - `canPlace`, `placeBuilding`, `queueUnit`, `produce`, `updateProduction`
9. **Hangar:** Hangarlogik in `game.js`, Flugzustände in `aircraft.js`
   - `HANGAR` = Plätze für Flugplatz und Träger
   - Flugzustände `fly`, `takeoff`, `parked`, `rtb`, `final` und `roll`; Landeanflug in Bahnrichtung
10. **Transportschiff:**
    - `CARGO = 6` Plätze, `SLOT` = Platzbedarf je Typ
    - Einheiten an Bord haben `state = 'cargo'` und `carrier`; der Helfer `stowed(u)` blendet geparkte und verladene Einheiten aus
    - Funktionen `boardOrder`, `loadUnit`, `unload`
10b. **Wirtschaft und Unterhalt:**
    - Trefferchance: `ACC` (game-data.js) und `hitChance(u, t)` (Entfernung, Bewegung, Größe, Höhe, Verschanzung, Wald); Fehlschüsse schlagen sichtbar daneben ein; Schaden pro Treffer = dmg / (ACC − 0,12), damit der Schnitt erhalten bleibt
    - Nachschub: `SUPPLY` (game-data.js) für Panzer, Flak-Panzer und Schiffe; `u.sup` sinkt beim Fahren und Schießen (nicht an Bord), leer = 40 % (Schiffe 30 %) Tempo und 2,5× Nachladezeit; Auffüllen in `updateFuel` nahe HQ/Außenposten/Fabrik bzw. Werft oder eigener Bohrinsel; KI schickt leere Einheiten ohne Einsatz zum Depot (`u.resupply`)
    - KI-Alternativen zum Landangriff: `fails()` zählt gescheiterte Landoperationen der letzten 300 s (`state.failT`, `noteFail` bei Rückzug oder Vernichtung). Ab 2: Landwellen nur noch mit Transportschiffen (`planRoute` bevorzugt See) oder riesig, früher Werft, mehr Transporter und Zerstörer; ab 3: einmalig Charakterwechsel zu „Flieger“ (`failSwitchT`, 400 s Sperre). `chooseStrategy` startet getrennte Jet-Schläge (`launchOp(airs)`, Bedrohungskarte `threatMap('air')`) und Schiffsoperationen gegen Bohrinseln (`pickTarget` mit `navalForce`: nur Bohrinseln, auch freie). Müßige Kriegsschiffe sichern Bohrinseln selbst (`u.capt`). Ops tragen `op.dom` (`domOf`); Luftoperationen enden nach 200 s, Seeoperationen ohne Ziel.
    - KI-Intelligenz (Controller in game.js): Plan-Katalog `chooseStrategy` (land, amphib, air, naval, siege), je Plan gelernte Bewertung `state.plans[n].avg` (Start 0,5, Update in `finishOp` aus genommenen Zielen und Restkraft, Verblassen zur Mitte, `AI.explore` = Anteil zufälliger Wahl), Gewichte aus `AI_CHARS[..].plans`, Gegnerprofil (`enemyProfile`) und Bewertung; `state.planLog` zeigt die letzten Ergebnisse. Ops ohne Fortschritt (260 s in `go`) brechen ab und zählen als Fehlschlag. Verlustkarte `lossMap` (`noteLoss` aus `kill`) erhöht die Wegkosten in `tactPath`/`planRoute`. Belagerung: `siegeLaunch` (Stellung in 0,8× Reichweite vom Ziel, Begleiter bis 6), Phasen `siegeMove`/`siege`, `siegeAssign` wählt Ziele (Stellungen, sichtbare Gruppen), kein Beschuss nahe Begleitern, `siegeEnd` gibt die Artillerie frei. Artillerie-Produktion in `manageBase` (`AI_LEVELS.arty` = Höchstzahl). Abwehr gegnerischer Artillerie (`artyReact`, `AI_LEVELS.react`): Einschläge über `noteShell` (Hook am Splitter-Einschlag), Ausweichen, Jet-Aufklärung des geschätzten Standorts, Gegenschlag `plan: 'strike'` (fester Ziel, 120 s), Gegenfeuer eigener freier Artillerie, mehr Jets nach Beschuss. Die KI sieht das Zielkreuz des Spielers nicht, nur Einschläge.
    - Trägerverband (Plan `fleet`): `fleetLaunch` wählt eine Wasserstation 18–26 Kacheln vor dem Ziel (nur bei Ziel > 40 Kacheln entfernt, Seeweg erreichbar, niedrige Seebedrohung, Jets müssen Chancen > 0,5 haben), Phasen `fleetMove`/`fleet`; bei Ankunft startet je Sortie ein Luft-Op (`fleetOf`), bis 4 Sortien oder 420 s, danach `fleetEnd` (zurück zur Werft). Untätige Träger fahren selbst zur Werft zurück.
    - Info-Auswahl: `inspect` (gegnerische Einheit oder Bohrturm, `setInspect`, Ring rot/weiß), `pickDerrick`; Panel in `renderCmd`/`updateCmd` ohne Befehle, verschwindet, wenn die Einheit nicht mehr sichtbar ist. Mehrfachauswahl: Shift+Klick (Maus), lange drücken auf eigene Einheit (Touch, 450 ms, `holdTimer`).
    - KI-Expansion und Lagebild: Die Kartenvorschau zeigt keine Bohrtürme, nur ihre Anzahl (`mInfo`). Die KI kennt nur entdeckte Türme (`memory.towers`), aber die Gesamtzahl; solange Türme fehlen, erkundet `scoutTick` alle 40 statt 70 s, abwechselnd Umland und Gegnernähe (`state.scoutMode`), Bodenspäher nur erreichbare Felder, alte Infos über bekannte Türme werden bevorzugt aufgefrischt; sie kauft einen Aufklärungsjet, wenn ≥ 2 Türme fehlen; müßige Zerstörer (und leere Transporter, solange Türme fehlen) fahren alte Wasserflächen ab (`u.exploreT`). `pickTarget` nimmt bekannte freie Türme (Wert 34). `manageBase` schickt alle 15 s einen freien Trupp zu Fuß zum nächsten freien Bohrturm (`u.capt`), sonst per Transporter (`plan: 'expand'`, endet am Ziel). Unbekannte Türme nahe gegnerischer Startplätze sind ausgenommen. Inseln ohne Landverbindung: Fahrzeug-Anteil der Mischung geht an Infanterie, Werft auch an Außenposten mit Küste (`coast`), sonst Außenposten zur nächsten Küste; `needBoat`/`boatRes` reserviert Öl für den ersten Transporter; Infanterie-Spam spart für die Werft; Zerstörer zuerst, wenn eine Bohrinsel frei ist.
    - Spielstand der KI: `c.state` (inkl. `plans`, `planLog`, `failT`, `shelledT`, `scoutMode`) wird komplett gespeichert; `saveOrders` speichert zusätzlich alle Op-Felder (plan, siege mit Ziel-Index, fleet, fleetOf als Op-Id, taken, born …), `lossMap` und die letzten Einschläge. Einheiten: `uid`, `scouting`, `resupply`, `capt` (Bohrturm-Index), `bomb` (mit Ziel-Index), `bombSince`. Neue KI-Zustände hier mit aufnehmen.
    - Pionier (`pioneer`, Panzerfabrik, `def.pion`, Werte in `PION` game-data.js): repariert stehend das schwächste eigene Fahrzeug/Gebäude/Schiff im Umkreis. Aufträge `u.jobs` (Warteschlange, Shift hängt an), abgearbeitet in `updatePioneers` (`nextWork` → Stellplatz per `reachNear` → bezahlen `payJob` → Arbeitszeit → `finishWork`): `clear` (Rechteck: Wracks `clearable`, gegnerische Sperren und entdeckte Minen; 25 % Öl zurück), `cut` (Wald, +3 Öl), `mine`, `trap`, `bridge`, `canal`. Eingabe über `pionMode` (Icon-Reihe `PION_TOOLS` im Auswahlmenü, Hinweiszeile darunter; Maus-Vorschau `pionHover` für Mine/Sperre und Brücken-/Kanallinie; Brücke und Kanal erst nach „Bauen“ in `pionMode.pending` mit Vorschau `pionPreview`; Aufträge des gewählten Pioniers als Overlay `updateJobOverlay` (Bäume orange markiert, Bereiche umrandet); `dismantle` baut eigene Minen/Sperren für die halben Kosten ab; Stopp und Entlassen (mit zweitem Tippen) als Icons `#bStop`/`#bDismiss` in der Kopfzeile für alle eigenen Einheiten; Räumen/Abholzen: Rahmen aufziehen oder antippen; Brücke/Kanal: zwei Punkte; Minen/Sperren: Mehrfach-Tippen). Minen (`mines`, max 12, unsichtbar für Gegner außer in 4 Feldern um einen ihrer Pioniere, `m.seen` = Seiten) zünden bei gegnerischen Bodeneinheiten. Panzersperren `TRAP[k]` sperren Fahrzeuge (pathfinding.js). Brücken: `planBridge` (gerade, ≤ 8 Wasserfelder), `makeBridge`, Höhe `bridgePeak(L)` als Bogen; `BRIDGE[k]` 1 = Schiffe passen (Deck ≥ `PION.clearance`), 2 = zu niedrig; `BY` Deckhöhe (surfAt), `BH` Höhe für die Wegfindung; Splitterschaden (`damageBridges`) zerstört Brücken. Kanäle: `planCanal(a, b, w)` (Breite 1 → Tiefe 2, Breite 3 → Tiefe 3 auch für Träger; ≤ 6 Felder Land auf der Mittellinie, Spuren an den Enden bis zu 12 Felder verlängert, bis ein großes tiefes Meer erreicht ist (`bigSea(k, need)`, Komponente ≥ 30 Felder, nach `landVer` gecacht); alles Flachwasser davor wird mit ausgebaggert; ohne Land auf der Linie plant `planCanal` reines „Flachwasser ausbaggern“ zur Reparatur bestehender Kanäle), `digCanal(k, depth)` setzt TH/WD (terrainEdits + `canalTiles` als [k, Tiefe]); Auftrag mit `side`/`perp`/`lanes`: der Pionier arbeitet von der gewählten Seite, ferne Spur zuerst. Bestätigen von Brücke/Kanal über das Karten-Widget `#pconf` (`updateConfirm`, Haken mit Betrag, Kreuz, beim Kanal Breite und Seite). Gespeichert unter `pion` im Spielstand plus `u.jobs`. KI (ab Normal 1, ab Schwer 2 Pioniere): repariert an der Basis, räumt Wracks im eigenen Gebiet, vermint ab Schwer Stellen mit vielen Verlusten; entdeckte Minen verteuern ihre Wege. Brücken/Kanäle nutzt die KI noch nicht. KI-Landweg: `GL()` im Controller prüft nach Wissen der KI (nicht auf der echten Karte), ob ein Landweg zum Gegner besteht: Küstenlinie wie zu Spielbeginn (`baseTH`/`baseWALL`), Änderungen (Kanäle, Brücken) nur in aufgeklärten Zellen (`memory.exploredAt`); Ziele sind gesehene gegnerische HQs, sonst noch nicht erkundete Startplätze. Neu berechnet bei `landVer`-Änderung und alle 8 s. Testspiel-Erkenntnisse (v105): Sammelpunkt einer Welle (`launchOp`) wird mit einem Fahrzeug als Probe gewählt (vorher Soldat → Sammelpunkt im Wald, Fahrzeuge fanden keinen Weg, `planRoute` gab die Truppen sofort frei, Dauerschleife `go:0`); `planRoute` rechnet den Weg notfalls ab der Position des Anführers. Fahrzeugwracks an Engstellen: `noteWreckBlock` merkt Wracks auf dem wrackfreien Weg in `state.blockW`; die KI baut dafür einen Pionier (auch ohne `arty`-Quote) und räumt sie bevorzugt. `findLanding` prüft bis zu 24 Landeplätze (nicht 5; Binnenseen täuschten sonst). Vorstöße (`landPlan`): Trupp 2 + ⌊Taktik·2⌋ (+2 ab Taktik > 0,8, +1 nach Fehlschlägen); nach Fehlschlägen wird erst aufgefüllt. Jets auf Vorrat sind gedeckelt (`jetCap`: 2, Flieger-Charakter 4, +2 bei kürzlichem Einsatz), damit sie keinen Unterhalt umsonst fressen. U-Boot (`sub`, Werft, 280 Öl, 160 LP): getaucht nur auf 2,5 Felder sichtbar (`stealthLimit` in `senseTeam`); aufgedeckt (`u.spotUntil`, 8 s) durch Jets im Flug < 6, Schnellboote < 4 sowie 7 s nach eigenem Torpedoschuss; Zerstörer-Sonar bewusst entfernt (war zu stark, evtl. später als Upgrade). Sonarbojen (`buoys`, `placeBuoy`/`updateBuoys`, Werkzeug `buoy` für das Bergungsschiff; als Auftrag `kind:'mine', sea, buoy`): max `PION.buoyMax` 6, 20 Öl, 40 LP; `buoyed(f, side)` in `senseTeam` deckt U-Boote im Umkreis `PION.buoyR` 8 auf. Gegner entdecken eine Boje, wenn Zerstörer/Schnellboot/Kreuzer/Jet < 3,2 (Jet 4) Felder nahe kommen, und zerstören sie dann automatisch (`PION.buoyHit` 8 LP/s je Einheit). KI: Bergungsschiff ohne Auftrag legt Bojen auf Ringen (Radius 8/13) um die Werft, zuerst zur Gegnerseite hin, mindestens 5 Felder Abstand; Obergrenze 3 (6 ab Schwer) nach gesehenem gegnerischem U-Boot (`state.subSeenT`, 300 s), ab Schwer (naval ≥ 0,9) auch vorsorglich 4; ab Schwer baut die Werft dafür auch ohne Wracks ein Bergungsschiff (`wantSalv`). Waffe = Torpedo (`fire` mit `torp`): Treffer 95 % auf stehende, 50 % auf fahrende Ziele; Schaden 130 % der Ziel-LP, bei großen Schiffen (≥ 400 LP: Kreuzer, Träger) 55 % = zwei Treffer. 4 Torpedos (`SUPPLY.sub`, shot 75, Nachschub an der Werft), Reichweite 10, Sicht 10. Seeminen treffen auch U-Boote. KI baut U-Boote ab 3 gesehenen Feindschiffen (`navFoe`) bzw. bei naval ≥ 0,9 mit 3 Zerstörern und schickt sie in Flottenops mit. Flottenabwehr: sichtbare Zerstörer/Kreuzer (`known`, `navFoe`) oder Beschuss vom Wasser (`state.shellSea`, `navAlarm`) lassen die Werft zuerst Zerstörer (bis `wantDes`), ab 3 Zerstörern bis zu 2 Kreuzer bauen, vor Transportern; solange weniger als 2 eigene Zerstörer da sind (`navWar`), werden keine Jets auf Vorrat gebaut; der Gegenschlag fliegt nur mit ≥ 2 + 2·(Schiffe am Ziel) Jets, Kriegsschiffe starten ab ¾ der gegnerischen Zahl. Das Bergungsschiff repariert ohne Geräusch. Artillerie-Abwehr (`noteShell`/`artyEstimate`/`artyReact`): Einschläge liefern auch die Flugrichtung; daraus schätzt die KI die Richtung des Schützen (≈17 Felder entgegen). Treffer ≤ 14 Felder am HQ setzen `state.hqShelledT` (Alarm 45 s): Gegenschlag schon nach 25 s statt 60 s (auch ohne bisher gesehene Gegner), Gegenbatterie-Artillerie wird nachgebaut, `chooseStrategy` startet 30 s lang keine Fernangriffe. Gegenschlag: Jets zuerst (Artillerie hat keine Flak), bei Schütze an Land ab 3–4 Panzern als Zange (60 % Hauptgruppe geradeaus, Rest von der Seite mit weniger Abwehr, beide sammeln sich vorher), bei Schütze auf dem Wasser Kriegsschiffe geschlossen; sichtbare Kreuzer zählen wie Artillerie (`knownArty`). Plan `allin` (Großer Schlag): ≥ 4 freie Jets/Schiffe, > 150 s kein Einsatz gestartet (`state.lastLaunchT`), gegnerisches HQ bekannt → Jets und Schiffe gleichzeitig als feste Ops aufs HQ (Gewicht ×3); so gewinnt die KI auch auf Inseln. Sparen für den Flugplatz nur bis 160 s (vorher lag das Öl minutenlang brach); Wechsel in den Luft-Charakter nach Fehlschlägen nicht, wenn der Gegner ≥ 2 Flak-Panzer hat. Kein Landweg → die KI plant Schiffe/Luft; laufende Bodenangriffe ohne Transporter brechen ab (`cutOff` in der Op-Schleife, alle 10 s geprüft, zählt als Fehlschlag). Schiffe: Zerstörer hat Kanone (Land/See) plus Zweitwaffe `aux` `dflak` (Flak gegen Jets, Reichweite 8, wie die HQ-Flak über `aux`/`tur2`); Schnellboot (`speedboat`, schnell, schwaches MG, Späher/Bohrinseln), Kreuzer (`cruiser`, Reichweite 15, Splitterschaden, ohne Flugabwehr, `tur2` = drehendes Radar; zweites Geschütz `def.shell` = Schiffsartillerie Reichweite 27 / Mindestreichweite 9, nutzt `artyStep`/`fireArty` mit Waffenparameter `w`, eigener Cooldown `u.cdB`, Bombardieren-Knopf und Zielkreuz wie bei der Landartillerie; feuert auch automatisch auf sichtbare Ziele im Bereich), Bergungsschiff (`salvage`, `pion: true`, `dom: 'sea'`): räumt Schiffswracks im Flachen (`clearable`), legt Seeminen (versenken das auslösende Schiff sofort, Schiffe in 1,6 Feldern Umkreis nehmen nur Splitterschaden; `job.sea`, `m.sea`, max `PION.seaMineMax`, lösen nur bei Schiffen aus, Flächenschaden), räumt/baut gegnerische/eigene Seeminen, repariert Schiffe in der Nähe. `canJob(u, job)` ordnet Aufträge dem passenden Pionier zu; Werkzeugleiste zeigt für reine Bergungsschiffe nur Räumen/Mine/Abbauen. KI: baut ein Bergungsschiff bei Wracks nahe der Basis (räumt sie, repariert Schiffe) und ab 3 Zerstörern einen Kreuzer; kein U-Boot. Öl-Anzeige: Tropfen-SVG `OIL` statt des Wortes in Zahlenangaben, `oilHtml(text)` wandelt Klartext (Toast, Tooltip) in HTML mit Tropfen; Kauf-Knöpfe tragen `data-cost`, der Tooltip rechnet live „Kostet X · danach noch Y“ bzw. „es fehlen Z“; Rekrutierungsknöpfe ohne genug Öl (`.poor`, `qSmall`) sind ausgegraut und zeigen „Zur Warteschlange hinzufügen“. Heilung (`updateHealing`): HQ/Außenposten in `HEAL_RANGE` 1,5 %/s; am passenden Gebäude in `HEAL_FAST_RANGE` dreimal so schnell (`HEAL_AT`: Fahrzeuge Fabrik, Schiffe Werft, Jets Flugplatz/Träger). Leben-Symbol: grünes Kreuz `CROSS` ersetzt „LP“/„Leben“ in Statuszeilen, Listen und Tooltips (über `oilHtml`); heilende/reparierte Einheiten und Gebäude (`u.healing`, gesetzt von `updateHealing` und Pionier) zeigen im Overlay ein grün pulsierendes Kreuz über dem Lebensbalken. Eingabe: globales `contextmenu` unterdrückt das Browsermenü; Sofort-Tooltips (`#tip`) für Maus über `title`/`data-tip`/Icon-Buttons mit `aria-label` (title wird nach `data-tip` verschoben, damit das native Tooltip nicht doppelt erscheint). Ton des Pioniers: Motor-Loop `audio.loops.pion` (fahrend, in `updateAudio`), Arbeitsgeräusche über `sfxWork(kind, pos, final)` mit Takt `WORK_SND` (scrap = Wrack, cut, canal, bridge, dig = Mine, weld = Sperre, repair), Schlussklang beim Fertigstellen; nur hörbar für eigene oder sichtbare Pioniere, räumlich über `spatial`.
    - Außenposten nur auf Land, das vom eigenen HQ/Außenposten zu Fuß erreichbar ist (`compOf`, Landzusammenhang inkl. Brücken, neu berechnet über `landVer` bei `buildVH`/Brückenbau/-zerstörung); Ausnahme: an der Küste in Reichweite eines eigenen Transportschiffs.
    - Artillerie (`arty`, Panzerfabrik): Tempo 0,5, Reichweite 24, Mindestreichweite 7, wenig LP, Schaden 300, Nachladen 9 s. Eigener Pfad `artyStep`/`fireArty` statt `fire`: Ziel = Bombardierungspunkt `u.bomb` (Button „Bombardieren“, `bombPlacing`/`bombAt`, nur auf erkundeten Kacheln `explored`, auch im Nebel) > befohlenes Ziel > nächster sichtbarer Feind (Automatik feuert nie nahe eigener Truppen). Granate fliegt zu einem Punkt (Pseudo-Ziel, Streuung wächst mit Distanz); `splash.ff` = Flächenschaden mit Abfall auf alle Einheiten und Gebäude im Umkreis, auch eigene. Bewegen/Stopp/Angriff löscht `u.bomb`. Die KI baut noch keine Artillerie. Gewählte Artillerie zeigt Reichweitenring (`u.rangeRing`, gelb, innen rot = Mindestreichweite) und rotes Kreuz am Ziel (`syncCross`). Hangar/Träger: Auswahlmenü zeigt jeden Jet als Kachel (`hangarPlanes`, `p.uid`, `.ptile` mit LP-/Tank-Balken und Zustand; Antippen startet genau diesen Jet, `data-launch1`), kein „Alle starten“. Abschalten und Abreißen sind Icon-Knöpfe `#bToggle`/`#bDemo` unter der Flagge; Abreißen braucht zweites Tippen innerhalb 3,5 s (`demoArm`).
    - Jet-Treibstoff: `TYPES.plane.fuel` (s), `u.fuel`, `updateFuel` (Verbrauch im Flug, Rückflug wenn Rest ≈ Heimweg + Reserve, `u.bingo`; volltanken im Hangar in 8 s; ohne Hangar Absturz bei leerem Tank). Neue Jets bleiben geparkt; Start nur per „Starten“ (ab halbem Tank) bzw. KI bei Einsatz oder Gegnern nahe der Basis
    - Bohrturm-Verteilung (generateMap, `startCount`): je Start ein eigener Turm, dann Ringe gleicher Wegdistanz (BFS `landDist`) für alle Starts (Ring nur, wenn alle ihn bekommen, Reihenfolge rotiert), umkämpfte Mitte mit gleicher Distanz zu allen; neutrale Inseln nur mittig oder gleich viele je Spieler; Bohrinseln mittig oder je Spieler gleich weit; Gesamtzahl wird nicht durch die Spielerzahl teilbar gehalten. Spielstände speichern die Turm-Positionen (`generateWorld(…, fixed)`)
    - KI-Charakter kommt aus dem Seed (`state.char0`), gleiche Karte = gleiche Gegner
    - Statistik: `stats` (Team-Zähler über `stT`, Verläufe `sampleStats` alle 10 s, Abschuss-Zuordnung über `u.lastBy`), im Spielstand; Ende-Board `renderEnd`/`drawGraph`/`scoreOf`, Teilen per `navigator.share` (Bild + Text) mit Fallback Download + Zwischenablage; Nachspiel-Link `replayUrl`/`readReplayLink` (`?seed&type&size&format&p=id:team:level,…`), Revanche startet dieselbe Karte
    - Übersicht-Modal `#army` (Taste U, Button `#bArmy`): `renderArmy`/`toggleArmy`, Reiter Einheiten/Gebäude/Bohrtürme, Filter nach Typ (`army.types`) und Zustand (`army.state`), Klick wählt aus und springt hin (`jumpTo`)
    - `UPKEEP` (Öl/s je Typ) und `STARVE` (Stilllege-Reihenfolge) in game-data.js; `AI_LEVELS[*].refund` = Erstattungsanteil beim Entlassen/Abreißen (für den Spieler gilt die härteste KI)
    - `updateEconomy` (aus `updateMission`) rechnet je Team Einnahmen (`econ[team].income`) minus aktiven Unterhalt (`need`) auf die Kasse (`wallet(team)`: Spieler `eco`, KI `controllers[id].state`); Kasse bleibt ≥ 0
    - Mangel (Kasse 0 und Bilanz negativ): Einheiten werden nach `STARVE` mit `u.starved` stillgelegt (kein Unterhalt, 30 % Tempo, halbe Feuerrate, Jets landen, Gebäude produzieren und reparieren nicht), Produktion aller Gebäude pausiert (`econ.short`); Infanterie, HQ und Außenposten nie
    - `u.off`: vom Spieler abgeschaltetes Gebäude (kein Unterhalt, keine Produktion, kein Feuer, keine Reparatur); `kill(u, true)` entfernt ohne Wrack (Entlassen/Abreißen, `refundOf`)
    - KI kauft nur, was `canKeep` erlaubt (Puffer je Schwierigkeit) und schickt bei knapper Bilanz alle neuen Einheiten zu Bohrtürmen
11. **KI:**
    - `AI_LEVELS` mit den Profilen easy, normal, hard und brutal
    - Warteliste des Spielers: `waitList`, `enqueueOrWait`, `updateWaitList`, `renderWait` (`#wait` links unten); unbezahlte Aufträge rücken der Reihe nach in die Gebäude-Warteschlange, sobald Öl und Platz da sind; im Spielstand als `wait`
    - Bunker sind universell: `UPGRADE` (game-data.js) erlaubt den Ausbau zur Kanonen-Stellung (`cannon`, gegen Panzer/Schiffe) oder Flak-Stellung (`flak`); `startUpgrade`/`morph` in game.js, Zustand `upTo`/`upT` im Spielstand; die KI baut Bunker und baut sie je nach gesehenem Gegner aus
    - `AI_CHARS` (game-data.js): sechs Charaktere (balanced, air, scout, infantry, armor, defense), pro KI zufällig gewählt; `state.char` wird mitgespeichert
    - `applyChar()` baut aus Level und Charakter das wirksame Profil (`mul`/`add`); `wantMix` mischt das Charakter-Mix mit dem Konter zur gesehenen Gegner-Armee
    - `reviewStrategy()` (alle 40 s) wechselt den Charakter, wenn der Gegner die Hauptwaffe kontert oder Verluste ohne Abschüsse auftreten (`state.lost`/`kills`)
    - `sReserve` spart Öl für Außenposten/Bunker, läuft aber nach 70 s ohne Fortschritt ab
    - `intel` ist das Gedächtnis: gesehene Einheiten, Erkundungsraster, Bohrturm-Besitzer; `redSense` sammelt die Sicht
    - `threatMap` bewertet bekannte Abwehr, `pickTarget` wählt Ziele, `findLanding` sucht Seelandungen
    - `launchOp` und `opTick` steuern eine Operation in den Phasen `gather`, `board`, `sail`, `go` und `retreat`
    - `scoutTick` schickt Späher; `wantMix` baut Konter
    - Jede KI hat eigenes Gedächtnis und eigene Wirtschaft. Verbündete teilen Sicht und Informationen.
12. **Render-Targets und Post-Shader:** Niedrige Auflösung mit Kantenfilter; Stärke über `params.pixLvl` und `PX_LEVELS`
13. **Kamera, Overlay, Befehle:** Symbole beim Rauszoomen, Lebensbalken, Wegpunkte; Befehlsleiste `renderCmd`/`updateCmd`
14. **Ton, Eingabe, Kartenmenü, Spielstand, Bildschirme, Loop:**
    - Ton: `sfxShot`, `sfxBoom`, `uiSfx`, Motor-Loops in `updateAudio`
    - Spielstand in IndexedDB über `store`, mit Fallback auf localStorage
    - Der Titelbildschirm zeigt ein Demo-Gefecht (`startDemo`, `demoTick`)
    - Einstellungen liegen in localStorage unter `pixelrts-settings`

## Testen

Bisher wird headless getestet: Chrome mit Playwright und einem Three.js-Mock.

**Vorgehen**
1. `index.html` und alle lokalen Module in ein temporäres Testverzeichnis kopieren.
2. Den Three.js-CDN-Import in `game.js` auf einen Mock umbiegen. Der Mock ist ein Proxy, `Vector2`, `Vector3` und `Clock` sind echte Klassen.
3. Nach `$('msg').remove();` in `game.js` ein `window.__T = { … }` einfügen, das interne Funktionen freigibt.
4. Simulationen direkt aufrufen: `updateMission(dt, t)`, `updateUnits(dt, t, dt)` und `updateFog()`.

**Was geprüft werden sollte**
- Keine `pageerror`
- Speichern, Laden und Weiterspielen funktionieren
- Pfade gibt es für Gruppen, die KI baut und greift auf allen Kartentypen an, Landungen klappen auf Inselkarten
- UI am Handy (390×780) und am Desktop (1280×800)

Visuelle Feinheiten wie Shader, Pixel-Look und Klang lassen sich nur im echten Browser beurteilen.
- v114: HQ abgeschwächt: Kanone Reichweite 9 (vorher 11), Schaden 50 (70), Multiplikatoren gegen Fahrzeuge/Schiffe/Infanterie um ca. 0,2 gesenkt; HQ-Flak Reichweite 9, Schaden 24 (30), gegen Jets ×2,0 (2,4).
- v115: Versteckter Dev-Modus (`devView`, `cycleDevView`): F9 oder 5× schnell auf die Versionsnummer (`[data-version]`, z. B. in den Einstellungen) tippen. Stufen: aus → Karte für den Spieler aufgedeckt (`revealAll`, KI bleibt im Nebel) → je KI deren Sicht (`updateFog` nutzt `memories[side]`, Bodennebel aus `memory.exploredAt`, sichtbar sind eigene Einheiten, Verbündete der KI und was die KI sieht; `explored` des Spielers bleibt unberührt, kein Autopause bei Sichtung). Hinweis: `visNow` gilt im KI-Modus aus Sicht der KI.
- v116: Patrouille (`patrolMode`, `patrolOk`, `patrolTap`, `patrolStart`, `updatePatrol`): Jets (`u.def.fuel`) und bewaffnete Kriegsschiffe (nicht Träger/Transporter/Bergungsschiff) bekommen `u.patrol` = Punkteliste (2–12, im Kreis), `u.patI` = aktueller Punkt. Knöpfe „Patrouille“ / „Start“ / „Abbrechen" / „Patrouille beenden“ in der Befehlsleiste; Punkte antippen (Schiffe nur auf tiefem Wasser). Jets: Anker wird auf den nächsten Punkt gesetzt; bei `bingo` landen sie normal, starten nach ≥ 95 % Tank wieder und fliegen weiter. Schiffe: Weg per `findPath` zum Punkt (`u.patGo` erkennt Ankunft); bei ≤ 30 % Nachschub fahren sie zur nächsten Werft (`u.patReturn`) und fahren ab ≥ 95 % weiter. Jeder manuelle Befehl (`order`) oder Stopp beendet die Patrouille. Route als gestrichelte Linie (nur bei gewählter Einheit oder Pause), gespeichert im Spielstand (`patrol`, `patI`).
- v117: KI-Expansion auf Inseln (`expNeed` in `manageBase`): ohne Landweg (`!GL()`), solange unbekannte oder freie Bohrtürme existieren und die KI weniger als die Hälfte (+1) besitzt: Werft ab 12 s vor dem Flugplatz (Öl-Reserve 260, Flugplatz wartet), danach zuerst Schnellboote (1, bei freien Wasser-Bohrtürmen 2: erkunden und nehmen Wasser-Bohrtürme ein), dann Transporter; Soldaten bis 4 (auch unter 90 + Reserve), Landung per Transporter schon mit 2 freien Soldaten. Vorher stand die KI auf Inseln mit nur 2 Bohrtürmen bis ~300 s (Jets-Charakter kaufte Flugzeuge, Werft kam spät, Bohrtürme waren unerkundet).
- v118: KI-Expansion (Ausbreiten-Block in `manageBase`/Mission): neben freien Land-Bohrtürmen werden auch bekannte gegnerische (nicht Startplatz-)Bohrtürme angelaufen, wenn die Bedrohung dort gering ist (`threatAt` < 1, aus `threatMap('ground')`); Sortierung: frei vor gegnerisch, dann Bedrohung ×2 + Entfernung/60; bei gegnerischen Türmen gehen beide freien Soldaten hin. Wasser-Bohrtürme (auch gegnerische) holen müßige Kriegsschiffe wie bisher.
