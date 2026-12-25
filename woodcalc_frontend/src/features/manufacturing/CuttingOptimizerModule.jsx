import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { isBackPanelMaterial } from '../kitchen_planner/formulaEngine'
import { roomPieces, hasFrozenBom } from '../rooms/roomPieces'
import { fetchExport as fetchExportFile } from './staleExport'
import CncExportButton from './CncExportButton'
import { useTranslation } from '../../i18n/LanguageContext'
import { isReadOnly } from '../../api/auth'
import { useCompanyStandards, loadCompanyStandards } from '../../api/companySettings'
import { loadDrawerSystems } from '../../api/drawerSystems'

const API = import.meta.env.VITE_API_URL

function emptyPart() {
  return { label: '', width: '', height: '', quantity: 1, grain_locked: true }
}

// Splits a work order's pieces (machining/pieces.js workOrderPieces) into one
// group per board material -- a kitchen with two front finishes (e.g. a
// high-gloss and a laminate) is cut from two different boards, so each gets its
// own cutting job and sheet layout. 'all' gathers the carcass, fronts, backs and
// drawer box parts together, so a board used for both open boxes and doors is
// packed (and its sheets counted) once; 'carcass' / 'front' / 'back' take just
// those. Each piece is its own part (quantity 1) carrying its ID, cabinet and
// edge banding, so the layout shows which piece goes where. Glass is made to
// size by the glass supplier, so it isn't here.
export function piecesToGroups(pieces, group) {
  const groups = new Map()
  pieces.forEach(p => {
    if (group !== 'all' && group !== p.kind) return
    // A board with no stock material (e.g. a plain HDF back) is grouped by its
    // thickness, so 3mm and 8mm backs never end up on the same sheet.
    const groupKey = p.sku || `${p.kind}|${p.thickness}`
    if (!groups.has(groupKey)) {
      groups.set(groupKey, { sku: p.sku || null, thickness: p.sku ? '' : String(p.thickness || ''), parts: [] })
    }
    groups.get(groupKey).parts.push({
      label: p.label, width: String(p.length), height: String(p.width), quantity: 1, grain_locked: p.grainLocked,
      piece_id: p.id, cabinet: p.cabinet, edge_banding: p.edgeBanding, ...(p.irregular ? { irregular: true } : {}),
    })
  })
  return Array.from(groups.values()).map(g => newGroup(g))
}

// Rows of the parts editor: the pieces loaded from the work order shown the way
// the saw reads them (name + size + grain, with a quantity and the IDs), then
// any parts typed in by hand, each editable.
export function partRows(parts) {
  const rows = []
  const byKey = new Map()
  parts.forEach((p, idx) => {
    if (!p.piece_id) { rows.push({ type: 'manual', part: p, idx }); return }
    const key = `${p.label}|${p.width}|${p.height}|${p.grain_locked}${p.irregular ? '|shaped' : ''}`
    if (!byKey.has(key)) {
      const row = { type: 'pieces', key, label: p.label, width: p.width, height: p.height, grain_locked: p.grain_locked, ids: [], idxs: [], ...(p.irregular ? { irregular: true } : {}) }
      byKey.set(key, row)
      rows.push(row)
    }
    byKey.get(key).ids.push(p.piece_id)
    byKey.get(key).idxs.push(idx)
  })
  return rows
}

// Which board a tab is cut from. Thickness is compared as a number: a tab picked
// by hand takes the stock sheet's "18.00" while a BOM tab takes the material's
// 18, and both are the same board.
export function boardKey(materialId, thickness) {
  return `${materialId}|${Number(thickness)}`
}

let groupSeq = 0
function newGroup({ sku = null, materialId = '', thickness = '', parts = [emptyPart()] } = {}) {
  groupSeq += 1
  return { key: groupSeq, sku, materialId, thickness, parts }
}

