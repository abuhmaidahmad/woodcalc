import React, { useEffect, useRef, useState } from 'react'
import { analyze, DEFAULT_CODE_MAPS, mapCode } from './dxf2020Analyze'
import { useTranslation } from '../../i18n/LanguageContext'
import { postImport2020 } from '../../api/dxf2020'
import MaterialLibrary from './MaterialLibrary'

// ── Styles ────────────────────────────────────────────────────────────────

const ACCENT = '#5B8DEF'
const WARN   = '#E8A83A'
const DARK   = '#1A1A2E'

const s = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 2000,
    background: 'rgba(0,0,0,0.75)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  modal: {
    background: '#1E2235', borderRadius: 12, width: '92vw', maxWidth: 1100,
    maxHeight: '90vh', display: 'flex', flexDirection: 'column',
    boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
    color: '#DDE1F0', fontSize: 13,
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.1)',
    fontWeight: 700, fontSize: 15,
  },
  body: { flex: 1, overflowY: 'auto', padding: '16px 20px' },
  footer: {
    padding: '12px 20px', borderTop: '1px solid rgba(255,255,255,0.1)',
    display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center',
  },
  btn: {
    padding: '8px 18px', borderRadius: 7, cursor: 'pointer', fontWeight: 600,
    fontSize: 13, border: 'none',
  },
  primary: { background: ACCENT, color: '#fff' },
  secondary: { background: 'rgba(255,255,255,0.1)', color: '#ccc' },
  danger: { background: '#E74C3C', color: '#fff' },
  section: { marginBottom: 20 },
  label: { fontSize: 11, color: '#8899BB', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 },
  summaryGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, marginBottom: 20 },
  summaryCard: { background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: '10px 14px' },
  summaryVal: { fontSize: 22, fontWeight: 700 },
  summaryKey: { fontSize: 11, color: '#8899BB', marginTop: 2 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid rgba(255,255,255,0.1)', color: '#8899BB', fontWeight: 600, whiteSpace: 'nowrap' },
  td: { padding: '5px 8px', borderBottom: '1px solid rgba(255,255,255,0.05)', verticalAlign: 'middle' },
  unmapped: { background: 'rgba(232,168,58,0.12)', borderLeft: '3px solid ' + WARN },
  warnChip: { background: 'rgba(232,168,58,0.2)', color: WARN, borderRadius: 4, padding: '1px 6px', fontSize: 11 },
  select: { background: '#2A2F4A', color: '#DDE1F0', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 5, padding: '3px 6px', fontSize: 12, cursor: 'pointer' },
  progressBar: { height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden', marginTop: 12 },
  progressFill: { height: '100%', background: ACCENT, transition: 'width 0.3s' },
  matRow: { display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 },
  matGroup: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 160 },
  input: { background: '#2A2F4A', color: '#DDE1F0', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 5, padding: '5px 8px', fontSize: 12 },
}

// ── WoodCalc cabinet types (category + subtype pairs) ─────────────────────

const WOODCALC_TYPES = [
  { value: 'base|Standard',      label: 'Base – Standard' },
  { value: 'base|Drawers',       label: 'Base – Drawers' },
  { value: 'base|Glass Door',    label: 'Base – Glass Door' },
  { value: 'base|Sink',          label: 'Base – Sink' },
  { value: 'base|Hob + Oven',    label: 'Base – Hob + Oven' },
  { value: 'corner|L-Shape',     label: 'Corner – L-Shape' },
  { value: 'corner|Blind',       label: 'Corner – Blind' },
  { value: 'wall|Standard',      label: 'Wall – Standard' },
  { value: 'wall|Glass Door',    label: 'Wall – Glass Door' },
  { value: 'wall|Appliance',     label: 'Wall – Appliance' },
  { value: 'tall|Standard',      label: 'Tall – Standard' },
  { value: 'tall|Glass Door',    label: 'Tall – Glass Door' },
  { value: 'tall|Oven Tower',    label: 'Tall – Oven Tower' },
  { value: 'accessories|Side Panel',           label: 'Accessory – Side Panel' },
  { value: 'accessories|Filler',               label: 'Accessory – Filler' },
  { value: 'accessories|Freestanding Fridge',  label: 'Accessory – Fridge' },
  { value: 'accessories|Freestanding Dishwasher', label: 'Accessory – Dishwasher' },
]

function typeValue(cat, sub) { return `${cat}|${sub}` }
function typeFromValue(v) {
  const [cat, sub] = v.split('|')
  return { category: cat, subtype: sub }
}

// ── Stacked-box merge helpers ─────────────────────────────────────────────

