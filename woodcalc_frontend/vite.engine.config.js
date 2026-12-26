import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const OUT_DIR = resolve(__dirname, '../woodcalc_backend/crm/engine')
const BROWSER_VERSION_FILE = resolve(__dirname, 'src/features/quick_order/engineVersion.json')
const PLACEHOLDER = '__QO_ENGINE_VERSION__'

// Stamps the bundle with a hash of its own code (taken with the placeholder
// still in it, so the stamp doesn't change the hash) and writes that version
// next to it for the server (quick_order_engine.version.json) and, when
// building the real bundle, into the frontend source for the browser. A send
// whose browser engine version differs from the server's is refused with
// "the app was updated, please refresh" before any price is compared.
function engineVersion() {
  let version = null
  return {
    name: 'quick-order-engine-version',
    renderChunk(code) {
      version = createHash('sha256').update(code).digest('hex').slice(0, 12)
      return { code: code.split(PLACEHOLDER).join(version), map: null }
    },
    writeBundle(options) {
      const json = JSON.stringify({ version }, null, 2) + '\n'
      writeFileSync(resolve(options.dir, 'quick_order_engine.version.json'), json)
      if (resolve(options.dir) === OUT_DIR) writeFileSync(BROWSER_VERSION_FILE, json)
    },
  }
}

// The Quick Order pricing engine as one Node file for the Django backend
// (crm/quick_order_engine.py runs it to re-price an order on send). Rebuild it
// after changing the formula or pricing engine: npm run build:engine.
export default defineConfig({
  publicDir: false,
  plugins: [engineVersion()],
  build: {
    ssr: 'src/features/quick_order/server/engineCli.js',
    outDir: OUT_DIR,
    emptyOutDir: true,
    minify: false,
    rollupOptions: { output: { entryFileNames: 'quick_order_engine.mjs', format: 'es' } },
  },
  // Everything bundled in: the backend has no node_modules.
  ssr: { noExternal: true, target: 'node' },
})
