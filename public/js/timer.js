// Minuteur de travail (barre latérale) : session simple ou Pomodoro (25 / 5, pause longue toutes les 4).
// Survit au rechargement de la page.
import { html, icon, toast } from './ui.js';
import { getState, update, refresh, uid } from './store.js';
import { activeSubjects, findSubject } from './model.js';
import { on } from './actions.js';

const KEY = 'carnet.timer';
export const POMO = { work: 25, short: 5, long: 15, every: 4 };
const PHASE_LABEL = { work: 'Concentration', short: 'Pause courte', long: 'Pause longue' };
const BLANK = { active: false, running: false, subjectId: '', duration: 45, elapsed: 0, startedAt: 0, mode: 'session', phase: 'work', round: 0 };

let t = read();

function read() {
  try {
    return { ...BLANK, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...BLANK };
  }
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* stockage indisponible */
  }
}

const elapsedMs = () => t.elapsed + (t.running ? Date.now() - t.startedAt : 0);
const isPomo = () => t.mode === 'pomodoro';
const onBreak = () => isPomo() && t.phase !== 'work';

function display() {
  const ms = elapsedMs();
  const sec = t.duration ? Math.max(0, Math.ceil((t.duration * 60000 - ms) / 1000)) : Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const timerActive = () => t.active;
export const timerState = () => ({ ...t, display: display() });

// Pomodoros terminés aujourd'hui (enregistrés dans le suivi du temps de travail).
export function pomodorosToday(s) {
  const since = new Date().setHours(0, 0, 0, 0);
  return s.focus.filter((f) => f.method === 'pomodoro' && f.start >= since).length;
}

function dots() {
  const done = t.phase === 'long' ? POMO.every : t.round % POMO.every;
  return html`<span class="pomo-dots" title="${t.round} pomodoro${t.round > 1 ? 's' : ''} dans cette série">${Array.from(
    { length: POMO.every },
    (_, i) => html`<i class="${i < done ? 'on' : ''}"></i>`,
  )}</span>`;
}

export function renderTimer() {
  const s = getState();
  const subjects = activeSubjects(s);
  if (!t.active) {
    const pomo = isPomo();
    return html`<div class="timer">
      <div class="timer-label">${pomo ? `Pomodoro · ${POMO.work} / ${POMO.short} min` : 'Session de travail'}</div>
      <select class="select input-sm" data-change="timer:subject" aria-label="Matière">
        <option value="">Session libre</option>
        ${subjects.map((x) => html`<option value="${x.id}" ${x.id === t.subjectId ? 'selected' : ''}>${x.name}</option>`)}
      </select>
      <div class="chips">
        <button type="button" class="${pomo ? 'on' : ''}" data-action="timer:pomodoro" title="Pomodoro : ${POMO.work} min de travail, ${POMO.short} min de pause, pause longue toutes les ${POMO.every}">Pomo</button>
        ${[25, 45, 60, 0].map(
          (d) => html`<button type="button" class="${!pomo && t.duration === d ? 'on' : ''}" data-action="timer:duration" data-value="${d}" title="${d ? `${d} minutes` : 'Chronomètre libre'}">${d ? d : '∞'}</button>`,
        )}
      </div>
      <button class="btn btn-primary btn-sm btn-block" data-action="timer:start">${icon('play', 12)} Démarrer</button>
    </div>`;
  }
  const sub = findSubject(s, t.subjectId);
  const pct = t.duration ? Math.min(100, elapsedMs() / (t.duration * 600)) : 0;
  const waiting = !t.running && t.elapsed === 0;
  const toggleLabel = waiting ? (onBreak() ? 'Commencer la pause' : 'Lancer') : t.running ? 'Pause' : 'Reprendre';
  return html`<div class="timer ${t.running ? '' : 'is-paused'} ${onBreak() ? 'is-break' : ''}">
    <div class="timer-label">${sub ? sub.name : 'Session libre'}${t.duration ? '' : ' · chrono'}</div>
    ${isPomo() ? html`<div class="pomo-phase"><span>${PHASE_LABEL[t.phase]}</span>${dots()}</div>` : ''}
    <div class="timer-display" data-timer-display>${display()}</div>
    ${t.duration ? html`<div class="bar"><span data-timer-bar style="width:${pct.toFixed(1)}%"></span></div>` : ''}
    <div class="timer-actions">
      <button class="btn btn-secondary btn-sm" data-action="timer:toggle">${t.running ? icon('pause', 12) : icon('play', 12)} ${toggleLabel}</button>
      ${isPomo() ? html`<button class="btn btn-ghost btn-sm" data-action="timer:skip" title="Passer à la phase suivante">Passer</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-action="timer:stop">Terminer</button>
    </div>
  </div>`;
}

export function tick() {
  if (!t.active) return;
  const el = document.querySelector('[data-timer-display]');
  if (el) el.textContent = display();
  const bar = document.querySelector('[data-timer-bar]');
  if (bar && t.duration) bar.style.width = `${Math.min(100, elapsedMs() / (t.duration * 600)).toFixed(1)}%`;
  document.title = `${onBreak() ? 'Pause · ' : ''}${display()} · Carnet`;
  if (t.running && t.duration && elapsedMs() >= t.duration * 60000) finish(true);
}

export function initTimer() {
  setInterval(tick, 1000);
}

export function startTimerFor(subjectId) {
  if (t.active && t.running) {
    toast('Une session est déjà en cours.');
    return;
  }
  t = { ...t, mode: 'session', subjectId: subjectId || '', duration: getState().settings.sessionMinutes || 45 };
  start();
}

export function startPomodoro(subjectId) {
  if (t.active && t.running) {
    toast('Une session est déjà en cours : regarde la barre latérale.');
    return;
  }
  t = { ...t, mode: 'pomodoro', subjectId: subjectId ?? t.subjectId ?? '' };
  start();
  toast(`Pomodoro lancé : ${POMO.work} min de concentration`);
}

function askNotifications() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}

function start() {
  askNotifications();
  const pomo = isPomo();
  t = { ...t, active: true, running: true, elapsed: 0, startedAt: Date.now(), phase: 'work', round: pomo ? 0 : t.round, duration: pomo ? POMO.work : t.duration };
  save();
  refresh();
}

function chime(soft = false) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    (soft ? [880, 660] : [660, 880, 1320]).forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const at = ctx.currentTime + i * 0.16;
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.1, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.65);
    });
  } catch {
    /* audio indisponible */
  }
}

function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    new Notification(title, { body, icon: '/favicon.svg', silent: true });
  } catch {
    /* notifications indisponibles */
  }
}

function logWork(ms, method) {
  const cap = t.duration || 240;
  const minutes = Math.min(cap, Math.round(ms / 60000));
  if (minutes >= 1) {
    const entry = { id: uid(), subjectId: t.subjectId || null, start: Date.now() - ms, minutes };
    if (method) entry.method = method;
    update((s) => s.focus.push(entry));
  }
  return minutes;
}

// Pomodoro : passe à la phase suivante. Après le travail, la pause démarre seule ;
// après la pause, le pomodoro suivant attend que tu le lances.
function nextPhase({ natural, skipped = false }) {
  const ms = elapsedMs();
  if (t.phase === 'work') {
    const full = natural || ms >= (POMO.work - 1) * 60000;
    if (full) logWork(ms, 'pomodoro');
    else if (ms >= 60000) logWork(ms);
    const round = full ? t.round + 1 : t.round;
    const phase = full && round % POMO.every === 0 ? 'long' : 'short';
    t = { ...t, round, phase, duration: POMO[phase], elapsed: 0, running: true, startedAt: Date.now() };
    if (natural) {
      chime();
      const msg = `${round} pomodoro${round > 1 ? 's' : ''} fait${round > 1 ? 's' : ''}. Pause de ${POMO[phase]} min : lève-toi, bois de l'eau.`;
      notify('Pomodoro terminé', msg);
      toast(`Pomodoro terminé · pause de ${POMO[phase]} min`);
    } else if (skipped) toast(full ? `Pause de ${POMO[phase]} min` : 'Pomodoro passé (non compté)');
  } else {
    t = { ...t, phase: 'work', duration: POMO.work, elapsed: 0, running: false, startedAt: 0 };
    if (natural) {
      chime(true);
      notify('Pause terminée', 'Lance le pomodoro suivant quand tu es prêt.');
      toast('Pause terminée · lance le pomodoro suivant');
    }
  }
  save();
  refresh();
}

