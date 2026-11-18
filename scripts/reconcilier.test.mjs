// Essais de la commande de réconciliation, sur des journaux écrits dans un dossier temporaire ; aucun n'écrit dans logs/ du dépôt.
// usage : node --test scripts/reconcilier.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

const RACINE = path.resolve(import.meta.dirname, '..')
const COMMANDE = path.join(RACINE, 'scripts', 'reconcilier.mjs')
const USAGE = 'usage : npm run reconcilier -- [--sortie <fichier>] <journal>…'
const DUREE_MAX = 120_000

const dossier = mkdtempSync(path.join(tmpdir(), 'reconcilier essais '))
after(() => rmSync(dossier, { recursive: true, force: true }))

function reconcilier(args, cwd = RACINE) {
  const r = spawnSync(process.execPath, [COMMANDE, ...args], { cwd, encoding: 'utf8', timeout: DUREE_MAX })
  return { code: r.status, stdout: r.stdout, stderr: r.stderr }
}

function jourLocal(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate())
}

const l = (genre, id, valeur, horodatage, auteur = 'MARTIN Paul') => ({ versionFormat: 1, horodatage, auteur, genre, id, valeur, produitLe: '2026-11-13' })

function ecrireJournal(chemin, lignes) {
  const fichier = path.join(dossier, chemin)
  mkdirSync(path.dirname(fichier), { recursive: true })
  writeFileSync(fichier, lignes.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') + '\n')
  return fichier
}

/*
 * Deux postes, deux jours, un même nom de fichier le 17/11 ; un partage rangé par poste.
 * - poste A, 17/11 : MARTIN valide RM-GHS-1 à 09:00, la commente à 09:01 ; répond à Q-1 ; une ligne tronquée.
 * - poste B, 17/11 : DURAND met RM-GHS-1 « à revoir » à 10:00 ; commente RM-ANCIENNE-7, sans avis dans les journaux.
 * - poste A, 18/11 : MARTIN efface sa réponse à Q-1 à 00:30 ; un fichier qui n'est pas un journal.
 * Attendu : RM-GHS-1 « à revoir » de DURAND avec le commentaire de MARTIN, Q-1 vide signée MARTIN du 18/11,
 * le commentaire de RM-ANCIENNE-7 écarté et nommé, la ligne tronquée nommée par son fichier et son numéro.
 */
const PARTAGE = path.join(dossier, 'partage')
const A17 = ecrireJournal('partage/poste A/saisies-2026-11-17.jsonl', [
  l('avis', 'RM-GHS-1', 'validee', '2026-11-17T09:00:00.000+01:00'),
  l('commentaire', 'RM-GHS-1', 'Conforme au manuel.', '2026-11-17T09:01:00.000+01:00'),
  l('reponse', 'Q-1', 'Oui.', '2026-11-17T09:02:00.000+01:00'),
  JSON.stringify(l('avis', 'RM-GHS-2', 'validee', '2026-11-17T09:03:00.000+01:00')).slice(0, 50),
])
const B17 = ecrireJournal('partage/poste B/saisies-2026-11-17.jsonl', [
  l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-17T10:00:00.000+01:00', 'DURAND Claire'),
  l('commentaire', 'RM-ANCIENNE-7', 'Toujours valable ?', '2026-11-17T10:05:00.000+01:00', 'DURAND Claire'),
])
ecrireJournal('partage/poste A/saisies-2026-11-18.jsonl', [l('reponse', 'Q-1', '', '2026-11-18T00:30:00.000+01:00')])
ecrireJournal('partage/poste A/notes.txt', ['pas un journal'])
ecrireJournal('partage/poste A/saisies-reconciliees-2026-11-18.json', ['{}'])

const ATTENDU = {
  versionFormat: 1,
  saisies: {
    regles: { 'RM-GHS-1': { avis: 'aRevoir', commentaire: 'Conforme au manuel.', auteur: 'DURAND Claire', date: '2026-11-17' } },
    questions: { 'Q-1': { reponse: '', auteur: 'MARTIN Paul', date: '2026-11-18' } },
  },
}

test('un dossier parcouru avec ses sous-dossiers : fichier de saisies v1, une ligne sur stdout, écartés et illisibles sur stderr, code 0', () => {
  const sortie = path.join(dossier, 'sorties', 'reconciliees.json')
  mkdirSync(path.dirname(sortie), { recursive: true })
  writeFileSync(sortie, 'ancien contenu')
  const r = reconcilier(['--sortie', sortie, PARTAGE])
  assert.equal(r.code, 0, r.stderr)
  assert.deepEqual(r.stdout.trimEnd().split(/\r?\n/), [sortie + ' écrit : 3 journaux lus, 6 lignes rejouées, 1 avis, 1 réponse.'])
  assert.deepEqual(r.stderr.trimEnd().split(/\r?\n/), [
    A17 + ':4 : ligne illisible, écartée.',
    'Commentaire écarté sur RM-ANCIENNE-7, de DURAND Claire, le 2026-11-17T10:05:00.000+01:00 : aucun avis de cette règle dans les journaux.',
  ])
  const ecrit = readFileSync(sortie)
  assert.notEqual(ecrit[0], 0xef)
  assert.equal(ecrit.toString('utf8'), JSON.stringify(ATTENDU, null, 2))
})

test('un journal donné deux fois, par son dossier et par son chemin, compte une fois ; --sortie se place après les journaux', () => {
  const sortie = path.join(dossier, 'deux fois.json')
  const r = reconcilier([PARTAGE, B17, '--sortie', sortie])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, / écrit : 3 journaux lus, 6 lignes rejouées, 1 avis, 1 réponse\.\r?\n$/)
  assert.deepEqual(JSON.parse(readFileSync(sortie, 'utf8')), ATTENDU)
})

