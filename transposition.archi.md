# Architecture: transposition

**Last updated:** 2026-11-18
**Kind:** app

## Overview

Application de validation de la transposition en Java d'une application de facturation clinique écrite en PowerBuilder. Elle lit un fichier de données au `versionFormat` 1 et le montre en quatre onglets : Repérage (l'arbre d'appels d'une fonctionnalité), Carte (le même arbre en nœuds et flèches), Règles (les règles métier, leurs exemples Gherkin, leurs tests, les avis des experts) et Dépendances (l'ordre d'extraction). C'est le portage React du prototype de `transposition-kit/`. `npm run build` produit `dist/index.html`, un fichier unique, et `dist/donnees.js`, les données. Le serveur de Vite sert l'app, sous `npm run dev` ou `npm run preview`, et écrit chaque saisie des experts au journal du jour, sur le disque ; ouverte en `file://`, la page n'affiche qu'un message qui renvoie à `npm run preview`. Les saisies restent aussi dans le navigateur et en sortent par un export JSON ; le journal revient dans l'app par `npm run reconcilier`, puis « Importer ». L'app n'a pas d'autre serveur que celui de Vite et ne produit pas le fichier de données. Lancement, remplacement des données, journal et essais : [README.md](README.md).

## Apps, modules, packages

- package `src/domaine` — types du fichier de données, du fichier de saisies et de la ligne du journal v1 (`format.ts`, qui fait foi pour le format), libellés, formats français, index des arbres, fusion des saisies, découpe Gherkin, lecture et horodatage de la ligne du journal (`journal.ts`), rejeu des journaux (`rejeu.ts`) ; TypeScript pur, n'importe aucun package.
- package `src/magasin` — l'état unique de l'application et ses actions (`creerMagasin`), chargement du fichier de données au démarrage, persistance des saisies dans `localStorage`, file des lignes du journal et leur envoi au serveur (`envoi.ts`), état dans le fragment de l'adresse, abonnement de React par `useSyncExternalStore`.
- package `src/vues` — une fonction pure par écran, du magasin aux objets affichés et à leurs gestionnaires, dont la disposition de la carte et du graphe en couches ; testé par Vitest.
- package `src/composants` — composants React de l'application : arbre d'appels, carte (React Flow), graphe en couches, tableau triable, bloc Gherkin, onglets, icônes ; `ui/` : composants shadcn new-york-v4 au thème BL Demo.
- package `src/ecrans` — la coquille (barre latérale, bandeau, dialogues), les quatre onglets et `HorsServeur`, le seul écran rendu en `file://`.
- package `src/hooks` — `useIsMobile`, lu par la barre latérale de `composants/ui`.
- package `src/essais-unitaires` — jeux de données de `transposition-kit/donnees/` lus depuis le disque, importés par les tests Vitest de `magasin` et `vues` ; hors de la construction.
- package `scripts` — CLI Node et plugin Vite, entrée `lancer.mjs` : le lanceur de `npm run build`, `npm run dev` et `npm run preview` ; `ecrire-donnees.mjs` contrôle un fichier de données et l'écrit en script `donnees.js` ; `reconcilier.mjs`, la commande `npm run reconcilier` ; `journal.ts`, le plugin `journalDesSaisies`, inscrit par `vite.config.ts` ; leurs essais `lancer.test.mjs` et `reconcilier.test.mjs` en `node:test`. N'atteint de `src/` que `src/domaine`, par import (`journal.ts`) ou par `runnerImport` de Vite (`reconcilier.mjs`).
- package `essais` — essais Playwright : états des captures, parcours de bout en bout, interactions, journal des saisies, sur le serveur de développement, qui journalise dans `test-results/journal` ; `dist/index.html` en `file://` et sous `npm run preview`.
- package `transposition-kit` — kit de portage, en lecture seule : prototype validé, design system BL Demo, captures de référence, jeux de données (`donnees/exemple.json`, données par défaut de `build` et `dev`), documents de référence du format.

Point d'entrée : `index.html` charge `./donnees.js`, puis `src/main.tsx`. Servi par HTTP, `src/main.tsx` charge les données, crée la file du journal et le magasin, et rend la coquille de `src/ecrans` ; en `file://`, il ne rend que `HorsServeur`. `vite.config.ts` inscrit le plugin `journalDesSaisies` sur tout serveur de Vite.

## Diagram

