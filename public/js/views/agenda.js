// Page « Agenda » : semaine de cours (SAND) + échéances et partiels.
import { html, icon, emptyState } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { visibleProjects, activeSubjects, findSubject, EXAM_RE, eventParts } from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import { toast } from '../ui.js';
import * as D from '../dates.js';

export const title = 'Agenda';
const HOUR = 52;

function layoutDay(events) {
  const sorted = events.slice().sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let cluster = [];
  let clusterEnd = 0;
  const close = () => {
    const cols = [];
    for (const ev of cluster) {
      let c = cols.findIndex((end) => end <= ev.s);
      if (c < 0) {
        c = cols.length;
        cols.push(0);
      }
      cols[c] = ev.e;
      ev.col = c;
    }
    for (const ev of cluster) ev.cols = cols.length;
    out.push(...cluster);
    cluster = [];
  };
  for (const ev of sorted) {
    if (cluster.length && ev.s >= clusterEnd) close();
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.e);
  }
  if (cluster.length) close();
  return out;
}

function allDayItems(s, day) {
  const key = D.dayKey(day);
  const items = [];
  for (const sub of activeSubjects(s)) {
    if (sub.examDate === key) items.push(html`<button class="chip chip-inv" data-action="subject:open" data-id="${sub.id}">${sub.kind === 'perso' ? 'Fin' : 'Partiel'} · ${sub.name}</button>`);
  }
  for (const p of visibleProjects(s)) {
    if (p.due && D.dayKey(new Date(p.due)) === key) {
      items.push(html`<button class="chip ${p.status === 'done' ? 'chip-done' : ''}" data-action="project:open" data-id="${p.id}" title="${p.title}">${D.time(p.due)} · ${p.title}</button>`);
    }
  }
  for (const e of s.moodle.events || []) {
    if (e.module === 'assign' || D.dayKey(new Date(e.time)) !== key) continue;
    if (e.courseId && s.courses[e.courseId]?.tracked === false) continue;
    items.push(html`<a class="chip" href="${e.url || '#'}" target="_blank" rel="noopener" title="${e.name}">${D.time(e.time)} · ${e.name}</a>`);
  }
  for (const e of ui.calendar.events) {
    if (e.allDay && e.start <= key && (e.end > key || e.end === e.start && e.start === key)) {
      items.push(html`<button class="chip" data-action="agenda:event" data-id="${e.id}">${e.title}</button>`);
    }
  }
  return items;
}

