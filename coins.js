// Sold (Spielwährung der Rush-Karriere, intern „coins“): Jede Partie bringt Sold nach Ergebnis und Leistung, Booster werden im Shop gekauft.
// Eichung: durchschnittlicher Sieg ≈ 1 Booster, überragender Sieg ≈ 1,5, zwei normale Niederlagen ≈ 1, krasse Niederlage ≈ ⅓.
export const BOOSTER_PRICE = 100;
export const SHOP = [
  { id: 'standard', name: 'Booster', price: BOOSTER_PRICE, desc: '4 Karten, mindestens eine neue', stars: 1 },
  { id: 'elite', name: 'Elite-Booster', price: 250, desc: '4 Karten, sicher eine epische, mehr Chance auf legendär', stars: 3, epic: true }
];
// Sieg: Grundbetrag je Sternwertung, dazu je Auszeichnung ein kleiner Bonus
const WIN_COINS = { 1: 80, 1.5: 95, 2: 110, 2.5: 125, 3: 140 };
export const AWARD_COINS = 5, AWARD_MAX = 3;
const clamp01 = n => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const round5 = n => Math.round(n / 5) * 5;
// Niederlage: Wie knapp war es? 60 % Restpunkte des Gegners (wenig = knapp), 40 % eigene Rundenwertung.
export const LOSS_MIN = 30, LOSS_MAX = 65;
export function lossQuality(score, foeLeft) { return .6 * (1 - clamp01(foeLeft)) + .4 * clamp01(score / 100); }
export function matchCoins({ win, stars = 1, score = 0, awards = 0, foeLeft = 1 } = {}) {
  if (win) {
    const base = WIN_COINS[stars] ?? WIN_COINS[1], bonus = AWARD_COINS * Math.min(AWARD_MAX, awards);
    return { coins: base + bonus, base, bonus };
  }
  const q = lossQuality(score, foeLeft), coins = Math.max(LOSS_MIN, Math.min(LOSS_MAX, round5(LOSS_MIN + 45 * q)));
  return { coins, base: coins, bonus: 0, label: coins >= 55 ? 'Knappe Niederlage' : coins >= 40 ? 'Niederlage' : 'Klare Niederlage' };
}
// Sold-Symbol: gestanzte Pixel-Münze mit Stern als Inline-SVG (keine Emojis)
export const COIN_SVG = '<svg class="coinIco" viewBox="0 0 12 12" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges"><path fill="#8a5a10" d="M4 0h4v1h2v1h1v2h1v4h-1v2h-1v1H8v1H4v-1H2v-1H1V8H0V4h1V2h1V1h2z"/><path fill="#f2c14a" d="M4 1h4v1h2v2h1v4h-1v2H8v1H4v-1H2V8H1V4h1V2h2z"/><path fill="#ffe89a" d="M4 2h2v1H3v2H2V4h1V3h1z"/><path fill="#8a5a10" d="M5 2h2v2h3v1H9v1H8v1h1v2H8V8H4v1H3V7h1V6H3V5H2V4h3z"/></svg>';
