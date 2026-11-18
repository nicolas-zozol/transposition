// Essais du lanceur et du journal des saisies, en série depuis la racine du dépôt : ils réécrivent dist/ et public/donnees.js,
// écrivent leurs journaux dans un dossier temporaire ou sous test-results/, jamais dans logs/, et finissent sur une construction sans chemin.
// usage : node --test scripts/lancer.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as attendre } from 'node:timers/promises'
import { stripVTControlCharacters as sansCouleurs } from 'node:util'

const RACINE = path.resolve(import.meta.dirname, '..')
const LANCEUR = path.join(RACINE, 'scripts', 'lancer.mjs')
const ECRIRE_DONNEES = path.join(RACINE, 'scripts', 'ecrire-donnees.mjs')
const DIST = path.join(RACINE, 'dist')
const DONNEES_PUBLIQUES = path.join(RACINE, 'public', 'donnees.js')
const USAGE =
  'usage : npm run build [-- <fichier de données>] | npm run dev [-- [<fichier de données>] [--journal <dossier>]] | npm run preview [-- --journal <dossier>] ; les options de Vite passent par npx vite'
const DUREE_MAX = 180_000
const UN_MIO = 1024 * 1024

const exemple = JSON.parse(readFileSync(path.join(RACINE, 'transposition-kit', 'donnees', 'exemple.json'), 'utf8'))
const donneesDuLanceur = {
  ...exemple,
  produitLe: '2026-11-17',
  fonctionnalites: exemple.fonctionnalites.map((f, i) => ({ ...f, titre: 'Fonctionnalité ' + (i + 1) + ' du lanceur' })),
}

const dossier = mkdtempSync(path.join(tmpdir(), 'lancer essais '))
after(() => rmSync(dossier, { recursive: true, force: true }))

const FICHIER_DU_LANCEUR = ecrireJson('donnees du lanceur.json', donneesDuLanceur)

function ecrireTexte(nom, texte) {
  const fichier = path.join(dossier, nom)
  writeFileSync(fichier, texte)
  return fichier
}

function ecrireJson(nom, donnees) {
  return ecrireTexte(nom, JSON.stringify(donnees, null, 2))
}

function lancer(args, cwd = RACINE) {
  const r = spawnSync(process.execPath, [LANCEUR, ...args], { cwd, encoding: 'utf8', timeout: DUREE_MAX })
  return { code: r.status, stdout: r.stdout, stderr: r.stderr }
}

function jourLocal(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate())
}

function ligneDuJournal(champs = {}) {
  return { versionFormat: 1, horodatage: '2026-11-18T00:30:12.345+01:00', auteur: 'ESSAI Lanceur', genre: 'avis', id: 'RM-CHAMBREPART-3', valeur: 'validee', produitLe: '2026-11-17', ...champs }
}

function ligneEcrite(donnees) {
  return 'public/donnees.js écrit : ' + donnees.fonctionnalites.length + ' fonctionnalités, ' + Object.keys(donnees.arbres).length + ' arbres, données du ' + donnees.produitLe + '.'
}

function lireDonneesJs(texte) {
  const [, entete, json] = texte.match(/^\/\* (.*) \*\/\nwindow\.TRANSPOSITION_DONNEES = (.*);\n$/s)
  return { entete, donnees: JSON.parse(json) }
}

function empreinte(fichier) {
  return { contenu: createHash('sha256').update(readFileSync(fichier)).digest('hex'), modifieLe: statSync(fichier).mtimeMs }
}

function etatDesSorties() {
  const dist = existsSync(DIST)
    ? Object.fromEntries(
        readdirSync(DIST, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => [path.relative(DIST, path.join(e.parentPath, e.name)), empreinte(path.join(e.parentPath, e.name))]),
      )
    : null
  return { dist, publiques: existsSync(DONNEES_PUBLIQUES) ? empreinte(DONNEES_PUBLIQUES) : null }
}

