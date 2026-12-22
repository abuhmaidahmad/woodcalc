import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Logo from '../../components/Logo'
import { canSeeCosts, isReadOnly } from '../../api/auth'
import {
  getQuickOrder, saveQuickOrder, deleteQuickOrder, duplicateQuickOrder, sendQuickOrder, loadEngineInputs, loadClients,
} from '../../api/quickOrders'
import { useTranslation } from '../../i18n/LanguageContext'
import { buildLibrary } from '../kitchen_planner/cabinetLibrary'
import { forceHttps } from '../kitchen_planner/textureMap'
import { accessorySpec } from '../kitchen_planner/accessories'
import { DEFAULT_PRICES } from '../kitchen_planner/pricingEngine'
import {
  CATALOG_GROUPS, catalogTemplates, itemTypeFor, lineTakesHingeSide, lineTemplate,
  orderProjectDefaults, orderStandard,
} from './quickOrderAdapter'
import { quoteOrder } from './quickOrderQuote'
import { ENGINE_VERSION } from './engineVersion'
import BomChangedBadge from './BomChangedBadge'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const money = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const byId = (rows) => Object.fromEntries((rows || []).map(r => [r.id, r]))
const lineKey = (line) => line.id ?? line.uid
let uidSeq = 0
const newUid = () => `n${Date.now().toString(36)}${uidSeq++}`

const RESPONSIVE_CSS = `
.qo-line { display: grid; gap: 8px; align-items: center;
  grid-template-columns: 44px minmax(140px, 1.4fr) repeat(3, 72px) 56px 90px 110px 130px 90px 32px;
  grid-template-areas: "sw name w h d qty hinge light front price del"; }
.qo-line-head { font-size: 10px; font-weight: 700; color: #999; text-transform: uppercase; letter-spacing: .06em; }
.qo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
@media (max-width: 1100px) {
  .qo-line { grid-template-columns: 44px repeat(4, minmax(0, 1fr)) 32px;
    grid-template-areas: "sw name name name price del" ". w h d qty ." ". hinge light front front ."; }
  .qo-line-head { display: none; }
}
`

function Swatch({ mat, size = 36 }) {
  const url = mat?.texture_image ? forceHttps(mat.texture_image) : null
  return (
    <div title={mat?.name || ''} style={{
      width: size, height: size, borderRadius: 6, border: '1px solid #ddd', flexShrink: 0,
      background: url ? `center / cover url("${url}")` : (mat?.fallback_hex || '#eee'),
    }} />
  )
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: '#777', fontWeight: 600 }}>
      {label}
      {children}
    </label>
  )
}

const inputStyle = { padding: '7px 9px', border: '1px solid #ddd', borderRadius: 6, fontSize: 13, background: '#fff', minWidth: 0, width: '100%', boxSizing: 'border-box' }

function MaterialSelect({ value, onChange, materials, disabled, emptyLabel }) {
  return (
    <select style={inputStyle} disabled={disabled} value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{emptyLabel}</option>
      {materials.map(m => <option key={m.id} value={m.id}>{m.sku ? `${m.sku} · ` : ''}{m.name}</option>)}
    </select>
  )
}

function useDebounced(value, ms) {
  const [v, setV] = useState(value)
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id) }, [value, ms])
  return v
}

