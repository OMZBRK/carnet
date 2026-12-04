// Carrière : suivi des candidatures de stage, préparations d'entretien, et projets vitrine
// (ce que chaque projet perso montre à un recruteur). Utilisé par la page « perso ».
import { html, icon, emptyState, toast } from '../ui.js';
import { getState, update, uid } from '../store.js';
import { newProject } from '../model.js';
import { on } from '../actions.js';
import { registerLayer, openLayer, closeLayer } from '../layer.js';
import { armedButton, confirmArmed } from './shared.js';
import { newInterview } from './entretien.js';
import * as D from '../dates.js';

export const STATUSES = [
  ['todo', 'À envoyer'],
  ['sent', 'Envoyée'],
  ['followup', 'Relance'],
  ['interview', 'Entretien'],
  ['refused', 'Refus'],
  ['accepted', 'Acceptée'],
];
const statusLabel = (k) => STATUSES.find(([v]) => v === k)?.[1] || k;

// Colonnes de la vue : les statuts « en attente » sont regroupés.
const COLUMNS = [
  { id: 'todo', label: 'À envoyer', statuses: ['todo'] },
  { id: 'wait', label: 'En attente de réponse', statuses: ['sent', 'followup'] },
  { id: 'interview', label: 'Entretien', statuses: ['interview'] },
  { id: 'closed', label: 'Terminées', statuses: ['refused', 'accepted'] },
];

const FOLLOWUP_DAYS = 8; // relance conseillée 7 à 10 jours après l'envoi

export function newApplication(fields = {}) {
  return { id: uid(), company: '', role: '', url: '', sentAt: null, status: 'todo', nextAction: '', nextDate: null, notes: '', verify: false, interviewId: null, createdAt: Date.now(), ...fields };
}

// Candidatures connues (mails et dossier OneDrive), à vérifier par Omar.
const KNOWN = () => [
  newApplication({
    company: 'Pernod Ricard',
    role: 'Stage Data Sciences · équipe Data & AI · 6 mois (mars–août 2027)',
    url: 'https://www.jobteaser.com/fr/job-offers/8e90bd8e-db91-4b9f-a6bd-e52db1fa669d-pernod-ricard-internship-data-sciences-intern-paris-march-2027',
    sentAt: new Date(2026, 10, 24).getTime(),
    status: 'sent',
    verify: true,
    notes: 'Lettre datée du 24 novembre 2026. Retours de la simulation du 2 déc. : retravailler CV et lettre (voir la carte « CV et lettre Pernod Ricard · version 2 »).',
  }),
  newApplication({
    company: 'Cisco France',
    role: 'Stage AI engineer',
    url: '',
    sentAt: null,
    status: 'sent',
    verify: true,
    notes: 'Offre trouvée sur JobTeaser. Date d’envoi inconnue : à compléter.',
  }),
];

// Pré-remplissage unique : `applications` vaut null tant qu'il n'a jamais été fait.
export function seedApplications(s) {
  if (s.applications !== null && s.applications !== undefined) return;
  queueMicrotask(() => update((x) => {
    if (x.applications == null) x.applications = KNOWN();
  }));
}

const apps = (s) => s.applications || [];

// Prochaine action d'une candidature : celle saisie, sinon une relance conseillée.
export function nextStep(a) {
  if (a.nextAction || a.nextDate) return { text: a.nextAction || 'À faire', date: a.nextDate, manual: true };
  if (a.status === 'todo') return { text: 'Envoyer la candidature', date: null };
  if ((a.status === 'sent' || a.status === 'followup') && a.sentAt) {
    const due = a.sentAt + FOLLOWUP_DAYS * D.DAY;
    return { text: a.status === 'followup' ? 'Attendre la réponse ou relancer une 2e fois' : 'Relancer par mail', date: due, suggested: true };
  }
  if (a.status === 'sent') return { text: 'Compléter la date d’envoi', date: null };
  if (a.status === 'interview') return { text: 'Préparer l’entretien', date: null };
  return null;
}

const shortDate = (t) => (t ? D.F.short.format(new Date(t)) : '');
const dateInput = (t) => (t ? D.dayKey(new Date(t)) : '');

// ---------------------------------------------------------------- synthèse

