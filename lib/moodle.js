// Accès à l'API Web Services de Moodle (celle qu'utilise l'application mobile officielle).

export const SITE = 'https://learning.esiea.fr';

export class MoodleError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// Moodle attend les tableaux sous la forme courseids[0]=12&courseids[1]=13
function flatten(value, prefix, out) {
  for (const [key, v] of Object.entries(value)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (v === undefined || v === null) continue;
    if (typeof v === 'object') flatten(v, name, out);
    else out.append(name, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  return out;
}

export async function call(token, wsfunction, params = {}) {
  const body = flatten(params, '', new URLSearchParams());
  body.set('wstoken', token);
  body.set('wsfunction', wsfunction);
  body.set('moodlewsrestformat', 'json');
  let res;
  try {
    res = await fetch(`${SITE}/webservice/rest/server.php`, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new MoodleError('Moodle ne répond pas.', 'network');
  }
  if (!res.ok) throw new MoodleError(`Moodle a répondu ${res.status}.`, 'http');
  const data = await res.json().catch(() => {
    throw new MoodleError('Réponse illisible de Moodle.', 'parse');
  });
  if (data && typeof data === 'object' && data.exception) {
    throw new MoodleError(data.message || data.errorcode, data.errorcode);
  }
  return data;
}

// Accepte au choix :
//  - le lien complet moodlemobile://token=BASE64 (ou la ligne de console qui le contient)
//  - la partie BASE64 seule
//  - un jeton brut de 32 caractères (page « Clés de sécurité » de Moodle)
export function extractToken(input) {
  const text = String(input || '').trim();
  if (/^[a-f0-9]{32}$/i.test(text)) return text.toLowerCase();
  const match = text.match(/token=([A-Za-z0-9+/=_-]+)/);
  const b64 = match ? match[1] : /^[A-Za-z0-9+/=_-]{40,}$/.test(text) ? text : null;
  if (!b64) throw new MoodleError("Je ne trouve pas de jeton dans ce texte. Colle le lien qui commence par moodlemobile://token=…", 'badtoken');
  const decoded = Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const parts = decoded.split(':::');
  if (parts.length < 2 || !/^[a-f0-9]{32}$/i.test(parts[1])) {
    throw new MoodleError("Ce lien ne contient pas de jeton valide. Recommence l'étape de connexion.", 'badtoken');
  }
  return parts[1].toLowerCase();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s = '') {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

export function stripHtml(html = '') {
  return decodeEntities(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function mapLimit(items, limit, fn) {
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      try {
        await fn(items[i], i);
      } catch {
        /* une erreur sur un élément ne bloque pas les autres */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function siteInfo(token) {
  const info = await call(token, 'core_webservice_get_site_info');
  return {
    userid: info.userid,
    fullname: decodeEntities(info.fullname),
    firstname: decodeEntities(info.firstname),
  };
}

async function getCourses(token, userid) {
  const all = await call(token, 'core_enrol_get_users_courses', { userid });
  let inProgress = null;
  try {
    const r = await call(token, 'core_course_get_enrolled_courses_by_timeline_classification', {
      classification: 'inprogress',
      limit: 0,
      offset: 0,
    });
    inProgress = new Set((r.courses || []).map((c) => c.id));
  } catch {
    /* fonction indisponible : on se base sur les dates du cours */
  }
  const now = Date.now() / 1000;
  return (all || [])
    .filter((c) => c.id !== 1)
    .map((c) => ({
      id: c.id,
      name: decodeEntities(c.displayname || c.fullname),
      shortname: decodeEntities(c.shortname),
      url: `${SITE}/course/view.php?id=${c.id}`,
      inProgress: inProgress ? inProgress.has(c.id) : !c.enddate || c.enddate > now,
      hidden: !!c.hidden,
      lastaccess: c.lastaccess || 0,
    }));
}

async function getAssignments(token, courseIds) {
  if (!courseIds.length) return [];
  const res = await call(token, 'mod_assign_get_assignments', { courseids: courseIds });
  const now = Date.now() / 1000;
  const list = [];
  for (const course of res.courses || []) {
    for (const a of course.assignments || []) {
      if (a.duedate && a.duedate < now - 45 * 86400) continue;
      list.push({
        id: a.id,
        cmid: a.cmid,
        courseId: course.id,
        name: decodeEntities(a.name),
        due: a.duedate ? a.duedate * 1000 : null,
        intro: stripHtml(a.intro).slice(0, 4000),
        url: `${SITE}/mod/assign/view.php?id=${a.cmid}`,
        submission: 'new',
        graded: null,
      });
    }
  }
  await mapLimit(list, 6, async (a) => {
    const st = await call(token, 'mod_assign_get_submission_status', { assignid: a.id });
    const statuses = [st?.lastattempt?.submission?.status, st?.lastattempt?.teamsubmission?.status].filter(Boolean);
    a.submission = statuses.includes('submitted') ? 'submitted' : statuses.includes('draft') ? 'draft' : 'new';
    const grade = st?.feedback?.gradefordisplay;
    if (grade) a.graded = stripHtml(grade).slice(0, 60);
  });
  return list;
}

async function getEvents(token) {
  const now = Math.floor(Date.now() / 1000);
  const r = await call(token, 'core_calendar_get_action_events_by_timesort', {
    timesortfrom: now - 7 * 86400,
    limitnum: 50,
  });
  return (r.events || []).map((e) => ({
    id: e.id,
    name: decodeEntities(e.activityname || e.name),
    label: decodeEntities(e.name),
    courseId: e.course?.id || e.courseid || null,
    module: e.modulename || null,
    time: e.timesort * 1000,
    url: e.url || e.action?.url || null,
  }));
}

async function getGrades(token) {
  const r = await call(token, 'gradereport_overview_get_course_grades', {});
  const out = {};
  for (const g of r.grades || []) {
    if (g.grade && g.grade !== '-') out[g.courseid] = decodeEntities(g.grade);
  }
  return out;
}

// Carnet de notes détaillé : chaque élément noté, sa note, son maximum et sa pondération dans le cours.
async function getGradebook(token, userid, courseIds) {
  const out = {};
  await mapLimit(courseIds, 4, async (courseid) => {
    const r = await call(token, 'gradereport_user_get_grade_items', { courseid, userid });
    const items = (r.usergrades?.[0]?.gradeitems || [])
      .filter((i) => i.itemtype === 'mod' || i.itemtype === 'manual')
      .map((i) => ({
        id: i.id,
        name: decodeEntities(i.itemname || 'Élément noté'),
        module: i.itemmodule || null,
        grade: typeof i.graderaw === 'number' ? i.graderaw : null,
        min: typeof i.grademin === 'number' ? i.grademin : 0,
        max: typeof i.grademax === 'number' ? i.grademax : null,
        weight: typeof i.weightraw === 'number' ? i.weightraw : null,
        date: (i.gradedategraded || i.gradedatesubmitted || 0) * 1000 || null,
        feedback: stripHtml(i.feedback || '').slice(0, 1000),
        hidden: !!i.gradeishidden,
      }))
      .filter((i) => !i.hidden && i.max);
    if (items.length) out[courseid] = items;
  });
  return out;
}

export async function sync(token, userid) {
  const courses = await getCourses(token, userid);
  const ids = courses.map((c) => c.id);
  const [assignments, events, grades, gradebook] = await Promise.allSettled([
    getAssignments(token, ids),
    getEvents(token),
    getGrades(token),
    getGradebook(token, userid, ids),
  ]);
  const warnings = [];
  const value = (r, fallback, label) => {
    if (r.status === 'fulfilled') return r.value;
    if (r.reason?.code === 'invalidtoken') throw r.reason;
    warnings.push(`${label} : ${r.reason?.message || 'erreur'}`);
    return fallback;
  };
  return {
    syncedAt: Date.now(),
    courses,
    assignments: value(assignments, [], 'Devoirs'),
    events: value(events, [], 'Échéances'),
    grades: value(grades, {}, 'Notes'),
    gradebook: value(gradebook, {}, 'Carnet de notes'),
    warnings,
  };
}

const FILE_MODULES = new Set(['resource', 'folder']);

export async function courseContents(token, courseid) {
  const sections = await call(token, 'core_course_get_contents', { courseid });
  return (sections || [])
    .filter((s) => s.uservisible !== false && s.visible !== 0)
    .map((s) => ({
      id: s.id,
      section: s.section,
      name: decodeEntities(s.name) || (s.section === 0 ? 'Généralités' : `Section ${s.section}`),
      summary: stripHtml(s.summary).slice(0, 500),
      modules: (s.modules || [])
        .filter((m) => m.uservisible !== false && m.modname !== 'label')
        .map((m) => ({
          id: m.id,
          name: decodeEntities(m.name),
          type: m.modname,
          url: m.url || null,
          link: m.modname === 'url' ? m.contents?.[0]?.fileurl || null : null,
          files: FILE_MODULES.has(m.modname)
            ? (m.contents || [])
                .filter((c) => c.type === 'file')
                .map((c) => ({
                  name: c.filename,
                  path: c.filepath && c.filepath !== '/' ? c.filepath : '',
                  url: c.fileurl,
                  size: c.filesize || 0,
                  mime: c.mimetype || '',
                  time: (c.timemodified || 0) * 1000,
                }))
            : [],
        })),
    }))
    .filter((s) => s.modules.length || s.summary);
}

export function isFileUrl(u) {
  try {
    const url = new URL(u);
    return url.origin === SITE && /^\/(webservice\/)?pluginfile\.php\//.test(url.pathname);
  } catch {
    return false;
  }
}

export function fetchFile(token, u) {
  const url = new URL(u);
  if (url.pathname.startsWith('/pluginfile.php')) url.pathname = `/webservice${url.pathname}`;
  url.searchParams.delete('forcedownload');
  url.searchParams.set('token', token);
  return fetch(url, { signal: AbortSignal.timeout(120000) });
}
