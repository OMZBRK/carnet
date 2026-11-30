// Vue d'ensemble d'une matière : tout le cours en un coup d'œil (notions de chaque support),
// la compréhension, le quiz de toute la matière, Feynman sur n'importe quelle notion et les vidéos.
import { html, icon, emptyState, progressBar } from '../ui.js';
import { getState, ui, refresh } from '../store.js';
import { findSubject, subjectProgress, examDateOf } from '../model.js';
import { on } from '../actions.js';
import { closeLayer } from '../layer.js';
import { api } from '../api.js';
import { bankFor } from '../docs.js';
import { notionState, notionDot } from '../fiche.js';
import { subjectAverage, fmt } from '../grades.js';
import { ectsFor } from '../curriculum.js';
import * as D from '../dates.js';

export const title = 'Matière';

const cache = {};

function load(courseId) {
  const c = cache[courseId];
  if (c && (c.loading || Date.now() - c.at < 60000)) return c;
  cache[courseId] = { loading: true, docs: c?.docs || [] };
  api(`/api/ai/course?id=${courseId}`)
    .then((r) => (cache[courseId] = { docs: r.docs, at: Date.now() }))
    .catch((err) => (cache[courseId] = { docs: [], error: err.message, at: Date.now() }))
    .finally(refresh);
  return cache[courseId];
}

function daysUntil(date) {
  return Math.ceil((date - D.startOfDay()) / 86400000);
}

function docBlock(s, d) {
  const states = d.notions.map((_, i) => notionState(s, d.docId, i));
  const ok = states.filter((x) => x === 'ok').length;
  return html`<article class="mdoc">
    <header>
      <span class="mdoc-section">${d.section || ''}</span>
      <button class="reset mdoc-title" data-action="matiere:open" data-doc="${d.docId}">${d.title}</button>
      ${d.notions.length ? html`<span class="mdoc-score muted">${ok}/${d.notions.length}</span>` : ''}
    </header>
    ${d.tldr ? html`<p class="mdoc-tldr">${d.tldr}</p>` : ''}
    ${d.notions.length
      ? html`<div class="mdoc-notions">${d.notions.map(
          (n, i) => html`<button class="mnotion" data-action="matiere:notion" data-doc="${d.docId}" data-i="${i}" title="${n.essential.replace(/\*\*/g, '')}">${notionDot(states[i])}<span>${n.title}</span></button>`,
        )}</div>`
      : d.keyPoints.length
        ? html`<ul class="mdoc-keys">${d.keyPoints.map((k) => html`<li>${k}</li>`)}</ul><p class="faint" style="font-size:12px;margin:6px 0 0">Ancienne fiche : elle passera au nouveau format automatiquement.</p>`
        : ''}
  </article>`;
}

function videos(s, sub) {
  const withVids = sub.chapters.filter((c) => s.videos[c.id]?.length);
  const searching = ui.videoSearch?.[sub.id]?.loading;
  return html`<section class="card msec">
    <div class="card-head"><div><h2>Vidéos</h2><p class="sub">${withVids.length ? `${withVids.length} chapitre${withVids.length > 1 ? 's' : ''} avec des vidéos vérifiées` : 'Des explications vidéo choisies pour chaque chapitre'}</p></div>
      <button class="btn btn-secondary btn-sm ${searching ? 'spin' : ''}" data-action="video:search" data-id="${sub.id}" ${searching ? 'disabled' : ''}>${icon(searching ? 'refresh' : 'search', 13)} ${searching ? 'Recherche… (2 à 4 min)' : 'Trouver des vidéos'}</button></div>
    ${withVids.length
      ? html`<div class="mvids">${withVids.flatMap((c) =>
          s.videos[c.id].slice(0, 2).map(
            (v) => html`<button class="fvid" data-action="video:open" data-subject="${sub.id}" data-chapter="${c.id}" data-video="${v.id}">
              <img src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt="" loading="lazy" />
              <span><strong>${v.title}</strong><small>${c.title}${v.channel ? ` · ${v.channel}` : ''}</small></span>
            </button>`,
          ),
        )}</div>`
      : ''}
  </section>`;
}

