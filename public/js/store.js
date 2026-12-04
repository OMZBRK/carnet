// État de l'application : la partie persistée (enregistrée dans data/state.json)
// et la partie d'interface (onglet ouvert, tiroir, chargements…) qui ne l'est pas.
import { api } from './api.js';

const DEFAULTS = () => ({
  version: 1,
  settings: {
    theme: 'auto',
    sessionsPerDay: 3,
    sessionsWeekend: 4,
    sessionMinutes: 45,
    icalUrl: '',
    onboardingDismissed: false,
    ai: { enabled: true, model: 'sonnet', dailyLimit: 25 },
  },
  courses: {},
  subjects: [],
  projects: [],
  logs: [],
  focus: [],
  ignoredAssignments: [],
  dismissedExams: [],
  moodle: { syncedAt: 0, events: [], grades: {} },
  docs: {},
  docMerged: {},
  cards: {},
  grading: {},
  feynman: [],
  mockExams: [],
  videos: {},
  // Maquette du semestre (null = détectée automatiquement, false = désactivée).
  curriculum: null,
  // Préparations d'entretien (pitch, questions, réponses, entraînements, checklist).
  interviews: [],
  // Profil de révision (questionnaire), voir profile.js.
  profile: null,
  // Candidatures de stage (null = jamais pré-remplies), voir views/carriere.js.
  applications: null,
});

export const ui = {
  route: { view: 'today', sub: null },
  layer: null,
  armed: null,
  agendaOffset: 0,
  projectFilter: 'active',
  planDays: 21,
  bulkOpen: false,
  syncing: false,
  calendar: { loading: false, configured: false, events: [], fetchedAt: 0, error: null },
  contents: {},
  launchUrl: null,
  library: { loaded: false, docs: [], job: {}, ai: {} },
  bank: { loaded: false, items: [], byId: new Map(), doneCount: -1 },
  results: {},
  libCourse: null,
  libQuery: '',
  docTab: 'fiche',
  docPage: null,
  cardIndex: 0,
  cardFlipped: false,
  train: null,
};

let state = DEFAULTS();
let meta = { moodle: { connected: false } };
const listeners = new Set();
let saveTimer = null;
let dirty = false;
let saving = Promise.resolve();
// Version des données côté serveur, et modifications pas encore enregistrées
// (rejouées si une autre fenêtre a enregistré entre-temps).
let rev = null;
let pending = [];

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function normalize(s) {
  const d = DEFAULTS();
  if (!s || typeof s !== 'object') return d;
  return {
    ...d,
    ...s,
    settings: { ...d.settings, ...(s.settings || {}), ai: { ...d.settings.ai, ...(s.settings?.ai || {}) } },
    moodle: { ...d.moodle, ...(s.moodle || {}) },
    courses: s.courses && typeof s.courses === 'object' ? s.courses : {},
    docs: s.docs && typeof s.docs === 'object' ? s.docs : {},
    docMerged: s.docMerged && typeof s.docMerged === 'object' ? s.docMerged : {},
    cards: s.cards && typeof s.cards === 'object' ? s.cards : {},
    grading: s.grading && typeof s.grading === 'object' ? s.grading : {},
    feynman: Array.isArray(s.feynman) ? s.feynman : [],
    mockExams: Array.isArray(s.mockExams) ? s.mockExams : [],
    videos: s.videos && typeof s.videos === 'object' ? s.videos : {},
    interviews: Array.isArray(s.interviews) ? s.interviews : [],
    profile: s.profile && typeof s.profile === 'object' ? s.profile : null,
    applications: Array.isArray(s.applications) ? s.applications : null,
  };
}

export async function load() {
  const r = await api('/api/state');
  state = normalize(r.state);
  meta = r.meta;
  rev = r.rev ?? null;
}

// Recharge les données du serveur puis réapplique les modifications locales non enregistrées.
async function reloadRemote() {
  const r = await api('/api/state');
  state = normalize(r.state);
  meta = r.meta;
  rev = r.rev ?? null;
  for (const fn of pending) {
    try { fn(state); } catch { /* modification devenue sans objet */ }
  }
  emit();
  window.dispatchEvent(new CustomEvent('carnet:remote-reload'));
}

// Vérifie si une autre fenêtre a enregistré : si oui (et rien n'est en attente ici), recharge.
export async function checkRemote() {
  if (dirty || rev == null) return;
  try {
    const r = await api('/api/state/rev');
    if (r.rev !== rev && !dirty) await saving.then(() => (dirty ? null : reloadRemote()));
  } catch { /* serveur indisponible : on réessaiera */ }
}

export const getState = () => state;
export const getMeta = () => meta;

export function setMeta(next) {
  meta = next;
  emit();
}

export function replaceState(next) {
  state = normalize(next);
  const copy = JSON.parse(JSON.stringify(state));
  pending.push((s) => { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, JSON.parse(JSON.stringify(copy))); });
  dirty = true;
  flush();
  emit();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}
export const refresh = emit;

// Rafraîchissement venu de l'arrière-plan (lecture des cours, synchro) : jamais pendant que tu écris.
// Il attend que tu quittes le champ, pour ne pas te faire perdre le curseur ni ce que tu tapes.
let softPending = false;
export function refreshSoft() {
  const a = document.activeElement;
  const typing = a && a !== document.body && a.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]');
  if (!typing) return emit();
  if (softPending) return;
  softPending = true;
  a.addEventListener('blur', () => {
    softPending = false;
    setTimeout(emit, 0);
  }, { once: true });
}

export function update(mutator, { silent = false } = {}) {
  mutator(state);
  pending.push(mutator);
  if (pending.length > 500) pending.shift();
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
  if (!silent) emit();
}

let saveErrorShown = false;
export function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return saving;
  dirty = false;
  saving = saving
    .then(async () => {
      const sent = pending.length;
      const r = await fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-State-Rev': String(rev) },
        body: JSON.stringify(state),
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 409 && data.code === 'stale') {
        // Une autre fenêtre a enregistré : on reprend ses données et on réapplique les nôtres.
        await reloadRemote();
        dirty = true;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, 50);
        return;
      }
      if (!r.ok) throw new Error();
      rev = data.rev ?? rev;
      pending.splice(0, sent);
      saveErrorShown = false;
    })
    .catch(() => {
      dirty = true;
      if (!saveErrorShown) {
        saveErrorShown = true;
        window.dispatchEvent(new CustomEvent('carnet:save-error'));
      }
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 5000);
    });
  return saving;
}

window.addEventListener('pagehide', () => {
  if (!dirty) return;
  fetch('/api/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-State-Rev': String(rev) },
    body: JSON.stringify(state),
    keepalive: true,
  });
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkRemote();
});
