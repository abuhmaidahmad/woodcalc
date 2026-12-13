import React, { useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { ACCENT, TOUCH, button, heading, inputStyle, labelStyle, primary } from '../furniture/ui'
import { panelLabel } from './editing'
import { PRESETS, SIDES } from './presets'

const NAME = { roundedEnd: 'presetRoundedEnd', floatingVanity: 'presetFloatingVanity', flutedIslandSide: 'presetFlutedIslandSide', groovedDoor: 'presetGroovedDoor' }
const FIELD = { radius: 'fieldRadius', height: 'fieldHeight', pitch: 'fieldPitch', width: 'fieldWidth', depth: 'fieldDepth' }
const ERROR = { bad_value: 'presetBadValue', no_side: 'presetNoSide', no_door: 'presetNoDoor', no_float: 'presetNoFloat', cuts_machining: 'presetCutsMachining' }
const note = { fontSize: 12, color: '#7a6d5f', marginBottom: 6 }
const errorBox = { fontSize: 12, color: '#c0392b', background: '#fdecea', border: '1px solid #f3b8b2', borderRadius: 8, padding: '6px 8px', marginBottom: 6 }
const doneBox = { fontSize: 12, color: '#8a4b0f', background: '#fff4e5', border: '1px solid #f3d2a2', borderRadius: 8, padding: '6px 8px', marginBottom: 6 }

function PresetForm({ id, onApply, onCancel }) {
  const { t } = useTranslation()
  const preset = PRESETS[id]
  const [values, setValues] = useState(() => ({ ...preset.defaults }))
  const set = (key, v) => setValues((prev) => ({ ...prev, [key]: v }))
  return (
    <div style={{ border: `1px solid ${ACCENT}`, borderRadius: 8, padding: 8, marginBottom: 6 }} data-preset-form={id}>
      <div style={note}>{t(`unitPanels.${NAME[id]}Hint`)}</div>
      {preset.fields.map((key) => key === 'side' ? (
        <div key={key} style={{ marginBottom: 6 }}>
          <span style={labelStyle}>{t('unitPanels.fieldSide')}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {SIDES.map((s) => (
              <button type="button" key={s} onClick={() => set('side', s)} data-preset-side={s} aria-pressed={values.side === s}
                style={{ ...button, flex: 1, background: values.side === s ? ACCENT : '#fff', color: values.side === s ? '#fff' : '#3b2f22', borderColor: values.side === s ? ACCENT : '#ddd6cc' }}>
                {t(s === 'left' ? 'unitPanels.sideLeft' : 'unitPanels.sideRight')}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <label key={key} style={{ display: 'block', marginBottom: 6 }}>
          <span style={labelStyle}>{t(`unitPanels.${FIELD[key]}`)}</span>
          <input type="number" inputMode="decimal" min="0" value={values[key]} onChange={(e) => set(key, e.target.value)} data-preset-field={key} style={inputStyle} />
        </label>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={{ ...primary, flex: 1 }} onClick={() => onApply(values)} data-preset-apply={id}>{t('unitPanels.applyPreset')}</button>
        <button type="button" style={{ ...button, flex: 1 }} onClick={onCancel}>{t('unitPanels.cancel')}</button>
      </div>
    </div>
  )
}

export default function PresetList({ presets: ids = [], panels = [], onApply, readOnly }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(null)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const presets = ids.filter((id) => PRESETS[id] && NAME[id])
  if (readOnly || !presets.length) return null

  const apply = (values) => {
    const r = onApply(open, values)
    if (r.error) {
      setDone(null)
      const panel = panels.find((p) => p.role === r.error.role)
      setError(r.error.message || t(`unitPanels.${ERROR[r.error.code] || 'presetBadValue'}`, { name: panel ? panelLabel(t, panel) : '' }))
      return
    }
    setError(null)
    setDone(t('unitPanels.presetApplied', { names: (r.roles || []).map((role) => panelLabel(t, panels.find((p) => p.role === role) || { role })).join(', ') }))
    setOpen(null)
  }

  return (
    <div data-preset-list="1">
      <div style={{ ...heading, marginTop: 4 }}>{t('unitPanels.presetsTitle')}</div>
      <div style={note}>{t('unitPanels.presetsHint')}</div>
      {error && <div style={errorBox} data-preset-error="1">{error}</div>}
      {done && <div style={doneBox} data-preset-done="1">{done}</div>}
      <div style={{ display: 'grid', gap: 6 }}>
        {presets.map((id) => open === id ? (
          <PresetForm key={id} id={id} onApply={apply} onCancel={() => setOpen(null)} />
        ) : (
          <button type="button" key={id} onClick={() => { setOpen(id); setError(null); setDone(null) }} data-preset={id}
            style={{ ...button, minHeight: TOUCH, textAlign: 'start' }}>
            {t(`unitPanels.${NAME[id]}`)}
          </button>
        ))}
      </div>
      <div style={{ ...note, marginTop: 6 }}>{t('unitPanels.presetResetHint')}</div>
    </div>
  )
}
