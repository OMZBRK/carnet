// Séance d'entraînement : flashcards et QCM, planifiés par FSRS.
import { html, icon, emptyState, progressBar } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { findSubject, activeSubjects, CHAPTER_STATES } from '../model.js';
import { on } from '../actions.js';
import { bankFor, buildSession, reviewCard, applySessionToChapters, docById, docTitle, errorItems } from '../docs.js';
import { preview, intervalLabel } from '../fsrs.js';

export const title = 'Entraînement';

const GRADES = [
  [1, 'Oublié'],
  [2, 'Difficile'],
  [3, 'Bien'],
  [4, 'Facile'],
];

function scopeOf(key) {
  const s = getState();
  const [type, id, mode] = String(key || 'all').split(':');
  if (type === 'doc') {
    const d = docById(id);
    return {
      label: d ? docTitle(d) : 'Document',
      back: `#/doc/${id}`,
      items: mode === 'check' ? bankFor({ docId: id }).filter((i) => i.check) : bankFor({ docId: id, type: mode === 'quiz' ? 'mcq' : undefined }),
      opts: { all: true, limit: mode === 'quiz' ? 15 : mode === 'check' ? 20 : 25 },
    };
  }
  if (type === 'subject') {
    const sub = findSubject(s, id);
    const all = bankFor({ courseIds: sub?.courseId ? [sub.courseId] : [] });
    // Quiz de toute la matière : QCM de tous les documents, mélangés (pratique alternée).
    if (mode === 'quiz') {
      return { label: `${sub?.name || 'Matière'} · quiz complet`, back: `#/matiere/${id}`, items: interleave(all.filter((i) => i.type === 'mcq')), opts: { all: true, limit: 20, keepOrder: true } };
    }
    return { label: sub?.name || 'Matière', back: `#/matiere/${id}`, items: all, opts: { limit: 20 } };
  }
  if (type === 'errors') {
    return { label: "Carnet d'erreurs", back: '#/revisions/erreurs', items: errorItems(s), opts: { all: true, limit: 30 } };
  }
  const courseIds = activeSubjects(s).map((x) => x.courseId).filter(Boolean);
  return { label: 'Toutes les matières', back: '#/today', items: bankFor({ courseIds }), opts: { limit: 25 } };
}

// Alterne les documents : un QCM de chaque à tour de rôle, dans un ordre aléatoire.
function interleave(items) {
  const byDoc = new Map();
  for (const i of items.slice().sort(() => Math.random() - 0.5)) {
    if (!byDoc.has(i.docId)) byDoc.set(i.docId, []);
    byDoc.get(i.docId).push(i);
  }
  const lanes = [...byDoc.values()];
  const out = [];
  while (lanes.some((l) => l.length)) for (const l of lanes) if (l.length) out.push(l.shift());
  return out;
}

function ensureSession() {
  const key = ui.route.sub || 'all';
  if (ui.train && ui.train.key === key && !ui.train.waiting) return ui.train;
  if (!ui.bank.loaded) {
    ui.train = { key, waiting: true };
    return ui.train;
  }
  const scope = scopeOf(key);
  const ids = buildSession(getState(), scope.items, scope.opts);
  ui.train = {
    key,
    label: scope.label,
    back: scope.back,
    ids,
    index: 0,
    revealed: false,
    chosen: null,
    results: [],
    requeued: new Set(),
    changes: null,
    empty: !scope.items.length,
  };
  return ui.train;
}

function finish(t) {
  if (t.changes) return;
  let changes = [];
  update((s) => (changes = applySessionToChapters(s, t.results)), { silent: true });
  t.changes = changes;
}

// Une carte oubliée revient une fois en fin de séance.
function answer(grade) {
  const t = ui.train;
  const id = t.ids[t.index];
  t.results.push({ id, ok: grade > 1 });
  update((s) => reviewCard(s, id, grade), { silent: true });
  if (grade === 1 && !t.requeued.has(id)) {
    t.requeued.add(id);
    t.ids.push(id);
  }
}

function next() {
  const t = ui.train;
  t.index++;
  t.revealed = false;
  t.chosen = null;
  if (t.index >= t.ids.length) finish(t);
  refresh();
}

function sourceLink(item) {
  const d = docById(item.docId);
  if (!d) return '';
  return html`<a class="link-btn" href="#/doc/${d.id}" data-action="train:source" data-doc="${d.id}" data-page="${item.page || ''}">${icon('files', 12)} ${docTitle(d)}${item.page ? ` · p. ${item.page}` : ''}</a>`;
}