async function fetchAllPages(url, headers) {
  const all = []
  for (let page = 1; ; page++) {
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}page=${page}`, { headers })
    if (!res.ok) break
    const data = await res.json()
    if (Array.isArray(data)) return data
    all.push(...(data.results || []))
    if (!data.next) break
  }
  return all
}

function CuttingOptimizerModule() {
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  // Loads the company back panel standard the BOM import depends on.
  useCompanyStandards()
  const token = localStorage.getItem('access_token')
  const authHeaders = { Authorization: `Bearer ${token}` }
  const readOnly = isReadOnly()

  const [workOrders, setWorkOrders] = useState([])
  const [stockSheets, setStockSheets] = useState([])
  const [materials, setMaterials] = useState([])
  const [workOrderId, setWorkOrderId] = useState('')
  const [kerf, setKerf] = useState('4')
  const [trims, setTrims] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cuttingTrims'))
      if (saved && typeof saved === 'object') return { top: '0', right: '0', bottom: '0', left: '0', ...saved }
    } catch (e) {}
    return { top: '0', right: '0', bottom: '0', left: '0' }
  })
  const setTrimSide = (side, value) => setTrims(prev => {
    const next = { ...prev, [side]: value }
    try { localStorage.setItem('cuttingTrims', JSON.stringify(next)) } catch (e) {}
    return next
  })
  const [groups, setGroups] = useState(() => [newGroup()])
  const [activeKey, setActiveKey] = useState(null)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [bomLoading, setBomLoading] = useState(false)
  const [preselectedFromUrl, setPreselectedFromUrl] = useState(false)
  const [autoLoaded, setAutoLoaded] = useState(false)

  const activeGroup = groups.find(g => g.key === activeKey) || groups[0]
  const materialsById = new Map(materials.map(m => [String(m.id), m]))
  const materialsBySku = new Map(materials.map(m => [m.sku, m]))

  // A BOM group only knows the planner's SKU; it resolves to the inventory
  // material (and its board thickness) unless the user picked another one.
  function groupMaterial(g) {
    if (g.materialId) return materialsById.get(String(g.materialId)) || { id: g.materialId }
    return g.sku ? materialsBySku.get(g.sku) || null : null
  }
  function groupThickness(g) {
    if (g.thickness) return g.thickness
    const m = groupMaterial(g)
    return m?.board_thickness ? String(m.board_thickness) : ''
  }
  function groupLabel(g) {
    if (g.sku) return g.sku
    const m = groupMaterial(g)
    return m?.sku || t('cuttingOptimizer.noMaterial')
  }

  // Sheet goods only: fronts and carcass boards, plus anything that already has
  // a stock sheet set up (e.g. back-panel MDF) or is selected right now.
  const sheetMaterialIds = new Set(stockSheets.map(s => String(s.material)))
  const materialOptions = materials.filter(m =>
    m.material_type === 'front' || m.material_type === 'carcass' || isBackPanelMaterial(m) || sheetMaterialIds.has(String(m.id))
    || groups.some(g => String(groupMaterial(g)?.id) === String(m.id)))

  function materialOptionLabel(m) {
    const sheet = stockSheets.find(s => String(s.material) === String(m.id))
    return t('cuttingOptimizer.materialOption', {
      sku: m.sku, name: m.name,
      thickness: sheet ? Number(sheet.thickness) : (m.board_thickness || 18),
      width: sheet ? Number(sheet.width) : m.board_width,
      height: sheet ? Number(sheet.height) : m.board_height,
    })
  }

  useEffect(() => {
    fetch(`${API}/api/manufacturing/work-orders/`, { headers: authHeaders })
      .then(r => r.json()).then(d => setWorkOrders(d.results || []))
      .catch(() => {})
    fetchAllPages(`${API}/api/manufacturing/stock-sheets/`, authHeaders)
      .then(setStockSheets).catch(() => {})
    fetchAllPages(`${API}/api/inventory/materials/`, authHeaders)
      .then(setMaterials).catch(() => {})

    const params = new URLSearchParams(window.location.search)
    const preselectId = params.get('work_order')
    if (preselectId) {
      setWorkOrderId(preselectId)
      setPreselectedFromUrl(true)
    }

    const cadcamImportId = params.get('cadcam_import')
    if (cadcamImportId) {
      const raw = sessionStorage.getItem(`cadcam_group_${cadcamImportId}`)
      if (raw) {
        try {
          const group = JSON.parse(raw)
          setGroups([newGroup({
            materialId: String(group.material),
            thickness: String(group.thickness),
            parts: group.parts.map(p => ({ ...p, quantity: String(p.quantity) })),
          })])
        } catch {}
        sessionStorage.removeItem(`cadcam_group_${cadcamImportId}`)
      }
    }
  }, [])

  useEffect(() => {
    if (preselectedFromUrl && !autoLoaded && workOrders.length > 0 && workOrderId) {
      setAutoLoaded(true)
      loadFromBOM('all')
    }
  }, [preselectedFromUrl, autoLoaded, workOrders, workOrderId])

  function updateActiveGroup(fn) {
    setGroups(prev => prev.map(g => g.key === activeGroup.key ? fn(g) : g))
  }

  function updatePart(idx, field, value) {
    updateActiveGroup(g => ({ ...g, parts: g.parts.map((p, i) => i === idx ? { ...p, [field]: value } : p) }))
  }

  function addPart() {
    updateActiveGroup(g => ({ ...g, parts: [...g.parts, emptyPart()] }))
  }

  function removePart(idx) {
    updateActiveGroup(g => ({ ...g, parts: g.parts.filter((_, i) => i !== idx) }))
  }

  // Drops every piece in one grouped row of the parts editor.
  function removeParts(idxs) {
    const drop = new Set(idxs)
    updateActiveGroup(g => ({ ...g, parts: g.parts.filter((_, i) => !drop.has(i)) }))
  }

  const [openRows, setOpenRows] = useState({})

  function selectMaterial(value) {
    const m = materialsById.get(value)
    const sheet = stockSheets.find(s => String(s.material) === value)
    updateActiveGroup(g => ({
      ...g,
      materialId: value,
      thickness: value ? String(sheet ? sheet.thickness : (m?.board_thickness || 18)) : '',
    }))
  }

  // Optimizes every material tab, or just the one passed in (its earlier
  // layouts are replaced, the other materials' are kept).
  async function createAndOptimize(only = null) {
    setError('')
    const toRun = (only ? [only] : groups)
      .map(g => ({ g, parts: g.parts.filter(p => p.label && p.width && p.height) }))
      .filter(({ parts }) => parts.length > 0)
    if (!workOrderId || toRun.length === 0) {
      setError(t('cuttingOptimizer.errSelectAll'))
      return
    }
    const missing = toRun.find(({ g }) => !groupMaterial(g)?.id || !groupThickness(g))
    if (missing) {
      setActiveKey(missing.g.key)
      setError(t('cuttingOptimizer.errGroupNoMaterial', { group: groupLabel(missing.g) }))
      return
    }

    // Two tabs that resolve to the same board are one cutting job: separate jobs
    // would be packed on separate sheets, and the second would treat the first
    // as a superseded re-run and put its stock back. So optimizing one tab takes
    // in every tab cut from its board.
    const runBoard = only && boardKey(groupMaterial(only).id, groupThickness(only))
    const boardTabs = only
      ? groups.filter(g => groupMaterial(g)?.id && boardKey(groupMaterial(g).id, groupThickness(g)) === runBoard)
        .map(g => ({ g, parts: g.parts.filter(p => p.label && p.width && p.height) }))
      : toRun
    const byBoard = new Map()
    boardTabs.forEach(({ g, parts }) => {
      const key = boardKey(groupMaterial(g).id, groupThickness(g))
      if (byBoard.has(key)) byBoard.get(key).parts.push(...parts)
      else byBoard.set(key, { g, parts: [...parts] })
    })

    setLoading(true)
    const done = []
    const failures = []
    for (const { g, parts } of byBoard.values()) {
      const material = groupMaterial(g)
      try {
        const createRes = await fetch(`${API}/api/manufacturing/cutting-jobs/`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            work_order: workOrderId,
            material: material.id,
            thickness: groupThickness(g),
            kerf,
            trim_top: trims.top || 0,
            trim_left: trims.left || 0,
            trim_right: trims.right || 0,
            trim_bottom: trims.bottom || 0,
            parts,
          }),
        })
        if (!createRes.ok) {
          const errData = await createRes.json().catch(() => ({}))
          throw new Error(errData.detail || t('cuttingOptimizer.errCreateJob'))
        }
        const created = await createRes.json()

        const optimizeRes = await fetch(`${API}/api/manufacturing/cutting-jobs/${created.id}/optimize/`, {
          method: 'POST',
          headers: authHeaders,
        })
        if (!optimizeRes.ok) {
          const errData = await optimizeRes.json().catch(() => ({}))
          throw new Error(errData.detail || t('cuttingOptimizer.errOptimizeJob'))
        }
        const job = await optimizeRes.json()
        done.push({ job, board: boardKey(material.id, groupThickness(g)), title: material.name ? `${material.sku} — ${material.name}` : groupLabel(g) })
      } catch (e) {
        // fetch only throws a TypeError when no response came back at all
        // (Safari words it "Load failed"), e.g. the server timed out.
        const message = e instanceof TypeError ? t('cuttingOptimizer.errNoResponse') : e.message
        failures.push(`${groupLabel(g)}: ${message}`)
      }
    }
    setResults(prev => only
      ? [...prev.filter(r => r.board !== runBoard), ...done]
      : done)
    if (failures.length) setError(failures.join(' · '))
    setLoading(false)
    // Layouts carry the stock sheet the backend may have just created.
    fetchAllPages(`${API}/api/manufacturing/stock-sheets/`, authHeaders).then(setStockSheets).catch(() => {})
  }

  // Auditors can't create jobs, so instead of optimizing they review the
  // layouts already produced for the work order.
  async function loadSavedJobs() {
    setError('')
    if (!workOrderId) {
      setError(t('cuttingOptimizer.errSelectWorkOrder'))
      return
    }
    setLoading(true)
    try {
      const jobs = await fetchAllPages(`${API}/api/manufacturing/cutting-jobs/?work_order=${workOrderId}`, authHeaders)
      const optimized = jobs.filter(j => j.layouts?.length)
      setResults(optimized.map(job => {
        const m = materialsById.get(String(job.material))
        return { job, title: m ? (m.name ? `${m.sku} — ${m.name}` : m.sku) : '' }
      }))
      if (optimized.length === 0) setError(t('cuttingOptimizer.noSavedJobs'))
    } catch {
      setError(t('cuttingOptimizer.errLoadSavedJobs'))
    }
    setLoading(false)
  }

  const selectedWorkOrder = workOrders.find(w => String(w.id) === String(workOrderId)) || null
  async function loadWorkOrderRoom() {
    if (hasFrozenBom(selectedWorkOrder)) return {}
    const res = await fetch(`${API}/api/crm/rooms/${selectedWorkOrder.room_id_ref}/`, { headers: authHeaders })
    return res.ok ? res.json() : null
  }

  async function loadFromBOM(group) {
    setError('')
    const wo = workOrders.find(w => String(w.id) === String(workOrderId))
    if (!wo) {
      setError(t('cuttingOptimizer.errSelectWorkOrder'))
      return
    }
    if (!wo.room_id_ref && !hasFrozenBom(wo)) {
      setError(t('cuttingOptimizer.errNoLinkedRoom'))
      return
    }
    setBomLoading(true)
    try {
      let room = {}
      if (!hasFrozenBom(wo)) {
        const res = await fetch(`${API}/api/crm/rooms/${wo.room_id_ref}/`, { headers: authHeaders })
        if (!res.ok) throw new Error(t('cuttingOptimizer.errLoadBom'))
        room = await res.json()
      }
      const [, drawerSystems] = await Promise.all([loadCompanyStandards(), loadDrawerSystems()])
      const pieces = roomPieces(wo, room, { drawerSystems })
      if (pieces.length === 0) {
        setError(t('cuttingOptimizer.errNoCabinets'))
        return
      }
      const bomGroups = piecesToGroups(pieces, group)
      if (bomGroups.length === 0) {
        setError(t('cuttingOptimizer.errNoPartsInGroup', { group }))
        return
      }
      setGroups(bomGroups)
      setActiveKey(bomGroups[0].key)
      setResults([])
    } catch (e) {
      setError(e.message)
    } finally {
      setBomLoading(false)
    }
  }

  const fetchExport = (url) => fetchExportFile(url, { headers: authHeaders, confirm: () => window.confirm(t('cuttingOptimizer.staleConfirm')) })

  async function downloadExport(job, kind) {
    setError('')
    const res = await fetchExport(`${API}/api/manufacturing/cutting-jobs/${job.id}/export-${kind}/`)
      .catch(e => { setError(e instanceof TypeError ? t('cuttingOptimizer.errNoResponse') : e.message); return null })
    if (!res) return
    if (!res.ok) { setError(`HTTP ${res.status}`); return }
    const blob = await res.blob()
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cutting_job_${job.id}.${kind === 'csv' ? 'csv' : 'pdf'}`
    a.click()
    window.URL.revokeObjectURL(url)
  }

  // One label per piece (ID + Code128 barcode, cabinet, part, size, material,
  // edge banding), in the order the pieces come off the saw: the jobs as listed,
  // each one's sheets in order.
  async function downloadLabels(jobs) {
    setError('')
    try {
      const ids = jobs.map(job => job.id).join(',')
      const res = await fetchExport(`${API}/api/manufacturing/cutting-jobs/export-labels/?ids=${ids}`)
      if (!res) return
      if (!res.ok) throw new Error(t('cuttingOptimizer.errDownloadLabels'))
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const wo = workOrders.find(w => String(w.id) === String(jobs[0].work_order))
      a.download = `labels_${wo?.order_number || jobs[0].work_order}${jobs.length === 1 ? `_job${jobs[0].id}` : ''}.pdf`
      a.click()
      window.URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof TypeError ? t('cuttingOptimizer.errNoResponse') : e.message)
    }
  }

  // Every material's cut list in one .xlsx -- opens in Excel and Google Sheets.
  async function downloadWorkbook() {
    setError('')
    try {
      const ids = results.map(({ job }) => job.id).join(',')
      const res = await fetchExport(`${API}/api/manufacturing/cutting-jobs/export-xlsx/?ids=${ids}`)
      if (!res) return
      if (!res.ok) throw new Error(t('cuttingOptimizer.errDownloadSpreadsheet'))
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const wo = workOrders.find(w => String(w.id) === String(results[0].job.work_order))
      a.download = `cutting_list_${wo?.order_number || results[0].job.work_order}.xlsx`
      a.click()
      window.URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof TypeError ? t('cuttingOptimizer.errNoResponse') : e.message)
    }
  }

  const inputStyle = { padding: 8, border: '1px solid #ddd', borderRadius: 6, width: '100%' }
  const labelStyle = { fontSize: 12, color: '#666', marginBottom: 4, display: 'block' }
  const activeMaterial = groupMaterial(activeGroup)
  const activeMaterialMissing = activeGroup.sku && !activeGroup.materialId && !activeMaterial && materials.length > 0
  // A board without grain is cut with every part free to turn, whatever its
  // grain_locked says (the optimizer ignores it), so the tick isn't shown.
  const boardHasNoGrain = activeMaterial?.has_grain === false

  return (
    <div dir={dir} style={{ maxWidth: 1100, margin: '0 auto' }}>
      <button onClick={() => navigate('/production')}
        style={{ padding: '6px 12px', marginBottom: 12, border: '1px solid #ddd', borderRadius: 6, background: 'white', cursor: 'pointer', fontSize: 12, color: '#555' }}>
        {t('cuttingOptimizer.backToProduction')}
      </button>
      <h1 style={{ color: '#2c3e50', marginBottom: 20 }}>{t('cuttingOptimizer.title')}</h1>

      <div style={{ background: 'white', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.1)', marginBottom: 20 }}>
        <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr 1.6fr', gap: 16, marginBottom: 16 }}>
          <div>
            <label style={labelStyle}>{t('cuttingOptimizer.workOrder')}</label>
            <select style={inputStyle} value={workOrderId} onChange={e => setWorkOrderId(e.target.value)}>
              <option value="">{t('cuttingOptimizer.select')}</option>
              {workOrders.map(w => <option key={w.id} value={w.id}>{w.order_number}</option>)}
            </select>
            {selectedWorkOrder && (
              <div style={{ marginTop: 8 }}>
                <CncExportButton workOrder={selectedWorkOrder} loadRoom={loadWorkOrderRoom} />
              </div>
            )}
          </div>
          <div>
            <label style={labelStyle}>
              {groups.length > 1
                ? t('cuttingOptimizer.materialForGroup', { group: groupLabel(activeGroup) })
                : t('cuttingOptimizer.materialThickness')}
            </label>
            <select
              style={inputStyle}
              value={activeMaterial?.id ? String(activeMaterial.id) : ''}
              onChange={e => selectMaterial(e.target.value)}
            >
              <option value="">{t('cuttingOptimizer.select')}</option>
              {materialOptions.map(m => (
                <option key={m.id} value={String(m.id)}>{materialOptionLabel(m)}</option>
              ))}
            </select>
            {activeMaterialMissing && (
              <div style={{ fontSize: 12, color: '#e67e22', marginTop: 4 }}>
                {t('cuttingOptimizer.skuNotInInventory', { sku: activeGroup.sku })}
              </div>
            )}
          </div>
          <div>
            <label style={labelStyle}>{t('cuttingOptimizer.kerfMm')}</label>
            <input style={inputStyle} type="number" value={kerf} onChange={e => setKerf(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>{t('cuttingOptimizer.trimMm')}</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
              {['top', 'right', 'bottom', 'left'].map(side => (
                <input
                  key={side}
                  style={{ ...inputStyle, padding: 6 }}
                  type="number"
                  min="0"
                  max="99"
                  title={t('cuttingOptimizer.trim_' + side)}
                  placeholder={t('cuttingOptimizer.trim_' + side)}
                  value={trims[side]}
                  onChange={e => setTrimSide(side, e.target.value)}
                />
              ))}
            </div>
          </div>
        </div>

        {groups.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {groups.map(g => {
              const active = g.key === activeGroup.key
              const pieces = g.parts.reduce((n, p) => n + (Number(p.quantity) || 0), 0)
              return (
                <button key={g.key} onClick={() => setActiveKey(g.key)}
                  style={{ padding: '6px 12px', borderRadius: 16, cursor: 'pointer', fontSize: 13,
                    border: active ? '1px solid #2c3e50' : '1px solid #ddd',
                    background: active ? '#2c3e50' : 'white', color: active ? 'white' : '#2c3e50' }}>
                  {t('cuttingOptimizer.groupTab', { group: groupLabel(g), count: pieces })}
                </button>
              )
            })}
          </div>
        )}

        <label style={labelStyle}>{t('cuttingOptimizer.parts')}</label>
        {boardHasNoGrain && (
          <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>{t('cuttingOptimizer.noGrainNote')}</div>
        )}
        <div style={{ maxHeight: 420, overflowY: 'auto', marginBottom: 12, paddingRight: 4 }}>
        {partRows(activeGroup.parts).map(row => row.type === 'pieces' ? (
          <div key={row.key} data-piece-row={row.key} style={{ marginBottom: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr auto', gap: 8, alignItems: 'center' }}>
              <button onClick={() => setOpenRows(o => ({ ...o, [row.key]: !o[row.key] }))}
                title={openRows[row.key] ? t('pieceCutList.hideIds') : t('pieceCutList.showIds')}
                style={{ ...inputStyle, textAlign: 'start', background: '#FAFAFA', cursor: 'pointer' }}>
                {openRows[row.key] ? '▾' : '▸'} {row.label}
              </button>
              <span style={{ ...inputStyle, border: '1px solid #eee' }}>{row.width}</span>
              <span style={{ ...inputStyle, border: '1px solid #eee' }}>{row.height}</span>
              <span style={{ ...inputStyle, border: '1px solid #eee', fontWeight: 600 }}>{row.ids.length}</span>
              {row.irregular ? (
                <span style={{ fontSize: 13, color: '#8a5a12', fontWeight: 600 }} title={t('cuttingOptimizer.shapedHint')}>{t('cuttingOptimizer.shaped')}</span>
              ) : boardHasNoGrain ? (
                <span style={{ fontSize: 13, color: '#aaa' }}>{t('cuttingOptimizer.freeToRotate')}</span>
              ) : (
                <span style={{ fontSize: 13, color: '#555' }}>{row.grain_locked ? t('cuttingOptimizer.grainLocked') : ''}</span>
              )}
              <button onClick={() => removeParts(row.idxs)} style={{ background: 'none', border: 'none', color: '#e74c3c', cursor: 'pointer' }}>✕</button>
            </div>
            {openRows[row.key] && (
              <div style={{ padding: '6px 10px', fontFamily: 'monospace', fontSize: 12, color: '#555', display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
                {row.ids.map(id => <span key={id} data-piece-id={id}>{id}</span>)}
              </div>
            )}
          </div>
        ) : (() => { const { part: p, idx } = row; return (
          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr auto', gap: 8, marginBottom: 8, alignItems: 'center' }}>
            <input style={inputStyle} placeholder={t('cuttingOptimizer.labelPlaceholder')} value={p.label} onChange={e => updatePart(idx, 'label', e.target.value)} />
            <input style={inputStyle} placeholder={t('cuttingOptimizer.widthMmPlaceholder')} type="number" value={p.width} onChange={e => updatePart(idx, 'width', e.target.value)} />
            <input style={inputStyle} placeholder={t('cuttingOptimizer.heightMmPlaceholder')} type="number" value={p.height} onChange={e => updatePart(idx, 'height', e.target.value)} />
            <input style={inputStyle} placeholder={t('cuttingOptimizer.qtyPlaceholder')} type="number" value={p.quantity} onChange={e => updatePart(idx, 'quantity', e.target.value)} />
            {boardHasNoGrain ? (
              <span style={{ fontSize: 13, color: '#aaa' }}>{t('cuttingOptimizer.freeToRotate')}</span>
            ) : (
              <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={p.grain_locked} onChange={e => updatePart(idx, 'grain_locked', e.target.checked)} />
                {t('cuttingOptimizer.grainLocked')}
              </label>
            )}
            <button onClick={() => removePart(idx)} style={{ background: 'none', border: 'none', color: '#e74c3c', cursor: 'pointer' }}>✕</button>
          </div>
        ) })())}
        </div>
        <button onClick={addPart} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: 6, background: 'white', cursor: 'pointer', marginRight: 8 }}>
          {t('cuttingOptimizer.addPart')}
        </button>
        <button onClick={() => loadFromBOM('all')} disabled={bomLoading} style={{ padding: '6px 12px', border: '1px solid #2c3e50', borderRadius: 6, background: '#2c3e50', color: 'white', cursor: 'pointer', marginBottom: 16 }}>
          {t('cuttingOptimizer.loadAll')}
        </button>

        <div>
          <button
            onClick={readOnly ? loadSavedJobs : () => createAndOptimize()}
            disabled={loading}
            style={{ padding: '10px 20px', background: '#2c3e50', color: 'white', border: 'none', borderRadius: 6, cursor: 'pointer' }}
          >
            {readOnly
              ? t('cuttingOptimizer.viewSavedJobs')
              : loading
              ? t('cuttingOptimizer.optimizing')
              : groups.length > 1
                ? t('cuttingOptimizer.createOptimizeAll', { count: groups.length })
                : t('cuttingOptimizer.createOptimize')}
          </button>
          {!readOnly && groups.length > 1 && (
            <button onClick={() => createAndOptimize(activeGroup)} disabled={loading}
              style={{ padding: '10px 20px', marginInlineStart: 8, background: 'white', color: '#2c3e50', border: '1px solid #2c3e50', borderRadius: 6, cursor: 'pointer' }}>
              {t('cuttingOptimizer.optimizeOnly', { group: groupLabel(activeGroup) })}
            </button>
          )}
          {error && <span style={{ color: '#e74c3c', marginLeft: 12 }}>{error}</span>}
        </div>
      </div>

      {results.length > 0 && (
        <div style={{ background: 'white', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.1)', marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18, color: '#2c3e50' }}>{t('cuttingOptimizer.sheetsSummary')}</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => downloadLabels(results.map(r => r.job))} style={{ padding: '6px 12px', border: '1px solid #2c3e50', borderRadius: 6, background: 'white', color: '#2c3e50', cursor: 'pointer' }}>
                {t('cuttingOptimizer.downloadAllLabels')}
              </button>
              <button onClick={downloadWorkbook} style={{ padding: '6px 12px', border: '1px solid #27ae60', borderRadius: 6, background: '#27ae60', color: 'white', cursor: 'pointer' }}>
                {t('cuttingOptimizer.downloadSpreadsheet')}
              </button>
            </div>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#ecf0f1' }}>
                {[t('cuttingOptimizer.colMaterial'), t('cuttingOptimizer.colThickness'), t('cuttingOptimizer.colPieces'), t('cuttingOptimizer.colSheets')].map((h, hi) => (
                  <th key={hi} style={{ padding: 8, textAlign: 'start' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map(({ job, title }) => (
                <tr key={job.id} style={{ borderBottom: '1px solid #ecf0f1' }}>
                  <td style={{ padding: 8 }}>{title}{job.bom_changed_since && <span style={{ marginInlineStart: 8, color: '#a33', fontSize: 12, fontWeight: 600 }}>⚠ {t('cuttingOptimizer.staleShort')}</span>}</td>
                  <td style={{ padding: 8 }}>{Number(job.thickness)}mm</td>
                  <td style={{ padding: 8 }}>{job.layouts.reduce((n, l) => n + l.placements.length, 0)}</td>
                  <td style={{ padding: 8, fontWeight: 600 }}>{job.layouts.length}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} style={{ padding: 8, fontWeight: 600 }}>{t('cuttingOptimizer.totalSheets')}</td>
                <td style={{ padding: 8, fontWeight: 600 }}>{results.reduce((n, { job }) => n + job.layouts.length, 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {results.map(({ job, title }) => (
        <div key={job.id} style={{ background: 'white', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.1)', marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 13, color: '#888', marginBottom: 2 }}>{title} · {Number(job.thickness)}mm</div>
              <h2 style={{ margin: 0, fontSize: 18, color: '#2c3e50' }}>
                {t('cuttingOptimizer.jobHeader', { id: job.id, count: job.layouts.length })}
              </h2>
              {job.bom_changed_since && (
                <div role="alert" data-stale-job={job.id} style={{ marginTop: 6, padding: '6px 10px', borderRadius: 6, background: '#fdecea', color: '#a33', fontSize: 13, fontWeight: 600 }}>
                  {t('cuttingOptimizer.staleJob')}
                </div>
              )}
              {job.stock && (
                <div style={{ fontSize: 12, marginTop: 4, color: job.stock.below_reorder_level ? '#e74c3c' : '#27ae60' }}>
                  {t('cuttingOptimizer.stockTaken', {
                    used: Number(job.stock.used_by_job), unit: job.stock.unit, sku: job.stock.material_sku,
                    left: Number(job.stock.quantity_on_hand),
                  })}
                  {job.stock.below_reorder_level && ` · ${t('cuttingOptimizer.stockBelowReorder', { level: Number(job.stock.reorder_level) })}`}
                </div>
              )}
            </div>
            <div>
              <button onClick={() => downloadExport(job, 'csv')} style={{ padding: '6px 12px', marginRight: 8, border: '1px solid #ddd', borderRadius: 6, background: 'white', cursor: 'pointer' }}>
                {t('cuttingOptimizer.downloadCsv')}
              </button>
              <button onClick={() => downloadExport(job, 'pdf')} style={{ padding: '6px 12px', marginRight: 8, border: '1px solid #ddd', borderRadius: 6, background: 'white', cursor: 'pointer' }}>
                {t('cuttingOptimizer.downloadPdf')}
              </button>
              <button onClick={() => downloadLabels([job])} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: 6, background: 'white', cursor: 'pointer' }}>
                {t('cuttingOptimizer.downloadLabels')}
              </button>
            </div>
          </div>

          {job.layouts.map(layout => (
            <div key={layout.id} style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>
                {t('cuttingOptimizer.sheetWaste', { index: layout.sheet_index, waste: layout.waste_percent })}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#ecf0f1' }}>
                    {[t('cuttingOptimizer.colPieceId'), t('cuttingOptimizer.colPart'), t('cuttingOptimizer.colWidth'), t('cuttingOptimizer.colHeight'), t('cuttingOptimizer.colX'), t('cuttingOptimizer.colY'), t('cuttingOptimizer.colRotated')].map((h, hi) => (
                      <th key={hi} style={{ padding: 8, textAlign: 'left' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {layout.placements.map(pl => (
                    <tr key={pl.id} style={{ borderBottom: '1px solid #ecf0f1' }}>
                      <td style={{ padding: 8, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{pl.part.piece_id || '—'}</td>
                      <td style={{ padding: 8 }}>{pl.part.label}{pl.part.cabinet && <span style={{ color: '#999', fontSize: 11 }}> · {pl.part.cabinet}</span>}</td>
                      <td style={{ padding: 8 }}>{pl.width}</td>
                      <td style={{ padding: 8 }}>{pl.height}</td>
                      <td style={{ padding: 8 }}>{pl.x}</td>
                      <td style={{ padding: 8 }}>{pl.y}</td>
                      <td style={{ padding: 8 }}>{pl.rotated ? t('cuttingOptimizer.yes') : t('cuttingOptimizer.no')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default CuttingOptimizerModule
