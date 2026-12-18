// Spielregeln und statische Daten
export const VERSION = '371';
// Rush: Fahrzeugtempo im Wald relativ zum freien Gelände.
export const FOREST_VEHICLE_SPEED = 0.05;
export const SIGHT = { tank: 7, ifv: 7, soldier: 6, sniper: 12, aa: 7, destroyer: 9, carrier: 7, plane: 10, fighter: 11, bomber: 9, drone: 16, hq: 8, factory: 6, yard: 6, outpost: 9, supplypost: 6, airfield: 7, bunker: 8, cannon: 8, flak: 10, arty: 6, pioneer: 7, transport: 7, speedboat: 10, cruiser: 9, salvage: 7, sub: 10, sam: 12, atinf: 6, mrls: 6, medtruck: 6, lcraft: 9, coastgun: 14, heli: 8, engtank: 7 };

export const AI_LEVELS = {
  easy: { name: 'Leicht', refund: 0.75, income: 0.8, firstWave: 240, waveGap: 110, waveMin: 3, think: 5, sight: false, counter: 0.2, capture: 0.5, defense: 0.5, retreat: 0, tactics: 0.2, naval: 0.25, scout: 0.4, explore: 0.1, arty: 0, react: 0 },
  normal: { name: 'Normal', refund: 0.5, income: 1.0, firstWave: 180, waveGap: 85, waveMin: 4, think: 3, sight: false, counter: 0.6, capture: 1, defense: 1, retreat: 0.35, tactics: 0.7, naval: 0.6, scout: 1, explore: 0.2, arty: 2, react: 0.6 },
  hard: { name: 'Schwer', refund: 0.35, income: 1.25, firstWave: 140, waveGap: 70, waveMin: 5, think: 2, sight: false, counter: 0.9, capture: 1, defense: 1.3, retreat: 0.45, tactics: 1, naval: 0.9, scout: 1.5, explore: 0.3, arty: 3, react: 1 },
  brutal: { name: 'Brutal', refund: 0.2, income: 1.5, firstWave: 110, waveGap: 60, waveMin: 6, think: 1.5, sight: true, counter: 1, capture: 1, defense: 1.5, retreat: 0.45, tactics: 1, naval: 1, scout: 1.5, explore: 0.3, arty: 4, react: 1 }
};

export const HANGAR = { airfield: 4, carrier: 6 };

export const TEAM = { blue: { main: '#4a7fe0', dark: '#2f56a8' }, red: { main: '#e0503d', dark: '#a8352a' },
  green: { main: '#61be70', dark: '#318348' }, gold: { main: '#f1c34f', dark: '#a77928' },
  purple: { main: '#b181e5', dark: '#7745aa' }, cyan: { main: '#53cad4', dark: '#28818c' },
  gray: { main: '#8d9197', dark: '#5d6166' } }; // gray: neutrale Söldner (Rush), nie als Spielerfarbe wählbar
export const colorNames = { blue: 'Blau', red: 'Rot', green: 'Grün', gold: 'Gold', purple: 'Violett', cyan: 'Türkis', gray: 'Söldner' };