```
  Packages of app `transposition`. Arrow = depends on, labelled
  with its kind. Down the left column, each package also imports
  those further down.

  `src/ecrans`                                `vite.config.ts`
      │ library                                   │ library
      ↓                                           ↓
  `src/composants` ──library──→ `src/hooks`   `scripts`
      │ library                                 ↑    │
      ↓                                         │    │
  `src/vues`           `src/essais-unitaires`   │    │
      │ library            │ library,           │    │
      ↓                    │ Vitest tests only  │    │
  `src/magasin` ←──────────┘                    │    │
      ├──────────────── HTTP ───────────────────┘    │
      │ library                                      │ library
      ↓                                              │
  `src/domaine` ←────────────────────────────────────┘

  `scripts` ──files──→ `transposition-kit` ←──files── `essais`
  `essais` ──CLI──→ `scripts`
  `essais` ──library──→ `src/domaine`
  `essais` ──HTTP, file://──→ dev server, preview server, dist/
```

## Boundaries

### CLI API of app `transposition`

Client code : l'équipe, les experts sur leur poste, boss, en commande sous PowerShell ou bash.

```
npm run dev     [-- [<fichier de données>] [--journal <dossier>]]   serveur de Vite, journal des saisies
npm run preview [-- --journal <dossier>]                           sert dist/, journal des saisies
npm run build   [-- <fichier de données>]                          tsc -b, puis dist/index.html et dist/donnees.js
  <fichier de données>  absolu ou relatif à la racine du dépôt ; défaut : transposition-kit/donnees/exemple.json
  <dossier>             absolu ou relatif à la racine du dépôt, créé s'il manque ; défaut : logs/
  codes : 0 ; 1 fichier absent, illisible ou refusé, dist/index.html absent (preview), échec de Vite ; 2 usage ; code de tsc -b (build)
npm run reconcilier -- [--sortie <fichier>] <journal>…
  <journal>  fichier .jsonl ou dossier, sous-dossiers compris
  sortie : le fichier --sortie, sinon logs/saisies-reconciliees-AAAA-MM-JJ.json, remplacé s'il existe
  stdout : le fichier écrit et ses comptes ; stderr : lignes illisibles, commentaires écartés
  codes : 0 ; 1 chemin absent, aucun journal, sortie non écrite ; 2 usage
npm run donnees                            public/donnees.js depuis exemple.json
npm run typecheck | lint | test | e2e
```

### HTTP API of app `transposition`

Client code : `posterAuServeur` de `src/magasin/envoi.ts`, dans le navigateur. Servie par le plugin `journalDesSaisies` sous tout serveur de Vite qui lit `vite.config.ts`.

```
POST /api/saisies   body : une LigneJournal, JSON, 1 Mio au plus
  204  ligne ajoutée au journal du jour du serveur
  400  corps de plus d'1 Mio, JSON illisible ou ligne mal formée : rien n'est écrit
  405  méthode autre que POST : rien n'est écrit
  500  dossier ou fichier non accessible en écriture : rien n'est écrit
```

- Le plugin écrit la ligne que rend `lireLigne`, jamais le corps reçu, une écriture à la fois.
- Le navigateur garde les lignes non écrites dans `localStorage`, clé `transposition.journal.v1`, et les envoie de la plus ancienne à la plus récente ; une ligne reçue en 204 ou en 400 quitte la file, tout autre statut ou l'absence de réponse en 10 s arrête l'envoi.
- `dev` et `preview` servent sur le port 5173, ou le port libre suivant : saisies et file du navigateur vont par port.

### CLI API of package `scripts`

Client code : les scripts `build`, `dev`, `preview`, `donnees` et `reconcilier` de `package.json` ; `scripts/lancer.test.mjs`, `scripts/reconcilier.test.mjs`, `essais/disque.spec.ts`, `essais/journal.spec.ts`.

```
node scripts/lancer.mjs build   [<fichier de données>]                   depuis la racine du dépôt
node scripts/lancer.mjs dev     [<fichier de données>] [--journal <dossier>]
node scripts/lancer.mjs preview [--journal <dossier>]
node scripts/reconcilier.mjs    [--sortie <fichier>] <journal>…
node scripts/ecrire-donnees.mjs <donnees.json> <donnees.js>
```

- `lancer.mjs` : `build` et `dev` écrivent `public/donnees.js` par `ecrire-donnees.mjs`, en processus enfant, puis construisent ou servent l'application par l'API JavaScript de Vite, dans son propre processus ; un fichier refusé arrête la commande avant Vite. `preview` contrôle `dist/index.html` et sert `dist/` sans écrire `public/donnees.js`. Le dossier `--journal`, résolu contre le répertoire courant, passe au plugin par la variable `TRANSPOSITION_JOURNAL`.
- `ecrire-donnees.mjs` sort en code 1 sur un fichier absent, un JSON illisible, un fichier sans tableau `fonctionnalites` ou d'un `versionFormat` autre que 1, en code 2 sur un usage invalide ; il n'écrit qu'après ses contrôles.
- `reconcilier.mjs` charge `lireJournal` et `rejouer` de `src/domaine` par `runnerImport` de Vite et écrit un `FichierDeSaisies` en JSON indenté, UTF-8 sans BOM.

