// Page « Méthodes » : « qu'est-ce que je fais maintenant ? ». On choisit sa situation, Carnet donne
// une recette en quelques étapes lançables ; puis pourquoi ces méthodes, et le catalogue complet.
// Contient aussi le mode « feuille blanche » (écrire de mémoire puis comparer avec la fiche).
import { html, raw, icon, toast } from '../ui.js';
import { getState, ui, update, refresh, uid } from '../store.js';
import { activeSubjects, subjectForCourse } from '../model.js';
import { on } from '../actions.js';
import { docById, docTitle } from '../docs.js';
import { loadResult } from '../sync.js';
import {
  METHODS, GROUPS, SITUATIONS, SCIENCE, LOW_VALUE, situationById, situationOfDay, stepMinutes, nextExam,
  methodBadge, readyDocs, subjectsWithQuestions, launch,
} from '../methods.js';
import { pomodorosToday, timerState } from '../timer.js';

export const title = 'Méthodes';

// ---------------------------------------------------------------- sélecteurs

function subjectSelect(s, { needQuestions = false, selected = '', free = false, live = false } = {}) {
  const list = needQuestions ? subjectsWithQuestions(s) : activeSubjects(s).filter((x) => x.kind !== 'perso');
  return html`<select class="select input-sm" name="subject" aria-label="Matière" ${live ? raw('data-change="method:pick"') : ''}>
    ${free ? html`<option value="">Toutes les matières</option>` : ''}
    ${list.map((x) => html`<option value="${x.id}" ${x.id === selected ? 'selected' : ''}>${x.name}</option>`)}
  </select>`;
}

// Documents avec fiche, groupés par matière ; le dernier ouvert (ou celui de la matière proposée) est présélectionné.
export function docSelect(s, selected = '', subjectId = '') {
  const docs = readyDocs(s);
  if (!docs.length) return html`<p class="faint method-none">Aucune fiche prête pour l'instant.</p>`;
  const sub = subjectId && activeSubjects(s).find((x) => x.id === subjectId);
  const pool = sub ? docs.filter((d) => d.courseId === sub.courseId) : [];
  const recent = (list) => [...list].sort((a, b) => (s.docs[b.id]?.opened || 0) - (s.docs[a.id]?.opened || 0))[0]?.id;
  const last = selected || recent(pool) || recent(docs);
  const bySubject = new Map();
  for (const d of docs) {
    const name = subjectForCourse(s, d.courseId)?.name || s.courses[d.courseId]?.name || 'Autre';
    if (!bySubject.has(name)) bySubject.set(name, []);
    bySubject.get(name).push(d);
  }
  return html`<select class="select input-sm" name="doc" aria-label="Cours">
    ${[...bySubject].map(
      ([name, list]) => html`<optgroup label="${name}">${list.map((d) => html`<option value="${d.id}" ${d.id === last ? 'selected' : ''}>${docTitle(d)}</option>`)}</optgroup>`,
    )}
  </select>`;
}

function picker(s, kind, { subjectId = '', needQuestions = false, free = false, live = false } = {}) {
  if (kind === 'subject') return subjectSelect(s, { selected: subjectId, needQuestions, free, live });
  if (kind === 'doc') return docSelect(s, '', subjectId);
  return '';
}

