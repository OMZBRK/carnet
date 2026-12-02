// Page « Aujourd'hui » : vue d'ensemble.
import { html, icon, progressBar, emptyState } from '../ui.js';
import { getState, getMeta, ui, update } from '../store.js';
import { activeSubjects, subjectProgress, upcomingExams, upcomingDeadlines, focusMinutes, EXAM_RE, eventParts } from '../model.js';
import { buildPlan } from '../plan.js';
import { on } from '../actions.js';
import { planItemRow, deadlineRow, examRow } from './shared.js';
import { bankFor, dueStats } from '../docs.js';
import * as D from '../dates.js';
import { nextInterview } from './entretien.js';
import { methodById, methodOfDay, readyDocs, subjectsWithQuestions } from '../methods.js';
import { pomodorosToday, timerState, POMO } from '../timer.js';
import { docSelect } from './methods.js';
import { missionCard, regularityCard, maybeAskProfile, maybeShowBilan, isBeginner } from './profil.js';

export const title = "Aujourd'hui";

function tile({ label, value, sub, action = 'go', to = '', id = '', extra = '' }) {
  return html`<button class="reset tile" data-action="${action}" data-to="${to}" data-id="${id}">
    <span class="tile-label">${label}</span>
    <span class="tile-value">${value}</span>
    ${extra}
    <span class="tile-sub">${sub}</span>
  </button>`;
}

function onboarding(s, m) {
  if (s.settings.onboardingDismissed) return '';
  const steps = [
    { done: m.moodle.connected, title: 'Connecter Moodle', text: 'Cours, devoirs et dates de rendu importés tout seuls.', to: 'settings' },
    { done: !!s.settings.icalUrl, title: "Ajouter l'emploi du temps", text: 'Le lien iCal de SAND (PRONOTE).', to: 'settings' },
    { done: activeSubjects(s).some((x) => x.examDate), title: 'Renseigner tes partiels', text: 'Pour générer ton planning de révision.', to: 'revisions' },
  ];
  if (steps.every((x) => x.done)) return '';
  return html`<section class="card onboard">
    <div class="onboard-head">
      <div><h2>Pour commencer</h2><p class="muted">${steps.filter((x) => x.done).length} étape(s) sur 3</p></div>
      <button class="icon-btn" data-action="onboarding:dismiss" title="Masquer">${icon('x')}</button>
    </div>
    <div class="onboard-steps">
      ${steps.map(
        (st, i) => html`<button class="reset onboard-step ${st.done ? 'is-done' : ''}" data-action="go" data-to="${st.to}">
          <span class="step-num">${st.done ? icon('check', 11) : i + 1}</span>
          <span><strong>${st.title}</strong><span class="muted">${st.text}</span></span>
        </button>`,
      )}
    </div>
  </section>`;
}

function eventsOn(events, day) {
  const key = D.dayKey(day);
  return events.filter((e) => !e.allDay && D.dayKey(new Date(e.start)) === key);
}

