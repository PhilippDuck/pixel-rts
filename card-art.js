// Kartengrafik für Hand, Sammlung, Booster und Vorrat: Beschreibungstexte, Pixel-Symbole (16×16 bzw. 32×32,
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
// Pixel-Symbole für Befehls-, Einsatz- und Haltungskarten (statt Einheitenbildern): 16×16 aus Grundformen, automatisch dunkel umrandet
const SYMS = {};
export const SYMBOL = {trapline:'trapline',minefield:'minefield',seamines:'seamines', gather: 'flag', assault: 'up', hold: 'wall', retreat: 'down', scout: 'eye', aim: 'target', reach: 'binoc', rush: 'bolt', armor: 'shield', rapid: 'ammo', smoke: 'cloud', medic: 'cross', heal: 'heart', barrage: 'blast', jam: 'jam', morale: 'star', advance: 'go', napalm: 'fire', bombrun: 'bomb', airdrop: 'chute', tankdrop: 'chuteTank', airassault: 'chuteInf', aadrop: 'chuteAA', airbridge: 'chuteMix' };
export function symbol(name) {
  if (SYMS[name] !== undefined) return SYMS[name];
  const G = name === 'rushTank' ? 32 : 16, px = Array.from({ length: G * G }, () => null), set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < G && y < G) px[y * G + x] = c; };
  const each = (f, c) => { for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (f(x + 0.5, y + 0.5)) px[y * G + x] = c; };
  const disc = (cx, cy, r, c) => each((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, c), rect = (x0, y0, w, h, c) => each((x, y) => x > x0 && x < x0 + w && y > y0 && y < y0 + h, c);
  const ring = (cx, cy, r, w, c) => each((x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) <= w / 2, c);
  const line = (x0, y0, x1, y1, c, w = 1) => each((x, y) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2; }, c);
  const poly = (pts, c) => each((x, y) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }, c);
  const Y = '#ffe14d', O = '#ff8f3a', R = '#e8453c', W = '#f2f4f7', S = '#9aa6b5', D = '#4a5566', B = '#5b9dff', C = '#8fe0ff', N = '#b87a45', L = '#d8dde4';
  switch (name) {
    case 'flag': rect(2.5, 1.5, 1.5, 13, S); poly([[4, 2], [14, 2], [11.5, 5], [14, 8], [4, 8]], Y); rect(0.5, 13.5, 6, 2, D); break;
    case 'up': line(2.5, 8, 8, 2.5, R, 2.4); line(8, 2.5, 13.5, 8, R, 2.4); line(2.5, 14, 8, 8.5, R, 2.4); line(8, 8.5, 13.5, 14, R, 2.4); break;
    case 'down': line(2.5, 2, 8, 7.5, B, 2.4); line(8, 7.5, 13.5, 2, B, 2.4); line(2.5, 8, 8, 13.5, B, 2.4); line(8, 13.5, 13.5, 8, B, 2.4); break;
    case 'go': line(2, 8, 13, 8, Y, 2.4); poly([[9, 3], [15, 8], [9, 13]], Y); break;
    case 'trapline': for(const x of [4,12]){line(x-3,4,x+3,12,D,3);line(x+3,4,x-3,12,S,2);}break;
    case 'minefield': case 'seamines': for(const [x,y] of [[4,5],[12,5],[8,12]]){disc(x,y,3,D);disc(x,y,2,name==='seamines'?'#6ac3df':'#9eaf68');rect(x-1,y-3,2,2,S);}break;
    case 'wall': rect(0.5, 5.5, 15, 9, N); for (const y of [8, 11]) rect(0.5, y - 1, 15, 1, '#7a4f2c'); for (const [x, y0] of [[5, 5.5], [11, 5.5], [2, 8], [8, 8], [14, 8], [5, 11], [11, 11]]) rect(x - 1, y0, 1, 2.6, '#7a4f2c'); rect(0.5, 5, 15, 1.2, '#d49a62'); break;
    case 'shield': poly([[2, 2], [14, 2], [14, 8], [8, 14.5], [2, 8]], S); poly([[8, 3], [13, 3], [13, 8], [8, 13]], L); break;
    case 'target': ring(8, 8, 5.6, 1.6, R); ring(8, 8, 2.6, 1.3, R); rect(7.3, 0.5, 1.4, 4, W); rect(7.3, 11.5, 1.4, 4, W); rect(0.5, 7.3, 4, 1.4, W); rect(11.5, 7.3, 4, 1.4, W); break;
    case 'binoc': rect(2.5, 3.5, 4, 6, D); rect(9.5, 3.5, 4, 6, D); rect(6, 5.5, 4, 2.5, S); disc(4.5, 11, 3.2, D); disc(11.5, 11, 3.2, D); disc(4.5, 11, 1.7, C); disc(11.5, 11, 1.7, C); break;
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
    case 'bolt': poly([[10, 0.5], [3, 9], [7.5, 9], [5, 15.5], [13, 6], [8.5, 6]], Y); break;
    case 'ammo': for (const x of [3, 8, 13]) { rect(x - 1.7, 6, 3.4, 8.5, '#d9a441'); disc(x, 6, 1.7, O); rect(x - 1.7, 12.5, 3.4, 2, '#a8772c'); } break;
    case 'cloud': disc(4.5, 9.5, 3.2, L); disc(8, 7, 4.3, L); disc(11.8, 9, 3.4, L); rect(1.3, 9.5, 13.9, 3.6, L); rect(1.3, 12, 13.9, 1.4, S); disc(6.5, 5.8, 1.2, W); break;
    case 'cross': disc(8, 8, 7, W); rect(6, 2.5, 4, 11, R); rect(2.5, 6, 11, 4, R); break;
    case 'heart': disc(5, 6, 3.4, R); disc(11, 6, 3.4, R); poly([[1.7, 7], [14.3, 7], [8, 14.5]], R); disc(4.5, 5, 1, '#ff9b92'); break;
    case 'blast': for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.2; line(8, 8, 8 + Math.cos(a) * 7.2, 8 + Math.sin(a) * 7.2, O, 2.2); } disc(8, 8, 4, O); disc(8, 8, 2.6, Y); break;
    case 'jam': rect(7.3, 6, 1.4, 8.5, S); rect(4.5, 13.5, 7, 2, D); disc(8, 5.5, 1.5, W); ring(8, 5.5, 4, 1.1, C); line(1.5, 14.5, 14.5, 1.5, R, 2); break;
    case 'eye': each((x, y) => (x - 8) ** 2 / 50 + (y - 8) ** 2 / 14 < 1, W); disc(8, 8, 3, B); disc(8, 8, 1.4, '#141824'); set(9, 7, W); break;
    case 'base': rect(1.5, 8, 13, 6.5, S); poly([[0.5, 8.5], [8, 3.5], [15.5, 8.5]], B); rect(6.5, 10.5, 3, 4, D); rect(2.5, 10, 2.5, 2, C); rect(11, 10, 2.5, 2, C); rect(7.4, 0.5, 1.2, 4, D); poly([[8.6, 0.5], [13, 1.6], [8.6, 2.8]], R); break;
    case 'cards': poly([[2, 5], [8, 3.5], [10.5, 13], [4.5, 14.5]], L); poly([[6, 2.5], [12.5, 2.5], [12.5, 12.5], [6, 12.5]], W); rect(7.5, 4, 3.5, 3.5, B); rect(7.5, 8.5, 3.5, 1, S); rect(7.5, 10.2, 2.5, 1, S); break;
    case 'fire': poly([[8, 0.5], [12.5, 7], [13, 11], [10.5, 15], [5.5, 15], [3, 11], [4, 6.5], [6, 8.5]], O); poly([[8.5, 5.5], [11, 10], [10, 14], [6.5, 14], [5.5, 11], [7, 9]], Y); rect(1, 14.4, 14, 1.2, R); break;
    case 'bomb': poly([[8, 1], [10.5, 4], [10.5, 11], [8, 14], [5.5, 11], [5.5, 4]], D); poly([[5.5, 1], [10.5, 1], [9.5, 3], [6.5, 3]], S); rect(5.5, 6.5, 5, 1.2, Y); line(8, 14, 8, 15.5, O, 1.2); disc(8, 15.2, 0.9, Y); break;
    case 'chute': case 'chuteTank': case 'chuteInf': case 'chuteAA': case 'chuteMix':
      each((x, y) => y < 8 && (x - 8) ** 2 / 49 + (y - 8) ** 2 / 36 < 1 && y > 1.5, name === 'chuteAA' ? C : name === 'chuteMix' ? Y : W);
      for (const x of [3, 8, 13]) line(x, 7.5, 8, 12, S, 0.9);
      if (name === 'chuteTank' || name === 'chuteAA') { rect(3, 12, 10, 3, N); rect(5, 10, 6, 3, B); line(8, 11, name === 'chuteAA' ? 12 : 14, name === 'chuteAA' ? 9 : 11, S, 1.5); }
      else if (name === 'chuteInf' || name === 'chuteMix') { rect(3, 11, 4, 4, B); rect(9, 11, 4, 4, name === 'chuteMix' ? Y : O); }
      else rect(6.5, 11.5, 3, 4, B);
      break;
    case 'star': { const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.2 : 7.6; pts.push([8 + Math.cos(a) * r, 8.4 + Math.sin(a) * r]); } poly(pts, Y); break; }
  }
  const K = '#141824', out = px.slice(); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (name !== 'rushTank' && !px[y * G + x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < G && y + dy < G && px[(y + dy) * G + x + dx] && px[(y + dy) * G + x + dx] !== K)) out[y * G + x] = K;
  try { const cv = document.createElement('canvas'), sc = 4; cv.width = cv.height = G * sc; const ctx = cv.getContext('2d'); for (let i = 0; i < out.length; i++) if (out[i]) { ctx.fillStyle = out[i]; ctx.fillRect((i % G) * sc, ((i / G) | 0) * sc, sc, sc); } SYMS[name] = cv.toDataURL(); } catch (_) { SYMS[name] = ''; }
  return SYMS[name];
}
export const isOrderCard = c => !!(c.stance || c.op || c.buff || c.heal); // Befehle, Einsätze, Haltungen (blauer Rahmen) – sonst Truppen/Stellungen

