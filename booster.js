// Booster öffnen (Rush-Belohnung nach einem Sieg): Paket schütteln und aufreißen, Karten verdeckt austeilen,
// einzeln aufdecken (höchste Seltenheit zuletzt, Effekte je Grafikprofil), danach Übersicht.
// In der Übersicht darf eine reguläre Karte abgelehnt werden. Reine Oberfläche: das Ergebnis geht an onDone.
//
// openPack({ pack: [{ id, kind: 'new' | 'more', label }], tile(id, label), packImg, newImg, sfx(kind), onDone(rejectIndex) })
export function openPack({ pack, tile, packImg, newImg, sfx = () => {}, effects = 'balanced', onDone }) {
  if (document.getElementById('pack')) return;
  const ranks = { common: 0, rare: 1, epic: 2, legendary: 3 };
  const palette = { common: ['#cbd5e1'], rare: ['#60a5fa', '#bfdbfe'], epic: ['#a855f7', '#e9d5ff', '#fff'], legendary: ['#ffe14d', '#fff3a8', '#ffb43a', '#fff'] };
  const reduced = effects === 'save' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const quality = effects === 'quality';
  // Höchste Seltenheit zuletzt; bei Gleichstand neue Karte zuletzt.
  const items = pack.map((p, i) => ({ ...p, rarity: p.rarity || 'common', i })).sort((a, b) => ranks[a.rarity] - ranks[b.rarity] || (a.kind === 'new') - (b.kind === 'new'));
  const root = document.createElement('div'); root.id = 'pack'; root.dataset.effects = reduced ? 'save' : effects; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Booster öffnen');
  root.innerHTML = `<div class="pk-flash"></div>
    <div class="pk-title">Sieg! Dein Booster</div>
    <div class="pk-stage">
      <button class="pk-pack" aria-label="Booster öffnen"><span class="pk-crimp"></span><img src="${packImg}" alt=""><b>Pixelfront</b><small>Booster · ${items.length} Karten</small><span class="pk-crimp b"></span></button>
      <div class="pk-cards"></div>
    </div>
    <div class="pk-hint">Tippen zum Öffnen</div>
    <div class="pk-btns"></div>`;
  document.body.appendChild(root);
  const $ = s => root.querySelector(s), packEl = $('.pk-pack'), grid = $('.pk-cards'), hint = $('.pk-hint'), btns = $('.pk-btns');
  let phase = 'pack', rejected = -1, busy = false, charging = null;
  const revealed = new Set(); // Nur erfolgreich aufgedeckte Karten zählen; CSS-Klassen sind reine Darstellung.
  const later = (ms, f) => setTimeout(() => { if (root.isConnected) f(); }, ms);

  // Funken: kleine Pixel fliegen aus der Mitte eines Elements
  function sparks(el, colors, n = 18, far = 120) {
    if (reduced) return;
    n = Math.ceil(n * (quality ? 1 : 0.5));
    const r = el.getBoundingClientRect(), box = document.createElement('div'); box.className = 'pk-sparks'; box.style.left = `${r.left + r.width / 2}px`; box.style.top = `${r.top + r.height / 2}px`;
    for (let k = 0; k < n; k++) { const s = document.createElement('i'), a = Math.random() * Math.PI * 2, d = far * (0.5 + Math.random() * 0.7); s.style.setProperty('--dx', `${Math.cos(a) * d}px`); s.style.setProperty('--dy', `${Math.sin(a) * d}px`); s.style.background = colors[k % colors.length]; s.style.animationDelay = `${Math.random() * 0.12}s`; box.appendChild(s); }
    root.appendChild(box); later(1300, () => box.remove());
  }

  // 1) Paket öffnen: schütteln, Blitz, Karten fliegen verdeckt heraus
  function open() {
    if (phase !== 'pack' || busy) return; busy = true;
    if (reduced) { sfx('flip'); packEl.remove(); deal(); return; }
    sfx('packShake');
    packEl.classList.add('shake'); hint.textContent = '';
    later(750, () => {
      sfx('packBurst'); root.classList.add('flash'); sparks(packEl, ['#ffe14d', '#fff', '#ff9f43', '#8fc1ff'], 26, 170);
      packEl.classList.add('burst');
      later(260, () => { packEl.remove(); deal(); });
    });
  }
  function deal() {
    phase = 'dealing'; busy = true;
    grid.innerHTML = items.map((it, n) => `<div class="pk-card${it.kind === 'new' ? ' new' : ''}" data-n="${n}" data-rarity="${it.rarity}" role="button" aria-label="Karte aufdecken">
      <div class="pk-rays"></div><div class="pk-in"><div class="pk-back"><img src="${it.kind === 'new' ? newImg : packImg}" alt=""></div><div class="pk-front" aria-hidden="true"></div></div>
      ${it.kind === 'new' ? '<span class="pk-badge">Neu!</span>' : ''}</div>`).join('');
    if (!reduced) {
      const stage = $('.pk-stage').getBoundingClientRect(), cx = stage.left + stage.width / 2, cy = stage.top + stage.height / 2;
      grid.querySelectorAll('.pk-card').forEach((c, n) => { const r = c.getBoundingClientRect(); c.style.transform = `translate(${cx - r.left - r.width / 2}px, ${cy - r.top - r.height / 2}px) scale(.35) rotate(${(n - 1.5) * 12}deg)`; c.style.opacity = '0'; });
      requestAnimationFrame(() => requestAnimationFrame(() => { if (phase !== 'dealing') return; grid.querySelectorAll('.pk-card').forEach((c, n) => { c.style.transition = `transform .5s cubic-bezier(.2,1.3,.4,1) ${n * 0.13}s, opacity .2s ${n * 0.13}s`; c.style.transform = ''; c.style.opacity = '1'; later(n * 130, () => sfx('deal')); }); }));
    }
    const ready = () => {
      phase = 'cards'; busy = false; grid.classList.remove('dealing');
      grid.querySelectorAll('.pk-card').forEach(c => { c.style.transition = ''; c.style.transform = ''; c.style.opacity = ''; });
      hint.textContent = 'Tippe eine Karte an, um sie aufzudecken';
    };
    if (reduced) ready();
    else { grid.classList.add('dealing'); hint.textContent = 'Karten werden ausgeteilt …'; later(550 + 130 * Math.max(0, items.length - 1), ready); }
  }

  // 2) Aufdecken: Effekte richten sich nach Seltenheit und Grafikprofil.
  function flip(c) {
    if (phase !== 'cards' || !c || charging !== null) return;
    const index = Number(c.dataset.n), it = items[index];
    if (!it || revealed.has(index)) return;
    const rank = ranks[it.rarity];
    const reveal = () => {
      if (phase !== 'cards' || revealed.has(index)) return;
      const front = c.querySelector('.pk-front'); front.innerHTML = tile(it.id, it.label); front.removeAttribute('aria-hidden');
      revealed.add(index); charging = null;
      c.classList.remove('charging'); c.classList.add('flipped');
      c.setAttribute('aria-label', 'Karte aufgedeckt');
      if (rank >= 2 && !reduced) c.classList.add('shine');
      sfx(['flip', 'rareCard', 'epicCard', 'newCard'][rank]);
      if (rank > 0) sparks(c, palette[it.rarity], [0, 10, 20, 32][rank], 75 + rank * 35);
      if (rank === 3 && quality && !reduced) later(400, () => sparks(c, palette.legendary, 14, 130));
      check();
    };
    if (rank === 3 && !reduced) { charging = index; c.classList.add('charging'); sfx('charge'); later(quality ? 800 : 450, reveal); }
    else reveal();
  }
  function nextCard() {
    if (phase !== 'cards' || charging !== null) return;
    const index = items.findIndex((_, i) => !revealed.has(i));
    if (index !== -1) flip(grid.querySelector(`[data-n="${index}"]`));
  }
  function check() {
    if (phase !== 'cards') return;
    if (revealed.size !== items.length) {
      hint.textContent = `${revealed.size} / ${items.length} aufgedeckt · Tippe die nächste Karte an`;
      return;
    }
    phase = 'revealed'; hint.textContent = ''; later(reduced ? 0 : 700, summary);
  }

  // 3) Übersicht: alle Karten mit Hinweis (neu bzw. ×n → ×n+1), eine reguläre darf abgelehnt werden
  function summary() {
    if (phase !== 'revealed' || revealed.size !== items.length) return; phase = 'summary'; root.classList.add('sum');
    grid.querySelectorAll('.pk-card').forEach(c => { c.classList.remove('charging', 'shine'); });
    const canReject = items.some(it => it.kind === 'more');
    $('.pk-title').textContent = 'Neu in deinem Stapel';
    hint.textContent = canReject ? 'Eine reguläre Karte darfst du ablehnen – antippen. Erneut tippen nimmt sie doch.' : '';
    btns.innerHTML = '<button class="pk-take primary">In den Stapel</button>';
    btns.querySelector('.pk-take').addEventListener('click', done);
  }
  function toggleReject(c) {
    const n = +c.dataset.n; if (phase !== 'summary' || revealed.size !== items.length || !revealed.has(n)) return;
    if (items[n].kind !== 'more') { c.classList.add('nope'); later(400, () => c.classList.remove('nope')); return; }
    rejected = rejected === n ? -1 : n; sfx(rejected === n ? 'reject' : 'flip');
    grid.querySelectorAll('.pk-card').forEach(e => e.classList.toggle('rejected', +e.dataset.n === rejected));
  }
  function done() { if (phase !== 'summary' || revealed.size !== items.length) return; phase = 'done'; sfx('done'); root.classList.add('out'); later(reduced ? 0 : 220, () => { root.remove(); removeEventListener('keydown', key, true); onDone?.(rejected >= 0 ? items[rejected].i : -1); }); }

  packEl.addEventListener('click', e => { e.stopPropagation(); open(); });
  grid.addEventListener('click', e => { const c = e.target.closest('.pk-card'); if (!c) return; e.stopPropagation(); if (phase === 'summary') toggleReject(c); else if (phase === 'cards') flip(c); });
  // Nur der gezielte Kartentipp deckt eine Karte auf. Leere Fläche, Esc und Wiederholungstasten lösen keine Karten aus.
  root.addEventListener('click', e => { e.stopPropagation(); });
  const key = e => {
    if (!root.isConnected) return removeEventListener('keydown', key, true);
    e.stopImmediatePropagation(); if (![' ', 'Enter', 'Escape'].includes(e.key)) return;
    e.preventDefault(); if (e.repeat || e.key === 'Escape') return;
    if (phase === 'pack') open(); else if (phase === 'cards') nextCard(); else if (phase === 'summary') done();
  };
  addEventListener('keydown', key, true);
}