export const TYPES = {
  soldier: { name: 'Infanterie', info: 'Trupp aus 3 Soldaten; stark gegen Flak-Wagen, schwach gegen Panzer', cost: 90, bt: 10, dom: 'ground', hp: 140, speed: 1.0, range: 5, dmg: 15, cd: 0.8, hits: ['ground'], r: 0.42, top: 0.5, icon: ['###', '###', '###'] },
  sniper: { name: 'Heckenschütze', rush: true, info: 'Bekämpft ausschließlich Infanterie auf große Distanz. Bevorzugt Wald und Häuserdeckung, bleibt hinter der Front und weicht Fahrzeugen aus', cost: 120, bt: 14, dom: 'ground', hp: 65, speed: 0.8, range: 12, dmg: 100, cd: 6, hits: ['ground'], targetTypes: ['soldier','atinf','sniper'], r: 0.3, top: 0.5, icon: ['  #  ', '#####', '  #  ', '  #  '] },
  tank: { name: 'Panzer', veh: true, info: 'stark gegen Infanterie, schwach gegen Flugzeuge', cost: 120, bt: 14, dom: 'ground', hp: 220, speed: 1.6, range: 7, dmg: 40, cd: 2.8, hits: ['ground', 'sea'], r: 0.55, top: 0.6, icon: [' ### ', '#####', '#####', '#####'] },
  ifv: { name: 'Schützenpanzer', veh: true, rush: true, info: 'Schnellfeuerkanone: stark gegen Infanterie und Panzerjäger, gut gegen leichte Fahrzeuge, schwach gegen Kampfpanzer; kein Truppentransport', cost: 110, bt: 12, dom: 'ground', hp: 150, speed: 1.9, range: 6, dmg: 8, cd: 0.4, hits: ['ground'], r: 0.53, top: 0.6, icon: [' ####', '#####', '#####', '#####'] },
  aa: { name: 'Flak-Wagen', veh: true, info: 'Lastwagen mit offener Flak: trifft nur Flugzeuge, keine Bodentruppen; ungepanzert, Infanterie und Panzer schlagen ihn leicht; Reichweite gegen Flugzeuge 12; Dauerfeuer, nach 30 s (bei 1×) 5 s Nachladen', cost: 100, bt: 12, dom: 'ground', hp: 120, speed: 1.5, range: 8, rangeAir: 12, sightAir: 12, dmg: 4.2, cd: 0.3, mag: { fire: 15, reload: 2.5 }, hits: ['air'], r: 0.55, top: 0.6, icon: ['# # #', ' ### ', '#####', '#####'] },
  arty: { name: 'Artillerie', veh: true, arty: true, info: 'extrem langsam, sehr große Reichweite, sehr hoher Flächenschaden, kaum Leben; feuert nicht auf nahe Ziele. Bombardierungsziel auf erkundeter Karte markieren – Splitter treffen auch eigene Truppen', cost: 260, bt: 24, dom: 'ground', hp: 80, speed: 0.5, range: 24, minRange: 7, dmg: 300, cd: 9, hits: ['ground', 'sea'], r: 0.6, top: 0.7, icon: ['  #  ', ' ####', '#####', '#####'] },
  // nur im Rush (Karten), nicht im Kommando-Baumenü
  sam: { name: 'Raketen-Flak', veh: true, rush: true, info: 'Flugabwehr mit Lenkraketen auf große Entfernung: Bomber und Drohnen trifft sie sicher, wendige Flieger seltener; gegen Bodenziele wehrlos', cost: 180, bt: 16, dom: 'ground', hp: 110, speed: 1.3, range: 13, dmg: 45, cd: 2.6, hits: ['air'], r: 0.55, top: 0.6, icon: ['#   #', ' ### ', '#####', '#####'] },
  atinf: { name: 'Panzerjäger', rush: true, info: 'Infanterie mit Panzerfäusten: stark gegen Panzer und Fahrzeuge, schwach gegen Infanterie; im Wald gedeckt', cost: 110, bt: 10, dom: 'ground', hp: 170, speed: 0.9, range: 5.5, dmg: 42, cd: 3.2, hits: ['ground', 'sea'], r: 0.42, top: 0.5, icon: ['# #', '###', '###'] },
  mrls: { name: 'Raketenwerfer', veh: true, arty: true, rush: true, salvo: 8, info: 'feuert eine Salve aus 8 Raketen auf eine Fläche, dann lange Nachladezeit; gut gegen Infanterie und Stellungen, feuert nicht auf nahe Ziele', cost: 240, bt: 20, dom: 'ground', hp: 90, speed: 0.8, range: 18, minRange: 6, dmg: 55, cd: 16, hits: ['ground', 'sea'], r: 0.6, top: 0.7, icon: [' ### ', '#####', '#####', '#####'] },
  medtruck: { name: 'Sanitätswagen', veh: true, rush: true, heals: 6, info: 'unbewaffnet; heilt Bodentruppen im Umkreis von 6 Feldern (5 LP/s Spielzeit), folgt eigenen Bodentruppen, sucht Verwundete und meidet gegnerische Feuerzonen', cost: 120, bt: 12, dom: 'ground', hp: 140, speed: 1.5, range: 0, dmg: 0, cd: 1, hits: [], r: 0.5, top: 0.6, icon: [' ### ', '##+##', '#####'] },
  lcraft: { name: 'Landungsboot', rush: true, carry: 'soldier', crew: 2, info: 'schnelles Boot mit einem Infanterietrupp an Bord: setzt ihn an der feindlichen Küste ab, zählt beim Einnehmen von Bohrinseln doppelt; leichtes MG', cost: 110, bt: 10, dom: 'sea', hp: 140, speed: 2.4, range: 5, dmg: 7, cd: 0.6, hits: ['ground', 'sea'], r: 0.8, top: 0.5, icon: ['#####', '#   #', ' ### '] },
  coastgun: { name: 'Küsten-Raketenstellung', rush: true, info: 'feste Stellung am Ufer: Seezielraketen gegen Schiffe auf große Entfernung, trifft nur Schiffe', cost: 200, bt: 14, building: true, dom: 'ground', hp: 450, speed: 0, range: 16, dmg: 60, cd: 3.5, hits: ['sea'], r: 0.75, top: 0.8, icon: ['  #  ', ' ### ', '#####'] },
  heli: { name: 'Kampfhubschrauber', rush: true, hover: true, alt: 2.6, info: 'fliegt tief und langsam, steht fast über dem Ziel: Raketen gegen Panzer und Schiffe; leichte Beute für Flak und Jets; Tank für etwa 5 Minuten, tankt am Flugplatz', fuel: 150, cost: 160, bt: 14, dom: 'air', hp: 150, speed: 2.2, turn: 4.5, range: 6, dmg: 32, cd: 2.2, hits: ['ground', 'sea'], r: 0.6, top: 0.3, icon: [' ### ', '#####', '  #  '] },
  engtank: { name: 'Pionier-Panzer', veh: true, rush: true, repairs: 3.5, info: 'räumt Minen und Panzersperren, repariert Fahrzeuge in der Nähe; auf Inselkarten baut er selbst eine Brücke über den Meeresarm zur Front; schwaches MG', cost: 200, bt: 16, dom: 'ground', hp: 260, speed: 1.3, range: 4, dmg: 8, cd: 0.8, hits: ['ground'], r: 0.6, top: 0.6, icon: ['#### ', '#####', '#####'] },
  pioneer: { name: 'Pionier', veh: true, pion: true, info: 'gepanzerter Pionier-Jeep ohne Waffe: repariert Fahrzeuge und Gebäude in der Nähe, räumt Wracks (Öl zurück), fällt Wald, baut Brücken, Kanäle, Minen und Panzersperren', cost: 100, bt: 12, dom: 'ground', hp: 140, speed: 2.0, range: 0, dmg: 0, cd: 1, hits: [], r: 0.5, top: 0.6, icon: ['  ## ', '#####', '#####', ' # # '] },
  destroyer: { name: 'Zerstörer', info: 'Allrounder auf dem Wasser: Kanone gegen Land- und Seeziele, dazu eine Flak gegen Flugzeuge (kurze Reichweite)', aux: { key: 'dflak', range: 8, dmg: 11, cd: 1.0, hits: ['air'] }, cost: 180, bt: 20, dom: 'sea', hp: 300, speed: 1.4, range: 10, dmg: 29, cd: 2.4, hits: ['ground', 'sea'], r: 1.4, top: 0.8, icon: [' ##### ', '#######', ' ##### '] },
  carrier: { name: 'Flugzeugträger', info: 'baut und startet Flugzeuge (keine Bomber), selbst wehrlos', cost: 300, bt: 35, dom: 'sea', hp: 500, speed: 0.85, range: 0, dmg: 0, cd: 1, hits: [], r: 2.8, top: 1.1, icon: ['#########', '#########', '#########'] },
  transport: { name: 'Transportschiff', info: 'bringt Truppen und Fahrzeuge übers Wasser: 6 Plätze (Trupp 1, Fahrzeug 2), selbst wehrlos', cost: 140, bt: 16, dom: 'sea', hp: 260, speed: 1.5, range: 0, dmg: 0, cd: 1, hits: [], r: 1.2, top: 0.7, icon: ['  ###  ', '#######', ' ##### '] },
  sub: { name: 'U-Boot', info: 'getaucht fast unsichtbar (Gegner sehen es nur auf 2–3 Felder; Flugzeuge, Schnellboote und Sonarbojen decken es auf), Torpedos: stehende Schiffe sinken fast sicher, große Schiffe (Kreuzer, Träger) brauchen zwei Treffer, fahrende Ziele werden oft verfehlt. 4 Torpedos, Nachschub an der Werft; zerbrechlich. Verrät sich beim Schuss. Tauchfahrt: nicht angreifbar außer durch Seeminen, kann aber nicht schießen und ist langsamer. Gegenspieler: Jets, Schnellboote, Sonarbojen und Seeminen', cost: 280, bt: 24, dom: 'sea', hp: 160, speed: 1.0, range: 10, dmg: 120, cd: 7, hits: ['sea'], r: 0.9, top: 0.35, icon: ['  #  ', ' ### ', '#####'] },
  speedboat: { name: 'Schnellboot', info: 'billig und sehr schnell, schwaches MG mit leichter Flugabwehr (Reichweite 5): Späher, nimmt Bohrinseln und Küstenbohrtürme ein, gut gegen Infanterie und Transporter, chancenlos gegen Zerstörer', cost: 70, bt: 8, dom: 'sea', hp: 90, speed: 2.6, range: 6, rangeAir: 5, dmg: 8, cd: 0.5, hits: ['ground', 'sea', 'air'], r: 0.75, top: 0.5, icon: ['  #  ', '#####', ' ### '] },
  cruiser: { name: 'Kreuzer', info: 'schwere Schiffsgeschütze (Reichweite 12, Splitterschaden) plus Artilleriegeschütz mit sehr großer Reichweite: Bombardierungsziel auf erkundeter Karte markieren, feuert nicht auf nahe Ziele, Splitter treffen auch eigene Einheiten. Langsam und teuer, ohne Flugabwehr', cost: 320, bt: 30, dom: 'sea', hp: 420, speed: 0.95, range: 12, dmg: 55, cd: 3.4, shell: { range: 20, minRange: 9, dmg: 240, cd: 9 }, hits: ['ground', 'sea'], r: 1.9, top: 1.0, icon: ['  ###  ', '#######', '#######', ' ##### '] },
  salvage: { name: 'Bergungsschiff', pion: true, info: 'unbewaffnet: räumt Schiffswracks in Küstennähe (Öl zurück), legt Seeminen und räumt gegnerische, repariert Schiffe und Gebäude in der Nähe', cost: 150, bt: 16, dom: 'sea', hp: 220, speed: 1.2, range: 0, dmg: 0, cd: 1, hits: [], r: 1.3, top: 0.9, icon: ['  ##   ', '#######', ' ##### '] },
  // Aufklärungsdrohne: unbewaffnet, fliegt sehr hoch (alt), Flak erreicht sie nur auf kurze Entfernung und trifft selten (high, siehe HIGH_* in game.js)
  drone: { name: 'Aufklärungsdrohne', recon: true, high: true, alt: 11, info: 'unbewaffnet, fliegt sehr hoch und sieht sehr weit (Sicht 16): ideal zum Patrouillieren und Erkunden. Flak erreicht sie nur auf kurze Entfernung und trifft selten. Tank für etwa 3 min, tankt im Hangar; auf Gegner gerichtet beschattet sie das Ziel', fuel: 180, cost: 240, bt: 22, dom: 'air', hp: 140, speed: 2.4, range: 0, dmg: 0, cd: 1, hits: [], r: 0.75, top: 0.3, icon: ['   #   ', '#######', '   #   ', '  ###  '] },
  plane: { name: 'Jagdbomber', info: 'Erdkampf: stark gegen Panzer und Schiffe, schwach gegen Flak-Wagen, kann keine Flugzeuge angreifen; Tank für etwa 60 s Flug, tankt im Hangar', fuel: 60, cost: 120, bt: 12, dom: 'air', hp: 120, speed: 4.2, range: 6, dmg: 15, cd: 1.0, hits: ['ground', 'sea'], r: 0.6, top: 0.3, icon: ['  #  ', ' ### ', '#####', '  #  '] },
  fighter: { name: 'Jet', info: 'Abfangjäger: sehr schnell, jagt nur Flugzeuge mit Lenkraketen – Bomber und Drohnen trifft er sicher, wendige Jagdbomber und Jets seltener, dafür wiegt jeder Treffer schwer; keine Boden- oder Seeziele; Tank für etwa 50 s Flug, tankt im Hangar', fuel: 50, cost: 150, bt: 14, dom: 'air', hp: 110, speed: 6.5, turn: 3.6, range: 6, dmg: 40, cd: 2.2, hits: ['air'], r: 0.55, top: 0.3, icon: ['  #  ', ' ### ', '# # #', '  #  '] },
  bomber: { name: 'Bomber', high: true, alt: 10, bombs: 2, info: 'fliegt hoch und langsam, wirft 2 schwere Bomben (hoher Schaden mit Splittern, aber ungenauer) und kehrt danach zum Nachladen um. Flak erreicht ihn nur auf kurze Entfernung und trifft seltener, für Jets ist er leichte Beute; Tank für etwa 2,5 min', fuel: 150, cost: 300, bt: 26, dom: 'air', hp: 280, speed: 1.5, range: 3, dmg: 150, cd: 3, hits: ['ground', 'sea'], r: 0.95, top: 0.3, icon: ['  ###  ', '#######', ' # # # ', '  ###  '] },
  hq: { name: 'Hauptquartier', info: 'bildet Infanterie aus, baut Gebäude; schwere Verteidigungskanone und starke Flak, beide mit großer Reichweite', aux: { key: 'hqflak', range: 9, dmg: 24, cd: 1.0, hits: ['air'] }, cost: 0, bt: 1, building: true, dom: 'ground', hp: 600, speed: 0, range: 9, dmg: 50, cd: 3.4, hits: ['ground', 'sea'], r: 1.4, top: 2, icon: ['#######', '#     #', '# ### #', '# ### #', '# ### #', '#     #', '#######'] },
  factory: { name: 'Panzerfabrik', info: 'baut Panzer, Flak-Wagen, Artillerie und Pioniere', cost: 200, bt: 20, building: true, dom: 'ground', hp: 450, speed: 0, range: 0, dmg: 0, cd: 1, hits: [], r: 1.3, top: 1.4, icon: ['#######', '## # ##', '#######', '#######'] },
  outpost: { name: 'Außenposten', info: 'erweitert den Baubereich, bildet Infanterie aus; an fremden Küsten in Reichweite eines eigenen Transportschiffs baubar', cost: 150, bt: 15, building: true, dom: 'ground', hp: 300, speed: 0, range: 0, dmg: 0, cd: 1, hits: [], r: 1.0, top: 1.6, icon: ['  #  ', ' ### ', '#####', '#####'] },
  supplypost: { name: 'Nachschubstützpunkt', info: 'Gebäude: liefert nach Fertigstellung alle Bodeneinheiten, solange der zugehörige eigene Land-Bohrturm gehalten wird', cost: 220, bt: 10, building: true, rush: true, dom: 'ground', hp: 500, speed: 0, range: 0, dmg: 0, cd: 1, hits: [], r: 1.0, top: 1.6, icon: ['#####', '## ##', '#####'] },
  bunker: { name: 'Bunker', info: 'MG-Stellung, nur im Baubereich; stark gegen Infanterie. Ausbau zur Kanonen- oder Flak-Stellung möglich', cost: 150, bt: 15, building: true, dom: 'ground', hp: 500, speed: 0, range: 7, dmg: 14, cd: 1.0, hits: ['ground'], r: 0.75, top: 0.7, icon: [' ### ', '#####', '#####'] },
  cannon: { name: 'Kanonen-Stellung', info: 'ausgebauter Bunker; stark gegen Panzer und Schiffe, schwach gegen Flugzeuge', cost: 160, bt: 14, building: true, dom: 'ground', hp: 650, speed: 0, range: 8.5, dmg: 51, cd: 3.0, hits: ['ground', 'sea'], r: 0.75, top: 0.8, icon: [' ### ', '#####', '#####'] },
  flak: { name: 'Flak-Stellung', info: 'ausgebauter Bunker; feste Flugabwehr, trifft nur Flugzeuge; Dauerfeuer, nach 30 s (bei 1×) 5 s Nachladen', cost: 110, bt: 12, building: true, dom: 'ground', hp: 350, speed: 0, range: 9, dmg: 4.9, cd: 0.3, mag: { fire: 15, reload: 2.5 }, hits: ['air'], r: 0.75, top: 0.8, icon: ['# # #', ' # # ', '#####', '#####'] },
  airfield: { name: 'Flugplatz', info: 'baut Flugzeuge an Land', cost: 220, bt: 22, building: true, dom: 'ground', hp: 400, speed: 0, range: 0, dmg: 0, cd: 1, hits: [], r: 1.3, top: 1.2, icon: ['#     #', '#######', '#     #'] },
  yard: { name: 'Werft', info: 'an der Küste, baut Kriegsschiffe, Transporter, Bergungsschiffe und Flugzeugträger', cost: 250, bt: 25, building: true, dom: 'ground', hp: 450, speed: 0, range: 0, dmg: 0, cd: 1, hits: [], r: 1.3, top: 1.9, icon: ['   #   ', '  ###  ', '#######', ' ##### '] }
};

