// Profil de révision (questionnaire), mission du jour, régularité (série, carte de chaleur) et bilan de la semaine.
import { html, icon, toast } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { activeSubjects, findProject } from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import * as D from '../dates.js';
import {
  profileOf,
  applyProfile,
  isBeginner,
  summary,
  TIME_CHOICES,
  MOMENT_CHOICES,
  LEVEL_CHOICES,
  METHOD_CHOICES,
  GOAL_CHOICES,
  HIDEABLE,
} from '../profile.js';
import { missionsOfDay, missionProgress } from '../mission.js';
import { streak, heatmap, weekReport, activityByDay } from '../activity.js';
import { startPomodoro } from '../timer.js';

// ---------------------------------------------------------------- questionnaire

const STEPS = 5;

function choice(group, value, label, sub, selected, multi = false) {
  return html`<button class="reset pf-choice ${selected ? 'on' : ''}" data-action="pf:pick" data-group="${group}" data-value="${value}" data-multi="${multi ? '1' : ''}" aria-pressed="${selected ? 'true' : 'false'}">
    <span class="pf-check">${selected ? icon('check', 12) : ''}</span>
    <span><strong>${label}</strong>${sub ? html`<small>${sub}</small>` : ''}</span>
  </button>`;
}

function stepBody(step, d, s) {
  if (step === 0) {
    return html`<h2>Combien de temps par jour ?</h2>
      <p class="pf-lead">Sois réaliste : 20 minutes tous les jours valent mieux que 3 heures la veille.</p>
      <div class="pf-grid">${TIME_CHOICES.map(([v, l, sub]) => choice('minutes', v, l, sub, d.minutes === v))}</div>
      <h3>Quand ça t'arrange ?</h3>
      <div class="pf-grid pf-grid-4">${MOMENT_CHOICES.map(([v, l]) => choice('moments', v, l, '', d.moments.includes(v), true))}</div>`;
  }
  if (step === 1) {
    return html`<h2>Où en es-tu avec les révisions ?</h2>
      <p class="pf-lead">Carnet adapte la quantité de nouveautés et la façon de te guider.</p>
      <div class="pf-list">${LEVEL_CHOICES.map(([v, l, sub]) => choice('level', v, l, sub, d.level === v))}</div>`;
  }
  if (step === 2) {
    return html`<h2>Qu'est-ce que tu aimes faire ?</h2>
      <p class="pf-lead">Plusieurs choix possibles. La mission et la méthode du jour s'en servent.</p>
      <div class="pf-grid">${METHOD_CHOICES.map(([v, l, sub]) => choice('methods', v, l, sub, d.methods.includes(v), true))}</div>`;
  }
  if (step === 3) {
    const subs = activeSubjects(s).filter((x) => x.kind !== 'perso');
    return html`<h2>Ton objectif ce semestre ?</h2>
      <p class="pf-lead">Pour savoir où mettre l'effort.</p>
      <div class="pf-list">${GOAL_CHOICES.map(([v, l, sub]) => choice('goal', v, l, sub, d.goal === v))}</div>
      ${d.goal === 'rattraper'
        ? html`<label class="pf-label">Quelle matière ?</label>
          <select class="select" data-change="pf:catchup">${html`<option value="">Choisir…</option>`}${subs.map((x) => html`<option value="${x.id}" ${x.id === d.catchUp ? 'selected' : ''}>${x.name}</option>`)}</select>`
        : ''}`;
  }
  return html`<h2>Un menu plus simple ?</h2>
    <p class="pf-lead">Masque les pages dont tu ne te sers pas. Tu pourras les réafficher dans Réglages.</p>
    <div class="pf-grid pf-grid-4">${HIDEABLE.map(([v, l]) => choice('hidden', v, l, 'masquée', d.hidden.includes(v), true))}</div>
    <div class="pf-recap">${(() => {
      const r = summary({ profile: d });
      return html`<strong>En résumé :</strong> ${r.time} par jour${r.moments.length ? `, ${r.moments.join(', ')}` : ''} · ${r.level.toLowerCase()} · ${r.goal.toLowerCase()}${r.methods.length ? ` · ${r.methods.join(', ')}` : ''}.`;
    })()}</div>`;
}

