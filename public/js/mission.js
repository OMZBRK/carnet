// Missions du jour : une mission de révision, choisie selon le profil, les partiels proches,
// les cartes dues et le carnet d'erreurs ; et, quand un rendu arrive dans les 2 jours, une mission
// « rendu » en plus. Le choix est une fonction pure de l'état.
import * as D from './dates.js';
import { activeSubjects, upcomingExams, visibleProjects, findSubject } from './model.js';
import { bankFor, dueStats, errorItems } from './docs.js';
import { profileOf } from './profile.js';
import { methodOfDay } from './methods.js';

const daysTo = (ms) => Math.ceil((ms - D.startOfDay().getTime()) / D.DAY);

// Nombre de cartes visé pour une durée donnée (environ 45 s par carte).
export const cardsFor = (minutes) => Math.max(8, Math.round(minutes * 1.3));

// Mission « rendu » : le rendu non fait le plus proche, s'il tombe dans les 2 jours.
function projectMission(s, minutes, today) {
  const urgent = visibleProjects(s)
    .filter((x) => x.status !== 'done' && x.due && x.due > Date.now() - D.DAY && D.daysBetween(new Date(), new Date(x.due)) <= 2)
    .sort((a, b) => a.due - b.due)[0];
  if (urgent) {
    const sub = findSubject(s, urgent.subjectId);
    return {
      id: `${today}:project:${urgent.id}`,
      type: 'project',
      title: `Avancer « ${urgent.title} »`,
      detail: `${sub?.name ? `${sub.name} · ` : ''}à rendre ${D.dueLabel(urgent.due).toLowerCase()}`,
      minutes: Math.max(minutes, 25),
      cta: 'Ouvrir le projet',
      projectId: urgent.id,
      reason: 'Un rendu arrive : on le sécurise.',
    };
  }
  return null;
}

// Les missions du jour : [rendu, révision] quand un rendu approche, sinon [révision].
export function missionsOfDay(s, opts = {}) {
  const p = profileOf(s);
  const minutes = p.minutes >= 60 ? 45 : p.minutes;
  const today = D.dayKey();
  const project = projectMission(s, minutes, today);
  const revision = revisionMission(s, opts);
  return project ? [project, revision] : [revision];
}

// Compatibilité : la mission principale.
export const missionOfDay = (s, opts = {}) => missionsOfDay(s, opts)[0];

