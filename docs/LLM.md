# Un LLM pour Carnet : feuille de route

L'objectif est double : rendre Carnet indépendant (gratuit, hors ligne, données qui restent sur le PC), et **apprendre** à construire un système à base de LLM. C'est exactement ce que demandent les stages Data & IA : pipelines LLM, RAG, évaluation, mise en production.

## Le point de départ réaliste

Entraîner un LLM « depuis zéro » qui rivalise avec Claude est hors de portée : il faut des milliers de GPU. En revanche, on peut faire trois choses accessibles :
1. **Comprendre** comment un LLM fonctionne en codant un petit GPT soi-même.
2. **Utiliser** un modèle open source déjà entraîné (Qwen, Llama, Mistral, Gemma), sur ton PC.
3. **L'adapter** à tes cours : par la recherche dans les documents (RAG), puis par un affinage léger (LoRA).

**Ta machine** : un i5-1240P, 16 Go de RAM et pas de carte graphique NVIDIA.
- Les modèles de 1 à 4 milliards de paramètres tournent sur le processeur, à environ 5 à 15 mots par seconde.
- L'affinage se fera sur un GPU gratuit dans le cloud (Google Colab ou Kaggle).

## Les étapes

### Étape 0 : comprendre (1 semaine, soirées)
- Suivre « Neural Networks: Zero to Hero » d'Andrej Karpathy, surtout la vidéo *Let's build GPT*.
- Coder un mini-GPT en PyTorch (nanoGPT) et l'entraîner sur le processeur avec tes propres fiches, pour voir la tokenisation, l'attention et la boucle d'entraînement.
- **Livrable** : un notebook qui génère du texte « à la manière de » tes cours. Il sera nul en qualité, mais tu auras tout compris.

### Étape 1 : un modèle local dans Carnet (2 à 3 jours)
- Installer **Ollama**, puis un petit modèle : `qwen2.5:3b` ou `llama3.2:3b`.
- Dans Carnet, ajouter un module `lib/llm.js` qui permet de choisir le moteur : Claude ou Ollama, avec le même format de réponse JSON.
- Commencer par les tâches simples : corriger une explication Feynman, une réponse d'entretien, générer des cartes à partir d'une notion.
- **Livrable** : un réglage « Moteur d'IA » dans Carnet.

### Étape 2 : poser une question à ses cours (RAG, 1 semaine)
- Découper les supports (déjà convertis en texte page par page) en morceaux.
- Calculer leurs « embeddings » avec un modèle léger (`nomic-embed-text` ou `bge-m3` via Ollama) et les stocker (SQLite, ou un simple fichier au début).
- À chaque question, retrouver les 5 morceaux les plus proches et les donner au modèle, qui répond en citant le document et la page.
- **Livrable** : une page « Demande à ton cours » dans Carnet.

### Étape 3 : l'adapter à tes cours (LoRA, 1 à 2 semaines)
- Construire un jeu de données à partir de ce que Claude a déjà produit pour tes cours : fiches, QCM, explications. On appelle ça la *distillation* : le grand modèle sert de professeur au petit.
- Affiner le petit modèle avec **QLoRA** (bibliothèques Unsloth ou Hugging Face PEFT et TRL) sur un GPU gratuit de Colab.
- L'exporter au format GGUF pour le faire tourner dans Ollama.
- **Livrable** : « carnet-qwen », un modèle à toi.

### Étape 4 : mesurer (en continu)
- Un banc d'essai construit à partir de ta banque de QCM : taux de bonnes réponses, fidélité aux sources, temps de réponse.
- Comparer Claude, le modèle de base et ton modèle affiné, puis documenter les cas d'échec.
- **Livrable** : un tableau de résultats dans le README. C'est un très bon sujet d'entretien.

## Ressources
- Karpathy, *Neural Networks: Zero to Hero* (YouTube) et le dépôt `nanoGPT`.
- Hugging Face, *LLM Course* (gratuit, en ligne).
- Documentation d'Ollama, d'Unsloth et de PEFT/TRL.
- Pour le RAG : le guide de LangChain, ou tout coder soi-même, ce qui apprend davantage.
