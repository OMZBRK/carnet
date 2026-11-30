// Bibliothèque hors ligne : inventaire des fichiers de tes cours Moodle et copie locale.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as moodle from './moodle.js';

export const KINDS = ['cours', 'exercices', 'examen', 'corrige', 'autre'];
const AUTO_DOWNLOAD_MAX = 60 * 1024 * 1024;
const DOC_EXT = new Set(['pdf', 'ppt', 'pptx', 'doc', 'docx', 'odt', 'odp', 'xls', 'xlsx', 'ods', 'txt', 'md', 'csv', 'json', 'ipynb', 'py', 'c', 'h', 'java', 'sql', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'zip', 'rar', '7z', 'tar', 'gz']);

export function extOf(name) {
  const m = String(name).toLowerCase().match(/\.([a-z0-9]{1,6})$/);
  return m ? m[1] : '';
}

export function classify({ name, module, section, ext }) {
  const s = `${module} ${name}`.toLowerCase();
  const sec = String(section).toLowerCase();
  if (/corrig|correction|solution|\bsol\b/.test(s)) return 'corrige';
  if (/annale|examen|partiel|\bds\d*\b|contr[ôo]le|\bcc\d*\b|\bexam/.test(s)) return 'examen';
  if (/\btd\d*\b|\btp\d*\b|td[-_ ]?\d|tp[-_ ]?\d|exo|exercice|travaux|\blab\b|labo|sujet|[ée]nonc[ée]|worksheet|exercise/.test(s)) return 'exercices';
  if (/\b(td|tp|exercices?|travaux|labs?)\b/.test(sec)) return 'exercices';
  if (['pdf', 'ppt', 'pptx', 'doc', 'docx', 'odt', 'odp', 'md', 'txt'].includes(ext)) return 'cours';
  return 'autre';
}

const safeName = (n) => String(n).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').slice(0, 120);
const makeId = (...parts) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);

