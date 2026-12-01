import React, { useState, useEffect, useRef } from 'react'
import Logo from '../components/Logo'
import { useNavigate } from 'react-router-dom'
import { authFetch, isReadOnly } from '../api/auth'
import { useTranslation } from '../i18n/LanguageContext'
import AccessoryCatalogTab from './AccessoryCatalogTab'
import { CORE_DENSITY } from '../features/kitchen_planner/accessories'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const TYPE_KEYS = { front: 'materialCatalog.typeFront', worktop: 'materialCatalog.typeWorktop', carcass: 'materialCatalog.typeCarcass', back: 'materialCatalog.typeBack', glass: 'materialCatalog.typeGlass', glass_door: 'materialCatalog.typeGlassDoor' }
const TYPE_COLORS = { front: '#C8902A', worktop: '#2A7AC8', carcass: '#2A8A4A', back: '#7A5A3A', glass: '#4A9AB0', glass_door: '#5A6A80' }
// Back panels (HDF) and glass are never rendered with a texture, so they need no
// photo; glass isn't a board, so it has no core material either.
const needsPhoto = (form) => !['back', 'glass', 'glass_door'].includes(form.material_type)
const needsCore = (form) => !['glass', 'glass_door'].includes(form.material_type)
const FINISH_OPTIONS = ['matt', 'gloss', 'wood', 'metal', 'other']
const FINISH_KEYS = {
  matt: 'materialCatalog.finishMatt', gloss: 'materialCatalog.finishGloss', wood: 'materialCatalog.finishWood',
  metal: 'materialCatalog.finishMetal', other: 'materialCatalog.finishOther',
}
// Must match BUILTIN_CORE_MATERIALS in woodcalc_backend/inventory/models.py; each company's
// own extra core materials come from /api/inventory/core-materials/ and are stored by name.
const CORE_MATERIAL_OPTIONS = ['particleboard', 'mdf', 'hdf', 'plywood', 'solid_wood', 'compact', 'quartz', 'natural_stone', 'porcelain']
const CORE_MATERIAL_KEYS = {
  particleboard: 'materialCatalog.coreParticleboard', mdf: 'materialCatalog.coreMdf', hdf: 'materialCatalog.coreHdf',
  plywood: 'materialCatalog.corePlywood', solid_wood: 'materialCatalog.coreSolidWood', compact: 'materialCatalog.coreCompact',
  quartz: 'materialCatalog.coreQuartz', natural_stone: 'materialCatalog.coreNaturalStone', porcelain: 'materialCatalog.corePorcelain',
}

const PRICE_UNIT_KEYS = {
  board: 'materialCatalog.priceUnitBoard', lm: 'materialCatalog.priceUnitLm', m2: 'materialCatalog.priceUnitM2',
}
const PRICE_UNIT_SHORT = { board: '/board', lm: '/m', m2: '/m²' }

const EMPTY_FORM = {
  name: '', sku: '', material_type: 'front', finish: 'matt', core_material: '',
  supplier: '', fallback_hex: '#C8902A',
  board_width: 2440, board_height: 1220, board_thickness: 18, has_grain: false,
  price_per_board: '', price_unit: 'board', waste_pct: '', density_kg_m3: '', roughness: 0.4, metalness: 0.0,
  texture_physical_width_mm: 600, texture_physical_height_mm: 600,
}

const EMPTY_SUPPLIER = { name: '', contact_name: '', phone: '', email: '', address: '' }

const EMPTY_DRAWER_SYSTEM = {
  name: '', brand: '', box_construction: 'metal_sided',
  price_per_set: '', price_per_set_m: '', price_per_set_c: '',
  back_width_deduction: '', back_height_m: '', back_height_c: '', back_thickness: '',
  // Defaults: the bottom formula used before these were editable.
  bottom_width_deduction: '25', bottom_depth_deduction: '80', bottom_thickness: '8',
  runner_side_clearance: '12.5',
  runner_hole_front: '37', runner_hole_pitch: '128', runner_line: '30',
}
const DS_RUNNER_FIELDS = ['runner_side_clearance', 'runner_hole_front', 'runner_hole_pitch', 'runner_line']
// Metal-sided systems' shop-cut bottom (mm): inner width / depth less these, this thick.
const DS_BOTTOM_FIELDS = ['bottom_width_deduction', 'bottom_depth_deduction', 'bottom_thickness']
// Metal-sided systems' wooden back sizes (mm); blank = no back is cut.
const DS_BACK_FIELDS = ['back_width_deduction', 'back_height_m', 'back_height_c', 'back_thickness']

