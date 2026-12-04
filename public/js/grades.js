// Notes : composantes de chaque matière (Moodle + saisies), pondérations, moyennes, objectifs.
import { activeSubjects } from './model.js';
import { isOtherGroup } from './groups.js';
import { uid } from './store.js';
import { ectsFor, blockResults } from './curriculum.js';

export const fmt = (n, digits = 2) =>
  n == null || Number.isNaN(n) ? '—' : Number(n).toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');

export function gradingOf(s, subjectId) {
  return { coef: null, components: [], weights: {}, useMoodle: true, threshold: null, target: 12, hidden: [], ...(s.grading[subjectId] || {}) };
}

export function ensureGrading(s, subjectId) {
  if (!s.grading[subjectId]) s.grading[subjectId] = gradingOf(s, subjectId);
  return s.grading[subjectId];
}

const to20 = (grade, min, max) => (grade == null || !max || max === min ? null : ((grade - (min || 0)) / (max - (min || 0))) * 20);

export function moodleItems(s, sub) {
  return (sub.courseId && s.moodle.gradebook?.[sub.courseId]) || [];
}

// Liste des composantes avec leur poids effectif.
export function components(s, sub) {
  const cfg = gradingOf(s, sub.id);
  const list = [];
  if (cfg.useMoodle) {
    for (const it of moodleItems(s, sub)) {
      if (cfg.hidden.includes(it.id)) continue;
      // Les éléments pondérés à 0 % concernent d'autres groupes : on les ignore.
      if (it.weight === 0 && it.grade == null) continue;
      // Un devoir au nom d'un autre professeur que les tiens (d'après l'emploi du temps) aussi.
      if (it.grade == null && isOtherGroup(s, sub.id, it.name)) continue;
      list.push({
        key: `m${it.id}`,
        moodleId: it.id,
        name: it.name,
        grade: to20(it.grade, it.min, it.max),
        raw: it.grade,
        max: it.max,
        weight: cfg.weights[`m${it.id}`] ?? (it.weight > 0 ? it.weight * 100 : null),
        source: 'moodle',
        date: it.date,
        feedback: it.feedback,
      });
    }
  }
  for (const c of cfg.components) {
    // Une épreuve « TP », « Projet »… sans note saisie prend la moyenne des notes Moodle correspondantes.
    let auto = null;
    if (c.grade == null && c.link) {
      const re = new RegExp(`\\b${c.link}`, 'i');
      const matches = moodleItems(s, sub).filter((i) => i.grade != null && re.test(i.name));
      if (matches.length) {
        const g = matches.map((i) => to20(i.grade, i.min, i.max));
        auto = { grade: g.reduce((a, b) => a + b, 0) / g.length, n: g.length, date: Math.max(...matches.map((i) => i.date || 0)) || null };
      }
    }
    // Épreuve composée de plusieurs notes (ex. « Tâches notées » = Video Pitch + Cover Letter) : leur moyenne.
    const parts = (c.parts || []).filter((x) => x.grade != null);
    const partsAvg = parts.length ? parts.reduce((n, x) => n + x.grade, 0) / parts.length : null;
    list.push({
      key: c.id,
      name: c.name,
      parts: c.parts || [],
      grade: c.grade ?? partsAvg ?? auto?.grade ?? null,
      auto,
      weight: c.weight ?? null,
      source: 'manual',
      date: c.date || (parts.length ? Math.max(...parts.map((x) => x.date || 0)) || null : null) || auto?.date || null,
      detail: c.detail,
      link: c.link,
    });
  }
  // L'examen annoncé (page Examens) n'apparaît pas encore dans les épreuves : on l'ajoute, avec un poids supposé.
  const info = sub.courseId && s.examInfo?.[sub.courseId];
  if (info?.date && info.date > Date.now() - 3 * 3600 * 1000 && !list.some((c) => EXAM_RE.test(c.name))) {
    list.push({
      key: `x${sub.courseId}`,
      name: `Examen du ${new Date(info.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`,
      grade: null,
      weight: null,
      source: 'virtual',
      date: info.date,
      assumed: true,
      detail: 'D’après la page Examens · poids supposé : la moitié de la note',
    });
  }
  const explicit = list.filter((c) => c.weight != null && c.weight > 0);
  const missing = list.filter((c) => c.weight == null);
  if (explicit.length) {
    const sum = explicit.reduce((n, c) => n + c.weight, 0);
    const share = missing.length ? Math.max(0, 100 - sum) / missing.length : 0;
    for (const c of missing) c.w = share;
    for (const c of explicit) c.w = c.weight;
    // Poids venus seulement du carnet Moodle (qui ignore l'examen) : par prudence, l'examen supposé compte pour la moitié.
    const v = list.find((c) => c.source === 'virtual');
    if (v && !v.w && explicit.every((c) => c.source === 'moodle' && cfg.weights[c.key] == null)) v.w = sum;
  } else {
    for (const c of list) c.w = c.weight === 0 ? 0 : 1;
    // Sans aucun poids connu : l'examen supposé compte pour la moitié de la note (hypothèse prudente).
    const v = list.find((c) => c.source === 'virtual');
    const others = list.filter((c) => c !== v && c.w > 0).length;
    if (v && others) v.w = others;
  }
  return list;
}

