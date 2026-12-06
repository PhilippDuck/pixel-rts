// Booster öffnen (Rush-Belohnung nach einem Sieg): Paket schütteln und aufreißen, Karten verdeckt austeilen,
// als einzelner Kartenstapel aufdecken und nach links/rechts weiterwischen, danach Übersicht.
// In der Übersicht darf eine reguläre Karte abgelehnt werden. Reine Oberfläche: das Ergebnis geht an onDone.
//
// openPack({ pack, tile(id, label), detail(id), packImg, sfx(kind), effects, onDone(rejectIndex) })
export function openPack({ pack, tile, detail, packImg, sfx = () => {}, effects = 'balanced', showIntro = false, onIntro, onDone }) {
  if (document.getElementById('pack') || !pack.length) return;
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
  let phase = 'pack', rejected = -1, busy = false, current = 0, gesture = null, ignoreClickUntil = 0;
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
  // 2) Eine einzige große Karte: erst aufdecken, dann weiterwischen.
  function cardMarkup(it, index, open = false) {
    return `<div class="pk-card${it.kind === 'new' ? ' new' : ''}${open ? ' flipped' : ''}" data-n="${index}" data-rarity="${it.rarity}" role="button" aria-label="${open ? 'Karte aufgedeckt' : 'Karte aufdecken'}">
      <div class="pk-rays"></div><div class="pk-in"><div class="pk-back"><img src="${packImg}" alt=""></div><div class="pk-front"${open ? '' : ' aria-hidden="true"'}>${open ? tile(it.id, it.label) : ''}</div></div>
      ${it.kind === 'new' ? '<span class="pk-badge">Neu!</span>' : ''}</div>`;
  }
  function deal() { root.classList.add('single'); showCurrent(); }
  function showCurrent() {
    if (current >= items.length) { summary(); return; }
    phase = 'covered'; busy = false; gesture = null;
    $('.pk-title').textContent = `Karte ${current + 1} von ${items.length}`;
    // Tatsächliche Restkarten hinter der aktuellen Karte, von hinten nach vorne.
    const remaining = items.length - current - 1;
    grid.innerHTML = cardMarkup(items[current], current) + Array.from({ length: remaining }, (_, i) => {
      const depth = remaining - i;
      return `<span class="pk-stack-layer" aria-hidden="true" style="--depth:${depth}"></span>`;
    }).join('');
    hint.textContent = 'Tippe die Karte an';
    btns.innerHTML = '<button class="pk-next">Karte aufdecken</button>';
    btns.querySelector('.pk-next').addEventListener('click', flip);
    if (!reduced) grid.firstElementChild.classList.add('pk-enter');
    sfx('deal');
  }
  function flip() {
    if (phase !== 'covered') return;
    const index = current, c = grid.firstElementChild, it = items[index], rank = ranks[it.rarity];
    if (!c || revealed.has(index)) return;
    phase = 'turning'; btns.querySelector('.pk-next').disabled = true;
    c.classList.remove('pk-enter');
    const reveal = () => {
      if (phase !== 'turning' || current !== index || revealed.has(index)) return;
      const front = c.querySelector('.pk-front'); front.innerHTML = tile(it.id, it.label);
      const description = front.querySelector('.ci small');
      if (description && detail) description.textContent = detail(it.id);
      front.removeAttribute('aria-hidden');
      revealed.add(index); c.classList.remove('charging'); c.classList.add('flipped');
      c.setAttribute('aria-label', 'Karte aufgedeckt');
      if (rank >= 2 && !reduced) c.classList.add('shine');
      sfx(['flip', 'rareCard', 'epicCard', 'newCard'][rank]);
      if (rank > 0) sparks(c, palette[it.rarity], [0, 10, 20, 32][rank], 75 + rank * 35);
      if (rank === 3 && quality && !reduced) later(400, () => sparks(c, palette.legendary, 14, 130));
      const ready = () => {
        if (current !== index || phase !== 'turning') return;
        phase = 'view'; hint.textContent = 'Nach links oder rechts wischen';
        btns.innerHTML = `<button class="pk-next primary">${index + 1 === items.length ? 'Zur Übersicht' : 'Nächste Karte'}</button>`;
        btns.querySelector('.pk-next').addEventListener('click', () => advance(1));
      };
      if (reduced) ready(); else later(550, ready);
    };
    if (rank === 3 && !reduced) { c.classList.add('charging'); sfx('charge'); later(quality ? 800 : 450, reveal); }
    else reveal();
  }
  function advance(direction) {
    if (phase !== 'view' || !revealed.has(current)) return;
    const c = grid.firstElementChild;
    phase = 'leaving'; gesture = null; ignoreClickUntil = performance.now() + 350;
    btns.querySelector('.pk-next').disabled = true;
    c.classList.remove('shine', 'pk-drag', 'pk-enter');
    if (!reduced) { c.style.transform = `translateX(${direction * Math.max(innerWidth, 540)}px) rotate(${direction * 15}deg)`; c.style.opacity = '0'; }
    later(reduced ? 0 : 260, () => { current++; showCurrent(); });
  }
  function resetDrag(c) { if (!c) return; c.classList.remove('pk-drag'); c.style.transform = ''; c.style.opacity = ''; }
  grid.addEventListener('pointerdown', e => {
    if (phase !== 'view' || !e.isPrimary || e.button !== 0 || !e.target.closest('.pk-card')) return;
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
  });
  grid.addEventListener('pointermove', e => {
    if (phase !== 'view' || gesture?.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y, c = grid.firstElementChild;
    if (!gesture.dragging && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
      gesture.dragging = true; c.classList.remove('shine', 'pk-enter'); c.classList.add('pk-drag');
      c.setPointerCapture?.(e.pointerId);
    }
    if (gesture.dragging && !reduced) c.style.transform = `translateX(${dx}px) rotate(${Math.max(-14, Math.min(14, dx / 18))}deg)`;
  });
  grid.addEventListener('pointerup', e => {
    if (gesture?.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y, c = grid.firstElementChild;
    const threshold = Math.min(90, Math.max(48, c.offsetWidth * .2));
    gesture = null;
    if (Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.2) advance(Math.sign(dx));
    else resetDrag(c);
  });
  grid.addEventListener('pointercancel', e => { if (gesture?.id === e.pointerId) { gesture = null; resetDrag(grid.firstElementChild); } });

  // 3) Erst nach dem Wegwischen der letzten aufgedeckten Karte in die Übersicht.
  function summary() {
    if (phase !== 'leaving' || revealed.size !== items.length) return;
    phase = 'summary'; root.classList.remove('single'); root.classList.add('sum');
    grid.innerHTML = items.map((it, n) => cardMarkup(it, n, true)).join('');
    const canReject = items.some(it => it.kind === 'more');
    $('.pk-title').textContent = 'Neu in deinem Stapel';
    hint.textContent = canReject ? 'Eine reguläre Karte darfst du ablehnen – antippen. Erneut tippen nimmt sie doch.' : '';
    btns.innerHTML = '<button class="pk-take primary">In den Stapel</button>';
    btns.querySelector('.pk-take').addEventListener('click', done);
    if (showIntro && canReject) introduceReject();
  }
  function introduceReject() {
    phase = 'intro';
    const guide = document.createElement('div'); guide.className = 'pk-guide'; guide.setAttribute('role', 'dialog'); guide.setAttribute('aria-label', 'Booster-Tipp');
    guide.innerHTML = `<div class="pk-guide-box"><b>Dein Booster, deine Wahl</b><p>Du kannst <strong>eine bereits bekannte Karte</strong> ablehnen, wenn du sie nicht in deinem Stapel haben möchtest.</p><p>Tippe auf die Karte, um sie zu markieren. Ein zweiter Tipp nimmt sie wieder an. Neue Karten bleiben immer erhalten.</p><small>Du kannst auch einfach alle Karten behalten.</small><button class="primary">Verstanden</button></div>`;
    root.appendChild(guide);
    guide.querySelector('button').focus();
    guide.querySelector('button').addEventListener('click', () => { guide.remove(); phase = 'summary'; onIntro?.(); });
  }
  function toggleReject(c) {
    const n = +c.dataset.n; if (phase !== 'summary' || revealed.size !== items.length || !revealed.has(n)) return;
    if (items[n].kind !== 'more') { c.classList.add('nope'); later(400, () => c.classList.remove('nope')); return; }
    rejected = rejected === n ? -1 : n; sfx(rejected === n ? 'reject' : 'flip');
    grid.querySelectorAll('.pk-card').forEach(e => e.classList.toggle('rejected', +e.dataset.n === rejected));
  }
  function done() { if (phase !== 'summary' || revealed.size !== items.length) return; phase = 'done'; sfx('done'); root.classList.add('out'); later(reduced ? 0 : 220, () => { root.remove(); removeEventListener('keydown', key, true); onDone?.(rejected >= 0 ? items[rejected].i : -1); }); }

  packEl.addEventListener('click', e => { e.stopPropagation(); open(); });
  grid.addEventListener('click', e => {
    const c = e.target.closest('.pk-card'); if (!c) return; e.stopPropagation();
    if (performance.now() < ignoreClickUntil) return;
    if (phase === 'summary') toggleReject(c); else if (phase === 'covered') flip();
  });
  root.addEventListener('click', e => { e.stopPropagation(); });
  const key = e => {
    if (!root.isConnected) return removeEventListener('keydown', key, true);
    e.stopImmediatePropagation(); if (![' ', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); if (e.repeat || e.key === 'Escape') return;
    const arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (phase === 'intro') { if (!arrow) root.querySelector('.pk-guide button')?.click(); return; }
    if (phase === 'view') advance(e.key === 'ArrowLeft' ? -1 : 1);
    else if (!arrow && phase === 'pack') open();
    else if (!arrow && phase === 'covered') flip();
    else if (!arrow && phase === 'summary') done();
  };
  addEventListener('keydown', key, true);
}