export default function QuickOrderEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const showCosts = canSeeCosts()
  const [order, setOrder] = useState(null)
  // The engine inputs are what the server prices from on send, so the price
  // shown here is the price that gets locked.
  const [inputs, setInputs] = useState(null)
  const [clients, setClients] = useState([])
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [pickGroup, setPickGroup] = useState('base')
  const [pickTemplate, setPickTemplate] = useState('')
  const [showIssues, setShowIssues] = useState(false)
  const [confirmSend, setConfirmSend] = useState(null)
  // Materials quoted at the default rate for lack of a price of their own:
  // a cost user ticks to accept them; anyone else is sent to an admin.
  const [acceptUnpriced, setAcceptUnpriced] = useState(false)
  const [unpricedBlock, setUnpricedBlock] = useState(null)
  const [outdated, setOutdated] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([getQuickOrder(id), loadEngineInputs(), loadClients()])
      .then(([o, inp, cl]) => { if (alive) { setOrder(o); setInputs(inp); setClients(cl) } })
      .catch(e => alive && setError(e.message))
    return () => { alive = false }
  }, [id])

  const editable = order?.status === 'draft' && !isReadOnly()
  const update = (patch) => { setOrder(o => ({ ...o, ...patch })); setDirty(true) }
  const updateLine = (key, patch) => update({ lines: order.lines.map(l => (lineKey(l) === key ? { ...l, ...patch } : l)) })

  const materials = useMemo(() => inputs?.materials || [], [inputs])
  const drawerSystems = useMemo(() => inputs?.drawer_systems || [], [inputs])
  const accessories = useMemo(() => inputs?.accessories || [], [inputs])
  const heightStandards = useMemo(() => ({
    standards: inputs?.flags?.height_standards || [], defaultId: inputs?.flags?.default_height_standard,
  }), [inputs])
  const materialsById = useMemo(() => byId(materials), [materials])
  const drawerSystemsById = useMemo(() => byId(drawerSystems), [drawerSystems])
  const accessoriesById = useMemo(() => byId(accessories), [accessories])
  const boards = materials.filter(m => m.material_type !== 'worktop' && m.price_unit !== 'lm')
  const worktops = materials.filter(m => m.material_type === 'worktop' || m.price_unit === 'lm')
  const standard = order && inputs ? orderStandard(order, heightStandards) : null
  const templates = useMemo(() => (standard ? catalogTemplates(standard) : {}), [standard])
  const library = useMemo(() => (standard ? buildLibrary(standard) : {}), [standard])
  const ctx = useMemo(() => (order && standard ? {
    projectDefaults: orderProjectDefaults(order, { materialsById, drawerSystemsById, standard }),
    templates, materialsById, drawerSystemsById,
  } : null), [order, standard, templates, materialsById, drawerSystemsById])

  // Live price: the planner's engine, a moment after the last edit. A sent
  // order shows what was locked, not a fresh price.
  const debouncedOrder = useDebounced(order, 250)
  const computePrice = (o) => {
    if (!o || !inputs) return null
    try {
      return quoteOrder(o, inputs)
    } catch (e) {
      return { error: e.message, issues: [] }
    }
  }
  const draft = order?.status === 'draft'
  const priced = useMemo(() => (draft ? computePrice(debouncedOrder) : null), // eslint-disable-line react-hooks/exhaustive-deps
    [draft, debouncedOrder, inputs])
  const lockedLines = useMemo(() => Object.fromEntries((order?.lines || []).map(l => [lineKey(l), { price: l.line_price, cost: l.line_cost }])), [order])
  const linePrices = draft ? priced?.lines : lockedLines
  const issues = priced?.issues || []
  // This page's engine is older than the server's: sending would be refused.
  const engineOutdated = outdated || Boolean(inputs?.engine_version && inputs.engine_version !== ENGINE_VERSION)
  const issueLines = new Set(issues.map(i => i.line).filter(k => k != null))

  const addLine = () => {
    const tpl = templates[pickTemplate]
    if (!tpl) return
    update({ lines: [...order.lines, {
      uid: newUid(), item_type: itemTypeFor(tpl), category: tpl.category, subtype: tpl.subtype,
      width: tpl.width, height: null, depth: null, qty: 1, hinge_side: '', lighting: 'none',
      options: { templateId: tpl.id }, accessories: [], notes: '',
    }] })
  }

  // Saves the draft; returns the saved order (or null on failure).
  const save = async () => {
    // Priced from the order as it is now, not the debounced preview.
    const priced = computePrice(order)
    if (!priced || priced.error || priced.price == null) { setError(priced?.error || null); return null }
    setSaving(true); setError(null)
    const { lines, ...rest } = order
    const payload = {
      client: rest.client, project: rest.project, carcass_material: rest.carcass_material, front_material: rest.front_material,
      opening_style: rest.opening_style, drawer_system: rest.drawer_system, height_standard_id: standard.id,
      countertop_material: rest.countertop_material, countertop_meters: Number(rest.countertop_meters) || 0,
      skirting_meters: Number(rest.skirting_meters) || 0, extras: rest.extras || [], discount: rest.discount || {}, notes: rest.notes || '',
      ...(showCosts ? { rates: rest.rates || {}, margin_pct: rest.margin_pct } : {}),
      price_total: priced.price, vat_amount: priced.vat, cost_total: priced.cost,
      lines: lines.map((l, i) => ({
        line_no: i + 1, item_type: l.item_type, category: l.category, subtype: l.subtype,
        width: Number(l.width) || 0, height: l.height ? Number(l.height) : null, depth: l.depth ? Number(l.depth) : null,
        qty: Number(l.qty) || 1, options: l.options || {}, carcass_material: l.carcass_material || null,
        front_material: l.front_material || null, opening_style: l.opening_style || '', drawer_system: l.drawer_system || null,
        // Left blank until chosen: sending checks it is set.
        hinge_side: lineTakesHingeSide(l, ctx) ? (l.hinge_side || '') : '', lighting: l.lighting || 'none', notes: l.notes || '',
        line_price: priced.lines?.[lineKey(l)]?.price ?? 0, line_cost: priced.lines?.[lineKey(l)]?.cost ?? 0,
        accessories: (l.accessories || []).map(a => ({ accessory: a.accessory, qty: Number(a.qty) || 1, spec: a.spec || {}, options: a.options || {} })),
      })),
    }
    let saved = null
    try {
      saved = await saveQuickOrder(order.id, payload)
      setOrder(saved)
      setDirty(false)
    } catch (e) {
      setError(e.message)
    }
    setSaving(false)
    return saved
  }

  // Send: save, check, confirm the final price, then the server prices it again
  // and refuses if its totals differ from the ones confirmed here.
  const startSend = async () => {
    const saved = dirty ? await save() : order
    if (!saved) return
    const q = computePrice(saved)
    if (!q || q.error) { setError(q?.error || null); return }
    if (q.issues.length) { setShowIssues(true); return }
    setShowIssues(false)
    setUnpricedBlock(null)
    if (q.unpriced?.length && !showCosts) { setUnpricedBlock(q.unpriced); return }
    setAcceptUnpriced(false)
    setConfirmSend({ price_total: q.price, vat_amount: q.vat, cost_total: q.cost, unpriced: q.unpriced || [] })
  }

  const send = async () => {
    const { unpriced, ...totals } = confirmSend
    setSending(true); setError(null)
    try {
      setOrder(await sendQuickOrder(order.id, {
        ...totals, engine_version: ENGINE_VERSION, ...(unpriced.length ? { accept_unpriced: acceptUnpriced } : {}),
      }))
    } catch (e) {
      if (e.code === 'engine_outdated') {
        setOutdated(true)
      } else if (e.code === 'unpriced_blocked') {
        setUnpricedBlock(e.materials || [])
      } else if (e.code === 'unpriced_materials') {
        setError(e.message)
      } else if (e.status === 409 && order.status === 'draft') {
        setError(t('quickOrder.priceMismatch'))
        const [o, inp] = await Promise.all([getQuickOrder(order.id), loadEngineInputs()]).catch(() => [null, null])
        if (o && inp) { setOrder(o); setInputs(inp) }
      } else if (e.issues) {
        setShowIssues(true)
      } else {
        setError(e.message)
      }
    }
    setSending(false)
    setConfirmSend(null)
  }

  const remove = async () => {
    if (!window.confirm(t('quickOrder.confirmDelete'))) return
    try { await deleteQuickOrder(order.id); navigate('/quick-order') } catch (e) { setError(e.message) }
  }

  const duplicate = async () => {
    try { const copy = await duplicateQuickOrder(order.id); navigate(`/quick-order/${copy.id}`) } catch (e) { setError(e.message) }
  }

  const dir = language === 'ar' ? 'rtl' : 'ltr'
  if (!order) {
    return <div dir={dir} style={{ padding: 40, fontFamily: "'Inter', sans-serif", color: error ? '#c33' : '#888' }}>{error || t('common.loading')}</div>
  }
  const client = clients.find(c => c.id === order.client)
  const projects = client?.projects || []
  const groupTemplates = (library[pickGroup] || [])

  return (
    <div dir={dir} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <style>{RESPONSIVE_CSS}</style>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <button onClick={() => navigate('/quick-order')} style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', fontSize: 13 }}>{t('quickOrder.title')}</button>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{order.reference}</span>
          <span style={{ fontSize: 11, color: '#ccc', background: 'rgba(255,255,255,0.1)', padding: '2px 8px', borderRadius: 10 }}>{t(`quickOrder.status_${order.status}`)}</span>
          {order.work_order_number && <span style={{ fontSize: 11, color: '#aaa' }}>{t('quickOrder.workOrder', { number: order.work_order_number })}</span>}
          {order.bom_changed && <BomChangedBadge t={t} />}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {!isReadOnly() && <button onClick={duplicate} style={topBtn}>{t('quickOrder.duplicate')}</button>}
          {editable && <button onClick={remove} style={topBtn}>{t('quickOrder.delete')}</button>}
          {editable && (
            <button onClick={save} disabled={saving || !dirty}
              style={{ ...topBtn, background: dirty ? ACCENT : 'rgba(255,255,255,0.08)', color: '#fff', border: 'none', fontWeight: 600 }}>
              {saving ? t('common.saving') : dirty ? t('common.save') : t('quickOrder.saved')}
            </button>
          )}
          {editable && (
            <button onClick={startSend} disabled={saving || sending || !inputs || engineOutdated}
              style={{ ...topBtn, background: '#2A6ACC', color: '#fff', border: 'none', fontWeight: 600, opacity: engineOutdated ? 0.5 : 1 }}>
              {sending ? t('quickOrder.sending') : t('quickOrder.sendToFactory')}
            </button>
          )}
        </div>
      </div>

      <div className="app-content" style={{ maxWidth: 1240, margin: '0 auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {error && <div style={{ padding: 10, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13 }}>{error}</div>}
        {!editable && <div style={{ padding: 10, background: '#fff6e0', color: '#8a6200', borderRadius: 8, fontSize: 13 }}>{t('quickOrder.readOnlyNote')}</div>}
        {editable && engineOutdated && (
          <div role="alert" data-engine-outdated style={{ padding: 12, background: '#e8f0fd', color: '#1d4f9a', borderRadius: 8, fontSize: 13, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1 }}>{t('quickOrder.engineOutdated')}</span>
            <button type="button" style={btn} onClick={() => window.location.reload()}>{t('quickOrder.refresh')}</button>
          </div>
        )}
        {editable && unpricedBlock && (
          <div role="alert" data-unpriced-blocked style={{ padding: 12, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('quickOrder.unpricedBlocked')}</div>
            <UnpricedList materials={unpricedBlock} />
          </div>
        )}
        {editable && showIssues && issues.length > 0 && (
          <div role="alert" style={{ padding: 12, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('quickOrder.issuesTitle')}</div>
            <ul style={{ margin: 0, paddingInlineStart: 18 }}>
              {issues.map((i, n) => {
                const at = i.line != null ? order.lines.findIndex(l => String(lineKey(l)) === String(i.line)) : -1
                return <li key={n}>{at >= 0 ? `${t('quickOrder.lineN', { n: at + 1 })}: ` : ''}{t(`quickOrder.issue_${i.code}`)}</li>
              })}
            </ul>
          </div>
        )}

        <fieldset disabled={!editable} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={card}>
            <h3 style={h3}>{t('quickOrder.orderDefaults')}</h3>
            <div className="qo-grid">
              <Field label={t('quickOrder.client')}>
                <select style={inputStyle} value={order.client} onChange={e => update({ client: Number(e.target.value), project: null })}>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.project')}>
                <select style={inputStyle} value={order.project ?? ''} onChange={e => update({ project: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{t('quickOrder.noProject')}</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.heightStandard')}>
                <select style={inputStyle} value={standard.id} onChange={e => update({ height_standard_id: e.target.value })}>
                  {heightStandards.standards.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.openingStyle')}>
                <select style={inputStyle} value={order.opening_style} onChange={e => update({ opening_style: e.target.value })}>
                  {['handle', 'gola', 'push'].map(s => <option key={s} value={s}>{t(`quickOrder.opening_${s}`)}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.carcassMaterial')}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Swatch mat={materialsById[order.carcass_material]} size={32} />
                  <MaterialSelect value={order.carcass_material} onChange={v => update({ carcass_material: v })} materials={boards} emptyLabel={t('quickOrder.pick')} />
                </div>
              </Field>
              <Field label={t('quickOrder.frontMaterial')}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Swatch mat={materialsById[order.front_material]} size={32} />
                  <MaterialSelect value={order.front_material} onChange={v => update({ front_material: v })} materials={boards} emptyLabel={t('quickOrder.pick')} />
                </div>
              </Field>
              <Field label={t('quickOrder.drawerSystem')}>
                <select style={inputStyle} value={order.drawer_system ?? ''} onChange={e => update({ drawer_system: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{t('quickOrder.defaultDrawerSystem')}</option>
                  {drawerSystems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.countertop')}>
                <MaterialSelect value={order.countertop_material} onChange={v => update({ countertop_material: v })} materials={worktops} emptyLabel={t('quickOrder.noCountertop')} />
              </Field>
              <Field label={t('quickOrder.countertopMeters')}>
                <input style={inputStyle} type="number" min="0" step="0.1" value={order.countertop_meters ?? 0} onChange={e => update({ countertop_meters: e.target.value })} />
              </Field>
              <Field label={t('quickOrder.skirtingMeters')}>
                <input style={inputStyle} type="number" min="0" step="0.1" value={order.skirting_meters ?? 0} onChange={e => update({ skirting_meters: e.target.value })} />
              </Field>
            </div>
          </section>

          <section style={card}>
            <h3 style={h3}>{t('quickOrder.lines')}</h3>
            <div className="qo-line qo-line-head" style={{ padding: '0 0 6px' }}>
              <span style={{ gridArea: 'name' }}>{t('quickOrder.item')}</span>
              <span style={{ gridArea: 'w' }}>{t('quickOrder.width')}</span>
              <span style={{ gridArea: 'h' }}>{t('quickOrder.height')}</span>
              <span style={{ gridArea: 'd' }}>{t('quickOrder.depth')}</span>
              <span style={{ gridArea: 'qty' }}>{t('quickOrder.qty')}</span>
              <span style={{ gridArea: 'hinge' }}>{t('quickOrder.hinge')}</span>
              <span style={{ gridArea: 'light' }}>{t('quickOrder.lighting')}</span>
              <span style={{ gridArea: 'front' }}>{t('quickOrder.front')}</span>
              <span style={{ gridArea: 'price', textAlign: 'end' }}>{t('quickOrder.linePrice')}</span>
            </div>
            {order.lines.length === 0 && <div style={{ color: '#999', fontSize: 13, padding: '12px 0' }}>{t('quickOrder.noLines')}</div>}
            {order.lines.map(line => (
              <LineRow key={lineKey(line)} line={line} ctx={ctx} orderFront={materialsById[order.front_material]} templates={templates} materialsById={materialsById} boards={boards}
                accessories={accessories} accessoriesById={accessoriesById}
                priced={linePrices?.[lineKey(line)]} showCosts={showCosts} t={t}
                flagged={showIssues && issueLines.has(lineKey(line))}
                onChange={patch => updateLine(lineKey(line), patch)}
                onRemove={() => update({ lines: order.lines.filter(l => lineKey(l) !== lineKey(line)) })} />
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <select style={{ ...inputStyle, width: 160 }} value={pickGroup} onChange={e => { setPickGroup(e.target.value); setPickTemplate('') }}>
                {CATALOG_GROUPS.map(g => <option key={g} value={g}>{t(`quickOrder.group_${g}`)}</option>)}
              </select>
              <select style={{ ...inputStyle, width: 260 }} value={pickTemplate} onChange={e => setPickTemplate(e.target.value)}>
                <option value="">{t('quickOrder.pickCabinet')}</option>
                {groupTemplates.map(tp => <option key={tp.id} value={tp.id}>{tp.label}</option>)}
              </select>
              <button type="button" onClick={addLine} disabled={!pickTemplate} style={{ ...btn, background: ACCENT, color: '#fff', border: 'none' }}>{t('quickOrder.addLine')}</button>
            </div>
          </section>

          <section style={card}>
            <h3 style={h3}>{t('quickOrder.extras')}</h3>
            {(order.extras || []).map((x, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                <input style={{ ...inputStyle, flex: 3 }} placeholder={t('quickOrder.extraLabel')} value={x.label || ''} onChange={e => update({ extras: order.extras.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) })} />
                <input style={{ ...inputStyle, flex: 1 }} type="number" min="0" value={x.qty ?? 1} onChange={e => update({ extras: order.extras.map((y, j) => (j === i ? { ...y, qty: Number(e.target.value) } : y)) })} />
                <input style={{ ...inputStyle, flex: 1 }} type="number" min="0" step="0.01" value={x.unitPrice ?? 0} onChange={e => update({ extras: order.extras.map((y, j) => (j === i ? { ...y, unitPrice: Number(e.target.value) } : y)) })} />
                <button type="button" style={btn} onClick={() => update({ extras: order.extras.filter((_, j) => j !== i) })}>×</button>
              </div>
            ))}
            <button type="button" style={btn} onClick={() => update({ extras: [...(order.extras || []), { label: '', qty: 1, unitPrice: 0 }] })}>{t('quickOrder.addExtra')}</button>
          </section>

          {showCosts && (
            <section style={card}>
              <h3 style={h3}>{t('quickOrder.costSettings')}</h3>
              <div className="qo-grid">
                <Field label={t('quickOrder.marginPct')}>
                  <input style={inputStyle} type="number" min="0" max="100" value={order.margin_pct ?? 30} onChange={e => update({ margin_pct: e.target.value })} />
                </Field>
                <Field label={t('quickOrder.discountPct')}>
                  <input style={inputStyle} type="number" min="0" max="100" value={order.discount?.value ?? 0}
                    onChange={e => update({ discount: Number(e.target.value) > 0 ? { type: 'percent', value: Number(e.target.value) } : {} })} />
                </Field>
                {Object.keys(DEFAULT_PRICES).filter(k => !k.endsWith('_m2')).map(k => (
                  <Field key={k} label={k}>
                    <input style={inputStyle} type="number" min="0" step="0.01" value={order.rates?.[k] ?? DEFAULT_PRICES[k]}
                      onChange={e => update({ rates: { ...(order.rates || {}), [k]: Number(e.target.value) } })} />
                  </Field>
                ))}
              </div>
            </section>
          )}
        </fieldset>

        <section style={{ ...card, position: 'sticky', bottom: 12, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'baseline' }}>
          {priced?.error && <span style={{ color: '#c33', fontSize: 13 }}>{priced.error}</span>}
          {!draft && <LockedTotals order={order} showCosts={showCosts} t={t} />}
          {priced && !priced.error && priced.price != null && (
            <>
              <Total label={t('quickOrder.total')} value={money(priced.price)} big />
              <Total label={t('quickOrder.vat')} value={money(priced.vat)} />
              {priced.orderItemsPrice > 0 && <Total label={t('quickOrder.orderItems')} value={money(priced.orderItemsPrice)} />}
              {showCosts && <Total label={t('quickOrder.cost')} value={money(priced.cost)} />}
              {showCosts && <Total label={t('quickOrder.margin')} value={`${money(priced.margin)} · ${t('quickOrder.marginOfPrice', { pct: priced.marginPct })}`} />}
            </>
          )}
        </section>
      </div>

      {confirmSend && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000, padding: 16 }}>
          <div style={{ ...card, maxWidth: 420, width: '100%' }}>
            <h3 style={{ ...h3, fontSize: 16 }}>{t('quickOrder.sendTitle', { ref: order.reference })}</h3>
            <div style={{ fontSize: 28, fontWeight: 800, color: DARK, margin: '8px 0' }}>{money(confirmSend.price_total)}</div>
            <p style={{ fontSize: 13, color: '#555', lineHeight: 1.5 }}>
              {t('quickOrder.sendBody', { price: money(confirmSend.price_total), vat: money(confirmSend.vat_amount) })}
            </p>
            {confirmSend.unpriced.length > 0 && (
              <div data-unpriced-warning style={{ marginTop: 10, padding: 10, background: '#fff6e0', color: '#8a6200', borderRadius: 8, fontSize: 13 }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('quickOrder.unpricedWarning')}</div>
                <UnpricedList materials={confirmSend.unpriced} />
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8, fontWeight: 600 }}>
                  <input type="checkbox" checked={acceptUnpriced} onChange={e => setAcceptUnpriced(e.target.checked)} />
                  {t('quickOrder.unpricedAccept')}
                </label>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button type="button" style={btn} disabled={sending} onClick={() => setConfirmSend(null)}>{t('quickOrder.cancel')}</button>
              <button type="button" disabled={sending || (confirmSend.unpriced.length > 0 && !acceptUnpriced)} onClick={send}
                style={{ ...btn, background: '#2A6ACC', color: '#fff', border: 'none', fontWeight: 600,
                  opacity: sending || (confirmSend.unpriced.length > 0 && !acceptUnpriced) ? 0.5 : 1 }}>
                {sending ? t('quickOrder.sending') : t('quickOrder.sendConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function UnpricedList({ materials }) {
  return (
    <ul style={{ margin: 0, paddingInlineStart: 18 }}>
      {materials.map(m => <li key={m.sku}><strong>{m.sku}</strong> · {m.name}</li>)}
    </ul>
  )
}

// A sent order: the locked price, and for cost users the cost it was sent at,
// the cost now (after factory BOM edits), the difference and the margin left.
function LockedTotals({ order, showCosts, t }) {
  const price = Number(order.price_locked ?? order.price_total) || 0
  const net = price - (Number(order.vat_amount) || 0)
  const original = Number(order.original_cost) || 0
  const current = Number(order.current_cost) || 0
  const margin = net - current
  const pct = net > 0 ? Math.round((margin / net) * 1000) / 10 : 0
  const diff = current - original
  return (
    <>
      <Total label={t('quickOrder.lockedPrice')} value={money(price)} big />
      <Total label={t('quickOrder.vat')} value={money(order.vat_amount)} />
      {showCosts && order.original_cost != null && (
        <>
          <Total label={t('quickOrder.originalCost')} value={money(original)} />
          <Total label={t('quickOrder.currentCost')} value={money(current)} />
          <Total label={t('quickOrder.costDifference')} value={`${diff > 0 ? '+' : ''}${money(diff)}`} tone={diff > 0 ? '#c33' : diff < 0 ? '#2a8a4a' : undefined} />
          <Total label={t('quickOrder.margin')} value={`${money(margin)} · ${t('quickOrder.marginOfPrice', { pct })}`} />
        </>
      )}
    </>
  )
}

function Total({ label, value, big, tone }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: '#888', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: big ? 22 : 15, fontWeight: 700, color: tone || DARK }}>{value}</div>
    </div>
  )
}

function LineRow({ line, ctx, orderFront, templates, materialsById, boards, accessories, accessoriesById, priced, showCosts, flagged, t, onChange, onRemove }) {
  const tpl = lineTemplate(line, templates)
  const frontMat = materialsById[line.front_material] || orderFront
  const takesHinge = ctx ? lineTakesHingeSide(line, ctx) : false
  const [pickAcc, setPickAcc] = useState('')
  const addAccessory = () => {
    const acc = accessoriesById[pickAcc]
    if (!acc) return
    onChange({ accessories: [...(line.accessories || []), { accessory: acc.id, accessory_name: acc.name, qty: 1, spec: accessorySpec(acc), options: {} }] })
    setPickAcc('')
  }
  return (
    <div style={{ borderTop: '1px solid #eee', padding: '10px 0', ...(flagged ? { background: '#fff4f2', boxShadow: 'inset 3px 0 0 #c33' } : {}) }}>
      <div className="qo-line">
        <div style={{ gridArea: 'sw' }}><Swatch mat={frontMat} /></div>
        <div style={{ gridArea: 'name', fontSize: 13, fontWeight: 600, color: DARK }}>
          {tpl.label || `${line.subtype} ${line.width}`}
          <div style={{ fontSize: 11, color: '#999', fontWeight: 400 }}>{t(`quickOrder.group_${line.category}`)}</div>
        </div>
        <input style={{ ...inputStyle, gridArea: 'w' }} type="number" aria-label={t('quickOrder.width')} value={line.width ?? ''} onChange={e => onChange({ width: e.target.value })} />
        <input style={{ ...inputStyle, gridArea: 'h' }} type="number" aria-label={t('quickOrder.height')} placeholder={String(tpl.height ?? '')} value={line.height ?? ''} onChange={e => onChange({ height: e.target.value || null })} />
        <input style={{ ...inputStyle, gridArea: 'd' }} type="number" aria-label={t('quickOrder.depth')} placeholder={String(tpl.depth ?? '')} value={line.depth ?? ''} onChange={e => onChange({ depth: e.target.value || null })} />
        <input style={{ ...inputStyle, gridArea: 'qty' }} type="number" min="1" aria-label={t('quickOrder.qty')} value={line.qty} onChange={e => onChange({ qty: Math.max(1, Number(e.target.value) || 1) })} />
        {takesHinge ? (
          <div style={{ display: 'flex', gridArea: 'hinge' }}>
            {['left', 'right'].map(side => {
              const on = line.hinge_side === side
              return (
                <button key={side} type="button" onClick={() => onChange({ hinge_side: side })}
                  style={{ ...btn, flex: 1, padding: '6px 0', borderRadius: side === 'left' ? '6px 0 0 6px' : '0 6px 6px 0', background: on ? DARK : '#fff', color: on ? '#fff' : '#555' }}>
                  {side === 'left' ? 'L' : 'R'}
                </button>
              )
            })}
          </div>
        ) : <span style={{ gridArea: 'hinge', color: '#ccc', fontSize: 12, textAlign: 'center' }}>—</span>}
        <select style={{ ...inputStyle, gridArea: 'light' }} aria-label={t('quickOrder.lighting')} value={line.lighting || 'none'} onChange={e => onChange({ lighting: e.target.value })}>
          {['none', 'interior', 'under', 'both'].map(v => <option key={v} value={v}>{t(`quickOrder.lighting_${v}`)}</option>)}
        </select>
        <div style={{ gridArea: 'front', minWidth: 0 }}><MaterialSelect value={line.front_material} onChange={v => onChange({ front_material: v })} materials={boards} emptyLabel={t('quickOrder.orderFront')} /></div>
        <div style={{ gridArea: 'price', textAlign: 'end', fontSize: 13, fontWeight: 700 }}>
          {priced ? money(priced.price) : '…'}
          {showCosts && priced && priced.cost != null && <div style={{ fontSize: 11, color: '#999', fontWeight: 400 }}>{t('quickOrder.costShort')} {money(priced.cost)}</div>}
        </div>
        <button type="button" style={{ ...btn, gridArea: 'del', padding: '4px 8px' }} aria-label={t('quickOrder.removeLine')} onClick={onRemove}>×</button>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6, paddingInlineStart: 52 }}>
        {(line.accessories || []).map((a, i) => (
          <span key={i} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12, whiteSpace: 'nowrap', background: '#f3efe8', borderRadius: 12, padding: '2px 4px 2px 10px' }}>
            {a.accessory_name || a.spec?.name || accessoriesById[a.accessory]?.name}
            <input type="number" min="1" value={a.qty} style={{ width: 44, ...inputStyle, padding: '2px 4px' }}
              onChange={e => onChange({ accessories: line.accessories.map((b, j) => (j === i ? { ...b, qty: Math.max(1, Number(e.target.value) || 1) } : b)) })} />
            <button type="button" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#999' }}
              onClick={() => onChange({ accessories: line.accessories.filter((_, j) => j !== i) })}>×</button>
          </span>
        ))}
        <select style={{ ...inputStyle, width: 200, padding: '4px 6px', fontSize: 12 }} value={pickAcc} onChange={e => setPickAcc(e.target.value)}>
          <option value="">{t('quickOrder.addAccessory')}</option>
          {accessories.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {pickAcc && <button type="button" style={{ ...btn, padding: '4px 10px', fontSize: 12 }} onClick={addAccessory}>{t('quickOrder.add')}</button>}
        <input style={{ ...inputStyle, flex: 1, minWidth: 160, padding: '4px 8px', fontSize: 12 }} placeholder={t('quickOrder.notes')} value={line.notes || ''} onChange={e => onChange({ notes: e.target.value })} />
      </div>
    </div>
  )
}

const card = { background: '#fff', borderRadius: 12, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }
const h3 = { margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: DARK }
const btn = { padding: '7px 14px', border: '1px solid #ddd', borderRadius: 6, background: '#fff', cursor: 'pointer', fontSize: 13 }
const topBtn = { padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }
