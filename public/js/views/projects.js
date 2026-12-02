// Page « Projets » : devoirs Moodle + projets perso, avec tâches et avancement.
import { html, icon, progressBar, segmented, emptyState, toast } from '../ui.js';
import { getState, ui, update, refresh, uid } from '../store.js';
import {
  visibleProjects,
  activeSubjects,
  findProject,
  projectProgress,
  projectContext,
  newProject,
  PROJECT_STATUS,
  STATUS_GLYPH,
} from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import { repoSection } from './git.js';
import { syncButton, armedButton, confirmArmed } from './shared.js';
import * as D from '../dates.js';

export const title = 'Projets';

const byDue = (a, b) => (a.due || Infinity) - (b.due || Infinity);

function projectRow(s, p) {
  const prog = projectProgress(p);
  const overdue = p.status !== 'done' && p.due && p.due < Date.now();
  const doneTasks = p.tasks.filter((t) => t.done).length;
  const ctx = projectContext(s, p);
  return html`<div class="p-row ${p.status === 'done' ? 'is-done' : ''}" data-action="project:open" data-id="${p.id}" role="button" tabindex="0">
    <button class="glyph g-${STATUS_GLYPH[p.status]}" data-action="project:cycle" data-id="${p.id}" title="${PROJECT_STATUS[p.status]} · cliquer pour changer">${p.status === 'done' ? icon('check', 9) : ''}</button>
    <div class="p-main">
      <div class="p-title">${p.title}</div>
      <div class="p-sub">
        ${ctx ? html`<span>${ctx}</span>` : html`<span>Projet personnel</span>`}
        ${p.moodle ? html`<span class="dot-sep"></span><span class="tag">Moodle</span>` : ''}
        ${p.tasks.length ? html`<span class="dot-sep"></span><span>${doneTasks}/${p.tasks.length} tâches</span>` : ''}
      </div>
    </div>
    <div class="p-progress">${progressBar(prog)}<span class="num">${Math.round(prog * 100)} %</span></div>
    <div class="p-due ${overdue ? 'pill pill-inv' : ''}">${p.status === 'done' && p.due ? D.F.short.format(new Date(p.due)) : D.dueLabel(p.due)}</div>
  </div>`;
}

function grouped(s, list) {
  const now = Date.now();
  const endWeek = D.addDays(D.startOfDay(), 8).getTime();
  const groups = { late: [], week: [], later: [], nodate: [] };
  for (const p of list) {
    if (!p.due) groups.nodate.push(p);
    else if (p.due < now) groups.late.push(p);
    else if (p.due < endWeek) groups.week.push(p);
    else groups.later.push(p);
  }
  return [
    ['late', 'En retard'],
    ['week', '7 prochains jours'],
    ['later', 'Plus tard'],
    ['nodate', 'Sans date'],
  ]
    .filter(([k]) => groups[k].length)
    .map(
      ([k, label]) => html`<section class="group">
        <h3 class="group-title">${label}<span>${groups[k].length}</span></h3>
        <div class="list">${groups[k].sort(byDue).map((p) => projectRow(s, p))}</div>
      </section>`,
    );
}

export function render() {
  const s = getState();
  const all = visibleProjects(s);
  const active = all.filter((p) => p.status !== 'done');
  const done = all.filter((p) => p.status === 'done');
  const f = ui.projectFilter;

  let body;
  if (!all.length) {
    body = emptyState({
      large: true,
      title: 'Aucun projet pour le moment',
      text: 'Les devoirs Moodle apparaîtront ici après la synchronisation. Tu peux aussi créer tes propres projets avec le champ ci-dessus.',
      ...(s.courses && Object.keys(s.courses).length ? {} : { to: 'settings', label: 'Connecter Moodle' }),
    });
  } else if (f === 'active') {
    body = active.length ? grouped(s, active) : emptyState({ large: true, title: 'Tout est rendu', text: 'Aucun projet en cours. Profites-en pour réviser.' });
  } else {
    const list = (f === 'done' ? done : all).slice().sort((a, b) => (b.due || 0) - (a.due || 0));
    body = list.length ? html`<div class="list">${list.map((p) => projectRow(s, p))}</div>` : emptyState({ large: true, text: 'Aucun projet rendu pour le moment.' });
  }

  return html`
    <header class="page-head">
      <div><p class="eyebrow">${active.length} en cours · ${done.length} rendu${done.length > 1 ? 's' : ''}</p><h1>Projets</h1></div>
      <div class="head-actions">${syncButton()}</div>
    </header>
    <div class="toolbar">${segmented(
      [
        ['active', 'En cours', active.length],
        ['done', 'Rendus', done.length],
        ['all', 'Tous', all.length],
      ],
      f,
      'projects:filter',
    )}</div>
    <label class="quick-add">${icon('plus')}<input id="quick-project" class="quick-input" placeholder="Nouveau projet… puis Entrée" data-enter="project:create" autocomplete="off" /><kbd>N</kbd></label>
    ${body}
  `;
}

