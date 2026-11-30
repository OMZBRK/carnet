// Page « Agenda » : semaine de cours (SAND) + échéances et partiels.
import { html, icon, emptyState } from '../ui.js';
import { getState, ui, update, refresh } from '../store.js';
import { visibleProjects, activeSubjects, findSubject, EXAM_RE, eventParts, subjectForCourse } from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import { toast } from '../ui.js';
import * as D from '../dates.js';

export const title = 'Agenda';
const HOUR = 52;

// ---------------------------------------------------------------- lecture des cours SAND

// SAND (PRONOTE) ne fournit pas de STATUS : l'annulation et le rattrapage sont écrits dans le titre
// (« Annulation : … », « Rattrapage (Annulation du lun. 28/09 18h15) : … »), la matière dans la description.
const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const OFF_RE = /^(f[ée]ri[ée]|vacances|pont|fermeture)\b/i;
const field = (desc, re) => (String(desc || '').match(re)?.[1] || '').trim();

function cleanTitle(t) {
  return String(t || '')
    .replace(/^Annulation\s*:\s*/i, '')
    .replace(/^Rattrapage le [^-]+-\s*/i, '')
    .replace(/^Rattrapage\s*\([^)]*\)\s*:\s*/i, '')
    .trim();
}

function matchSubject(subjects, name) {
  const n = norm(name);
  if (!n) return null;
  const two = (x) => x.split(' ').slice(0, 2).join(' ');
  return (
    subjects.find((x) => norm(x.name).startsWith(n) || n.startsWith(norm(x.name))) ||
    subjects.find((x) => n.split(' ').length > 1 && two(norm(x.name)) === two(n)) ||
    null
  );
}

