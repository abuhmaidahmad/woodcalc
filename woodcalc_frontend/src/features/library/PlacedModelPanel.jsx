import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { listModels } from '../../api/library'
import {
  chairSet, dropForClearance, dropOf, fitToSlot, fittableCabinets, mountOf, pendantRow, placeAt, rotateBy, rowMembers, surfaceBelow,
} from './placement'
import { MATERIAL_PRESETS, isDecor } from './categories'
import { isFittable } from './fitting'

const TOUCH = 44
const input = { minHeight: TOUCH, width: '100%', boxSizing: 'border-box', padding: '0 8px', borderRadius: 8, border: '1px solid #ddd6cc', fontSize: 14 }
const btn = { minHeight: TOUCH, minWidth: TOUCH, borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }
const label = { fontSize: 11, fontWeight: 700, color: '#7a6d5f', margin: '10px 0 4px' }
const check = { display: 'flex', alignItems: 'center', gap: 8, minHeight: TOUCH, fontSize: 13 }
const box = { width: 22, height: 22 }
const warn = { fontSize: 12, color: '#8a4b0f', background: '#fff4e5', border: '1px solid #f3d2a2', borderRadius: 8, padding: '6px 8px', marginTop: 6 }

function NumberField({ value, onCommit, field, disabled, min }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(String(value)) }, [value])
  const commit = () => {
    if (text === String(value)) return
    if (text !== '' && Number.isFinite(+text) && (min == null || +text >= min)) onCommit(+text)
    else setText(String(value))
  }
  return (
    <input type="number" value={text} disabled={disabled} data-placed-field={field} style={input} min={min}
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
  const badge = (id) => badges?.get?.(id) ?? '?'
  if (item.fitted) return t('modelLibrary.fittedIn', { slot: t(`modelLibrary.slot.${item.fitted.slot}`), badge: badge(item.fitted.cabinetId) })
  if (item.attach) return t('modelLibrary.attachedTo', { surface: surfaceName(t, item.attach.surface), badge: badge(item.attach.cabinetId) })
  const mount = mountOf(item)
  if (mount === 'ceiling') return t('modelLibrary.onCeiling')
  return mount === 'wall' ? t('modelLibrary.onWall') : t('modelLibrary.onFloor')
}

function FitControls({ item, raw, ctx, badges, onChange, disabled }) {
  const { t } = useTranslation()
  const options = fittableCabinets(raw, ctx.cabinets, ctx.countertopThickness)
  const value = raw.attach?.slot ? `${raw.attach.cabinetId}|${raw.attach.slot}` : ''
  const pick = (v) => {
    if (!v) {
      const { fitted: _gone, ...loose } = placeAt({ ...raw, attach: null }, { x: item.x, y: item.y + 900 }, { ...ctx, cabinets: [] })
      onChange(loose)
      return
    }
    const [cabinetId, slot] = v.split('|')
    const cab = ctx.cabinets.find((c) => String(c.id) === cabinetId)
    const fitted = cab && fitToSlot(raw, cab, slot, ctx.countertopThickness)
    if (fitted) {
      const { fitted: _computed, ...rest } = fitted
      onChange(rest)
    }
  }
  return (
    <>
      <div style={label}>{t('modelLibrary.fitInto')}</div>
      <select value={value} disabled={disabled} onChange={(e) => pick(e.target.value)} style={input} data-placed-fit>
        <option value="">{t('modelLibrary.notFitted')}</option>
        {options.map((o) => (
          <option key={`${o.cabinetId}|${o.slot}`} value={`${o.cabinetId}|${o.slot}`}>
            {t('modelLibrary.fitOption', { badge: badges?.get?.(o.cabinetId) ?? '?', slot: t(`modelLibrary.slot.${o.slot}`) })}
          </option>
        ))}
      </select>
      {!options.length && <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 4 }}>{t('modelLibrary.noOpening')}</div>}
      {(item.fitted?.warnings || []).map((w) => (
        <div key={w.dim} style={warn} data-fit-warning={w.dim}>{t(`modelLibrary.fitWarning_${w.dim}`, { model: w.model, opening: w.opening })}</div>
      ))}
    </>
  )
}

