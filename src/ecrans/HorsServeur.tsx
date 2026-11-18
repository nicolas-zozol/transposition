/**
 * La page ouverte depuis le disque, en file:// : un message qui renvoie à npm run preview, sans magasin ni saisie.
 *
 * Design: features/application-validation/journal-saisies/journal-saisies.design.md (dépôt pb-transposition)
 * Requirements: R-JOURNALSAISIES-48
 */

import { Card } from '@/composants/ui/card'
import { Icone } from '@/composants/Icone'
import { EtatVide } from '@/composants/Marques'

/** Le seul écran rendu en file:// : il renvoie au serveur de l'application. */
export function HorsServeur() {
  return (
    <main className="grid min-h-svh place-items-center bg-background px-6 py-10 text-foreground">
      <Card className="w-full max-w-[640px] px-5">
        <EtatVide icone={<Icone nom="triangle-alert" taille={20} />} titre="Ouvrez l'application par son serveur">
          <h1 className="sr-only">Transposition</h1>
          <p className="m-0 text-pretty">
            Ouverte depuis le disque, cette page ne peut pas écrire vos saisies dans le journal. Depuis le dossier de l'application, lancez{' '}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">npm run preview</code>, puis ouvrez l'adresse qu'affiche la commande.
          </p>
        </EtatVide>
      </Card>
    </main>
  )
}
