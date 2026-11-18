/* Le journal des saisies, sur le serveur des essais : chaque essai reconnaît ses lignes à un auteur qui lui est propre,
   dans test-results/journal. Une route forcée en 500 écrit une erreur en console : ces essais ne l'interdisent pas. */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { LigneJournal } from '../src/domaine/format.ts'
import { lireJournal } from '../src/domaine/journal.ts'

const RACINE = path.resolve(import.meta.dirname, '..')
const JOURNAL = path.join(RACINE, 'test-results', 'journal')
const CLE_FILE = 'transposition.journal.v1'

function lignesDe(auteur: string, dossier = JOURNAL): LigneJournal[] {
  if (!existsSync(dossier)) return []
  return readdirSync(dossier)
    .filter((n) => /^saisies-\d{4}-\d{2}-\d{2}\.jsonl$/.test(n))
    .sort()
    .flatMap((n) => lireJournal(readFileSync(path.join(dossier, n), 'utf8')).lignes)
    .filter((l) => l.auteur === auteur)
}

const resume = (lignes: LigneJournal[]) => lignes.map((l) => [l.genre, l.id, l.valeur])
const carte = (page: Page, id: string) => page.locator('section[data-slot=card]').filter({ hasText: id })
const compteur = (page: Page) => page.getByRole('button', { name: /en attente du journal$/ })
const auteurUnique = (nom: string) => 'ESSAI ' + nom + ' ' + Date.now().toString(36)

function suivreLeJournal(page: Page) {
  const journal: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') journal.push(m.type() + ' : ' + m.text())
  })
  page.on('pageerror', (e) => journal.push('erreur : ' + String(e)))
  return journal
}

test("avis, commentaire et réponse : une ligne par saisie, à la sortie du champ quand le texte a changé ; rien à l'import ; rien dans logs/", async ({ page }) => {
  const erreurs = suivreLeJournal(page)
  const auteur = auteurUnique('Journal')
  await page.goto('/#onglet=regles&fonctionnalite=F07.1.a&auteur=' + encodeURIComponent(auteur))
  const regle = carte(page, 'RM-CHAMBREPART-3')

  await regle.getByRole('button', { name: 'Validée' }).click()
  await regle.getByRole('button', { name: 'Ajouter un commentaire' }).click()
  const commentaire = page.locator('#tp-com-RM-CHAMBREPART-3')
  await expect(commentaire).toBeFocused()
  await commentaire.pressSequentially('À relire')
  await commentaire.blur()
  await commentaire.focus()
  await commentaire.fill('')
  await commentaire.blur()
  await commentaire.focus()
  await commentaire.pressSequentially('x')
  await commentaire.press('Backspace')
  await commentaire.blur()

  const reponse = page.locator('#tp-rep-Q-CHAMBREPART-2')
  await reponse.fill('Non.')
  await page.getByRole('button', { name: 'Repérage', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Repérage')

  const attendu = [
    ['avis', 'RM-CHAMBREPART-3', 'validee'],
    ['commentaire', 'RM-CHAMBREPART-3', 'À relire'],
    ['commentaire', 'RM-CHAMBREPART-3', ''],
    ['reponse', 'Q-CHAMBREPART-2', 'Non.'],
  ]
  await expect.poll(() => resume(lignesDe(auteur))).toEqual(attendu)
  for (const l of lignesDe(auteur)) {
    expect(Object.keys(l)).toEqual(['versionFormat', 'horodatage', 'auteur', 'genre', 'id', 'valeur', 'produitLe'])
    expect(l.horodatage).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/)
    expect(l.produitLe).toBe('2026-11-13')
  }

  await page.getByRole('button', { name: 'Importer' }).click()
  await page.locator('#tp-import-json').fill(readFileSync(path.join(RACINE, 'transposition-kit', 'donnees', 'saisies-exemple.json'), 'utf8'))
  await page.getByRole('dialog').getByRole('button', { name: 'Importer', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toBeVisible()
  await page.waitForTimeout(500)
  expect(resume(lignesDe(auteur))).toEqual(attendu)
  expect(lignesDe(auteur, path.join(RACINE, 'logs'))).toEqual([])
  await expect(compteur(page)).toHaveCount(0)
  expect(erreurs).toEqual([])
})

test('serveur en échec : les lignes attendent, comptées, d’une session à l’autre, puis partent au clic dans l’ordre ; une ligne refusée en 400 quitte la file', async ({ page }) => {
  const auteur = auteurUnique('Attente')
  await page.route('**/api/saisies', (r) => r.fulfill({ status: 500 }))
  await page.goto('/#onglet=regles&fonctionnalite=F07.1.a&auteur=' + encodeURIComponent(auteur))

  await carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'Validée' }).click()
  await expect(compteur(page)).toHaveText('1 saisie en attente du journal')
  await expect(compteur(page)).toHaveAttribute('title', /npm run dev.*npm run preview/)
  await expect(carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'Validée' })).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await expect(compteur(page)).toHaveText('1 saisie en attente du journal')
  await carte(page, 'RM-CHAMBREPART-1').getByRole('button', { name: 'À revoir' }).click()
  await expect(compteur(page)).toHaveText('2 saisies en attente du journal')
  expect(lignesDe(auteur)).toEqual([])

  const avantEnvoi = Date.now()
  await page.unroute('**/api/saisies')
  await compteur(page).click()
  await expect(compteur(page)).toHaveCount(0)
  await expect.poll(() => resume(lignesDe(auteur))).toEqual([
    ['avis', 'RM-CHAMBREPART-3', 'validee'],
    ['avis', 'RM-CHAMBREPART-1', 'aRevoir'],
  ])
  expect(Date.parse(lignesDe(auteur)[0].horodatage)).toBeLessThan(avantEnvoi)

  await page.route('**/api/saisies', (r) => r.fulfill({ status: 400 }))
  await page.reload()
  const refus = page.waitForResponse('**/api/saisies')
  await carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'À revoir' }).click()
  expect((await refus).status()).toBe(400)
  await expect.poll(() => page.evaluate((cle) => JSON.parse(localStorage.getItem(cle) || '{}').lignes, CLE_FILE)).toEqual([])
  await expect(compteur(page)).toHaveCount(0)
  await page.reload()
  await expect(carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'À revoir' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Exporter les saisies/ }).click()
  expect(JSON.parse(await page.locator('#tp-export-json').inputValue()).saisies.regles['RM-CHAMBREPART-3']).toMatchObject({ avis: 'aRevoir', auteur })
  expect(resume(lignesDe(auteur))).toHaveLength(2)
})