export const PRODUCE = { hq: ['soldier'], outpost: ['soldier'], factory: ['tank', 'aa', 'arty', 'pioneer'], airfield: ['plane', 'fighter', 'bomber', 'drone'], yard: ['destroyer', 'speedboat', 'sub', 'cruiser', 'transport', 'salvage', 'carrier'], carrier: ['plane', 'fighter', 'drone'] };
export const BUILD = { hq: ['factory', 'airfield', 'yard', 'outpost', 'bunker'], outpost: ['factory', 'airfield', 'yard', 'outpost', 'bunker'] };
// Ausbau: Bunker -> Kanonen- oder Flak-Stellung (Kosten und Zeit stehen beim Zieltyp)
export const UPGRADE = { bunker: ['cannon', 'flak'] };

// Unterhalt in Öl pro Sekunde (fertige, aktive Einheiten und Gebäude)
// Nachschub: sup = Vorrat, move = Verbrauch pro Sekunde Fahrt, shot = Verbrauch pro Schuss; leer = langsam und seltenes Feuer
// Grund-Trefferchance je Schütze; Zu-/Abschläge (Entfernung, Bewegung, Größe, Höhe, Deckung) in game.js (hitChance)
export const ACC = { sniper: 0.9, ifv: 0.8, arty: 0.6, hq: 0.75, hqflak: 0.72, tank: 0.75, cannon: 0.75, destroyer: 0.7, soldier: 0.85, bunker: 0.85, plane: 0.85, fighter: 0.6, bomber: 0.5, aa: 0.72, flak: 0.7, dflak: 0.7, speedboat: 0.75, cruiser: 0.65, sub: 0.9, sam: 0.6, atinf: 0.7, mrls: 0.6, lcraft: 0.75, coastgun: 0.7, heli: 0.7, engtank: 0.8 };
export const SUPPLY = { arty: { sup: 60, move: 0.4, shot: 4 }, tank: { sup: 100, move: 0.6, shot: 5 }, aa: { sup: 100, move: 0.6, shot: 2 }, destroyer: { sup: 300, move: 1, shot: 3 }, speedboat: { sup: 200, move: 1, shot: 0.5 }, cruiser: { sup: 300, move: 1, shot: 4 }, sub: { sup: 300, move: 0.5, shot: 75 }, salvage: { sup: 300, move: 1, shot: 0 }, carrier: { sup: 300, move: 1, shot: 0 }, transport: { sup: 300, move: 1, shot: 0 } };
export const UPKEEP = { pioneer: 0.2, arty: 0.5, soldier: 0.1, tank: 0.3, aa: 0.3, plane: 0.5, fighter: 0.5, bomber: 0.9, drone: 0.6, transport: 0.3, destroyer: 0.6, speedboat: 0.25, sub: 0.7, cruiser: 0.9, salvage: 0.3, carrier: 1.0, hq: 0, outpost: 0.2, factory: 0.4, airfield: 0.4, yard: 0.5, bunker: 0.15, cannon: 0.3, flak: 0.3 };
// Reihenfolge beim Ölmangel: kleinere Stufe wird zuerst stillgelegt; nicht aufgeführte Typen (Infanterie, HQ, Außenposten) nie
export const STARVE = { pioneer: 3, arty: 3, yard: 0, airfield: 0, factory: 0, carrier: 1, destroyer: 1, speedboat: 1, sub: 1, cruiser: 1, salvage: 1, transport: 1, plane: 2, fighter: 2, bomber: 2, drone: 2, tank: 3, aa: 3, cannon: 4, flak: 4, bunker: 4 };

