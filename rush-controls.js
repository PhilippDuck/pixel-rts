// Rush-Bedienung: Einführung (Schritte TUT, Spiel pausiert, Element hervorgehoben), Vorrat auslösen, Auto-Pause,
// Tastatur (1–3 Karten, 4–6 Haltungen, Umschalt+1–5 Vorrat, R, F, Fadenkreuz), Hand/Haltungen/Neu würfeln antippen,
// Wirkung gespielter Karten (cardPlayed/cardEffect), Einführung wiederholen und Spiel zurücksetzen (Einstellungen).
// `G` liefert die Live-Werte aus game.js; `tut`, `camUserT`, `rushHist`, `rushAutoHeld`, `rushAutoKey` werden zurückgeschrieben.
import { store } from './storage.js';
import { CARDS, TYPES } from './game-data.js';
export function createRushControls(G) {
  const PC = matchMedia('(hover: hover) and (pointer: fine)').matches; // Maus und Tastatur: Texte für den PC
  const TUT = [
    { t: 'Willkommen bei Pixelfront', p: 'Hier baust und steuerst du nichts selbst: Du wählst nur Karten, deine Armee kämpft von allein. Ziel: die <i>Bohrtürme</i> halten. Das Spiel ist pausiert, solange die Einführung erklärt.', at: null },
    { t: 'Punkte und Türme', p: 'Die Balken zeigen eure Punkte. Ein Pfeil zeigt, ob sie gerade steigen oder fallen. Wer weniger Türme hält, verliert laufend Punkte. Bei 0 ist die Partie verloren. Türme an Land und auf dem Wasser zählen gleich viel. Die Farbe zeigt den Besitzer. Grau heißt neutral.', at: '#rushScore' },
    { t: 'Karte wählen', p: 'Das ist deine Hand: immer zwei Einheiten und eine weitere Karte. <i>Tippe jetzt auf eine Karte</i> – die Truppen kommen sofort an deiner Basis heraus.', at: '#cardHand', wait: () => G.rushHist.length > 0 },
    { t: 'Wer schlägt wen?', p: () => rpsHtml(), at: null },
    { t: 'Der Balken', p: 'Nach jeder Wahl läuft der Balken, bis die nächste Hand kommt. Die nächsten Karten siehst du schon: <i>Antippen merkt eine vor</i> (gelber Rahmen), sie wird gespielt, sobald der Balken voll ist. Lässt du eine offene Hand liegen, sammelst du Punkte.', at: '.cardTrack' },
    { t: 'Neu würfeln', p: 'Gefällt dir keine Karte, kannst du für Punkte eine neue Hand ziehen. Jedes weitere Mal wird teurer. Daneben steht, wie viele Karten noch im <i>Stapel</i> liegen.', at: '#cardReroll' },
    { t: 'Haltungen', p: 'Diese Knöpfe sagen deiner ganzen Armee, was sie tut, wenn du nichts weiter anordnest: <i>Vorrücken</i> zum nächsten Turm, <i>Halten</i> und eingraben, <i>Rückzug</i> zur Basis.', at: '#cardStance' },
    { t: 'Sammelpunkt setzen', p: () => (PC ? '<i>Klicke jetzt irgendwo aufs Land</i>' : '<i>Tippe jetzt irgendwo aufs Land</i>') + ' und wähle <i>„Sammeln hier“</i>. Dort steht dann eine Fahne, deine Truppen sammeln sich und warten. Auf Wasser gilt der Punkt nur für Schiffe; aufs gegnerische HQ getippt gibt es den <i>Großangriff</i>.', at: null, wait: () => { const t = G.cards.team(G.ME); return !!(t && t.marks && (t.marks.gather || t.marks.gatherSea) && Object.values({ a: t.stance, ...(t.domStance || {}) }).includes('gather')); } },
    { t: 'Zurück auf Vorrücken', p: 'Eine Haltung beendet das Sammeln wieder. <i>Tippe jetzt auf „Vorrücken“</i>, damit deine Truppen weiterziehen.', at: '#cardStance', wait: () => G.cards.team(G.ME)?.stance === 'advance' },
    { t: 'Aufträge an Türmen', p: () => (PC ? '<i>Klicke jetzt auf einen Bohrturm.</i>' : '<i>Tippe jetzt auf einen Bohrturm.</i>') + ' Ein kleines Menü zeigt, was dort geht: fremde Türme <i>erobern</i>, per <i>Luftangriff</i> angreifen oder von See aus <i>beschießen</i>, eigene <i>besetzen</i> oder mit Fliegern <i>schützen</i>. Es gehen nur so viele Einheiten los, wie gegen die gesehene Abwehr nötig sind – der Rest folgt weiter der Haltung.', at: null, wait: () => G.towerTapped },
    { t: 'Land, Luft, See', p: () => document.body.classList.contains('mobpult') ? 'Sobald du Flieger oder Schiffe hast, zeigen kleine Symbole (Panzer, Flugzeug, Schiff) an den Haltungsknöpfen, wer gerade welche Haltung hat. <i>Kurz tippen</i> gibt der ganzen Armee eine Haltung. <i>Lange drücken</i> öffnet die Auswahl <i>Alle · Land · Luft · See</i> – zum Beispiel Flieger <i>Halten</i>, während die Panzer vorrücken. Ein <i>Wisch nach unten</i> auf dem Pult klappt es ein, nach oben wieder auf.' : document.body.classList.contains('deskpult') ? 'Die Tabelle links im Pult zeigt für <i>Land, Luft und See</i> getrennt, welche Haltung gerade gilt (Haken). Klick in eine Zelle, dann gilt die Haltung nur für diese Truppen – zum Beispiel Flieger <i>Halten</i>, während die Panzer vorrücken. Die Köpfe oben (Tasten <i>4–6</i>) geben wieder der ganzen Armee dieselbe Haltung.' : 'Sobald du Flieger oder Schiffe hast, erscheint über den Haltungen eine Leiste mit <i>Alle · Land · Luft · See</i>. Wähle eine Gattung, dann gilt die nächste Haltung nur für sie – zum Beispiel Flieger <i>Halten</i>, während die Panzer vorrücken. Kleine Symbole (Panzer, Flugzeug, Schiff) auf den Haltungsknöpfen zeigen, wer gerade welche Haltung hat. <i>Alle</i> gibt wieder der ganzen Armee dieselbe Haltung.' + (PC ? ' Die Taste <i>G</i> wechselt die Gattung.' : ''), at: 'body:not(.deskpult):not(.mobpult) #cardDom, body.deskpult #cardStance, body.mobpult #cardStance' },
    { t: 'Karten genauer ansehen', p: () => (PC ? 'Fahr mit der Maus über eine Karte oder einen Knopf – dann siehst du, was sie genau kann.' : '<i>Lange drücken</i> auf eine Karte oder einen Knopf zeigt, was sie genau kann.') + ' Hat der Gegner schon Truppen gezeigt, liegt immer eine passende Gegenkarte auf der Hand – erkennbar am grünen Schild <i>„Konter“</i>.', at: '#cardHand' },
    { t: 'Kamera und Pause', p: () => (PC ? 'Mit dem Mausrad zoomst du, mit gedrückter Maustaste verschiebst du die Karte.' : 'Mit zwei Fingern zoomst und drehst du, mit einem wischst du über die Karte.') + ' Die Kamera folgt sonst der Front – der Knopf mit dem Fadenkreuz holt sie zurück. ' + (PC ? 'Die <i>Leertaste</i> pausiert das Spiel.' : '<i>Doppeltippen</i> auf die Karte pausiert.'), at: '#cardFront' },
    { t: 'Die Einsätze', p: () => 'Befehle wie <i>Präzision</i>, Napalm oder Luftlandung ziehst du nicht als Karte: Sie liegen als <i>Einsatz-Knöpfe</i> bereit und laden sich nach jedem Einsatz von selbst wieder auf. Der dunkle Teil zeigt, wie weit sie noch laden müssen; ein <i>gelber Rahmen</i> heißt bereit. Liegst du bei den Türmen hinten, laden sie schneller. Präzision ist jetzt geladen – <i>' + (PC ? 'tippe sie an oder drück X' : 'tippe sie an') + '</i>, alle deine Einheiten treffen dann eine Weile besser. Einsätze mit Ziel (Napalm …) halten das Spiel an, bis du den Ort angetippt hast.', at: '#cardGear', enter: () => { const g = G.cards.team(G.ME)?.gear?.find(x => x.id === 'aim'); if (g) { g.c = 1; G.renderStash(); } }, wait: () => (G.cards.team(G.ME)?.gear?.find(x => x.id === 'aim')?.c ?? 0) < 1 },
    { t: 'Los geht’s!', p: 'Nach einem Sieg erhältst du Karten für deine Sammlung. Dein Deck kannst du zwischen den Partien bearbeiten. Viel Erfolg!', at: null, last: true },
  ];
  // Schere-Stein-Papier als Kreis: jede Einheit schlägt die, auf die ihr Pfeil zeigt (Uhrzeigersinn)
  function rpsHtml() {
    const U = [['tank', 'Panzer', 50, 8], ['soldier', 'Infanterie', 92, 50], ['aa', 'Flak-Wagen', 50, 92], ['plane', 'Jagdbomber', 8, 50]];
    // Viertelbögen zwischen den Einheiten (Mittelpunkt 50/50, Radius 42), Spitze am Ende
    const arc = (a0, a1) => { const p = a => [50 + 42 * Math.cos(a * Math.PI / 180), 50 + 42 * Math.sin(a * Math.PI / 180)], [x0, y0] = p(a0), [x1, y1] = p(a1); return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}A42 42 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" marker-end="url(#rpsHead)"/>`; };
    const arrows = [[-90, 0], [0, 90], [90, 180], [180, 270]].map(([a, b]) => arc(a + 24, b - 26)).join('');
    const img = t => { const s = G.thumb?.(t); return s ? `<img src="${s}" alt="">` : ''; };
    return `<span class="rps"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><marker id="rpsHead" viewBox="0 0 6 6" refX="4" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L6 3L0 6z" fill="var(--accent)"/></marker></defs><g fill="none" stroke="var(--accent)" stroke-width="2.4">${arrows}</g></svg>`
      + U.map(([t, n, x, y]) => `<span class="rpsU" style="left:${x}%;top:${y}%">${img(t)}<b>${n}</b></span>`).join('') + `<span class="rpsC">schlägt</span></span>`
      + 'Wie bei Schere, Stein, Papier hat jede Einheit eine Schwäche und eine Stärke – das Beispiel zeigt die Starteinheiten. Achte darauf, was der Gegner schickt, und antworte mit dem passenden <i>Konter</i>. Eine gemischte Armee ist schwerer zu schlagen.';
  }
  function tutStart() { G.tut = { i: -1, waitHand: true }; }
  function tutTick() {
    if (!G.tut) return; const t = G.cards.team(G.ME);
    if (G.tut.waitHand) { if (!t || !t.hand.length || t.queued) return; G.tut.waitHand = false; tutShow(0); return; } // erst, wenn die erste Hand liegt
    const st = TUT[G.tut.i]; if (!st) return;
    if (st.wait && st.wait()) tutShow(G.tut.i + 1); else tutPlace();
  }
  function tutShow(i) {
    if (i >= TUT.length) return tutEnd(true);
    if (TUT[i].t === 'Die Einsätze' && !G.cards.team(G.ME)?.gear?.some(g => g.id === 'aim')) return tutShow(i+1);
    G.tut.i = i; const st = TUT[i];
    if (st.enter) st.enter(); G.setPaused(true); G.$('tutT').textContent = st.t; G.$('tutP').innerHTML = typeof st.p === 'function' ? st.p() : st.p; G.$('tutN').textContent = `${i + 1} / ${TUT.length}`; G.$('tutOk').hidden = !!st.wait; G.$('tutOk').textContent = st.last ? 'Spiel starten' : 'Verstanden';
    G.$('tutBox').hidden = false; G.$('tutHole').hidden = false; tutPlace(); G.uiSfx('select');
  }
  function tutPlace() {
    const st = TUT[G.tut.i], el = st && st.at ? document.querySelector(st.at) : null, h = G.$('tutHole'), box = G.$('tutBox');
    if (!el || el.hidden || !el.getBoundingClientRect().width) { h.classList.add('none'); Object.assign(h.style, { left: '50%', top: '40%', width: '0px', height: '0px' }); box.style.top = '30%'; box.style.bottom = ''; return; }
    const r = el.getBoundingClientRect(); h.classList.remove('none'); Object.assign(h.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    if (r.top > innerHeight / 2) { box.style.top = ''; box.style.bottom = `${innerHeight - r.top + 14}px`; } else { box.style.bottom = ''; box.style.top = `${r.bottom + 14}px`; }
  }
  function tutEnd(done) { if (!G.tut) return; G.tut = null; G.$('tutBox').hidden = true; G.$('tutHole').hidden = true; if (done !== false) { G.career.tutDone = true; G.saveCareer(); } if (G.cardMode && done) G.setPaused(false); }
  G.$('tutOk').addEventListener('click', () => { if (!G.tut) { if (special) specialClose(); return; } const st = TUT[G.tut.i]; if (st.last) return tutEnd(true); G.setPaused(false); tutShow(G.tut.i + 1); });
  // Besondere Türme: einmaliger Hinweis, sobald der Spieler zum ersten Mal einen sieht (je Turmart)
  let special = null;
  const SPECIAL = {
    radar: { t: 'Besonderer Turm: Radar', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Radarturm</i>: Er zählt wie ein normaler Bohrturm, aber wer ihn hält, sieht im weiten Umkreis alles – auch hinter Häusern und Felsen. So erkennst du gegnerische Flak und Truppen, bevor du hineinläufst.' },
    radio: { t: 'Besonderer Turm: Funkturm', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Funkturm</i>: Er zählt wie ein normaler Bohrturm, aber solange du ihn hältst, kommt deine <i>nächste Karte schneller</i> – etwa 15 % kürzere Wartezeit. Die blinkende Spitze zeigt, dass er besetzt ist.' },
    flak: { t: 'Besonderer Turm: Flakturm', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Flakturm</i>: Er zählt wie ein normaler Bohrturm, aber wer ihn hält, bekommt eine <i>feste Flak</i> obendrauf. Sie schießt auf gegnerische Flugzeuge und Hubschrauber in der Nähe. Feindliche Flieger umfliegen ihn, sobald sie ihn kennen.' },
    silo: { t: 'Besonderer Turm: Raketensilo', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Raketensilo</i>: Er zählt wie ein normaler Bohrturm. Wer ihn hält, lädt eine <i>Interkontinentalrakete</i> – die Prozentzahl über dem Turm zeigt, wie weit. Bei 100 % startet sie von selbst und schlägt dort ein, wo die meisten Gegner stehen, nie bei den eigenen Truppen. Gegnerische Bohrtürme am Einschlag werden neutral. Wer das Silo erobert, löscht die Ladung.' },
    listen: { t: 'Besonderer Turm: Abhörstation', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist eine <i>Abhörstation</i>: Er zählt wie ein normaler Bohrturm. Solange du ihn hältst, siehst du oben rechts für ein paar Sekunden, <i>welche Truppen der Gegner gerade gewählt hat</i>. Seine Einsätze siehst du dort immer.' },
    jammer: { t: 'Besonderer Turm: Störsender', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Störsender</i>: Er zählt wie ein normaler Bohrturm. Im Kreis um ihn herum sind die Truppen seines Besitzers für den Gegner <i>nur aus nächster Nähe zu sehen</i> – auch Radar und Drohnen helfen dann nicht.' },
    storm: { t: 'Wetter: Sturm', p: 'Ein <i>Sturm</i> zieht auf. Solange er tobt, bleiben <i>Drohnen, Hubschrauber und Jagdbomber am Boden</i>, fliegende kehren um. Jets und Bomber fliegen weiter, treffen aber schlechter, kleine Boote kommen im Seegang langsamer voran. Die Anzeige oben zeigt, wann er kommt und wie lange er bleibt – jetzt ist die Zeit, auf Bodentruppen und Flak umzustellen.' },
    tornado: { t: 'Wetter: Wirbelsturm', p: 'Ein <i>Wirbelsturm</i> kündigt sich an – der <i>rote Ring</i> zeigt, wo er aufsetzt. Danach zieht er eine gute Minute in schlingernder Bahn übers Feld. <i>Truppen weichen ihm von selbst aus</i>; wer zu nah kommt, nimmt Schaden, und Infanterie wird durch die Luft gewirbelt. Flieger in seiner Nähe trifft es schwer.' },
    sand: { t: 'Wetter: Sandsturm', p: 'Ein <i>Sandsturm</i> zieht auf. Er wandert als breite Wand <i>einmal quer über die Karte</i>. Wer drinsteckt, sieht nur ganz nah, und <i>Fahrzeuge</i> kommen langsam voran und <i>nehmen Schaden</i> – Infanterie hält ihn aus. Zieh deine Panzer rechtzeitig aus seinem Weg oder lass ihn vorbeiziehen.' },
    fog: { t: 'Wetter: Nebel', p: 'Dichter <i>Nebel</i> zieht auf. Solange er liegt, sehen alle Einheiten und Türme <i>nur noch ganz nah</i> – Artillerie findet kaum Ziele, Truppen können sich heranschleichen. Ein <i>Radarturm</i> sieht durch den Nebel. Die Anzeige oben zeigt, wann er kommt und wie lange er bleibt.' },
    merc: { t: 'Besonderer Turm: Söldnerposten', p: 'Manche Partien haben <i>besondere Türme</i>. Dieser hier ist ein <i>Söldnerposten</i>: Zu Beginn halten ihn <i>graue Söldner</i>, die auf jeden schießen. Besiege sie und nimm den Turm ein – dann schließen sich dir regelmäßig <i>leichte Truppen</i> an (höchstens vier zugleich).' },
  };
  function specialTick() {
    if (special || G.tut || !G.cardMode || G.defenseState() || G.eco.over || G.rushAim) return;
    const side = G.players[G.ME]?.side, mem = G.memories[side]; if (!mem) return;
    for (const d of G.derricks) {
      const kind = d.special || null; if (!kind || G.career.specialSeen?.[kind]) continue;
      if (!mem.towers.has(d)) continue; // erst, wenn der Turm wirklich gesehen wurde
      special = kind; G.setPaused(true); G.jumpTo(d.pos.x, d.pos.z); G.camUserT = performance.now(); G.marker(d.pos, '#8fe0ff'); showSpecial(kind); return;
    }
  }
  // Wetter (Sturm, Nebel): einmaliger Hinweis bei der ersten Vorwarnung, gleicher Kasten wie bei den Türmen
  function weatherHint(kind) {
    if (special || G.tut || !G.cardMode || G.eco.over || G.rushAim || G.career.specialSeen?.[kind] || !SPECIAL[kind]) return;
    special = kind; G.setPaused(true); showSpecial(kind);
  }
  function showSpecial(kind) {
    {
      const st = SPECIAL[kind], h = G.$('tutHole'); G.$('tutT').textContent = st.t; G.$('tutP').innerHTML = st.p; G.$('tutN').textContent = ''; G.$('tutOk').hidden = false; G.$('tutOk').textContent = 'Verstanden'; G.$('tutSkip').hidden = true;
      h.classList.add('none'); Object.assign(h.style, { left: '50%', top: '40%', width: '0px', height: '0px' }); const box = G.$('tutBox'); box.style.top = ''; box.style.bottom = '18%';
      box.hidden = false; h.hidden = false; G.uiSfx('select');
    }
  }
  function specialClose() {
    G.career.specialSeen = { ...(G.career.specialSeen || {}), [special]: true }; G.saveCareer(); special = null;
    G.$('tutBox').hidden = true; G.$('tutHole').hidden = true; G.$('tutSkip').hidden = false; G.setPaused(false);
  }
  G.$('tutSkip').addEventListener('click', () => tutEnd(true));
  function stashKey(i) { if(G.defenseState())return; if (!G.cardMode || G.rushAim) return; const id = G.cards.team(G.ME)?.stash?.[i]; if (id && !G.cards.canDeployCard(G.ME, id)) return G.toast('Einsatzlimit erreicht', 'error'); const r = G.cards.useStash(G.ME, i, G.simTime); G.renderStash(); if (r) { if (!r.aim) G.uiSfx('ready'); cardEffect(r); } }
  G.$('cardStash').addEventListener('click', e => { const b = e.target.closest('[data-stash]'); if (!b) return; stashKey(+b.dataset.stash); });
  // Einsatz-Leiste: geladenen Einsatz auslösen (Ziel-Einsätze fragen danach nach dem Ort)
  function gearKey(i) { if (G.defenseState() || !G.cardMode || G.rushAim) return; const t = G.cards.team(G.ME), g = t?.gear?.[i]; if (!g) return;
    if (g.c < 1) { G.uiSfx('error'); return; } if (!G.cards.gearReady(G.ME, i)) return G.toast(CARDS[g.id].drop ? 'Armee voll – Einsatz wartet' : 'Einsatz gerade nicht möglich', 'error');
    if (G.rushAutoHeld) G.setPaused(false); const r = G.cards.useGear(G.ME, i, G.simTime); G.renderStash(); if (r) { G.rushHist = [...G.rushHist, r.id].slice(-3); G.renderCardHist(); if (!r.aim) G.uiSfx('ready'); cardEffect(r); } }
  G.$('cardGear').addEventListener('click', e => { const b = e.target.closest('[data-gear]'); if (!b) return; gearKey(+b.dataset.gear); });
  // Rush-Autopause: Öffnet sich eine neue Hand und der Spieler hat noch nicht gewählt, hält das Spiel an; mit der Wahl läuft es weiter
  function rushAutoTick() { if(G.defenseState())return;
    if (!G.params.rushAuto || !G.cards.state() || G.eco.over || G.tut || G.rushAim || G.params.paused || !G.cards.team(G.ME)) return;
    const t = G.cards.team(G.ME); if (!t.hand.length || t.queued || G.rushAutoKey === t.openT) return;
    G.rushAutoKey = t.openT; G.setPaused(true, 'Auto-Pause'); G.rushAutoHeld = true; G.renderCards(true);
  }
  // ---------- Rush: Tastatur (PC) ----------
  // 1–3 Karten (während die nächste Hand sichtbar ist: Vormerken), 4–6 Haltungen (von links), G Gattung (Alle/Land/Luft/See), Esc schließt das Turmmenü, Umschalt+1–5 Vorrat, X/C/V Einsatz-Leiste, R neu würfeln, F Frontkamera, Pfeile/Enter/Esc zielen
  const kb = { x: 0, y: 0, pointing: false };
  function kbActive() { return G.cardMode && !!G.cards.state() && (!!G.rushAim || kb.pointing); }
  // Fadenkreuz nur zeigen, wenn wirklich mit der Tastatur gezielt wird (Pfeiltaste gedrückt oder Enter-Zeigen), nicht bei jedem Befehl
  function kbShow() { const el = G.$('kbCross'), on = kbActive() && (kb.pointing || !!G.rushAim?.keyboard); el.hidden = !on; if (!on) return; if (!kb.x) kbReset(); el.style.transform = `translate(${kb.x}px, ${kb.y}px)`; }
  function kbReset() { kb.x = Math.round(innerWidth / 2); kb.y = Math.round((G.$('cards').getBoundingClientRect().top + 80) / 2); }
  function rushKey(e) {
    if (!G.cardMode || !G.cards.state() || G.eco.over || G.tut || e.ctrlKey || e.altKey || e.metaKey) return false;
    const code = e.code, t = G.cards.team(G.ME);
    if (G.towerMenuRig !== -1 && code === 'Escape') { G.closeTowerMenu(); return true; }
    if (code === 'KeyG' && !G.rushAim) { const ds = [...G.$('cardDom').querySelectorAll('[data-dom]:not([disabled])')].map(b => b.dataset.dom); if (ds.length) domPress(ds[(ds.indexOf(G.rushDom) + 1) % ds.length]); return true; } // Gattung wechseln
    if (kbActive()) {
      const st = e.shiftKey ? 48 : 14, mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[code];
      if (mv) { if (G.rushAim) G.rushAim.keyboard = true; kb.x = Math.max(8, Math.min(innerWidth - 8, kb.x + mv[0])); kb.y = Math.max(8, Math.min(innerHeight - 8, kb.y + mv[1])); kbShow(); return true; }
      if (code === 'Enter' || code === 'NumpadEnter') { if (G.rushAim && !G.rushAim.keyboard) { G.rushAim.keyboard = true; kbShow(); return true; } if (kb.pointing && !G.rushAim) kb.pointing = false; G.rushTap(kb.x, kb.y); kbShow(); G.renderCards(true); return true; }
      if (code === 'Escape') { if (G.rushAim) G.aimCancel(); else { kb.pointing = false; G.renderCards(true); } kbShow(); return true; }
    }
    const dm = /^Digit([1-9])$/.exec(code); if (dm) { const n = +dm[1];
      if (e.shiftKey) { if (n <= 5 && !G.rushAim) stashKey(n - 1); return true; }
      if (G.rushAim) return true;
      if (n <= 3) { if (n <= t.hand.length) handCard(n - 1); } else { const sts = G.cards.stances(G.ME); if (sts[n - 4]) stancePress(sts[n - 4]); }
      return true; }
    if (code === 'KeyR') { if (!G.rushAim) rerollKey(); return true; }
    const gk = ['KeyX', 'KeyC', 'KeyV'].indexOf(code); if (gk >= 0) { if (!G.rushAim) gearKey(gk); return true; } // Einsatz-Leiste
    if (code === 'KeyF') { G.camUserT = 0; G.uiSfx('select'); return true; }
    if ((code === 'Enter' || code === 'NumpadEnter') && !G.rushAim && true) { kb.pointing = true; kbReset(); kbShow(); G.renderCards(true); return true; }
    return false;
  }
  G.$('aimAuto').addEventListener('click', () => { G.aimAuto(); G.uiSfx('ready'); });
  G.$('aimCancel').addEventListener('click', G.aimCancel);
  G.$('sTut').addEventListener('click', () => { G.career.tutDone = false; G.career.specialSeen = {}; G.saveCareer(); G.toast('Die Einführung startet bei der nächsten Partie'); });
  // Spiel zurücksetzen: zweimal tippen (Sicherheitsabfrage im Knopf), danach Stufe 1, Startstapel, Einführung, kein Rush-Spielstand
  let resetArm = -1e9;
  G.$('sReset').addEventListener('click', () => {
    const b = G.$('sReset'); if (performance.now() - resetArm > 4000) { resetArm = performance.now(); b.textContent = 'Wirklich? Stufe, Stapel und Sammlung gehen verloren – nochmal tippen'; b.classList.add('danger'); setTimeout(() => { if (performance.now() - resetArm >= 4000) { b.textContent = 'Spiel zurücksetzen'; b.classList.remove('danger'); } }, 4100); return; }
    resetArm = -1e9; delete G.career.deckDraft; Object.assign(G.career, { wins: 0, games: 0, deck: G.startDeck(), ai: G.startDeck(), offer: null, recentCards: [], deckSettings: { mode: 'simple', priorities: {}, counts: {} }, decks: [{ name: 'Mein Deck', settings: { mode: 'simple', priorities: {}, counts: {} } }], deckActive: 0, tutDone: false, specialSeen: {}, pity: {}, aiPity: {}, rewardQueue: [] }); G.saveCareer();
    store.get('save').then(sv => { if (sv && sv.rush) { store.del('save'); G.setContinueAvailable(false); } }); b.textContent = 'Spiel zurücksetzen'; b.classList.remove('danger'); G.renderRushTitle(); G.toast('Spiel zurückgesetzt – die nächste Partie startet mit der Einführung');
  });
  addEventListener('resize', () => { if (G.tut && G.tut.i >= 0) tutPlace(); });
  function cardPlayed(team, r) { if (team === G.ME && r) { G.rushHist = [...G.rushHist, r.id].slice(-3); G.renderCardHist(); } if (team !== G.ME || !r) return; if (r.stash) { G.uiSfx('queue'); G.renderStash(); G.renderCards(true); return; } cardEffect(r); }
  // Wirkung einer gespielten oder aus dem Vorrat ausgelösten Karte (Ziel-Karten: pausieren und Ort wählen)
  function cardEffect(r) { if (!r) return; if (r.heal && CARDS[r.id]?.drop) G.toast('Luftnachschub: Armee voll – alle Einheiten geheilt.', 'ready'); if (r.aim) { G.aimStart({ kind: r.aim, build: r.build, a: null }); if (r.aim === 'build' && !TYPES[r.build].hits.includes('sea') || (r.build && TYPES[r.build].hits.includes('ground'))) for (const d of G.derricks) if (!d.water && d.owner === G.ME) G.marker(d.pos, '#ffe14d'); G.uiSfx('select'); G.renderCards(true); return; } G.uiSfx(r.heal ? 'ready' : 'queue'); G.toast(r.order ? `Befehl: ${CARDS[r.id].name}` : r.heal ? (CARDS[r.id].heal ? 'Alle Einheiten geheilt' : 'Armee voll: alle Einheiten geheilt') : CARDS[r.id].build ? `${CARDS[r.id].name} wird gebaut` : `${CARDS[r.id].name} rücken aus`); G.renderCards(true); } // Stellung: eigene Bohrtürme kurz markieren
  function handCard(i) { if(G.defenseState())return; if (!G.cardMode || !G.cards.state() || G.rushAim) return; const t = G.cards.team(G.ME); // kommende Hand
    if (t?.hand[i] && !G.cards.canDeployCard(G.ME, t.hand[i])) return G.toast('Einsatzlimit erreicht', 'error');
    if (t && t.queued) { if (G.cards.preselect(G.ME, i)) G.uiSfx('select'); G.renderCards(true); return; }
    if (G.rushAutoHeld) G.setPaused(false); cardPlayed(G.ME, G.cards.pick(G.ME, i, G.simTime)); G.renderCards(true); }
  G.$('cardHand').addEventListener('click', e => { const b = e.target.closest('[data-card]'); if (!b || !G.cardMode) return; handCard(+b.dataset.card); });
  // Haltung gilt für die im Gattungs-Schalter gewählte Gattung (Alle = ganze Armee), läuft als Befehl
  function stancePress(st) { if(G.defenseState())return; if (!G.cardMode || !G.cards.state()) return; const dom = G.rushDom === 'all' ? null : G.rushDom;
    if (G.command({ t: 'rushStance', st, dom })) G.uiSfx('move'); G.renderRushMark(); G.renderCards(true); }
  G.$('cardStance').addEventListener('click', e => { if (!G.cardMode) return;
    const m = e.target.closest('[data-mstance]'); // Desktop-Pult: Zelle der Haltungs-Tabelle = Haltung nur für diese Gattung
    if (m) { if (m.disabled || G.defenseState() || !G.cards.state()) return; if (G.command({ t: 'rushStance', st: m.dataset.mstance, dom: m.dataset.mdom })) G.uiSfx('move'); G.renderRushMark(); G.renderCards(true); return; }
    const b = e.target.closest('[data-stance]'); if (!b) return; stancePress(b.dataset.stance); });
  function domPress(d) { if (!G.cardMode || !G.cards.state()) return; G.rushDom = d; G.uiSfx('select'); G.renderCards(true); }
  G.$('cardDom').addEventListener('click', e => { const b = e.target.closest('[data-dom]'); if (!b || b.disabled) return; domPress(b.dataset.dom); });
  G.$('towerMenu').addEventListener('click', e => { const b = e.target.closest('[data-tm]'); if (b) G.towerMenuPress(b); });
  function rerollKey() { if(G.defenseState()){G.command({t:'defenseReroll'});G.renderDefense(true);return;} if (G.rushAim) return; if (G.cards.reroll(G.ME, G.simTime)) G.uiSfx('select'); else G.toast('Zu wenige Punkte', 'error'); G.renderCards(true); }
  G.$('cardReroll').addEventListener('click', rerollKey);
  G.$('cardFront').addEventListener('click', () => { G.camUserT = 0; });

  return { weatherHint, specialTick, PC, tutStart, tutTick, tutPlace, tutEnd, stashKey, gearKey, rushAutoTick, kb, kbShow, kbReset, rushKey, cardPlayed, cardEffect, handCard, stancePress, rerollKey };
}
