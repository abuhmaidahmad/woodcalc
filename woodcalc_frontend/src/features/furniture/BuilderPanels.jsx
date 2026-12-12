import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { Segmented, TypedField } from './OutlinePanel'
import { GRAIN_DIRECTIONS, PART_ROLES } from './designApi'
import { ORIENTATIONS, cleanRotation, cleanVector, snapPlacement } from './placement'
import { partDims } from './builderOps'
import { button, card, danger, heading, inputStyle, labelStyle, primary, row } from './ui'

const AXES = ['x', 'y', 'z']

export function TextField({ title, value, onCommit, disabled, testId }) {
  const [text, setText] = useState(value || '')
  useEffect(() => { setText(value || '') }, [value])
  const commit = () => {
    const v = text.trim()
    if (!v) { setText(value || ''); return }
    if (v !== value) onCommit(v)
  }
  return (
    <label style={{ flex: '1 1 160px', minWidth: 140 }}>
      <span style={labelStyle}>{title}</span>
      <input type="text" value={text} disabled={disabled} data-testid={testId} style={inputStyle}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } else if (e.key === 'Escape') setText(value || '') }} />
    </label>
  )
}

function MaterialSelect({ materials, value, onChange, disabled, allowNone = true }) {
  const { t } = useTranslation()
  return (
    <label style={{ flex: '1 1 200px', minWidth: 160 }}>
      <span style={labelStyle}>{t('furnitureBuilder.material')}</span>
      <select value={value ?? ''} disabled={disabled} style={inputStyle}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        {allowNone && <option value="">{t('furnitureBuilder.noMaterial')}</option>}
        {materials.map((m) => (
          <option key={m.id} value={m.id}>{m.name}{m.board_thickness ? ` · ${m.board_thickness} mm` : ''}</option>
        ))}
      </select>
    </label>
  )
}

