import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Logo from '../../components/Logo'
import { canSeeCosts, getRole, isReadOnly } from '../../api/auth'
import {
  getQuickOrder, saveQuickOrder, deleteQuickOrder, duplicateQuickOrder, confirmQuickOrder, reopenQuickOrder, sendQuickOrder, loadEngineInputs, loadClients,
  loadCabinetUsage, createClient, loadClientProjects,
} from '../../api/quickOrders'
import { useTranslation } from '../../i18n/LanguageContext'
import { buildLibrary } from '../kitchen_planner/cabinetLibrary'
import { forceHttps } from '../kitchen_planner/textureMap'
import { accessorySpec } from '../kitchen_planner/accessories'
import { DEFAULT_PRICES } from '../kitchen_planner/pricingEngine'
import { BLIND_PANEL_WIDTH } from '../kitchen_planner/blindCorner'
import {
  catalogTemplates, fixedDimension, isBlindLine, itemTypeFor, lineSizes, lineTakesHingeSide, lineTemplate, orderCabinets,
  orderProjectDefaults, orderStandard,
} from './quickOrderAdapter'
import { searchableTemplates } from './cabinetSearch'
import { draftIssues } from './quickOrderQuote'
import { errorText, issueShort, issueSummary, serverIssues } from './issueMessages'
import CabinetPicker, { templateTag } from './CabinetPicker'
import { quoteOrder } from './quickOrderQuote'
import { ENGINE_VERSION } from './engineVersion'
import BomChangedBadge from './BomChangedBadge'
import ContractTab from '../kitchen_planner/ContractTab'
import QuickOrderProposal from './QuickOrderProposal'
import { saleDocument } from './saleDocument'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const money = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const byId = (rows) => Object.fromEntries((rows || []).map(r => [r.id, r]))
const lineKey = (line) => line.id ?? line.uid
const sameIssue = (a, b) => a.code === b.code && String(a.line ?? '') === String(b.line ?? '') && a.field === b.field
let uidSeq = 0
const newUid = () => `n${Date.now().toString(36)}${uidSeq++}`