export const CARGO = 6, SLOT = { soldier: 1, sniper: 1, tank: 2, ifv: 2, aa: 2, arty: 2, pioneer: 2 };

export const ZONE = 10, REACH = 16;

export const DMG_SCALE = 0.4;

// Infanterie: Gewehre kratzen Panzerung kaum an (tank/engtank 0,08, ifv 0,25, Schiffe 0,15 seit v352); der Flak-Wagen ist ungepanzert (seit v353) – Infanterie und Panzer schlagen ihn
export const MULT = {
  sniper: { soldier: 1.5, atinf: 1.5, sniper: 1.5 },
  soldier: { ifv: 0.25, engtank: 0.08, atinf: 1.2, sam: 1.6, mrls: 1.4, medtruck: 1.4, aa: 1.7, soldier: 1, tank: 0.08, destroyer: 0.15, carrier: 0.15, hq: 0.6, factory: 0.6, yard: 0.6, airfield: 0.6, bunker: 0.3, flak: 1.0, outpost: 0.6 },
  tank: { sniper: 2.4, ifv: 1.6, lcraft: 1.2, coastgun: 1.2, atinf: 1.8, sam: 1.5, mrls: 1.5, medtruck: 1.5, soldier: 2.4, aa: 2.0, tank: 1, destroyer: 0.8, carrier: 0.8, transport: 0.9, hq: 1.5, factory: 1.5, yard: 1.5, airfield: 1.5, bunker: 1.2, flak: 1.5, outpost: 1.5 },
  ifv: { sniper: 2.8, soldier: 2.8, atinf: 2.5, aa: 1.4, sam: 1.4, medtruck: 1.4, mrls: 1.4, pioneer: 1.4, ifv: 1, engtank: 0.6, tank: 0.4, hq: 0.5, factory: 0.5, yard: 0.5, airfield: 0.5, bunker: 0.5, cannon: 0.5, flak: 0.5, outpost: 0.5, supplypost: 0.5, coastgun: 0.5 },
  aa: { ifv: 0.4, heli: 2.2, atinf: 0.5, sam: 0.5, mrls: 0.5, medtruck: 0.5, plane: 2.0, fighter: 1.7, bomber: 1.4, drone: 1.0, soldier: 0.4, tank: 0.4, aa: 0.5, destroyer: 0.3, carrier: 0.3, hq: 0.3, factory: 0.3, yard: 0.3, airfield: 0.3, bunker: 0.2, flak: 0.3, outpost: 0.3 },
  plane: { ifv: 2.2, atinf: 0.6, sam: 1.4, mrls: 2.2, medtruck: 2.2, tank: 2.4, aa: 0.6, destroyer: 2.0, cruiser: 1.6, carrier: 1.8, transport: 1.8, soldier: 0.6, hq: 1.2, factory: 1.2, yard: 1.2, airfield: 1.2, bunker: 1.3, flak: 0.5, outpost: 1.2 },
  destroyer: { lcraft: 1.6, plane: 1.1, fighter: 0.9, bomber: 0.8, drone: 0.6, tank: 1.1, soldier: 1.1, aa: 1.1, destroyer: 1, carrier: 1, hq: 1, factory: 1, yard: 1, airfield: 1 },
  bunker: { soldier: 1.8, aa: 1.2, tank: 0.45, destroyer: 0.4, carrier: 0.4 },
  cannon: { tank: 1.8, soldier: 0.7, aa: 1.4, destroyer: 1.2, carrier: 1.2, transport: 1.4 },
  arty: { sniper: 1.7, atinf: 1.7, sam: 1.3, mrls: 1.3, medtruck: 1.3, soldier: 1.7, tank: 1.1, aa: 1.3, destroyer: 0.9, carrier: 0.9, transport: 1.2, hq: 1.0, factory: 1.3, yard: 1.3, airfield: 1.3, bunker: 1.0, cannon: 1.0, flak: 1.2, outpost: 1.3 },
  hq: { tank: 1.25, soldier: 1.2, aa: 1.2, destroyer: 1.1, carrier: 1.1, transport: 1.25 },
  flak: { heli: 2.4, plane: 2.2, fighter: 1.9, bomber: 1.5, drone: 1.0 },
  hqflak: { plane: 2.0, fighter: 1.7, bomber: 1.4, drone: 1.0 },
  dflak: { plane: 2.0, fighter: 1.7, bomber: 1.4, drone: 1.0 },
  fighter: { heli: 2.6, bomber: 3.6, plane: 2.2, drone: 2.4, fighter: 1.6, soldier: 0.3, tank: 0.4, aa: 0.35, arty: 0.6, pioneer: 0.5, destroyer: 0.35, carrier: 0.3, transport: 0.5, speedboat: 0.6, sub: 0.4, cruiser: 0.3, salvage: 0.5, hq: 0.25, factory: 0.25, yard: 0.25, airfield: 0.25, outpost: 0.25, bunker: 0.25, cannon: 0.25, flak: 0.25 },
  sam: { heli: 1.8, bomber: 3.0, plane: 2.0, fighter: 1.6, drone: 2.2 },
  atinf: { ifv: 3.0, tank: 3.2, aa: 2.6, sam: 2.4, arty: 2.2, mrls: 2.2, medtruck: 2.2, pioneer: 2.0, soldier: 0.4, atinf: 0.5, destroyer: 1.0, speedboat: 1.2, transport: 1.2, bunker: 1.3, cannon: 1.1, flak: 1.4, hq: 1.0, factory: 1.0, yard: 1.0, airfield: 1.0, outpost: 1.0 },
  mrls: { sniper: 2.0, soldier: 2.0, atinf: 2.0, aa: 1.3, sam: 1.3, tank: 0.8, arty: 1.3, mrls: 1.3, medtruck: 1.3, bunker: 1.4, flak: 1.4, cannon: 1.2, destroyer: 0.7, speedboat: 1.2, transport: 1.0, hq: 1.0, yard: 1.2, airfield: 1.2, outpost: 1.2 },
  lcraft: { soldier: 1.6, atinf: 1.6, speedboat: 1, lcraft: 1, transport: 1.4, tank: 0.4, destroyer: 0.4, cruiser: 0.3 },
  coastgun: { speedboat: 2.0, lcraft: 2.0, transport: 2.0, destroyer: 1.8, sub: 1.4, cruiser: 1.6, carrier: 1.6 },
  heli: { ifv: 2.2, tank: 2.4, aa: 0.8, sam: 2.4, mrls: 2.2, arty: 2.2, medtruck: 2.2, soldier: 0.7, atinf: 0.7, destroyer: 1.6, speedboat: 1.6, lcraft: 1.6, transport: 1.6, cruiser: 1.2, bunker: 1.0, cannon: 0.8, coastgun: 1.0, flak: 0.5 },
  bomber: { hq: 1.3, factory: 2.0, yard: 2.0, airfield: 2.0, outpost: 2.0, bunker: 1.6, cannon: 1.6, flak: 1.4, tank: 1.5, aa: 1.3, arty: 1.6, pioneer: 1.2, soldier: 0.6, destroyer: 1.6, cruiser: 1.4, carrier: 1.8, transport: 1.8, salvage: 1.5, speedboat: 0.6, sub: 1.2 },
  speedboat: { plane: 0.6, fighter: 0.4, bomber: 0.35, drone: 0.35, heli: 0.6, lcraft: 1.2, soldier: 1.8, transport: 1.5, tank: 0.5, aa: 0.6, destroyer: 0.4, carrier: 0.4, speedboat: 1, cruiser: 0.3, hq: 0.4, factory: 0.4, yard: 0.4, airfield: 0.4, bunker: 0.3, flak: 0.4, outpost: 0.5 },
  cruiser: { soldier: 1.5, tank: 1.2, aa: 1.3, destroyer: 1.1, carrier: 1.1, transport: 1.2, speedboat: 1.4, cruiser: 1, hq: 1.2, factory: 1.3, yard: 1.3, airfield: 1.3, bunker: 1.2, cannon: 1.1, flak: 1.3, outpost: 1.3 }
};