async function demarrerServeur(args, { mode = 'dev', env = process.env } = {}) {
  const enfant = spawn(process.execPath, [LANCEUR, mode, ...args], { cwd: RACINE, stdio: 'pipe', env })
  const fin = new Promise((resolve) => enfant.on('exit', resolve))
  let sortie = ''
  enfant.stdout.setEncoding('utf8')
  enfant.stderr.setEncoding('utf8')
  enfant.stderr.on('data', (morceau) => (sortie += morceau))
  const adresse = new Promise((resolve, reject) => {
    enfant.stdout.on('data', (morceau) => {
      sortie += morceau
      const local = sansCouleurs(sortie).match(/Local:\s+(http:\/\/\S+)/)
      if (local) resolve(local[1])
    })
    enfant.on('exit', (code) => reject(new Error('serveur arrêté, code ' + code + '\n' + sortie)))
  })
  const arreter = async () => {
    if (enfant.exitCode !== null || enfant.signalCode !== null) return
    enfant.kill()
    await fin
  }
  try {
    const base = await adresse
    const lire = async (chemin) => {
      const reponse = await fetch(new URL(chemin, base))
      assert.equal(reponse.status, 200)
      return reponse.text()
    }
    const poster = async (corps, methode = 'POST') => {
      const reponse = await fetch(new URL('api/saisies', base), { method: methode, headers: { 'content-type': 'application/json' }, body: methode === 'GET' ? undefined : corps })
      await reponse.arrayBuffer()
      return reponse.status
    }
    return { base, lire, poster, sortie: () => sansCouleurs(sortie), arreter }
  } catch (erreur) {
    await arreter()
    throw erreur
  }
}

test('package.json : prebuild lance tsc -b, build, dev et preview passent par le lanceur, reconcilier par sa commande, donnees reste tel quel', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RACINE, 'package.json'), 'utf8'))
  assert.equal(scripts.prebuild, 'tsc -b')
  assert.equal(scripts.build, 'node scripts/lancer.mjs build')
  assert.equal(scripts.dev, 'node scripts/lancer.mjs dev')
  assert.equal(scripts.preview, 'node scripts/lancer.mjs preview')
  assert.equal(scripts.reconcilier, 'node scripts/reconcilier.mjs')
  assert.equal(scripts.predev, undefined)
  assert.equal(scripts.donnees, 'node scripts/ecrire-donnees.mjs transposition-kit/donnees/exemple.json public/donnees.js')
})

test("usage invalide : code 2, ligne d'usage, rien d'écrit ni servi", () => {
  const avant = etatDesSorties()
  const journal = path.join(dossier, 'journal refuse')
  const usages = [
    [],
    ['inconnu'],
    ['build', ''],
    ['dev', ''],
    ['build', FICHIER_DU_LANCEUR, FICHIER_DU_LANCEUR],
    ['dev', '--port'],
    ['build', '-c'],
    ['dev', '--journal'],
    ['dev', FICHIER_DU_LANCEUR, '--journal'],
    ['dev', '--journal', ''],
    ['dev', '--journal', '--port'],
    ['dev', '--journal', journal, '--journal', journal],
    ['build', '--journal', journal],
    ['build', FICHIER_DU_LANCEUR, '--journal', journal],
    ['preview', FICHIER_DU_LANCEUR],
    ['preview', '--journal'],
    ['preview', '--journal', journal, FICHIER_DU_LANCEUR],
    ['preview', '--port', '4000'],
    ['preview', ''],
  ]
  for (const args of usages) {
    const r = lancer(args)
    assert.equal(r.code, 2, JSON.stringify(args) + '\n' + r.stderr)
    assert.equal(r.stderr.trim(), USAGE)
    assert.equal(r.stdout, '')
  }
  assert.deepEqual(etatDesSorties(), avant)
  assert.equal(existsSync(journal), false)
})

test('preview sans dist/index.html : code 1, une ligne qui renvoie à npm run build, rien de servi, public/donnees.js tel quel', () => {
  const avant = etatDesSorties()
  const repertoire = mkdtempSync(path.join(dossier, 'sans dist '))
  const r = lancer(['preview'], repertoire)
  assert.equal(r.code, 1, r.stdout + r.stderr)
  assert.ok(r.stderr.split(/\r?\n/).includes(path.join(repertoire, 'dist', 'index.html') + ' absent : lancer npm run build avant npm run preview.'), r.stderr)
  assert.doesNotMatch(sansCouleurs(r.stdout), /Local:/)
  assert.deepEqual(etatDesSorties(), avant)
})

