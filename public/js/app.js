// Point d'entrée : navigation, rendu, gestion des événements et raccourcis.
import * as store from './store.js';
import { getState, getMeta, ui, refresh } from './store.js';
import { html, icon, logo, applyTheme, toast } from './ui.js';
import { handlers, on } from './actions.js';
import { renderLayer, closeLayer } from './layer.js';
import { renderTimer, initTimer, tick, timerActive } from './timer.js';
import { syncMoodle, loadCalendar, loadLibrary, startLibrarySync } from './sync.js';
import { visibleProjects } from './model.js';
import * as today from './views/today.js';
import * as agenda from './views/agenda.js';
import * as cours from './views/cours.js';
import * as doc from './views/doc.js';
import * as train from './views/train.js';
import * as projects from './views/projects.js';
import * as revisions from './views/revisions.js';
import * as notes from './views/notes.js';
import * as perso from './views/perso.js';
import * as exam from './views/exam.js';
import * as settings from './views/settings.js';
import * as methods from './views/methods.js';
import * as matiere from './views/matiere.js';
import * as entretien from './views/entretien.js';
import * as examens from './views/examens.js';
import * as epreuve from './views/epreuve.js';
import { hiddenPages } from './profile.js';
import * as D from './dates.js';

const VIEWS = [
  { id: 'today', label: "Aujourd'hui", icon: 'sun', mod: today },
  { id: 'agenda', label: 'Agenda', icon: 'calendar', mod: agenda },
  { id: 'cours', label: 'Cours', icon: 'files', mod: cours },
  { id: 'projects', label: 'Projets', icon: 'layers', mod: projects },
  { id: 'revisions', label: 'Révisions', icon: 'book', mod: revisions },
  { id: 'examens', label: 'Examens', icon: 'exam', mod: examens },
  { id: 'methodes', label: 'Méthodes', icon: 'clock', mod: methods },
  { id: 'notes', label: 'Notes', icon: 'target', mod: notes },
  { id: 'perso', label: 'Carrière', icon: 'briefcase', mod: perso },
  { id: 'settings', label: 'Réglages', icon: 'sliders', mod: settings },
];
// Pages sans entrée dans le menu (elles allument celle de leur rubrique).
const HIDDEN = [
  { id: 'doc', navAs: 'cours', mod: doc },
  { id: 'train', navAs: 'revisions', mod: train },
  { id: 'exam', navAs: 'revisions', mod: exam },
  { id: 'matiere', navAs: 'revisions', mod: matiere },
  { id: 'entretien', navAs: 'perso', mod: entretien },
  { id: 'epreuve', navAs: 'examens', mod: epreuve },
];
const ALL_VIEWS = [...VIEWS, ...HIDDEN];

const sidebarEl = document.getElementById('sidebar');
const mainEl = document.getElementById('main');

