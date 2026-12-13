import React, { useState, useEffect } from 'react'
import Logo from '../components/Logo'
import { authFetch, getCompany, getRole, isReadOnly } from '../api/auth'
import { createCheckout, getPublicPlans, getMyBilling } from '../api/billing'
import { listFeedback } from '../api/feedback'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../i18n/LanguageContext'
import TeamCard from '../components/TeamCard'
import CabinetHeightsCard from '../components/CabinetHeightsCard'
import CabinetTemplateApprovalQueue from '../components/CabinetTemplateApprovalQueue'
import { ONBOARDING_MODULES } from '../onboardingSteps'
import { getCompanySettings, updateCompanySettings, uploadCompanyLogo, deleteCompanyLogo } from '../api/companySettings'
import { BACK_PANEL_THICKNESS_OPTIONS, BACK_CONSTRUCTIONS, isBackPanelMaterial, isGlassMaterial, isGlassDoorMaterial } from '../features/kitchen_planner/formulaEngine'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const FEEDBACK_STATUS_COLORS = {
  new: '#C8902A', reviewing: '#2A6ACC', planned: '#8A2AC8', declined: '#999', done: '#2AC87A',
}

const PROFILE_FIELDS = ['name', 'address', 'phone', 'email', 'tax_number']
const EMPTY_PROFILE = { name: '', address: '', phone: '', email: '', tax_number: '' }

function CompanyProfileCard() {
  const { t } = useTranslation()
  const canEdit = ['owner', 'admin'].includes(getRole())
  const fileRef = React.useRef(null)
  const [saved, setSaved] = useState(null)
  const [profile, setProfile] = useState(EMPTY_PROFILE)
  const [logoUrl, setLogoUrl] = useState(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })

  const applyProfile = p => {
    const v = { ...EMPTY_PROFILE, ...(p || {}) }
    setSaved(v); setProfile(v)
  }

  useEffect(() => {
    getCompanySettings()
      .then(flags => { applyProfile(flags.company_profile); setLogoUrl(flags.logo_url || null) })
      .catch(() => applyProfile(null))
  }, [])

  const onPickLogo = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoBusy(true); setMessage({ text: '', error: false })
    try {
      setLogoUrl(await uploadCompanyLogo(file))
      setMessage({ text: t('settings.logoSaved'), error: false })
    } catch (err) {
      setMessage({ text: `${t('settings.profileError')}: ${err.message}`, error: true })
    }
    setLogoBusy(false)
  }

  const removeLogo = async () => {
    setLogoBusy(true); setMessage({ text: '', error: false })
    try {
      await deleteCompanyLogo()
      setLogoUrl(null)
      setMessage({ text: t('settings.logoRemoved'), error: false })
    } catch (err) {
      setMessage({ text: `${t('settings.profileError')}: ${err.message}`, error: true })
    }
    setLogoBusy(false)
  }

  const save = async () => {
    setSaving(true); setMessage({ text: '', error: false })
    try {
      const flags = await updateCompanySettings({ company_profile: profile })
      applyProfile(flags.company_profile)
      setMessage({ text: t('settings.profileSaved'), error: false })
    } catch (err) {
      setMessage({ text: `${t('settings.profileError')}: ${err.message}`, error: true })
    }
    setSaving(false)
  }

  const dirty = saved != null && PROFILE_FIELDS.some(f => profile[f] !== saved[f])
  const labelStyle = { fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }
  const btn = (primary, disabled) => ({ padding: '8px 14px', background: primary ? (disabled ? '#E0DAD4' : ACCENT) : '#fff', color: primary ? '#fff' : DARK, border: primary ? 'none' : '1.5px solid #E0DAD4', borderRadius: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: 700 })
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.companyProfileTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 16 }}>{t('settings.companyProfileDesc')}</div>
      {saved == null ? (
        <div style={{ color: '#bbb', fontSize: 13 }}>{t('common.loading')}</div>
      ) : (
        <>
          <div style={labelStyle}>{t('settings.logo')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 6, flexWrap: 'wrap' }}>
            <div style={{ width: 160, height: 80, border: '1.5px dashed #E0DAD4', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#FAFAFA', overflow: 'hidden' }}>
              {logoUrl
                ? <img src={logoUrl} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                : <span style={{ fontSize: 11, color: '#bbb' }}>{t('settings.noLogo')}</span>}
            </div>
            {canEdit && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onPickLogo} style={{ display: 'none' }} />
                <button onClick={() => fileRef.current?.click()} disabled={logoBusy} style={btn(true, logoBusy)}>
                  {logoBusy ? t('settings.logoUploading') : logoUrl ? t('settings.replaceLogo') : t('settings.uploadLogo')}
                </button>
                {logoUrl && (
                  <button onClick={removeLogo} disabled={logoBusy} style={btn(false, logoBusy)}>{t('settings.removeLogo')}</button>
                )}
              </div>
            )}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t('settings.logoHint')}</div>

          {PROFILE_FIELDS.map(field => (
            <div key={field} style={{ marginBottom: 10 }}>
              <div style={labelStyle}>{t(`settings.profile_${field}`)}</div>
              <input value={profile[field]} disabled={!canEdit}
                onChange={e => { const v = e.target.value; setProfile(p => ({ ...p, [field]: v })); setMessage({ text: '', error: false }) }}
                style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box', color: DARK, background: canEdit ? '#fff' : '#FAFAFA' }} />
            </div>
          ))}

          {message.text && (
            <div style={{ fontSize: 12, color: message.error ? '#c33' : '#3a3', margin: '4px 0 12px' }}>{message.text}</div>
          )}
          {canEdit ? (
            <button onClick={save} disabled={saving || !dirty} style={btn(true, saving || !dirty)}>
              {saving ? t('settings.profileSaving') : t('settings.profileSave')}
            </button>
          ) : (
            <div style={{ fontSize: 11, color: '#999' }}>{t('settings.profileAdminOnly')}</div>
          )}
        </>
      )}
    </div>
  )
}

function ManufacturingStandardsCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const readOnly = isReadOnly()
  const [saved, setSaved] = useState(null) // { sku, mm, glassSku }
  const [sku, setSku] = useState('')
  const [glassSku, setGlassSku] = useState('')
  const [glassMaterials, setGlassMaterials] = useState([])
  const [doorSku, setDoorSku] = useState('')
  const [doorMaterials, setDoorMaterials] = useState([])
  const [mm, setMm] = useState(8)
  const [drawerBoxSku, setDrawerBoxSku] = useState('')
  const [drawerBottomSku, setDrawerBottomSku] = useState('')
  const [boardMaterials, setBoardMaterials] = useState([])
  const [construction, setConstruction] = useState('surface')
  const [materials, setMaterials] = useState([])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    getCompanySettings()
      .then(flags => {
        const v = { sku: flags.back_panel_material_sku || '', mm: Number(flags.back_panel_thickness_mm) || 8, glassSku: flags.glass_shelf_material_sku || '', doorSku: flags.glass_door_material_sku || '', construction: flags.back_construction || 'surface', drawerBoxSku: flags.drawer_box_material_sku || '', drawerBottomSku: flags.drawer_bottom_material_sku || '' }
        setSaved(v); setSku(v.sku); setMm(v.mm); setGlassSku(v.glassSku); setDoorSku(v.doorSku); setConstruction(v.construction); setDrawerBoxSku(v.drawerBoxSku); setDrawerBottomSku(v.drawerBottomSku)
      })
      .catch(() => { setSaved({ sku: '', mm: 8, glassSku: '', doorSku: '', construction: 'surface', drawerBoxSku: '', drawerBottomSku: '' }) })
    const fetchAll = async (url, acc = []) => {
      const data = await (await authFetch(url)).json()
      const list = acc.concat(data.results || data || [])
      return data.next ? fetchAll(data.next.replace(/^https?:/, new URL(API).protocol), list) : list
    }
    fetchAll(API + '/api/inventory/materials/')
      .then(list => { setMaterials(list.filter(isBackPanelMaterial)); setGlassMaterials(list.filter(isGlassMaterial)); setDoorMaterials(list.filter(isGlassDoorMaterial)); setBoardMaterials(list.filter(m => !isGlassMaterial(m) && !isGlassDoorMaterial(m) && m.board_thickness)) })
      .catch(() => {})
  }, [])

  const selectedMat = materials.find(m => m.sku === sku)
  const effectiveMm = sku ? (selectedMat?.board_thickness || saved?.mm) : mm

  const save = async () => {
    setSaving(true); setMessage('')
    try {
      const flags = await updateCompanySettings({
        ...(sku ? { back_panel_material_sku: sku } : { back_panel_material_sku: null, back_panel_thickness_mm: mm }),
        glass_shelf_material_sku: glassSku || null,
        glass_door_material_sku: doorSku || null,
        drawer_box_material_sku: drawerBoxSku || null,
        drawer_bottom_material_sku: drawerBottomSku || null,
        back_construction: construction,
      })
      const v = { sku: flags.back_panel_material_sku || '', mm: Number(flags.back_panel_thickness_mm) || 8, glassSku: flags.glass_shelf_material_sku || '', doorSku: flags.glass_door_material_sku || '', construction: flags.back_construction || 'surface', drawerBoxSku: flags.drawer_box_material_sku || '', drawerBottomSku: flags.drawer_bottom_material_sku || '' }
      setSaved(v); setSku(v.sku); setMm(v.mm); setGlassSku(v.glassSku); setDoorSku(v.doorSku); setConstruction(v.construction); setDrawerBoxSku(v.drawerBoxSku); setDrawerBottomSku(v.drawerBottomSku)
      setMessage(t('settings.standardsSaved'))
    } catch (e) {
      setMessage(`${t('settings.standardsError')}: ${e.message}`)
    }
    setSaving(false)
  }

  const dirty = saved != null && (sku !== saved.sku || (!sku && mm !== saved.mm) || glassSku !== saved.glassSku || doorSku !== saved.doorSku || construction !== saved.construction || drawerBoxSku !== saved.drawerBoxSku || drawerBottomSku !== saved.drawerBottomSku)
  const selectedGlass = glassMaterials.find(m => m.sku === glassSku)
  const labelStyle = { fontSize: 11, color: '#666', marginBottom: 6, fontWeight: 500 }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.standardsTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 16 }}>{t('settings.standardsDesc')}</div>
      {saved == null ? (
        <div style={{ color: '#bbb', fontSize: 13 }}>{t('common.loading')}</div>
      ) : (
        <>
          <div style={labelStyle}>{t('settings.backPanelMaterial')}</div>
          <select value={sku} disabled={readOnly} onChange={e => { setSku(e.target.value); setMessage('') }}
            style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, color: DARK, background: '#fff', marginBottom: 6, boxSizing: 'border-box' }}>
            <option value="">{t('settings.backPanelNoMaterial')}</option>
            {materials.map(m => (
              <option key={m.sku} value={m.sku}>{m.name} · {m.sku} ({m.board_thickness || '?'}mm)</option>
            ))}
            {sku && !selectedMat && <option value={sku}>{sku}</option>}
          </select>
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>
            {sku ? t('settings.backPanelMaterialHint') : (
              <>
                {t('settings.backPanelNoMaterialsHint')}{' '}
                <span onClick={() => navigate('/catalog')} style={{ color: ACCENT, cursor: 'pointer', fontWeight: 600 }}>→</span>
              </>
            )}
          </div>

          <div style={labelStyle}>{t('settings.backPanelThickness')}</div>
          {sku ? (
            <div style={{ fontSize: 14, fontWeight: 700, color: DARK, marginBottom: 6 }}>{effectiveMm}mm</div>
          ) : (
            <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
              {BACK_PANEL_THICKNESS_OPTIONS.map(th => (
                <button key={th} onClick={() => { setMm(th); setMessage('') }} disabled={readOnly}
                  style={{ flex: 1, padding: '10px 6px', border: `2px solid ${mm === th ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: readOnly ? 'default' : 'pointer', background: mm === th ? ACCENT + '10' : '#FAFAFA', color: mm === th ? ACCENT : DARK, fontSize: 13, fontWeight: 700 }}>
                  {th}mm
                </button>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t('settings.backPanelHint')}</div>

          <div style={labelStyle}>{t('settings.backConstruction')}</div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
            {BACK_CONSTRUCTIONS.map(c => (
              <button key={c} onClick={() => { setConstruction(c); setMessage('') }} disabled={readOnly}
                style={{ flex: 1, padding: '10px 6px', border: `2px solid ${construction === c ? ACCENT : '#E0DAD4'}`, borderRadius: 8, cursor: readOnly ? 'default' : 'pointer', background: construction === c ? ACCENT + '10' : '#FAFAFA', color: construction === c ? ACCENT : DARK, fontSize: 13, fontWeight: 700 }}>
                {t(`settings.backConstruction_${c}`)}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t(`settings.backConstructionHint_${construction}`)}</div>

          {[['drawerBox', drawerBoxSku, setDrawerBoxSku], ['drawerBottom', drawerBottomSku, setDrawerBottomSku]].map(([key, value, set]) => (
            <React.Fragment key={key}>
              <div style={labelStyle}>{t(`settings.${key}Material`)}</div>
              <select value={value} disabled={readOnly} onChange={e => { set(e.target.value); setMessage('') }}
                style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, color: DARK, background: '#fff', marginBottom: 6, boxSizing: 'border-box' }}>
                <option value="">{t(`settings.${key}NoMaterial`)}</option>
                {boardMaterials.map(m => (
                  <option key={m.sku} value={m.sku}>{m.name} · {m.sku} ({m.board_thickness}mm)</option>
                ))}
                {value && !boardMaterials.some(m => m.sku === value) && <option value={value}>{value}</option>}
              </select>
              <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t(`settings.${key}Hint`)}</div>
            </React.Fragment>
          ))}

          <div style={labelStyle}>{t('settings.glassShelfMaterial')}</div>
          <select value={glassSku} disabled={readOnly} onChange={e => { setGlassSku(e.target.value); setMessage('') }}
            style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, color: DARK, background: '#fff', marginBottom: 6, boxSizing: 'border-box' }}>
            <option value="">{t('settings.glassShelfNoMaterial')}</option>
            {glassMaterials.map(m => (
              <option key={m.sku} value={m.sku}>{m.name} · {m.sku} ({m.board_thickness || '?'}mm)</option>
            ))}
            {glassSku && !selectedGlass && <option value={glassSku}>{glassSku}</option>}
          </select>
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t('settings.glassShelfHint')}</div>

          <div style={labelStyle}>{t('settings.glassDoorMaterial')}</div>
          <select value={doorSku} disabled={readOnly} onChange={e => { setDoorSku(e.target.value); setMessage('') }}
            style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, color: DARK, background: '#fff', marginBottom: 6, boxSizing: 'border-box' }}>
            <option value="">{t('settings.glassDoorNoMaterial')}</option>
            {doorMaterials.map(m => (
              <option key={m.sku} value={m.sku}>{m.name} · {m.sku}</option>
            ))}
            {doorSku && !doorMaterials.some(m => m.sku === doorSku) && <option value={doorSku}>{doorSku}</option>}
          </select>
          <div style={{ fontSize: 11, color: '#999', marginBottom: 16 }}>{t('settings.glassDoorHint')}</div>
          {message && (
            <div style={{ fontSize: 12, color: message === t('settings.standardsSaved') ? '#3a3' : '#c33', marginBottom: 12 }}>{message}</div>
          )}
          {!readOnly && (
            <button onClick={save} disabled={saving || !dirty}
              style={{ padding: '10px 20px', background: dirty ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: dirty ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>
              {saving ? t('settings.standardsSaving') : t('settings.standardsSave')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

const FURNITURE_FIELDS = [
  ['cnc_trim_allowance_mm', 'cnc-trim-allowance', 'cncTrimAllowance', 'cncTrimAllowanceHint', 'mm'],
  ['cnc_cut_tool_diameter_mm', 'cnc-cut-tool-diameter', 'cncCutToolDiameter', 'cncCutToolDiameterHint', 'mm'],
  ['cnc_cut_tool_name', 'cnc-cut-tool-name', 'cncCutToolName', 'cncCutToolNameHint', null],
  ['cladding_min_strip_mm', 'cladding-min-strip', 'claddingMinStrip', 'claddingMinStripHint', 'mm'],
]
const FURNITURE_DEFAULTS = { cnc_trim_allowance_mm: 0, cnc_cut_tool_diameter_mm: 6, cnc_cut_tool_name: '', cladding_min_strip_mm: 40 }

function furnitureValues(flags) {
  const out = { dxf_outline_mode: flags.dxf_outline_mode === 'polyline' ? 'polyline' : 'lines' }
  FURNITURE_FIELDS.forEach(([key]) => {
    const v = flags[key]
    out[key] = String(v == null || v === '' ? FURNITURE_DEFAULTS[key] : v)
  })
  return out
}

function FurnitureSettingsCard() {
  const { t } = useTranslation()
  const readOnly = isReadOnly()
  const [saved, setSaved] = useState(null)
  const [values, setValues] = useState(() => furnitureValues({}))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const apply = (flags) => {
    const v = furnitureValues(flags)
    setSaved(v); setValues(v)
  }

  useEffect(() => {
    getCompanySettings()
      .then(apply)
      .catch(() => { setSaved(furnitureValues({})) })
  }, [])

  const unchanged = saved !== null && Object.keys(values).every((k) => saved[k] === values[k])
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))

  const save = async () => {
    setSaving(true); setMessage('')
    try {
      const body = { dxf_outline_mode: values.dxf_outline_mode }
      FURNITURE_FIELDS.forEach(([key, , , , unit]) => { body[key] = unit ? String(values[key]).replace(',', '.') : values[key] })
      apply(await updateCompanySettings(body))
      setMessage(t('settings.standardsSaved'))
    } catch (e) {
      setMessage(`${t('settings.standardsError')}: ${e.message}`)
    }
    setSaving(false)
  }

  const fieldLabel = { display: 'block', fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 16 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.furnitureTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 14 }}>{t('settings.furnitureDesc')}</div>
      {FURNITURE_FIELDS.map(([key, id, label, hint, unit], i) => (
        <div key={key} style={{ marginTop: i ? 14 : 0 }}>
          <label style={fieldLabel} htmlFor={id}>{t(`settings.${label}`)}</label>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <input id={id} type="text" inputMode={unit ? 'decimal' : 'text'} value={values[key]} disabled={readOnly || saved === null}
              onChange={e => set(key, e.target.value)}
              style={{ width: unit ? 120 : 220, maxWidth: '100%', minHeight: 44, boxSizing: 'border-box', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 8, fontSize: 16 }} />
            {unit && <span style={{ fontSize: 13, color: '#666' }}>{unit}</span>}
          </div>
          <div style={{ color: '#999', fontSize: 11, marginTop: 8 }}>{t(`settings.${hint}`)}</div>
        </div>
      ))}
      <label style={{ ...fieldLabel, marginTop: 14 }} htmlFor="dxf-outline-mode">{t('settings.dxfOutlineMode')}</label>
      <select id="dxf-outline-mode" value={values.dxf_outline_mode} disabled={readOnly || saved === null} onChange={e => set('dxf_outline_mode', e.target.value)}
        style={{ minHeight: 44, maxWidth: '100%', padding: '8px 12px', border: '1.5px solid #E0DAD4', borderRadius: 8, fontSize: 16, background: '#fff' }}>
        <option value="lines">{t('settings.dxfOutlineLines')}</option>
        <option value="polyline">{t('settings.dxfOutlinePolyline')}</option>
      </select>
      <div style={{ color: '#999', fontSize: 11, marginTop: 8 }}>{t('settings.dxfOutlineHint')}</div>
      {!readOnly && (
        <button onClick={save} disabled={saving || saved === null || unchanged}
          style={{ marginTop: 14, minHeight: 44, padding: '10px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700, opacity: saving || unchanged ? 0.6 : 1 }}>
          {saving ? t('settings.standardsSaving') : t('settings.standardsSave')}
        </button>
      )}
      {message && <div style={{ marginTop: 8, fontSize: 12, color: message.startsWith(t('settings.standardsError')) ? '#C0392B' : '#3a3' }}>{message}</div>}
    </div>
  )
}

function SlidingDoorsCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 16 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('slidingSettings.title')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 14 }}>{t('slidingSettings.cardDesc')}</div>
      <button onClick={() => navigate('/settings/sliding-doors')}
        style={{ padding: '8px 16px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
        {t('slidingSettings.open')}
      </button>
    </div>
  )
}

function ShareCatalogCard() {
  const { t } = useTranslation()
  const company = getCompany()
  const [copied, setCopied] = useState(false)

  if (!company) return null

  const link = `${window.location.origin}/browse/${company.slug}`

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.shareTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 16 }}>
        {t('settings.shareDesc')}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <input readOnly value={link} onFocus={e => e.target.select()}
          style={{ flex: 1, padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, color: DARK, background: '#F7F4F0' }} />
        <button onClick={copyLink}
          style={{ padding: '10px 18px', background: copied ? '#3a3' : ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>
          {copied ? t('settings.shareCopied') : t('settings.shareCopy')}
        </button>
      </div>
    </div>
  )
}

function BillingCard() {
  const { t, language } = useTranslation()
  const company = getCompany()
  const [activating, setActivating] = useState(null)
  const [error, setError] = useState('')
  const [catalog, setCatalog] = useState(null)
  const [mine, setMine] = useState(null)

  useEffect(() => {
    if (!company || isReadOnly()) return
    getPublicPlans().then(setCatalog).catch(() => {})
    getMyBilling().then(setMine).catch(() => {})
  }, [])

  // Auditors can't change the subscription, so there's nothing for them here.
  if (!company || isReadOnly()) return null

  const currency = mine?.currency || catalog?.currency || 'JOD'
  const plans = catalog?.plans || []
  const priceOf = (p) => currency === 'USD' ? p.annual_price_usd : p.annual_price_jod
  const nameOf = (p) => (language === 'ar' && p.name_ar) ? p.name_ar : p.name_en
  const activePlanName = mine ? (language === 'ar' ? mine.plan_name_ar : mine.plan_name) : company.plan
  const openInvoices = (mine?.invoices || []).filter(inv => ['pending', 'partially_paid'].includes(inv.status))

  const isActive = company.status === 'active'
  const arrow = language === 'ar' ? '←' : '→'

  const activate = async (plan) => {
    setActivating(plan)
    setError('')
    try {
      const res = await createCheckout(plan)
      if (res.redirect_url) {
        window.location.href = res.redirect_url
      } else {
        setError(res.detail || t('settings.billingError'))
        setActivating(null)
      }
    } catch {
      setError(t('settings.billingError'))
      setActivating(null)
    }
  }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.billingTitle')}</h2>
        <span style={{
          fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4,
          color: isActive ? '#3a3' : '#8A5A00',
          background: isActive ? '#eef7ee' : '#FCE9C7',
        }}>
          {company.status.toUpperCase()}
        </span>
      </div>

      {isActive ? (
        <>
          <div style={{ color: '#888', fontSize: 12, marginBottom: 20 }}>
            {t('settings.billingActivePlan')} <strong style={{ color: DARK }}>{activePlanName}</strong>
            {company.subscription_ends_at && (
              <> · {t('settings.billingRenews')} {new Date(company.subscription_ends_at).toLocaleDateString()}</>
            )}
          </div>
          <button onClick={() => activate(company.plan)} disabled={activating === company.plan}
            style={{ padding: '10px 20px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
            {activating === company.plan ? t('settings.billingRedirecting') : t('settings.billingUpdateCard')}
          </button>
        </>
      ) : (
        <>
          <div style={{ color: '#888', fontSize: 12, marginBottom: 20 }}>
            {t('settings.billingInactiveDesc')}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {plans.map(p => (
              <button key={p.code} onClick={() => activate(p.code)} disabled={activating === p.code}
                style={{ flex: '1 1 160px', padding: '14px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', textAlign: 'start' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: DARK }}>{nameOf(p)}</div>
                <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>
                  {t('settings.billingPricePerYear', { price: parseFloat(priceOf(p)).toLocaleString('en-US'), currency })}
                </div>
                <div style={{ fontSize: 11, color: '#aaa', marginTop: 2 }}>{t('settings.billingUsersIncluded', { count: p.included_users })}</div>
                <div style={{ fontSize: 11, color: ACCENT, fontWeight: 600, marginTop: 8 }}>
                  {activating === p.code ? t('settings.billingRedirecting') : `${t('settings.billingActivate')} ${arrow}`}
                </div>
              </button>
            ))}
          </div>
          {catalog && parseFloat(catalog.tax_rate_percent) > 0 && (
            <div style={{ fontSize: 11, color: '#aaa', marginTop: 8 }}>
              {t('settings.billingPlusTax', { tax: catalog.tax_name, rate: parseFloat(catalog.tax_rate_percent) })}
            </div>
          )}
        </>
      )}

      {openInvoices.length > 0 && (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #F0ECE6' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: DARK, marginBottom: 6 }}>{t('settings.billingOpenInvoices')}</div>
          {openInvoices.map(inv => (
            <div key={inv.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#555', padding: '3px 0' }}>
              <span>{inv.number}{inv.due_date && ` · ${t('settings.billingDue')} ${new Date(inv.due_date).toLocaleDateString()}`}</span>
              <strong style={{ color: '#c33' }}>{parseFloat(inv.balance_due).toFixed(2)} {inv.currency}</strong>
            </div>
          ))}
          {mine?.payment_instructions && (
            <div style={{ fontSize: 11, color: '#888', marginTop: 8, whiteSpace: 'pre-line' }}>{mine.payment_instructions}</div>
          )}
        </div>
      )}

      {error && <div style={{ fontSize: 12, color: '#c33', marginTop: 12 }}>{error}</div>}
    </div>
  )
}

function FeedbackCard() {
  const { t } = useTranslation()
  const company = getCompany()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)

  const fetchFeedback = async () => {
    setLoading(true)
    try {
      const data = await listFeedback()
      setItems(Array.isArray(data) ? data : (data.results || []))
    } catch {}
    setLoading(false)
  }

  useEffect(() => { fetchFeedback() }, [])

  if (!company) return null

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.feedbackTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>
        {t('settings.feedbackDesc')}
      </div>

      {!loading && items.length === 0 && (
        <div style={{ color: '#bbb', fontSize: 12, marginTop: 16 }}>{t('settings.feedbackEmpty')}</div>
      )}

      {!loading && items.length > 0 && (
        <div style={{ marginTop: 20, borderTop: '1px solid #F7F4F0', paddingTop: 16 }}>
          {items.map(item => (
            <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
              <div style={{ fontSize: 12, color: DARK, flex: 1 }}>{item.message}</div>
              <span style={{
                fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 4, whiteSpace: 'nowrap',
                color: FEEDBACK_STATUS_COLORS[item.status], border: `1.5px solid ${FEEDBACK_STATUS_COLORS[item.status]}`,
              }}>
                {item.status.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function TourCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const replay = (module) => {
    sessionStorage.setItem(`replay_tour_${module.key}`, '1')
    navigate(module.path)
  }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('onboarding.settingsTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 16 }}>
        {t('onboarding.settingsDesc')}
      </div>
      <div>
        {ONBOARDING_MODULES.map(module => (
          <div key={module.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderTop: '1px solid #F7F4F0' }}>
            <div style={{ fontSize: 13, color: DARK, fontWeight: 600 }}>{t(module.labelKey)}</div>
            <button onClick={() => replay(module)}
              style={{ padding: '7px 14px', background: '#F7F4F0', border: '1.5px solid #E0DAD4', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 700, color: DARK }}>
              {t('onboarding.replayBtn')}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Settings() {
  const { t, language } = useTranslation()
  const [emailAccount, setEmailAccount] = useState(null)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ email_address: '', app_password: '' })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const navigate = useNavigate()

  const fetchEmailAccount = async () => {
    setLoading(true)
    try {
      const res = await authFetch(API + '/api/auth/email-account/')
      if (res.status === 401) { navigate('/login'); return }
      const data = await res.json()
      setEmailAccount(data.connected ? data : null)
    } catch {}
    setLoading(false)
  }

  useEffect(() => { fetchEmailAccount() }, [])

  const connectEmail = async () => {
    if (!form.email_address.trim() || !form.app_password.trim()) return
    setSaving(true)
    setMessage('')
    try {
      const res = await authFetch(API + '/api/auth/email-account/', {
        method: 'POST',
        body: JSON.stringify({ email_address: form.email_address, app_password: form.app_password }),
      })
      if (res.ok) {
        setForm({ email_address: '', app_password: '' })
        setMessage(t('settings.emailSuccess'))
        fetchEmailAccount()
      } else {
        const err = await res.json()
        setMessage(t('settings.emailError') + ' ' + JSON.stringify(err))
      }
    } catch {}
    setSaving(false)
  }

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{t('settings.title')}</span>
        </div>
        <button onClick={() => navigate('/dashboard')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {t('common.dashboard')}
        </button>
      </div>

      <div className="app-content" style={{ maxWidth: 600, margin: '0 auto', padding: 24 }}>
        <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 800, color: DARK }}>{t('settings.title')}</h1>
        <div style={{ color: '#888', fontSize: 13, marginBottom: 24 }}>{t('settings.subtitle')}</div>

        <CompanyProfileCard />

        <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.emailTitle')}</h2>
            {emailAccount && (
              <span style={{ fontSize: 11, color: '#3a3', background: '#eef7ee', padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>{t('settings.emailConnected')}</span>
            )}
          </div>
          <div style={{ color: '#888', fontSize: 12, marginBottom: 20 }}>
            {t('settings.emailDesc')}
          </div>

          {loading ? (
            <div style={{ color: '#bbb', fontSize: 13 }}>{t('common.loading')}</div>
          ) : (
            <>
              {emailAccount && (
                <div style={{ background: '#F7F4F0', borderRadius: 8, padding: 14, marginBottom: 16, fontSize: 13, color: DARK }}>
                  {t('settings.emailCurrentlyConnected')} <strong>{emailAccount.email_address}</strong>
                </div>
              )}

              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('settings.emailGmailLabel')}</div>
                <input type="email" value={form.email_address} onChange={e => setForm(f => ({ ...f, email_address: e.target.value }))}
                  placeholder={t('settings.emailGmailPlaceholder')}
                  style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box', color: DARK }} />
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('settings.emailAppPasswordLabel')}</div>
                <input type="password" value={form.app_password} onChange={e => setForm(f => ({ ...f, app_password: e.target.value }))}
                  placeholder={t('settings.emailAppPasswordPlaceholder')}
                  style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box', color: DARK }} />
              </div>
              <div style={{ fontSize: 11, color: '#999', marginBottom: 20 }}>
                {t('settings.emailAppPasswordHint')}
              </div>

              {message && (
                <div style={{ fontSize: 12, color: message.startsWith(t('settings.emailError')) ? '#c33' : '#3a3', marginBottom: 12 }}>{message}</div>
              )}

              <button onClick={connectEmail} disabled={saving || !form.email_address.trim() || !form.app_password.trim()}
                style={{ padding: '10px 20px', background: (form.email_address.trim() && form.app_password.trim()) ? ACCENT : '#E0DAD4', color: '#fff', border: 'none', borderRadius: 8, cursor: (form.email_address.trim() && form.app_password.trim()) ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>
                {saving ? t('settings.emailConnecting') : emailAccount ? t('settings.emailUpdateBtn') : t('settings.emailConnectBtn')}
              </button>
            </>
          )}
        </div>

        <CabinetHeightsCard />
        <ManufacturingStandardsCard />
        <SlidingDoorsCard />
        <FurnitureSettingsCard />
        <ShareCatalogCard />
        <BillingCard />
        <TeamCard />
        <CabinetTemplateApprovalQueue />
        <TourCard />
        <FeedbackCard />
      </div>
    </div>
  )
}