function finish(natural) {
  if (isPomo() && natural) return nextPhase({ natural: true });
  const ms = elapsedMs();
  let minutes = 0;
  if (!onBreak()) minutes = logWork(ms, isPomo() && ms >= (POMO.work - 1) * 60000 ? 'pomodoro' : undefined);
  const rounds = t.round;
  const wasPomo = isPomo();
  t = { ...t, active: false, running: false, elapsed: 0, startedAt: 0, phase: 'work', round: 0 };
  save();
  document.title = 'Carnet';
  if (natural) {
    chime();
    notify('Session terminée', `${minutes} min de travail enregistrées. Fais une pause.`);
    toast(`Session terminée · ${minutes} min enregistrées`);
  } else if (wasPomo && (rounds || minutes)) {
    toast(`Série terminée · ${rounds} pomodoro${rounds > 1 ? 's' : ''}${minutes ? ` + ${minutes} min` : ''}`);
  } else if (minutes >= 1) {
    toast(`${minutes} min enregistrées`);
  } else {
    toast('Session terminée');
  }
  refresh();
}

on({
  'timer:subject': (el) => {
    t.subjectId = el.value;
    save();
  },
  'timer:duration': (el) => {
    t.mode = 'session';
    t.duration = Number(el.dataset.value);
    save();
    refresh();
  },
  'timer:pomodoro': () => {
    t.mode = 'pomodoro';
    save();
    refresh();
  },
  'timer:start': () => start(),
  'timer:start-for': (el) => startTimerFor(el.dataset.subject),
  'timer:pomodoro-start': (el) => startPomodoro(el.dataset.subject ?? undefined),
  'timer:toggle': () => {
    if (t.running) t = { ...t, running: false, elapsed: elapsedMs() };
    else {
      if (t.elapsed === 0) askNotifications();
      t = { ...t, running: true, startedAt: Date.now() };
    }
    save();
    refresh();
  },
  'timer:skip': () => nextPhase({ natural: false, skipped: true }),
  'timer:stop': () => finish(false),
});