test("dev --journal <dossier absent> : la ligne s'écrit au fichier du jour du dossier donné, créé ; 400 sans rien écrire sur un corps illisible, mal formé ou de plus d'1 Mio ; 405 hors POST", { timeout: DUREE_MAX }, async () => {
  const journal = path.join(dossier, 'journaux du lanceur', 'poste A')
  const serveur = await demarrerServeur(['--journal', journal])
  try {
    assert.ok(serveur.sortie().split(/\r?\n/).includes('Journal des saisies : ' + journal), serveur.sortie())
    const refus = [
      '{ pas du json',
      '',
      JSON.stringify([ligneDuJournal()]),
      JSON.stringify(ligneDuJournal({ versionFormat: 2 })),
      JSON.stringify(ligneDuJournal({ auteur: '' })),
      JSON.stringify(ligneDuJournal({ valeur: 'refusee' })),
      JSON.stringify(ligneDuJournal({ horodatage: '2026-11-18T00:30:12Z' })),
      JSON.stringify(ligneDuJournal({ genre: 'commentaire', valeur: 'x'.repeat(UN_MIO) })),
    ]
    for (const corps of refus) assert.equal(await serveur.poster(corps), 400, corps.slice(0, 80))
    assert.equal(await serveur.poster(null, 'GET'), 405)
    assert.equal(await serveur.poster(JSON.stringify(ligneDuJournal()), 'PUT'), 405)
    assert.equal(existsSync(journal), false)

    const texte = 'Ligne 1\nLigne 2 « é »'
    const recue = { produitLe: '2026-11-17', navigateur: 'Edge', ...ligneDuJournal({ genre: 'commentaire', valeur: texte }) }
    assert.equal(await serveur.poster(JSON.stringify(recue)), 204)
    const fichier = path.join(journal, 'saisies-' + jourLocal() + '.jsonl')
    const attendu = JSON.stringify(ligneDuJournal({ genre: 'commentaire', valeur: texte })) + '\n'
    assert.deepEqual(readdirSync(journal), [path.basename(fichier)])
    assert.deepEqual(readFileSync(fichier), Buffer.from(attendu, 'utf8'))

    assert.equal(await serveur.poster('{ pas du json'), 400)
    const salve = Array.from({ length: 20 }, (_, i) => JSON.stringify(ligneDuJournal({ genre: 'reponse', id: 'Q-' + i, valeur: 'Réponse ' + i })))
    assert.deepEqual(await Promise.all(salve.map((corps) => serveur.poster(corps))), salve.map(() => 204))
    const lignes = readFileSync(fichier, 'utf8').split('\n')
    assert.equal(lignes.pop(), '')
    assert.equal(lignes[0] + '\n', attendu)
    assert.deepEqual(lignes.slice(1).map((l) => JSON.parse(l).id).sort(), salve.map((c) => JSON.parse(c).id).sort())
  } finally {
    await serveur.arreter()
  }
})

test('dev --journal <chemin relatif> : résolu contre le répertoire courant ; un dossier non inscriptible répond 500 sans rien écrire', { timeout: DUREE_MAX }, async () => {
  const relatif = path.join('test-results', 'journal du lanceur')
  rmSync(path.join(RACINE, relatif), { recursive: true, force: true })
  let serveur = await demarrerServeur(['--journal', relatif])
  try {
    assert.ok(serveur.sortie().split(/\r?\n/).includes('Journal des saisies : ' + path.join(RACINE, relatif)), serveur.sortie())
    assert.equal(await serveur.poster(JSON.stringify(ligneDuJournal())), 204)
    assert.ok(existsSync(path.join(RACINE, relatif, 'saisies-' + jourLocal() + '.jsonl')))
  } finally {
    await serveur.arreter()
    rmSync(path.join(RACINE, relatif), { recursive: true, force: true })
  }

  const pasUnDossier = ecrireTexte('pas un dossier', 'un fichier')
  serveur = await demarrerServeur([FICHIER_DU_LANCEUR, '--journal', pasUnDossier])
  try {
    assert.equal(await serveur.poster(JSON.stringify(ligneDuJournal())), 500)
    assert.equal(readFileSync(pasUnDossier, 'utf8'), 'un fichier')
  } finally {
    await serveur.arreter()
  }
})

