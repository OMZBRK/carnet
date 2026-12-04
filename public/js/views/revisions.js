// Page « Révisions » : matières (chapitres, ressources Moodle) et planning.
import { html, raw, icon, ring, stackBar, segmented, emptyState, glyph, toast } from '../ui.js';
import { bankFor, dueStats, errorItems, docById, docTitle } from '../docs.js';
import { getState, getMeta, ui, update, refresh } from '../store.js';
import {
  activeSubjects,
  sortedSubjects,
  findSubject,
  subjectProgress,
  focusMinutes,
  newSubject,
  newChapter,
  setChapterState,
  CHAPTER_STATES,
  EXAM_RE,
} from '../model.js';
import { buildPlan } from '../plan.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import { loadContents } from '../sync.js';
import { api } from '../api.js';
import { planItemRow, syncButton, armedButton, confirmArmed } from './shared.js';
import { linkExam, eventInfo } from './agenda.js';
import * as D from '../dates.js';

export const title = 'Révisions';

const MODULE_LABEL = {
  assign: 'Devoir',
  quiz: 'Quiz',
  forum: 'Forum',
  page: 'Page',
  url: 'Lien',
  folder: 'Dossier',
  resource: 'Fichier',
  book: 'Livre',
  lesson: 'Leçon',
  choice: 'Sondage',
  feedback: 'Questionnaire',
  h5pactivity: 'H5P',
  scorm: 'SCORM',
  workshop: 'Atelier',
  glossary: 'Glossaire',
  wiki: 'Wiki',
  lti: 'Outil externe',
  bigbluebuttonbn: 'Visio',
  data: 'Base de données',
};

// ---------------------------------------------------------------- matières

function subjectCard(s, sub) {
  const pr = subjectProgress(sub);
  const exam = sub.examDate ? D.parseDay(sub.examDate) : null;
  const days = exam ? D.daysBetween(new Date(), exam) : null;
  const minutes = focusMinutes(s, { subjectId: sub.id });
  return html`<button class="reset subject-card" data-action="subject:open" data-id="${sub.id}">
    <div class="sc-top">
      <span class="ring-wrap">${ring(pr.pct, 52, 4)}<span>${Math.round(pr.pct * 100)}%</span></span>
      ${exam && days >= 0 ? html`<span class="sc-count ${days <= 7 ? 'is-soon' : ''}">${D.countdown(exam)}</span>` : ''}
    </div>
    <div>
      <div class="sc-name">${sub.name}</div>
      <div class="sc-meta">${sub.kind === 'perso' ? html`<span class="tag">Perso</span> ` : ''}${exam ? (days >= 0 ? `${sub.kind === 'perso' ? 'Fin visée le' : 'Partiel le'} ${D.F.long.format(exam)}` : `${sub.kind === 'perso' ? 'Échéance passée' : 'Partiel passé'} (${D.F.short.format(exam)})`) : 'Pas de date de partiel'}</div>
    </div>
    <div class="sc-foot">
      ${stackBar(pr.mastered, pr.doing, pr.total)}
      <div class="sc-foot-row"><span>${pr.total ? `${pr.mastered}/${pr.total} maîtrisés` : 'Aucun chapitre'}</span><span>${minutes ? D.minutesLabel(minutes) : ''}</span></div>
    </div>
  </button>`;
}

function subjectsView(s) {
  const subjects = sortedSubjects(s);
  const connected = getMeta().moodle.connected;
  const intro = !subjects.length
    ? emptyState({
        large: true,
        title: 'Aucune matière',
        text: connected
          ? 'Synchronise Moodle pour importer tes cours, ou crée une matière ci-dessous.'
          : 'Connecte Moodle pour importer tes cours automatiquement, ou crée tes matières à la main ci-dessous.',
        ...(connected ? {} : { to: 'settings', label: 'Connecter Moodle' }),
      })
    : '';
  return html`${intro}
    <div class="subjects" style="${subjects.length ? '' : 'margin-top:14px'}">
      ${subjects.map((sub) => subjectCard(s, sub))}
      <label class="subject-card subject-new">
        <input id="quick-subject" class="quick-input" placeholder="+ Nouvelle matière" data-enter="subject:create" autocomplete="off" />
        <p>Entrée pour créer</p>
      </label>
    </div>`;
}

// ---------------------------------------------------------------- planning

function stepper(label, key, value) {
  return html`<div class="stepper-field">${label}
    <span class="stepper">
      <button type="button" data-action="plan:step" data-key="${key}" data-delta="-1" aria-label="Moins">−</button>
      <output>${value}</output>
      <button type="button" data-action="plan:step" data-key="${key}" data-delta="1" aria-label="Plus">+</button>
    </span>
  </div>`;
}

