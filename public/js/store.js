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
  };
}

export async function load() {
  const r = await api('/api/state');
  state = normalize(r.state);
  meta = r.meta;
}

export const getState = () => state;
export const getMeta = () => meta;

export function setMeta(next) {
  meta = next;
  emit();
}

export function replaceState(next) {
  state = normalize(next);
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

export function update(mutator, { silent = false } = {}) {
  mutator(state);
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
  const body = JSON.stringify(state);
  saving = saving
    .then(() => fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }))
    .then((r) => {
      if (!r.ok) throw new Error();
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
    keepalive: true,
  });
});
