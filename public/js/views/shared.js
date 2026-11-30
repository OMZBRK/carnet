// Morceaux d'interface partagés entre plusieurs pages.
import { html, icon, glyph } from '../ui.js';
import { getMeta, ui, update, refresh } from '../store.js';
import {
  findSubject,
  subjectProgress,
  examDateOf,
  projectContext,
  completePlanItem,
  undoPlanItem,
  STATUS_GLYPH,
} from '../model.js';
import { on } from '../actions.js';
import * as D from '../dates.js';

export const KIND_LABEL = { learn: 'Apprendre', review: 'Revoir', recap: 'Révision générale' };

export function planItemRow(s, item, { log = null, interactive = true } = {}) {
  const sub = findSubject(s, item.subjectId);
  const ch = item.chapterId ? sub?.chapters.find((c) => c.id === item.chapterId) : null;
  const done = !!log;
  const title = item.kind === 'recap' ? 'Tout revoir avant le partiel' : ch?.title || 'Chapitre supprimé';
  let control;
  if (!interactive) control = html`<span class="plan-bullet"></span>`;
  else if (done)
    control = html`<button class="check on" data-action="plan:uncheck" data-log="${log.id}" aria-label="Annuler">${icon('check', 12)}</button>`;
  else
    control = html`<button class="check" data-action="plan:check" data-kind="${item.kind}" data-subject="${item.subjectId}" data-chapter="${item.chapterId || ''}" aria-label="Marquer comme fait">${icon('check', 12)}</button>`;
  return html`<div class="plan-item ${done ? 'is-done' : ''}">
    ${control}
    <div class="plan-text">
      <span class="plan-kind">${KIND_LABEL[item.kind]}</span>
      <span class="plan-title">${title}</span>
      <span class="plan-subject">${sub?.name || ''}</span>
    </div>
    ${ch?.docId ? html`<a class="icon-btn plan-play" href="#/doc/${ch.docId}" title="Ouvrir le support de cours">${icon('files', 14)}</a>` : ''}
    ${interactive && !done
      ? html`<button class="icon-btn plan-play" data-action="timer:start-for" data-subject="${item.subjectId}" title="Lancer une session sur cette matière">${icon('play', 13)}</button>`
      : ''}
  </div>`;
}

export function deadlineRow(s, d) {
  if (d.type === 'project') {
    const p = d.p;
    const overdue = p.due < Date.now();
    return html`<button class="reset dl-row" data-action="project:open" data-id="${p.id}">
      ${glyph(STATUS_GLYPH[p.status])}
      <span class="dl-main"><span class="dl-title">${p.title}</span><span class="dl-sub">${projectContext(s, p) || 'Projet personnel'}</span></span>
      <span class="dl-due ${overdue ? 'pill pill-inv' : ''}">${D.dueLabel(p.due)}</span>
    </button>`;
  }
  const e = d.e;
  const course = e.courseId ? s.courses[e.courseId]?.name : '';
  return html`<a class="dl-row" href="${e.url || '#'}" target="_blank" rel="noopener">
    <span class="glyph g-0" style="border-style:dashed"></span>
    <span class="dl-main"><span class="dl-title">${e.name}</span><span class="dl-sub">${course || 'Moodle'}</span></span>
    <span class="dl-due">${D.dueLabel(e.time)}</span>
  </a>`;
}

export function examRow(s, sub) {
  const d = examDateOf(sub);
  const pr = subjectProgress(sub);
  return html`<button class="reset exam-row" data-action="subject:open" data-id="${sub.id}">
    <span class="date-block"><span>${D.F.month.format(d).replace('.', '')}</span><strong>${d.getDate()}</strong></span>
    <span class="exam-main">
      <span class="exam-name">${sub.name}</span>
      ${pr.total
        ? html`<span class="p-progress">${progressInline(pr.pct)}<span class="num">${Math.round(pr.pct * 100)} %</span></span>`
        : html`<span class="dl-sub">Aucun chapitre</span>`}
    </span>
    <span class="exam-count">${D.countdown(d)}</span>
  </button>`;
}

function progressInline(pct) {
  return html`<span class="bar" style="flex:1"><span style="width:${(pct * 100).toFixed(1)}%"></span></span>`;
}

export function syncButton() {
  if (!getMeta().moodle.connected) return '';
  return html`<button class="btn btn-secondary btn-sm ${ui.syncing ? 'spin' : ''}" data-action="sync:moodle" ${ui.syncing ? 'disabled' : ''}>${icon('refresh', 14)} ${ui.syncing ? 'Synchronisation…' : 'Synchroniser Moodle'}</button>`;
}

// Bouton à double clic de confirmation (« Supprimer » → « Confirmer »).
export function armedButton(key, label, confirmLabel, action, id = '', iconName = 'trash') {
  const armed = ui.armed === key;
  return html`<button class="btn btn-danger btn-sm ${armed ? 'armed' : ''}" data-action="${action}" data-key="${key}" data-id="${id}">${icon(iconName, 13)} ${armed ? confirmLabel : label}</button>`;
}

let armTimer = null;
export function confirmArmed(key) {
  if (ui.armed === key) {
    ui.armed = null;
    clearTimeout(armTimer);
    return true;
  }
  ui.armed = key;
  clearTimeout(armTimer);
  armTimer = setTimeout(() => {
    if (ui.armed === key) {
      ui.armed = null;
      refresh();
    }
  }, 3500);
  refresh();
  return false;
}

on({
  'plan:check': (el) => {
    const item = { kind: el.dataset.kind, subjectId: el.dataset.subject, chapterId: el.dataset.chapter || null };
    update((s) => completePlanItem(s, item));
  },
  'plan:uncheck': (el) => update((s) => undoPlanItem(s, el.dataset.log)),
});
