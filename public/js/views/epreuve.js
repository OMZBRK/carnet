// Passer un examen blanc en conditions réelles : chronomètre de la vraie durée, types de questions
// de la vraie épreuve, notation selon ses règles, puis correction détaillée et notions à revoir.
import { html, icon, emptyState } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { subjectForCourse } from '../model.js';
import { on } from '../actions.js';
import { md } from '../md.js';
import { loadExams, generatedExams } from './examens.js';
import { fmt } from '../grades.js';

export const title = 'Épreuve';
export const layout = 'full';

const KEY = (id) => `carnet-epreuve-${id}`;
let timer = null;
let timerFor = null;

function flat(exam) {
  const out = [];
  exam.sections.forEach((sec, si) => sec.questions.forEach((q, qi) => out.push({ ...q, key: `${si}.${qi}`, section: sec.title })));
  return out;
}

function session(exam) {
  if (ui.epreuve?.id === exam.id) return ui.epreuve;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY(exam.id)) || 'null');
  } catch {
    saved = null;
  }
  ui.epreuve = saved && !saved.submitted ? saved : { id: exam.id, answers: {}, flagged: {}, index: 0, startedAt: null, submitted: false, self: {} };
  return ui.epreuve;
}
const save = (p) => localStorage.setItem(KEY(p.id), JSON.stringify(p));

// ---------------------------------------------------------------- notation

const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(',', '.');
function shortOk(q, a) {
  const n = norm(a);
  if (!n) return false;
  return q.accepted.some((x) => {
    const m = norm(x);
    if (m === n) return true;
    const fa = Number(n);
    const fb = Number(m);
    return Number.isFinite(fa) && Number.isFinite(fb) && Math.abs(fa - fb) <= Math.max(1e-9, Math.abs(fb) * 1e-6);
  });
}

export function grade(exam, p) {
  const sc = exam.scoring || {};
  const allOrNothing = sc.multiAllOrNothing !== false;
  let total = 0;
  let got = 0;
  const detail = {};
  for (const q of flat(exam)) {
    const a = p.answers[q.key];
    total += q.points;
    let ratio = 0;
    let answered = a != null && a !== '' && !(Array.isArray(a) && !a.length) && !(typeof a === 'object' && !Array.isArray(a) && !Object.keys(a).length);
    if (q.type === 'single') ratio = a === q.answers[0] ? 1 : 0;
    else if (q.type === 'multi') {
      const chosen = new Set(a || []);
      const good = new Set(q.answers);
      const exact = chosen.size === good.size && [...good].every((i) => chosen.has(i));
      if (allOrNothing) ratio = exact ? 1 : 0;
      else ratio = Math.max(0, ([...chosen].filter((i) => good.has(i)).length - [...chosen].filter((i) => !good.has(i)).length) / good.size);
    } else if (q.type === 'truefalse' || q.type === 'kprime') {
      const errors = q.statements.filter((s, i) => (a || {})[i] !== s.answer).length;
      ratio = q.statements.length === 1 ? (errors ? 0 : 1) : errors === 0 ? 1 : errors === 1 ? 0.5 : 0;
    } else if (q.type === 'short') ratio = shortOk(q, a) ? 1 : 0;
    else if (q.type === 'dropdown') ratio = q.blanks.filter((b, i) => (a || {})[i] === b.answer).length / q.blanks.length;
    else if (q.type === 'open') ratio = p.self?.[q.key] ?? 0;
    let pts = ratio * q.points;
    if (sc.negative && answered && ratio === 0 && (q.type === 'single' || q.type === 'multi')) pts = -0.25 * q.points;
    got += pts;
    detail[q.key] = { ratio, pts, answered };
  }
  const score = total ? Math.max(0, (got / total) * 20) : 0;
  return { score, got, total, detail };
}

// ---------------------------------------------------------------- questions