function revisionMission(s, { bankLoaded = true } = {}) {
  const p = profileOf(s);
  const minutes = p.minutes >= 60 ? 45 : p.minutes;
  const today = D.dayKey();
  const subjects = activeSubjects(s).filter((x) => x.kind !== 'perso');
  const qCount = (sub) => (sub?.courseId ? bankFor({ courseIds: [sub.courseId] }).length : 0);

  // 2. Un partiel dans la semaine : quiz de la matière, en condition.
  const exams = upcomingExams(s);
  const soon = exams.find((x) => daysTo(D.parseDay(x.examDate).getTime()) <= 7 && qCount(x) >= 8);
  if (bankLoaded && soon) {
    const d = daysTo(D.parseDay(soon.examDate).getTime());
    return {
      id: `${today}:exam:${soon.id}`,
      type: 'quiz',
      title: `Quiz de ${soon.name}`,
      detail: d <= 0 ? 'Partiel aujourd’hui' : `Partiel dans ${d} jour${d > 1 ? 's' : ''}`,
      minutes,
      cta: 'Lancer le quiz',
      href: `#/train/subject:${soon.id}:quiz`,
      subjectId: soon.id,
      target: Math.max(8, Math.round(minutes / 1.2)),
      reason: 'Se tester est la façon la plus efficace de préparer un examen proche.',
    };
  }

  // 3. Le carnet d'erreurs déborde.
  const errs = bankLoaded ? errorItems(s).length : 0;
  if (errs >= 5) {
    return {
      id: `${today}:errors`,
      type: 'errors',
      title: 'Revoir tes erreurs',
      detail: `${errs} question${errs > 1 ? 's' : ''} ratée${errs > 1 ? 's' : ''} à retravailler`,
      minutes: Math.min(minutes, 15),
      cta: 'Commencer',
      href: '#/train/errors',
      target: Math.min(errs, cardsFor(Math.min(minutes, 15))),
      reason: 'Ce qu’on a raté une fois, on le retient mieux en le revoyant vite.',
    };
  }

  // 4. Des cartes à revoir aujourd'hui.
  if (bankLoaded) {
    const courseIds = subjects.map((x) => x.courseId).filter(Boolean);
    const st = dueStats(s, bankFor({ courseIds }));
    if (st.due >= 5) {
      return {
        id: `${today}:cards`,
        type: 'cards',
        title: 'Tes cartes du jour',
        detail: `${st.due} carte${st.due > 1 ? 's' : ''} à revoir avant de les oublier`,
        minutes,
        cta: 'Réviser',
        href: '#/train/all',
        target: Math.min(st.due, cardsFor(minutes)),
        reason: 'Quelques minutes par jour gardent tout le semestre en tête.',
      };
    }
  }

  // 5. Une matière à rattraper, ou le prochain partiel : découvrir de nouvelles cartes.
  const focus =
    (p.goal === 'rattraper' && findSubject(s, p.catchUp)) ||
    exams.find((x) => qCount(x) >= 5 && daysTo(D.parseDay(x.examDate).getTime()) <= 30) ||
    subjects.filter((x) => qCount(x) >= 5).sort((a, b) => qCount(b) - qCount(a))[0];
  if (bankLoaded && focus && qCount(focus) >= 5) {
    return {
      id: `${today}:subject:${focus.id}`,
      type: 'cards',
      title: `Cartes de ${focus.name}`,
      detail: p.goal === 'rattraper' && focus.id === p.catchUp ? 'Ta matière à rattraper' : 'De nouvelles notions à découvrir',
      minutes,
      cta: 'Réviser',
      href: `#/train/subject:${focus.id}`,
      subjectId: focus.id,
      target: cardsFor(minutes),
      reason: 'On avance un peu chaque jour plutôt que tout la veille.',
    };
  }

  // 6. Sinon : la méthode du jour (en suivant les préférences), en pomodoro.
  const m = methodOfDay(s);
  const sub = exams[0] || subjects[0];
  return {
    id: `${today}:method:${m.id}`,
    type: 'focus',
    title: `Un pomodoro${sub ? ` sur ${sub.name}` : ''}`,
    detail: 'Un bloc concentré, téléphone loin : choisis un chapitre et lance le minuteur.',
    minutes: Math.min(minutes, 25),
    cta: 'Lancer le minuteur',
    subjectId: sub?.id || '',
    reason: 'Un bloc court et concentré : le plus dur, c’est de commencer.',
  };
}

// Avancement de la mission, d'après ce qui a été fait aujourd'hui.
export function missionProgress(s, m) {
  if (!m) return { done: false, pct: 0 };
  const saved = profileOf(s).missions?.[D.dayKey()];
  if (saved?.items?.[m.id]?.done || (saved?.done && saved.id === m.id)) return { done: true, pct: 1, manual: !saved?.items?.[m.id]?.auto };
  const since = D.startOfDay().getTime();
  if (m.target) {
    let ids = null;
    if (m.subjectId) {
      const sub = findSubject(s, m.subjectId);
      ids = new Set(bankFor({ courseIds: sub?.courseId ? [sub.courseId] : [] }).map((i) => i.id));
    }
    const n = Object.entries(s.cards || {}).filter(([k, c]) => c?.last >= since && (!ids || ids.has(k))).length;
    return { done: n >= m.target, pct: Math.min(1, n / m.target), count: n };
  }
  if (m.type === 'focus') {
    const min = (s.focus || []).filter((f) => f.start >= since).reduce((n, f) => n + (f.minutes || 0), 0);
    return { done: min >= m.minutes, pct: Math.min(1, min / m.minutes) };
  }
  return { done: false, pct: 0 };
}
