// Méthodes de révision : on part de la situation (« j'ai 20 minutes », « partiel dans 7 jours »…)
// et Carnet propose une recette en quelques étapes, chacune lançable en un clic.
// Le catalogue complet explique chaque méthode (quand, comment) et ce que dit la recherche.
import { getState, ui, refresh } from './store.js';
import { activeSubjects, upcomingExams, visibleProjects, findSubject } from './model.js';
import { bankFor, buildSession, dueStats, errorItems } from './docs.js';
import { startPomodoro, pomodorosToday, POMO } from './timer.js';
import { toast } from './ui.js';
import { on } from './actions.js';
import * as D from './dates.js';
import { preferredMethods, profileOf } from './profile.js';

// ---------------------------------------------------------------- catalogue des méthodes
// group : rangement du catalogue. pick : ce qu'il faut choisir avant de lancer (matière, cours ou rien).
// paper : méthode qui se fait sur papier (pas de bouton « lancer », une consigne à la place).
export const GROUPS = [
  ['test', 'Se tester'],
  ['space', 'Espacer et mélanger'],
  ['understand', 'Comprendre'],
  ['organize', 'S’organiser'],
];

export const METHODS = [
  {
    id: 'recall',
    group: 'test',
    name: 'Rappel actif',
    icon: 'cards',
    what: 'Se tester au lieu de relire : cartes et QCM sur une matière.',
    why: 'C’est l’effort pour retrouver la réponse qui fixe la mémoire.',
    when: 'Tous les jours, et surtout à la place de relire.',
    steps: ['Choisis une matière.', 'Réponds de tête avant de regarder la réponse.', 'Note honnêtement : ce que tu rates reviendra plus vite.'],
    pick: 'subject',
    cta: 'Me tester',
  },
  {
    id: 'mock',
    group: 'test',
    name: 'Partiel blanc',
    icon: 'target',
    what: 'Un sujet au format de la vraie épreuve, chronométré.',
    why: 'Habitue au format et au stress, et montre où tu en es.',
    when: 'Dans les 10 jours avant un partiel, puis à nouveau la veille.',
    steps: ['Lance l’examen blanc depuis la page Examens.', 'Fais-le d’une traite, sans le cours.', 'Lis la correction et note les notions à revoir.'],
    pick: 'subject',
    cta: 'Examen blanc',
  },
  {
    id: 'blurting',
    group: 'test',
    name: 'Feuille blanche',
    icon: 'file',
    what: 'Écrire de mémoire tout ce que tu sais sur un cours, puis comparer avec la fiche.',
    why: 'Montre en quelques minutes ce que tu sais vraiment et ce qui manque.',
    when: 'Après avoir vu un chapitre, ou pour vérifier un cours avant le partiel.',
    steps: ['Choisis un cours et un temps (5 à 15 min).', 'Écris tout, dans le désordre, sans regarder.', 'Compare avec les points de la fiche et relis ce qui manque.'],
    pick: 'doc',
    cta: 'Commencer',
  },
  {
    id: 'errors',
    group: 'test',
    name: 'Carnet d’erreurs',
    icon: 'alert',
    what: 'Refaire les questions ratées jusqu’à les comprendre.',
    why: 'Tes erreurs sont la liste la plus précise de ce qu’il reste à travailler.',
    when: 'Dès qu’il y a des erreurs en attente, et toujours avant un partiel.',
    steps: ['Ouvre le carnet d’erreurs.', 'Pour chaque question, relis la page du cours indiquée.', 'Refais-la : elle sort du carnet quand tu la réussis.'],
    cta: 'Revoir mes erreurs',
  },
  {
    id: 'spaced',
    group: 'space',
    name: 'Répétition espacée',
    icon: 'refresh',
    what: 'Revoir chaque notion juste avant de l’oublier : Carnet calcule la date de chaque carte (FSRS).',
    why: 'Quelques minutes par jour suffisent à garder tout le semestre en tête.',
    when: 'Tous les jours, 10 à 15 minutes : c’est la base.',
    steps: ['Ouvre les cartes du jour.', 'Réponds, puis note la difficulté (oublié, difficile, bien, facile).', 'Reviens demain : Carnet s’occupe du reste.'],
    cta: 'Cartes du jour',
  },
  {
    id: 'interleaving',
    group: 'space',
    name: 'Pratique alternée',
    icon: 'layers',
    what: 'Mélanger les matières ou les types d’exercices dans une même séance.',
    why: 'Plus dur sur le moment, mais on apprend à reconnaître quelle méthode utiliser.',
    when: 'Quand tu connais déjà un peu chaque matière et veux t’entraîner comme à l’examen.',
    steps: ['Lance une séance mélangée.', 'Avant de répondre, demande-toi : quel chapitre, quelle méthode ?', 'Relis les explications des questions ratées.'],
    cta: 'Séance mélangée',
  },
  {
    id: 'feynman',
    group: 'understand',
    name: 'Méthode Feynman',
    icon: 'sparkle',
    what: 'Expliquer une notion simplement, comme à un camarade. Claude repère les trous et les erreurs.',
    why: 'Si tu ne sais pas l’expliquer simplement, tu ne l’as pas encore compris.',
    when: 'Quand une notion te paraît floue, ou pour vérifier que tu l’as vraiment comprise.',
    steps: ['Choisis une notion du cours.', 'Explique-la par écrit, sans regarder, avec un exemple.', 'Lis la correction et recommence sur ce qui manque.'],
    pick: 'doc',
    cta: 'Expliquer',
  },
  {
    id: 'elaborative',
    group: 'understand',
    name: 'Se demander « pourquoi ? »',
    icon: 'search',
    what: 'Pour chaque fait du cours, se demander pourquoi c’est vrai et comment ça se relie au reste.',
    why: 'Relier une notion à ce qu’on sait déjà la rend plus facile à retrouver.',
    when: 'En lisant une fiche, au lieu de la lire passivement.',
    steps: ['Ouvre la fiche d’un cours.', 'Pour chaque notion, écris une phrase : « c’est vrai parce que… ».', 'Si tu bloques, c’est une notion à expliquer (Feynman).'],
    pick: 'doc',
    cta: 'Ouvrir la fiche',
  },
  {
    id: 'selfexpl',
    group: 'understand',
    name: 'Auto-explication',
    icon: 'list',
    what: 'En refaisant un exercice corrigé, expliquer chaque étape à voix haute ou par écrit.',
    why: 'Comprendre pourquoi chaque étape est là permet de refaire l’exercice seul.',
    when: 'Pour les matières à exercices : maths, réseaux, programmation.',
    steps: ['Prends un exercice corrigé (TD, annale).', 'Cache la suite, et devine l’étape suivante en expliquant pourquoi.', 'Compare avec la correction.'],
    paper: 'Sur papier, avec un TD ou une annale corrigée.',
    pick: 'subject',
    cta: 'Voir la matière',
  },
  {
    id: 'dualcoding',
    group: 'understand',
    name: 'Schémas (double codage)',
    icon: 'layers',
    what: 'Associer le texte à un schéma : étapes, comparaison, arbre.',
    why: 'Une idée retenue à la fois en mots et en image se retrouve plus facilement.',
    when: 'Pour les processus, les architectures, les algorithmes.',
    steps: ['Ouvre la fiche : chaque notion a déjà un schéma.', 'Redessine-le de mémoire sur une feuille.', 'Compare et corrige.'],
    pick: 'doc',
    cta: 'Ouvrir la fiche',
  },
  {
    id: 'mindmap',
    group: 'understand',
    name: 'Carte mentale',
    icon: 'files',
    what: 'Mettre une matière sur une page : le sujet au centre, les chapitres autour, les notions en branches.',
    why: 'Donne la vue d’ensemble et montre les liens entre les chapitres.',
    when: 'En début de révision d’une matière, ou pour une synthèse finale.',
    steps: ['Ouvre la vue d’ensemble de la matière.', 'Sur une feuille, place les chapitres et leurs notions de mémoire.', 'Complète avec la vue d’ensemble.'],
    paper: 'Sur une feuille A4 (elle peut servir de feuille autorisée à l’examen si c’est permis).',
    pick: 'subject',
    cta: 'Vue d’ensemble',
  },
  {
    id: 'sq3r',
    group: 'understand',
    name: 'Lire un cours avec des questions',
    icon: 'book',
    what: 'Survoler, se poser des questions, lire pour y répondre, se les réciter, revoir (SQ3R).',
    why: 'On lit activement, avec un but, au lieu de relire en boucle.',
    when: 'La première fois que tu ouvres un cours.',
    steps: ['Survole le plan et les titres (2 min).', 'Transforme chaque titre en question, puis lis pour y répondre.', 'Ferme le cours et réponds de mémoire.'],
    pick: 'doc',
    cta: 'Ouvrir le cours',
  },
  {
    id: 'pomodoro',
    group: 'organize',
    name: 'Pomodoro',
    icon: 'clock',
    what: `${POMO.work} min concentré, ${POMO.short} min de pause. Toutes les ${POMO.every} séries, une pause de ${POMO.long} min.`,
    why: 'Des blocs courts évitent la fatigue et rendent le démarrage facile.',
    when: 'Dès que tu travailles plus de 20 minutes, ou quand tu as du mal à commencer.',
    steps: ['Choisis une seule tâche.', 'Téléphone dans une autre pièce, lance le minuteur.', 'Pendant la pause, lève-toi : pas d’écran.'],
    pick: 'subject',
    cta: 'Lancer un pomodoro',
  },
  {
    id: 'blocking',
    group: 'organize',
    name: 'Créneaux fixes et règle des 2 minutes',
    icon: 'calendar',
    what: 'Réserver des créneaux de révision dans la semaine. Une tâche de moins de 2 min : la faire tout de suite.',
    why: 'Décider à l’avance évite d’avoir à se motiver au dernier moment.',
    when: 'Le dimanche pour la semaine, et chaque fois que tu repousses.',
    steps: ['Ouvre le planning et place tes créneaux.', 'Pour démarrer, fais juste 2 minutes (ouvrir la fiche, lire le titre).', 'Souvent, on continue une fois lancé.'],
    cta: 'Voir le planning',
  },
];

