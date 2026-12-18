import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { companyModels } from '../../api/library'
import { CATEGORIES, CATEGORY_KINDS, DEFAULT_DROP_MM, DEFAULT_MOUNT, DEFAULT_WALL_HEIGHT_MM, MATERIAL_PRESETS, MOUNT_TYPES, defaultInProposal } from './categories'
import { GlbError, inspectGlb, proportionWarnings, suggestedSize } from './glbCheck'
import { renderThumbnail } from './thumbnail'
import { fieldsToFormData, formProblems, formToFields, slotsFromNames } from './modelFields'
import { compressGlb } from './compress'

const ACCENT = '#C8902A'
const TOUCH = 44
const label = { display: 'block', fontSize: 12, color: '#666', fontWeight: 600, marginBottom: 4 }
const input = { width: '100%', boxSizing: 'border-box', minHeight: TOUCH, padding: '8px 10px', border: '1px solid #ddd6cc', borderRadius: 8, fontSize: 15, background: '#fff' }
const errorBox = { fontSize: 13, color: '#c0392b', background: '#fdecea', border: '1px solid #f3b8b2', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }
const warnBox = { fontSize: 13, color: '#8a4b0f', background: '#fff4e5', border: '1px solid #f3d2a2', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }
const button = { minHeight: TOUCH, padding: '8px 16px', borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', fontSize: 14, cursor: 'pointer' }
const primary = { ...button, background: ACCENT, borderColor: ACCENT, color: '#fff', fontWeight: 700 }

const blank = (category = 'appliance') => ({
  name: '', brand: '', category, kind: CATEGORY_KINDS[category][0], width_mm: '', height_mm: '', depth_mm: '',
  mount_type: DEFAULT_MOUNT[category], mount_height_mm: '', drop_mm: '', material_slots: [], unit_price: '0', in_proposal: defaultInProposal(category), licence: '', source: '',
})

const fromItem = (item) => ({
  name: item.name, brand: item.brand || '', category: item.category, kind: item.kind || '', width_mm: item.width_mm, height_mm: item.height_mm,
  depth_mm: item.depth_mm, mount_type: item.mount_type, mount_height_mm: item.mount_height_mm ?? '', drop_mm: item.drop_mm ?? '',
  material_slots: [
    ...(item.material_slots || []).map((s) => ({ ...s, enabled: true })),
    ...slotsFromNames(item.checks?.materials || []).filter((s) => !(item.material_slots || []).some((x) => x.name === s.name)).map((s) => ({ ...s, enabled: false })),
  ], unit_price: item.unit_price,
  in_proposal: item.in_proposal, licence: item.licence || '', source: item.source || '',
})

export default function ModelForm({ item = null, onSaved, onCancel, api = companyModels }) {
  const { t } = useTranslation()
  const [form, setForm] = useState(() => (item ? fromItem(item) : blank()))
  const [file, setFile] = useState(null)
  const [lod, setLod] = useState(null)
  const [packing, setPacking] = useState(null)
  const [check, setCheck] = useState(item?.checks?.bbox_m ? item.checks : null)
  const [fileError, setFileError] = useState(null)
  const [thumb, setThumb] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const preview = useMemo(() => (thumb ? URL.createObjectURL(thumb) : item?.thumbnail || null), [thumb, item])
  useEffect(() => () => { if (thumb && preview) URL.revokeObjectURL(preview) }, [thumb, preview])
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const pickCategory = (category) => setForm((f) => ({
    ...f, category, kind: CATEGORY_KINDS[category][0],
    ...(item ? {} : { mount_type: DEFAULT_MOUNT[category], in_proposal: defaultInProposal(category) }),
  }))

  const pickFile = async (f) => {
    setFile(null); setLod(null); setCheck(null); setFileError(null); setThumb(null); setSaveError(null); setPacking(null)
    if (!f) return
    let result
    const buffer = await f.arrayBuffer()
    try {
      result = inspectGlb(buffer)
    } catch (e) {
      setFileError(e instanceof GlbError ? e.message : t('modelLibrary.fileUnreadable'))
      return
    }
    setFile(f)
    setCheck(result)
    setForm((prev) => ({ ...prev, material_slots: slotsFromNames(result.materials, prev.material_slots).map((s) => ({ enabled: prev.material_slots.some((p) => p.name === s.name && p.enabled !== false), ...s })) }))
    setPacking({ state: 'running' })
    compressGlb(buffer).then((packed) => {
      const base = f.name.replace(/\.glb$/i, '') || 'model'
      if (packed.compressed) {
        setFile(new File([packed.buffer], `${base}.glb`, { type: 'model/gltf-binary' }))
        setCheck(packed.check)
      }
      if (packed.lod) setLod(new File([packed.lod.buffer], `${base}-lod.glb`, { type: 'model/gltf-binary' }))
      setPacking({ state: 'done', before: packed.before, after: packed.check.file_size, compressed: packed.compressed, lodTriangles: packed.lod?.check.triangles || 0 })
    }).catch(() => setPacking({ state: 'failed' }))
    if (!item) {
      const [w, h, d] = suggestedSize(result.bbox_m)
      setForm((prev) => ({ ...prev, name: prev.name || f.name.replace(/\.glb$/i, '').replace(/[_-]+/g, ' '), width_mm: w, height_mm: h, depth_mm: d }))
    }
    renderThumbnail(buffer).then(setThumb)
  }

  const stretch = check?.bbox_m ? proportionWarnings(check.bbox_m, Number(form.width_mm), Number(form.height_mm), Number(form.depth_mm)) : []
  const warnings = [...(check?.warnings || []).filter((w) => w.code !== 'proportions'), ...stretch]
  const problems = formProblems(form)
  const canSave = !saving && packing?.state !== 'running' && !problems.length && (item || file)

  const save = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const fields = formToFields(form)
      let saved
      if (item && !file) {
        saved = await api.update(item.id, fields)
      } else {
        const data = fieldsToFormData(fields)
        data.append('file', file, file.name)
        if (lod) data.append('lod_file', lod, lod.name)
        if (thumb) data.append('thumbnail', thumb, 'thumbnail.png')
        saved = item ? await api.replaceFile(item.id, data) : await api.create(data)
      }
      onSaved(saved)
    } catch (e) {
      setSaveError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const field = (key, type = 'text', extra = {}) => (
    <label style={{ display: 'block' }}>
      <span style={label}>{t(`modelLibrary.field.${key}`)}</span>
      <input type={type} value={form[key]} onChange={(e) => set(key, e.target.value)} data-field={key}
        style={{ ...input, borderColor: problems.includes(key) && form[key] !== '' ? '#e6b8b2' : '#ddd6cc' }} {...extra} />
    </label>
  )

  return (
    <div data-model-form={item ? 'edit' : 'new'}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ width: 128, height: 128, borderRadius: 10, background: '#f1ece4', border: '1px solid #e7dfd3', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
          {preview ? <img src={preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} data-thumbnail="1" /> : <span style={{ fontSize: 12, color: '#9a8b78' }}>{t('modelLibrary.noPreview')}</span>}
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <label style={{ display: 'block' }}>
            <span style={label}>{item ? t('modelLibrary.replaceFile') : t('modelLibrary.chooseFile')}</span>
            <input type="file" accept=".glb,model/gltf-binary" onChange={(e) => pickFile(e.target.files?.[0] || null)} data-file-input="1" style={{ ...input, padding: 8 }} />
          </label>
          <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>{t('modelLibrary.fileHint')}</div>
          {packing && (
            <div style={{ fontSize: 12, color: packing.state === 'failed' ? '#8a4b0f' : '#2a7a4a', marginTop: 6 }} data-compress-status={packing.state}>
              {packing.state === 'running' ? t('modelLibrary.compressing')
                : packing.state === 'failed' ? t('modelLibrary.compressFailed')
                : packing.compressed ? t('modelLibrary.compressed', { before: Math.round(packing.before / 1024), after: Math.round(packing.after / 1024) })
                : t('modelLibrary.alreadyCompact')}
              {packing.lodTriangles > 0 && ` ${t('modelLibrary.lodMade', { triangles: packing.lodTriangles.toLocaleString('en-US') })}`}
            </div>
          )}
          {check && (
            <div style={{ fontSize: 12, color: '#555', marginTop: 6 }} data-check-summary="1">
              {t('modelLibrary.checkSummary', { size: Math.round((check.file_size || 0) / 1024), triangles: (check.triangles || 0).toLocaleString('en-US'), textures: check.textures || 0 })}
            </div>
          )}
        </div>
      </div>
      {fileError && <div style={errorBox} data-file-error="1">{fileError}</div>}
      {warnings.map((w) => <div key={w.code} style={warnBox} data-check-warning={w.code}>{w.message}</div>)}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 10 }}>
        {field('name')}
        {field('brand')}
        <label style={{ display: 'block' }}>
          <span style={label}>{t('modelLibrary.field.category')}</span>
          <select value={form.category} onChange={(e) => pickCategory(e.target.value)} style={input} data-field="category">
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(`modelLibrary.category.${c}`)}</option>)}
          </select>
        </label>
        <label style={{ display: 'block' }}>
          <span style={label}>{t('modelLibrary.field.kind')}</span>
          <select value={form.kind} onChange={(e) => set('kind', e.target.value)} style={input} data-field="kind">
            {CATEGORY_KINDS[form.category].map((k) => <option key={k} value={k}>{t(`modelLibrary.kind.${k}`)}</option>)}
          </select>
        </label>
      </div>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#5c4a33', margin: '6px 0' }}>{t('modelLibrary.realSize')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 10 }}>
        {field('width_mm', 'number', { min: 1, inputMode: 'numeric' })}
        {field('height_mm', 'number', { min: 1, inputMode: 'numeric' })}
        {field('depth_mm', 'number', { min: 1, inputMode: 'numeric' })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 10 }}>
        <label style={{ display: 'block' }}>
          <span style={label}>{t('modelLibrary.field.mount_type')}</span>
          <select value={form.mount_type} onChange={(e) => set('mount_type', e.target.value)} style={input} data-field="mount_type">
            {MOUNT_TYPES.map((m) => <option key={m} value={m}>{t(`modelLibrary.mount.${m}`)}</option>)}
          </select>
        </label>
        {form.mount_type === 'wall' && field('mount_height_mm', 'number', { min: 0, placeholder: String(DEFAULT_WALL_HEIGHT_MM), inputMode: 'numeric' })}
        {form.mount_type === 'ceiling' && field('drop_mm', 'number', { min: 0, placeholder: String(DEFAULT_DROP_MM), inputMode: 'numeric' })}
        {field('unit_price', 'number', { min: 0, step: '0.01', inputMode: 'decimal' })}
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: TOUCH, marginTop: 18, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!form.in_proposal} onChange={(e) => set('in_proposal', e.target.checked)} data-field="in_proposal" style={{ width: 24, height: 24 }} />
          <span style={{ fontSize: 14 }}>{t('modelLibrary.field.in_proposal')}</span>
        </label>
      </div>
      {form.material_slots.length > 0 && (
        <div style={{ marginBottom: 12 }} data-material-slots="1">
          <div style={{ fontSize: 12, fontWeight: 700, color: '#5c4a33', margin: '6px 0' }}>{t('modelLibrary.materialSlots')}</div>
          <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('modelLibrary.materialSlotsHint')}</div>
          {form.material_slots.map((slot, i) => {
            const patch = (p) => set('material_slots', form.material_slots.map((s, k) => (k === i ? { ...s, ...p } : s)))
            const on = slot.enabled !== false
            return (
              <div key={slot.name} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(100px, 1fr) minmax(100px, 1fr) 140px 56px', gap: 8, alignItems: 'center', marginBottom: 6 }} data-material-slot={slot.name}>
                <input type="checkbox" checked={on} onChange={(e) => patch({ enabled: e.target.checked })} style={{ width: 24, height: 24 }} aria-label={slot.name} data-slot-enabled={slot.name} />
                <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={slot.name}>{slot.name}</span>
                <input value={slot.label} disabled={!on} onChange={(e) => patch({ label: e.target.value })} placeholder={t('modelLibrary.slotLabel')} style={input} data-slot-label={slot.name} />
                <select value={slot.preset} disabled={!on} onChange={(e) => patch({ preset: e.target.value })} style={input} data-slot-preset={slot.name}>
                  <option value="">{t('modelLibrary.presetAsModelled')}</option>
                  {MATERIAL_PRESETS.map((p) => <option key={p} value={p}>{t(`modelLibrary.preset.${p}`)}</option>)}
                </select>
                <input type="color" value={slot.color || '#ffffff'} disabled={!on} onChange={(e) => patch({ color: e.target.value })} style={{ ...input, padding: 4 }} aria-label={t('modelLibrary.slotColor')} data-slot-color={slot.name} />
              </div>
            )
          })}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 12 }}>
        {field('licence')}
        {field('source')}
      </div>
      {saveError && <div style={errorBox} data-save-error="1">{saveError}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {onCancel && <button type="button" style={button} onClick={onCancel}>{t('modelLibrary.cancel')}</button>}
        <button type="button" style={{ ...primary, opacity: canSave ? 1 : 0.5 }} disabled={!canSave} onClick={save} data-save-model="1">
          {saving ? t('modelLibrary.saving') : item ? t('modelLibrary.saveChanges') : t('modelLibrary.addToLibrary')}
        </button>
      </div>
    </div>
  )
}