### library API of package `scripts`

Client code : `vite.config.ts`.

```ts
type OptionsJournal  // dossier : absolu ou relatif à la racine de Vite ; logs/ par défaut

interface JournalDesSaisies {
  /** POST /api/saisies, par configureServer et configurePreviewServer */
  journalDesSaisies(options?: OptionsJournal): Plugin;
}
```

### library API of package `src/domaine`

Client code hors de `src/` : `scripts/journal.ts` ; `scripts/reconcilier.mjs`, par `runnerImport` ; `essais/disque.spec.ts`, `essais/journal.spec.ts`. Seule cette part de l'API figure ici.

```ts
type LigneJournal, Rejeu, FichierDeSaisies, DateIso

interface Journal {
  /** la ligne aux sept champs, dans l'ordre d'écriture ; null quand elle est mal formée */
  lireLigne(x: unknown): LigneJournal | null;
  /** les lignes d'un texte JSON Lines ; les numéros des lignes illisibles */
  lireJournal(contenu: string): { lignes: LigneJournal[]; illisibles: number[] };
  horodatage(maintenant: Date): string;
  jourDe(horodatage: string): DateIso;
  nomDuJournal(maintenant: Date): string;
}

interface RejeuDuJournal {
  /** les saisies d'un seul navigateur qui aurait reçu toutes les lignes */
  rejouer(lignes: LigneJournal[]): Rejeu;
}
```

- `src/domaine` n'a que des imports relatifs ; `journal.ts` n'importe que `./format.ts` et `./formats.ts`, avec leur extension.

### files API of app `transposition`

Client code : les jeux de `transposition-kit/donnees/`, tout producteur d'un fichier de données ; l'équipe, qui rassemble les journaux ; `npm run reconcilier` ; « Importer ». `src/domaine/format.ts` fait foi.

```ts
type FichierDeDonnees = {
  versionFormat: 1;
  fonctions: Record<IdFonction, Fonction>;
  arbres: Record<IdFonction, Arbre>;
  fonctionnalites: Fonctionnalite[];
  dependances: Dependances;
  // … produitLe, application, saisies
};
/** une ligne de saisies-AAAA-MM-JJ.jsonl ; le journal ne fait que s'allonger */
type LigneJournal = {
  versionFormat: 1;
  horodatage: string;  // heure locale du poste, AAAA-MM-JJTHH:MM:SS.mmm±HH:MM
  genre: 'avis' | 'commentaire' | 'reponse';
  id: IdRegle | IdQuestion;
  valeur: string;      // vide : commentaire ou réponse effacés
  // … auteur, produitLe
};
type FichierDeSaisies, Fonction, Arbre, Fonctionnalite, Dependances
```

- Chargement, dans cet ordre : `window.TRANSPOSITION_DONNEES`, posé par `donnees.js` à côté de `index.html` ; `./donnees.json` par `fetch` ; sinon un état vide qui invite à importer.
- Saisies : `localStorage`, clé `transposition.saisies.v1` ; « Exporter les saisies » écrit un `FichierDeSaisies`, « Importer » lit l'un ou l'autre fichier ; une réponse importée vide retire la réponse en place.
- Journal : JSON Lines, UTF-8 sans BOM, `\n` ; `saisies-AAAA-MM-JJ.jsonl` au jour du poste qui sert l'app, dans `logs/` ou le dossier `--journal`, un sous-dossier par poste sur un partage. Une ligne par avis donné ou changé, et par champ de commentaire ou de réponse quitté avec un texte changé.
- `npm run reconcilier` écrit un `FichierDeSaisies` ; une réponse effacée en dernier y figure, vide.

## Dependencies

- Depends on: Node 22 ou plus ; à l'exécution, le serveur de Vite 8, sous `npm run dev` ou `npm run preview`, et un dossier de journal accessible en écriture, `logs/` par défaut ; dans le navigateur, React 19 (`react`, `react-dom`), React Flow 12 (`@xyflow/react`), `radix-ui`, `lucide-react`, `class-variance-authority`, `cn` ; à la construction et aux essais, Vite 8 (`@vitejs/plugin-react`, `@tailwindcss/vite`, `vite-plugin-singlefile`), TypeScript 7, Tailwind CSS 4 et `tw-animate-css`, `shadcn`, Vitest 5, Playwright 1.63 (Chromium), oxlint ; un fichier de données `versionFormat` 1.
- Used by: aucun app ni module ; les experts ouvrent l'adresse que sert `npm run dev` ou `npm run preview`.
