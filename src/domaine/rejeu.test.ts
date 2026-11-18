/* Le rejeu des journaux : les saisies qu'un seul navigateur aurait, s'il avait reçu toutes les lignes dans l'ordre
   de leurs horodatages. */

import { describe, expect, it } from 'vitest'
import type { GenreLigne, LigneJournal } from './format'
import { rejouer, type Rejeu } from './rejeu'

const regles = (r: Rejeu) => r.saisies.saisies.regles ?? {}
const questions = (r: Rejeu) => r.saisies.saisies.questions ?? {}
const l = (genre: GenreLigne, id: string, valeur: string, horodatage: string, auteur = 'MARTIN Paul', produitLe = '2026-11-14'): LigneJournal => ({ versionFormat: 1, horodatage, auteur, genre, id, valeur, produitLe })

describe('rejouer', () => {
  it('part de saisies vides et rend un fichier de saisies v1', () => {
    expect(rejouer([])).toEqual({ saisies: { versionFormat: 1, saisies: { regles: {}, questions: {} } }, ecartes: [], rejouees: 0 })
  })

  /**
   * Deux experts sur la même règle, le même jour, dans deux journaux reçus en désordre.
   * - 09:00 MARTIN valide RM-GHS-1 et commente « Conforme au manuel. »
   * - 10:00 DURAND la met « à revoir » sans toucher au commentaire
   * - 11:00 DURAND donne « à revoir » une seconde fois : rien ne change
   * Attendu : l'avis de DURAND, signé DURAND, daté du jour de DURAND, avec le commentaire de MARTIN.
   */
  it('deux experts se départagent à l’horodatage ; un avis de même valeur ne change rien ; le commentaire en place reste', () => {
    const r = rejouer([
      l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-18T11:00:00.000+01:00', 'LEROY Anne'),
      l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-18T10:00:00.000+01:00', 'DURAND Claire'),
      l('commentaire', 'RM-GHS-1', 'Conforme au manuel.', '2026-11-18T09:00:01.000+01:00'),
      l('avis', 'RM-GHS-1', 'validee', '2026-11-18T09:00:00.000+01:00'),
    ])
    expect(regles(r)).toEqual({ 'RM-GHS-1': { avis: 'aRevoir', commentaire: 'Conforme au manuel.', auteur: 'DURAND Claire', date: '2026-11-18' } })
    expect(r.rejouees).toBe(4)
  })

  it("l'expert B donne l'avis que A a déjà donné : la règle garde l'avis signé et daté de A", () => {
    const r = rejouer([l('avis', 'RM-GHS-1', 'validee', '2026-11-17T09:00:00.000+01:00'), l('avis', 'RM-GHS-1', 'validee', '2026-11-18T09:00:00.000+01:00', 'DURAND Claire')])
    expect(regles(r)['RM-GHS-1']).toEqual({ avis: 'validee', auteur: 'MARTIN Paul', date: '2026-11-17' })
  })

  it('un commentaire vidé laisse l’avis sans commentaire, signé et daté de la ligne', () => {
    const r = rejouer([
      l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-17T09:00:00.000+01:00'),
      l('commentaire', 'RM-GHS-1', 'À vérifier.', '2026-11-17T09:01:00.000+01:00'),
      l('commentaire', 'RM-GHS-1', '', '2026-11-18T08:00:00.000+01:00', 'DURAND Claire'),
    ])
    expect(regles(r)['RM-GHS-1']).toEqual({ avis: 'aRevoir', auteur: 'DURAND Claire', date: '2026-11-18' })
    expect(r.ecartes).toEqual([])
  })

  it('deux commentaires sur un avis antérieur au journal, puis un nouvel avis : le nouvel avis porte le second', () => {
    const r = rejouer([
      l('commentaire', 'RM-GHS-1', 'Premier.', '2026-11-18T08:00:00.000+01:00'),
      l('commentaire', 'RM-GHS-1', 'Second.', '2026-11-18T08:30:00.000+01:00'),
      l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-18T09:00:00.000+01:00', 'DURAND Claire'),
    ])
    expect(regles(r)['RM-GHS-1']).toEqual({ avis: 'aRevoir', commentaire: 'Second.', auteur: 'DURAND Claire', date: '2026-11-18' })
    expect(r.ecartes).toEqual([])
  })

  it('sans nouvel avis de sa règle, seul le dernier commentaire est écarté', () => {
    const second = l('commentaire', 'RM-GHS-1', 'Second.', '2026-11-18T08:30:00.000+01:00')
    const autre = l('commentaire', 'RM-GHS-2', 'Autre.', '2026-11-18T08:45:00.000+01:00', 'DURAND Claire')
    const r = rejouer([l('commentaire', 'RM-GHS-1', 'Premier.', '2026-11-18T08:00:00.000+01:00'), second, autre, l('avis', 'RM-GHS-3', 'validee', '2026-11-18T09:00:00.000+01:00')])
    expect(r.ecartes).toEqual([second, autre])
    expect(Object.keys(regles(r))).toEqual(['RM-GHS-3'])
  })

  it('une réponse effacée en dernier figure vide ; effacée puis réécrite, la dernière reste', () => {
    const r = rejouer([
      l('reponse', 'Q-1', 'Oui.', '2026-11-17T09:00:00.000+01:00'),
      l('reponse', 'Q-1', '', '2026-11-18T09:00:00.000+01:00', 'DURAND Claire'),
      l('reponse', 'Q-2', '', '2026-11-17T10:00:00.000+01:00'),
      l('reponse', 'Q-3', 'Non.', '2026-11-17T09:00:00.000+01:00'),
      l('reponse', 'Q-3', '', '2026-11-17T09:30:00.000+01:00'),
      l('reponse', 'Q-3', 'Peut-être.', '2026-11-18T10:00:00.000+01:00', 'DURAND Claire'),
    ])
    expect(questions(r)).toEqual({
      'Q-1': { reponse: '', auteur: 'DURAND Claire', date: '2026-11-18' },
      'Q-2': { reponse: '', auteur: 'MARTIN Paul', date: '2026-11-17' },
      'Q-3': { reponse: 'Peut-être.', auteur: 'DURAND Claire', date: '2026-11-18' },
    })
  })

  it('deux lignes aux sept champs égaux comptent pour une : un journal donné deux fois', () => {
    const journal = [l('avis', 'RM-GHS-1', 'validee', '2026-11-17T09:00:00.000+01:00'), l('reponse', 'Q-1', 'Oui.', '2026-11-17T09:05:00.000+01:00')]
    const r = rejouer([...journal, ...journal.map((x) => ({ ...x }))])
    expect(r.rejouees).toBe(2)
    expect(regles(r)['RM-GHS-1'].auteur).toBe('MARTIN Paul')
  })

  it('deux postes, même jour, même instant : ordre reçu à instant égal', () => {
    const r = rejouer([l('avis', 'RM-GHS-1', 'validee', '2026-11-18T09:00:00.000+01:00'), l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-18T09:00:00.000+01:00', 'DURAND Claire')])
    expect(regles(r)['RM-GHS-1']).toEqual({ avis: 'aRevoir', auteur: 'DURAND Claire', date: '2026-11-18' })
    expect(r.rejouees).toBe(2)
  })

  it("de part et d'autre d'un changement d'heure : ordre des instants, chacune datée du jour de son poste", () => {
    /* 02:30+02:00 est 00:30 UTC ; 02:15+01:00 est 01:15 UTC : la seconde ligne, plus tardive, a une heure locale plus petite. */
    const r = rejouer([
      l('avis', 'RM-GHS-1', 'aRevoir', '2026-10-25T02:15:00.000+01:00', 'DURAND Claire'),
      l('avis', 'RM-GHS-1', 'validee', '2026-10-25T02:30:00.000+02:00'),
      l('reponse', 'Q-1', 'Avant minuit.', '2026-10-24T23:59:00.000+02:00'),
    ])
    expect(regles(r)['RM-GHS-1']).toEqual({ avis: 'aRevoir', auteur: 'DURAND Claire', date: '2026-10-25' })
    expect(questions(r)['Q-1'].date).toBe('2026-10-24')
  })

  it('une saisie de 0 h 30 est datée de ce jour-là, à l’heure du poste ; produitLe ne joue aucun rôle', () => {
    const r = rejouer([l('avis', 'RM-GHS-1', 'validee', '2026-11-18T00:30:12.345+01:00', 'MARTIN Paul', '2026-11-01'), l('avis', 'RM-ANCIENNE-7', 'aRevoir', '2026-11-18T00:31:00.000+01:00', 'MARTIN Paul', '2026-11-14')])
    expect(regles(r)['RM-GHS-1'].date).toBe('2026-11-18')
    expect(Object.keys(regles(r))).toEqual(['RM-GHS-1', 'RM-ANCIENNE-7'])
  })

  it("ne modifie pas les lignes reçues", () => {
    const lignes = [l('commentaire', 'RM-GHS-1', 'Premier.', '2026-11-18T08:00:00.000+01:00'), l('avis', 'RM-GHS-1', 'aRevoir', '2026-11-18T07:00:00.000+01:00')]
    const copie = JSON.parse(JSON.stringify(lignes))
    rejouer(lignes)
    expect(lignes).toEqual(copie)
  })
})
