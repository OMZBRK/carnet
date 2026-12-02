// Page « Perso » : formations suivies en dehors des cours (MOOC, certifications) et projets personnels.
import { html, icon, progressBar, emptyState, toast } from '../ui.js';
import { getState, update, uid } from '../store.js';
import { subjectProgress, focusMinutes, newSubject, newChapter, newProject, projectProgress, STATUS_GLYPH, PROJECT_STATUS } from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import * as D from '../dates.js';

export const title = 'Perso';

// Repéré dans les mails : module PLU4001, partenariat ESIEA × Google Cloud.
const GOOGLE_CLOUD = {
  name: 'Google Cloud Engineering Certificate',
  provider: 'Google Skills · module PLU4001',
  url: 'https://www.skills.google',
  examDate: '2027-03-07',
  note: "Parcours choisi pour le module PLU4001 « Challenges et certifications » (partenariat ESIEA × Google Cloud). Environ 70 h de cours, labs et évaluations. Accès au programme Google Cloud Career Launchpad jusqu'au 7 mars 2027. Prépare la certification Associate Cloud Engineer (−50 % sur l'examen de 125 $ grâce à l'ESIEA).",
  modules: [
    ['Infrastructure Google Cloud', 10],
    ['Compute Engine et machines virtuelles', 10],
    ['Réseaux et VPC', 10],
    ['IAM et gestion des accès', 10],
    ['Stockage', 10],
    ['Kubernetes et GKE', 10],
    ['Automatisation et Terraform', 10],
    ['Préparation Associate Cloud Engineer (optionnel)', 8],
  ],
};

const CARNET_PROJECT = {
  title: 'Carnet',
  link: 'https://github.com/OMZBRK/carnet',
  notes: 'Tableau de bord de révision relié à Moodle, SAND et Claude. Projet portfolio.',
  tasks: ['Vidéos par chapitre', 'Projets et formations perso', 'Captures d’écran pour le README', 'Version mobile'],
};

export const formations = (s) => s.subjects.filter((x) => x.kind === 'perso' && !x.archived);
export const personalProjects = (s) => s.projects.filter((p) => p.kind === 'perso');

export function formationStats(s, sub) {
  const hours = sub.hours || sub.chapters.reduce((n, c) => n + (c.hours || 0), 0);
  const doneMin = focusMinutes(s, { subjectId: sub.id });
  const pr = subjectProgress(sub);
  const deadline = sub.examDate ? D.parseDay(sub.examDate) : null;
  const daysLeft = deadline ? D.daysBetween(new Date(), deadline) : null;
  const remaining = Math.max(0, hours - doneMin / 60);
  const perWeek = daysLeft != null && daysLeft > 0 ? remaining / Math.max(1, daysLeft / 7) : null;
  return { hours, doneH: doneMin / 60, pr, deadline, daysLeft, remaining, perWeek };
}