export function render() {
  const s = getState();
  const cal = ui.calendar;
  const today = D.startOfDay();
  const monday = D.addDays(D.startOfWeek(today), ui.agendaOffset * 7);
  const weekEnd = D.addDays(monday, 7);
  let days = Array.from({ length: 7 }, (_, i) => D.addDays(monday, i));

  const timed = cal.events
    .filter((e) => !e.allDay)
    .map((e) => ({ ev: e, s: +new Date(e.start), e: +new Date(e.end) }))
    .filter((x) => x.s < +weekEnd && x.e > +monday);

  const hasWeekend = [5, 6].some((i) => timed.some((x) => D.sameDay(x.s, days[i])) || allDayItems(s, days[i]).length);
  if (!hasWeekend) days = days.slice(0, 5);

  let minH = 8;
  let maxH = 19;
  for (const x of timed) {
    const st = new Date(x.s);
    const en = new Date(x.e);
    minH = Math.min(minH, st.getHours());
    maxH = Math.max(maxH, en.getHours() + (en.getMinutes() ? 1 : 0));
  }
  maxH = Math.min(24, Math.max(maxH, minH + 1));
  const hours = Array.from({ length: maxH - minH }, (_, i) => minH + i);
  const now = new Date();

  const label = `${D.F.long.format(days[0])} – ${D.F.long.format(days[days.length - 1])} ${days[days.length - 1].getFullYear()}`;

  const head = html`<header class="page-head">
    <div><p class="eyebrow">${D.capitalize(label)}</p><h1>Agenda</h1></div>
    <div class="head-actions">
      <button class="icon-btn bordered" data-action="agenda:prev" title="Semaine précédente">${icon('chevL', 15)}</button>
      <button class="btn btn-secondary btn-sm" data-action="agenda:today" ${ui.agendaOffset === 0 ? 'disabled' : ''}>Cette semaine</button>
      <button class="icon-btn bordered" data-action="agenda:next" title="Semaine suivante">${icon('chevR', 15)}</button>
      ${s.settings.icalUrl ? html`<button class="icon-btn ${cal.loading ? 'spin' : ''}" data-action="sync:calendar" title="Actualiser l'emploi du temps">${icon('refresh', 15)}</button>` : ''}
    </div>
  </header>`;

  const notice = !s.settings.icalUrl
    ? html`<div class="notice">${icon('calendar')}<div><strong>Ton emploi du temps n'est pas encore relié.</strong> Ajoute le lien iCal de SAND dans les réglages pour voir tes cours ici. Les échéances et partiels s'affichent déjà.</div><button class="btn btn-secondary btn-sm" data-action="go" data-to="settings" style="margin-left:auto">Configurer</button></div>`
    : '';

  const grid = html`<div class="week"><div class="week-scroll"><div class="week-grid" style="--cols:${days.length}">
    <div class="wk-corner"></div>
    ${days.map(
      (d) => html`<div class="wk-day ${D.sameDay(d, today) ? 'is-today' : ''}"><span>${D.F.weekdayShort.format(d)}</span><strong>${d.getDate()}</strong></div>`,
    )}
    <div class="wk-gutter-label">Jour</div>
    ${days.map((d) => html`<div class="wk-allday">${allDayItems(s, d)}</div>`)}
    <div class="wk-hours">${hours.map((h) => html`<div class="wk-hour"><span>${String(h).padStart(2, '0')}:00</span></div>`)}</div>
    ${days.map((d) => {
      const evs = layoutDay(timed.filter((x) => D.sameDay(x.s, d)));
      const isToday = D.sameDay(d, today);
      const nowTop = (now.getHours() * 60 + now.getMinutes() - minH * 60) * (HOUR / 60);
      return html`<div class="wk-col ${isToday ? 'is-today' : ''}" style="height:${hours.length * HOUR}px">
        ${evs.map((x) => {
          const st = new Date(x.s);
          const startMin = st.getHours() * 60 + st.getMinutes();
          const top = (startMin - minH * 60) * (HOUR / 60);
          const height = Math.max(22, ((x.e - x.s) / 60000) * (HOUR / 60) - 2);
          const w = 100 / x.cols;
          const exam = EXAM_RE.test(x.ev.title);
          return html`<button class="ev ${exam ? 'ev-exam' : ''} ${x.ev.cancelled ? 'ev-cancelled' : ''}" data-action="agenda:event" data-id="${x.ev.id}"
            style="top:${top + 1}px;height:${height}px;left:calc(${(x.col * w).toFixed(3)}% + 3px);width:calc(${w.toFixed(3)}% - 6px)">
            <span class="ev-title">${eventParts(x.ev.title).title}</span>
            ${height > 34 ? html`<span class="ev-meta">${D.time(x.s)} – ${D.time(x.e)}</span>` : ''}
            ${height > 56 && x.ev.location ? html`<span class="ev-meta">${x.ev.location}</span>` : ''}
            ${height > 74 && eventParts(x.ev.title).teacher ? html`<span class="ev-meta">${eventParts(x.ev.title).teacher}</span>` : ''}
          </button>`;
        })}
        ${isToday && nowTop >= 0 && nowTop <= hours.length * HOUR ? html`<div class="now-line" style="top:${nowTop}px"></div>` : ''}
      </div>`;
    })}
  </div></div></div>`;

  const status = s.settings.icalUrl
    ? html`<p class="agenda-status">${cal.error ? html`${icon('alert', 13)} ${cal.error}` : cal.fetchedAt ? `Emploi du temps mis à jour ${D.timeAgo(cal.fetchedAt)}` : cal.loading ? 'Chargement…' : ''}</p>`
    : '';

  const weekHasNothing = !timed.length && days.every((d) => !allDayItems(s, d).length);
  return html`${head}${notice}${grid}${status}${weekHasNothing && s.settings.icalUrl && !cal.loading ? html`<p class="agenda-status">Aucun cours cette semaine.</p>` : ''}`;
}

