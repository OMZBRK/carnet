// Régularité : jours actifs, série (avec un joker par semaine), carte de chaleur et bilan de la semaine.
// Tout est calculé à partir des données existantes, rien n'est enregistré en plus.
import * as D from './dates.js';
import { profileOf } from './profile.js';
import { upcomingDeadlines, upcomingExams, visibleProjects } from './model.js';

const key = (ms) => D.dayKey(new Date(ms));

// Score d'activité par jour : cartes revues, minutes de travail, missions, partiels blancs, explications.
export function activityByDay(s) {
  const days = {};
  const add = (k, n, field) => {
    const d = (days[k] ||= { score: 0, cards: 0, minutes: 0, missions: 0, other: 0 });
    d[field] += n;
    d.score += field === 'minutes' ? n / 5 : field === 'missions' ? 5 : n;
  };
  for (const c of Object.values(s.cards || {})) if (c?.last) add(key(c.last), 1, 'cards');
  for (const f of s.focus || []) if (f.start && f.minutes) add(key(f.start), f.minutes, 'minutes');
  for (const l of s.logs || []) if (l.date) add(l.date, 2, 'other');
  for (const m of s.mockExams || []) if (m.at) add(key(m.at), 5, 'other');
  for (const f of s.feynman || []) if (f.at) add(key(f.at), 3, 'other');
  for (const iv of s.interviews || []) for (const p of iv.practice || []) if (p.at) add(key(p.at), 3, 'other');
  for (const [k, m] of Object.entries(profileOf(s).missions || {})) if (m?.done) add(k, 1, 'missions');
  return days;
}

const weekId = (d) => D.dayKey(D.startOfWeek(d));

// Série : jours actifs consécutifs. Un jour manqué par semaine (lundi → dimanche) est couvert par un joker.
// Aujourd'hui ne casse pas la série tant qu'il n'est pas fini.
export function streak(s, days = activityByDay(s)) {
  let n = 0;
  let jokersUsed = 0;
  const usedWeeks = new Set();
  let d = D.startOfDay();
  const todayActive = !!days[D.dayKey(d)];
  if (!todayActive) d = D.addDays(d, -1);
  for (let i = 0; i < 400; i++) {
    const k = D.dayKey(d);
    if (days[k]) n++;
    else {
      // Le joker ne sert que s'il relie deux jours actifs (le jour d'avant doit l'être).
      const w = weekId(d);
      const before = days[D.dayKey(D.addDays(d, -1))];
      if (usedWeeks.has(w) || n === 0 || !before) break;
      usedWeeks.add(w);
      jokersUsed++;
    }
    d = D.addDays(d, -1);
  }
  const thisWeekJoker = usedWeeks.has(weekId(new Date()));
  return { days: n, todayActive, jokersUsed, jokerLeft: !thisWeekJoker };
}

// Carte de chaleur : colonnes = semaines (lundi en haut), 5 niveaux d'intensité.
export function heatmap(s, weeks = 12, days = activityByDay(s)) {
  const start = D.addDays(D.startOfWeek(new Date()), -7 * (weeks - 1));
  const today = D.startOfDay().getTime();
  const cols = [];
  for (let w = 0; w < weeks; w++) {
    const col = [];
    for (let i = 0; i < 7; i++) {
      const d = D.addDays(start, w * 7 + i);
      const k = D.dayKey(d);
      const sc = days[k]?.score || 0;
      const level = d.getTime() > today ? -1 : sc === 0 ? 0 : sc < 5 ? 1 : sc < 15 ? 2 : sc < 35 ? 3 : 4;
      col.push({ key: k, date: d, level, data: days[k] || null });
    }
    cols.push(col);
  }
  return cols;
}

// Bilan d'une semaine (lundi → dimanche) et de ce qui arrive la suivante.
export function weekReport(s, ref = new Date()) {
  const start = D.startOfWeek(ref).getTime();
  const end = start + 7 * D.DAY;
  const inWeek = (ms) => ms >= start && ms < end;
  const days = activityByDay(s);
  let active = 0;
  for (let i = 0; i < 7; i++) if (days[D.dayKey(D.addDays(new Date(start), i))]) active++;
  const minutes = (s.focus || []).filter((f) => inWeek(f.start)).reduce((n, f) => n + (f.minutes || 0), 0);
  const cards = Object.values(s.cards || {}).filter((c) => c?.last && inWeek(c.last)).length;
  const notions = Object.entries(s.cards || {}).filter(([k, c]) => /:n\d+$/.test(k) && c?.last && inWeek(c.last) && c.lastOk !== false).length;
  const mocks = (s.mockExams || []).filter((m) => inWeek(m.at));
  const missions = Object.entries(profileOf(s).missions || {}).filter(([k, m]) => m?.done && inWeek(D.parseDay(k).getTime())).length;
  const done = visibleProjects(s).filter((p) => p.status === 'done' && p.due && inWeek(p.due));
  const nextEnd = end + 7 * D.DAY;
  const coming = upcomingDeadlines(s, 21).filter((d) => d.due >= Math.max(end, Date.now()) && d.due < nextEnd);
  const exams = upcomingExams(s).filter((x) => {
    const t = D.parseDay(x.examDate).getTime();
    return t >= end && t < nextEnd;
  });
  const st = streak(s, days);
  let message;
  if (active >= 5) message = 'Semaine solide : la régularité, c’est exactement ce qui fait la différence aux partiels.';
  else if (active >= 3) message = 'Bonne semaine. Un ou deux jours de plus et tu prends un vrai rythme.';
  else if (active >= 1) message = 'Tu as commencé, c’est le plus dur. Vise une petite mission par jour la semaine prochaine.';
  else message = 'Nouvelle semaine, nouveau départ : 10 minutes demain suffisent pour relancer la machine.';
  return { start, end, active, minutes, cards, notions, mocks, missions, done, coming, exams, streak: st, message };
}