export function render() {
  const s = getState();
  const sub = findSubject(s, ui.route.sub);
  if (!sub) return html`<div>${emptyState({ large: true, title: 'Matière introuvable', to: 'revisions', label: 'Retour aux révisions' })}</div>`;
  const data = sub.courseId ? load(sub.courseId) : { docs: [] };
  const docs = data.docs || [];
  const items = sub.courseId ? bankFor({ courseIds: [sub.courseId] }) : [];
  const mcq = items.filter((i) => i.type === 'mcq').length;
  const allNotions = docs.flatMap((d) => d.notions.map((n, i) => ({ ...n, docId: d.docId, i, st: notionState(s, d.docId, i) })));
  const ok = allNotions.filter((n) => n.st === 'ok').length;
  const ko = allNotions.filter((n) => n.st === 'ko');
  const prog = subjectProgress(sub);
  const avg = subjectAverage(s, sub);
  const ects = ectsFor(s, sub.id);
  const exam = examDateOf(sub);
  const days = exam ? daysUntil(exam) : null;

  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">${[ects != null ? `${fmt(ects)} ECTS` : null, days != null && days >= 0 ? (days === 0 ? "Partiel aujourd'hui" : `Partiel dans ${days} j`) : null].filter(Boolean).join(' · ') || 'Matière'}</p>
        <h1>${sub.name}</h1>
      </div>
      <div class="head-actions">
        <a class="btn btn-secondary btn-sm" href="#/revisions">${icon('arrowL', 13)} Révisions</a>
        ${mcq ? html`<a class="btn btn-primary btn-sm" href="#/train/subject:${sub.id}:quiz">${icon('play', 10)} Quiz de toute la matière</a>` : ''}
      </div>
    </header>

    <section class="stats">
      <div class="tile"><span class="tile-label">Notions comprises</span><span class="tile-value">${ok}<small>/${allNotions.length}</small></span><span class="tile-sub">${ko.length ? `${ko.length} à revoir` : allNotions.length ? 'teste-toi notion par notion' : 'en attente des fiches'}</span></div>
      <div class="tile"><span class="tile-label">Chapitres</span><span class="tile-value">${prog.mastered}<small>/${prog.total}</small></span><span class="tile-sub">maîtrisés · ${prog.doing} en cours</span>${progressBar(prog.pct)}</div>
      <div class="tile"><span class="tile-label">Questions</span><span class="tile-value">${items.length}</span><span class="tile-sub">${mcq} QCM · ${items.length - mcq} cartes</span></div>
      <div class="tile"><span class="tile-label">Moyenne</span><span class="tile-value">${fmt(avg.avg)}<small>/20</small></span><span class="tile-sub">${avg.graded}/${avg.total} épreuves notées</span></div>
    </section>

    <section class="mactions">
      <a class="maction" href="#/train/subject:${sub.id}:quiz"><strong>Quiz complet</strong><span>QCM de tous les supports, alternés</span></a>
      <a class="maction" href="#/train/subject:${sub.id}"><strong>Révision espacée</strong><span>Cartes et QCM dus aujourd'hui</span></a>
      <a class="maction" href="#/exam/${sub.id}"><strong>Partiel blanc</strong><span>Chronométré, noté sur 20</span></a>
      <button class="maction reset" data-action="matiere:feynman" data-id="${sub.id}" ${allNotions.length ? '' : 'disabled'}><strong>Expliquer une notion</strong><span>Méthode Feynman, au hasard parmi celles à revoir</span></button>
    </section>

    ${ko.length
      ? html`<section class="group"><h3 class="group-title">À revoir<span>${ko.length}</span></h3>
          <div class="mdoc-notions">${ko.map((n) => html`<button class="mnotion" data-action="matiere:notion" data-doc="${n.docId}" data-i="${n.i}">${notionDot('ko')}<span>${n.title}</span></button>`)}</div></section>`
      : ''}

    <section class="group">
      <h3 class="group-title">Tout le cours en un coup d'œil<span>${docs.length}</span></h3>
      ${data.loading && !docs.length
        ? html`<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div></div>`
        : docs.length
          ? html`<div class="mdocs">${docs.map((d) => docBlock(s, d))}</div>`
          : emptyState({ text: "Claude n'a pas encore lu de support pour cette matière. Les fiches arrivent au fil de la lecture." })}
    </section>

    ${videos(s, sub)}`;
}

function openNotion(docId, i) {
  ui.docView = 'fiche';
  ui.pendingTab = 'fiche';
  ui.pendingNotion = i == null ? null : Number(i);
  location.hash = `#/doc/${docId}`;
}

on({
  'matiere:go': (el) => {
    closeLayer();
    location.hash = `#/matiere/${el.dataset.id}`;
  },
  'matiere:open': (el) => openNotion(el.dataset.doc, null),
  'matiere:notion': (el) => openNotion(el.dataset.doc, el.dataset.i),
  'matiere:feynman': (el) => {
    const s = getState();
    const sub = findSubject(s, el.dataset.id);
    const docs = cache[sub?.courseId]?.docs || [];
    const all = docs.flatMap((d) => d.notions.map((n, i) => ({ docId: d.docId, title: n.title, st: notionState(s, d.docId, i) })));
    const pool = all.filter((n) => n.st !== 'ok');
    const pick = (pool.length ? pool : all)[Math.floor(Math.random() * (pool.length || all.length))];
    if (!pick) return;
    ui.docView = 'fiche';
    ui.pendingTab = 'expliquer';
    ui.feynmanPreset = { docId: pick.docId, concept: pick.title };
    location.hash = `#/doc/${pick.docId}`;
  },
});

