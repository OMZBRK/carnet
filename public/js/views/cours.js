// Page « Cours » : tous les documents Moodle, classés par matière et par type.
import { html, icon, emptyState, progressBar } from '../ui.js';
import { getState, getMeta, ui, refresh } from '../store.js';
import { sortedSubjects } from '../model.js';
import { on } from '../actions.js';
import { DOC_KINDS, docTitle, sortDocs, bankFor, dueStats } from '../docs.js';
import { startLibrarySync } from '../sync.js';
import * as D from '../dates.js';

export const title = 'Cours';
const AI_KINDS = new Set(['cours', 'exercices', 'examen']);

export function aiBadge(d, lib = ui.library) {
  const a = d.ai;
  if (a?.status === 'done') return html`<span class="ai-badge">${icon('check', 11)} Fiche · ${(a.cards || 0) + (a.quiz || 0)} questions</span>`;
  if (a?.status === 'running' || lib.ai?.current?.id === d.id) return html`<span class="ai-badge spin">${icon('refresh', 11)} Lecture…</span>`;
  if (a?.status === 'error') return html`<span class="ai-badge faint" title="${a.error || ''}">${icon('alert', 11)} Erreur</span>`;
  if (a?.status === 'pending' || (!a && AI_KINDS.has(d.kind) && lib.ai?.available)) return html`<span class="ai-badge faint">En attente</span>`;
  return '';
}

function extBox(d) {
  return html`<span class="ext-box">${(d.ext || '?').slice(0, 4)}</span>`;
}

export function docRow(s, d, { showCourse = false } = {}) {
  const meta = s.docs[d.id] || {};
  const isNew = !meta.opened && d.addedAt && Date.now() - d.addedAt < 14 * D.DAY;
  const course = showCourse ? s.courses[d.courseId]?.name : '';
  return html`<a class="doc-row" href="#/doc/${d.id}">
    ${extBox(d)}
    <span class="doc-main">
      <span class="doc-title">${docTitle(d)}${isNew ? html`<span class="new-dot" title="Nouveau"></span>` : ''}</span>
      <span class="doc-sub">${course ? `${course} · ` : ''}${d.section}${d.folder ? ` · ${d.folder.replace(/^\/|\/$/g, '')}` : ''}${d.size ? ` · ${D.sizeLabel(d.size)}` : ''}</span>
    </span>
    ${aiBadge(d)}
    ${meta.read ? html`<span class="tag">Lu</span>` : ''}
  </a>`;
}

export function libraryStatus(lib = ui.library, { compact = false } = {}) {
  const job = lib.job || {};
  const ai = lib.ai || {};
  const parts = [];
  if (job.running) {
    const pct = job.total ? job.done / job.total : 0;
    parts.push(html`<div class="lib-status">
      <span class="spin">${icon('refresh', 13)}</span>
      <span class="lib-status-text">${job.phase || 'Mise à jour'}${job.total ? ` · ${job.done}/${job.total}` : ''}${job.current ? html` · <span class="faint">${job.current}</span>` : ''}</span>
      ${job.total ? html`<span style="width:140px">${progressBar(pct)}</span>` : ''}
    </div>`);
  }
  if (ai.available === false) {
    if (!compact) parts.push(html`<div class="lib-status">${icon('alert', 13)}<span class="lib-status-text">Claude Code est introuvable sur ce PC : la lecture automatique est désactivée.</span></div>`);
  } else if (ai.running && ai.current) {
    parts.push(html`<div class="lib-status"><span class="spin">${icon('refresh', 13)}</span><span class="lib-status-text">Claude lit « ${ai.current.name} »${ai.pending ? html` · <span class="faint">${ai.pending} en attente</span>` : ''}</span></div>`);
  } else if (ai.pausedUntil) {
    parts.push(html`<div class="lib-status">${icon('clock', 13)}<span class="lib-status-text">${ai.lastError || 'Lecture en pause'}</span></div>`);
  } else if (ai.enabled && ai.pending && ai.processedToday >= ai.dailyLimit) {
    parts.push(html`<div class="lib-status">${icon('clock', 13)}<span class="lib-status-text">Limite du jour atteinte (${ai.dailyLimit} documents). Reprise demain, ou augmente la limite dans les réglages.</span></div>`);
  } else if (!compact && ai.lastError) {
    parts.push(html`<div class="lib-status">${icon('alert', 13)}<span class="lib-status-text">${ai.lastError}</span></div>`);
  }
  return parts;
}