export function careerSummary(s) {
  const list = apps(s);
  const active = list.filter((a) => !['refused', 'accepted'].includes(a.status));
  const past = s.interviews.filter((iv) => iv.date && iv.date < Date.now());
  const steps = active
    .map((a) => ({ a, st: nextStep(a) }))
    .filter((x) => x.st)
    .sort((x, y) => (x.st.date || Infinity) - (y.st.date || Infinity));
  const next = steps[0];
  const parts = [`${list.length} candidature${list.length > 1 ? 's' : ''}`, `${past.length} entretien${past.length > 1 ? 's' : ''} passé${past.length > 1 ? 's' : ''}`];
  return html`<p class="car-summary">${parts.join(' · ')}${next
    ? html` · prochaine action : <button class="link-btn" data-action="car:open" data-id="${next.a.id}">${next.st.text} (${next.a.company})</button>${next.st.date ? `, ${D.dueLabel(next.st.date).toLowerCase()}` : ''}`
    : ''}</p>`;
}

// ---------------------------------------------------------------- candidatures

function appCard(a) {
  const st = nextStep(a);
  const late = st?.date && st.date < Date.now();
  return html`<button class="reset car-app" data-action="car:open" data-id="${a.id}">
    <span class="car-app-top"><strong>${a.company || 'Entreprise ?'}</strong>${a.verify ? html`<span class="pill pill-ghost">à vérifier</span>` : ''}</span>
    <span class="car-app-role">${a.role || 'Poste à préciser'}</span>
    <span class="car-app-meta">${a.sentAt && a.status === 'sent' ? `Envoyée le ${shortDate(a.sentAt)}` : `${statusLabel(a.status)}${a.sentAt ? ` · envoyée le ${shortDate(a.sentAt)}` : ''}`}</span>
    ${st ? html`<span class="car-next ${late ? 'late' : ''}">${icon(late ? 'alert' : 'arrowR', 12)} ${st.text}${st.date ? ` · ${shortDate(st.date)}` : ''}</span>` : ''}
  </button>`;
}

export function applicationsSection(s) {
  const list = apps(s);
  const tools = s.projects.filter((p) => p.kind === 'perso' && /\b(cv|lettre)\b/i.test(p.title) && p.status !== 'done');
  return html`<section class="group">
    <h3 class="group-title">Candidatures de stage<span>${list.length}</span></h3>
    ${tools.map((p) => html`<div class="notice">${icon('files')}<div><strong>Outils de candidature :</strong> ${p.title} · ${p.tasks.filter((t) => t.done).length}/${p.tasks.length} corrections faites.</div>
      <button class="btn btn-secondary btn-sm" data-action="project:open" data-id="${p.id}" style="margin-left:auto">Ouvrir</button></div>`)}
    ${list.length
      ? html`<div class="car-board">${COLUMNS.map((c) => {
          const items = list.filter((a) => c.statuses.includes(a.status));
          return html`<div class="car-col"><div class="car-col-head">${c.label}<span>${items.length}</span></div>${items.length ? items.map(appCard) : html`<p class="faint car-empty">—</p>`}</div>`;
        })}</div>`
      : emptyState({ text: 'Suis ici chaque candidature : envoi, relance, entretien, réponse.', action: 'car:new', label: 'Ajouter une candidature' })}
  </section>`;
}

// ---------------------------------------------------------------- entretiens

export function interviewsSection(s) {
  const list = s.interviews.slice().sort((a, b) => (b.date || 0) - (a.date || 0));
  return html`<section class="group">
    <div class="group-title car-title"><span>Entretiens<span>${list.length}</span></span>
      <button class="btn btn-secondary btn-sm" data-action="car:interview-new">${icon('plus', 13)} Préparation</button></div>
    ${list.length
      ? html`<div class="list">${list.map((iv) => {
          const past = iv.date && iv.date < Date.now();
          const worked = new Set((iv.practice || []).map((x) => x.qid)).size;
          return html`<a class="grade-row car-iv" href="#/entretien/${iv.id}">
            <span class="gr-name"><strong>${iv.title}</strong><span>${iv.date ? `${D.capitalize(D.F.full.format(new Date(iv.date)))}` : 'Date à fixer'}${iv.company ? ` · ${iv.company}` : ''}</span></span>
            <span class="car-iv-meta">${past ? (iv.debrief ? 'Passé · retours notés' : 'Passé') : 'À venir'} · ${worked}/${(iv.questions || []).length} questions travaillées</span>
          </a>`;
        })}</div>`
      : emptyState({ text: 'Crée une préparation depuis une candidature : pitch, questions probables, simulation corrigée.' })}
  </section>`;
}

// ---------------------------------------------------------------- projets vitrine