async function exists(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

export function createLibrary({ dataDir, readJSON, writeJSON, readState, requireMoodle, getContents, onSynced }) {
  const root = join(dataDir, 'library');
  const indexFile = join(root, 'index.json');
  let index = null;
  const job = { running: false, phase: '', total: 0, done: 0, current: '', errors: [], startedAt: 0, finishedAt: 0, added: 0 };
  const downloading = new Map();

  async function load() {
    if (!index) index = await readJSON(indexFile, { docs: {}, syncedAt: 0 });
    return index;
  }
  const save = () => writeJSON(indexFile, index);
  const abs = (doc) => join(root, doc.file);

  async function download(doc, token) {
    const dir = join(root, 'files', String(doc.courseId));
    await mkdir(dir, { recursive: true });
    const fname = `${doc.id.slice(0, 8)}-${safeName(doc.name)}`;
    const res = await moodle.fetchFile(token, doc.url);
    const type = res.headers.get('content-type') || '';
    // Moodle répond en JSON quand il refuse un fichier ; sauf pour les fichiers qui sont eux-mêmes du JSON.
    const jsonExpected = ['json', 'ipynb'].includes(doc.ext);
    if (!res.ok || (type.includes('application/json') && !jsonExpected)) throw new Error(`Moodle a refusé « ${doc.name} » (${res.status})`);
    const tmp = join(dir, `${fname}.part`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    await rename(tmp, join(dir, fname));
    doc.file = `files/${doc.courseId}/${fname}`;
    doc.downloadedAt = Date.now();
  }

  async function ensureFile(doc) {
    if (doc.file && (await exists(abs(doc)))) return abs(doc);
    if (!downloading.has(doc.id)) {
      const p = (async () => {
        const m = await requireMoodle();
        await download(doc, m.token);
        await save();
      })().finally(() => downloading.delete(doc.id));
      downloading.set(doc.id, p);
    }
    await downloading.get(doc.id);
    return abs(doc);
  }

  async function sync() {
    Object.assign(job, { running: true, phase: 'Inventaire des cours', total: 0, done: 0, current: '', errors: [], startedAt: Date.now(), added: 0 });
    try {
      await load();
      const state = await readState();
      const courses = Object.values(state?.courses || {}).filter((c) => c.tracked);
      const scanned = new Set();
      const seen = new Set();
      for (const c of courses) {
        job.current = c.name;
        let sections;
        try {
          ({ sections } = await getContents(c.id, true));
        } catch (err) {
          job.errors.push(`${c.name} : ${err.message}`);
          continue;
        }
        scanned.add(c.id);
        for (const sec of sections) {
          for (const m of sec.modules) {
            for (const f of m.files) {
              const id = makeId(c.id, m.id, f.path, f.name);
              seen.add(id);
              const prev = index.docs[id];
              const ext = extOf(f.name);
              const doc = {
                ...(prev || {}),
                id,
                courseId: c.id,
                section: sec.name,
                sectionNum: sec.section,
                module: m.name,
                moduleId: m.id,
                moduleType: m.type,
                name: f.name,
                folder: f.path || '',
                url: f.url,
                size: f.size,
                mime: f.mime,
                ext,
                time: f.time,
                gone: false,
              };
              doc.kind = prev?.kindManual ? prev.kind : classify({ name: f.name, module: m.name, section: sec.name, ext });
              if (!prev) {
                doc.addedAt = Date.now();
                job.added++;
              } else if (prev.time && f.time && prev.time !== f.time) {
                doc.file = null;
                if (doc.ai?.status === 'done') doc.ai = { status: 'pending', updated: true };
              }
              index.docs[id] = doc;
            }
          }
        }
      }
      for (const doc of Object.values(index.docs)) {
        if (scanned.has(doc.courseId) && !seen.has(doc.id)) doc.gone = true;
      }
      index.syncedAt = Date.now();
      await save();

      const todo = Object.values(index.docs).filter(
        (d) => !d.gone && !d.file && d.size <= AUTO_DOWNLOAD_MAX && DOC_EXT.has(d.ext) && !/^(audio|video)\//.test(d.mime || ''),
      );
      Object.assign(job, { phase: 'Téléchargement', total: todo.length, done: 0 });
      if (todo.length) {
        const m = await requireMoodle();
        let i = 0;
        const worker = async () => {
          while (i < todo.length) {
            const d = todo[i++];
            job.current = d.name;
            try {
              await download(d, m.token);
            } catch (err) {
              job.errors.push(err.message);
            }
            job.done++;
            if (job.done % 10 === 0) await save();
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        await save();
      }
    } catch (err) {
      job.errors.push(err.message);
    } finally {
      Object.assign(job, { running: false, phase: '', current: '', finishedAt: Date.now() });
      onSynced?.();
    }
  }

  function start() {
    if (!job.running) sync();
    return status();
  }

  function status() {
    const docs = index ? Object.values(index.docs).filter((d) => !d.gone) : [];
    return {
      ...job,
      errors: job.errors.slice(-6),
      syncedAt: index?.syncedAt || 0,
      count: docs.length,
      downloaded: docs.filter((d) => d.file).length,
      bytes: docs.reduce((n, d) => n + (d.file ? d.size || 0 : 0), 0),
    };
  }

  function setAi(id, ai) {
    const doc = index?.docs[id];
    if (doc) doc.ai = ai;
  }

  function setKind(id, kind) {
    const doc = index?.docs[id];
    if (doc && KINDS.includes(kind)) {
      doc.kind = kind;
      doc.kindManual = true;
    }
  }

  async function removeFiles() {
    await rm(join(root, 'files'), { recursive: true, force: true });
    for (const d of Object.values(index?.docs || {})) d.file = null;
    await save();
  }

  return {
    load,
    save,
    abs,
    ensureFile,
    start,
    status,
    setAi,
    setKind,
    removeFiles,
    list: () => (index ? Object.values(index.docs) : []),
    get: (id) => index?.docs[id],
  };
}