function examSuggestions(s) {
  const now = Date.now();
  const subjects = activeSubjects(s);
  const linked = new Set(subjects.map((x) => x.examUid).filter(Boolean));
  const examDays = new Set(subjects.map((x) => x.examDate).filter(Boolean));
  const list = ui.calendar.events.filter((e) => {
    const start = e.allDay ? D.parseDay(e.start) : new Date(e.start);
    return (
      EXAM_RE.test(e.title) &&
      !e.cancelled &&
      +start >= now - D.DAY &&
      !linked.has(e.id) &&
      !examDays.has(D.dayKey(start)) &&
      !s.dismissedExams.includes(e.id)
    );
  });
  if (!list.length || !subjects.length) return '';
  return html`<section class="card" style="margin-bottom:20px">
    <div class="card-head"><div><h2>Examens repérés dans ton emploi du temps</h2><p class="sub">Associe-les à une matière pour planifier tes révisions.</p></div></div>
    ${list.slice(0, 8).map((e) => {
      // Même correspondance que l'agenda (ligne « Matière » de SAND, comparée au début du nom) ;
      // sinon, la matière qui partage le plus de mots avec le titre.
      const words = e.title.toLowerCase();
      const score = (x) => x.name.toLowerCase().split(/[\s\-_:']+/).filter((w) => w.length > 3 && words.includes(w)).length;
      const guess = eventInfo(s, e).sub || subjects.slice().sort((a, b) => score(b) - score(a)).find((x) => score(x) > 0);
      const when = e.allDay ? D.F.full.format(D.parseDay(e.start)) : `${D.F.full.format(new Date(e.start))} · ${D.time(e.start)}`;
      return html`<div class="suggest-row">
        <div class="suggest-main"><strong>${e.title}</strong><span>${D.capitalize(when)}${e.location ? ` · ${e.location}` : ''}</span></div>
        <select class="select input-sm" id="sug-${e.id}">${subjects.map((x) => html`<option value="${x.id}" ${guess?.id === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
        <button class="btn btn-primary btn-sm" data-action="exam:link" data-id="${e.id}">Associer</button>
        <button class="btn btn-ghost btn-sm" data-action="exam:dismiss" data-id="${e.id}">Ignorer</button>
      </div>`;
    })}
  </section>`;
}

function planningView(s) {
  const st = s.settings;
  const plan = buildPlan(s);
  const subjects = activeSubjects(s);
  const todayKey = D.dayKey();
  const logsToday = s.logs.filter((l) => l.date === todayKey);
  const noDate = subjects.filter((x) => !x.examDate);
  const noChapters = subjects.filter((x) => x.examDate && plan.plannedIds.has(x.id) && !x.chapters.length);

  const settingsCard = html`<div class="card plan-settings">
    ${stepper('Sessions par jour', 'sessionsPerDay', st.sessionsPerDay)}
    ${stepper('Le week-end', 'sessionsWeekend', st.sessionsWeekend)}
    <label class="stepper-field">Durée d'une session
      <select class="select input-sm" data-change="plan:minutes">${[25, 30, 45, 60, 90].map((n) => html`<option value="${n}" ${n === st.sessionMinutes ? 'selected' : ''}>${n} min</option>`)}</select>
    </label>
  </div>`;

  const notices = [];
  for (const r of plan.risks) {
    notices.push(html`<div class="notice notice-inv">${icon('alert')}<div><strong>${r.subject.name} : planning trop serré.</strong> Il manquera environ ${r.remaining} session(s) avant le partiel. Ajoute des sessions par jour ou commence dès maintenant.</div></div>`);
  }
  if (noChapters.length) {
    notices.push(html`<div class="notice">${icon('list')}<div><strong>${noChapters.map((x) => x.name).join(', ')}</strong> : ajoute des chapitres pour que le planning puisse les répartir.</div></div>`);
  }
  if (noDate.length && plan.plannedIds.size) {
    notices.push(html`<div class="notice">${icon('calendar')}<div>${noDate.length} matière(s) sans date de partiel ne sont pas planifiées : ${noDate.slice(0, 4).map((x) => x.name).join(', ')}${noDate.length > 4 ? '…' : ''}.</div></div>`);
  }

  let days;
  if (!plan.plannedIds.size) {
    days = emptyState({
      large: true,
      title: 'Pas encore de planning',
      text: 'Ouvre une matière, ajoute ses chapitres et la date du partiel : le planning se construit tout seul.',
    });
  } else {
    const visible = plan.days.slice(0, ui.planDays);
    days = html`<div class="plan-days">${visible.map((day) => {
      const isToday = day.key === todayKey;
      const logs = isToday ? logsToday : [];
      const count = day.items.length + logs.length;
      return html`<section class="plan-day ${isToday ? 'is-today' : ''}">
        <div class="plan-day-head">
          <span class="plan-day-name">${D.dayTitle(day.date)}</span>
          ${day.exams.map((x) => html`<span class="pill pill-inv">${x.kind === 'perso' ? 'Fin' : 'Partiel'} · ${x.name}</span>`)}
          <span class="muted">${count ? `${count} session${count > 1 ? 's' : ''} · ${D.minutesLabel(count * st.sessionMinutes)}` : ''}</span>
        </div>
        <div class="plan-items">
          ${logs.map((l) => planItemRow(s, l, { log: l }))}
          ${day.items.map((it) => planItemRow(s, it, { interactive: isToday }))}
          ${count ? '' : html`<p class="muted plan-empty">${day.exams.length ? 'Jour de partiel. Bon courage !' : 'Libre'}</p>`}
        </div>
      </section>`;
    })}</div>
    ${plan.days.length > ui.planDays ? html`<div style="text-align:center;margin-top:16px"><button class="btn btn-secondary btn-sm" data-action="plan:more">Afficher la suite (${plan.days.length - ui.planDays} jours)</button></div>` : ''}`;
  }

  return html`
    <p class="plan-intro">Le planning se recalcule à chaque case cochée. Un chapitre « à voir » demande deux sessions : l'apprendre, puis le revoir au moins deux jours plus tard. Un chapitre « en cours » n'en demande qu'une. La veille de chaque partiel est réservée à une révision générale.</p>
    ${settingsCard}
    ${examSuggestions(s)}
    ${notices}
    ${days}`;
}

// ---------------------------------------------------------------- carnet d'erreurs

function errorsView(s) {
  const items = errorItems(s);
  if (!items.length) {
    return emptyState({
      large: true,
      title: 'Aucune erreur en attente',
      text: 'Chaque question ratée pendant un entraînement ou un partiel blanc arrive ici, avec la bonne réponse et la page du cours, jusqu’à ce que tu la réussisses.',
    });
  }
  const bySubject = new Map();
  for (const i of items) {
    const sub = activeSubjects(s).find((x) => x.courseId === i.courseId);
    const key = sub?.name || s.courses[i.courseId]?.name || 'Autre';
    if (!bySubject.has(key)) bySubject.set(key, []);
    bySubject.get(key).push(i);
  }
  return html`
    <div class="notice">${icon('alert')}<div><strong>${items.length} question${items.length > 1 ? 's' : ''} à retravailler.</strong> Relis la réponse et la page du cours, puis entraîne-toi : une question réussie sort du carnet.</div>
      <a class="btn btn-primary btn-sm" href="#/train/errors" style="margin-left:auto">${icon('cards', 13)} S'entraîner sur mes erreurs</a></div>
    ${[...bySubject.entries()].map(
      ([name, list]) => html`<section class="group">
        <h3 class="group-title">${name}<span>${list.length}</span></h3>
        <div class="list">${list.map((i) => {
          const d = docById(i.docId);
          const c = s.cards[i.id];
          const answerText = i.type === 'mcq' ? i.choices[i.answer] : i.a;
          return html`<div class="err-row">
            <div class="err-main">
              <div class="err-q">${i.q}</div>
              <div class="err-a"><span class="tag">Réponse</span> ${answerText}</div>
              ${i.type === 'mcq' && i.explanation ? html`<div class="err-x">${i.explanation}</div>` : ''}
              <div class="err-meta">
                ${d ? html`<a class="link-btn" href="#/doc/${d.id}" data-action="train:source" data-doc="${d.id}" data-page="${i.page || ''}">${icon('files', 12)} ${docTitle(d)}${i.page ? ` · p. ${i.page}` : ''}</a>` : ''}
                <span class="faint">Ratée ${c?.wrong || 1} fois</span>
              </div>
            </div>
            <button class="btn btn-ghost btn-sm" data-action="errors:resolve" data-id="${i.id}" title="Retirer du carnet">${icon('check', 12)} Compris</button>
          </div>`;
        })}</div>
      </section>`,
    )}`;
}

export function render() {
  const s = getState();
  const tab = ['planning', 'erreurs'].includes(ui.route.sub) ? ui.route.sub : 'subjects';
  const subjects = activeSubjects(s);
  let total = 0;
  let mastered = 0;
  for (const sub of subjects) {
    const p = subjectProgress(sub);
    total += p.total;
    mastered += p.mastered;
  }
  return html`
    <header class="page-head">
      <div><p class="eyebrow">${subjects.length} matière${subjects.length > 1 ? 's' : ''} · ${mastered}/${total} chapitres maîtrisés</p><h1>Révisions</h1></div>
      <div class="head-actions">${syncButton()}</div>
    </header>
    <div class="toolbar">${segmented(
      [
        ['subjects', 'Matières'],
        ['planning', 'Planning'],
        ['erreurs', "Carnet d'erreurs", ui.bank.loaded ? errorItems(s).length : null],
      ],
      tab,
      'revisions:tab',
    )}${ui.bank.items.length ? html`<a class="btn btn-primary btn-sm" href="#/train/all">${icon('cards', 13)} S'entraîner sur tout</a>` : ''}</div>
    ${tab === 'planning' ? planningView(s) : tab === 'erreurs' ? errorsView(s) : subjectsView(s)}
  `;
}

// ---------------------------------------------------------------- tiroir matière

function resources(sub) {
  if (!sub.courseId) return '';
  if (!getMeta().moodle.connected) {
    return html`<section class="drawer-section"><div class="section-head"><h3>Ressources Moodle</h3></div><p class="muted">Connecte Moodle pour voir les fichiers de ce cours.</p></section>`;
  }
  const c = ui.contents[sub.courseId];
  let body;
  if (!c || (c.loading && !c.sections)) {
    body = html`<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
  } else if (c.error && !c.sections) {
    body = html`<p class="muted">${c.error}</p>`;
  } else if (!c.sections.length) {
    body = html`<p class="muted">Ce cours ne contient pas encore de ressources.</p>`;
  } else {
    body = c.sections.map((sec, i) => {
      const count = sec.modules.length;
      return html`<details class="res-section" ${i < 2 ? 'open' : ''}>
        <summary>${sec.name}<span class="faint">${count || ''}</span>${icon('chevD', 14, 'chev')}</summary>
        ${sec.summary ? html`<div class="res-summary">${sec.summary}</div>` : ''}
        <div class="res-list">${sec.modules.map((m) => moduleRow(m))}</div>
      </details>`;
    });
  }
  return html`<section class="drawer-section">
    <div class="section-head"><h3>Ressources Moodle</h3>
      <span style="display:flex;gap:4px">
        <button class="icon-btn ${c?.loading ? 'spin' : ''}" data-action="contents:refresh" data-course="${sub.courseId}" title="Actualiser">${icon('refresh', 14)}</button>
        <a class="icon-btn" href="${getState().courses[sub.courseId]?.url || '#'}" target="_blank" rel="noopener" title="Ouvrir le cours sur Moodle">${icon('external', 14)}</a>
      </span>
    </div>
    ${body}
  </section>`;
}

