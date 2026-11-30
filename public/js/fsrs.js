// FSRS (Free Spaced Repetition Scheduler, v4.5) : l'algorithme de répétition espacée d'Anki.
// Il modélise, pour chaque carte, une stabilité S (jours avant de passer à 90 % de chances de s'en souvenir)
// et une difficulté D (1 à 10), et planifie la prochaine révision pour garder 90 % de rétention.
// Notes : 1 = oublié, 2 = difficile, 3 = bien, 4 = facile.

const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5;
const FACTOR = 19 / 81;
export const RETENTION = 0.9;
const DAY = 86400000;

const clampD = (d) => Math.min(10, Math.max(1, d));
const initStability = (g) => Math.max(0.1, W[g - 1]);
const initDifficulty = (g) => clampD(W[4] - (g - 3) * W[5]);

export function retrievability(elapsedDays, stability) {
  return Math.pow(1 + (FACTOR * elapsedDays) / stability, DECAY);
}

function nextInterval(stability) {
  const days = (stability / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1);
  return Math.min(365, Math.max(1, Math.round(days)));
}

function nextDifficulty(d, g) {
  const next = d - W[6] * (g - 3);
  return clampD(W[7] * initDifficulty(4) + (1 - W[7]) * next);
}

function recallStability(d, s, r, g) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hard * easy);
}

function forgetStability(d, s, r) {
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]));
}

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Anciennes cartes (boîtes de Leitner) : on reprend une stabilité approchée.
const LEGACY_BOX_DAYS = [1, 1, 3, 7, 15, 30];

export function schedule(card, grade, now = Date.now()) {
  const c = { right: 0, wrong: 0, reps: 0, lapses: 0, ...(card || {}) };
  if (c.s == null && c.box != null) {
    c.s = LEGACY_BOX_DAYS[c.box] || 1;
    c.d = 5;
  }
  if (c.s == null || (!c.reps && c.last == null)) {
    c.s = initStability(grade);
    c.d = initDifficulty(grade);
  } else {
    const elapsed = c.last != null ? Math.max(0, (now - c.last) / DAY) : 0;
    const r = retrievability(elapsed, c.s);
    c.d = nextDifficulty(c.d, grade);
    c.s = grade === 1 ? forgetStability(c.d, c.s, r) : recallStability(c.d, c.s, r, grade);
  }
  c.reps++;
  if (grade === 1) {
    c.lapses++;
    c.wrong++;
  } else c.right++;
  c.lastOk = grade > 1;
  c.lastGrade = grade;
  c.last = now;
  const interval = grade === 1 ? 1 : nextInterval(c.s);
  c.interval = interval;
  c.due = dayKey(new Date(now + interval * DAY));
  delete c.box;
  if (c.lastOk) delete c.resolved;
  return c;
}

// Probabilité actuelle de s'en souvenir (pour repérer les notions fragiles).
export function recallNow(card, now = Date.now()) {
  if (!card?.s || !card.last) return null;
  return retrievability((now - card.last) / DAY, card.s);
}

export function intervalLabel(days) {
  if (days <= 1) return 'demain';
  if (days < 30) return `dans ${days} j`;
  if (days < 365) return `dans ${Math.round(days / 30)} mois`;
  return 'dans 1 an';
}

// Aperçu des intervalles pour chaque note (affiché sous les boutons).
export function preview(card, now = Date.now()) {
  return [1, 2, 3, 4].map((g) => schedule(card, g, now).interval);
}