test('dev sur un fichier hors du dépôt, chemin avec espace : le donnees.js servi porte ses données, lues une fois au lancement', { timeout: DUREE_MAX }, async () => {
  const fichier = ecrireJson('donnees du serveur.json', donneesDuLanceur)
  const serveur = await demarrerServeur([fichier])
  try {
    const servi = lireDonneesJs(await serveur.lire('donnees.js'))
    assert.deepEqual(servi.donnees, donneesDuLanceur)
    assert.equal(servi.entete, 'Données de Transposition, écrites par scripts/ecrire-donnees.mjs depuis donnees du serveur.json.')

    writeFileSync(fichier, JSON.stringify({ ...donneesDuLanceur, produitLe: '2026-12-01' }))
    await attendre(1_000)
    assert.deepEqual(lireDonneesJs(await serveur.lire('donnees.js')).donnees, donneesDuLanceur)
  } finally {
    await serveur.arreter()
  }
})

test("dev sans chemin ni --journal, après un dev sur un autre fichier : le donnees.js servi est celui de l'exemple, le journal est logs/", { timeout: DUREE_MAX }, async () => {
  const serveur = await demarrerServeur([], { env: { ...process.env, TRANSPOSITION_JOURNAL: path.join(dossier, 'variable heritee') } })
  try {
    const servi = lireDonneesJs(await serveur.lire('donnees.js'))
    assert.deepEqual(servi.donnees, exemple)
    assert.equal(servi.entete, 'Données de Transposition, écrites par scripts/ecrire-donnees.mjs depuis exemple.json.')
    assert.ok(serveur.sortie().split(/\r?\n/).includes('Journal des saisies : ' + path.join(RACINE, 'logs')), serveur.sortie())
  } finally {
    await serveur.arreter()
  }
})

test("build sur un fichier hors du dépôt, chemin avec espace : dist/ porte ses données et aucune de l'exemple", () => {
  const r = lancer(['build', FICHIER_DU_LANCEUR])
  assert.equal(r.code, 0, r.stderr)
  assert.ok(r.stdout.split(/\r?\n/).includes(ligneEcrite(donneesDuLanceur)), r.stdout)
  assert.ok(existsSync(path.join(DIST, 'index.html')))

  const texte = readFileSync(path.join(DIST, 'donnees.js'), 'utf8')
  const construit = lireDonneesJs(texte)
  assert.deepEqual(construit.donnees, donneesDuLanceur)
  assert.equal(construit.entete, 'Données de Transposition, écrites par scripts/ecrire-donnees.mjs depuis donnees du lanceur.json.')
  for (const { titre } of exemple.fonctionnalites) assert.ok(!texte.includes(titre), titre)
})

test('preview --journal : sert dist/ et ses données sans écrire public/donnees.js, et journalise', { timeout: DUREE_MAX }, async () => {
  const avant = etatDesSorties()
  const journal = path.join(dossier, 'journal de preview')
  const serveur = await demarrerServeur(['--journal', journal], { mode: 'preview' })
  try {
    assert.match(serveur.base, /^http:\/\/localhost:\d+\/$/)
    assert.ok(serveur.sortie().split(/\r?\n/).includes('Journal des saisies : ' + journal), serveur.sortie())
    assert.deepEqual(lireDonneesJs(await serveur.lire('donnees.js')).donnees, donneesDuLanceur)
    assert.match(await serveur.lire('/'), /<div id="root">/)
    assert.equal(await serveur.poster(JSON.stringify(ligneDuJournal())), 204)
    assert.equal(readFileSync(path.join(journal, 'saisies-' + jourLocal() + '.jsonl'), 'utf8'), JSON.stringify(ligneDuJournal()) + '\n')
  } finally {
    await serveur.arreter()
  }
  assert.deepEqual(etatDesSorties(), avant)
})

