// Page « Examens » : chaque épreuve de la session (date, salle, durée, format, règles, ce qu'il faut rendre
// avant), les vrais sujets disponibles, et des examens blancs générés au format exact de l'épreuve.
import { html, icon, emptyState, toast } from '../ui.js';
import { getState, ui, refresh } from '../store.js';
import { subjectForCourse } from '../model.js';
import { on } from '../actions.js';
import { api } from '../api.js';
import { docById, docTitle } from '../docs.js';
import { fmt } from '../grades.js';
import * as D from '../dates.js';

export const title = 'Examens';

export const examList = (s) => Object.values(s.examInfo || {}).filter((e) => e.date).sort((a, b) => a.date - b.date);

let examsCache = { loaded: false, loading: false, list: [] };
export function loadExams(force = false) {
  if (examsCache.loading || (examsCache.loaded && !force)) return examsCache;
  examsCache.loading = true;
  api('/api/exams')
    .then((r) => (examsCache = { loaded: true, loading: false, list: r.exams }))
    .catch(() => (examsCache = { loaded: true, loading: false, list: [] }))
    .finally(refresh);
  return examsCache;
}
export const generatedExams = () => examsCache.list;

function daysLeft(t) {
  const d = Math.round((D.startOfDay(new Date(t)) - D.startOfDay()) / 86400000);
  return d < 0 ? 'passé' : d === 0 ? "aujourd'hui" : d === 1 ? 'demain' : `J-${d}`;
}
const hm = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function examCard(s, e) {
  const sub = subjectForCourse(s, e.courseId);
  const gen = ui.examGen?.[e.courseId];
  const tries = s.mockExams.filter((m) => m.courseId === e.courseId && m.examId);
  const best = tries.length ? Math.max(...tries.map((m) => m.score)) : null;
  const mine = examsCache.list.filter((x) => x.courseId === e.courseId);
  const soon = e.date - Date.now() < 3 * D.DAY;
  return html`<article class="card exm ${soon ? 'exm-soon' : ''}" id="exam-${e.courseId}">
    <header class="exm-head">
      <div>
        <h3>${e.subject}</h3>
        <p class="muted">${D.capitalize(D.F.full.format(new Date(e.date)))} · ${hm(e.date)}–${hm(e.end || e.date + e.duration * 60000)}${e.room ? ` · ${e.room}` : ''} · ${e.duration} min</p>
      </div>
      <span class="exm-count">${daysLeft(e.date)}</span>
    </header>
    <div class="exm-chips">${(e.chips || []).map((c) => html`<span class="pill">${c}</span>`)}</div>
    ${e.rules?.length ? html`<details class="exm-rules"><summary>Règles de l'épreuve</summary><ul>${e.rules.map((r) => html`<li>${r}</li>`)}</ul>${e.sources?.length ? html`<p class="faint">Source : ${e.sources.join(' · ')}</p>` : ''}</details>` : ''}
    ${e.before?.length
      ? html`<div class="exm-before"><span class="ntag">Avant l'examen</span><ul>${e.before.map((b) => html`<li>${b}</li>`)}</ul></div>`
      : ''}
    <div class="exm-actions">
      <button class="btn btn-primary btn-sm ${gen?.loading ? 'spin' : ''}" data-action="exm:generate" data-course="${e.courseId}" data-mode="nouveau" ${gen?.loading ? 'disabled' : ''}>${icon(gen?.loading ? 'refresh' : 'sparkle', 12)} ${gen?.loading ? 'Claude prépare le sujet… (2 à 4 min)' : 'Examen blanc au vrai format'}</button>
      ${sub ? html`<a class="btn btn-secondary btn-sm" href="#/matiere/${sub.id}">Réviser la matière</a>` : ''}
    </div>
    ${gen?.error ? html`<p class="muted">${gen.error}</p>` : ''}
    ${(e.annales || []).length
      ? html`<div class="exm-sub">Vrais sujets</div>${e.annales.map((id) => {
          const d = docById(id);
          if (!d) return '';
          return html`<div class="exm-row"><span>${icon('files', 12)} ${docTitle(d)}</span>
            <span class="exm-row-actions">
              <a class="nlink" href="#/doc/${d.id}">Voir</a>
              <button class="nlink" data-action="exm:generate" data-course="${e.courseId}" data-doc="${d.id}" data-mode="annale" ${gen?.loading ? 'disabled' : ''}>Le faire en conditions réelles</button>
              <button class="nlink" data-action="exm:generate" data-course="${e.courseId}" data-doc="${d.id}" data-mode="nouveau" ${gen?.loading ? 'disabled' : ''}>Sujet du même style</button>
            </span></div>`;
        })}`
      : ''}
    ${mine.length
      ? html`<div class="exm-sub">Tes examens blancs${best != null ? html` · meilleur : <strong>${fmt(best, 1)}/20</strong>` : ''}</div>${mine.slice(0, 4).map((x) => {
          const t = tries.filter((m) => m.examId === x.id);
          const last = t[t.length - 1];
          return html`<div class="exm-row"><span>${x.mode === 'annale' ? 'Vrai sujet' : 'Sujet généré'} · ${D.F.short.format(new Date(x.createdAt))}</span>
            <span class="exm-row-actions">${last ? html`<span class="muted">${fmt(last.score, 1)}/20</span>` : ''}<a class="nlink" href="#/epreuve/${x.id}">${last ? 'Refaire' : 'Commencer'}</a></span></div>`;
        })}`
      : ''}
  </article>`;
}

export function render() {
  const s = getState();
  loadExams();
  const list = examList(s);
  const head = html`<header class="page-head"><div><p class="eyebrow">${list.length ? `Session : ${list.length} épreuves du ${D.F.short.format(new Date(list[0].date))} au ${D.F.short.format(new Date(list[list.length - 1].date))}` : 'Session d’examens'}</p><h1>Examens</h1></div></header>`;
  if (!list.length) return html`${head}${emptyState({ large: true, title: 'Aucun examen connu', text: 'Les examens apparaissent ici dès qu’ils sont dans ton emploi du temps.' })}`;
  const upcoming = list.filter((e) => (e.end || e.date) > Date.now());
  const past = list.filter((e) => (e.end || e.date) <= Date.now());
  const byDay = new Map();
  for (const e of upcoming) {
    const k = D.startOfDay(new Date(e.date)).getTime();
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  return html`${head}
    <nav class="exm-strip">${upcoming.map((e) => html`<button class="reset exm-dot" data-action="exm:goto" data-course="${e.courseId}"><strong>${daysLeft(e.date)}</strong><span>${e.short || e.subject}</span></button>`)}</nav>
    ${[...byDay.entries()].map(
      ([day, items]) => html`<section class="group"><h3 class="group-title">${D.capitalize(D.F.full.format(new Date(day)))}<span>${items.length}</span></h3><div class="exm-grid">${items.map((e) => examCard(s, e))}</div></section>`,
    )}
    ${past.length ? html`<section class="group"><h3 class="group-title">Passés<span>${past.length}</span></h3><div class="exm-grid">${past.map((e) => examCard(s, e))}</div></section>` : ''}`;
}

on({
  'exm:goto': (el) => document.getElementById(`exam-${el.dataset.course}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  'exm:generate': async (el) => {
    const courseId = Number(el.dataset.course);
    const e = getState().examInfo?.[courseId];
    if (!e) return;
    ui.examGen = ui.examGen || {};
    ui.examGen[courseId] = { loading: true };
    refresh();
    try {
      const exam = await api('/api/ai/mockexam', {
        method: 'POST',
        body: { courseId, docId: el.dataset.doc || null, mode: el.dataset.mode, info: { subject: e.subject, duration: e.duration, formatText: e.formatText, rules: e.rules, navigation: e.navigation, scoring: e.scoring } },
      });
      ui.examGen[courseId] = {};
      loadExams(true);
      toast('Sujet prêt');
      location.hash = `#/epreuve/${exam.id}`;
    } catch (err) {
      ui.examGen[courseId] = { error: err.message };
      refresh();
    }
  },
});
