// Page « Notes » : moyennes par matière, coefficients, barèmes, objectifs et progression.
import { html, raw, icon, emptyState, toast } from '../ui.js';
import { getState, getMeta, ui, update, refresh } from '../store.js';
import { findSubject } from '../model.js';
import { on } from '../actions.js';
import { api } from '../api.js';
import { registerLayer, openLayer } from '../layer.js';
import { overview, subjectAverage, timeline, gradingOf, ensureGrading, newComponent, fmt, CAPPROJET } from '../grades.js';
import { PRESETS, curriculumOf, ectsFor, defaultCurriculum } from '../curriculum.js';
import { syncButton, armedButton, confirmArmed } from './shared.js';
import * as D from '../dates.js';

export const title = 'Notes';

function gauge(avg, target, threshold) {
  const pct = avg == null ? 0 : Math.max(0, Math.min(1, avg / 20));
  return html`<div class="gauge">
    <span class="gauge-fill" style="width:${(pct * 100).toFixed(1)}%"></span>
    ${target != null ? html`<span class="gauge-mark" style="left:${(target / 20) * 100}%" title="Objectif ${fmt(target)}"></span>` : ''}
    ${threshold != null ? html`<span class="gauge-mark gauge-threshold" style="left:${(threshold / 20) * 100}%" title="Seuil ${fmt(threshold)}"></span>` : ''}
  </div>`;
}

// Courbe : chaque note (point) et la moyenne cumulée (ligne).
function chart(points) {
  if (points.length < 2) return emptyState({ text: 'La courbe apparaîtra dès que tu auras au moins deux notes datées.' });
  const W = 720;
  const H = 200;
  const P = { l: 34, r: 12, t: 12, b: 26 };
  const t0 = points[0].date;
  const t1 = points[points.length - 1].date;
  const x = (t) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
  const y = (g) => P.t + (1 - g / 20) * (H - P.t - P.b);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.cumulative).toFixed(1)}`).join(' ');
  const grid = [0, 5, 10, 15, 20]
    .map((g) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(g)}" y2="${y(g)}" class="ch-grid"/><text x="${P.l - 8}" y="${y(g) + 4}" class="ch-label" text-anchor="end">${g}</text>`)
    .join('');
  const dots = points
    .map((p) => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.grade).toFixed(1)}" r="3.5" class="ch-dot"><title>${p.subject} · ${p.name.replace(/[<&]/g, '')} : ${fmt(p.grade)}/20</title></circle>`)
    .join('');
  const ticks = [t0, (t0 + t1) / 2, t1]
    .map((t, i) => `<text x="${x(t)}" y="${H - 6}" class="ch-label" text-anchor="${['start', 'middle', 'end'][i]}">${D.F.short.format(new Date(t))}</text>`)
    .join('');
  return raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Progression des notes">${grid}<path d="${line}" class="ch-line"/>${dots}${ticks}</svg>
    <div class="ch-legend"><span><i class="lg-line"></i>Moyenne cumulée</span><span><i class="lg-dot"></i>Une note (sur 20)</span></div>`);
}

// Maquette : chaque bloc du semestre, sa moyenne pondérée par les ECTS et sa validation.
function blocksSection(b) {
  if (!b) return '';
  const { blockMin, moduleMin } = b.rules;
  const statusPill = (x) =>
    x.status === 'ok' ? html`<span class="pill">Validé pour l'instant</span>` : x.status === 'risk' ? html`<span class="pill pill-inv">À risque</span>` : html`<span class="pill pill-ghost">En attente de notes</span>`;
  return html`<section class="group">
    <div class="group-title curr-title">
      <span>Maquette · ${b.preset.school} ${b.preset.name} · ${b.semester.name}</span>
      <span class="seg seg-sm">${b.preset.semesters.map((x) => html`<button class="${x.id === b.semester.id ? 'on' : ''}" data-action="curr:semester" data-sem="${x.id}">${x.id}</button>`)}</span>
    </div>
    <p class="muted curr-rules">Un bloc est validé avec une moyenne ≥ ${fmt(blockMin)} et chaque module ≥ ${fmt(moduleMin)}. ${b.preset.yearRules} <span class="faint">Source : ${b.preset.source}.</span></p>
    <div class="curr-grid">
      ${b.blocks.map(
        (x) => html`<div class="card curr-block ${x.status}">
          <div class="curr-head"><div><h3>${x.name}</h3><span class="muted">${fmt(x.ects)} ECTS</span></div><div class="curr-avg"><strong>${fmt(x.avg, 2)}</strong><small>/20</small></div></div>
          ${statusPill(x)}
          ${x.note ? html`<p class="faint curr-note">${x.note}</p>` : ''}
          <ul class="curr-mods">
            ${x.modules.length
              ? x.modules.map(
                  (m) => html`<li class="${m.avg != null && m.avg < moduleMin ? 'weak' : ''}">
                    ${m.sub ? html`<button class="reset curr-mod" data-action="grades:open" data-id="${m.sub.id}">${m.name}</button>` : html`<span class="curr-mod faint">${m.name}</span>`}
                    ${x.id === 'maj' || m.estimated
                      ? html`<label class="curr-ects" title="ECTS (répartition estimée, modifiable)"><input type="number" min="0" max="10" step="0.5" class="input input-sm num-input" value="${m.ects}" data-change="curr:ects" data-key="${m.key}" />${m.estimated ? '≈' : ''}</label>`
                      : html`<span class="curr-ects">${fmt(m.ects)}</span>`}
                    <span class="curr-grade">${m.avg == null ? '—' : fmt(m.avg, 1)}</span>
                  </li>`,
                )
              : html`<li class="faint">Aucune matière reconnue dans ce bloc.</li>`}
          </ul>
        </div>`,
      )}
    </div>
  </section>`;
}