export const methodById = (id) => METHODS.find((m) => m.id === id);

// ---------------------------------------------------------------- ce que dit la recherche

export const SCIENCE = [
  { name: 'Se tester (rappel actif)', text: 'Retrouver une information de mémoire la fixe bien mieux que la relire, surtout plusieurs jours après.', src: 'Roediger & Karpicke, 2006 ; Dunlosky et al., 2013 (efficacité élevée)' },
  { name: 'Espacer les révisions', text: 'Réviser en plusieurs fois, espacées, bat le bachotage de la veille pour retenir sur la durée.', src: 'Cepeda et al., 2006 ; Dunlosky et al., 2013 (efficacité élevée)' },
  { name: 'Alterner les sujets', text: 'Mélanger les types d’exercices apprend à reconnaître quelle méthode appliquer.', src: 'Rohrer & Taylor, 2007 ; Dunlosky et al., 2013 (efficacité moyenne)' },
  { name: 'Expliquer et se demander pourquoi', text: 'Expliquer une notion ou les étapes d’un exercice aide à comprendre et à relier les idées.', src: 'Chi et al., 1994 ; Dunlosky et al., 2013 (efficacité moyenne)' },
  { name: 'Texte et schéma ensemble', text: 'Une idée présentée en mots et en image se retient mieux qu’avec les mots seuls.', src: 'Paivio, 1986 ; Mayer, 2009' },
];
export const LOW_VALUE = { text: 'Ce qui marche peu, même si c’est rassurant : relire, surligner, recopier ou résumer le cours. On a l’impression de savoir, mais on ne s’entraîne pas à retrouver.', src: 'Dunlosky et al., 2013 (efficacité faible)' };

