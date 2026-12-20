import React, { useState, useCallback, useEffect, useMemo, useRef, lazy, Suspense } from 'react'
import { CT_OVERHANG_DEFAULTS, CT_OVERHANG_SIDES, countertopOverhang } from './countertopOverhang'
import { lShapeLeg } from './lShape'
import { SINK_KINDS, SINK_FINISHES, resolveSink } from './sinkOptions'
import { authFetch, withCompanyParam, isReadOnly, getRole } from '../../api/auth'
import MaterialLibrary from './MaterialLibrary'
import { calculateCabinet, zonePresetSpec, resolveZonePreset, ledStripMetersFor, setRoomBackPanel, cabinetBadges, setDrawerSystemCatalog, detectCornerJoins, isShelfEligible, getDefaultDoorCount, hasSingleDoorWidth, isCarcassCabinet, cabinetConfig, nonCarcassPieceDims, fillerCleatDims, APPLIANCE_SUBTYPES, isBackPanel, isOpenBox, hasGlassShelves, shelfCountFor, maxShelvesFor, panelFace, glassShelfSpec, getEdgeBanding, panelEdgeBanding, flatPieceEdgeBanding, edgeBandingByMaterialMm, flatPieceEdgeBandingByMaterialMm, getCompanyGlassDoor, glassOrderItems, APPLIANCE_NICHE, nicheDoorHeights, isHoodCabinet, hoodCabinetSpec, isOvenMicroTower, ovenMicroTowerSpec } from './formulaEngine'
import { useCompanyStandards, useProductionPricing, useRoomSheetUsage } from '../../api/companySettings'
import { useRoomLockActions } from '../rooms/useRoomLockActions'
import LinkProjectModal from '../rooms/LinkProjectModal'
import GlassOrderModal from './GlassOrderModal'
import ZonePresetPicker from './ZonePresetPicker'
import SidebarBoundary from './SidebarBoundary'
import AccessoryPanel from './AccessoryPanel'
import DrawingsTab from './DrawingsTab'
import { acceptsAccessories, accessoriesReplaceShelves, accessoryBomSummary } from './accessories'
import { activeTotal } from './revisions'
import RoomHistoryPanel from './RoomHistoryPanel'
import { useDesignHistory, isTypingTarget } from './designHistory'
import { useMaterialTextureMap } from './materialTextureMap'
const KitchenPlanner3D = lazy(() => import('./KitchenPlanner3D'))
import { ROOM_ELEMENTS, RoomElementPalette, ElementProperties } from './RoomElementsPanel'
import RoomCanvas, { getCabinetEdgePx, resolveBacksplashSegmentPx } from './RoomCanvas'
import { migrateLegacyWalls } from './wallGeometry'
import {
  computeStairSteps, checkStairWallSupport,
  DEFAULT_CONSTRUCTION_STYLE, DEFAULT_TREAD_THICKNESS, MIN_TREAD_THICKNESS, MAX_TREAD_THICKNESS, DEFAULT_SUPPORT_SIDE,
} from './stairGeometry'
import CabinetCatalog, { CountertopPicker, COUNTERTOP_MATERIALS, SinkPicker } from './CabinetCatalog'
import DesignerAgentChat from './DesignerAgentChat'
import ProposalTab, { computeProposalTotals, defaultProposalExtras } from './ProposalTab'
import ContractTab from './ContractTab'
import LeadCaptureModal from './LeadCaptureModal'
import ErrorBoundary from '../../components/ErrorBoundary'
import { useTranslation } from '../../i18n/LanguageContext'
import { partNameAr } from './partNamesAr'
import { applyProjectDefaults, backfillOverrideFlags } from './projectDefaultsApply'
import OnboardingTour from '../../components/OnboardingTour'
import configuratorSteps from '../../onboardingSteps/configurator'
import { roomSkirtingHeight, cabinetHeightStamp, roomHeightStandard, wallResizeElevation } from './heights'
import { syncCabinets, unitOverrideState } from '../unitPanels/sync'
import FloatingCard from './FloatingCard'
import CustomizePanel, { CustomizedBadge } from '../unitPanels/CustomizePanel'
import { availablePresets } from '../unitPanels/presets'
import { withPanelOverrides } from '../unitPanels/editing'
import { isCustomizable, kitchenUnitPanels } from '../unitPanels/kitchenPanels'
import LibraryPicker from '../library/LibraryPicker'
import PlacedItemsBom from '../library/PlacedItemsBom'
import PlacedModelPanel from '../library/PlacedModelPanel'
import { newPlacedModel, placeAt, resolvePlacements, rotateBy } from '../library/placement'
import Dxf2020Preview from './Dxf2020Preview'

// Numeric dimension input that keeps its own local text while typing.
// A plain controlled <input value={number}> fights the user: clearing the
// field commits 0 immediately, which then re-renders value="0" and blocks
// further typing. This buffers raw text locally and only commits upward
// once it parses to a valid number, so blank-then-retype works normally.
function DimInput({ value, onCommit, style }) {
  const [text, setText] = useState(String(value ?? ''))
  useEffect(() => {
    setText(String(value ?? ''))
  }, [value])
  return (
    <input
      type="number"
      value={text}
      onChange={e => {
        const raw = e.target.value
        setText(raw)
        if (raw !== '' && !Number.isNaN(+raw)) {
          onCommit(+raw)
        }
      }}
      onBlur={() => {
        if (text === '' || Number.isNaN(+text)) {
          setText(String(value ?? ''))
        }
      }}
      style={style}
    />
  )
}

const SCALE = 0.16
const GRID = 50
const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const LIGHT = '#F7F4F0'

// `label` stays in English — it's copied onto the placed element (addElement below)
// and persisted as part of the saved room design, read back regardless of the
// viewer's later language choice. `labelKey` is used only for the picker's display.

// Catalog labels carry the width ("Wall 200", "Filler Wall 50mm"), so a width
// edit also swaps that trailing number. Custom names without it stay as typed.
const LABEL_WIDTH_RE = /^(.*\s)(\d+)(mm)?$/
function relabelForWidth(label, oldW, newW) {
  if (typeof label !== 'string') return label
  const m = label.match(LABEL_WIDTH_RE)
  return m && Number(m[2]) === Number(oldW) ? `${m[1]}${newW}${m[3] || ''}` : label
}
// Projects saved before the fix above can hold catalog cabinets whose name
// still shows the old width. Bring the name in line with the width on load.
function syncLabelToWidth(c) {
  if (!c || c.isCustom || typeof c.label !== 'string' || !c.width) return c
  const m = c.label.match(LABEL_WIDTH_RE)
  if (!m || Number(m[2]) === Number(c.width)) return c
  return { ...c, label: `${m[1]}${c.width}${m[3] || ''}` }
}

const snap = v => Math.round(v / GRID) * GRID

// Where a newly added cabinet/element should land: the center of the drawn
// walls' bounding box. Cabinets/elements used to always drop at a fixed
// (200,200)-ish point regardless of the walls -- fine for a room drawn near
// the canvas origin, but if the walls were drawn far from it, every new item
// landed nowhere near the room, forcing a zoom-out-and-drag-back each time.
// Falls back to that same original point when there are no walls yet.
function getRoomDropPoint(walls) {
  if (!walls || walls.length === 0) return { x: 200, y: 200 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  walls.forEach(w => {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2)
    minY = Math.min(minY, w.y1, w.y2); maxY = Math.max(maxY, w.y1, w.y2)
  })
  // Walls store x1/y1/x2/y2 in on-canvas px (world units); cabinet/element x/y
  // are stored in real-world mm. SCALE (mm -> px, defined above) converts
  // between them, so the px-space center has to be divided back down to mm
  // here -- without this the result lands nowhere near the actual walls.
  return { x: (minX + maxX) / 2 / SCALE, y: (minY + maxY) / 2 / SCALE }
}


// Label for a bought-in aluminium glass door: the company's door material + finish.
function glassDoorLabel(c) {
  const finish = `${c.frameColor || 'black'} frame, ${c.glassType || 'clear'} glass`
  const code = getCompanyGlassDoor().materialCode
  return code ? `${code} (${finish})` : `Aluminium glass door (${finish})`
}

// Workshop label for an HDF back: its stock material when it has one.
function backPanelMaterialLabel(p) {
  return p.materialCode ? `${p.materialCode} (HDF ${p.thickness}mm)` : `HDF ${p.thickness}mm`
}

// Material label + edge banding for one carcass panel. An open box's pieces are
// all the box board, front edges banded in it (edgeFront).
function panelMaterialAndBanding(p, c, carcassMat, frontMat) {
  const face = panelFace(p)
  const mat = face === 'back' ? backPanelMaterialLabel(p) : face === 'front' ? frontMat : carcassMat
  const eb = panelEdgeBanding(p, c.carcassColor, c.frontColor, carcassMat, frontMat, c.doorStyle)
  return { mat, eb }
}

// The carcass/front material names a cabinet's parts and edge bands are listed
// under -- shared by the cut lists and the BOM's per-material edge band totals.
function bandMaterialNames(c) {
  return {
    carcassMat: c.carcassMaterialName || (c.carcassColor?.startsWith('#') ? null : c.carcassColor) || 'Carcass',
    frontMat: c.frontMaterialName || (c.frontColor?.startsWith('#') ? null : c.frontColor) || 'Front',
  }
}

// A Filler/Side Panel/Panel/Toe Kick is one flat board in its front material (a
// Filler also has its fixing cleat, cut from the carcass board).
function flatPieceRows(c, carcassMat, frontMat) {
  const { width, depth, thickness } = nonCarcassPieceDims(c)
  const rows = [{ name: c.subtype || 'Piece', qty: 1, width, depth, thickness, mat: frontMat, eb: flatPieceEdgeBanding(c, frontMat) }]
  if (c.subtype === 'Filler') {
    const cleat = fillerCleatDims(c)
    rows.push({ name: 'Filler Fixing Cleat', qty: 1, width: cleat.width, depth: cleat.depth, thickness: cleat.thickness, mat: carcassMat, eb: { T: 'None', B: 'None', L: 'None', R: frontMat } })
  }
  return rows
}

// A part's English name with its Arabic name underneath, for the workshop.
function PartName({ name, ar = partNameAr(name) }) {
  return (
    <>
      {name}
      {ar && <div dir="rtl" style={{ fontSize: 11, fontWeight: 500, color: '#888', textAlign: 'left' }}>{ar}</div>}
    </>
  )
}

function EBCell({ eb }) {
  const sides = [['T', eb.T || 'None'], ['B', eb.B || 'None'], ['L', eb.L || 'None'], ['R', eb.R || 'None']]
  return (
    <div style={{ fontSize: 10, lineHeight: 1.6 }}>
      {sides.map(([s, v]) => (
        <div key={s} style={{ color: v === 'None' ? '#ccc' : '#9B59B6' }}>
          <strong>{s}:</strong> {v}
        </div>
      ))}
    </div>
  )
}