// Projets lus dans le CV d'Omar, proposés s'ils ne sont pas encore suivis.
const SHOWCASE = [
  {
    title: 'Carnet',
    link: 'https://github.com/OMZBRK/carnet',
    pitch: 'Je sais concevoir un produit utile de bout en bout et intégrer un LLM proprement (sorties JSON vérifiées, données locales).',
  },
  {
    title: 'Reborn Roleplay',
    link: 'https://github.com/OMZBRK/reborn-roleplay',
    notes: 'Plateforme de jeu multijoueur en ligne (lead developer, depuis 2024) : serveur Java, launcher Tauri + React, API NestJS, coordination d’équipe (Trello, Miro).',
    pitch: 'Je sais piloter une équipe et une base de code réelle : spécifications, suivi, livraisons régulières.',
  },
  {
    title: 'MarketScope',
    link: '',
    notes: 'Application web qui relie l’actualité aux cours de bourse avec des données réelles (API Twelve Data, Finnhub).',
    pitch: 'Je sais exploiter des API de données réelles et les rendre lisibles : un premier pas concret vers l’analyse de données.',
  },
];
const DEFAULT_PITCH = Object.fromEntries(SHOWCASE.map((x) => [x.title.toLowerCase(), x.pitch]));

export const showcaseProjects = (s) => s.projects.filter((p) => p.kind === 'perso' && !/\b(cv|lettre)\b/i.test(p.title));

export function showcaseSection(s, projectCard) {
  const list = showcaseProjects(s);
  const have = new Set(list.map((p) => p.title.toLowerCase()));
  const missing = SHOWCASE.filter((x) => !have.has(x.title.toLowerCase()));
  return html`<section class="group">
    <div class="group-title car-title"><span>Projets vitrine<span>${list.length}</span></span>
      <button class="btn btn-secondary btn-sm" data-action="perso:new-project">${icon('plus', 13)} Projet</button></div>
    <p class="muted car-help">Ce que tu montres sur ton CV et en entretien. Pour chacun, une phrase : ce que ça prouve à un recruteur.</p>
    ${missing.length
      ? html`<div class="notice">${icon('layers')}<div>Repérés dans ton CV : <strong>${missing.map((x) => x.title).join(', ')}</strong>.</div>
          <button class="btn btn-secondary btn-sm" data-action="car:add-showcase" style="margin-left:auto">Ajouter</button></div>`
      : ''}
    ${list.length
      ? html`<div class="perso-grid">${list.map(
          (p) => html`<div class="car-show">
            ${projectCard(s, p)}
            <label class="car-pitch"><span>Ce que ça montre à un recruteur</span>
              <textarea class="notes" rows="2" data-input="car:pitch" data-id="${p.id}" placeholder="Ex. je sais mener un projet de bout en bout…">${p.pitch ?? DEFAULT_PITCH[p.title.toLowerCase()] ?? ''}</textarea></label>
          </div>`,
        )}</div>`
      : ''}
  </section>`;
}

// ---------------------------------------------------------------- tiroir d'une candidature