test('vite.config.ts : preview.port vaut 5173, le port de dev ; le plugin du journal est inscrit sur TRANSPOSITION_JOURNAL', () => {
  const config = readFileSync(path.join(RACINE, 'vite.config.ts'), 'utf8')
  assert.match(config, /preview: \{ port: 5173 \}/)
  assert.match(config, /journalDesSaisies\(\{ dossier: process\.env\.TRANSPOSITION_JOURNAL \}\)/)
  assert.match(config, /viteSingleFile\(/)
  assert.doesNotMatch(config, /file:\/\//)
})

const echecs = [
  { cas: 'un fichier absent', fichier: path.join(dossier, 'absent.json') },
  { cas: 'un JSON illisible', fichier: ecrireTexte('illisible.json', '{ "versionFormat": 1, "fonctionnalites": [') },
  { cas: 'un JSON précédé de la marque BOM', fichier: ecrireTexte('avec bom.json', '\uFEFF' + JSON.stringify(donneesDuLanceur)) },
  {
    cas: 'un fichier sans tableau fonctionnalites',
    fichier: ecrireJson('sans fonctionnalites.json', { versionFormat: 1, produitLe: '2026-11-17' }),
    message: " n'est pas un fichier de données : il lui manque le tableau « fonctionnalites ».",
  },
  {
    cas: 'un fichier en versionFormat 2',
    fichier: ecrireJson('version 2.json', { ...donneesDuLanceur, versionFormat: 2 }),
    message: ' : version de format 2 non reconnue, cette application lit la version 1.',
  },
]

for (const mode of ['build', 'dev']) {
  for (const { cas, fichier, message } of echecs) {
    test(`${mode} sur ${cas} : code 1, une ligne qui nomme le fichier, rien de construit ni servi, dist/ et public/donnees.js tels quels`, () => {
      const avant = etatDesSorties()
      const r = lancer([mode, fichier])
      assert.equal(r.code, 1, r.stdout + r.stderr)
      assert.ok(r.stderr.split(/\r?\n/).includes(fichier + " : données non écrites, rien n'est construit ni servi."), r.stderr)
      if (message) assert.ok(r.stderr.includes(fichier + message), r.stderr)
      assert.doesNotMatch(sansCouleurs(r.stdout), /vite|Local:/i)
      assert.deepEqual(etatDesSorties(), avant)
    })
  }
}

for (const mode of ['build', 'dev']) {
  test(`${mode} : un échec de Vite écrit son message sur stderr et sort avec le code 1`, () => {
    const repertoire = mkdtempSync(path.join(dossier, 'vite en echec '))
    writeFileSync(path.join(repertoire, 'vite.config.mjs'), "throw new Error('configuration de Vite en échec')\n")
    const r = lancer([mode, FICHIER_DU_LANCEUR], repertoire)
    assert.equal(r.code, 1, r.stdout + r.stderr)
    assert.ok(r.stderr.split(/\r?\n/).includes('configuration de Vite en échec'), r.stderr)
  })
}

test('npm run build -- "<chemin avec espace>" : tsc -b, puis le lanceur reçoit le chemin en un seul argument et dist/ porte ses données', () => {
  const donnees = { ...donneesDuLanceur, produitLe: '2026-11-18' }
  const fichier = ecrireJson('donnees par npm.json', donnees)
  const r = spawnSync(`npm run build -- "${fichier}"`, { cwd: RACINE, shell: true, encoding: 'utf8', timeout: DUREE_MAX })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const lignes = r.stdout.split(/\r?\n/)
  const typage = lignes.indexOf('> tsc -b')
  assert.ok(typage !== -1 && typage < lignes.indexOf(ligneEcrite(donnees)), r.stdout)

  const construit = lireDonneesJs(readFileSync(path.join(DIST, 'donnees.js'), 'utf8'))
  assert.deepEqual(construit.donnees, donnees)
  assert.equal(construit.entete, 'Données de Transposition, écrites par scripts/ecrire-donnees.mjs depuis donnees par npm.json.')
})

test("build sans chemin, après un build sur un autre fichier : dist/donnees.js et public/donnees.js reviennent à l'exemple, à l'octet près de npm run donnees", () => {
  const r = lancer(['build'])
  assert.equal(r.code, 0, r.stderr)
  assert.ok(r.stdout.split(/\r?\n/).includes(ligneEcrite(exemple)), r.stdout)

  const reference = path.join(dossier, 'reference.js')
  const donnees = spawnSync(process.execPath, [ECRIRE_DONNEES, 'transposition-kit/donnees/exemple.json', reference], { cwd: RACINE })
  assert.equal(donnees.status, 0)
  assert.deepEqual(readFileSync(DONNEES_PUBLIQUES), readFileSync(reference))
  assert.deepEqual(readFileSync(path.join(DIST, 'donnees.js')), readFileSync(reference))
})
