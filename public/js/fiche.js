// Fiche de révision « format 2 » : des notions courtes, illustrées, reliées au cours,
// avec une vidéo à chercher et une question pour vérifier qu'on a compris.
import { html, icon } from './ui.js';
import { getState, ui, update, refresh } from './store.js';
import { subjectForCourse } from './model.js';
import { on } from './actions.js';
import { api } from './api.js';
import { md } from './md.js';
import { reviewCard, isPdf } from './docs.js';
import { loadResult } from './sync.js';
import { toast } from './ui.js';
import * as D from './dates.js';

const checkUi = {};
const upgrading = {};

export const notionKey = (docId, i) => `${docId}:n${i}`;

// État de compréhension d'une notion d'après sa dernière question : 'ok', 'ko' ou null (pas testée).
export function notionState(s, docId, i) {
  const c = s.cards[notionKey(docId, i)];
  if (!c) return null;
  return c.lastOk === false ? 'ko' : 'ok';
}

export function notionDot(st) {
  return html`<span class="ndot ${st || 'none'}" title="${st === 'ok' ? 'Comprise' : st === 'ko' ? 'À revoir' : 'Pas encore testée'}"></span>`;
}

const ytUrl = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const wikiUrl = (q) => `https://fr.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`;

function pageRef(d, page) {
  if (!page) return '';
  if (!isPdf(d)) return html`<span class="nref">Cours · p. ${page}</span>`;
  return html`<button class="nref" data-action="doc:page" data-page="${page}" title="Afficher la page dans le cours">${icon('files', 12)} Cours p. ${page}</button>`;
}

export function visual(v) {
  if (!v || v.type === 'none') return '';
  if (v.type === 'steps') {
    return html`<figure class="viz">
      ${v.title ? html`<figcaption>${v.title}</figcaption>` : ''}
      <ol class="viz-steps">${v.steps.map((x, i) => html`<li><span class="viz-n">${i + 1}</span><span>${x}</span></li>`)}</ol>
    </figure>`;
  }
  if (v.type === 'compare') {
    return html`<figure class="viz">
      ${v.title ? html`<figcaption>${v.title}</figcaption>` : ''}
      <div class="viz-compare" style="--cols:${v.columns.length}">${v.columns.map(
        (c) => html`<div class="viz-col"><strong>${c.title}</strong><ul>${c.points.map((p) => html`<li>${p}</li>`)}</ul></div>`,
      )}</div>
    </figure>`;
  }
  if (v.type === 'tree') {
    return html`<figure class="viz">
      ${v.title ? html`<figcaption>${v.title}</figcaption>` : ''}
      <div class="viz-tree"><div class="viz-root">${v.root}</div><div class="viz-children">${v.children.map((c) => html`<span>${c}</span>`)}</div></div>
    </figure>`;
  }
  return '';
}

function checkBlock(d, n, i) {
  const key = notionKey(d.id, i);
  const c = checkUi[key];
  if (!c?.open || !n.check) return '';
  const chosen = c.chosen;
  return html`<div class="ncheck">
    <p class="ncheck-q">${n.check.q}</p>
    <div class="choices">${n.check.choices.map((txt, k) => {
      let cls = '';
      if (chosen != null) cls = k === n.check.answer ? 'right' : k === chosen ? 'wrong' : 'dim';
      return html`<button class="choice ${cls}" data-action="fiche:answer" data-doc="${d.id}" data-i="${i}" data-k="${k}" ${chosen != null ? 'disabled' : ''}><kbd>${k + 1}</kbd><span>${txt}</span></button>`;
    })}</div>
    ${chosen != null ? html`<div class="explain"><strong>${chosen === n.check.answer ? 'Compris.' : 'Pas tout à fait.'}</strong> ${n.check.why}</div>` : ''}
  </div>`;
}

function notionCard(s, d, n, i) {
  const st = notionState(s, d.id, i);
  return html`<article class="notion" id="notion-${i}">
    <header class="notion-head">
      <span class="notion-n">${String(i + 1).padStart(2, '0')}</span>
      <h3>${n.title}</h3>
      ${notionDot(st)}
    </header>
    <div class="notion-essential">${md(n.essential)}</div>
    ${n.formula ? html`<div class="notion-formula">${n.formula}</div>` : ''}
    ${visual(n.visual)}
    ${n.example ? html`<p class="nline"><span class="ntag">Exemple</span><span>${n.example}</span></p>` : ''}
    ${n.pitfall ? html`<p class="nline npit"><span class="ntag">Piège</span><span>${n.pitfall}</span></p>` : ''}
    <footer class="notion-foot">
      ${pageRef(d, n.page)}
      <a class="nlink" href="${ytUrl(n.query)}" target="_blank" rel="noopener" title="Chercher une explication vidéo">${icon('play', 11)} Vidéo</a>
      <a class="nlink" href="${wikiUrl(n.title)}" target="_blank" rel="noopener">${icon('external', 12)} Wikipédia</a>
      <span class="nspacer"></span>
      <button class="nlink" data-action="fiche:explain" data-doc="${d.id}" data-concept="${n.title}" title="L'expliquer avec tes mots (méthode Feynman)">Expliquer</button>
      ${n.check ? html`<button class="btn btn-sm ${st === 'ok' ? 'btn-secondary' : 'btn-primary'}" data-action="fiche:check" data-doc="${d.id}" data-i="${i}">${st ? 'Re-tester' : 'Teste-toi'}</button>` : ''}
    </footer>
    ${checkBlock(d, n, i)}
  </article>`;
}

