// Modèle de données : création, sélecteurs, et fusion des données Moodle.
import { uid } from './store.js';
import { isOtherGroup } from './groups.js';
import { DAY, dayKey, parseDay, startOfDay } from './dates.js';

export const CHAPTER_STATES = ['À voir', 'En cours', 'Maîtrisé'];
export const PROJECT_STATUS = { todo: 'À faire', doing: 'En cours', done: 'Rendu' };
export const STATUS_GLYPH = { todo: 0, doing: 1, done: 2 };
// Les cours SAND s'appellent « Matière - ENSEIGNANT - ING-PARIS-FISA-4A-S07-TD-407, … » :
// on garde la matière comme titre, l'enseignant à part, et on retire les codes de groupes.
const GROUP_RE = /(ING-|FISA|FISE|-S\d{2}-|TD-\d{2,}|TP-\d{2,})/;
export function eventParts(title = '') {
  const parts = String(title)
    .split(/\s+-\s+/)
    .map((p) => p.trim())
    .filter((p) => p && !GROUP_RE.test(p));
  return { title: parts[0] || title, teacher: parts.slice(1).join(' · ') };
}

export const EXAM_RE =/\b(examens?|partiels?|ds|contr[ôo]les?|rattrapages?|soutenances?|exam)\b/i;

export function newSubject(fields = {}) {
  return {
    id: uid(),
    name: 'Nouvelle matière',
    courseId: null,
    examDate: null,
    examTime: null,
    examUid: null,
    chapters: [],
    archived: false,
    createdAt: Date.now(),
    ...fields,
  };
}

export function newChapter(title) {
  return { id: uid(), title, state: 0, learnedAt: null, updatedAt: Date.now() };
}

export function newProject(fields = {}) {
  return {
    id: uid(),
    title: 'Nouveau projet',
    subjectId: null,
    courseId: null,
    due: null,
    dueEdited: false,
    status: 'todo',
    tasks: [],
    notes: '',
    moodle: null,
    createdAt: Date.now(),
    ...fields,
  };
}

// ---------------------------------------------------------------- sélecteurs

export const activeSubjects = (s) => s.subjects.filter((x) => !x.archived);
export const findSubject = (s, id) => (id ? s.subjects.find((x) => x.id === id) : undefined);
export const findProject = (s, id) => s.projects.find((x) => x.id === id);
export const subjectForCourse = (s, courseId) => s.subjects.find((x) => x.courseId === courseId);

export function visibleProjects(s) {
  return s.projects.filter((p) => (!p.courseId || s.courses[p.courseId]?.tracked !== false) && !(p.moodle && isOtherGroup(s, p.subjectId, p.title)));
}

export function sortedSubjects(s) {
  return activeSubjects(s)
    .slice()
    .sort((a, b) => {
      if (a.examDate && b.examDate) return a.examDate.localeCompare(b.examDate);
      if (a.examDate) return -1;
      if (b.examDate) return 1;
      return a.name.localeCompare(b.name, 'fr');
    });
}

export function subjectProgress(sub) {
  const total = sub.chapters.length;
  let mastered = 0;
  let doing = 0;
  for (const c of sub.chapters) {
    if (c.state === 2) mastered++;
    else if (c.state === 1) doing++;
  }
  return { total, mastered, doing, pct: total ? (mastered + doing * 0.5) / total : 0 };
}

export function projectProgress(p) {
  if (p.status === 'done') return 1;
  if (p.tasks.length) return p.tasks.filter((t) => t.done).length / p.tasks.length;
  return p.status === 'doing' ? 0.5 : 0;
}

export function examDateOf(sub) {
  if (!sub?.examDate) return null;
  const d = parseDay(sub.examDate);
  if (sub.examTime) {
    const [h, m] = sub.examTime.split(':').map(Number);
    d.setHours(h || 0, m || 0);
  }
  return d;
}

export function upcomingExams(s) {
  const today = startOfDay();
  return activeSubjects(s)
    .filter((x) => x.kind !== 'perso' && x.examDate && parseDay(x.examDate) >= today)
    .sort((a, b) => a.examDate.localeCompare(b.examDate));
}

export function projectContext(s, p) {
  const sub = findSubject(s, p.subjectId);
  if (sub) return sub.name;
  if (p.courseId && s.courses[p.courseId]) return s.courses[p.courseId].name;
  return '';
}

export function focusMinutes(s, { subjectId, since } = {}) {
  let total = 0;
  for (const f of s.focus) {
    if (subjectId && f.subjectId !== subjectId) continue;
    if (since && f.start < since) continue;
    total += f.minutes;
  }
  return total;
}

