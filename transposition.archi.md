# Architecture: transposition

**Last updated:** 2026-11-17
**Kind:** app

## Overview

Application de validation de la transposition en Java d'une application de facturation clinique écrite en PowerBuilder, sans backend. Elle lit un fichier de données au `versionFormat` 1 et le montre en quatre onglets : Repérage (l'arbre d'appels d'une fonctionnalité), Carte (le même arbre en nœuds et flèches), Règles (les règles métier, leurs exemples Gherkin, leurs tests, les avis des experts) et Dépendances (l'ordre d'extraction). C'est le portage React du prototype de `transposition-kit/`. `npm run build` produit `dist/index.html`, un fichier unique qui s'ouvre en `file://`, et `dist/donnees.js`, les données. Les saisies des experts restent dans le navigateur et en sortent par un export JSON. L'app ne produit pas le fichier de données. Lancement, remplacement des données et essais : [README.md](README.md).

## Apps, modules, packages

- package `src/domaine` — types du fichier de données et du fichier de saisies v1 (`format.ts`, qui fait foi pour le format), libellés, formats français, index des arbres, fusion des saisies, découpe Gherkin ; TypeScript pur, n'importe aucun package.
- package `src/magasin` — l'état unique de l'application et ses actions (`creerMagasin`), chargement du fichier de données au démarrage, persistance des saisies dans `localStorage`, état dans le fragment de l'adresse, abonnement de React par `useSyncExternalStore`.
- package `src/vues` — une fonction pure par écran, du magasin aux objets affichés et à leurs gestionnaires, dont la disposition de la carte et du graphe en couches ; testé par Vitest.
- package `src/composants` — composants React de l'application : arbre d'appels, carte (React Flow), graphe en couches, tableau triable, bloc Gherkin, onglets, icônes ; `ui/` : composants shadcn new-york-v4 au thème BL Demo.
- package `src/ecrans` — la coquille (barre latérale, bandeau, dialogues) et les quatre onglets.
- package `src/hooks` — `useIsMobile`, lu par la barre latérale de `composants/ui`.
- package `src/essais-unitaires` — jeux de données de `transposition-kit/donnees/` lus depuis le disque, importés par les tests Vitest de `magasin` et `vues` ; hors de la construction.
- package `scripts` — CLI Node, entrée `lancer.mjs` : le lanceur de `npm run build` et `npm run dev`, et ses essais `lancer.test.mjs` en `node:test` ; `ecrire-donnees.mjs` contrôle un fichier de données et l'écrit en script `donnees.js`. N'importe aucun fichier de `src/`.
- package `essais` — essais Playwright : états des captures, parcours de bout en bout, interactions, sur le serveur de développement ; `dist/index.html` en `file://` et en HTTP.
- package `transposition-kit` — kit de portage, en lecture seule : prototype validé, design system BL Demo, captures de référence, jeux de données (`donnees/exemple.json`, données par défaut de `build` et `dev`), documents de référence du format.

Point d'entrée : `index.html` charge `./donnees.js`, puis `src/main.tsx`, qui charge les données, crée le magasin et rend la coquille de `src/ecrans`.

## Diagram

```
  Packages of app `transposition`. Arrow = depends on, labelled
  with its kind. Each package also imports those further down.

  `src/ecrans`
      │ library
      ↓
  `src/composants` ──library──→ `src/hooks`
      │ library
      ↓
  `src/vues`                      `src/essais-unitaires`
      │ library                       │ library, Vitest tests only
      ↓                               │
  `src/magasin` ←─────────────────────┘
      │ library
      ↓
  `src/domaine`

  `scripts` ──files──→ `transposition-kit` ←──files── `essais`
  `essais` ──HTTP, file://──→ dev server, dist/
```

## Boundaries

### CLI API of app `transposition`

Client code : l'équipe, boss, en commande sous PowerShell ou bash.

```
npm run build [-- <fichier de données>]   tsc -b, puis dist/index.html et dist/donnees.js
npm run dev   [-- <fichier de données>]   serveur de développement de Vite
  <fichier de données>  absolu ou relatif à la racine du dépôt ; défaut : transposition-kit/donnees/exemple.json
  codes : 0 ; 1 fichier absent, illisible ou refusé, échec de Vite ; 2 usage ; code de tsc -b (build)
npm run donnees                            public/donnees.js depuis exemple.json
npm run typecheck | lint | test | e2e | preview
```

### CLI API of package `scripts`

Client code : les scripts `build`, `dev` et `donnees` de `package.json`, `scripts/lancer.test.mjs`.

```
node scripts/lancer.mjs build|dev [<fichier de données>]      depuis la racine du dépôt
node scripts/ecrire-donnees.mjs <donnees.json> <donnees.js>
```

- `lancer.mjs` écrit `public/donnees.js` par `ecrire-donnees.mjs`, en processus enfant, puis construit ou sert l'application par l'API JavaScript de Vite, dans son propre processus ; un fichier refusé arrête la commande avant Vite.
- `ecrire-donnees.mjs` sort en code 1 sur un fichier absent, un JSON illisible, un fichier sans tableau `fonctionnalites` ou d'un `versionFormat` autre que 1, en code 2 sur un usage invalide ; il n'écrit qu'après ses contrôles.

### files API of app `transposition`

Client code : les jeux de `transposition-kit/donnees/`, tout producteur d'un fichier de données. `src/domaine/format.ts` fait foi.

```ts
type FichierDeDonnees = {
  versionFormat: 1;
  fonctions: Record<IdFonction, Fonction>;
  arbres: Record<IdFonction, Arbre>;
  fonctionnalites: Fonctionnalite[];
  dependances: Dependances;
  // … produitLe, application, saisies
};
type FichierDeSaisies, Fonction, Arbre, Fonctionnalite, Dependances
```

- Chargement, dans cet ordre : `window.TRANSPOSITION_DONNEES`, posé par `donnees.js` à côté de `index.html` ; `./donnees.json` par `fetch`, hors `file://` ; sinon un état vide qui invite à importer.
- Saisies : `localStorage`, clé `transposition.saisies.v1` ; « Exporter les saisies » écrit un `FichierDeSaisies`, « Importer » lit l'un ou l'autre fichier.

## Dependencies

- Depends on: Node 22 ou plus ; à l'exécution, React 19 (`react`, `react-dom`), React Flow 12 (`@xyflow/react`), `radix-ui`, `lucide-react`, `class-variance-authority`, `cn` ; à la construction et aux essais, Vite 8 (`@vitejs/plugin-react`, `@tailwindcss/vite`, `vite-plugin-singlefile`), TypeScript 7, Tailwind CSS 4 et `tw-animate-css`, `shadcn`, Vitest 5, Playwright 1.63 (Chromium), oxlint ; un fichier de données `versionFormat` 1.
- Used by: aucun app ni module ; l'équipe et les experts ouvrent `dist/index.html`.
