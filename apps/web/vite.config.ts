import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

const api = process.env.PRISMO_API ?? 'http://localhost:8080'
// Keys are regexes on purpose: a plain '/s' prefix would also swallow '/src/...'.
const proxy = { '^/v1/': api, '^/i/': api, '^/s/': api }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Kokoro's browser build (one file, ES module); the package's own entry
    // is for Node and reaches for fs.
    alias: { 'kokoro-web': fileURLToPath(new URL('./node_modules/kokoro-js/dist/kokoro.web.js', import.meta.url)) },
  },
  // The voice runs in a worker that loads its runtime with import().
  worker: { format: 'es' },
  optimizeDeps: { include: ['speech-rule-engine'] },
  server: {
    port: 5173,
    proxy,
  },
  // The built app (pnpm build, then mock/preview.mjs): how the service
  // worker and the installed app are tried out, since neither runs in dev.
  preview: { port: 4173, proxy },
})