function chapterVideos(s, d) {
  const sub = subjectForCourse(s, d.courseId);
  const ch = sub?.chapters.find((c) => c.docId === d.id);
  const vids = (ch && s.videos[ch.id]) || [];
  if (!vids.length) return '';
  return html`<section class="fiche-videos">
    <h3>Vidéos sélectionnées pour ce chapitre</h3>
    ${vids.map(
      (v) => html`<button class="fvid" data-action="video:open" data-subject="${sub.id}" data-chapter="${ch.id}" data-video="${v.id}">
        <img src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt="" loading="lazy" />
        <span><strong>${v.title}</strong><small>${v.channel || ''}${v.minutes ? ` · ${v.minutes} min` : ''}</small></span>
      </button>`,
    )}
  </section>`;
}

function legacy(d, r) {
  if (!upgrading[d.id]) {
    upgrading[d.id] = 'running';
    api('/api/ai/upgrade', { method: 'POST', body: { id: d.id } })
      .then(() => {
        upgrading[d.id] = 'done';
        ui.results[d.id] = null;
        loadResult(d.id);
      })
      .catch((err) => {
        upgrading[d.id] = err.message;
        refresh();
      });
  }
  const state = upgrading[d.id];
  return html`
    <div class="fiche-hero"><h2>${r.title}</h2></div>
    <div class="notice">${state === 'running' ? html`<span class="spin">${icon('refresh', 15)}</span>` : icon('sparkle', 15)}<div>${state === 'running'
      ? 'Mise au nouveau format en cours : notions courtes, schémas et tests (environ 1 min).'
      : `Mise au nouveau format impossible pour l'instant${state && state !== 'done' ? ` : ${state}` : ''}.`}</div></div>
    ${r.keyPoints?.length ? html`<ul class="fiche-keys">${r.keyPoints.map((k) => html`<li>${k}</li>`)}</ul>` : ''}
    <details class="fiche-more"><summary>Fiche complète</summary>${md(r.summary)}</details>`;
}

export function renderFiche(d, r) {
  const s = getState();
  if (r.format !== 2 || !r.notions?.length) return legacy(d, r);
  if (ui.pendingNotion != null) {
    const target = ui.pendingNotion;
    ui.pendingNotion = null;
    setTimeout(() => document.getElementById(`notion-${target}`)?.scrollIntoView({ block: 'start' }), 60);
  }
  const states = r.notions.map((_, i) => notionState(s, d.id, i));
  const ok = states.filter((x) => x === 'ok').length;
  const ko = states.filter((x) => x === 'ko').length;
  return html`
    <div class="fiche-hero">
      <h2>${r.title}</h2>
      ${r.tldr ? html`<p class="fiche-tldr">${r.tldr}</p>` : ''}
      <div class="fiche-progress">
        <span class="fp-bar">${states.map((x) => html`<i class="${x || 'none'}"></i>`)}</span>
        <span class="muted">${ok}/${r.notions.length} notions comprises${ko ? ` · ${ko} à revoir` : ''}</span>
        <a class="btn btn-secondary btn-sm" href="#/train/doc:${d.id}:check">${icon('play', 10)} Tester tout</a>
      </div>
      <nav class="fiche-toc">${r.notions.map((n, i) => html`<button class="reset" data-action="fiche:goto" data-i="${i}">${notionDot(states[i])}${n.title}</button>`)}</nav>
    </div>
    ${r.notions.map((n, i) => notionCard(s, d, n, i))}
    ${r.summary ? html`<details class="fiche-more" open><summary>Compléments</summary>${md(r.summary)}</details>` : ''}
    ${chapterVideos(s, d)}
    <p class="faint fiche-foot">Fiche générée par Claude ${r.at ? `le ${D.F.short.format(new Date(r.upgradedAt || r.at))}` : ''} à partir du cours. Vérifie toujours avec le support.</p>`;
}

on({
  'fiche:check': (el) => {
    const key = notionKey(el.dataset.doc, el.dataset.i);
    checkUi[key] = checkUi[key]?.open && checkUi[key].chosen == null ? { open: false } : { open: true, chosen: null };
    refresh();
  },
  'fiche:answer': (el) => {
    const { doc, i, k } = el.dataset;
    const key = notionKey(doc, i);
    const r = ui.results[doc]?.data;
    const n = r?.notions?.[Number(i)];
    if (!n?.check || checkUi[key]?.chosen != null) return;
    checkUi[key] = { open: true, chosen: Number(k) };
    const ok = Number(k) === n.check.answer;
    update((s) => reviewCard(s, key, ok ? 3 : 1));
    if (!ok) toast('Relis la notion et la page du cours, puis re-teste-toi.');
  },
  'fiche:goto': (el) => {
    document.getElementById(`notion-${el.dataset.i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  'fiche:explain': (el) => {
    ui.docTab = 'expliquer';
    ui.feynmanPreset = { docId: el.dataset.doc, concept: el.dataset.concept };
    refresh();
  },
});
