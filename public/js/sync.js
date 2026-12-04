// Chargements depuis le serveur : synchro Moodle, emploi du temps, ressources d'un cours.
import { api } from './api.js';
import { getMeta, setMeta, update, ui, refresh, refreshSoft, flush, getState, checkRemote } from './store.js';
import { applySync } from './model.js';
import { mergeDocChapters } from './docs.js';
import { teachersBySubject } from './groups.js';
import { toast } from './ui.js';

// ---------------------------------------------------------------- bibliothèque, IA, banque de questions

let pollTimer = null;
const LIVE_VIEWS = new Set(['today', 'cours', 'doc', 'settings', 'revisions']);

export async function loadLibrary() {
  try {
    const r = await api('/api/library');
    const prevDone = ui.library.ai?.done;
    ui.library = { loaded: true, docs: r.docs, job: r.job, ai: r.ai };
    let added = 0;
    // N'enregistre que s'il y a de nouveaux supports à rattacher (évite d'écrire pour rien).
    if (r.docs.some((d) => d.kind === 'cours' && !getState().docMerged[d.id])) {
      update((s) => (added = mergeDocChapters(s, r.docs)), { silent: true });
    }
    if (added) toast(`${added} chapitre${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''} depuis tes supports de cours`);
    if (r.ai.done !== ui.bank.doneCount || prevDone !== r.ai.done) loadBank();
    refreshSoft();
  } catch (err) {
    ui.library = { ...ui.library, loaded: true, error: err.message };
    refreshSoft();
  }
  schedulePoll();
}

export async function loadBank() {
  try {
    const r = await api('/api/quiz');
    ui.bank = { loaded: true, items: r.items, byId: new Map(r.items.map((i) => [i.id, i])), doneCount: ui.library.ai?.done ?? 0 };
    refreshSoft();
  } catch {
    /* la banque sera rechargée au prochain passage */
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  const busy = ui.library.job?.running || ui.library.ai?.running;
  pollTimer = setTimeout(pollStatus, busy ? 4000 : 30000);
}

async function pollStatus() {
  await checkRemote();
  try {
    const r = await api('/api/library/status');
    const prev = ui.library;
    const finished = prev.job?.running && !r.job.running;
    const aiChanged = r.ai.done !== prev.ai?.done || r.ai.current?.id !== prev.ai?.current?.id;
    if (finished || aiChanged || r.job.count !== prev.job?.count) {
      await loadLibrary();
      return;
    }
    // On ne redessine que si ce qui est affiché a changé (avancement de la synchro ou de la lecture).
    const sig = (l) => JSON.stringify([l.job?.running, l.job?.phase, l.job?.total, l.job?.current, l.job?.count, l.job?.done, l.job?.downloaded, l.ai?.running, l.ai?.pending, l.ai?.processedToday, l.ai?.pausedUntil, l.ai?.lastError]);
    const changed = sig(prev) !== sig(r);
    ui.library = { ...prev, job: r.job, ai: r.ai };
    if (changed && LIVE_VIEWS.has(ui.route.view)) refreshSoft();
  } catch {
    /* serveur indisponible : on réessaiera */
  }
  schedulePoll();
}

export async function startLibrarySync({ quiet = false } = {}) {
  try {
    const r = await api('/api/library/sync', { method: 'POST', body: {} });
    ui.library = { ...ui.library, job: r.job };
    if (!quiet) toast('Mise à jour des cours lancée');
    refresh();
    schedulePoll();
  } catch (err) {
    if (!quiet) toast(err.message, 'error');
  }
}

export async function analyzeDoc(id) {
  try {
    const r = await api('/api/ai/analyze', { method: 'POST', body: { id } });
    ui.library = { ...ui.library, ai: r.ai };
    const d = ui.library.docs.find((x) => x.id === id);
    if (d) d.ai = { status: 'pending', manual: true };
    toast('Claude va lire ce document en priorité');
    refresh();
    schedulePoll();
  } catch (err) {
    toast(err.message, 'error');
  }
}

export async function loadResult(id) {
  if (ui.results[id]?.loading) return;
  ui.results[id] = { loading: true };
  try {
    ui.results[id] = { data: await api(`/api/ai/doc?id=${encodeURIComponent(id)}`) };
  } catch (err) {
    ui.results[id] = { error: err.message };
  }
  refresh();
}

export async function kickAI() {
  await flush();
  api('/api/ai/kick', { method: 'POST', body: {} }).catch(() => {});
  setTimeout(pollStatus, 1500);
}

function handleExpired(err) {
  if (err.code === 'invalidtoken') {
    setMeta({ ...getMeta(), moodle: { ...getMeta().moodle, connected: false, expired: true } });
  }
}

export async function syncMoodle({ quiet = false } = {}) {
  if (ui.syncing || !getMeta().moodle.connected) return;
  ui.syncing = true;
  refresh();
  try {
    const data = await api('/api/moodle/sync', { method: 'POST', body: {} });
    update((s) => applySync(s, data));
    if (!quiet) toast(`Moodle synchronisé · ${data.courses.length} cours, ${data.assignments.length} devoirs`);
    if (data.warnings?.length) console.warn('Synchronisation partielle :', data.warnings);
    startLibrarySync({ quiet: true });
  } catch (err) {
    handleExpired(err);
    if (!quiet || err.code === 'invalidtoken') toast(err.message, 'error');
  } finally {
    ui.syncing = false;
    refresh();
  }
}

export async function loadCalendar({ force = false, quiet = true } = {}) {
  ui.calendar = { ...ui.calendar, loading: true };
  refresh();
  try {
    await flush();
    const r = await api(`/api/calendar${force ? '?refresh=1' : ''}`);
    ui.calendar = { loading: false, configured: r.configured, events: r.events || [], fetchedAt: r.fetchedAt || 0, error: r.error || null };
    // Tes professeurs par matière (pour écarter les devoirs et notes des autres groupes).
    const teachers = teachersBySubject(ui.calendar.events, getState().subjects);
    if (Object.keys(teachers).length && JSON.stringify(teachers) !== JSON.stringify(getState().teachers || {})) {
      update((s) => (s.teachers = teachers), { silent: true });
    }
    if (!quiet) {
      if (r.error) toast(r.error, 'error');
      else toast(`Emploi du temps à jour · ${ui.calendar.events.length} cours`);
    }
  } catch (err) {
    ui.calendar = { ...ui.calendar, loading: false, error: err.message };
    if (!quiet) toast(err.message, 'error');
  }
  refresh();
}

export async function loadContents(courseId, { force = false } = {}) {
  const prev = ui.contents[courseId];
  if (prev?.loading) return;
  ui.contents[courseId] = { ...(prev || {}), loading: true };
  refresh();
  try {
    const r = await api(`/api/moodle/contents?courseid=${courseId}${force ? '&refresh=1' : ''}`);
    ui.contents[courseId] = { loading: false, sections: r.sections, fetchedAt: r.fetchedAt, error: r.error || null };
  } catch (err) {
    handleExpired(err);
    ui.contents[courseId] = { ...(prev || {}), loading: false, error: err.message };
  }
  refresh();
}