registerLayer('application', (L) => {
  const s = getState();
  const a = apps(s).find((x) => x.id === L.id);
  if (!a) return null;
  const st = nextStep(a);
  const iv = a.interviewId ? s.interviews.find((x) => x.id === a.interviewId) : null;
  const field = (label, inner) => html`<div class="prop"><span class="prop-label">${label}</span><div class="prop-value">${inner}</div></div>`;
  return html`<div class="drawer">
    <div class="drawer-head"><span class="kicker">${icon('target', 13)} Candidature</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <input class="title-input" id="car-company" value="${a.company}" placeholder="Entreprise" data-input="car:field" data-id="${a.id}" data-field="company" />
      ${a.verify ? html`<div class="notice">${icon('alert')}<div>Pré-remplie depuis tes mails et documents : vérifie les infos.</div><button class="btn btn-secondary btn-sm" data-action="car:verified" data-id="${a.id}" style="margin-left:auto">C'est vérifié</button></div>` : ''}
      <div class="props">
        ${field('Poste', html`<input class="input input-sm car-wide" value="${a.role}" placeholder="Intitulé du stage" data-input="car:field" data-id="${a.id}" data-field="role" />`)}
        ${field('Offre', html`<input class="input input-sm car-wide" value="${a.url}" placeholder="Lien de l'offre" data-input="car:field" data-id="${a.id}" data-field="url" />${a.url ? html`<a class="icon-btn" href="${a.url}" target="_blank" rel="noopener" title="Ouvrir l'offre">${icon('external', 14)}</a>` : ''}`)}
        ${field('Statut', html`<select class="select input-sm" data-change="car:status" data-id="${a.id}">${STATUSES.map(([v, l]) => html`<option value="${v}" ${v === a.status ? 'selected' : ''}>${l}</option>`)}</select>`)}
        ${field('Envoyée le', html`<input class="input input-sm" type="date" value="${dateInput(a.sentAt)}" data-change="car:date" data-id="${a.id}" data-field="sentAt" />`)}
        ${field('Prochaine action', html`<input class="input input-sm car-wide" value="${a.nextAction}" placeholder="${st && !st.manual ? st.text : 'Ex. relancer par mail'}" data-input="car:field" data-id="${a.id}" data-field="nextAction" />`)}
        ${field('Pour le', html`<input class="input input-sm" type="date" value="${dateInput(a.nextDate)}" data-change="car:date" data-id="${a.id}" data-field="nextDate" />${st?.suggested ? html`<span class="muted">relance conseillée le ${shortDate(st.date)}</span>` : ''}`)}
      </div>
      <section class="drawer-section">
        <div class="section-head"><h3>Entretien</h3></div>
        ${iv
          ? html`<a class="btn btn-primary btn-sm" href="#/entretien/${iv.id}" data-action="layer:close">${icon('play', 10)} Ouvrir la préparation</a>`
          : html`<button class="btn btn-secondary btn-sm" data-action="car:prepare" data-id="${a.id}">Préparer un entretien pour cette candidature</button>`}
      </section>
      <section class="drawer-section">
        <div class="section-head"><h3>Notes</h3></div>
        <textarea class="notes" data-input="car:field" data-id="${a.id}" data-field="notes" placeholder="Contact, échanges, impressions…">${a.notes}</textarea>
      </section>
    </div>
    <div class="drawer-foot"><span class="muted" style="font-size:12px">Ajoutée le ${shortDate(a.createdAt)}</span>
      ${armedButton(`car-del-${a.id}`, 'Supprimer', 'Confirmer', 'car:delete', a.id)}</div>
  </div>`;
});

// ---------------------------------------------------------------- actions

function withApp(id, fn, opts) {
  update((s) => {
    const a = (s.applications || []).find((x) => x.id === id);
    if (a) fn(a, s);
  }, opts);
}

on({
  'car:open': (el) => openLayer({ type: 'application', id: el.dataset.id }),
  'car:new': () => {
    const a = newApplication();
    update((s) => (s.applications = [...(s.applications || []), a]));
    openLayer({ type: 'application', id: a.id });
    setTimeout(() => document.getElementById('car-company')?.focus(), 120);
  },
  'car:field': (el) => withApp(el.dataset.id, (a) => (a[el.dataset.field] = el.value), { silent: true }),
  'car:date': (el) => withApp(el.dataset.id, (a) => (a[el.dataset.field] = el.value ? D.parseDay(el.value).getTime() : null)),
  'car:status': (el) =>
    withApp(el.dataset.id, (a) => {
      a.status = el.value;
      if (el.value === 'sent' && !a.sentAt) a.sentAt = D.startOfDay().getTime();
      // La prochaine action saisie ne vaut plus forcément après un changement de statut.
      a.nextAction = '';
      a.nextDate = null;
    }),
  'car:verified': (el) => withApp(el.dataset.id, (a) => (a.verify = false)),
  'car:delete': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => (s.applications = (s.applications || []).filter((x) => x.id !== el.dataset.id)));
    closeLayer();
    toast('Candidature supprimée');
  },
  'car:prepare': (el) => {
    const a = apps(getState()).find((x) => x.id === el.dataset.id);
    if (!a) return;
    const iv = newInterview({
      title: `Entretien · ${a.company || 'stage'}`,
      role: a.role,
      company: a.company,
      date: a.status === 'interview' && a.nextDate ? a.nextDate : null,
    });
    update((s) => {
      s.interviews.push(iv);
      const x = (s.applications || []).find((y) => y.id === a.id);
      if (x) {
        x.interviewId = iv.id;
        if (x.status === 'sent' || x.status === 'followup' || x.status === 'todo') x.status = 'interview';
      }
    });
    closeLayer();
    location.hash = `#/entretien/${iv.id}`;
  },
  'car:interview-new': () => {
    const iv = newInterview({ title: 'Nouvel entretien' });
    update((s) => s.interviews.push(iv));
    location.hash = `#/entretien/${iv.id}`;
  },
  'car:pitch': (el) =>
    update(
      (s) => {
        const p = s.projects.find((x) => x.id === el.dataset.id);
        if (p) p.pitch = el.value;
      },
      { silent: true },
    ),
  'car:add-showcase': () => {
    const s = getState();
    const have = new Set(showcaseProjects(s).map((p) => p.title.toLowerCase()));
    const add = SHOWCASE.filter((x) => !have.has(x.title.toLowerCase())).map((x) =>
      newProject({ title: x.title, kind: 'perso', link: x.link, notes: x.notes || '', pitch: x.pitch, status: 'doing' }),
    );
    update((st) => st.projects.push(...add));
    toast(`${add.length} projet${add.length > 1 ? 's' : ''} ajouté${add.length > 1 ? 's' : ''}`);
  },
});