// ─── Per-Cabinet Cut List ────────────────────────────────────────────
function PerCabinetCutList({ cabinets, calculateCabinet, ACCENT, DARK }) {
  const { t, language } = useTranslation()
  const [expanded, setExpanded] = React.useState({})
  const toggle = (id) => setExpanded(p => ({ ...p, [id]: !p[id] }))
  const badgeNums = cabinetBadges(cabinets)

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ fontWeight: 700, fontSize: 15, color: DARK, marginBottom: 12 }}>{t('kitchenPlannerModule.perCabinetCutList')}</div>
      {cabinets.map((c) => {
        // Fillers, side panels and other flat pieces are listed too, so their
        // edge banding can be checked here like a cabinet's.
        const flat = !isCarcassCabinet(c)
        if (flat && APPLIANCE_SUBTYPES.includes(c.subtype)) return null
        let result = { panels: [], doors: [], drawerFronts: [], hardware: null }
        if (!flat) {
          try { result = calculateCabinet(cabinetConfig(c)) } catch { return null }
        }
        const isOpen = expanded[c.id]
        const { carcassMat, frontMat } = bandMaterialNames(c)
        const flatRows = flat ? flatPieceRows(c, carcassMat, frontMat) : []
        // exclude toe kick from per-cabinet list
        const panels = result.panels.filter(p => !p.name.includes('Toe'))
        return (
          <div key={c.id} style={{ background: '#fff', borderRadius: 12, marginBottom: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            <div onClick={() => toggle(c.id)}
              style={{ padding: '12px 16px', background: isOpen ? ACCENT+'12' : '#FAFAFA', borderBottom: isOpen ? '1px solid '+ACCENT+'30' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>
                {String(badgeNums.get(c.id)).padStart(2,'0')} · {c.label}
                <span style={{ fontWeight: 400, color: '#888', fontSize: 11, marginLeft: 8 }}>{c.width}×{c.height}×{c.depth}mm · {c.doorStyle}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 11, color: '#888' }}>{panels.length + flatRows.length + result.doors.length + result.drawerFronts.length} {t('kitchenPlannerModule.parts')}</span>
                <span style={{ color: ACCENT, fontSize: 14 }}>{isOpen ? '▲' : '▼'}</span>
              </div>
            </div>
            {isOpen && (
              <>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#FAFAFA' }}>
                      {[t('kitchenPlannerModule.colPart'), t('kitchenPlannerModule.colQty'), t('kitchenPlannerModule.colWmm'), t('kitchenPlannerModule.colHmm'), t('kitchenPlannerModule.colThick'), t('kitchenPlannerModule.colMaterial'), t('kitchenPlannerModule.colEdgeBanding')].map((h, hi) => (
                        <th key={hi} style={{ padding: '8px 12px', textAlign: 'left', fontSize: 10, fontWeight: 600, color: '#888' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {panels.map((p, pi) => {
                      const { mat: panelMat, eb } = panelMaterialAndBanding(p, c, carcassMat, frontMat)
                      return (
                        <tr key={pi} style={{ borderBottom: '1px solid #F7F4F0' }}>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: DARK }}><PartName name={p.name} /></td>
                          <td style={{ padding: '8px 12px', fontSize: 12, color: '#666' }}>{p.qty}</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{p.width}</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{p.depth}</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{p.thickness}mm{isBackPanel(p)?' HDF':''}</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{panelMat}</td>
                          <td style={{ padding: '8px 12px' }}><EBCell eb={eb} /></td>
                        </tr>
                      )
                    })}
                    {flatRows.map((r, ri) => (
                      <tr key={'f'+ri} style={{ borderBottom: '1px solid #F7F4F0' }}>
                        <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: DARK }}><PartName name={r.name} /></td>
                        <td style={{ padding: '8px 12px', fontSize: 12, color: '#666' }}>{r.qty}</td>
                        <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{r.width}</td>
                        <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{r.depth}</td>
                        <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{r.thickness}mm</td>
                        <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{r.mat}</td>
                        <td style={{ padding: '8px 12px' }}><EBCell eb={r.eb} /></td>
                      </tr>
                    ))}
                    {result.doors.map((d, di) => {
                      const eb = d.glassDoor ? {} : getEdgeBanding('Door', c.carcassColor, c.frontColor, carcassMat, frontMat)
                      return (
                        <tr key={'d'+di} style={{ borderBottom: '1px solid #F7F4F0', background: '#FFFDF9' }}>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: ACCENT }}><PartName name={t('kitchenPlannerModule.door', { n: di+1 })} ar={language === 'ar' ? '' : `باب ${di+1}`} /></td>
                          <td style={{ padding: '8px 12px', fontSize: 12, color: '#666' }}>1</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{d.width}</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{d.height}</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{d.glassDoor ? '—' : '18mm'}</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{d.glassDoor ? glassDoorLabel(c) : frontMat}</td>
                          <td style={{ padding: '8px 12px' }}><EBCell eb={eb} /></td>
                        </tr>
                      )
                    })}
                    {result.drawerFronts.map((d, di) => {
                      const eb = getEdgeBanding('Door', c.carcassColor, c.frontColor, carcassMat, frontMat)
                      return (
                        <tr key={'dr'+di} style={{ borderBottom: '1px solid #F7F4F0', background: '#FFFDF9' }}>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: ACCENT }}><PartName name={t('kitchenPlannerModule.drawerFront', { n: di+1 })} ar={language === 'ar' ? '' : `وجه درج ${di+1}`} /></td>
                          <td style={{ padding: '8px 12px', fontSize: 12, color: '#666' }}>1</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{d.width}</td>
                          <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{d.height}</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>18mm</td>
                          <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{frontMat}</td>
                          <td style={{ padding: '8px 12px' }}><EBCell eb={eb} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {result.hardware && (
                  <div style={{ padding: '10px 16px', background: '#FAFAFA', borderTop: '1px solid #F0EBE5', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.confirmats')} <strong>{result.hardware.confirmats}</strong></span>
                    <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.dowels')} <strong>{result.hardware.dowels}</strong></span>
                    <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.legs')} <strong>{result.hardware.legs}</strong></span>
                    {result.hardware.hanging_brackets > 0 && <span style={{ fontSize: 11, color: '#666' }} data-hanging="1">{t('kitchenPlannerModule.hangingHardware', { rail: result.hardware.hanging_rail_m, brackets: result.hardware.hanging_brackets })}</span>}
                    <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.hinges')} <strong>{result.doors.reduce((s,d)=>s+d.hinges,0)}</strong></span>
                    {result.hardware.handles > 0 && <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.handles')} <strong>{result.hardware.handles}</strong></span>}
                    {result.hardware.tip_on > 0 && <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.tipOn')} <strong>{result.hardware.tip_on}</strong></span>}
                    <span style={{ fontSize: 11, color: '#666' }}>{t('kitchenPlannerModule.backScrews')} <strong>{result.hardware.back_screws}</strong></span>
                  </div>
                )}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Master Cut List for Workshop ───────────────────────────────────
export function computeMasterCutList(cabinets, calculateCabinet) {
  // Build master grouped list
  const masterMap = {}
  const skirtingByMaterial = {}
  const golaProfileMeters = { L: 0, C: 0 }
  const drawerSystems = {}
  let ledStripMeters = 0
  let shelfPinsStandard = 0
  let shelfPinsRubber = 0

  // Cross-cabinet corner joins (e.g. a blind cabinet's run turning 90°) — these need a corner
  // elbow too, but aren't caught by the per-cabinet front/left/right/back check below since that
  // only covers a single cabinet's own skirtingSides, not two separate cabinets meeting at a corner.
  const skirtable = cabinets.filter(c => c.subtype !== 'L-Shape' && (['base', 'vanity', 'corner', 'tall'].includes(c.category) || c.subtype === 'Side Panel') && (c.elevation || 0) === 0 && c.skirtingSides && c.skirtingSides.length > 0)
  detectCornerJoins(skirtable).forEach(j => {
    const a = cabinets.find(c => c.id === j.aId), b = cabinets.find(c => c.id === j.bId)
    if (!a || !b) return
    const matA = a.skirtingMaterial || 'match_countertop', matB = b.skirtingMaterial || 'match_countertop'
    if (matA !== matB) return
    if (!skirtingByMaterial[matA]) skirtingByMaterial[matA] = { meters: 0, elbows: 0 }
    skirtingByMaterial[matA].elbows += 1
  })

  cabinets.forEach(c => {
    ledStripMeters += ledStripMetersFor(c)
    const { carcassMat, frontMat } = bandMaterialNames(c)
    if (!isCarcassCabinet(c)) {
      if (APPLIANCE_SUBTYPES.includes(c.subtype)) return // purchased appliance, not a manufactured piece
      // Side Panel is itself non-carcass (a flat piece, handled below) so it never
      // reaches the carcass-only skirting check further down -- add its skirting
      // board here instead, sized to the panel's own depth (see PanelSkirtingFill).
      if (c.subtype === 'Side Panel' && (c.elevation || 0) === 0 && (c.skirtingSides || []).includes('left')) {
        const matKey = c.skirtingMaterial || 'match_countertop'
        if (!skirtingByMaterial[matKey]) skirtingByMaterial[matKey] = { meters: 0, elbows: 0 }
        skirtingByMaterial[matKey].meters += c.depth / 1000
      }
      // Base-height Filler is non-carcass too (handled below) so it never reaches the
      // carcass-only skirting check further down -- add its toe-kick board here, sized
      // to the filler's own width (matches a base cabinet's front skirting board).
      if (c.subtype === 'Filler' && c.height === c.baseHeight && (c.elevation || 0) === 0 && (c.skirtingSides || []).includes('front')) {
        const matKey = c.skirtingMaterial || 'match_countertop'
        if (!skirtingByMaterial[matKey]) skirtingByMaterial[matKey] = { meters: 0, elbows: 0 }
        skirtingByMaterial[matKey].meters += c.width / 1000
      }
      // Filler/Panel/etc: one piece at its actual dimensions, no formula run (a
      // Filler also has its fixing cleat, see fillerCleatDims).
      flatPieceRows(c, carcassMat, frontMat).forEach(r => {
        const key = `${r.width}×${r.depth}×${r.thickness}|${r.mat}|${r.name}|${JSON.stringify(r.eb)}`
        if (!masterMap[key]) masterMap[key] = { name: r.name, width: r.width, depth: r.depth, thickness: r.thickness, material: r.mat, eb: r.eb, qty: 0 }
        masterMap[key].qty += r.qty
      })
      return
    }
    let result
    try { result = calculateCabinet(cabinetConfig(c)) } catch { return }

    if (shelfCountFor(c) > 0) {
      const shelfQty = shelfCountFor(c)
      const glass = glassShelfSpec(c)
      if (glass) {
        const mat = glass.materialCode || 'Clear Glass'
        const key = `${glass.width}×${glass.depth}×${glass.thickness}|${mat}|glassshelf`
        if (!masterMap[key]) masterMap[key] = { name: `Glass Shelf (${glass.thickness}mm Tempered)`, width: glass.width, depth: glass.depth, thickness: glass.thickness, material: mat, eb: {}, qty: 0 }
        masterMap[key].qty += shelfQty
        shelfPinsRubber += shelfQty * 4
      } else {
        // Wood shelves are already counted via result.panels.forEach below
        // (formulaEngine's own 'Shelf (18mm)' push, using the shop's real
        // width/depth formula) -- only count the pins here to avoid a
        // duplicate line item in the Master Cut List.
        shelfPinsStandard += shelfQty * 4
      }
    }

    if (['base', 'vanity', 'corner', 'tall'].includes(c.category) && (c.elevation || 0) === 0 && c.skirtingSides && c.skirtingSides.length > 0) {
      const matKey = c.skirtingMaterial || 'match_countertop'
      if (!skirtingByMaterial[matKey]) skirtingByMaterial[matKey] = { meters: 0, elbows: 0 }
      const isL = c.subtype === 'L-Shape'
      const lLeg = isL ? lShapeLeg(c) : 0
      c.skirtingSides.forEach(side => {
        const lengthM = isL
          ? (side === 'front' ? (c.width - lLeg + c.depth - lLeg) : side === 'left' ? c.depth : side === 'right' ? lLeg : c.width) / 1000
          : (side === 'left' || side === 'right') ? (c.depth / 1000) : (c.width / 1000)
        skirtingByMaterial[matKey].meters += lengthM
      })
      const sides = c.skirtingSides
      const cornerPairs = isL ? [['back', 'left'], ['back', 'right']] : [['front', 'left'], ['front', 'right'], ['back', 'left'], ['back', 'right']]
      cornerPairs.forEach(([a, b]) => {
        if (sides.includes(a) && sides.includes(b)) skirtingByMaterial[matKey].elbows += 1
      })
      if (isL && sides.includes('front')) skirtingByMaterial[matKey].elbows += 1
    }

    if (result.golaProfiles) {
      golaProfileMeters.L += result.golaProfiles.L_meters || 0
      golaProfileMeters.C += result.golaProfiles.C_meters || 0
    }
    if (result.hardware && result.hardware.drawer_runner_sets) {
      const sysName = result.hardware.drawer_system || 'Unspecified'
      drawerSystems[sysName] = (drawerSystems[sysName] || 0) + result.hardware.drawer_runner_sets
    }
    if (result.drawerFronts) {
      result.drawerFronts.forEach(d => {
        const eb = getEdgeBanding('Door', c.carcassColor, c.frontColor, carcassMat, frontMat)
        const mat = c.frontMaterialName || 'Front material'
        const key = `${d.width}×${d.height}×18|${mat}|drawerfront`
        if (!masterMap[key]) masterMap[key] = { name: 'Drawer front', width: d.width, depth: d.height, thickness: 18, material: mat, eb, qty: 0 }
        masterMap[key].qty += 1
      })
    }
    if (result.drawerBox && result.drawerBox.parts_per_drawer) {
      result.drawerBox.parts_per_drawer.forEach(p => {
        const isHdf = p.name.includes('HDF')
        const th = p.thickness ?? (isHdf ? 8 : 12)
        const mat = isHdf ? `HDF ${th}mm` : `Drawer box ${th}mm`
        const key = `${p.width}×${p.depth}×${th}|${mat}|drawerbox`
        if (!masterMap[key]) masterMap[key] = { name: p.name, width: p.width, depth: p.depth, thickness: th, material: mat, eb: {}, qty: 0 }
        masterMap[key].qty += p.qty * (result.drawerBox.count || 1)
      })
    }

    result.panels.forEach(p => {
      const { mat, eb } = panelMaterialAndBanding(p, c, carcassMat, frontMat)
      const key = `${p.width}×${p.depth}×${p.thickness}|${mat}|${JSON.stringify(eb)}`
      if (!masterMap[key]) masterMap[key] = { ...p, material: mat, eb, qty: 0, name: p.name }
      masterMap[key].qty += p.qty
    })

    result.doors.forEach(d => {
      if (d.glassDoor) {
        // Bought in from the glass supplier at this outer size -- not cut here.
        const mat = glassDoorLabel(c)
        const key = `${d.width}×${d.height}|${mat}|glassdoor`
        if (!masterMap[key]) masterMap[key] = { name: 'Aluminium Glass Door (supplier)', width: d.width, depth: d.height, thickness: 0, material: mat, eb: {}, qty: 0 }
        masterMap[key].qty += 1
        return
      }
      const eb = getEdgeBanding('Door', c.carcassColor, c.frontColor, carcassMat, frontMat)
      const mat = c.frontMaterialName || 'Front material'
      const key = `${d.width}×${d.height}×18|${mat}|door`
      if (!masterMap[key]) masterMap[key] = { name: 'Door/Front', width: d.width, depth: d.height, thickness: 18, material: mat, eb, qty: 0 }
      masterMap[key].qty += 1
    })
  })

  const rows = Object.values(masterMap).sort((a, b) => {
    if (a.thickness !== b.thickness) return b.thickness - a.thickness
    return a.material.localeCompare(b.material)
  })

  return { rows, skirtingByMaterial, golaProfileMeters, drawerSystems, ledStripMeters, shelfPinsStandard, shelfPinsRubber }
}

// ─── Hardware / misc-materials summary (skirting, shelf pins, drawer
// runners, etc.) — shown up top so the workshop sees total hardware
// needs before scrolling through the full cut lists below.
function HardwareSummary({ cabinets, calculateCabinet, ACCENT, DARK, materialsMap = {} }) {
  const { t } = useTranslation()
  const { skirtingByMaterial, golaProfileMeters, drawerSystems, ledStripMeters, shelfPinsStandard, shelfPinsRubber } = computeMasterCutList(cabinets, calculateCabinet)
  const accessoryBom = accessoryBomSummary(cabinets, { materialsMap })

  const hasAny = Object.keys(skirtingByMaterial).length > 0 || ledStripMeters > 0 || shelfPinsStandard > 0 || shelfPinsRubber > 0 || golaProfileMeters.L > 0 || golaProfileMeters.C > 0 || Object.keys(drawerSystems).length > 0 || accessoryBom.sets.length > 0
  if (!hasAny) return null

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ fontWeight: 700, fontSize: 15, color: DARK, marginBottom: 12 }}>{t('kitchenPlannerModule.hardwareSummary')}</div>

      {Object.entries(skirtingByMaterial).map(([matKey, data]) => {
        const labels = {
          match_countertop: t('kitchenPlannerModule.skirtingMatchCountertop'),
          pvc_black: t('kitchenPlannerModule.skirtingPvcBlackFull'),
          pvc_champagne: t('kitchenPlannerModule.skirtingPvcChampagneFull'),
          pvc_silver: t('kitchenPlannerModule.skirtingPvcSilverFull'),
        }
        return (
          <div key={matKey} style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
            <span style={{ fontSize: 20 }}>📏</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{labels[matKey] || t('kitchenPlannerModule.skirtingBoard')}</div>
              <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.coversLegsHint')}</div>
            </div>
            <div style={{ marginLeft: 'auto', textAlign: 'right', display: 'flex', gap: 20 }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{data.meters.toFixed(2)} m</div>
                <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.linearMeters')}</div>
              </div>
              {data.elbows > 0 && (
                <div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{data.elbows}</div>
                  <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.cornerElbows')}</div>
                </div>
              )}
            </div>
          </div>
        )
      })}

      {ledStripMeters > 0 && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
          <span style={{ fontSize: 20 }}>💡</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.ledStripLighting')}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.ledStripHint')}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{ledStripMeters.toFixed(2)} m</div>
            <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.linearMeters')}</div>
          </div>
        </div>
      )}

      {(shelfPinsStandard > 0 || shelfPinsRubber > 0) && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
          <span style={{ fontSize: 20 }}>🔩</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.shelfSupportPins')}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.shelfPinsHint')}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right', display: 'flex', gap: 20 }}>
            {shelfPinsStandard > 0 && (
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{shelfPinsStandard}</div>
                <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.standard')}</div>
              </div>
            )}
            {shelfPinsRubber > 0 && (
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{shelfPinsRubber}</div>
                <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.rubberTipped')}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {golaProfileMeters.L > 0 && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
          <span style={{ fontSize: 20 }}>🪛</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.golaProfileL')}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.golaProfileLHint')}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{golaProfileMeters.L.toFixed(2)} m</div>
            <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.linearMeters')}</div>
          </div>
        </div>
      )}
      {golaProfileMeters.C > 0 && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
          <span style={{ fontSize: 20 }}>🪛</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.golaProfileC')}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.golaProfileCHint')}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{golaProfileMeters.C.toFixed(2)} m</div>
            <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.linearMeters')}</div>
          </div>
        </div>
      )}
      {Object.entries(drawerSystems).map(([sysName, sets]) => (
        <div key={sysName} style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
          <span style={{ fontSize: 20 }}>🗄️</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.drawerRunners', { sys: sysName })}</div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('kitchenPlannerModule.drawerRunnersHint')}</div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: ACCENT }}>{sets}</div>
            <div style={{ fontSize: 11, color: '#888' }}>{t('kitchenPlannerModule.runnerSets')}</div>
          </div>
        </div>
      ))}
      {accessoryBom.sets.length > 0 && (
        <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 10 }}>
            <span style={{ fontSize: 20 }}>🧺</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{t('accessories.bomTitle')}</div>
              <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('accessories.bomHint')}</div>
            </div>
          </div>
          {accessoryBom.sets.map(set => (
            <div key={`${set.sku || set.name}|${set.hand || ''}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '5px 0', borderTop: '1px solid #F0EBE5' }}>
              <span style={{ color: DARK, fontWeight: 600 }}>{set.name}{set.sku ? <span style={{ color: '#999', fontWeight: 400 }}> · {set.sku}</span> : null}</span>
              <span style={{ fontWeight: 800, color: ACCENT }}>{set.qty} {t('accessories.sets')}</span>
            </div>
          ))}
          {accessoryBom.hardware.length > 0 && (
            <>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '10px 0 4px' }}>{t('accessories.bomHardware')}</div>
              {accessoryBom.hardware.map(h => (
                <div key={h.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0', color: '#555' }}>
                  <span>{h.name}</span>
                  <span style={{ fontWeight: 700 }}>× {h.qty}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MasterCutList({ cabinets, calculateCabinet, ACCENT, DARK }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = React.useState(true)
  const { rows } = computeMasterCutList(cabinets, calculateCabinet)

  return (
    <div style={{ marginTop: 24, marginBottom: 32 }}>
      <div onClick={() => setExpanded(p => !p)}
        style={{ fontWeight: 700, fontSize: 15, color: DARK, marginBottom: 12, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{t('kitchenPlannerModule.masterCutList')}</span>
        <span style={{ color: ACCENT, fontSize: 14 }}>{expanded ? '▲' : '▼'}</span>
      </div>
      {expanded && (
        <>
          <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#FAFAFA' }}>
                  {[t('kitchenPlannerModule.colNum'), t('kitchenPlannerModule.colPart'), t('kitchenPlannerModule.colWmm'), t('kitchenPlannerModule.colHmm'), t('kitchenPlannerModule.colThick'), t('kitchenPlannerModule.colMaterial'), t('kitchenPlannerModule.colQty'), t('kitchenPlannerModule.colEdgeBanding')].map((h, hi) => (
                    <th key={hi} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 10, fontWeight: 600, color: '#888' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #F7F4F0', background: i % 2 === 0 ? '#fff' : '#FDFAF6' }}>
                    <td style={{ padding: '8px 12px', fontSize: 11, color: '#bbb', fontWeight: 600 }}>{String(i+1).padStart(2,'0')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: DARK }}><PartName name={r.name} /></td>
                    <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{r.width}</td>
                    <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'monospace' }}>{r.depth}</td>
                    <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{r.thickness ? `${r.thickness}mm` : '—'}{isBackPanel(r)?' HDF':''}</td>
                    <td style={{ padding: '8px 12px', fontSize: 11, color: '#666' }}>{r.material}</td>
                    <td style={{ padding: '8px 12px', fontSize: 14, fontWeight: 800, color: ACCENT }}>{r.qty}</td>
                    <td style={{ padding: '8px 12px' }}><EBCell eb={r.eb} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

// Edge banding is totalled per band (material name): the carcass material and
// every front material the cabinets use, so two fronts and one carcass give
// three amounts.
export function aggregateBOM(cabinets) {
  const totals = { sheet18: 0, hdf8: 0, hinges: 0, legs: 0, confirmats: 0, dowels: 0, backScrews: 0, handles: 0, cabinetHangers: 0, ventGrilles: 0, hangingRailM: 0, hangingBrackets: 0 }
  const edgeByMaterial = {}
  const addEdge = (byMat) => Object.entries(byMat).forEach(([mat, mm]) => { edgeByMaterial[mat] = (edgeByMaterial[mat] || 0) + mm / 1000 })
  cabinets.forEach(cab => {
    const { carcassMat, frontMat } = bandMaterialNames(cab)
    if (!isCarcassCabinet(cab)) {
      addEdge(flatPieceEdgeBandingByMaterialMm(cab, frontMat))
      return
    }
    try {
      const r = calculateCabinet(cabinetConfig(cab))
      totals.sheet18    += r.panels.filter(p => p.thickness === 18 && !isBackPanel(p)).reduce((s, p) => s + (p.width * p.depth * p.qty / 1e6), 0)
      totals.hdf8       += r.panels.filter(isBackPanel).reduce((s, p)  => s + (p.width * p.depth * p.qty / 1e6), 0)
      addEdge(edgeBandingByMaterialMm(r, cab.doorStyle, carcassMat, frontMat))
      totals.hinges     += r.doors.reduce((s, d) => s + d.hinges, 0)
      totals.legs       += r.hardware.legs
      totals.confirmats += r.hardware.confirmats
      totals.dowels     += r.hardware.dowels
      totals.backScrews += r.hardware.back_screws
      totals.handles    += r.hardware.handles
      totals.cabinetHangers += (r.hardware.cabinet_hangers || 0)
      totals.hangingRailM += (r.hardware.hanging_rail_m || 0)
      totals.hangingBrackets += (r.hardware.hanging_brackets || 0)
      totals.ventGrilles += (r.hardware.vent_grilles || 0)
    } catch {}
  })
  Object.keys(totals).forEach(k => { totals[k] = parseFloat(totals[k].toFixed(2)) })
  totals.edgeByMaterial = Object.fromEntries(Object.entries(edgeByMaterial).map(([mat, m]) => [mat, parseFloat(m.toFixed(2))]))
  return totals
}

export default function KitchenPlannerModule({ roomId: initialRoomId, roomName: initialRoomName, roomType, projectId: initialProjectId, initialData, onBack, publicCompanySlug, shareToken, shareBusy, shareMsg, onShare, onRevokeShare, lock, onRoomAction } = {}) {
  const { t, language } = useTranslation()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  // Auditor accounts can explore the design freely, but nothing persists — the
  // backend rejects their writes, so Save/Share/Send are swapped for a badge.
  const auditor = !publicCompanySlug && isReadOnly()
  const role = getRole()
  const locked = !!lock?.isLocked
  // A confirmed room is cut with the construction settings frozen on it (back
  // panel fixing and thickness), not the company's current ones. Set during
  // render so every cut list / BOM / price below already uses them.
  const constructionSettings = lock?.constructionSettings || null
  const constructionKey = JSON.stringify(constructionSettings)
  setRoomBackPanel(constructionSettings)
  useEffect(() => {
    setRoomBackPanel(constructionKey === 'null' ? null : JSON.parse(constructionKey))
    return () => setRoomBackPanel(null)
  }, [constructionKey])
  const readOnly = auditor || locked
  const isVariant = !!lock?.isVariant
  const canSend = !auditor && locked && lock?.revisionStatus === 'approved' && (!isVariant || role === 'owner')
  const canConfirm = role === 'owner' || (role === 'admin' && !isVariant)
  const isRevision = !!lock?.parentRevision
  const canSeeHistory = !!lock && ['owner', 'admin', 'auditor'].includes(role)
  const [showHistory, setShowHistory] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [roomId, setRoomId] = useState(initialRoomId)
  const [showGlassOrder, setShowGlassOrder] = useState(false)
  const [projectId, setProjectId] = useState(initialProjectId)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [showLeadModal, setShowLeadModal] = useState(false)
  const [showDxf2020Import, setShowDxf2020Import] = useState(false)
  const [pendingSave, setPendingSave] = useState(false)
  const [projectName, setProjectNameState]         = useState(initialRoomName || t('kitchenPlannerModule.untitledKitchen'))
  const [editingName, setEditingName]         = useState(false)
  const [cabinets, setCabinetsState]               = useState([])
  const badgeNums = useMemo(() => cabinetBadges(cabinets), [cabinets])
  const [elements, setElementsState]               = useState([])
  const [placedModels, setPlacedModelsState]       = useState([])
  const [selected, setSelected]               = useState(null)
  const [selectedType, setSelectedType]       = useState(null)
  const [bulkIds, setBulkIds]                 = useState(() => new Set())
  const [room, setRoomState]                       = useState({ width: 4000, depth: 3000 })
  const [tab, setTab]                         = useState('room')
  const [mount3d, setMount3d]                 = useState(false)
  useEffect(() => {
    if (tab === '3d') { setMount3d(true); return }
    if (mount3d) return
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2500))
    const cancel = window.cancelIdleCallback || clearTimeout
    const id = idle(() => setMount3d(true), { timeout: 6000 })
    return () => cancel(id)
  }, [tab, mount3d])
  const [showGrid, setShowGrid]               = useState(true)
  const [showDimensions, setShowDimensions]   = useState(true)
  const [sending, setSending]                 = useState(false)
  const [sentMsg, setSentMsg]                 = useState('')
  const [saving, setSaving]                   = useState(false)
  const [savedMsg, setSavedMsg]               = useState('')
  const [wallThickness, setWallThicknessState]     = useState(120)
  const [walls, setWallsState]                     = useState([])
  const [stairs, setStairsState]                   = useState([])
  const [backsplashSegments, setBacksplashSegmentsState] = useState([])
  const [backsplashHeight, setBacksplashHeightState] = useState(50)
  const [backsplashThickness, setBacksplashThicknessState] = useState(20)
  const [floorTile, setFloorTile]             = useState('white_large')
  const [baseHeight, setBaseHeightState]           = useState(null)
  const [projectDefaults, setProjectDefaultsState] = useState(null)
  const [leftPanelMode, setLeftPanelMode]     = useState('catalog') // 'catalog' | 'designerAgent'
  // Read by the stable handleSetupComplete / getCabinets callbacks.
  const projectDefaultsRef = useRef(projectDefaults)
  projectDefaultsRef.current = projectDefaults
  const cabinetsRef = useRef(cabinets)
  cabinetsRef.current = cabinets
  // Stable so CabinetCatalog's memo survives drag frames; the setup modal
  // only calls it while open to preview how many cabinets a change touches.
  const getCabinets = useCallback(() => cabinetsRef.current, [])

  const ensureConfiguratorSetup = () => {
    if (baseHeight && projectDefaults) return
    setBaseHeight(800)
    setProjectDefaults({
      doorStyle: 'Push',
      golaColor: 'black',
      handlePos: 'bottom',
      carcassColor: '#F5F0E8',
      carcassMaterial: 'matt',
      carcassMaterialCode: null,
      carcassMaterialName: null,
      carcassTextureUrl: null,
      frontColor: '#FFFFFF',
      frontFinish: 'matt',
      frontMaterialCode: null,
      frontMaterialThickness: 18,
      drawerSystem: 'Local Bearing',
      drawerBoxConstruction: 'wood_box',
      skirtingMaterial: 'match_countertop',
    })
  }
  const [countertopMat, setCountertopMatState]     = useState(COUNTERTOP_MATERIALS.find(m => m.id === 'sil_white_storm') || COUNTERTOP_MATERIALS[0])
  const [countertopThickness, setCountertopThicknessState] = useState(30)
  // Proposal tab's price overrides/margin/customer/extras -- kept here so the
  // project's own Save button persists them in planner_data like everything
  // else, instead of them living only in ProposalTab's local state and
  // resetting to hardcoded defaults every time the project is reopened.
  const [proposalSettings, setProposalSettingsState] = useState(null)
  // A confirmed (locked) version is view-only: its edits could never be saved,
  // so the design setters ignore changes instead of letting the user lose work.
  // The restore-on-mount effect uses the raw *State setters to load the design.
  const lockedRef = useRef(locked)
  lockedRef.current = locked
  const {
    setProjectName, setCabinets, setElements, setPlacedModels, setRoom, setWallThickness, setWalls, setStairs, setBacksplashSegments, setBacksplashHeight, setBacksplashThickness, setBaseHeight, setProjectDefaults, setCountertopMat, setCountertopThickness, setProposalSettings,
  } = useMemo(() => {
    const editable = setter => (...args) => { if (!lockedRef.current) setter(...args) }
    return {
      setProjectName: editable(setProjectNameState),
      setCabinets: editable(setCabinetsState),
      setElements: editable(setElementsState),
      setPlacedModels: editable(setPlacedModelsState),
      setRoom: editable(setRoomState),
      setWallThickness: editable(setWallThicknessState),
      setWalls: editable(setWallsState),
      setStairs: editable(setStairsState),
      setBacksplashSegments: editable(setBacksplashSegmentsState),
      setBacksplashHeight: editable(setBacksplashHeightState),
      setBacksplashThickness: editable(setBacksplashThicknessState),
      setBaseHeight: editable(setBaseHeightState),
      setProjectDefaults: editable(setProjectDefaultsState),
      setCountertopMat: editable(setCountertopMatState),
      setCountertopThickness: editable(setCountertopThicknessState),
      setProposalSettings: editable(setProposalSettingsState),
    }
  }, [])
  useEffect(() => { setCabinets(prev => syncCabinets(prev)) }, [cabinets, setCabinets])
  const textureMap = useMaterialTextureMap(publicCompanySlug)
  // Company back panel + glass standards (Settings page) -- the cut list helpers
  // read them from formulaEngine; listing them in memo deps recomputes once loaded.
  const companyStandards = useCompanyStandards(!publicCompanySlug)
  const { pricing: productionPricing } = useProductionPricing(!publicCompanySlug)
  const sheetUsage = useRoomSheetUsage(roomId, !publicCompanySlug)
  const [projectClient, setProjectClient] = useState(null)
  useEffect(() => {
    if (!projectId || publicCompanySlug) { setProjectClient(null); return }
    const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
    let cancelled = false
    ;(async () => {
      try {
        const pRes = await authFetch(API + `/api/crm/projects/${projectId}/`)
        if (!pRes.ok) return
        const pData = await pRes.json()
        if (!pData.client) return
        const cRes = await authFetch(API + `/api/crm/clients/${pData.client}/`)
        if (!cRes.ok) return
        const cData = await cRes.json()
        if (!cancelled) setProjectClient({ name: cData.name || '', phone: cData.phone || '', address: cData.address || '' })
      } catch {}
    })()
    return () => { cancelled = true }
  }, [projectId, publicCompanySlug])
  const [availableDrawerSystems, setAvailableDrawerSystems] = useState([])
  const [availableAccessories, setAvailableAccessories] = useState([])
  useEffect(() => {
    const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
    const fetchAccessories = () => {
      authFetch(withCompanyParam(API + '/api/inventory/accessories/', publicCompanySlug))
        .then(r => r.json())
        .then(data => setAvailableAccessories(Array.isArray(data) ? data : (data.results || [])))
        .catch(() => {})
    }
    fetchAccessories()
    window.addEventListener('focus', fetchAccessories)
    return () => window.removeEventListener('focus', fetchAccessories)
  }, [publicCompanySlug])
  useEffect(() => {
    const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
    const fetchDrawerSystems = () => {
      authFetch(withCompanyParam(API + '/api/inventory/drawer-systems/', publicCompanySlug))
        .then(r => r.json())
        .then(data => {
          const list = Array.isArray(data) ? data : (data.results || [])
          // Metal-sided drawer bottoms are sized from the catalog (formulaEngine).
          setDrawerSystemCatalog(list)
          setAvailableDrawerSystems(list)
        })
        .catch(() => {})
    }
    fetchDrawerSystems()
    // The catalog (name/prices) is edited on the Materials Catalog page, usually
    // opened in a separate tab from here -- refetch on focus so switching back
    // picks up a saved price change without needing a full page reload.
    window.addEventListener('focus', fetchDrawerSystems)
    return () => window.removeEventListener('focus', fetchDrawerSystems)
  }, [publicCompanySlug])


  const designSnapshot = {
    cabinets, elements, room, wallThickness, walls, stairs, backsplashSegments, backsplashHeight, backsplashThickness,
    baseHeight, projectDefaults, countertopMat, countertopThickness, placedModels,
  }
  const applyDesignSnapshot = snap => {
    setCabinetsState(snap.cabinets)
    setElementsState(snap.elements)
    setPlacedModelsState(snap.placedModels || [])
    setRoomState(snap.room)
    setWallThicknessState(snap.wallThickness)
    setWallsState(snap.walls)
    setStairsState(snap.stairs)
    setBacksplashSegmentsState(snap.backsplashSegments)
    setBacksplashHeightState(snap.backsplashHeight)
    setBacksplashThicknessState(snap.backsplashThickness)
    setBaseHeightState(snap.baseHeight)
    setProjectDefaultsState(snap.projectDefaults)
    setCountertopMatState(snap.countertopMat)
    setCountertopThicknessState(snap.countertopThickness)
    const pool = { cabinet: snap.cabinets, element: snap.elements, backsplash: snap.backsplashSegments, stair: snap.stairs, model: snap.placedModels || [] }[selectedType]
    if (pool && !pool.some(x => x.id === selected)) { setSelected(null); setSelectedType(null) }
    setBulkIds(prev => {
      if (!prev.size) return prev
      const ids = new Set(snap.cabinets.map(c => c.id))
      const next = new Set([...prev].filter(id => ids.has(id)))
      return next.size === prev.size ? prev : next
    })
  }
  const { undo: designUndo, redo: designRedo, resetHistory: resetDesignHistory, canUndo: canDesignUndo, canRedo: canDesignRedo } =
    useDesignHistory(designSnapshot, applyDesignSnapshot, { disabled: locked })
  useEffect(() => {
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.code !== 'KeyZ' && e.code !== 'KeyY') return
      if (isTypingTarget(e.target)) return
      e.preventDefault()
      if (e.code === 'KeyY' || e.shiftKey) designRedo()
      else designUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designUndo, designRedo])

  // Restore saved data on mount
  React.useEffect(() => {
    resetDesignHistory()
    if (initialData && Object.keys(initialData).length > 0) {
      if (initialData.walls) setWallsState(migrateLegacyWalls(initialData.walls, initialData.wallThickness || 120, SCALE))
      if (initialData.stairs) setStairsState(initialData.stairs)
      if (initialData.wallThickness) setWallThicknessState(initialData.wallThickness)
      if (initialData.room) setRoomState(r => ({ ...r, ...initialData.room }))
      if (initialData.backsplashSegments) setBacksplashSegmentsState(initialData.backsplashSegments)
      if (initialData.backsplashHeight) setBacksplashHeightState(initialData.backsplashHeight)
      if (initialData.backsplashThickness) setBacksplashThicknessState(initialData.backsplashThickness)
      if (initialData.elements) setElementsState(initialData.elements)
      if (initialData.placedModels) setPlacedModelsState(initialData.placedModels)
      if (initialData.cabinets) setCabinetsState(backfillOverrideFlags(initialData.cabinets.map(syncLabelToWidth), initialData.projectDefaults))
      if (initialData.baseHeight) setBaseHeightState(initialData.baseHeight)
      if (initialData.projectDefaults) setProjectDefaultsState(initialData.projectDefaults)
      if (initialData.countertopMat) setCountertopMatState(initialData.countertopMat)
      if (initialData.countertopThickness) setCountertopThicknessState(initialData.countertopThickness)
      if (initialData.proposalSettings) setProposalSettingsState(initialData.proposalSettings)
    }
  }, [initialData])

  const addCabinet = useCallback((t) => {
    const drop = getRoomDropPoint(walls)
    const cab = {
      ...t,
      id: Date.now(),
      x: snap(drop.x), y: snap(drop.y),
      material: 'Particleboard',
      doorStyle:         t.doorStyle         || projectDefaults?.doorStyle         || 'Handle',
      carcassColor:      t.carcassColor      || projectDefaults?.carcassColor      || '#F5F0E8',
      carcassMaterial:      t.carcassMaterial      || projectDefaults?.carcassMaterial      || 'matt',
      carcassMaterialCode:  t.carcassMaterialCode  || projectDefaults?.carcassMaterialCode  || null,
      carcassMaterialName:  t.carcassMaterialName  || projectDefaults?.carcassMaterialName  || null,
      carcassTextureUrl:    t.carcassTextureUrl    || projectDefaults?.carcassTextureUrl    || null,
      frontColor:        t.frontColor        || projectDefaults?.frontColor        || '#FFFFFF',
      frontMaterial:     t.frontMaterial     || projectDefaults?.frontFinish       || 'matt',
      frontMaterialCode: t.frontMaterialCode || projectDefaults?.frontMaterialCode || null,
      frontMaterialName: t.frontMaterialName || projectDefaults?.frontMaterialName || null,
      frontTextureUrl:   t.frontTextureUrl   || projectDefaults?.frontTextureUrl   || null,
      frontMaterialThickness: t.frontMaterialThickness || projectDefaults?.frontMaterialThickness || 18,
      drawerSystem: t.drawerSystem || projectDefaults?.drawerSystem || 'Local Bearing',
      drawerBoxConstruction: t.drawerBoxConstruction || projectDefaults?.drawerBoxConstruction || 'wood_box',
      zonePreset: null,
      skirtingSides: ['front'],
      skirtingMaterial: projectDefaults?.skirtingMaterial || 'match_countertop',
      // The room's height standard (skirting, tall, preset id); older rooms set up
      // before presets only stamp baseHeight, as before.
      ...(projectDefaults?.heightStandardId ? cabinetHeightStamp(roomHeightStandard(projectDefaults, baseHeight)) : {}),
      baseHeight: baseHeight || 800,
    }
    if (t.subtype === 'Side Panel') {
      const th = cab.frontMaterialThickness || 18
      cab.panelThickness = th
      cab.width = th
      cab.depth = (t.category === 'wall' ? 300 : 560) + th + 3
    }
    if (t.subtype === 'Top Panel') {
      const th = cab.frontMaterialThickness || 18
      cab.panelThickness = th
      cab.height = th
    }
    setCabinets(p => [...p, cab])
    setSelected(cab.id)
    setSelectedType('cabinet')
  }, [projectDefaults, baseHeight, walls])

  // Stable identity (only closes over state setters, which React guarantees are
  // stable) so CabinetCatalog can be memoized -- an inline arrow function here
  // would get a new reference on every render and defeat that memoization,
  // forcing the whole catalog panel to re-render on every cabinet drag frame
  // even though nothing in it actually changes while dragging.
  const handleSetupComplete = useCallback((setup) => {
    const { resetFronts = false, ...rest } = setup
    const prevDefaults = projectDefaultsRef.current
    const nextDefaults = {
      doorStyle:         rest.doorStyle,
      golaColor:         rest.golaColor,
      handlePos:         rest.handlePos,
      carcassColor:      rest.carcassColor,
      carcassMaterial:      rest.carcassMaterial      || 'matt',
      carcassMaterialCode:  rest.carcassMaterialCode  || null,
      carcassMaterialName:  rest.carcassMaterialName  || null,
      carcassTextureUrl:    rest.carcassTextureUrl    || null,
      frontColor:        rest.frontColor,
      frontFinish:       rest.frontFinish,
      frontMaterialCode: rest.frontMaterialCode || null,
      frontMaterialName: rest.frontMaterialName || null,
      frontTextureUrl:   rest.frontTextureUrl   || null,
      frontMaterialThickness: rest.frontMaterialThickness || 18,
      drawerSystem: rest.drawerSystem || 'Local Bearing',
      drawerBoxConstruction: rest.drawerBoxConstruction || 'wood_box',
      skirtingMaterial:  rest.skirtingMaterial  || 'match_countertop',
    }
    // The chosen height standard (heights.js projectHeightFields).
    for (const k of ['skirtingHeight', 'tallHeight', 'wallMount', 'wallTop', 'wallElevation', 'heightStandardId', 'heightStandard']) {
      if (rest[k] !== undefined) nextDefaults[k] = rest[k]
    }
    setBaseHeight(rest.baseHeight)
    setProjectDefaults(nextDefaults)
    // Only the groups the user changed in the modal are pushed onto existing
    // cabinets/accessories, and individually picked fronts/carcasses
    // (frontOverridden / carcassOverridden) are kept -- see projectDefaultsApply.
    // prevDefaults carries the old baseHeight (the ⚙ button stashes it there).
    setCabinets(prev => applyProjectDefaults(
      prevDefaults,
      { ...nextDefaults, baseHeight: rest.baseHeight },
      prev,
      { resetFronts },
    ))
  }, [])

  const addElement = (t) => {
    const drop = getRoomDropPoint(walls)
    const el = { ...t, id: Date.now() + 1, x: snap(drop.x + 100), y: snap(drop.y - 100) }
    setElements(p => [...p, el])
    setSelected(el.id)
    setSelectedType('element')
  }

  const updateCab = (key, val) => setCabinets(p => p.map(c => {
    if (c.id !== selected) return c
    if (key === 'width') return { ...c, width: val, label: relabelForWidth(c.label, c.width, val) }
    if (key === 'height') {
      // Top-line rooms: a resized wall unit keeps its top on the wall line.
      const elevation = wallResizeElevation(c, val, projectDefaults)
      return elevation === null ? { ...c, height: val } : { ...c, height: val, elevation }
    }
    // Hung by hand: resizing no longer moves it.
    if (key === 'elevation') return { ...c, elevation: val, elevationEdited: true }
    return { ...c, [key]: val }
  }))
  const updateEl  = (key, val) => setElements(p => p.map(e => e.id === selected ? { ...e, [key]: val } : e))
  // One-time bulk color edit: applies the given field updates to every cabinet
  // currently shift/ctrl-selected into bulkIds, without changing the single
  // `selected` cabinet or setting a lasting project default.
  const updateCabsBulk = (updates) => setCabinets(p => p.map(c => bulkIds.has(c.id) ? { ...c, ...updates } : c))
  const toggleBulk = useCallback((id) => setBulkIds(prev => {
    const next = new Set(prev)
    // Starting a bulk selection from a modifier-click while a single cabinet
    // is already selected should carry that cabinet into the group too,
    // instead of silently dropping it the way a bare toggle would.
    if (next.size === 0 && selectedType === 'cabinet' && selected != null && selected !== id) {
      next.add(selected)
    }
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  }), [selected, selectedType])
  const clearBulk = () => setBulkIds(new Set())
  // Guards against a stale id (e.g. a cabinet deleted after being bulk-selected)
  // inflating the count shown in the panel.
  const bulkCount = useMemo(() => cabinets.filter(c => bulkIds.has(c.id)).length, [cabinets, bulkIds])
  // Applies every field from a chosen catalog Sink onto the selected cabinet in
  // one update — drives the 3D render, BOM fabrication spec, and Proposal/Contract.
  const applySink = (sink) => setCabinets(p => p.map(c => c.id === selected ? {
    ...c,
    sinkId: sink.id,
    sinkBrand: sink.brand,
    sinkModel: sink.model_name,
    sinkMaterial: sink.material,
    sinkColor: sink.color,
    sinkColorHex: sink.color_hex,
    sinkCavityCount: sink.cavity_count,
    sinkWidthMm: sink.width_mm,
    sinkDepthMm: sink.depth_mm,
    sinkBowlDepthMm: sink.bowl_depth_mm,
    sinkCutoutWidthMm: sink.cutout_width_mm,
    sinkCutoutDepthMm: sink.cutout_depth_mm,
    sinkPrice: sink.price,
    sinkRoughness: sink.roughness,
    sinkMetalness: sink.metalness,
    sinkKind: sink.cavity_count === 2 ? 'double' : 'single',
    sinkFinish: null,
  } : c))
  const setSinkQuick = (patch) => setCabinets(p => p.map(c => c.id === selected ? { ...c, ...patch, sinkId: null } : c))

  const selCab = cabinets.find(c => c.id === selected && selectedType === 'cabinet')
  const selEl  = elements.find(e => e.id === selected && selectedType === 'element')
  const placeCtx = useMemo(() => ({ cabinets, walls, countertopThickness }), [cabinets, walls, countertopThickness])
  const resolvedModels = useMemo(() => resolvePlacements(placedModels, cabinets, countertopThickness), [placedModels, cabinets, countertopThickness])
  const selModel = resolvedModels.find(m => m.id === selected && selectedType === 'model')
  const addPlacedModel = (model) => {
    const item = newPlacedModel(model, getRoomDropPoint(walls), placeCtx)
    setPlacedModels(p => [...p, item])
    setSelected(item.id); setSelectedType('model')
  }
  const selectModel = useCallback((id) => { setSelected(id); setSelectedType('model') }, [])
  const updatePlacedModel = (next) => setPlacedModels(p => p.map(m => (m.id === next.id ? next : m)))
  const onPlacedModel = useCallback((action, id, a, b) => {
    setPlacedModels(p => {
      const ctx = { cabinets: cabinetsRef.current, walls, countertopThickness }
      if (action === 'delete') return p.filter(m => m.id !== id)
      return p.map(m => {
        if (m.id !== id) return m
        if (action === 'rotate') return rotateBy(m, a, ctx.cabinets)
        const cur = resolvePlacements([m], ctx.cabinets, countertopThickness)[0]
        if (action === 'nudge' && !cur.attach) return { ...m, x: cur.x + a, y: cur.y + b }
        return placeAt(cur, action === 'nudge' ? { x: cur.x + a, y: cur.y + b } : a, action === 'move' && b != null ? { ...ctx, heightMm: b } : ctx)
      })
    })
    if (action === 'delete') { setSelected(null); setSelectedType(null) }
  }, [setPlacedModels, walls, countertopThickness])
  const moveModel3D = useCallback((id, p, heightMm) => onPlacedModel('move', id, p, heightMm), [onPlacedModel])
  const bom    = aggregateBOM(cabinets)

  const backsplashLm = backsplashSegments.reduce((s, seg) => {
    const cab = cabinets.find(c => c.id === seg.cabinetId)
    if (!cab) return s
    const { x1, y1, x2, y2 } = resolveBacksplashSegmentPx(cab, seg, SCALE)
    return s + Math.hypot(x2 - x1, y2 - y1) / SCALE / 1000
  }, 0)
  // Computed here rather than reported up by ProposalTab, so the total saved on the
  // room (and shown on the project's room cards) always matches the current design
  // even when the room is saved without opening the Proposal tab. Falls back to the
  // same defaults ProposalTab seeds a fresh proposal with.
  const skirtingByMaterial = useMemo(() => computeMasterCutList(cabinets, calculateCabinet).skirtingByMaterial, [cabinets])
  // The skirting strip is as high as the legs under the skirted cabinets (heights.js).
  const skirtingHeight = roomSkirtingHeight(cabinets, { baseHeight, projectDefaults })
  const grandTotal = useMemo(() => computeProposalTotals({
    cabinets,
    prices: proposalSettings?.prices,
    margin: proposalSettings?.margin ?? 30,
    extras: (proposalSettings?.extras || defaultProposalExtras(t, cabinets.length)).filter(e => e.id !== 1),
    discount: proposalSettings?.discount,
    materialsMap: textureMap,
    drawerSystemsCatalog: availableDrawerSystems,
    countertopMat, backsplashLm, backsplashHeight, skirting: skirtingByMaterial, skirtingHeight, t,
    production: productionPricing, sheetUsage, placedItems: placedModels,
  }).grandTotal, [placedModels, cabinets, proposalSettings, textureMap, availableDrawerSystems, countertopMat, backsplashLm, backsplashHeight, skirtingByMaterial, skirtingHeight, t, companyStandards, constructionKey, productionPricing, sheetUsage])

  const buildPlannerData = () => ({ room, walls, stairs, wallThickness, elements, cabinets, projectName, baseHeight, projectDefaults: projectDefaults ? { ...projectDefaults } : null, grandTotal, countertopMat, countertopThickness, backsplashSegments, backsplashHeight, backsplashThickness, proposalSettings, ...(placedModels.length ? { placedModels } : {}) })

  const saveProject = async () => {
    let ok = false
    setSaving(true); setSavedMsg('')
    const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
    try {
      const plannerData = buildPlannerData()
      if (roomId) {
        const res = await authFetch(API + `/api/crm/rooms/${roomId}/`, {
          method: 'PATCH',
          body: JSON.stringify({ name: projectName, planner_data: plannerData, ...(grandTotal > 0 ? { grand_total: Math.round(grandTotal * 100) / 100 } : {}) })
        })
        if (res.ok && projectId) {
          // fetch all rooms for this project and sum grand totals
          const roomsRes = await authFetch(API + `/api/crm/rooms/?project=${projectId}`, {})
          const roomsData = await roomsRes.json()
          const rooms = Array.isArray(roomsData) ? roomsData : (roomsData.results || [])
          const totalValue = activeTotal(rooms.map(r => String(r.id) === String(roomId) ? { ...r, grand_total: grandTotal } : r))
          await authFetch(API + `/api/crm/projects/${projectId}/`, {
            method: 'PATCH',
            body: JSON.stringify({ total_value: totalValue.toFixed(2) })
          })
        }
        ok = res.ok
        setSavedMsg(res.ok ? t('kitchenPlannerModule.saved') : t('kitchenPlannerModule.saveFailed'))
      } else {
        setSaving(false)
        setShowLinkModal(true)
        return false
      }
    } catch(err) { console.error('SAVE ERROR:', err); setSavedMsg(t('kitchenPlannerModule.saveNoConnection')) }
    setSaving(false)
    setTimeout(() => setSavedMsg(''), 3000)
    return ok
  }

  // After the link-to-project modal creates a Room, auto-run the save once roomId lands
  useEffect(() => {
    if (pendingSave && roomId) { setPendingSave(false); saveProject() }
  }, [pendingSave, roomId])

  const handleLinked = (newProjectId, newRoomId, newRoomName) => {
    setProjectId(newProjectId)
    setRoomName(newRoomName)
    setShowLinkModal(false)
    setPendingSave(true)
    setRoomId(newRoomId)
  }

  // Apply a planner_data blob returned by the backend (e.g. after DXF import)
  // directly to the live planner state so the canvas updates without a page reload.
  function applyImportedPlannerData(pd) {
    if (!pd) return
    if (pd.walls)              setWallsState(migrateLegacyWalls(pd.walls, pd.wallThickness || 120, SCALE))
    if (pd.stairs)             setStairsState(pd.stairs)
    if (pd.wallThickness)      setWallThicknessState(pd.wallThickness)
    if (pd.room)               setRoomState(r => ({ ...r, ...pd.room }))
    if (pd.elements)           setElementsState(pd.elements)
    if (pd.cabinets)           setCabinetsState(backfillOverrideFlags(pd.cabinets.map(syncLabelToWidth), pd.projectDefaults))
    if (pd.baseHeight)         setBaseHeightState(pd.baseHeight)
    if (pd.projectDefaults)    setProjectDefaultsState(pd.projectDefaults)
    if (pd.countertopThickness) setCountertopThicknessState(pd.countertopThickness)
  }

  function handleDxfImportDone(room) {
    setShowDxf2020Import(false)
    applyImportedPlannerData(room?.planner_data)
    setSavedMsg('Imported')
    setTimeout(() => setSavedMsg(''), 3000)
  }

  // Before confirming (or submitting a revision): drawer systems missing sizes,
  // and what a re-confirmation changes versus the last snapshot. Shown only
  // when there's something to show; false = the user backed out.
  const { confirmAndLock, unlockRoom, requestChange, submitRevision, approveRevision, rejectRevision } = useRoomLockActions({ roomId, lock, onRoomAction, save: saveProject })

  const sendToERP = async () => {
    if (!cabinets.length) return
    setSending(true); setSentMsg('')
    const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
    try {
      let customerName = 'N/A'
      if (projectId) {
        try {
          const pRes = await authFetch(API + `/api/crm/projects/${projectId}/`)
          if (pRes.ok) {
            const pData = await pRes.json()
            customerName = pData.client_name || 'N/A'
          }
        } catch {}
      }

      // Find prior work orders for this room and the cabinet ids already sent
      let alreadySentIds = []
      let isBackOrder = false
      if (roomId) {
        try {
          const priorRes = await authFetch(API + `/api/manufacturing/work-orders/?room_chain=${roomId}`)
          if (priorRes.ok) {
            const priorData = await priorRes.json()
            const priorOrders = (Array.isArray(priorData) ? priorData : (priorData.results || [])).filter(o => o.status !== 'CANCELLED')
            priorOrders.forEach(o => { alreadySentIds = alreadySentIds.concat(o.sent_cabinet_ids || []) })
            isBackOrder = priorOrders.length > 0
          }
        } catch {}
      }

      const newCabinets = cabinets.filter(c => !alreadySentIds.includes(c.id))

      if (newCabinets.length === 0) {
        setSentMsg(t('kitchenPlannerModule.alreadySent'))
        setSending(false)
        return
      }

      const res = await authFetch(API + '/api/manufacturing/work-orders/', {
        method: 'POST',
        body: JSON.stringify({
          product_name: projectName + (isBackOrder ? ' (Back Order)' : '') + ' (' + newCabinets.length + ' cabinets)',
          customer_name: customerName,
          quantity: newCabinets.length,
          status: 'NEW',
          room_id_ref: roomId || null,
          is_back_order: isBackOrder,
          sent_cabinet_ids: newCabinets.map(c => c.id),
        })
      })

      if (res.ok) {
        const wo = await res.json()
        // The server numbers work orders per company: WO1, WO2, ...
        const orderNumber = wo.order_number

        // Build master cut-list items (panels grouped by size+material+thickness) — NEW cabinets only
        const masterMap = {}
              newCabinets.forEach(c => {
          if (!isCarcassCabinet(c)) return
          let result
          try { result = calculateCabinet(cabinetConfig(c)) } catch { return }
          const carcassMat = c.carcassMaterialName || c.material || 'Carcass'
          const frontMat = c.frontMaterialName || 'Front'
          result.panels.forEach(p => {
            const { mat } = panelMaterialAndBanding(p, c, carcassMat, frontMat)
            const key = `${p.name}|${p.width}x${p.depth}x${p.thickness}|${mat}`
            if (!masterMap[key]) masterMap[key] = { desc: `${p.name} ${p.width}x${p.depth}x${p.thickness}mm (${mat})`, qty: 0, unit: 'pcs' }
            masterMap[key].qty += p.qty
          })
          result.doors.forEach(d => {
            if (d.glassDoor) {
              const mat = glassDoorLabel(c)
              const key = `GlassDoor|${d.width}x${d.height}|${mat}`
              if (!masterMap[key]) masterMap[key] = { desc: `Aluminium glass door ${d.width}x${d.height}mm (${mat})`, qty: 0, unit: 'pcs' }
              masterMap[key].qty += 1
              return
            }
            const key = `Door|${d.width}x${d.height}x18|${frontMat}`
            if (!masterMap[key]) masterMap[key] = { desc: `Door/Front ${d.width}x${d.height}x18mm (${frontMat})`, qty: 0, unit: 'pcs' }
            masterMap[key].qty += 1
          })
          result.drawerFronts.forEach(d => {
            const key = `DrawerFront|${d.width}x${d.height}x18|${frontMat}`
            if (!masterMap[key]) masterMap[key] = { desc: `Drawer front ${d.width}x${d.height}x18mm (${frontMat})`, qty: 0, unit: 'pcs' }
            masterMap[key].qty += 1
          })
          if (result.drawerBox && result.drawerBox.parts_per_drawer) {
            result.drawerBox.parts_per_drawer.forEach(p => {
              const isHdf = p.name.includes('HDF')
              const th = p.thickness ?? (isHdf ? 8 : 12)
              const mat = isHdf ? `HDF ${th}mm` : `Drawer box ${th}mm`
              const key = `${p.name}|${p.width}x${p.depth}x${th}|${mat}`
              if (!masterMap[key]) masterMap[key] = { desc: `${p.name} ${p.width}x${p.depth}x${th}mm (${mat})`, qty: 0, unit: 'pcs' }
              masterMap[key].qty += p.qty * (result.drawerBox.count || 1)
            })
          }
        })

        const items = Object.values(masterMap).map(item => ({ description: item.desc, quantity: Math.ceil(item.qty), unit: item.unit }))

        // One request for the whole cut list -- posting each line separately took
        // 100+ sequential round trips on a full kitchen. Falls back to parallel
        // single-item posts if the bulk endpoint isn't available (404).
        await authFetch(API + `/api/manufacturing/work-orders/${wo.id}/items/`, {
          method: 'POST',
          body: JSON.stringify({ items }),
        })

        setSentMsg(isBackOrder
          ? t('kitchenPlannerModule.backOrderSent', { orderNumber, count: newCabinets.length })
          : t('kitchenPlannerModule.workOrderSent', { orderNumber, count: newCabinets.length }))
      } else {
        setSentMsg(t('kitchenPlannerModule.sendFailed', { status: res.status }))
      }
    } catch { setSentMsg(t('kitchenPlannerModule.sendCannotConnect')) }
    setSending(false)
  }

  return (
    <div dir={dir} style={s.page}>
      <div className="planner-topbar" style={s.topBar}>
        <div id="onboarding-configurator-project" style={s.topLeft}>
          {onBack && (
            <button onClick={onBack}
              style={{ padding: '5px 10px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12, marginRight: 8 }}>
              {t('kitchenPlannerModule.topBack')}
            </button>
          )}
          {editingName ? (
            <input autoFocus value={projectName} onChange={e => setProjectName(e.target.value)}
              onBlur={() => setEditingName(false)} onKeyDown={e => e.key === 'Enter' && setEditingName(false)}
              style={s.nameInput} />
          ) : (
            <div style={s.projectName} onClick={() => setEditingName(true)}>
              {projectName} <span style={{ color: '#888', fontSize: 12 }}>✎</span>
            </div>
          )}
          <span style={s.cabCount}>{cabinets.length === 1 ? t('kitchenPlannerModule.cabinetCount', { count: cabinets.length }) : t('kitchenPlannerModule.cabinetCountPlural', { count: cabinets.length })}</span>
          {baseHeight && (
            <span style={{ fontSize: 10, color: '#888', background: 'rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: 4 }}>
              H{baseHeight}
            </span>
          )}
          {isVariant && (
            <span style={{ fontSize: 10, color: '#8A2AC8', background: 'rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: 4 }}>
              {t('kitchenPlannerModule.variantBadge', { name: lock.sourceRoomName || '—', rev: lock.sourceRoomRevision || 1 })}
            </span>
          )}
          {lock && isRevision && !locked && (
            <span title={lock.rejectionReason || ''} style={{ fontSize: 10, color: lock.revisionStatus === 'rejected' ? '#E74C3C' : ACCENT, background: 'rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: 4 }}>
              {lock.revisionStatus === 'rejected'
                ? t('kitchenPlannerModule.revisionRejected', { rev: lock.revisionNumber, reason: lock.rejectionReason })
                : t('kitchenPlannerModule.revisionDraft', { rev: lock.revisionNumber })}
            </span>
          )}
        </div>
        <div id="onboarding-configurator-tabs" className="planner-tabs" style={s.tabs}>
          {[
            ['room',     t('kitchenPlannerModule.tabRoom')],
            ['planner',  t('kitchenPlannerModule.tabCabinets')],
            ['bom',      t('kitchenPlannerModule.tabBom')],
            ['drawings', t('drawings.tab')],
            ['3d',       t('kitchenPlannerModule.tab3d')],
            ['proposal', t('kitchenPlannerModule.tabProposal')],
            ['contract', t('kitchenPlannerModule.tabContract')],
          ].map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)}
              style={{ ...s.tab, ...(tab === id ? s.tabActive : {}) }}>
              {label}
            </button>
          ))}
        </div>
        <div style={s.topRight}>
          {baseHeight && (
            <button onClick={() => { setProjectDefaults(p => p ? { ...p, baseHeight } : p); setBaseHeight(null) }}
              style={{ ...s.saveBtn, fontSize: 11, color: '#888' }}>
              ⚙ H{baseHeight}mm
            </button>
          )}
          {projectDefaults && (
            <select
              value={projectDefaults.skirtingMaterial || 'match_countertop'}
              onChange={e => {
                const newMat = e.target.value
                setProjectDefaults(p => ({ ...p, skirtingMaterial: newMat }))
                setCabinets(prev => prev.map(c => ({ ...c, skirtingMaterial: newMat })))
              }}
              style={{ ...s.saveBtn, fontSize: 11, color: '#888', cursor: 'pointer' }}>
              <option value="match_countertop">{t('kitchenPlannerModule.skirtingCountertop')}</option>
              <option value="pvc_black">{t('kitchenPlannerModule.skirtingPvcBlack')}</option>
              <option value="pvc_champagne">{t('kitchenPlannerModule.skirtingPvcChampagne')}</option>
              <option value="pvc_silver">{t('kitchenPlannerModule.skirtingPvcSilver')}</option>
            </select>
          )}
          {lock && !locked && !lock.parentRevision && !auditor && canConfirm && (
            <button onClick={confirmAndLock} disabled={saving} style={{ ...s.saveBtn, color: ACCENT, borderColor: ACCENT }}>
              {t('kitchenPlannerModule.confirmLock')}
            </button>
          )}
          {locked && lock.revisionStatus === 'approved' && !auditor && (
            <button onClick={requestChange} style={{ ...s.saveBtn, color: ACCENT, borderColor: ACCENT }}>
              {t('kitchenPlannerModule.requestChange')}
            </button>
          )}
          {lock && isRevision && !locked && !auditor && (
            <button onClick={submitRevision} disabled={saving} style={{ ...s.saveBtn, color: ACCENT, borderColor: ACCENT }}>
              {t('kitchenPlannerModule.submitForApproval')}
            </button>
          )}
          {lock?.revisionStatus === 'pending_approval' && role === 'owner' && (
            <>
              <button onClick={approveRevision} style={{ ...s.saveBtn, color: '#2AC87A', borderColor: '#2AC87A' }}>
                {t('kitchenPlannerModule.approve')}
              </button>
              <button onClick={rejectRevision} style={{ ...s.saveBtn, color: '#E74C3C' }}>
                {t('kitchenPlannerModule.reject')}
              </button>
            </>
          )}
          {(() => {
            const canImport = !locked && !readOnly && !!roomId
            return (canSeeHistory || (onShare && !auditor) || (locked && lock.revisionStatus === 'approved' && role === 'owner') || canImport)
          })() && (
            <div style={{ position: 'relative' }}>
              <button onClick={() => setShowMore(v => !v)} title={t('kitchenPlannerModule.moreActions')}
                style={{ ...s.saveBtn, color: shareMsg ? ACCENT : s.saveBtn.color, padding: '7px 10px' }}>
                {shareMsg || '⋯'}
              </button>
              {showMore && (
                <>
                  <div onClick={() => setShowMore(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
                  <div style={s.moreMenu}>
                    {!locked && !readOnly && roomId && (
                      <button onClick={() => { setShowMore(false); setShowDxf2020Import(true) }} style={s.moreItem}>
                        {t('kitchenPlannerModule.import2020')}
                      </button>
                    )}
                    {canSeeHistory && (
                      <button onClick={() => { setShowMore(false); setShowHistory(true) }} style={s.moreItem}>
                        {t('roomHistory.open')}
                      </button>
                    )}
                    {onShare && !auditor && (
                      <button onClick={() => { setShowMore(false); onShare() }} disabled={shareBusy} style={{ ...s.moreItem, color: shareToken ? ACCENT : DARK }}>
                        {shareToken ? t('roomDetail.shareViewCopyLink') : t('roomDetail.shareView')}
                      </button>
                    )}
                    {onShare && !auditor && shareToken && (
                      <button onClick={() => { setShowMore(false); onRevokeShare() }} style={{ ...s.moreItem, color: '#E74C3C' }}>
                        {t('roomDetail.shareViewRevoke')}
                      </button>
                    )}
                    {locked && lock.revisionStatus === 'approved' && role === 'owner' && (
                      <button onClick={() => { setShowMore(false); unlockRoom() }} style={{ ...s.moreItem, color: '#E74C3C' }}>
                        {t('kitchenPlannerModule.unlock')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          {publicCompanySlug ? (
            <button onClick={() => setShowLeadModal(true)} style={s.saveBtn}>
              {t('kitchenPlannerModule.saveMyDesign')}
            </button>
          ) : locked ? (
            <span title={t('kitchenPlannerModule.lockedTip')} style={{ ...s.saveBtn, cursor: 'default', color: lock.revisionStatus === 'approved' ? '#2AC87A' : '#888', borderColor: lock.revisionStatus === 'approved' ? '#2AC87A' : '#888' }}>
              {t(`kitchenPlannerModule.badge_${lock.revisionStatus}`, { rev: lock.revisionNumber })}
            </span>
          ) : readOnly ? (
            <span title={t('kitchenPlannerModule.viewOnlyTip')} style={{ ...s.saveBtn, cursor: 'default', color: ACCENT, borderColor: ACCENT }}>
              {t('kitchenPlannerModule.viewOnly')}
            </span>
          ) : (
            <button onClick={saveProject} disabled={saving} style={s.saveBtn}>
              {saving ? t('kitchenPlannerModule.saving') : savedMsg || t('kitchenPlannerModule.save')}
            </button>
          )}
        </div>
      </div>

      {locked && (
        <div style={{ background: '#FFF6E5', color: '#8A6D3B', borderBottom: '1px solid #F0DDB5', padding: '6px 16px', fontSize: 12, fontWeight: 600, textAlign: 'center' }}>
          🔒 {t('kitchenPlannerModule.lockedTip')}
        </div>
      )}

      {showHistory && <RoomHistoryPanel roomId={roomId} onClose={() => setShowHistory(false)} />}

      {showDxf2020Import && roomId && (
        <Dxf2020Preview
          roomId={roomId}
          projectDefaults={projectDefaults}
          onDone={handleDxfImportDone}
          onCancel={() => setShowDxf2020Import(false)}
        />
      )}

      {showLinkModal && (
        <LinkProjectModal
          onClose={() => setShowLinkModal(false)}
          onLinked={handleLinked}
        />
      )}

      {showLeadModal && (
        <LeadCaptureModal
          companySlug={publicCompanySlug}
          designSnapshot={buildPlannerData()}
          designTotal={grandTotal || null}
          onClose={() => setShowLeadModal(false)}
        />
      )}

      {tab === 'room' && (
        <div className="m-split planner-workspace" style={s.workspace}>
          <div className="m-split-side" style={s.leftPanel}>
<div id="onboarding-configurator-room-size" style={s.panelSection}>
  <div style={s.panelLabel}>{t('kitchenPlannerModule.roomSize')}</div>
  <label style={s.dimLabel}>{t('kitchenPlannerModule.widthMm')}<input type="number" value={room.width} onChange={e => setRoom(r => ({ ...r, width: +e.target.value }))} style={s.dimInput} /></label>
  <label style={s.dimLabel}>{t('kitchenPlannerModule.depthMm')}<input type="number" value={room.depth} onChange={e => setRoom(r => ({ ...r, depth: +e.target.value }))} style={s.dimInput} /></label>
  <label style={s.dimLabel}>{t('kitchenPlannerModule.ceilingHeightMm')}<input type="number" value={room.ceilingHeight || 2800} onChange={e => setRoom(r => ({ ...r, ceilingHeight: +e.target.value }))} style={s.dimInput} /></label>
  <label style={s.dimLabel}>{t('kitchenPlannerModule.backsplashHeightMm')}<input type="number" value={backsplashHeight} onChange={e => setBacksplashHeight(+e.target.value)} style={s.dimInput} /></label>
</div>

            <div id="onboarding-configurator-room-elements" style={s.panelSection}>
              <div style={s.panelLabel}>{t('kitchenPlannerModule.roomElements')}</div>
              <RoomElementPalette items={ROOM_ELEMENTS} onAdd={addElement} styles={s} />
            </div>
            <div id="onboarding-configurator-floor-tiles" style={s.panelSection}>
              <div style={s.panelLabel}>{t('kitchenPlannerModule.floorTiles')}</div>
              {[
                { id: 'white_large',  labelKey: 'kitchenPlannerModule.tileWhiteLarge',  color: '#F5F5F5', grout: '#ddd' },
                { id: 'marble',       labelKey: 'kitchenPlannerModule.tileMarble',       color: '#E8E0D8', grout: '#ccc' },
                { id: 'dark_slate',   labelKey: 'kitchenPlannerModule.tileDarkSlate',    color: '#4A4A4A', grout: '#333' },
                { id: 'wood_parquet', labelKey: 'kitchenPlannerModule.tileWoodParquet',  color: '#C8A96E', grout: '#B8914E' },
                { id: 'terracotta',   labelKey: 'kitchenPlannerModule.tileTerracotta',   color: '#C4703A', grout: '#A85A2A' },
                { id: 'concrete',     labelKey: 'kitchenPlannerModule.tileConcrete',     color: '#9E9E9E', grout: '#888'   },
              ].map(tile => (
                <div key={tile.id} onClick={() => setFloorTile(tile.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 7, marginBottom: 4, cursor: 'pointer', background: floorTile === tile.id ? '#C8902A12' : '#FAFAFA', border: `1.5px solid ${floorTile === tile.id ? '#C8902A' : '#E0DAD4'}` }}>
                  <div style={{ width: 28, height: 28, borderRadius: 4, background: tile.color, border: `2px solid ${tile.grout}`, backgroundImage: `linear-gradient(${tile.grout} 1px, transparent 1px), linear-gradient(90deg, ${tile.grout} 1px, transparent 1px)`, backgroundSize: '14px 14px', flexShrink: 0 }} />
                  <span style={{ fontSize: 11, fontWeight: floorTile === tile.id ? 700 : 500, color: floorTile === tile.id ? '#C8902A' : '#555' }}>{t(tile.labelKey)}</span>
                </div>
              ))}
            </div>
            <div id="onboarding-configurator-countertop" style={s.panelSection}>
              <div style={s.panelLabel}>{t('kitchenPlannerModule.countertop')}</div>
              <CountertopPicker selected={countertopMat?.id} onSelect={mat => setCountertopMat(mat)} companySlug={publicCompanySlug} />
            </div>


<div style={s.panelSection}>
  <div style={s.panelLabel}>{t('kitchenPlannerModule.countertopThickness')}</div>
  {[16, 20, 30].map(th => (
    <div key={th} onClick={() => setCountertopThickness(th)}
      style={{ display: 'inline-block', marginRight: 6, marginBottom: 6, padding: '5px 10px',
        borderRadius: 6, border: `1.5px solid ${countertopThickness === th ? ACCENT : '#E0DAD4'}`,
        background: countertopThickness === th ? ACCENT+'18' : '#fff',
        color: countertopThickness === th ? ACCENT : '#555',
        fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
      {th}mm
    </div>
  ))}
</div>

            <div style={s.panelSection}>
              <div style={s.panelLabel}>{t('kitchenPlannerModule.viewOptions')}</div>
              <label style={s.toggle}><input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} />{t('kitchenPlannerModule.showGrid')}</label>
              <label style={s.toggle}><input type="checkbox" checked={showDimensions} onChange={e => setShowDimensions(e.target.checked)} />{t('kitchenPlannerModule.showDimensions')}</label>
            </div>
          </div>
          <div id="onboarding-configurator-room-canvas" className="planner-canvas" style={s.canvasWrap}>
            <RoomCanvas room={room} scale={SCALE} showGrid={showGrid} showDimensions={showDimensions}
              elements={elements} setElements={setElements} cabinets={cabinets} setCabinets={setCabinets}
              selected={selected} setSelected={setSelected} selectedType={selectedType} setSelectedType={setSelectedType}
              wallThickness={wallThickness} setWallThickness={setWallThickness}
              walls={walls} setWalls={setWalls}
              stairs={stairs} setStairs={setStairs}
              onUndo={designUndo} onRedo={designRedo} canUndo={canDesignUndo} canRedo={canDesignRedo}
              backsplashSegments={backsplashSegments} setBacksplashSegments={setBacksplashSegments} />
          </div>
          <div id="onboarding-configurator-room-properties" className="m-split-side" style={s.rightPanel}>
        {selectedType === 'backsplash' ? (() => {
          const seg = backsplashSegments.find(s => s.id === selected)
          if (!seg) return null
          // A segment has no standalone geometry of its own -- it's anchored to a
          // cabinet edge (cabinetId + side) and re-derived from that cabinet's live
          // position every render (see resolveBacksplashSegmentPx in RoomCanvas.jsx),
          // so dragging the cabinet carries the backsplash with it. Only its trimmed
          // length (optional, defaults to the full edge) and which end that trim is
          // anchored from are actually stored.
          const cab = cabinets.find(c => c.id === seg.cabinetId)
          if (!cab) return null
          const fullEdge = getCabinetEdgePx(cab, seg.side, SCALE)
          const fullLenMm = Math.round(Math.hypot(fullEdge.x2 - fullEdge.x1, fullEdge.y2 - fullEdge.y1) / SCALE)
          const lenMm = seg.length != null ? Math.min(seg.length, fullLenMm) : fullLenMm
          const fixedEnd = seg.fixedEnd || 'start'
          return (
            <div>
              <div style={s.propTitle}>{t('kitchenPlannerModule.backsplashTitle')}</div>
              <div style={s.propSection}>{t('kitchenPlannerModule.length')}</div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.lengthMm')}</div>
                <input type="number" value={lenMm}
                  onChange={e => {
                    const newLenMm = +e.target.value
                    if (!newLenMm || newLenMm <= 0) return
                    setBacksplashSegments(p => p.map(s => s.id === seg.id ? { ...s, length: Math.min(newLenMm, fullLenMm) } : s))
                  }}
                  style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.fixedPoint')}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {['start', 'end'].map(fe => (
                    <button key={fe} onClick={() => setBacksplashSegments(p => p.map(s => s.id === seg.id ? { ...s, fixedEnd: fe } : s))}
                      style={{ flex: 1, padding: '6px', border: `1.5px solid ${fixedEnd === fe ? '#C8902A' : '#E0DAD4'}`, borderRadius: 6, background: fixedEnd === fe ? '#C8902A18' : '#fff', color: fixedEnd === fe ? '#C8902A' : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                      {fe === 'start' ? t('kitchenPlannerModule.fixStart') : t('kitchenPlannerModule.fixEnd')}
                    </button>
                  ))}
                </div>
              </div>
              <div style={s.propSection}>{t('kitchenPlannerModule.details')}</div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.backsplashHeightAll')}</div>
                <input type="number" value={backsplashHeight}
                  onChange={e => setBacksplashHeight(+e.target.value)}
                  style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.thickness')}</div>
                <div style={{ padding: '6px 8px', background: '#F5F0E8', borderRadius: 6, fontSize: 12, color: '#8B5E3C', fontWeight: 600 }}>
                  {backsplashThickness}mm
                </div>
              </div>
              <button onClick={() => { setBacksplashSegments(p => p.filter(s => s.id !== seg.id)); setSelected(null); setSelectedType(null) }}
                style={{ padding: '6px 12px', background: '#FEF2F2', color: '#E74C3C', border: '1.5px solid #FECACA', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
                {t('kitchenPlannerModule.delete')}
              </button>
            </div>
          )
        })() : selectedType === 'stair' ? (() => {
          const st = stairs.find(s2 => s2.id === selected)
          if (!st) return null
          const derived = computeStairSteps(st)
          const isLWinder = st.shape === 'L-winder'
          const isUWinder = st.shape === 'U-winder'
          const isWinder = isLWinder || isUWinder
          const updateStair = (key, val) => setStairs(p => p.map(s2 => s2.id === selected ? { ...s2, [key]: val } : s2))
          const setStairShape = (newShape) => setStairs(p => p.map(s2 => {
            if (s2.id !== selected) return s2
            const next = { ...s2, shape: newShape }
            if (newShape === 'straight') return next
            next.turnDirection = next.turnDirection || 'left'
            next.windersPerTurn = next.windersPerTurn || 3
            next.pivotOffset = next.pivotOffset || 0
            next.walklineOffset = next.walklineOffset || 450
            if (newShape === 'U-winder') next.middleFlightSteps = next.middleFlightSteps ?? 0
            return next
          }))
          const warningText = {
            comfort: 'stairWarnComfort', riser: 'stairWarnRiser', going: 'stairWarnGoing',
            stepsBeforeTurnClamped: 'stairWarnStepsClamped', walklineGoing: 'stairInfoWalklineGoing',
            winderNarrowEnd: 'stairWarnNarrowEnd', winderComfort: 'stairWarnWinderComfort',
            middleFlightStepsClamped: 'stairWarnMiddleClamped', floatingNoWallSupport: 'stairWarnNoWallSupport',
          }
          const constructionStyle = st.constructionStyle || DEFAULT_CONSTRUCTION_STYLE
          const wallsMm = walls.map(w => ({ x1: w.x1 / SCALE, y1: w.y1 / SCALE, x2: w.x2 / SCALE, y2: w.y2 / SCALE }))
          const wallSupportWarnings = checkStairWallSupport(st, wallsMm)
          const allWarnings = [...derived.warnings, ...wallSupportWarnings]
          return (
            <div>
              <div style={s.propTitle}>{t('kitchenPlannerModule.stairTitle')}</div>

              <div style={s.propSection}>{t('kitchenPlannerModule.stairShape')}</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                {['straight', 'L-winder', 'U-winder'].map(shapeVal => (
                  <button key={shapeVal} onClick={() => setStairShape(shapeVal)}
                    style={{ flex: 1, padding: '6px 4px', border: `1.5px solid ${(st.shape || 'straight') === shapeVal ? ACCENT : '#E0DAD4'}`, borderRadius: 6, background: (st.shape || 'straight') === shapeVal ? ACCENT + '18' : '#fff', color: (st.shape || 'straight') === shapeVal ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                    {shapeVal === 'straight' ? t('kitchenPlannerModule.stairShapeStraight') : shapeVal === 'L-winder' ? t('kitchenPlannerModule.stairShapeL') : t('kitchenPlannerModule.stairShapeU')}
                  </button>
                ))}
              </div>

              <div style={s.propSection}>{t('kitchenPlannerModule.dimensions')}</div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.widthLabel')}</div>
                <input type="number" value={st.width} onChange={e => updateStair('width', +e.target.value)} style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.rotationDeg')}</div>
                <input type="number" min={0} max={359} value={st.rotation || 0}
                  onChange={e => updateStair('rotation', (+e.target.value + 360) % 360)} style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.stairFlipSide')}</div>
                <button onClick={() => updateStair('flip', !st.flip)}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1.5px solid #E0DAD4', background: '#fff', color: '#555', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  {st.flip ? t('kitchenPlannerModule.stairFlipped') : t('kitchenPlannerModule.stairDefaultSide')}
                </button>
              </div>

              <div style={s.propSection}>{t('kitchenPlannerModule.stairGeometry')}</div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.stairTotalRise')}</div>
                <input type="number" value={st.totalRise} onChange={e => updateStair('totalRise', +e.target.value)} style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.stairGoing')}</div>
                <input type="number" value={Math.round(st.going)} onChange={e => updateStair('going', +e.target.value)} style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.stairMaxRiser')}</div>
                <input type="number" value={st.maxRiser} onChange={e => updateStair('maxRiser', +e.target.value)} style={s.propInput} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={s.propLabel}>{t('kitchenPlannerModule.stairNosing')}</div>
                <input type="number" value={st.nosing || 0} onChange={e => updateStair('nosing', +e.target.value)} style={s.propInput} />
              </div>

              <div style={{ marginBottom: 10 }}>
                <div
                  onClick={() => updateStair('showStepNumbers', !st.showStepNumbers)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${st.showStepNumbers ? ACCENT : '#E0DAD4'}`, background: st.showStepNumbers ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                  <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${st.showStepNumbers ? ACCENT : '#ccc'}`, background: st.showStepNumbers ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{st.showStepNumbers ? '✓' : ''}</div>
                  <span style={{ fontSize: 12, fontWeight: 600, color: st.showStepNumbers ? ACCENT : '#666' }}>{t('kitchenPlannerModule.stairShowStepNumbers')}</span>
                </div>
              </div>

              <div style={s.propSection}>{t('kitchenPlannerModule.stairConstruction')}</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                {['closed', 'open', 'floating'].map(styleVal => (
                  <button key={styleVal} onClick={() => updateStair('constructionStyle', styleVal)}
                    style={{ flex: 1, padding: '6px 4px', border: `1.5px solid ${constructionStyle === styleVal ? ACCENT : '#E0DAD4'}`, borderRadius: 6, background: constructionStyle === styleVal ? ACCENT + '18' : '#fff', color: constructionStyle === styleVal ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                    {t(`kitchenPlannerModule.stairConstruction${styleVal.charAt(0).toUpperCase()}${styleVal.slice(1)}`)}
                  </button>
                ))}
              </div>
              {constructionStyle !== 'closed' && (
                <div style={{ marginBottom: 10 }}>
                  <div style={s.propLabel}>{t('kitchenPlannerModule.stairTreadThickness')}</div>
                  <input type="number" min={MIN_TREAD_THICKNESS} max={MAX_TREAD_THICKNESS} value={st.treadThickness || DEFAULT_TREAD_THICKNESS}
                    onChange={e => updateStair('treadThickness', Math.min(MAX_TREAD_THICKNESS, Math.max(MIN_TREAD_THICKNESS, +e.target.value)))} style={s.propInput} />
                </div>
              )}
              {constructionStyle === 'floating' && (
                <>
                  {!isWinder ? (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.stairSupportSide')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {['left', 'right'].map(sideVal => (
                          <button key={sideVal} onClick={() => updateStair('supportSide', sideVal)}
                            style={{ flex: 1, padding: '6px', border: `1.5px solid ${(st.supportSide || DEFAULT_SUPPORT_SIDE) === sideVal ? ACCENT : '#E0DAD4'}`, borderRadius: 6, background: (st.supportSide || DEFAULT_SUPPORT_SIDE) === sideVal ? ACCENT + '18' : '#fff', color: (st.supportSide || DEFAULT_SUPPORT_SIDE) === sideVal ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                            {sideVal === 'left' ? t('kitchenPlannerModule.stairTurnLeft') : t('kitchenPlannerModule.stairTurnRight')}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginBottom: 10, padding: '6px 8px', background: '#F5F0E8', borderRadius: 6, fontSize: 11, color: '#8A6D3B' }}>
                      {t('kitchenPlannerModule.stairSupportSideOuterAuto')}
                    </div>
                  )}
                  <div style={{ marginBottom: 10 }}>
                    <div
                      onClick={() => updateStair('showSupportPlate', !st.showSupportPlate)}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${st.showSupportPlate ? ACCENT : '#E0DAD4'}`, background: st.showSupportPlate ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                      <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${st.showSupportPlate ? ACCENT : '#ccc'}`, background: st.showSupportPlate ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{st.showSupportPlate ? '✓' : ''}</div>
                      <span style={{ fontSize: 12, fontWeight: 600, color: st.showSupportPlate ? ACCENT : '#666' }}>{t('kitchenPlannerModule.stairShowSupportPlate')}</span>
                    </div>
                  </div>
                </>
              )}

              {isWinder && (
                <>
                  <div style={s.propSection}>{t('kitchenPlannerModule.stairTurn')}</div>
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.stairTurnDirection')}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {['left', 'right'].map(dir => (
                        <button key={dir} onClick={() => updateStair('turnDirection', dir)}
                          style={{ flex: 1, padding: '6px', border: `1.5px solid ${(st.turnDirection || 'left') === dir ? ACCENT : '#E0DAD4'}`, borderRadius: 6, background: (st.turnDirection || 'left') === dir ? ACCENT + '18' : '#fff', color: (st.turnDirection || 'left') === dir ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                          {dir === 'left' ? t('kitchenPlannerModule.stairTurnLeft') : t('kitchenPlannerModule.stairTurnRight')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.stairWindersPerTurn')}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[2, 3, 4].map(n => (
                        <button key={n} onClick={() => updateStair('windersPerTurn', n)}
                          style={{ flex: 1, padding: '6px', border: `1.5px solid ${(st.windersPerTurn || 3) === n ? ACCENT : '#E0DAD4'}`, borderRadius: 6, background: (st.windersPerTurn || 3) === n ? ACCENT + '18' : '#fff', color: (st.windersPerTurn || 3) === n ? ACCENT : '#666', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.stairStepsBeforeTurn')}</div>
                    <input type="number" min={0} value={st.stepsBeforeTurn ?? 0} onChange={e => updateStair('stepsBeforeTurn', Math.max(0, +e.target.value))} style={s.propInput} />
                  </div>
                  {isUWinder && (
                    <>
                      <div style={{ marginBottom: 10 }}>
                        <div style={s.propLabel}>{t('kitchenPlannerModule.stairMiddleFlightSteps')}</div>
                        <input type="number" min={0} value={st.middleFlightSteps ?? 0} onChange={e => updateStair('middleFlightSteps', Math.max(0, +e.target.value))} style={s.propInput} />
                      </div>
                      <div style={{ marginBottom: 10 }}>
                        <div style={s.propLabel}>{t('kitchenPlannerModule.stairWellWidth')}</div>
                        <div style={{ padding: '6px 8px', background: '#F5F0E8', borderRadius: 6, fontSize: 12, color: '#8B5E3C', fontWeight: 600 }}>
                          {Math.round(derived.wellWidth || 0)}mm
                        </div>
                      </div>
                    </>
                  )}
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.stairPivotOffset')}</div>
                    <input type="number" min={0} value={st.pivotOffset || 0} onChange={e => updateStair('pivotOffset', Math.max(0, +e.target.value))} style={s.propInput} />
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.stairWalklineOffset')}</div>
                    <input type="number" min={0} value={Math.round(derived.walklineOffset)} onChange={e => updateStair('walklineOffset', Math.max(0, +e.target.value))} style={s.propInput} />
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <div
                      onClick={() => updateStair('showWalkline', !st.showWalkline)}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${st.showWalkline ? ACCENT : '#E0DAD4'}`, background: st.showWalkline ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                      <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${st.showWalkline ? ACCENT : '#ccc'}`, background: st.showWalkline ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{st.showWalkline ? '✓' : ''}</div>
                      <span style={{ fontSize: 12, fontWeight: 600, color: st.showWalkline ? ACCENT : '#666' }}>{t('kitchenPlannerModule.stairShowWalkline')}</span>
                    </div>
                  </div>
                  <div style={{ marginBottom: 10, padding: '8px 10px', background: '#F5F0E8', borderRadius: 6, fontSize: 11, color: '#8A6D3B', lineHeight: 1.5 }}>
                    {t('kitchenPlannerModule.stairUpperFlightSummary', { count: derived.upperFlightTreads })}
                  </div>
                </>
              )}

              <div style={{ marginBottom: 10, padding: '8px 10px', background: '#F5F0E8', borderRadius: 6, fontSize: 11, color: '#8A6D3B', lineHeight: 1.5 }}>
                {t('kitchenPlannerModule.stairSummary', { risers: derived.riserCount, riserHeight: Math.round(derived.riserHeight), run: Math.round(derived.runLength) })}
              </div>

              <div style={s.propSection}>{t('kitchenPlannerModule.stairMaterial')}</div>
              <MaterialLibrary
                target="carcass"
                companySlug={publicCompanySlug}
                selectedCode={st.materialCode || null}
                onSelect={mat => setStairs(p => p.map(s2 => s2.id === selected ? {
                  ...s2, color: mat.hex, finish: mat.finish, materialCode: mat.code, materialName: mat.name,
                } : s2))}
              />

              {allWarnings.length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  {allWarnings.map((w, i) => {
                    const isInfo = w.level === 'info'
                    return (
                      <div key={i} style={{ padding: '6px 8px', background: isInfo ? '#EBF5FB' : '#FEF9E7', border: `1px solid ${isInfo ? '#AED6F1' : '#F5D57A'}`, borderRadius: 6, fontSize: 11, color: isInfo ? '#1B4F72' : '#8A6D00', marginBottom: 4 }}>
                        {isInfo ? 'ℹ' : '⚠'} {t(`kitchenPlannerModule.${warningText[w.code]}`, { val: w.value, target: w.target, index: (w.index ?? 0) + 1 })}
                      </div>
                    )
                  })}
                </div>
              )}

              <button onClick={() => { setStairs(p => p.filter(s2 => s2.id !== selected)); setSelected(null); setSelectedType(null) }} style={s.deleteBtn}>
                {t('kitchenPlannerModule.deleteBtn')}
              </button>
            </div>
          )
        })() : selEl ? (
          <ElementProperties el={selEl} walls={walls} scale={SCALE} styles={s} onChange={updateEl}
            onDelete={() => { setElements(p => p.filter(e => e.id !== selected)); setSelected(null) }} />
            ) : (
              <div style={s.emptyProp}><div style={{ fontSize: 28, marginBottom: 8 }}>👆</div>{t('kitchenPlannerModule.clickElementToEdit')}</div>
            )}
          </div>
        </div>
      )}

      {tab === 'planner' && (
        <div className="m-split planner-workspace" style={s.workspace}>
          {!locked && <div id="onboarding-configurator-catalog" className="m-split-side" style={{ ...s.leftPanel, width: 220, padding: 0, display: 'flex', flexDirection: 'column' }}>
            {baseHeight && projectDefaults && !readOnly && (
              <div style={{ display: 'flex', borderBottom: '1px solid #E8E4DF', flexShrink: 0 }}>
                <button onClick={() => setLeftPanelMode('catalog')}
                  style={{ flex: 1, padding: '8px 4px', border: 'none', borderBottom: `2px solid ${leftPanelMode === 'catalog' ? ACCENT : 'transparent'}`,
                    background: leftPanelMode === 'catalog' ? ACCENT + '10' : 'transparent', color: leftPanelMode === 'catalog' ? ACCENT : '#888',
                    fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>
                  {t('designerAgent.catalogTab')}
                </button>
                <button onClick={() => setLeftPanelMode('designerAgent')}
                  style={{ flex: 1, padding: '8px 4px', border: 'none', borderBottom: `2px solid ${leftPanelMode === 'designerAgent' ? ACCENT : 'transparent'}`,
                    background: leftPanelMode === 'designerAgent' ? ACCENT + '10' : 'transparent', color: leftPanelMode === 'designerAgent' ? ACCENT : '#888',
                    fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>
                  {t('designerAgent.aiTab')}
                </button>
                <button onClick={() => setLeftPanelMode('library')} data-models-tab
                  style={{ flex: 1, padding: '8px 4px', border: 'none', borderBottom: `2px solid ${leftPanelMode === 'library' ? ACCENT : 'transparent'}`,
                    background: leftPanelMode === 'library' ? ACCENT + '10' : 'transparent', color: leftPanelMode === 'library' ? ACCENT : '#888',
                    fontSize: 10, fontWeight: 700, cursor: 'pointer', minHeight: 44 }}>
                  {t('modelLibrary.modelsTab')}
                </button>
              </div>
            )}
            {leftPanelMode === 'library' && baseHeight && projectDefaults && !readOnly ? (
              <LibraryPicker onAdd={addPlacedModel} />
            ) : leftPanelMode === 'designerAgent' && baseHeight && projectDefaults && !readOnly ? (
              <div style={{ flex: 1, overflow: 'hidden' }}>
                <DesignerAgentChat onAddCabinet={addCabinet} companySlug={publicCompanySlug} baseHeight={baseHeight} projectDefaults={projectDefaults} />
              </div>
            ) : (
            <CabinetCatalog
              baseHeight={baseHeight}
              projectDefaults={projectDefaults}
              companySlug={publicCompanySlug}
              onSetupComplete={handleSetupComplete}
              getCabinets={getCabinets}
              onAddCabinet={addCabinet}
            />
            )}
          </div>}
          <div id="onboarding-configurator-cabinets-canvas" className="planner-canvas" style={s.canvasWrap}>
            <RoomCanvas room={room} scale={SCALE} showGrid={showGrid} showDimensions={showDimensions}
              elements={elements} setElements={setElements} cabinets={cabinets} setCabinets={setCabinets}
              selected={selected} setSelected={setSelected} selectedType={selectedType} setSelectedType={setSelectedType}
              wallThickness={wallThickness} setWallThickness={setWallThickness}
              walls={walls} setWalls={setWalls}
              stairs={stairs} setStairs={setStairs}
              onUndo={designUndo} onRedo={designRedo} canUndo={canDesignUndo} canRedo={canDesignRedo}
              backsplashSegments={backsplashSegments} setBacksplashSegments={setBacksplashSegments}
              readOnly={false}
              hideToolbar={false}
              hideBacksplashTool={true}
              hideWallsElements={true}
              bulkIds={bulkIds} onToggleBulk={toggleBulk}
              placedModels={resolvedModels} onPlacedModel={onPlacedModel} />
          </div>
          <div id="onboarding-configurator-cabinets-properties" className="m-split-side" style={{ ...s.rightPanel, width: 280 }}>
            <SidebarBoundary resetKey={`${selected}|${bulkCount}`} onClose={() => { clearBulk(); setSelected(null) }}>{() => (selModel ? (
              <PlacedModelPanel key={selModel.id} item={selModel} raw={placedModels.find(m => m.id === selModel.id)} ctx={placeCtx} badges={badgeNums}
                readOnly={readOnly} onChange={updatePlacedModel} onRemove={() => onPlacedModel('delete', selModel.id)} />
            ) : bulkCount > 0 ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <div style={s.propTitle}>{t('kitchenPlannerModule.bulkColorTitle', { count: bulkCount })}</div>
                  <button onClick={clearBulk}
                    style={{ padding: '4px 8px', background: '#F5F0E8', color: '#8A6D3B', border: '1.5px solid #E0DAD4', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
                    {t('kitchenPlannerModule.bulkColorClear')}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#888', marginBottom: 14, lineHeight: 1.4 }}>
                  {t('kitchenPlannerModule.bulkColorHint')}
                </div>
                <div style={s.propSection}>{t('kitchenPlannerModule.frontMaterial')}</div>
                <MaterialLibrary
                  target="front"
                  companySlug={publicCompanySlug}
                  selectedCode={null}
                  onSelect={mat => updateCabsBulk({
                    frontColor: mat.hex,
                    frontMaterial: mat.finish,
                    frontMaterialCode: mat.code,
                    frontMaterialName: mat.name,
                    frontMaterialThickness: mat.thickness || (mat.finish === 'wood' ? 22 : 18),
                    frontTextureUrl: mat.textureUrl || null,
                    frontOverridden: true,
                  })}
                />
                <div style={s.propSection}>{t('kitchenPlannerModule.carcassMaterial')}</div>
                <MaterialLibrary
                  target="carcass"
                  companySlug={publicCompanySlug}
                  selectedCode={null}
                  onSelect={mat => updateCabsBulk({
                    carcassColor: mat.hex,
                    carcassMaterial: mat.finish,
                    carcassMaterialCode: mat.code,
                    carcassMaterialName: mat.name,
                    carcassTextureUrl: mat.textureUrl || null,
                    carcassOverridden: true,
                  })}
                />
              </div>
            ) : selCab ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <div style={{ ...s.propTitle, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {/* Same number and colour as the cabinet's position badge on the plan */}
                    <span style={{ minWidth: 22, height: 22, padding: '0 5px', boxSizing: 'border-box', borderRadius: 11, background: isCarcassCabinet(selCab) ? '#C8902A' : '#888', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {cabinetBadges(cabinets).get(selCab.id)}
                    </span>
                    {selCab.label}
                    <CustomizedBadge unit={selCab} />
                  </div>
                  <button onClick={() => { setCabinets(p => p.filter(c => c.id !== selected)); setSelected(null) }}
                    style={{ padding: '4px 8px', background: '#FEF2F2', color: '#E74C3C', border: '1.5px solid #FECACA', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
                    {t('kitchenPlannerModule.delete')}
                  </button>
                </div>
<div style={s.propSection}>{t('kitchenPlannerModule.dimensions')}</div>
{[[t('kitchenPlannerModule.widthLabel'), 'width'], [t('kitchenPlannerModule.heightLabel'), 'height'], [t('kitchenPlannerModule.depthLabel'), 'depth']].map(([label, key]) => (
  <div key={key} style={{ marginBottom: 10 }}>
    <div style={s.propLabel}>{label}</div>
    <DimInput value={selCab[key]} onCommit={v => updateCab(key, v)} style={s.propInput} />
  </div>
))}
{(selCab.category === 'wall' || selCab.subtype === 'Shelf' || selCab.subtype === 'Open Shelf' || selCab.category === 'accessories') && (
  <div style={{ marginBottom: 10 }}>
    <div style={s.propLabel}>{t('kitchenPlannerModule.elevationFromFloor')}</div>
    <input type="number" value={selCab.elevation || 0} onChange={e => updateCab('elevation', +e.target.value)} style={s.propInput} />
  </div>
)}

                {isCustomizable(selCab) && (() => {
                  const unitPanels = kitchenUnitPanels(selCab)
                  return (
                    <CustomizePanel unitTitle={selCab.label} panels={unitPanels} overrides={selCab.panelOverrides || null}
                      issues={unitOverrideState(selCab, unitPanels).issues} readOnly={readOnly}
                      presets={availablePresets(unitPanels, { cab: selCab })} unit={selCab}
                      onUnitChange={next => setCabinets(p => p.map(c => (c.id === selCab.id ? next : c)))}
                      onChange={next => setCabinets(p => p.map(c => (c.id === selCab.id ? withPanelOverrides(c, next) : c)))} />
                  )
                })()}
                {['Sink', 'Single Sink', 'Double Sink'].includes(selCab.subtype) && (
                  <>
                    <div style={s.propSection}>{t('kitchenPlannerModule.sink')}</div>
                    {(() => {
                      const sk = resolveSink(selCab)
                      const chip = (active) => ({ padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${active ? ACCENT : '#E0DAD4'}`, background: active ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center', fontSize: 10, fontWeight: 700, color: active ? ACCENT : '#666' })
                      return (
                        <div style={{ marginBottom: 10 }}>
                          <div style={s.propLabel}>{t('kitchenPlannerModule.sinkType')}</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4, marginBottom: 8 }}>
                            {SINK_KINDS.map(k => (
                              <div key={k} onClick={() => setSinkQuick({ sinkKind: k })} style={chip(sk.kind === k)}>{t('kitchenPlannerModule.sinkKind_' + k)}</div>
                            ))}
                          </div>
                          <div style={s.propLabel}>{t('kitchenPlannerModule.sinkColour')}</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, marginBottom: 8 }}>
                            {Object.entries(SINK_FINISHES).map(([k, f]) => (
                              <div key={k} onClick={() => setSinkQuick({ sinkFinish: k, sinkColorHex: f.hex, sinkRoughness: f.roughness, sinkMetalness: f.metalness })} style={chip(sk.finish === k)}>
                                <div style={{ width: 14, height: 14, borderRadius: '50%', background: f.hex, border: '1px solid rgba(0,0,0,0.2)', margin: '0 auto 4px' }} />
                                {t('kitchenPlannerModule.sinkFinish_' + k)}
                              </div>
                            ))}
                          </div>
                          {(sk.kind === 'single_drainer' || sk.kind === 'one_half') && (
                            <>
                              <div style={s.propLabel}>{t('kitchenPlannerModule.sinkMainBowlSide')}</div>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4 }}>
                                {['left', 'right'].map(sd => (
                                  <div key={sd} onClick={() => updateCab('sinkBowlSide', sd)} style={chip(sk.side === sd)}>{t(sd === 'left' ? 'kitchenPlannerModule.sideLeft' : 'kitchenPlannerModule.sideRight')}</div>
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      )
                    })()}
                    {selCab.sinkId && (
                      <div style={{ marginBottom: 10, padding: '8px 10px', background: '#F5F0E8', borderRadius: 6 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: DARK }}>{selCab.sinkBrand} {selCab.sinkModel}</div>
                        <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>
                          {selCab.sinkCavityCount === 2 ? t('kitchenPlannerModule.doubleBowl') : t('kitchenPlannerModule.singleBowl')} · {selCab.sinkWidthMm}×{selCab.sinkDepthMm}mm
                          {selCab.sinkPrice ? ` · ${selCab.sinkPrice}` : ''}
                        </div>
                      </div>
                    )}
                    <div style={{ marginBottom: 10 }}>
                      <SinkPicker selected={selCab.sinkId} onSelect={applySink} companySlug={publicCompanySlug} />
                    </div>
                  </>
                )}
                {selCab.subtype === 'Freestanding Hood' && (() => {
                  const currentMount = selCab.hoodMount || 'island'
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.hoodMount')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {[
                          { id: 'island', label: t('kitchenPlannerModule.hoodMountIsland') },
                          { id: 'wall', label: t('kitchenPlannerModule.hoodMountWall') },
                        ].map(opt => (
                          <div key={opt.id} onClick={() => updateCab('hoodMount', opt.id)}
                            style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${currentMount === opt.id ? ACCENT : '#E0DAD4'}`, background: currentMount === opt.id ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center' }}>
                            <div style={{ fontSize: 9, fontWeight: 700, color: currentMount === opt.id ? ACCENT : '#666' }}>{opt.label}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                <div style={s.propSection}>{t('kitchenPlannerModule.materialStyle')}</div>
                {[...APPLIANCE_SUBTYPES, 'Hob + Oven', 'Hood Cabinet'].includes(selCab.subtype) && (() => {
                  // Purchased/built-in appliances render in two hardware-contrast finishes
                  // (see applianceFinish() in KitchenPlanner3D.jsx); each appliance component
                  // defaults to whichever finish matches its historical look, so an unset
                  // value here highlights that same default rather than nothing at all.
                  const defaultFinish = ['Fridge', 'Freestanding Fridge', 'Freestanding Dishwasher', 'Freestanding Hood', 'Appliance', 'Hood Cabinet'].includes(selCab.subtype) ? 'silver' : 'black'
                  const current = selCab.applianceFinish || defaultFinish
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.applianceFinish')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {[
                          { id: 'black', body: '#2b2b2b', hw: '#c9cccf', label: t('kitchenPlannerModule.applianceFinishBlack') },
                          { id: 'silver', body: '#d7dadd', hw: '#232323', label: t('kitchenPlannerModule.applianceFinishSilver') },
                        ].map(opt => (
                          <div key={opt.id} onClick={() => updateCab('applianceFinish', opt.id)}
                            style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${current === opt.id ? ACCENT : '#E0DAD4'}`, background: current === opt.id ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center' }}>
                            <div style={{ width: 16, height: 16, borderRadius: '50%', background: opt.body, border: `2.5px solid ${opt.hw}`, margin: '0 auto 4px' }} />
                            <div style={{ fontSize: 9, fontWeight: 700, color: current === opt.id ? ACCENT : '#666' }}>{opt.label}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {selCab.category !== 'accessories' && selCab.subtype !== 'Open Shelf' && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.doorStyle')}</div>
                    <select value={selCab.doorStyle} onChange={e => updateCab('doorStyle', e.target.value)} style={s.propSelect}>
                      <option value="Handle">{t('cabinetCatalog.doorStyleHandle')}</option>
                      <option value="Gola">{t('cabinetCatalog.doorStyleGola')}</option>
                      <option value="Push">{t('cabinetCatalog.doorStylePush')}</option>
                    </select>
                  </div>
                )}
                {isShelfEligible(selCab) && !accessoriesReplaceShelves(selCab) && (() => {
                  const maxShelves = maxShelvesFor(selCab)
                  const current = shelfCountFor(selCab)
                  const isGlassMaterial = hasGlassShelves(selCab)
                  return (
                    <div style={{ marginBottom: 10 }}>
                      {selCab.subtype === 'Open Shelf' && (
                        // Open boxes: glass shelves (default) or 18mm shelves cut from the box's own board.
                        <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                          {['glass', 'wood'].map(m => {
                            const on = (selCab.shelfMaterial === 'wood' ? 'wood' : 'glass') === m
                            return (
                              <button key={m} onClick={() => updateCab('shelfMaterial', m)}
                                style={{
                                  flex: 1, padding: '6px 0', borderRadius: 6,
                                  border: on ? '1.5px solid #C9A876' : '1.5px solid #E0DAD4',
                                  background: on ? '#FBF3E7' : '#fff',
                                  color: on ? '#8A6D3B' : '#666',
                                  fontWeight: 700, fontSize: 12, cursor: 'pointer',
                                }}>{m === 'glass' ? t('kitchenPlannerModule.shelfMaterialGlass') : t('kitchenPlannerModule.shelfMaterialWood')}</button>
                            )
                          })}
                        </div>
                      )}
                      {selCab.subtype === 'Open Shelf' && selCab.shelfMaterial === 'wood' && (
                        <div
                          onClick={() => updateCab('shelfDouble', !selCab.shelfDouble)}
                          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', marginBottom: 8, borderRadius: 6, border: `1.5px solid ${selCab.shelfDouble ? ACCENT : '#E0DAD4'}`, background: selCab.shelfDouble ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                          <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${selCab.shelfDouble ? ACCENT : '#ccc'}`, background: selCab.shelfDouble ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{selCab.shelfDouble ? '✓' : ''}</div>
                          <span style={{ fontSize: 12, fontWeight: 600, color: selCab.shelfDouble ? ACCENT : '#666' }}>{t('kitchenPlannerModule.shelfDouble')}</span>
                        </div>
                      )}
                      <div style={s.propLabel}>{isGlassMaterial ? t('kitchenPlannerModule.shelvesGlass') : t('kitchenPlannerModule.shelvesWood')}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <button onClick={() => updateCab('shelfCount', Math.max(0, current - 1))}
                          style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #E0DAD4', background: '#fff', cursor: 'pointer', fontWeight: 700, color: '#666' }}>−</button>
                        <span style={{ fontSize: 13, fontWeight: 700, color: DARK, minWidth: 16, textAlign: 'center' }}>{current}</span>
                        <button onClick={() => updateCab('shelfCount', Math.min(maxShelves, current + 1))}
                          disabled={current >= maxShelves}
                          style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #E0DAD4', background: current >= maxShelves ? '#F5F5F5' : '#fff', cursor: current >= maxShelves ? 'not-allowed' : 'pointer', fontWeight: 700, color: current >= maxShelves ? '#ccc' : '#666' }}>+</button>
                      </div>
                      <div style={{ fontSize: 10, color: '#999', marginTop: 4 }}>{t('kitchenPlannerModule.maxShelvesHint', { max: maxShelves })}</div>
                    </div>
                  )
                })()}
                {(selCab.subtype === 'Open Shelf' || selCab.subtype === 'Glass Door') && (() => {
                  // Open boxes and glass-door cabinets show their carcass from the
                  // front, so let them borrow the front color/material instead of the
                  // carcass one (e.g. to match the doors on the rest of the run). Only
                  // the choice is stored; KitchenPlanner3D's Cabinet picks the colors.
                  const boxSource = selCab.openBoxMaterialSource === 'front' ? 'front' : 'carcass'
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.boxColorSource')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {['carcass', 'front'].map(src => (
                          <button key={src} onClick={() => updateCab('openBoxMaterialSource', src)}
                            style={{
                              flex: 1, padding: '6px 0', borderRadius: 6,
                              border: boxSource === src ? '1.5px solid #C9A876' : '1.5px solid #E0DAD4',
                              background: boxSource === src ? '#FBF3E7' : '#fff',
                              color: boxSource === src ? '#8A6D3B' : '#666',
                              fontWeight: 700, fontSize: 12, cursor: 'pointer',
                            }}>{src === 'carcass' ? t('kitchenPlannerModule.boxColorCarcass') : t('kitchenPlannerModule.boxColorFront')}</button>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {((isShelfEligible(selCab) && !['Blind', 'Open Shelf', APPLIANCE_NICHE, 'Oven + Microwave'].includes(selCab.subtype)) || ['Oven Tower', 'Double Oven'].includes(selCab.subtype)) && (() => {
                  // Open Shelf is an open-box cabinet with no door at all (isShelfEligible
                  // only gates the shelf-count control above, which Open Shelf legitimately
                  // needs) -- splitting a door count it doesn't have would be meaningless.
                  const isOvenTower = ['Oven Tower', 'Double Oven'].includes(selCab.subtype)
                  const doorOptions = isOvenTower ? [2, 4] : [1, 2, 4]
                  const rawDoors = selCab.doorCount ?? getDefaultDoorCount(selCab.width)
                  const currentDoors = isOvenTower ? Math.max(1, Math.round(rawDoors / 2)) * 2 : rawDoors
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.doorCount')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {doorOptions.map(n => (
                          <button key={n} onClick={() => updateCab('doorCount', n)}
                            style={{
                              flex: 1, padding: '6px 0', borderRadius: 6,
                              border: currentDoors === n ? '1.5px solid #C9A876' : '1.5px solid #E0DAD4',
                              background: currentDoors === n ? '#FBF3E7' : '#fff',
                              color: currentDoors === n ? '#8A6D3B' : '#666',
                              fontWeight: 700, fontSize: 13, cursor: 'pointer',
                            }}>{n}</button>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {selCab.subtype === APPLIANCE_NICHE && (() => {
                  // Both door heights are typed in; the opening is what's left between them.
                  const { lower, upper, opening } = nicheDoorHeights(selCab)
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.nicheLowerDoorH')}</div>
                      <DimInput value={lower} onCommit={v => updateCab('nicheLowerDoorH', v)} style={s.propInput} />
                      <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.nicheUpperDoorH')}</div>
                      <DimInput value={upper} onCommit={v => updateCab('nicheUpperDoorH', v)} style={s.propInput} />
                      <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 6, background: opening > 0 ? '#F5F0E8' : '#FEF2F2', fontSize: 12, fontWeight: 700, color: opening > 0 ? DARK : '#E74C3C' }}>
                        {opening > 0 ? t('kitchenPlannerModule.nicheOpening', { mm: opening }) : t('kitchenPlannerModule.nicheNoOpening')}
                      </div>
                    </div>
                  )
                })()}
                {isOvenMicroTower(selCab) && (() => {
                  const sp = ovenMicroTowerSpec(selCab)
                  const canDoors = sp.sideW >= 100
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.ovenMicroDrawerH')}</div>
                      <DimInput value={sp.drawerH} onCommit={v => updateCab('ovenMicroDrawerH', v)} style={s.propInput} />
                      <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.ovenMicroGrillH')}</div>
                      <DimInput value={sp.grillH} onCommit={v => updateCab('ovenMicroGrillH', v)} style={s.propInput} />
                      <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.ovenMicroH')}</div>
                      <DimInput value={sp.microH} onCommit={v => updateCab('ovenMicroH', v)} style={s.propInput} />
                      <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.ovenMicroW')}</div>
                      <DimInput value={sp.microW} onCommit={v => updateCab('ovenMicroW', v)} style={s.propInput} />
                      {sp.hasSides && (
                        <>
                          <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.ovenMicroSides')}</div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {[['filler', t('kitchenPlannerModule.ovenMicroSidesFiller')], ['doors', t('kitchenPlannerModule.ovenMicroSidesDoors')]].map(([id, label]) => {
                              const active = sp.sideMode === id
                              const disabled = id === 'doors' && !canDoors
                              return (
                                <button key={id} disabled={disabled} onClick={() => updateCab('ovenMicroSides', id)}
                                  style={{
                                    flex: 1, padding: '6px 0', borderRadius: 6,
                                    border: active ? '1.5px solid #C9A876' : '1.5px solid #E0DAD4',
                                    background: active ? '#FBF3E7' : '#fff',
                                    color: disabled ? '#bbb' : active ? '#8A6D3B' : '#666',
                                    fontWeight: 700, fontSize: 12, cursor: disabled ? 'not-allowed' : 'pointer',
                                  }}>{label}</button>
                              )
                            })}
                          </div>
                          {!canDoors && <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>{t('kitchenPlannerModule.ovenMicroSidesTooNarrow')}</div>}
                        </>
                      )}
                      <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 6, background: sp.upperH > 150 ? '#F5F0E8' : '#FEF2F2', fontSize: 12, fontWeight: 700, color: sp.upperH > 150 ? DARK : '#E74C3C' }}>
                        {sp.upperH > 150
                          ? t('kitchenPlannerModule.ovenMicroSummary', { oven: sp.ovenBottom, w: sp.microW, h: sp.microClearH, side: sp.hasSides ? sp.sideW : 0, door: sp.upperH - 3 })
                          : t('kitchenPlannerModule.ovenMicroNoRoom')}
                      </div>
                    </div>
                  )
                })()}
                {isHoodCabinet(selCab) && (() => {
                  const { frontH, shelfZ, doorH } = hoodCabinetSpec(selCab)
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('kitchenPlannerModule.hoodFrontH')}</div>
                      <DimInput value={frontH} onCommit={v => updateCab('hoodFrontH', v)} style={s.propInput} />
                      <div style={{ ...s.propLabel, marginTop: 8 }}>{t('kitchenPlannerModule.hoodShelfH')}</div>
                      <DimInput value={shelfZ} onCommit={v => updateCab('hoodShelfH', v)} style={s.propInput} />
                      <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 6, background: '#F5F0E8', fontSize: 12, fontWeight: 700, color: DARK }}>
                        {t('kitchenPlannerModule.hoodDoorH', { mm: doorH })}
                      </div>
                    </div>
                  )
                })()}
                {hasSingleDoorWidth(selCab) && (() => {
                  // One door across the width: which side it hinges on (3D open fronts
                  // swings it from there). Two-wide doors always open from the middle.
                  const side = selCab.hingeSide === 'right' ? 'right' : 'left'
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={s.propLabel}>{t('roomCanvas.hingeSide')}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {[['left', t('roomCanvas.hingeLeft')], ['right', t('roomCanvas.hingeRight')]].map(([id, label]) => (
                          <button key={id} onClick={() => updateCab('hingeSide', id)}
                            style={{
                              flex: 1, padding: '6px 0', borderRadius: 6,
                              border: side === id ? '1.5px solid #C9A876' : '1.5px solid #E0DAD4',
                              background: side === id ? '#FBF3E7' : '#fff',
                              color: side === id ? '#8A6D3B' : '#666',
                              fontWeight: 700, fontSize: 12, cursor: 'pointer',
                            }}>{label}</button>
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {selCab.subtype === 'Glass Door' && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.glassType')}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[{ id: 'clear', label: t('kitchenPlannerModule.glassClear') }, { id: 'black', label: t('kitchenPlannerModule.glassBlack') }].map(opt => (
                        <div key={opt.id} onClick={() => updateCab('glassType', opt.id)}
                          style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${(selCab.glassType || 'clear') === opt.id ? ACCENT : '#E0DAD4'}`, background: (selCab.glassType || 'clear') === opt.id ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center' }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: (selCab.glassType || 'clear') === opt.id ? ACCENT : '#666' }}>{opt.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {selCab.subtype === 'Glass Door' && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.frameColor')}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[
                        { id: 'black', color: '#1a1a1a', label: t('kitchenPlannerModule.frameColorBlack') },
                        { id: 'silver', color: '#c0c0c0', label: t('kitchenPlannerModule.frameColorSilver') },
                        { id: 'champagne', color: '#c8a96e', label: t('kitchenPlannerModule.frameColorChampagne') },
                      ].map(opt => (
                        <div key={opt.id} onClick={() => updateCab('frameColor', opt.id)}
                          style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${(selCab.frameColor || 'black') === opt.id ? ACCENT : '#E0DAD4'}`, background: (selCab.frameColor || 'black') === opt.id ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center' }}>
                          <div style={{ width: 14, height: 14, borderRadius: '50%', background: opt.color, border: '1px solid rgba(0,0,0,0.15)', margin: '0 auto 4px' }} />
                          <div style={{ fontSize: 10, fontWeight: 700, color: (selCab.frameColor || 'black') === opt.id ? ACCENT : '#666', textTransform: 'capitalize' }}>{opt.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <FloatingCard cab={selCab} readOnly={readOnly}
                  onChange={next => setCabinets(p => p.map(c => (c.id === selCab.id ? next : c)))} />
                {['base', 'vanity', 'corner', 'tall', 'wall'].includes(selCab.category) && (
                  <div style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      onClick={() => updateCab('ledStripInterior', !selCab.ledStripInterior)}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${selCab.ledStripInterior ? ACCENT : '#E0DAD4'}`, background: selCab.ledStripInterior ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                      <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${selCab.ledStripInterior ? ACCENT : '#ccc'}`, background: selCab.ledStripInterior ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{selCab.ledStripInterior ? '✓' : ''}</div>
                      <span style={{ fontSize: 12, fontWeight: 600, color: selCab.ledStripInterior ? ACCENT : '#666' }}>{t('kitchenPlannerModule.ledStripInterior')}</span>
                    </div>
                    {selCab.subtype === 'Open Shelf' && (
                      <div
                        onClick={() => updateCab('ledStripShelves', !selCab.ledStripShelves)}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${selCab.ledStripShelves ? ACCENT : '#E0DAD4'}`, background: selCab.ledStripShelves ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                        <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${selCab.ledStripShelves ? ACCENT : '#ccc'}`, background: selCab.ledStripShelves ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{selCab.ledStripShelves ? '✓' : ''}</div>
                        <span style={{ fontSize: 12, fontWeight: 600, color: selCab.ledStripShelves ? ACCENT : '#666' }}>{t('kitchenPlannerModule.ledStripShelves')}</span>
                      </div>
                    )}
                    {selCab.category === 'wall' && (
                      <div
                        onClick={() => updateCab('ledStripUnder', !selCab.ledStripUnder)}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${selCab.ledStripUnder ? ACCENT : '#E0DAD4'}`, background: selCab.ledStripUnder ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                        <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${selCab.ledStripUnder ? ACCENT : '#ccc'}`, background: selCab.ledStripUnder ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{selCab.ledStripUnder ? '✓' : ''}</div>
                        <span style={{ fontSize: 12, fontWeight: 600, color: selCab.ledStripUnder ? ACCENT : '#666' }}>{t('kitchenPlannerModule.ledStripUnder')}</span>
                      </div>
                    )}
                  </div>
                )}

                {['base', 'vanity', 'corner', 'tall'].includes(selCab.category) && (selCab.elevation || 0) === 0 && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={s.propLabel}>{t('kitchenPlannerModule.skirtingBoardSides')}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                      {[['front', t('kitchenPlannerModule.sideFront')], ['back', t('kitchenPlannerModule.sideBack')], ['left', t('kitchenPlannerModule.sideLeft')], ['right', t('kitchenPlannerModule.sideRight')]].map(([side, sideLabel]) => {
                        const sides = selCab.skirtingSides || []
                        const active = sides.includes(side)
                        return (
                          <div key={side} onClick={() => {
                            const next = active ? sides.filter(s => s !== side) : [...sides, side]
                            updateCab('skirtingSides', next)
                          }}
                            style={{ padding: '6px 4px', borderRadius: 6, border: `1.5px solid ${active ? ACCENT : '#E0DAD4'}`, background: active ? ACCENT + '15' : '#FAFAFA', cursor: 'pointer', textAlign: 'center' }}>
                            <div style={{ fontSize: 9, fontWeight: 700, color: active ? ACCENT : '#888' }}>{sideLabel}</div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
                {(((['base', 'vanity', 'corner'].includes(selCab.category) || selCab.subtype === 'Freestanding Dishwasher') && !['Shelf', 'Filler', 'Panel', 'Toe Kick'].includes(selCab.subtype) && !(selCab.subtype === 'Open Shelf' && selCab.category !== 'base')) || (selCab.subtype === 'Filler' && selCab.height === selCab.baseHeight)) && (() => {
                  const ov = countertopOverhang(selCab)
                  const isDefault = CT_OVERHANG_SIDES.every(k => ov[k] === CT_OVERHANG_DEFAULTS[k])
                  const setSide = (side, raw) => {
                    const v = raw === '' ? '' : Math.max(0, Math.min(1500, Math.round(+raw || 0)))
                    updateCab('ctOverhang', { ...ov, ...(selCab.ctOverhang || {}), [side]: v })
                  }
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={s.propLabel}>{t('kitchenPlannerModule.countertopOverhang')}</div>
                        {!isDefault && (
                          <span onClick={() => updateCab('ctOverhang', null)}
                            style={{ fontSize: 10, fontWeight: 700, color: ACCENT, cursor: 'pointer' }}>{t('kitchenPlannerModule.countertopOverhangReset')}</span>
                        )}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                        {[['front', t('kitchenPlannerModule.sideFront')], ['back', t('kitchenPlannerModule.sideBack')], ['left', t('kitchenPlannerModule.sideLeft')], ['right', t('kitchenPlannerModule.sideRight')]].map(([side, sideLabel]) => {
                          const raw = selCab.ctOverhang?.[side]
                          const active = ov[side] !== CT_OVERHANG_DEFAULTS[side]
                          return (
                            <label key={side} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                              <span style={{ fontSize: 9, fontWeight: 700, color: active ? ACCENT : '#888' }}>{sideLabel}</span>
                              <input type="number" min={0} max={1500} step={5}
                                value={raw === '' ? '' : ov[side]}
                                onChange={e => setSide(side, e.target.value)}
                                onBlur={e => { if (e.target.value === '') setSide(side, CT_OVERHANG_DEFAULTS[side]) }}
                                style={{ ...s.propInput, width: '100%', padding: '4px 2px', textAlign: 'center', borderColor: active ? ACCENT : undefined }} />
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )
                })()}
                {selCab.subtype === 'Side Panel' && (selCab.elevation || 0) === 0 && (() => {
                  const hasSkirt = (selCab.skirtingSides || []).includes('left')
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div
                        onClick={() => updateCab('skirtingSides', hasSkirt ? [] : ['left'])}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${hasSkirt ? ACCENT : '#E0DAD4'}`, background: hasSkirt ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                        <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${hasSkirt ? ACCENT : '#ccc'}`, background: hasSkirt ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{hasSkirt ? '✓' : ''}</div>
                        <span style={{ fontSize: 12, fontWeight: 600, color: hasSkirt ? ACCENT : '#666' }}>{t('kitchenPlannerModule.skirtingBoardToggle')}</span>
                      </div>
                    </div>
                  )
                })()}
                {selCab.subtype === 'Filler' && selCab.height === selCab.baseHeight && (selCab.elevation || 0) === 0 && (() => {
                  const hasSkirt = (selCab.skirtingSides || []).includes('front')
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <div
                        onClick={() => updateCab('skirtingSides', hasSkirt ? [] : ['front'])}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 6, border: `1.5px solid ${hasSkirt ? ACCENT : '#E0DAD4'}`, background: hasSkirt ? ACCENT + '12' : '#FAFAFA', cursor: 'pointer' }}>
                        <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${hasSkirt ? ACCENT : '#ccc'}`, background: hasSkirt ? ACCENT : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>{hasSkirt ? '✓' : ''}</div>
                        <span style={{ fontSize: 12, fontWeight: 600, color: hasSkirt ? ACCENT : '#666' }}>{t('kitchenPlannerModule.skirtingBoardToggle')}</span>
                      </div>
                    </div>
                  )
                })()}
                {['Drawers', '2Drw+Door'].includes(selCab.subtype) && (
                  <>
                    <div style={s.propSection}>{t('kitchenPlannerModule.drawerSystem')}</div>
                    <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
                      {availableDrawerSystems.map(sys => {
                        const isSel = (selCab.drawerSystem || 'Local Bearing') === sys.name
                        return (
                          <div key={sys.id}
                            onClick={() => { updateCab('drawerSystem', sys.name); updateCab('drawerBoxConstruction', sys.box_construction); updateCab('drawerSystemOverridden', true) }}
                            style={{ flex: '1 1 30%', padding: '6px 4px', border: `2px solid ${isSel ? '#C8902A' : '#E0DAD4'}`, borderRadius: 6,
                              cursor: 'pointer', background: isSel ? '#C8902A10' : '#FAFAFA', textAlign: 'center' }}>
                            <div style={{ fontSize: 9, fontWeight: 700, color: isSel ? '#C8902A' : '#333' }}>{sys.name}</div>
                            <div style={{ fontSize: 7, color: '#999', marginTop: 1 }}>{sys.brand}</div>
                          </div>
                        )
                      })}
                    </div>
                    {selCab.drawerBoxConstruction === 'metal_sided' && (
                      <>
                        <div style={s.propSection}>{t('kitchenPlannerModule.drawerBoxColor')}</div>
                        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                          {[
                            { id: 'black', color: '#222426', labelKey: 'kitchenPlannerModule.drawerBoxColorBlack' },
                            { id: 'white', color: '#f1f1ef', labelKey: 'kitchenPlannerModule.drawerBoxColorWhite' },
                            { id: 'lightgrey', color: '#b8bbbf', labelKey: 'kitchenPlannerModule.drawerBoxColorLightGrey' },
                            { id: 'darkgrey', color: '#55595e', labelKey: 'kitchenPlannerModule.drawerBoxColorDarkGrey' },
                          ].map(c => {
                            const isSel = (selCab.drawerBoxColor || 'lightgrey') === c.id
                            return (
                              <div key={c.id} onClick={() => updateCab('drawerBoxColor', c.id)}
                                style={{ flex: 1, padding: '6px 4px', border: `2px solid ${isSel ? '#C8902A' : '#E0DAD4'}`, borderRadius: 6, cursor: 'pointer', background: isSel ? '#C8902A10' : '#FAFAFA', textAlign: 'center' }}>
                                <div style={{ width: 22, height: 22, borderRadius: '50%', background: c.color, border: '1px solid #bbb', margin: '0 auto 4px' }} />
                                <div style={{ fontSize: 9, fontWeight: 700, color: isSel ? '#C8902A' : '#333' }}>{t(c.labelKey)}</div>
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )}
                    <div style={s.propSection}>{t('kitchenPlannerModule.interiorLayout')}</div>
                    <ZonePresetPicker spec={zonePresetSpec(selCab)} width={selCab.width} selected={resolveZonePreset(selCab)} onChange={p => updateCab('zonePreset', p)} />
                  </>
                )}
                {isCarcassCabinet(selCab) && acceptsAccessories(selCab) && (
                  <AccessoryPanel cab={selCab} catalog={availableAccessories}
                    onChange={list => updateCab('accessories', list)}
                    sectionStyle={s.propSection} labelStyle={s.propLabel}
                    materialsMap={textureMap} ceilingHeight={room.ceilingHeight || 2800} />
                )}
                {/* An open box has no front of its own, so it only shows the one picker
                    its Box Color toggle actually uses: front material when set to Front,
                    carcass material otherwise. */}
                {(selCab.subtype !== 'Open Shelf' || selCab.openBoxMaterialSource === 'front') && (
                  <>
                    <div style={s.propSection}>{t('kitchenPlannerModule.frontMaterial')}</div>
                    <MaterialLibrary
                      target="front"
                      companySlug={publicCompanySlug}
                      selectedCode={selCab.frontMaterialCode}
                      onSelect={mat => {
                        updateCab('frontColor', mat.hex)
                        updateCab('frontMaterial', mat.finish)
                        updateCab('frontMaterialCode', mat.code)
                        updateCab('frontMaterialName', mat.name); updateCab('frontMaterialThickness', mat.thickness || (mat.finish === 'wood' ? 22 : 18))
                        updateCab('frontTextureUrl', mat.textureUrl || null)
                        updateCab('frontOverridden', true)
                      }}
                    />
                  </>
                )}
               {!['Shelf', 'Filler', 'Panel', 'Side Panel', 'Top Panel'].includes(selCab.subtype) && !(['Open Shelf', 'Glass Door'].includes(selCab.subtype) && selCab.openBoxMaterialSource === 'front') && (
  <>
    <div style={s.propSection}>{t('kitchenPlannerModule.carcassMaterial')}</div>
    <MaterialLibrary
      target="carcass"
      companySlug={publicCompanySlug}
      selectedCode={selCab.carcassMaterialCode}
      onSelect={mat => {
        updateCab('carcassColor', mat.hex)
        updateCab('carcassMaterial', mat.finish)
        updateCab('carcassMaterialCode', mat.code)
        updateCab('carcassMaterialName', mat.name)
        updateCab('carcassTextureUrl', mat.textureUrl || null)
        updateCab('carcassOverridden', true)
      }}
    />
  </>
)}

              </div>
            ) : (
              <div style={s.emptyProp}><div style={{ fontSize: 28, marginBottom: 8 }}>🗄</div>{t('kitchenPlannerModule.clickCabinetToConfigure')}</div>
            ))}</SidebarBoundary>
          </div>
        </div>
      )}

      {tab === 'bom' && (
        <div style={{ flex: 1, overflow: 'auto', padding: 24 }}>
          {!cabinets.length ? (
            <div style={s.emptyState}><div style={{ fontSize: 48, marginBottom: 12 }}>📋</div><div style={{ fontWeight: 600, color: DARK }}>{t('kitchenPlannerModule.noCabinetsYet')}</div></div>
          ) : (
            <div style={{ maxWidth: 860 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: DARK }}>{projectName}</h2>
                  <div style={{ color: '#888', fontSize: 13, marginTop: 4 }}>{t('kitchenPlannerModule.cabinetsBom', { count: cabinets.length })}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {/* Glass is ordered once the room is confirmed, same gate as manufacturing. */}
                {!publicCompanySlug && canSend && glassOrderItems(cabinets).length > 0 && (
                  <button onClick={() => setShowGlassOrder(true)} style={{ ...s.erpBtn, background: '#fff', color: DARK, border: '1.5px solid #E0DAD4' }}>
                    {t('glassOrder.button')}
                  </button>
                )}
                {!publicCompanySlug && !auditor && !canSend && (
                  <span style={{ fontSize: 12, color: '#888' }}>
                    {locked && isVariant ? t('kitchenPlannerModule.sendVariantOwnerOnly') : t('kitchenPlannerModule.sendNeedsLock')}
                  </span>
                )}
                {!publicCompanySlug && canSend && (
                  <button onClick={sendToERP} disabled={sending} style={s.erpBtn}>{sending ? t('kitchenPlannerModule.sending') : t('kitchenPlannerModule.sendToManufacturing')}</button>
                )}
                </div>
              </div>
              {showGlassOrder && (
                <GlassOrderModal cabinets={cabinets} roomId={roomId} projectName={projectName} materialsMap={textureMap} onClose={() => setShowGlassOrder(false)} />
              )}
              {sentMsg && <div style={{ ...s.toast, background: sentMsg.startsWith('✓') ? '#2AC87A' : '#e74c3c' }}>{sentMsg}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 12, marginBottom: 24 }}>
                {[[t('kitchenPlannerModule.bomSheet18'), bom.sheet18+' '+t('kitchenPlannerModule.unitM2'), ACCENT], [t('kitchenPlannerModule.bomHdf8'), bom.hdf8+' '+t('kitchenPlannerModule.unitM2'), '#E8A020'],
                  ...Object.entries(bom.edgeByMaterial).map(([mat, m]) => [t('kitchenPlannerModule.bomEdgeBandingFor', { material: mat }), m+' '+t('kitchenPlannerModule.unitM'), '#9B59B6']),
                  [t('kitchenPlannerModule.bomHinges'), bom.hinges+' '+t('kitchenPlannerModule.unitPcs'), '#2AC87A'],
                  [t('kitchenPlannerModule.bomLegs'), bom.legs+' '+t('kitchenPlannerModule.unitPcs'), '#1ABC9C'], [t('kitchenPlannerModule.bomConfirmats'), bom.confirmats+' '+t('kitchenPlannerModule.unitPcs'), '#E74C3C'],
                  [t('kitchenPlannerModule.bomDowels'), bom.dowels+' '+t('kitchenPlannerModule.unitPcs'), '#F39C12'], [t('kitchenPlannerModule.bomBackScrews'), bom.backScrews+' '+t('kitchenPlannerModule.unitPcs'), '#95A5A6'],
                  [t('kitchenPlannerModule.bomHandles'), bom.handles+' '+t('kitchenPlannerModule.unitPcs'), DARK],
                  [t('kitchenPlannerModule.bomCabinetHangers'), bom.cabinetHangers+' '+t('kitchenPlannerModule.unitPcs'), '#3498DB'],
                  ...(bom.hangingBrackets > 0 ? [[t('kitchenPlannerModule.bomHangingRail'), bom.hangingRailM+' '+t('kitchenPlannerModule.unitM'), '#2C6E91'], [t('kitchenPlannerModule.bomHangingBrackets'), bom.hangingBrackets+' '+t('kitchenPlannerModule.unitPcs'), '#2C6E91']] : []),
                  ...(bom.ventGrilles > 0 ? [[t('kitchenPlannerModule.bomVentGrilles'), bom.ventGrilles+' '+t('kitchenPlannerModule.unitPcs'), '#34495E']] : []),
                  [t('kitchenPlannerModule.bomBacksplash'), parseFloat(backsplashLm.toFixed(2))+' '+t('kitchenPlannerModule.unitM'), '#8B5E3C'],
                ].map(([label, val, color]) => (
                  <div key={label} style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', borderLeft: '4px solid '+color, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                    <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>{label}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: DARK }}>{val}</div>
                  </div>
                ))}
              </div>
              {cabinets.some(c => c.sinkId) && (
                <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 24 }}>
                  <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, color: DARK }}>
                    {t('kitchenPlannerModule.sinkCutoutSpecs')} <span style={{ fontWeight: 400, color: '#888', fontSize: 11 }}>{t('kitchenPlannerModule.forCountertopFab')}</span>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr style={{ background: '#FAFAFA' }}>
                      {[t('kitchenPlannerModule.colCabinet'), t('kitchenPlannerModule.colSink'), t('kitchenPlannerModule.colCavity'), t('kitchenPlannerModule.colCutoutWD'), t('kitchenPlannerModule.colMount'), t('kitchenPlannerModule.colPrice')].map((h, hi) => (
                        <th key={hi} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#888' }}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {cabinets.filter(c => c.sinkId).map(c => (
                        <tr key={c.id} style={{ borderBottom: '1px solid #F7F4F0' }}>
                          <td style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: DARK }}>{c.label}</td>
                          <td style={{ padding: '10px 14px', fontSize: 12 }}>{c.sinkBrand} {c.sinkModel}</td>
                          <td style={{ padding: '10px 14px', fontSize: 12 }}>{c.sinkCavityCount === 2 ? t('kitchenPlannerModule.cavityDouble') : t('kitchenPlannerModule.cavitySingle')}</td>
                          <td style={{ padding: '10px 14px', fontSize: 12, fontFamily: 'monospace' }}>
                            {(c.sinkCutoutWidthMm || c.sinkWidthMm)} × {(c.sinkCutoutDepthMm || c.sinkDepthMm)}
                          </td>
                          <td style={{ padding: '10px 14px', fontSize: 12, textTransform: 'capitalize' }}>{c.sinkMaterial === 'stainless_steel' ? t('cabinetCatalog.stainlessSteel') : c.sinkMaterial === 'granite_composite' ? t('cabinetCatalog.graniteComposite') : c.sinkMaterial}</td>
                          <td style={{ padding: '10px 14px', fontSize: 12 }}>{c.sinkPrice || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, color: DARK }}>{t('kitchenPlannerModule.cabinetList')}</div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr style={{ background: '#FAFAFA' }}>
                    {[t('kitchenPlannerModule.colNum'),t('kitchenPlannerModule.colType'),t('kitchenPlannerModule.colWHD'),t('kitchenPlannerModule.colMaterial'),t('kitchenPlannerModule.colDoorStyle'),t('kitchenPlannerModule.colCarcass'),t('kitchenPlannerModule.colFront')].map((h, hi) => (
                      <th key={hi} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#888' }}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {cabinets.map((c) => ({ c, num: badgeNums.get(c.id) })).filter(({ c }) => isCarcassCabinet(c)).map(({ c, num }) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #F7F4F0' }}>
                        <td style={{ padding: '10px 14px', fontSize: 12, color: '#bbb', fontWeight: 600 }}>{String(num).padStart(2,'0')}</td>
                        <td style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: DARK }}>{c.label}</td>
                        <td style={{ padding: '10px 14px', fontSize: 11, color: '#666', fontFamily: 'monospace' }}>{c.width}×{c.height}×{c.depth}</td>
                        <td style={{ padding: '10px 14px', fontSize: 12 }}>{c.material}</td>
                        <td style={{ padding: '10px 14px', fontSize: 12 }}>{c.doorStyle}</td>
                        <td style={{ padding: '10px 14px' }}>
                          <div title={c.carcassMaterialName || c.carcassColor} style={{ width: 20, height: 20, borderRadius: 4, background: c.carcassColor, border: '1.5px solid #ddd', overflow: 'hidden' }}>
                            {(c.carcassTextureUrl || textureMap[c.carcassMaterialCode]?.texture_image) && <img src={c.carcassTextureUrl || textureMap[c.carcassMaterialCode]?.texture_image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none' }} />}
                          </div>
                          {c.carcassMaterialCode && <div style={{ fontSize: 9, color: '#aaa', marginTop: 2 }}>{c.carcassMaterialCode}</div>}
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <div title={c.frontMaterialName || c.frontColor} style={{ width: 20, height: 20, borderRadius: 4, background: c.frontColor, border: '1.5px solid #ddd', overflow: 'hidden' }}>
                            {(c.frontTextureUrl || textureMap[c.frontMaterialCode]?.texture_image) && <img src={c.frontTextureUrl || textureMap[c.frontMaterialCode]?.texture_image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none' }} />}
                          </div>
                          {c.frontMaterialCode && <div style={{ fontSize: 9, color: '#aaa', marginTop: 2 }}>{c.frontMaterialCode}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {cabinets.some(c => !isCarcassCabinet(c)) && (
                <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 16 }}>
                  <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, color: DARK }}>
                    {t('kitchenPlannerModule.fillersAndPanels')}
                    <span style={{ fontWeight: 400, color: '#888', fontSize: 11, marginInlineStart: 8 }}>{t('kitchenPlannerModule.fillersAndPanelsHint')}</span>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr style={{ background: '#FAFAFA' }}>
                      {[t('kitchenPlannerModule.colNum'),t('kitchenPlannerModule.colType'),t('kitchenPlannerModule.colWHD'),t('kitchenPlannerModule.colFront')].map((h, hi) => (
                        <th key={hi} style={{ padding: '10px 14px', textAlign: 'start', fontSize: 11, fontWeight: 600, color: '#888' }}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {cabinets.map((c) => ({ c, num: badgeNums.get(c.id) })).filter(({ c }) => !isCarcassCabinet(c)).map(({ c, num }) => (
                        <tr key={c.id} style={{ borderBottom: '1px solid #F7F4F0' }}>
                          <td style={{ padding: '10px 14px', fontSize: 12, color: '#bbb', fontWeight: 600 }}>{String(num).padStart(2,'0')}</td>
                          <td style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: DARK }}>{c.label}</td>
                          <td style={{ padding: '10px 14px', fontSize: 11, color: '#666', fontFamily: 'monospace' }}>{c.width}×{c.height}×{c.depth}</td>
                          <td style={{ padding: '10px 14px' }}>
                            <div title={c.frontMaterialName || c.frontColor} style={{ width: 20, height: 20, borderRadius: 4, background: c.frontColor, border: '1.5px solid #ddd', overflow: 'hidden' }}>
                              {(c.frontTextureUrl || textureMap[c.frontMaterialCode]?.texture_image) && <img src={c.frontTextureUrl || textureMap[c.frontMaterialCode]?.texture_image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.target.style.display = 'none' }} />}
                            </div>
                            {c.frontMaterialCode && <div style={{ fontSize: 9, color: '#aaa', marginTop: 2 }}>{c.frontMaterialCode}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Hardware summary (skirting, shelf pins, drawer runners, etc.) up top,
                  before the detailed cut lists below */}
              <PlacedItemsBom items={placedModels} />
              <HardwareSummary cabinets={cabinets} calculateCabinet={calculateCabinet} ACCENT={ACCENT} DARK={DARK} materialsMap={textureMap} />

              {/* Cut Lists */}
              <PerCabinetCutList cabinets={cabinets} calculateCabinet={calculateCabinet} ACCENT={ACCENT} DARK={DARK} />
              <MasterCutList cabinets={cabinets} calculateCabinet={calculateCabinet} ACCENT={ACCENT} DARK={DARK} />

            </div>
          )}
        </div>
      )}

      {/* Keep the 3D canvas always mounted so countertopMat / floorTile changes
          propagate live without a remount. Only hide/show via CSS.
          IMPORTANT: never collapse this to display:none — react-three-fiber's
          <Canvas> measures its container (react-use-measure/ResizeObserver) and
          skips pushing new children into the Three.js scene whenever that
          measured size is 0x0 (see CanvasImpl's containerRect.width>0 gate in
          @react-three/fiber). display:none forces width/height to 0, so any
          cabinet prop change made while on another tab (e.g. toggling
          blindSide from the 2D planner toolbar) was silently dropped — the 3D
          view kept rendering the stale scene even after switching back. Using
          position:absolute + visibility:hidden here removes it from the page's
          flex flow (so it doesn't disturb other tabs' layout) while keeping a
          real nonzero size, so the Canvas keeps reconciling prop updates even
          while it's not the active tab. */}
      <div style={tab === '3d'
        ? { flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }
        : { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', visibility: 'hidden', pointerEvents: 'none', zIndex: -1 }
      }>
        <ErrorBoundary fallback={<div style={s.emptyState}><div style={{ fontSize: 48, marginBottom: 12 }}>⚠️</div><div style={{ fontWeight: 600, color: DARK }}>{t('kitchenPlannerModule.view3dFailed')}</div><div style={{ fontSize: 12, marginTop: 4 }}>{t('kitchenPlannerModule.view3dFailedHint')}</div></div>}>
          {mount3d && (
            <Suspense fallback={null}>
              <KitchenPlanner3D cabinets={cabinets} room={room} walls={walls} stairs={stairs} elements={elements} floorTile={floorTile} countertopId={countertopMat?.id} countertopMat={countertopMat} countertopThickness={countertopThickness} backsplashSegments={backsplashSegments} backsplashHeight={backsplashHeight} backsplashThickness={backsplashThickness} companySlug={publicCompanySlug} active={tab === '3d'}
                placedModels={resolvedModels} selectedModelId={selectedType === 'model' ? selected : null}
                onSelectModel={selectModel} onMoveModel={readOnly ? null : moveModel3D} />
            </Suspense>
          )}
        </ErrorBoundary>
        {tab === '3d' && selModel && !readOnly && (
          <div data-model-bar style={{ position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 3, display: 'flex', gap: 8, alignItems: 'center', background: 'rgba(255,255,255,0.95)', border: '1px solid #ddd', borderRadius: 10, padding: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 700, padding: '0 6px' }}>{selModel.snapshot?.name}</span>
            {[-15, 15].map(d => (
              <button key={d} type="button" data-rotate-3d={d} onClick={() => onPlacedModel('rotate', selModel.id, d)}
                style={{ minWidth: 44, minHeight: 44, borderRadius: 8, border: '1px solid #ddd6cc', background: '#fff', fontWeight: 600, cursor: 'pointer' }}>{d > 0 ? '+15°' : '-15°'}</button>
            ))}
            <button type="button" data-remove-3d onClick={() => onPlacedModel('delete', selModel.id)}
              style={{ minHeight: 44, padding: '0 12px', borderRadius: 8, border: '1px solid #e8b4ae', background: '#fff', color: '#b3261e', fontWeight: 600, cursor: 'pointer' }}>{t('modelLibrary.remove')}</button>
          </div>
        )}
        {!cabinets.length && tab === '3d' && <div style={s.emptyState}><div style={{ fontSize: 48, marginBottom: 12 }}>🎮</div><div style={{ fontWeight: 600, color: DARK }}>{t('kitchenPlannerModule.addCabinetsFirst')}</div></div>}
      </div>

{tab === 'drawings' && (
  <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
    <DrawingsTab cabinets={cabinets} walls={walls} elements={elements} room={room} countertopThickness={countertopThickness}
      projectName={projectName} customer={proposalSettings?.customer || projectClient} revision={lock?.revisionNumber} />
  </div>
)}

{tab === 'proposal' && (
  <ProposalTab
    cabinets={cabinets}
    placedItems={placedModels}
    countertopMat={countertopMat}
    materialsMap={textureMap}
    drawerSystemsCatalog={availableDrawerSystems}
    backsplashLm={backsplashLm}
    backsplashHeight={backsplashHeight}
    skirting={skirtingByMaterial}
    skirtingHeight={skirtingHeight}
    projectName={projectName}
    initialSettings={proposalSettings}
    onSettingsChange={setProposalSettings}
    sheetUsage={sheetUsage}
    clientInfo={projectClient}
  />
)}

{tab === 'contract' && (
  <ContractTab
    cabinets={cabinets}
    projectName={projectName}
    countertopId={countertopMat?.id}
    grandTotal={grandTotal}
    customer={proposalSettings?.customer || projectClient || undefined}
  />
)}

      <OnboardingTour moduleKey="configurator" steps={configuratorSteps(t, setTab, ensureConfiguratorSetup)} />
    </div>
  )
}

const s = {
  page:        { height: '100vh', display: 'flex', flexDirection: 'column', fontFamily: "'Inter', sans-serif", background: LIGHT, overflow: 'hidden', position: 'relative' },
  // minHeight (not a fixed height) + flexWrap lets this row grow onto a second
  // line instead of silently overflowing past the viewport edge — with
  // baseHeight/skirting/share/save all showing at once this row can get wider
  // than a laptop screen, and page's overflow:hidden would otherwise clip
  // whatever doesn't fit with no visual sign anything is missing.
  topBar:      { minHeight: 56, background: DARK, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px', flexShrink: 0, gap: 16 },
  topLeft:     { display: 'flex', alignItems: 'center', gap: 10, minWidth: 200 },
  projectName: { color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 },
  nameInput:   { background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, color: '#fff', padding: '4px 8px', fontSize: 14, fontWeight: 700, outline: 'none' },
  cabCount:    { color: '#666', fontSize: 12 },
  tabs:        { display: 'flex', flexWrap: 'wrap', gap: 4 },
  tab:         { padding: '7px 14px', background: 'transparent', border: 'none', color: '#888', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 500 },
  tabActive:   { background: ACCENT, color: '#fff', fontWeight: 700 },
  topRight:    { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 200, justifyContent: 'flex-end' },
  saveBtn:     { padding: '7px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' },
  moreMenu:    { position: 'absolute', top: 'calc(100% + 6px)', insetInlineEnd: 0, zIndex: 51, background: '#fff', borderRadius: 8, boxShadow: '0 6px 24px rgba(0,0,0,0.18)', padding: 6, minWidth: 190, display: 'flex', flexDirection: 'column' },
  moreItem:    { textAlign: 'start', padding: '9px 12px', background: 'transparent', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: DARK, whiteSpace: 'nowrap' },
  workspace:   { flex: 1, display: 'flex', overflow: 'hidden' },
  leftPanel:   { width: 180, background: '#fff', borderRight: '1px solid #E0DAD4', overflowY: 'auto', flexShrink: 0, padding: 12 },
  rightPanel:  { width: 280, background: '#fff', borderLeft: '1px solid #E0DAD4', overflowY: 'auto', flexShrink: 0, padding: 12 },
  canvasWrap:  { flex: 1, overflow: 'hidden', background: '#E8E4DF', display: 'flex', padding: 16 },
  panelSection:{ marginBottom: 20 },
  panelLabel:  { fontSize: 10, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 },
  dimLabel:    { fontSize: 12, color: '#555', display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 },
  dimInput:    { padding: '5px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box' },
  elementItem: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', border: '1.5px solid #E0DAD4', borderRadius: 8, cursor: 'pointer', marginBottom: 5, transition: 'border-color 0.15s', background: '#FAFAFA' },
  elementLabel:{ fontSize: 11, fontWeight: 600, color: DARK },
  elementSize: { fontSize: 10, color: '#999' },
  toggle:      { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#555', marginBottom: 6, cursor: 'pointer' },
  propTitle:   { fontSize: 14, fontWeight: 700, color: DARK, marginBottom: 14 },
  propSection: { fontSize: 10, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8, marginTop: 14, borderTop: '1px solid #F0EBE5', paddingTop: 10 },
  propLabel:   { fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 },
  propInput:   { width: '100%', padding: '7px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 12, outline: 'none', boxSizing: 'border-box', color: DARK },
  propSelect:  { width: '100%', padding: '7px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 12, outline: 'none', color: DARK, background: '#fff' },
  deleteBtn:   { width: '100%', padding: '8px', background: '#FEF2F2', color: '#E74C3C', border: '1.5px solid #FECACA', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600, marginTop: 4 },
  emptyProp:   { color: '#bbb', fontSize: 12, textAlign: 'center', paddingTop: 40, lineHeight: 1.6 },
  emptyState:  { textAlign: 'center', paddingTop: 80, color: '#bbb' },
  erpBtn:      { padding: '10px 20px', background: '#2AC87A', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: 13 },
  toast:       { color: '#fff', padding: '10px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 16 },
}
// cache bust Mon Jun 29 00:25:35 PDT 2026
// bust Mon Jun 29 01:12:04 PDT 2026
// bust Mon Jun 29 03:56:01 PDT 2026
