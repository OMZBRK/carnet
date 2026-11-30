// Lecteur de document : le PDF à gauche, la fiche, les cartes et le quiz de Claude à droite.
import { html, icon, emptyState } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { subjectForCourse } from '../model.js';
import { on } from '../actions.js';
import { api } from '../api.js';
import { md } from '../md.js';
import { docById, docTitle, isPdf, isOffice, isViewable, fileUrl, KIND_SHORT, DOC_KINDS } from '../docs.js';
import { analyzeDoc, loadResult } from '../sync.js';
import { toast } from '../ui.js';
import { renderFiche } from '../fiche.js';
import * as D from '../dates.js';

export const title = 'Document';
export const layout = 'full';

const texts = {};

function loadText(id) {
  if (texts[id]) return;
  texts[id] = { loading: true };
  api(`/api/library/text?id=${encodeURIComponent(id)}`)
    .then((r) => (texts[id] = { text: r.text }))
    .catch((err) => (texts[id] = { error: err.message }))
    .finally(refresh);
}

function pageLink(d, page, label) {
  if (!page || !isPdf(d)) return '';
  return html`<button class="link-btn page-link" data-action="doc:page" data-page="${page}">${label || `p. ${page}`}</button>`;
}

function viewer(d) {
  if (isPdf(d) || (isViewable(d) && !isOffice(d))) {
    return html`<div class="doc-slot" id="doc-slot" data-src="${fileUrl(d, isPdf(d) ? ui.docPage : null)}"><div class="doc-slot-hint">Chargement du document…</div></div>`;
  }
  if (isOffice(d)) {
    loadText(d.id);
    const t = texts[d.id];
    return html`<div class="doc-text">
      <div class="notice">${icon('files')}<div>Aperçu texte de ce fichier ${d.ext.toUpperCase()}. Pour la mise en page d'origine, ouvre-le avec ton application.</div>
        <button class="btn btn-secondary btn-sm" data-action="doc:open-app" data-id="${d.id}" style="margin-left:auto">Ouvrir</button></div>
      ${!t || t.loading ? html`<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>` : t.error ? html`<p class="muted">${t.error}</p>` : md(t.text || '(document vide)')}
    </div>`;
  }
  return html`<div class="doc-text">${emptyState({
    large: true,
    title: `Fichier ${d.ext ? d.ext.toUpperCase() : ''}`,
    text: 'Ce type de fichier ne peut pas être affiché ici. Ouvre-le avec l’application adaptée de ton PC.',
  })}<div style="text-align:center;margin-top:12px"><button class="btn btn-primary btn-sm" data-action="doc:open-app" data-id="${d.id}">Ouvrir avec l'application</button></div></div>`;
}

function aiPanel(s, d, lib) {
  const a = d.ai;
  const current = lib.ai?.current?.id === d.id;
  if (!lib.ai?.available) {
    return emptyState({ text: "Claude Code est introuvable sur ce PC : la lecture automatique n'est pas disponible." });
  }
  if (current || a?.status === 'running') {
    const since = lib.ai?.current?.startedAt ? Math.round((Date.now() - lib.ai.current.startedAt) / 60000) : 0;
    return html`<div class="ai-wait"><span class="spin">${icon('refresh', 18)}</span><div><strong>Claude lit ce document…</strong><p class="muted">Ça prend en général 1 à 4 minutes${since ? ` (déjà ${since} min)` : ''}. La fiche, les cartes et le quiz apparaîtront ici.</p></div></div>`;
  }
  if (a?.status === 'error') {
    return html`<div class="ai-wait">${icon('alert', 18)}<div><strong>La lecture a échoué</strong><p class="muted">${a.error || ''}</p><button class="btn btn-secondary btn-sm" data-action="doc:analyze" data-id="${d.id}">Réessayer</button></div></div>`;
  }
  if (a?.status === 'skipped') {
    return html`<div class="ai-wait">${icon('files', 18)}<div><strong>Pas de fiche pour ce document</strong><p class="muted">${a.reason || ''}</p></div></div>`;
  }
  const eligible = ['cours', 'exercices', 'examen'].includes(d.kind);
  return html`<div class="ai-wait">${icon('sparkle', 18)}<div>
    <strong>${a?.status === 'pending' || eligible ? 'En attente de lecture' : 'Document non analysé automatiquement'}</strong>
    <p class="muted">${eligible ? 'Claude lit tes cours un par un, en commençant par les matières dont le partiel est le plus proche.' : 'Les corrigés et fichiers divers ne sont pas lus automatiquement, pour préserver ton quota.'}</p>
    <button class="btn btn-primary btn-sm" data-action="doc:analyze" data-id="${d.id}">${icon('sparkle', 13)} Lire maintenant</button>
  </div></div>`;
}

