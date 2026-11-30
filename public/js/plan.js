// Planning de révision.
//
// Principe : pour chaque matière qui a une date de partiel, on compte le travail restant
//  - chapitre « à voir »   → 2 sessions (apprendre, puis revoir au moins deux jours après)
//  - chapitre « en cours » → 1 session (revoir)
// Chaque jour, les sessions disponibles vont aux matières les plus « urgentes »
// (travail restant ÷ jours restants), en évitant d'enchaîner trop de sessions sur la même.
// La veille d'un partiel, une session de révision générale est réservée.
// Le planning est recalculé à chaque changement : il s'adapte à ce que tu coches.
import { activeSubjects } from './model.js';
import { addDays, dayKey, parseDay, startOfDay, daysBetween } from './dates.js';

const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

export function capacityFor(s, d) {
  return isWeekend(d) ? s.settings.sessionsWeekend : s.settings.sessionsPerDay;
}

function reviewDay(learned, exam, today) {
  let avail = addDays(learned, 2);
  if (avail >= exam) avail = addDays(exam, -1);
  if (avail <= learned) avail = addDays(learned, 1);
  return avail < today ? today : avail;
}

const remaining = (x) => x.queue.reduce((n, q) => n + (q.state === 0 ? 2 : 1), 0);

export function buildPlan(s, { horizon = 150 } = {}) {
  const today = startOfDay();
  const todayKey = dayKey(today);
  const doneToday = s.logs.filter((l) => l.date === todayKey);
  const recapDone = new Set(doneToday.filter((l) => l.kind === 'recap').map((l) => l.subjectId));

  const sims = activeSubjects(s)
    .filter((sub) => sub.examDate && parseDay(sub.examDate) >= today)
    .map((sub) => {
      const exam = parseDay(sub.examDate);
      const queue = sub.chapters
        .filter((c) => c.state < 2)
        .map((c) => {
          const learned = c.state === 1 && c.learnedAt ? startOfDay(new Date(c.learnedAt)) : null;
          return {
            ch: c,
            state: c.state,
            avail: learned ? reviewDay(learned, exam, today) : today,
            lastDay: learned ? dayKey(learned) : null,
          };
        });
      return { sub, exam, queue, risk: null };
    });

  const end = sims.reduce((m, x) => (x.exam > m ? x.exam : m), today);
  const days = [];

  for (let d = today, i = 0; d <= end && i < horizon; d = addDays(d, 1), i++) {
    const key = dayKey(d);
    const items = [];
    let cap = capacityFor(s, d) - (key === todayKey ? doneToday.length : 0);
    const exams = sims.filter((x) => x.exam.getTime() === d.getTime()).map((x) => x.sub);
    for (const x of sims) if (x.exam.getTime() === d.getTime()) x.risk = remaining(x);

    for (const x of sims) {
      if (cap <= 0) break;
      if (daysBetween(d, x.exam) === 1 && !(key === todayKey && recapDone.has(x.sub.id))) {
        items.push({ kind: 'recap', subjectId: x.sub.id, chapterId: null });
        cap--;
      }
    }

    const perSubject = {};
    while (cap > 0) {
      let best = null;
      let bestScore = -Infinity;
      for (const x of sims) {
        if (x.exam <= d) continue;
        if (!x.queue.some((q) => q.avail <= d && q.lastDay !== key)) continue;
        const left = Math.max(1, daysBetween(d, x.exam));
        const score = remaining(x) / left - 0.6 * (perSubject[x.sub.id] || 0);
        if (score > bestScore) {
          bestScore = score;
          best = x;
        }
      }
      if (!best) break;
      const available = best.queue.filter((q) => q.avail <= d && q.lastDay !== key);
      const q = available.find((v) => v.state === 1) || available[0];
      if (q.state === 0) {
        items.push({ kind: 'learn', subjectId: best.sub.id, chapterId: q.ch.id });
        q.state = 1;
        q.lastDay = key;
        q.avail = reviewDay(d, best.exam, today);
      } else {
        items.push({ kind: 'review', subjectId: best.sub.id, chapterId: q.ch.id });
        best.queue.splice(best.queue.indexOf(q), 1);
      }
      perSubject[best.sub.id] = (perSubject[best.sub.id] || 0) + 1;
      cap--;
    }

    days.push({ date: d, key, items, exams });
  }

  const risks = sims
    .filter((x) => daysBetween(today, x.exam) > 0)
    .map((x) => ({ subject: x.sub, remaining: x.risk ?? remaining(x) }))
    .filter((r) => r.remaining > 0);

  return { days, risks, plannedIds: new Set(sims.map((x) => x.sub.id)) };
}