export const MAP_NAMES = { continents: 'Kontinente', islands: 'Inseln', pangaea: 'Pangäa', mountains: 'Gebirge', front: 'Front' };

// Projektile je Einheit: kind = Form, count = Geschosse pro Schuss (nur Optik, Schaden bleibt ein Treffer), stagger = Abstand in s,
// speed = Flugtempo, arc = Bogenhöhe, trail = Spur (streak/smoke), impact = Einschlag (dust/spark/air/blast)
export const SHOT = {
  sniper: { size: 0.05, len: 0.55, color: '#fff2ad', speed: 45, arc: 0, count: 1, flash: 0.26, trail: 'streak', impact: 'spark', boom: 0.12 },
  ifv: { size: 0.065, len: 0.34, color: '#ffa94d', speed: 36, arc: 0, count: 2, stagger: 0.09, spread: 0.12, flash: 0.24, trail: 'streak', impact: 'spark', boom: 0.16 },
  tank: { size: 0.16, len: 0.38, color: '#ffd28a', speed: 21, arc: 0, count: 1, flash: 0.55, trail: 'streak', impact: 'dust', boom: 0.34 },
  soldier: { size: 0.05, len: 0.3, color: '#fff7b0', speed: 34, arc: 0, count: 3, stagger: 0.07, spread: 0.18, flash: 0.16, impact: 'spark', boom: 0.12 },
  aa: { size: 0.07, len: 0.36, color: '#ffa94d', speed: 30, arc: 0, count: 2, stagger: 0.1, spread: 0.22, flash: 0.28, trail: 'streak', impact: 'air', boom: 0.22 },
  flak: { size: 0.07, len: 0.36, color: '#ffa94d', speed: 30, arc: 0, count: 2, stagger: 0.1, spread: 0.22, flash: 0.3, trail: 'streak', impact: 'air', boom: 0.22 },
  hq: { size: 0.19, len: 0.42, color: '#ffd28a', speed: 20, arc: 0.4, count: 1, flash: 0.75, trail: 'smoke', impact: 'blast', boom: 0.45, splash: 1.6 },
  arty: { size: 0.2, len: 0.4, color: '#ffd28a', speed: 13, arc: 7, count: 1, flash: 0.9, trail: 'smoke', impact: 'blast', boom: 0.8, splash: 2.4 },
  cannon: { size: 0.15, len: 0.36, color: '#ffd28a', speed: 22, arc: 0, count: 1, flash: 0.6, trail: 'streak', impact: 'dust', boom: 0.34, splash: 1.2 },
  hqflak: { size: 0.08, len: 0.4, color: '#ffa94d', speed: 32, arc: 0, count: 4, stagger: 0.1, spread: 0.22, flash: 0.32, trail: 'streak', impact: 'air', boom: 0.26 },
  bunker: { size: 0.05, len: 0.3, color: '#ffe566', speed: 36, arc: 0, count: 6, stagger: 0.075, spread: 0.25, flash: 0.2, impact: 'spark', boom: 0.12 },
  dflak: { size: 0.07, len: 0.36, color: '#ffa94d', speed: 30, arc: 0, count: 3, stagger: 0.1, spread: 0.2, flash: 0.26, trail: 'streak', impact: 'air', boom: 0.2 },
  sub: { size: 0.07, len: 0.55, color: '#e8fbff', speed: 6, arc: 0, count: 1, flash: 0, trail: 'smoke', impact: 'blast', boom: 0.8 },
  speedboat: { size: 0.05, len: 0.3, color: '#fff7b0', speed: 34, arc: 0, count: 3, stagger: 0.06, spread: 0.2, flash: 0.16, impact: 'spark', boom: 0.12 },
  cruiser: { size: 0.3, len: 0.4, color: '#ffe9b0', speed: 15, arc: 2.2, count: 1, flash: 1.0, trail: 'smoke', impact: 'blast', boom: 0.7, splash: 1.5 },
  destroyer: { size: 0.24, len: 0.34, color: '#ffe9b0', speed: 13, arc: 1.6, count: 1, flash: 0.8, trail: 'smoke', impact: 'blast', boom: 0.5 },
  plane: { size: 0.05, len: 0.32, color: '#fff2a0', speed: 42, arc: 0, count: 8, stagger: 0.042, spread: 0.3, flash: 0.14, impact: 'spark', boom: 0.12 },
  fighter: { size: 0.07, len: 0.34, color: '#eef3fa', speed: 12, arc: 0, count: 1, flash: 0.25, trail: 'smoke', impact: 'air', boom: 0.42, missBoom: 0.22, wiggle: 0.9 }, // Lenkrakete: langsam, Rauchspur, Bogen; daneben = kleine Explosion
  sam: { size: 0.08, len: 0.38, color: '#eef3fa', speed: 15, arc: 1.6, count: 1, flash: 0.35, trail: 'smoke', impact: 'air', boom: 0.45, missBoom: 0.25, wiggle: 0.5 },
  atinf: { size: 0.07, len: 0.3, color: '#ffd28a', speed: 16, arc: 0.3, count: 1, flash: 0.3, trail: 'smoke', impact: 'dust', boom: 0.3 },
  mrls: { size: 0.1, len: 0.34, color: '#ffd28a', speed: 15, arc: 4, count: 1, flash: 0.5, trail: 'smoke', impact: 'blast', boom: 0.45, splash: 1.6 },
  lcraft: { size: 0.05, len: 0.3, color: '#fff7b0', speed: 34, arc: 0, count: 3, stagger: 0.06, spread: 0.2, flash: 0.16, impact: 'spark', boom: 0.12 },
  coastgun: { size: 0.1, len: 0.42, color: '#eef3fa', speed: 14, arc: 1.2, count: 1, flash: 0.45, trail: 'smoke', impact: 'blast', boom: 0.55, missBoom: 0.3, wiggle: 0.3 },
  heli: { size: 0.06, len: 0.28, color: '#ffd28a', speed: 18, arc: 0, count: 2, stagger: 0.18, spread: 0.15, flash: 0.3, trail: 'smoke', impact: 'dust', boom: 0.32 },
  engtank: { size: 0.05, len: 0.3, color: '#fff7b0', speed: 34, arc: 0, count: 3, stagger: 0.07, spread: 0.18, flash: 0.16, impact: 'spark', boom: 0.12 },
  bomber: { size: 0.2, len: 0.32, color: '#3a3d42', speed: 5.5, bombDrop: true, arc: 0, count: 1, flash: 0, trail: 'smoke', impact: 'blast', boom: 1.1, splash: 1.8 }
};


