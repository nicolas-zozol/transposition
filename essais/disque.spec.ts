/* Le build : dist/index.html ouvert par double-clic, en file://, ne montre qu'un message ; servi par npm run preview,
   il montre les données de dist/ et journalise. Lancer `npm run build` avant cet essai. */

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { stripVTControlCharacters as sansCouleurs } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import { lireJournal } from '../src/domaine/journal.ts'

const RACINE = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(RACINE, 'dist', 'index.html')

test.skip(!existsSync(PAGE), 'dist/index.html absent : lancer npm run build')

function suivreLeJournal(page: Page) {
  const journal: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') journal.push(m.type() + ' : ' + m.text())
  })
  page.on('pageerror', (e) => journal.push('erreur : ' + String(e)))
  return journal
}

test('depuis le disque : un message qui renvoie à npm run preview, sans onglet, sans saisie, sans lecture du navigateur', async ({ page }) => {
  const journal = suivreLeJournal(page)
  const requetes: string[] = []
  page.on('request', (r) => requetes.push(r.url()))
  const adresse = pathToFileURL(PAGE).href
  await page.goto(adresse + '#onglet=regles&fonctionnalite=F07.1.a&auteur=ESSAI Disque')
  await expect(page.getByRole('heading', { name: "Ouvrez l'application par son serveur" })).toBeVisible()
  await expect(page.getByText('npm run preview', { exact: true })).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
  const autres = requetes.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith(adresse) && !u.endsWith('/dist/donnees.js'))
  expect(autres).toEqual([])
  expect(journal).toEqual([])
})

test.describe('servi par npm run preview', () => {
  let arreter = async () => {}
  let base = ''
  let dossier = ''

  test.beforeAll(async () => {
    dossier = mkdtempSync(path.join(tmpdir(), 'journal preview '))
    const enfant = spawn(process.execPath, [path.join(RACINE, 'scripts', 'lancer.mjs'), 'preview', '--journal', dossier], { cwd: RACINE, stdio: 'pipe' })
    const fin = new Promise((ok) => enfant.on('exit', ok))
    arreter = async () => {
      if (enfant.exitCode === null && enfant.signalCode === null) {
        enfant.kill()
        await fin
      }
    }
    let sortie = ''
    enfant.stdout.setEncoding('utf8')
    enfant.stderr.setEncoding('utf8')
    enfant.stderr.on('data', (morceau: string) => (sortie += morceau))
    base = await new Promise<string>((ok, ko) => {
      enfant.stdout.on('data', (morceau: string) => {
        sortie += morceau
        const local = /Local:\s+(http:\/\/\S+)/.exec(sansCouleurs(sortie))
        if (local) ok(local[1])
      })
      enfant.on('exit', (code) => ko(new Error('npm run preview arrêté, code ' + code + '\n' + sortie)))
    })
  })
  test.afterAll(async () => {
    await arreter()
    rmSync(dossier, { recursive: true, force: true })
  })

  test("l'application montre les données de dist/, les polices, la carte, et journalise un avis", async ({ page }) => {
    const journal = suivreLeJournal(page)
    await page.goto(base + '#onglet=regles&fonctionnalite=F07.1.a&auteur=ESSAI Preview')
    await expect(page.locator('h1')).toHaveText('Règles')
    await expect(page.getByText('Facturation clinique · données du')).toBeVisible()
    const polices = await page.evaluate(async () => {
      await document.fonts.ready
      return { inter: document.fonts.check('400 14px Inter'), poppins: document.fonts.check('600 18px Poppins') }
    })
    expect(polices).toEqual({ inter: true, poppins: true })

    await page.locator('section[data-slot=card]').filter({ hasText: 'RM-CHAMBREPART-3' }).getByRole('button', { name: 'Validée' }).click()
    await expect
      .poll(() =>
        readdirSync(dossier)
          .flatMap((n) => lireJournal(readFileSync(path.join(dossier, n), 'utf8')).lignes)
          .map((l) => [l.auteur, l.genre, l.id, l.valeur, l.produitLe]),
      )
      .toEqual([['ESSAI Preview', 'avis', 'RM-CHAMBREPART-3', 'validee', '2026-11-13']])

    await page.getByRole('button', { name: 'Carte', exact: true }).click()
    await expect(page.locator('.react-flow__node').first()).toBeVisible()
    expect(journal).toEqual([])
  })
})
