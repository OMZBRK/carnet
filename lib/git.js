// GitLab (instance de l'école ou gitlab.com) et GitHub : dépôts, derniers commits, pipelines,
// et l'écart entre la branche par défaut et les autres branches (le travail pas encore fusionné).
// Les jetons restent dans data/config.json et ne sont jamais renvoyés au navigateur.

export class GitError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function getJSON(url, headers) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Carnet', ...headers }, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new GitError('Impossible de joindre le serveur Git.', 'network');
  }
  if (res.status === 401 || res.status === 403) throw new GitError('Jeton refusé ou droits insuffisants.', 'auth');
  if (res.status === 404) return null;
  if (!res.ok) throw new GitError(`Erreur ${res.status} du serveur Git.`, 'http');
  return res.json();
}

const enc = encodeURIComponent;

// ---------------------------------------------------------------- GitLab

function gitlab(base, token) {
  const api = `${base.replace(/\/+$/, '')}/api/v4`;
  const h = { 'PRIVATE-TOKEN': token };
  return {
    async me() {
      const u = await getJSON(`${api}/user`, h);
      if (!u) throw new GitError('Utilisateur introuvable.', 'auth');
      return { login: u.username, name: u.name, url: u.web_url };
    },
    async repos() {
      const list = (await getJSON(`${api}/projects?membership=true&order_by=last_activity_at&per_page=50&simple=true`, h)) || [];
      return list.map((p) => ({
        id: String(p.id),
        name: p.name,
        path: p.path_with_namespace,
        url: p.web_url,
        defaultBranch: p.default_branch,
        activity: Date.parse(p.last_activity_at) || null,
        private: p.visibility !== 'public',
      }));
    },
    async details(id) {
      const p = await getJSON(`${api}/projects/${enc(id)}`, h);
      if (!p) throw new GitError('Dépôt introuvable.', 'notfound');
      const def = p.default_branch;
      const [branches, commits, pipelines, mrs] = await Promise.all([
        getJSON(`${api}/projects/${enc(id)}/repository/branches?per_page=30`, h),
        getJSON(`${api}/projects/${enc(id)}/repository/commits?per_page=8&all=true`, h),
        getJSON(`${api}/projects/${enc(id)}/pipelines?per_page=6`, h),
        getJSON(`${api}/projects/${enc(id)}/merge_requests?state=opened&per_page=10`, h),
      ]);
      // Branches qui ont des commits absents de la branche par défaut.
      const ahead = [];
      for (const b of (branches || []).filter((x) => x.name !== def).slice(0, 8)) {
        const cmp = await getJSON(`${api}/projects/${enc(id)}/repository/compare?from=${enc(def)}&to=${enc(b.name)}&straight=true`, h).catch(() => null);
        const n = cmp?.commits?.length || 0;
        if (n) ahead.push({ name: b.name, ahead: n, last: Date.parse(b.commit?.committed_date) || null });
      }
      return {
        provider: 'gitlab',
        id: String(p.id),
        name: p.name,
        path: p.path_with_namespace,
        url: p.web_url,
        defaultBranch: def,
        defaultLast: Date.parse((branches || []).find((b) => b.name === def)?.commit?.committed_date) || null,
        ahead: ahead.sort((a, b) => b.ahead - a.ahead),
        commits: (commits || []).map((c) => ({ sha: c.short_id, title: c.title, author: c.author_name, date: Date.parse(c.committed_date) || null, url: c.web_url })),
        pipelines: (pipelines || []).map((x) => ({ id: x.id, ref: x.ref, status: x.status, date: Date.parse(x.updated_at) || null, url: x.web_url })),
        reviews: (mrs || []).map((m) => ({ title: m.title, from: m.source_branch, to: m.target_branch, url: m.web_url })),
      };
    },
  };
}

// ---------------------------------------------------------------- GitHub

function github(token, login) {
  const api = 'https://api.github.com';
  const h = token ? { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } : {};
  return {
    async me() {
      if (!token) {
        const u = await getJSON(`${api}/users/${enc(login)}`, h);
        if (!u) throw new GitError('Compte GitHub introuvable.', 'notfound');
        return { login: u.login, name: u.name || u.login, url: u.html_url };
      }
      const u = await getJSON(`${api}/user`, h);
      return { login: u.login, name: u.name || u.login, url: u.html_url };
    },
    async repos() {
      const url = token ? `${api}/user/repos?sort=pushed&per_page=50` : `${api}/users/${enc(login)}/repos?sort=pushed&per_page=50`;
      const list = (await getJSON(url, h)) || [];
      return list.map((r) => ({
        id: r.full_name,
        name: r.name,
        path: r.full_name,
        url: r.html_url,
        defaultBranch: r.default_branch,
        activity: Date.parse(r.pushed_at) || null,
        private: r.private,
      }));
    },
    async details(full) {
      const r = await getJSON(`${api}/repos/${full}`, h);
      if (!r) throw new GitError('Dépôt introuvable.', 'notfound');
      const def = r.default_branch;
      const [branches, commits, runs, prs] = await Promise.all([
        getJSON(`${api}/repos/${full}/branches?per_page=30`, h),
        getJSON(`${api}/repos/${full}/commits?per_page=8`, h),
        getJSON(`${api}/repos/${full}/actions/runs?per_page=6`, h),
        getJSON(`${api}/repos/${full}/pulls?state=open&per_page=10`, h),
      ]);
      const ahead = [];
      for (const b of (branches || []).filter((x) => x.name !== def).slice(0, 8)) {
        const cmp = await getJSON(`${api}/repos/${full}/compare/${enc(def)}...${enc(b.name)}`, h).catch(() => null);
        if (cmp?.ahead_by) ahead.push({ name: b.name, ahead: cmp.ahead_by, last: null });
      }
      const status = (x) => (x.status !== 'completed' ? 'running' : x.conclusion === 'success' ? 'success' : x.conclusion === 'skipped' ? 'skipped' : 'failed');
      return {
        provider: 'github',
        id: r.full_name,
        name: r.name,
        path: r.full_name,
        url: r.html_url,
        defaultBranch: def,
        defaultLast: Date.parse(r.pushed_at) || null,
        ahead: ahead.sort((a, b) => b.ahead - a.ahead),
        commits: (commits || []).map((c) => ({ sha: c.sha.slice(0, 7), title: c.commit.message.split('\n')[0], author: c.commit.author?.name, date: Date.parse(c.commit.author?.date) || null, url: c.html_url })),
        pipelines: (runs?.workflow_runs || []).map((x) => ({ id: x.id, ref: x.head_branch, status: status(x), date: Date.parse(x.updated_at) || null, url: x.html_url })),
        reviews: (prs || []).map((p) => ({ title: p.title, from: p.head?.ref, to: p.base?.ref, url: p.html_url })),
      };
    },
  };
}

export function client(provider, cfg) {
  if (provider === 'gitlab') return gitlab(cfg.url || 'https://gitlab.esiea.fr', cfg.token);
  if (provider === 'github') return github(cfg.token || '', cfg.login || '');
  throw new GitError('Service inconnu.', 'provider');
}
