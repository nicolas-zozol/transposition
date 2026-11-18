/* Les actions du magasin qui journalisent : une ligne par avis donné ou changé, une ligne à la sortie d'un champ
   dont le texte a changé ; aucune à l'import, au chargement, au démarrage. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LigneJournal } from '@/domaine/format'
import { horodatage } from '@/domaine/journal'
import { lireJeu, lireTexte } from '@/essais-unitaires/donnees'
import { creerFileDuJournal, type Poster } from './envoi'
import { creerMagasin, type Options } from './magasin'

const MAINTENANT = new Date(2026, 10, 18, 0, 30, 12, 345)

/** Une file en mémoire dont le poste répond 204, ou ce que l'essai décide. */
function journalise(options: Options = { auteur: 'MARTIN Paul', onglet: 'regles', fonctionnalite: 'F07.1.a' }, statut: () => Promise<number | null> = async () => 204) {
  const postees: LigneJournal[] = []
  const poster = vi.fn<Poster>(async (l) => {
    postees.push(l)
    return statut()
  })
  const file = creerFileDuJournal(poster, null)
  const m = creerMagasin(lireJeu('exemple'), options, file)
  return { m, file, postees, poster }
}

const ligne = (genre: LigneJournal['genre'], id: string, valeur: string, auteur = 'MARTIN Paul'): LigneJournal => ({
  versionFormat: 1,
  horodatage: horodatage(MAINTENANT),
  auteur,
  genre,
  id,
  valeur,
  produitLe: '2026-11-13',
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MAINTENANT)
})
afterEach(() => vi.useRealTimers())

describe('choisirAvis', () => {
  it("journalise un avis donné, à l'horodatage de l'action, signé, au produitLe des données ; la saisie est du jour de la ligne", async () => {
    const { m, postees } = journalise()
    m.choisirAvis('RM-CHAMBREPART-3', 'validee')
    await vi.waitFor(() => expect(postees).toEqual([ligne('avis', 'RM-CHAMBREPART-3', 'validee')]))
    expect(Object.keys(postees[0])).toEqual(['versionFormat', 'horodatage', 'auteur', 'genre', 'id', 'valeur', 'produitLe'])
    expect(m.etat.saisies.regles['RM-CHAMBREPART-3']).toEqual({ avis: 'validee', auteur: 'MARTIN Paul', date: '2026-11-18' })
  })

  it("un avis changé s'écrit ; un avis inchangé n'écrit rien", async () => {
    const { m, file, poster } = journalise()
    m.choisirAvis('RM-CHAMBREPART-2', 'aRevoir')
    m.choisirAvis('RM-CHAMBREPART-1', 'aRevoir')
    m.choisirAvis('RM-CHAMBREPART-1', 'aRevoir')
    await vi.waitFor(() => expect(file.lignes()).toEqual([]))
    expect(poster.mock.calls.map(([l]) => [l.id, l.valeur])).toEqual([['RM-CHAMBREPART-1', 'aRevoir']])
  })

  it('après le dialogue du nom, comme sans lui', async () => {
    const { m, postees } = journalise({ onglet: 'regles', fonctionnalite: 'F07.1.a' })
    m.choisirAvis('RM-CHAMBREPART-3', 'aRevoir')
    expect(m.etat.dialogue).toBe('nom')
    expect(postees).toEqual([])
    m.maj({ nomSaisi: 'DURAND Claire' })
    m.validerNom()
    await vi.waitFor(() => expect(postees).toEqual([ligne('avis', 'RM-CHAMBREPART-3', 'aRevoir', 'DURAND Claire')]))
  })
})