// Les fichiers déjà dans la bibliothèque s'ouvrent dans le lecteur de Carnet, les autres via Moodle.
function fileLink(f) {
  const doc = ui.library.docs.find((d) => d.url === f.url);
  if (doc) return { href: `#/doc/${doc.id}`, target: '', doc };
  return { href: `/api/moodle/file?url=${encodeURIComponent(f.url)}`, target: '_blank', doc: null };
}

function moduleRow(m) {
  const label = MODULE_LABEL[m.type] || m.type;
  if (m.type === 'resource' && m.files.length) {
    const f = m.files[0];
    const l = fileLink(f);
    return html`<a class="res-item" href="${l.href}" ${l.target ? raw('target="_blank" rel="noopener"') : ''}>${icon('file', 15)}<span class="res-name">${m.name}</span>${l.doc?.ai?.status === 'done' ? html`<span class="ai-badge">Fiche</span>` : ''}<span class="res-meta">${D.sizeLabel(f.size)}</span></a>`;
  }
  if (m.type === 'folder') {
    return html`<a class="res-item" href="${m.url || '#'}" target="_blank" rel="noopener">${icon('folder', 15)}<span class="res-name">${m.name}</span><span class="res-meta">${m.files.length} fichier${m.files.length > 1 ? 's' : ''}</span></a>
      ${m.files.slice(0, 30).map((f) => {
        const l = fileLink(f);
        return html`<a class="res-item sub" href="${l.href}" ${l.target ? raw('target="_blank" rel="noopener"') : ''}><span class="res-name">${f.path}${f.name}</span>${l.doc?.ai?.status === 'done' ? html`<span class="ai-badge">Fiche</span>` : ''}<span class="res-meta">${D.sizeLabel(f.size)}</span></a>`;
      })}`;
  }
  if (m.type === 'url' && m.link) {
    return html`<a class="res-item" href="${m.link}" target="_blank" rel="noopener">${icon('link', 15)}<span class="res-name">${m.name}</span><span class="res-meta">Lien</span></a>`;
  }
  return html`<a class="res-item" href="${m.url || '#'}" target="_blank" rel="noopener">${icon('external', 15)}<span class="res-name">${m.name}</span><span class="res-meta">${label}</span></a>`;
}

