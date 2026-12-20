// Ende-Board: Punkte, Tabelle, Verlaufsgraph, Teilen (Bild + Text) und Nachspiel-Link (Revanche, Karte ansehen).
// `G` liefert die Live-Werte aus game.js (Getter); `lobby`, `previewSlots` und `revealAll` werden zurückgeschrieben.
import { biomeId } from './terrain/biomes.js';
import { TEAM, colorNames, AI_LEVELS, MAP_NAMES } from './game-data.js';
export function createEndBoard(G) {
  let endGraphKey = 'army';
  const WIDE_END = matchMedia('(min-width:1024px) and (min-height:600px)');
  const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function scoreOf(id) { const s = G.stT(id), win = G.stats.win ? G.allied(id, G.ME) : !G.allied(id, G.ME); return Math.max(0, Math.round(s.killV + 0.5 * s.builtV + 0.3 * s.oilIn - 0.25 * s.lostV + (win ? 1500 : 0))); }
  function teamLabel(id) {
    const p = G.players[id]; if (id === G.ME) return 'Du';
    const ch = G.controllers[id]?.tempName?.() || '';
    return `${colorNames[id]} · ${p?.level ? AI_LEVELS[p.level].name : ''}${ch ? ' · ' + ch : ''}`;
  }
  function replayUrl() {
    const q = new URLSearchParams({ seed: G.mapOpts.seed, type: G.mapOpts.type, biome: biomeId(G.mapOpts.biome), landforms: G.mapOpts.landforms ? '1' : '0', baseAccess:G.mapOpts.baseAccess?'1':'0', landformStyle: G.mapOpts.landformStyle, urbanStyle: G.mapOpts.urbanStyle, size: G.mapOpts.size, format: G.mapOpts.format, p: Object.values(G.players).filter(p => !p.neutral).map(p => `${p.id}:${p.side}:${p.level || ''}`).join(',') });
    return location.origin + location.pathname + '?' + q;
  }
  const endRows = () => Object.keys(G.players).filter(id => !G.players[id].neutral).sort((a, b) => scoreOf(b) - scoreOf(a));
  function renderEnd() {
    if (!G.cardMode) { G.$('end').classList.remove('rush'); G.$('again').textContent = 'Neue Karte'; G.$('again').classList.remove('primary'); G.$('endShare').classList.add('primary'); }
    if (!G.cardMode) G.$('endAnalysis').innerHTML = '';
    // Rush im Breitbild (v371): Punkteverlauf Du gegen Gegner statt der Kommando-Reiter, Breite nach der Mittelspalte
    const wideRush = G.cardMode && WIDE_END.matches; if (wideRush) endGraphKey = 'pts'; else if (endGraphKey === 'pts') endGraphKey = 'army';
    const lg = G.$('endLegend'); lg.hidden = !wideRush; if (wideRush) lg.innerHTML = `<b>Punkteverlauf</b>${endRows().map(id => `<span><i style="background:${TEAM[id].main}"></i>${teamLabel(id)}</span>`).join('')}`;
    G.$('endSub').textContent = `${MAP_NAMES[G.mapInfo.type]} · ${G.W}×${G.D} · Seed ${G.mapOpts.seed} · Dauer ${fmtT(G.simTime)}`;
    const f = v => Math.round(v).toLocaleString('de-DE');
    G.$('endTable').innerHTML = `<thead><tr><th>Spieler</th><th>Punkte</th><th>Gebaut</th><th>Verloren</th><th>Zerstört</th><th>Gebäude zerst.</th><th>${G.OIL} gefördert</th><th>Max. Armee</th></tr></thead><tbody>${endRows().map(id => { const s = G.stT(id);
      return `<tr><td><span class="dot" style="background:${TEAM[id].main}"></span>${teamLabel(id)}</td><td class="pts">${f(scoreOf(id))}</td><td>${s.builtN + s.bldN}</td><td>${s.lostN}</td><td>${s.killN}</td><td>${s.killB}</td><td>${f(s.oilIn)}</td><td>${f(s.peak)}</td></tr>`; }).join('')}</tbody>`;
    for (const b of document.querySelectorAll('.etabs button')) b.setAttribute('aria-pressed', b.dataset.g === endGraphKey);
    const cv = G.$('endGraph'), mid = G.$('end').querySelector('.eM');
    const paint = () => { const cw = wideRush ? Math.max(300, Math.round(mid.clientWidth - 4)) : Math.max(300, Math.min(720, Math.round(innerWidth - 60))); cv.width = cw; cv.height = wideRush ? Math.max(220, Math.min(420, Math.round(mid.clientHeight * .48))) : cw < 500 ? 200 : 220; drawGraph(cv.getContext('2d'), 0, 0, cv.width, cv.height, endGraphKey); };
    paint(); if (wideRush) requestAnimationFrame(paint); // erst nach dem Einblenden steht die Spaltenbreite fest
  }
  function drawGraph(c, X, Y, Wd, Ht, key) {
    const S = G.stats.samples, ids = Object.keys(G.players).filter(id => !G.players[id].neutral), L = 44, B = 22, T = 12, R = 10;
    c.fillStyle = '#0d1626'; c.fillRect(X, Y, Wd, Ht);
    if (S.length < 2) { c.fillStyle = '#a0a5ad'; c.font = '14px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText('Zu kurz für einen Verlauf', X + 16, Y + Ht / 2); return; }
    const tMax = S[S.length - 1].t || 1, vMax = Math.max(1, ...S.flatMap(r => ids.map(id => r[id]?.[key] || 0))) * 1.08;
    const px = t => X + L + (Wd - L - R) * t / tMax, py = v => Y + Ht - B - (Ht - B - T) * v / vMax;
    c.font = '11px "Silkscreen", "Pixelify Sans", sans-serif'; c.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) { const v = vMax / 1.08 * i / 4, y = Math.round(py(v)) + 0.5; c.strokeStyle = 'rgba(44,68,104,.6)'; c.beginPath(); c.moveTo(X + L, y); c.lineTo(X + Wd - R, y); c.stroke(); c.fillStyle = '#a0a5ad'; c.textAlign = 'right'; c.fillText(v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v * 10) / 10), X + L - 6, y); }
    c.textAlign = 'center'; for (let i = 0; i <= 4; i++) { const t = tMax * i / 4; c.fillText(fmtT(t), px(t), Y + Ht - B / 2); }
    for (const id of ids) { c.strokeStyle = TEAM[id].main; c.lineWidth = id === G.ME ? 3 : 2; c.beginPath(); S.forEach((r, i) => { const x = px(r.t), y = py(r[id]?.[key] || 0); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
    c.lineWidth = 1; c.textAlign = 'start';
  }
  // Teilbild: Titel, Karte, Tabelle in Kurzform, Graph
  function shareImage() {
    const cv = document.createElement('canvas'), ids = endRows(); cv.width = 1080; cv.height = 300 + ids.length * 44 + 330; const c = cv.getContext('2d');
    c.fillStyle = '#16253f'; c.fillRect(0, 0, cv.width, cv.height); c.strokeStyle = '#ffe14d'; c.lineWidth = 8; c.strokeRect(4, 4, cv.width - 8, cv.height - 8);
    c.font = '600 64px "Silkscreen", "Pixelify Sans", sans-serif'; c.textAlign = 'center'; c.fillStyle = G.stats.win ? '#0c4a14' : '#5a0a0a'; c.fillText(G.stats.win ? 'Sieg!' : 'Niederlage', cv.width / 2 + 5, 105); c.fillStyle = G.stats.win ? '#4dff6a' : '#ff3b3b'; c.fillText(G.stats.win ? 'Sieg!' : 'Niederlage', cv.width / 2, 100);
    c.fillStyle = '#f4f7fb'; c.font = '28px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText(`Pixelfront · ${MAP_NAMES[G.mapInfo.type]} ${G.W}×${G.D} · Seed ${G.mapOpts.seed}`, cv.width / 2, 160);
    c.fillStyle = '#c9d3e0'; c.font = '24px "Silkscreen", "Pixelify Sans", sans-serif'; c.fillText(`Dauer ${fmtT(G.simTime)}`, cv.width / 2, 200);
    c.textAlign = 'left'; c.font = '26px "Silkscreen", "Pixelify Sans", sans-serif'; let y = 260;
    for (const id of ids) { const s = G.stT(id); c.fillStyle = TEAM[id].main; c.fillRect(60, y - 14, 20, 20); c.fillStyle = '#f4f7fb'; c.fillText(teamLabel(id), 96, y + 2);
      c.textAlign = 'right'; c.fillStyle = '#ffe14d'; c.fillText(`${scoreOf(id).toLocaleString('de-DE')} P`, 1020, y + 2); c.fillStyle = '#c9d3e0'; c.fillText(`${s.killN + s.killB} zerstört · ${s.lostN} verloren`, 840, y + 2); c.textAlign = 'left'; y += 44; }
    drawGraph(c, 40, y + 10, 1000, 300, endGraphKey);
    return cv;
  }
  WIDE_END.addEventListener('change', () => { if (!G.$('end').hidden) renderEnd(); });
  G.$('end').addEventListener('click', e => { const b = e.target.closest('.etabs button'); if (b) { endGraphKey = b.dataset.g; renderEnd(); } });
  G.$('endShare').addEventListener('click', async () => {
    const text = `Pixelfront: ${G.stats.win ? 'Sieg' : 'Niederlage'} nach ${fmtT(G.simTime)} mit ${scoreOf(G.ME).toLocaleString('de-DE')} Punkten (${MAP_NAMES[G.mapInfo.type]} ${G.W}×${G.D}, Seed ${G.mapOpts.seed}). Gleiche Karte nachspielen:`, url = replayUrl();
    const blob = await new Promise(r => shareImage().toBlob(r, 'image/png')), file = blob && new File([blob], 'pixelfront-ergebnis.png', { type: 'image/png' });
    try {
      if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: 'Pixelfront', text: `${text} ${url}` });
      if (navigator.share) return await navigator.share({ title: 'Pixelfront', text, url });
    } catch (err) { if (err?.name === 'AbortError') return; }
    if (blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pixelfront-ergebnis.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    try { await navigator.clipboard.writeText(`${text} ${url}`); G.toast('Bild gespeichert, Text mit Link kopiert'); } catch (_) { G.toast('Bild gespeichert'); }
  });
  G.$('endReveal').addEventListener('click', () => { G.revealAll = true; G.$('end').hidden = true; G.$('endBack').hidden = false; G.updateFog(true); G.toast('Ganze Karte aufgedeckt'); });
  G.$('endBack').addEventListener('click', () => { G.$('endBack').hidden = true; G.$('end').hidden = false; });
  G.$('endReplay').addEventListener('click', () => { if(G.labBattleState)return G.restartLabBattle(); if (G.cardMode) return G.startCards(G.mapOpts.seed); G.$('end').hidden = true; const ps = Object.values(G.players); G.lobby = ps.map(({ site, ...p }) => p); if (ps.every(p => p.site >= 0)) G.previewSlots = ps.map(p => p.site); else G.previewSlots = G.chooseStarts(G.lobby) || G.previewSlots; G.closeMenu(); }); // gleiche Startplätze, auch nach geladenem Spielstand
  // Nachspiel-Link: ?seed=…&type=…&size=…&format=…&p=blue:1:,red:2:normal öffnet die Kartenwahl mit diesen Einstellungen
  function readReplayLink() {
    const q = new URLSearchParams(location.search); if (!q.has('seed')) return false;
    Object.assign(G.mapOpts, { seed: +q.get('seed') | 0, type: q.get('type') || G.mapOpts.type, baseAccess:q.get('baseAccess')==='1', biome: biomeId(q.get('biome')), landforms: q.get('landforms') === '1', landformStyle: q.get('landformStyle') === '2' ? 2 : 1, urbanStyle: q.get('urbanStyle') === '2' ? 2 : 1, size: +q.get('size') || G.mapOpts.size, format: +q.get('format') || G.mapOpts.format });
    const ps = (q.get('p') || '').split(',').map(s => s.split(':')).filter(([id]) => TEAM[id]).map(([id, side, level]) => ({ id, side: +side || 1, ...(level && AI_LEVELS[level] ? { level } : { human: true }) }));
    if (ps.some(p => p.human) && ps.length >= 2) G.lobby = ps;
    history.replaceState(null, '', location.pathname); G.openMenu(false); G.toast('Karte aus Link geladen – Start drücken'); return true;
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) G.saveGame(); });

  return { fmtT, readReplayLink, renderEnd };
}
