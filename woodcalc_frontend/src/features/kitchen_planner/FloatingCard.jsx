import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { canFloat, clampFloatHeight, isFloating, setFloating } from './floating'

const ACCENT = '#C8902A'
const TOUCH = 44
const box = { marginBottom: 10, padding: 10, borderRadius: 8, border: '1px solid #E0DAD4', background: '#FAFAFA' }
const toggle = (on) => ({ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: TOUCH, padding: '8px 10px', borderRadius: 8, border: `1.5px solid ${on ? ACCENT : '#E0DAD4'}`, background: on ? ACCENT + '12' : '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: on ? ACCENT : '#555', textAlign: 'start' })
const tick = (on) => ({ width: 20, height: 20, flexShrink: 0, borderRadius: 4, border: `1.5px solid ${on ? ACCENT : '#ccc'}`, background: on ? ACCENT : '#fff', color: '#fff', fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' })

export default function FloatingCard({ cab, onChange, readOnly = false }) {
  const { t } = useTranslation()
  const on = isFloating(cab)
  const [text, setText] = useState(String(cab.elevation ?? ''))
  useEffect(() => { setText(String(cab.elevation ?? '')) }, [cab.elevation])
  if (!canFloat(cab)) return null
  const commit = () => {
    const v = clampFloatHeight(text)
    setText(String(v))
    if (v !== cab.elevation) onChange(setFloating(cab, true, v))
  }
  return (
    <div style={box} data-floating-card="1">
      <button type="button" disabled={readOnly} style={toggle(on)} data-floating-toggle="1" aria-pressed={on}
        onClick={() => onChange(setFloating(cab, !on))}>
        <span style={tick(on)}>{on ? '✓' : ''}</span>
        <span>{t('kitchenPlannerModule.floating')}</span>
      </button>
      {on && (
        <>
          <div style={{ fontSize: 11, color: '#888', margin: '6px 0' }}>{t('kitchenPlannerModule.floatingHint')}</div>
          <label style={{ display: 'block', fontSize: 11, color: '#666', marginBottom: 4 }} htmlFor={`float-h-${cab.id}`}>{t('kitchenPlannerModule.floatHeight')}</label>
          <input id={`float-h-${cab.id}`} data-floating-height="1" type="number" inputMode="numeric" min={1} disabled={readOnly}
            value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
            style={{ width: '100%', boxSizing: 'border-box', minHeight: TOUCH, padding: '8px 10px', border: '1px solid #ddd6cc', borderRadius: 8, fontSize: 16, marginBottom: 8 }} />
          <button type="button" disabled={readOnly} style={toggle(!!cab.ledStripUnder)} data-floating-led="1" aria-pressed={!!cab.ledStripUnder}
            onClick={() => onChange({ ...cab, ledStripUnder: !cab.ledStripUnder })}>
            <span style={tick(!!cab.ledStripUnder)}>{cab.ledStripUnder ? '✓' : ''}</span>
            <span>{t('kitchenPlannerModule.ledStripUnderFloating')}</span>
          </button>
        </>
      )}
    </div>
  )
}