function CeilingControls({ item, raw, ctx, all, onReplace, disabled }) {
  const { t } = useTranslation()
  const [count, setCount] = useState(3)
  const [spacing, setSpacing] = useState(600)
  const below = surfaceBelow(item, ctx)
  const row = rowMembers(all, raw)
  const setDrop = (drop) => {
    const ids = row.map((m) => m.id)
    onReplace(ids, all.filter((m) => ids.includes(m.id)).map((m) => ({ ...m, drop })))
  }
  return (
    <>
      <div style={label}>{t('modelLibrary.field.drop_mm')}</div>
      <NumberField field="drop" value={Math.round(dropOf(raw))} min={0} disabled={disabled} onCommit={setDrop} />
      {below != null && (
        <>
          <div style={label}>{t('modelLibrary.heightAboveSurface')}</div>
          <NumberField field="clearance" value={Math.round(item.z - below)} min={0} disabled={disabled}
            onCommit={(v) => setDrop(dropForClearance(raw, v, below, ctx.roomHeight))} />
        </>
      )}
      {row.length > 1 ? (
        <div style={{ fontSize: 12, color: '#2f855a', fontWeight: 600, marginTop: 8 }} data-row-size={row.length}>{t('modelLibrary.inRow', { n: row.length })}</div>
      ) : (
        <>
          <div style={label}>{t('modelLibrary.makeRow')}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <label style={{ flex: 1, fontSize: 11 }}>{t('modelLibrary.rowCount')}
              <input type="number" min={2} max={16} value={count} disabled={disabled} onChange={(e) => setCount(e.target.value)} style={input} data-row-count />
            </label>
            <label style={{ flex: 1, fontSize: 11 }}>{t('modelLibrary.rowSpacing')}
              <input type="number" min={0} value={spacing} disabled={disabled} onChange={(e) => setSpacing(e.target.value)} style={input} data-row-spacing />
            </label>
          </div>
          <button type="button" style={{ ...btn, width: '100%', marginTop: 6 }} disabled={disabled || !(+count >= 2)} data-make-row
            onClick={() => onReplace([raw.id], pendantRow({ ...raw, x: item.x, y: item.y, rotation: item.rotation }, +count, +spacing))}>{t('modelLibrary.makeRowButton')}</button>
        </>
      )}
    </>
  )
}