// ---------------------------------------------------------------- vidéos par chapitre

function videoRow(sub, c, x) {
  return html`<button class="reset vid-row" data-action="video:open" data-subject="${sub.id}" data-chapter="${c.id}" data-video="${x.id}">
    <img src="https://i.ytimg.com/vi/${x.id}/mqdefault.jpg" alt="" loading="lazy" />
    <span><strong>${x.title}</strong><small>${[x.channel, x.minutes ? `${x.minutes} min` : '', x.language ? x.language.toUpperCase() : ''].filter(Boolean).join(' · ')}</small><small class="faint">${x.why}</small></span>
  </button>`;
}

function videosSection(s, sub) {
  if (!sub.chapters.length) return '';
  const v = ui.videoSearch?.[sub.id];
  const withVids = sub.chapters.filter((c) => s.videos[c.id]?.length);
  const missing = sub.chapters.length - withVids.length;
  return html`<section class="drawer-section">
    <div class="section-head"><h3>Vidéos</h3><span class="muted">${withVids.length}/${sub.chapters.length} chapitres</span></div>
    ${withVids.map((c) => html`<div class="vid-chapter"><span class="vid-chapter-title">${c.title}</span>${s.videos[c.id].map((x) => videoRow(sub, c, x))}</div>`)}
    ${missing
      ? html`<button class="btn btn-secondary btn-sm ${v?.loading ? 'spin' : ''}" data-action="video:search" data-id="${sub.id}" ${v?.loading ? 'disabled' : ''}>${icon(v?.loading ? 'refresh' : 'play', 13)} ${v?.loading ? 'Claude cherche des vidéos… (1 à 3 min)' : withVids.length ? `Chercher pour les ${missing} autres chapitres` : 'Trouver des vidéos pour chaque chapitre'}</button>`
      : ''}
    ${v?.error ? html`<p class="muted" style="margin-top:8px">${v.error}</p>` : ''}
  </section>`;
}

