/* La ligne du journal des saisies : lecture tolérante, horodatage à l'heure du poste, nom du fichier du jour. */

import { describe, expect, it } from 'vitest'
import type { LigneJournal } from './format'
import { aujourdhui } from './formats'
import { horodatage, jourDe, lireJournal, lireLigne, nomDuJournal } from './journal'

const ligne = (l: Partial<LigneJournal> = {}): LigneJournal => ({
  versionFormat: 1,
  horodatage: '2026-11-18T00:30:12.345+01:00',
  auteur: 'MARTIN Paul',
  genre: 'avis',
  id: 'RM-CHAMBREPART-3',
  valeur: 'validee',
  produitLe: '2026-11-14',
  ...l,
})

const ORDRE = ['versionFormat', 'horodatage', 'auteur', 'genre', 'id', 'valeur', 'produitLe']

describe('lireLigne', () => {
  it("rend la ligne aux sept champs, dans l'ordre d'écriture, sans les champs inconnus", () => {
    const desordre = { produitLe: '2026-11-14', valeur: 'aRevoir', id: 'RM-GHS-1', genre: 'avis', auteur: 'DURAND Claire', horodatage: '2026-11-18T09:15:00.000+01:00', versionFormat: 1, navigateur: 'Edge' }
    const l = lireLigne(desordre)
    expect(l).toEqual({ versionFormat: 1, horodatage: '2026-11-18T09:15:00.000+01:00', auteur: 'DURAND Claire', genre: 'avis', id: 'RM-GHS-1', valeur: 'aRevoir', produitLe: '2026-11-14' })
    expect(Object.keys(l!)).toEqual(ORDRE)
    expect(JSON.stringify(l)).toBe(JSON.stringify(ligne({ horodatage: '2026-11-18T09:15:00.000+01:00', auteur: 'DURAND Claire', id: 'RM-GHS-1', valeur: 'aRevoir' })))
  })

  it('accepte un commentaire ou une réponse vides : un effacement', () => {
    expect(lireLigne(ligne({ genre: 'commentaire', valeur: '' }))?.valeur).toBe('')
    expect(lireLigne(ligne({ genre: 'reponse', id: 'Q-CHAMBREPART-2', valeur: '' }))?.valeur).toBe('')
    expect(lireLigne(ligne({ genre: 'reponse', id: 'Q-CHAMBREPART-2', valeur: 'Non : sans date de sortie.' }))?.valeur).toBe('Non : sans date de sortie.')
  })

  it('accepte un décalage négatif et un produitLe vide', () => {
    expect(lireLigne(ligne({ horodatage: '2026-11-17T18:30:12.345-05:00', produitLe: '' }))).not.toBeNull()
  })

  it.each([
    ['un texte', 'bonjour'],
    ['null', null],
    ['un tableau', [ligne()]],
    ['une version 2', { ...ligne(), versionFormat: 2 }],
    ['une version en texte', { ...ligne(), versionFormat: '1' }],
    ['un horodatage sans millisecondes', ligne({ horodatage: '2026-11-18T00:30:12+01:00' })],
    ['un horodatage en Z', ligne({ horodatage: '2026-11-18T00:30:12.345Z' })],
    ['un horodatage sans décalage', ligne({ horodatage: '2026-11-18T00:30:12.345' })],
    ['un horodatage que Date.parse refuse', ligne({ horodatage: '2026-13-45T25:61:12.345+01:00' })],
    ['un auteur vide', ligne({ auteur: '' })],
    ['un auteur absent', { ...ligne(), auteur: undefined }],
    ['un id vide', ligne({ id: '' })],
    ['un genre inconnu', { ...ligne(), genre: 'question' }],
    ['un avis inconnu', ligne({ valeur: 'refusee' })],
    ['un avis vide', ligne({ valeur: '' })],
    ['une valeur en nombre', { ...ligne({ genre: 'commentaire' }), valeur: 3 }],
    ['un produitLe absent', { ...ligne(), produitLe: undefined }],
  ])('refuse %s', (_cas, x) => {
    expect(lireLigne(x)).toBeNull()
  })
})

describe('lireJournal', () => {
  it('découpe sur \\n ou \\r\\n, saute les lignes vides, nomme les illisibles par leur numéro', () => {
    const a = ligne()
    const b = ligne({ genre: 'commentaire', valeur: 'À vérifier.' })
    const c = ligne({ genre: 'reponse', id: 'Q-CHAMBREPART-2', valeur: '' })
    const texte = [JSON.stringify(a), '', '{ pas du json', JSON.stringify({ ...b, genre: 'question' }), JSON.stringify(b), JSON.stringify(c) + '\r', JSON.stringify(a).slice(0, 40)].join('\n')
    expect(lireJournal(texte)).toEqual({ lignes: [a, b, c], illisibles: [3, 4, 7] })
  })

  it("un texte vide ou fini par un saut de ligne n'a aucune ligne illisible", () => {
    expect(lireJournal('')).toEqual({ lignes: [], illisibles: [] })
    expect(lireJournal(JSON.stringify(ligne()) + '\n')).toEqual({ lignes: [ligne()], illisibles: [] })
  })
})

describe('horodatage, jourDe, nomDuJournal', () => {
  it("l'heure locale du poste, millisecondes et décalage ; une saisie de 0 h 30 est de ce jour-là", () => {
    const maintenant = new Date(2026, 10, 18, 0, 30, 12, 345)
    const h = horodatage(maintenant)
    expect(h).toMatch(/^2026-11-18T00:30:12\.345[+-]\d{2}:\d{2}$/)
    expect(Date.parse(h)).toBe(maintenant.getTime())
    expect(jourDe(h)).toBe('2026-11-18')
    expect(jourDe(h)).toBe(aujourdhui(maintenant))
  })

  it("le décalage est celui du poste à cet instant", () => {
    const maintenant = new Date(2026, 6, 1, 9, 5, 7, 8)
    const h = horodatage(maintenant)
    const minutes = -maintenant.getTimezoneOffset()
    const z = (n: number) => String(n).padStart(2, '0')
    expect(h.slice(23)).toBe((minutes >= 0 ? '+' : '-') + z(Math.floor(Math.abs(minutes) / 60)) + ':' + z(Math.abs(minutes) % 60))
    expect(h.slice(0, 23)).toBe('2026-07-01T09:05:07.008')
    expect(lireLigne(ligne({ horodatage: h }))).not.toBeNull()
  })

  it("jourDe rend les dix premiers caractères : le jour du poste, pas celui d'UTC", () => {
    expect(jourDe('2026-11-18T00:30:12.345+01:00')).toBe('2026-11-18')
    expect(jourDe('2026-11-17T23:59:59.999-05:00')).toBe('2026-11-17')
  })

  it('le fichier du jour : saisies-AAAA-MM-JJ.jsonl', () => {
    expect(nomDuJournal(new Date(2026, 10, 18, 0, 30))).toBe('saisies-2026-11-18.jsonl')
    expect(nomDuJournal(new Date(2026, 0, 2, 23, 59))).toBe('saisies-2026-01-02.jsonl')
  })
})
