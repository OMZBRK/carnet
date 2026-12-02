// Documents de cours, cartes de révision et répétition espacée.
import { ui } from './store.js';
import { newCardsLimit } from './profile.js';
import { subjectForCourse, newChapter, setChapterState, findSubject } from './model.js';
import { dayKey } from './dates.js';
import { schedule } from './fsrs.js';

export const DOC_KINDS = [
  ['cours', 'Cours'],
  ['exercices', 'TD, TP et exercices'],
  ['examen', 'Examens et annales'],
  ['corrige', 'Corrigés'],
  ['autre', 'Autres fichiers'],
];
export const KIND_SHORT = { cours: 'Cours', exercices: 'TD / TP', examen: 'Examen', corrige: 'Corrigé', autre: 'Autre' };

const stripExt = (n) => String(n).replace(/\.[a-z0-9]{1,6}$/i, '').replace(/[_]+/g, ' ').trim();

export function docTitle(d) {
  if (!d) return 'Document';
  if (d.moduleType === 'resource' && d.module) return d.module;
  // Fichier d'un dossier Moodle : on préfixe par le nom du dossier pour distinguer « Partie_1 » de « Partie_1 ».
  const folder = (d.folder || '').replace(/^\/|\/$/g, '');
  return [d.module, folder, stripExt(d.name)].filter(Boolean).join(' · ');
}

export const docById = (id) => ui.library.docs.find((d) => d.id === id);
export const docsForCourse = (courseId) => ui.library.docs.filter((d) => d.courseId === courseId);
export const isPdf = (d) => d?.ext === 'pdf';
export const isOffice = (d) => ['docx', 'pptx', 'xlsx', 'odt', 'odp'].includes(d?.ext);
export const isViewable = (d) => isPdf(d) || ['png', 'jpg', 'jpeg', 'gif', 'svg', 'txt', 'md', 'csv', 'py', 'c', 'h', 'java', 'sql', 'json', 'mp3', 'mp4'].includes(d?.ext);

export function fileUrl(d, page) {
  const base = `/api/library/file?id=${encodeURIComponent(d.id)}`;
  return page ? `${base}&v=${page}#page=${page}` : base;
}

export function sortDocs(list) {
  return list.slice().sort((a, b) => (a.sectionNum ?? 0) - (b.sectionNum ?? 0) || docTitle(a).localeCompare(docTitle(b), 'fr', { numeric: true }));
}

// Chaque support de cours devient un chapitre de la matière (une seule fois : si tu le supprimes, il ne revient pas).
export function mergeDocChapters(s, docs) {
  let added = 0;
  for (const d of sortDocs(docs.filter((x) => x.kind === 'cours'))) {
    if (s.docMerged[d.id]) continue;
    const sub = subjectForCourse(s, d.courseId);
    if (!sub || sub.archived) continue;
    const title = docTitle(d);
    const existing = sub.chapters.find((c) => c.docId === d.id || c.title.trim().toLowerCase() === title.toLowerCase());
    if (existing) existing.docId = existing.docId || d.id;
    else {
      sub.chapters.push({ ...newChapter(title), docId: d.id });
      added++;
    }
    s.docMerged[d.id] = true;
  }
  return added;
}

// ---------------------------------------------------------------- répétition espacée (FSRS)

// grade : 1 oublié, 2 difficile, 3 bien, 4 facile (un booléen est accepté : vrai = bien, faux = oublié).
export function reviewCard(s, id, grade) {
  const g = grade === true ? 3 : grade === false ? 1 : grade;
  s.cards[id] = schedule(s.cards[id], g);
}

// Carnet d'erreurs : les questions dont la dernière réponse était fausse, pas encore marquées comme comprises.
export function errorItems(s) {
  return ui.bank.items.filter((i) => {
    const c = s.cards[i.id];
    return c && c.lastOk === false && !c.resolved;
  });
}

export function bankFor(filter = {}) {
  let items = ui.bank.items;
  if (filter.docId) items = items.filter((i) => i.docId === filter.docId);
  else if (filter.courseIds) items = items.filter((i) => filter.courseIds.includes(i.courseId));
  if (filter.type) items = items.filter((i) => i.type === filter.type);
  return items;
}

export function dueStats(s, items) {
  const today = dayKey();
  let due = 0;
  let fresh = 0;
  for (const i of items) {
    const c = s.cards[i.id];
    if (!c) fresh++;
    else if (c.due <= today) due++;
  }
  return { due, fresh, total: items.length };
}

// Construit une séance : d'abord les cartes à revoir, puis des nouvelles, dans l'ordre du cours.
export function buildSession(s, items, { limit = 20, newLimit = newCardsLimit(s), all = false, keepOrder = false } = {}) {
  if (keepOrder) return items.slice(0, limit).map((i) => i.id);
  const today = dayKey();
  const due = [];
  const fresh = [];
  for (const i of items) {
    const c = s.cards[i.id];
    if (all) fresh.push(i);
    else if (!c) fresh.push(i);
    else if (c.due <= today) due.push(i);
  }
  due.sort((a, b) => s.cards[a.id].due.localeCompare(s.cards[b.id].due));
  const picked = [...due.slice(0, limit), ...fresh.slice(0, all ? limit : Math.min(newLimit, Math.max(0, limit - due.length)))];
  // Mélange léger pour alterner cartes et QCM sans perdre l'ordre global.
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.max(0, i - 3 + Math.floor(Math.random() * 4));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked.map((i) => i.id);
}

// Après une séance : les chapitres liés aux documents travaillés avancent selon le score.
export function applySessionToChapters(s, results) {
  const byDoc = {};
  for (const r of results) {
    const item = ui.bank.byId.get(r.id);
    if (!item) continue;
    const t = (byDoc[item.docId] ||= { ok: 0, n: 0, courseId: item.courseId });
    t.n++;
    if (r.ok) t.ok++;
  }
  const changes = [];
  for (const [docId, t] of Object.entries(byDoc)) {
    if (t.n < 3) continue;
    const sub = subjectForCourse(s, t.courseId);
    const ch = sub?.chapters.find((c) => c.docId === docId);
    if (!ch) continue;
    const rate = t.ok / t.n;
    const target = rate >= 0.8 ? 2 : rate >= 0.5 ? 1 : ch.state;
    if (target > ch.state) {
      setChapterState(ch, target);
      changes.push({ subject: sub.name, chapter: ch.title, state: target });
    }
  }
  return changes;
}

export function subjectCourseIds(s, subjectId) {
  const sub = findSubject(s, subjectId);
  return sub?.courseId ? [sub.courseId] : [];
}
