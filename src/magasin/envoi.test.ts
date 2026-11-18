/* La file du journal sur un poste simulé : les lignes attendent dans le navigateur, partent de la plus ancienne. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LigneJournal } from '@/domaine/format'
import { creerFileDuJournal, posterAuServeur, type Poster } from './envoi'

const CLE = 'transposition.journal.v1'

class Stockage implements Storage {
  donnees = new Map<string, string>()
  plein = false
  get length() {
    return this.donnees.size
  }
  clear() {
    this.donnees.clear()
  }
  getItem(k: string) {
    return this.donnees.has(k) ? (this.donnees.get(k) as string) : null
  }
  key(i: number) {
    return [...this.donnees.keys()][i] ?? null
  }
  removeItem(k: string) {
    this.donnees.delete(k)
  }
  setItem(k: string, v: string) {
    if (this.plein) throw new DOMException('quota', 'QuotaExceededError')
    this.donnees.set(k, v)
  }
}

const ligne = (id: string, valeur = 'validee'): LigneJournal => ({
  versionFormat: 1,
  horodatage: '2026-11-18T09:00:00.000+01:00',
  auteur: 'MARTIN Paul',
  genre: 'avis',
  id,
  valeur,
  produitLe: '2026-11-13',
})

/** Un poste qui répond, ligne après ligne, les statuts donnés ; ensuite 204. */
function poste(...statuts: Array<number | null>) {
  const recues: string[] = []
  const poster = vi.fn<Poster>(async (l) => {
    recues.push(l.id)
    return statuts.length ? (statuts.shift() as number | null) : 204
  })
  return { poster, recues }
}

