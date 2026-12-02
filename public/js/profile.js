// Profil de révision : ce que l'étudiant veut et peut faire. Le reste de Carnet s'y adapte
// (durée des séances, nouvelles cartes par jour, méthode du jour, pages visibles, mission).

export const PROFILE_DEFAULT = {
  done: false, // questionnaire rempli (ou passé)
  minutes: 20, // temps par jour : 10, 20, 45 ou 60 (= 60 et plus)
  moments: ['soir'], // matin, midi, transports, soir
  level: 'debut', // debut, parfois, rode
  methods: ['cartes', 'quiz'], // cartes, quiz, feynman, videos, blanche
  goal: 'valider', // valider, mention, rattraper
  catchUp: null, // id de la matière à rattraper
  hidden: [], // pages masquées dans le menu
  missions: {}, // { 'AAAA-MM-JJ': { id, done, at } }
  lastBilan: null, // semaine du dernier bilan affiché automatiquement
};

export const TIME_CHOICES = [
  [10, '10 min', 'Une petite habitude'],
  [20, '20 min', 'Le bon début'],
  [45, '45 min', 'Sérieux'],
  [60, '1 h et plus', 'Mode partiels'],
];
export const MOMENT_CHOICES = [
  ['matin', 'Le matin'],
  ['midi', 'Le midi'],
  ['transports', 'Dans les transports'],
  ['soir', 'Le soir'],
];
export const LEVEL_CHOICES = [
  ['debut', 'Je débute', 'Je n’ai pas l’habitude de réviser : guide-moi pas à pas.'],
  ['parfois', 'Je révise parfois', 'Surtout avant les partiels.'],
  ['rode', 'Je suis rodé', 'Je veux surtout un outil efficace.'],
];
export const METHOD_CHOICES = [
  ['cartes', 'Cartes', 'Question, réponse, répétition espacée'],
  ['quiz', 'Quiz', 'QCM sur mes cours'],
  ['feynman', 'Expliquer', 'J’explique, Claude corrige'],
  ['videos', 'Vidéos', 'Des explications à regarder'],
  ['blanche', 'Feuille blanche', 'Tout écrire de mémoire'],
];
export const GOAL_CHOICES = [
  ['valider', 'Valider mon semestre', 'Assurer 10 partout, sans stress'],
  ['mention', 'Viser une mention', 'Monter ma moyenne'],
  ['rattraper', 'Rattraper une matière', 'Mettre le paquet sur une matière'],
];
// Pages que l'on peut masquer (Aujourd'hui et Réglages restent toujours visibles).
export const HIDEABLE = [
  ['agenda', 'Agenda'],
  ['cours', 'Cours'],
  ['projects', 'Projets'],
  ['revisions', 'Révisions'],
  ['methodes', 'Méthodes'],
  ['notes', 'Notes'],
  ['perso', 'Perso'],
];

export const profileOf = (s) => ({ ...PROFILE_DEFAULT, ...(s?.profile || {}) });
export const isBeginner = (s) => profileOf(s).level === 'debut';
export const hiddenPages = (s) => profileOf(s).hidden || [];

// Nouvelles cartes par séance : peu au début pour ne pas se décourager.
export function newCardsLimit(s) {
  const p = profileOf(s);
  const base = p.level === 'debut' ? 6 : p.level === 'parfois' ? 12 : 20;
  return p.minutes <= 10 ? Math.min(base, 5) : p.minutes >= 60 ? base + 8 : base;
}

// Découpage du temps quotidien en séances du planning.
export function sessionPlan(minutes) {
  if (minutes <= 10) return { sessionMinutes: 10, sessionsPerDay: 1, sessionsWeekend: 1 };
  if (minutes <= 20) return { sessionMinutes: 20, sessionsPerDay: 1, sessionsWeekend: 2 };
  if (minutes <= 45) return { sessionMinutes: 25, sessionsPerDay: 2, sessionsWeekend: 3 };
  return { sessionMinutes: 30, sessionsPerDay: 2, sessionsWeekend: 4 };
}

// À appeler quand le profil change : répercute le temps disponible sur le planning.
export function applyProfile(s) {
  const p = profileOf(s);
  Object.assign(s.settings, sessionPlan(p.minutes));
}

// Méthodes de methods.js qui correspondent aux préférences du profil.
const METHOD_MAP = { cartes: ['spaced', 'recall'], quiz: ['recall', 'interleaving', 'mock'], feynman: ['feynman'], videos: [], blanche: ['blurting'] };
export function preferredMethods(s) {
  const out = new Set();
  for (const m of profileOf(s).methods) for (const id of METHOD_MAP[m] || []) out.add(id);
  return out;
}

export function summary(s) {
  const p = profileOf(s);
  const t = TIME_CHOICES.find(([v]) => v === p.minutes)?.[1] || `${p.minutes} min`;
  const lvl = LEVEL_CHOICES.find(([v]) => v === p.level)?.[1] || '';
  const goal = GOAL_CHOICES.find(([v]) => v === p.goal)?.[1] || '';
  const moments = p.moments.map((m) => MOMENT_CHOICES.find(([v]) => v === m)?.[1].toLowerCase()).filter(Boolean);
  const methods = p.methods.map((m) => METHOD_CHOICES.find(([v]) => v === m)?.[1].toLowerCase()).filter(Boolean);
  return { time: t, level: lvl, goal, moments, methods };
}