const EXAM_RE = /exam|partiel|final|contr[ôo]le|\bqcm\b|\bds\b/i;

// ---------------------------------------------------------------- ce qu'il te faut

// Ce qui est acquis et ce qui reste dans une matière, et la note à viser sur le reste pour une moyenne donnée.
export function projection(s, sub) {
  const cfg = gradingOf(s, sub.id);
  const comps = components(s, sub).filter((c) => c.w > 0);
  const graded = comps.filter((c) => c.grade != null);
  const pending = comps.filter((c) => c.grade == null);
  const Wg = graded.reduce((n, c) => n + c.w, 0);
  const Wp = pending.reduce((n, c) => n + c.w, 0);
  const Sg = graded.reduce((n, c) => n + c.w * c.grade, 0);
  const W = Wg + Wp;
  const threshold = cfg.threshold;
  const low = threshold != null && graded.length ? graded.reduce((m, c) => (c.grade < m.grade ? c : m), graded[0]) : null;
  const blocked = low && low.grade < threshold ? low : null;
  // Note moyenne à avoir sur chaque épreuve restante pour finir à T (Infinity : impossible à cause du seuil).
  const need = (T) => {
    if (!pending.length) return null;
    if (blocked && T > blocked.grade) return Infinity;
    let x = (T * W - Sg) / Wp;
    if (threshold != null) x = Math.max(x, Math.min(threshold, T));
    return x;
  };
  const avg = blocked ? blocked.grade : Wg ? Sg / Wg : null;
  const unknown = !comps.length || comps.some((c) => c.assumed) || (comps.length > 1 && comps.every((c) => c.weight == null));
  return { sub, comps, graded, pending, Wg, Wp, Sg, W, need, avg, blocked, threshold, target: cfg.target ?? 12, unknown, exam: (sub.courseId && s.examInfo?.[sub.courseId]) || null };
}

// Moyenne d'une matière si on ajoute des notes hypothétiques ({ clé d'épreuve: note }).
export function simulateModule(p, hyp = {}) {
  const parts = [...p.graded.map((c) => ({ w: c.w, g: c.grade })), ...p.pending.filter((c) => hyp[c.key] != null).map((c) => ({ w: c.w, g: hyp[c.key] }))];
  const w = parts.reduce((n, x) => n + x.w, 0);
  if (!w) return null;
  const min = Math.min(...parts.map((x) => x.g));
  if (p.threshold != null && min < p.threshold) return min;
  return parts.reduce((n, x) => n + x.w * x.g, 0) / w;
}

