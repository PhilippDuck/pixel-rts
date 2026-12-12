// Kartengrafik für Hand, Sammlung, Booster und Vorrat: Beschreibungstexte, Pixel-Symbole (16×16 bis 64×64,
// als Bild-URL gecacht) und Kartenkacheln. Reine Funktionen bis auf `cardImg`/`cardTile`, die für Einheiten-
// und Gebäudekarten die 3D-Miniatur `thumb(typ)` aus game.js brauchen (über createCardArt übergeben).
import { CARDS, TYPES, RUSH_ACTIVE_LIMITS, GEAR_CD, GEAR_MAX, isGear } from './game-data.js';
export const RARITIES = { common: 'Gewöhnlich', rare: 'Selten', epic: 'Episch', legendary: 'Legendär' };
export const cardActiveLimit = c => c.build ? RUSH_ACTIVE_LIMITS[c.build] : c.units?.length === 1 ? RUSH_ACTIVE_LIMITS[c.units[0][0]] : null;
export function cardDetail(id) {
  const c = CARDS[id]; let t = c.desc || c.info;
  if (c.units) t = c.units.map(([ty, n]) => { const d = TYPES[ty]; return `${n}× ${d.name}: ${d.info}. Leben ${d.hp}, Reichweite ${d.range}${d.rangeAir ? ' / Luft ' + d.rangeAir : ''}, Tempo ${d.speed}.`; }).join(' ') + (c.units.some(([ty]) => TYPES[ty].dom === 'sea') ? ' Kommt an der eigenen Werft ins Wasser.' : TYPES[c.units[0][0]].dom === 'air' ? ' Startet vom eigenen Flugplatz.' : ' Kommt an der eigenen Basis.');
  if (c.build === 'supplypost') t = c.desc;
  else if (c.build) t = `${TYPES[c.build].name}: ${TYPES[c.build].info}. Wird am vordersten eigenen Bohrturm gebaut (normale Bauzeit).`;
  const limit = cardActiveLimit(c);
  if (isGear(id)) t += ` Einsatz-Leiste: wird nicht gezogen, sondern liegt als Knopf bereit und lädt sich in ${GEAR_CD[id] * 2} s (bei 1×) wieder auf. Höchstens ${GEAR_MAX} Einsätze je Deck.`;
  if (limit) t += c.build === 'supplypost' ? ' Maximal 1 aktiver Stützpunkt; ein Neubau ersetzt den bisherigen nach Fertigstellung.' : ` Maximal ${limit} gleichzeitig im Einsatz. Alle lebenden Einheiten zählen, auch geparkte Flugzeuge. Bei erreichtem Limit wird die Karte nicht gezogen.`;
  return `${c.name}\n${RARITIES[c.rarity]} · ${t}${c.slow ? ` Nächste Hand: ${Math.round((c.slow - 1) * 100)} % längere Grundwartezeit.` : ''}`;
}
export const cardIcon = c => c.units ? c.units[0][0] : c.icon || c.build || 'pioneer';
// Haltungen und Menüs werden aus Pixel-Grundformen erzeugt.
// Freigestellte Kartenmotive, auch für die Statusanzeige über den Einheiten.
const ORDER_ART = new Set(['ammo', 'binoc', 'blast', 'bolt', 'bomb', 'cloud', 'cross', 'eye', 'fire', 'heart', 'jam', 'minefield', 'seamines', 'shield', 'star', 'target', 'trapline']);
const SYMS = {};
export const SYMBOL = {trapline:'trapline',minefield:'minefield',seamines:'seamines', gather: 'flag', assault: 'up', hold: 'wall', retreat: 'down', scout: 'eye', aim: 'target', reach: 'binoc', rush: 'bolt', armor: 'shield', rapid: 'ammo', smoke: 'cloud', medic: 'cross', heal: 'heart', barrage: 'blast', jam: 'jam', morale: 'star', advance: 'go', napalm: 'fire', bombrun: 'bomb' };
export function symbol(name) {
  if (ORDER_ART.has(name)) return `./orders/${name}.png`;
  if (SYMS[name] !== undefined) return SYMS[name];
  const G = name === 'rushTank' ? 32 : 16, px = Array.from({ length: G * G }, () => null), set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < G && y < G) px[y * G + x] = c; };
  const each = (f, c) => { for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (f(x + 0.5, y + 0.5)) px[y * G + x] = c; };
  const rect = (x0, y0, w, h, c) => each((x, y) => x > x0 && x < x0 + w && y > y0 && y < y0 + h, c);
  const line = (x0, y0, x1, y1, c, w = 1) => each((x, y) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2; }, c);
  const poly = (pts, c) => each((x, y) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }, c);
  const Y = '#ffe14d', R = '#e8453c', W = '#f2f4f7', S = '#9aa6b5', D = '#4a5566', B = '#5b9dff', C = '#8fe0ff', N = '#b87a45', L = '#d8dde4';
  switch (name) {
    case 'flag': rect(2.5, 1.5, 1.5, 13, S); poly([[4, 2], [14, 2], [11.5, 5], [14, 8], [4, 8]], Y); rect(0.5, 13.5, 6, 2, D); break;
    case 'up': line(2.5, 8, 8, 2.5, R, 2.4); line(8, 2.5, 13.5, 8, R, 2.4); line(2.5, 14, 8, 8.5, R, 2.4); line(8, 8.5, 13.5, 14, R, 2.4); break;
    case 'down': line(2.5, 2, 8, 7.5, B, 2.4); line(8, 7.5, 13.5, 2, B, 2.4); line(2.5, 8, 8, 13.5, B, 2.4); line(8, 13.5, 13.5, 8, B, 2.4); break;
    case 'go': line(2, 8, 13, 8, Y, 2.4); poly([[9, 3], [15, 8], [9, 13]], Y); break;
    case 'wall': rect(0.5, 5.5, 15, 9, N); for (const y of [8, 11]) rect(0.5, y - 1, 15, 1, '#7a4f2c'); for (const [x, y0] of [[5, 5.5], [11, 5.5], [2, 8], [8, 8], [14, 8], [5, 11], [11, 11]]) rect(x - 1, y0, 1, 2.6, '#7a4f2c'); rect(0.5, 5, 15, 1.2, '#d49a62'); break;
    // Rush-Logo: zwei aufeinandertreffende Frontlinien aus dem freigegebenen Entwurf Nr. 2.
    case 'rushTank': {
      const arrow = (mirror, light, dark) => {
        const X = x => mirror ? 31-x : x;
        // Zwei gestaffelte Winkel mit klarer Trennung und transparentem Hintergrund.
        for(let y=2;y<30;y++){
          const d=Math.min(y-2,29-y), outer=Math.floor(d*.86);
          for(let x=1+outer;x<=Math.min(14,6+outer);x++)
            set(X(x),y,light);
        }
        for(let y=10;y<22;y++){
          const d=Math.min(y-10,21-y), outer=Math.floor(d*.86);
          for(let x=1+outer;x<=Math.min(10,5+outer);x++)
            set(X(x),y,dark);
        }
      };
      arrow(false,'#1899f5','#0875d1');
      arrow(true,'#ff7418','#e95b08');
      break;
    }
    case 'base': rect(1.5, 8, 13, 6.5, S); poly([[0.5, 8.5], [8, 3.5], [15.5, 8.5]], B); rect(6.5, 10.5, 3, 4, D); rect(2.5, 10, 2.5, 2, C); rect(11, 10, 2.5, 2, C); rect(7.4, 0.5, 1.2, 4, D); poly([[8.6, 0.5], [13, 1.6], [8.6, 2.8]], R); break;
    case 'cards': poly([[2, 5], [8, 3.5], [10.5, 13], [4.5, 14.5]], L); poly([[6, 2.5], [12.5, 2.5], [12.5, 12.5], [6, 12.5]], W); rect(7.5, 4, 3.5, 3.5, B); rect(7.5, 8.5, 3.5, 1, S); rect(7.5, 10.2, 2.5, 1, S); break;
  }
  const K = '#141824', out = px.slice(); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (name !== 'rushTank' && !px[y * G + x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < G && y + dy < G && px[(y + dy) * G + x + dx] && px[(y + dy) * G + x + dx] !== K)) out[y * G + x] = K;
  try { const cv = document.createElement('canvas'), sc = 4; cv.width = cv.height = G * sc; const ctx = cv.getContext('2d'); for (let i = 0; i < out.length; i++) if (out[i]) { ctx.fillStyle = out[i]; ctx.fillRect((i % G) * sc, ((i / G) | 0) * sc, sc, sc); } SYMS[name] = cv.toDataURL(); } catch (_) { SYMS[name] = ''; }
  return SYMS[name];
}
export const isOrderCard = c => !!(c.stance || c.op || c.buff || c.heal); // Befehle, Einsätze, Haltungen (blauer Rahmen) – sonst Truppen/Stellungen
// Kartenart auf einen Blick: farbiges Band unten mit Pixel-Symbol (Einheit: Helm, Stellung: Bunker, Befehl: Fadenkreuz)
const KIND_ICON = {
  unit: '<path d="M4 3h6v1h1v2h1v2H2V6h1V4h1zM1 8h12v2H1z"/>',
  build: '<path d="M2 5h10v1h1v6H1V6h1zM4 8h2v2H4zm4 0h2v2H8zM5 2h4v3H5z"/>',
  order: '<path d="M6 1h2v3H6zM6 10h2v3H6zM1 6h3v2H1zM10 6h3v2h-3zM6 6h2v2H6z"/>'
};
export const cardKind = c => isOrderCard(c) ? 'order' : c.build ? 'build' : 'unit';
const KIND_NAME = { unit: 'Einheit', build: 'Stellung', order: 'Befehl' };
const kindBand = k => `<span class="ctype"><svg viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">${KIND_ICON[k]}</svg><i>${KIND_NAME[k]}</i></span>`;

