// Méthodes de révision : ce qu'elles sont (en deux lignes) et comment les lancer dans Carnet.
import { getState, ui, refresh } from './store.js';
import { activeSubjects, upcomingExams } from './model.js';
import { bankFor, buildSession, dueStats, errorItems } from './docs.js';
import { startPomodoro, pomodorosToday, POMO } from './timer.js';
import { toast } from './ui.js';
import { on } from './actions.js';
import * as D from './dates.js';
import { preferredMethods } from './profile.js';

// pick : ce que la méthode demande de choisir avant de démarrer (matière, document ou rien).
export const METHODS = [
  {
    id: 'pomodoro',
    name: 'Pomodoro',
    icon: 'clock',
    what: `${POMO.work} min concentré, ${POMO.short} min de pause. Toutes les ${POMO.every} séries, une pause de ${POMO.long} min.`,
    why: 'Des blocs courts évitent la fatigue et rendent le démarrage facile.',
    pick: 'subject',
    cta: 'Lancer un pomodoro',
  },
  {
    id: 'spaced',
    name: 'Répétition espacée',
    icon: 'refresh',
    what: 'Revoir chaque notion juste avant de l’oublier. Carnet calcule la date de chaque carte (FSRS, la version moderne des boîtes de Leitner).',
    why: 'Quelques minutes par jour suffisent à garder tout le semestre en tête.',
    cta: 'Cartes du jour',
  },
  {
    id: 'recall',
    name: 'Rappel actif',
    icon: 'cards',
    what: 'Se tester au lieu de relire : cartes et QCM sur une matière.',
    why: 'C’est l’effort pour retrouver la réponse qui fixe la mémoire.',
    pick: 'subject',
    cta: 'Me tester',
  },
  {
    id: 'interleaving',
    name: 'Pratique alternée',
    icon: 'layers',
    what: 'Mélanger les matières dans une même séance au lieu d’en enchaîner une seule.',
    why: 'Plus dur sur le moment, mais on apprend à reconnaître quelle méthode utiliser.',
    cta: 'Séance mélangée',
  },
  {
    id: 'blurting',
    name: 'Feuille blanche',
    icon: 'file',
    what: 'Écrire de mémoire tout ce que tu sais sur un cours, puis comparer avec la fiche.',
    why: 'Montre en quelques minutes ce que tu sais vraiment et ce qui manque.',
    pick: 'doc',
    cta: 'Commencer',
  },
  {
    id: 'feynman',
    name: 'Méthode Feynman',
    icon: 'sparkle',
    what: 'Expliquer une notion simplement, comme à un camarade. Claude repère les trous et les erreurs.',
    why: 'Si tu ne sais pas l’expliquer simplement, tu ne l’as pas encore compris.',
    pick: 'doc',
    cta: 'Expliquer',
  },
  {
    id: 'mock',
    name: 'Partiel blanc',
    icon: 'target',
    what: 'Un QCM chronométré dans les conditions de l’examen.',
    why: 'Habitue au format et au stress, et montre où tu en es.',
    pick: 'subject',
    cta: 'Lancer le partiel',
  },
  {
    id: 'errors',
    name: 'Carnet d’erreurs',
    icon: 'alert',
    what: 'Refaire les questions ratées jusqu’à les comprendre.',
    why: 'Tes erreurs sont la liste la plus précise de ce qu’il reste à travailler.',
    cta: 'Revoir mes erreurs',
  },
  {
    id: 'blocking',
    name: 'Créneaux fixes',
    icon: 'calendar',
    what: 'Réserver des créneaux de révision dans la semaine. Une tâche de moins de 2 min : la faire tout de suite.',
    why: 'Planifier à l’avance évite de repousser.',
    cta: 'Voir le planning',
  },
];

export const methodById = (id) => METHODS.find((m) => m.id === id);

// Documents prêts (fiche de Claude disponible), triés par matière.
export function readyDocs(s) {
  const courseIds = new Set(activeSubjects(s).map((x) => x.courseId).filter(Boolean));
  // Une fiche sans aucune carte ni question est une lecture ratée : on l'écarte.
  return ui.library.docs.filter(
    (d) => d.ai?.status === 'done' && !d.gone && courseIds.has(d.courseId) && (d.ai.cards || 0) + (d.ai.quiz || 0) > 0,
  );
}

export function subjectsWithQuestions(s) {
  if (!ui.bank.loaded) return activeSubjects(s).filter((x) => x.courseId);
  return activeSubjects(s).filter((x) => x.courseId && bankFor({ courseIds: [x.courseId] }).length);
}

// Chiffre affiché sur la carte de chaque méthode (ce qui t'attend).
export function methodBadge(s, id) {
  if (!ui.bank.loaded) return null;
  if (id === 'pomodoro') {
    const n = pomodorosToday(s);
    return n ? `${n} aujourd'hui` : null;
  }
  if (id === 'spaced') {
    const courseIds = activeSubjects(s).map((x) => x.courseId).filter(Boolean);
    const st = dueStats(s, bankFor({ courseIds }));
    return st.due ? `${st.due} à revoir` : st.fresh ? `${st.fresh} nouvelles` : null;
  }
  if (id === 'errors') {
    const n = errorItems(s).length;
    return n ? `${n} erreur${n > 1 ? 's' : ''}` : null;
  }
  if (id === 'mock') {
    const next = upcomingExams(s)[0];
    return next ? `${next.name} · ${D.countdown(D.parseDay(next.examDate))}` : null;
  }
  return null;
}