registerLayer('video', (L) => {
  const s = getState();
  const sub = findSubject(s, L.subject);
  const list = s.videos[L.chapter] || [];
  const x = list.find((v) => v.id === L.id);
  const ch = sub?.chapters.find((c) => c.id === L.chapter);
  if (!x || !sub) return null;
  return html`<div class="drawer">
    <div class="drawer-head"><button class="link-btn" data-action="subject:open" data-id="${sub.id}">${icon('arrowL', 13)} ${sub.name}</button><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <div class="vid-player"><iframe src="https://www.youtube-nocookie.com/embed/${x.id}?rel=0" title="${x.title}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
      <h2 class="fiche-title" style="margin-top:16px">${x.title}</h2>
      <p class="muted" style="font-size:13px">${[x.channel, x.minutes ? `${x.minutes} min` : ''].filter(Boolean).join(' · ')}${ch ? ` · chapitre « ${ch.title} »` : ''}</p>
      <p style="font-size:13.5px;margin:10px 0 14px">${x.why}</p>
      <div class="actions-row">
        <a class="btn btn-secondary btn-sm" href="${x.url}" target="_blank" rel="noopener">Ouvrir sur YouTube ${icon('external', 12)}</a>
        <button class="btn btn-ghost btn-sm" data-action="video:remove" data-chapter="${L.chapter}" data-video="${x.id}" data-subject="${sub.id}">${icon('x', 12)} Pas pertinente</button>
      </div>
      ${list.length > 1
        ? html`<div class="side-block" style="margin-top:22px"><h3>Autres vidéos du chapitre</h3>${list.filter((v) => v.id !== x.id).map((v) => videoRow(sub, ch, v))}</div>`
        : ''}
    </div>
  </div>`;
});