function tabFiche(d, r) {
  return renderFiche(d, r);
}

function tabCartes(d, r) {
  const cards = r.flashcards || [];
  if (!cards.length) return emptyState({ text: 'Pas de cartes pour ce document.' });
  const i = Math.min(ui.cardIndex, cards.length - 1);
  const c = cards[i];
  return html`
    <div class="flash ${ui.cardFlipped ? 'flipped' : ''}" data-action="doc:flip" role="button" tabindex="0">
      <span class="tag">${ui.cardFlipped ? 'Réponse' : 'Question'} · ${i + 1}/${cards.length}</span>
      <div class="flash-text">${ui.cardFlipped ? c.a : c.q}</div>
      <span class="flash-hint">${ui.cardFlipped ? '' : 'Clique pour voir la réponse'}</span>
    </div>
    <div class="flash-nav">
      <button class="icon-btn bordered" data-action="doc:card" data-delta="-1" ${i === 0 ? 'disabled' : ''} aria-label="Précédente">${icon('chevL', 15)}</button>
      ${pageLink(d, c.page, `Voir p. ${c.page}`)}
      <button class="icon-btn bordered" data-action="doc:card" data-delta="1" ${i >= cards.length - 1 ? 'disabled' : ''} aria-label="Suivante">${icon('chevR', 15)}</button>
    </div>
    <a class="btn btn-primary btn-block" href="#/train/doc:${d.id}">${icon('play', 11)} S'entraîner sur tout le document</a>`;
}

function tabQuiz(d, r) {
  const n = r.quiz?.length || 0;
  if (!n) return emptyState({ text: 'Pas de quiz pour ce document.' });
  const s = getState();
  const answered = r.quiz.filter((_, i) => s.cards[`${d.id}:q${i}`]).length;
  const right = r.quiz.reduce((k, _, i) => k + (s.cards[`${d.id}:q${i}`]?.right || 0), 0);
  const wrong = r.quiz.reduce((k, _, i) => k + (s.cards[`${d.id}:q${i}`]?.wrong || 0), 0);
  return html`<div class="quiz-intro">
    <div class="quiz-big">${n}</div><p class="muted">questions à choix multiple sur ce document</p>
    ${answered ? html`<p class="muted">Déjà répondu à ${answered} question${answered > 1 ? 's' : ''} · ${right + wrong ? Math.round((right / (right + wrong)) * 100) : 0} % de bonnes réponses</p>` : ''}
    <a class="btn btn-primary" href="#/train/doc:${d.id}:quiz">${icon('play', 11)} Lancer le quiz</a>
  </div>`;
}

// Méthode Feynman : expliquer une notion avec ses mots, Claude corrige.
const feynmanUi = {};