describe('entrerChamp, quitterChamp', () => {
  it('commenter et repondre enregistrent à chaque frappe sans journaliser ; la sortie du champ écrit le texte courant', async () => {
    const { m, file, postees } = journalise()
    m.entrerChamp('commentaire', 'RM-CHAMBREPART-2')
    ;['D', 'De', 'Dep'].forEach((t) => m.commenter('RM-CHAMBREPART-2', t))
    m.entrerChamp('reponse', 'Q-CHAMBREPART-2')
    ;['N', 'No', 'Non'].forEach((t) => m.repondre('Q-CHAMBREPART-2', t))
    expect(m.etat.saisies.questions['Q-CHAMBREPART-2'].reponse).toBe('Non')
    expect(file.lignes()).toEqual([])
    m.quitterChamp()
    await vi.waitFor(() => expect(postees).toEqual([ligne('reponse', 'Q-CHAMBREPART-2', 'Non')]))
  })

  it('un commentaire ou une réponse effacés s’écrivent à valeur vide', async () => {
    const { m, postees } = journalise()
    m.entrerChamp('commentaire', 'RM-CHAMBREPART-2')
    m.commenter('RM-CHAMBREPART-2', '')
    m.quitterChamp()
    m.entrerChamp('reponse', 'Q-CHAMBREPART-1')
    m.repondre('Q-CHAMBREPART-1', '')
    m.quitterChamp()
    await vi.waitFor(() => expect(postees).toEqual([ligne('commentaire', 'RM-CHAMBREPART-2', ''), ligne('reponse', 'Q-CHAMBREPART-1', '')]))
  })

  it('un texte remis tel qu’il était à l’entrée n’écrit rien ; appelé deux fois, quitterChamp n’écrit qu’une ligne', async () => {
    const { m, file, poster } = journalise()
    const avant = m.etat.saisies.regles['RM-CHAMBREPART-2'].commentaire as string
    m.entrerChamp('commentaire', 'RM-CHAMBREPART-2')
    m.commenter('RM-CHAMBREPART-2', avant + ' !')
    m.commenter('RM-CHAMBREPART-2', avant)
    m.quitterChamp()
    m.entrerChamp('reponse', 'Q-GHS-1')
    m.repondre('Q-GHS-1', 'Oui.')
    m.quitterChamp()
    m.quitterChamp()
    await vi.waitFor(() => expect(file.lignes()).toEqual([]))
    expect(poster.mock.calls.map(([l]) => [l.genre, l.id, l.valeur])).toEqual([['reponse', 'Q-GHS-1', 'Oui.']])
  })

  it.each([
    ['allerOnglet', (m: ReturnType<typeof journalise>['m']) => m.allerOnglet('reperage')],
    ['ouvrirFonctionnalite', (m: ReturnType<typeof journalise>['m']) => m.ouvrirFonctionnalite('F09.1')],
  ])('%s retire le champ de l’écran : sa ligne s’écrit', async (_action, agir) => {
    const { m, postees } = journalise()
    m.entrerChamp('commentaire', 'RM-CHAMBREPART-2')
    m.commenter('RM-CHAMBREPART-2', 'Revu.')
    agir(m)
    await vi.waitFor(() => expect(postees).toEqual([ligne('commentaire', 'RM-CHAMBREPART-2', 'Revu.')]))
    m.quitterChamp()
    expect(postees).toHaveLength(1)
  })

  it("une première frappe qui ouvre le dialogue du nom : la ligne s'écrit à la sortie du champ, après le nom", async () => {
    const { m, postees } = journalise({ onglet: 'regles', fonctionnalite: 'F07.1.a' })
    m.entrerChamp('reponse', 'Q-CHAMBREPART-2')
    m.repondre('Q-CHAMBREPART-2', 'N')
    expect(m.etat.dialogue).toBe('nom')
    m.quitterChamp()
    m.maj({ nomSaisi: 'DURAND Claire' })
    m.validerNom()
    m.entrerChamp('reponse', 'Q-CHAMBREPART-2')
    m.quitterChamp()
    await vi.waitFor(() => expect(postees).toEqual([ligne('reponse', 'Q-CHAMBREPART-2', 'N', 'DURAND Claire')]))
  })
})

describe('aucune ligne', () => {
  it("à l'import d'un fichier de saisies ou de données, au chargement, au démarrage", async () => {
    const { m, file, poster } = journalise({ auteur: 'MARTIN Paul', onglet: 'regles', fonctionnalite: 'F07.1.a', saisiesLocales: 'oui' })
    m.maj({ importTexte: lireTexte('saisies-exemple.json') })
    m.importer()
    m.maj({ importTexte: lireTexte('exemple.json') })
    m.importer()
    m.chargerDonnees(lireJeu('exemple'))
    expect(file.lignes()).toEqual([])
    expect(poster).not.toHaveBeenCalled()
  })
})