// Méthode du jour : ce qui sera le plus utile maintenant, d'après ton état.
export function methodOfDay(s) {
  const loaded = ui.bank.loaded;
  const next = upcomingExams(s)[0];
  const days = next ? Math.round((D.parseDay(next.examDate) - D.startOfDay(new Date())) / D.DAY) : null;
  if (loaded) {
    if (next && days != null && days <= 10 && bankFor({ courseIds: next.courseId ? [next.courseId] : [] }).length >= 10) {
      return { id: 'mock', reason: `${next.name} dans ${days} jour${days > 1 ? 's' : ''} : mets-toi en condition.`, subjectId: next.id };
    }
    const errs = errorItems(s).length;
    if (errs >= 5) return { id: 'errors', reason: `${errs} questions ratées attendent dans ton carnet d'erreurs.` };
    const courseIds = activeSubjects(s).map((x) => x.courseId).filter(Boolean);
    const st = dueStats(s, bankFor({ courseIds }));
    if (st.due >= 10) return { id: 'spaced', reason: `${st.due} cartes arrivent à échéance aujourd'hui.` };
  }
  // Sinon, une méthode différente chaque jour pour varier, parmi celles que le profil préfère.
  const all = ['blurting', 'interleaving', 'feynman', 'recall', 'pomodoro'];
  const pref = preferredMethods(s);
  const liked = all.filter((x) => pref.has(x));
  const rotation = liked.length ? [...liked, 'pomodoro'] : all;
  const id = rotation[Math.floor(Date.now() / D.DAY) % rotation.length];
  const reasons = {
    blurting: 'Choisis un cours vu cette semaine et vide ta mémoire sur une page.',
    interleaving: 'Une séance qui mélange toutes tes matières.',
    feynman: 'Prends la notion qui te paraît la plus floue et explique-la simplement.',
    recall: 'Teste-toi sur la matière que tu as le moins travaillée.',
    pomodoro: 'Enchaîne quatre pomodoros sur ton chapitre le plus en retard.',
  };
  return { id, reason: reasons[id] };
}

// ---------------------------------------------------------------- lanceurs

// Change de page puis ajuste l'état de la nouvelle page (le routeur la remet à zéro en arrivant).
function goThen(hash, fn) {
  if (location.hash === hash) {
    fn();
    refresh();
    return;
  }
  window.addEventListener(
    'hashchange',
    () => {
      fn();
      refresh();
    },
    { once: true },
  );
  location.hash = hash;
}

// Séance mélangée : quelques questions de chaque matière, en alternance.
function interleavedSession(s) {
  const groups = activeSubjects(s)
    .filter((x) => x.courseId)
    .map((x) => buildSession(s, bankFor({ courseIds: [x.courseId] }), { limit: 6, newLimit: 4 }))
    .filter((g) => g.length);
  const ids = [];
  for (let i = 0; groups.some((g) => g[i]); i++) for (const g of groups) if (g[i]) ids.push(g[i]);
  return { ids: ids.slice(0, 30), subjects: groups.length };
}

export function launch(id, { subjectId = '', docId = '' } = {}) {
  const s = getState();
  switch (id) {
    case 'pomodoro':
      return startPomodoro(subjectId);
    case 'spaced':
      location.hash = '#/train/all';
      return;
    case 'recall':
      location.hash = subjectId ? `#/train/subject:${subjectId}` : '#/train/all';
      return;
    case 'errors':
      location.hash = '#/train/errors';
      return;
    case 'blocking':
      location.hash = '#/revisions/planning';
      return;
    case 'mock':
      if (!subjectId) return toast('Choisis une matière.');
      location.hash = `#/exam/${subjectId}`;
      return;
    case 'feynman':
      if (!docId) return toast('Choisis un cours.');
      goThen(`#/doc/${docId}`, () => (ui.docTab = 'expliquer'));
      return;
    case 'blurting':
      if (!docId) return toast('Choisis un cours.');
      ui.blurt = { docId, phase: 'write', minutes: ui.blurt?.minutes || 10, text: '', startedAt: Date.now(), checked: [] };
      location.hash = '#/methodes/feuille-blanche';
      refresh();
      return;
    case 'interleaving': {
      if (!ui.bank.loaded) return toast('Les questions se chargent, réessaie dans un instant.');
      const { ids, subjects } = interleavedSession(s);
      if (subjects < 2) return toast('Il faut des questions dans au moins deux matières.');
      goThen('#/train/mix', () => {
        ui.train = {
          key: 'mix',
          label: `Séance mélangée · ${subjects} matières`,
          back: '#/methodes',
          ids,
          index: 0,
          revealed: false,
          chosen: null,
          results: [],
          requeued: new Set(),
          changes: null,
          empty: !ids.length,
        };
      });
      return;
    }
    default:
  }
}

on({
  'method:launch': (el) => {
    const card = el.closest('[data-method-box]');
    const pick = (name) => card?.querySelector(`[name="${name}"]`)?.value || el.dataset[name] || '';
    launch(el.dataset.method, { subjectId: pick('subject'), docId: pick('doc') });
  },
});
