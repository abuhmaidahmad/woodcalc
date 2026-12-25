// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { quoteOrder, bomCost } from './quickOrderQuote'
import { INPUTS, ORDER } from './quoteFixtures'
import { ENGINE_VERSION } from './engineVersion'

// The backend re-prices Quick Orders with a bundled copy of this code
// (woodcalc_backend/crm/engine/quick_order_engine.mjs). These tests keep that
// copy honest: it must be what `npm run build:engine` makes from the current
// source, and it must give the browser's answer.
const ROOT = resolve(__dirname, '../../..')
const BUNDLE = resolve(ROOT, '../woodcalc_backend/crm/engine/quick_order_engine.mjs')
const SERVER_VERSION = resolve(ROOT, '../woodcalc_backend/crm/engine/quick_order_engine.version.json')
const readVersion = (file) => JSON.parse(readFileSync(file, 'utf8')).version

const runBundle = (req) => JSON.parse(execFileSync(process.execPath, [BUNDLE], { input: JSON.stringify(req) }).toString())

describe('server engine bundle', () => {
  it('is up to date with the source (run npm run build:engine)', async () => {
    const out = mkdtempSync(join(tmpdir(), 'qo-engine-'))
    try {
      await build({
        configFile: resolve(ROOT, 'vite.engine.config.js'), root: ROOT, logLevel: 'silent',
        build: { outDir: out },
      })
      expect(readFileSync(join(out, 'quick_order_engine.mjs'), 'utf8') === readFileSync(BUNDLE, 'utf8')).toBe(true)
      // The same version stamp for the fresh build, the server and the browser.
      const fresh = readVersion(join(out, 'quick_order_engine.version.json'))
      expect(fresh).toMatch(/^[0-9a-f]{12}$/)
      expect(readVersion(SERVER_VERSION)).toBe(fresh)
      expect(ENGINE_VERSION).toBe(fresh)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  }, 60000)

  it('quotes exactly like the browser', () => {
    const { _totals, _cabinets, ...browser } = quoteOrder(ORDER, INPUTS, { woNumber: 'WO7' })
    const { engine_version: version, ...server } = runBundle({ op: 'quote', order: ORDER, inputs: INPUTS, wo_number: 'WO7' })
    expect(version).toBe(ENGINE_VERSION)
    expect(server).toEqual(JSON.parse(JSON.stringify(browser)))
    expect(server.price).toBeGreaterThan(0)
    expect(server.pieces.length).toBeGreaterThan(10)
  })

  it('costs BOM pieces exactly like the browser', () => {
    const { pieces } = quoteOrder(ORDER, INPUTS, { woNumber: 'WO7' })
    const sets = [pieces.slice(0, 3), pieces]
    expect(runBundle({ op: 'bom_cost', sets, inputs: INPUTS, rates: ORDER.rates }).costs)
      .toEqual(sets.map(s => bomCost(s, INPUTS, ORDER.rates)))
  })

  it('reports a bad request as an error', () => {
    expect(() => runBundle({ op: 'nope' })).toThrow()
  })
})
