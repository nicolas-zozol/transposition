/**
 * Le rejeu des journaux des saisies : les saisies d'un seul navigateur qui aurait reçu toutes les lignes, dans l'ordre
 * de leurs horodatages, prêtes pour « Importer ».
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-62
 */

import type { Avis, FichierDeSaisies, IdRegle, LigneJournal, ValeurAvis } from './format'
import { jourDe } from './journal'
import { fichierSaisies, fusionner, type Locales, type SaisiesCompletes } from './saisies'

export interface Rejeu {
  saisies: FichierDeSaisies
  /** Le dernier commentaire de chaque règle restée sans avis. */
  ecartes: LigneJournal[]
  /** Les lignes distinctes rejouées. */
  rejouees: number
}

/** Les saisies que rendent les lignes rejouées dans l'ordre de leurs instants, depuis des saisies vides. */
export function rejouer(lignes: LigneJournal[]): Rejeu {
  const triees = sansDoublons(lignes)
    .map((ligne, rang) => ({ ligne, rang, instant: Date.parse(ligne.horodatage) }))
    .sort((a, b) => a.instant - b.instant || a.rang - b.rang)
    .map((x) => x.ligne)
  const saisies: SaisiesCompletes = { regles: {}, questions: {} }
  const locales: Locales = { regles: {}, questions: {} }
  const enAttente: Record<IdRegle, LigneJournal> = {}
  const poserAvis = (id: string, avis: Avis) => fusionner(saisies, locales, { regles: { [id]: avis } })
  const signe = (l: LigneJournal) => ({ auteur: l.auteur, date: jourDe(l.horodatage) })

  triees.forEach((l) => {
    const enPlace = saisies.regles[l.id]
    if (l.genre === 'avis') {
      if (enPlace && enPlace.avis === l.valeur) return
      const commentaire = enPlace ? enPlace.commentaire : enAttente[l.id]?.valeur
      delete enAttente[l.id]
      poserAvis(l.id, { avis: l.valeur as ValeurAvis, ...(commentaire ? { commentaire } : {}), ...signe(l) })
    } else if (l.genre === 'commentaire') {
      if (!enPlace) enAttente[l.id] = l
      else poserAvis(l.id, { avis: enPlace.avis, ...(l.valeur ? { commentaire: l.valeur } : {}), ...signe(l) })
    } else if (l.valeur) fusionner(saisies, locales, { questions: { [l.id]: { reponse: l.valeur, ...signe(l) } } })
    else saisies.questions[l.id] = { reponse: '', ...signe(l) }
  })

  return { saisies: fichierSaisies(saisies), ecartes: Object.values(enAttente), rejouees: triees.length }
}

function sansDoublons(lignes: LigneJournal[]): LigneJournal[] {
  const vues = new Set<string>()
  return lignes.filter((l) => {
    const cle = JSON.stringify([l.versionFormat, l.horodatage, l.auteur, l.genre, l.id, l.valeur, l.produitLe])
    if (vues.has(cle)) return false
    vues.add(cle)
    return true
  })
}
