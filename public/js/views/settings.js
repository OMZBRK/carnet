// Page « Réglages » : connexion Moodle, emploi du temps SAND, apparence, données.
import { html, icon, segmented, applyTheme, toast } from '../ui.js';
import { api } from '../api.js';
import { getState, getMeta, setMeta, ui, update, refresh, flush, replaceState } from '../store.js';
import { syncSubjectsWithCourses } from '../model.js';
import { on } from '../actions.js';
import { syncMoodle, loadCalendar, kickAI } from '../sync.js';
import { armedButton, confirmArmed } from './shared.js';
import { libraryStatus } from './cours.js';
import * as D from '../dates.js';
import { gitSettings } from './git.js';
import { profileSettings } from './profil.js';

export const title = 'Réglages';

const SAND_URL = 'https://sand.esiea.fr/etudiant';

function launchUrl(site) {
  if (!ui.launchUrl) {
    const passport = Array.from(crypto.getRandomValues(new Uint32Array(2))).join('');
    ui.launchUrl = `${site}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${passport}&urlscheme=moodlemobile`;
  }
  return ui.launchUrl;
}

function section(titleText, text, body) {
  return html`<section class="settings-section">
    <div class="settings-intro"><h2>${titleText}</h2><p>${text}</p></div>
    <div class="settings-body">${body}</div>
  </section>`;
}

function moodleConnect(m) {
  const site = m.moodle.site || 'https://learning.esiea.fr';
  return html`
    ${m.moodle.expired ? html`<div class="notice notice-inv">${icon('alert')}<div><strong>Ta connexion Moodle a expiré.</strong> Refais les étapes ci-dessous pour la renouveler. Tes données sont conservées.</div></div>` : ''}
    <div class="steps">
      <div class="step"><span class="step-num">1</span><div class="step-body">
        <strong>Connecte-toi à Moodle dans ton navigateur</strong>
        <p>Avec ton compte Microsoft ESIEA, comme d'habitude. Si tu es déjà connecté, passe à l'étape suivante.</p>
        <a class="btn btn-secondary btn-sm" href="${site}/my/" target="_blank" rel="noopener">Ouvrir Moodle ${icon('external', 12)}</a>
      </div></div>
      <div class="step"><span class="step-num">2</span><div class="step-body">
        <strong>Dans l'onglet Moodle, ouvre l'outil « Réseau »</strong>
        <p>Toujours sur la page Moodle, appuie sur <kbd>F12</kbd>, clique sur l'onglet <strong style="display:inline">Réseau</strong> (ou <em>Network</em>) et coche <strong style="display:inline">Conserver le journal</strong> (<em>Preserve log</em>).</p>
      </div></div>
      <div class="step"><span class="step-num">3</span><div class="step-body">
        <strong>Colle ce lien dans la barre d'adresse de ce même onglet, puis Entrée</strong>
        <p>C'est le lien qu'utilise l'application mobile officielle de Moodle. La page ne change pas : c'est normal.</p>
        <div class="code">${launchUrl(site)}</div>
        <button class="btn btn-secondary btn-sm" data-action="settings:copy-launch">${icon('copy', 13)} Copier le lien</button>
      </div></div>
      <div class="step"><span class="step-num">4</span><div class="step-body">
        <strong>Récupère le lien moodlemobile://token=…</strong>
        <p>Dans la liste Réseau, clique sur la ligne <code>launch.php</code>, puis <strong style="display:inline">En-têtes</strong> (<em>Headers</em>). Dans les en-têtes de réponse, la ligne <code>location</code> contient <code>moodlemobile://token=…</code> : copie-la et colle-la ici. Tu peux aussi regarder l'onglet <strong style="display:inline">Console</strong>, qui affiche parfois <code>Failed to launch 'moodlemobile://token=…'</code>.</p>
        <div class="input-row">
          <input class="input" id="moodle-token" placeholder="moodlemobile://token=…" autocomplete="off" spellcheck="false" data-enter="settings:connect" />
          <button class="btn btn-primary" data-action="settings:connect" ${ui.connecting ? 'disabled' : ''}>${ui.connecting ? 'Connexion…' : 'Connecter'}</button>
        </div>
      </div></div>
    </div>
    <details class="consigne" style="margin:0">
      <summary>Autre méthode : la clé de sécurité ${icon('chevD', 14, 'chev')}</summary>
      <div class="prose" style="white-space:normal">Si tu as déjà utilisé l'application Moodle sur ton téléphone, ouvre Moodle → Préférences → <strong>Clés de sécurité</strong>, puis copie la clé du service « Moodle mobile web service » (32 caractères) et colle-la dans le champ ci-dessus.
      <div style="margin-top:10px"><a class="btn btn-secondary btn-sm" href="${site}/user/managetoken.php" target="_blank" rel="noopener">Ouvrir les clés de sécurité ${icon('external', 12)}</a></div></div>
    </details>
    <p class="muted" style="font-size:12.5px">Ton mot de passe n'est jamais demandé. Le jeton d'accès est enregistré uniquement sur ce PC, dans le dossier <code>data</code> de Carnet.</p>
  `;
}

