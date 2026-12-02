// Préparation d'un entretien (stage, alternance, simulation) : pitch, histoires STAR, questions probables
// avec réponses à retravailler, entraînement chronométré corrigé par Claude, checklist du jour J.
import { html, icon, emptyState, toast } from '../ui.js';
import { getState, ui, update, refresh, uid } from '../store.js';
import { on } from '../actions.js';
import { api } from '../api.js';
import { md } from '../md.js';
import * as D from '../dates.js';

export const title = 'Entretien';

export const CATEGORIES = [
  ['intro', 'Présentation'],
  ['motivation', 'Motivation'],
  ['star', 'Expériences (STAR)'],
  ['tech', 'Technique'],
  ['perso', 'Personnalité et pièges'],
  ['logic', 'Logique'],
  ['en', 'En anglais'],
];

const WPM = 140; // débit moyen à l'oral, en mots par minute

export const interviewById = (s, id) => s.interviews.find((x) => x.id === id) || null;

// Le prochain entretien à venir (ou le dernier créé).
export function nextInterview(s) {
  const now = Date.now() - 3 * 3600 * 1000;
  return s.interviews.filter((x) => !x.archived && (!x.date || x.date >= now)).sort((a, b) => (a.date || Infinity) - (b.date || Infinity))[0] || null;
}

export function newInterview(fields = {}) {
  return {
    id: uid(),
    title: 'Entretien',
    role: '',
    company: '',
    date: null,
    place: '',
    lang: 'fr',
    profile: '',
    pitch: { fr: '', en: '' },
    stories: [],
    questions: [],
    ask: [],
    checklist: [],
    practice: [],
    createdAt: Date.now(),
    ...fields,
  };
}

const words = (t) => (String(t || '').trim().match(/\S+/g) || []).length;
const speakTime = (t) => {
  const sec = Math.round((words(t) / WPM) * 60);
  return sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')}`;
};

function lastScore(iv, qid) {
  const p = iv.practice.filter((x) => x.qid === qid);
  return p.length ? p[p.length - 1].score : null;
}

function countdownLabel(date) {
  const diff = date - Date.now();
  if (diff < -2 * 3600 * 1000) return 'passé';
  if (diff < 0) return 'en cours';
  const h = Math.floor(diff / 3600000);
  const m = Math.round((diff % 3600000) / 60000);
  if (h >= 48) return `dans ${Math.round(h / 24)} jours`;
  return h ? `dans ${h} h ${String(m).padStart(2, '0')}` : `dans ${m} min`;
}

// ---------------------------------------------------------------- retours après l'entretien

function debriefCard(iv) {
  const d = iv.debrief;
  if (!d) return '';
  return html`<section class="card iv-card iv-debrief">
    <div class="card-head"><div><h2>Retours de l'entretien</h2><p class="sub">${d.by ? `${d.by} · ` : ''}${D.F.short.format(new Date(d.at))}</p></div></div>
    <p class="iv-debrief-sum">${d.summary}</p>
    <div class="iv-debrief-grid">${d.groups.map((g) => html`<div><h3>${g.title}</h3><ul>${g.items.map((x) => html`<li>${x}</li>`)}</ul></div>`)}</div>
  </section>`;
}

// ---------------------------------------------------------------- onglet Préparer

function pitchCard(iv) {
  const lang = ui.ivLang || 'fr';
  const text = iv.pitch?.[lang] || '';
  return html`<section class="card iv-card">
    <div class="card-head"><div><h2>Ton pitch</h2><p class="sub">« Présentez-vous » : 1 min 30 maximum, sans réciter. ${text ? `${words(text)} mots · environ ${speakTime(text)} à l'oral.` : ''}</p></div>
      <span class="seg seg-sm">${[['fr', 'FR'], ['en', 'EN']].map(([k, l]) => html`<button class="${k === lang ? 'on' : ''}" data-action="iv:lang" data-value="${k}">${l}</button>`)}</span></div>
    <textarea class="notes iv-pitch" data-input="iv:pitch" data-id="${iv.id}" data-lang="${lang}" placeholder="Qui tu es, ce qui t'anime, 2 ou 3 preuves, ce que tu cherches.">${text}</textarea>
    <div class="actions-row"><button class="btn btn-secondary btn-sm" data-action="iv:practice-pitch" data-id="${iv.id}">${icon('play', 10)} M'entraîner à le dire</button></div>
  </section>`;
}

function storiesCard(iv) {
  if (!iv.stories.length) return '';
  return html`<section class="card iv-card">
    <div class="card-head"><div><h2>Tes histoires STAR</h2><p class="sub">3 ou 4 histoires bien préparées répondent à presque toutes les questions « racontez-moi une fois où… ».</p></div></div>
    <div class="iv-stories">${iv.stories.map(
      (st) => html`<details class="iv-story">
        <summary><strong>${st.title}</strong><span class="muted">${st.use || ''}</span></summary>
        <dl class="star">
          ${[['s', 'Situation'], ['t', 'Tâche'], ['a', 'Action'], ['r', 'Résultat']].map(
            ([k, label]) => html`<div><dt>${label}</dt><dd><textarea class="notes iv-star-input" rows="2" data-input="iv:story" data-id="${iv.id}" data-story="${st.id}" data-field="${k}">${st[k] || ''}</textarea></dd></div>`,
          )}
        </dl>
      </details>`,
    )}</div>
  </section>`;
}

function questionsCard(iv) {
  const open = ui.ivOpen || {};
  return CATEGORIES.map(([cat, label]) => {
    const qs = iv.questions.filter((q) => q.cat === cat);
    if (!qs.length) return '';
    return html`<section class="group">
      <h3 class="group-title">${label}<span>${qs.length}</span></h3>
      <div class="iv-qs">${qs.map((q) => {
        const sc = lastScore(iv, q.id);
        const isOpen = open[q.id];
        return html`<article class="iv-q ${isOpen ? 'open' : ''}">
          <button class="reset iv-q-head" data-action="iv:toggle" data-q="${q.id}">
            <span class="iv-q-text">${q.q}</span>
            ${sc != null ? html`<span class="iv-score ${sc >= 7 ? 'good' : ''}">${sc}/10</span>` : html`<span class="iv-score none">—</span>`}
            ${icon('chevD', 14, isOpen ? 'rot' : '')}
          </button>
          ${isOpen
            ? html`<div class="iv-q-body">
                ${q.tip ? html`<p class="iv-tip"><span class="ntag">Conseil</span><span>${q.tip}</span></p>` : ''}
                <label class="feyn-label">Ta réponse (point de départ, à dire avec tes mots)</label>
                <textarea class="notes" rows="5" data-input="iv:answer" data-id="${iv.id}" data-q="${q.id}">${q.answer || ''}</textarea>
                <div class="actions-row"><span class="muted" style="font-size:12px">${q.answer ? `≈ ${speakTime(q.answer)} à l'oral` : ''}</span>
                  <button class="btn btn-primary btn-sm" data-action="iv:practice" data-id="${iv.id}" data-q="${q.id}" style="margin-left:auto">${icon('play', 10)} M'entraîner sur celle-ci</button></div>
              </div>`
            : ''}
        </article>`;
      })}</div>
    </section>`;
  });
}

function askCard(iv) {
  if (!iv.ask.length) return '';
  return html`<section class="card iv-card">
    <div class="card-head"><div><h2>Tes questions au recruteur</h2><p class="sub">Toujours en avoir 2 ou 3 : ça montre ton intérêt.</p></div></div>
    <ul class="iv-ask">${iv.ask.map((a) => html`<li>${a}</li>`)}</ul>
  </section>`;
}

// ---------------------------------------------------------------- onglet S'entraîner

const DURATION = 120;
let timer = null;

function practiceView(iv) {
  const p = ui.ivPractice;
  const q = p && (p.qid === 'pitch' ? { id: 'pitch', q: iv.lang === 'en' || ui.ivLang === 'en' ? 'Tell me about yourself.' : 'Présentez-vous.', cat: 'intro' } : iv.questions.find((x) => x.id === p.qid));
  if (!p || !q) {
    const done = new Set(iv.practice.map((x) => x.qid));
    const avg = iv.practice.length ? iv.practice.reduce((n, x) => n + x.score, 0) / iv.practice.length : null;
    return html`<section class="card iv-card iv-start">
      <h2>Simulation</h2>
      <p class="muted">Carnet te pose une question. Tu réponds <strong>à voix haute</strong> (2 min max), comme devant le recruteur. Puis tu notes les grandes lignes de ce que tu as dit et Claude te corrige : structure, preuves, méthode STAR, version améliorée.</p>
      <div class="iv-start-stats"><span><strong>${done.size}</strong>/${iv.questions.length} questions travaillées</span>${avg != null ? html`<span>moyenne <strong>${avg.toFixed(1).replace('.', ',')}</strong>/10</span>` : ''}</div>
      <div class="actions-row">
        <button class="btn btn-primary" data-action="iv:practice" data-id="${iv.id}" data-q="random">${icon('play', 11)} Question au hasard</button>
        <button class="btn btn-secondary" data-action="iv:practice" data-id="${iv.id}" data-q="weak">Mes points faibles</button>
        <button class="btn btn-secondary" data-action="iv:practice" data-id="${iv.id}" data-q="pitch">Mon pitch</button>
      </div>
    </section>
    ${iv.practice.length
      ? html`<section class="group"><h3 class="group-title">Derniers essais<span>${iv.practice.length}</span></h3><div class="list">${iv.practice
          .slice(-8)
          .reverse()
          .map((x) => {
            const qq = x.qid === 'pitch' ? { q: 'Pitch' } : iv.questions.find((y) => y.id === x.qid);
            return html`<div class="grade-row static"><span class="gr-name"><strong>${qq?.q || 'Question'}</strong><span>${D.F.short.format(new Date(x.at))} · ${x.verdict || ''}</span></span><span class="gr-avg">${x.score}/10</span></div>`;
          })}</div></section>`
      : ''}`;
  }
  const left = p.startedAt ? Math.max(0, DURATION - Math.floor((Date.now() - p.startedAt) / 1000)) : DURATION;
  const res = p.result;
  return html`<section class="card iv-card iv-live">
    <span class="tag">${CATEGORIES.find(([k]) => k === q.cat)?.[1] || 'Question'}</span>
    <h2 class="iv-live-q">${q.q}</h2>
    ${!res
      ? html`<div class="iv-timer ${left <= 20 && p.startedAt ? 'warn' : ''}">
          <span class="iv-clock" id="iv-clock">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</span>
          ${p.startedAt ? html`<button class="btn btn-secondary btn-sm" data-action="iv:stop">J'ai fini</button>` : html`<button class="btn btn-primary btn-sm" data-action="iv:go">${icon('play', 10)} Je réponds à voix haute</button>`}
        </div>
        <label class="feyn-label">Ce que tu as dit (grandes lignes ou mot à mot)</label>
        <textarea class="notes" id="iv-said" rows="6" data-input="iv:said" placeholder="Note ta réponse ici juste après l'avoir dite.">${p.said || ''}</textarea>
        <div class="actions-row">
          <button class="btn btn-ghost btn-sm" data-action="iv:quit">Arrêter</button>
          <button class="btn btn-secondary btn-sm" data-action="iv:skip" data-id="${iv.id}">Autre question</button>
          <button class="btn btn-primary btn-sm ${p.loading ? 'spin' : ''}" data-action="iv:grade" data-id="${iv.id}" ${p.loading ? 'disabled' : ''} style="margin-left:auto">${icon(p.loading ? 'refresh' : 'sparkle', 12)} ${p.loading ? 'Claude écoute… (30 s)' : 'Faire corriger'}</button>
        </div>
        ${p.error ? html`<p class="muted">${p.error}</p>` : ''}`
      : html`<div class="feyn-result">
          <div class="feyn-score"><strong>${res.score}</strong><span>/10</span><p>${res.verdict}</p></div>
          ${res.star?.relevant
            ? html`<div class="iv-starcheck">${[['situation', 'Situation'], ['task', 'Tâche'], ['action', 'Action'], ['result', 'Résultat']].map(([k, l]) => html`<span class="${res.star[k] ? 'ok' : 'ko'}">${res.star[k] ? icon('check', 12) : icon('x', 12)} ${l}</span>`)}</div>`
            : ''}
          ${res.strengths.length ? html`<div class="side-block"><h3>Ce qui marche</h3><ul class="keypoints">${res.strengths.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
          ${res.improve.length ? html`<div class="side-block"><h3>À changer</h3><ul class="keypoints">${res.improve.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
          <div class="side-block"><h3>Version améliorée</h3>${md(res.better)}</div>
          <div class="actions-row">
            ${q.id !== 'pitch' ? html`<button class="btn btn-secondary btn-sm" data-action="iv:keep" data-id="${iv.id}" data-q="${q.id}">Garder comme réponse de départ</button>` : ''}
            <button class="btn btn-secondary btn-sm" data-action="iv:retry">Recommencer</button>
            <button class="btn btn-primary btn-sm" data-action="iv:practice" data-id="${iv.id}" data-q="random" style="margin-left:auto">Question suivante</button>
          </div>
        </div>`}
  </section>`;
}

// ---------------------------------------------------------------- onglet Jour J

function dayView(iv) {
  const done = iv.checklist.filter((c) => c.done).length;
  const groups = [...new Set(iv.checklist.map((c) => c.group || 'Avant'))];
  return html`<section class="card iv-card">
    <div class="card-head"><div><h2>Checklist</h2><p class="sub">${done}/${iv.checklist.length} fait</p></div>
      ${done ? html`<button class="btn btn-ghost btn-sm" data-action="iv:check-reset" data-id="${iv.id}">Tout décocher</button>` : ''}</div>
    ${groups.map(
      (g) => html`<h3 class="iv-check-group">${g}</h3><ul class="iv-check">${iv.checklist
        .filter((c) => (c.group || 'Avant') === g)
        .map((c) => html`<li><label><input type="checkbox" ${c.done ? 'checked' : ''} data-change="iv:check" data-id="${iv.id}" data-c="${c.id}" /><span>${c.label}</span></label></li>`)}</ul>`,
    )}
  </section>`;
}

// ---------------------------------------------------------------- page

export function render() {
  const s = getState();
  const iv = (ui.route.sub && interviewById(s, ui.route.sub)) || nextInterview(s);
  if (!iv) {
    return html`<header class="page-head"><div><p class="eyebrow">Stage · alternance · simulation</p><h1>Entretien</h1></div></header>
      ${emptyState({ large: true, title: 'Aucun entretien en préparation', text: 'Crée une préparation : pitch, questions probables, entraînement corrigé et checklist.', action: 'iv:new', label: 'Préparer un entretien' })}`;
  }
  const tab = ui.ivTab || 'prep';
  const when = iv.date ? `${D.capitalize(D.F.full.format(new Date(iv.date)))} · ${new Date(iv.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : null;
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">${[when, iv.place, iv.date ? countdownLabel(iv.date) : null].filter(Boolean).join(' · ') || 'Entretien'}</p>
        <h1>${iv.title}</h1>
        ${iv.role ? html`<p class="muted iv-role">${iv.role}</p>` : ''}
      </div>
      <div class="head-actions"><span class="seg">${[['prep', 'Préparer'], ['train', "S'entraîner"], ['day', 'Le jour J']].map(([k, l]) => html`<button class="${k === tab ? 'on' : ''}" data-action="iv:tab" data-value="${k}">${l}</button>`)}</span></div>
    </header>
    ${tab === 'train' ? practiceView(iv) : tab === 'day' ? html`${debriefCard(iv)}${dayView(iv)}` : html`${debriefCard(iv)}${pitchCard(iv)}${storiesCard(iv)}${questionsCard(iv)}${askCard(iv)}
      <p class="faint iv-foot">Les réponses proposées sont des points de départ construits à partir de ce que Carnet sait de toi : dis-les avec tes mots et complète les [crochets].</p>`}`;
}

// ---------------------------------------------------------------- actions

function withIv(id, fn, opts) {
  update((s) => {
    const iv = interviewById(s, id);
    if (iv) fn(iv, s);
  }, opts);
}

function pickQuestion(iv, mode) {
  if (mode === 'pitch') return 'pitch';
  if (mode !== 'random' && mode !== 'weak') return mode;
  let pool = iv.questions;
  if (mode === 'weak') {
    const scored = pool.map((q) => ({ q, sc: lastScore(iv, q.id) }));
    pool = scored.filter((x) => x.sc == null || x.sc < 7).map((x) => x.q);
    if (!pool.length) pool = iv.questions;
  }
  const notCurrent = pool.filter((q) => q.id !== ui.ivPractice?.qid);
  const list = notCurrent.length ? notCurrent : pool;
  return list[Math.floor(Math.random() * list.length)]?.id;
}

function tickClock() {
  clearInterval(timer);
  timer = setInterval(() => {
    const p = ui.ivPractice;
    const el = document.getElementById('iv-clock');
    if (!p?.startedAt || p.result || !el) return clearInterval(timer);
    const left = Math.max(0, DURATION - Math.floor((Date.now() - p.startedAt) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    el.parentElement.classList.toggle('warn', left <= 20);
    if (!left) clearInterval(timer);
  }, 500);
}

on({
  'iv:open-train': (el) => {
    ui.ivTab = 'train';
    location.hash = `#/entretien/${el.dataset.id}`;
  },
  'iv:new': () => {
    const iv = newInterview({ title: 'Nouvel entretien' });
    update((s) => s.interviews.push(iv));
    location.hash = `#/entretien/${iv.id}`;
  },
  'iv:tab': (el) => {
    ui.ivTab = el.dataset.value;
    refresh();
  },
  'iv:lang': (el) => {
    ui.ivLang = el.dataset.value;
    refresh();
  },
  'iv:toggle': (el) => {
    ui.ivOpen = ui.ivOpen || {};
    ui.ivOpen[el.dataset.q] = !ui.ivOpen[el.dataset.q];
    refresh();
  },
  'iv:pitch': (el) => withIv(el.dataset.id, (iv) => ((iv.pitch ||= {})[el.dataset.lang] = el.value), { silent: true }),
  'iv:answer': (el) =>
    withIv(
      el.dataset.id,
      (iv) => {
        const q = iv.questions.find((x) => x.id === el.dataset.q);
        if (q) q.answer = el.value;
      },
      { silent: true },
    ),
  'iv:story': (el) =>
    withIv(
      el.dataset.id,
      (iv) => {
        const st = iv.stories.find((x) => x.id === el.dataset.story);
        if (st) st[el.dataset.field] = el.value;
      },
      { silent: true },
    ),
  'iv:check': (el) =>
    withIv(el.dataset.id, (iv) => {
      const c = iv.checklist.find((x) => x.id === el.dataset.c);
      if (c) c.done = el.checked;
    }),
  'iv:check-reset': (el) => withIv(el.dataset.id, (iv) => iv.checklist.forEach((c) => (c.done = false))),
  'iv:practice-pitch': (el) => {
    ui.ivTab = 'train';
    ui.ivPractice = { qid: 'pitch' };
    refresh();
  },
  'iv:practice': (el) => {
    const iv = interviewById(getState(), el.dataset.id);
    if (!iv) return;
    const qid = pickQuestion(iv, el.dataset.q);
    ui.ivTab = 'train';
    ui.ivPractice = { qid };
    refresh();
  },
  'iv:skip': (el) => {
    const iv = interviewById(getState(), el.dataset.id);
    ui.ivPractice = { qid: pickQuestion(iv, 'random') };
    refresh();
  },
  'iv:go': () => {
    ui.ivPractice.startedAt = Date.now();
    refresh();
    tickClock();
  },
  'iv:stop': () => {
    ui.ivPractice.stoppedAt = Date.now();
    ui.ivPractice.startedAt = null;
    refresh();
    setTimeout(() => document.getElementById('iv-said')?.focus(), 30);
  },
  'iv:said': (el) => {
    if (ui.ivPractice) ui.ivPractice.said = el.value;
  },
  'iv:quit': () => {
    ui.ivPractice = null;
    refresh();
  },
  'iv:retry': () => {
    ui.ivPractice = { qid: ui.ivPractice.qid };
    refresh();
  },
  'iv:grade': async (el) => {
    const p = ui.ivPractice;
    const iv = interviewById(getState(), el.dataset.id);
    if (!p || !iv) return;
    p.said = document.getElementById('iv-said')?.value || p.said || '';
    if (p.said.trim().length < 20) {
      toast('Note au moins quelques phrases de ce que tu as dit.', 'error');
      return;
    }
    const q = p.qid === 'pitch' ? { q: ui.ivLang === 'en' ? 'Tell me about yourself.' : 'Présentez-vous.', cat: ui.ivLang === 'en' ? 'en' : 'intro' } : iv.questions.find((x) => x.id === p.qid);
    p.loading = true;
    p.error = null;
    refresh();
    try {
      const result = await api('/api/ai/interview', {
        method: 'POST',
        body: { question: q.q, answer: p.said, role: [iv.role, iv.company].filter(Boolean).join(' · '), profile: iv.profile, lang: q.cat === 'en' ? 'en' : 'fr' },
      });
      p.result = result;
      withIv(iv.id, (x) => x.practice.push({ qid: p.qid, at: Date.now(), score: result.score, verdict: result.verdict, answer: p.said }), { silent: true });
    } catch (err) {
      p.error = err.message;
    } finally {
      p.loading = false;
      refresh();
    }
  },
  'iv:keep': (el) => {
    const better = ui.ivPractice?.result?.better;
    if (!better) return;
    withIv(el.dataset.id, (iv) => {
      const q = iv.questions.find((x) => x.id === el.dataset.q);
      if (q) q.answer = better;
    });
    toast('Réponse de départ mise à jour.');
  },
});