// Pour chaque bloc de la maquette : la note moyenne à avoir sur tout ce qui reste pour le valider
// (moyenne du bloc ≥ blockMin, pondérée par les ECTS, et chaque matière ≥ moduleMin).
export function blockNeeds(s) {
  const b = blockResults(s, (sub) => subjectAverage(s, sub).avg);
  if (!b) return null;
  const { blockMin, moduleMin } = b.rules;
  const blocks = b.blocks.map((blk) => {
    let E = 0;
    let A = 0;
    let B = 0;
    let modNeed = -Infinity;
    const lost = [];
    const open = [];
    for (const m of blk.modules) {
      if (!(m.ects > 0)) continue;
      E += m.ects;
      const p = m.sub ? projection(s, m.sub) : null;
      if (!p || !p.W) {
        // Rien de connu sur la matière : on suppose une seule note, encore à venir.
        B += m.ects;
        open.push(m);
        modNeed = Math.max(modNeed, moduleMin);
        continue;
      }
      if (p.blocked) {
        A += m.ects * p.blocked.grade;
        if (p.blocked.grade < moduleMin) lost.push(m);
        continue;
      }
      A += (m.ects * p.Sg) / p.W;
      B += (m.ects * p.Wp) / p.W;
      if (p.pending.length) {
        open.push(m);
        modNeed = Math.max(modNeed, p.need(moduleMin));
      } else if (p.Sg / p.W < moduleMin) lost.push(m);
    }
    const xBlock = B ? (blockMin * E - A) / B : null;
    const x = B ? Math.max(xBlock, modNeed) : null;
    const done = !B;
    const avgNow = E && done ? A / E : null;
    let state;
    if (lost.length) state = 'lost';
    else if (done) state = avgNow >= blockMin ? 'ok' : 'lost';
    else if (x <= 0) state = 'ok';
    else if (x > 20) state = 'lost';
    else state = 'open';
    return { ...blk, need: x, xBlock, modNeed: modNeed > -Infinity ? modNeed : null, lost, open, state, E };
  });
  return { ...b, blocks };
}

// Simulation complète : moyennes des matières, des blocs et du semestre avec des notes hypothétiques.
export function simulate(s, hyp = {}) {
  const b = blockResults(s, (sub) => subjectAverage(s, sub).avg);
  if (!b) return null;
  const { blockMin, moduleMin } = b.rules;
  let semW = 0;
  let semS = 0;
  const blocks = b.blocks.map((blk) => {
    let w = 0;
    let sum = 0;
    let complete = true;
    const mods = blk.modules.map((m) => {
      const p = m.sub ? projection(s, m.sub) : null;
      const avg = p ? simulateModule(p, hyp) : null;
      const full = p ? p.pending.every((c) => hyp[c.key] != null) && p.W > 0 : false;
      if (m.ects > 0) {
        if (avg != null) {
          w += m.ects;
          sum += m.ects * avg;
        }
        if (avg == null || !full) complete = false;
      }
      return { ...m, avg, full };
    });
    const avg = w ? sum / w : null;
    if (avg != null) {
      semW += w;
      semS += sum;
    }
    const weak = mods.filter((m) => m.ects > 0 && m.avg != null && m.avg < moduleMin);
    const ok = avg != null && avg >= blockMin && !weak.length;
    return { ...blk, modules: mods, avg, weak, ok, complete };
  });
  return { ...b, blocks, semester: semW ? semS / semW : null };
}