function card(item, t) {
  const s = getState();
  if (item.type === 'card') {
    const intervals = preview(s.cards[item.id]);
    return html`<div class="tcard">
      <span class="tag">Carte${t.requeued.has(item.id) && t.index >= t.ids.indexOf(item.id) + 1 ? ' · à revoir' : ''}</span>
      <div class="tq">${item.q}</div>
      ${t.revealed
        ? html`<div class="ta">${item.a}</div>
          <div class="grades">${GRADES.map(
            ([g, label]) => html`<button class="grade ${g === 3 ? 'grade-main' : ''}" data-action="train:grade" data-grade="${g}">
              <span><kbd>${g}</kbd> ${label}</span><small>${intervalLabel(intervals[g - 1])}</small>
            </button>`,
          )}</div>`
        : html`<div class="tactions"><button class="btn btn-primary" data-action="train:reveal"><kbd>Espace</kbd> Afficher la réponse</button></div>`}
      <div class="tsource">${sourceLink(item)}</div>
    </div>`;
  }
  const chosen = t.chosen;
  return html`<div class="tcard">
    <span class="tag">QCM</span>
    <div class="tq">${item.q}</div>
    <div class="choices">${item.choices.map((c, i) => {
      let cls = '';
      if (chosen != null) cls = i === item.answer ? 'right' : i === chosen ? 'wrong' : 'dim';
      return html`<button class="choice ${cls}" data-action="train:choose" data-i="${i}" ${chosen != null ? 'disabled' : ''}><kbd>${i + 1}</kbd><span>${c}</span>${chosen != null && i === item.answer ? icon('check', 14) : ''}</button>`;
    })}</div>
    ${chosen != null
      ? html`<div class="explain"><strong>${chosen === item.answer ? 'Bonne réponse.' : 'Raté.'}</strong> ${item.explanation}</div>
        <div class="tactions"><button class="btn btn-primary" data-action="train:next"><kbd>Entrée</kbd> Suivant</button></div>`
      : ''}
    <div class="tsource">${sourceLink(item)}</div>
  </div>`;
}

