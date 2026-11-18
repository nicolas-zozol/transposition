/// <reference types="vitest/config" />
import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { journalDesSaisies } from './scripts/journal.ts'

// Le build produit un index.html autonome (scripts, styles et polices en ligne), à côté de donnees.js.
// Le serveur de Vite reçoit les saisies et les écrit au journal ; preview sert au port de dev, où le navigateur garde
// les saisies et la file du journal de l'expert.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), viteSingleFile({ removeViteModuleLoader: true }), journalDesSaisies({ dossier: process.env.TRANSPOSITION_JOURNAL })],
  preview: { port: 5173 },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  build: {
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
