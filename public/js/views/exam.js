// Partiel blanc : QCM chronométré sur toute une matière, sans correction avant la fin.
import { html, icon, emptyState, progressBar } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { findSubject, CHAPTER_STATES } from '../model.js';
import { on } from '../actions.js';
import { bankFor, reviewCard, applySessionToChapters, docById, docTitle } from '../docs.js';
import { recallNow } from '../fsrs.js';
import { fmt } from '../grades.js';
import { uid } from '../store.js';

export const title = 'Partiel blanc';
const SEC_PER_Q = 90;

function shuffle(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

function pool(sub) {
  return sub?.courseId ? bankFor({ courseIds: [sub.courseId], type: 'mcq' }) : [];
}

// Les questions fragiles (oubliées, ou peu revues) ont plus de chances de tomber.
function pick(s, items, n) {
  const scored = items.map((i) => {
    const c = s.cards[i.id];
    const r = recallNow(c);
    const weakness = !c ? 0.6 : c.lastOk === false ? 1 : r == null ? 0.5 : 1 - r;
    return { i, key: weakness + Math.random() * 0.8 };
  });
  return scored.sort((a, b) => b.key - a.key).slice(0, n).map((x) => x.i);
}

function ensure() {
  const key = ui.route.sub;
  if (!ui.exam || ui.exam.key !== key) ui.exam = { key, phase: 'setup', count: 20 };
  return ui.exam;
}

function submit() {
  const e = ui.exam;
  if (e.phase !== 'run') return;
  clearInterval(e.timer);
  const results = e.qs.map((q) => ({ id: q.id, ok: e.answers[q.id] === q.answer }));
  const correct = results.filter((r) => r.ok).length;
  const minutes = Math.max(1, Math.round((Date.now() - e.startedAt) / 60000));
  let changes = [];
  update((s) => {
    for (const r of results) reviewCard(s, r.id, r.ok ? 3 : 1);
    changes = applySessionToChapters(s, results);
    s.mockExams.push({ id: uid(), subjectId: e.key, at: Date.now(), n: results.length, correct, score: (correct / results.length) * 20, minutes });
  });
  Object.assign(e, { phase: 'done', results, correct, changes, minutes });
  document.title = 'Partiel blanc · Carnet';
  refresh();
}

function remaining(e) {
  return Math.max(0, e.endsAt - Date.now());
}
const clock = (ms) => {
  const t = Math.ceil(ms / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

function tickTimer() {
  const e = ui.exam;
  if (!e || e.phase !== 'run') return;
  const el = document.querySelector('[data-exam-clock]');
  if (el) {
    el.textContent = clock(remaining(e));
    el.classList.toggle('urgent', remaining(e) < 60000);
  }
  if (remaining(e) <= 0) submit();
}

export function render() {
  const s = getState();
  const e = ensure();
  const sub = findSubject(s, e.key);
  const back = '#/revisions';
  const head = html`<div class="train-head"><a class="icon-btn" href="${back}" title="Quitter">${icon('x', 16)}</a><span class="train-label">Partiel blanc · ${sub?.name || ''}</span>`;
  const items = pool(sub);

  if (!items.length) {
    return html`<div class="train">${head}</div>${emptyState({
      large: true,
      title: 'Pas encore de questions pour cette matière',
      text: 'Le partiel blanc puise dans les QCM générés par Claude à partir des supports. Lance la lecture des cours de cette matière dans la page Cours.',
      to: 'cours',
      label: 'Voir les cours',
    })}</div>`;
  }

  if (e.phase === 'setup') {
    const options = [10, 20, 30].filter((n) => n <= items.length || n === 10);
    const n = Math.min(e.count, items.length);
    return html`<div class="train">${head}</div>
      <div class="tcard exam-setup">
        <span class="tag">Conditions d'examen</span>
        <div class="tq">${n} questions · ${Math.round((n * SEC_PER_Q) / 60)} minutes</div>
        <p class="muted">Pas de correction avant la fin, pas de retour au cours. Les questions sont tirées de tous les supports de la matière, en priorité celles que tu maîtrises le moins. Ton résultat compte dans la répétition espacée et dans l'avancement des chapitres.</p>
        <div class="seg">${options.map((k) => html`<button class="${k === e.count ? 'on' : ''}" data-action="exam:count" data-value="${k}">${Math.min(k, items.length)} questions</button>`)}</div>
        <div class="tactions"><button class="btn btn-primary" data-action="exam:start">${icon('clock', 14)} Commencer le partiel</button></div>
      </div></div>`;
  }

  if (e.phase === 'run') {
    const q = e.qs[e.index];
    const answered = Object.keys(e.answers).length;
    return html`<div class="train">${head}<span class="exam-clock" data-exam-clock>${clock(remaining(e))}</span></div>
      <div class="train-progress">${progressBar(answered / e.qs.length)}</div>
      <div class="tcard">
        <span class="tag">Question ${e.index + 1} sur ${e.qs.length}</span>
        <div class="tq">${q.q}</div>
        <div class="choices">${q.order.map(
          (ci, pos) => html`<button class="choice ${e.answers[q.id] === ci ? 'picked' : ''}" data-action="exam:answer" data-choice="${ci}"><kbd>${pos + 1}</kbd><span>${q.choices[ci]}</span></button>`,
        )}</div>
        <div class="exam-nav">
          <button class="btn btn-secondary btn-sm" data-action="exam:move" data-delta="-1" ${e.index === 0 ? 'disabled' : ''}>${icon('chevL', 13)} Précédente</button>
          <div class="exam-grid">${e.qs.map(
            (x, i) => html`<button class="${i === e.index ? 'cur' : ''} ${e.answers[x.id] != null ? 'done' : ''}" data-action="exam:goto" data-i="${i}">${i + 1}</button>`,
          )}</div>
          ${e.index < e.qs.length - 1
            ? html`<button class="btn btn-secondary btn-sm" data-action="exam:move" data-delta="1">Suivante ${icon('chevR', 13)}</button>`
            : html`<button class="btn btn-primary btn-sm" data-action="exam:submit">Rendre la copie</button>`}
        </div>
      </div>
      <p class="muted" style="text-align:center;font-size:12.5px;margin-top:14px">${answered}/${e.qs.length} réponses · <button class="link-btn" data-action="exam:submit">Rendre la copie maintenant</button></p>
    </div>`;
  }

  const score = (e.correct / e.results.length) * 20;
  const wrong = e.qs.filter((q) => e.answers[q.id] !== q.answer);
  return html`<div class="train">${head}</div>
    <div class="tcard tdone">
      <span class="tag">Copie rendue · ${e.minutes} min</span>
      <div class="score">${fmt(score, 1)}<span>/20</span></div>
      <p class="muted">${e.correct} bonne${e.correct > 1 ? 's' : ''} réponse${e.correct > 1 ? 's' : ''} sur ${e.results.length}. ${score >= 14 ? 'Très solide.' : score >= 10 ? 'C’est la moyenne : travaille les questions ratées ci-dessous.' : 'Il reste du travail : les questions ratées sont dans ton carnet d’erreurs.'}</p>
      ${e.changes?.length ? html`<div class="changes">${e.changes.map((c) => html`<div>${icon('check', 12)} <strong>${c.chapter}</strong> <span class="muted">→ ${CHAPTER_STATES[c.state]}</span></div>`)}</div>` : ''}
      <div class="tactions"><a class="btn btn-secondary" href="#/notes">Voir mes notes</a><button class="btn btn-primary" data-action="exam:again">Nouveau partiel</button></div>
    </div>
    ${wrong.length
      ? html`<section class="group" style="margin-top:28px"><h3 class="group-title">Corrections<span>${wrong.length}</span></h3><div class="list">${wrong.map((q) => {
          const d = docById(q.docId);
          return html`<div class="err-row"><div class="err-main">
            <div class="err-q">${q.q}</div>
            ${e.answers[q.id] != null ? html`<div class="err-x"><span class="tag">Ta réponse</span> <s>${q.choices[e.answers[q.id]]}</s></div>` : html`<div class="err-x"><span class="tag">Sans réponse</span></div>`}
            <div class="err-a"><span class="tag">Réponse</span> ${q.choices[q.answer]}</div>
            <div class="err-x">${q.explanation}</div>
            ${d ? html`<div class="err-meta"><a class="link-btn" href="#/doc/${d.id}" data-action="train:source" data-doc="${d.id}" data-page="${q.page || ''}">${icon('files', 12)} ${docTitle(d)}${q.page ? ` · p. ${q.page}` : ''}</a></div>` : ''}
          </div></div>`;
        })}</div></section>`
      : ''}
  </div>`;
}

export function onKey(ev) {
  const e = ui.exam;
  if (!e || e.phase !== 'run') return false;
  const q = e.qs[e.index];
  if (ev.key >= '1' && ev.key <= String(q.order.length)) {
    e.answers[q.id] = q.order[Number(ev.key) - 1];
    refresh();
    return true;
  }
  if (ev.key === 'ArrowRight' || ev.key === 'Enter') {
    e.index = Math.min(e.qs.length - 1, e.index + 1);
    refresh();
    return true;
  }
  if (ev.key === 'ArrowLeft') {
    e.index = Math.max(0, e.index - 1);
    refresh();
    return true;
  }
  return ev.key >= '1' && ev.key <= '9';
}

on({
  'exam:count': (el) => {
    ui.exam.count = Number(el.dataset.value);
    refresh();
  },
  'exam:start': () => {
    const s = getState();
    const e = ui.exam;
    const items = pool(findSubject(s, e.key));
    const chosen = pick(s, items, Math.min(e.count, items.length));
    e.qs = chosen.map((q) => ({ ...q, order: shuffle(q.choices.map((_, i) => i)) }));
    e.answers = {};
    e.index = 0;
    e.startedAt = Date.now();
    e.endsAt = Date.now() + e.qs.length * SEC_PER_Q * 1000;
    e.phase = 'run';
    clearInterval(e.timer);
    e.timer = setInterval(tickTimer, 1000);
    refresh();
  },
  'exam:answer': (el) => {
    const e = ui.exam;
    e.answers[e.qs[e.index].id] = Number(el.dataset.choice);
    refresh();
  },
  'exam:move': (el) => {
    const e = ui.exam;
    e.index = Math.max(0, Math.min(e.qs.length - 1, e.index + Number(el.dataset.delta)));
    refresh();
  },
  'exam:goto': (el) => {
    ui.exam.index = Number(el.dataset.i);
    refresh();
  },
  'exam:submit': () => submit(),
  'exam:again': () => {
    ui.exam = null;
    refresh();
  },
});