const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`);

// ---------------------------------------------------------------- situations et recettes

function recipe(s, sit, { subjectId = '', featured = false } = {}) {
  // La matière choisie dans cette recette (les durées en dépendent : examen blanc = durée réelle).
  subjectId = ui.methodPick?.[sit.id] || subjectId;
  const total = sit.steps.reduce((n, st) => n + stepMinutes(s, st, subjectId), 0);
  return html`<div class="sit-recipe" data-method-box="${sit.id}">
    ${sit.pick !== 'none'
      ? html`<div class="sit-pick"><span class="muted">${sit.pick === 'doc' ? 'Cours' : 'Matière'}</span>${picker(s, sit.pick, { subjectId, live: true })}</div>`
      : ''}
    <ol class="sit-steps">${sit.steps.map(
      (st, i) => html`<li>
        <span class="sit-n">${i + 1}</span>
        <div class="sit-step-main"><strong>${st.label}</strong><span class="muted">${st.detail}</span></div>
        <span class="sit-min">${fmtMin(stepMinutes(s, st, subjectId))}</span>
        ${st.act ? html`<button class="btn ${featured && i === 0 ? 'btn-primary' : 'btn-secondary'} btn-sm" data-action="method:step" data-act="${st.act}">${icon('play', 10)} Lancer</button>` : ''}
      </li>`,
    )}</ol>
    <p class="faint sit-total">Environ ${fmtMin(total)} en tout. Fais les étapes dans l'ordre ; tu peux t'arrêter après n'importe laquelle.</p>
  </div>`;
}

function today(s) {
  const day = situationOfDay(s);
  const sit = situationById(day.id);
  return html`<section class="card sit-today">
    <p class="eyebrow">Pour toi aujourd'hui</p>
    <h2>${sit.title}</h2>
    <p class="sit-reason">${day.reason}</p>
    ${recipe(s, sit, { subjectId: day.subjectId, featured: true })}
  </section>`;
}

function situations(s) {
  const open = ui.methodSit;
  const ex = nextExam(s);
  return html`<section class="group">
    <h3 class="group-title">Ou choisis ta situation<span>${SITUATIONS.length}</span></h3>
    <div class="sit-grid">${SITUATIONS.map(
      (sit) => html`<button class="reset sit-card ${open === sit.id ? 'on' : ''}" data-action="method:situation" data-id="${sit.id}">
        <strong>${sit.title}</strong><span>${sit.hint}</span>
      </button>`,
    )}</div>
    ${open ? html`<div class="card sit-open" id="sit-${open}"><div class="sit-open-head"><h3>${situationById(open).title}</h3>
      <button class="icon-btn" data-action="method:situation" data-id="${open}" aria-label="Fermer">${icon('x', 14)}</button></div>
      ${recipe(s, situationById(open), { subjectId: ex?.sub.id || '' })}</div>` : ''}
  </section>`;
}

// ---------------------------------------------------------------- pourquoi, et catalogue

function science() {
  return html`<section class="group">
    <h3 class="group-title">Pourquoi ces méthodes ?</h3>
    <div class="card sci">
      <p class="sci-intro">Il existe beaucoup de méthodes. Celles de Carnet sont celles que la recherche en sciences cognitives trouve les plus efficaces pour retenir et comprendre.</p>
      <ul class="sci-list">${SCIENCE.map((x) => html`<li><strong>${x.name}</strong><span>${x.text}</span><small>${x.src}</small></li>`)}</ul>
      <p class="sci-low"><span class="ntag">Peu efficace</span><span>${LOW_VALUE.text} <small class="faint">${LOW_VALUE.src}</small></span></p>
    </div>
  </section>`;
}

function methodItem(s, m) {
  const badge = methodBadge(s, m.id);
  const ex = nextExam(s);
  const blocked = (m.pick === 'doc' && !readyDocs(s).length) || (m.id === 'mock' && ui.bank.loaded && !subjectsWithQuestions(s).length && !Object.keys(s.examInfo || {}).length);
  return html`<details class="mcat" data-method-box="${m.id}">
    <summary><span class="method-icon">${icon(m.icon, 14)}</span><strong>${m.name}</strong><span class="muted mcat-what">${m.what}</span>${badge ? html`<span class="method-badge">${badge}</span>` : ''}</summary>
    <div class="mcat-body">
      <p><span class="ntag">Quand</span> ${m.when}</p>
      <ol class="mcat-steps">${m.steps.map((x) => html`<li>${x}</li>`)}</ol>
      <p class="muted mcat-why">${m.why}</p>
      ${m.paper ? html`<p class="mcat-paper">${icon('file', 12)} ${m.paper}</p>` : ''}
      <div class="method-go">
        ${picker(s, m.pick, { subjectId: ex?.sub.id || '', needQuestions: m.id === 'recall', free: m.id === 'pomodoro' })}
        <button class="btn btn-secondary btn-sm" data-action="method:launch" data-method="${m.id}" ${blocked ? 'disabled' : ''}>${icon('play', 11)} ${m.cta}</button>
      </div>
    </div>
  </details>`;
}

function catalog(s) {
  return html`<section class="group">
    <h3 class="group-title">Toutes les méthodes<span>${METHODS.length}</span></h3>
    <div class="mcat-groups">${GROUPS.map(
      ([g, label]) => html`<div class="mcat-group"><p class="mcat-label">${label}</p>${METHODS.filter((m) => m.group === g).map((m) => methodItem(s, m))}</div>`,
    )}</div>
  </section>`;
}

function statsLine(s) {
  const since = new Date().setHours(0, 0, 0, 0);
  const todayFocus = s.focus.filter((f) => f.start >= since);
  const minutes = todayFocus.reduce((n, f) => n + (f.minutes || 0), 0);
  const pomos = pomodorosToday(s);
  const t = timerState();
  return html`<div class="method-stats">
    <span><strong>${pomos}</strong> pomodoro${pomos > 1 ? 's' : ''} aujourd'hui</span>
    <span><strong>${minutes}</strong> min de travail</span>
    ${t.active ? html`<span class="method-live">${t.mode === 'pomodoro' ? (t.phase === 'work' ? 'Pomodoro en cours' : 'En pause') : 'Session en cours'} · <span data-timer-mirror>${t.display}</span></span>` : ''}
  </div>`;
}

function page(s) {
  return html`
    <header class="page-head">
      <div><p class="eyebrow">Qu'est-ce que je fais maintenant, et comment ?</p><h1>Méthodes</h1></div>
    </header>
    ${statsLine(s)}
    ${today(s)}
    ${situations(s)}
    ${science()}
    ${catalog(s)}
  `;
}

// ---------------------------------------------------------------- feuille blanche

const norm = (str) =>
  String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const STOP = new Set(['avec', 'dans', 'pour', 'mais', 'plus', 'cette', 'entre', 'leurs', 'elles', 'sont', 'etre', 'avoir', 'comme', 'chaque', 'toute', 'toutes', 'aussi', 'donc', 'alors', 'quand', 'permet', 'permettent', 'selon', 'sans', 'sous', 'tres']);
const words = (str) => norm(str).match(/[a-z0-9]{4,}/g)?.filter((w) => !STOP.has(w)) || [];

// Un point est présumé couvert si une bonne partie de ses mots importants apparaît dans ton texte.
function guessCovered(points, text) {
  const have = new Set(words(text).map((w) => w.slice(0, 6)));
  return points.map((p, i) => {
    const ws = [...new Set(words(p).map((w) => w.slice(0, 6)))];
    if (!ws.length) return null;
    const hit = ws.filter((w) => have.has(w)).length;
    return hit / ws.length >= 0.4 ? i : null;
  }).filter((i) => i != null);
}

function pointsOf(r) {
  const list = r?.keyPoints || r?.essentials || r?.key_points || [];
  if (list.length) return list.map((p) => (typeof p === 'string' ? p : p.text || p.title || '')).filter(Boolean);
  return (r?.chapters || []).map((c) => c.title).filter(Boolean);
}

const clock = (ms) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const blurtLeft = (b) => b.minutes * 60000 - (Date.now() - b.startedAt);

function blurtSetup(s) {
  const minutes = ui.blurt?.minutes || 10;
  return html`<section class="card blurt-setup" data-method-box="blurting">
    <h2>Feuille blanche</h2>
    <p class="muted">Choisis un cours, écris tout ce dont tu te souviens sans regarder, puis compare avec les points essentiels de la fiche.</p>
    <div class="method-go">${docSelect(s, ui.blurt?.docId)}</div>
    <div class="chips blurt-chips">${[5, 10, 15, 20].map((m) => html`<button type="button" class="${m === minutes ? 'on' : ''}" data-action="blurt:minutes" data-value="${m}">${m} min</button>`)}</div>
    <button class="btn btn-primary" data-action="method:launch" data-method="blurting" ${readyDocs(s).length ? '' : 'disabled'}>${icon('play', 12)} Commencer</button>
  </section>`;
}

function blurtWrite(b, d) {
  const left = blurtLeft(b);
  return html`<section class="blurt">
    <div class="blurt-bar">
      <div><p class="eyebrow">Feuille blanche · sans regarder le cours</p><h2>${docTitle(d)}</h2></div>
      <span class="blurt-clock ${left <= 0 ? 'is-over' : ''}" data-blurt-clock>${left <= 0 ? 'Temps écoulé' : clock(left)}</span>
    </div>
    <textarea id="blurt-text" class="blurt-text" data-input="blurt:text" placeholder="Définitions, formules, schémas décrits en mots, exemples, étapes… Tout ce qui te vient, dans le désordre.">${b.text}</textarea>
    <div class="blurt-actions">
      <button class="btn btn-ghost btn-sm" data-action="blurt:quit">Abandonner</button>
      <button class="btn btn-primary" data-action="blurt:done">${icon('check', 13)} J'ai fini, comparer</button>
    </div>
  </section>`;
}

function blurtCompare(b, d) {
  const res = ui.results[d.id];
  if (!res?.data) {
    if (!res?.loading) loadResult(d.id);
    return html`<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
  }
  const points = pointsOf(res.data);
  if (!b.guessed) {
    b.checked = guessCovered(points, b.text);
    b.guessed = true;
  }
  const n = b.checked.length;
  const pct = points.length ? Math.round((n / points.length) * 100) : 0;
  return html`<section class="blurt">
    <div class="blurt-bar">
      <div><p class="eyebrow">Feuille blanche · résultat</p><h2>${docTitle(d)}</h2></div>
      <span class="blurt-score"><strong>${n}</strong> / ${points.length} points · ${pct} %</span>
    </div>
    <div class="blurt-cols">
      <div class="blurt-mine"><h3>Ce que tu as écrit</h3><div class="blurt-written">${b.text.trim() || html`<span class="faint">(rien)</span>`}</div></div>
      <div class="blurt-points">
        <h3>Points essentiels de la fiche</h3>
        <p class="faint">Coche ceux que tu avais. Carnet en a pré-coché d'après tes mots : corrige si besoin.</p>
        <ul>${points.map(
          (p, i) => html`<li><button class="reset blurt-point ${b.checked.includes(i) ? 'on' : ''}" data-action="blurt:check" data-i="${i}">
            <span class="blurt-box">${b.checked.includes(i) ? icon('check', 11) : ''}</span><span>${p}</span></button></li>`,
        )}</ul>
      </div>
    </div>
    <div class="blurt-actions">
      <button class="btn btn-ghost btn-sm" data-action="blurt:again">Recommencer</button>
      <a class="btn btn-secondary btn-sm" href="#/doc/${d.id}">${icon('files', 12)} Relire la fiche</a>
      <button class="btn btn-secondary btn-sm" data-action="method:launch" data-method="feynman" data-doc="${d.id}">${icon('sparkle', 12)} Expliquer un point oublié</button>
      <a class="btn btn-primary btn-sm" href="#/methodes">Terminé</a>
    </div>
  </section>`;
}

