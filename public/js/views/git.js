// GitLab et GitHub dans Carnet : connexion (Réglages) et suivi du dépôt d'un projet
// (derniers commits, pipelines, et surtout le travail pas encore fusionné dans la branche rendue).
import { html, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { getMeta, setMeta, ui, update, refresh, getState } from '../store.js';
import { findProject } from '../model.js';
import { on } from '../actions.js';
import { armedButton, confirmArmed } from './shared.js';
import * as D from '../dates.js';

const NAMES = { gitlab: 'GitLab', github: 'GitHub' };
const repoCache = {};
let reposState = { loaded: false, loading: false, list: [], errors: [] };

export function loadRepos(force = false) {
  if (reposState.loading || (reposState.loaded && !force)) return;
  reposState.loading = true;
  api('/api/git/repos')
    .then((r) => (reposState = { loaded: true, loading: false, list: r.repos, errors: r.errors }))
    .catch((err) => (reposState = { loaded: true, loading: false, list: [], errors: [err.message] }))
    .finally(refresh);
}

function loadRepo(repo, fresh = false) {
  const key = `${repo.provider}:${repo.id}`;
  const c = repoCache[key];
  if (c?.loading || (c && !fresh && Date.now() - c.at < 120000)) return c;
  repoCache[key] = { loading: true, data: c?.data };
  api(`/api/git/repo?provider=${repo.provider}&id=${encodeURIComponent(repo.id)}${fresh ? '&fresh=1' : ''}`)
    .then((d) => (repoCache[key] = { data: d, at: Date.now() }))
    .catch((err) => (repoCache[key] = { error: err.message, at: Date.now() }))
    .finally(refresh);
  return repoCache[key];
}

// ---------------------------------------------------------------- Réglages

function providerCard(provider, m) {
  const g = m.git?.[provider] || { connected: false };
  if (g.connected) {
    return html`<div class="connected">
      <span class="avatar">${icon('link', 15)}</span>
      <div class="connected-main"><strong>${g.name || g.login}</strong><span>${NAMES[provider]}${g.url ? ` · ${g.url.replace(/^https:\/\//, '')}` : ''} · @${g.login}${provider === 'github' && !g.hasToken ? ' · dépôts publics seulement' : ''}</span></div>
      ${armedButton(`git-out-${provider}`, 'Déconnecter', 'Confirmer', 'git:disconnect', provider, 'x')}
    </div>`;
  }
  const f = (ui.gitForm ||= {})[provider] || {};
  if (provider === 'gitlab') {
    return html`<div class="git-form">
      <h3>GitLab</h3>
      <ol class="git-steps">
        <li>Ouvre <strong>Préférences → Jetons d'accès</strong> sur ton GitLab (celui de l'école : gitlab.esiea.fr).</li>
        <li>Crée un jeton avec le droit <strong>read_api</strong> et une date d'expiration, puis copie-le.</li>
        <li>Colle-le ci-dessous. Il reste sur ce PC, dans le dossier data de Carnet.</li>
      </ol>
      <div class="git-fields">
        <input class="input input-sm" id="git-gitlab-url" value="${f.url || 'https://gitlab.esiea.fr'}" placeholder="https://gitlab.esiea.fr" />
        <input class="input input-sm" id="git-gitlab-token" type="password" autocomplete="off" placeholder="Jeton d'accès personnel" />
        <button class="btn btn-primary btn-sm ${f.loading ? 'spin' : ''}" data-action="git:connect" data-provider="gitlab" ${f.loading ? 'disabled' : ''}>${icon(f.loading ? 'refresh' : 'link', 13)} Connecter</button>
      </div>
      ${f.error ? html`<p class="muted git-err">${f.error}</p>` : ''}
    </div>`;
  }
  return html`<div class="git-form">
    <h3>GitHub</h3>
    <p class="muted">Ton identifiant suffit pour tes dépôts publics. Pour les dépôts privés, ajoute un jeton « fine-grained » en lecture seule (Settings → Developer settings → Personal access tokens).</p>
    <div class="git-fields">
      <input class="input input-sm" id="git-github-login" value="${f.login || ''}" placeholder="Identifiant GitHub" />
      <input class="input input-sm" id="git-github-token" type="password" autocomplete="off" placeholder="Jeton (facultatif)" />
      <button class="btn btn-primary btn-sm ${f.loading ? 'spin' : ''}" data-action="git:connect" data-provider="github" ${f.loading ? 'disabled' : ''}>${icon(f.loading ? 'refresh' : 'link', 13)} Connecter</button>
    </div>
    ${f.error ? html`<p class="muted git-err">${f.error}</p>` : ''}
  </div>`;
}

export function gitSettings() {
  const m = getMeta();
  return html`<div class="git-providers">${providerCard('gitlab', m)}${providerCard('github', m)}</div>`;
}

// ---------------------------------------------------------------- dépôt d'un projet

const STATUS = { success: 'Réussi', failed: 'Échec', running: 'En cours', pending: 'En attente', canceled: 'Annulé', skipped: 'Ignoré', manual: 'Manuel', created: 'Créé' };

// Rapproche un projet des dépôts (mots en commun dans les noms) pour proposer le bon en premier.
function score(p, r) {
  const words = (t) => new Set(String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const a = words(`${p.title} ${p.notes || ''}`);
  return [...words(`${r.name} ${r.path}`)].filter((w) => a.has(w) || [...a].some((x) => x.startsWith(w) || w.startsWith(x))).length;
}

export function repoSection(p) {
  const m = getMeta();
  const any = m.git?.gitlab?.connected || m.git?.github?.connected;
  if (!any && !p.repo) {
    return html`<section class="drawer-section"><div class="section-head"><h3>Dépôt</h3></div>
      <p class="muted" style="font-size:13px">Connecte GitLab ou GitHub dans les Réglages pour suivre ici les commits, les pipelines et ce qui n'est pas encore fusionné.</p>
      <a class="btn btn-secondary btn-sm" href="#/settings">Ouvrir les Réglages</a></section>`;
  }
  if (!p.repo) {
    loadRepos();
    const list = reposState.list.slice().sort((a, b) => score(p, b) - score(p, a) || (b.activity || 0) - (a.activity || 0));
    return html`<section class="drawer-section"><div class="section-head"><h3>Dépôt</h3></div>
      ${reposState.loading && !reposState.loaded
        ? html`<p class="muted">Chargement des dépôts…</p>`
        : html`<div class="git-fields"><select class="select input-sm" id="repo-pick-${p.id}">${list.map((r) => html`<option value="${r.provider}|${r.id}">${NAMES[r.provider]} · ${r.path}</option>`)}</select>
          <button class="btn btn-primary btn-sm" data-action="git:link" data-id="${p.id}" ${list.length ? '' : 'disabled'}>Relier</button></div>`}
      ${reposState.errors.map((e) => html`<p class="muted git-err">${e}</p>`)}
    </section>`;
  }
  const c = loadRepo(p.repo);
  const d = c?.data;
  const soon = p.due && p.due - Date.now() < 10 * D.DAY && p.status !== 'done';
  const lastByRef = {};
  for (const x of d?.pipelines || []) if (!lastByRef[x.ref]) lastByRef[x.ref] = x;
  return html`<section class="drawer-section git-repo">
    <div class="section-head"><h3>Dépôt</h3>
      <span class="git-actions">
        <button class="icon-btn" data-action="git:refresh" data-id="${p.id}" title="Actualiser">${icon('refresh', 14)}</button>
        <a class="icon-btn" href="${p.repo.url}" target="_blank" rel="noopener" title="Ouvrir">${icon('external', 14)}</a>
        <button class="icon-btn" data-action="git:unlink" data-id="${p.id}" title="Délier">${icon('x', 14)}</button>
      </span></div>
    <p class="git-path">${NAMES[p.repo.provider]} · <strong>${p.repo.path}</strong></p>
    ${c?.error ? html`<p class="muted git-err">${c.error}</p>` : ''}
    ${!d && c?.loading ? html`<p class="muted">Chargement…</p>` : ''}
    ${d
      ? html`
        ${d.ahead.length
          ? html`<div class="notice ${soon ? 'notice-strong' : ''}">${icon('alert', 15)}<div>${d.ahead.map(
              (b) => html`<div><strong>${b.name}</strong> a ${b.ahead} commit${b.ahead > 1 ? 's' : ''} absent${b.ahead > 1 ? 's' : ''} de <strong>${d.defaultBranch}</strong>.</div>`,
            )}${soon ? html`<div class="git-warn">Si c'est la branche par défaut qui est corrigée, fusionne avant la date limite.</div>` : ''}</div></div>`
          : html`<p class="muted" style="font-size:13px">${icon('check', 12)} Tout est fusionné dans <strong>${d.defaultBranch}</strong>.</p>`}
        ${Object.keys(lastByRef).length
          ? html`<div class="git-pipes">${Object.values(lastByRef).map(
              (x) => html`<a class="git-pipe ${x.status}" href="${x.url}" target="_blank" rel="noopener"><span class="git-dot"></span>${x.ref} · ${STATUS[x.status] || x.status}<small>${D.timeAgo(x.date)}</small></a>`,
            )}</div>`
          : ''}
        ${d.reviews.length ? html`<div class="git-sub">Demandes de fusion ouvertes</div>${d.reviews.map((r) => html`<a class="git-row" href="${r.url}" target="_blank" rel="noopener">${r.title}<small>${r.from} → ${r.to}</small></a>`)}` : ''}
        <div class="git-sub">Derniers commits</div>
        ${d.commits.slice(0, 6).map((x) => html`<a class="git-row" href="${x.url}" target="_blank" rel="noopener"><code>${x.sha}</code> ${x.title}<small>${x.author || ''} · ${D.timeAgo(x.date)}</small></a>`)}`
      : ''}
  </section>`;
}

on({
  'git:connect': async (el) => {
    const provider = el.dataset.provider;
    const f = ((ui.gitForm ||= {})[provider] = { loading: true });
    const body = { provider };
    if (provider === 'gitlab') {
      body.url = document.getElementById('git-gitlab-url')?.value;
      body.token = document.getElementById('git-gitlab-token')?.value;
      f.url = body.url;
    } else {
      body.login = document.getElementById('git-github-login')?.value;
      body.token = document.getElementById('git-github-token')?.value;
      f.login = body.login;
    }
    refresh();
    try {
      const r = await api('/api/git/connect', { method: 'POST', body });
      ui.gitForm[provider] = {};
      setMeta(r.meta);
      reposState = { loaded: false, loading: false, list: [], errors: [] };
      toast(`${NAMES[provider]} connecté`);
    } catch (err) {
      ui.gitForm[provider] = { ...f, loading: false, error: err.message };
      refresh();
    }
  },
  'git:disconnect': async (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    const r = await api('/api/git/disconnect', { method: 'POST', body: { provider: el.dataset.id } });
    setMeta(r.meta);
    reposState = { loaded: false, loading: false, list: [], errors: [] };
  },
  'git:link': (el) => {
    const v = document.getElementById(`repo-pick-${el.dataset.id}`)?.value;
    const r = reposState.list.find((x) => `${x.provider}|${x.id}` === v);
    if (!r) return;
    update((s) => {
      const p = findProject(s, el.dataset.id);
      if (p) p.repo = { provider: r.provider, id: r.id, path: r.path, url: r.url };
    });
  },
  'git:unlink': (el) =>
    update((s) => {
      const p = findProject(s, el.dataset.id);
      if (p) delete p.repo;
    }),
  'git:refresh': (el) => {
    const p = findProject(getState(), el.dataset.id);
    if (p?.repo) loadRepo(p.repo, true);
    refresh();
  },
});