function detectStackedGroups(cabinets) {
  const groups = {}
  for (const c of cabinets) {
    if (c.panel || c.corner) continue
    const cat = c.mappedCategory || c.category
    if (cat !== 'base') continue  // wall/tall cabinets at same footprint are intentional
    const key = `${c.code}|${c.wall}|${Math.round(c.cx / 5) * 5}|${Math.round(c.cy / 5) * 5}`
    if (!groups[key]) groups[key] = []
    groups[key].push(c)
  }
  return Object.values(groups).filter(g => g.length > 1)
}

function mergeStackedGroup(group) {
  const sorted = [...group].sort((a, b) => a.z0 - b.z0)
  const bottom  = sorted[0]
  const top     = sorted[sorted.length - 1]
  const totalH  = (top.z0 + top.H) - bottom.z0
  const blockName = `_merged_${sorted.map(c => c.blockName).join('_')}`
  const allFronts = sorted.flatMap(c => c.frontSizes || [])
  const totalFronts = sorted.reduce(
    (n, c) => n + (c.drawerCount || 0) + (c.doorCount || 0), 0)
  return {
    ...bottom,
    blockName,
    H: totalH,
    drawerCount: totalFronts || sorted.length,
    doorCount: 0,
    shelfCount: 0,
    fixedShelfCount: 0,
    frontSizes: allFronts,
    _merged: true,
    _mergedCount: sorted.length,
    _mergedFrom: sorted.map(c => c.blockName),
    warnings: [`Merged from ${sorted.length} stacked boxes`],
  }
}

// ── Material swatch ───────────────────────────────────────────────────────

function MaterialSwatch({ color, name, code }) {
  if (!code && !name) return <span style={{ color: '#8899BB', fontSize: 11 }}>None selected</span>
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ width: 16, height: 16, borderRadius: 3, background: color || '#ccc', border: '1px solid rgba(255,255,255,0.2)', flexShrink: 0 }} />
      <span style={{ fontSize: 11 }}>{name || code}</span>
    </div>
  )
}

// ── Summary cards ─────────────────────────────────────────────────────────

function SummaryCard({ value, label }) {
  return (
    <div style={s.summaryCard}>
      <div style={s.summaryVal}>{value}</div>
      <div style={s.summaryKey}>{label}</div>
    </div>
  )
}

// ── Material cell (per-row override) ─────────────────────────────────────

function MatCell({ mat, onClick, onReset }) {
  if (!mat) {
    return (
      <button onClick={onClick}
        style={{ background: 'none', border: '1px dashed rgba(255,255,255,0.15)', borderRadius: 4,
          padding: '2px 6px', fontSize: 10, color: '#8899BB', cursor: 'pointer' }}>
        Main ▾
      </button>
    )
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
      <button onClick={onClick}
        style={{ display: 'flex', alignItems: 'center', gap: 3, background: 'rgba(255,255,255,0.08)',
          border: '1px solid rgba(255,255,255,0.2)', borderRadius: 4,
          padding: '2px 6px', fontSize: 10, color: '#DDE1F0', cursor: 'pointer' }}>
        <div style={{ width: 10, height: 10, borderRadius: 2, background: mat.hex || '#ccc', flexShrink: 0 }} />
        <span style={{ maxWidth: 60, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {mat.name || mat.code}
        </span> ▾
      </button>
      <button onClick={onReset} title="Reset to main"
        style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: '#8899BB', padding: 0 }}>
        ×
      </button>
    </div>
  )
}

// ── Picker popover ────────────────────────────────────────────────────────

function PickerPopover({ blockName, target, companySlug, selectedCode, onSelect, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])
  return (
    <div ref={ref} style={{
      position: 'fixed', right: 20, top: '50%', transform: 'translateY(-50%)',
      zIndex: 3000, background: '#fff', borderRadius: 10, padding: 12,
      boxShadow: '0 8px 32px rgba(0,0,0,0.4)', width: 310, maxHeight: '70vh', overflowY: 'auto',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontWeight: 600, color: '#333', fontSize: 12 }}>
          {target === 'front' ? 'Front override' : 'Carcass override'}
          {blockName !== '_bulk' ? ` — ${blockName}` : ' — selected cabinets'}
        </span>
        <button onClick={onClose}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: '#999' }}>✕</button>
      </div>
      <MaterialLibrary target={target} companySlug={companySlug} selectedCode={selectedCode}
        onSelect={mat => { onSelect(mat); onClose() }} libraryOnly />
    </div>
  )
}

// ── Cabinet table ─────────────────────────────────────────────────────────