export function render() {
  const s = getState();
  const o = overview(s);
  const points = timeline(s);
  const synced = getMeta().moodle.connected;
  const head = html`<header class="page-head">
    <div><p class="eyebrow">Semestre en cours · notes Moodle et saisies</p><h1>Notes</h1></div>
    <div class="head-actions">${syncButton()}</div>
  </header>`;

  if (!o.rows.length) {
    return html`${head}${emptyState({
      large: true,
      title: 'Pas encore de notes',
      text: synced ? 'Lance une synchronisation Moodle pour récupérer ton carnet de notes.' : 'Connecte Moodle pour récupérer ton carnet de notes.',
      action: synced ? 'sync:moodle' : 'go',
      to: 'settings',
      label: synced ? 'Synchroniser' : 'Connecter Moodle',
    })}`;
  }

  const sorted = o.rows.slice().sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  const best = sorted.find((r) => r.avg != null);
  const risky = o.rows.filter((r) => r.avg != null && (r.avg < 10 || r.thresholdHit)).sort((a, b) => a.avg - b.avg);
  const gradedCount = o.rows.reduce((n, r) => n + r.graded, 0);

  const tiles = html`<section class="stats">
    <div class="tile"><span class="tile-label">Moyenne générale</span><span class="tile-value">${fmt(o.general)}<small>/20</small></span>
      <span class="tile-sub">${o.coefSet ? `pondérée par les ECTS${o.missingCoef ? ` · ${o.missingCoef} sans ECTS` : ''}` : 'non pondérée : ajoute les ECTS'}</span></div>
    <div class="tile"><span class="tile-label">Notes reçues</span><span class="tile-value">${gradedCount}</span><span class="tile-sub">sur ${o.rows.reduce((n, r) => n + r.total, 0)} épreuves connues</span></div>
    <div class="tile"><span class="tile-label">Meilleure matière</span><span class="tile-value">${best ? fmt(best.avg) : '—'}</span><span class="tile-sub">${best?.sub.name || '—'}</span></div>
    <div class="tile"><span class="tile-label">À surveiller</span><span class="tile-value">${risky.length}</span><span class="tile-sub">${risky[0] ? `${risky[0].sub.name} · ${fmt(risky[0].avg)}` : 'Tout est au-dessus de 10'}</span></div>
  </section>`;

  const rows = sorted.map((r) => {
    const cfg = gradingOf(s, r.sub.id);
    let hint = '';
    if (r.thresholdHit) hint = html`<span class="pill pill-inv">Sous le seuil : ${r.thresholdHit.name}</span>`;
    else if (r.needed != null && r.avg != null) {
      hint = r.needed <= 0 ? html`<span class="muted">Objectif ${fmt(r.target)} déjà assuré</span>` : r.needed > 20 ? html`<span class="muted">Objectif ${fmt(r.target)} hors d'atteinte</span>` : html`<span class="muted">Il te faut <strong>${fmt(r.needed, 1)}</strong> sur le reste pour ${fmt(r.target)}</span>`;
    } else if (r.avg == null) hint = html`<span class="muted">Aucune note pour l'instant</span>`;
    return html`<button class="reset grade-row" data-action="grades:open" data-id="${r.sub.id}">
      <span class="gr-name"><strong>${r.sub.name}</strong><span>${r.graded}/${r.total} épreuve${r.total > 1 ? 's' : ''} notée${r.graded > 1 ? 's' : ''}${r.coef != null ? ` · ${fmt(r.coef)} ECTS` : ''}</span></span>
      <span class="gr-gauge">${gauge(r.avg, r.target, cfg.threshold)}${hint}</span>
      <span class="gr-avg">${fmt(r.avg)}</span>
    </button>`;
  });

  const mocks = s.mockExams.slice(-6).reverse();
  return html`${head}${tiles}
    <section class="card" style="margin-bottom:20px">
      <div class="card-head"><div><h2>Progression</h2><p class="sub">${points.length} note${points.length > 1 ? 's' : ''} datée${points.length > 1 ? 's' : ''}</p></div></div>
      ${chart(points)}
    </section>
    ${blocksSection(o.blocks)}
    <section class="group">
      <h3 class="group-title">Par matière<span>${o.rows.length}</span></h3>
      <div class="list">${rows}</div>
    </section>
    ${mocks.length
      ? html`<section class="group"><h3 class="group-title">Partiels blancs<span>${s.mockExams.length}</span></h3>
        <div class="list">${mocks.map((m) => html`<div class="grade-row static"><span class="gr-name"><strong>${findSubject(s, m.subjectId)?.name || 'Matière'}</strong><span>${D.F.short.format(new Date(m.at))} · ${m.correct}/${m.n} bonnes réponses · ${m.minutes} min</span></span><span class="gr-gauge">${gauge(m.score, null, null)}</span><span class="gr-avg">${fmt(m.score, 1)}</span></div>`)}</div></section>`
      : ''}`;
}