function questionView(q, p, locked) {
  const a = p.answers[q.key];
  const dis = locked ? 'disabled' : '';
  let body = '';
  if (q.type === 'single' || q.type === 'multi') {
    const multi = q.type === 'multi';
    body = html`<div class="choices">${q.choices.map((c, i) => {
      const on = multi ? (a || []).includes(i) : a === i;
      return html`<button class="choice ${on ? 'picked' : ''}" data-action="ep:pick" data-q="${q.key}" data-i="${i}" data-multi="${multi ? 1 : 0}" ${dis}><kbd>${String.fromCharCode(65 + i)}</kbd><span>${c}</span></button>`;
    })}</div>${multi ? html`<p class="faint ep-hint">Plusieurs réponses possibles.</p>` : ''}`;
  } else if (q.type === 'truefalse' || q.type === 'kprime') {
    body = html`<table class="ep-kprime"><thead><tr><th></th><th>Vrai</th><th>Faux</th></tr></thead><tbody>${q.statements.map(
      (st, i) => html`<tr><td>${q.statements.length === 1 && st.text.trim() === q.text.trim() ? html`<span class="muted">Ton choix</span>` : st.text}</td>${[true, false].map((v) => html`<td><button class="ep-tf ${(a || {})[i] === v ? 'picked' : ''}" data-action="ep:tf" data-q="${q.key}" data-i="${i}" data-v="${v ? 1 : 0}" ${dis}>${v ? 'V' : 'F'}</button></td>`)}</tr>`,
    )}</tbody></table>`;
  } else if (q.type === 'short') {
    body = html`<input class="input ep-short" value="${a || ''}" placeholder="${q.format || 'Ta réponse'}" data-input="ep:short" data-q="${q.key}" ${dis} />${q.format ? html`<p class="faint ep-hint">Format attendu : ${q.format}</p>` : ''}`;
  } else if (q.type === 'dropdown') {
    body = html`<div class="ep-drops">${q.blanks.map(
      (b, i) => html`<label><span class="muted">Menu ${i + 1}</span><select class="select input-sm" data-change="ep:drop" data-q="${q.key}" data-i="${i}" ${dis}><option value="">—</option>${b.options.map((o, k) => html`<option value="${k}" ${(a || {})[i] === k ? 'selected' : ''}>${o}</option>`)}</select></label>`,
    )}</div>`;
  } else {
    body = html`<textarea class="notes ep-open" rows="8" placeholder="Rédige ta réponse (justifications, calculs)…" data-input="ep:short" data-q="${q.key}" ${dis}>${a || ''}</textarea>`;
  }
  return html`<div class="ep-q-text">${md(q.text)}</div>${body}`;
}