function blurtView(s) {
  const b = ui.blurt;
  const d = b?.docId && docById(b.docId);
  const back = html`<a class="link-btn method-back" href="#/methodes">${icon('arrowL', 12)} Méthodes</a>`;
  if (!ui.library.loaded) return html`${back}<div class="skeleton-list"><div class="skeleton"></div></div>`;
  if (!b || !d || b.phase === 'setup') return html`${back}${blurtSetup(s)}`;
  return html`${back}${b.phase === 'compare' ? blurtCompare(b, d) : blurtWrite(b, d)}`;
}

export function render() {
  const s = getState();
  if (ui.route.sub === 'feuille-blanche') return blurtView(s);
  return page(s);
}

// Horloge de la feuille blanche (sans redessiner la page, pour ne pas gêner la saisie).
setInterval(() => {
  const b = ui.blurt;
  const el = document.querySelector('[data-blurt-clock]');
  if (el && b?.phase === 'write') {
    const left = blurtLeft(b);
    el.textContent = left <= 0 ? 'Temps écoulé' : clock(left);
    if (left <= 0 && !el.classList.contains('is-over')) {
      el.classList.add('is-over');
      toast('Temps écoulé : termine ta phrase puis compare.');
    }
  }
  const mirror = document.querySelector('[data-timer-mirror]');
  if (mirror) mirror.textContent = timerState().display;
}, 1000);