export function PartsList({ parts, selectedId, onSelect }) {
  const { t } = useTranslation()
  if (!parts.length) return <div style={{ fontSize: 13, color: '#8a7d6f', padding: '4px 0 8px' }}>{t('furnitureBuilder.noParts')}</div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
      {parts.map((part) => {
        const on = part.id === selectedId
        return (
          <button key={part.id} type="button" onClick={() => onSelect(part.id)} data-testid={`part-row-${part.id}`}
            style={{ ...button, textAlign: 'start', display: 'flex', flexDirection: 'column', gap: 2, borderColor: on ? '#C8902A' : '#ddd6cc', background: on ? '#fbf3e6' : '#fff' }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>{part.label}</span>
            <span style={{ fontSize: 12, color: '#7a6d5f' }}>{partDims(part)} mm{part.material_name ? ` · ${part.material_name}` : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

export function AddPartCard({ materials, onAdd, disabled }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ label: '', width: 600, height: 400, material: null, thickness: 18 })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const material = materials.find((m) => m.id === form.material)
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const fields = { label: form.label.trim() || t('furnitureBuilder.defaultPartLabel'), width: form.width, height: form.height, material: form.material }
      if (!material?.board_thickness) fields.thickness = form.thickness
      await onAdd(fields)
      setForm((f) => ({ ...f, label: '' }))
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }
  return (
    <div style={card}>
      <h4 style={heading}>{t('furnitureBuilder.addPart')}</h4>
      <div style={row}>
        <TextField title={t('furnitureBuilder.label')} value={form.label} onCommit={(v) => setForm((f) => ({ ...f, label: v }))} disabled={disabled} testId="new-part-label" />
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        <TypedField title={t('furnitureEditor.typedWidth')} value={form.width} min={1} disabled={disabled} onCommit={(v) => setForm((f) => ({ ...f, width: v }))} />
        <TypedField title={t('furnitureEditor.typedHeight')} value={form.height} min={1} disabled={disabled} onCommit={(v) => setForm((f) => ({ ...f, height: v }))} />
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        <MaterialSelect materials={materials} value={form.material} disabled={disabled} onChange={(v) => setForm((f) => ({ ...f, material: v }))} />
        {!material?.board_thickness && (
          <TypedField title={t('furnitureBuilder.thickness')} value={form.thickness} min={0.1} disabled={disabled} onCommit={(v) => setForm((f) => ({ ...f, thickness: v }))} />
        )}
      </div>
      {error && <div role="alert" style={{ color: '#c0392b', fontSize: 13, marginTop: 6 }}>{error}</div>}
      <button type="button" style={{ ...primary, width: '100%', marginTop: 10 }} disabled={disabled || busy} onClick={submit} data-testid="add-part">
        {t('furnitureBuilder.addRectangle')}
      </button>
    </div>
  )
}

export function PartCard({ part, materials, onChange, onDelete, readOnly }) {
  const { t } = useTranslation()
  const ask = () => { if (window.confirm(t('furnitureBuilder.confirmDeletePart', { label: part.label }))) onDelete(part.id) }
  return (
    <div style={card}>
      <h4 style={heading}>{t('furnitureBuilder.part')}</h4>
      <div style={row}>
        <TextField title={t('furnitureBuilder.label')} value={part.label} disabled={readOnly} onCommit={(label) => onChange({ label })} />
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        <MaterialSelect materials={materials} value={part.material} disabled={readOnly} onChange={(material) => onChange({ material })} />
        <TypedField title={t('furnitureBuilder.thickness')} value={Number(part.thickness)} min={0.1} disabled={readOnly} onCommit={(thickness) => onChange({ thickness })} />
      </div>
      <div style={{ marginTop: 8 }}>
        <span style={labelStyle}>{t('furnitureBuilder.grain')}</span>
        <Segmented disabled={readOnly} value={part.grain_direction} onChange={(grain_direction) => onChange({ grain_direction })}
          options={GRAIN_DIRECTIONS.map((g) => [g, t(`furnitureBuilder.grains.${g}`)])} />
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        <label style={{ flex: '1 1 160px' }}>
          <span style={labelStyle}>{t('furnitureBuilder.role')}</span>
          <select value={part.part_role} disabled={readOnly} style={inputStyle} onChange={(e) => onChange({ part_role: e.target.value })}>
            {PART_ROLES.map((r) => <option key={r} value={r}>{t(`furnitureBuilder.roles.${r}`)}</option>)}
          </select>
        </label>
        <label style={{ ...button, display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 160px' }}>
          <input type="checkbox" checked={!!part.excluded_from_bom} disabled={readOnly} style={{ width: 22, height: 22 }}
            onChange={(e) => onChange({ excluded_from_bom: e.target.checked })} />
          <span style={{ fontSize: 14 }}>{t('furnitureBuilder.excludeFromBom')}</span>
        </label>
      </div>
      <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 8 }}>{t('furnitureBuilder.cutSize', { size: partDims(part) })}</div>
      {!readOnly && <button type="button" style={{ ...danger, width: '100%', marginTop: 10 }} onClick={ask}>{t('furnitureBuilder.deletePart')}</button>}
    </div>
  )
}

export function PlacementCard({ part, parts, onChange, gizmo, setGizmo, snap, setSnap, readOnly }) {
  const { t } = useTranslation()
  const position = cleanVector(part.position)
  const rotation = cleanRotation(part.rotation)
  const mirror = part.mirror || {}
  const setPos = (axis, v) => onChange({ position: { ...position, [axis]: v } })
  const setRot = (axis, v) => onChange({ rotation: cleanRotation({ ...rotation, [axis]: v }) })
  const snapNow = () => {
    const { position: next, snaps } = snapPlacement(part, parts)
    if (snaps.length) onChange({ position: next })
  }
  return (
    <div style={card}>
      <h4 style={heading}>{t('furnitureBuilder.placement')}</h4>
      <span style={labelStyle}>{t('furnitureBuilder.gizmo')}</span>
      <Segmented disabled={readOnly} value={gizmo || 'off'} onChange={(m) => setGizmo(m === 'off' ? null : m)}
        options={[['off', t('furnitureBuilder.gizmoOff')], ['translate', t('furnitureBuilder.move')], ['rotate', t('furnitureBuilder.rotate')]]} />
      <div style={{ ...row, marginTop: 8 }}>
        <button type="button" style={{ ...button, flex: 1, background: snap ? '#fbf3e6' : '#fff' }} disabled={readOnly} onClick={() => setSnap(!snap)}>
          {snap ? t('furnitureBuilder.snapOn') : t('furnitureBuilder.snapOff')}
        </button>
        <button type="button" style={{ ...button, flex: 1 }} disabled={readOnly} onClick={snapNow}>{t('furnitureBuilder.snapNow')}</button>
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        {AXES.map((a) => (
          <TypedField key={a} title={t(`furnitureBuilder.pos.${a}`)} value={position[a]} disabled={readOnly} testId={`pos-${a}`} onCommit={(v) => setPos(a, v)} />
        ))}
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        {AXES.map((a) => (
          <TypedField key={a} title={t(`furnitureBuilder.rot.${a}`)} value={rotation[a]} disabled={readOnly} testId={`rot-${a}`} onCommit={(v) => setRot(a, v)} />
        ))}
      </div>
      <span style={{ ...labelStyle, marginTop: 8 }}>{t('furnitureBuilder.orientation')}</span>
      <div style={row}>
        {Object.entries(ORIENTATIONS).map(([key, rot]) => (
          <button key={key} type="button" style={{ ...button, flex: 1 }} disabled={readOnly} onClick={() => onChange({ rotation: { ...rot } })}>
            {t(`furnitureBuilder.orientations.${key}`)}
          </button>
        ))}
      </div>
      <span style={{ ...labelStyle, marginTop: 8 }}>{t('furnitureBuilder.mirror')}</span>
      <div style={row}>
        {AXES.map((a) => (
          <button key={a} type="button" disabled={readOnly} onClick={() => onChange({ mirror: { ...mirror, [a]: !mirror[a] } })}
            style={{ ...button, flex: 1, background: mirror[a] ? '#fbf3e6' : '#fff', borderColor: mirror[a] ? '#C8902A' : '#ddd6cc' }}>
            {t(`furnitureBuilder.mirrorAxis.${a}`)}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 8 }}>{t('furnitureBuilder.placementHint')}</div>
    </div>
  )
}