// Échéances à venir : projets non rendus + autres activités Moodle (quiz, etc.).
export function upcomingDeadlines(s, days = 14) {
  const now = Date.now();
  const limit = now + days * DAY;
  const list = [];
  for (const p of visibleProjects(s)) {
    if (p.status === 'done' || !p.due) continue;
    if (p.due <= limit) list.push({ type: 'project', due: p.due, p });
  }
  for (const e of s.moodle.events || []) {
    if (e.module === 'assign') continue;
    if (e.courseId && s.courses[e.courseId]?.tracked === false) continue;
    if (e.time < now - DAY || e.time > limit) continue;
    list.push({ type: 'event', due: e.time, e });
  }
  return list.sort((a, b) => a.due - b.due);
}

// ---------------------------------------------------------------- mutations

export function setChapterState(ch, state) {
  ch.state = state;
  ch.updatedAt = Date.now();
  if (state === 0) ch.learnedAt = null;
  else if (!ch.learnedAt) ch.learnedAt = Date.now();
}

export function completePlanItem(s, item) {
  const sub = findSubject(s, item.subjectId);
  const ch = item.chapterId ? sub?.chapters.find((c) => c.id === item.chapterId) : null;
  const prevState = ch ? ch.state : null;
  const prevLearned = ch ? ch.learnedAt : null;
  if (ch) {
    if (item.kind === 'learn') setChapterState(ch, Math.max(ch.state, 1));
    if (item.kind === 'review') setChapterState(ch, 2);
  }
  s.logs.push({
    id: uid(),
    date: dayKey(),
    subjectId: item.subjectId,
    chapterId: item.chapterId || null,
    kind: item.kind,
    prevState,
    prevLearned,
    at: Date.now(),
  });
}

export function undoPlanItem(s, logId) {
  const i = s.logs.findIndex((l) => l.id === logId);
  if (i < 0) return;
  const log = s.logs[i];
  const ch = findSubject(s, log.subjectId)?.chapters.find((c) => c.id === log.chapterId);
  if (ch && log.prevState != null) {
    ch.state = log.prevState;
    ch.learnedAt = log.prevLearned ?? null;
    ch.updatedAt = Date.now();
  }
  s.logs.splice(i, 1);
}

// Crée / archive les matières selon les cours Moodle suivis.
export function syncSubjectsWithCourses(s) {
  for (const c of Object.values(s.courses)) {
    const sub = subjectForCourse(s, c.id);
    if (c.tracked && !sub) s.subjects.push(newSubject({ name: c.name, courseId: c.id }));
    else if (sub) sub.archived = !c.tracked;
  }
  for (const p of s.projects) {
    if (!p.subjectId && p.courseId) p.subjectId = subjectForCourse(s, p.courseId)?.id || null;
  }
}

export function applySync(s, data) {
  for (const c of data.courses) {
    const prev = s.courses[c.id];
    s.courses[c.id] = { ...c, tracked: prev ? prev.tracked : c.inProgress && !c.hidden };
  }
  syncSubjectsWithCourses(s);

  for (const a of data.assignments) {
    if (s.ignoredAssignments.includes(a.id)) continue;
    const submitted = a.submission === 'submitted';
    let p = s.projects.find((x) => x.moodle?.assignId === a.id);
    if (!p) {
      if (submitted && a.due && a.due < Date.now() - 7 * DAY) continue;
      p = newProject({
        title: a.name,
        due: a.due,
        status: submitted ? 'done' : 'todo',
        courseId: a.courseId,
        subjectId: subjectForCourse(s, a.courseId)?.id || null,
      });
      s.projects.push(p);
    }
    const wasSubmitted = p.moodle?.submission === 'submitted';
    p.moodle = {
      assignId: a.id,
      cmid: a.cmid,
      url: a.url,
      submission: a.submission,
      intro: a.intro,
      graded: a.graded,
    };
    p.courseId = a.courseId;
    if (!p.subjectId) p.subjectId = subjectForCourse(s, a.courseId)?.id || null;
    if (!p.dueEdited) p.due = a.due;
    if (submitted && !wasSubmitted) p.status = 'done';
  }

  s.moodle = {
    syncedAt: data.syncedAt,
    events: data.events || [],
    grades: data.grades || {},
    gradebook: data.gradebook && Object.keys(data.gradebook).length ? data.gradebook : s.moodle?.gradebook || {},
  };
}