export function createCardArt(thumb) {
  const cardImg = c => { if (c.drop) return thumb(c.drop); const id = Object.keys(CARDS).find(k => CARDS[k] === c), sy = SYMBOL[id]; return sy && !c.units && !c.build ? symbol(sy) : thumb(cardIcon(c)); };
  function cardTile(id, attr = '', locked = false, count = null, asDiv = false, recent = false) { const c = CARDS[id], n = c.units ? c.units.reduce((a, [, k]) => a + k, 0) : 0;
    const limit = cardActiveLimit(c);
    const inner = `${locked ? '<span class="galLockedBadge">Gesperrt</span>' : recent ? '<span class="galNewBadge">Neu</span>' : ''}${count != null && !c.stance ? `<span class="cnt${!count && !locked ? ' new' : ''}">${locked ? '×0' : typeof count === 'string' ? count : count ? '×' + count : 'neu'}</span>` : ''}<span class="ci"><img src="${cardImg(c)}" alt=""><b>${(n > 1 ? n + '× ' : '') + c.name}</b><small>${c.info}</small><span class="rarity-label">${RARITIES[c.rarity]}</span>${limit ? `<span class="cardLimit">Max. ${limit} aktiv</span>` : ''}</span>${kindBand(cardKind(c))}`, cls = `card kind-${cardKind(c)}${c.drop ? ' airDrop' : ''} rarity-${c.rarity}${locked ? ' locked' : ''}${isOrderCard(c) ? ' order' : ''}`;
    const tip = ` data-tip="${(cardDetail(id) + (locked ? ' Noch nicht freigeschaltet – gewinne, um diese Karte zu sammeln.' : '')).replace(/"/g, '&quot;')}"`;
    return attr && !asDiv ? `<button class="${cls}" ${attr}${tip}>${inner}</button>` : asDiv ? `<div class="${cls}" ${attr}${tip}>${inner}</div>` : `<div class="${cls}"${tip}>${inner}</div>`; } // Sammlung: div statt button (Safari rechnet Flex-Inhalt in Buttons falsch)
  return { cardImg, cardTile };
}
