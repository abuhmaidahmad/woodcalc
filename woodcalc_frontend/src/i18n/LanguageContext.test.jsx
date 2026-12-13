import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { LanguageProvider, useTranslation } from './LanguageContext'
import en from './en.json'

function Probe({ keys }) {
  const { t } = useTranslation()
  return <ul>{keys.map((k, i) => <li key={i}>[{t(k)}]</li>)}</ul>
}

describe('t()', () => {
  it('returns an empty string for a missing or non-string key instead of throwing', () => {
    const out = renderToString(<LanguageProvider><Probe keys={[undefined, null, '', 42, {}]} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(out).toBe('<ul><li>[]</li><li>[]</li><li>[]</li><li>[]</li><li>[]</li></ul>')
  })

  it('still translates real keys and falls back to the key itself', () => {
    const out = renderToString(<LanguageProvider><Probe keys={['kitchenPlannerModule.delete', 'no.such.key']} /></LanguageProvider>).replace(/<!-- -->/g, '')
    expect(out).toContain(`[${en.kitchenPlannerModule.delete}]`)
    expect(out).toContain('[no.such.key]')
  })
})