export function createCardArt(thumb) {
  const cardImg = c => { const id = Object.keys(CARDS).find(k => CARDS[k] === c), sy = SYMBOL[id]; return sy && !c.units && !c.build ? symbol(sy) : thumb(cardIcon(c)); };
  function cardTile(id, attr = '', locked = false, count = null, asDiv = false, recent = false) { const c = CARDS[id], n = c.units ? c.units.reduce((a, [, k]) => a + k, 0) : 0;
    const limit = cardActiveLimit(c);
    const inner = `${locked ? '<span class="galLockedBadge">Gesperrt</span>' : recent ? '<span class="galNewBadge">Neu</span>' : ''}${count != null && !c.stance ? `<span class="cnt${!count && !locked ? ' new' : ''}">${locked ? '×0' : typeof count === 'string' ? count : count ? '×' + count : 'neu'}</span>` : ''}<span class="ci"><img src="${cardImg(c)}" alt=""><b>${(n > 1 ? n + '× ' : '') + c.name}</b><small>${c.info}</small><span class="rarity-label">${RARITIES[c.rarity]}</span>${limit ? `<span class="cardLimit">Max. ${limit} aktiv</span>` : ''}</span>`, cls = `card rarity-${c.rarity}${locked ? ' locked' : ''}${isOrderCard(c) ? ' order' : ''}`;
    const tip = ` data-tip="${(cardDetail(id) + (locked ? ' Noch nicht freigeschaltet – gewinne, um diese Karte zu sammeln.' : '')).replace(/"/g, '&quot;')}"`;
    return attr && !asDiv ? `<button class="${cls}" ${attr}${tip}>${inner}</button>` : asDiv ? `<div class="${cls}" ${attr}${tip}>${inner}</div>` : `<div class="${cls}"${tip}>${inner}</div>`; } // Sammlung: div statt button (Safari rechnet Flex-Inhalt in Buttons falsch)
  return { cardImg, cardTile };
}