test("navigateur vidé : le journal ne revient pas seul dans l'app, mais par la réconciliation puis « Importer »", async ({ page }) => {
  const erreurs = suivreLeJournal(page)
  const auteur = auteurUnique('Vide')
  await page.goto('/#onglet=regles&fonctionnalite=F07.1.a&auteur=' + encodeURIComponent(auteur))
  await carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'À revoir' }).click()
  await page.locator('#tp-com-RM-CHAMBREPART-3').fill('À vérifier avec la facturation.')
  await page.locator('#tp-rep-Q-CHAMBREPART-2').focus()
  await page.locator('#tp-rep-Q-CHAMBREPART-2').fill('Non.')
  await page.locator('#tp-rep-Q-CHAMBREPART-2').blur()
  await expect.poll(() => lignesDe(auteur).length).toBe(3)
  await expect.poll(() => page.evaluate((cle) => JSON.parse(localStorage.getItem(cle) || '{}').lignes, CLE_FILE)).toEqual([])

  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'À revoir' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#tp-rep-Q-CHAMBREPART-2')).toHaveValue('')

  const dossier = mkdtempSync(path.join(tmpdir(), 'journal vide '))
  const journal = path.join(dossier, 'saisies-2026-11-18.jsonl')
  writeFileSync(journal, lignesDe(auteur).map((l) => JSON.stringify(l) + '\n').join(''))
  const sortie = path.join(dossier, 'reconciliees.json')
  const r = spawnSync(process.execPath, [path.join(RACINE, 'scripts', 'reconcilier.mjs'), '--sortie', sortie, journal], { cwd: RACINE, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  const reconciliees = readFileSync(sortie, 'utf8')
  rmSync(dossier, { recursive: true, force: true })

  await page.getByRole('button', { name: 'Importer' }).click()
  await page.locator('#tp-import-json').fill(reconciliees)
  await page.getByRole('dialog').getByRole('button', { name: 'Importer', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('1 avis et 1 réponse fusionnés')
  await page.keyboard.press('Escape')
  await expect(carte(page, 'RM-CHAMBREPART-3').getByRole('button', { name: 'À revoir' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#tp-com-RM-CHAMBREPART-3')).toHaveValue('À vérifier avec la facturation.')
  await expect(page.locator('#tp-rep-Q-CHAMBREPART-2')).toHaveValue('Non.')
  expect(erreurs).toEqual([])
})