describe('lignesEnAttente', () => {
  it('le nombre de lignes de la file à la création du magasin', () => {
    const file = creerFileDuJournal(async () => null, null)
    file.ajouter(ligne('avis', 'RM-GHS-1', 'validee'))
    file.ajouter(ligne('avis', 'RM-GHS-2', 'validee'))
    expect(creerMagasin(lireJeu('exemple'), {}, file).etat.lignesEnAttente).toBe(2)
  })

  it("change à la fin de chaque envoi, jamais pendant : un envoi réussi ne fait pas apparaître le compteur et ne redessine rien", async () => {
    let repondre: (s: number | null) => void = () => {}
    const { m, file } = journalise(undefined, () => new Promise((ok) => (repondre = ok)))
    const vues: number[] = []
    m.abonner(() => vues.push(m.etat.lignesEnAttente))
    m.choisirAvis('RM-CHAMBREPART-3', 'validee')
    expect(vues).toEqual([0])
    repondre(null)
    await vi.waitFor(() => expect(vues).toEqual([0, 1]))
    m.envoyerLignesEnAttente()
    expect(m.etat.lignesEnAttente).toBe(1)
    repondre(204)
    await vi.waitFor(() => expect(vues).toEqual([0, 1, 0]))
    expect(file.lignes()).toEqual([])

    m.choisirAvis('RM-GHS-1', 'validee')
    repondre(204)
    await vi.waitFor(() => expect(file.lignes()).toEqual([]))
    await new Promise((fin) => setTimeout(fin, 0))
    expect(vues).toEqual([0, 1, 0, 0])
  })

  it('serveur arrêté : les lignes attendent, comptées ; envoyerLignesEnAttente les envoie dans l’ordre, avec leur horodatage d’origine', async () => {
    let enLigne = false
    const { m, file, postees } = journalise(undefined, async () => (enLigne ? 204 : null))
    m.choisirAvis('RM-CHAMBREPART-3', 'validee')
    await vi.waitFor(() => expect(m.etat.lignesEnAttente).toBe(1))
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0))
    m.choisirAvis('RM-GHS-1', 'aRevoir')
    await vi.waitFor(() => expect(postees).toHaveLength(2))
    await vi.waitFor(() => expect(m.etat.lignesEnAttente).toBe(2))
    enLigne = true
    m.envoyerLignesEnAttente()
    await vi.waitFor(() => expect(m.etat.lignesEnAttente).toBe(0))
    expect(file.lignes()).toEqual([])
    expect(postees.slice(2).map((l) => [l.id, l.horodatage.slice(0, 10)])).toEqual([
      ['RM-CHAMBREPART-3', '2026-11-18'],
      ['RM-GHS-1', '2026-11-19'],
    ])
  })

  it('une ligne en attente part avant la saisie suivante', async () => {
    let enLigne = false
    const { m, postees } = journalise(undefined, async () => (enLigne ? 204 : 500))
    m.choisirAvis('RM-CHAMBREPART-3', 'validee')
    await vi.waitFor(() => expect(m.etat.lignesEnAttente).toBe(1))
    enLigne = true
    m.choisirAvis('RM-GHS-1', 'validee')
    await vi.waitFor(() => expect(m.etat.lignesEnAttente).toBe(0))
    expect(postees.map((l) => l.id)).toEqual(['RM-CHAMBREPART-3', 'RM-CHAMBREPART-3', 'RM-GHS-1'])
  })
})

describe('creerMagasin sans file', () => {
  it('une file en mémoire dont le poste ne répond jamais : la saisie reste, le compteur aussi', async () => {
    const m = creerMagasin(lireJeu('exemple'), { auteur: 'MARTIN Paul' })
    m.choisirAvis('RM-CHAMBREPART-3', 'validee')
    m.envoyerLignesEnAttente()
    await Promise.resolve()
    expect(m.etat.saisies.regles['RM-CHAMBREPART-3'].avis).toBe('validee')
    expect(m.etat.lignesEnAttente).toBe(0)
  })
})