// ---------------------------------------------------------------- situations et recettes
// Chaque étape : un libellé, une durée (min) et l'action Carnet qui la lance (null : à faire sans écran).

export const SITUATIONS = [
  {
    id: 'short',
    title: 'J’ai 20 minutes',
    hint: 'Une petite séance efficace, n’importe quand.',
    pick: 'subject',
    steps: [
      { label: 'Cartes du jour', detail: 'Ce que tu risques d’oublier aujourd’hui.', minutes: 10, act: 'spaced' },
      { label: 'Quiz rapide sur une matière', detail: 'QCM de tous les supports, mélangés.', minutes: 8, act: 'quiz' },
      { label: 'Regarder ce que tu as raté', detail: 'Les explications, et la page du cours si besoin.', minutes: 2, act: 'errors' },
    ],
  },
  {
    id: 'exam',
    title: 'Partiel dans moins de 7 jours',
    hint: 'Se mettre en condition et cibler ses points faibles.',
    pick: 'subject',
    steps: [
      { label: 'Examen blanc au vrai format', detail: 'Même durée, mêmes types de questions.', minutes: 'exam', act: 'mock' },
      { label: 'Carnet d’erreurs', detail: 'Refaire chaque question ratée.', minutes: 15, act: 'errors' },
      { label: 'Feuille blanche sur la notion la plus ratée', detail: 'Tout écrire de mémoire, puis comparer.', minutes: 10, act: 'blurting' },
      { label: 'Le lendemain : quiz de la matière', detail: 'Vérifier que c’est rentré.', minutes: 15, act: 'quiz' },
    ],
  },
  {
    id: 'understand',
    title: 'Je ne comprends pas un chapitre',
    hint: 'Partir de l’essentiel, voir, puis expliquer.',
    pick: 'doc',
    steps: [
      { label: 'Lire la fiche du chapitre', detail: 'L’essentiel de chaque notion en deux phrases, avec un schéma.', minutes: 10, act: 'fiche' },
      { label: 'Regarder une vidéo sur la notion floue', detail: 'Bouton « Vidéo » sous chaque notion de la fiche.', minutes: 10, act: 'fiche' },
      { label: 'L’expliquer avec tes mots', detail: 'Méthode Feynman : Claude te dit ce qui manque.', minutes: 10, act: 'feynman' },
      { label: 'Te tester sur ce chapitre', detail: 'Une question de compréhension par notion.', minutes: 5, act: 'check' },
    ],
  },
  {
    id: 'start',
    title: 'J’ai du mal à m’y mettre',
    hint: 'Commencer tout petit, puis un seul bloc.',
    pick: 'subject',
    steps: [
      { label: 'Juste 2 minutes', detail: 'Ouvre la matière et lis les titres. C’est tout.', minutes: 2, act: 'overview' },
      { label: 'Un seul pomodoro', detail: `${POMO.work} min, téléphone dans une autre pièce.`, minutes: POMO.work, act: 'pomodoro' },
      { label: 'Cocher ta mission du jour', detail: 'Ta série avance : demain sera plus facile.', minutes: 1, act: 'today' },
    ],
  },
  {
    id: 'memorize',
    title: 'Je dois retenir par cœur',
    hint: 'Formules, commandes, définitions.',
    pick: 'subject',
    steps: [
      { label: 'Cartes de la matière', detail: 'Répondre de tête, puis noter la difficulté.', minutes: 15, act: 'cards' },
      { label: 'Réécrire de mémoire', detail: 'Feuille blanche : formules et commandes sans regarder.', minutes: 5, act: 'blurting' },
      { label: 'Revenir demain', detail: 'Les cartes ratées reviennent toutes seules dans les cartes du jour.', minutes: 5, act: 'spaced' },
    ],
  },
  {
    id: 'ready',
    title: 'Je veux vérifier que je suis prêt',
    hint: 'Faire le point honnêtement avant l’examen.',
    pick: 'subject',
    steps: [
      { label: 'Examen blanc au vrai format', detail: 'Ta note donne une idée réaliste.', minutes: 'exam', act: 'mock' },
      { label: 'Voir les notions à revoir', detail: 'Vue d’ensemble de la matière : ce qui est compris, ce qui ne l’est pas.', minutes: 5, act: 'overview' },
      { label: 'Expliquer la plus faible', detail: 'Méthode Feynman sur un cours de la matière.', minutes: 10, act: 'feynman' },
    ],
  },
  {
    id: 'deadline',
    title: 'Un rendu à finir',
    hint: 'Découper, puis avancer par blocs.',
    pick: 'none',
    steps: [
      { label: 'Découper en tâches de 25 minutes', detail: 'Dans le projet, une tâche par étape concrète.', minutes: 5, act: 'project' },
      { label: 'Deux pomodoros sur la première tâche', detail: 'Pas de mails ni de réseaux entre les deux.', minutes: 2 * POMO.work + POMO.short, act: 'pomodoro' },
    ],
  },
];

