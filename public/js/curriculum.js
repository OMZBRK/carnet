// Maquette pédagogique : blocs, modules et ECTS d'un semestre, avec les règles de validation.
// Les maquettes sont des données (une par école / année) : d'autres élèves peuvent en ajouter une sans toucher au code.
import { activeSubjects } from './model.js';

// Chaque module est relié à une matière par son code Moodle (fin du nom court, ex. « INF4032 ») ou, à défaut, par son nom.
export const PRESETS = [
  {
    id: 'esiea-4a-fise-2026',
    school: 'ESIEA',
    name: '4A FISE',
    source: 'Présentation de rentrée 4A FISE 2026 (p. 5 à 7)',
    rules: { blockMin: 10, moduleMin: 6 },
    yearRules: 'Valider la 4A : 60 ECTS, TOEIC ≥ 750 (pas de mineure en 5A sous 700), stage technique réalisé pour entrer en 5A.',
    semesters: [
      {
        id: 'S7',
        name: 'Semestre 7',
        blocks: [
          {
            id: 'tc',
            name: 'Tronc commun',
            ects: 14,
            modules: [
              { name: 'Réseaux informatiques', ects: 3, code: 'INF4032', match: 'r[ée]seaux' },
              { name: 'Programmation système', ects: 2, code: 'INF4033', match: 'programmation syst' },
              { name: 'Numerical in Python', ects: 2, code: 'MAT4052', match: 'numerical' },
              { name: 'Cryptographie appliquée', ects: 1, code: 'INF4046', match: 'crypto' },
              { name: 'Analyse probabiliste de données', ects: 2, code: 'MAT4056', match: 'probabiliste' },
              { name: 'Virtualisation et conteneurisation', ects: 2, code: 'INF4052', match: 'virtualisation' },
              { name: "Architecture des systèmes d'information", ects: 1, code: 'INF4103', match: 'architecture des syst' },
              { name: 'Anglais', ects: 0.5, code: 'LAN4081', match: '^anglais' },
              { name: 'Impact humain sur son environnement', ects: 0.5, code: 'HUM4041', match: 'impact humain' },
            ],
          },
          {
            id: 'maj',
            name: 'Majeure',
            ects: 6,
            // « 2 à 4 modules, 0,5 à 3,5 ECTS » : le détail n'est pas donné, on répartit à parts égales (modifiable).
            flexible: true,
            note: '2 à 4 modules de 0,5 à 3,5 ECTS : répartition non précisée, partagée à parts égales en attendant.',
            blockCode: /IAD4BS1|CYB4BS1|RVS4BS1|SWE4BS1|SEA4BS1|_MAJ/i,
            modules: [],
          },
          {
            id: 'pe',
            name: 'Projet & Entreprise',
            ects: 10,
            modules: [
              { name: "Jeux d'entreprise", ects: 1, code: 'ENT4117', match: "jeux? d'entreprise" },
              { name: 'Challenges et certifications', ects: 1, code: 'plu4001', match: 'challenges' },
              { name: 'Préparation recherche stage', ects: 1, code: 'ENT4305', match: 'recherche de stage' },
              { name: 'Cap Projet', ects: 7, code: 'PLU4190', match: 'projet scientifique|cap ?projet' },
            ],
          },
        ],
      },
      {
        id: 'S8',
        name: 'Semestre 8',
        blocks: [
          {
            id: 'tc',
            name: 'Tronc commun',
            ects: 11,
            modules: [
              { name: 'Machine Learning', ects: 3.5, match: 'machine learning' },
              { name: 'Développement durable, RSE et sobriété numérique', ects: 2, match: 'd[ée]veloppement durable|rse|sobri' },
              { name: 'Colloque', ects: 1, match: 'colloque' },
              { name: 'NoSQL', ects: 2.5, match: 'nosql' },
              { name: 'Programmation GPU', ects: 2, match: 'gpu' },
              { name: 'Challenges et certifications', ects: 1, match: 'challenges' },
              { name: 'Anglais renforcé', ects: 0, match: 'anglais' },
            ],
          },
          { id: 'maj', name: 'Majeure', ects: 6, flexible: true, note: '2 à 4 modules de 0,5 à 3,5 ECTS.', modules: [] },
          {
            id: 'pe',
            name: 'Projet & Entreprise',
            ects: 13,
            modules: [
              { name: 'Colloque', ects: 1, match: 'colloque' },
              { name: 'Cap Projet', ects: 12, match: 'projet scientifique|cap ?projet' },
            ],
          },
        ],
      },
    ],
  },
];

