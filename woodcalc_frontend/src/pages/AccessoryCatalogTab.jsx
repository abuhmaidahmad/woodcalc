import React, { useEffect, useState, useRef } from 'react'
import { authFetch, isReadOnly } from '../api/auth'
import { useTranslation } from '../i18n/LanguageContext'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const CATEGORIES = ['lift_up', 'corner', 'pull_out_basket', 'bottle_pull_out', 'waste_bin', 'cutlery_insert', 'larder', 'other']
const CABINET_TYPES = ['base', 'wall', 'tall', 'blind_corner']
const CATEGORY_COLORS = {
  lift_up: '#2A7AC8', corner: '#7A5A3A', pull_out_basket: '#2A8A4A', bottle_pull_out: '#4A9AB0',
  waste_bin: '#5A6A80', cutlery_insert: '#8A5AA0', larder: '#A0702A', other: '#888',
}
const NUM_FIELDS = ['min_width', 'max_width', 'min_height', 'max_height', 'min_depth', 'min_door_opening']
// The cabinets each category usually fits, preselected when the category changes.
const CATEGORY_CABINETS = {
  lift_up: ['wall'], corner: ['blind_corner'], pull_out_basket: ['base'], bottle_pull_out: ['base'],
  waste_bin: ['base'], cutlery_insert: ['base'], larder: ['tall'],
}

const EMPTY = {
  name: '', sku: '', brand: '', supplier: '', category: 'lift_up', subtype: '',
  compatible_cabinet_types: ['wall'], min_width: '', max_width: '', fixed_widths: '',
  min_height: '', max_height: '', min_depth: '', min_door_opening: '',
  replaces_shelves: false, replaces_hinges: false, front_split: 'none',
  hardware_lines: [{ name: '', qty: 1 }], mechanism_table: [], price: '', is_active: true, sort_order: 0,
}
const MECH_FIELDS = ['min_height', 'max_height', 'min_weight', 'max_weight', 'price']
const EMPTY_MECH = { name: '', sku: '', min_height: '', max_height: '', min_weight: '', max_weight: '', price: '' }

const forceHttps = (url) => (url && url.startsWith('http://') ? url.replace('http://', 'https://') : url)
const listOf = (data) => (Array.isArray(data) ? data : (data.results || []))