function submissionLabel(st) {
  if (st === 'submitted') return html`<span class="pill pill-inv">${icon('check', 11)} Rendu sur Moodle</span>`;
  if (st === 'draft') return html`<span class="pill">Brouillon sur Moodle</span>`;
  return html`<span class="pill">Pas encore rendu</span>`;
}

registerLayer('project', (L) => {
  const s = getState();
  const p = findProject(s, L.id);
  if (!p) return null;
  const subjects = activeSubjects(s);
  const prog = projectProgress(p);
  const doneTasks = p.tasks.filter((t) => t.done).length;
  return html`<div class="drawer">
    <div class="drawer-head">
      <span class="kicker">${p.moodle ? html`${icon('link', 13)} Devoir Moodle` : 'Projet personnel'}</span>
      <button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button>
    </div>
    <div class="drawer-body">
      <input id="p-title" class="title-input" value="${p.title}" data-input="project:title" data-id="${p.id}" aria-label="Titre du projet" autocomplete="off" />
      <div class="props">
        <div class="prop"><span class="prop-label">Statut</span><div class="prop-value">${segmented(
          Object.entries(PROJECT_STATUS).map(([k, v]) => [k, v]),
          p.status,
          'project:status',
          `data-id="${p.id}"`,
          'seg-sm',
        )}</div></div>
        <div class="prop"><span class="prop-label">Échéance</span><div class="prop-value">
          <input type="datetime-local" class="input input-sm" value="${D.toLocalInput(p.due)}" data-change="project:due" data-id="${p.id}" />
          ${p.due ? html`<span class="muted">${D.dueLabel(p.due)}</span>` : ''}
        </div></div>
        <div class="prop"><span class="prop-label">Matière</span><div class="prop-value">
          <select class="select input-sm" data-change="project:subject" data-id="${p.id}">
            <option value="">Aucune</option>
            ${subjects.map((x) => html`<option value="${x.id}" ${x.id === p.subjectId ? 'selected' : ''}>${x.name}</option>`)}
          </select>
        </div></div>
        ${p.moodle
          ? ''
          : html`<div class="prop"><span class="prop-label">Type</span><div class="prop-value">${segmented(
              [
                ['school', 'École'],
                ['perso', 'Perso'],
              ],
              p.kind === 'perso' ? 'perso' : 'school',
              'project:kind',
              `data-id="${p.id}"`,
              'seg-sm',
            )}</div></div>`}
        <div class="prop"><span class="prop-label">Lien</span><div class="prop-value">
          <input class="input input-sm" style="flex:1" value="${p.link || ''}" placeholder="GitHub, Figma, document…" data-change="project:link" data-id="${p.id}" />
          ${/^https?:\/\//.test(p.link || '') ? html`<a class="icon-btn" href="${p.link}" target="_blank" rel="noopener" title="Ouvrir">${icon('external', 14)}</a>` : ''}
        </div></div>
        ${p.moodle
          ? html`<div class="prop"><span class="prop-label">Moodle</span><div class="prop-value">
              ${submissionLabel(p.moodle.submission)}
              ${p.moodle.graded ? html`<span class="pill">Note : ${p.moodle.graded}</span>` : ''}
              <a class="btn btn-ghost btn-sm" href="${p.moodle.url}" target="_blank" rel="noopener">Ouvrir ${icon('external', 12)}</a>
            </div></div>`
          : ''}
      </div>
      ${p.moodle?.intro ? html`<details class="consigne"><summary>Consigne du devoir ${icon('chevD', 14, 'chev')}</summary><div class="prose">${p.moodle.intro}</div></details>` : ''}
      <section class="drawer-section">
        <div class="section-head"><h3>Tâches</h3>${p.tasks.length ? html`${progressBar(prog)}<span class="muted num">${doneTasks}/${p.tasks.length}</span>` : html`<span class="muted">Découpe le projet en étapes</span>`}</div>
        <div class="tasks">${p.tasks.map(
          (t) => html`<div class="task ${t.done ? 'done' : ''}">
            <button class="check ${t.done ? 'on' : ''}" data-action="project:task-toggle" data-id="${p.id}" data-task="${t.id}" aria-label="Cocher">${icon('check', 12)}</button>
            <input class="task-input" id="task-${t.id}" value="${t.text}" data-input="project:task-text" data-id="${p.id}" data-task="${t.id}" autocomplete="off" />
            <button class="icon-btn" data-action="project:task-delete" data-id="${p.id}" data-task="${t.id}" title="Supprimer">${icon('x', 14)}</button>
          </div>`,
        )}</div>
        <label class="add-row">${icon('plus', 16)}<input id="new-task" class="add-input" placeholder="Ajouter une tâche puis Entrée" data-enter="project:task-add" data-id="${p.id}" autocomplete="off" /></label>
      </section>
      <section class="drawer-section">
        <div class="section-head"><h3>Notes</h3></div>
        <textarea class="notes" id="p-notes" data-input="project:notes" data-id="${p.id}" placeholder="Idées, liens, points à vérifier…">${p.notes}</textarea>
      </section>
      ${repoSection(p)}
    </div>
    <div class="drawer-foot">
      <span class="muted" style="font-size:12px">${p.moodle ? 'Synchronisé avec Moodle' : `Créé le ${D.F.short.format(new Date(p.createdAt))}`}</span>
      ${p.moodle
        ? armedButton(`hide-${p.id}`, 'Masquer ce devoir', 'Confirmer', 'project:hide', p.id, 'eyeOff')
        : armedButton(`del-${p.id}`, 'Supprimer', 'Confirmer la suppression', 'project:delete', p.id)}
    </div>
  </div>`;
});