registerLayer('subject', (L) => {
  const s = getState();
  const sub = findSubject(s, L.id);
  if (!sub) return null;
  const pr = subjectProgress(sub);
  const minutes = focusMinutes(s, { subjectId: sub.id });
  const lastSession = s.focus.filter((f) => f.subjectId === sub.id).reduce((m, f) => Math.max(m, f.start), 0);
  const grade = sub.courseId ? s.moodle.grades?.[sub.courseId] : null;
  const exam = sub.examDate ? D.parseDay(sub.examDate) : null;
  const sections = sub.courseId ? ui.contents[sub.courseId]?.sections : null;
  return html`<div class="drawer">
    <div class="drawer-head">
      <span class="kicker">${sub.courseId ? html`${icon('link', 13)} Cours Moodle` : sub.kind === 'perso' ? 'Formation perso' : 'Matière'}</span>
      <button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button>
    </div>
    <div class="drawer-body">
      <input id="s-name" class="title-input" value="${sub.name}" data-input="subject:name" data-id="${sub.id}" aria-label="Nom de la matière" autocomplete="off" />
      <div class="props">
        ${sub.kind === 'perso' && sub.url
          ? html`<div class="prop"><span class="prop-label">Plateforme</span><div class="prop-value"><a class="btn btn-secondary btn-sm" href="${sub.url}" target="_blank" rel="noopener">${sub.provider || 'Ouvrir'} ${icon('external', 12)}</a></div></div>`
          : ''}
        <div class="prop"><span class="prop-label">${sub.kind === 'perso' ? 'Fin visée' : 'Partiel'}</span><div class="prop-value">
          <input type="date" class="input input-sm" value="${sub.examDate || ''}" data-change="subject:exam-date" data-id="${sub.id}" />
          <input type="time" class="input input-sm" value="${sub.examTime || ''}" data-change="subject:exam-time" data-id="${sub.id}" ${sub.examDate ? '' : 'disabled'} />
          ${exam ? html`<span class="muted">${D.countdown(exam)}</span>` : ''}
        </div></div>
        ${grade ? html`<div class="prop"><span class="prop-label">Note Moodle</span><div class="prop-value"><span class="pill">${grade}</span></div></div>` : ''}
      </div>
      ${sub.note ? html`<div class="notice">${icon('files')}<div>${sub.note}</div></div>` : ''}
      <div class="minis">
        <div class="mini"><span>Maîtrise</span><strong>${Math.round(pr.pct * 100)} %</strong></div>
        <div class="mini"><span>Chapitres</span><strong>${pr.mastered}/${pr.total}</strong></div>
        <div class="mini"><span>Temps passé</span><strong>${minutes ? D.minutesLabel(minutes) : '—'}</strong></div>
        <div class="mini"><span>Dernière session</span><strong>${lastSession ? D.F.short.format(new Date(lastSession)) : '—'}</strong></div>
      </div>
      <section class="drawer-section">
        <div class="section-head">
          <h3>Chapitres</h3>
          <span class="legend"><span>${glyph(0, 'glyph-sm')} À voir</span><span>${glyph(1, 'glyph-sm')} En cours</span><span>${glyph(2, 'glyph-sm')} Maîtrisé</span></span>
        </div>
        <div class="chapters">${sub.chapters.map(
          (c) => html`<div class="chapter s${c.state}">
            <button class="glyph g-${c.state}" data-action="chapter:cycle" data-id="${sub.id}" data-chapter="${c.id}" title="${CHAPTER_STATES[c.state]} · cliquer pour changer">${c.state === 2 ? icon('check', 9) : ''}</button>
            <input class="chapter-input" id="ch-${c.id}" value="${c.title}" data-input="chapter:title" data-id="${sub.id}" data-chapter="${c.id}" autocomplete="off" />
            ${c.hours ? html`<span class="chapter-hours">${c.hours} h</span>` : ''}
            ${s.videos[c.id]?.length ? html`<button class="icon-btn chapter-doc" data-action="video:open" data-subject="${sub.id}" data-chapter="${c.id}" data-video="${s.videos[c.id][0].id}" title="${s.videos[c.id].length} vidéo(s)">${icon('play', 13)}</button>` : ''}
            ${c.docId ? html`<a class="icon-btn chapter-doc" href="#/doc/${c.docId}" title="Ouvrir le support de cours">${icon('files', 14)}</a>` : ''}
            <span class="chapter-state">${CHAPTER_STATES[c.state]}</span>
            <button class="icon-btn" data-action="chapter:delete" data-id="${sub.id}" data-chapter="${c.id}" title="Supprimer">${icon('x', 14)}</button>
          </div>`,
        )}</div>
        <label class="add-row">${icon('plus', 16)}<input id="new-chapter" class="add-input" placeholder="Ajouter un chapitre puis Entrée" data-enter="chapter:add" data-id="${sub.id}" autocomplete="off" /></label>
        <div class="actions-row">
          <button class="btn btn-secondary btn-sm" data-action="chapter:bulk-toggle">${icon('list', 14)} Coller une liste</button>
          ${sub.courseId && sections?.length ? html`<button class="btn btn-secondary btn-sm" data-action="chapter:import" data-id="${sub.id}">${icon('download', 14)} Importer les sections Moodle</button>` : ''}
          ${sub.courseId ? html`<a class="btn btn-primary btn-sm" href="#/matiere/${sub.id}" data-action="matiere:go" data-id="${sub.id}">${icon('book', 13)} Vue d'ensemble</a>` : ''}
          ${sub.courseId && bankFor({ courseIds: [sub.courseId] }).length
            ? html`<a class="btn btn-secondary btn-sm" href="#/train/subject:${sub.id}">${icon('cards', 13)} S'entraîner${dueStats(s, bankFor({ courseIds: [sub.courseId] })).due ? ` · ${dueStats(s, bankFor({ courseIds: [sub.courseId] })).due} à revoir` : ''}</a>`
            : ''}
          ${sub.courseId && bankFor({ courseIds: [sub.courseId], type: 'mcq' }).length >= 5
            ? html`<a class="btn btn-secondary btn-sm" href="#/exam/${sub.id}">${icon('clock', 13)} Partiel blanc</a>`
            : ''}
          ${sub.courseId ? html`<a class="btn btn-ghost btn-sm" href="#/cours" data-action="subject:docs" data-course="${sub.courseId}">${icon('files', 13)} Documents</a>` : ''}
          ${sub.kind === 'perso' ? '' : html`<a class="btn btn-ghost btn-sm" href="#/notes" data-action="grades:open" data-id="${sub.id}">${icon('target', 13)} Notes</a>`}
          <button class="btn btn-ghost btn-sm" data-action="timer:start-for" data-subject="${sub.id}">${icon('play', 12)} Lancer une session</button>
        </div>
        ${ui.bulkOpen
          ? html`<textarea class="bulk" id="bulk-chapters" placeholder="Un chapitre par ligne, par exemple :&#10;Chapitre 1 – Logique&#10;Chapitre 2 – Ensembles"></textarea>
              <div class="actions-row"><button class="btn btn-primary btn-sm" data-action="chapter:bulk-add" data-id="${sub.id}">Ajouter les chapitres</button><button class="btn btn-ghost btn-sm" data-action="chapter:bulk-toggle">Annuler</button></div>`
          : ''}
      </section>
      ${videosSection(s, sub)}
      ${resources(sub)}
    </div>
    <div class="drawer-foot">
      <span class="muted" style="font-size:12px">${sub.courseId ? 'Importée depuis Moodle' : 'Matière ajoutée à la main'}</span>
      ${sub.courseId
        ? armedButton(`untrack-${sub.id}`, 'Ne plus suivre ce cours', 'Confirmer', 'subject:untrack', sub.id, 'eyeOff')
        : armedButton(`del-${sub.id}`, 'Supprimer', 'Confirmer la suppression', 'subject:delete', sub.id)}
    </div>
  </div>`;
});

// ---------------------------------------------------------------- actions

const withSubject = (id, fn, opts) =>
  update((s) => {
    const sub = findSubject(s, id);
    if (sub) fn(sub, s);
  }, opts);

const cleanLine = (line) => line.replace(/^\s*[-•*–]\s*/, '').trim();

export function openSubject(id) {
  const sub = findSubject(getState(), id);
  if (!sub) return;
  ui.bulkOpen = false;
  openLayer({ type: 'subject', id, wide: true });
  if (sub.courseId && getMeta().moodle.connected && !ui.contents[sub.courseId]?.sections) loadContents(sub.courseId);
}

on({
  'revisions:tab': (el) => {
    location.hash = el.dataset.value === 'subjects' ? '#/revisions' : `#/revisions/${el.dataset.value}`;
  },
  'errors:resolve': (el) =>
    update((s) => {
      if (s.cards[el.dataset.id]) s.cards[el.dataset.id].resolved = Date.now();
    }),
  'subject:open': (el) => openSubject(el.dataset.id),
  'video:open': (el) => openLayer({ type: 'video', id: el.dataset.video, chapter: el.dataset.chapter, subject: el.dataset.subject, wide: true }),
  'video:remove': (el) => {
    update((s) => {
      s.videos[el.dataset.chapter] = (s.videos[el.dataset.chapter] || []).filter((v) => v.id !== el.dataset.video);
    });
    openSubject(el.dataset.subject);
  },
  'video:search': async (el) => {
    const id = el.dataset.id;
    const s = getState();
    const sub = findSubject(s, id);
    const todo = sub.chapters.filter((c) => !s.videos[c.id]?.length).slice(0, 12);
    if (!todo.length) return;
    ui.videoSearch = ui.videoSearch || {};
    ui.videoSearch[id] = { loading: true };
    refresh();
    try {
      const r = await api('/api/ai/videos', { method: 'POST', body: { subject: sub.name, chapters: todo.map((c) => c.title) } });
      const norm = (t) => String(t).toLowerCase().replace(/\s+/g, ' ').trim();
      let found = 0;
      update((st) => {
        r.chapters.forEach((rc, i) => {
          const ch = todo.find((c) => norm(c.title) === norm(rc.title)) || todo[i];
          if (ch && rc.videos.length) {
            st.videos[ch.id] = rc.videos;
            found++;
          }
        });
      });
      ui.videoSearch[id] = { done: true };
      toast(found ? `Vidéos trouvées pour ${found} chapitre${found > 1 ? 's' : ''}` : 'Aucune vidéo pertinente trouvée');
    } catch (err) {
      ui.videoSearch[id] = { error: err.message };
    }
    refresh();
  },
  'subject:docs': (el) => {
    ui.libCourse = Number(el.dataset.course);
    ui.libQuery = '';
    location.hash = '#/cours';
  },
  'subject:create': (el) => {
    const name = el.value.trim();
    if (!name) return;
    el.value = '';
    const sub = newSubject({ name });
    update((s) => s.subjects.push(sub));
    openSubject(sub.id);
  },
  'subject:name': (el) => withSubject(el.dataset.id, (sub) => (sub.name = el.value), { silent: true }),
  'subject:exam-date': (el) =>
    withSubject(el.dataset.id, (sub) => {
      sub.examDate = el.value || null;
      sub.examUid = null;
      if (!el.value) sub.examTime = null;
    }),
  'subject:exam-time': (el) => withSubject(el.dataset.id, (sub) => (sub.examTime = el.value || null)),
  'subject:untrack': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => {
      const sub = findSubject(s, el.dataset.id);
      if (!sub) return;
      if (s.courses[sub.courseId]) s.courses[sub.courseId].tracked = false;
      sub.archived = true;
    });
    closeLayer();
    toast('Cours retiré. Tu peux le réactiver dans les réglages.');
  },
  'subject:delete': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => {
      s.subjects = s.subjects.filter((x) => x.id !== el.dataset.id);
      for (const p of s.projects) if (p.subjectId === el.dataset.id) p.subjectId = null;
    });
    closeLayer();
    toast('Matière supprimée');
  },
  'chapter:cycle': (el) =>
    withSubject(el.dataset.id, (sub) => {
      const c = sub.chapters.find((x) => x.id === el.dataset.chapter);
      if (c) setChapterState(c, (c.state + 1) % 3);
    }),
  'chapter:title': (el) =>
    withSubject(
      el.dataset.id,
      (sub) => {
        const c = sub.chapters.find((x) => x.id === el.dataset.chapter);
        if (c) c.title = el.value;
      },
      { silent: true },
    ),
  'chapter:delete': (el) => withSubject(el.dataset.id, (sub) => (sub.chapters = sub.chapters.filter((x) => x.id !== el.dataset.chapter))),
  'chapter:add': (el) => {
    const text = el.value.trim();
    if (!text) return;
    el.value = '';
    withSubject(el.dataset.id, (sub) => sub.chapters.push(newChapter(text)));
  },
  'chapter:bulk-toggle': () => {
    ui.bulkOpen = !ui.bulkOpen;
    refresh();
    if (ui.bulkOpen) setTimeout(() => document.getElementById('bulk-chapters')?.focus(), 30);
  },
  'chapter:bulk-add': (el) => {
    const lines = (document.getElementById('bulk-chapters')?.value || '').split('\n').map(cleanLine).filter(Boolean);
    if (!lines.length) return;
    withSubject(el.dataset.id, (sub) => sub.chapters.push(...lines.map(newChapter)));
    ui.bulkOpen = false;
    refresh();
    toast(`${lines.length} chapitre${lines.length > 1 ? 's' : ''} ajouté${lines.length > 1 ? 's' : ''}`);
  },
  'chapter:import': (el) => {
    const sub = findSubject(getState(), el.dataset.id);
    const sections = ui.contents[sub?.courseId]?.sections || [];
    const existing = new Set(sub.chapters.map((c) => c.title.trim().toLowerCase()));
    const names = sections
      .filter((sec) => sec.section !== 0)
      .map((sec) => sec.name.trim())
      .filter((n) => n && !existing.has(n.toLowerCase()));
    if (!names.length) {
      toast('Toutes les sections sont déjà dans ta liste.');
      return;
    }
    withSubject(sub.id, (x) => x.chapters.push(...names.map(newChapter)));
    toast(`${names.length} section${names.length > 1 ? 's' : ''} importée${names.length > 1 ? 's' : ''}`);
  },
  'contents:refresh': (el) => loadContents(Number(el.dataset.course), { force: true }),
  'plan:step': (el) =>
    update((s) => {
      const key = el.dataset.key;
      s.settings[key] = Math.max(0, Math.min(12, (s.settings[key] || 0) + Number(el.dataset.delta)));
    }),
  'plan:minutes': (el) => update((s) => (s.settings.sessionMinutes = Number(el.value))),
  'plan:more': () => {
    ui.planDays += 21;
    refresh();
  },
  'exam:link': (el) => {
    const ev = ui.calendar.events.find((x) => x.id === el.dataset.id);
    const subjectId = document.getElementById(`sug-${el.dataset.id}`)?.value;
    if (!ev || !subjectId) return;
    linkExam(subjectId, ev);
    toast(`Partiel associé à ${findSubject(getState(), subjectId)?.name}`);
  },
  'exam:dismiss': (el) => update((s) => s.dismissedExams.push(el.dataset.id)),
});
