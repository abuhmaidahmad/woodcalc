import React, { useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import {
  cabinetAccessories, cabinetAccessoryKind, checkAccessoryFit, withAccessoryAdded,
  withAccessoryRemoved, withAccessoryQty,
} from './accessories'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const WARN = '#D9822B'

export function fitReasonText(t, reason) {
  return t(`accessories.fit_${reason.key}`, reason.params)
}

export default function AccessoryPanel({ cab, catalog, onChange, sectionStyle, labelStyle }) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  const current = cabinetAccessories(cab)
  const kind = cabinetAccessoryKind(cab)
  const options = (catalog || [])
    .filter(a => !(a.compatible_cabinet_types || []).length || a.compatible_cabinet_types.includes(kind))
    .map(a => ({ acc: a, fit: checkAccessoryFit(cab, a) }))
  const replacesShelves = current.some(a => a.spec.replaces_shelves)
  const replacesHinges = current.some(a => a.spec.replaces_hinges)

  return (
    <>
      <div style={sectionStyle}>{t('accessories.section')}</div>

      {current.map(entry => {
        const fit = checkAccessoryFit(cab, entry.spec)
        const multi = ['pull_out_basket', 'waste_bin', 'cutlery_insert', 'other'].includes(entry.spec.category)
        return (
          <div key={entry.uid}
            style={{ marginBottom: 8, padding: '8px 10px', borderRadius: 6, background: fit.ok ? '#F5F0E8' : '#FFF4E8',
              border: `1.5px solid ${fit.ok ? 'transparent' : WARN}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: DARK }}>{entry.spec.name}</div>
                <div style={{ fontSize: 10, color: '#888', marginTop: 1 }}>
                  {[entry.spec.brand, entry.spec.sku].filter(Boolean).join(' · ')}
                  {entry.spec.price != null && entry.spec.price !== ''
                    ? ` · ${parseFloat(entry.spec.price).toFixed(2)} JD`
                    : ` · ${t('accessories.noPrice')}`}
                </div>
              </div>
              {multi && (
                <input type="number" min={1} value={entry.qty || 1}
                  onChange={e => onChange(withAccessoryQty(cab, entry.uid, e.target.value))}
                  title={t('accessories.qty')}
                  style={{ width: 44, padding: '4px 6px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 12 }} />
              )}
              <button onClick={() => onChange(withAccessoryRemoved(cab, entry.uid))}
                title={t('accessories.remove')}
                style={{ padding: '3px 8px', background: '#FEF2F2', color: '#E74C3C', border: '1.5px solid #FECACA', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                ✕
              </button>
            </div>
            {!fit.ok && (
              <div style={{ fontSize: 10.5, color: WARN, marginTop: 6, fontWeight: 600 }}>
                ⚠ {t('accessories.noLongerFits')} {fit.reasons.map(r => fitReasonText(t, r)).join(' · ')}
              </div>
            )}
          </div>
        )
      })}

      {(replacesShelves || replacesHinges) && (
        <div style={{ fontSize: 10.5, color: '#888', marginBottom: 8 }}>
          {[replacesShelves && t('accessories.shelvesReplaced'), replacesHinges && t('accessories.hingesReplaced')].filter(Boolean).join(' ')}
        </div>
      )}

      {!picking ? (
        <button onClick={() => setPicking(true)} disabled={!options.length}
          style={{ width: '100%', padding: '7px', marginBottom: 10, background: options.length ? '#fff' : '#F7F4F0',
            border: `1.5px dashed ${options.length ? ACCENT : '#E0DAD4'}`, borderRadius: 6,
            color: options.length ? ACCENT : '#aaa', cursor: options.length ? 'pointer' : 'default', fontSize: 12, fontWeight: 700 }}>
          {options.length ? `+ ${t('accessories.add')}` : t('accessories.noneForCabinet')}
        </button>
      ) : (
        <div style={{ marginBottom: 10 }}>
          <div style={{ ...labelStyle, display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('accessories.pick')}</span>
            <span onClick={() => setPicking(false)} style={{ cursor: 'pointer', color: ACCENT, fontWeight: 700 }}>{t('accessories.close')}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {options.map(({ acc, fit }) => (
              <div key={acc.id}
                onClick={() => { if (fit.ok) { onChange(withAccessoryAdded(cab, acc)); setPicking(false) } }}
                style={{ padding: '7px 9px', borderRadius: 6, border: '1.5px solid #E0DAD4',
                  background: fit.ok ? '#FAFAFA' : '#F4F2EF', opacity: fit.ok ? 1 : 0.65,
                  cursor: fit.ok ? 'pointer' : 'not-allowed' }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: fit.ok ? DARK : '#888' }}>{acc.name}</div>
                <div style={{ fontSize: 10, color: '#999', marginTop: 1 }}>
                  {fit.ok
                    ? [acc.brand, t(`accessories.category_${acc.category}`)].filter(Boolean).join(' · ')
                    : fit.reasons.map(r => fitReasonText(t, r)).join(' · ')}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 10, color: '#aaa', marginTop: 6 }}>{t('accessories.manageHint')}</div>
        </div>
      )}
    </>
  )
}
