/**
 * Plugin du serveur de Vite : POST /api/saisies ajoute la ligne reçue au journal du jour, saisies-AAAA-MM-JJ.jsonl,
 * sous npm run dev, npm run preview, npx vite et le serveur des essais.
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-21, R-JOURNALSAISIES-22, R-JOURNALSAISIES-23
 */
import { appendFile, mkdir } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import type { LigneJournal } from '../src/domaine/format.ts'
import { lireLigne, nomDuJournal } from '../src/domaine/journal.ts'

export interface OptionsJournal {
  /** Absolu, ou relatif à la racine de Vite ; logs par défaut. */
  dossier?: string
}

const ROUTE = '/api/saisies'
const DOSSIER_PAR_DEFAUT = 'logs'
const TAILLE_MAX = 1024 * 1024
const ECRITE = 204
const REFUSEE = 400
const METHODE_REFUSEE = 405
const ECHEC = 500

/** POST /api/saisies, par configureServer et configurePreviewServer. */
export function journalDesSaisies(options: OptionsJournal = {}): Plugin {
  let dossier = ''
  let ecritures: Promise<unknown> = Promise.resolve()

  /* Une écriture à la fois : deux lignes reçues ensemble ne s'entremêlent pas dans le fichier. */
  function ecrire(ligne: LigneJournal): Promise<boolean> {
    const ecriture = ecritures.then(async () => {
      await mkdir(dossier, { recursive: true })
      await appendFile(path.join(dossier, nomDuJournal(new Date())), JSON.stringify(ligne) + '\n', 'utf8')
    })
    ecritures = ecriture.catch(() => {})
    return ecriture.then(
      () => true,
      () => false,
    )
  }

  async function recevoir(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') return repondre(res, METHODE_REFUSEE, { allow: 'POST' })
    const corps = await lireCorps(req)
    const ligne = corps === null ? null : lireLigne(json(corps))
    if (!ligne) return repondre(res, REFUSEE)
    repondre(res, (await ecrire(ligne)) ? ECRITE : ECHEC)
  }

  function brancher(serveur: ViteDevServer | PreviewServer) {
    serveur.middlewares.use((req, res, suite) => {
      if (new URL(req.url || '/', 'http://localhost').pathname !== ROUTE) return suite()
      recevoir(req, res).catch(() => repondre(res, ECHEC))
    })
    serveur.httpServer?.once('listening', () => serveur.config.logger.info('Journal des saisies : ' + dossier))
  }

  return {
    name: 'transposition:journal-des-saisies',
    configResolved(config) {
      dossier = path.resolve(config.root, options.dossier || DOSSIER_PAR_DEFAUT)
    },
    configureServer: brancher,
    configurePreviewServer: brancher,
  }
}

function lireCorps(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const morceaux: Buffer[] = []
    let taille = 0
    req.on('data', (morceau: Buffer) => {
      taille += morceau.length
      // Au-delà d'1 Mio, le reste est lu sans être gardé : la réponse 400 part une fois la requête reçue.
      if (taille <= TAILLE_MAX) morceaux.push(morceau)
    })
    req.on('end', () => resolve(taille > TAILLE_MAX ? null : Buffer.concat(morceaux).toString('utf8')))
    req.on('error', reject)
  })
}

function json(texte: string): unknown {
  try {
    return JSON.parse(texte)
  } catch {
    return null
  }
}

function repondre(res: ServerResponse, statut: number, entetes: Record<string, string> = {}) {
  if (res.headersSent) return
  res.writeHead(statut, entetes).end()
}