function moodleConnected(s, m) {
  const courses = Object.values(s.courses).sort((a, b) => Number(b.inProgress) - Number(a.inProgress) || a.name.localeCompare(b.name, 'fr'));
  const tracked = courses.filter((c) => c.tracked).length;
  const initials = (m.moodle.fullname || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return html`
    <div class="connected">
      <span class="avatar">${initials}</span>
      <div class="connected-main"><strong>${m.moodle.fullname}</strong><span>Moodle ESIEA · synchronisé ${D.timeAgo(s.moodle.syncedAt)}</span></div>
      <button class="btn btn-secondary btn-sm ${ui.syncing ? 'spin' : ''}" data-action="sync:moodle" ${ui.syncing ? 'disabled' : ''}>${icon('refresh', 13)} ${ui.syncing ? 'Synchronisation…' : 'Synchroniser'}</button>
      ${armedButton('moodle-out', 'Déconnecter', 'Confirmer', 'settings:disconnect', '', 'x')}
    </div>
    ${courses.length
      ? html`<div class="sub-head"><h3>Cours suivis</h3><span class="muted">${tracked} sur ${courses.length} · les cours suivis deviennent des matières et leurs devoirs des projets</span></div>
          <div class="course-list">${courses.map(
            (c) => html`<label class="course-row ${c.tracked ? '' : 'off'}">
              <input type="checkbox" class="switch" ${c.tracked ? 'checked' : ''} data-change="settings:track" data-course="${c.id}" />
              <span class="course-name">${c.name}</span>
              ${c.inProgress ? '' : html`<span class="tag">Terminé</span>`}
            </label>`,
          )}</div>`
      : html`<p class="muted">Aucun cours pour le moment. Lance une synchronisation.</p>`}
  `;
}

function calendarBody(s) {
  const cal = ui.calendar;
  if (s.settings.icalUrl) {
    return html`
      <div class="connected">
        <span class="avatar">${icon('calendar', 16)}</span>
        <div class="connected-main"><strong>Emploi du temps relié</strong><span>${cal.error ? cal.error : cal.fetchedAt ? `${cal.events.length} cours · mis à jour ${D.timeAgo(cal.fetchedAt)}` : 'Chargement…'}</span></div>
        <button class="btn btn-secondary btn-sm ${cal.loading ? 'spin' : ''}" data-action="sync:calendar" ${cal.loading ? 'disabled' : ''}>${icon('refresh', 13)} Actualiser</button>
        ${armedButton('ical-out', 'Retirer', 'Confirmer', 'settings:ical-remove', '', 'x')}
      </div>
      <p class="muted" style="font-size:12.5px;word-break:break-all">${s.settings.icalUrl}</p>`;
  }
  return html`<div class="steps">
    <div class="step"><span class="step-num">1</span><div class="step-body">
      <strong>Ouvre SAND</strong>
      <p>Connecte-toi avec tes identifiants ESIEA.</p>
      <a class="btn btn-secondary btn-sm" href="${SAND_URL}" target="_blank" rel="noopener">Ouvrir SAND ${icon('external', 12)}</a>
    </div></div>
    <div class="step"><span class="step-num">2</span><div class="step-body">
      <strong>Récupère le lien iCal de ton emploi du temps</strong>
      <p>Dans <strong style="display:inline">Emploi du temps</strong>, clique sur l'icône de calendrier « Exporter » ou « iCal », puis copie le lien proposé. Il commence souvent par <code>https://</code> ou <code>webcal://</code>.</p>
    </div></div>
    <div class="step"><span class="step-num">3</span><div class="step-body">
      <strong>Colle-le ici</strong>
      <div class="input-row">
        <input class="input" id="ical-url" placeholder="https://…" autocomplete="off" spellcheck="false" data-enter="settings:ical-save" />
        <button class="btn btn-primary" data-action="settings:ical-save" ${ui.icalSaving ? 'disabled' : ''}>${ui.icalSaving ? 'Vérification…' : 'Enregistrer'}</button>
      </div>
    </div></div>
  </div>`;
}

function libraryBody(s) {
  const lib = ui.library;
  const job = lib.job || {};
  const ai = lib.ai || {};
  const set = s.settings.ai;
  return html`
    <div class="connected">
      <span class="avatar">${icon('files', 16)}</span>
      <div class="connected-main"><strong>${job.count || 0} documents · ${job.downloaded || 0} sur ce PC</strong><span>${D.sizeLabel(job.bytes) || '0 Mo'} · mis à jour ${D.timeAgo(job.syncedAt)}</span></div>
      <button class="btn btn-secondary btn-sm ${job.running ? 'spin' : ''}" data-action="lib:sync" ${job.running || !getMeta().moodle.connected ? 'disabled' : ''}>${icon('refresh', 13)} ${job.running ? 'Mise à jour…' : 'Mettre à jour'}</button>
    </div>
    ${libraryStatus(lib)}
    ${ai.available === false
      ? html`<div class="notice">${icon('alert')}<div><strong>Claude Code est introuvable sur ce PC.</strong> La lecture automatique a besoin de Claude Code installé et connecté à ton compte.</div></div>`
      : ''}
    <div class="setting-rows">
      <label class="setting-row">
        <div><strong>Lecture automatique par Claude</strong><p>Claude lit chaque support de cours et prépare une fiche, des flashcards et un QCM. Ça passe par ton abonnement Claude, sans frais en plus, mais ça compte dans tes limites d'utilisation.</p></div>
        <input type="checkbox" class="switch" ${set.enabled ? 'checked' : ''} data-change="ai:enabled" />
      </label>
      <div class="setting-row">
        <div><strong>Modèle</strong><p>Sonnet est le meilleur compromis. Opus est plus précis mais consomme ton quota plus vite. Haiku est le plus économe.</p></div>
        <select class="select input-sm" data-change="ai:model">
          ${[
            ['sonnet', 'Sonnet (recommandé)'],
            ['opus', 'Opus'],
            ['haiku', 'Haiku'],
          ].map(([v, l]) => html`<option value="${v}" ${v === set.model ? 'selected' : ''}>${l}</option>`)}
        </select>
      </div>
      <div class="setting-row">
        <div><strong>Documents lus par jour</strong><p>Un plafond pour garder du quota pour toi. ${ai.processedToday || 0} lu${ai.processedToday > 1 ? 's' : ''} aujourd'hui · ${ai.done || 0} fiches prêtes · ${ai.pending || 0} en attente.</p></div>
        <span class="stepper">
          <button type="button" data-action="ai:step" data-delta="-5" aria-label="Moins">−</button>
          <output>${set.dailyLimit}</output>
          <button type="button" data-action="ai:step" data-delta="5" aria-label="Plus">+</button>
        </span>
      </div>
    </div>`;
}

export function render() {
  const s = getState();
  const m = getMeta();
  return html`
    <header class="page-head"><div><p class="eyebrow">Connexions et préférences</p><h1>Réglages</h1></div></header>
    ${section('Moodle', 'Cours, fichiers, devoirs et dates de rendu de learning.esiea.fr.', m.moodle.connected ? moodleConnected(s, m) : moodleConnect(m))}
    ${section('Profil de révision', 'Ton temps, ton niveau, ce que tu aimes : Carnet adapte la mission du jour, les séances et le menu.', profileSettings(s))}
    ${section('GitLab et GitHub', 'Tes dépôts reliés à tes projets : derniers commits, pipelines, et ce qui n’est pas encore fusionné avant un rendu.', gitSettings())}
    ${section('Emploi du temps', 'Tes cours et examens depuis SAND (PRONOTE), mis à jour automatiquement.', calendarBody(s))}
    ${section('Cours et fiches', 'Tous tes documents Moodle gardés sur ce PC, et lus par Claude pour préparer fiches et quiz.', libraryBody(s))}
    ${section(
      'Apparence',
      'Clair, sombre, ou selon le réglage de Windows.',
      segmented(
        [
          ['auto', 'Automatique'],
          ['light', 'Clair'],
          ['dark', 'Sombre'],
        ],
        s.settings.theme,
        'settings:theme',
      ),
    )}
    ${section(
      'Raccourcis clavier',
      'Pour aller plus vite.',
      html`<div class="shortcut-list">
        <span><kbd>1</kbd>…<kbd>6</kbd></span><span>Changer de page</span>
        <span><kbd>Espace</kbd><kbd>1</kbd><kbd>2</kbd></span><span>Pendant un entraînement : révéler, puis « à revoir » / « je savais » (ou choisir la réponse du QCM)</span>
        <span><kbd>N</kbd></span><span>Nouveau projet ou nouvelle matière (selon la page)</span>
        <span><kbd>S</kbd></span><span>Démarrer ou mettre en pause le minuteur</span>
        <span><kbd>Échap</kbd></span><span>Fermer le panneau ouvert</span>
      </div>`,
    )}
    ${section(
      'Données',
      'Tout est enregistré sur ce PC, dans le dossier data de Carnet. Fais une sauvegarde de temps en temps.',
      html`<div class="actions-row" style="margin:0">
        <button class="btn btn-secondary btn-sm" data-action="settings:restart">${icon('refresh', 13)} Redémarrer Carnet</button>
        <button class="btn btn-secondary btn-sm" data-action="settings:export">${icon('download', 13)} Exporter une sauvegarde</button>
        <label class="btn btn-secondary btn-sm">${icon('upload', 13)} Restaurer une sauvegarde<input type="file" accept="application/json,.json" data-change="settings:import" hidden /></label>
      </div>`,
    )}
  `;
}

on({
  'settings:copy-launch': async () => {
    try {
      await navigator.clipboard.writeText(launchUrl(getMeta().moodle.site || 'https://learning.esiea.fr'));
      toast('Lien copié');
    } catch {
      toast('Copie impossible : sélectionne le lien à la main.', 'error');
    }
  },
  'settings:connect': async () => {
    const input = document.getElementById('moodle-token')?.value.trim();
    if (!input) {
      toast('Colle d’abord le lien moodlemobile://token=…', 'error');
      return;
    }
    ui.connecting = true;
    refresh();
    try {
      const r = await api('/api/moodle/connect', { method: 'POST', body: { input } });
      setMeta(r.meta);
      ui.launchUrl = null;
      toast(`Connecté en tant que ${r.meta.moodle.fullname}`);
      await syncMoodle({ quiet: false });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      ui.connecting = false;
      refresh();
    }
  },
  'settings:disconnect': async (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    try {
      const r = await api('/api/moodle/disconnect', { method: 'POST', body: {} });
      ui.contents = {};
      setMeta(r.meta);
      toast('Moodle déconnecté. Tes matières et projets sont conservés.');
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'settings:track': (el) =>
    update((s) => {
      const c = s.courses[el.dataset.course];
      if (!c) return;
      c.tracked = el.checked;
      syncSubjectsWithCourses(s);
    }),
  'settings:ical-save': async () => {
    const url = document.getElementById('ical-url')?.value.trim();
    if (!url) return;
    ui.icalSaving = true;
    refresh();
    try {
      const r = await api('/api/calendar/test', { method: 'POST', body: { url } });
      update((s) => (s.settings.icalUrl = r.url));
      await flush();
      toast(`Emploi du temps relié · ${r.count} événements trouvés`);
      await loadCalendar({ force: true });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      ui.icalSaving = false;
      refresh();
    }
  },
  'settings:ical-remove': (el) => {
    if (!confirmArmed(el.dataset.key)) return;
    update((s) => (s.settings.icalUrl = ''));
    ui.calendar = { loading: false, configured: false, events: [], fetchedAt: 0, error: null };
    refresh();
  },
  'ai:enabled': (el) => {
    update((s) => (s.settings.ai.enabled = el.checked));
    kickAI();
  },
  'ai:model': (el) => update((s) => (s.settings.ai.model = el.value)),
  'ai:step': (el) => {
    update((s) => (s.settings.ai.dailyLimit = Math.max(5, Math.min(200, s.settings.ai.dailyLimit + Number(el.dataset.delta)))));
    kickAI();
  },
  'settings:theme': (el) => {
    update((s) => (s.settings.theme = el.dataset.value));
    applyTheme(el.dataset.value);
  },
  'settings:restart': async () => {
    await flush();
    try {
      await api('/api/server/restart', { method: 'POST', body: {} });
    } catch {
      /* le serveur s'arrête : erreur attendue */
    }
    toast('Redémarrage de Carnet…');
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const r = await fetch('/api/library/status', { cache: 'no-store' });
        if (r.ok) {
          location.reload();
          return;
        }
      } catch {
        /* pas encore prêt */
      }
    }
    toast('Carnet ne redémarre pas : relance-le avec son icône.', 'error');
  },
  'settings:export': () => {
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `carnet-sauvegarde-${D.dayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'settings:import': async (el) => {
    const file = el.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object' || !data.settings || !Array.isArray(data.subjects)) throw new Error();
      replaceState(data);
      applyTheme(getState().settings.theme);
      toast('Sauvegarde restaurée');
    } catch {
      toast("Ce fichier n'est pas une sauvegarde Carnet valide.", 'error');
    }
    el.value = '';
  },
});