// Fin de séance : les notions ratées, regroupées, avec un lien vers la fiche.
function weakNotions(t) {
  const miss = new Map();
  const firstOk = new Map();
  for (const r of t.results) if (!firstOk.has(r.id)) firstOk.set(r.id, r.ok);
  for (const [id, ok] of firstOk) {
    if (ok) continue;
    const item = ui.bank.byId.get(id);
    if (!item) continue;
    const d = docById(item.docId);
    const key = `${item.docId}|${item.topic || ''}`;
    const e = miss.get(key) || { doc: d, topic: item.topic, page: item.page, n: 0 };
    e.n++;
    miss.set(key, e);
  }
  if (!miss.size) return '';
  const list = [...miss.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  return html`<div class="weak">
    <h3>À revoir en priorité</h3>
    ${list.map(
      (e) => html`<a class="weak-row" href="#/doc/${e.doc?.id || ''}" data-action="train:source" data-doc="${e.doc?.id || ''}" data-page="${e.page || ''}">
        <span><strong>${e.topic || (e.doc ? docTitle(e.doc) : 'Document')}</strong>${e.topic && e.doc ? html`<small>${docTitle(e.doc)}</small>` : ''}</span>
        <span class="muted">${e.n} erreur${e.n > 1 ? 's' : ''}${e.page ? ` · p. ${e.page}` : ''}</span>
      </a>`,
    )}
  </div>`;
}

export function render() {
  const t = ensureSession();
  const head = (label, back) => html`<div class="train-head"><a class="icon-btn" href="${back || '#/revisions'}" title="Quitter">${icon('x', 16)}</a><span class="train-label">${label}</span>`;
  if (t.waiting) return html`<div class="train">${head('Entraînement')}</div><div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div></div></div>`;
  if (t.empty) {
    return html`<div class="train">${head(t.label, t.back)}</div>${emptyState({
      large: true,
      title: t.key === 'errors' ? 'Aucune erreur en attente' : 'Pas encore de questions',
      text:
        t.key === 'errors'
          ? 'Les questions ratées apparaîtront ici jusqu’à ce que tu les réussisses.'
          : "Claude n'a pas encore lu de document pour cette sélection. Les cartes et QCM apparaîtront dès qu'une fiche sera prête.",
      to: 'cours',
      label: t.key === 'errors' ? '' : 'Voir les cours',
    })}</div>`;
  }
  if (!t.ids.length) {
    return html`<div class="train">${head(t.label, t.back)}</div>${emptyState({
      large: true,
      title: 'Tout est à jour',
      text: "Aucune carte à revoir aujourd'hui pour cette sélection. Reviens demain, ou relance une séance complète.",
    })}<div style="text-align:center;margin-top:14px"><button class="btn btn-secondary btn-sm" data-action="train:all">Revoir toutes les questions</button></div></div>`;
  }
  const total = t.ids.length;
  if (t.index >= total) {
    const firstTry = new Map();
    for (const r of t.results) if (!firstTry.has(r.id)) firstTry.set(r.id, r.ok);
    const ok = [...firstTry.values()].filter(Boolean).length;
    const n = firstTry.size;
    return html`<div class="train">${head(t.label, t.back)}</div>
      <div class="tcard tdone">
        <span class="tag">Séance terminée</span>
        <div class="score">${ok}<span>/${n}</span></div>
        <p class="muted">${ok / n >= 0.8 ? 'Excellent, tu maîtrises bien.' : ok / n >= 0.5 ? 'Pas mal. Les questions ratées reviendront plus vite.' : 'Ça vaut le coup de relire le cours : les questions ratées sont dans ton carnet d’erreurs.'}</p>
        ${weakNotions(t)}
        ${t.changes?.length
          ? html`<div class="changes">${t.changes.map((c) => html`<div>${icon('check', 12)} <strong>${c.chapter}</strong> <span class="muted">· ${c.subject} → ${CHAPTER_STATES[c.state]}</span></div>`)}</div>`
          : ''}
        <div class="tactions">
          <a class="btn btn-secondary" href="${t.back}">Terminer</a>
          <button class="btn btn-primary" data-action="train:restart">Nouvelle séance</button>
        </div>
      </div></div>`;
  }
  const item = ui.bank.byId.get(t.ids[t.index]);
  if (!item) {
    t.index++;
    return render();
  }
  const first = new Map();
  for (const r of t.results) if (!first.has(r.id)) first.set(r.id, r.ok);
  const okN = [...first.values()].filter(Boolean).length;
  let streak = 0;
  for (let k = t.results.length - 1; k >= 0 && t.results[k].ok; k--) streak++;
  return html`<div class="train">${head(t.label, t.back)}<span class="train-live">${first.size ? html`<span title="Bonnes réponses du premier coup">${icon('check', 12)} ${okN}/${first.size}</span>` : ''}${streak >= 3 ? html`<span class="train-streak">Série de ${streak}</span>` : ''}</span><span class="train-count">${Math.min(t.index + 1, total)} / ${total}</span></div>
    <div class="train-progress">${progressBar(t.index / total)}</div>
    ${card(item, t)}
  </div>`;
}

export function onKey(ev) {
  const t = ui.train;
  if (!t || t.waiting || !t.ids || t.index >= t.ids.length) return false;
  const item = ui.bank.byId.get(t.ids[t.index]);
  if (!item) return false;
  if (item.type === 'card') {
    if (!t.revealed && (ev.key === ' ' || ev.key === 'Enter')) {
      t.revealed = true;
      refresh();
      return true;
    }
    if (t.revealed && ev.key >= '1' && ev.key <= '4') {
      answer(Number(ev.key));
      next();
      return true;
    }
    return ev.key >= '1' && ev.key <= '9';
  }
  if (t.chosen == null && ev.key >= '1' && ev.key <= String(item.choices.length)) {
    choose(Number(ev.key) - 1);
    return true;
  }
  if (t.chosen != null && (ev.key === 'Enter' || ev.key === ' ')) {
    next();
    return true;
  }
  return ev.key >= '1' && ev.key <= '9';
}

function choose(i) {
  const t = ui.train;
  const item = ui.bank.byId.get(t.ids[t.index]);
  if (t.chosen != null || !item) return;
  t.chosen = i;
  answer(i === item.answer ? 3 : 1);
  refresh();
}

on({
  'train:reveal': () => {
    ui.train.revealed = true;
    refresh();
  },
  'train:grade': (el) => {
    answer(Number(el.dataset.grade));
    next();
  },
  'train:choose': (el) => choose(Number(el.dataset.i)),
  'train:next': () => next(),
  'train:restart': () => {
    ui.train = null;
    refresh();
  },
  'train:all': () => {
    const scope = scopeOf(ui.train.key);
    ui.train = { ...ui.train, ids: buildSession(getState(), scope.items, { ...scope.opts, all: true }), index: 0, results: [], requeued: new Set(), changes: null };
    refresh();
  },
  'train:source': (el) => {
    ui.pendingPage = Number(el.dataset.page) || null;
    location.hash = `#/doc/${el.dataset.doc}`;
  },
});