describe('creerFileDuJournal', () => {
  it('garde les lignes sous transposition.journal.v1, { version: 1, lignes }, d’une session à l’autre', () => {
    const s = new Stockage()
    const { poster } = poste()
    const f = creerFileDuJournal(poster, s)
    f.ajouter(ligne('RM-1'))
    f.ajouter(ligne('RM-2'))
    expect(JSON.parse(s.getItem(CLE) as string)).toEqual({ version: 1, lignes: [ligne('RM-1'), ligne('RM-2')] })
    expect(creerFileDuJournal(poster, s).lignes()).toEqual([ligne('RM-1'), ligne('RM-2')])
    expect(poster).not.toHaveBeenCalled()
  })

  it('relit le navigateur à chaque appel : un autre onglet a ajouté ou retiré des lignes', () => {
    const s = new Stockage()
    const f = creerFileDuJournal(poste().poster, s)
    f.ajouter(ligne('RM-1'))
    creerFileDuJournal(poste().poster, s).ajouter(ligne('RM-2'))
    expect(f.lignes().map((l) => l.id)).toEqual(['RM-1', 'RM-2'])
    f.ajouter(ligne('RM-3'))
    expect(creerFileDuJournal(poste().poster, s).lignes().map((l) => l.id)).toEqual(['RM-1', 'RM-2', 'RM-3'])
  })

  it('un contenu illisible est ignoré ; chaque ligne lue repasse par lireLigne', () => {
    const s = new Stockage()
    s.setItem(CLE, '{ pas du json')
    expect(creerFileDuJournal(poste().poster, s).lignes()).toEqual([])
    s.setItem(CLE, JSON.stringify({ version: 2, lignes: [ligne('RM-1')] }))
    expect(creerFileDuJournal(poste().poster, s).lignes()).toEqual([])
    s.setItem(CLE, JSON.stringify({ version: 1, lignes: [{ ...ligne('RM-1'), navigateur: 'Edge' }, { ...ligne('RM-2'), genre: 'question' }, ligne('RM-3')] }))
    expect(creerFileDuJournal(poste().poster, s).lignes()).toEqual([ligne('RM-1'), ligne('RM-3')])
  })

  it('envoyer part de la plus ancienne, retire chaque ligne reçue en 204, et vide la file', async () => {
    const s = new Stockage()
    const { poster, recues } = poste()
    const f = creerFileDuJournal(poster, s)
    ;['RM-1', 'RM-2', 'RM-3'].forEach((id) => f.ajouter(ligne(id)))
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-2', 'RM-3'])
    expect(f.lignes()).toEqual([])
    expect(JSON.parse(s.getItem(CLE) as string)).toEqual({ version: 1, lignes: [] })
  })

  it('une ligne refusée en 400 entre deux lignes en attente quitte la file ; la suivante part, dans l’ordre', async () => {
    const { poster, recues } = poste(204, 400, 204)
    const f = creerFileDuJournal(poster, new Stockage())
    ;['RM-1', 'RM-2', 'RM-3'].forEach((id) => f.ajouter(ligne(id)))
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-2', 'RM-3'])
    expect(f.lignes()).toEqual([])
  })

  it.each([
    ['500', 500],
    ['404 d’un autre serveur', 404],
    ['sans réponse', null],
  ])('envoyer s’arrête sur %s : la ligne et les suivantes restent, dans l’ordre', async (_cas, statut) => {
    const { poster, recues } = poste(204, statut)
    const f = creerFileDuJournal(poster, new Stockage())
    ;['RM-1', 'RM-2', 'RM-3'].forEach((id) => f.ajouter(ligne(id)))
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-2'])
    expect(f.lignes().map((l) => l.id)).toEqual(['RM-2', 'RM-3'])
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-2', 'RM-2', 'RM-3'])
    expect(f.lignes()).toEqual([])
  })

  it('une seule boucle d’envoi : deux appels pendant un envoi ne postent chaque ligne qu’une fois', async () => {
    let repondre: (statut: number) => void = () => {}
    const recues: string[] = []
    const poster = vi.fn<Poster>((l) => {
      recues.push(l.id)
      return new Promise<number>((ok) => (repondre = ok))
    })
    const f = creerFileDuJournal(poster, new Stockage())
    f.ajouter(ligne('RM-1'))
    const premier = f.envoyer()
    f.ajouter(ligne('RM-2'))
    const second = f.envoyer()
    expect(recues).toEqual(['RM-1'])
    repondre(204)
    await vi.waitFor(() => expect(recues).toEqual(['RM-1', 'RM-2']))
    repondre(204)
    await Promise.all([premier, second])
    expect(recues).toEqual(['RM-1', 'RM-2'])
    expect(f.lignes()).toEqual([])
  })

  it('stockage plein : la ligne reste en mémoire pour la session, après celles du navigateur, et part avec elles', async () => {
    const s = new Stockage()
    const { poster, recues } = poste(500)
    const f = creerFileDuJournal(poster, s)
    f.ajouter(ligne('RM-1'))
    s.plein = true
    f.ajouter(ligne('RM-2'))
    expect(f.lignes().map((l) => l.id)).toEqual(['RM-1', 'RM-2'])
    expect(creerFileDuJournal(poster, s).lignes().map((l) => l.id)).toEqual(['RM-1'])
    await f.envoyer()
    s.plein = false
    f.ajouter(ligne('RM-3'))
    expect(f.lignes().map((l) => l.id)).toEqual(['RM-1', 'RM-2', 'RM-3'])
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-1', 'RM-2', 'RM-3'])
    expect(f.lignes()).toEqual([])
  })

  it('sans stockage : une file en mémoire', async () => {
    const { poster, recues } = poste(null)
    const f = creerFileDuJournal(poster, null)
    f.ajouter(ligne('RM-1'))
    await f.envoyer()
    expect(f.lignes().map((l) => l.id)).toEqual(['RM-1'])
    await f.envoyer()
    expect(recues).toEqual(['RM-1', 'RM-1'])
    expect(f.lignes()).toEqual([])
  })
})

describe('posterAuServeur', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('poste la ligne en JSON sur /api/saisies, avec un délai de 10 s, et rend le statut', async () => {
    const delai = vi.spyOn(AbortSignal, 'timeout')
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    expect(await posterAuServeur(ligne('RM-1'))).toBe(204)
    expect(delai).toHaveBeenCalledWith(10_000)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/saisies')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(init.body as string)).toEqual(ligne('RM-1'))
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(init.keepalive).toBeFalsy()
  })

  it('rend le statut d’un refus', async () => {
    vi.stubGlobal('fetch', async () => new Response('non', { status: 400 }))
    expect(await posterAuServeur(ligne('RM-1'))).toBe(400)
  })

  it('rend null sur une erreur réseau ou un délai dépassé', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await posterAuServeur(ligne('RM-1'))).toBeNull()
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('délai', 'TimeoutError')
    })
    expect(await posterAuServeur(ligne('RM-1'))).toBeNull()
  })
})
