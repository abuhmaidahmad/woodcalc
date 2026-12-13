import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { OutlineError } from '../furniture/outline'
import { cleanPanelOverrides, evaluateOverride, hasOverrides } from './panelOverrides'

const CASES = JSON.parse(readFileSync(new URL('../../../../woodcalc_backend/furniture/outline_cases/panel_override_cases.json', import.meta.url), 'utf8'))
const plain = (v) => JSON.parse(JSON.stringify(v))

describe('panel override shared cases', () => {
  CASES.forEach((c) => {
    it(c.name, () => {
      if (c.error) {
        let caught = null
        try { cleanPanelOverrides(c.input) } catch (e) { caught = e }
        expect(caught).toBeInstanceOf(OutlineError)
        expect(caught.asDict()).toEqual(c.error)
      } else {
        expect(plain(cleanPanelOverrides(c.input))).toEqual(c.expected)
        expect(plain(cleanPanelOverrides(c.expected))).toEqual(c.expected)
      }
    })
  })

  it('reports errors without throwing', () => {
    const bad = CASES.find((c) => c.name === 'outline_too_small')
    const r = evaluateOverride(bad.input['side-left'], 'side-left')
    expect(r.override).toBeNull()
    expect(r.error).toEqual(bad.error)
  })

  it('knows when a unit has edits', () => {
    expect(hasOverrides({})).toBe(false)
    expect(hasOverrides({ panelOverrides: {} })).toBe(false)
    expect(hasOverrides({ panelOverrides: { top: {} } })).toBe(true)
  })
})
