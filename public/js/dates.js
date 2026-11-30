export const DAY = 86400000;

const f = (options) => new Intl.DateTimeFormat('fr-FR', options);
export const F = {
  full: f({ weekday: 'long', day: 'numeric', month: 'long' }),
  fullYear: f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  long: f({ day: 'numeric', month: 'long' }),
  short: f({ day: 'numeric', month: 'short' }),
  dayShort: f({ weekday: 'short', day: 'numeric', month: 'short' }),
  weekday: f({ weekday: 'long' }),
  weekdayShort: f({ weekday: 'short' }),
  month: f({ month: 'short' }),
  monthYear: f({ month: 'long', year: 'numeric' }),
  time: f({ hour: '2-digit', minute: '2-digit' }),
};

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export function startOfWeek(d = new Date()) {
  const x = startOfDay(d);
  return addDays(x, -((x.getDay() + 6) % 7));
}
export const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();

export function dayKey(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
export function parseDay(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

export const time = (d) => F.time.format(new Date(d));
export const timeFr = (d) => time(d).replace(':', 'h');

export function dayTitle(d) {
  const n = daysBetween(new Date(), d);
  if (n === 0) return "Aujourd'hui";
  if (n === 1) return 'Demain';
  return capitalize(F.dayShort.format(d));
}

export function dueLabel(ms) {
  if (!ms) return 'Sans date';
  const d = new Date(ms);
  const now = new Date();
  const n = daysBetween(now, d);
  if (ms < now.getTime()) return n === 0 ? `En retard · ${timeFr(d)}` : `En retard · ${F.short.format(d)}`;
  if (n === 0) return `Aujourd'hui ${timeFr(d)}`;
  if (n === 1) return `Demain ${timeFr(d)}`;
  if (n < 7) return `${capitalize(F.weekday.format(d))} ${timeFr(d)}`;
  return F.short.format(d);
}

export function countdown(date) {
  const n = daysBetween(new Date(), date);
  if (n < 0) return 'Passé';
  if (n === 0) return 'Jour J';
  return `J-${n}`;
}

export function timeAgo(ms) {
  if (!ms) return 'jamais';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return `le ${F.short.format(new Date(ms))}`;
}

export function minutesLabel(min) {
  const total = Math.round(min);
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

export function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function sizeLabel(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