export function render() {
  const s = getState();
  const lib = ui.library;
  const connected = getMeta().moodle.connected;
  const head = (eyebrow, actions = '') => html`<header class="page-head"><div><p class="eyebrow">${eyebrow}</p><h1>Cours</h1></div><div class="head-actions">${actions}</div></header>`;

  if (!lib.loaded) return html`${head('Chargement…')}<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
  if (!lib.docs.length) {
    return html`${head('Bibliothèque')}${libraryStatus(lib)}${emptyState({
      large: true,
      title: lib.job?.running ? 'Récupération de tes cours…' : 'Aucun document pour le moment',
      text: connected
        ? 'Carnet va récupérer tous les fichiers de tes cours Moodle et les garder sur ton PC.'
        : 'Connecte Moodle pour récupérer automatiquement tous tes supports de cours.',
      action: connected ? 'lib:sync' : 'go',
      to: 'settings',
      label: connected ? (lib.job?.running ? '' : 'Récupérer mes cours') : 'Connecter Moodle',
    })}`;
  }

  const subjects = sortedSubjects(s).filter((x) => x.courseId);
  const counts = {};
  for (const d of lib.docs) {
    const c = (counts[d.courseId] ||= { n: 0, done: 0 });
    c.n++;
    if (d.ai?.status === 'done') c.done++;
  }
  const withDocs = subjects.filter((x) => counts[x.courseId]);
  if (!ui.libCourse || !withDocs.some((x) => x.courseId === ui.libCourse)) ui.libCourse = withDocs[0]?.courseId ?? null;
  const done = lib.docs.filter((d) => d.ai?.status === 'done').length;

  const actions = html`
    <label class="search">${icon('search', 14)}<input id="lib-search" placeholder="Rechercher un document" value="${ui.libQuery}" data-input="lib:search" autocomplete="off" /></label>
    <button class="btn btn-secondary btn-sm ${lib.job?.running ? 'spin' : ''}" data-action="lib:sync" ${lib.job?.running || !connected ? 'disabled' : ''}>${icon('refresh', 13)} ${lib.job?.running ? 'Mise à jour…' : 'Mettre à jour'}</button>`;

  const q = ui.libQuery.trim().toLowerCase();
  let main;
  if (q) {
    const results = sortDocs(lib.docs.filter((d) => `${docTitle(d)} ${d.name} ${d.section} ${d.ai?.title || ''}`.toLowerCase().includes(q)));
    main = html`<div class="lib-main">
      <div class="lib-main-head"><h2>${results.length} résultat${results.length > 1 ? 's' : ''}</h2></div>
      ${results.length ? html`<div class="list">${results.slice(0, 80).map((d) => docRow(s, d, { showCourse: true }))}</div>` : emptyState({ text: 'Aucun document ne correspond.' })}
    </div>`;
  } else {
    const sub = withDocs.find((x) => x.courseId === ui.libCourse);
    const docs = lib.docs.filter((d) => d.courseId === ui.libCourse);
    const items = bankFor({ courseIds: [ui.libCourse] });
    const stats = dueStats(s, items);
    main = html`<div class="lib-main">
      <div class="lib-main-head">
        <div><h2>${sub?.name || ''}</h2><p class="muted">${docs.length} documents · ${counts[ui.libCourse]?.done || 0} fiches prêtes${items.length ? ` · ${items.length} questions` : ''}</p></div>
        <div class="head-actions">
          ${items.length ? html`<a class="btn btn-primary btn-sm" href="#/train/subject:${sub.id}">${icon('play', 11)} S'entraîner${stats.due ? ` · ${stats.due} à revoir` : ''}</a>` : ''}
          ${s.courses[ui.libCourse]?.url ? html`<a class="btn btn-ghost btn-sm" href="${s.courses[ui.libCourse].url}" target="_blank" rel="noopener">Moodle ${icon('external', 12)}</a>` : ''}
        </div>
      </div>
      ${DOC_KINDS.map(([kind, label]) => {
        const list = sortDocs(docs.filter((d) => d.kind === kind));
        if (!list.length) return '';
        return html`<section class="group"><h3 class="group-title">${label}<span>${list.length}</span></h3><div class="list">${list.map((d) => docRow(s, d))}</div></section>`;
      })}
    </div>`;
  }

  return html`
    ${head(`${lib.docs.length} documents · ${done} fiches prêtes`, actions)}
    ${libraryStatus(lib)}
    <div class="lib-layout">
      <nav class="lib-courses">
        ${withDocs.map((x) => {
          const c = counts[x.courseId];
          const exam = x.examDate ? D.parseDay(x.examDate) : null;
          const days = exam ? D.daysBetween(new Date(), exam) : null;
          return html`<button class="reset lib-course ${!q && x.courseId === ui.libCourse ? 'active' : ''}" data-action="lib:course" data-id="${x.courseId}">
            <span class="lib-course-name">${x.name}</span>
            <span class="lib-course-meta">${c.done}/${c.n}${exam && days >= 0 ? html` · <strong>${D.countdown(exam)}</strong>` : ''}</span>
          </button>`;
        })}
      </nav>
      ${main}
    </div>`;
}

on({
  'lib:course': (el) => {
    ui.libCourse = Number(el.dataset.id);
    ui.libQuery = '';
    refresh();
    document.querySelector('.main')?.scrollTo({ top: 0 });
  },
  'lib:search': (el) => {
    ui.libQuery = el.value;
    refresh();
  },
  'lib:sync': () => startLibrarySync(),
});
