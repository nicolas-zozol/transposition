// Essais du lanceur, en série depuis la racine du dépôt : ils réécrivent dist/ et public/donnees.js, et finissent sur une construction sans chemin.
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
const USAGE = 'usage : npm run build|dev [-- <fichier de données>] ; les options de Vite passent par npx vite'
const DUREE_MAX = 180_000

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

async function demarrerServeur(args) {
  const enfant = spawn(process.execPath, [LANCEUR, 'dev', ...args], { cwd: RACINE, stdio: 'pipe' })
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
    return { lire, arreter }
  } catch (erreur) {
    await arreter()
    throw erreur
  }
}

test('package.json : prebuild lance tsc -b, build et dev passent par le lanceur, predev disparaît, donnees reste tel quel', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RACINE, 'package.json'), 'utf8'))
  assert.equal(scripts.prebuild, 'tsc -b')
  assert.equal(scripts.build, 'node scripts/lancer.mjs build')
  assert.equal(scripts.dev, 'node scripts/lancer.mjs dev')
  assert.equal(scripts.predev, undefined)
  assert.equal(scripts.donnees, 'node scripts/ecrire-donnees.mjs transposition-kit/donnees/exemple.json public/donnees.js')
})

test("usage invalide : code 2, ligne d'usage, rien d'écrit", () => {
  const avant = etatDesSorties()
  const usages = [[], ['preview'], ['build', ''], ['dev', ''], ['build', FICHIER_DU_LANCEUR, FICHIER_DU_LANCEUR], ['dev', '--port'], ['build', '-c']]
  for (const args of usages) {
    const r = lancer(args)
    assert.equal(r.code, 2, JSON.stringify(args) + '\n' + r.stderr)
    assert.equal(r.stderr.trim(), USAGE)
    assert.equal(r.stdout, '')
  }
  assert.deepEqual(etatDesSorties(), avant)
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

test("dev sans chemin, après un dev sur un autre fichier : le donnees.js servi est celui de l'exemple", { timeout: DUREE_MAX }, async () => {
  const serveur = await demarrerServeur([])
  try {
    const servi = lireDonneesJs(await serveur.lire('donnees.js'))
    assert.deepEqual(servi.donnees, exemple)
    assert.equal(servi.entete, 'Données de Transposition, écrites par scripts/ecrire-donnees.mjs depuis exemple.json.')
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
