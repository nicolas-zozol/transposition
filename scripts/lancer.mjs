/**
 * Package scripts — CLI Node du dépôt : lancer.mjs, lanceur de `npm run build` et `npm run dev`, écrit public/donnees.js depuis un fichier de données, exemple.json par défaut, par ecrire-donnees.mjs, puis construit ou sert l'application par l'API JavaScript de Vite.
 * usage : node scripts/lancer.mjs build|dev [<fichier de données>], depuis la racine du dépôt
 *
 * Design: features/transposition/donnees-application/donnees-en-parametre/donnees-en-parametre.design.md (dépôt pb)
 * Requirements: R-DONNEESPARAM-01, R-DONNEESPARAM-02, R-DONNEESPARAM-03, R-DONNEESPARAM-04, R-DONNEESPARAM-21, R-DONNEESPARAM-22, R-DONNEESPARAM-23, R-DONNEESPARAM-24, R-DONNEESPARAM-41, R-DONNEESPARAM-42
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { createBuilder, createServer } from 'vite'

const MODES = ['build', 'dev']
const DONNEES_PAR_DEFAUT = 'transposition-kit/donnees/exemple.json'
const DONNEES_PUBLIQUES = 'public/donnees.js'
const ECRIRE_DONNEES = path.join(import.meta.dirname, 'ecrire-donnees.mjs')
const USAGE = 'usage : npm run build|dev [-- <fichier de données>] ; les options de Vite passent par npx vite'
const CODE_ECHEC = 1
const CODE_USAGE = 2

const [mode, ...fichiers] = process.argv.slice(2)
if (!usageValide(mode, fichiers)) arreter(CODE_USAGE, USAGE)

const fichier = fichiers[0] ?? DONNEES_PAR_DEFAUT
const code = ecrireDonnees(fichier)
if (code !== 0) arreter(code, path.resolve(fichier) + " : données non écrites, rien n'est construit ni servi.")

await (mode === 'build' ? construire() : servir()).catch((erreur) => arreter(CODE_ECHEC, erreur instanceof Error ? erreur.message : String(erreur)))

function usageValide(mode, fichiers) {
  if (!MODES.includes(mode) || fichiers.length > 1) return false
  return fichiers.length === 0 || (fichiers[0] !== '' && !fichiers[0].startsWith('-'))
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

function arreter(code, message) {
  console.error(message)
  process.exit(code)
}
