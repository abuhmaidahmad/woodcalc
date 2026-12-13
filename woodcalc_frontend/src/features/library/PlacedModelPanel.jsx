import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { mountOf, rotateBy, placeAt } from './placement'
import { isDecor } from './categories'

const TOUCH = 44
const input = { minHeight: TOUCH, width: '100%', boxSizing: 'border-box', padding: '0 8px', borderRadius: 8, border: '1px solid #ddd6cc', fontSize: 14 }
const btn = { minHeight: TOUCH, minWidth: TOUCH, borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }
const label = { fontSize: 11, fontWeight: 700, color: '#7a6d5f', margin: '10px 0 4px' }

function NumberField({ value, onCommit, field, disabled }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(String(value)) }, [value])
  const commit = () => {
    if (text === String(value)) return
    if (text !== '' && Number.isFinite(+text)) onCommit(+text)
    else setText(String(value))
  }
  return (
    <input type="number" value={text} disabled={disabled} data-placed-field={field} style={input}
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
  )
}

function surfaceName(t, surface) {
  if (!surface) return ''
  if (surface.startsWith('shelf:')) return t('modelLibrary.surface_shelf', { n: surface.slice(6) })
  return t(`modelLibrary.surface_${surface}`)
}

function whereText(t, item, badges) {
  if (item.attach) return t('modelLibrary.attachedTo', { surface: surfaceName(t, item.attach.surface), badge: badges?.get?.(item.attach.cabinetId) ?? '?' })
  return mountOf(item) === 'wall' ? t('modelLibrary.onWall') : t('modelLibrary.onFloor')
}

export default function PlacedModelPanel({ item, raw, ctx, badges, onChange, onRemove, readOnly }) {
  const { t } = useTranslation()
  if (!item) return null
  const r = (v) => Math.round(v)
  const mount = mountOf(item)
  const moveTo = (p) => {
    if (mount === 'surface') onChange(placeAt(raw, p, ctx))
    else onChange({ ...raw, x: p.x, y: p.y, attach: null })
  }
  const setRotation = (deg) => onChange(rotateBy(raw, deg - (item.rotation || 0), ctx.cabinets))
  const price = Number(item.snapshot?.unit_price) || 0
  return (
    <div data-placed-panel={item.id}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
        {item.snapshot?.thumbnail && <img src={item.snapshot.thumbnail} alt="" style={{ width: 48, height: 48, objectFit: 'contain', background: '#f1ece4', borderRadius: 6 }} />}
        <div>
          <div style={{ fontSize: 11, color: '#7a6d5f' }}>{t('modelLibrary.placedTitle')}</div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{item.snapshot?.name}</div>
          <div style={{ fontSize: 11, color: '#555' }}>{item.snapshot?.width_mm} x {item.snapshot?.height_mm} x {item.snapshot?.depth_mm} mm</div>
        </div>
      </div>
      <div style={{ fontSize: 12, color: '#2f855a', fontWeight: 600 }} data-placed-where>{whereText(t, item, badges)}</div>
      <div style={label}>{t('modelLibrary.position')}</div>
      <div style={{ display: 'flex', gap: 6 }}>
        <NumberField field="x" value={r(item.x)} disabled={readOnly} onCommit={(v) => moveTo({ x: v, y: item.y })} />
        <NumberField field="y" value={r(item.y)} disabled={readOnly} onCommit={(v) => moveTo({ x: item.x, y: v })} />
      </div>
      <div style={label}>{t('modelLibrary.rotation')}</div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={btn} disabled={readOnly} onClick={() => setRotation((item.rotation || 0) - 15)} data-rotate="-15">-15°</button>
        <NumberField field="rotation" value={r(item.rotation || 0)} disabled={readOnly} onCommit={setRotation} />
        <button type="button" style={btn} disabled={readOnly} onClick={() => setRotation((item.rotation || 0) + 15)} data-rotate="15">+15°</button>
      </div>
      <div style={label}>{t('modelLibrary.heightFromFloor')}</div>
      <NumberField field="z" value={r(item.z || 0)} disabled={readOnly || mount !== 'wall'}
        onCommit={(v) => onChange({ ...raw, z: v, snapshot: { ...raw.snapshot, mount_height_mm: v } })} />
      <div style={label}>{t('modelLibrary.unitPrice')}</div>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{price > 0 ? `${price.toFixed(2)} JD` : t('modelLibrary.noPrice')}</div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: TOUCH, fontSize: 13 }}>
        <input type="checkbox" checked={!!item.inProposal} disabled={readOnly} style={{ width: 22, height: 22 }} data-placed-in-proposal
          onChange={(e) => onChange({ ...raw, inProposal: e.target.checked })} />
        {t('modelLibrary.showInProposal')}
      </label>
      {isDecor(item.snapshot) && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: TOUCH, fontSize: 13 }}>
          <input type="checkbox" checked={!!item.hiddenInShare} disabled={readOnly} style={{ width: 22, height: 22 }} data-placed-hidden-share
            onChange={(e) => onChange({ ...raw, hiddenInShare: e.target.checked })} />
          {t('modelLibrary.hideInShare')}
        </label>
      )}
      {!readOnly && (
        <button type="button" onClick={onRemove} data-remove-placed
          style={{ ...btn, width: '100%', marginTop: 10, color: '#b3261e', borderColor: '#e8b4ae' }}>{t('modelLibrary.remove')}</button>
      )}
    </div>
  )
}