function tabExpliquer(d, r) {
  const s = getState();
  const f = (feynmanUi[d.id] ||= {});
  // Arrivée depuis le bouton « Expliquer » d'une notion de la fiche.
  if (ui.feynmanPreset?.docId === d.id) {
    f.concept = ui.feynmanPreset.concept;
    ui.feynmanPreset = null;
  }
  const concepts = [...new Set([...(r.notions || []).map((n) => n.title), ...(r.chapters || []).map((c) => c.title), ...(r.keyPoints || []).slice(0, 8)])];
  if (f.concept && f.concept !== '__autre' && !concepts.includes(f.concept)) concepts.unshift(f.concept);
  const history = s.feynman.filter((x) => x.docId === d.id).slice(-4).reverse();
  const res = f.result;
  return html`
    <p class="muted" style="font-size:13px;margin-bottom:14px">Choisis une notion et explique-la avec tes propres mots, comme à un camarade, sans regarder le cours. Claude te dit ce qui est juste, ce qui manque et ce qui est faux.</p>
    <label class="feyn-label">Notion</label>
    <select class="select input-sm feyn-select" id="feyn-concept" data-change="feyn:field" data-id="${d.id}" data-field="concept">${concepts.map((c) => html`<option ${c === f.concept ? 'selected' : ''}>${c}</option>`)}<option value="__autre" ${f.concept === '__autre' ? 'selected' : ''}>Autre notion…</option></select>
    ${f.concept === '__autre' ? html`<input class="input input-sm" id="feyn-custom" placeholder="Notion à expliquer" value="${f.custom || ''}" data-input="feyn:field" data-id="${d.id}" data-field="custom" style="width:100%;margin-top:8px" />` : ''}
    <textarea class="notes" id="feyn-text" placeholder="Ton explication…" data-input="feyn:field" data-id="${d.id}" data-field="text" style="margin-top:10px;min-height:160px">${f.text || ''}</textarea>
    <div class="actions-row">
      <button class="btn btn-primary btn-sm ${f.loading ? 'spin' : ''}" data-action="feyn:submit" data-id="${d.id}" ${f.loading ? 'disabled' : ''}>${icon(f.loading ? 'refresh' : 'sparkle', 13)} ${f.loading ? 'Claude corrige… (environ 30 s)' : 'Faire corriger'}</button>
    </div>
    ${f.error ? html`<p class="muted" style="margin-top:10px">${f.error}</p>` : ''}
    ${res
      ? html`<div class="feyn-result">
          <div class="feyn-score"><strong>${res.score}</strong><span>/10</span><p>${res.verdict}</p></div>
          ${res.correct.length ? html`<div class="side-block"><h3>Ce qui est juste</h3><ul class="keypoints">${res.correct.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
          ${res.missing.length ? html`<div class="side-block"><h3>Ce qui manque</h3><ul class="keypoints">${res.missing.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
          ${res.mistakes.length ? html`<div class="side-block"><h3>Erreurs et confusions</h3><ul class="keypoints">${res.mistakes.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
          <div class="side-block"><h3>Explication modèle</h3>${md(res.model)}</div>
        </div>`
      : ''}
    ${history.length
      ? html`<div class="side-block" style="margin-top:20px"><h3>Tes dernières explications</h3>${history.map(
          (h) => html`<div class="feyn-hist"><strong>${h.result.score}/10</strong> <span>${h.concept}</span> <span class="faint">· ${D.F.short.format(new Date(h.at))}</span></div>`,
        )}</div>`
      : ''}`;
}

function tabExos(d, r) {
  const ex = r.exercises || [];
  if (!ex.length) return emptyState({ text: "Pas d'exercices repérés dans ce document." });
  return html`<div class="exo-list">${ex.map(
    (e) => html`<div class="exo"><div><strong>${e.title}</strong>${e.topic ? html`<span class="muted">${e.topic}</span>` : ''}</div>${pageLink(d, e.page)}</div>`,
  )}</div>`;
}

export function render() {
  const s = getState();
  const lib = ui.library;
  const id = ui.route.sub;
  if (!lib.loaded) return html`<div class="page-pad"><div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div></div></div>`;
  const d = docById(id);
  if (!d) return html`<div class="page-pad">${emptyState({ large: true, title: 'Document introuvable', text: "Il a peut-être été retiré de Moodle.", to: 'cours', label: 'Retour aux cours' })}</div>`;

  const course = s.courses[d.courseId];
  const sub = subjectForCourse(s, d.courseId);
  const meta = s.docs[d.id] || {};
  const result = ui.results[d.id];
  if (d.ai?.status === 'done' && (!result || (result.data && Math.max(result.data.at || 0, result.data.upgradedAt || 0) < (d.ai.at || 0) - 60000)) && !result?.loading) loadResult(d.id);
  const r = result?.data;
  const tabs = r
    ? [
        ['fiche', 'Fiche'],
        ['cartes', `Cartes ${r.flashcards?.length || ''}`],
        ['quiz', `Quiz ${r.quiz?.length || ''}`],
        ['expliquer', 'Expliquer'],
        ...(r.exercises?.length ? [['exos', `Exos ${r.exercises.length}`]] : []),
      ]
    : [];
  const tab = tabs.some(([k]) => k === ui.docTab) ? ui.docTab : 'fiche';

  let side;
  if (!r) side = result?.loading ? html`<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div></div>` : aiPanel(s, d, lib);
  else
    side = html`<div class="seg seg-sm doc-tabs">${tabs.map(([k, label]) => html`<button class="${k === tab ? 'on' : ''}" data-action="doc:tab" data-value="${k}">${label}</button>`)}</div>
      <div class="side-content">${tab === 'cartes' ? tabCartes(d, r) : tab === 'quiz' ? tabQuiz(d, r) : tab === 'exos' ? tabExos(d, r) : tab === 'expliquer' ? tabExpliquer(d, r) : tabFiche(d, r)}</div>`;

  const view = ui.docView || 'both';
  const viewSeg = html`<span class="seg seg-sm doc-view">${[
    ['cours', 'Cours'],
    ['both', 'Les deux'],
    ['fiche', 'Fiche'],
  ].map(([k, label]) => html`<button class="${k === view ? 'on' : ''}" data-action="doc:view" data-value="${k}">${label}</button>`)}</span>`;
  return html`<div class="doc-layout view-${view}">
    <div class="doc-main-col">
      <div class="doc-bar">
        <a class="icon-btn" href="#/cours" data-action="doc:back" data-course="${d.courseId}" title="Retour">${icon('arrowL', 16)}</a>
        <div class="doc-bar-title">
          <strong>${docTitle(d)}</strong>
          <span>${sub?.name || course?.name || ''} · ${d.section}</span>
        </div>
        ${viewSeg}
        <select class="select input-sm" data-change="doc:kind" data-id="${d.id}" title="Type de document">
          ${DOC_KINDS.map(([k]) => html`<option value="${k}" ${k === d.kind ? 'selected' : ''}>${KIND_SHORT[k]}</option>`)}
        </select>
        <button class="btn btn-sm ${meta.read ? 'btn-primary' : 'btn-secondary'}" data-action="doc:read" data-id="${d.id}">${icon('check', 12)} ${meta.read ? 'Lu' : 'Marquer comme lu'}</button>
        <button class="icon-btn" data-action="doc:open-app" data-id="${d.id}" title="Ouvrir avec l'application du PC">${icon('external', 15)}</button>
        <a class="icon-btn" href="${fileUrl(d)}&download=1" title="Télécharger">${icon('download', 15)}</a>
      </div>
      ${view === 'fiche' ? '' : viewer(d)}
    </div>
    ${view === 'cours' ? '' : html`<aside class="doc-side">${side}</aside>`}
  </div>`;
}

on({
  'doc:back': (el) => {
    ui.libCourse = Number(el.dataset.course);
    location.hash = `#/cours`;
  },
  'doc:tab': (el) => {
    ui.docTab = el.dataset.value;
    ui.cardFlipped = false;
    refresh();
  },
  'doc:view': (el) => {
    ui.docView = el.dataset.value;
    refresh();
  },
  'doc:page': (el) => {
    if (ui.docView === 'fiche') ui.docView = 'both';
    ui.docPage = Number(el.dataset.page) || null;
    refresh();
  },
  'doc:flip': () => {
    ui.cardFlipped = !ui.cardFlipped;
    refresh();
  },
  'doc:card': (el) => {
    ui.cardIndex = Math.max(0, ui.cardIndex + Number(el.dataset.delta));
    ui.cardFlipped = false;
    refresh();
  },
  'doc:read': (el) =>
    update((s) => {
      const m = (s.docs[el.dataset.id] ||= {});
      m.read = m.read ? null : Date.now();
    }),
  'doc:analyze': (el) => analyzeDoc(el.dataset.id),
  'feyn:field': (el) => {
    const f = (feynmanUi[el.dataset.id] ||= {});
    f[el.dataset.field] = el.value;
    if (el.dataset.field === 'concept') refresh();
  },
  'feyn:submit': async (el) => {
    const id = el.dataset.id;
    const f = (feynmanUi[id] ||= {});
    const sel = document.getElementById('feyn-concept')?.value;
    f.custom = (document.getElementById('feyn-custom')?.value || f.custom || '').trim();
    f.text = document.getElementById('feyn-text')?.value || '';
    f.concept = sel;
    const concept = sel === '__autre' ? f.custom : sel;
    if (!concept || f.text.trim().length < 30) {
      toast('Choisis une notion et écris au moins quelques phrases.', 'error');
      return;
    }
    f.loading = true;
    f.error = null;
    refresh();
    try {
      const result = await api('/api/ai/feynman', { method: 'POST', body: { docId: id, concept, explanation: f.text } });
      f.result = result;
      update((s) => s.feynman.push({ id: crypto.randomUUID().slice(0, 8), docId: id, concept, text: f.text, result, at: Date.now() }));
    } catch (err) {
      f.error = err.message;
    } finally {
      f.loading = false;
      refresh();
    }
  },
  'doc:open-app': async (el) => {
    try {
      await api('/api/library/open', { method: 'POST', body: { id: el.dataset.id } });
      toast('Ouverture du fichier…');
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'doc:kind': async (el) => {
    try {
      await api('/api/library/kind', { method: 'POST', body: { id: el.dataset.id, kind: el.value } });
      const d = docById(el.dataset.id);
      if (d) d.kind = el.value;
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
});