function correctionView(q, p, d) {
  let answer = '';
  if (q.type === 'single' || q.type === 'multi') answer = q.answers.map((i) => q.choices[i]).join(' · ');
  else if (q.type === 'truefalse' || q.type === 'kprime') answer = q.statements.map((s) => `${s.answer ? 'Vrai' : 'Faux'} : ${s.text}`).join('\n');
  else if (q.type === 'short') answer = q.accepted[0];
  else if (q.type === 'dropdown') answer = q.blanks.map((b, i) => `Menu ${i + 1} : ${b.options[b.answer]}`).join(' · ');
  return html`<div class="ep-corr ${d.ratio === 1 ? 'ok' : d.ratio > 0 ? 'half' : 'ko'}">
    <div class="ep-corr-head"><strong>${q.type === 'open' ? 'À corriger toi-même' : d.ratio === 1 ? 'Juste' : d.ratio > 0 ? 'En partie' : d.answered ? 'Faux' : 'Sans réponse'}</strong><span>${fmt(d.pts, 2)} / ${fmt(q.points, 2)} pt</span></div>
    ${q.type === 'open'
      ? html`<div class="ep-model">${md(q.model || q.explanation)}</div>
        <div class="ep-self">Ta note : ${[0, 0.5, 1].map((v) => html`<button class="btn btn-sm ${p.self?.[q.key] === v ? 'btn-primary' : 'btn-secondary'}" data-action="ep:self" data-q="${q.key}" data-v="${v}">${v === 0 ? '0' : v === 0.5 ? 'la moitié' : 'tout'}</button>`)}</div>`
      : html`<p class="ep-answer"><span class="ntag">Réponse</span>${answer}</p>`}
    ${q.explanation && q.type !== 'open' ? html`<p class="ep-why">${q.explanation}</p>` : ''}
    ${q.topic ? html`<p class="faint ep-topic">Notion : ${q.topic}</p>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- page

function clock(p, exam) {
  if (!p.startedAt) return `${exam.duration}:00`;
  const left = Math.max(0, exam.duration * 60 - Math.floor((Date.now() - p.startedAt) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

function startClock(exam) {
  clearInterval(timer);
  timerFor = exam.id;
  timer = setInterval(() => {
    const p = ui.epreuve;
    const el = document.getElementById('ep-clock');
    if (!p || p.id !== exam.id || p.submitted || !p.startedAt) {
      timerFor = null;
      return clearInterval(timer);
    }
    if (el) el.textContent = clock(p, exam);
    const left = exam.duration * 60 - (Date.now() - p.startedAt) / 1000;
    if (el) el.parentElement.classList.toggle('warn', left < 300);
    if (left <= 0) {
      clearInterval(timer);
      submit(exam);
    }
  }, 1000);
}

function submit(exam) {
  const p = ui.epreuve;
  if (!p || p.submitted) return;
  p.submitted = true;
  p.endedAt = Date.now();
  save(p);
  record(exam, p);
  refresh();
}

function record(exam, p) {
  const g = grade(exam, p);
  const qs = flat(exam);
  const sub = subjectForCourse(getState(), exam.courseId);
  update((s) => {
    s.mockExams = s.mockExams.filter((m) => !(m.examId === exam.id && m.at === p.startedAt));
    s.mockExams.push({
      id: `${exam.id}-${p.startedAt}`,
      examId: exam.id,
      courseId: exam.courseId,
      subjectId: sub?.id || null,
      at: p.startedAt || Date.now(),
      score: Math.round(g.score * 100) / 100,
      n: qs.length,
      correct: qs.filter((q) => g.detail[q.key].ratio === 1).length,
      minutes: Math.round(((p.endedAt || Date.now()) - (p.startedAt || Date.now())) / 60000),
      format: true,
    });
  });
}

export function render() {
  const cache = loadExams();
  const exam = generatedExams().find((x) => x.id === ui.route.sub);
  if (!exam) {
    if (!cache.loaded) return html`<div class="page-pad"><div class="skeleton-list"><div class="skeleton"></div></div></div>`;
    return html`<div class="page-pad">${emptyState({ large: true, title: 'Sujet introuvable', to: 'examens', label: 'Retour aux examens' })}</div>`;
  }
  const p = session(exam);
  if (p.startedAt && !p.submitted && timerFor !== exam.id) setTimeout(() => startClock(exam), 0);
  const qs = flat(exam);
  const sub = subjectForCourse(getState(), exam.courseId);
  const head = html`<div class="ep-bar">
    <a class="icon-btn" href="#/examens" title="Quitter">${icon('x', 16)}</a>
    <div class="ep-title"><strong>${exam.title}</strong><span>${sub?.name || ''} · ${exam.duration} min · ${qs.length} questions</span></div>
    ${p.startedAt && !p.submitted ? html`<span class="ep-clock"><span id="ep-clock">${clock(p, exam)}</span></span><button class="btn btn-primary btn-sm" data-action="ep:submit">Rendre la copie</button>` : ''}
  </div>`;

  if (!p.startedAt) {
    return html`<div class="ep">${head}<div class="ep-start card">
      <h2>${exam.title}</h2>
      <p class="muted">${exam.mode === 'annale' ? 'Vrai sujet, repris à l’identique.' : 'Sujet généré au format de la vraie épreuve.'}</p>
      ${md(exam.instructions)}
      ${exam.rules?.length ? html`<ul class="ep-rules">${exam.rules.map((r) => html`<li>${r}</li>`)}</ul>` : ''}
      <p><strong>${exam.duration} minutes</strong>. Le chronomètre démarre au clic et la copie est rendue automatiquement à la fin.${exam.navigation === 'sequential' ? ' Comme à l’examen, impossible de revenir sur une question.' : ''}</p>
      <button class="btn btn-primary" data-action="ep:start">${icon('play', 11)} Commencer l'épreuve</button>
    </div></div>`;
  }

  if (p.submitted) {
    const g = grade(exam, p);
    const weak = qs.filter((q) => g.detail[q.key].ratio < 1 && q.topic);
    const topics = [...new Set(weak.map((q) => q.topic))];
    return html`<div class="ep">${head}<div class="ep-result">
      <div class="card ep-score"><span class="tag">Copie rendue</span><div class="score">${fmt(g.score, 1)}<span>/20</span></div>
        <p class="muted">${qs.filter((q) => g.detail[q.key].ratio === 1).length}/${qs.length} questions justes · ${Math.round(((p.endedAt || Date.now()) - p.startedAt) / 60000)} min${qs.some((q) => q.type === 'open') ? ' · note les questions rédigées toi-même pour une note complète' : ''}</p>
        ${topics.length ? html`<div class="ep-topics"><span class="ntag">À revoir</span>${topics.map((t) => html`<span class="pill">${t}</span>`)}</div>` : ''}
        <div class="actions-row"><button class="btn btn-secondary btn-sm" data-action="ep:retry">Refaire ce sujet</button>${sub ? html`<a class="btn btn-secondary btn-sm" href="#/matiere/${sub.id}">Réviser la matière</a>` : ''}<a class="btn btn-primary btn-sm" href="#/examens">Retour aux examens</a></div>
      </div>
      ${exam.sections.map(
        (sec, si) => html`<section class="ep-sec"><h3>${sec.title}</h3>${sec.questions.map((q0, qi) => {
          const q = qs.find((x) => x.key === `${si}.${qi}`);
          return html`<article class="card ep-qcard"><div class="ep-qnum">Question ${qs.indexOf(q) + 1} · ${fmt(q.points, 2)} pt</div>${questionView(q, p, true)}${correctionView(q, p, g.detail[q.key])}</article>`;
        })}</section>`,
      )}
    </div></div>`;
  }

  const i = Math.min(p.index, qs.length - 1);
  const q = qs[i];
  const seq = exam.navigation === 'sequential';
  return html`<div class="ep">${head}<div class="ep-run">
    <nav class="ep-nav">${qs.map((x, k) => {
      const done = p.answers[x.key] != null && p.answers[x.key] !== '';
      return html`<button class="ep-num ${k === i ? 'on' : ''} ${done ? 'done' : ''} ${p.flagged[x.key] ? 'flag' : ''}" data-action="ep:go" data-i="${k}" ${seq && k !== i ? 'disabled' : ''}>${k + 1}</button>`;
    })}</nav>
    <article class="card ep-qcard">
      <div class="ep-qnum">${q.section} · Question ${i + 1}/${qs.length} · ${fmt(q.points, 2)} pt</div>
      ${questionView(q, p, false)}
      <div class="ep-foot">
        <button class="btn btn-ghost btn-sm" data-action="ep:flag" data-q="${q.key}">${p.flagged[q.key] ? 'Ne plus marquer' : 'Marquer pour plus tard'}</button>
        <span class="nspacer"></span>
        ${!seq && i > 0 ? html`<button class="btn btn-secondary btn-sm" data-action="ep:go" data-i="${i - 1}">Précédente</button>` : ''}
        ${i < qs.length - 1 ? html`<button class="btn btn-primary btn-sm" data-action="ep:go" data-i="${i + 1}">Suivante</button>` : html`<button class="btn btn-primary btn-sm" data-action="ep:submit">Rendre la copie</button>`}
      </div>
    </article>
  </div></div>`;
}

const cur = () => generatedExams().find((x) => x.id === ui.epreuve?.id);

on({
  'ep:start': () => {
    const exam = cur();
    ui.epreuve.startedAt = Date.now();
    save(ui.epreuve);
    refresh();
    startClock(exam);
  },
  'ep:go': (el) => {
    ui.epreuve.index = Number(el.dataset.i);
    save(ui.epreuve);
    refresh();
  },
  'ep:pick': (el) => {
    const p = ui.epreuve;
    const i = Number(el.dataset.i);
    if (el.dataset.multi === '1') {
      const set = new Set(p.answers[el.dataset.q] || []);
      set.has(i) ? set.delete(i) : set.add(i);
      p.answers[el.dataset.q] = [...set].sort();
    } else p.answers[el.dataset.q] = i;
    save(p);
    refresh();
  },
  'ep:tf': (el) => {
    const p = ui.epreuve;
    p.answers[el.dataset.q] = { ...(p.answers[el.dataset.q] || {}), [el.dataset.i]: el.dataset.v === '1' };
    save(p);
    refresh();
  },
  'ep:short': (el) => {
    ui.epreuve.answers[el.dataset.q] = el.value;
    save(ui.epreuve);
  },
  'ep:drop': (el) => {
    const p = ui.epreuve;
    const v = el.value === '' ? undefined : Number(el.value);
    p.answers[el.dataset.q] = { ...(p.answers[el.dataset.q] || {}), [el.dataset.i]: v };
    save(p);
  },
  'ep:flag': (el) => {
    ui.epreuve.flagged[el.dataset.q] = !ui.epreuve.flagged[el.dataset.q];
    save(ui.epreuve);
    refresh();
  },
  'ep:submit': () => {
    const exam = cur();
    if (exam) submit(exam);
  },
  'ep:self': (el) => {
    const p = ui.epreuve;
    p.self = { ...(p.self || {}), [el.dataset.q]: Number(el.dataset.v) };
    save(p);
    const exam = cur();
    if (exam) record(exam, p);
    refresh();
  },
  'ep:retry': () => {
    const id = ui.epreuve.id;
    localStorage.removeItem(KEY(id));
    ui.epreuve = null;
    refresh();
  },
});