export const situationById = (id) => SITUATIONS.find((x) => x.id === id);

// Méthode Carnet correspondant à chaque action d'étape (pour la méthode du jour et la mission).
const ACT_METHOD = { spaced: 'spaced', quiz: 'recall', cards: 'recall', errors: 'errors', mock: 'mock', blurting: 'blurting', fiche: 'elaborative', feynman: 'feynman', check: 'recall', overview: 'mindmap', pomodoro: 'pomodoro', today: 'pomodoro', project: 'blocking' };

// ---------------------------------------------------------------- données utiles

// Documents prêts (fiche de Claude disponible), triés par matière.
export function readyDocs(s) {
  const courseIds = new Set(activeSubjects(s).map((x) => x.courseId).filter(Boolean));
  // Une fiche sans aucune carte ni question est une lecture ratée : on l'écarte.
  return ui.library.docs.filter(
    (d) => d.ai?.status === 'done' && !d.gone && courseIds.has(d.courseId) && (d.ai.cards || 0) + (d.ai.quiz || 0) > 0,
  );
}

// Le cours d'une matière à travailler : le dernier ouvert, sinon le premier prêt.
export function docForSubject(s, subjectId) {
  const sub = findSubject(s, subjectId);
  if (!sub?.courseId) return null;
  const docs = readyDocs(s).filter((d) => d.courseId === sub.courseId);
  if (!docs.length) return null;
  return [...docs].sort((a, b) => (s.docs[b.id]?.opened || 0) - (s.docs[a.id]?.opened || 0))[0];
}

