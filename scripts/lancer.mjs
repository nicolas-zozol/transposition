/**
 * Package scripts — CLI Node et plugin Vite du dépôt : lancer.mjs, lanceur de `npm run build`, `npm run dev` et `npm run preview` ; ecrire-donnees.mjs, qui écrit public/donnees.js depuis un fichier de données ; reconcilier.mjs, la commande `npm run reconcilier` ; journal.ts, le plugin du journal des saisies, inscrit par vite.config.ts.
 * usage : node scripts/lancer.mjs build [<fichier de données>] | dev [<fichier de données>] [--journal <dossier>] | preview [--journal <dossier>], depuis la racine du dépôt
 *
 * Design: features/transposition/donnees-application/donnees-en-parametre/donnees-en-parametre.design.md (dépôt pb-transposition)
 * Requirements: R-DONNEESPARAM-01, R-DONNEESPARAM-02, R-DONNEESPARAM-03, R-DONNEESPARAM-04, R-DONNEESPARAM-21, R-DONNEESPARAM-22, R-DONNEESPARAM-24, R-DONNEESPARAM-41, R-DONNEESPARAM-42
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-21, R-JOURNALSAISIES-22, R-JOURNALSAISIES-23, R-JOURNALSAISIES-24, R-JOURNALSAISIES-25, R-JOURNALSAISIES-63, R-JOURNALSAISIES-64, R-JOURNALSAISIES-83
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createBuilder, createServer, preview } from 'vite'

const DONNEES_PAR_DEFAUT = 'transposition-kit/donnees/exemple.json'
const DONNEES_PUBLIQUES = 'public/donnees.js'
const PAGE_CONSTRUITE = 'dist/index.html'
const ECRIRE_DONNEES = path.join(import.meta.dirname, 'ecrire-donnees.mjs')
const OPTION_JOURNAL = '--journal'
const VARIABLE_JOURNAL = 'TRANSPOSITION_JOURNAL'
const USAGE =
  'usage : npm run build [-- <fichier de données>] | npm run dev [-- [<fichier de données>] [--journal <dossier>]] | npm run preview [-- --journal <dossier>] ; les options de Vite passent par npx vite'
const CODE_ECHEC = 1
const CODE_USAGE = 2

const MODES = {
  build: { fichier: true, journal: false },
  dev: { fichier: true, journal: true },
  preview: { fichier: false, journal: true },
}

const [mode, ...args] = process.argv.slice(2)
const commande = lireArguments(mode, args)
if (!commande) arreter(CODE_USAGE, USAGE)

delete process.env[VARIABLE_JOURNAL]
if (commande.journal) process.env[VARIABLE_JOURNAL] = path.resolve(commande.journal)

if (mode === 'preview') {
  const page = path.resolve(PAGE_CONSTRUITE)
  if (!existsSync(page)) arreter(CODE_ECHEC, page + ' absent : lancer npm run build avant npm run preview.')
} else {
  const fichier = commande.fichier ?? DONNEES_PAR_DEFAUT
  const code = ecrireDonnees(fichier)
  if (code !== 0) arreter(code, path.resolve(fichier) + " : données non écrites, rien n'est construit ni servi.")
}

await { build: construire, dev: servir, preview: servirLeBuild }[mode]().catch((erreur) => arreter(CODE_ECHEC, erreur instanceof Error ? erreur.message : String(erreur)))

function lireArguments(mode, args) {
  const accepte = Object.hasOwn(MODES, mode) ? MODES[mode] : null
  if (!accepte) return null
  const commande = { fichier: undefined, journal: undefined }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === OPTION_JOURNAL) {
      const dossier = args[++i]
      if (!accepte.journal || commande.journal !== undefined || !dossier || dossier.startsWith('-')) return null
      commande.journal = dossier
    } else {
      if (!accepte.fichier || commande.fichier !== undefined || arg === '' || arg.startsWith('-')) return null
      commande.fichier = arg
    }
  }
  return commande
}

function ecrireDonnees(fichier) {
  const resultat = spawnSync(process.execPath, [ECRIRE_DONNEES, fichier, DONNEES_PUBLIQUES], { stdio: 'inherit' })
  return resultat.status ?? CODE_ECHEC
}

async function construire() {
  // null, comme `vite build` : la construction suit config.builder.
  const constructeur = await createBuilder({}, null)
  await constructeur.buildApp()
}

async function servir() {
  const serveur = await createServer()
  await serveur.listen()
  serveur.printUrls()
  serveur.bindCLIShortcuts({ print: true })
}

async function servirLeBuild() {
  const serveur = await preview()
  serveur.printUrls()
  serveur.bindCLIShortcuts({ print: true })
}

function arreter(code, message) {
  console.error(message)
  process.exit(code)
}