function scheduleCard(s) {
  const cal = ui.calendar;
  const head = (label, sub) => html`<div class="card-head"><div><h2>${label}</h2>${sub ? html`<p class="sub">${sub}</p>` : ''}</div><button class="link-btn" data-action="go" data-to="agenda">Agenda ${icon('arrowR', 12)}</button></div>`;
  if (!s.settings.icalUrl) {
    return html`<section class="card">${head('Emploi du temps')}${emptyState({ text: "Ajoute le lien iCal de SAND pour voir tes cours de la journée ici.", to: 'settings', label: 'Configurer' })}</section>`;
  }
  if (cal.loading && !cal.events.length) {
    return html`<section class="card">${head('Emploi du temps')}<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></section>`;
  }
  const now = new Date();
  let day = D.startOfDay(now);
  let label = "Aujourd'hui";
  let events = eventsOn(cal.events, day);
  if (!events.some((e) => new Date(e.end) > now)) {
    // Journée terminée : on montre le prochain jour de cours (dans la semaine qui vient).
    for (let i = 1; i <= 7; i++) {
      const next = eventsOn(cal.events, D.addDays(day, i));
      if (next.length) {
        day = D.addDays(day, i);
        events = next;
        label = D.dayTitle(day);
        break;
      }
    }
  }
  const sub = events.length ? `${events.length} cours · ${D.time(events[0].start)} – ${D.time(events[events.length - 1].end)}` : null;
  const body = events.length
    ? html`<div class="timeline">${events.map((e) => {
        const st = new Date(e.start);
        const en = new Date(e.end);
        const live = st <= now && en > now;
        const past = en <= now;
        const exam = EXAM_RE.test(e.title);
        const p = eventParts(e.title);
        return html`<button class="reset tl-row ${past ? 'is-past' : ''} ${e.cancelled ? 'is-cancelled' : ''}" data-action="agenda:event" data-id="${e.id}">
          <span class="tl-time">${D.time(st)}<span>${D.time(en)}</span></span>
          <span>
            <span class="tl-title">${live ? html`<span class="live-dot"></span>` : ''}${p.title}${exam ? html`<span class="pill pill-inv">Examen</span>` : ''}</span>
            <span class="tl-meta">${p.teacher ? html`<span>${p.teacher}</span>` : ''}${e.location ? html`<span>${icon('pin', 12)}${e.location}</span>` : ''}${e.cancelled ? html`<span>Annulé</span>` : ''}</span>
          </span>
        </button>`;
      })}</div>`
    : emptyState({ text: cal.error ? cal.error : "Pas de cours prévu aujourd'hui ni dans les prochains jours." });
  return html`<section class="card">${head(label === "Aujourd'hui" ? "Cours d'aujourd'hui" : `Prochains cours · ${label}`, sub)}${body}</section>`;
}

function planCard(s, plan) {
  const todayKey = D.dayKey();
  const logs = s.logs.filter((l) => l.date === todayKey);
  const items = plan.days[0]?.key === todayKey ? plan.days[0].items : [];
  const total = logs.length + items.length;
  const head = html`<div class="card-head"><div><h2>Révisions du jour</h2>${total ? html`<p class="sub">${logs.length} / ${total} sessions · ${s.settings.sessionMinutes} min chacune</p>` : ''}</div><a class="link-btn" href="#/revisions/planning">Planning ${icon('arrowR', 12)}</a></div>`;
  let body;
  if (!plan.plannedIds.size) {
    body = emptyState({
      text: activeSubjects(s).length
        ? 'Renseigne la date de tes partiels et les chapitres de chaque matière pour générer ton planning.'
        : 'Ajoute tes matières (ou connecte Moodle) pour commencer à planifier tes révisions.',
      to: 'revisions',
      label: 'Ouvrir les révisions',
    });
  } else if (!total) {
    body = emptyState({ text: "Rien de prévu aujourd'hui. Profites-en, ou avance sur un projet." });
  } else {
    body = html`<div class="plan-items">${logs.map((l) => planItemRow(s, l, { log: l }))}${items.map((it) => planItemRow(s, it))}</div>`;
  }
  return html`<section class="card">${head}${body}</section>`;
}

function trainCard(s) {
  const lib = ui.library;
  const ai = lib.ai || {};
  const courseIds = activeSubjects(s).map((x) => x.courseId).filter(Boolean);
  const items = bankFor({ courseIds });
  const st = dueStats(s, items);
  const todo = st.due + Math.min(st.fresh, 12);
  const progress = ai.available
    ? html`<p class="sub">${ai.done || 0} fiche${ai.done > 1 ? 's' : ''} prête${ai.done > 1 ? 's' : ''}${ai.pending ? ` · ${ai.pending} document${ai.pending > 1 ? 's' : ''} en attente` : ''}</p>`
    : '';
  let body;
  if (items.length) {
    body = html`<div class="train-tile">
      <div><div class="tile-value">${todo}</div><p class="muted">${st.due ? `${st.due} à revoir · ` : ''}${st.fresh} nouvelle${st.fresh > 1 ? 's' : ''} sur ${st.total}</p></div>
      <a class="btn btn-primary btn-sm" href="#/train/all">${icon('play', 11)} S'entraîner</a>
    </div>
    ${ai.running && ai.current ? html`<p class="lib-mini"><span class="spin">${icon('refresh', 12)}</span> Claude lit « ${ai.current.name} »</p>` : ''}`;
  } else {
    body = emptyState({
      text: !lib.docs.length
        ? 'Tes cours Moodle seront récupérés automatiquement, puis Claude en tirera des fiches, des cartes et des QCM.'
        : ai.available
          ? ai.running && ai.current
            ? `Claude lit « ${ai.current.name} ». Tes premières cartes arrivent.`
            : 'Claude va lire tes cours un par un. Les cartes et QCM apparaîtront ici.'
          : "Claude Code est introuvable sur ce PC : la lecture automatique n'est pas disponible.",
      to: 'cours',
      label: 'Voir les cours',
    });
  }
  return html`<section class="card">
    <div class="card-head"><div><h2>Entraînement</h2>${progress}</div><button class="link-btn" data-action="go" data-to="cours">Cours ${icon('arrowR', 12)}</button></div>
    ${body}
  </section>`;
}