function forceHttps(url) {
  if (!url) return url
  return url.replace(/^http:\/\//i, 'https://')
}

export default function MaterialCatalog() {
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const readOnly = isReadOnly()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  const [textures, setTextures] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null) // null = add, object = edit
  const [form, setForm] = useState(EMPTY_FORM)
  const [imageFile, setImageFile] = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleting, setDeleting] = useState(null)
  const [showSupplierModal, setShowSupplierModal] = useState(false)
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER)
  const [savingSupplier, setSavingSupplier] = useState(false)
  const [coreMaterials, setCoreMaterials] = useState([])
  const [showCoreInput, setShowCoreInput] = useState(false)
  const [newCoreName, setNewCoreName] = useState('')
  const [savingCore, setSavingCore] = useState(false)
  const fileRef = useRef()

  // Drawer Systems tab -- hardware catalog (LEGRABOX/TANDEMBOX/etc.) with the
  // per-size runner prices the Proposal tab's BOM pricing actually reads, edited
  // here (the real company catalog) rather than as a disconnected local override.
  const [activeTab, setActiveTab] = useState('materials')
  const [drawerSystems, setDrawerSystems] = useState([])
  const [showDsModal, setShowDsModal] = useState(false)
  const [editingDs, setEditingDs] = useState(null) // null = add, object = edit
  const [dsForm, setDsForm] = useState(EMPTY_DRAWER_SYSTEM)
  const [savingDs, setSavingDs] = useState(false)
  const [dsSaveError, setDsSaveError] = useState('')
  const [deletingDs, setDeletingDs] = useState(null)

  const fetchAll = async () => {
    setLoading(true)
    try {
      const [tRes, sRes, dRes] = await Promise.all([
        authFetch(API + '/api/inventory/materials/'),
        authFetch(API + '/api/inventory/suppliers/'),
        authFetch(API + '/api/inventory/drawer-systems/'),
      ])
      const tData = await tRes.json()
      const sData = await sRes.json()
      const dData = await dRes.json()
      setTextures(Array.isArray(tData) ? tData : (tData.results || []))
      setSuppliers(Array.isArray(sData) ? sData : (sData.results || []))
      setDrawerSystems(Array.isArray(dData) ? dData : (dData.results || []))
    } catch {}
    try {
      const cRes = await authFetch(API + '/api/inventory/core-materials/')
      if (cRes.ok) {
        const cData = await cRes.json()
        setCoreMaterials(Array.isArray(cData) ? cData : (cData.results || []))
      }
    } catch {}
    setLoading(false)
  }

  const addCoreMaterial = async () => {
    const name = newCoreName.trim()
    if (!name) return
    setSavingCore(true)
    try {
      const res = await authFetch(API + '/api/inventory/core-materials/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (res.ok) {
        const created = await res.json()
        setCoreMaterials(prev => prev.some(c => c.id === created.id) ? prev : [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
        setForm(f => ({ ...f, core_material: created.name }))
        setNewCoreName('')
        setShowCoreInput(false)
      }
    } catch {}
    setSavingCore(false)
  }

  useEffect(() => { fetchAll() }, [])

  const openAddDs = () => {
    setEditingDs(null)
    setDsForm(EMPTY_DRAWER_SYSTEM)
    setDsSaveError('')
    setShowDsModal(true)
  }

  const openEditDs = (sys) => {
    setEditingDs(sys)
    setDsForm({
      name: sys.name || '',
      brand: sys.brand || '',
      box_construction: sys.box_construction || 'metal_sided',
      price_per_set: sys.price_per_set ?? '',
      price_per_set_m: sys.price_per_set_m ?? '',
      price_per_set_c: sys.price_per_set_c ?? '',
      ...Object.fromEntries(DS_BACK_FIELDS.map(k => [k, sys[k] ?? ''])),
      ...Object.fromEntries(DS_BOTTOM_FIELDS.map(k => [k, sys[k] ?? EMPTY_DRAWER_SYSTEM[k]])),
      ...Object.fromEntries(DS_RUNNER_FIELDS.map(k => [k, sys[k] ?? EMPTY_DRAWER_SYSTEM[k]])),
    })
    setDsSaveError('')
    setShowDsModal(true)
  }

  const saveDs = async () => {
    if (!dsForm.name.trim()) return
    setSavingDs(true)
    setDsSaveError('')
    try {
      const body = {
        ...dsForm,
        price_per_set: dsForm.price_per_set === '' ? null : dsForm.price_per_set,
        price_per_set_m: dsForm.price_per_set_m === '' ? null : dsForm.price_per_set_m,
        price_per_set_c: dsForm.price_per_set_c === '' ? null : dsForm.price_per_set_c,
        ...Object.fromEntries(DS_BACK_FIELDS.map(k => [k, dsForm[k] === '' ? null : dsForm[k]])),
        // Blank falls back to the default formula.
        ...Object.fromEntries(DS_BOTTOM_FIELDS.map(k => [k, dsForm[k] === '' ? EMPTY_DRAWER_SYSTEM[k] : dsForm[k]])),
        ...Object.fromEntries(DS_RUNNER_FIELDS.map(k => [k, dsForm[k] === '' ? EMPTY_DRAWER_SYSTEM[k] : dsForm[k]])),
      }
      // Name is locked once created (see dsForm's name field below) -- cabinets
      // reference a drawer system by its name string, so renaming one here would
      // silently orphan every cabinet already using it.
      if (editingDs) delete body.name
      const url = editingDs ? API + `/api/inventory/drawer-systems/${editingDs.id}/` : API + '/api/inventory/drawer-systems/'
      const res = await authFetch(url, { method: editingDs ? 'PATCH' : 'POST', body: JSON.stringify(body) })
      if (res.ok) {
        setShowDsModal(false)
        fetchAll()
      } else {
        const errData = await res.json().catch(() => ({}))
        const msg = Object.entries(errData).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' | ')
        setDsSaveError(msg || t('materialCatalog.serverError', { status: res.status }))
      }
    } catch {
      setDsSaveError(t('materialCatalog.networkError'))
    }
    setSavingDs(false)
  }

  const deleteDs = async (id) => {
    if (!window.confirm(t('materialCatalog.confirmDeleteDrawerSystem'))) return
    setDeletingDs(id)
    try {
      await authFetch(API + `/api/inventory/drawer-systems/${id}/`, { method: 'DELETE' })
      fetchAll()
    } catch {}
    setDeletingDs(null)
  }

  const openAdd = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setImageFile(null)
    setImagePreview(null)
    setSaveError('')
    setShowCoreInput(false)
    setNewCoreName('')
    setShowModal(true)
  }

  const openEdit = (tex) => {
    setEditing(tex)
    setForm({
      name: tex.name || '',
      sku: tex.sku || '',
      material_type: tex.material_type || 'front',
      finish: tex.finish || 'matt',
      core_material: tex.core_material || '',
      supplier: tex.supplier || '',
      fallback_hex: tex.fallback_hex || '#C8902A',
      board_width: tex.board_width || 2440,
      board_height: tex.board_height || 1220,
      board_thickness: tex.board_thickness || 18,
      has_grain: !!tex.has_grain,
      price_per_board: tex.price_per_board || '',
      price_unit: tex.price_unit || 'board',
      waste_pct: tex.waste_pct ?? '',
      density_kg_m3: tex.density_kg_m3 ?? '',
      roughness: tex.roughness ?? 0.4,
      metalness: tex.metalness ?? 0.0,
      texture_physical_width_mm: tex.texture_physical_width_mm || 600,
      texture_physical_height_mm: tex.texture_physical_height_mm || 600,
    })
    setImageFile(null)
    setImagePreview(forceHttps(tex.texture_image))
    setSaveError('')
    setShowModal(true)
  }

  const handleImage = (e) => {
    const file = e.target.files[0]
    if (!file) return
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  const save = async () => {
    if (!form.name.trim()) return
    if (!form.core_material && needsCore(form)) return
    if (!editing && !imageFile && needsPhoto(form)) return
    setSaving(true)
    setSaveError('')
    try {
      const fd = new FormData()
      Object.entries(form).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) fd.append(k, v)
      })
      if (imageFile) fd.append('texture_image', imageFile)
      // Glass has no board core -- send it blank so the backend's particleboard default doesn't apply.
      if (!needsCore(form)) fd.set('core_material', '')
      fd.set('waste_pct', form.waste_pct === null || form.waste_pct === undefined ? '' : form.waste_pct)
      fd.set('density_kg_m3', form.density_kg_m3 === null || form.density_kg_m3 === undefined ? '' : form.density_kg_m3)

      const url = editing
        ? API + `/api/inventory/materials/${editing.id}/`
        : API + '/api/inventory/materials/'
      const method = editing ? 'PATCH' : 'POST'

      // Use bare fetch for FormData — authFetch injects Content-Type: application/json
      // which breaks multipart uploads. Only the Authorization header is needed here.
      const res = await fetch(url, {
        method,
        headers: { 'Authorization': 'Bearer ' + localStorage.getItem('access_token') },
        body: fd,
      })
      if (res.ok) {
        setShowModal(false)
        fetchAll()
      } else {
        const errData = await res.json().catch(() => ({}))
        const msg = Object.entries(errData)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
          .join(' | ')
        setSaveError(msg || t('materialCatalog.serverError', { status: res.status }))
      }
    } catch (e) {
      setSaveError(t('materialCatalog.networkError'))
    }
    setSaving(false)
  }

  const deleteMaterial = async (id) => {
    if (!window.confirm(t('materialCatalog.confirmDelete'))) return
    setDeleting(id)
    try {
      await authFetch(API + `/api/inventory/materials/${id}/`, { method: 'DELETE' })
      fetchAll()
    } catch {}
    setDeleting(null)
  }

  const openSupplierModal = () => {
    setSupplierForm(EMPTY_SUPPLIER)
    setShowSupplierModal(true)
  }

  const saveSupplier = async () => {
    if (!supplierForm.name.trim()) return
    setSavingSupplier(true)
    try {
      const res = await authFetch(API + '/api/inventory/suppliers/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supplierForm),
      })
      if (res.ok) {
        const newSupplier = await res.json()
        setSuppliers(prev => [...prev, newSupplier])
        setForm(f => ({ ...f, supplier: newSupplier.id }))
        setShowSupplierModal(false)
      }
    } catch {}
    setSavingSupplier(false)
  }

  const filtered = textures.filter(t => {
    const matchType = filter === 'all' || t.material_type === filter
    const matchSearch = !search ||
      t.name?.toLowerCase().includes(search.toLowerCase()) ||
      t.sku?.toLowerCase().includes(search.toLowerCase()) ||
      t.supplier_name?.toLowerCase().includes(search.toLowerCase())
    return matchType && matchSearch
  })

  return (
    <div dir={dir} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>

      {/* Top bar */}
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#555', fontSize: 12 }}>|</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{t('materialCatalog.title')}</span>
        </div>
        <button onClick={() => navigate('/dashboard')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {dir === 'rtl' ? '→' : '←'} {t('common.dashboard')}
        </button>
      </div>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>

        {/* Tab switcher */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20 }}>
          {[['materials', t('materialCatalog.title')], ['drawerSystems', t('materialCatalog.tabDrawerSystems')], ['accessories', t('accessories.catalogTitle')]].map(([val, label]) => (
            <button key={val} onClick={() => setActiveTab(val)}
              style={{ padding: '9px 18px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                background: activeTab === val ? DARK : '#fff',
                color: activeTab === val ? '#fff' : '#666',
                boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'materials' && <>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: DARK }}>{t('materialCatalog.title')}</h1>
              <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>
                {textures.length === 1
                  ? t('materialCatalog.materialCount')
                  : t('materialCatalog.materialCountPlural', { count: textures.length })}
              </div>
            </div>
            {!readOnly && (
              <button onClick={openAdd}
                style={{ padding: '10px 20px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                {t('materialCatalog.addMaterial')}
              </button>
            )}
          </div>

          {/* Filters + Search */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 4 }}>
              {[['all', t('materialCatalog.filterAll')], ['front', t('materialCatalog.filterFront')], ['worktop', t('materialCatalog.filterWorktop')], ['carcass', t('materialCatalog.filterCarcass')], ['back', t('materialCatalog.filterBack')], ['glass', t('materialCatalog.filterGlass')], ['glass_door', t('materialCatalog.filterGlassDoor')]].map(([val, label]) => (
                <button key={val} onClick={() => setFilter(val)}
                  style={{ padding: '7px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                    background: filter === val ? ACCENT : '#fff',
                    color: filter === val ? '#fff' : '#666',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
                  {label}
                </button>
              ))}
            </div>
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder={t('materialCatalog.searchPlaceholder')}
              style={{ flex: 1, minWidth: 200, padding: '8px 14px', border: '1.5px solid #E0DAD4', borderRadius: 8, fontSize: 13, outline: 'none', background: '#fff' }} />
          </div>

          {/* Grid */}
          {loading ? (
            <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>{t('materialCatalog.loading')}</div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>🪵</div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{t('materialCatalog.emptyTitle')}</div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{t('materialCatalog.emptyDesc')}</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
              {filtered.map(tex => (
                <MaterialCard
                  key={tex.id} texture={tex}
                  onEdit={readOnly ? null : () => openEdit(tex)}
                  onDelete={() => deleteMaterial(tex.id)}
                  deleting={deleting === tex.id}
                  t={t} dir={dir}
                />
              ))}
            </div>
          )}
        </>}

        {activeTab === 'accessories' && <AccessoryCatalogTab dir={dir} />}

        {activeTab === 'drawerSystems' && <>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: DARK }}>{t('materialCatalog.tabDrawerSystems')}</h1>
              <div style={{ color: '#888', fontSize: 13, marginTop: 2 }}>
                {drawerSystems.length === 1
                  ? t('materialCatalog.drawerSystemCount')
                  : t('materialCatalog.drawerSystemCountPlural', { count: drawerSystems.length })}
              </div>
            </div>
            {!readOnly && (
              <button onClick={openAddDs}
                style={{ padding: '10px 20px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                {t('materialCatalog.addDrawerSystem')}
              </button>
            )}
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>{t('materialCatalog.loading')}</div>
          ) : drawerSystems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 60, color: '#bbb' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>🗄️</div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{t('materialCatalog.emptyDrawerSystemsTitle')}</div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{t('materialCatalog.emptyDrawerSystemsDesc')}</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
              {drawerSystems.map(sys => (
                <DrawerSystemCard
                  key={sys.id} sys={sys}
                  onEdit={readOnly ? null : () => openEditDs(sys)}
                  onDelete={() => deleteDs(sys.id)}
                  deleting={deletingDs === sys.id}
                  t={t} dir={dir}
                />
              ))}
            </div>
          )}
        </>}
      </div>

      {/* Supplier Modal */}
      {showSupplierModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 440, boxShadow: '0 24px 64px rgba(0,0,0,0.3)' }}>

            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 4 }}>{t('materialCatalog.addSupplierTitle')}</div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 20 }}>{t('materialCatalog.addSupplierDesc')}</div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Field label={t('materialCatalog.supplierNameLabel')} value={supplierForm.name} onChange={v => setSupplierForm(f => ({ ...f, name: v }))} placeholder={t('materialCatalog.supplierNamePlaceholder')} />
              <Field label={t('materialCatalog.contactNameLabel')} value={supplierForm.contact_name} onChange={v => setSupplierForm(f => ({ ...f, contact_name: v }))} placeholder={t('materialCatalog.contactNamePlaceholder')} />
              <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label={t('materialCatalog.phoneLabel')} value={supplierForm.phone} onChange={v => setSupplierForm(f => ({ ...f, phone: v }))} placeholder={t('materialCatalog.phonePlaceholder')} />
                <Field label={t('materialCatalog.emailLabel')} value={supplierForm.email} onChange={v => setSupplierForm(f => ({ ...f, email: v }))} placeholder={t('materialCatalog.emailPlaceholder')} />
              </div>
              <Field label={t('materialCatalog.addressLabel')} value={supplierForm.address} onChange={v => setSupplierForm(f => ({ ...f, address: v }))} placeholder={t('materialCatalog.addressPlaceholder')} />
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 24 }}>
              <button onClick={() => setShowSupplierModal(false)}
                style={{ flex: 1, padding: '11px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666', fontWeight: 600 }}>
                {t('materialCatalog.cancel')}
              </button>
              <button onClick={saveSupplier} disabled={savingSupplier || !supplierForm.name.trim()}
                style={{ flex: 2, padding: '11px', background: supplierForm.name.trim() ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                {savingSupplier ? t('materialCatalog.saving') : t('materialCatalog.createSupplier')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Material Modal */}
      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 64px rgba(0,0,0,0.25)' }}>

            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 4 }}>
              {editing ? t('materialCatalog.editMaterial') : t('materialCatalog.addMaterialTitle')}
            </div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 20 }}>
              {editing ? t('materialCatalog.editingLabel', { name: editing.name }) : t('materialCatalog.fillDetails')}
            </div>

            {/* Image upload */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, color: '#666', marginBottom: 6, fontWeight: 600 }}>{t('materialCatalog.texturePhoto')} {!editing && '*'}</div>
              <div
                onClick={() => fileRef.current.click()}
                style={{ width: '100%', height: 160, borderRadius: 10, border: '2px dashed #E0DAD4', cursor: 'pointer', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#FAFAFA', position: 'relative' }}>
                {imagePreview ? (
                  <img src={imagePreview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ textAlign: 'center', color: '#bbb' }}>
                    <div style={{ fontSize: 32, marginBottom: 6 }}>📷</div>
                    <div style={{ fontSize: 12 }}>{t('materialCatalog.clickToUpload')}</div>
                  </div>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImage} />
              {imageFile && <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>{imageFile.name}</div>}
            </div>

            {/* Row: Name + Code */}
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.materialNameLabel')} value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} placeholder={t('materialCatalog.materialNamePlaceholder')} />
              <Field label={t('materialCatalog.skuLabel')} value={form.sku} onChange={v => setForm(f => ({ ...f, sku: v }))} placeholder={t('materialCatalog.skuPlaceholder')} />
            </div>

            {/* Row: Type + Finish */}
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.typeLabel')}</div>
                <select value={form.material_type} onChange={e => {
                  const type = e.target.value
                  setForm(f => type === 'back' && !editing
                    ? { ...f, material_type: type, core_material: f.core_material || 'hdf', board_thickness: f.board_thickness === 18 ? 3 : f.board_thickness }
                    : type === 'glass' && !editing
                      ? { ...f, material_type: type, core_material: '', board_thickness: f.board_thickness === 18 ? 8 : f.board_thickness, price_unit: 'm2' }
                    : type === 'glass_door' && !editing
                      ? { ...f, material_type: type, core_material: '', price_unit: 'm2' }
                      : { ...f, material_type: type })
                }}
                  style={selectStyle}>
                  <option value="front">{t('materialCatalog.typeFront')}</option>
                  <option value="worktop">{t('materialCatalog.typeWorktop')}</option>
                  <option value="carcass">{t('materialCatalog.typeCarcass')}</option>
                  <option value="back">{t('materialCatalog.typeBack')}</option>
                  <option value="glass">{t('materialCatalog.typeGlass')}</option>
                  <option value="glass_door">{t('materialCatalog.typeGlassDoor')}</option>
                </select>
              </div>
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.finishLabel')}</div>
                <select value={form.finish} onChange={e => setForm(f => ({ ...f, finish: e.target.value }))}
                  style={selectStyle}>
                  {FINISH_OPTIONS.map(o => <option key={o} value={o}>{t(FINISH_KEYS[o])}</option>)}
                </select>
              </div>
            </div>

            {/* Core material -- drives which board price rate (particleboard/plywood/MDF/...)
                this material is priced at in proposals, so it has no default: the person
                cataloging the board must pick it explicitly. */}
            {needsCore(form) && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.coreMaterialLabel')}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={form.core_material} onChange={e => setForm(f => ({ ...f, core_material: e.target.value }))}
                  style={{ ...selectStyle, flex: 1, borderColor: form.core_material ? '#E0DAD4' : '#E7A8A8' }}>
                  <option value="" disabled>{t('materialCatalog.coreMaterialPlaceholder')}</option>
                  {CORE_MATERIAL_OPTIONS.map(o => <option key={o} value={o}>{t(CORE_MATERIAL_KEYS[o])}</option>)}
                  {coreMaterials.length > 0 && (
                    <optgroup label={t('materialCatalog.coreCustomGroup')}>
                      {coreMaterials.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                    </optgroup>
                  )}
                  {form.core_material && !CORE_MATERIAL_OPTIONS.includes(form.core_material) && !coreMaterials.some(c => c.name === form.core_material) && (
                    <option value={form.core_material}>{form.core_material}</option>
                  )}
                </select>
                {!readOnly && (
                  <button type="button" onClick={() => setShowCoreInput(s => !s)} title={t('materialCatalog.addCoreMaterial')}
                    style={{ flexShrink: 0, width: 38, height: 38, background: ACCENT + '18', border: `1.5px solid ${ACCENT}55`, borderRadius: 7, cursor: 'pointer', fontSize: 18, color: ACCENT, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    +
                  </button>
                )}
              </div>
              {showCoreInput && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input value={newCoreName} onChange={e => setNewCoreName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCoreMaterial() } }}
                    placeholder={t('materialCatalog.newCoreMaterialPlaceholder')} maxLength={60} autoFocus
                    style={{ ...inputStyle, flex: 1 }} />
                  <button type="button" onClick={addCoreMaterial} disabled={savingCore || !newCoreName.trim()}
                    style={{ flexShrink: 0, padding: '0 14px', background: newCoreName.trim() ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 7, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                    {t('materialCatalog.coreAdd')}
                  </button>
                </div>
              )}
            </div>
            )}

            {/* Supplier */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.supplierLabel')}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={form.supplier} onChange={e => setForm(f => ({ ...f, supplier: e.target.value }))}
                  style={{ ...selectStyle, flex: 1 }}>
                  <option value="">{t('materialCatalog.noSupplier')}</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button onClick={openSupplierModal} title={t('materialCatalog.addNewSupplier')}
                  style={{ flexShrink: 0, width: 38, height: 38, background: ACCENT + '18', border: `1.5px solid ${ACCENT}55`, borderRadius: 7, cursor: 'pointer', fontSize: 18, color: ACCENT, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  +
                </button>
              </div>
              {suppliers.length === 0 && (
                <div style={{ fontSize: 11, color: '#aaa', marginTop: 4 }}>{t('materialCatalog.noSuppliersYet')}</div>
              )}
            </div>

            {/* Board dimensions */}
            <div style={{ fontSize: 11, color: '#666', marginBottom: 6, fontWeight: 600 }}>{t('materialCatalog.boardSize')}</div>
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.widthLabel')} value={form.board_width} type="number" onChange={v => setForm(f => ({ ...f, board_width: v }))} placeholder="2440" />
              <Field label={t('materialCatalog.heightLabel')} value={form.board_height} type="number" onChange={v => setForm(f => ({ ...f, board_height: v }))} placeholder="1220" />
              <Field label={t('materialCatalog.thicknessLabel')} value={form.board_thickness} type="number" onChange={v => setForm(f => ({ ...f, board_thickness: v }))} placeholder="18" />
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={form.has_grain} onChange={e => setForm(f => ({ ...f, has_grain: e.target.checked }))} style={{ marginTop: 2 }} />
              <span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{t('materialCatalog.hasGrainLabel')}</span>
                <span style={{ display: 'block', fontSize: 11, color: '#888' }}>{t('materialCatalog.hasGrainHint')}</span>
              </span>
            </label>

            {/* Texture photo physical size */}
            <div style={{ fontSize: 11, color: '#666', marginBottom: 6, fontWeight: 600 }}>{t('materialCatalog.texturePhotoSize')} <span style={{ color: '#bbb', fontWeight: 400 }}>{t('materialCatalog.texturePhotoSizeHint')}</span></div>
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.photoWidthLabel')} value={form.texture_physical_width_mm} type="number" onChange={v => setForm(f => ({ ...f, texture_physical_width_mm: v }))} placeholder="600" />
              <Field label={t('materialCatalog.photoHeightLabel')} value={form.texture_physical_height_mm} type="number" onChange={v => setForm(f => ({ ...f, texture_physical_height_mm: v }))} placeholder="600" />
            </div>

            {/* Price + what it's quoted per (countertop suppliers often price per running meter) */}
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.priceLabel')} value={form.price_per_board} type="number" onChange={v => setForm(f => ({ ...f, price_per_board: v }))} placeholder="0.00" />
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.priceUnitLabel')}</div>
                <select value={form.price_unit} onChange={e => setForm(f => ({ ...f, price_unit: e.target.value }))} style={{ ...selectStyle, width: '100%' }}>
                  {Object.entries(PRICE_UNIT_KEYS).map(([k, key]) => <option key={k} value={k}>{t(key)}</option>)}
                </select>
              </div>
            </div>

            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.wastePctLabel')} value={form.waste_pct} type="number" onChange={v => setForm(f => ({ ...f, waste_pct: v }))} placeholder={t('materialCatalog.wastePctPlaceholder')} />
              <div style={{ fontSize: 11, color: '#999', alignSelf: 'end', paddingBottom: 8 }}>{t('materialCatalog.wastePctHint')}</div>
            </div>

            {form.material_type === 'front' && (
              <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                <Field label={t('accessories.densityLabel')} value={form.density_kg_m3} type="number" onChange={v => setForm(f => ({ ...f, density_kg_m3: v }))}
                  placeholder={String(CORE_DENSITY[form.core_material] || 700)} />
                <div style={{ fontSize: 11, color: '#999', alignSelf: 'end', paddingBottom: 8 }}>{t('accessories.densityHint')}</div>
              </div>
            )}

            {/* Fallback color */}
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.fallbackColorLabel')}</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="color" value={form.fallback_hex} onChange={e => setForm(f => ({ ...f, fallback_hex: e.target.value }))}
                    style={{ width: 36, height: 36, border: '1.5px solid #E0DAD4', borderRadius: 6, cursor: 'pointer', padding: 2 }} />
                  <input value={form.fallback_hex} onChange={e => setForm(f => ({ ...f, fallback_hex: e.target.value }))}
                    style={{ ...inputStyle, flex: 1 }} placeholder="#C8902A" />
                </div>
              </div>
            </div>

            {/* Roughness + Metalness */}
            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.roughnessLabel')} <span style={{ color: '#bbb' }}>{t('materialCatalog.roughnessHint')}</span></div>
                <input type="range" min="0" max="1" step="0.05" value={form.roughness}
                  onChange={e => setForm(f => ({ ...f, roughness: parseFloat(e.target.value) }))}
                  style={{ width: '100%' }} />
                <div style={{ fontSize: 11, color: '#888', textAlign: 'end' }}>{form.roughness}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.metalnessLabel')} <span style={{ color: '#bbb' }}>{t('materialCatalog.metalnessHint')}</span></div>
                <input type="range" min="0" max="1" step="0.05" value={form.metalness}
                  onChange={e => setForm(f => ({ ...f, metalness: parseFloat(e.target.value) }))}
                  style={{ width: '100%' }} />
                <div style={{ fontSize: 11, color: '#888', textAlign: 'end' }}>{form.metalness}</div>
              </div>
            </div>

            {/* Error */}
            {saveError && (
              <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 8, fontSize: 12, color: '#C0392B' }}>
                ⚠️ {saveError}
              </div>
            )}

            {/* Buttons */}
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setShowModal(false)}
                style={{ flex: 1, padding: '11px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666', fontWeight: 600 }}>
                {t('materialCatalog.cancel')}
              </button>
              <button onClick={save}
                disabled={saving || !form.name.trim() || (!form.core_material && needsCore(form)) || (!editing && !imageFile && needsPhoto(form))}
                style={{ flex: 2, padding: '11px', background: (form.name.trim() && (form.core_material || !needsCore(form)) && (editing || imageFile || !needsPhoto(form))) ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                {saving ? t('materialCatalog.saving') : editing ? t('materialCatalog.saveChanges') : t('materialCatalog.addMaterial')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer System Modal */}
      {showDsModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 440, boxShadow: '0 24px 64px rgba(0,0,0,0.25)' }}>

            <div style={{ fontSize: 18, fontWeight: 800, color: DARK, marginBottom: 4 }}>
              {editingDs ? t('materialCatalog.editDrawerSystemTitle') : t('materialCatalog.addDrawerSystemTitle')}
            </div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 20 }}>
              {editingDs ? t('materialCatalog.editingLabel', { name: editingDs.name }) : t('materialCatalog.fillDetails')}
            </div>

            <div style={{ marginBottom: 12 }}>
              <Field label={t('materialCatalog.drawerSystemNameLabel')} value={dsForm.name}
                onChange={v => setDsForm(f => ({ ...f, name: v }))}
                placeholder={t('materialCatalog.drawerSystemNamePlaceholder')}
                disabled={!!editingDs} />
              {editingDs && <div style={{ fontSize: 10.5, color: '#aaa', marginTop: 4 }}>{t('materialCatalog.drawerSystemNameLocked')}</div>}
            </div>

            <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <Field label={t('materialCatalog.drawerSystemBrandLabel')} value={dsForm.brand}
                onChange={v => setDsForm(f => ({ ...f, brand: v }))}
                placeholder={t('materialCatalog.drawerSystemBrandPlaceholder')} />
              <div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{t('materialCatalog.drawerSystemBoxTypeLabel')}</div>
                <select value={dsForm.box_construction} onChange={e => setDsForm(f => ({ ...f, box_construction: e.target.value }))}
                  style={selectStyle}>
                  <option value="metal_sided">{t('materialCatalog.drawerSystemMetalSided')}</option>
                  <option value="wood_box">{t('materialCatalog.drawerSystemWoodBox')}</option>
                </select>
              </div>
            </div>

            {dsForm.box_construction === 'metal_sided' && (
              <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                <Field label={t('materialCatalog.drawerSystemPriceMLabel')} value={dsForm.price_per_set_m} type="number"
                  onChange={v => setDsForm(f => ({ ...f, price_per_set_m: v }))} placeholder="0.00" />
                <Field label={t('materialCatalog.drawerSystemPriceCLabel')} value={dsForm.price_per_set_c} type="number"
                  onChange={v => setDsForm(f => ({ ...f, price_per_set_c: v }))} placeholder="0.00" />
              </div>
            )}

            {dsForm.box_construction === 'metal_sided' && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#666', marginBottom: 6 }}>{t('materialCatalog.drawerSystemBackTitle')}</div>
                <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
                  {DS_BACK_FIELDS.map(k => (
                    <Field key={k} label={t(`materialCatalog.drawerSystem_${k}`)} value={dsForm[k]} type="number"
                      onChange={v => setDsForm(f => ({ ...f, [k]: v }))} placeholder="mm" />
                  ))}
                </div>
                <div style={{ fontSize: 10.5, color: '#aaa', marginTop: 4 }}>{t('materialCatalog.drawerSystemBackHint')}</div>
              </div>
            )}

            {dsForm.box_construction === 'metal_sided' && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#666', marginBottom: 6 }}>{t('materialCatalog.drawerSystemBottomTitle')}</div>
                <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  {DS_BOTTOM_FIELDS.map(k => (
                    <Field key={k} label={t(`materialCatalog.drawerSystem_${k}`)} value={dsForm[k]} type="number"
                      onChange={v => setDsForm(f => ({ ...f, [k]: v }))} placeholder="mm" />
                  ))}
                </div>
                <div style={{ fontSize: 10.5, color: '#aaa', marginTop: 4 }}>{t('materialCatalog.drawerSystemBottomHint')}</div>
              </div>
            )}

            {dsForm.box_construction === 'wood_box' && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#666', marginBottom: 6 }}>{t('materialCatalog.drawerSystemRunnerClearanceLabel')}</div>
                <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
                  {DS_RUNNER_FIELDS.map(k => (
                    <Field key={k} label={t(`materialCatalog.drawerSystem_${k}`)} value={dsForm[k]} type="number"
                      onChange={v => setDsForm(f => ({ ...f, [k]: v }))} placeholder={EMPTY_DRAWER_SYSTEM[k]} />
                  ))}
                </div>
                <div style={{ fontSize: 10.5, color: '#aaa', marginTop: 4 }}>{t('materialCatalog.drawerSystemRunnerClearanceHint')}</div>
              </div>
            )}

            <div style={{ marginBottom: 20 }}>
              <Field label={t('materialCatalog.drawerSystemFlatPriceLabel')} value={dsForm.price_per_set} type="number"
                onChange={v => setDsForm(f => ({ ...f, price_per_set: v }))} placeholder="0.00" />
            </div>

            {dsSaveError && (
              <div style={{ marginBottom: 12, padding: '10px 14px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 8, fontSize: 12, color: '#C0392B' }}>
                ⚠️ {dsSaveError}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setShowDsModal(false)}
                style={{ flex: 1, padding: '11px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', fontSize: 13, color: '#666', fontWeight: 600 }}>
                {t('materialCatalog.cancel')}
              </button>
              <button onClick={saveDs} disabled={savingDs || !dsForm.name.trim()}
                style={{ flex: 2, padding: '11px', background: dsForm.name.trim() ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                {savingDs ? t('materialCatalog.saving') : editingDs ? t('materialCatalog.saveChanges') : t('materialCatalog.addDrawerSystem')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function DrawerSystemCard({ sys, onEdit, onDelete, deleting, t, dir }) {
  const [hovered, setHovered] = useState(false)
  const isMetal = sys.box_construction === 'metal_sided'
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: hovered ? '0 6px 20px rgba(0,0,0,0.10)' : '0 1px 4px rgba(0,0,0,0.06)', border: '1.5px solid', borderColor: hovered ? ACCENT : 'transparent', transition: 'all 0.15s' }}>
      <div style={{ padding: '14px 16px' }} dir={dir}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{sys.name}</div>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: isMetal ? '#2A7AC8' : '#2A8A4A', padding: '3px 8px', borderRadius: 4 }}>
            {isMetal ? t('materialCatalog.metalSidedChip') : t('materialCatalog.woodBoxChip')}
          </span>
        </div>
        {sys.brand && <div style={{ fontSize: 11, color: '#888', marginBottom: 8 }}>{sys.brand}</div>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {isMetal ? (
            <>
              <Chip label={`M: ${sys.price_per_set_m != null ? parseFloat(sys.price_per_set_m).toFixed(2) + ' JD' : '—'}`} accent />
              <Chip label={`C: ${sys.price_per_set_c != null ? parseFloat(sys.price_per_set_c).toFixed(2) + ' JD' : '—'}`} accent />
            </>
          ) : null}
          <Chip label={sys.price_per_set != null ? `${parseFloat(sys.price_per_set).toFixed(2)} JD` : '—'} />
        </div>

        {onEdit && <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onEdit}
            style={{ flex: 1, padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#555' }}>
            {t('materialCatalog.edit')}
          </button>
          <button onClick={onDelete} disabled={deleting}
            style={{ padding: '7px 12px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#E74C3C' }}>
            {deleting ? t('materialCatalog.deleting') : t('materialCatalog.delete')}
          </button>
        </div>}
      </div>
    </div>
  )
}

function MaterialCard({ texture, onEdit, onDelete, deleting, t, dir }) {
  const [hovered, setHovered] = useState(false)
  const typeColor = TYPE_COLORS[texture.material_type] || ACCENT
  const imgUrl = forceHttps(texture.texture_image)

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: hovered ? '0 6px 20px rgba(0,0,0,0.10)' : '0 1px 4px rgba(0,0,0,0.06)', border: '1.5px solid', borderColor: hovered ? ACCENT : 'transparent', transition: 'all 0.15s' }}>

      {/* Texture photo */}
      <div style={{ height: 140, background: texture.fallback_hex || '#E0DAD4', position: 'relative', overflow: 'hidden' }}>
        {imgUrl && (
          <img src={imgUrl} alt={texture.name}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            onError={e => { e.target.style.display = 'none' }} />
        )}
        <span style={{ position: 'absolute', top: 8, insetInlineStart: 8, fontSize: 10, fontWeight: 700, color: '#fff', background: typeColor, padding: '3px 8px', borderRadius: 4 }}>
          {texture.material_type ? t(TYPE_KEYS[texture.material_type]) : texture.material_type}
        </span>
        {texture.finish && (
          <span style={{ position: 'absolute', top: 8, insetInlineEnd: 8, fontSize: 10, fontWeight: 600, color: '#555', background: 'rgba(255,255,255,0.9)', padding: '3px 8px', borderRadius: 4, textTransform: 'capitalize' }}>
            {FINISH_KEYS[texture.finish] ? t(FINISH_KEYS[texture.finish]) : texture.finish}
          </span>
        )}
      </div>

      {/* Info */}
      <div style={{ padding: '14px 16px' }} dir={dir}>
        <div style={{ fontWeight: 700, fontSize: 14, color: DARK, marginBottom: 2 }}>{texture.name}</div>
        {texture.sku && <div style={{ fontSize: 11, color: '#888', marginBottom: 6, fontFamily: 'monospace' }}>{texture.sku}</div>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          <Chip label={t('materialCatalog.boardDims', { width: texture.board_width || 2440, height: texture.board_height || 1220 })} />
          <Chip label={t('materialCatalog.thicknessChip', { thickness: texture.board_thickness || 18 })} />
          {texture.price_per_board && <Chip label={`${parseFloat(texture.price_per_board).toFixed(2)} JD${PRICE_UNIT_SHORT[texture.price_unit || 'board']}`} accent />}
          {texture.waste_pct !== null && texture.waste_pct !== undefined && texture.waste_pct !== '' && <Chip label={t('materialCatalog.wasteChip', { pct: +parseFloat(texture.waste_pct).toFixed(2) })} />}
        </div>

        {texture.supplier_name && (
          <div style={{ fontSize: 11, color: '#888', marginBottom: 10 }}>{t('materialCatalog.supplierLabelInline')} <strong style={{ color: DARK }}>{texture.supplier_name}</strong></div>
        )}

        {onEdit && <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onEdit}
            style={{ flex: 1, padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#555' }}>
            {t('materialCatalog.edit')}
          </button>
          <button onClick={onDelete} disabled={deleting}
            style={{ padding: '7px 12px', background: '#FFF0F0', border: '1.5px solid #FFCCCC', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#E74C3C' }}>
            {deleting ? t('materialCatalog.deleting') : t('materialCatalog.delete')}
          </button>
        </div>}
      </div>
    </div>
  )
}

function Field({ label, value, onChange, placeholder, type = 'text', disabled = false }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 600 }}>{label.toUpperCase()}</div>
      <input type={type} value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} disabled={disabled}
        style={{ ...inputStyle, ...(disabled ? { background: '#F7F4F0', color: '#999', cursor: 'not-allowed' } : {}) }} />
    </div>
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

const selectStyle = {
  width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7,
  fontSize: 12, outline: 'none', color: DARK, background: '#fff',
}