function CabinetTable({ cabinets, typeOverrides, onTypeChange,
  matOverrides, onOpenPicker, onResetMat, selectedRows, onSelectRow, onSelectWall }) {
  const byWall = {}
  for (const c of cabinets) {
    const wall = c.wall || '?'
    if (!byWall[wall]) byWall[wall] = []
    byWall[wall].push(c)
  }

  return (
    <div style={s.section}>
      <div style={s.label}>Cabinets by wall</div>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={{ ...s.th, width: 22 }}></th>
            <th style={s.th}>Wall</th>
            <th style={s.th}>2020 Code</th>
            <th style={s.th}>WoodCalc Type</th>
            <th style={s.th}>W × H × D</th>
            <th style={s.th}>Elev.</th>
            <th style={s.th}>Front</th>
            <th style={s.th}>Carcass</th>
            <th style={s.th}>Doors</th>
            <th style={s.th}>Drawers</th>
            <th style={s.th}>Glass</th>
            <th style={s.th}>Shelves</th>
            <th style={s.th}>Warn</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(byWall).sort(([a], [b]) => a.localeCompare(b)).map(([wall, cabs]) =>
            cabs.map((c, i) => {
              const override = typeOverrides[c.blockName]
              const hasOverride = !!override
              const mapping = hasOverride
                ? typeFromValue(override)
                : c._merged
                  ? { category: 'base', subtype: 'Drawers' }
                  : { category: c.mappedCategory, subtype: c.mappedSubtype }
              const isUnmapped = !mapping.category
              const currentVal = hasOverride
                ? override
                : mapping.category ? typeValue(mapping.category, mapping.subtype) : ''
              const frontMat   = matOverrides[c.blockName]?.front   || null
              const carcassMat = matOverrides[c.blockName]?.carcass || null
              const isPanel    = !!c.panel

              return (
                <tr key={c.blockName} style={isUnmapped ? s.unmapped : {}}>
                  <td style={s.td}>
                    <input type="checkbox" checked={selectedRows.has(c.blockName)}
                      onChange={e => onSelectRow(c.blockName, e.target.checked)}
                      style={{ cursor: 'pointer' }} />
                  </td>
                  <td style={s.td}>
                    {i === 0
                      ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <strong>Wall {wall}</strong>
                          <button onClick={() => onSelectWall(wall, cabs)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 9, color: '#8899BB' }}>all</button>
                        </span>
                      : ''}
                  </td>
                  <td style={s.td}>
                    <code>{c.code}</code>
                    {c._merged && (
                      <span style={{ marginLeft: 4, background: 'rgba(91,141,239,0.2)', color: '#5B8DEF', borderRadius: 3, padding: '1px 5px', fontSize: 10 }}>
                        ×{c._mergedCount} merged
                      </span>
                    )}
                  </td>
                  <td style={s.td}>
                    <select
                      style={{ ...s.select, borderColor: isUnmapped ? WARN : 'rgba(255,255,255,0.15)' }}
                      value={currentVal}
                      onChange={e => onTypeChange(c.blockName, e.target.value)}
                    >
                      {!currentVal && <option value="">— select type —</option>}
                      {WOODCALC_TYPES.map(t => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </td>
                  <td style={s.td}>{c.W} × {c.H} × {c.D}</td>
                  <td style={s.td}>{c.z0}</td>
                  <td style={s.td}>
                    <MatCell mat={frontMat}
                      onClick={() => onOpenPicker(c.blockName, 'front')}
                      onReset={() => onResetMat(c.blockName, 'front')} />
                  </td>
                  <td style={s.td}>
                    {!isPanel && (
                      <MatCell mat={carcassMat}
                        onClick={() => onOpenPicker(c.blockName, 'carcass')}
                        onReset={() => onResetMat(c.blockName, 'carcass')} />
                    )}
                  </td>
                  <td style={s.td}>{c.doorCount}</td>
                  <td style={s.td}>{c.drawerCount}</td>
                  <td style={s.td}>{c.glassDoorCount}</td>
                  <td style={s.td}>{c.shelfCount}{c.fixedShelfCount ? ` + ${c.fixedShelfCount} fixed` : ''}</td>
                  <td style={s.td}>
                    {c.glassDoorCount > 0 && (
                      <span style={{ ...s.warnChip, background: 'rgba(91,141,239,0.2)', color: '#5B8DEF' }}
                        title="Glass door — frame type to confirm (aluminium / wood frame)">glass</span>
                    )}
                    {c.warnings.map((w, j) => (
                      <span key={j} style={s.warnChip} title={w}>⚠</span>
                    ))}
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────

export default function Dxf2020Preview({ roomId, projectDefaults, existingCabinetCount = 0, onDone, onCancel, companySlug }) {
  const { t } = useTranslation()
  // States: idle | parsing | error | previewing | importing | done
  const [phase, setPhase]         = useState('idle')
  const [progress, setProgress]   = useState(0)        // 0–1
  const [errorMsg, setErrorMsg]   = useState('')
  const [layout, setLayout]       = useState(null)     // {cabinets, walls, openings, ...}
  const [fileName, setFileName]   = useState('')
  const [fileSize, setFilesSize]  = useState(0)
  const [sha256, setSha256]       = useState('')
  const [typeOverrides, setTypeOverrides] = useState({}) // blockName → 'cat|sub'
  const [mergeStacked, setMergeStacked]   = useState(true)
  const [matOverrides, setMatOverrides]   = useState({}) // blockName → { front?, carcass? }
  const [openPicker, setOpenPicker]       = useState(null) // { blockName, target } | null
  const [selectedRows, setSelectedRows]   = useState(new Set())
  const [doorStyle, setDoorStyle]         = useState('Gola')
  const [materials, setMaterials] = useState(() => ({
    carcassColor:        projectDefaults?.carcassColor        || '#F5F0E8',
    carcassMaterial:     projectDefaults?.carcassMaterial     || 'matt',
    carcassMaterialCode: projectDefaults?.carcassMaterialCode || null,
    carcassMaterialName: projectDefaults?.carcassMaterialName || null,
    carcassTextureUrl:   projectDefaults?.carcassTextureUrl   || null,
    frontColor:          projectDefaults?.frontColor          || '#FFFFFF',
    frontMaterial:       projectDefaults?.frontFinish         || 'matt',
    frontMaterialCode:   projectDefaults?.frontMaterialCode   || null,
    frontMaterialName:   projectDefaults?.frontMaterialName   || null,
    frontMaterialThickness: projectDefaults?.frontMaterialThickness || 18,
    frontTextureUrl:     projectDefaults?.frontTextureUrl     || null,
  }))

  const workerRef = useRef(null)
  const fileRef   = useRef(null)
  const fileInputRef = useRef(null)

  // ── Derived: stacked merge ────────────────────────────────────────────────
  const stackedGroups = layout ? detectStackedGroups(layout.cabinets) : []
  const mergedBlockNamesSet = new Set(stackedGroups.flatMap(g => g.map(c => c.blockName)))
  const effectiveCabinets = (() => {
    if (!layout) return []
    if (!mergeStacked || stackedGroups.length === 0) return layout.cabinets
    const added = new Set()
    const result = []
    for (const c of layout.cabinets) {
      if (!mergedBlockNamesSet.has(c.blockName)) {
        result.push(c)
      } else if (!added.has(c.blockName)) {
        const group = stackedGroups.find(g => g.some(x => x.blockName === c.blockName))
        if (group) {
          result.push(mergeStackedGroup(group))
          group.forEach(x => added.add(x.blockName))
        }
      }
    }
    return result
  })()

  // Clean up worker on unmount
  useEffect(() => () => { workerRef.current?.terminate() }, [])

  // ── Trigger file picker ──

  function pickFile() {
    fileInputRef.current?.click()
  }

  // ── Handle file selection → kick off worker ──

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    setFileName(file.name)
    setFilesSize(file.size)
    setPhase('parsing')
    setProgress(0)
    setErrorMsg('')

    // Compute SHA-256 in parallel (small cost — file is in memory already)
    computeSha256(file).then(setSha256).catch(() => setSha256(''))

    // Spin up the worker
    const worker = new Worker(
      new URL('./dxf2020Worker.js', import.meta.url),
      { type: 'module' },
    )
    workerRef.current = worker

    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        setProgress(Math.min(data.bytes / data.total, 1))
      } else if (data.type === 'done') {
        worker.terminate()
        workerRef.current = null
        setProgress(1)
        const result = analyze(data.blocks, data.inserts)
        setLayout(result)
        setPhase('previewing')
      } else if (data.type === 'error') {
        worker.terminate()
        workerRef.current = null
        setErrorMsg(data.message)
        setPhase('error')
      } else if (data.type === 'cancelled') {
        worker.terminate()
        workerRef.current = null
        setPhase('idle')
      }
    }
    worker.onerror = err => {
      worker.terminate()
      workerRef.current = null
      setErrorMsg(err.message || 'Unknown worker error')
      setPhase('error')
    }

    fileRef.current = file
    worker.postMessage({ type: 'parse', file })
  }

  function cancelParse() {
    workerRef.current?.postMessage({ type: 'cancel' })
  }

  // ── Type override handling ──

  function onTypeChange(blockName, value) {
    setTypeOverrides(prev => ({ ...prev, [blockName]: value }))
  }

  // ── Per-row material overrides ──

  function onOpenPicker(blockName, target) {
    setOpenPicker({ blockName, target })
  }

  function onClosePicker() {
    setOpenPicker(null)
  }

  function onPickerSelect(mat) {
    if (!openPicker) return
    const { blockName, target } = openPicker
    if (blockName === '_bulk') {
      // Apply to all selected rows
      setMatOverrides(prev => {
        const next = { ...prev }
        for (const bn of selectedRows) {
          next[bn] = { ...next[bn], [target]: mat }
        }
        return next
      })
    } else {
      setMatOverrides(prev => ({
        ...prev,
        [blockName]: { ...prev[blockName], [target]: mat },
      }))
    }
  }

  function onResetMat(blockName, target) {
    setMatOverrides(prev => {
      const updated = { ...prev[blockName] }
      delete updated[target]
      return Object.keys(updated).length ? { ...prev, [blockName]: updated } : (() => { const n = { ...prev }; delete n[blockName]; return n })()
    })
  }

  function onSelectRow(blockName, checked) {
    setSelectedRows(prev => {
      const next = new Set(prev)
      if (checked) next.add(blockName); else next.delete(blockName)
      return next
    })
  }

  function onSelectWall(wall, cabs) {
    const names = cabs.map(c => c.blockName)
    setSelectedRows(prev => {
      const allSelected = names.every(n => prev.has(n))
      const next = new Set(prev)
      if (allSelected) names.forEach(n => next.delete(n))
      else names.forEach(n => next.add(n))
      return next
    })
  }

  // ── Build POST payload ──

  function buildPayload() {
    const cabinets = effectiveCabinets.map(c => {
      const override = typeOverrides[c.blockName]
      const { category, subtype } = override
        ? typeFromValue(override)
        : c._merged
          ? { category: 'base', subtype: 'Drawers' }
          : { category: c.mappedCategory, subtype: c.mappedSubtype }
      return {
        code:          c.code,
        blockName:     c.blockName,
        category,
        subtype,
        W: c.W, H: c.H, D: c.D, z0: c.z0,
        cx: c.cx, cy: c.cy,
        px: c.px, py: c.py,
        rotation:      c.rotation,
        wall:          c.wall,
        doorCount:     c.doorCount,
        drawerCount:   c.drawerCount,
        glassDoorCount: c.glassDoorCount,
        shelfCount:    c.shelfCount,
        fixedShelfCount: c.fixedShelfCount ?? 0,
        fixedPanelCount: c.fixedPanelCount ?? 0,
        ...(c.corner ? { corner: true, cornerWalls: c.cornerWalls, legDepth: c.legDepth, blindSide: c.blindSide } : {}),
        ...(c.panel ? { panel: true, panelKind: c.panelKind } : {}),
        ...(c._merged ? { mergedFrom: c._mergedFrom } : {}),
        ...(c.sinkKind ? { sinkKind: c.sinkKind } : {}),
        frontSizes:    c.frontSizes,
        warnings:      c.warnings,
      }
    })

    const mappingUsed = {}
    for (const c of effectiveCabinets) {
      const override = typeOverrides[c.blockName]
      const defaultType = c._merged
        ? typeValue('base', 'Drawers')
        : (c.mappedCategory ? typeValue(c.mappedCategory, c.mappedSubtype) : 'unmapped')
      mappingUsed[c.code] = override || defaultType
    }

    // Per-cabinet material overrides: convert front/carcass matObj → backend field names
    const materialOverrides = {}
    for (const [blockName, overrides] of Object.entries(matOverrides)) {
      const perCab = {}
      if (overrides.front) {
        perCab.frontColor            = overrides.front.hex        || '#FFFFFF'
        perCab.frontMaterial         = overrides.front.finish     || 'matt'
        perCab.frontMaterialCode     = overrides.front.code       || null
        perCab.frontMaterialName     = overrides.front.name       || null
        perCab.frontTextureUrl       = overrides.front.textureUrl || null
        perCab.frontMaterialThickness = overrides.front.thickness || 18
      }
      if (overrides.carcass) {
        perCab.carcassColor        = overrides.carcass.hex        || '#F5F0E8'
        perCab.carcassMaterial     = overrides.carcass.finish     || 'matt'
        perCab.carcassMaterialCode = overrides.carcass.code       || null
        perCab.carcassMaterialName = overrides.carcass.name       || null
        perCab.carcassTextureUrl   = overrides.carcass.textureUrl || null
      }
      if (Object.keys(perCab).length) materialOverrides[blockName] = perCab
    }

    return {
      file_name:      fileName,
      file_size:      fileSize,
      sha256,
      parser_version: '1.0',
      cabinets,
      walls:    layout.walls,
      wallSegments: layout.wallSegments,
      ceilingHeight: layout.ceilingHeight,
      openings: layout.openings,
      appliances: layout.appliances,
      plinth:   { height: layout.plinthHeight },
      skipped_count: layout.stats.skippedCount,
      warnings: layout.warnings,
      mapping_used: mappingUsed,
      materials,
      material_overrides: materialOverrides,
      door_style: doorStyle,
    }
  }

  // ── Import ──

  async function doImport() {
    if (existingCabinetCount > 0 && !window.confirm(t('kitchenPlannerModule.import2020ReplaceConfirm', { count: existingCabinetCount }))) return
    setPhase('importing')
    try {
      const payload = buildPayload()
      const room = await postImport2020(roomId, payload)
      setPhase('done')
      onDone(room)
    } catch (err) {
      setErrorMsg(err.message)
      setPhase('error')
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div style={s.overlay}>
      <div style={s.modal}>
        {/* Header */}
        <div style={s.header}>
          <span>Import from 2020 Design (DXF)</span>
          <button onClick={onCancel} style={{ ...s.btn, ...s.secondary, padding: '4px 10px' }}>✕</button>
        </div>

        {/* Body */}
        <div style={s.body}>

          {/* IDLE: file pick */}
          {phase === 'idle' && (
            <div style={{ textAlign: 'center', padding: '40px 20px' }}>
              <div style={{ fontSize: 15, marginBottom: 10 }}>
                Choose the <strong>.dxf</strong> file exported from 2020 Design.
              </div>
              <div style={{ color: '#7788AA', fontSize: 12, marginBottom: 24 }}>
                The file is parsed in your browser — it is never uploaded to the server.
              </div>
              <button style={{ ...s.btn, ...s.primary, fontSize: 14, padding: '10px 28px' }} onClick={pickFile}>
                Choose DXF file…
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".dxf"
                style={{ display: 'none' }}
                onChange={onFileChosen}
              />
            </div>
          )}

          {/* PARSING: progress */}
          {phase === 'parsing' && (
            <div style={{ padding: '30px 10px' }}>
              <div style={{ marginBottom: 8 }}>{fileName}</div>
              <div style={{ color: '#8899BB', fontSize: 12, marginBottom: 16 }}>
                Parsing {(fileSize / 1_048_576).toFixed(0)} MB in browser — do not close this tab…
              </div>
              <div style={s.progressBar}>
                <div style={{ ...s.progressFill, width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div style={{ textAlign: 'right', fontSize: 11, color: '#8899BB', marginTop: 6 }}>
                {Math.round(progress * 100)}%
              </div>
              <div style={{ marginTop: 20, textAlign: 'center' }}>
                <button style={{ ...s.btn, ...s.secondary }} onClick={cancelParse}>Cancel</button>
              </div>
            </div>
          )}

          {/* ERROR */}
          {phase === 'error' && (
            <div style={{ padding: 20, color: '#E74C3C' }}>
              <strong>Error:</strong> {errorMsg}
              <div style={{ marginTop: 16 }}>
                <button style={{ ...s.btn, ...s.secondary }} onClick={() => setPhase('idle')}>← Back</button>
              </div>
            </div>
          )}

          {/* PREVIEWING */}
          {(phase === 'previewing' || phase === 'importing') && layout && (
            <>
              {/* Per-row material picker popover */}
              {openPicker && (
                <PickerPopover
                  blockName={openPicker.blockName}
                  target={openPicker.target}
                  companySlug={companySlug}
                  selectedCode={
                    openPicker.blockName === '_bulk'
                      ? null
                      : openPicker.target === 'front'
                        ? matOverrides[openPicker.blockName]?.front?.code || null
                        : matOverrides[openPicker.blockName]?.carcass?.code || null
                  }
                  onSelect={onPickerSelect}
                  onClose={onClosePicker}
                />
              )}
              {/* Summary */}
              <div style={s.summaryGrid}>
                <SummaryCard value={layout.stats.cabinetCount}  label="Cabinets" />
                <SummaryCard value={layout.stats.wallCount}     label="Walls" />
                <SummaryCard value={layout.stats.openingCount}  label="Openings" />
                <SummaryCard value={layout.stats.applianceCount} label="Appliances" />
                <SummaryCard value={layout.stats.skippedCount}  label="Skipped (decor)" />
                <SummaryCard value={layout.stats.warningCount}  label="Warnings" />
              </div>

              {/* Global warnings */}
              {layout.warnings.length > 0 && (
                <div style={{ background: 'rgba(232,168,58,0.1)', border: `1px solid ${WARN}`, borderRadius: 7, padding: '10px 14px', marginBottom: 16 }}>
                  {layout.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
                </div>
              )}

              {/* Glass door notice */}
              {effectiveCabinets.some(c => c.glassDoorCount > 0) && (
                <div style={{ background: 'rgba(91,141,239,0.08)', border: '1px solid rgba(91,141,239,0.3)', borderRadius: 7, padding: '8px 14px', marginBottom: 16, fontSize: 12 }}>
                  Glass door frame type to confirm (aluminium / wood frame) — {effectiveCabinets.filter(c => c.glassDoorCount > 0).length} cabinet{effectiveCabinets.filter(c => c.glassDoorCount > 0).length > 1 ? 's' : ''}
                </div>
              )}

              {/* Materials */}
              <div style={s.section}>
                <div style={s.label}>Materials for imported cabinets</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <div style={{ ...s.label, marginBottom: 4 }}>
                      Carcass — <MaterialSwatch color={materials.carcassColor} name={materials.carcassMaterialName} code={materials.carcassMaterialCode} />
                    </div>
                    <div style={{ background: '#fff', borderRadius: 8, padding: 8 }}>
                      <MaterialLibrary
                        target="carcass"
                        companySlug={companySlug}
                        selectedCode={materials.carcassMaterialCode}
                        onSelect={mat => setMaterials(prev => ({
                          ...prev,
                          carcassColor:        mat.hex        || prev.carcassColor,
                          carcassMaterial:     mat.finish     || prev.carcassMaterial,
                          carcassMaterialCode: mat.code       || null,
                          carcassMaterialName: mat.name       || null,
                          carcassTextureUrl:   mat.textureUrl || null,
                        }))}
                        libraryOnly
                      />
                    </div>
                  </div>
                  <div>
                    <div style={{ ...s.label, marginBottom: 4 }}>
                      Front — <MaterialSwatch color={materials.frontColor} name={materials.frontMaterialName} code={materials.frontMaterialCode} />
                    </div>
                    <div style={{ background: '#fff', borderRadius: 8, padding: 8 }}>
                      <MaterialLibrary
                        target="front"
                        companySlug={companySlug}
                        selectedCode={materials.frontMaterialCode}
                        onSelect={mat => setMaterials(prev => ({
                          ...prev,
                          frontColor:          mat.hex        || prev.frontColor,
                          frontMaterial:       mat.finish     || prev.frontMaterial,
                          frontMaterialCode:   mat.code       || null,
                          frontMaterialName:   mat.name       || null,
                          frontTextureUrl:     mat.textureUrl || null,
                          frontMaterialThickness: mat.thickness || prev.frontMaterialThickness,
                        }))}
                        libraryOnly
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Door style */}
              <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, color: '#DDE1F0' }}>
                <span style={{ color: '#8899BB' }}>Door style:</span>
                {['Gola', 'Handle', 'Push'].map(style => (
                  <label key={style} style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="radio" name="doorStyle" value={style}
                      checked={doorStyle === style}
                      onChange={() => setDoorStyle(style)}
                      style={{ cursor: 'pointer' }} />
                    {style}
                  </label>
                ))}
              </div>

              {/* Merge stacked checkbox */}
              {stackedGroups.length > 0 && (
                <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#DDE1F0' }}>
                  <input
                    type="checkbox"
                    id="mergeStacked"
                    checked={mergeStacked}
                    onChange={e => setMergeStacked(e.target.checked)}
                    style={{ cursor: 'pointer' }}
                  />
                  <label htmlFor="mergeStacked" style={{ cursor: 'pointer' }}>
                    Merge {stackedGroups.length} stacked {stackedGroups.length === 1 ? 'group' : 'groups'} into single cabinet{stackedGroups.length > 1 ? 's' : ''} (default: 3-drawer unit)
                  </label>
                </div>
              )}

              {/* Bulk material buttons (shown when rows selected) */}
              {selectedRows.size > 0 && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 11, color: '#8899BB' }}>{selectedRows.size} selected</span>
                  <button onClick={() => onOpenPicker('_bulk', 'front')}
                    style={{ ...s.btn, ...s.secondary, fontSize: 11, padding: '4px 10px' }}>Set front…</button>
                  <button onClick={() => onOpenPicker('_bulk', 'carcass')}
                    style={{ ...s.btn, ...s.secondary, fontSize: 11, padding: '4px 10px' }}>Set carcass…</button>
                  <button onClick={() => setSelectedRows(new Set())}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: '#8899BB' }}>Clear</button>
                </div>
              )}

              {/* Cabinet table */}
              {effectiveCabinets.length > 0 && (
                <CabinetTable
                  cabinets={effectiveCabinets}
                  typeOverrides={typeOverrides}
                  onTypeChange={onTypeChange}
                  matOverrides={matOverrides}
                  onOpenPicker={onOpenPicker}
                  onResetMat={onResetMat}
                  selectedRows={selectedRows}
                  onSelectRow={onSelectRow}
                  onSelectWall={onSelectWall}
                />
              )}

              {/* Openings */}
              {layout.openings.length > 0 && (
                <div style={s.section}>
                  <div style={s.label}>Openings</div>
                  <table style={s.table}>
                    <thead>
                      <tr>
                        <th style={s.th}>Type</th>
                        <th style={s.th}>Code</th>
                        <th style={s.th}>Wall</th>
                        <th style={s.th}>W × H</th>
                        <th style={s.th}>Sill</th>
                      </tr>
                    </thead>
                    <tbody>
                      {layout.openings.map(o => (
                        <tr key={o.blockName}>
                          <td style={s.td}>{o.openingType}</td>
                          <td style={s.td}><code>{o.code}</code></td>
                          <td style={s.td}>{o.wall || '?'}</td>
                          <td style={s.td}>{o.W} × {o.H}</td>
                          <td style={s.td}>{o.sill}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Appliances */}
              {layout.appliances.length > 0 && (
                <div style={s.section}>
                  <div style={s.label}>Appliances</div>
                  <table style={s.table}>
                    <thead>
                      <tr>
                        <th style={s.th}>Type</th>
                        <th style={s.th}>Code</th>
                      </tr>
                    </thead>
                    <tbody>
                      {layout.appliances.map(a => (
                        <tr key={a.blockName}>
                          <td style={s.td}>{a.appType}</td>
                          <td style={s.td}><code>{a.code}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Not imported panels (shelves, bulkheads, peninsula) */}
              {(() => {
                const notImported = layout.cabinets.filter(c => c.panel && c.panelKind !== 'side_panel')
                if (!notImported.length) return null
                const reasonFor = kind => kind === 'shelf' ? 'Floating shelf' : kind === 'bulkhead' ? 'Overhead bulkhead' : kind === 'cladding' ? 'Wall cladding' : 'Not a cabinet'
                return (
                  <div style={s.section}>
                    <div style={s.label}>Not imported</div>
                    <table style={s.table}>
                      <thead>
                        <tr>
                          <th style={s.th}>Code</th>
                          <th style={s.th}>W × H × D</th>
                          <th style={s.th}>Wall</th>
                          <th style={s.th}>Elev.</th>
                          <th style={s.th}>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {notImported.map(c => (
                          <tr key={c.blockName} style={{ opacity: 0.6 }}>
                            <td style={s.td}><code>{c.code}</code></td>
                            <td style={s.td}>{c.W} × {c.H} × {c.D}</td>
                            <td style={s.td}>{c.wall || '?'}</td>
                            <td style={s.td}>{c.z0}</td>
                            <td style={s.td}>{reasonFor(c.panelKind)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })()}
            </>
          )}

          {/* DONE */}
          {phase === 'done' && (
            <div style={{ padding: 30, textAlign: 'center', color: '#2AC87A', fontSize: 15 }}>
              ✓ Import complete — kitchen planner populated.
            </div>
          )}

        </div>

        {/* Footer */}
        <div style={s.footer}>
          {phase === 'idle' && (
            <button style={{ ...s.btn, ...s.secondary }} onClick={onCancel}>Cancel</button>
          )}
          {phase === 'error' && (
            <button style={{ ...s.btn, ...s.secondary }} onClick={onCancel}>Close</button>
          )}
          {phase === 'previewing' && (
            <>
              <button style={{ ...s.btn, ...s.secondary }} onClick={onCancel}>Cancel</button>
              <button
                style={{ ...s.btn, ...s.primary }}
                onClick={doImport}
                disabled={effectiveCabinets.some(c => {
                  const ov = typeOverrides[c.blockName]
                  return !ov && !c.mappedCategory && !c._merged
                })}
              >
                Import into Kitchen Planner
              </button>
            </>
          )}
          {phase === 'importing' && (
            <span style={{ color: '#8899BB' }}>Saving…</span>
          )}
          {phase === 'done' && (
            <button style={{ ...s.btn, ...s.primary }} onClick={onCancel}>Close</button>
          )}
        </div>

      </div>
    </div>
  )
}

// ── SHA-256 helper (browser SubtleCrypto) ─────────────────────────────────

async function computeSha256(file) {
  const buf = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}
