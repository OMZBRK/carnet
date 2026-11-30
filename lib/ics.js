// Lecture des calendriers iCalendar (.ics), suffisante pour l'export PRONOTE de SAND.

const WINDOWS_TZ = {
  'Romance Standard Time': 'Europe/Paris',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest',
  'GMT Standard Time': 'Europe/London',
};

const formatters = new Map();
function formatterFor(tz) {
  if (!formatters.has(tz)) {
    let dtf = null;
    try {
      dtf = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      dtf = null;
    }
    formatters.set(tz, dtf);
  }
  return formatters.get(tz);
}

function offsetMs(utcMs, dtf) {
  const p = {};
  for (const { type, value } of dtf.formatToParts(new Date(utcMs))) p[type] = value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - utcMs;
}

// Convertit une heure « murale » d'un fuseau donné en timestamp UTC.
function zonedToUtc([y, mo, d, h, mi, s], tz) {
  const dtf = formatterFor(WINDOWS_TZ[tz] || tz);
  if (!dtf) return new Date(y, mo - 1, d, h, mi, s).getTime();
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = offsetMs(guess, dtf);
  const second = offsetMs(guess - first, dtf);
  return guess - second;
}

function unescapeText(v = '') {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim();
}

function parseDate(prop, calTz) {
  if (!prop) return null;
  const v = prop.value.trim();
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
    return m ? { allDay: true, day: `${m[1]}-${m[2]}-${m[3]}` } : null;
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const parts = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
  if (m[7]) return { allDay: false, ms: Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]) };
  const tz = prop.params.TZID || calTz;
  const ms = tz
    ? zonedToUtc(parts, tz)
    : new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]).getTime();
  return { allDay: false, ms };
}

function splitProperty(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) {
      const [name, ...rawParams] = line.slice(0, i).split(';');
      const params = {};
      for (const p of rawParams) {
        const eq = p.indexOf('=');
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
      }
      return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
    }
  }
  return null;
}

export function parseICS(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const raw = [];
  let current = null;
  let nested = 0;
  let calTz = null;

  for (const line of lines) {
    if (!line) continue;
    if (line === 'BEGIN:VEVENT') {
      current = {};
      nested = 0;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current) raw.push(current);
      current = null;
      continue;
    }
    if (current && line.startsWith('BEGIN:')) {
      nested++;
      continue;
    }
    if (current && line.startsWith('END:')) {
      nested = Math.max(0, nested - 1);
      continue;
    }
    if (current && nested) continue;
    const prop = splitProperty(line);
    if (!prop) continue;
    if (!current) {
      if (prop.name === 'X-WR-TIMEZONE') calTz = prop.value.trim();
      continue;
    }
    if (!(prop.name in current)) current[prop.name] = prop;
  }

  const events = [];
  const seen = new Set();
  for (const e of raw) {
    const start = parseDate(e.DTSTART, calTz);
    if (!start) continue;
    const end = parseDate(e.DTEND, calTz);
    const ev = {
      id: '',
      title: unescapeText(e.SUMMARY?.value) || 'Sans titre',
      location: unescapeText(e.LOCATION?.value),
      description: unescapeText(e.DESCRIPTION?.value),
      cancelled: /CANCELLED/i.test(e.STATUS?.value || ''),
      allDay: start.allDay,
    };
    if (start.allDay) {
      ev.start = start.day;
      ev.end = end?.allDay ? end.day : start.day; // fin exclusive, comme dans la norme
    } else {
      ev.start = new Date(start.ms).toISOString();
      ev.end = new Date(end && !end.allDay && end.ms > start.ms ? end.ms : start.ms + 3600000).toISOString();
    }
    let id = `${e.UID?.value || 'ev'}@${ev.start}`;
    while (seen.has(id)) id += '+';
    seen.add(id);
    ev.id = id;
    events.push(ev);
  }
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return events;
}