const presetById = (id) => PRESETS.find((p) => p.id === id) || null;

function shortnameOf(s, sub) {
  return (sub.courseId && s.courses[sub.courseId]?.shortname) || '';
}

function matches(s, sub, mod) {
  const short = shortnameOf(s, sub);
  if (mod.code && short.toLowerCase().includes(mod.code.toLowerCase())) return true;
  return !!mod.match && new RegExp(mod.match, 'i').test(sub.name);
}

// Construit la maquette du semestre choisi, chaque module relié à une matière (ou non).
// s.curriculum = { preset, semester, overrides: { [blockId/moduleName]: { ects, subjectId } } }
export function curriculumOf(s) {
  const cfg = s.curriculum === false ? null : s.curriculum || defaultCurriculum(s);
  const preset = cfg && presetById(cfg.preset);
  if (!preset) return null;
  const sem = preset.semesters.find((x) => x.id === cfg.semester) || preset.semesters[0];
  const subs = activeSubjects(s).filter((x) => x.kind !== 'perso');
  const used = new Set();
  const blocks = sem.blocks.map((b) => {
    let modules = b.modules.map((m) => {
      const key = `${b.id}/${m.name}`;
      const o = cfg.overrides?.[key] || {};
      const sub = o.subjectId ? subs.find((x) => x.id === o.subjectId) : subs.find((x) => !used.has(x.id) && matches(s, x, m));
      if (sub) used.add(sub.id);
      return { key, name: m.name, ects: o.ects ?? m.ects, official: m.ects, sub: sub || null, estimated: false };
    });
    if (b.flexible) {
      // Majeure : toutes les matières du bloc (repérées par le code du bloc dans le nom court Moodle).
      const found = subs.filter((x) => !used.has(x.id) && b.blockCode && b.blockCode.test(shortnameOf(s, x)));
      const share = found.length ? Math.round((b.ects / found.length) * 2) / 2 : 0;
      modules = found.map((sub) => {
        used.add(sub.id);
        const key = `${b.id}/${sub.name}`;
        const o = cfg.overrides?.[key] || {};
        return { key, name: sub.name, ects: o.ects ?? share, official: null, sub, estimated: o.ects == null };
      });
    }
    return { id: b.id, name: b.name, ects: b.ects, note: b.note || null, modules };
  });
  return { preset, semester: sem, blocks, rules: preset.rules };
}

// ECTS d'une matière selon la maquette (null si elle n'y figure pas).
export function ectsFor(s, subjectId) {
  const c = curriculumOf(s);
  if (!c) return null;
  for (const b of c.blocks) for (const m of b.modules) if (m.sub?.id === subjectId) return m.ects;
  return null;
}

// Moyenne et validation de chaque bloc (moyenne pondérée ≥ blockMin et chaque module ≥ moduleMin).
export function blockResults(s, averageOf) {
  const c = curriculumOf(s);
  if (!c) return null;
  const { blockMin, moduleMin } = c.rules;
  const blocks = c.blocks.map((b) => {
    const mods = b.modules.map((m) => ({ ...m, avg: m.sub ? averageOf(m.sub) : null }));
    const graded = mods.filter((m) => m.avg != null && m.ects > 0);
    const w = graded.reduce((n, m) => n + m.ects, 0);
    const avg = w ? graded.reduce((n, m) => n + m.ects * m.avg, 0) / w : null;
    const weak = mods.filter((m) => m.avg != null && m.avg < moduleMin);
    const status = avg == null ? 'pending' : avg >= blockMin && !weak.length ? 'ok' : 'risk';
    return { ...b, modules: mods, avg, weak, status, gradedEcts: w };
  });
  const totalEcts = blocks.reduce((n, b) => n + b.ects, 0);
  const secured = blocks.filter((b) => b.status === 'ok').reduce((n, b) => n + b.ects, 0);
  return { ...c, blocks, totalEcts, secured };
}

export function defaultCurriculum(s) {
  // Repère la maquette d'après les noms courts Moodle (ex. « …_FISE_4A_S07_… »).
  const shorts = Object.values(s.courses || {}).map((c) => c.shortname || '').join(' ');
  if (!/4A/.test(shorts)) return null;
  return { preset: PRESETS[0].id, semester: /_S08_/.test(shorts) && !/_S07_/.test(shorts) ? 'S8' : 'S7', overrides: {} };
}