const withProject = (id, fn, opts) => update((s) => {
  const p = findProject(s, id);
  if (p) fn(p, s);
}, opts);

const NEXT = { todo: 'doing', doing: 'done', done: 'todo' };

on({
  'projects:filter': (el) => {
    ui.projectFilter = el.dataset.value;
    refresh();
  },
  'project:create': (el) => {
    const titleText = el.value.trim();
    if (!titleText) return;
    const p = newProject({ title: titleText });
    el.value = '';
    update((s) => s.projects.push(p));
    if (ui.projectFilter === 'done') ui.projectFilter = 'active';
    openLayer({ type: 'project', id: p.id });
  },
  'project:open': (el) => openLayer({ type: 'project', id: el.dataset.id }),
  'project:cycle': (el) => withProject(el.dataset.id, (p) => (p.status = NEXT[p.status])),
  'project:status': (el) => withProject(el.dataset.id, (p) => (p.status = el.dataset.value)),
  'project:title': (el) => withProject(el.dataset.id, (p) => (p.title = el.value), { silent: true }),
  'project:notes': (el) => withProject(el.dataset.id, (p) => (p.notes = el.value), { silent: true }),
  'project:due': (el) =>
    withProject(el.dataset.id, (p) => {
      p.due = el.value ? new Date(el.value).getTime() : null;
      p.dueEdited = true;
    }),
  'project:subject': (el) => withProject(el.dataset.id, (p) => (p.subjectId = el.value || null)),
  'project:kind': (el) => withProject(el.dataset.id, (p) => (p.kind = el.dataset.value === 'perso' ? 'perso' : undefined)),
  'project:link': (el) =>
    withProject(el.dataset.id, (p) => {
      const v = el.value.trim();
      p.link = !v ? '' : /^https?:\/\//i.test(v) ? v : `https://${v}`;
    }),
  'project:task-add': (el) => {
    const text = el.value.trim();
    if (!text) return;
    el.value = '';
    withProject(el.dataset.id, (p) => {
      p.tasks.push({ id: uid(), text, done: false });
      if (p.status === 'todo') p.status = 'doing';
    });
  },
  'project:task-toggle': (el) =>
    withProject(el.dataset.id, (p) => {
      const t = p.tasks.find((x) => x.id === el.dataset.task);
      if (t) t.done = !t.done;
    }),
  'project:task-text': (el) =>
    withProject(
      el.dataset.id,
      (p) => {
        const t = p.tasks.find((x) => x.id === el.dataset.task);
        if (t) t.text = el.value;
      },
      { silent: true },
    ),
  'project:task-delete': (el) => withProject(el.dataset.id, (p) => (p.tasks = p.tasks.filter((x) => x.id !== el.dataset.task))),
  'project:delete': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => (s.projects = s.projects.filter((p) => p.id !== el.dataset.id)));
    closeLayer();
    toast('Projet supprimé');
  },
  'project:hide': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => {
      const p = findProject(s, el.dataset.id);
      if (p?.moodle) s.ignoredAssignments.push(p.moodle.assignId);
      s.projects = s.projects.filter((x) => x.id !== el.dataset.id);
    });
    closeLayer();
    toast('Devoir masqué. Il ne sera plus importé.');
  },
});