// ---------------------------------------------------------------- tiroir d'une matière

registerLayer('grades', (L) => {
  const s = getState();
  const sub = findSubject(s, L.id);
  if (!sub) return null;
  const cfg = gradingOf(s, sub.id);
  const r = subjectAverage(s, sub);
  const ai = ui.bareme?.[sub.id];
  const isCap = /projet scientifique|cap ?projet/i.test(sub.name);
  return html`<div class="drawer">
    <div class="drawer-head"><span class="kicker">${icon('target', 13)} Notes</span><button class="icon-btn" data-action="layer:close" aria-label="Fermer">${icon('x')}</button></div>
    <div class="drawer-body">
      <h2 class="title-input" style="cursor:default">${sub.name}</h2>
      <div class="minis">
        <div class="mini"><span>Moyenne</span><strong>${fmt(r.avg)}</strong></div>
        <div class="mini"><span>Objectif</span><strong>${fmt(r.target)}</strong></div>
        <div class="mini"><span>${r.thresholdHit ? 'Seuil' : 'Il te faut'}</span><strong>${r.thresholdHit ? 'Atteint' : r.needed == null ? '—' : r.needed <= 0 ? 'OK' : r.needed > 20 ? '> 20' : fmt(r.needed, 1)}</strong></div>
        <div class="mini"><span>Notées</span><strong>${r.graded}/${r.total}</strong></div>
      </div>
      <div class="props">
        <div class="prop"><span class="prop-label">Coefficient</span><div class="prop-value"><input type="number" min="0" step="0.5" class="input input-sm num-input" value="${cfg.coef ?? ''}" placeholder="${ectsFor(s, sub.id) != null ? fmt(ectsFor(s, sub.id)) : 'ECTS'}" data-change="grades:coef" data-id="${sub.id}" /><span class="muted">${ectsFor(s, sub.id) != null ? `ECTS · ${fmt(ectsFor(s, sub.id))} d'après la maquette (laisse vide pour la garder)` : 'ECTS ou coefficient de la matière'}</span></div></div>
        <div class="prop"><span class="prop-label">Objectif</span><div class="prop-value"><input type="number" min="0" max="20" step="0.5" class="input input-sm num-input" value="${cfg.target ?? 12}" data-change="grades:target" data-id="${sub.id}" /><span class="muted">/20</span></div></div>
        <div class="prop"><span class="prop-label">Note seuil</span><div class="prop-value"><input type="number" min="0" max="20" step="0.5" class="input input-sm num-input" value="${cfg.threshold ?? ''}" placeholder="aucune" data-change="grades:threshold" data-id="${sub.id}" /><span class="muted">si une épreuve est en dessous, elle devient la note</span></div></div>
        <label class="prop"><span class="prop-label">Notes Moodle</span><div class="prop-value"><input type="checkbox" class="switch" ${cfg.useMoodle ? 'checked' : ''} data-change="grades:moodle" data-id="${sub.id}" /><span class="muted">compter les notes du carnet Moodle</span></div></label>
      </div>
      ${cfg.note ? html`<div class="notice">${icon('files')}<div>${cfg.note}</div></div>` : ''}
      ${r.moodleEstimate
        ? html`<div class="notice">${icon('target')}<div><strong>Estimation d'après tes ${r.moodleEstimate.n} notes Moodle : ${fmt(r.moodleEstimate.avg, 1)}/20</strong> (non comptée dans la moyenne). Note la plus basse : ${fmt(r.moodleEstimate.min, 1)}/20${r.moodleEstimate.min < (cfg.threshold ?? 0) ? html` <strong>· sous le seuil de ${fmt(cfg.threshold)}</strong>` : ''}.</div></div>`
        : ''}

      <section class="drawer-section">
        <div class="section-head"><h3>Épreuves</h3><span class="muted">poids vides = répartis à parts égales</span></div>
        <div class="comp-list">
          ${r.comps.map(
            (c) => html`<div class="comp ${c.grade == null ? 'pending' : ''}">
              ${c.source === 'moodle'
                ? html`<span class="comp-name">${c.name}<small>Moodle${c.raw != null ? ` · ${fmt(c.raw)}/${fmt(c.max)}` : ''}</small></span>`
                : html`<span class="comp-name-wrap"><input class="comp-input" value="${c.name}" data-input="grades:comp-name" data-id="${sub.id}" data-comp="${c.key}" id="cn-${c.key}" />${c.parts?.length
                    ? html`<small class="comp-parts">${c.parts.map((x) => `${x.name} ${x.grade == null ? '—' : fmt(x.grade)}`).join(' · ')}</small>`
                    : c.detail ? html`<small class="comp-parts">${c.detail}</small>` : ''}</span>`}
              <label class="comp-field"><input type="number" min="0" max="100" step="1" class="input input-sm num-input" value="${c.weight ?? ''}" placeholder="${fmt(c.w, 0)}" data-change="grades:weight" data-id="${sub.id}" data-comp="${c.key}" data-source="${c.source}" /><span>%</span></label>
              ${c.source === 'moodle'
                ? html`<span class="comp-grade">${c.grade == null ? '—' : fmt(c.grade)}</span>`
                : html`<label class="comp-field" title="${c.auto ? `Moyenne automatique de ${c.auto.n} note(s) Moodle « ${c.link} »` : ''}"><input type="number" min="0" max="20" step="0.25" class="input input-sm num-input" value="${c.auto ? '' : c.grade ?? ''}" placeholder="${c.auto ? fmt(c.auto.grade, 1) : '—'}" data-change="grades:grade" data-id="${sub.id}" data-comp="${c.key}" /><span>${c.auto ? '/20 auto' : '/20'}</span></label>`}
              ${c.source === 'manual'
                ? html`<button class="icon-btn" data-action="grades:comp-del" data-id="${sub.id}" data-comp="${c.key}" title="Supprimer">${icon('x', 14)}</button>`
                : html`<button class="icon-btn" data-action="grades:hide" data-id="${sub.id}" data-item="${c.moodleId}" title="Ne pas compter">${icon('eyeOff', 14)}</button>`}
            </div>`,
          )}
        </div>
        <div class="actions-row">
          <button class="btn btn-secondary btn-sm" data-action="grades:comp-add" data-id="${sub.id}">${icon('plus', 13)} Ajouter une épreuve</button>
          ${cfg.hidden.length ? html`<button class="btn btn-ghost btn-sm" data-action="grades:unhide" data-id="${sub.id}">Réafficher ${cfg.hidden.length} élément(s) masqué(s)</button>` : ''}
        </div>
      </section>

      <section class="drawer-section">
        <div class="section-head"><h3>Barème officiel</h3></div>
        ${isCap
          ? html`<div class="notice">${icon('target')}<div><strong>Barème CapProjet disponible.</strong> Il vient de la présentation de rentrée 4A : trois blocs sur 20 et un seuil à 8.</div>
              <button class="btn btn-primary btn-sm" data-action="grades:capprojet" data-id="${sub.id}" style="margin-left:auto">Appliquer</button></div>`
          : ''}
        ${sub.courseId
          ? html`<p class="muted" style="font-size:13px;margin-bottom:10px">Claude peut chercher les modalités d'évaluation (épreuves, poids, ECTS, règles) dans les supports du cours.</p>
            <button class="btn btn-secondary btn-sm ${ai?.loading ? 'spin' : ''}" data-action="grades:ai" data-id="${sub.id}" ${ai?.loading ? 'disabled' : ''}>${icon(ai?.loading ? 'refresh' : 'sparkle', 13)} ${ai?.loading ? 'Recherche dans les supports… (1 à 3 min)' : 'Chercher le barème dans les supports'}</button>`
          : ''}
        ${ai?.error ? html`<p class="muted" style="margin-top:10px">${ai.error}</p>` : ''}
        ${ai?.data
          ? html`<div class="bareme">
              <p><strong>${ai.data.found ? 'Trouvé' : 'Rien de précis trouvé'}</strong> · ${ai.data.summary}</p>
              ${ai.data.ects != null || ai.data.coefficient != null ? html`<p>${ai.data.ects != null ? `${fmt(ai.data.ects)} ECTS` : ''}${ai.data.coefficient != null ? ` · coefficient ${fmt(ai.data.coefficient)}` : ''}</p>` : ''}
              ${ai.data.components.length ? html`<ul>${ai.data.components.map((c) => html`<li><strong>${c.name}</strong>${c.weight != null ? ` · ${fmt(c.weight)} %` : ''}${c.detail ? html` <span class="muted">· ${c.detail}</span>` : ''}</li>`)}</ul>` : ''}
              ${ai.data.rules.length ? html`<ul class="muted">${ai.data.rules.map((x) => html`<li>${x}</li>`)}</ul>` : ''}
              ${ai.data.sources.length ? html`<p class="faint" style="font-size:12px">Sources : ${ai.data.sources.map((x) => `${x.file}${x.page ? ` p. ${x.page}` : ''}`).join(' · ')}</p>` : ''}
              ${ai.data.found && (ai.data.components.length || ai.data.ects != null || ai.data.coefficient != null)
                ? html`<button class="btn btn-primary btn-sm" data-action="grades:ai-apply" data-id="${sub.id}">Appliquer ce barème</button>`
                : ''}
            </div>`
          : ''}
      </section>
    </div>
    <div class="drawer-foot"><span class="muted" style="font-size:12px">Les notes Moodle se mettent à jour à chaque synchronisation.</span>
      ${armedButton(`greset-${sub.id}`, 'Réinitialiser', 'Confirmer', 'grades:reset', sub.id, 'refresh')}</div>
  </div>`;
});

const withCfg = (id, fn, opts) => update((s) => fn(ensureGrading(s, id), s), opts);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

const ensureCurriculum = (s) => {
  if (!s.curriculum) s.curriculum = defaultCurriculum(s) || { preset: PRESETS[0].id, semester: 'S7', overrides: {} };
  s.curriculum.overrides = s.curriculum.overrides || {};
  return s.curriculum;
};

on({
  'curr:semester': (el) => update((s) => (ensureCurriculum(s).semester = el.dataset.sem)),
  'curr:ects': (el) =>
    update((s) => {
      const c = ensureCurriculum(s);
      const v = num(el.value);
      c.overrides[el.dataset.key] = { ...(c.overrides[el.dataset.key] || {}), ects: v };
      if (v == null) delete c.overrides[el.dataset.key].ects;
    }),
  'grades:open': (el) => openLayer({ type: 'grades', id: el.dataset.id, wide: true }),
  'grades:coef': (el) => withCfg(el.dataset.id, (c) => (c.coef = num(el.value))),
  'grades:target': (el) => withCfg(el.dataset.id, (c) => (c.target = num(el.value) ?? 12)),
  'grades:threshold': (el) => withCfg(el.dataset.id, (c) => (c.threshold = num(el.value))),
  'grades:moodle': (el) => withCfg(el.dataset.id, (c) => (c.useMoodle = el.checked)),
  'grades:weight': (el) =>
    withCfg(el.dataset.id, (c) => {
      const v = num(el.value);
      if (el.dataset.source === 'moodle') {
        if (v == null) delete c.weights[el.dataset.comp];
        else c.weights[el.dataset.comp] = v;
      } else {
        const comp = c.components.find((x) => x.id === el.dataset.comp);
        if (comp) comp.weight = v;
      }
    }),
  'grades:grade': (el) =>
    withCfg(el.dataset.id, (c) => {
      const comp = c.components.find((x) => x.id === el.dataset.comp);
      if (comp) {
        comp.grade = num(el.value);
        comp.date = comp.grade != null ? comp.date || Date.now() : null;
      }
    }),
  'grades:comp-name': (el) =>
    withCfg(
      el.dataset.id,
      (c) => {
        const comp = c.components.find((x) => x.id === el.dataset.comp);
        if (comp) comp.name = el.value;
      },
      { silent: true },
    ),
  'grades:comp-add': (el) => withCfg(el.dataset.id, (c) => c.components.push(newComponent())),
  'grades:comp-del': (el) => withCfg(el.dataset.id, (c) => (c.components = c.components.filter((x) => x.id !== el.dataset.comp))),
  'grades:hide': (el) => withCfg(el.dataset.id, (c) => c.hidden.push(Number(el.dataset.item))),
  'grades:unhide': (el) => withCfg(el.dataset.id, (c) => (c.hidden = [])),
  'grades:capprojet': (el) =>
    withCfg(el.dataset.id, (c) => {
      c.threshold = CAPPROJET.threshold;
      c.useMoodle = CAPPROJET.useMoodle;
      c.note = CAPPROJET.note;
      const names = new Set(c.components.map((x) => x.name));
      for (const comp of CAPPROJET.components) if (!names.has(comp.name)) c.components.push(newComponent(comp));
    }),
  'grades:reset': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => delete s.grading[el.dataset.id]);
  },
  'grades:ai': async (el) => {
    const id = el.dataset.id;
    const sub = findSubject(getState(), id);
    ui.bareme = ui.bareme || {};
    ui.bareme[id] = { loading: true };
    refresh();
    try {
      ui.bareme[id] = { data: await api('/api/ai/bareme', { method: 'POST', body: { courseId: sub.courseId } }) };
    } catch (err) {
      ui.bareme[id] = { error: err.message };
    }
    refresh();
  },
  'grades:ai-apply': (el) => {
    const id = el.dataset.id;
    const data = ui.bareme?.[id]?.data;
    if (!data) return;
    withCfg(id, (c) => {
      // La maquette officielle prime ; sinon on reprend ce que disent les supports.
      if (ectsFor(getState(), id) == null) {
        if (data.ects != null) c.coef = data.ects;
        else if (data.coefficient != null) c.coef = data.coefficient;
      }
      const names = new Set(c.components.map((x) => x.name.toLowerCase()));
      for (const comp of data.components) {
        if (!names.has(comp.name.toLowerCase())) c.components.push(newComponent({ name: comp.name, weight: comp.weight ?? null, detail: comp.detail }));
      }
      if (data.components.some((x) => x.weight != null)) c.useMoodle = false;
      c.note = [data.summary, ...data.rules].filter(Boolean).join(' ');
    });
    toast('Barème appliqué. Saisis tes notes au fur et à mesure.');
  },
});