test('deux journaux du même jour, de deux postes, au même nom de fichier, donnés par leurs chemins : tous deux se rejouent', () => {
  const sortie = path.join(dossier, 'deux postes.json')
  const r = reconcilier(['--sortie', sortie, A17, B17])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, / écrit : 2 journaux lus, 5 lignes rejouées, 1 avis, 1 réponse\.\r?\n$/)
  assert.deepEqual(JSON.parse(readFileSync(sortie, 'utf8')).saisies.questions, { 'Q-1': { reponse: 'Oui.', auteur: 'MARTIN Paul', date: '2026-11-17' } })
})

test('sans --sortie : logs/saisies-reconciliees-AAAA-MM-JJ.json du répertoire courant, au jour du lancement, créé ou remplacé', () => {
  const courant = mkdtempSync(path.join(dossier, 'courant '))
  const attendu = path.join(courant, 'logs', 'saisies-reconciliees-' + jourLocal() + '.json')
  for (let i = 0; i < 2; i++) {
    const r = reconcilier([B17], courant)
    assert.equal(r.code, 0, r.stderr)
    assert.equal(r.stdout.trimEnd(), attendu + ' écrit : 1 journal lu, 2 lignes rejouées, 1 avis, 0 réponse.')
  }
  assert.deepEqual(JSON.parse(readFileSync(attendu, 'utf8')).saisies.regles, { 'RM-GHS-1': { avis: 'aRevoir', auteur: 'DURAND Claire', date: '2026-11-17' } })
})

test("usage invalide : code 2, ligne d'usage, rien d'écrit", () => {
  const sortie = path.join(dossier, 'jamais.json')
  for (const args of [[], ['--sortie', sortie], ['--sortie'], [PARTAGE, '--sortie'], ['--sortie', sortie, '--sortie', sortie, PARTAGE], ['-v', PARTAGE], [PARTAGE, '--journal'], ['--sortie', '', PARTAGE], ['']]) {
    const r = reconcilier(args)
    assert.equal(r.code, 2, JSON.stringify(args) + '\n' + r.stderr)
    assert.equal(r.stderr.trim(), USAGE)
    assert.equal(r.stdout, '')
  }
  assert.equal(existsSync(sortie), false)
})

test('chemin absent, aucun journal trouvé, sortie non écrite : code 1, une ligne qui le nomme', () => {
  const sortie = path.join(dossier, 'jamais.json')
  const absent = path.join(dossier, 'absent')
  let r = reconcilier(['--sortie', sortie, PARTAGE, absent])
  assert.equal(r.code, 1)
  assert.equal(r.stderr.trim(), absent + ' : chemin absent.')

  const vide = mkdtempSync(path.join(dossier, 'vide '))
  ecrireJournal(path.join(path.basename(vide), 'notes.txt'), ['rien'])
  r = reconcilier(['--sortie', sortie, vide])
  assert.equal(r.code, 1)
  assert.equal(r.stderr.trim(), 'Aucun journal saisies-AAAA-MM-JJ.jsonl dans ' + vide + '.')
  assert.equal(existsSync(sortie), false)

  const fichier = ecrireJournal('un fichier', ['pas un dossier'])
  const impossible = path.join(fichier, 'sortie.json')
  r = reconcilier(['--sortie', impossible, B17])
  assert.equal(r.code, 1)
  assert.ok(r.stderr.trim().split(/\r?\n/).at(-1).startsWith(impossible + ' : fichier non écrit ('), r.stderr)
  assert.equal(r.stdout, '')
})