registerLayer('profile', () => {
  const s = getState();
  const d = (ui.pfDraft ||= JSON.parse(JSON.stringify(profileOf(s))));
  const step = Math.min(ui.pfStep || 0, STEPS - 1);
  return html`<div class="drawer pf">
    <div class="drawer-head"><span class="kicker">${icon('sparkle', 13)} Ton profil de révision · ${step + 1}/${STEPS}</span>
      <button class="icon-btn" data-action="pf:skip" aria-label="Passer">${icon('x')}</button></div>
    <div class="pf-progress">${Array.from({ length: STEPS }, (_, i) => html`<i class="${i <= step ? 'on' : ''}"></i>`)}</div>
    <div class="drawer-body pf-body">${stepBody(step, d, s)}</div>
    <div class="drawer-foot">
      ${step > 0 ? html`<button class="btn btn-ghost btn-sm" data-action="pf:back">${icon('arrowL', 13)} Retour</button>` : html`<button class="btn btn-ghost btn-sm" data-action="pf:skip">Plus tard</button>`}
      ${step < STEPS - 1
        ? html`<button class="btn btn-primary btn-sm" data-action="pf:next">Suivant ${icon('arrowR', 13)}</button>`
        : html`<button class="btn btn-primary btn-sm" data-action="pf:save">${icon('check', 13)} C'est parti</button>`}
    </div>
  </div>`;
});

export function openProfile() {
  ui.pfDraft = null;
  ui.pfStep = 0;
  openLayer({ type: 'profile', wide: true });
}

// Premier lancement : le questionnaire s'ouvre tout seul (une fois par ouverture de Carnet).
export function maybeAskProfile(s) {
  if (profileOf(s).done || ui.pfAsked) return;
  ui.pfAsked = true;
  setTimeout(() => !ui.layer && openProfile(), 400);
}

// ---------------------------------------------------------------- mission du jour

export function missionCard(s) {
  const list = missionsOfDay(s, { bankLoaded: ui.bank.loaded });
  const progs = list.map((m) => missionProgress(s, m));
  // Mission terminée automatiquement (cartes revues, minuteur) : on la note pour la série et le bilan.
  list.forEach((m, i) => {
    const saved = profileOf(s).missions?.[D.dayKey()];
    if (progs[i].done && !progs[i].manual && !saved?.items?.[m.id]?.done) queueMicrotask(() => saveMission(m.id, true, true, true));
  });
  const allDone = progs.every((x) => x.done);
  const st = streak(s);
  const r = summary(s);
  const two = list.length > 1;
  const row = (m, prog, main) => html`<div class="mission-item ${prog.done ? 'done' : ''} ${main ? '' : 'mission-second'}">
    ${two ? html`<span class="mission-kind">${m.type === 'project' ? 'Rendu' : 'Révision'}</span>` : ''}
    <h2 class="mission-title">${m.title}</h2>
    <p class="mission-detail"><strong>${m.minutes} min</strong> · ${m.detail}</p>
    ${m.target || m.type === 'focus' ? html`<div class="mission-bar"><span style="width:${Math.round(prog.pct * 100)}%"></span></div>` : ''}
    <div class="mission-actions">
      ${prog.done
        ? html`<span class="mission-ok">${icon('check', 14)} Fait</span>`
        : html`<button class="btn ${main ? 'btn-primary' : 'btn-secondary'}" data-action="mission:go" data-id="${m.id}">${icon('play', 11)} ${m.cta}</button>
          <button class="btn btn-ghost btn-sm" data-action="mission:done" data-id="${m.id}">C'est fait</button>`}
      <span class="mission-why muted">${m.reason}</span>
    </div>
  </div>`;
  return html`<section class="card mission ${allDone ? 'done' : ''}">
    <div class="mission-top">
      <span class="eyebrow">${allDone ? (two ? 'Missions accomplies' : 'Mission accomplie') : two ? 'Tes 2 missions du jour' : 'Ta mission du jour'}</span>
      <span class="mission-streak" title="${st.jokerLeft ? 'Joker de la semaine disponible' : 'Joker de la semaine utilisé'}">${st.days ? `Série : ${st.days} jour${st.days > 1 ? 's' : ''}` : 'Commence ta série'}${st.jokerLeft ? ' · joker dispo' : ''}</span>
    </div>
    ${list.map((m, i) => row(m, progs[i], i === 0))}
    ${allDone ? html`<p class="mission-ok">${icon('check', 14)} Bravo, c'est fait pour aujourd'hui${st.days > 1 ? ` : ${st.days} jours d'affilée` : ''}.</p>` : ''}
    ${!profileOf(s).done ? html`<button class="link-btn mission-profile" data-action="pf:open">Régler ton profil (${r.time} par jour)</button>` : ''}
  </section>`;
}

// ---------------------------------------------------------------- régularité

export function regularityCard(s) {
  const days = activityByDay(s);
  const st = streak(s, days);
  const cols = heatmap(s, 12, days);
  const active = Object.keys(days).filter((k) => D.parseDay(k) >= D.addDays(D.startOfDay(), -27)).length;
  return html`<section class="card regularity">
    <div class="card-head"><div><h2>Régularité</h2><p class="sub">${st.days ? `${st.days} jour${st.days > 1 ? 's' : ''} d'affilée` : 'Pas encore de série'} · ${active} jour${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''} sur 28</p></div>
      <button class="btn btn-secondary btn-sm" data-action="week:open">Bilan de la semaine</button></div>
    <div class="heat" role="img" aria-label="Activité des 12 dernières semaines">${cols.map(
      (col) => html`<div class="heat-col">${col.map(
        (c) => html`<i class="hl${c.level}" title="${D.F.short.format(c.date)}${c.data ? ` · ${c.data.cards} carte(s), ${Math.round(c.data.minutes)} min` : ''}"></i>`,
      )}</div>`,
    )}</div>
    <div class="heat-legend"><span>Moins</span>${[0, 1, 2, 3, 4].map((l) => html`<i class="hl${l}"></i>`)}<span>Plus</span>
      <span class="muted">${st.jokerLeft ? 'Joker de la semaine : disponible' : 'Joker de la semaine : utilisé'}</span></div>
  </section>`;
}

// ---------------------------------------------------------------- bilan de la semaine

registerLayer('week', (L) => {
  const s = getState();
  const r = weekReport(s, L.ref ? new Date(L.ref) : new Date());
  const range = `${D.F.short.format(new Date(r.start))} → ${D.F.short.format(new Date(r.end - D.DAY))}`;
  const stat = (v, l) => html`<div class="mini"><span>${l}</span><strong>${v}</strong></div>`;
  return html`<div class="drawer">
    <div class="drawer-head"><span class="kicker">${icon('calendar', 13)} Bilan de la semaine · ${range}</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <p class="week-msg">${r.message}</p>
      <div class="minis">
        ${stat(`${r.active}/7`, 'Jours actifs')}
        ${stat(r.minutes ? D.minutesLabel(r.minutes) : '0 min', 'Temps de travail')}
        ${stat(r.cards, 'Cartes revues')}
        ${stat(r.notions, 'Notions comprises')}
      </div>
      <div class="minis">
        ${stat(r.missions, 'Missions faites')}
        ${stat(r.done.length, 'Rendus faits')}
        ${stat(r.mocks.length, 'Partiels blancs')}
        ${stat(r.streak.days, 'Série actuelle')}
      </div>
      <section class="drawer-section"><div class="section-head"><h3>La semaine prochaine</h3></div>
        ${r.coming.length || r.exams.length
          ? html`<ul class="week-list">
              ${r.exams.map((x) => html`<li><strong>Partiel</strong> ${x.name} · ${D.F.short.format(D.parseDay(x.examDate))}</li>`)}
              ${r.coming.map((x) => html`<li><strong>${x.type === 'project' ? 'Rendu' : 'Échéance'}</strong> ${x.type === 'project' ? x.p.title : x.e.name} · ${D.dueLabel(x.due)}</li>`)}
            </ul>`
          : html`<p class="muted">Rien d'urgent : profites-en pour prendre de l'avance.</p>`}
      </section>
      <div class="actions-row">
        <button class="btn btn-ghost btn-sm" data-action="week:shift" data-delta="-7">${icon('chevL', 13)} Semaine précédente</button>
        ${L.ref ? html`<button class="btn btn-ghost btn-sm" data-action="week:shift" data-delta="7">Semaine suivante ${icon('chevR', 13)}</button>` : ''}
      </div>
    </div>
  </div>`;
});

// Le dimanche à partir de 18h, le bilan s'ouvre une fois tout seul.
// Si Carnet n'a pas été ouvert le dimanche soir, il s'ouvre le lundi pour rattraper.
export function maybeShowBilan(s) {
  const p = profileOf(s);
  if (!p.done || ui.layer || ui.weekAsked) return;
  const now = new Date();
  const day = now.getDay();
  if (!(day === 0 && now.getHours() >= 18) && day !== 1) return;
  const ref = day === 1 ? D.addDays(new Date(), -1) : new Date();
  const wk = D.dayKey(D.startOfWeek(ref));
  if (p.lastBilan === wk) return;
  ui.weekAsked = true;
  update((x) => ((x.profile ||= {}).lastBilan = wk), { silent: true });
  setTimeout(() => !ui.layer && openLayer({ type: 'week', ref: ref.getTime() }), 600);
}

// ---------------------------------------------------------------- réglages

export function profileSettings(s) {
  const r = summary(s);
  const p = profileOf(s);
  return html`<div class="pf-settings">
    <p>${p.done ? html`<strong>${r.time} par jour</strong>${r.moments.length ? ` · ${r.moments.join(', ')}` : ''} · ${r.level} · ${r.goal}${r.methods.length ? ` · aime : ${r.methods.join(', ')}` : ''}` : 'Pas encore rempli.'}</p>
    ${p.hidden.length ? html`<p class="muted">Pages masquées : ${p.hidden.map((h) => HIDEABLE.find(([v]) => v === h)?.[1] || h).join(', ')}</p>` : ''}
    <button class="btn btn-secondary btn-sm" data-action="pf:open">${icon('sliders', 13)} ${p.done ? 'Modifier mon profil' : 'Remplir le questionnaire'}</button>
  </div>`;
}

// ---------------------------------------------------------------- actions

function saveMission(id, done, silent = false, auto = false) {
  update((s) => {
    const p = (s.profile ||= {});
    p.missions = p.missions || {};
    const day = p.missions[D.dayKey()] || {};
    // Une entrée par jour (pour la série) avec le détail de chaque mission.
    const items = { ...(day.items || {}), [id]: { done, at: Date.now(), auto } };
    p.missions[D.dayKey()] = { id: day.id || id, done: day.done || done, at: Date.now(), items };
    // On ne garde que les 120 derniers jours.
    const keys = Object.keys(p.missions).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 120))) delete p.missions[k];
  }, { silent });
}

on({
  'pf:open': () => openProfile(),
  'pf:pick': (el) => {
    const d = ui.pfDraft;
    const g = el.dataset.group;
    const v = g === 'minutes' ? Number(el.dataset.value) : el.dataset.value;
    if (el.dataset.multi) d[g] = d[g].includes(v) ? d[g].filter((x) => x !== v) : [...d[g], v];
    else d[g] = v;
    refresh();
  },
  'pf:catchup': (el) => {
    ui.pfDraft.catchUp = el.value || null;
  },
  'pf:next': () => {
    ui.pfStep = Math.min(STEPS - 1, (ui.pfStep || 0) + 1);
    refresh();
  },
  'pf:back': () => {
    ui.pfStep = Math.max(0, (ui.pfStep || 0) - 1);
    refresh();
  },
  'pf:skip': () => {
    // Passer garde les réglages par défaut, mais ne redemande plus à chaque ouverture.
    update((s) => {
      s.profile = { ...profileOf(s), done: true };
    });
    closeLayer();
    toast('Tu pourras remplir ton profil plus tard dans Réglages.');
  },
  'pf:save': () => {
    const d = ui.pfDraft;
    update((s) => {
      const keep = profileOf(s);
      s.profile = { ...keep, ...d, missions: keep.missions, lastBilan: keep.lastBilan, done: true };
      applyProfile(s);
    });
    ui.pfDraft = null;
    closeLayer();
    toast('Profil enregistré : Carnet s’adapte à toi.');
  },
  'mission:go': (el) => {
    const s = getState();
    const m = missionsOfDay(s, { bankLoaded: ui.bank.loaded }).find((x) => x.id === el.dataset.id);
    if (!m) return refresh();
    if (m.projectId) {
      if (findProject(s, m.projectId)) openLayer({ type: 'project', id: m.projectId, wide: true });
      return;
    }
    if (m.type === 'focus') {
      startPomodoro(m.subjectId);
      return;
    }
    if (m.href) location.hash = m.href;
  },
  'mission:done': (el) => {
    saveMission(el.dataset.id, true);
    const left = missionsOfDay(getState(), { bankLoaded: ui.bank.loaded }).filter((m) => !missionProgress(getState(), m).done).length;
    toast(left ? 'Mission faite. Plus qu’une !' : 'Missions accomplies. À demain !');
  },
  'week:open': () => openLayer({ type: 'week' }),
  'week:shift': (el) => {
    const ref = (ui.layer?.ref || Date.now()) + Number(el.dataset.delta) * D.DAY;
    openLayer({ type: 'week', ref: ref >= D.startOfWeek(new Date()).getTime() ? null : ref });
  },
  'today:more': () => {
    ui.todayMore = !ui.todayMore;
    refresh();
  },
});

export { isBeginner };
