/**
 * La ligne du journal des saisies : lecture, horodatage, nom du fichier du jour.
 * N'importe que format.ts et formats.ts, avec leur extension : le plugin du serveur de Vite l'atteint sous nodenext.
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-01, R-JOURNALSAISIES-02, R-JOURNALSAISIES-03, R-JOURNALSAISIES-04
 */

import type { DateIso, GenreLigne, LigneJournal } from './format.ts'
import { aujourdhui } from './formats.ts'

const HORODATAGE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/
const GENRES: GenreLigne[] = ['avis', 'commentaire', 'reponse']
const AVIS = ['validee', 'aRevoir']

const objet = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const texte = (x: unknown): x is string => typeof x === 'string'
const nonVide = (x: unknown): x is string => texte(x) && x !== ''

/** La ligne aux sept champs, dans l'ordre d'écriture, sans les champs inconnus ; null quand elle est mal formée. */
export function lireLigne(x: unknown): LigneJournal | null {
  if (!objet(x) || x.versionFormat !== 1) return null
  const { horodatage, auteur, genre, id, valeur, produitLe } = x
  if (!texte(horodatage) || !HORODATAGE.test(horodatage) || Number.isNaN(Date.parse(horodatage))) return null
  if (!nonVide(auteur) || !nonVide(id) || !texte(produitLe) || !texte(valeur)) return null
  if (!GENRES.includes(genre as GenreLigne)) return null
  if (genre === 'avis' && !AVIS.includes(valeur)) return null
  return { versionFormat: 1, horodatage, auteur, genre: genre as GenreLigne, id, valeur, produitLe }
}

/** Les lignes d'un texte JSON Lines ; les numéros, à partir de 1, des lignes illisibles. */
export function lireJournal(contenu: string): { lignes: LigneJournal[]; illisibles: number[] } {
  const lignes: LigneJournal[] = []
  const illisibles: number[] = []
  contenu.split(/\r?\n/).forEach((brute, i) => {
    if (brute.trim() === '') return
    const l = lireLigneJson(brute)
    if (l) lignes.push(l)
    else illisibles.push(i + 1)
  })
  return { lignes, illisibles }
}

function lireLigneJson(brute: string): LigneJournal | null {
  try {
    return lireLigne(JSON.parse(brute))
  } catch {
    return null
  }
}

/** L'instant à l'heure locale du poste : AAAA-MM-JJTHH:MM:SS.mmm±HH:MM. */
export function horodatage(maintenant: Date): string {
  const z = (n: number, chiffres = 2) => String(n).padStart(chiffres, '0')
  const minutes = -maintenant.getTimezoneOffset()
  const decalage = (minutes >= 0 ? '+' : '-') + z(Math.floor(Math.abs(minutes) / 60)) + ':' + z(Math.abs(minutes) % 60)
  return (
    aujourdhui(maintenant) +
    'T' +
    z(maintenant.getHours()) +
    ':' +
    z(maintenant.getMinutes()) +
    ':' +
    z(maintenant.getSeconds()) +
    '.' +
    z(maintenant.getMilliseconds(), 3) +
    decalage
  )
}

/** Le jour du poste : les dix premiers caractères de l'horodatage. */
export function jourDe(h: string): DateIso {
  return h.slice(0, 10)
}

/** Le fichier du jour du poste : saisies-AAAA-MM-JJ.jsonl. */
export function nomDuJournal(maintenant: Date): string {
  return 'saisies-' + aujourdhui(maintenant) + '.jsonl'
}
