// Overlay (2D-Canvas über dem 3D-Bild): Symbole beim Rauszoomen, Lebens-/Nachschubbalken, Vor-/Nachteile,
// Befehls-Symbole, Wegpunkte, Patrouillen, Auswahlrahmen und das KI-Debug im Dev-Modus.
// `G` liefert die Live-Werte aus game.js (Getter), `iconGroups` wird zurückgeschrieben (Antippen von Symbolgruppen).
import { AI_LEVELS, HANGAR, PRODUCE, REACH, SUPPLY, TEAM, TYPES, ZONE, colorNames } from './game-data.js';
export function createOverlay(G, THREE) {
  // Dev-Modus: Absichten der KI sichtbar machen – Operationen (Linie zum Ziel), erkannte Bedrohungen, Käufe und Messwerte
  const dbgV = new THREE.Vector3(), PLAN_DE = { land: 'Angriff', amphib: 'Landung', air: 'Luftschlag', naval: 'Flotte', siege: 'Belagerung', allin: 'Großer Schlag', rush: 'Sturm', fleet: 'Träger', strike: 'Gegenschlag', expand: 'Ausbreiten', defend: 'Abwehr' };
  function drawAiDebug() {
    if (!G.devView || G.mode !== 'game' || G.demo) return;
    const ids = G.devView >= 2 ? [G.devTeams()[G.devView - 2]] : G.devTeams(); if (!ids[0]) return;
    const scr = (x, z) => G.toScreen(dbgV.set(x, G.surfAt(x, z) + 0.5, z));
    G.ctx.save(); G.ctx.font = '600 10px ui-monospace, Menlo, monospace'; G.ctx.textBaseline = 'top';
    const lines = [];
    for (const id of ids) {
      const c = G.controllers[id]; if (!c || !c.debug) continue; const d = c.debug(), col = TEAM[id].main;
      for (const o of d.ops) {
        if (!o.n) continue; const [ax, ay] = scr(o.x, o.z), [bx, by] = scr(o.tx, o.tz);
        G.ctx.strokeStyle = col; G.ctx.lineWidth = 2; G.ctx.setLineDash(o.plan === 'defend' ? [2, 3] : [6, 4]); G.ctx.beginPath(); G.ctx.moveTo(ax, ay); G.ctx.lineTo(bx, by); G.ctx.stroke(); G.ctx.setLineDash([]);
        G.ctx.strokeRect(bx - 4, by - 4, 8, 8);
        const label = `${PLAN_DE[o.plan] || o.plan}·${o.phase} ${o.n}E K${o.pow}${o.thr ? ' B' + o.thr : ''}`;
        G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText(label, ax + 6, ay - 14); G.ctx.fillStyle = col; G.ctx.fillText(label, ax + 6, ay - 14);
      }
      for (const [x, z, n, type] of d.inc) { const [sx, sy] = scr(x, z); G.ctx.strokeStyle = '#ff5a4a'; G.ctx.lineWidth = 2; G.ctx.beginPath(); G.ctx.arc(sx, sy, 18, 0, Math.PI * 2); G.ctx.stroke(); G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText(`! ${n}`, sx - 8, sy - 30); G.ctx.fillStyle = '#ff8a7a'; G.ctx.fillText(`! ${n}`, sx - 8, sy - 30); }
      const t = d.tele;
      lines.push([col, `${colorNames[id]} · ${d.char} · ${AI_LEVELS[d.level]?.name || ''} · Öl ${d.oil} · Plan ${PLAN_DE[d.lastPlan] || '–'}`]);
      if (d.needs.length) lines.push([col, `Bedürfnisse: ${d.needs.map(([k, v]) => k + ' ' + v.toFixed(2)).join(' · ')}`]);
      if (d.wants.length) lines.push([col, `Wünsche: ${d.wants.map(([k, v]) => k + ' ' + v.toFixed(2)).join(' · ')}${d.need ? ' – ' + d.need : ''}`]);
      if (d.focus) lines.push([col, `Ziel-Turm${d.focus.water ? ' (Wasser)' : ''}: Abwehr ${d.focus.def.map(([k, v]) => (TYPES[k]?.name || k) + ' ' + v).join(', ') || 'keine bekannt'}`]);
      if (d.harbor) lines.push([col, `Hafen: ${d.harbor}`]);
      if (d.dom && d.dom.ground + d.dom.sea + d.dom.air > 0) lines.push([col, `Gefahr an der Basis: Boden ${d.dom.ground} · See ${d.dom.sea} · Luft ${d.dom.air}`]);
      if (d.buildFail) lines.push([col, `Bau gescheitert: ${d.buildFail[0]} (${d.buildFail[2]}) bei ${d.buildFail[1]}s`]);
      { const sc = d.scouts[d.scouts.length - 1]; lines.push([col, `Aufklärung: ${d.unknown} Bohrtürme unbekannt · Späher ${d.scoutNow.map(t => TYPES[t]?.name || t).join(', ') || '–'}${sc ? ' · letzter Auftrag ' + sc[0] + 's (' + (TYPES[sc[1]]?.name || sc[1]) + ')' : ''}`]); }
      lines.push([col, `Ops ${d.ops.map(o => (PLAN_DE[o.plan] || o.plan) + ':' + o.phase).join(', ') || '–'} · Bedrohungen ${d.inc.length}`]);
      lines.push([col, `Käufe ${d.buys.slice(-5).map(([tm, ty]) => (TYPES[ty]?.name || ty) + ' ' + tm + 's').join(', ') || '–'}`]);
      lines.push([col, `Öl brach ${t.idleOil}% · Armee untätig ${t.idleArmy}% · Türme Ø ${t.rigs}% · Abwehr ${t.defN}×${t.defReact != null ? ' Ø ' + t.defReact + 's' : ''}`]);
    }
    const x0 = 8, y0 = 64, lh = 13, w = Math.min(innerWidth - 16, Math.max(...lines.map(([, l]) => G.ctx.measureText(l).width)) + 12);
    G.ctx.fillStyle = 'rgba(13,22,38,.78)'; G.ctx.fillRect(x0, y0, w, lines.length * lh + 8);
    lines.forEach(([col, l], i) => { G.ctx.fillStyle = i % 4 === 0 ? col : '#dfe6f0'; G.ctx.fillText(l, x0 + 6, y0 + 4 + i * lh, w - 12); });
    G.ctx.restore();
  }
  function drawOverlay() {
    const dpr = G.renderer.getPixelRatio(); G.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); G.ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (G.menuOpen) {
      if (G.lab3dState) {
        for (const [team, points] of Object.entries(G.mapInfo.sites)) for (const [x,z] of points) {
          const [sx,sy] = G.toScreen(new THREE.Vector3(x,G.surfAt(x,z)+.35,z));
          G.ctx.fillStyle=TEAM[team].main;G.ctx.strokeStyle='#0c1325';G.ctx.lineWidth=2;G.ctx.fillRect(sx-5,sy-5,10,10);G.ctx.strokeRect(sx-5,sy-5,10,10);
        }
        return;
      }
      if (G.mapOpts.type === 'random') {
        const sheet = document.querySelector('#menu .sheet').getBoundingClientRect(), side = innerWidth >= innerHeight;
        const w = side ? Math.max(0, sheet.left - 16) : innerWidth, h = side ? innerHeight : Math.max(0, sheet.top - 16);
        G.ctx.fillStyle = '#182235'; G.ctx.fillRect(0, 0, w, h);
        G.ctx.textAlign = 'center'; G.ctx.textBaseline = 'middle'; G.ctx.font = `600 ${Math.min(200, Math.max(100, Math.min(w, h) * 0.42))}px "Silkscreen", "Pixelify Sans", sans-serif`;
        G.ctx.lineWidth = 8; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText('?', w / 2, h / 2); G.ctx.fillStyle = '#ffe14d'; G.ctx.fillText('?', w / 2, h / 2); G.ctx.textAlign = 'start';
      }
      // Startplätze bleiben intern für den Spielstart reserviert, werden in der Vorschau aber nicht markiert.
      return;
    }
    const iconMode = G.params.icons && G.ZOOMS[G.zi] <= G.ICON_ZOOM, k = Math.max(1, Math.round(G.params.px));
    // Blasse Symbole markieren den letzten gemeldeten Standort im Nebel.
    if (G.defenseState()?.phase==='prepare')G.drawDefenseZone();
    if (G.mode === 'game' && !G.demo && !G.defenseState()) {
      const memory = G.memories[G.players[G.ME].side];
      G.ctx.globalAlpha = 0.48;
      for (const [f,m] of memory.seen) {
        if (memory.visible.has(f) || (f.alive && G.knownHQ(f))) continue;
        const [x,y] = G.toScreen(G.tmp.set(m.x, G.surfAt(m.x,m.z) + 0.5, m.z)), icon = TYPES[m.type].icon;
        G.ctx.fillStyle = TEAM[m.team]?.main || '#a0a5ad';
        icon.forEach((row,r) => { for (let c=0; c<row.length; c++) if (row[c] === '#') G.ctx.fillRect(Math.round(x-row.length+c*2),Math.round(y-icon.length+r*2),2,2); });
      }
      G.ctx.globalAlpha = 1;
    }
    // geplante Wege und Angriffsziele (immer bei Pause, sonst für Ausgewählte)
    G.ctx.lineWidth = Math.max(1, k * 0.75); G.ctx.setLineDash([k * 3, k * 3]);
    // Gruppen mit gemeinsamem Befehl: nur ein Truppenpfad vom Schwerpunkt aus, über den Weg der mittigsten Einheit
    const troops = new Map();
    for (const u of G.units) if (u.team === G.ME && (G.params.paused || u.ring) && !(u.attack && u.attack.alive) && u.path && u.path.length && u.orderId) { if (!troops.has(u.orderId)) troops.set(u.orderId, []); troops.get(u.orderId).push(u); }
    const drawnByTroop = new Set();
    G.ctx.strokeStyle = 'rgba(255,255,255,.85)';
    for (const list of troops.values()) {
      if (list.length < 2) continue;
      const cx = list.reduce((a, u) => a + u.pos.x, 0) / list.length, cz = list.reduce((a, u) => a + u.pos.z, 0) / list.length;
      const rep = list.reduce((a, u) => Math.hypot(u.pos.x - cx, u.pos.z - cz) < Math.hypot(a.pos.x - cx, a.pos.z - cz) ? u : a);
      const [x0, y0] = G.toScreen(G.tmp.set(cx, G.surfAt(cx, cz), cz)); G.ctx.lineWidth = Math.max(2, k * 1.2); G.ctx.beginPath(); G.ctx.moveTo(x0, y0);
      for (const p of rep.path) { const [x1, y1] = G.toScreen(G.tmp.set(p.x, rep.def.dom === 'ground' ? G.surfAt(p.x, p.y) : 0, p.y)); G.ctx.lineTo(x1, y1); }
      G.ctx.stroke(); for (const u of list) drawnByTroop.add(u);
    }
    // Jets haben keinen Weg, sondern ein Ziel, über dem sie kreisen
    const wings = new Map();
    for (const u of G.units) {
      if (u.team !== G.ME || u.def.dom !== 'air' || !(G.params.paused || u.ring) || (u.attack && u.attack.alive)) continue;
      const a0 = u.anchorUnit && u.anchorUnit.alive ? u.anchorUnit.pos : u.anchor, pts = [a0, ...(u.wps || [])], a = pts[pts.length - 1];
      const key = pts.map(p => Math.round(p.x * 2) + ',' + Math.round(p.z * 2)).join('|');
      if (!wings.has(key)) wings.set(key, { a, pts, us: [] }); wings.get(key).us.push(u);
    }
    G.ctx.strokeStyle = 'rgba(160,220,255,.9)';
    for (const { a, pts, us } of wings.values()) {
      const cx = us.reduce((s, u) => s + u.pos.x, 0) / us.length, cz = us.reduce((s, u) => s + u.pos.z, 0) / us.length, gy = G.surfAt(a.x, a.z);
      G.ctx.lineWidth = Math.max(us.length > 1 ? 2 : 1, k * (us.length > 1 ? 1.2 : 0.75));
      if (pts.length > 1 || Math.hypot(cx - a.x, cz - a.z) > 5) { const [x0, y0] = G.toScreen(G.tmp.set(cx, gy, cz)); G.ctx.beginPath(); G.ctx.moveTo(x0, y0); for (const p of pts) { const [x1, y1] = G.toScreen(G.tmp.set(p.x, G.surfAt(p.x, p.z), p.z)); G.ctx.lineTo(x1, y1); } G.ctx.stroke(); }
      G.ctx.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40 * Math.PI * 2, [px, py] = G.toScreen(G.tmp.set(a.x + Math.cos(t) * 4.5, gy, a.z + Math.sin(t) * 4.5)); i ? G.ctx.lineTo(px, py) : G.ctx.moveTo(px, py); } G.ctx.stroke();
    }
    G.ctx.strokeStyle = 'rgba(255,255,255,.85)';
    G.ctx.lineWidth = Math.max(1, k * 0.75);
    for (const u of G.units) {
      if (u.team !== G.ME || !(G.params.paused || u.ring) || drawnByTroop.has(u)) continue;
      const [x0, y0] = G.toScreen(G.vp(u));
      if (u.attack && u.attack.alive) { const [x1, y1] = G.toScreen(G.tmp.copy(u.attack.pos)); G.ctx.strokeStyle = 'rgba(255,110,90,.9)'; G.ctx.beginPath(); G.ctx.moveTo(x0, y0); G.ctx.lineTo(x1, y1); G.ctx.stroke(); }
      else if (u.path && u.path.length) { G.ctx.strokeStyle = 'rgba(255,255,255,.85)'; G.ctx.beginPath(); G.ctx.moveTo(x0, y0); for (const p of u.path) { const [x1, y1] = G.toScreen(G.tmp.set(p.x, u.def.dom === 'ground' ? G.surfAt(p.x, p.y) : 0, p.y)); G.ctx.lineTo(x1, y1); } G.ctx.stroke(); }
    }
    for (const u of G.units) if (u.team === G.ME && u.ring && u.rally && PRODUCE[u.type]) { const [x0, y0] = G.toScreen(G.vp(u)), [x1, y1] = G.toScreen(G.tmp.copy(u.rally)); G.ctx.strokeStyle = 'rgba(124,220,90,.9)'; G.ctx.beginPath(); G.ctx.moveTo(x0, y0); G.ctx.lineTo(x1, y1); G.ctx.stroke(); }
    { G.ctx.setLineDash([6, 5]); G.ctx.strokeStyle = 'rgba(111,227,255,.9)'; G.ctx.fillStyle = 'rgba(111,227,255,.95)'; G.ctx.lineWidth = Math.max(1, k * 0.75);
      const drawLoop = (pts, close) => { G.ctx.beginPath(); pts.forEach((p, i) => { const [x1, y1] = G.toScreen(G.tmp.set(p.x, G.surfAt(p.x, p.z), p.z)); i ? G.ctx.lineTo(x1, y1) : G.ctx.moveTo(x1, y1); }); if (close) { const [x1, y1] = G.toScreen(G.tmp.set(pts[0].x, G.surfAt(pts[0].x, pts[0].z), pts[0].z)); G.ctx.lineTo(x1, y1); } G.ctx.stroke(); pts.forEach(p => { const [x1, y1] = G.toScreen(G.tmp.set(p.x, G.surfAt(p.x, p.z), p.z)); G.ctx.fillRect(x1 - 3, y1 - 3, 6, 6); }); };
      const seenP = new Set(); for (const u of G.units) if (u.patrol && u.team === G.ME && (G.params.paused || u.ring) && !seenP.has(u.patrol)) { seenP.add(u.patrol); drawLoop(u.patrol, true); }
      if (G.patrolMode && G.patrolMode.pts.length) drawLoop(G.patrolMode.pts, false); G.ctx.setLineDash([]); }
    if (G.placing) {
      const R = G.placing === 'outpost' ? REACH : ZONE; G.ctx.strokeStyle = 'rgba(255,225,77,.85)'; G.ctx.lineWidth = 2;
      for (const a of G.units) { if (a.team !== G.ME || !(a.type === 'hq' || (a.type === 'outpost' && a.built >= 1) || (G.placing === 'outpost' && a.type === 'transport' && a.alive))) continue;
        G.ctx.beginPath(); for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2, [px, py] = G.toScreen(G.tmp.set(a.pos.x + Math.cos(t) * R, a.pos.y, a.pos.z + Math.sin(t) * R)); i ? G.ctx.lineTo(px, py) : G.ctx.moveTo(px, py); } G.ctx.stroke(); }
    }
    G.ctx.setLineDash([]);
    for (const u of G.units) {
      if (!u.shown || !(u.built < 1 || u.queue.length || u.upTo)) continue;
      const [x, y] = G.toScreen(G.vp(u).setY(u.pos.y + u.def.top * (u.built < 1 ? u.built : 1))), bw = 12 * Math.max(2, k), x0 = Math.round(x - bw / 2), y0 = Math.round(y + 6);
      const f = u.built < 1 ? u.built : u.upTo ? u.upT / TYPES[u.upTo].bt : u.prodT / TYPES[u.queue[0]].bt;
      G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(x0 - 2, y0 - 2, bw + 4, 6); G.ctx.fillStyle = '#ffd166'; G.ctx.fillRect(x0, y0, Math.round(bw * f), 2);
    }
    if (G.box) { const x = Math.min(G.box.x0, G.box.x1), y = Math.min(G.box.y0, G.box.y1), w = Math.abs(G.box.x1 - G.box.x0), h = Math.abs(G.box.y1 - G.box.y0); G.ctx.fillStyle = 'rgba(255,225,77,.12)'; G.ctx.fillRect(x, y, w, h); G.ctx.strokeStyle = '#ffe14d'; G.ctx.lineWidth = 2; G.ctx.strokeRect(x, y, w, h); }
    { const ol = G.orderLines?.(); if (ol) { const [tx, ty] = G.toScreen(G.tmp.copy(ol.d.pos).setY(ol.d.pos.y + 1)); G.ctx.strokeStyle = 'rgba(255,225,77,.7)'; G.ctx.lineWidth = 2; G.ctx.setLineDash([5, 4]);
      for (const u of ol.us) { const [ux, uy] = G.toScreen(G.vp(u).setY(u.pos.y + 0.5)); G.ctx.beginPath(); G.ctx.moveTo(ux, uy); G.ctx.lineTo(tx, ty); G.ctx.stroke(); } G.ctx.setLineDash([]); } } // kurz nach einem Turmbefehl: Linien zu den Ausgewählten
    for (const d of G.derricks) {
      if (!G.visTile[G.tileAt(d.pos.x, d.pos.z)]) continue;
      const [x, y] = G.toScreen(G.tmp.copy(d.pos).setY(d.pos.y + (G.SPECIAL_TOP[d.special] ?? 2.1))); const bw = 12 * Math.max(k, 2), bh = Math.max(k, 2) * 1.5, x0 = Math.round(x - bw / 2), y0 = Math.round(y);
      G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(x0 - 2, y0 - 2, bw + 4, bh + 4); G.ctx.fillStyle = '#3a4252'; G.ctx.fillRect(x0, y0, bw, bh);
      G.ctx.fillStyle = d.claim ? TEAM[d.claim].main : '#9aa1a8'; G.ctx.fillRect(x0, y0, Math.round(d.prog * bw), bh);
      if (d.special && !d.fight) { G.ctx.font = '600 11px "Silkscreen", "Pixelify Sans", sans-serif'; G.ctx.textAlign = 'center'; G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; const lab = G.specialText?.(d) ?? G.SPECIAL_LABEL[d.special]; G.ctx.strokeText(lab, x, y0 - 6); G.ctx.fillStyle = d.special === 'silo' && lab !== 'Silo' ? '#ffb020' : '#8fe0ff'; G.ctx.fillText(lab, x, y0 - 6); }
      { const lab = G.towerOrderLabel?.(d); if (lab) { G.ctx.font = '600 11px "Silkscreen", "Pixelify Sans", sans-serif'; G.ctx.textAlign = 'center'; G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText(lab, x, y0 + bh + 12); G.ctx.fillStyle = '#ffe14d'; G.ctx.fillText(lab, x, y0 + bh + 12); G.ctx.textAlign = 'start'; } } // Turmbefehl: wer ist unterwegs (v363)
      if (d.fight) { G.ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; G.ctx.textAlign = 'center'; G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText('umkämpft', x, y0 - 8); G.ctx.fillStyle = '#ff8a7a'; G.ctx.fillText('umkämpft', x, y0 - 8); G.ctx.textAlign = 'start'; }

    }
    // Gruppen gleicher, nah beieinander stehender Einheiten zusammenfassen (nur in der Symbolansicht)
    const groups = [];
    for (const u of G.units) {
      if ((!u.shown && !G.knownHQ(u)) || G.stowed(u)) continue;
      const [x, y] = G.toScreen(G.vp(u).setY(u.pos.y + u.def.top)); if (x < -40 || y < -40 || x > innerWidth + 40 || y > innerHeight + 40) continue;
      const ic = G.iconFor(u), g = ic ? groups.find(c => c.ic && c.team === u.team && c.type === u.type && Math.hypot(c.x - x, c.y - y) < 24) : null;
      if (g) { g.us.push(u); g.sx += x; g.sy += y; g.x = g.sx / g.us.length; g.y = g.sy / g.us.length; }
      else groups.push({ team: u.team, type: u.type, def: u.def, us: [u], sx: x, sy: y, x, y, ic });
    }
    G.iconGroups = groups.filter(c => c.ic);
    G.ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; G.ctx.textBaseline = 'middle'; G.ctx.lineJoin = 'round';
    const kb = G.PX_LEVELS[G.params.pixLvl] ? k : G.PX_LEVELS[1]; // Lebens- und Nachschubbalken: ohne Pixel-Look so groß wie bei „Fein“
    for (const g of groups) {
      const { x, y, us } = g, n = us.length, sel = us.some(u => u.ring), iconMode = g.ic;
      const hp = us.reduce((a, u) => a + Math.max(0, u.hp), 0), max = n * g.def.hp;
      let top = y;
      if (iconMode) {
        const ic = g.def.icon, w = ic[0].length, h = ic.length, s = 2, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s - 4);
        G.ctx.fillStyle = sel ? '#ffe14d' : '#0d1626';
        for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) if (ic[r][q] === '#') G.ctx.fillRect(x0 + q * s - s, y0 + r * s - s, s * 3, s * 3);
        G.ctx.fillStyle = us.some(u => u.shown) ? TEAM[g.team].main : TEAM[g.team].dark;
        for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) if (ic[r][q] === '#') G.ctx.fillRect(x0 + q * s, y0 + r * s, s, s);
        if (n > 1) { const tx = x0 + w * s + 4, ty = y0 + h * s / 2; G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText('×' + n, tx, ty); G.ctx.fillStyle = '#ffffff'; G.ctx.fillText('×' + n, tx, ty); }
        top = y0 - s;
      }
      if (us.some(u => u.shown) && (sel || hp < max || n > 1)) {
        const bw = 10 * kb, bh = kb, x0 = Math.round(x - bw / 2), y0 = Math.round(top - bh - 4 - (iconMode ? 0 : kb)), f = hp / max;
        G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(x0 - kb, y0 - kb, bw + 2 * kb, bh + 2 * kb);
        G.ctx.fillStyle = f > 0.6 ? '#7cdc5a' : f > 0.3 ? '#ffd23f' : '#ff5a4a'; G.ctx.fillRect(x0, y0, Math.max(kb, Math.round(bw * f / kb) * kb), bh);
      }
      // Vor-/Nachteile: kleine Pixel-Symbole rechts neben dem Lebensbalken (grün = Vorteil, rot = Nachteil); Erklärung im Auswahlmenü
      if (!iconMode && n === 1 && us[0].shown) { const md = G.modsOf(us[0]); if (md.length) {
        const s = 2, bw = 10 * kb, yb = Math.round(top - kb - 4 - kb) + Math.round(kb / 2); let gx = Math.round(x + bw / 2 + kb + 4);
        for (const mo of md) { const gl = G.MOD_GLYPH[mo.k], gy = yb - 5;
          G.ctx.fillStyle = '#0d1626'; for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (gl[r][q] === '#') G.ctx.fillRect(gx + q * s - s, gy + r * s - s, s * 3, s * 3);
          G.ctx.fillStyle = mo.info ? '#6ec8ff' : mo.good ? '#7cdc5a' : '#ff5a4a'; for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (gl[r][q] === '#') G.ctx.fillRect(gx + q * s, gy + r * s, s, s);
          gx += 5 * s + 4; } } }
      // Heilung/Reparatur: grün pulsierendes Kreuz über dem Balken
      if (us.some(u => u.shown && G.simTime - (u.healing ?? -99) < 0.6)) {
        const ph = Math.sin(performance.now() / 1000 * 5), c = Math.round(13 + 3 * ph), t3 = Math.max(3, Math.round(c / 3.2)), cx = Math.round(x), cy = Math.round(top - kb * 2 - 4 - (iconMode ? 0 : kb) - 10 - c / 2);
        G.ctx.globalAlpha = 0.75 + 0.25 * ph; G.ctx.fillStyle = '#0d1626';
        G.ctx.fillRect(cx - c / 2 - 2, cy - t3 / 2 - 2, c + 4, t3 + 4); G.ctx.fillRect(cx - t3 / 2 - 2, cy - c / 2 - 2, t3 + 4, c + 4);
        G.ctx.fillStyle = '#5fe06a'; G.ctx.fillRect(cx - c / 2, cy - t3 / 2, c, t3); G.ctx.fillRect(cx - t3 / 2, cy - c / 2, t3, c); G.ctx.globalAlpha = 1;
      }
      // Rush: aktive Befehle als Pixel-Symbole über den Einheiten (beide Seiten) – Präzision/Schnellfeuer beim Schießen, Eilmarsch beim Fahren, Panzerung/Weitsicht dauerhaft
      if (G.cardMode && !g.def.building && us.some(u => u.shown)) { const fx = G.buffFx(g, us); if (fx.length) {
        const sz = 14, cy = Math.round(top - kb * 2 - 4 - (iconMode ? 0 : kb) - 10 - sz - (us.some(u => G.simTime - (u.healing ?? -99) < 0.6) ? 18 : 0)); let gx = Math.round(x - (fx.length * (sz + 2) - 2) / 2);
        for (const k of fx) { const im = G.symImg(k); if (im) { G.ctx.fillStyle = 'rgba(13,22,38,0.75)'; G.ctx.fillRect(gx - 1, cy - 1, sz + 2, sz + 2); G.ctx.drawImage(im, gx, cy, sz, sz); } gx += sz + 2; } } }
      // Tank- bzw. Nachschubanzeige für eigene Jets, Panzer und Schiffe (unter dem Symbol bzw. Modell)
      const cap = g.def.fuel || (G.cardMode ? 0 : SUPPLY[g.type]?.sup); // Rush: kein Nachschub, nur der Tank der Flieger
      if (cap && G.allied(g.team, G.ME)) { const fu = us.reduce((a, u) => a + (g.def.fuel ? u.fuel : u.sup), 0) / (n * cap); if (sel || fu < 0.999) {
        const bw = 10 * kb, x0 = Math.round(x - bw / 2), y0 = Math.round(iconMode ? y + 2 : y + 6); G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(x0 - kb, y0 - kb, bw + 2 * kb, 3 * kb);
        G.ctx.fillStyle = fu > 0.35 ? '#5cc8ff' : '#ff8a3d'; G.ctx.fillRect(x0, y0, Math.max(kb, Math.round(bw * fu / kb) * kb), kb); } }
    }
    // Stillgelegt (Ölmangel: rotes Kanister-Symbol) oder abgeschaltet (grauer Schalter)
    { const CAN = [' ### ', '#####', '## ##', '#####', '#####'], PWR = ['  #  ', '# # #', '#   #', '#   #', ' ### '];
      for (const u of G.units) { if (!u.alive || !G.inactive(u) || !(u.team === G.ME || u.shown) || G.stowed(u)) continue;
        const [x, y] = G.toScreen(G.vp(u).setY(u.pos.y + u.def.top)); if (x < -20 || y < -20 || x > innerWidth + 20 || y > innerHeight + 20) continue;
        const ic = u.off ? PWR : CAN, s = 2, x0 = Math.round(x + 8), y0 = Math.round(y - 22);
        G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(x0 - 2, y0 - 2, 14, 14); G.ctx.fillStyle = u.off ? '#a0a5ad' : '#ff6b5a';
        ic.forEach((row, r) => { for (let c = 0; c < 5; c++) if (row[c] === '#') G.ctx.fillRect(x0 + c * s, y0 + r * s, s, s); }); } }
    // Geparkte Jets am Flugplatz oder Träger anzeigen, ohne gegnerische Hangars aufzudecken.
    for (const h of G.units) {
      if (!G.allied(h.team, G.ME) || !HANGAR[h.type]) continue;
      const count = G.parkedAt(h).length; if (!count) continue;
      const [x, y] = G.toScreen(G.tmp.copy(h.pos).setY(h.pos.y + h.def.top));
      if (x < -48 || y < -32 || x > innerWidth + 48 || y > innerHeight + 32) continue;
      const icon = TYPES.plane.icon, s = 2, ix = Math.round(x + 12), iy = Math.round(y - 17);
      G.ctx.fillStyle = '#0d1626'; G.ctx.fillRect(ix - 3, iy - 3, 34, 17);
      G.ctx.fillStyle = TEAM[h.team].main;
      icon.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (row[c] === '#') G.ctx.fillRect(ix + c * s, iy + r * s, s, s); });
      G.ctx.font = '600 12px "Silkscreen", "Pixelify Sans", sans-serif'; G.ctx.textAlign = 'left'; G.ctx.lineWidth = 3; G.ctx.strokeStyle = '#0d1626'; G.ctx.strokeText('×' + count, ix + 13, iy + 5);
      G.ctx.fillStyle = '#fff'; G.ctx.fillText('×' + count, ix + 13, iy + 5); G.ctx.textAlign = 'start';
    }
  }

  return { drawAiDebug, drawOverlay };
}