function ChairSetControls({ raw, item, onReplace, disabled }) {
  const { t } = useTranslation()
  const [chairs, setChairs] = useState([])
  const [chairId, setChairId] = useState('')
  const [count, setCount] = useState(4)
  const [clearance, setClearance] = useState(0)
  useEffect(() => {
    let live = true
    listModels({ category: 'chair' })
      .then((rows) => { if (live) { setChairs(rows); setChairId((v) => v || String(rows[0]?.id || '')) } })
      .catch(() => {})
    return () => { live = false }
  }, [])
  const chair = chairs.find((c) => String(c.id) === chairId)
  return (
    <>
      <div style={label}>{t('modelLibrary.chairSet')}</div>
      {chairs.length ? (
        <>
          <select value={chairId} disabled={disabled} onChange={(e) => setChairId(e.target.value)} style={input} data-set-chair>
            {chairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <label style={{ flex: 1, fontSize: 11 }}>{t('modelLibrary.chairCount')}
              <input type="number" min={1} max={16} value={count} disabled={disabled} onChange={(e) => setCount(e.target.value)} style={input} data-set-count />
            </label>
            <label style={{ flex: 1, fontSize: 11 }}>{t('modelLibrary.chairClearance')}
              <input type="number" value={clearance} disabled={disabled} onChange={(e) => setClearance(e.target.value)} style={input} data-set-clearance />
            </label>
          </div>
          <button type="button" style={{ ...btn, width: '100%', marginTop: 6 }} disabled={disabled || !chair || !(+count >= 1)} data-add-set
            onClick={() => onReplace([], chairSet({ ...raw, x: item.x, y: item.y, rotation: item.rotation }, chair, { count: +count, clearance: +clearance }))}>
            {t('modelLibrary.addChairs')}
          </button>
        </>
      ) : <div style={{ fontSize: 12, color: '#7a6d5f' }}>{t('modelLibrary.noChairs')}</div>}
    </>
  )
}

function LookControls({ raw, onChange, disabled }) {
  const { t } = useTranslation()
  const slots = raw.snapshot?.material_slots || []
  if (!slots.length) return null
  const set = (name, patch) => {
    const cur = raw.materials?.[name] || {}
    onChange({ ...raw, materials: { ...(raw.materials || {}), [name]: { ...cur, ...patch } } })
  }
  const reset = (name) => {
    const { [name]: _gone, ...rest } = raw.materials || {}
    onChange({ ...raw, materials: rest })
  }
  return (
    <>
      <div style={label}>{t('modelLibrary.materials')}</div>
      {slots.map((slot) => {
        const own = raw.materials?.[slot.name] || {}
        const preset = own.preset ?? slot.preset ?? ''
        const color = own.color ?? slot.color ?? ''
        return (
          <div key={slot.name} style={{ marginBottom: 6 }} data-look={slot.name}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2 }}>{slot.label || slot.name}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <select value={preset} disabled={disabled} onChange={(e) => set(slot.name, { preset: e.target.value })} style={{ ...input, flex: 1 }} data-look-preset={slot.name}>
                <option value="">{t('modelLibrary.presetAsModelled')}</option>
                {MATERIAL_PRESETS.map((p) => <option key={p} value={p}>{t(`modelLibrary.preset.${p}`)}</option>)}
              </select>
              <input type="color" value={color || '#ffffff'} disabled={disabled} onChange={(e) => set(slot.name, { color: e.target.value })}
                style={{ ...input, width: 56, padding: 4 }} aria-label={t('modelLibrary.slotColor')} data-look-color={slot.name} />
              {raw.materials?.[slot.name] && (
                <button type="button" style={btn} disabled={disabled} onClick={() => reset(slot.name)} data-look-reset={slot.name} aria-label={t('modelLibrary.resetLook')}>↺</button>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}

export default function PlacedModelPanel({ item, raw, ctx, badges, all = [], onChange, onReplace = () => {}, onRemove, readOnly }) {
  const { t } = useTranslation()
  if (!item || !raw) return null
  const r = (v) => Math.round(v)
  const mount = mountOf(item)
  const locked = !!raw.locked
  const frozen = readOnly || locked
  const moveTo = (p) => {
    if (mount === 'surface') onChange(placeAt(raw, p, ctx))
    else onChange({ ...raw, x: p.x, y: p.y, attach: null })
  }
  const setRotation = (deg) => onChange(rotateBy(raw, deg - (item.rotation || 0), ctx.cabinets))
  const hiddenIn = raw.hiddenIn || []
  const toggleView = (view, on) => onChange({ ...raw, hiddenIn: on ? [...hiddenIn.filter((v) => v !== view), view] : hiddenIn.filter((v) => v !== view) })
  const price = Number(item.snapshot?.unit_price) || 0
  const category = item.snapshot?.category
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
      {!readOnly && (
        <label style={check}>
          <input type="checkbox" checked={locked} style={box} data-placed-lock onChange={(e) => onChange({ ...raw, locked: e.target.checked })} />
          {t('modelLibrary.lock')}
        </label>
      )}
      {!item.fitted && (
        <>
          <div style={label}>{t('modelLibrary.position')}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <NumberField field="x" value={r(item.x)} disabled={frozen} onCommit={(v) => moveTo({ x: v, y: item.y })} />
            <NumberField field="y" value={r(item.y)} disabled={frozen} onCommit={(v) => moveTo({ x: item.x, y: v })} />
          </div>
          <div style={label}>{t('modelLibrary.rotation')}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" style={btn} disabled={frozen} onClick={() => setRotation((item.rotation || 0) - 15)} data-rotate="-15">-15°</button>
            <NumberField field="rotation" value={r(item.rotation || 0)} disabled={frozen} onCommit={setRotation} />
            <button type="button" style={btn} disabled={frozen} onClick={() => setRotation((item.rotation || 0) + 15)} data-rotate="15">+15°</button>
          </div>
        </>
      )}
      {mount === 'wall' && !item.fitted && (
        <>
          <div style={label}>{t('modelLibrary.heightFromFloor')}</div>
          <NumberField field="z" value={r(item.z || 0)} disabled={frozen}
            onCommit={(v) => onChange({ ...raw, z: v, snapshot: { ...raw.snapshot, mount_height_mm: v } })} />
        </>
      )}
      {mount === 'ceiling' && !item.fitted && <CeilingControls item={item} raw={raw} ctx={ctx} all={all} onReplace={onReplace} disabled={frozen} />}
      {isFittable(raw) && <FitControls item={item} raw={raw} ctx={ctx} badges={badges} onChange={onChange} disabled={frozen} />}
      {category === 'table' && <ChairSetControls raw={raw} item={item} onReplace={onReplace} disabled={frozen} />}
      {category === 'light_pendant' && (
        <label style={check}>
          <input type="checkbox" checked={raw.lightOn !== false} disabled={readOnly} style={box} data-placed-light
            onChange={(e) => onChange({ ...raw, lightOn: e.target.checked })} />
          {t('modelLibrary.lightOn')}
        </label>
      )}
      <LookControls raw={raw} onChange={onChange} disabled={readOnly} />
      <div style={label}>{t('modelLibrary.unitPrice')}</div>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{price > 0 ? `${price.toFixed(2)} JD` : t('modelLibrary.noPrice')}</div>
      <label style={check}>
        <input type="checkbox" checked={!!item.inProposal} disabled={readOnly} style={box} data-placed-in-proposal
          onChange={(e) => onChange({ ...raw, inProposal: e.target.checked })} />
        {t('modelLibrary.showInProposal')}
      </label>
      {isDecor(item.snapshot) && (
        <label style={check}>
          <input type="checkbox" checked={!!item.hiddenInShare} disabled={readOnly} style={box} data-placed-hidden-share
            onChange={(e) => onChange({ ...raw, hiddenInShare: e.target.checked })} />
          {t('modelLibrary.hideInShare')}
        </label>
      )}
      {['plan', '3d'].map((view) => (
        <label key={view} style={check}>
          <input type="checkbox" checked={hiddenIn.includes(view)} style={box} data-placed-hidden-view={view}
            disabled={readOnly || (!hiddenIn.includes(view) && hiddenIn.length > 0)}
            onChange={(e) => toggleView(view, e.target.checked)} />
          {t(`modelLibrary.hideIn_${view}`)}
        </label>
      ))}
      {!readOnly && (
        <button type="button" onClick={onRemove} disabled={locked} data-remove-placed
          style={{ ...btn, width: '100%', marginTop: 10, color: '#b3261e', borderColor: '#e8b4ae', opacity: locked ? 0.5 : 1 }}>{t('modelLibrary.remove')}</button>
      )}
    </div>
  )
}