const RESPONSIVE_CSS = `
.qo-invalid input, .qo-invalid select, input.qo-invalid, .qo-invalid button { border-color: #c33 !important; box-shadow: 0 0 0 1px #c33; }
.qo-field-msg { color: #c33; font-size: 10.5px; font-weight: 600; line-height: 1.25; margin-top: 3px; }
.qo-issue-link { background: none; border: none; padding: 0; color: #a33; cursor: pointer; text-align: start; font: inherit; text-decoration: underline; text-decoration-color: rgba(170,51,51,.35); }
.qo-line { display: grid; gap: 8px; align-items: center;
  grid-template-columns: 44px minmax(130px, 1.3fr) repeat(3, 66px) 52px 84px 100px minmax(110px, 1fr) minmax(110px, 1fr) 84px 28px;
  grid-template-areas: "sw name w h d qty hinge light carc front price del"; }
.qo-line-head { font-size: 10px; font-weight: 700; color: #999; text-transform: uppercase; letter-spacing: .06em; }
.qo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
@media (max-width: 1100px) {
  .qo-line { grid-template-columns: 44px repeat(4, minmax(0, 1fr)) 32px;
    grid-template-areas: "sw name name name price del" ". w h d qty ." ". hinge light light . ." ". carc carc front front ."; }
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

function Field({ label, children, field, issue, t }) {
  return (
    <label data-qo-field={field} className={issue ? 'qo-invalid' : undefined}
      style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: '#777', fontWeight: 600 }}>
      {label}
      {children}
      {issue && <span className="qo-field-msg" role="alert">{issueShort(issue, t)}</span>}
    </label>
  )
}

// A line's cell with its field's issue: red border and the short message under it.
function Cell({ area, line, field, issue, t, children, style }) {
  return (
    <div style={{ gridArea: area, minWidth: 0, ...style }} data-qo-line={line} data-qo-field={field} className={issue ? 'qo-invalid' : undefined}>
      {children}
      {issue && <div className="qo-field-msg" role="alert">{issueShort(issue, t)}</div>}
    </div>
  )
}

// Focus the input an issue is about: a line's field, or the order header's.
function focusIssue(issue) {
  const sel = issue.line != null
    ? `[data-qo-line="${issue.line}"][data-qo-field="${issue.field}"]`
    : `[data-qo-field="${issue.field}"]`
  const box = issue.field === 'cabinet_search' ? document.getElementById('qo-cabinet-search') : document.querySelector(sel)
  if (!box) return
  const el = box.matches('input, select, button, textarea') ? box : box.querySelector('input, select, button, textarea')
  box.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (el) setTimeout(() => { el.focus({ preventScroll: true }); if (el.select) el.select() }, 250)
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
  // How often the company uses each cabinet (most used first in the box).
  const [usage, setUsage] = useState(null)
  // The "+ New customer" form, open while not null.
  const [newClient, setNewClient] = useState(null)
  const [savingClient, setSavingClient] = useState(false)
  // Where the keyboard goes next: { key, field } of a line input, or 'search'.
  const [focusNext, setFocusNext] = useState(null)
  // Which checks are shown in the summary: null (none yet), 'draft' (after a
  // save) or 'send' (before the proposal). Field marks for sizes show live.
  const [checkLevel, setCheckLevel] = useState(null)
  // Issues the server reported on the last save or send (cleared on edit).
  const [serverProblems, setServerProblems] = useState([])
  const summaryRef = useRef(null)
  // The dialog that locks the price (contract signed), and the one that sends.
  const [confirmSend, setConfirmSend] = useState(null)
  const [factoryDialog, setFactoryDialog] = useState(false)
  // order → proposal → contract, as in the kitchen planner.
  const [tab, setTab] = useState('order')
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
      .catch(e => alive && setError(errorText(e, t)))
    // Only orders the list; without it the box keeps catalog order.
    loadCabinetUsage().then(u => alive && setUsage(u)).catch(() => {})
    return () => { alive = false }
  }, [id])

  // The picked customer's projects, for the project picker.
  const [projects, setProjects] = useState([])
  const clientId = order?.client
  useEffect(() => {
    let alive = true
    setProjects([])
    if (clientId) loadClientProjects(clientId).then(list => alive && setProjects(list)).catch(() => {})
    return () => { alive = false }
  }, [clientId])

  // Order-entry keyboard flow: cabinet → width → height → qty → next line's cabinet.
  useEffect(() => {
    if (!focusNext) return
    const el = focusNext === 'search'
      ? document.getElementById('qo-cabinet-search')
      : document.querySelector(`[data-qo-line="${focusNext.key}"][data-qo-field="${focusNext.field}"]`)
    if (el) { el.focus(); if (el.select) el.select() }
    setFocusNext(null)
  }, [focusNext, order])

  const editable = order?.status === 'draft' && !isReadOnly()
  const update = (patch) => { setOrder(o => ({ ...o, ...patch })); setDirty(true); setServerProblems([]) }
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
  const searchable = useMemo(() => searchableTemplates(library), [library])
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
      console.error(e) // eslint-disable-line no-console
      return { error: t('quickOrder.err_engine'), issues: [] }
    }
  }
  const draft = order?.status === 'draft'
  const priced = useMemo(() => (draft ? computePrice(debouncedOrder) : null), // eslint-disable-line react-hooks/exhaustive-deps
    [draft, debouncedOrder, inputs])
  const lockedLines = useMemo(() => Object.fromEntries((order?.lines || []).map(l => [lineKey(l), { price: l.line_price, cost: l.line_cost }])), [order])
  const linePrices = draft ? priced?.lines : lockedLines
  const issues = priced?.issues || []
  // Sizes and quantities are checked as they are typed; the rest on save/send.
  const liveDraft = useMemo(() => (order && draft ? draftIssues(order) : []), [order, draft])
  const shown = useMemo(() => {
    const base = checkLevel === 'send' ? [...liveDraft, ...issues.filter(i => !liveDraft.some(d => sameIssue(d, i)))] : liveDraft
    return [...base, ...serverProblems.filter(i => !base.some(d => sameIssue(d, i)))]
  }, [checkLevel, liveDraft, issues, serverProblems])
  const fieldIssue = (line, field) => shown.find(i => (line == null ? i.line == null : String(i.line) === String(line)) && i.field === field)
  const summaryIssues = checkLevel || serverProblems.length ? shown : []
  // This page's engine is older than the server's: sending would be refused.
  const engineOutdated = outdated || Boolean(inputs?.engine_version && inputs.engine_version !== ENGINE_VERSION)
  const issueLines = new Set(summaryIssues.map(i => i.line).filter(k => k != null))

  // An older draft may have left height or depth empty (= the catalog's): fill
  // them with the cabinet's own, as a new line gets them.
  useEffect(() => {
    if (!ctx || !order || order.status !== 'draft') return
    if (!order.lines.some(l => l.height == null || l.height === '' || l.depth == null || l.depth === '')) return
    setOrder(o => ({ ...o, lines: o.lines.map(l => {
      if (!(l.height == null || l.height === '' || l.depth == null || l.depth === '')) return l
      try {
        const sizes = lineSizes(l, ctx)
        return { ...l, height: l.height == null || l.height === '' ? sizes.height : l.height, depth: l.depth == null || l.depth === '' ? sizes.depth : l.depth }
      } catch { return l }
    }) }))
  }, [ctx]) // eslint-disable-line react-hooks/exhaustive-deps

  const addLine = (tpl) => {
    if (!tpl) return
    const uid = newUid()
    const line = {
      uid, item_type: itemTypeFor(tpl), category: tpl.category, subtype: tpl.subtype,
      width: tpl.width, height: null, depth: null, qty: 1, hinge_side: '', lighting: 'none',
      // A blind corner's side has no default (chosen before sending, like the
      // hinge side); its blind width is the planner's 650 until changed.
      options: { templateId: tpl.id }, accessories: [], notes: '',
    }
    // Every size filled in, as the cabinet gets them (the planner does the same on drop).
    Object.assign(line, lineSizes(line, ctx))
    update({ lines: [...order.lines, line] })
    setFocusNext({ key: uid, field: 'width' })
  }

  const saveNewClient = async () => {
    if (!newClient?.name?.trim()) return
    setSavingClient(true); setError(null)
    try {
      const { name, phone, email, address } = newClient
      const made = await createClient({ name: name.trim(), phone: phone.trim(), email: email.trim(), address: address.trim() })
      setClients(cs => [...cs, { ...made, projects: [] }])
      update({ client: made.id, project: null })
      setNewClient(null)
    } catch (e) {
      setError(e.body?.name ? t('quickOrder.issue_customer_name') : errorText(e, t))
    }
    setSavingClient(false)
  }

  // Saves the draft; returns the saved order (or null on failure).
  const save = async () => {
    // Priced from the order as it is now, not the debounced preview.
    // Checked here first: the server checks again, as a backup.
    if (draftIssues(order).length) { showSummary('draft'); return null }
    const priced = computePrice(order)
    if (!priced || priced.error) { setError(priced?.error || t('quickOrder.err_engine')); return null }
    if (priced.price == null) { showSummary('send'); return null }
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
      setCheckLevel(null)
    } catch (e) {
      const found = serverIssues(e.body, order.lines)
      if (found.length) { setServerProblems(found); showSummary('draft') } else setError(errorText(e, t))
    }
    setSaving(false)
    return saved
  }

  // A saved, complete draft and its price; otherwise shows what is missing on
  // the order's tab and returns null.
  const readyDraft = async () => {
    const back = (show) => { setTab('order'); show?.(); return null }
    const saved = dirty ? await save() : order
    if (!saved) return back()
    const q = computePrice(saved)
    if (!q || q.error) return back(() => setError(q?.error || t('quickOrder.err_engine')))
    if (q.issues.length) return back(() => showSummary('send'))
    setCheckLevel(null)
    return { saved, q }
  }

  // The proposal and the contract show a complete, saved order only.
  const goTo = async (next) => {
    if (next !== 'order' && editable && !(await readyDraft())) return
    setTab(next)
    window.scrollTo(0, 0)
  }

  // Confirm: the customer signed. The server prices the order again and refuses
  // if its totals differ from the ones confirmed here; then the price is locked.
  const startConfirm = async () => {
    const ready = await readyDraft()
    if (!ready) return
    const { q } = ready
    setUnpricedBlock(null)
    if (q.unpriced?.length && !showCosts) { setTab('order'); setUnpricedBlock(q.unpriced); return }
    setAcceptUnpriced(false)
    setConfirmSend({ price_total: q.price, vat_amount: q.vat, cost_total: q.cost, unpriced: q.unpriced || [] })
  }

  const confirmOrder = async () => {
    const { unpriced, ...totals } = confirmSend
    setSending(true); setError(null)
    try {
      setOrder(await confirmQuickOrder(order.id, {
        ...totals, engine_version: ENGINE_VERSION, ...(unpriced.length ? { accept_unpriced: acceptUnpriced } : {}),
      }))
    } catch (e) {
      setTab('order')
      if (e.code === 'engine_outdated') {
        setOutdated(true)
      } else if (e.code === 'unpriced_blocked') {
        setUnpricedBlock(e.materials || [])
      } else if (e.code === 'unpriced_materials') {
        setError(t('quickOrder.err_unpriced_materials'))
      } else if (e.status === 409 && order.status === 'draft') {
        setError(t('quickOrder.priceMismatch'))
        const [o, inp] = await Promise.all([getQuickOrder(order.id), loadEngineInputs()]).catch(() => [null, null])
        if (o && inp) { setOrder(o); setInputs(inp) }
      } else if (e.issues) {
        setServerProblems(serverIssues(e.body, order.lines))
        showSummary('send')
      } else {
        setError(errorText(e, t))
      }
    }
    setSending(false)
    setConfirmSend(null)
  }

  const sendToFactory = async () => {
    setSending(true); setError(null)
    try {
      setOrder(await sendQuickOrder(order.id, { engine_version: ENGINE_VERSION }))
      setTab('order')
    } catch (e) {
      if (e.code === 'engine_outdated') setOutdated(true)
      else if (e.issues) setError([t('quickOrder.err_reopenToFix'), ...serverIssues(e.body, order.lines).map(i => issueSummary(i, order.lines, lineLabel, t))].join(' '))
      else setError(errorText(e, t))
    }
    setSending(false)
    setFactoryDialog(false)
  }

  const reopen = async () => {
    if (!window.confirm(t('quickOrder.confirmReopen'))) return
    setError(null)
    try { setOrder(await reopenQuickOrder(order.id)); setDirty(false); setTab('order') } catch (e) { setError(errorText(e, t)) }
  }

  const showSummary = (level) => {
    setCheckLevel(level)
    setTimeout(() => summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0)
  }
  const lineLabel = (line) => lineTemplate(line, templates).label || `${line.subtype || ''} ${line.width || ''}`.trim()

  const remove = async () => {
    if (!window.confirm(t('quickOrder.confirmDelete'))) return
    try { await deleteQuickOrder(order.id); navigate('/quick-order') } catch (e) { setError(errorText(e, t)) }
  }

  const duplicate = async () => {
    try { const copy = await duplicateQuickOrder(order.id); navigate(`/quick-order/${copy.id}`) } catch (e) { setError(errorText(e, t)) }
  }

  const confirmed = order?.status === 'confirmed'
  // What the customer sees; kept while the contract is open, so it isn't lost.
  const saleDoc = order && ctx && tab !== 'order'
    ? saleDocument(order, { quote: draft ? computePrice(order) : null, materialsById, label: lineLabel }) : null
  const contractCabinets = saleDoc
    ? orderCabinets(order, ctx).map((c, i) => ({ ...c, id: i + 1, material: [c.carcassMaterialName, c.frontMaterialName].filter(Boolean).join(' / ') || c.material }))
    : []
  const client = clients.find(c => c.id === order?.client)
  const customer = { name: client?.name || order?.client_name || '', phone: client?.phone || '', address: client?.address || '', email: client?.email || '', notes: '' }

  const dir = language === 'ar' ? 'rtl' : 'ltr'
  if (!order) {
    return <div dir={dir} style={{ padding: 40, fontFamily: "'Inter', sans-serif", color: error ? '#c33' : '#888' }}>{error || t('common.loading')}</div>
  }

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
          {editable && tab !== 'contract' && (
            <button onClick={() => goTo(tab === 'order' ? 'proposal' : 'contract')} disabled={saving || !inputs || engineOutdated} data-qo-next
              style={{ ...topBtn, background: '#2A6ACC', color: '#fff', border: 'none', fontWeight: 600, opacity: engineOutdated ? 0.5 : 1 }}>
              {t(tab === 'order' ? 'quickOrder.nextProposal' : 'quickOrder.nextContract')}
            </button>
          )}
          {editable && tab === 'contract' && (
            <button onClick={startConfirm} disabled={saving || sending || !inputs || engineOutdated} data-qo-confirm
              style={{ ...topBtn, background: '#2A8A4A', color: '#fff', border: 'none', fontWeight: 600, opacity: engineOutdated ? 0.5 : 1 }}>
              {t('quickOrder.confirmOrder')}
            </button>
          )}
          {confirmed && ['owner', 'admin'].includes(getRole()) && <button onClick={reopen} style={topBtn}>{t('quickOrder.reopen')}</button>}
          {confirmed && !isReadOnly() && (
            <button onClick={() => setFactoryDialog(true)} disabled={sending || engineOutdated} data-qo-send
              style={{ ...topBtn, background: '#2A6ACC', color: '#fff', border: 'none', fontWeight: 600, opacity: engineOutdated ? 0.5 : 1 }}>
              {sending ? t('quickOrder.sending') : t('quickOrder.sendToFactory')}
            </button>
          )}
        </div>
      </div>

      <div className="app-content" style={{ maxWidth: 1240, margin: '0 auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {error && <div style={{ padding: 10, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13 }}>{error}</div>}
        <nav data-qo-tabs style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {['order', 'proposal', 'contract'].map((k, i) => (
            <button key={k} type="button" onClick={() => goTo(k)} aria-current={tab === k ? 'step' : undefined} disabled={saving || !inputs}
              style={{ ...btn, fontWeight: 700, background: tab === k ? ACCENT : '#fff', color: tab === k ? '#fff' : '#555', borderColor: tab === k ? ACCENT : '#ddd' }}>
              {i + 1}. {t(`quickOrder.tab_${k}`)}
            </button>
          ))}
        </nav>
        {!editable && <div style={{ padding: 10, background: '#fff6e0', color: '#8a6200', borderRadius: 8, fontSize: 13 }}>{t(confirmed ? 'quickOrder.confirmedNote' : 'quickOrder.readOnlyNote')}</div>}
        {(editable || confirmed) && engineOutdated && (
          <div role="alert" data-engine-outdated style={{ padding: 12, background: '#e8f0fd', color: '#1d4f9a', borderRadius: 8, fontSize: 13, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1 }}>{t('quickOrder.engineOutdated')}</span>
            <button type="button" style={btn} onClick={() => window.location.reload()}>{t('quickOrder.refresh')}</button>
          </div>
        )}
        {tab === 'proposal' && saleDoc && <QuickOrderProposal order={order} doc={saleDoc} customer={customer} />}
        {tab === 'contract' && saleDoc && (
          <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', display: 'flex' }}>
            <ContractTab key={`${order.client}-${clients.length > 0}`} cabinets={contractCabinets} projectName={order.project_name || order.reference} grandTotal={saleDoc.total}
              customer={customer} countertopName={Number(order.countertop_meters) > 0 ? materialsById[order.countertop_material]?.name || '' : ''} defaultContractNo={order.reference} />
          </div>
        )}
        {tab === 'order' && editable && unpricedBlock && (
          <div role="alert" data-unpriced-blocked style={{ padding: 12, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('quickOrder.unpricedBlocked')}</div>
            <UnpricedList materials={unpricedBlock} />
          </div>
        )}
        {tab === 'order' && editable && summaryIssues.length > 0 && (
          <div role="alert" ref={summaryRef} data-qo-issues style={{ padding: 12, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13, border: '1px solid #f3c4bf' }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              {checkLevel === 'send' ? t('quickOrder.issuesTitle') : t('quickOrder.issuesTitleSave')}
            </div>
            <ul style={{ margin: 0, paddingInlineStart: 18, display: 'flex', flexDirection: 'column', gap: 3 }}>
              {summaryIssues.map((i, n) => (
                <li key={n}>
                  <button type="button" className="qo-issue-link" onClick={() => focusIssue(i)}>{issueSummary(i, order.lines, lineLabel, t)}</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <fieldset disabled={!editable} style={{ border: 'none', padding: 0, margin: 0, display: tab === 'order' ? 'flex' : 'none', flexDirection: 'column', gap: 16 }}>
          <section style={card}>
            <h3 style={h3}>{t('quickOrder.orderDefaults')}</h3>
            <div className="qo-grid">
              <Field label={t('quickOrder.client')} field="client" issue={fieldIssue(null, 'client')} t={t}>
                <select style={inputStyle} value={order.client ?? ''} data-qo-client
                  onChange={e => (e.target.value === 'new'
                    ? setNewClient({ name: '', phone: '', email: '', address: '' })
                    : update({ client: Number(e.target.value), project: null }))}>
                  {!order.client && <option value="">{t('quickOrder.pick')}</option>}
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value="new">{t('quickOrder.newCustomerOption')}</option>
                </select>
              </Field>
              <Field label={t('quickOrder.project')} field="project" issue={fieldIssue(null, 'project')} t={t}>
                <select style={inputStyle} value={order.project ?? ''} onChange={e => update({ project: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{t('quickOrder.noProject')}</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.heightStandard')} field="height_standard" issue={fieldIssue(null, 'height_standard')} t={t}>
                <select style={inputStyle} value={standard.id} onChange={e => update({ height_standard_id: e.target.value })}>
                  {heightStandards.standards.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.openingStyle')}>
                <select style={inputStyle} value={order.opening_style} onChange={e => update({ opening_style: e.target.value })}>
                  {['handle', 'gola', 'push'].map(s => <option key={s} value={s}>{t(`quickOrder.opening_${s}`)}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.carcassMaterial')} field="carcass_material" issue={fieldIssue(null, 'carcass_material')} t={t}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Swatch mat={materialsById[order.carcass_material]} size={32} />
                  <MaterialSelect value={order.carcass_material} onChange={v => update({ carcass_material: v })} materials={boards} emptyLabel={t('quickOrder.pick')} />
                </div>
              </Field>
              <Field label={t('quickOrder.frontMaterial')} field="front_material" issue={fieldIssue(null, 'front_material')} t={t}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Swatch mat={materialsById[order.front_material]} size={32} />
                  <MaterialSelect value={order.front_material} onChange={v => update({ front_material: v })} materials={boards} emptyLabel={t('quickOrder.pick')} />
                </div>
              </Field>
              <Field label={t('quickOrder.drawerSystem')} field="drawer_system" issue={fieldIssue(null, 'drawer_system')} t={t}>
                <select style={inputStyle} value={order.drawer_system ?? ''} onChange={e => update({ drawer_system: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">{t('quickOrder.defaultDrawerSystem')}</option>
                  {drawerSystems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label={t('quickOrder.countertop')} field="countertop_material" issue={fieldIssue(null, 'countertop_material')} t={t}>
                <MaterialSelect value={order.countertop_material} onChange={v => update({ countertop_material: v })} materials={worktops} emptyLabel={t('quickOrder.noCountertop')} />
              </Field>
              <Field label={t('quickOrder.countertopMeters')}>
                <input style={inputStyle} type="number" min="0" step="0.1" value={order.countertop_meters ?? 0} onChange={e => update({ countertop_meters: e.target.value })} />
              </Field>
              <Field label={t('quickOrder.skirtingMeters')}>
                <input style={inputStyle} type="number" min="0" step="0.1" value={order.skirting_meters ?? 0} onChange={e => update({ skirting_meters: e.target.value })} />
              </Field>
            </div>
            {newClient && (
              <div data-qo-new-client style={{ marginTop: 12, padding: 12, border: '1px solid #e6dccb', borderRadius: 8, background: '#fbf8f3' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: DARK, marginBottom: 8 }}>{t('quickOrder.newCustomer')}</div>
                <div className="qo-grid">
                  {['name', 'phone', 'email', 'address'].map(f => (
                    <Field key={f} label={`${t(`quickOrder.customer_${f}`)}${f === 'email' || f === 'address' ? ` (${t('quickOrder.optional')})` : ''}`}>
                      <input style={inputStyle} name={`qo-new-client-${f}`} type={f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text'} autoFocus={f === 'name'}
                        value={newClient[f]} onChange={e => setNewClient(c => ({ ...c, [f]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveNewClient() } }} />
                    </Field>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                  <button type="button" style={btn} onClick={() => setNewClient(null)}>{t('quickOrder.cancel')}</button>
                  <button type="button" disabled={savingClient || !newClient.name.trim()} onClick={saveNewClient}
                    style={{ ...btn, background: ACCENT, color: '#fff', border: 'none', fontWeight: 600, opacity: savingClient || !newClient.name.trim() ? 0.5 : 1 }}>
                    {savingClient ? t('common.saving') : t('quickOrder.createCustomer')}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section style={card}>
            <h3 style={h3}>{t('quickOrder.lines')}</h3>
            <div className="qo-line qo-line-head" style={{ padding: '0 0 6px' }}>
              <span style={{ gridArea: 'name' }}>{t('quickOrder.item')}</span>
              <span style={{ gridArea: 'w' }}>{t('quickOrder.width')}</span>
              <span style={{ gridArea: 'h' }}>{t('quickOrder.height')}</span>
              <span style={{ gridArea: 'd' }}>{t('quickOrder.depth')}</span>
              <span style={{ gridArea: 'qty' }}>{t('quickOrder.qty')}</span>
              <span style={{ gridArea: 'hinge' }}>{t('quickOrder.hingeOrBlind')}</span>
              <span style={{ gridArea: 'light' }}>{t('quickOrder.lighting')}</span>
              <span style={{ gridArea: 'carc' }}>{t('quickOrder.carcass')}</span>
              <span style={{ gridArea: 'front' }}>{t('quickOrder.front')}</span>
              <span style={{ gridArea: 'price', textAlign: 'end' }}>{t('quickOrder.linePrice')}</span>
            </div>
            {order.lines.length === 0 && <div style={{ color: '#999', fontSize: 13, padding: '12px 0' }}>{t('quickOrder.noLines')}</div>}
            {order.lines.map(line => (
              <LineRow key={lineKey(line)} line={line} ctx={ctx} orderFront={materialsById[order.front_material]} templates={templates} materialsById={materialsById} boards={boards}
                onNext={field => setFocusNext(field === 'search' ? 'search' : { key: lineKey(line), field })}
                accessories={accessories} accessoriesById={accessoriesById}
                // No price for a line whose size can't be built yet (it would be the catalog size's).
                priced={liveDraft.some(i => String(i.line) === String(lineKey(line))) ? { invalid: true } : linePrices?.[lineKey(line)]} showCosts={showCosts} t={t}
                flagged={issueLines.has(lineKey(line))}
                issueFor={field => fieldIssue(lineKey(line), field)}
                onChange={patch => updateLine(lineKey(line), patch)}
                onRemove={() => update({ lines: order.lines.filter(l => lineKey(l) !== lineKey(line)) })} />
            ))}
            {editable && (
              // The next line: type a cabinet name here (every group at once).
              <div className="qo-line" data-qo-new-line style={{ borderTop: '1px solid #eee', padding: '10px 0' }}>
                <div style={{ gridArea: 'sw', fontSize: 18, color: '#C8902A', textAlign: 'center' }}>＋</div>
                <div style={{ gridColumn: '2 / -2', gridRow: 1 }}>
                  <CabinetPicker all={searchable} usage={usage} onPick={addLine} t={t} inputId="qo-cabinet-search" />
                </div>
              </div>
            )}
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

        <section style={{ ...card, position: 'sticky', bottom: 12, display: tab === 'order' ? 'flex' : 'none', gap: 24, flexWrap: 'wrap', alignItems: 'baseline' }}>
          {priced?.error && <span style={{ color: '#c33', fontSize: 13 }}>{priced.error}</span>}
          {!draft && <LockedTotals order={order} showCosts={showCosts} t={t} />}
          {draft && liveDraft.some(i => i.line != null) && <span data-qo-fix-to-price style={{ color: '#a33', fontSize: 13 }}>{t('quickOrder.fixToPrice')}</span>}
          {priced && !priced.error && priced.price != null && !(draft && liveDraft.some(i => i.line != null)) && (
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
            <h3 style={{ ...h3, fontSize: 16 }}>{t('quickOrder.confirmTitle', { ref: order.reference })}</h3>
            <div style={{ fontSize: 28, fontWeight: 800, color: DARK, margin: '8px 0' }}>{money(confirmSend.price_total)}</div>
            <p style={{ fontSize: 13, color: '#555', lineHeight: 1.5 }}>
              {t('quickOrder.confirmBody', { price: money(confirmSend.price_total), vat: money(confirmSend.vat_amount) })}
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
              <button type="button" disabled={sending || (confirmSend.unpriced.length > 0 && !acceptUnpriced)} onClick={confirmOrder}
                style={{ ...btn, background: '#2A8A4A', color: '#fff', border: 'none', fontWeight: 600,
                  opacity: sending || (confirmSend.unpriced.length > 0 && !acceptUnpriced) ? 0.5 : 1 }}>
                {sending ? t('common.saving') : t('quickOrder.confirmOrder')}
              </button>
            </div>
          </div>
        </div>
      )}
      {factoryDialog && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000, padding: 16 }}>
          <div style={{ ...card, maxWidth: 420, width: '100%' }}>
            <h3 style={{ ...h3, fontSize: 16 }}>{t('quickOrder.sendTitle', { ref: order.reference })}</h3>
            <p style={{ fontSize: 13, color: '#555', lineHeight: 1.5 }}>{t('quickOrder.sendBody', { price: money(order.price_locked) })}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button type="button" style={btn} disabled={sending} onClick={() => setFactoryDialog(false)}>{t('quickOrder.cancel')}</button>
              <button type="button" disabled={sending} onClick={sendToFactory} data-qo-send-confirm
                style={{ ...btn, background: '#2A6ACC', color: '#fff', border: 'none', fontWeight: 600, opacity: sending ? 0.5 : 1 }}>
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

function LineRow({ line, ctx, orderFront, templates, materialsById, boards, accessories, accessoriesById, priced, showCosts, flagged, issueFor, t, onChange, onRemove, onNext }) {
  const tpl = lineTemplate(line, templates)
  const frontMat = materialsById[line.front_material] || orderFront
  const takesHinge = ctx ? lineTakesHingeSide(line, ctx) : false
  const blind = isBlindLine(line, templates)
  const fixedDim = fixedDimension(line)
  const hasCarcass = line.item_type === 'cabinet' || line.item_type === 'custom'
  const key = lineKey(line)
  const setOption = (patch) => onChange({ options: { ...(line.options || {}), ...patch } })
  // Enter moves on like an order-entry screen: width → height → qty → next line.
  const enterTo = (next) => (e) => { if (e.key === 'Enter') { e.preventDefault(); onNext(next) } }
  const sideToggle = (value, onPick, label) => (
    <Cell area="hinge" line={key} field={label} issue={issueFor(label)} t={t} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ display: 'flex' }}>
        {['left', 'right'].map(side => {
          const on = value === side
          return (
            <button key={side} type="button" onClick={() => onPick(side)} aria-pressed={on} aria-label={`${t(`quickOrder.${label}`)} ${side}`}
              style={{ ...btn, flex: 1, padding: '6px 0', borderRadius: side === 'left' ? '6px 0 0 6px' : '0 6px 6px 0', background: on ? DARK : '#fff', color: on ? '#fff' : '#555' }}>
              {side === 'left' ? 'L' : 'R'}
            </button>
          )
        })}
      </div>
      {label === 'blindSide' && !issueFor(label) && <span style={{ fontSize: 10, color: '#999', textAlign: 'center' }}>{t('quickOrder.blindSide')}</span>}
    </Cell>
  )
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
          <div style={{ fontSize: 11, color: '#999', fontWeight: 400 }}>{tpl.label ? templateTag(tpl, t) : t(`quickOrder.group_${line.category}`)}</div>
        </div>
        {[['width', 'w', 'height'], ['height', 'h', 'qty'], ['depth', 'd', 'qty'], ['qty', 'qty', 'search']].map(([field, area, next]) => {
          const issue = issueFor(field)
          // A panel's thickness side is the material's: shown, not edited.
          const locked = field === fixedDim
          return (
            <div key={field} style={{ gridArea: area, minWidth: 0 }}>
              <input style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', ...(locked ? { background: '#f4f4f4', color: '#999' } : {}) }}
                className={issue ? 'qo-invalid' : undefined} aria-invalid={Boolean(issue)}
                type="number" min={field === 'qty' ? 1 : 0} step="1" readOnly={locked}
                aria-label={t(`quickOrder.${field}`)} data-qo-line={key} data-qo-field={field} onKeyDown={enterTo(next)}
                value={line[field] ?? ''} onChange={e => onChange({ [field]: e.target.value })} />
              {issue && <div className="qo-field-msg" role="alert">{issueShort(issue, t)}</div>}
            </div>
          )
        })}
        {blind
          ? sideToggle(line.options?.blindSide, side => setOption({ blindSide: side }), 'blindSide')
          : takesHinge
            ? sideToggle(line.hinge_side, side => onChange({ hinge_side: side }), 'hinge')
            : <span style={{ gridArea: 'hinge', color: '#ccc', fontSize: 12, textAlign: 'center' }}>—</span>}
        <select style={{ ...inputStyle, gridArea: 'light' }} aria-label={t('quickOrder.lighting')} value={line.lighting || 'none'} onChange={e => onChange({ lighting: e.target.value })}>
          {['none', 'interior', 'under', 'both'].map(v => <option key={v} value={v}>{t(`quickOrder.lighting_${v}`)}</option>)}
        </select>
        <Cell area="carc" line={key} field="carcass" issue={issueFor('carcass')} t={t}>
          {hasCarcass
            ? <MaterialSelect value={line.carcass_material} onChange={v => onChange({ carcass_material: v })} materials={boards} emptyLabel={t('quickOrder.sameAsOrder')} />
            : <span style={{ color: '#ccc', fontSize: 12 }}>—</span>}
        </Cell>
        <Cell area="front" line={key} field="front" issue={issueFor('front')} t={t}>
          <MaterialSelect value={line.front_material} onChange={v => onChange({ front_material: v })} materials={boards} emptyLabel={t('quickOrder.sameAsOrder')} />
        </Cell>
        <div style={{ gridArea: 'price', textAlign: 'end', fontSize: 13, fontWeight: 700 }}>
          {priced?.invalid ? '—' : priced ? money(priced.price) : '…'}
          {showCosts && priced && priced.cost != null && <div style={{ fontSize: 11, color: '#999', fontWeight: 400 }}>{t('quickOrder.costShort')} {money(priced.cost)}</div>}
        </div>
        <button type="button" style={{ ...btn, gridArea: 'del', padding: '4px 8px' }} aria-label={t('quickOrder.removeLine')} onClick={onRemove}>×</button>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6, paddingInlineStart: 52 }}>
        {blind && (
          <label data-qo-blind-width data-qo-line={key} data-qo-field="blindWidth" className={issueFor('blindWidth') ? 'qo-invalid' : undefined}
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12, color: '#555', fontWeight: 600, flexWrap: 'wrap' }}>
            {t('quickOrder.blindWidth')}
            <input type="number" min="1" style={{ ...inputStyle, width: 72, padding: '3px 6px' }} aria-label={t('quickOrder.blindWidth')}
              value={line.options?.blindWidth ?? BLIND_PANEL_WIDTH}
              onChange={e => setOption({ blindWidth: e.target.value === '' ? '' : Number(e.target.value) })} />
            <span style={{ fontWeight: 400, color: '#999' }}>{t('quickOrder.mm')}</span>
            {issueFor('blindWidth') && <span className="qo-field-msg" role="alert">{issueShort(issueFor('blindWidth'), t)}</span>}
          </label>
        )}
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