export function subjectAverage(s, sub) {
  const cfg = gradingOf(s, sub.id);
  const comps = components(s, sub);
  const graded = comps.filter((c) => c.grade != null && c.w > 0);
  const pending = comps.filter((c) => c.grade == null && c.w > 0);
  const wg = graded.reduce((n, c) => n + c.w, 0);
  const wp = pending.reduce((n, c) => n + c.w, 0);
  let avg = wg ? graded.reduce((n, c) => n + c.w * c.grade, 0) / wg : null;
  let thresholdHit = null;
  if (cfg.threshold != null && graded.length) {
    const low = graded.reduce((m, c) => (c.grade < m.grade ? c : m), graded[0]);
    if (low.grade < cfg.threshold) {
      thresholdHit = low;
      avg = low.grade;
    }
  }
  const target = cfg.target ?? 12;
  let needed = null;
  if (wp > 0 && !thresholdHit) needed = (target * (wg + wp) - (wg ? graded.reduce((n, c) => n + c.w * c.grade, 0) : 0)) / wp;
  // Quand les notes Moodle ne comptent pas (barème par blocs), on en garde une estimation indicative.
  let moodleEstimate = null;
  if (!cfg.useMoodle) {
    const g = moodleItems(s, sub).filter((i) => i.grade != null && i.max).map((i) => to20(i.grade, i.min, i.max));
    if (g.length) moodleEstimate = { avg: g.reduce((a, b) => a + b, 0) / g.length, n: g.length, min: Math.min(...g) };
  }
  // Coefficient : celui saisi, sinon les ECTS de la maquette.
  const ects = ectsFor(s, sub.id);
  const coef = cfg.coef ?? ects;
  return { avg, comps, graded: graded.length, total: comps.filter((c) => c.w > 0).length, needed, target, thresholdHit, coef, coefSource: cfg.coef != null ? 'manual' : ects != null ? 'maquette' : null, moodleEstimate };
}

export function overview(s) {
  const rows = activeSubjects(s)
    .map((sub) => ({ sub, ...subjectAverage(s, sub) }))
    .filter((r) => r.comps.length || r.coef != null);
  const withAvg = rows.filter((r) => r.avg != null);
  const coefSet = withAvg.some((r) => r.coef > 0);
  const weight = (r) => (coefSet ? r.coef || 0 : 1);
  const wsum = withAvg.reduce((n, r) => n + weight(r), 0);
  const general = wsum ? withAvg.reduce((n, r) => n + weight(r) * r.avg, 0) / wsum : null;
  const blocks = blockResults(s, (sub) => subjectAverage(s, sub).avg);
  return { rows, general, coefSet, missingCoef: withAvg.filter((r) => !r.coef).length, blocks };
}

// Toutes les notes datées, pour la courbe de progression.
export function timeline(s) {
  const points = [];
  for (const sub of activeSubjects(s)) {
    for (const c of components(s, sub)) {
      if (c.grade != null && c.date) points.push({ date: c.date, grade: c.grade, name: c.name, subject: sub.name });
    }
  }
  points.sort((a, b) => a.date - b.date);
  let sum = 0;
  return points.map((p, i) => {
    sum += p.grade;
    return { ...p, cumulative: sum / (i + 1) };
  });
}

export function newComponent(fields = {}) {
  return { id: uid(), name: 'Nouvelle épreuve', weight: null, grade: null, date: null, link: linkFor(fields.name || ''), ...fields };
}

// Mot-clé qui relie une épreuve aux notes Moodle (TP, TD, Lab, Projet, Quiz…).
export function linkFor(name) {
  const m = String(name).match(/\b(TPs?|TDs?|Labs?|Projets?|Quiz|QCM|Devoirs?|Rendus?|Mini-projet)\b/i);
  return m ? m[1].replace(/s$/i, '') : null;
}

// Barème CapProjet (présentation de rentrée 4A) : trois blocs notés sur 20, seuil à 8.
// Les ECTS (7 au S7, 12 au S8) viennent de la maquette.
export const CAPPROJET = {
  threshold: 8,
  useMoodle: false,
  components: [
    // Seules les évaluations sommatives comptent ; les formatives servent d'indication.
    { name: 'Bloc Projet', weight: null, detail: 'Noté par le mentor Projet (évaluation sommative)', link: 'Mentor Projet.*sommative' },
    { name: 'Bloc Équipe', weight: null, detail: 'Noté par le mentor Équipe (évaluation sommative)', link: 'Mentor [ÉE]quipe.*sommative' },
    { name: 'Bloc Technique', weight: null, detail: "Noté par l'expert technique (évaluation sommative)", link: 'Expert Technique.*sommative' },
  ],
  note: "Présentation de rentrée CapProjet 4A : 19 ECTS sur l'année (7 au S7, 12 au S8) ; 23 compétences, « Acquis » = 14/20 ; trois blocs (Projet, Équipe, Technique) notés sur 20 par trois personnes différentes ; si un bloc passe sous 8/20, il devient la note du module.",
};