// Méthode du jour + Pomodoro en un clic.
function methodCard(s) {
  const day = methodOfDay(s);
  const m = methodById(day.id);
  const t = timerState();
  const pomos = pomodorosToday(s);
  let pick = '';
  if (m.pick === 'doc') pick = docSelect(s);
  else if (m.pick === 'subject') {
    const list = m.id === 'mock' || m.id === 'recall' ? subjectsWithQuestions(s) : activeSubjects(s);
    pick = html`<select class="select input-sm" name="subject" aria-label="Matière">
      ${m.id === 'pomodoro' ? html`<option value="">Session libre</option>` : ''}
      ${list.map((x) => html`<option value="${x.id}" ${x.id === day.subjectId ? 'selected' : ''}>${x.name}</option>`)}
    </select>`;
  }
  const blocked = m.pick === 'doc' && !readyDocs(s).length;
  return html`<section class="card today-method">
    <div class="card-head"><div><h2>Méthode du jour</h2><p class="sub">${m.name}</p></div><button class="link-btn" data-action="go" data-to="methodes">Toutes ${icon('arrowR', 12)}</button></div>
    <p class="today-method-reason">${day.reason}</p>
    <div class="method-go" data-method-box="${m.id}">
      ${pick}
      <button class="btn btn-secondary btn-sm" data-action="method:launch" data-method="${m.id}" ${blocked ? 'disabled' : ''}>${icon('play', 11)} ${m.cta}</button>
    </div>
    ${m.id === 'pomodoro'
      ? ''
      : html`<div class="today-pomo">
          <span>${t.active && t.mode === 'pomodoro' ? html`<strong>${t.phase === 'work' ? 'Pomodoro en cours' : 'Pause'}</strong> · barre latérale` : html`<strong>${pomos}</strong> pomodoro${pomos > 1 ? 's' : ''} aujourd'hui`}</span>
          ${t.active ? '' : html`<button class="btn btn-primary btn-sm" data-action="timer:pomodoro-start">${icon('clock', 12)} Lancer un pomodoro · ${POMO.work} min</button>`}
        </div>`}
  </section>`;
}

function deadlinesCard(s, list) {
  return html`<section class="card">
    <div class="card-head"><div><h2>À rendre</h2><p class="sub">14 prochains jours</p></div><button class="link-btn" data-action="go" data-to="projects">Projets ${icon('arrowR', 12)}</button></div>
    ${list.length ? html`<div class="dl-list">${list.slice(0, 7).map((d) => deadlineRow(s, d))}</div>` : emptyState({ text: 'Aucune échéance dans les deux prochaines semaines.' })}
  </section>`;
}

function examsCard(s, exams) {
  return html`<section class="card">
    <div class="card-head"><div><h2>Partiels</h2>${exams.length ? html`<p class="sub">${exams.length} à venir</p>` : ''}</div><button class="link-btn" data-action="go" data-to="revisions">Révisions ${icon('arrowR', 12)}</button></div>
    ${exams.length ? html`<div class="dl-list">${exams.slice(0, 6).map((x) => examRow(s, x))}</div>` : emptyState({ text: 'Aucune date de partiel renseignée.', to: 'revisions', label: 'Ajouter des dates' })}
  </section>`;
}

