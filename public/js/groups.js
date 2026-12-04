// Devoirs et notes des autres groupes : Moodle montre souvent un devoir par professeur
// (« Rendu M. Huang », « Projet … par Mr TOUATI »). On garde ceux de tes professeurs,
// connus grâce à l'emploi du temps SAND (ligne « Enseignant »), et on écarte les autres.

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Mots en capitales qui ne sont pas des noms de professeurs.
const NOT_NAMES = new Set(['fise', 'fisa', 'intl', 'paris', 'laval', 'agen', 'iads', 'maj', 'apic', 'esiea', 'lab', 'labs', 'final', 'old', 'pdf', 'cours', 'projet', 'rendu', 'docker', 'kubernetes', 'microk8s', 'wordpress', 'tp', 'td', 'cm', 'qcm', 'mvp', 'rex', 'kiss', 'sql', 'html', 'css', 'api', 'linkedin', 'toeic']);

// Professeurs de chaque matière d'après l'emploi du temps : { subjectId: ['loayza meneses', …] }.
export function teachersBySubject(events, subjects) {
  const subs = subjects.filter((x) => !x.archived && x.courseId);
  const out = {};
  for (const e of events || []) {
    const desc = e.description || '';
    const matiere = norm(desc.match(/^Mati[èe]re\s*:\s*(.+)$/m)?.[1]);
    const teacher = desc.match(/^Enseignant[^:\n]*:\s*(.+)$/m)?.[1];
    if (!matiere || !teacher) continue;
    const sub = subs.find((x) => norm(x.name).startsWith(matiere) || matiere.startsWith(norm(x.name)));
    if (!sub) continue;
    const set = (out[sub.id] ||= []);
    for (const t of teacher.split(/[,;/]/).map(norm).filter(Boolean)) if (!set.includes(t)) set.push(t);
  }
  return out;
}

// Noms de personnes cités dans un intitulé : après M., Mr, Monsieur, Mme, par…, ou en capitales.
function namesIn(title) {
  const t = String(title || '');
  const found = [];
  for (const m of t.matchAll(/\b(?:M\.|Mr\.?|MR|Monsieur|Mme|Madame|par)\s+(?:[A-Z]\.\s*)?([A-ZÀ-Ý][\wÀ-ÿ'-]+)/g)) found.push(norm(m[1]));
  for (const m of t.matchAll(/(?:^|[\s_.(-])([A-ZÀ-Ý]{4,})(?=$|[\s_.)-])/g)) found.push(norm(m[1]));
  return [...new Set(found)].filter((n) => n.length > 2 && !NOT_NAMES.has(n));
}

// Vrai si l'intitulé nomme un professeur qui n'est pas l'un des tiens dans cette matière.
export function isOtherGroup(s, subjectId, title) {
  const mine = s.teachers?.[subjectId];
  if (!mine?.length) return false;
  const names = namesIn(title);
  if (!names.length) return false;
  return !names.some((n) => mine.some((t) => t.split(' ').includes(n) || t.includes(n)));
}