const infoCache = new WeakMap();
export function eventInfo(s, ev) {
  const hit = infoCache.get(ev);
  if (hit && hit.subjects === s.subjects) return hit.info;
  const title = ev.title || '';
  const desc = ev.description || '';
  const parts = eventParts(cleanTitle(title));
  const matiere = field(desc, /^Mati[èe]re\s*:\s*(.+)$/m) || parts.title;
  const sub = matchSubject(s.subjects.filter((x) => !x.archived), matiere);
  const moved = title.match(/^Rattrapage\s*\(Annulation du ([^)]+)\)/i);
  const teams = desc.match(/https:\/\/teams\.microsoft\.com\/[^\s"<]+/)?.[0] || null;
  const location = ev.location || field(desc, /^Salles?\s*:\s*(.+)$/m);
  const info = {
    sub,
    key: sub ? sub.id : `x:${norm(matiere)}`,
    name: sub ? eventParts(sub.name).title : matiere,
    fullName: sub ? sub.name : matiere,
    teacher: field(desc, /^Enseignants?\s*:\s*(.+)$/m) || parts.teacher,
    location,
    cancelled: !!ev.cancelled || /^Annulation\s*:/i.test(title),
    makeup: moved ? moved[1] : /^(Annulation\s*:\s*)?Rattrapage\b/i.test(title) ? true : null,
    exam: EXAM_RE.test(cleanTitle(title)) || EXAM_RE.test(matiere),
    online: /en ligne|distanciel|teams/i.test(location) || !!teams,
    amphi: /amphi/i.test(location),
    off: OFF_RE.test(title),
    teams,
  };
  infoCache.set(ev, { subjects: s.subjects, info });
  return info;
}

// Couleur stable par matière. Deux matières qui ont cours la même semaine ne partagent jamais
// une couleur (coloration gloutonne : matières de Révisions d'abord, puis les autres intitulés SAND).
const PALETTE = 12;
let colorCache = { events: null, subjects: null, map: null };
function colorMap(s) {
  if (colorCache.events === ui.calendar.events && colorCache.subjects === s.subjects) return colorCache.map;
  const order = activeSubjects(s).map((x) => x.id);
  const extra = new Set();
  const neighbours = new Map();
  const weeks = new Map();
  for (const ev of ui.calendar.events) {
    const inf = eventInfo(s, ev);
    if (inf.off) continue;
    if (!order.includes(inf.key)) extra.add(inf.key);
    const wk = D.dayKey(D.startOfWeek(ev.allDay ? D.parseDay(ev.start) : new Date(ev.start)));
    if (!weeks.has(wk)) weeks.set(wk, new Set());
    weeks.get(wk).add(inf.key);
  }
  for (const keys of weeks.values()) {
    for (const k of keys) {
      if (!neighbours.has(k)) neighbours.set(k, new Set());
      for (const o of keys) if (o !== k) neighbours.get(k).add(o);
    }
  }
  const map = new Map();
  for (const key of [...order, ...[...extra].sort()]) {
    const used = new Set([...(neighbours.get(key) || [])].map((k) => map.get(k)).filter((c) => c != null));
    let c = 0;
    while (used.has(c) && c < PALETTE) c++;
    map.set(key, c < PALETTE ? c : map.size % PALETTE);
  }
  colorCache = { events: ui.calendar.events, subjects: s.subjects, map };
  return map;
}
const colorVar = (colors, key) => (colors.has(key) ? `--sc: var(--subj-${colors.get(key)})` : '');

function eventDescription(desc) {
  return String(desc || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(Mati[èe]re|Enseignants?|TD|Salles?|Annulation|Rattrapage)\b/i.test(l) && !/^Sans titre$/i.test(l) && !/^https?:\/\//.test(l))
    .join('\n');
}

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

const allDayOn = (e, key) => e.allDay && e.start <= key && (e.end > key || (e.end === e.start && e.start === key));

// Jour férié ou vacances (événement « toute la journée » de SAND).
function dayOff(s, day) {
  const key = D.dayKey(day);
  return ui.calendar.events.find((e) => allDayOn(e, key) && eventInfo(s, e).off) || null;
}

function allDayItems(s, day, colors = new Map()) {
  const key = D.dayKey(day);
  const items = [];
  const subColor = (sub) => (sub ? colorVar(colors, sub.id) : '');
  for (const sub of activeSubjects(s)) {
    if (sub.examDate === key) {
      items.push(html`<button class="chip chip-inv chip-subj" style="${subColor(sub)}" data-action="subject:open" data-id="${sub.id}">${sub.kind === 'perso' ? 'Fin' : 'Partiel'} · ${sub.name}</button>`);
    }
  }
  for (const p of visibleProjects(s)) {
    if (p.due && D.dayKey(new Date(p.due)) === key) {
      const sub = (p.subjectId && findSubject(s, p.subjectId)) || (p.courseId && subjectForCourse(s, p.courseId));
      items.push(html`<button class="chip chip-subj ${p.status === 'done' ? 'chip-done' : ''}" style="${subColor(sub)}" data-action="project:open" data-id="${p.id}" title="${p.title}">${D.time(p.due)} · ${p.title}</button>`);
    }
  }
  for (const e of s.moodle.events || []) {
    if (e.module === 'assign' || D.dayKey(new Date(e.time)) !== key) continue;
    if (e.courseId && s.courses[e.courseId]?.tracked === false) continue;
    const sub = e.courseId && subjectForCourse(s, e.courseId);
    items.push(html`<a class="chip chip-subj" style="${subColor(sub)}" href="${e.url || '#'}" target="_blank" rel="noopener" title="${e.name}">${D.time(e.time)} · ${e.name}</a>`);
  }
  for (const e of ui.calendar.events) {
    if (!allDayOn(e, key)) continue;
    const inf = eventInfo(s, e);
    items.push(html`<button class="chip ${inf.off ? 'chip-off' : 'chip-subj'}" style="${inf.off ? '' : colorVar(colors, inf.key)}" data-action="agenda:event" data-id="${e.id}">${cleanTitle(e.title)}</button>`);
  }
  return items;
}

function evTags(inf, compact = false) {
  const tags = [];
  if (inf.cancelled) tags.push('Annulé');
  else if (inf.makeup) tags.push('Rattrapage');
  if (inf.exam) tags.push('Examen');
  if (inf.online) tags.push('En ligne');
  else if (inf.amphi && !compact) tags.push('Amphi');
  return tags;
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

  const colors = colorMap(s);
  for (const x of timed) x.inf = eventInfo(s, x.ev);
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

  // Légende : les matières de la semaine (clic = mettre une matière en avant) et le bilan des annulations.
  const visible = timed.filter((x) => days.some((d) => D.sameDay(x.s, d)));
  const seen = new Map();
  for (const x of visible) if (!x.inf.off && !seen.has(x.inf.key)) seen.set(x.inf.key, x.inf);
  const nCancel = visible.filter((x) => x.inf.cancelled).length;
  const nMakeup = visible.filter((x) => !x.inf.cancelled && x.inf.makeup).length;
  const nExam = visible.filter((x) => !x.inf.cancelled && x.inf.exam).length;
  const focus = ui.agendaFocus && seen.has(ui.agendaFocus) ? ui.agendaFocus : null;
  const summary = [
    `${visible.length - nCancel} cours`,
    nCancel ? `${nCancel} annulé${nCancel > 1 ? 's' : ''}` : '',
    nMakeup ? `${nMakeup} rattrapage${nMakeup > 1 ? 's' : ''}` : '',
    nExam ? `${nExam} examen${nExam > 1 ? 's' : ''}` : '',
  ].filter(Boolean);
  const legend = seen.size
    ? html`<div class="ag-legend">
        <div class="ag-legend-items">
          ${[...seen].sort((a, b) => a[1].name.localeCompare(b[1].name, 'fr')).map(
            ([key, inf]) => html`<button class="ag-key ${focus === key ? 'on' : ''} ${focus && focus !== key ? 'dim' : ''}" style="${colorVar(colors, key)}" data-action="agenda:focus" data-key="${key}" title="${inf.fullName}"><i></i>${inf.name}</button>`,
          )}
        </div>
        <p class="ag-summary">${summary.join(' · ')}</p>
      </div>`
    : '';

  const grid = html`<div class="week"><div class="week-scroll"><div class="week-grid" style="--cols:${days.length}">
    <div class="wk-corner"></div>
    ${days.map(
      (d) => html`<div class="wk-day ${D.sameDay(d, today) ? 'is-today' : ''}"><span>${D.F.weekdayShort.format(d)}</span><strong>${d.getDate()}</strong></div>`,
    )}
    <div class="wk-gutter-label">Jour</div>
    ${days.map((d) => html`<div class="wk-allday">${allDayItems(s, d, colors)}</div>`)}
    <div class="wk-hours">${hours.map((h) => html`<div class="wk-hour"><span>${String(h).padStart(2, '0')}:00</span></div>`)}</div>
    ${days.map((d) => {
      const evs = layoutDay(timed.filter((x) => D.sameDay(x.s, d)));
      const isToday = D.sameDay(d, today);
      const nowTop = (now.getHours() * 60 + now.getMinutes() - minH * 60) * (HOUR / 60);
      const off = dayOff(s, d);
      return html`<div class="wk-col ${isToday ? 'is-today' : ''} ${off ? 'is-off' : ''}" style="height:${hours.length * HOUR}px">
        ${off && !evs.length ? html`<div class="wk-off-label">${cleanTitle(off.title)}</div>` : ''}
        ${evs.map((x) => {
          const st = new Date(x.s);
          const startMin = st.getHours() * 60 + st.getMinutes();
          const top = (startMin - minH * 60) * (HOUR / 60);
          const height = Math.max(22, ((x.e - x.s) / 60000) * (HOUR / 60) - 2);
          const w = 100 / x.cols;
          const inf = x.inf;
          const tags = evTags(inf, true);
          const cls = [
            'ev',
            inf.off ? '' : 'ev-subj',
            inf.exam && !inf.cancelled ? 'ev-exam' : '',
            inf.cancelled ? 'ev-cancelled' : '',
            inf.makeup && !inf.cancelled ? 'ev-makeup' : '',
            focus && focus !== inf.key ? 'ev-dim' : '',
          ].filter(Boolean).join(' ');
          const label = [inf.fullName, tags.join(', '), `${D.time(x.s)} – ${D.time(x.e)}`, inf.location].filter(Boolean).join(' · ');
          return html`<button class="${cls}" data-action="agenda:event" data-id="${x.ev.id}" title="${label}"
            style="${colorVar(colors, inf.key)};top:${top + 1}px;height:${height}px;left:calc(${(x.col * w).toFixed(3)}% + 3px);width:calc(${w.toFixed(3)}% - 6px)">
            <span class="ev-title">${inf.cancelled && height <= 34 ? 'Annulé · ' : ''}${inf.name}</span>
            ${height > 34
              ? html`<span class="ev-line"><span class="ev-meta">${D.time(x.s)} – ${D.time(x.e)}</span>${tags.map((t) => html`<em class="ev-tag ${t === 'Annulé' ? 'is-cancel' : t === 'Examen' ? 'is-exam' : ''}">${t}</em>`)}</span>`
              : ''}
            ${height > 60 && inf.location ? html`<span class="ev-meta">${inf.location}</span>` : ''}
            ${height > 80 && inf.teacher ? html`<span class="ev-meta">${inf.teacher}</span>` : ''}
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
  return html`${head}${notice}${legend}${grid}${status}${weekHasNothing && s.settings.icalUrl && !cal.loading ? html`<p class="agenda-status">Aucun cours cette semaine.</p>` : ''}`;
}

registerLayer('event', (L) => {
  const s = getState();
  const e = ui.calendar.events.find((x) => x.id === L.id);
  if (!e) return null;
  const inf = eventInfo(s, e);
  const colors = colorMap(s);
  const subjects = activeSubjects(s);
  const linked = subjects.find((x) => x.examUid === e.id);
  const st = new Date(e.start);
  const guess = inf.sub || null;
  const desc = eventDescription(e.description);
  const tags = evTags(inf);
  return html`<div class="drawer">
    <div class="drawer-head"><span class="kicker ag-kicker" style="${colorVar(colors, inf.key)}">${inf.off ? icon('calendar', 13) : html`<i class="ag-dot"></i>`} ${inf.off ? 'Emploi du temps' : inf.fullName}</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <h2 class="title-input ${inf.cancelled ? 'ag-struck' : ''}" style="cursor:default">${inf.off ? cleanTitle(e.title) : inf.name}</h2>
      ${tags.length ? html`<div class="ag-drawer-tags">${tags.map((t) => html`<em class="ev-tag ${t === 'Annulé' ? 'is-cancel' : t === 'Examen' ? 'is-exam' : ''}">${t}</em>`)}</div>` : ''}
      ${inf.cancelled ? html`<div class="notice ag-notice">${icon('alert')}<div><strong>Ce cours est annulé.</strong> Tu n'as pas besoin de venir.</div></div>` : ''}
      ${typeof inf.makeup === 'string' ? html`<div class="notice ag-notice">${icon('refresh')}<div><strong>Cours de rattrapage.</strong> Il remplace le cours annulé du ${inf.makeup}.</div></div>` : ''}
      <div class="event-meta">
        <div>${icon('clock', 15)} ${e.allDay ? D.capitalize(D.F.fullYear.format(D.parseDay(e.start))) : html`${D.capitalize(D.F.full.format(st))} · ${D.time(e.start)} – ${D.time(e.end)}`}</div>
        ${inf.teacher ? html`<div>${icon('book', 15)} ${inf.teacher}</div>` : ''}
        ${inf.location ? html`<div>${icon('pin', 15)} ${inf.location}</div>` : ''}
        ${inf.teams ? html`<div>${icon('external', 15)} <a href="${inf.teams}" target="_blank" rel="noopener">Rejoindre la réunion Teams</a></div>` : ''}
      </div>
      ${desc ? html`<div class="prose" style="max-height:none;margin-bottom:20px;white-space:pre-line">${desc}</div>` : ''}
      ${inf.sub ? html`<button class="btn btn-secondary btn-sm" style="margin-bottom:20px" data-action="subject:open" data-id="${inf.sub.id}">${icon('book', 14)} Réviser ${inf.name}</button>` : ''}
      ${inf.off
        ? ''
        : html`<section class="drawer-section">
        <div class="section-head"><h3>C'est un partiel ?</h3></div>
        ${linked
          ? html`<p class="muted">Enregistré comme partiel de <strong>${linked.name}</strong>.</p>`
          : subjects.length
            ? html`<div class="input-row">
                <select class="select input-sm" id="event-subject" style="flex:1">${subjects.map((x) => html`<option value="${x.id}" ${guess && guess.id === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
                <button class="btn btn-primary btn-sm" data-action="agenda:mark-exam" data-id="${e.id}">Définir comme partiel</button>
              </div>`
            : html`<p class="muted">Ajoute d'abord tes matières dans Révisions.</p>`}
      </section>`}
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
  'agenda:focus': (el) => {
    ui.agendaFocus = ui.agendaFocus === el.dataset.key ? null : el.dataset.key;
    refresh();
  },
  'agenda:mark-exam': (el) => {
    const ev = ui.calendar.events.find((x) => x.id === el.dataset.id);
    const subjectId = document.getElementById('event-subject')?.value;
    if (!ev || !subjectId) return;
    linkExam(subjectId, ev);
    closeLayer();
    toast(`Partiel enregistré · ${findSubject(getState(), subjectId)?.name}`);
  },
});