on({
  'method:pick': (el) => {
    const box = el.closest('[data-method-box]');
    ui.methodPick = { ...(ui.methodPick || {}), [box?.dataset.methodBox]: el.value };
    refresh();
  },
  'blurt:text': (el) => {
    if (ui.blurt) ui.blurt.text = el.value;
  },
  'blurt:minutes': (el) => {
    ui.blurt = { ...(ui.blurt || {}), phase: 'setup', minutes: Number(el.dataset.value) };
    refresh();
  },
  'blurt:done': () => {
    const b = ui.blurt;
    if (!b) return;
    b.text = document.getElementById('blurt-text')?.value ?? b.text;
    b.phase = 'compare';
    const minutes = Math.max(1, Math.round((Date.now() - b.startedAt) / 60000));
    const sub = subjectForCourse(getState(), docById(b.docId)?.courseId);
    update((s) => s.focus.push({ id: uid(), subjectId: sub?.id || null, start: b.startedAt, minutes, method: 'blurting', docId: b.docId }));
    refresh();
  },
  'blurt:check': (el) => {
    const b = ui.blurt;
    const i = Number(el.dataset.i);
    b.checked = b.checked.includes(i) ? b.checked.filter((x) => x !== i) : [...b.checked, i];
    refresh();
  },
  'blurt:again': () => {
    ui.blurt = { ...ui.blurt, phase: 'write', text: '', startedAt: Date.now(), checked: [], guessed: false };
    refresh();
  },
  'blurt:quit': () => {
    ui.blurt = { ...ui.blurt, phase: 'setup', text: '' };
    refresh();
  },
});

