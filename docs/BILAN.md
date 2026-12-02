# Carnet : bilan et feuille de route

*Décembre 2026.*

## Ce que Carnet sait faire

| Domaine | Fonctions |
|---|---|
| **Sources** | Moodle (cours, fichiers, devoirs, notes), emploi du temps SAND, GitLab et GitHub |
| **Cours** | Bibliothèque de tous les supports. Claude les lit et produit des fiches en notions (schéma, page du cours, vidéo, piège, test de compréhension), des cartes et des QCM |
| **Réviser** | Répétition espacée (FSRS), quiz par matière en pratique alternée, partiel blanc, méthode Feynman corrigée, carnet d'erreurs, feuille blanche, Pomodoro, méthode du jour, vidéos vérifiées par chapitre |
| **S'organiser** | Aujourd'hui, agenda coloré (annulations, rattrapages), projets et rendus, planning de révision, formations et projets perso |
| **Notes** | Maquette ECTS par bloc, barèmes trouvés dans les supports, objectifs, courbe de progression |
| **Carrière** | Préparation d'entretien : pitch, histoires STAR, questions, simulation corrigée, retours |
| **Technique** | Application locale sans dépendance, abonnement Claude (pas d'API payante), installable (PWA), plusieurs fenêtres sans conflit, mise à jour automatique du serveur |

## Comparaison avec les meilleurs outils

| Outil | Son point fort | Dans Carnet ? |
|---|---|---|
| Anki | Répétition espacée, cartes à trous, masquage d'images, appli mobile | FSRS oui ; cartes à trous, masquage d'images et mobile **non** |
| NotebookLM | Poser une question à ses sources (avec citations), résumés audio, cartes mentales | **Non** |
| Quizlet / StudySmarter | Génération à partir des PDF, modes de jeu, mobile | Génération oui ; jeux et mobile **non** |
| RemNote / Obsidian | Notes reliées aux cartes, graphe des notions | **Non** (pas de prise de notes personnelle) |
| Forest / Duolingo | Séries, récompenses, rappels bienveillants | **Non** |
| Todoist / TickTick | Saisie rapide en langage naturel, rappels | Projets oui ; saisie rapide et rappels **non** |
| Notion | Tout personnalisable, modèles | Peu personnalisable |

**Ce qui manque le plus**
1. Réviser **sur le téléphone**, dans les transports, en 5 minutes.
2. Des **rappels** : rien ne vient te chercher si tu n'ouvres pas Carnet.
3. **Poser une question à ses cours** avec la page citée, comme NotebookLM.
4. **Écouter** ses fiches (résumé audio).
5. Une **personnalisation** réelle : Carnet fonctionne pareil pour tout le monde.

## Ce qu'on peut ajouter, par ordre d'intérêt

### 1. Profil de révision : pour quelqu'un qui n'a pas l'habitude
Un questionnaire de 2 minutes au premier lancement, modifiable ensuite :
- Temps disponible par jour (10, 20, 45 min ou plus) et moments préférés (matin, transports, soir).
- Niveau d'aisance : « je débute », « je révise parfois », « je suis rodé ».
- Méthodes préférées (cartes, quiz, Feynman, vidéos) et objectif (valider, mention, une matière précise).
- Pages à masquer pour garder une interface simple.

Ensuite, Carnet adapte tout : la taille des séances, la méthode du jour, le nombre de nouvelles cartes et le ton des rappels.

### 2. Mode « une seule chose »
Sur Aujourd'hui, une grande carte unique : « Ta mission du jour : 12 minutes, cartes de Réseaux ». Un bouton, c'est lancé. Le reste du tableau de bord reste repliable. C'est le meilleur remède contre la procrastination quand on débute.

### 3. Séries et bilan de la semaine
- Une série de jours actifs, avec un joker par semaine pour ne pas culpabiliser.
- Une carte de chaleur de l'activité.
- Le dimanche : un bilan automatique (ce qui a été fait, ce qui arrive, une note encourageante).

### 4. Rappels
- Notification Windows le matin (la mission du jour) et à J-3 et J-1 d'un rendu.
- Option : un résumé envoyé dans Outlook ou Teams.

### 5. Réviser sur le téléphone
- Ouvrir Carnet depuis le téléphone sur le Wi-Fi de la maison, avec un code d'accès.
- Une vue mobile limitée à l'essentiel : cartes, quiz, mission du jour, rendus.

### 6. Poser une question à son cours
Une recherche dans tous les supports (RAG), avec une réponse qui cite le document et la page. C'est la première brique du LLM maison (voir [LLM.md](LLM.md)).

### 7. Autres idées
- **Écouter ses fiches** : lecture vocale avec la voix de Windows, gratuite et hors ligne.
- **Cartes à trous et masquage d'images** sur les schémas des cours.
- **Cartes mentales** d'une matière, générées à partir des notions.
- **Annales** : rattacher les sujets d'examen aux notions et s'entraîner dessus.
- **Simulation de notes** : « si j'ai 12 à l'examen, est-ce que je valide le bloc ? ».
- **Export Anki** pour partager un paquet de cartes avec la promo.

## Vers d'autres élèves
Ce qui est déjà prêt : les maquettes (ECTS, blocs) sont des données, la détection des cours passe par les codes Moodle, et rien n'est propre à une seule personne dans le code.

Ce qu'il faudrait ajouter :
- un compte par élève et des données séparées ;
- un hébergement (serveur de l'école ou cloud) ;
- un fournisseur d'IA au choix : Claude, un modèle local, ou l'API de l'école ;
- une maquette par école et par année, ajoutée sans toucher au code.
