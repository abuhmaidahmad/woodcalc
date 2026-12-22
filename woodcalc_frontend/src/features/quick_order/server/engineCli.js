// The Quick Order engine as a Node command, for the Django backend
// (crm/quick_order_engine.py). Bundled by `npm run build:engine` into
// woodcalc_backend/crm/engine/quick_order_engine.mjs.
//
// stdin:  { op: 'quote', order, inputs, wo_number? } | { op: 'bom_cost', sets: [pieces, ...], inputs, rates }
// stdout: the result as JSON, with engine_version ({ error } on failure, exit code 1).
import { quoteOrder, bomCost } from '../quickOrderQuote'

// Replaced at build time by a hash of this bundle (vite.engine.config.js).
const ENGINE_VERSION = '__QO_ENGINE_VERSION__'

function run(req) {
  if (req.op === 'quote') {
    const { _totals, _cabinets, ...out } = quoteOrder(req.order, req.inputs, { woNumber: req.wo_number || null })
    return out
  }
  if (req.op === 'bom_cost') return { costs: (req.sets || []).map(pieces => bomCost(pieces, req.inputs, req.rates)) }
  throw new Error(`unknown op ${req.op}`)
}

let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { raw += chunk })
process.stdin.on('end', () => {
  try {
    process.stdout.write(JSON.stringify({ ...run(JSON.parse(raw)), engine_version: ENGINE_VERSION }))
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: String(e?.stack || e) }))
    process.exitCode = 1
  }
})
