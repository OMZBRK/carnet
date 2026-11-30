// Minuteur de session de travail (barre latérale). Survit au rechargement de la page.
import { html, icon, toast } from './ui.js';
import { getState, update, refresh, uid } from './store.js';
import { activeSubjects, findSubject } from './model.js';
import { on } from './actions.js';

const KEY = 'carnet.timer';
const BLANK = { active: false, running: false, subjectId: '', duration: 45, elapsed: 0, startedAt: 0 };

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

function display() {
  const ms = elapsedMs();
  const sec = t.duration ? Math.max(0, Math.ceil((t.duration * 60000 - ms) / 1000)) : Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const timerActive = () => t.active;

export function renderTimer() {
  const s = getState();
  const subjects = activeSubjects(s);
  if (!t.active) {
    return html`<div class="timer">
      <div class="timer-label">Session de travail</div>
      <select class="select input-sm" data-change="timer:subject" aria-label="Matière">
        <option value="">Session libre</option>
        ${subjects.map((x) => html`<option value="${x.id}" ${x.id === t.subjectId ? 'selected' : ''}>${x.name}</option>`)}
      </select>
      <div class="chips">
        ${[25, 45, 60, 0].map(
          (d) => html`<button type="button" class="${t.duration === d ? 'on' : ''}" data-action="timer:duration" data-value="${d}" title="${d ? `${d} minutes` : 'Chronomètre libre'}">${d ? d : '∞'}</button>`,
        )}
      </div>
      <button class="btn btn-primary btn-sm btn-block" data-action="timer:start">${icon('play', 12)} Démarrer</button>
    </div>`;
  }
  const sub = findSubject(s, t.subjectId);
  const pct = t.duration ? Math.min(100, elapsedMs() / (t.duration * 600)) : 0;
  return html`<div class="timer ${t.running ? '' : 'is-paused'}">
    <div class="timer-label">${sub ? sub.name : 'Session libre'}${t.duration ? '' : ' · chrono'}</div>
    <div class="timer-display" data-timer-display>${display()}</div>
    ${t.duration ? html`<div class="bar"><span data-timer-bar style="width:${pct.toFixed(1)}%"></span></div>` : ''}
    <div class="timer-actions">
      <button class="btn btn-secondary btn-sm" data-action="timer:toggle">${t.running ? icon('pause', 12) : icon('play', 12)} ${t.running ? 'Pause' : 'Reprendre'}</button>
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
  document.title = `${display()} · Carnet`;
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
  t = { ...t, subjectId: subjectId || '', duration: getState().settings.sessionMinutes || 45 };
  start();
}

function start() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  t = { ...t, active: true, running: true, elapsed: 0, startedAt: Date.now() };
  save();
  refresh();
}

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880, 1320].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const at = ctx.currentTime + i * 0.16;
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.65);
    });
  } catch {
    /* audio indisponible */
  }
}

function finish(natural) {
  const ms = elapsedMs();
  const cap = t.duration || 240;
  const minutes = Math.min(cap, Math.round(ms / 60000));
  const subjectId = t.subjectId || null;
  if (minutes >= 1) {
    update((s) => s.focus.push({ id: uid(), subjectId, start: Date.now() - ms, minutes }));
  }
  t = { ...t, active: false, running: false, elapsed: 0, startedAt: 0 };
  save();
  document.title = 'Carnet';
  if (natural) {
    chime();
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('Session terminée', { body: `${minutes} min de travail enregistrées. Fais une pause.`, icon: '/favicon.svg' });
      } catch {
        /* notifications indisponibles */
      }
    }
    toast(`Session terminée · ${minutes} min enregistrées`);
  } else if (minutes >= 1) {
    toast(`${minutes} min enregistrées`);
  } else {
    toast('Session annulée (moins d’une minute)');
  }
  refresh();
}

on({
  'timer:subject': (el) => {
    t.subjectId = el.value;
    save();
  },
  'timer:duration': (el) => {
    t.duration = Number(el.dataset.value);
    save();
    refresh();
  },
  'timer:start': () => start(),
  'timer:start-for': (el) => startTimerFor(el.dataset.subject),
  'timer:toggle': () => {
    if (t.running) t = { ...t, running: false, elapsed: elapsedMs() };
    else t = { ...t, running: true, startedAt: Date.now() };
    save();
    refresh();
  },
  'timer:stop': () => finish(false),
});