export default function AccessoryCatalogTab({ dir }) {
  const { t } = useTranslation()
  const readOnly = isReadOnly()
  const [items, setItems] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [imageFile, setImageFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleting, setDeleting] = useState(null)
  const fileRef = useRef()

  const fetchAll = async () => {
    setLoading(true)
    try {
      const [aRes, sRes] = await Promise.all([
        authFetch(API + '/api/inventory/accessories/?all=1'),
        authFetch(API + '/api/inventory/suppliers/'),
      ])
      setItems(listOf(await aRes.json()))
      setSuppliers(listOf(await sRes.json()))
    } catch {}
    setLoading(false)
  }
  useEffect(() => { fetchAll() }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const openAdd = () => {
    setEditing(null); setForm(EMPTY); setImageFile(null); setSaveError(''); setShowModal(true)
  }
  const openEdit = (a) => {
    setEditing(a)
    setForm({
      ...EMPTY, ...a,
      supplier: a.supplier ?? '',
      price: a.price ?? '',
      fixed_widths: (a.fixed_widths || []).join(', '),
      hardware_lines: (a.hardware_lines || []).length ? a.hardware_lines : [{ name: '', qty: 1 }],
      mechanism_table: (a.mechanism_table || []).map(r => ({ ...EMPTY_MECH, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])) })),
      ...Object.fromEntries(NUM_FIELDS.map(k => [k, a[k] ?? ''])),
    })
    setImageFile(null); setSaveError(''); setShowModal(true)
  }

  const save = async () => {
    setSaving(true); setSaveError('')
    const body = {
      name: form.name.trim(), sku: form.sku.trim(), brand: form.brand, category: form.category,
      subtype: form.subtype.trim(), supplier: form.supplier === '' ? null : Number(form.supplier),
      compatible_cabinet_types: form.compatible_cabinet_types,
      fixed_widths: String(form.fixed_widths).split(/[,\s/]+/).map(v => parseInt(v, 10)).filter(v => v > 0),
      replaces_shelves: form.replaces_shelves, replaces_hinges: form.replaces_hinges, front_split: form.front_split,
      hardware_lines: form.hardware_lines.filter(l => String(l.name).trim()).map(l => ({ name: String(l.name).trim(), qty: Number(l.qty) || 1 })),
      mechanism_table: form.category === 'lift_up'
        ? form.mechanism_table.filter(r => String(r.name).trim()).map(r => ({
            name: String(r.name).trim(), sku: String(r.sku || '').trim(),
            ...Object.fromEntries(MECH_FIELDS.map(k => [k, r[k] === '' ? null : Number(r[k])])),
          }))
        : [],
      price: form.price === '' ? null : form.price,
      is_active: form.is_active, sort_order: Number(form.sort_order) || 0,
      ...Object.fromEntries(NUM_FIELDS.map(k => [k, form[k] === '' ? null : Number(form[k])])),
    }
    try {
      const url = editing ? `${API}/api/inventory/accessories/${editing.id}/` : `${API}/api/inventory/accessories/`
      const res = await authFetch(url, { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(body) })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        const msg = Object.entries(err).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : (typeof v === 'object' ? JSON.stringify(v) : v)}`).join(' | ')
        setSaveError(msg || t('materialCatalog.serverError', { status: res.status }))
        setSaving(false)
        return
      }
      const saved = await res.json()
      if (imageFile) {
        const fd = new FormData()
        fd.append('image', imageFile)
        await authFetch(`${API}/api/inventory/accessories/${saved.id}/`, { method: 'PATCH', body: fd })
      }
      setShowModal(false)
      fetchAll()
    } catch {
      setSaveError(t('materialCatalog.networkError'))
    }
    setSaving(false)
  }

  const remove = async (a) => {
    if (!window.confirm(t('accessories.confirmDelete', { name: a.name }))) return
    setDeleting(a.id)
    try { await authFetch(`${API}/api/inventory/accessories/${a.id}/`, { method: 'DELETE' }) } catch {}
    setDeleting(null)
    fetchAll()
  }

  const toggleType = (type) => set('compatible_cabinet_types',
    form.compatible_cabinet_types.includes(type)
      ? form.compatible_cabinet_types.filter(x => x !== type)
      : [...form.compatible_cabinet_types, type])
  const setLine = (i, k, v) => set('hardware_lines', form.hardware_lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const setMech = (i, k, v) => set('mechanism_table', form.mechanism_table.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const canSave = form.name.trim() && form.sku.trim() && !saving

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: DARK }}>{t('accessories.catalogTitle')}</h1>
          <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>{t('accessories.catalogDesc')}</div>
        </div>
        {!readOnly && (
          <button onClick={openAdd}
            style={{ padding: '10px 20px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
            {t('accessories.addAccessory')}
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>{t('materialCatalog.loading')}</div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🧺</div>
          <div style={{ fontWeight: 600, fontSize: 16 }}>{t('accessories.emptyTitle')}</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
          {items.map(a => (
            <AccessoryCard key={a.id} acc={a} t={t} dir={dir}
              onEdit={readOnly ? null : () => openEdit(a)}
              onDelete={() => remove(a)} deleting={deleting === a.id} />
          ))}
        </div>
      )}

      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div dir={dir} style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 64px rgba(0,0,0,0.25)' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 16 }}>
              {editing ? t('accessories.editTitle', { name: editing.name }) : t('accessories.addTitle')}
            </div>

            <Grid cols={2}>
              <Field label={t('accessories.fieldName')} value={form.name} onChange={v => set('name', v)} />
              <Field label={t('accessories.fieldSku')} value={form.sku} onChange={v => set('sku', v)} />
              <Field label={t('accessories.fieldBrand')} value={form.brand} onChange={v => set('brand', v)} />
              <Select label={t('accessories.fieldSupplier')} value={form.supplier} onChange={v => set('supplier', v)}
                options={[['', '—'], ...suppliers.map(s => [String(s.id), s.name])]} />
              <Select label={t('accessories.fieldCategory')} value={form.category}
                onChange={v => setForm(f => ({ ...f, category: v, compatible_cabinet_types: CATEGORY_CABINETS[v] || f.compatible_cabinet_types }))}
                options={CATEGORIES.map(c => [c, t(`accessories.category_${c}`)])} />
              <Field label={t('accessories.fieldSubtype')} value={form.subtype} onChange={v => set('subtype', v)} placeholder="stay_lift, half_moon ..." />
            </Grid>

            <Label>{t('accessories.fieldCabinetTypes')}</Label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {CABINET_TYPES.map(type => {
                const on = form.compatible_cabinet_types.includes(type)
                return (
                  <button key={type} type="button" onClick={() => toggleType(type)}
                    style={{ padding: '6px 10px', borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                      border: `1.5px solid ${on ? ACCENT : '#E0DAD4'}`, background: on ? ACCENT + '15' : '#fff', color: on ? ACCENT : '#666' }}>
                    {t(`accessories.cabinetType_${type}`)}
                  </button>
                )
              })}
            </div>

            <Label>{t('accessories.fieldSizeLimits')}</Label>
            <Grid cols={3}>
              {NUM_FIELDS.map(k => (
                <Field key={k} label={t(`accessories.field_${k}`)} type="number" value={form[k]} onChange={v => set(k, v)} placeholder="mm" />
              ))}
              <Field label={t('accessories.fieldFixedWidths')} value={form.fixed_widths} onChange={v => set('fixed_widths', v)} placeholder="150, 200, 300" />
            </Grid>
            <div style={{ fontSize: 10.5, color: '#aaa', margin: '-4px 0 12px' }}>{t('accessories.sizeHint')}</div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12, fontSize: 12, color: DARK }}>
              <Check label={t('accessories.fieldReplacesShelves')} checked={form.replaces_shelves} onChange={v => set('replaces_shelves', v)} />
              <Check label={t('accessories.fieldReplacesHinges')} checked={form.replaces_hinges} onChange={v => set('replaces_hinges', v)} />
              <Check label={t('accessories.fieldActive')} checked={form.is_active} onChange={v => set('is_active', v)} />
            </div>

            <Grid cols={2}>
              <Select label={t('accessories.fieldFrontSplit')} value={form.front_split} onChange={v => set('front_split', v)}
                options={[['none', t('accessories.frontSplit_none')], ['two_fronts', t('accessories.frontSplit_two_fronts')]]} />
              <Field label={t(form.category === 'pull_out_basket' ? 'accessories.fieldPricePerBasket' : 'accessories.fieldPrice')} type="number" value={form.price} onChange={v => set('price', v)} placeholder="0.00" />
            </Grid>

            <Label>{t('accessories.fieldHardwareLines')}</Label>
            {form.hardware_lines.map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <input value={line.name} onChange={e => setLine(i, 'name', e.target.value)} placeholder={t('accessories.hardwareNamePlaceholder')} style={{ ...inputStyle, flex: 1 }} />
                <input type="number" min={1} value={line.qty} onChange={e => setLine(i, 'qty', e.target.value)} style={{ ...inputStyle, width: 64 }} />
                <button type="button" onClick={() => set('hardware_lines', form.hardware_lines.filter((_, j) => j !== i))}
                  style={{ padding: '0 10px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 7, color: '#E74C3C', cursor: 'pointer' }}>✕</button>
              </div>
            ))}
            <button type="button" onClick={() => set('hardware_lines', [...form.hardware_lines, { name: '', qty: 1 }])}
              style={{ padding: '6px 10px', background: '#fff', border: `1.5px dashed ${ACCENT}`, color: ACCENT, borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>
              + {t('accessories.addHardwareLine')}
            </button>

            {form.category === 'lift_up' && (
              <>
                <Label>{t('accessories.mechTitle')}</Label>
                <div style={{ fontSize: 10.5, color: '#aaa', margin: '-2px 0 8px' }}>{t('accessories.mechHint')}</div>
                {form.mechanism_table.map((row, i) => (
                  <div key={i} style={{ border: '1.5px solid #F0EBE5', borderRadius: 8, padding: 8, marginBottom: 8 }}>
                    <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                      <input value={row.name} onChange={e => setMech(i, 'name', e.target.value)} placeholder={t('accessories.mechName')} style={{ ...inputStyle, flex: 2 }} />
                      <input value={row.sku} onChange={e => setMech(i, 'sku', e.target.value)} placeholder={t('accessories.fieldSku')} style={{ ...inputStyle, flex: 1 }} />
                      <button type="button" onClick={() => set('mechanism_table', form.mechanism_table.filter((_, j) => j !== i))}
                        style={{ padding: '0 10px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 7, color: '#E74C3C', cursor: 'pointer' }}>✕</button>
                    </div>
                    <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
                      {MECH_FIELDS.map(k => (
                        <input key={k} type="number" value={row[k]} onChange={e => setMech(i, k, e.target.value)}
                          placeholder={t(`accessories.mech_${k}`)} title={t(`accessories.mech_${k}`)} style={inputStyle} />
                      ))}
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => set('mechanism_table', [...form.mechanism_table, { ...EMPTY_MECH }])}
                  style={{ padding: '6px 10px', background: '#fff', border: `1.5px dashed ${ACCENT}`, color: ACCENT, borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>
                  + {t('accessories.mechAdd')}
                </button>
              </>
            )}

            <Label>{t('accessories.fieldImage')}</Label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              {(imageFile || editing?.image) && (
                <img alt="" src={imageFile ? URL.createObjectURL(imageFile) : forceHttps(editing.image)}
                  style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 6, border: '1px solid #E0DAD4' }} />
              )}
              <button type="button" onClick={() => fileRef.current?.click()}
                style={{ padding: '7px 12px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 12, cursor: 'pointer' }}>
                {t('accessories.chooseImage')}
              </button>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => setImageFile(e.target.files?.[0] || null)} />
            </div>

            {saveError && (
              <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 8, fontSize: 12, color: '#C0392B' }}>
                ⚠️ {saveError}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setShowModal(false)}
                style={{ flex: 1, padding: '11px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666', fontWeight: 600 }}>
                {t('materialCatalog.cancel')}
              </button>
              <button onClick={save} disabled={!canSave}
                style={{ flex: 2, padding: '11px', background: canSave ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: canSave ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>
                {saving ? t('materialCatalog.saving') : editing ? t('materialCatalog.saveChanges') : t('accessories.addAccessory')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function sizeSummary(a) {
  const w = (a.fixed_widths || []).length ? (a.fixed_widths || []).join('/')
    : (a.min_width || a.max_width) ? `${a.min_width ?? '…'}–${a.max_width ?? '…'}` : null
  const h = (a.min_height || a.max_height) ? `${a.min_height ?? '…'}–${a.max_height ?? '…'}` : null
  return [w && `W ${w}`, h && `H ${h}`].filter(Boolean).join(' · ')
}

function AccessoryCard({ acc, onEdit, onDelete, deleting, t, dir }) {
  const color = CATEGORY_COLORS[acc.category] || ACCENT
  const sizes = sizeSummary(acc)
  return (
    <div dir={dir} style={{ background: '#fff', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', opacity: acc.is_active ? 1 : 0.55 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
          {acc.image && <img alt="" src={forceHttps(acc.image)} style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />}
          <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{acc.name}</div>
        </div>
        <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: color, padding: '3px 8px', borderRadius: 4, whiteSpace: 'nowrap' }}>
          {t(`accessories.category_${acc.category}`)}
        </span>
      </div>
      <div style={{ fontSize: 11, color: '#888', marginBottom: 8 }}>{[acc.brand, acc.sku].filter(Boolean).join(' · ')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        <Chip accent label={acc.price != null ? `${parseFloat(acc.price).toFixed(2)} JD` : t('accessories.noPrice')} />
        {(acc.compatible_cabinet_types || []).map(type => <Chip key={type} label={t(`accessories.cabinetType_${type}`)} />)}
        {sizes && <Chip label={sizes} />}
        {!acc.is_active && <Chip label={t('accessories.inactive')} />}
      </div>
      {onEdit && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onEdit}
            style={{ flex: 1, padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#555' }}>
            {t('materialCatalog.edit')}
          </button>
          <button onClick={onDelete} disabled={deleting}
            style={{ padding: '7px 12px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#E74C3C' }}>
            {deleting ? t('materialCatalog.deleting') : t('materialCatalog.delete')}
          </button>
        </div>
      )}
    </div>
  )
}

function Grid({ cols, children }) {
  return <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10, marginBottom: 12 }}>{children}</div>
}

function Label({ children }) {
  return <div style={{ fontSize: 11, color: '#666', marginBottom: 6, fontWeight: 600, textTransform: 'uppercase' }}>{children}</div>
}

function Field({ label, value, onChange, placeholder, type = 'text' }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{label.toUpperCase()}</div>
      <input type={type} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />
    </div>
  )
}

function Select({ label, value, onChange, options }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{label.toUpperCase()}</div>
      <select value={value ?? ''} onChange={e => onChange(e.target.value)} style={inputStyle}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )
}

function Check({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function Chip({ label, accent }) {
  return (
    <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 4, background: accent ? ACCENT + '18' : '#F0EBE5', color: accent ? ACCENT : '#666' }}>
      {label}
    </span>
  )
}

const inputStyle = {
  width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7,
  fontSize: 12, outline: 'none', boxSizing: 'border-box', color: DARK, background: '#fff',
}
