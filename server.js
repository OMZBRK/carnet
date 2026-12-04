// Carnet — serveur local.
// Sert l'interface, garde tes données dans ./data et fait le lien avec Moodle et SAND.
// Il n'écoute que sur ta machine (127.0.0.1) : personne d'autre ne peut y accéder.

import http from 'node:http';
import { readFile, writeFile, rename, mkdir, stat } from 'node:fs/promises';
import { createReadStream, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { join, extname, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { exec } from 'node:child_process';
import * as moodle from './lib/moodle.js';
import * as git from './lib/git.js';
import { parseICS } from './lib/ics.js';
import { createLibrary } from './lib/library.js';
import { createAI, pdfFileText } from './lib/ai.js';
import { officeToText, OFFICE_EXT } from './lib/office.js';
import { spawn } from 'node:child_process';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const DATA_DIR = process.env.CARNET_DATA ? resolve(process.env.CARNET_DATA) : join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 4317;
const HOST = '127.0.0.1';
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ORIGINS = new Set([...HOSTS].map((h) => `http://${h}`));
const OPEN_BROWSER = process.argv.includes('--open');

// Empreinte du code serveur : sert à repérer un serveur resté lancé avec une ancienne version.
const CODE_VERSION = (() => {
  const h = createHash('sha1');
  const libs = readdirSync(join(ROOT, 'lib')).filter((n) => n.endsWith('.js')).sort().map((n) => `lib/${n}`);
  for (const f of ['server.js', ...libs]) h.update(readFileSync(join(ROOT, f)));
  return h.digest('hex').slice(0, 12);
})();

const FILES = {
  state: join(DATA_DIR, 'state.json'),
  config: join(DATA_DIR, 'config.json'),
  calendar: join(DATA_DIR, 'calendar-cache.json'),
  contents: join(DATA_DIR, 'moodle-contents.json'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8',
  '.h': 'text/plain; charset=utf-8',
  '.java': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------- stockage

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const writeQueues = new Map();
function writeJSON(file, data) {
  const text = JSON.stringify(data, null, 2);
  const run = async () => {
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    try {
      await writeFile(tmp, text);
      await rename(tmp, file);
    } catch {
      await writeFile(file, text);
    }
  };
  const next = (writeQueues.get(file) || Promise.resolve()).then(run, run);
  writeQueues.set(file, next.catch(() => {}));
  return next;
}

async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Requête trop volumineuse.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON invalide.');
  }
}

// Les grosses réponses (banque de questions, bibliothèque) sont compressées : moins à transférer et à attendre.
function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (body.length > 64 * 1024 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) {
    gzip(body, { level: 4 }, (err, zipped) => {
      if (err) {
        res.writeHead(status, headers);
        return res.end(body);
      }
      res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
      res.end(zipped);
    });
    return;
  }
  res.writeHead(status, headers);
  res.end(body);
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------------------------------------------------------------- Moodle

function meta(config) {
  const m = config.moodle;
  const g = config.git || {};
  const gitMeta = (k) => (g[k] ? { connected: true, login: g[k].login, name: g[k].name, url: g[k].url || null, profile: g[k].profile || null, hasToken: !!g[k].token } : { connected: false });
  return {
    git: { gitlab: gitMeta('gitlab'), github: gitMeta('github') },
    moodle: m?.token
      ? { connected: true, fullname: m.fullname, firstname: m.firstname, site: moodle.SITE, connectedAt: m.connectedAt }
      : { connected: false, site: moodle.SITE, expired: !!config.moodleExpired },
  };
}

async function requireMoodle() {
  const config = await readJSON(FILES.config, {});
  if (!config.moodle?.token) throw new HttpError(401, "Moodle n'est pas connecté.", 'notconnected');
  return config.moodle;
}

// Si Moodle répond que le jeton n'est plus valable, on l'oublie pour repartir proprement.
async function withMoodle(fn) {
  const m = await requireMoodle();
  try {
    return await fn(m);
  } catch (err) {
    if (err instanceof moodle.MoodleError && err.code === 'invalidtoken') {
      const config = await readJSON(FILES.config, {});
      delete config.moodle;
      config.moodleExpired = true;
      await writeJSON(FILES.config, config);
    }
    throw err;
  }
}

function toHttpError(err) {
  if (err instanceof HttpError) return err;
  if (err instanceof moodle.MoodleError) {
    if (err.code === 'invalidtoken') return new HttpError(401, 'Ta connexion Moodle a expiré. Reconnecte-toi dans les réglages.', 'invalidtoken');
    if (err.code === 'badtoken') return new HttpError(400, err.message, 'badtoken');
    if (err.code === 'network') return new HttpError(502, 'Impossible de joindre Moodle. Vérifie ta connexion internet.', 'network');
    return new HttpError(502, `Moodle : ${err.message}`, err.code);
  }
  console.error(err);
  return new HttpError(500, 'Erreur interne du serveur.');
}

let contentsCache;
async function getContents(courseid, force) {
  if (contentsCache === undefined) contentsCache = await readJSON(FILES.contents, {});
  const cached = contentsCache[courseid];
  if (cached && !force && Date.now() - cached.fetchedAt < 6 * 3600 * 1000) return cached;
  try {
    const sections = await withMoodle((m) => moodle.courseContents(m.token, courseid));
    contentsCache[courseid] = { fetchedAt: Date.now(), sections };
    writeJSON(FILES.contents, contentsCache).catch(() => {});
    return contentsCache[courseid];
  } catch (err) {
    if (cached && !(err instanceof moodle.MoodleError && err.code === 'invalidtoken')) {
      return { ...cached, stale: true, error: toHttpError(err).message };
    }
    throw err;
  }
}

async function proxyFile(res, url) {
  const target = url.searchParams.get('url');
  if (!moodle.isFileUrl(target)) throw new HttpError(400, 'Ce fichier ne vient pas de Moodle.');
  const m = await requireMoodle();
  let upstream;
  try {
    upstream = await moodle.fetchFile(m.token, target);
  } catch {
    throw new HttpError(502, 'Impossible de télécharger le fichier depuis Moodle.');
  }
  const type = upstream.headers.get('content-type') || 'application/octet-stream';
  if (!upstream.ok || type.includes('application/json')) {
    throw new HttpError(upstream.status === 404 ? 404 : 502, "Moodle a refusé l'accès à ce fichier.");
  }
  const headers = { 'Content-Type': type, 'Cache-Control': 'private, max-age=600' };
  const length = upstream.headers.get('content-length');
  if (length) headers['Content-Length'] = length;
  const disposition = upstream.headers.get('content-disposition');
  if (disposition) headers['Content-Disposition'] = disposition.replace(/^attachment/i, 'inline');
  res.writeHead(200, headers);
  Readable.fromWeb(upstream.body).pipe(res);
}

// ---------------------------------------------------------------- Emploi du temps (iCal)

function normalizeCalendarUrl(u) {
  if (!u || typeof u !== 'string') return null;
  let s = u.trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  try {
    const url = new URL(s);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

async function fetchICS(url) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Carnet/1.0', Accept: 'text/calendar, */*' },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new HttpError(502, "Impossible de récupérer l'emploi du temps. Vérifie le lien et ta connexion.");
  }
  if (!res.ok) throw new HttpError(502, `Le serveur de l'emploi du temps a répondu ${res.status}.`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) {
    throw new HttpError(422, "Ce lien ne renvoie pas un calendrier iCal. Copie bien le lien d'export depuis SAND.");
  }
  return parseICS(text);
}

let calendarCache;
async function getCalendar(force) {
  const state = await readJSON(FILES.state, null);
  const url = normalizeCalendarUrl(state?.settings?.icalUrl);
  if (!url) return { configured: false, events: [] };
  if (calendarCache === undefined) calendarCache = await readJSON(FILES.calendar, null);
  const cached = calendarCache?.url === url ? calendarCache : null;
  if (cached && !force && Date.now() - cached.fetchedAt < 20 * 60 * 1000) {
    return { configured: true, events: cached.events, fetchedAt: cached.fetchedAt };
  }
  try {
    const events = await fetchICS(url);
    calendarCache = { url, fetchedAt: Date.now(), events };
    await writeJSON(FILES.calendar, calendarCache);
    return { configured: true, events, fetchedAt: calendarCache.fetchedAt };
  } catch (err) {
    if (cached) return { configured: true, events: cached.events, fetchedAt: cached.fetchedAt, stale: true, error: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------- bibliothèque et IA

const readState = () => readJSON(FILES.state, null);
const library = createLibrary({
  dataDir: DATA_DIR,
  readJSON,
  writeJSON,
  readState,
  requireMoodle,
  getContents,
  onSynced: () => ai.tick(),
});
const ai = createAI({ dataDir: DATA_DIR, library, readState, readJSON, writeJSON });

const PUBLIC_DOC_KEYS = ['id', 'courseId', 'section', 'sectionNum', 'module', 'moduleType', 'name', 'folder', 'size', 'mime', 'ext', 'time', 'kind', 'ai', 'addedAt', 'url'];
function publicDoc(d) {
  const out = {};
  for (const k of PUBLIC_DOC_KEYS) out[k] = d[k];
  out.local = !!d.file;
  return out;
}

async function requireDoc(id) {
  await library.load();
  const doc = library.get(String(id || ''));
  if (!doc) throw new HttpError(404, 'Document introuvable.');
  return doc;
}

async function serveDocument(res, url) {
  const doc = await requireDoc(url.searchParams.get('id'));
  let path;
  try {
    path = await library.ensureFile(doc);
  } catch (err) {
    throw err instanceof HttpError || err instanceof moodle.MoodleError ? err : new HttpError(502, err.message);
  }
  const st = await stat(path);
  const download = url.searchParams.has('download');
  res.writeHead(200, {
    'Content-Type': doc.mime && doc.mime !== 'document/unknown' ? doc.mime : MIME[`.${doc.ext}`] || 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
    'Cache-Control': 'private, max-age=3600',
  });
  createReadStream(path).pipe(res);
}

function openWithSystem(path) {
  const [cmd, args] =
    process.platform === 'win32' ? ['explorer.exe', [path]] : process.platform === 'darwin' ? ['open', [path]] : ['xdg-open', [path]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

// ---------------------------------------------------------------- routes

// Petit cache en mémoire pour les appels GitLab / GitHub.
const gitCache = new Map();
async function cached(key, ttl, fn, fresh = false) {
  const hit = gitCache.get(key);
  if (hit && !fresh && Date.now() - hit.at < ttl) return hit.value;
  const value = await fn();
  gitCache.set(key, { at: Date.now(), value });
  return value;
}

// Version de l'état : change à chaque enregistrement (et à chaque démarrage du serveur).
let stateRev = Date.now();

const routes = {
  'GET /api/library': async () => {
    await library.load();
    return { docs: library.list().filter((d) => !d.gone).map(publicDoc), job: library.status(), ai: await ai.status() };
  },
  'GET /api/library/status': async () => {
    await library.load();
    return { job: library.status(), ai: await ai.status() };
  },
  'POST /api/library/sync': async () => {
    await requireMoodle();
    await library.load();
    return { job: library.start() };
  },
  'POST /api/library/open': async (req) => {
    const { id } = await readBody(req);
    const doc = await requireDoc(id);
    openWithSystem(await library.ensureFile(doc));
    return { ok: true };
  },
  'POST /api/library/kind': async (req) => {
    const { id, kind } = await readBody(req);
    await requireDoc(id);
    library.setKind(id, kind);
    await library.save();
    return { ok: true };
  },
  'GET /api/library/text': async (req, url) => {
    const doc = await requireDoc(url.searchParams.get('id'));
    const buf = await readFile(await library.ensureFile(doc));
    let text = '';
    try {
      text = OFFICE_EXT.has(doc.ext) ? officeToText(buf, doc.ext) : buf.toString('utf8');
    } catch {
      text = '';
    }
    return { text: text.slice(0, 600000) };
  },
  'GET /api/ai/doc': async (req, url) => {
    const r = await ai.result(String(url.searchParams.get('id') || ''));
    if (!r) throw new HttpError(404, "Ce document n'a pas encore été analysé.");
    return r;
  },
  // Toutes les fiches d'un cours, en version légère, pour la vue d'ensemble d'une matière.
  'GET /api/ai/course': async (req, url) => {
    const courseId = Number(url.searchParams.get('id'));
    await library.load();
    const docs = library.list().filter((d) => !d.gone && d.courseId === courseId && d.ai?.status === 'done');
    const out = [];
    for (const d of docs) {
      const r = await ai.result(d.id);
      if (!r) continue;
      out.push({
        docId: d.id,
        section: d.section,
        sectionNum: d.sectionNum ?? 0,
        kind: d.kind,
        title: r.title,
        tldr: r.tldr || '',
        format: r.format || 1,
        notions: (r.notions || []).map((n) => ({ title: n.title, essential: n.essential, page: n.page, hasCheck: !!n.check })),
        keyPoints: r.format === 2 ? [] : (r.keyPoints || []).slice(0, 6),
        cards: r.flashcards?.length || 0,
        quiz: r.quiz?.length || 0,
      });
    }
    out.sort((a, b) => a.sectionNum - b.sectionNum || a.title.localeCompare(b.title, 'fr', { numeric: true }));
    return { docs: out };
  },
  'POST /api/ai/analyze': async (req) => {
    const { id } = await readBody(req);
    await requireDoc(id);
    ai.prioritize(id);
    return { ai: await ai.status() };
  },
  'POST /api/ai/kick': async () => {
    ai.tick();
    return { ok: true };
  },
  'GET /api/quiz': async () => ({ items: await ai.bank() }),
  'POST /api/ai/videos': async (req) => {
    const { subject, chapters } = await readBody(req);
    if (!subject || !Array.isArray(chapters) || !chapters.length) throw new HttpError(400, 'Aucun chapitre.');
    try {
      return await ai.videos({ subject: String(subject).slice(0, 200), chapters: chapters.map((c) => String(c).slice(0, 200)) });
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },
  'POST /api/server/restart': async () => {
    const args = [join(ROOT, 'server.js'), '--restart'];
    const child = spawn(process.execPath, args, { cwd: ROOT, env: process.env, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    setTimeout(() => process.exit(0), 300);
    return { ok: true };
  },
  // Examens blancs au format réel : génération (nouveau sujet, ou reprise d'un vrai sujet) et liste.
  'POST /api/ai/mockexam': async (req) => {
    const { courseId, info, docId, mode } = await readBody(req);
    if (!info?.subject || !Number(info.duration)) throw new HttpError(400, 'Informations sur l’épreuve manquantes.');
    await library.load();
    let annale = null;
    if (docId) {
      const doc = library.get(String(docId));
      if (!doc) throw new HttpError(404, 'Sujet introuvable.');
      const file = await library.ensureFile(doc);
      const buf = await readFile(file);
      annale = doc.ext === 'pdf' ? await pdfFileText(file) : OFFICE_EXT.has(doc.ext) ? officeToText(buf, doc.ext) : buf.toString('utf8');
      if (doc.ext === 'ipynb') {
        try {
          const nb = JSON.parse(annale);
          annale = nb.cells.map((c) => (Array.isArray(c.source) ? c.source.join('') : c.source || '')).join('\n\n');
        } catch {
          /* texte brut */
        }
      }
      if (doc.ext === 'html') annale = annale.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      if (!annale) throw new HttpError(400, 'Impossible de lire ce sujet.');
    }
    try {
      return await ai.mockExam({ courseId: Number(courseId), info: { ...info, duration: Number(info.duration) }, annale, mode: mode === 'annale' ? 'annale' : 'nouveau' });
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },
  'GET /api/exams': async (req, url) => ({ exams: await ai.exams(url.searchParams.get('courseId') || '') }),
  'POST /api/ai/interview': async (req) => {
    const { question, answer, role, profile, lang } = await readBody(req);
    if (!String(question || '').trim() || String(answer || '').trim().length < 20) throw new HttpError(400, 'Réponse trop courte.');
    try {
      return await ai.interview({ question, answer, role, profile, lang });
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },
  'POST /api/ai/feynman': async (req) => {
    const { docId, concept, explanation } = await readBody(req);
    if (!docId || !concept || !String(explanation || '').trim()) throw new HttpError(400, 'Explication vide.');
    try {
      return await ai.feynman({ docId, concept: String(concept).slice(0, 300), explanation });
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },
  // Met une ancienne fiche au nouveau format (notions courtes) sans relire le document.
  'POST /api/ai/upgrade': async (req) => {
    const { id } = await readBody(req);
    try {
      const r = await ai.upgrade(String(id || ''));
      if (!r) throw new Error("Ce document n'a pas encore de fiche.");
      return { ok: true, format: r.format };
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },
  'POST /api/ai/bareme': async (req) => {
    const { courseId } = await readBody(req);
    await library.load();
    try {
      return await ai.bareme({ courseId: Number(courseId) });
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },

  'GET /api/state': async () => {
    const [state, config] = await Promise.all([readJSON(FILES.state, null), readJSON(FILES.config, {})]);
    return { state, meta: meta(config), rev: stateRev };
  },

  'GET /api/state/rev': async () => ({ rev: stateRev }),

  'GET /api/version': async () => ({ version: CODE_VERSION }),

  // Chaque enregistrement indique la version sur laquelle il se base : si une autre fenêtre a enregistré
  // entre-temps, il est refusé et la fenêtre recharge les données au lieu de les écraser.
  'PUT /api/state': async (req) => {
    const base = req.headers['x-state-rev'];
    if (base == null) throw new HttpError(409, 'Carnet a été mis à jour : recharge la fenêtre (Ctrl+R).', 'outdated');
    if (Number(base) !== stateRev) throw new HttpError(409, 'Données modifiées dans une autre fenêtre.', 'stale');
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.settings !== 'object') {
      throw new HttpError(400, 'Données invalides.');
    }
    await writeJSON(FILES.state, body);
    stateRev++;
    return { ok: true, rev: stateRev };
  },

  'POST /api/moodle/connect': async (req) => {
    const { input } = await readBody(req);
    const token = moodle.extractToken(input);
    let info;
    try {
      info = await moodle.siteInfo(token);
    } catch (err) {
      if (err instanceof moodle.MoodleError && err.code === 'invalidtoken') {
        throw new HttpError(400, "Moodle refuse ce jeton. Recommence l'étape 3 pour en obtenir un nouveau.", 'badtoken');
      }
      throw err;
    }
    const config = await readJSON(FILES.config, {});
    config.moodle = { token, ...info, connectedAt: Date.now() };
    delete config.moodleExpired;
    await writeJSON(FILES.config, config);
    return { meta: meta(config) };
  },

  // ------------------------------------------------------------ GitLab / GitHub
  'POST /api/git/connect': async (req) => {
    const { provider, url, token, login } = await readBody(req);
    if (!['gitlab', 'github'].includes(provider)) throw new HttpError(400, 'Service inconnu.');
    const cfg = { url: provider === 'gitlab' ? String(url || 'https://gitlab.esiea.fr').trim() : null, token: String(token || '').trim(), login: String(login || '').trim() };
    if (provider === 'gitlab' && !/^https:\/\/[^\s/]+/.test(cfg.url)) throw new HttpError(400, "Adresse GitLab invalide (elle doit commencer par https://).");
    if (provider === 'gitlab' && !cfg.token) throw new HttpError(400, 'Colle un jeton d’accès personnel GitLab (droit read_api).');
    if (provider === 'github' && !cfg.token && !cfg.login) throw new HttpError(400, 'Indique ton identifiant GitHub ou un jeton.');
    let me;
    try {
      me = await git.client(provider, cfg).me();
    } catch (err) {
      throw new HttpError(400, err.message);
    }
    const config = await readJSON(FILES.config, {});
    config.git = { ...(config.git || {}), [provider]: { ...cfg, login: me.login, name: me.name, profile: me.url, connectedAt: Date.now() } };
    await writeJSON(FILES.config, config);
    gitCache.clear();
    return { meta: meta(config) };
  },
  'POST /api/git/disconnect': async (req) => {
    const { provider } = await readBody(req);
    const config = await readJSON(FILES.config, {});
    if (config.git) delete config.git[provider];
    await writeJSON(FILES.config, config);
    gitCache.clear();
    return { meta: meta(config) };
  },
  'GET /api/git/repos': async () => {
    const config = await readJSON(FILES.config, {});
    const out = [];
    const errors = [];
    for (const provider of ['gitlab', 'github']) {
      const cfg = config.git?.[provider];
      if (!cfg) continue;
      try {
        const list = await cached(`repos:${provider}`, 5 * 60000, () => git.client(provider, cfg).repos());
        out.push(...list.map((r) => ({ ...r, provider })));
      } catch (err) {
        errors.push(`${provider === 'gitlab' ? 'GitLab' : 'GitHub'} : ${err.message}`);
      }
    }
    out.sort((a, b) => (b.activity || 0) - (a.activity || 0));
    return { repos: out, errors };
  },
  'GET /api/git/repo': async (req, url) => {
    const provider = url.searchParams.get('provider');
    const id = url.searchParams.get('id') || '';
    const config = await readJSON(FILES.config, {});
    const cfg = config.git?.[provider];
    if (!cfg) throw new HttpError(400, `${provider === 'gitlab' ? 'GitLab' : 'GitHub'} n'est pas connecté.`);
    try {
      return await cached(`repo:${provider}:${id}`, 2 * 60000, () => git.client(provider, cfg).details(id), url.searchParams.get('fresh') === '1');
    } catch (err) {
      throw new HttpError(502, err.message);
    }
  },

  'POST /api/moodle/disconnect': async () => {
    const config = await readJSON(FILES.config, {});
    delete config.moodle;
    delete config.moodleExpired;
    await writeJSON(FILES.config, config);
    contentsCache = {};
    await writeJSON(FILES.contents, {});
    return { meta: meta(config) };
  },

  'POST /api/moodle/sync': async () => withMoodle((m) => moodle.sync(m.token, m.userid)),

  'GET /api/moodle/contents': async (req, url) => {
    const id = Number(url.searchParams.get('courseid'));
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Cours invalide.');
    return getContents(id, url.searchParams.has('refresh'));
  },

  'GET /api/calendar': async (req, url) => getCalendar(url.searchParams.has('refresh')),

  'POST /api/calendar/test': async (req) => {
    const { url } = await readBody(req);
    const normalized = normalizeCalendarUrl(url);
    if (!normalized) throw new HttpError(400, "Ce lien n'est pas une adresse valide.");
    const events = await fetchICS(normalized);
    return { url: normalized, count: events.length };
  },
};

// ---------------------------------------------------------------- fichiers statiques

async function serveStatic(res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    rel = '/';
  }
  if (rel === '/') rel = '/index.html';
  const file = resolve(PUBLIC_DIR, `.${rel}`);
  if (!file.startsWith(PUBLIC_DIR + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Introuvable');
  }
}

// ---------------------------------------------------------------- serveur

const server = http.createServer(async (req, res) => {
  const host = req.headers.host || '';
  if (!HOSTS.has(host)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Accès refusé');
    return;
  }
  const url = new URL(req.url, `http://${host}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET') {
        const origin = req.headers.origin;
        if (origin && !ORIGINS.has(origin)) throw new HttpError(403, 'Origine refusée.');
        if (!String(req.headers['content-type'] || '').includes('application/json')) {
          throw new HttpError(415, 'Format non supporté.');
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/moodle/file') {
        await proxyFile(res, url);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/library/file') {
        await serveDocument(res, url);
        return;
      }
      const handler = routes[`${req.method} ${url.pathname}`];
      if (!handler) throw new HttpError(404, 'Route inconnue.');
      sendJSON(res, 200, await handler(req, url));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    await serveStatic(res, url.pathname);
  } catch (err) {
    const e = toHttpError(err);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (url.pathname === '/api/moodle/file' || url.pathname === '/api/library/file') {
      res.writeHead(e.status, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Carnet</title><body style="font:15px/1.5 system-ui;padding:48px;color:#111">${escapeHtml(e.message)}</body>`,
      );
      return;
    }
    sendJSON(res, e.status, { error: e.message, code: e.code });
  }
});

function openBrowser(target) {
  const cmd =
    process.platform === 'win32' ? `start "" "${target}"` : process.platform === 'darwin' ? `open "${target}"` : `xdg-open "${target}"`;
  exec(cmd, () => {});
}

const appUrl = `http://127.0.0.1:${PORT}`;

// Carnet tourne déjà : si c'est une ancienne version du code, on lui demande de redémarrer
// (le nouveau processus lit les fichiers à jour), puis on attend qu'il réponde.
async function versionOf() {
  try {
    const r = await fetch(`${appUrl}/api/version`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? (await r.json()).version : 'ancienne';
  } catch {
    return null;
  }
}

async function replaceOutdated() {
  if ((await versionOf()) === CODE_VERSION) {
    console.log(`Carnet tourne déjà : ${appUrl}`);
    return;
  }
  try {
    const r = await fetch(`${appUrl}/api/server/restart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: appUrl },
      body: '{}',
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) throw new Error();
  } catch {
    console.log('Une ancienne version de Carnet tourne et ne peut pas redémarrer seule.');
    console.log('Ferme-la (Gestionnaire des tâches → Node.js) puis relance Carnet.');
    return;
  }
  console.log('Carnet a été mis à jour : redémarrage…');
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 250));
    if ((await versionOf()) === CODE_VERSION) break;
  }
}

// Redémarrage demandé depuis l'interface : le nouveau processus attend que le port se libère.
let listenRetries = 0;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && process.argv.includes('--restart') && listenRetries++ < 40) {
    setTimeout(() => server.listen(PORT, HOST), 250);
    return;
  }
  if (err.code === 'EADDRINUSE') {
    replaceOutdated().finally(() => {
      if (OPEN_BROWSER) openBrowser(appUrl);
      setTimeout(() => process.exit(0), 500);
    });
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Carnet est lancé.');
  console.log(`  → ${appUrl}`);
  console.log('');
  console.log('  Laisse cette fenêtre ouverte pendant que tu utilises le site.');
  console.log('  Pour arrêter : ferme la fenêtre ou appuie sur Ctrl+C.');
  console.log('');
  if (OPEN_BROWSER) openBrowser(appUrl);
  // CARNET_NO_AI=1 : pas de lecture automatique (utile pour tester sans consommer de quota).
  library.load().then(() => {
    if (!process.env.CARNET_NO_AI) ai.start();
  });
});
