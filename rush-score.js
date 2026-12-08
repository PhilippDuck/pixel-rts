// Rush-Punkteanzeige (#rushScore): Balken je Seite mit Trend, Türme/Bohrinseln, Restzeit-Prognose bis Sieg oder
// Niederlage (Warnung, Herzschlag, farbiger Rand, Ton bei Zustandswechsel). `G` liefert die Live-Werte aus game.js.
import { TEAM, colorNames } from './game-data.js';
export function createRushScore(G) {
  const rushName = team => team === G.ME ? 'Du' : colorNames[team];
  let rushScoreView = null;
  new ResizeObserver(([entry]) => {
    document.body.style.setProperty('--rush-score-height', `${entry.target.offsetHeight}px`);
  }).observe(G.$('rushScore'));
  let rushForecastState = null, rushForecastAt = -Infinity, rushHeartAt = -Infinity, rushForecastMatch = null;
  function clearRushForecast() {
    rushForecastState = null; rushForecastAt = rushHeartAt = -Infinity; rushForecastMatch = null;
    const el = G.$('rushForecast'), edge = G.$('rushEdge');
    el.hidden = true; edge.hidden = true; edge.className = '';
  }
  function renderRushForecast(state) {
    if (!G.cardMode || G.eco.over || G.menuOpen || G.demo) { clearRushForecast(); return; }
    const now = performance.now(), running = !G.params.paused && !document.hidden;
    if (rushForecastMatch !== state) { clearRushForecast(); rushForecastMatch = state; }
    if (now - rushForecastAt < 350) return;
    rushForecastAt = now;
    const prediction = G.cards.endForecast(G.simTime), speed = Math.max(.01, G.params.speed * G.GAME_SPEED);
    const eta = prediction ? prediction.seconds / speed : Infinity;
    const ownHq = G.units.find(u => u.alive && u.team === G.ME && u.type === 'hq');
    const enemyHq = G.units.find(u => u.alive && !G.allied(u.team, G.ME) && u.type === 'hq' && G.visibleAt(u.pos));
    const criticalHq = u => u && u.hp / u.def.hp <= .18 && G.simTime - (u.hitAt ?? -99) < 6;
    const near = eta <= (rushForecastState ? 55 : 40);
    let kind = null, critical = false, text = '';
    if (criticalHq(ownHq)) { kind = 'lose'; critical = true; text = 'Hauptquartier in Gefahr!'; }
    else if (near) {
      kind = G.allied(prediction.team, G.ME) ? 'lose' : 'win'; critical = eta <= 15;
      const seconds = Math.max(5, Math.ceil(eta / 5) * 5);
      text = kind === 'lose' ? `Niederlage droht · ca. ${seconds} s` : `Sieg in Sicht · ca. ${seconds} s`;
    } else if (criticalHq(enemyHq)) { kind = 'win'; critical = true; text = 'Gegnerisches HQ kurz vor Zerstörung!'; }
    const el = G.$('rushForecast'), edge = G.$('rushEdge'), previous = rushForecastState;
    if (!kind) { el.hidden = true; edge.hidden = true; edge.className = ''; rushForecastState = null; rushHeartAt = -Infinity; return; }
    const profile = G.params.graphics, reduced = profile === 'save' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.hidden = false; if (el.textContent !== text) el.textContent = text; if (el.dataset.kind !== kind) el.dataset.kind = kind;
    const edgeClass = kind + (critical ? ' critical' : '') + (reduced || !running ? ' still' : '');
    edge.hidden = false; if (edge.className !== edgeClass) edge.className = edgeClass;
    if (running && kind !== previous) { if (kind === 'win') G.uiSfx('rushWinNear'); else G.uiSfx('rushWarning'); }
    if (kind === 'lose' && critical && running && now - rushHeartAt >= 1700) { rushHeartAt = now; G.uiSfx('rushHeart'); }
    rushForecastState = kind;
  }
  function renderRushScore(state) {
    if(G.defenseState()){G.renderDefense();return;}
    const teams = Object.keys(state.teams).sort((a, b) => Number(b === G.ME) - Number(a === G.ME));
    if (rushScoreView?.state !== state) {
      const points = G.$('rushPoints');
      points.innerHTML = teams.map(team => `<div class="rushPoint" style="--side:${TEAM[team].main}">
        <span>${rushName(team)}</span><span class="rushValue">
          <span class="rushTrack" aria-hidden="true"><span class="rushFill"></span></span><b></b>
          <span class="rushTrend" role="img"><svg viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M6 1 11 6H8v5H4V6H1z"/></svg></span>
        </span></div>`).join('');
      rushScoreView = { state, rows: Array.from(points.children, el => ({
        el, fill: el.querySelector('.rushFill'), number: el.querySelector('b'), arrow: el.querySelector('.rushTrend'),
        trend: '', until: 0
      })) };
    }
    const now = performance.now(), scale = Math.max(G.cards.waitCap(), ...teams.map(team => state.teams[team].pts));
    for (const [i, team] of teams.entries()) {
      const row = rushScoreView.rows[i], pts = state.teams[team].pts;
      if (row.pts !== undefined && pts !== row.pts) {
        row.trend = pts > row.pts ? 'up' : 'down';
        row.until = now + 800;
      }
      row.pts = pts;
      const trend = now < row.until ? row.trend : '';
      if (row.el.dataset.trend !== trend) {
        row.el.dataset.trend = trend;
        row.arrow.setAttribute('aria-label', trend === 'up' ? 'Punkte steigen' : trend === 'down' ? 'Punkte fallen' : '');
      }
      row.fill.style.setProperty('--fill', pts / scale);
      const number = String(Math.ceil(pts));
      if (row.number.textContent !== number) row.number.textContent = number;
    }

    const towerKey = G.derricks.map(d => d.owner ?? '-').join(',');
    if (rushScoreView.towerKey !== towerKey) {
      rushScoreView.towerKey = towerKey;
      const icons = [], counts = [];
      for (const owner of [...teams, null]) {
        const n = G.derricks.filter(d => (d.owner || null) === owner).length;
        if (!n) continue;
        counts.push(`${owner ? rushName(owner) : 'Neutral'} ${n}`);
        const icon = `<svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"${owner ? ` style="color:${TEAM[owner].main}"` : ''}><path d="M3 1h6v2H8l2 8H8L7 7H5l-1 4H2l2-8H3zm2 4h2l-.5-2h-1z M1 11h10v2H1z" fill="currentColor"/></svg>`;
        icons.push(`<span class="rushTowerGroup">${icon.repeat(n)}<b class="rushTowerCount">${n}</b></span>`);
      }
      G.$('rushTowers').innerHTML = `<div class="rushTowerRow"><span aria-hidden="true">Türme</span><span class="rushTowerIcons" role="img" aria-label="Türme: ${counts.join(', ')}">${icons.join('')}</span></div>`;
    }
    renderRushForecast(state);
    const timers = G.cardTimers(state.teams[G.ME]);
    if (rushScoreView.timers !== timers) { rushScoreView.timers = timers; G.$('rushTimers').innerHTML = timers; }
  }

  return { clearRushForecast, renderRushScore };
}