export function subjectsWithQuestions(s) {
  if (!ui.bank.loaded) return activeSubjects(s).filter((x) => x.courseId);
  return activeSubjects(s).filter((x) => x.courseId && bankFor({ courseIds: [x.courseId] }).length);
}

const daysTo = (t) => Math.round((D.startOfDay(new Date(t)) - D.startOfDay()) / D.DAY);

// Prochain partiel (date, matière) : la page Examens est la source la plus fiable, sinon les dates des matières.
export function nextExam(s) {
  const fromInfo = Object.values(s.examInfo || {})
    .filter((e) => e.date && (e.end || e.date) > Date.now())
    .sort((a, b) => a.date - b.date)[0];
  if (fromInfo) {
    const sub = activeSubjects(s).find((x) => x.courseId === fromInfo.courseId);
    if (sub) return { sub, date: fromInfo.date, info: fromInfo };
  }
  const x = upcomingExams(s)[0];
  return x ? { sub: x, date: D.parseDay(x.examDate).getTime(), info: null } : null;
}

// Durée d'une étape (« exam » = durée de la vraie épreuve de la matière choisie).
export function stepMinutes(s, step, subjectId) {
  if (step.minutes !== 'exam') return step.minutes;
  const sub = findSubject(s, subjectId);
  return (sub?.courseId && s.examInfo?.[sub.courseId]?.duration) || 60;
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
    const n = nextExam(s);
    return n ? `${n.sub.name} · ${D.countdown(new Date(n.date))}` : null;
  }
  return null;
}

// ---------------------------------------------------------------- pour toi aujourd'hui

// La situation la plus probable aujourd'hui, avec la raison et la matière à proposer.
export function situationOfDay(s) {
  const loaded = ui.bank.loaded;
  const ex = nextExam(s);
  const days = ex ? daysTo(ex.date) : null;
  if (ex && days != null && days <= 7) {
    return { id: 'exam', subjectId: ex.sub.id, reason: days <= 0 ? `${ex.sub.name} aujourd’hui : un dernier tour sur tes erreurs.` : `${ex.sub.name} dans ${days} jour${days > 1 ? 's' : ''} : mets-toi en condition.` };
  }
  const urgent = visibleProjects(s).filter((p) => p.status !== 'done' && p.due && p.due > Date.now() && p.due - Date.now() < 2 * D.DAY).sort((a, b) => a.due - b.due)[0];
  if (urgent) return { id: 'deadline', projectId: urgent.id, subjectId: urgent.subjectId || '', reason: `« ${urgent.title} » est à rendre ${D.dueLabel(urgent.due).toLowerCase()}.` };
  if (loaded) {
    const errs = errorItems(s).length;
    if (errs >= 5 && ex) return { id: 'ready', subjectId: ex.sub.id, reason: `${errs} questions ratées : fais le point avant ${ex.sub.name}.` };
    const courseIds = activeSubjects(s).map((x) => x.courseId).filter(Boolean);
    const st = dueStats(s, bankFor({ courseIds }));
    if (st.due >= 10) return { id: 'short', subjectId: ex?.sub.id || '', reason: `${st.due} cartes arrivent à échéance aujourd’hui.` };
  }
  // Sinon, on varie selon le profil : débutant → démarrer en douceur ; sinon comprendre ou retenir.
  const p = profileOf(s);
  const pref = preferredMethods(s);
  const pool = p.level === 'debut' ? ['start', 'short', 'understand'] : pref.has('feynman') ? ['understand', 'memorize', 'short'] : ['short', 'memorize', 'understand'];
  const id = pool[Math.floor(Date.now() / D.DAY) % pool.length];
  const reasons = { start: 'Commence tout petit : 2 minutes, puis un pomodoro.', short: 'Une séance courte et efficace.', understand: 'Prends un chapitre encore flou et rends-le clair.', memorize: 'Un tour sur ce qu’il faut savoir par cœur.' };
  return { id, subjectId: ex?.sub.id || '', reason: reasons[id] };
}

