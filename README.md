# Carnet

**Un tableau de bord de révision local, relié à Moodle et à l'emploi du temps de l'école, qui transforme les supports de cours en fiches, flashcards et QCM grâce à Claude.**

> *A local-first study dashboard for engineering students: it syncs Moodle courses, assignments and the school timetable, keeps every course file offline, and uses Claude (through the locally installed Claude Code CLI) to turn each PDF into a study sheet, flashcards and quizzes with spaced repetition.*

Conçu pour l'ESIEA (Moodle `learning.esiea.fr`, emploi du temps PRONOTE « SAND »), mais toute instance Moodle avec le service mobile activé fonctionne.

---

## Fonctionnalités

| Page | Ce qu'elle fait |
| --- | --- |
| **Aujourd'hui** | Cours du jour, révisions planifiées, cartes à revoir, échéances, compte à rebours des partiels |
| **Agenda** | Semaine de cours (iCal PRONOTE), rendus et partiels, détection automatique des examens |
| **Cours** | Tous les fichiers Moodle téléchargés en local, classés (cours, TD/TP, examens, corrigés), lecteur PDF intégré |
| **Lecteur** | Le PDF à gauche ; la fiche, le plan avec liens vers les pages, les flashcards, le QCM et les exercices à droite |
| **Projets** | Devoirs Moodle importés automatiquement, statut de rendu, tâches, notes, consigne |
| **Révisions** | Matières, avancement par chapitre, ressources Moodle, planning de révision généré jusqu'aux partiels |
| **Entraînement** | Flashcards et QCM mélangés, répétition espacée, le score fait progresser les chapitres |

### Quelques choix intéressants

- **Zéro dépendance.** Serveur Node.js natif (`http`, `fetch`, `zlib`), interface en JavaScript pur (modules ES), sans framework ni étape de build.
- **Données locales.** Tout est stocké dans `data/` sur la machine ; le serveur n'écoute que sur `127.0.0.1`, vérifie l'en-tête `Host` (protection contre le DNS rebinding) et l'origine des requêtes.
- **Connexion Moodle sans mot de passe.** Utilise le même flux que l'application mobile officielle (`tool_mobile/launch.php`), compatible avec la connexion SSO Microsoft de l'école.
- **IA sans clé API.** Les documents sont lus par **Claude Code** installé sur le poste (`claude -p` avec sortie JSON structurée), donc avec l'abonnement Claude de l'utilisateur. Claude n'a accès qu'à l'outil de lecture, dans un dossier de travail isolé, sans connecteur MCP.
- **File d'attente intelligente.** Les documents sont traités par ordre de proximité des partiels, avec un plafond quotidien et une pause automatique en cas de limite d'utilisation.
- **Lecteurs maison** : iCalendar (fuseaux horaires inclus), extraction de texte des `.docx` / `.pptx` / `.odt` (lecture ZIP sans bibliothèque), rendu Markdown sécurisé.
- **Planning de révision** : chaque chapitre « à voir » demande deux sessions (apprendre, puis revoir deux jours plus tard), réparties selon l'urgence de chaque partiel.

## Installation

Prérequis : [Node.js](https://nodejs.org) 20 ou plus. Pour les fiches et quiz : [Claude Code](https://docs.claude.com/claude-code) installé et connecté.

```bash
git clone https://github.com/OMZBRK/carnet.git
cd carnet
npm start          # ouvre http://127.0.0.1:4317
```

Sous Windows, double-clic sur **`Installer Carnet.bat`** : il crée l'icône Carnet (Bureau et menu Démarrer), qui ouvre l'application dans sa propre fenêtre, et lance le serveur discrètement à chaque ouverture de session. Pour désinstaller : `powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Uninstall`. Sinon, `Lancer Carnet.bat` démarre Carnet ponctuellement.

Ensuite, dans **Réglages** :
1. **Moodle** : suivre les étapes pour récupérer le jeton de l'application mobile (aucun mot de passe n'est demandé ni stocké).
2. **Emploi du temps** : coller le lien d'export iCal de PRONOTE.
3. **Cours et fiches** : choisir le modèle Claude et le nombre de documents lus par jour.

## Architecture

```
server.js            serveur HTTP local : API, fichiers statiques, persistance
lib/moodle.js        client de l'API Web Services Moodle (service mobile)
lib/library.js       inventaire et copie locale des fichiers de cours
lib/ai.js            file d'attente de lecture par Claude Code, banque de questions
lib/ics.js           lecture iCalendar
lib/office.js        extraction de texte des documents Office / OpenDocument
public/              interface (HTML, CSS, JS sans dépendance)
  js/views/          une page par fichier
  js/plan.js         algorithme du planning de révision
  js/docs.js         bibliothèque côté client, répétition espacée
data/                (ignoré par git) état, jeton, cache, fichiers, fiches
```

## Données et confidentialité

Le dossier `data/` contient le jeton Moodle, les cours téléchargés, les fiches générées et la progression. Il est exclu du dépôt et ne quitte jamais la machine. Les seuls services contactés sont l'instance Moodle, le lien iCal configuré et, pour la génération des fiches, Claude via Claude Code.

## Licence

MIT
