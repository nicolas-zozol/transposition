/**
 * Commande de réconciliation : rejoue les journaux des saisies vers un fichier de saisies v1 que « Importer » lit.
 * usage : node scripts/reconcilier.mjs [--sortie <fichier>] <journal>…, depuis la racine du dépôt ; un <journal> est un fichier ou un dossier
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-63, R-JOURNALSAISIES-64
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runnerImport } from 'vite'

const RACINE = path.resolve(import.meta.dirname, '..')
const OPTION_SORTIE = '--sortie'
const JOURNAL = /^saisies-\d{4}-\d{2}-\d{2}\.jsonl$/
const USAGE = 'usage : npm run reconcilier -- [--sortie <fichier>] <journal>…'
const CODE_ECHEC = 1
const CODE_USAGE = 2

const commande = lireArguments(process.argv.slice(2))
if (!commande) arreter(CODE_USAGE, USAGE)

const fichiers = trouverJournaux(commande.journaux)
const charger = (f) => runnerImport(f, { configFile: false, root: RACINE, logLevel: 'silent' })
const { module: journal } = await charger('/src/domaine/journal.ts')
const { module: rejeu } = await charger('/src/domaine/rejeu.ts')

const lues = fichiers.map((f) => ({ fichier: f, ...journal.lireJournal(readFileSync(f, 'utf8')) }))
lues.forEach(({ fichier, illisibles }) => illisibles.forEach((n) => console.error(fichier + ':' + n + ' : ligne illisible, écartée.')))
const { saisies, ecartes, rejouees } = rejeu.rejouer(lues.flatMap((l) => l.lignes))
ecartes.forEach((l) => console.error('Commentaire écarté sur ' + l.id + ', de ' + l.auteur + ', le ' + l.horodatage + ' : aucun avis de cette règle dans les journaux.'))

const sortie = path.resolve(commande.sortie ?? path.join('logs', 'saisies-reconciliees-' + journal.jourDe(journal.horodatage(new Date())) + '.json'))
try {
  mkdirSync(path.dirname(sortie), { recursive: true })
  writeFileSync(sortie, JSON.stringify(saisies, null, 2), 'utf8')
} catch (erreur) {
  arreter(CODE_ECHEC, sortie + ' : fichier non écrit (' + (erreur instanceof Error ? erreur.message : String(erreur)) + ').')
}
const nbAvis = Object.keys(saisies.saisies.regles).length
const nbReponses = Object.keys(saisies.saisies.questions).length
console.log(
  sortie +
    ' écrit : ' +
    [compte(fichiers.length, 'journal lu', 'journaux lus'), compte(rejouees, 'ligne rejouée', 'lignes rejouées'), nbAvis + ' avis', compte(nbReponses, 'réponse', 'réponses')].join(', ') +
    '.',
)

function lireArguments(args) {
  const commande = { sortie: undefined, journaux: [] }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === OPTION_SORTIE) {
      const fichier = args[++i]
      if (commande.sortie !== undefined || !fichier || fichier.startsWith('-')) return null
      commande.sortie = fichier
    } else if (arg === '' || arg.startsWith('-')) return null
    else commande.journaux.push(arg)
  }
  return commande.journaux.length ? commande : null
}

function trouverJournaux(journaux) {
  const chemins = journaux.map((c) => path.resolve(c))
  const absent = chemins.find((c) => !existsSync(c))
  if (absent) arreter(CODE_ECHEC, absent + ' : chemin absent.')
  const trouves = new Set(chemins.flatMap((c) => (statSync(c).isDirectory() ? parcourir(c) : [c])))
  if (!trouves.size) arreter(CODE_ECHEC, 'Aucun journal saisies-AAAA-MM-JJ.jsonl dans ' + chemins.join(', ') + '.')
  return [...trouves]
}

function parcourir(dossier) {
  return readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && JOURNAL.test(e.name))
    .map((e) => path.join(e.parentPath, e.name))
    .sort()
}

function compte(n, un, plusieurs) {
  return n + ' ' + (n > 1 ? plusieurs : un)
}

function arreter(code, message) {
  console.error(message)
  process.exit(code)
}