// Compatibilité (Aujourd'hui, missions) : la méthode de la première étape de la situation du jour.
export function methodOfDay(s) {
  const sit = situationOfDay(s);
  const first = situationById(sit.id).steps[0];
  return { id: ACT_METHOD[first.act] || 'pomodoro', reason: sit.reason, subjectId: sit.subjectId, situation: sit.id };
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

const needDoc = (s, subjectId, docId) => docId || docForSubject(s, subjectId)?.id || '';

export function launch(id, { subjectId = '', docId = '', projectId = '' } = {}) {
  const s = getState();
  switch (id) {
    case 'pomodoro':
      return startPomodoro(subjectId);
    case 'spaced':
      location.hash = '#/train/all';
      return;
    case 'recall':
    case 'cards':
      location.hash = subjectId ? `#/train/subject:${subjectId}` : '#/train/all';
      return;
    case 'quiz':
      location.hash = subjectId ? `#/train/subject:${subjectId}:quiz` : '#/train/all';
      return;
    case 'errors':
      location.hash = '#/train/errors';
      return;
    case 'blocking':
      location.hash = '#/revisions/planning';
      return;
    case 'today':
      location.hash = '#/today';
      return;
    case 'project':
      location.hash = '#/projects';
      return;
    case 'mock': {
      if (!subjectId) return toast('Choisis une matière.');
      const sub = findSubject(s, subjectId);
      // Examen blanc au vrai format si la page Examens connaît l'épreuve, sinon partiel blanc classique.
      if (sub?.courseId && s.examInfo?.[sub.courseId]) {
        goThen('#/examens', () => setTimeout(() => document.getElementById(`exam-${sub.courseId}`)?.scrollIntoView({ block: 'start' }), 80));
        return;
      }
      location.hash = `#/exam/${subjectId}`;
      return;
    }
    case 'overview':
    case 'mindmap':
    case 'selfexpl':
      if (!subjectId) return toast('Choisis une matière.');
      location.hash = `#/matiere/${subjectId}`;
      return;
    case 'fiche':
    case 'elaborative':
    case 'dualcoding':
    case 'sq3r': {
      const d = needDoc(s, subjectId, docId);
      if (!d) return toast('Aucune fiche prête pour cette matière pour l’instant.');
      goThen(`#/doc/${d}`, () => (ui.docTab = 'fiche'));
      return;
    }
    case 'check': {
      const d = needDoc(s, subjectId, docId);
      if (!d) return toast('Aucune fiche prête pour cette matière pour l’instant.');
      location.hash = `#/train/doc:${d}:check`;
      return;
    }
    case 'feynman': {
      const d = needDoc(s, subjectId, docId);
      if (!d) return toast('Choisis un cours qui a une fiche.');
      goThen(`#/doc/${d}`, () => (ui.docTab = 'expliquer'));
      return;
    }
    case 'blurting': {
      const d = needDoc(s, subjectId, docId);
      if (!d) return toast('Choisis un cours qui a une fiche.');
      ui.blurt = { docId: d, phase: 'write', minutes: ui.blurt?.minutes || 10, text: '', startedAt: Date.now(), checked: [] };
      location.hash = '#/methodes/feuille-blanche';
      refresh();
      return;
    }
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

// Ce qui a été choisi dans la boîte (matière ou cours), sinon les valeurs portées par le bouton.
function picks(el) {
  const box = el.closest('[data-method-box]');
  const pick = (name) => box?.querySelector(`[name="${name}"]`)?.value || el.dataset[name] || '';
  let subjectId = pick('subject');
  const docId = pick('doc');
  // Un cours choisi donne aussi sa matière (pour l'examen blanc ou la vue d'ensemble).
  if (!subjectId && docId) {
    const d = ui.library.docs.find((x) => x.id === docId);
    subjectId = activeSubjects(getState()).find((x) => x.courseId === d?.courseId)?.id || '';
  }
  return { subjectId, docId, projectId: el.dataset.project || '' };
}

on({
  'method:launch': (el) => launch(el.dataset.method, picks(el)),
  'method:step': (el) => launch(el.dataset.act, picks(el)),
  'method:situation': (el) => {
    ui.methodSit = ui.methodSit === el.dataset.id ? null : el.dataset.id;
    refresh();
    if (ui.methodSit) setTimeout(() => document.getElementById(`sit-${ui.methodSit}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30);
  },
});
