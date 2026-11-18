/**
 * La file des lignes du journal qui attendent le serveur, et leur envoi. Elle vit dans le navigateur, sous la clé
 * transposition.journal.v1, d'une session à l'autre ; la lecture est tolérante, comme celle des saisies.
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-44, R-JOURNALSAISIES-45
 */

import type { LigneJournal } from '@/domaine/format'
import { lireLigne } from '@/domaine/journal'

export const CLE_JOURNAL = 'transposition.journal.v1'
const ROUTE = '/api/saisies'
const DELAI = 10_000
const RECUE = 204
const REFUSEE = 400

/** Poste une ligne ; le statut HTTP, ou null sans réponse. */
export type Poster = (ligne: LigneJournal) => Promise<number | null>

export interface FileDuJournal {
  /** Les lignes en attente, de la plus ancienne à la plus récente, relues à chaque appel. */
  lignes(): LigneJournal[]
  ajouter(ligne: LigneJournal): void
  /** Poste depuis la plus ancienne : 204 ou 400 retire la ligne, tout autre statut arrête l'envoi. */
  envoyer(): Promise<void>
}

const objet = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const cle = (l: LigneJournal) => JSON.stringify(l)

/** La file du journal sur ce stockage ; sans stockage, une file en mémoire. */
export function creerFileDuJournal(poster: Poster, stockage: Storage | null): FileDuJournal {
  /* Les lignes que le stockage n'a pas pu garder : elles restent pour la session, après celles du stockage. */
  let horsStockage: LigneJournal[] = []
  let envoi: Promise<void> | null = null

  function stockees(): LigneJournal[] {
    try {
      const brut = stockage?.getItem(CLE_JOURNAL)
      const x = brut ? (JSON.parse(brut) as unknown) : null
      if (!objet(x) || x.version !== 1 || !Array.isArray(x.lignes)) return []
      return x.lignes.map(lireLigne).filter((l): l is LigneJournal => l !== null)
    } catch {
      return []
    }
  }

  function stocker(lignes: LigneJournal[]): boolean {
    if (!stockage) return false
    try {
      stockage.setItem(CLE_JOURNAL, JSON.stringify({ version: 1, lignes }))
      return true
    } catch {
      return false
    }
  }

  const file: FileDuJournal = {
    lignes: () => [...stockees(), ...horsStockage],
    ajouter(ligne) {
      if (horsStockage.length || !stocker([...stockees(), ligne])) horsStockage.push(ligne)
    },
    envoyer() {
      envoi = envoi || boucler().finally(() => (envoi = null))
      return envoi
    },
  }

  function retirer(ligne: LigneJournal): boolean {
    const k = cle(ligne)
    const i = horsStockage.findIndex((l) => cle(l) === k)
    if (i >= 0) {
      horsStockage.splice(i, 1)
      return true
    }
    const lignes = stockees()
    const j = lignes.findIndex((l) => cle(l) === k)
    if (j < 0) return true
    lignes.splice(j, 1)
    return stocker(lignes)
  }

  async function boucler() {
    for (let ligne = file.lignes()[0]; ligne; ligne = file.lignes()[0]) {
      const statut = await poster(ligne)
      if ((statut !== RECUE && statut !== REFUSEE) || !retirer(ligne)) return
    }
  }

  return file
}

/** POST /api/saisies ; null sur une erreur réseau ou après 10 s. */
export async function posterAuServeur(ligne: LigneJournal): Promise<number | null> {
  try {
    const reponse = await fetch(ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ligne),
      signal: AbortSignal.timeout(DELAI),
    })
    return reponse.status
  } catch {
    return null
  }
}
