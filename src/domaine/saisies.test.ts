/* La fusion des saisies importées : une réponse vide se lit comme un effacement. */

import { describe, expect, it } from 'vitest'
import type { FichierDeDonnees } from './format'
import { fichierVide } from './format'
import { fusionner, saisiesDe, type Locales, type SaisiesCompletes } from './saisies'

const enPlace = (): { saisies: SaisiesCompletes; locales: Locales } => ({
  saisies: {
    regles: { 'RM-GHS-1': { avis: 'validee', auteur: 'MARTIN Paul', date: '2026-11-14' } },
    questions: { 'Q-CHAMBREPART-2': { reponse: 'Non.', auteur: 'MARTIN Paul', date: '2026-11-14' } },
  },
  locales: { regles: {}, questions: { 'Q-CHAMBREPART-2': true } },
})

describe('fusionner : la réponse vide', () => {
  it('de date égale ou postérieure, elle retire la réponse en place et sa marque non exportée, et compte', () => {
    for (const date of ['2026-11-14', '2026-11-15']) {
      const { saisies, locales } = enPlace()
      const r = fusionner(saisies, locales, { questions: { 'Q-CHAMBREPART-2': { reponse: '', auteur: 'DURAND Claire', date } } })
      expect(r).toEqual({ avis: 0, reponses: 1 })
      expect(saisies.questions['Q-CHAMBREPART-2']).toBeUndefined()
      expect(locales.questions['Q-CHAMBREPART-2']).toBeUndefined()
    }
  })

  it('de date antérieure, elle ne change rien', () => {
    const { saisies, locales } = enPlace()
    const r = fusionner(saisies, locales, { questions: { 'Q-CHAMBREPART-2': { reponse: '', auteur: 'DURAND Claire', date: '2026-11-13' } } })
    expect(r).toEqual({ avis: 0, reponses: 0 })
    expect(saisies.questions['Q-CHAMBREPART-2'].reponse).toBe('Non.')
    expect(locales.questions['Q-CHAMBREPART-2']).toBe(true)
  })

  it('sans réponse en place : rien ne change, rien n’est compté', () => {
    const { saisies, locales } = enPlace()
    const r = fusionner(saisies, locales, { questions: { 'Q-AUTRE-1': { reponse: '', auteur: 'DURAND Claire', date: '2026-11-15' } } })
    expect(r).toEqual({ avis: 0, reponses: 0 })
    expect(saisies.questions['Q-AUTRE-1']).toBeUndefined()
    expect(Object.keys(saisies.questions)).toEqual(['Q-CHAMBREPART-2'])
  })

  it('une réponse non vide et les avis se fusionnent comme avant', () => {
    const { saisies, locales } = enPlace()
    const r = fusionner(saisies, locales, {
      regles: { 'RM-GHS-1': { avis: 'aRevoir', commentaire: 'À vérifier.', auteur: 'DURAND Claire', date: '2026-11-14' }, 'RM-GHS-2': { avis: 'validee', auteur: 'DURAND Claire', date: '2026-11-01' } },
      questions: { 'Q-CHAMBREPART-2': { reponse: 'Oui.', auteur: 'DURAND Claire', date: '2026-11-15' } },
    })
    expect(r).toEqual({ avis: 2, reponses: 1 })
    expect(saisies.regles['RM-GHS-1']).toEqual({ avis: 'aRevoir', commentaire: 'À vérifier.', auteur: 'DURAND Claire', date: '2026-11-14' })
    expect(saisies.questions['Q-CHAMBREPART-2'].reponse).toBe('Oui.')
  })
})

describe('saisiesDe', () => {
  it('laisse de côté une réponse vide du fichier de données', () => {
    const d: FichierDeDonnees = {
      ...fichierVide(),
      saisies: {
        questions: {
          'Q-1': { reponse: '', auteur: 'MARTIN Paul', date: '2026-11-14' },
          'Q-2': { reponse: 'Oui.', auteur: 'MARTIN Paul', date: '2026-11-14' },
        },
      },
    }
    expect(saisiesDe(d).questions).toEqual({ 'Q-2': { reponse: 'Oui.', auteur: 'MARTIN Paul', date: '2026-11-14' } })
  })
})