function formationCard(s, sub) {
  const st = formationStats(s, sub);
  const pct = st.hours ? Math.min(1, st.doneH / st.hours) : st.pr.pct;
  const next = sub.chapters.find((c) => c.state < 2);
  const deliverable = /PLU4001/.test(sub.provider || '') ? s.projects.find((p) => /Livrable S7-FISE-PARIS/i.test(p.title)) : null;
  return html`<article class="perso-card">
    <div class="perso-top">
      <div><h3>${sub.name}</h3><p class="muted">${sub.provider || 'Formation'}${st.deadline ? ` · jusqu'au ${D.F.long.format(st.deadline)}` : ''}</p></div>
      ${st.deadline && st.daysLeft >= 0 ? html`<span class="sc-count ${st.daysLeft <= 14 ? 'is-soon' : ''}">${D.countdown(st.deadline)}</span>` : ''}
    </div>
    <div class="perso-progress">
      <div class="perso-nums"><strong>${D.minutesLabel(st.doneH * 60)}</strong><span>sur ${st.hours ? `${st.hours} h` : '—'}</span><span class="muted">· ${st.pr.mastered}/${st.pr.total} modules terminés</span></div>
      ${progressBar(pct)}
      ${st.perWeek != null ? html`<p class="muted">Rythme conseillé : <strong>${st.perWeek < 1 ? `${Math.round(st.perWeek * 60)} min` : `${st.perWeek.toFixed(1).replace('.', ',')} h`}</strong> par semaine pour finir à temps.</p>` : ''}
      ${next ? html`<p class="muted">Prochain module : <strong>${next.title}</strong></p>` : ''}
      ${deliverable ? html`<p class="muted">Livrable Moodle : <a class="link-btn" href="#/projects" data-action="project:open" data-id="${deliverable.id}">${deliverable.title}</a> · ${D.dueLabel(deliverable.due)}</p>` : ''}
    </div>
    <div class="actions-row">
      ${sub.url ? html`<a class="btn btn-primary btn-sm" href="${sub.url}" target="_blank" rel="noopener">Ouvrir la plateforme ${icon('external', 12)}</a>` : ''}
      <button class="btn btn-secondary btn-sm" data-action="timer:start-for" data-subject="${sub.id}">${icon('play', 11)} Session</button>
      <button class="btn btn-ghost btn-sm" data-action="perso:log" data-id="${sub.id}" data-min="30" title="Ajouter du temps passé sur la plateforme">+30 min</button>
      <button class="btn btn-ghost btn-sm" data-action="perso:log" data-id="${sub.id}" data-min="60">+1 h</button>
      <button class="btn btn-ghost btn-sm" data-action="subject:open" data-id="${sub.id}">Modules et vidéos</button>
    </div>
  </article>`;
}

function projectCard(s, p) {
  const prog = projectProgress(p);
  const done = p.tasks.filter((t) => t.done).length;
  return html`<button class="reset perso-card perso-project" data-action="project:open" data-id="${p.id}">
    <div class="perso-top">
      <div><h3>${p.title}</h3><p class="muted">${PROJECT_STATUS[p.status]}${p.due ? ` · ${D.dueLabel(p.due)}` : ''}</p></div>
      <span class="glyph g-${STATUS_GLYPH[p.status]}">${p.status === 'done' ? icon('check', 9) : ''}</span>
    </div>
    ${p.notes ? html`<p class="perso-desc">${p.notes.slice(0, 180)}${p.notes.length > 180 ? '…' : ''}</p>` : ''}
    <div class="perso-progress">${progressBar(prog)}<span class="muted">${p.tasks.length ? `${done}/${p.tasks.length} tâches` : 'Aucune tâche'}${p.link ? html` · ${icon('link', 11)} ${p.link.replace(/^https?:\/\//, '')}` : ''}</span></div>
  </button>`;
}

export function render() {
  const s = getState();
  const forms = formations(s);
  const projects = personalProjects(s);
  const hasGoogle = forms.some((f) => /google cloud/i.test(f.name));
  const hasCarnet = projects.some((p) => /^carnet$/i.test(p.title));
  const weekMin = forms.reduce((n, f) => n + focusMinutes(s, { subjectId: f.id, since: D.startOfWeek().getTime() }), 0);

  return html`
    <header class="page-head">
      <div><p class="eyebrow">Formations et projets personnels${weekMin ? ` · ${D.minutesLabel(weekMin)} cette semaine` : ''}</p><h1>Perso</h1></div>
      <div class="head-actions">
        <button class="btn btn-secondary btn-sm" data-action="perso:new-formation">${icon('plus', 13)} Formation</button>
        <button class="btn btn-secondary btn-sm" data-action="perso:new-project">${icon('plus', 13)} Projet perso</button>
        <a class="btn btn-primary btn-sm" href="#/entretien">${icon('target', 13)} Entretiens</a>
      </div>
    </header>

    <section class="group">
      <h3 class="group-title">Formations<span>${forms.length}</span></h3>
      ${!hasGoogle
        ? html`<div class="notice">${icon('sparkle')}<div><strong>Repéré dans tes mails : Google Cloud Engineering Certificate</strong> (module PLU4001, environ 70 h, accès jusqu'au 7 mars 2027).</div>
            <button class="btn btn-primary btn-sm" data-action="perso:add-google" style="margin-left:auto">Ajouter</button></div>`
        : ''}
      ${forms.length ? html`<div class="perso-grid">${forms.map((f) => formationCard(s, f))}</div>` : hasGoogle ? '' : emptyState({ text: 'Ajoute une formation (MOOC, certification, cours en ligne) pour suivre tes heures et ton rythme.' })}
    </section>

    <section class="group">
      <h3 class="group-title">Projets perso<span>${projects.length}</span></h3>
      ${!hasCarnet
        ? html`<div class="notice">${icon('layers')}<div><strong>Carnet</strong> est lui-même un projet de portfolio. Suis-le ici avec ses prochaines étapes.</div>
            <button class="btn btn-secondary btn-sm" data-action="perso:add-carnet" style="margin-left:auto">Ajouter</button></div>`
        : ''}
      ${projects.length ? html`<div class="perso-grid">${projects.map((p) => projectCard(s, p))}</div>` : emptyState({ text: 'Tes projets personnels (side projects, hackathons, portfolio) apparaîtront ici.' })}
    </section>`;
}

registerLayer('formation-new', () => html`<div class="drawer">
  <div class="drawer-head"><span class="kicker">Nouvelle formation</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
  <div class="drawer-body">
    <div class="form-grid">
      <label>Nom<input class="input" id="nf-name" placeholder="Ex. CS50 Introduction to Computer Science" autofocus /></label>
      <label>Plateforme<input class="input" id="nf-provider" placeholder="Ex. edX, Coursera, Google Skills" /></label>
      <label>Lien<input class="input" id="nf-url" placeholder="https://…" /></label>
      <label>Date de fin visée<input class="input" type="date" id="nf-date" /></label>
      <label>Modules <span class="muted">(un par ligne, durée en heures facultative : « Réseaux ; 6 »)</span><textarea class="bulk" id="nf-modules" placeholder="Module 1 ; 5&#10;Module 2 ; 8"></textarea></label>
    </div>
  </div>
  <div class="drawer-foot"><span></span><button class="btn btn-primary btn-sm" data-action="perso:create-formation">Créer la formation</button></div>
</div>`);

on({
  'perso:log': (el) => {
    const minutes = Number(el.dataset.min);
    update((s) => s.focus.push({ id: uid(), subjectId: el.dataset.id, start: Date.now() - minutes * 60000, minutes, manual: true }));
    toast(`${minutes} min ajoutées`);
  },
  'perso:add-google': () => {
    const sub = newSubject({
      name: GOOGLE_CLOUD.name,
      kind: 'perso',
      provider: GOOGLE_CLOUD.provider,
      url: GOOGLE_CLOUD.url,
      examDate: GOOGLE_CLOUD.examDate,
      note: GOOGLE_CLOUD.note,
      hours: GOOGLE_CLOUD.modules.reduce((n, [, h]) => n + h, 0),
      chapters: GOOGLE_CLOUD.modules.map(([t, h]) => ({ ...newChapter(t), hours: h })),
    });
    update((s) => s.subjects.push(sub));
    toast('Formation Google Cloud ajoutée');
  },
  'perso:add-carnet': () => {
    const p = newProject({
      title: CARNET_PROJECT.title,
      kind: 'perso',
      link: CARNET_PROJECT.link,
      notes: CARNET_PROJECT.notes,
      status: 'doing',
      tasks: CARNET_PROJECT.tasks.map((text) => ({ id: uid(), text, done: false })),
    });
    update((s) => s.projects.push(p));
  },
  'perso:new-project': () => {
    const p = newProject({ title: 'Nouveau projet perso', kind: 'perso' });
    update((s) => s.projects.push(p));
    openLayer({ type: 'project', id: p.id });
    setTimeout(() => document.getElementById('p-title')?.select(), 120);
  },
  'perso:new-formation': () => openLayer({ type: 'formation-new', id: 'new' }),
  'perso:create-formation': () => {
    const val = (id) => document.getElementById(id)?.value.trim() || '';
    const name = val('nf-name');
    if (!name) {
      toast('Donne un nom à la formation.', 'error');
      return;
    }
    const chapters = val('nf-modules')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [t, h] = l.split(/\s*;\s*/);
        return { ...newChapter(t.replace(/^[-•*]\s*/, '')), hours: Number(String(h || '').replace(',', '.')) || null };
      });
    const sub = newSubject({
      name,
      kind: 'perso',
      provider: val('nf-provider'),
      url: val('nf-url'),
      examDate: val('nf-date') || null,
      hours: chapters.reduce((n, c) => n + (c.hours || 0), 0) || null,
      chapters,
    });
    update((s) => s.subjects.push(sub));
    closeLayer();
    toast('Formation créée');
  },
});