registerLayer('event', (L) => {
  const s = getState();
  const e = ui.calendar.events.find((x) => x.id === L.id);
  if (!e) return null;
  const subjects = activeSubjects(s);
  const linked = subjects.find((x) => x.examUid === e.id);
  const st = new Date(e.start);
  const words = e.title.toLowerCase();
  const guess = subjects.find((x) => x.name.toLowerCase().split(/[\s\-_:]+/).some((w) => w.length > 3 && words.includes(w)));
  return html`<div class="drawer">
    <div class="drawer-head"><span class="kicker">${icon('calendar', 13)} Emploi du temps</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <h2 class="title-input" style="cursor:default">${eventParts(e.title).title}</h2>
      <div class="event-meta">
        ${eventParts(e.title).teacher ? html`<div>${icon('book', 15)} ${eventParts(e.title).teacher}</div>` : ''}
        <div>${icon('clock', 15)} ${e.allDay ? D.capitalize(D.F.fullYear.format(D.parseDay(e.start))) : html`${D.capitalize(D.F.full.format(st))} · ${D.time(e.start)} – ${D.time(e.end)}`}</div>
        ${e.location ? html`<div>${icon('pin', 15)} ${e.location}</div>` : ''}
        ${e.cancelled ? html`<div>${icon('alert', 15)} Cours annulé</div>` : ''}
      </div>
      ${e.description ? html`<div class="prose" style="max-height:none;margin-bottom:20px">${e.description}</div>` : ''}
      <section class="drawer-section">
        <div class="section-head"><h3>C'est un partiel ?</h3></div>
        ${linked
          ? html`<p class="muted">Enregistré comme partiel de <strong>${linked.name}</strong>.</p>`
          : subjects.length
            ? html`<div class="input-row">
                <select class="select input-sm" id="event-subject" style="flex:1">${subjects.map((x) => html`<option value="${x.id}" ${guess && guess.id === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
                <button class="btn btn-primary btn-sm" data-action="agenda:mark-exam" data-id="${e.id}">Définir comme partiel</button>
              </div>`
            : html`<p class="muted">Ajoute d'abord tes matières dans Révisions.</p>`}
      </section>
    </div>
  </div>`;
});

export function linkExam(subjectId, ev) {
  update((s) => {
    const sub = findSubject(s, subjectId);
    if (!sub) return;
    const st = new Date(ev.allDay ? D.parseDay(ev.start) : ev.start);
    sub.examDate = D.dayKey(st);
    sub.examTime = ev.allDay ? null : D.time(st);
    sub.examUid = ev.id;
  });
}

on({
  'agenda:prev': () => {
    ui.agendaOffset--;
    refresh();
  },
  'agenda:next': () => {
    ui.agendaOffset++;
    refresh();
  },
  'agenda:today': () => {
    ui.agendaOffset = 0;
    refresh();
  },
  'agenda:event': (el) => openLayer({ type: 'event', id: el.dataset.id }),
  'agenda:mark-exam': (el) => {
    const ev = ui.calendar.events.find((x) => x.id === el.dataset.id);
    const subjectId = document.getElementById('event-subject')?.value;
    if (!ev || !subjectId) return;
    linkExam(subjectId, ev);
    closeLayer();
    toast(`Partiel enregistré · ${findSubject(getState(), subjectId)?.name}`);
  },
});