function parseRoute() {
  const [view, sub] = location.hash.replace(/^#\/?/, '').split('/');
  return { view: ALL_VIEWS.some((v) => v.id === view) ? view : 'today', sub: sub ? decodeURIComponent(sub) : null };
}

function onRouteChange(prev) {
  const r = ui.route;
  if (r.view === 'doc' && r.sub && (prev?.view !== 'doc' || prev?.sub !== r.sub)) {
    ui.docTab = ui.pendingTab || 'fiche';
    ui.pendingTab = null;
    ui.cardIndex = 0;
    ui.cardFlipped = false;
    ui.docPage = ui.pendingPage ?? null;
    ui.pendingPage = null;
    store.update((s) => ((s.docs[r.sub] ||= {}).opened = Date.now()), { silent: true });
  }
  if (r.view === 'train' && prev?.view !== 'doc') ui.train = null;
}

// Le PDF est affiché dans une iframe posée au-dessus de la page : elle n'est jamais recréée
// quand l'interface se met à jour, donc le document ne se recharge pas.
let frame = null;
function syncDocFrame() {
  const slot = document.getElementById('doc-slot');
  if (!slot) {
    if (frame) frame.style.display = 'none';
    return;
  }
  if (!frame) {
    frame = document.createElement('iframe');
    frame.className = 'doc-frame';
    frame.title = 'Document';
    document.body.append(frame);
  }
  const src = slot.dataset.src;
  if (frame.dataset.src !== src) {
    frame.dataset.src = src;
    frame.src = src;
  }
  const r = slot.getBoundingClientRect();
  Object.assign(frame.style, { display: 'block', top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
}
window.addEventListener('resize', syncDocFrame);

// ---------------------------------------------------------------- rendu

// Menu : les pages masquées par le profil n'apparaissent plus (Aujourd'hui et Réglages restent).
const visibleViews = (s) => VIEWS.filter((v) => !hiddenPages(s).includes(v.id));

function renderSidebar() {
  const s = getState();
  const m = getMeta();
  const overdue = visibleProjects(s).filter((p) => p.status !== 'done' && p.due && p.due < Date.now()).length;
  let syncText;
  if (m.moodle.connected) syncText = ui.syncing ? 'Synchronisation…' : `Moodle · ${D.timeAgo(s.moodle.syncedAt)}`;
  else syncText = m.moodle.expired ? 'Moodle · connexion expirée' : 'Moodle non connecté';
  return html`
    <div class="brand"><span class="brand-mark">${logo()}</span><span>Carnet</span></div>
    <nav class="nav">
      ${visibleViews(s).map(
        (v, i) => html`<a class="nav-item ${ui.route.view === v.id || HIDDEN.find((h) => h.id === ui.route.view)?.navAs === v.id ? 'active' : ''}" href="#/${v.id}">
          ${icon(v.icon)}<span>${v.label}</span>
          ${v.id === 'projects' && overdue ? html`<span class="nav-badge" title="${overdue} en retard">${overdue}</span>` : ''}
          <kbd>${i + 1}</kbd>
        </a>`,
      )}
    </nav>
    <div class="sidebar-spacer"></div>
    ${renderTimer()}
    <div class="sync-line">
      <span class="sync-dot ${m.moodle.connected ? '' : 'off'}"></span>
      <span class="sync-text">${syncText}</span>
      ${m.moodle.connected
        ? html`<button class="icon-btn ${ui.syncing ? 'spin' : ''}" data-action="sync:moodle" title="Synchroniser Moodle">${icon('refresh', 13)}</button>`
        : html`<a class="icon-btn" href="#/settings" title="Connecter Moodle">${icon('arrowR', 13)}</a>`}
    </div>`;
}

function captureFocus() {
  const a = document.activeElement;
  if (!a || !a.id || a === document.body) return null;
  let start = null;
  let end = null;
  try {
    start = a.selectionStart;
    end = a.selectionEnd;
  } catch {
    /* pas de sélection pour ce type de champ */
  }
  return { id: a.id, start, end };
}

function restoreFocus(f) {
  if (!f) return;
  const el = document.getElementById(f.id);
  if (!el || el === document.activeElement) return;
  el.focus({ preventScroll: true });
  if (f.start != null) {
    try {
      el.setSelectionRange(f.start, f.end);
    } catch {
      /* champ sans sélection */
    }
  }
}

let lastRouteKey = null;
let scheduled = false;

function renderAll() {
  scheduled = false;
  const focus = captureFocus();
  sidebarEl.innerHTML = String(renderSidebar());
  const view = ALL_VIEWS.find((v) => v.id === ui.route.view) || VIEWS[0];
  const routeKey = `${ui.route.view}/${ui.route.sub || ''}`;
  const changed = routeKey !== lastRouteKey;
  const scroll = mainEl.scrollTop;
  // Les panneaux qui défilent seuls (fiche du lecteur…) gardent aussi leur position.
  const inner = [...mainEl.querySelectorAll('.doc-side')].map((el) => el.scrollTop);
  const full = view.mod.layout === 'full';
  mainEl.classList.toggle('main-full', full);
  mainEl.innerHTML = `<div class="${full ? 'page-full' : 'page'} ${changed ? 'page-enter' : ''}">${view.mod.render()}</div>`;
  mainEl.scrollTop = changed ? 0 : scroll;
  if (!changed) mainEl.querySelectorAll('.doc-side').forEach((el, i) => (el.scrollTop = inner[i] || 0));
  lastRouteKey = routeKey;
  renderLayer();
  restoreFocus(focus);
  syncDocFrame();
  if (timerActive()) tick();
  else document.title = `${view.mod.title} · Carnet`;
}

function scheduleRender() {
  if (scheduled) return;
  scheduled = true;
  // Regroupe les mises à jour d'un même tour en un seul rendu (fonctionne aussi onglet en arrière-plan).
  queueMicrotask(renderAll);
}

// ---------------------------------------------------------------- événements

function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  // Un lien ou un champ à l'intérieur d'une ligne cliquable garde son comportement normal.
  const inner = ev.target.closest('a[href], input, select, textarea, label');
  if (inner && inner !== el && el.contains(inner)) return;
  const fn = handlers[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'A') ev.preventDefault();
  fn(el, ev);
});

document.addEventListener('keydown', (ev) => {
  const el = ev.target;
  if (el?.dataset?.enter && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    handlers[el.dataset.enter]?.(el, ev);
    return;
  }
  if (el?.matches?.('.p-row') && (ev.key === 'Enter' || ev.key === ' ') && ev.target === el) {
    ev.preventDefault();
    handlers[el.dataset.action]?.(el, ev);
    return;
  }
  if (ev.key === 'Escape') {
    if (ui.layer) {
      ev.preventDefault();
      closeLayer();
    } else if (isTyping(el)) el.blur();
    return;
  }
  if (isTyping(el) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ui.route.view === 'train' && !ui.layer && train.onKey(ev)) {
    ev.preventDefault();
    return;
  }
  if (ui.route.view === 'exam' && !ui.layer && exam.onKey(ev)) {
    ev.preventDefault();
    return;
  }
  const n = Number(ev.key);
  if (n >= 1 && n <= VIEWS.length) {
    const list = visibleViews(store.getState());
    if (list[n - 1]) location.hash = `#/${list[n - 1].id}`;
    return;
  }
  if (ev.key === 'n' || ev.key === 'N') {
    const target = ui.route.view === 'revisions' ? 'quick-subject' : 'quick-project';
    if (ui.route.view !== 'revisions' && ui.route.view !== 'projects') location.hash = '#/projects';
    if (ui.route.view === 'revisions' && ui.route.sub === 'planning') location.hash = '#/revisions';
    ev.preventDefault();
    closeLayer();
    setTimeout(() => document.getElementById(target)?.focus(), 60);
    return;
  }
  if (ev.key === 's' || ev.key === 'S') {
    ev.preventDefault();
    if (timerActive()) handlers['timer:toggle']();
    else handlers['timer:start']();
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  const name = el?.dataset?.change;
  if (name) handlers[name]?.(el, ev);
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  const name = el?.dataset?.input;
  if (name) handlers[name]?.(el, ev);
});

window.addEventListener('hashchange', () => {
  const prev = ui.route;
  ui.route = parseRoute();
  ui.layer = null;
  onRouteChange(prev);
  refresh();
});

window.addEventListener('carnet:save-error', () => {
  toast("Impossible d'enregistrer : le serveur Carnet est-il toujours lancé ?", 'error');
});

on({
  'layer:close': () => closeLayer(),
  go: (el) => {
    if (el.dataset.to) location.hash = `#/${el.dataset.to}`;
  },
  'sync:moodle': () => syncMoodle(),
  'sync:calendar': () => loadCalendar({ force: true, quiet: false }),
});

// ---------------------------------------------------------------- démarrage

async function boot() {
  try {
    await store.load();
  } catch (err) {
    mainEl.innerHTML = `<div class="page"><div class="empty empty-lg"><h3>Carnet ne peut pas démarrer</h3><p>${err.message}</p></div></div>`;
    return;
  }
  applyTheme(getState().settings.theme);
  ui.route = parseRoute();
  onRouteChange(null);
  store.subscribe(scheduleRender);
  initTimer();
  renderAll();

  if (getState().settings.icalUrl) loadCalendar();
  if (getMeta().moodle.connected && Date.now() - getState().moodle.syncedAt > 30 * 60 * 1000) syncMoodle({ quiet: true });
  loadLibrary().then(() => {
    const job = ui.library.job || {};
    if (getMeta().moodle.connected && !job.running && Date.now() - (job.syncedAt || 0) > 6 * 3600 * 1000) startLibrarySync({ quiet: true });
  });

  // Garde les heures relatives et la ligne « maintenant » à jour.
  setInterval(() => {
    if (!isTyping(document.activeElement) && !ui.layer) scheduleRender();
  }, 60 * 1000);
  // Recharge l'emploi du temps et Moodle quand on revient sur l'onglet après un moment.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (Date.now() - hiddenAt < 20 * 60 * 1000) return;
    if (getState().settings.icalUrl) loadCalendar();
    if (getMeta().moodle.connected) syncMoodle({ quiet: true });
  });
}

boot();