// Pionier: Kosten, Grenzen und Arbeitszeiten (s)
export const PION = { repair: 0.03, repairR: 3.2, clearT: 4, clearRefund: 0.25, cutT: 3, cutWood: 3, mineCost: 25, mineMax: Infinity, seaMineMax: Infinity, seaMineCost: 25, buoyMax: 6, buoyCost: 20, buoyHp: 40, buoyHit: 8, buoyR: 8, mineT: 3, mineDmg: 130, trapCost: 30, trapMax: 20, trapT: 4,
  bridgeCost: 40, bridgeT: 5, bridgeMax: 8, canalCost: 50, canalT: 8, canalMax: 6, clearance: 1.2, bridgeHp: 400 };

// ---------- Kartenmodus „Frontlinie“ ----------
// Jede Karte bringt Einheiten an die eigene Basis (Flugzeuge in den Hangar). units = [[Typ, Anzahl]]
// Gleichzeitig lebende Rush-Einheiten je Team; Nachschubstützpunkt ist eine aktive Stellung.
export const RUSH_ACTIVE_LIMITS = { carrier: 1, cruiser: 1, bomber: 2, supplypost: 1 };
export const CARDS = {
  inf: { rarity: 'common', name: 'Infanterie', units: [['soldier', 3]], info: 'stark gegen Flak-Wagen, schwach gegen Panzer' },
  tank: { rarity: 'common', name: 'Panzer', units: [['tank', 2]], info: 'stark gegen Infanterie, schwach gegen Jagdbomber' },
  aa: { rarity: 'common', name: 'Flak-Wagen', units: [['aa', 2]], info: 'ungepanzerte Flak: stark gegen Flugzeuge, wehrlos gegen Bodentruppen' },
  jabo: { rarity: 'common', name: 'Jagdbomber', units: [['plane', 2]], info: 'stark gegen Panzer, schwach gegen Flak' },
  // freischaltbar in der Karriere (Reihenfolge = Reihenfolge, in der auch die KI sie bekommt)
  jet: { rarity: 'rare', name: 'Jets', units: [['fighter', 2]], info: 'jagen nur Flugzeuge, keine Boden- oder Seeziele' },
  arty: { rarity: 'rare', name: 'Artillerie', units: [['arty', 1]], info: 'beschießt von weit hinten, verwundbar im Nahkampf' },
  elite: { rarity: 'epic', name: 'Sturmtrupp', units: [['soldier', 5]], alt: 'inf', slow: 1.3, info: 'fünf Infanterietrupps; nächste Hand braucht 30 % länger' },
  bunker: { rarity: 'common', name: 'Bunker', build: 'bunker', info: 'Stellung am vordersten eigenen Bohrturm' },
  supplypost: { rarity: 'legendary', name: 'Nachschubstützpunkt', build: 'supplypost', info: 'Bodeneinheiten erscheinen am vorgeschobenen Stützpunkt', desc: 'Gebäude: innerhalb von 7 Feldern um einen eigenen Land-Bohrturm platzieren. Nach 10 Spielsekunden Bauzeit kommen alle Bodeneinheiten dort an. Wird der Bohrturm verloren, erscheint Nachschub wieder am HQ. Ein neuer Stützpunkt ersetzt den alten erst nach dem Bau.' },
  heavy: { rarity: 'epic', name: 'Panzerverband', units: [['tank', 4]], alt: 'tank', slow: 1.5, info: 'vier Panzer; nächste Hand braucht 50 % länger' },
  bomber: { rarity: 'epic', name: 'Bomber', units: [['bomber', 1]], info: 'zwei schwere Bomben auf Stellungen und Panzer' },
  flakpos: { rarity: 'common', name: 'Flak-Stellung', build: 'flak', info: 'Flugabwehr am vordersten eigenen Bohrturm' },
  drone: { rarity: 'rare', name: 'Drohne', units: [['drone', 1]], info: 'deckt die Front auf, unbewaffnet' },
  cannon: { rarity: 'rare', name: 'Kanonen-Stellung', build: 'cannon', info: 'schwere Stellung gegen Panzer' },
  sam: { rarity: 'epic', name: 'Raketen-Flak', units: [['sam', 1]], info: 'Lenkraketen gegen Flugzeuge auf große Entfernung' },
  ifv: { rarity: 'common', name: 'Schützenpanzer', units: [['ifv', 2]], info: 'Schnellfeuer gegen Infanterie und leichte Fahrzeuge' },
  sniper: { rarity: 'rare', name: 'Heckenschütze', units: [['sniper', 1]], info: 'Fernkampf gegen Infanterie; bleibt in Deckung hinter der Front' },
  atinf: { rarity: 'common', name: 'Panzerjäger', units: [['atinf', 2]], info: 'Panzerfäuste: stark gegen Panzer, schwach gegen Infanterie' },
  mrls: { rarity: 'epic', name: 'Raketenwerfer', units: [['mrls', 1]], info: 'Raketensalve auf eine Fläche, lange Nachladezeit' },
  medtruck: { rarity: 'rare', name: 'Sanitätswagen', units: [['medtruck', 1]], info: 'heilt Bodentruppen im Umkreis von 6 Feldern (5 LP/s Spielzeit), unbewaffnet' },
  lcraft: { rarity: 'rare', name: 'Landungsboot', units: [['lcraft', 1]], info: 'bringt Infanterie an die feindliche Küste, nimmt Bohrinseln schneller' },
  coastgun: { rarity: 'rare', name: 'Küsten-Raketenstellung', build: 'coastgun', info: 'Seezielraketen am eigenen Ufer' },
  heli: { rarity: 'rare', name: 'Kampf\u00adhub\u00adschrauber', units: [['heli', 1]], info: 'tief und langsam, Raketen gegen Panzer und Schiffe' },
  engtank: { rarity: 'epic', name: 'Pionier-Panzer', units: [['engtank', 1]], info: 'räumt Minen und Sperren, repariert Fahrzeuge; baut Brücken' },
  airdrop: { rarity: 'epic', name: 'Luftlandung', op: 'airdrop', aim: 'point', drop: ['soldier', 'atinf'], info: 'Infanterie und Panzerjäger per Fallschirm', desc: 'Einsatz mit Ziel: Tippe einen Punkt auf Land an. Kurz danach landen dort ein Infanterie- und ein Panzerjägertrupp – auch hinter der Front oder auf einer anderen Insel. Ohne Ziel landen sie beim automatisch gewählten Landepunkt.' },
  tankdrop: { rarity: 'rare', name: 'Panzerabwurf', op: 'tankdrop', aim: 'point', drop: ['tank'], info: 'ein Panzer per Fallschirm', desc: 'Einsatz: Ein Panzer landet auf einer erkundeten freien Landefläche. Auch auf einer anderen Insel möglich. Bei fehlendem Platz wird die Armee geheilt.' },
  airassault: { rarity: 'rare', name: 'Luftsturmtrupp', op: 'airassault', aim: 'point', drop: ['soldier'], info: 'ein Infanterietrupp aus der Luft', desc: 'Einsatz: Ein Infanterietrupp landet am gewählten erkundeten Landepunkt. Bei fehlendem Platz wird die Armee geheilt.' },
  aadrop: { rarity: 'rare', name: 'Flak-Nachschub', op: 'aadrop', aim: 'point', drop: ['aa'], info: 'ein Flak-Wagen per Fallschirm', desc: 'Einsatz: Ein Flak-Wagen wird auf einer erkundeten freien Landefläche abgesetzt. Bei fehlendem Platz wird die Armee geheilt.' },
  airbridge: { rarity: 'legendary', name: 'Luftbrücke', op: 'airbridge', aim: 'point', drop: ['tank', 'aa', 'soldier'], slow: 1.6, info: 'Panzer, Flak und Infanterie; längere Wartezeit', desc: 'Einsatz: Ein Panzer, ein Flak-Wagen und ein Infanterietrupp landen gemeinsam auf erkundetem Land. Die nächste Hand braucht 60 % länger (vor Aufholbonus). Bei fehlendem Platz wird die Armee geheilt.' },
  heal: { rarity: 'legendary', name: 'Feldlazarett', heal: true, info: 'heilt alle eigenen mobilen Einheiten' , desc: 'Sofort: Alle eigenen mobilen Einheiten werden vollständig geheilt. Gebäude bleiben unverändert.' },
  // Schiffe (kommen an der eigenen Werft ins Wasser; nur in der Hand, wenn es eine Werft gibt)
  boats: { rarity: 'common', name: 'Schnellboote', units: [['speedboat', 2]], info: 'erobern Bohrinseln und Küstenbohrtürme; leichte Flugabwehr' },
  destroyer: { rarity: 'rare', name: 'Zerstörer', units: [['destroyer', 1]], info: 'Kanone und Flugabwehr' },
  sub: { rarity: 'rare', name: 'U-Boot', units: [['sub', 1]], info: 'versenkt Schiffe, taucht von selbst ab' },
  cruiser: { rarity: 'epic', max: 1, name: 'Kreuzer', units: [['cruiser', 1]], info: 'rückt zur Front vor und beschießt Gegner mit Kanone und Fernartillerie' },
  carrier: { rarity: 'legendary', name: 'Flugzeug\u00adträger', units: [['carrier', 1]], info: 'schwimmender Flugplatz nahe der Front: Flieger tanken dort, er hält Abstand zum Feind' },
  // Befehlskarten: Haltung (gilt bis zur nächsten Haltung) bzw. Einsatz (einmalig). Höchstens eine je Hand.
  gather: { rarity: 'common', name: 'Sammeln', stance: 'gather', icon: 'outpost', info: 'Auftrag: Truppen sammeln sich am gewählten Punkt' , desc: 'Auftrag (seit v367 kein Haltungsknopf mehr): Gelände oder eigenen Turm antippen und „Sammeln hier“ wählen. Die gewählte Gattung zieht dorthin und wartet, bis du eine Haltung wählst. Neue Einheiten stoßen dazu; Gegner werden nur kurz in der Nähe verfolgt. Gut, um einen großen Angriff vorzubereiten.' },
  assault: { rarity: 'common', name: 'Großangriff', stance: 'assault', icon: 'tank', info: 'Auftrag: alle zusammen auf das gegnerische HQ' , desc: 'Auftrag (seit v367 kein Haltungsknopf mehr): gegnerisches HQ antippen und „Großangriff“ wählen. Die gewählte Gattung zieht gemeinsam los, wer vorauseilt, wartet auf die Nachzügler. Am besten nach „Sammeln hier“.' },
  hold: { rarity: 'common', name: 'Halten', stance: 'hold', icon: 'bunker', info: 'breite Verteidigungsfront; schneller eingraben' , desc: 'Haltung: Truppen sichern ihre Front, Nachzügler verteilen sich auf freie Verteidigungsplätze. Keine Gegnerverfolgung am Boden oder auf See. Bodentruppen graben sich nach 2 statt 5 Spielsekunden ein: 30 % weniger Schaden, Gegner treffen 25 statt 15 Prozentpunkte seltener. Unterstützung bleibt hinten; Flak weicht weiterhin Kontern aus.' },
  retreat: { rarity: 'common', name: 'Rückzug', stance: 'retreat', icon: 'hq', info: 'zurück zur Basis und dort heilen' , desc: 'Haltung: Alle ziehen zur Basis zurück, ohne unterwegs zu kämpfen, und heilen dort. Flugzeuge landen, Schiffe fahren zur Werft. Rettet eine angeschlagene Armee, kostet aber die vorderen Türme.' },
  scout: { rarity: 'common', name: 'Erkunden', op: 'scout', icon: 'drone', info: 'Schneller Aufklärungsüberflug über die gesamte Karte' , desc: 'Einsatz: Eine Drohne fliegt von außerhalb der eigenen Kartenseite bis hinter die gegnerische Grenze und deckt mit großem Sichtradius die Karte auf. Kein Treibstoff, keine Landung; danach verschwindet sie.' },
  // Kurzzeit-Befehle: wirken 10 s Spielzeit (bei 1× = 20 s) auf alle eigenen Einheiten
  aim: { rarity: 'common', name: 'Präzision', buff: 'acc', icon: 'arty', info: '20 s: alle treffen deutlich besser' , desc: 'Kurzzeit-Befehl, 20 s (bei 1×): Alle eigenen Einheiten treffen deutlich besser (+25 Prozentpunkte). Die Restzeit steht oben.' },
  reach: { rarity: 'common', name: 'Weitsicht', buff: 'range', icon: 'cannon', info: '20 s: +30 % Reichweite' , desc: 'Kurzzeit-Befehl, 20 s: Alle eigenen Einheiten schießen 30 % weiter und treffen Gegner, bevor diese zurückschießen können.' },
  rush: { rarity: 'common', name: 'Eilmarsch', buff: 'speed', icon: 'speedboat', info: '20 s: Bodentruppen 50 % schneller' , desc: 'Kurzzeit-Befehl, 20 s: Bodentruppen bewegen sich 50 % schneller. Gut für einen Vorstoß oder einen schnellen Rückzug.' },
  armor: { rarity: 'common', name: 'Panzerung', buff: 'armor', icon: 'bunker', info: '20 s: 40 % weniger Schaden' , desc: 'Kurzzeit-Befehl, 20 s: Alle eigenen Einheiten nehmen 40 % weniger Schaden, auch von Splittern und Sperrfeuer.' },
  rapid: { rarity: 'common', name: 'Schnellfeuer', buff: 'rapid', icon: 'aa', info: '20 s: 40 % schneller nachladen' , desc: 'Kurzzeit-Befehl, 20 s: Alle eigenen Einheiten laden 40 % schneller nach.' },
  smoke: { rarity: 'rare', name: 'Nebelwand', op: 'smoke', aim: 'line', info: 'Nebel entlang einer Linie, 40 s: wer drinsteht, wird viel schlechter getroffen' , desc: 'Einsatz mit Ziel: Tippe Anfang und Ende einer Linie (bis 12 Felder). Dort steht 40 s lang (bei 1×) dichter Nebel: Einheiten darin werden um 35 Prozentpunkte schlechter getroffen und treffen selbst schlechter. Gilt für beide Seiten.' },
  trapline: { rarity:'rare',name:'Panzersperren',op:'trapline',aim:'line',info:'Sperrt Fahrzeuge beider Seiten; Infanterie passiert',desc:'Ziehe eine bis 8 Felder lange Linie auf sichtbarem Land. Bis zu 10 Panzersperren. Pioniere und Sprengschaden räumen sie.' },
  minefield: { rarity:'rare',name:'Minenfeld',op:'minefield',aim:'line',info:'Fünf versteckte Landminen',desc:'Ziehe eine Linie auf sichtbarem Land oder tippe eine Stelle an: Die Minen verteilen sich auf die Linie, kurze Linien werden engmaschig. Gegnerische Bodentruppen lösen die Minen aus. Pionierpanzer können sie räumen.' },
  seamines: { rarity:'rare',name:'Seeminenfeld',op:'seamines',aim:'line',info:'Fünf versteckte Seeminen gegen Schiffe und U-Boote',desc:'Ziehe eine Linie im sichtbaren tiefen Wasser (mindestens zwei Felder vom Ufer): Die Minen verteilen sich auf die Linie, kurze Linien werden engmaschig. Seeminen schaden auch getauchten U-Booten; schwere Schiffe überstehen eine einzelne Mine.' },
  napalm: { rarity: 'rare', name: 'Napalm', op: 'napalm', aim: 'line', info: 'Feuerstreifen entlang einer Linie: stark gegen Infanterie, schwach gegen Panzer' , desc: 'Einsatz mit Ziel: Tippe Anfang und Ende einer Linie (bis 12 Felder). Ein Flugzeug legt einen brennenden Streifen, der 14 s lang (bei 1×) gegnerische Bodentruppen darin verbrennt – Infanterie schwer, Fahrzeuge kaum. Der Wald dort brennt ab.' },
  bombrun: { rarity: 'epic', name: 'Luftschlag', op: 'bombrun', aim: 'line', info: 'Bombenreihe entlang einer Linie: stark gegen Panzer und Stellungen' , desc: 'Einsatz mit Ziel: Tippe Anfang und Ende einer Linie (bis 12 Felder). Sieben schwere Bomben schlagen nacheinander entlang der Linie ein – stark gegen Fahrzeuge, Schiffe und Stellungen, Infanterie kann eher ausweichen. Trifft nur Gegner.' },
  medic: { rarity: 'rare', name: 'Sanitäter', buff: 'regen', icon: 'outpost', info: '20 s: alle heilen 4 % pro Sekunde' , desc: 'Kurzzeit-Befehl, 20 s: Alle eigenen Einheiten heilen 4 % ihres Lebens pro Sekunde, auch mitten im Kampf.' },
  barrage: { rarity: 'rare', name: 'Sperrfeuer', op: 'barrage', icon: 'arty', info: 'Salve auf die größte gesehene Feindgruppe' , desc: 'Einsatz: Drei Artillerie-Einschläge auf die größte Gruppe gegnerischer Bodentruppen, die du gerade siehst oder zuletzt gesehen hast.' },
  jam: { rarity: 'rare', name: 'Funkstörung', op: 'jam', icon: 'drone', info: 'die nächste Hand des Gegners kommt 10 s später' , desc: 'Einsatz: Die nächste Hand des Gegners kommt 10 s später. Gut, wenn er gerade auf Nachschub angewiesen ist.' },
  // Kampfgeist (v356, Kennung bleibt 'morale' für alte Spielstände): lohnt sich nur mitten im Gefecht, nicht als Dauerdrücken
  morale: { rarity: 'rare', name: 'Kampfgeist', buff: 'spirit', icon: 'hq', info: '20 s: Abschüsse bringen Siegpunkte, Türme schneller erobert' , desc: 'Kurzzeit-Befehl, 20 s: Jede zerstörte gegnerische Einheit bringt dir 4 Siegpunkte, und deine Truppen erobern Bohrtürme 50 % schneller. Am besten mitten in einer großen Schlacht oder beim Sturm auf einen Turm.' },
};
export const FIELD_CARDS = Object.freeze({trapline:{max:10,spacing:1,length:8},minefield:{max:5,spacing:2,length:8},seamines:{max:5,spacing:2,length:8}});
export const CARD_START = ['inf', 'tank', 'aa', 'jabo', 'boats', 'gather', 'assault', 'hold', 'retreat', 'aim']; // Startdeck: Schere-Stein-Papier, Schnellboote für die Bohrinseln, Sammeln/Großangriff, alle drei Haltungen (seit v368), Präzision
export const CARD_UNLOCKS = ['atinf', 'ifv', 'sniper', 'napalm', 'sam', 'lcraft', 'medtruck', 'coastgun', 'bombrun', 'heli', 'engtank', 'trapline', 'minefield', 'seamines', 'airdrop', 'tankdrop', 'airassault', 'aadrop', 'airbridge', 'mrls', 'jet', 'rush', 'destroyer', 'arty', 'armor', 'sub', 'elite', 'barrage', 'bunker', 'scout', 'rapid', 'cruiser', 'carrier', 'heavy', 'reach', 'bomber', 'smoke', 'flakpos', 'medic', 'drone', 'jam', 'cannon', 'supplypost', 'morale', 'heal'];
// Einsatz-Leiste (v325, v326 auch Kurzzeit-Befehle): Einsätze (op), Kurzzeit-Befehle (buff) und Feldlazarett werden nicht gezogen, sondern stehen als feste Knöpfe bereit und laden sich auf.
// Im Deck höchstens GEAR_MAX verschiedene Einsätze, je eines. Werte = Ladezeit in Spielzeit-Sekunden (bei 1× doppelt so lang in echter Zeit).
// Karriere: ab welcher Stufe besondere Türme und Wetter vorkommen. Beim ersten Mal kommen sie sicher (Einführung),
// höchstens eine neue Mechanik pro Partie; dazwischen Pausen, damit die Neuerungen nicht auf einmal kommen.
export const SPECIAL_UNLOCK = { radar: 3, flak: 5, radio: 8, merc: 10, listen: 13, jammer: 15, silo: 18 };
export const WEATHER_UNLOCK = { storm: 7, sand: 7, fog: 11, tornado: 16 };
export const unlockedAt = (table, stage) => Object.keys(table).filter(k => stage >= table[k]);
// Die ersten Booster (Siege 1–3) enthalten immer einen neuen Einsatz, damit die Einsatz-Leiste schnell voll wird
export const GEAR_PACKS = 3;
export const GEAR_MAX = 3, GEAR_START = 0.4, GEAR_CATCHUP = 0.15; // Startladung; je Bohrturm Rückstand +15 % Ladetempo
export const GEAR_CD = { napalm: 40, bombrun: 55, smoke: 30, trapline: 35, minefield: 40, seamines: 40, airdrop: 60, tankdrop: 50, airassault: 40, aadrop: 45, airbridge: 90, scout: 30, barrage: 45, jam: 50, morale: 70, heal: 80,
  aim: 35, reach: 35, rush: 30, armor: 40, rapid: 35, medic: 40 };
export const isGear = id => !!(CARDS[id] && (CARDS[id].op || CARDS[id].buff || CARDS[id].heal));
export const BUFF_TIME = 10; // Spielzeit-Sekunden der Kurzzeit-Befehle
export const SPIRIT_KILL = 4, SPIRIT_CAPTURE = 1.5; // Kampfgeist: Siegpunkte je Abschuss, Eroberungstempo
export const STANCES = { advance: 'Vorrücken', gather: 'Sammeln', assault: 'Großangriff', hold: 'Halten', retreat: 'Rückzug' };