// Entretien dans les 7 prochains jours : accès direct à la préparation.
function interviewCard(s) {
  const iv = nextInterview(s);
  if (!iv || !iv.date || iv.date - Date.now() > 7 * D.DAY) return '';
  const done = new Set(iv.practice.map((x) => x.qid)).size;
  const when = new Date(iv.date);
  const sameDay = D.startOfDay(when).getTime() === D.startOfDay().getTime();
  return html`<section class="card iv-today" style="margin-bottom:20px">
    <div class="card-head"><div><p class="eyebrow">${sameDay ? "Aujourd'hui" : D.capitalize(D.F.full.format(when))} · ${when.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${iv.place ? ` · ${iv.place}` : ''}</p><h2>${iv.title}</h2></div></div>
    <p class="muted" style="font-size:13px;margin:0 0 12px">${done}/${iv.questions.length} questions travaillées · pitch ${iv.pitch?.fr ? 'prêt' : 'à écrire'}</p>
    <div class="actions-row" style="margin:0"><a class="btn btn-primary btn-sm" href="#/entretien/${iv.id}">Préparer</a><a class="btn btn-secondary btn-sm" href="#/entretien/${iv.id}" data-action="iv:open-train" data-id="${iv.id}">${icon('play', 10)} Simulation</a></div>
  </section>`;
}

export function render() {
  const s = getState();
  maybeAskProfile(s);
  maybeShowBilan(s);
  const m = getMeta();
  const now = new Date();
  const h = now.getHours();
  const greet = h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
  const first = m.moodle.firstname || '';
  const plan = buildPlan(s);
  const exams = upcomingExams(s);
  const deadlines = upcomingDeadlines(s, 14);
  const week = deadlines.filter((d) => d.due < Date.now() + 7 * D.DAY);
  const next = exams[0];

  let total = 0;
  let weighted = 0;
  let mastered = 0;
  for (const sub of activeSubjects(s)) {
    const p = subjectProgress(sub);
    total += p.total;
    mastered += p.mastered;
    weighted += p.pct * p.total;
  }
  const pct = total ? weighted / total : 0;
  const weekMin = focusMinutes(s, { since: D.startOfWeek(now).getTime() });
  const todayMin = focusMinutes(s, { since: D.startOfDay(now).getTime() });

  return html`
    <header class="page-head">
      <div><p class="eyebrow">${D.capitalize(D.F.full.format(now))}</p><h1>${greet}${first ? `, ${first}` : ''}.</h1></div>
    </header>
    ${onboarding(s, m)}
    ${missionCard(s)}
    ${interviewCard(s)}
    ${isBeginner(s) && !ui.todayMore
      ? html`<div class="today-more"><button class="btn btn-ghost btn-sm" data-action="today:more">${icon('chevD', 13)} Voir plus</button><span class="muted">Emploi du temps, rendus, partiels, statistiques</span></div>`
      : html`${isBeginner(s) ? html`<div class="today-more"><button class="btn btn-ghost btn-sm" data-action="today:more">Voir moins</button></div>` : ''}
    <section class="stats">
      ${next
        ? tile({ label: 'Prochain partiel', value: D.countdown(D.parseDay(next.examDate)), sub: `${next.name} · ${D.F.short.format(D.parseDay(next.examDate))}`, action: 'subject:open', id: next.id })
        : tile({ label: 'Prochain partiel', value: '—', sub: 'Aucune date renseignée', to: 'revisions' })}
      ${tile({
        label: 'À rendre cette semaine',
        value: String(week.length),
        sub: week.length ? `${week[0].type === 'project' ? week[0].p.title : week[0].e.name} · ${D.dueLabel(week[0].due)}` : 'Rien à rendre',
        to: 'projects',
      })}
      ${tile({
        label: 'Maîtrise des chapitres',
        value: `${Math.round(pct * 100)} %`,
        sub: total ? `${mastered} sur ${total} chapitres maîtrisés` : 'Aucun chapitre pour le moment',
        to: 'revisions',
        extra: progressBar(pct),
      })}
      ${tile({
        label: 'Travail cette semaine',
        value: weekMin ? D.minutesLabel(weekMin) : '0 min',
        sub: todayMin ? `dont ${D.minutesLabel(todayMin)} aujourd'hui` : 'Lance un pomodoro pour commencer',
        to: 'revisions',
      })}
    </section>
    <div class="cols">
      <div class="col">${scheduleCard(s)}${planCard(s, plan)}</div>
      <div class="col">${regularityCard(s)}${methodCard(s)}${trainCard(s)}${deadlinesCard(s, deadlines)}${examsCard(s, exams)}</div>
    </div>`}
  `;
}

on({
  'onboarding:dismiss': () => update((s) => (s.settings.onboardingDismissed = true)),
});
