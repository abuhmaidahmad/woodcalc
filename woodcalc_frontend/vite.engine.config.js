import { defineConfig } from 'vite'

// The Quick Order pricing engine as one Node file for the Django backend
// (crm/quick_order_engine.py runs it to re-price an order on send). Rebuild it
// after changing the formula or pricing engine: npm run build:engine.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'src/features/quick_order/server/engineCli.js',
    outDir: '../woodcalc_backend/crm/engine',
    emptyOutDir: true,
    minify: false,
    rollupOptions: { output: { entryFileNames: 'quick_order_engine.mjs', format: 'es' } },
  },
  // Everything bundled in: the backend has no node_modules.
  ssr: { noExternal: true, target: 'node' },
})
