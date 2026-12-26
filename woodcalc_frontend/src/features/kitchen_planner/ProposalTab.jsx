import React, { useState, useMemo, useEffect } from 'react'
import { useCompanyStandards, useProductionPricing, useCompanyBranding } from '../../api/companySettings'
import { ASSEMBLY_CATEGORIES, normalizeProductionPricing } from './productionPricing'
import { useTranslation } from '../../i18n/LanguageContext'
import { getRole } from '../../api/auth'
import { DEFAULT_PRICES, proposalMaterialName, defaultProposalExtras, computeProposalTotals } from './pricingEngine'

// Kept for existing importers (tests, KitchenPlannerModule); new code imports pricingEngine.js.
export { DEFAULT_PRICES, proposalMaterialName, defaultProposalExtras, computeProposalTotals } from './pricingEngine'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const NO_PLACED = []

const USD_RATE = 0.71  // 1 USD = x JD (editable)

function SectionTitle({ children }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, color: '#999', textTransform: 'uppercase',
      letterSpacing: '0.08em', marginBottom: 10, marginTop: 20, paddingBottom: 6,
      borderBottom: '1px solid #F0EBE5' }}>
      {children}
    </div>
  )
}

// ─── Editable price row ────────────────────────────────────────────────────
function PriceRow({ label, value, onChange, unit = 'JD' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '5px 0', borderBottom: '1px solid #F7F4F0' }}>
      <span style={{ fontSize: 11, color: '#555' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <input type="number" value={value} step="0.01" min="0"
          onChange={e => onChange(parseFloat(e.target.value) || 0)}
          style={{ width: 64, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
            fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
        <span style={{ fontSize: 10, color: '#aaa', minWidth: 24 }}>{unit}</span>
      </div>
    </div>
  )
}

function NumInput({ value, onChange, width = 56, step = '0.01' }) {
  return (
    <input type="number" value={value} step={step} min="0"
      onChange={e => onChange(parseFloat(e.target.value) || 0)}
      style={{ width, padding: '3px 5px', border: '1.5px solid #E0DAD4', borderRadius: 5,
        fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
  )
}

// One-line breakdowns under a Summary row: boards per size x rate, and
// cabinets per assembly category x rate. Shared by the tab and the PDF/Excel.
function cuttingLines(cutting, t, fmt) {
  return cutting.bySize.map(s => {
    const size = `${s.board.width}×${s.board.height}`
    const actual = s.materials.some(m => m.source === 'cutting_job')
    const line = t(s.fromTable ? 'proposalTab.cuttingSizeLine' : 'proposalTab.cuttingSizeLineM2', { boards: s.boards, size, rate: fmt(s.rate) })
    return { text: actual ? `${line} · ${t('proposalTab.fromCuttingJob')}` : line, cost: s.cost,
      detail: s.materials.map(m => `${m.label} (${m.boards})`).join(', ') }
  })
}

// ─── Extra line item ───────────────────────────────────────────────────────
function ExtraItem({ item, onChange, onDelete }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
      <input value={item.label} onChange={e => onChange({ ...item, label: e.target.value })}
        placeholder={t('proposalTab.descriptionPlaceholder')}
        style={{ flex: 1, padding: '5px 7px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, outline: 'none', color: DARK }} />
      <input type="number" value={item.qty} min="0" step="0.1"
        onChange={e => onChange({ ...item, qty: parseFloat(e.target.value) || 0 })}
        style={{ width: 50, padding: '5px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
      <input type="number" value={item.unitPrice} min="0" step="0.01"
        onChange={e => onChange({ ...item, unitPrice: parseFloat(e.target.value) || 0 })}
        style={{ width: 64, padding: '5px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
          fontSize: 11, textAlign: 'right', outline: 'none', color: DARK }} />
      <span style={{ fontSize: 10, color: '#aaa' }}>JD</span>
      <button onClick={onDelete}
        style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#E74C3C',
          borderRadius: 5, cursor: 'pointer', padding: '3px 7px', fontSize: 12, fontWeight: 700 }}>×</button>
    </div>
  )
}

// ─── Main component ────────────────────────────────────────────────────────
export default function ProposalTab({ cabinets, countertopMat, materialsMap = {}, drawerSystemsCatalog = [], backsplashLm = 0, backsplashHeight = 0, skirting = {}, skirtingHeight = 0, projectName, initialSettings = null, onSettingsChange, sheetUsage = [], clientInfo = null, placedItems = NO_PLACED }) {
  const { t, language } = useTranslation()
  const dir = language === 'ar' ? 'rtl' : 'ltr'
  const locale = language === 'ar' ? 'ar' : 'en-GB'
  // Seeded from the project's own saved data (initialSettings, restored via the
  // project's normal Save/Load) when this project already has proposal settings
  // saved; otherwise falls back to hardcoded defaults for a brand-new proposal.
  const [prices, setPrices]           = useState(() => ({ ...DEFAULT_PRICES, ...(initialSettings?.prices || {}) }))
  const [margin, setMargin]           = useState(initialSettings?.margin ?? 30)
  const [usdRate, setUsdRate]         = useState(initialSettings?.usdRate ?? USD_RATE)
  const [discount, setDiscount]       = useState(() => ({ type: 'percent', value: 0, ...(initialSettings?.discount || {}) }))
  // id 1 was previously a hardcoded "Countertop (installed)" placeholder row
  // (flat qty 3 x 85) -- the countertop is now its own computed line below,
  // priced off the real design and the selected material's catalog rate, so
  // that stale placeholder is dropped from both fresh and previously-saved
  // proposals (addExtra always mints ids via Date.now(), never 1).
  const [extras, setExtras]           = useState((initialSettings?.extras || defaultProposalExtras(t, cabinets.length)).filter(e => e.id !== 1))
  const [customer, setCustomer]       = useState(initialSettings?.customer || { name: '', phone: '', address: '', notes: '' })
  useEffect(() => {
    if (!clientInfo) return
    setCustomer(c => {
      const next = { ...c }
      let changed = false
      for (const key of ['name', 'phone', 'address']) {
        if (!(c[key] || '').trim() && clientInfo[key]) { next[key] = clientInfo[key]; changed = true }
      }
      return changed ? next : c
    })
  }, [clientInfo])
  const [expandedCab, setExpandedCab] = useState(null)
  const [showPrices, setShowPrices]   = useState(false)
  const [showProduction, setShowProduction] = useState(false)
  const [currency, setCurrency]       = useState('JD')

  // Push every settings change up to the parent, which includes it in the
  // project's normal planner_data payload -- so the top toolbar's own Save
  // button persists these overrides like it does cabinets/room/etc., instead
  // of them living only in this component's state and resetting on reload.
  useEffect(() => {
    if (onSettingsChange) onSettingsChange({ prices, margin, usdRate, extras, customer, discount })
  }, [prices, margin, usdRate, extras, customer, discount])

  const companyStandards = useCompanyStandards()
  const branding = useCompanyBranding()
  const brandName = branding.profile?.name || ''
  // Cutting/assembly/overhead rates are company settings shared by every
  // proposal -- edited here, saved to the company (not to this room).
  const { pricing: productionRaw, update: updateProductionRaw, saving: productionSaving, error: productionError } = useProductionPricing()
  const production = normalizeProductionPricing(productionRaw)
  // Company-wide rates: only the owner or an admin may change them (the server
  // refuses anyone else), so they are read-only here for other roles.
  const canEditProduction = ['owner', 'admin'].includes(getRole())
  const updateProduction = (patch) => { if (canEditProduction) updateProductionRaw({ ...production, ...patch }) }
  const updateBoardRate = (i, patch) => updateProduction({ board_rates: production.board_rates.map((r, j) => j === i ? { ...r, ...patch } : r) })
  const updatePrice = (key, val) => setPrices(p => ({ ...p, [key]: val }))
  const updateExtra = (id, data) => setExtras(p => p.map(e => e.id === id ? data : e))
  const deleteExtra = (id) => setExtras(p => p.filter(e => e.id !== id))
  const addExtra = () => setExtras(p => [...p, { id: Date.now(), label: '', qty: 1, unitPrice: 0 }])

  const {
    pricedCabinets, backsplashM2, backsplashPricePerM2, backsplashCost,
    countertopLm, countertopPricePerLm, countertopCost,
    skirtingLm, skirtingCost,
    cutting, assembly, unallocatedCutting, cabinetsSubtotal, extrasSubtotal, itemLines, itemsSubtotal, costSubtotal, overheadPct, overheadAmount,
    marginAmount, afterMargin, discountType, discountValue, discountAmount, afterDiscount, vatAmount, grandTotal,
  } = useMemo(() => computeProposalTotals({
    cabinets, prices, margin, extras, materialsMap, drawerSystemsCatalog, countertopMat, backsplashLm, backsplashHeight, skirting, skirtingHeight, t,
    production: productionRaw, sheetUsage, discount, placedItems,
  }), [cabinets, prices, margin, extras, materialsMap, drawerSystemsCatalog, countertopMat, backsplashLm, backsplashHeight, skirting, skirtingHeight, t, companyStandards, productionRaw, sheetUsage, discount, placedItems])
  const discountLabel = discountType === 'percent' ? t('proposalTab.discountPercent', { pct: discountValue }) : t('proposalTab.discount')
  const grandTotalUSD    = grandTotal / usdRate


  const fmt = (n) => n.toFixed(2)
  const fmtC = (n) => currency === 'JD' ? `${fmt(n)} JD` : `$${fmt(n / usdRate)}`

  return (
    <div dir={dir} className="m-split" style={{ flex: 1, display: 'flex', overflow: 'hidden', background: '#F7F4F0' }}>

      {/* ── LEFT: Settings ── */}
      <div className="m-split-side" style={{ width: 260, background: '#fff', borderInlineEnd: '1px solid #E0DAD4',
        overflowY: 'auto', flexShrink: 0, padding: 16 }}>

        <div style={{ fontSize: 13, fontWeight: 700, color: DARK, marginBottom: 4 }}>{t('proposalTab.pricingSettings')}</div>
        <div style={{ fontSize: 11, color: '#999', marginBottom: 12 }}>{t('proposalTab.allPricesInJd')}</div>

        <button onClick={() => setShowPrices(p => !p)}
          style={{ width: '100%', padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 600, color: '#555',
            marginBottom: 10, textAlign: 'start' }}>
          {showPrices ? '▾' : '▸'} {t('proposalTab.materialHardwarePrices')}
        </button>

        {showPrices && <>
          <SectionTitle>{t('proposalTab.boardPerM2')}</SectionTitle>
          <PriceRow label={t('proposalTab.particleboard18')} value={prices.sheet18_m2}     onChange={v => updatePrice('sheet18_m2', v)} />
          <PriceRow label={t('proposalTab.plywood18')}        value={prices.sheet18_ply_m2} onChange={v => updatePrice('sheet18_ply_m2', v)} />
          <PriceRow label={t('proposalTab.mdf18')}            value={prices.sheet18_mdf_m2} onChange={v => updatePrice('sheet18_mdf_m2', v)} />
          <PriceRow label={t('proposalTab.hdf8')}             value={prices.hdf8_m2}        onChange={v => updatePrice('hdf8_m2', v)} />
          <PriceRow label={t('proposalTab.glassM2')}          value={prices.glass_m2 ?? DEFAULT_PRICES.glass_m2} onChange={v => updatePrice('glass_m2', v)} />
          <PriceRow label={t('proposalTab.glassDoorM2')}      value={prices.glass_door_m2 ?? DEFAULT_PRICES.glass_door_m2} onChange={v => updatePrice('glass_door_m2', v)} />
          <PriceRow label={t('proposalTab.board12')}          value={prices.board12_m2}     onChange={v => updatePrice('board12_m2', v)} />
          <PriceRow label={t('proposalTab.worktopFallback')}  value={prices.worktop_m2}     onChange={v => updatePrice('worktop_m2', v)} />
          <PriceRow label={t('proposalTab.countertopLmFallback')} value={prices.countertop_lm} onChange={v => updatePrice('countertop_lm', v)} unit="JD/m" />
          <SectionTitle>{t('proposalTab.finishingPerM')}</SectionTitle>
          <PriceRow label={t('proposalTab.edgeBanding')}        value={prices.edge_banding_m} onChange={v => updatePrice('edge_banding_m', v)} />
          <PriceRow label={t('proposalTab.ledStrip')}           value={prices.led_strip_m ?? DEFAULT_PRICES.led_strip_m} onChange={v => updatePrice('led_strip_m', v)} />
          <PriceRow label={t('proposalTab.skirtingPvcM')}       value={prices.skirting_pvc_m ?? DEFAULT_PRICES.skirting_pvc_m} onChange={v => updatePrice('skirting_pvc_m', v)} />
          <SectionTitle>{t('proposalTab.hardwarePerPc')}</SectionTitle>
          <PriceRow label={t('proposalTab.blumHinge')}          value={prices.hinge_pc}       onChange={v => updatePrice('hinge_pc', v)} />
          <PriceRow label={t('proposalTab.adjustableLeg')}      value={prices.leg_pc}         onChange={v => updatePrice('leg_pc', v)} />
          <PriceRow label={t('proposalTab.hangingRailM')} value={prices.hanging_rail_m ?? DEFAULT_PRICES.hanging_rail_m} onChange={v => updatePrice('hanging_rail_m', v)} />
          <PriceRow label={t('proposalTab.hangingBracketPc')} value={prices.hanging_bracket_pc ?? DEFAULT_PRICES.hanging_bracket_pc} onChange={v => updatePrice('hanging_bracket_pc', v)} />
          <PriceRow label={t('proposalTab.confirmat')}          value={prices.confirmat_pc}   onChange={v => updatePrice('confirmat_pc', v)} />
          <PriceRow label={t('proposalTab.dowel')}              value={prices.dowel_pc}       onChange={v => updatePrice('dowel_pc', v)} />
          <PriceRow label={t('proposalTab.handle')}             value={prices.handle_pc}      onChange={v => updatePrice('handle_pc', v)} />
          <PriceRow label={t('proposalTab.softCloseTipOn')}     value={prices.soft_close_pc}  onChange={v => updatePrice('soft_close_pc', v)} />
          <PriceRow label={t('proposalTab.ventGrille')}         value={prices.vent_grille_pc ?? DEFAULT_PRICES.vent_grille_pc} onChange={v => updatePrice('vent_grille_pc', v)} />
          <PriceRow label={t('proposalTab.skirtingElbowPc')}    value={prices.skirting_elbow_pc ?? DEFAULT_PRICES.skirting_elbow_pc} onChange={v => updatePrice('skirting_elbow_pc', v)} />
          <PriceRow label={t('proposalTab.drawerRunnerFallback')} value={prices.drawer_runner_pc} onChange={v => updatePrice('drawer_runner_pc', v)} />
        </>}

        <button onClick={() => setShowProduction(p => !p)}
          style={{ width: '100%', padding: '7px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 600, color: '#555',
            marginBottom: 10, textAlign: 'start' }}>
          {showProduction ? '▾' : '▸'} {t('proposalTab.productionServices')}
        </button>

        {showProduction && <>
          <div style={{ fontSize: 10, color: productionError ? '#E74C3C' : '#999', marginBottom: 4 }}>
            {productionError ? t('proposalTab.settingsSaveFailed', { error: productionError })
              : productionSaving ? t('proposalTab.savingSettings')
              : canEditProduction ? t('proposalTab.productionSettingsNote') : t('proposalTab.productionSettingsAdminOnly')}
          </div>
          <fieldset disabled={!canEditProduction} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <SectionTitle>{t('proposalTab.cuttingBandingPerBoard')}</SectionTitle>
          <div style={{ display: 'flex', gap: 4, fontSize: 10, color: '#aaa', marginBottom: 4 }}>
            <span style={{ flex: 1 }}>{t('proposalTab.boardSizeMm')}</span>
            <span style={{ width: 70, textAlign: 'end' }}>{t('proposalTab.ratePerBoard')}</span>
            <span style={{ width: 22 }} />
          </div>
          {production.board_rates.map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 5 }}>
              <NumInput value={r.width} width={48} step="1" onChange={v => updateBoardRate(i, { width: v })} />
              <span style={{ fontSize: 10, color: '#aaa' }}>×</span>
              <NumInput value={r.height} width={48} step="1" onChange={v => updateBoardRate(i, { height: v })} />
              <span style={{ flex: 1 }} />
              <NumInput value={r.rate} width={50} onChange={v => updateBoardRate(i, { rate: v })} />
              <button onClick={() => updateProduction({ board_rates: production.board_rates.filter((_, j) => j !== i) })}
                style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#E74C3C',
                  borderRadius: 5, cursor: 'pointer', padding: '2px 6px', fontSize: 11, fontWeight: 700 }}>×</button>
            </div>
          ))}
          <button onClick={() => updateProduction({ board_rates: [...production.board_rates, { width: 0, height: 0, rate: 0 }] })}
            style={{ marginBottom: 6, padding: '4px 10px', background: '#F7F4F0', border: '1.5px solid #E0DAD4',
              borderRadius: 6, cursor: 'pointer', fontSize: 10, fontWeight: 600, color: '#666' }}>
            {t('proposalTab.addBoardSize')}
          </button>
          <PriceRow label={t('proposalTab.fallbackRateM2')} value={production.fallback_rate_m2} onChange={v => updateProduction({ fallback_rate_m2: v })} unit="JD/m²" />
          <PriceRow label={t('proposalTab.wastePercent')}   value={production.waste_pct}        onChange={v => updateProduction({ waste_pct: v })} unit="%" />
          <SectionTitle>{t('proposalTab.assemblyPerCabinet')}</SectionTitle>
          <PriceRow label={t('proposalTab.assemblyRate')} value={production.assembly_cab} onChange={v => updateProduction({ assembly_cab: v })} />
          {ASSEMBLY_CATEGORIES.map(c => (
            <PriceRow key={c} label={t('proposalTab.multiplierFor', { category: t(`proposalTab.assemblyCat_${c}`) })}
              value={production.category_multipliers[c]} unit="×"
              onChange={v => updateProduction({ category_multipliers: { ...production.category_multipliers, [c]: v } })} />
          ))}
          <SectionTitle>{t('proposalTab.overheadSection')}</SectionTitle>
          <PriceRow label={t('proposalTab.overheadPercentLabel')} value={production.overhead_pct} onChange={v => updateProduction({ overhead_pct: v })} unit="%" />
          <SectionTitle>{t('unitPanels.cncSection')}</SectionTitle>
          <PriceRow label={t('unitPanels.cncRateHour')} value={production.cnc_rate_hour} onChange={v => updateProduction({ cnc_rate_hour: v })} unit="JD/h" />
          <PriceRow label={t('unitPanels.cncCutFeed')} value={production.cnc_cut_feed_m_min} onChange={v => updateProduction({ cnc_cut_feed_m_min: v })} unit="m/min" />
          <PriceRow label={t('unitPanels.cncGrooveFeed')} value={production.cnc_groove_feed_m_min} onChange={v => updateProduction({ cnc_groove_feed_m_min: v })} unit="m/min" />
          </fieldset>
        </>}

        <button onClick={() => window.open('/catalog', '_blank')}
          style={{ width: '100%', padding: '9px', background: '#fff', border: `1.5px solid ${ACCENT}`,
            borderRadius: 7, cursor: 'pointer', fontSize: 11, fontWeight: 700, color: ACCENT,
            marginTop: 4, marginBottom: 16, textAlign: 'center' }}>
          {t('proposalTab.manageDrawerSystems')}
        </button>

        <SectionTitle>{t('proposalTab.marginCurrency')}</SectionTitle>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.margin')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={margin} min={0} max={100} step={1}
              onChange={e => setMargin(parseFloat(e.target.value) || 0)}
              style={{ width: 52, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            <span style={{ fontSize: 10, color: '#aaa' }}>%</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.discount')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={discount.value} min={0} step={discount.type === 'percent' ? 1 : 5}
              onChange={e => setDiscount(d => ({ ...d, value: Math.max(0, parseFloat(e.target.value) || 0) }))}
              style={{ width: 52, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            {['percent', 'amount'].map(k => (
              <button key={k} onClick={() => setDiscount(d => ({ ...d, type: k }))}
                style={{ padding: '2px 5px', fontSize: 10, fontWeight: 700, borderRadius: 4, cursor: 'pointer',
                  border: `1.5px solid ${discount.type === k ? ACCENT : '#E0DAD4'}`,
                  background: discount.type === k ? ACCENT + '15' : '#fff', color: discount.type === k ? ACCENT : '#888' }}>
                {k === 'percent' ? '%' : 'JD'}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: '#555' }}>{t('proposalTab.oneUsdEquals')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="number" value={usdRate} min={0.01} step={0.001}
              onChange={e => setUsdRate(parseFloat(e.target.value) || 0.71)}
              style={{ width: 64, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 5,
                fontSize: 11, textAlign: 'right', outline: 'none' }} />
            <span style={{ fontSize: 10, color: '#aaa' }}>JD</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
          {['JD', 'USD'].map(c => (
            <button key={c} onClick={() => setCurrency(c)}
              style={{ flex: 1, padding: '6px', border: `1.5px solid ${currency === c ? ACCENT : '#E0DAD4'}`,
                borderRadius: 6, background: currency === c ? ACCENT+'18' : '#fff',
                color: currency === c ? ACCENT : '#666', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              {c}
            </button>
          ))}
        </div>

        <SectionTitle>{t('proposalTab.customerInfo')}</SectionTitle>
        {[['name', t('proposalTab.name')], ['phone', t('proposalTab.phone')], ['address', t('proposalTab.address')]].map(([key, label]) => (
          <div key={key} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10, color: '#888', marginBottom: 3 }}>{label}</div>
            <input value={customer[key]} onChange={e => setCustomer(c => ({ ...c, [key]: e.target.value }))}
              style={{ width: '100%', padding: '6px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6,
                fontSize: 11, outline: 'none', boxSizing: 'border-box', color: DARK }} />
          </div>
        ))}
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: '#888', marginBottom: 3 }}>{t('proposalTab.notes')}</div>
          <textarea value={customer.notes} onChange={e => setCustomer(c => ({ ...c, notes: e.target.value }))}
            rows={3}
            style={{ width: '100%', padding: '6px 8px', border: '1.5px solid #E0DAD4', borderRadius: 6,
              fontSize: 11, outline: 'none', boxSizing: 'border-box', color: DARK, resize: 'vertical', fontFamily: 'inherit' }} />
        </div>
      </div>

      {/* ── CENTER: Proposal ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        <div style={{ maxWidth: 800, margin: '0 auto' }}>

          {/* Header */}
          <div style={{ background: '#fff', borderRadius: 14, padding: 24, marginBottom: 16,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              {branding.logoUrl ? (
                <img src={branding.logoUrl} alt="" style={{ maxHeight: 56, maxWidth: 200, objectFit: 'contain', display: 'block', marginBottom: 10 }} />
              ) : brandName ? (
                <div style={{ fontSize: 14, fontWeight: 800, color: ACCENT, marginBottom: 6 }}>{brandName}</div>
              ) : null}
              <div style={{ fontSize: 22, fontWeight: 800, color: DARK }}>{projectName}</div>
              <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
                {t('proposalTab.proposal')} · {new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              {countertopMat && (
                <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                  {t('proposalTab.countertop')} <strong style={{ color: DARK }}>{countertopMat.brand} {countertopMat.name}</strong>
                </div>
              )}
            </div>
            {customer.name && (
              <div style={{ textAlign: 'end' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: DARK }}>{customer.name}</div>
                {customer.phone && <div style={{ fontSize: 11, color: '#888' }}>{customer.phone}</div>}
                {customer.address && <div style={{ fontSize: 11, color: '#888' }}>{customer.address}</div>}
              </div>
            )}
          </div>

          {/* Cabinets table */}
          {!cabinets.length ? (
            <div style={{ background: '#fff', borderRadius: 12, padding: 40, textAlign: 'center', color: '#bbb' }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>🗄</div>
              <div style={{ fontWeight: 600 }}>{t('proposalTab.noCabinetsAdded')}</div>
            </div>
          ) : (
            <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden',
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5',
                fontWeight: 700, fontSize: 13, color: DARK, display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('proposalTab.cabinetsHeader', { count: cabinets.length })}</span>
                <span style={{ color: ACCENT }}>{fmtC(cabinetsSubtotal)}</span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#FAFAFA' }}>
                    {[t('proposalTab.colNum'), t('proposalTab.colCabinet'), t('proposalTab.colDimensions'), t('proposalTab.colMaterial'), t('proposalTab.colCost'), ''].map((h, hi) => (
                      <th key={hi} style={{ padding: '8px 12px', textAlign: 'start',
                        fontSize: 10, fontWeight: 600, color: '#999' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pricedCabinets.map((cab) => (
                    <React.Fragment key={cab.id}>
                      <tr style={{ borderBottom: '1px solid #F7F4F0',
                        background: expandedCab === cab.id ? '#FDFAF6' : '#fff' }}>
                        <td style={{ padding: '10px 12px', fontSize: 11, color: '#bbb', fontWeight: 600 }}>
                          {String(cab.num).padStart(2,'0')}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 700, color: DARK }}>
                          {cab.label}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 11, color: '#666', fontFamily: 'monospace' }}>
                          {cab.width}×{cab.height}×{cab.depth}
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 11 }}>{proposalMaterialName(cab)}</td>
                        <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 700, color: DARK }}>
                          {fmtC(cab.pricing.total)}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <button onClick={() => setExpandedCab(expandedCab === cab.id ? null : cab.id)}
                            style={{ fontSize: 10, color: ACCENT, background: 'none', border: 'none',
                              cursor: 'pointer', fontWeight: 600 }}>
                            {expandedCab === cab.id ? t('proposalTab.hideDetail') : t('proposalTab.showDetail')}
                          </button>
                        </td>
                      </tr>
                      {expandedCab === cab.id && (
                        <tr>
                          <td colSpan={6} style={{ padding: '0 12px 12px 32px', background: '#FDFAF6' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
                              <thead>
                                <tr>
                                  {[t('proposalTab.colItem'), t('proposalTab.colQty'), t('proposalTab.colUnitPrice'), t('proposalTab.colCost')].map((h, hi) => (
                                    <th key={hi} style={{ padding: '4px 8px', textAlign: 'start',
                                      color: '#aaa', fontWeight: 600, borderBottom: '1px solid #F0EBE5' }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {cab.pricing.breakdown.map((row, ri) => (
                                  <tr key={ri}>
                                    <td style={{ padding: '3px 8px', color: '#555' }}>{row.label}</td>
                                    <td style={{ padding: '3px 8px', color: '#777', fontFamily: 'monospace' }}>{row.qty}</td>
                                    <td style={{ padding: '3px 8px', color: '#777' }}>{fmt(row.unit)} JD</td>
                                    <td style={{ padding: '3px 8px', fontWeight: 600, color: DARK }}>{fmt(row.cost)} JD</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 10 }}>
                              <span>{t('proposalTab.materialLabel')} <strong>{fmt(cab.pricing.materialCost)} JD</strong></span>
                              <span>{t('proposalTab.hardwareLabel')} <strong>{fmt(cab.pricing.hardwareCost)} JD</strong></span>
                              {cab.pricing.productionCost > 0 && <span>{t('proposalTab.productionLabel')} <strong>{fmt(cab.pricing.productionCost)} JD</strong></span>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {itemLines.length > 0 && (
            <div data-proposal-items style={{ background: '#fff', borderRadius: 12, padding: 16,
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 12,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('proposalTab.placedItems')}</span>
                <span style={{ color: ACCENT }}>{fmtC(itemsSubtotal)}</span>
              </div>
              {itemLines.map(l => (
                <div key={l.key} data-proposal-item={l.modelId ?? l.name} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid #F7F4F0', fontSize: 12 }}>
                  <span style={{ flex: 1 }}>{[l.brand, l.name].filter(Boolean).join(' ')}<span style={{ color: '#999', fontSize: 10 }}> {l.size} mm</span></span>
                  <span style={{ color: '#666' }}>{l.qty} × {fmtC(l.unitPrice)}</span>
                  <span style={{ fontWeight: 700, minWidth: 80, textAlign: 'end' }}>{fmtC(l.total)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Extra line items */}
          <div style={{ background: '#fff', borderRadius: 12, padding: 16,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 12,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('proposalTab.additionalItems')}</span>
              <span style={{ color: ACCENT }}>{fmtC(extrasSubtotal)}</span>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: '#aaa', flex: 1 }}>{t('proposalTab.description')}</span>
              <span style={{ fontSize: 10, color: '#aaa', width: 50 }}>{t('proposalTab.colQty')}</span>
              <span style={{ fontSize: 10, color: '#aaa', width: 64 }}>{t('proposalTab.unitJd')}</span>
              <span style={{ width: 56 }} />
            </div>
            {extras.map(item => (
              <ExtraItem key={item.id} item={item}
                onChange={data => updateExtra(item.id, data)}
                onDelete={() => deleteExtra(item.id)} />
            ))}
            <button onClick={addExtra}
              style={{ marginTop: 6, padding: '6px 12px', background: '#F7F4F0',
                border: '1.5px solid #E0DAD4', borderRadius: 6, cursor: 'pointer',
                fontSize: 11, fontWeight: 600, color: '#666' }}>
              {t('proposalTab.addItem')}
            </button>
          </div>

          {/* Totals */}
          <div style={{ background: '#fff', borderRadius: 12, padding: 20,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: DARK, marginBottom: 14 }}>{t('proposalTab.summary')}</div>
            {[
              [t('proposalTab.cabinetsSubtotal'),  cabinetsSubtotal],
              ...(unallocatedCutting > 0 ? [[t('proposalTab.cuttingRow', { boards: cutting.boards }), unallocatedCutting, cuttingLines(cutting, t, fmt)]] : []),
              ...(countertopLm > 0 ? [[t('proposalTab.countertopRow', { m: countertopLm.toFixed(2), rate: (countertopCost / countertopLm).toFixed(2) }), countertopCost]] : []),
              ...(backsplashCost > 0 ? [[t('proposalTab.backsplashRow', { m: backsplashLm.toFixed(2) }), backsplashCost]] : []),
              ...(skirtingCost > 0 ? [[t('proposalTab.skirtingRow', { m: skirtingLm.toFixed(2) }), skirtingCost]] : []),
              ...(itemLines.length ? [[t('proposalTab.placedItemsRow'), itemsSubtotal]] : []),
              [t('proposalTab.additionalItemsRow'),   extrasSubtotal],
              [t('proposalTab.costSubtotal'),      costSubtotal],
              ...(overheadPct > 0 ? [[t('proposalTab.overheadRow', { pct: overheadPct }), overheadAmount]] : []),
              [t('proposalTab.marginPercent', { margin }), marginAmount],
              [t('proposalTab.subtotalAfterMargin'), afterMargin],
              ...(discountAmount > 0 ? [[discountLabel, -discountAmount], [t('proposalTab.subtotalAfterDiscount'), afterDiscount]] : []),
              [t('proposalTab.vat16'),          vatAmount],
            ].map(([label, val, lines]) => (
              <div key={label} style={{ padding: '6px 0', borderBottom: '1px solid #F7F4F0', fontSize: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#666' }}>{label}</span>
                  <span style={{ color: DARK, fontWeight: 600 }}>{fmtC(val)}</span>
                </div>
                {lines?.map((l, li) => (
                  <div key={li} title={l.detail || undefined}
                    style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#999', paddingInlineStart: 12, marginTop: 3 }}>
                    <span>{l.text}</span>
                    <span>{fmtC(l.cost)}</span>
                  </div>
                ))}
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              marginTop: 12, padding: '14px 16px', background: ACCENT+'12',
              borderRadius: 10, border: `2px solid ${ACCENT}33` }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: DARK }}>{t('proposalTab.grandTotal')}</span>
              <div style={{ textAlign: 'end' }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: ACCENT }}>{fmt(grandTotal)} JD</div>
                <div style={{ fontSize: 12, color: '#888' }}>${fmt(grandTotalUSD)} USD</div>
              </div>
            </div>
            {customer.notes && (
              <div style={{ marginTop: 12, padding: '10px 12px', background: '#F7F4F0',
                borderRadius: 8, fontSize: 11, color: '#666', fontStyle: 'italic' }}>
                {t('proposalTab.noteLabel', { notes: customer.notes })}
              </div>
            )}
          </div>

          {/* Export buttons */}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={() => exportPDF({ projectName, customer, pricedCabinets, extras, itemLines, itemsSubtotal,
              cabinetsSubtotal, extrasSubtotal, costSubtotal, marginAmount, margin,
              countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm, skirtingCost, cutting, assembly, unallocatedCutting, overheadPct, overheadAmount,
              afterMargin, discountAmount, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, countertopMat, t, dir, locale, logoUrl: branding.logoUrl, brandName })}
              style={{ flex: 1, padding: '12px', background: DARK, color: '#fff',
                border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
              {t('proposalTab.exportPdf')}
            </button>
            <button onClick={() => exportExcel({ projectName, customer, pricedCabinets, extras, itemLines, itemsSubtotal,
              cabinetsSubtotal, extrasSubtotal, costSubtotal, marginAmount, margin,
              countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm, skirtingCost, cutting, assembly, unallocatedCutting, overheadPct, overheadAmount,
              afterMargin, discountAmount, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, t, locale, brandName })}
              style={{ flex: 1, padding: '12px', background: '#2AC87A', color: '#fff',
                border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
              {t('proposalTab.exportExcel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── PDF Export ────────────────────────────────────────────────────────────
function exportPDF(data) {
  const { projectName, customer, pricedCabinets, extras, itemLines = [], itemsSubtotal = 0,
    cabinetsSubtotal, extrasSubtotal, costSubtotal, margin, marginAmount,
    countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm = 0, skirtingCost = 0, cutting, assembly, unallocatedCutting = 0, overheadPct, overheadAmount,
    afterMargin, discountAmount = 0, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, countertopMat, t, dir, locale, logoUrl, brandName } = data

  const fmt = n => Number(n).toFixed(2)
  const date = new Date().toLocaleDateString(locale || 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const tr = (key, vars) => t ? t(key, vars) : key

  const cabRows = pricedCabinets.map((c) => `
    <tr>
      <td>${String(c.num).padStart(2,'0')}</td>
      <td>${c.label}</td>
      <td style="font-family:monospace">${c.width}×${c.height}×${c.depth}mm</td>
      <td>${proposalMaterialName(c)}</td>
      <td>${c.doorStyle}</td>
      <td style="text-align:end;font-weight:700">${fmt(c.pricing.total)} JD</td>
    </tr>`).join('')

  const extraRows = extras.map(e => `
    <tr>
      <td colspan="4">${e.label}</td>
      <td style="text-align:end">${e.qty} × ${fmt(e.unitPrice)} JD</td>
      <td style="text-align:end;font-weight:700">${fmt(e.qty * e.unitPrice)} JD</td>
    </tr>`).join('')

  const itemRows = itemLines.map(l => `
    <tr>
      <td colspan="3">${[l.brand, l.name].filter(Boolean).join(' ')}</td>
      <td style="font-family:monospace">${l.size}mm</td>
      <td style="text-align:end">${l.qty} × ${fmt(l.unitPrice)} JD</td>
      <td style="text-align:end;font-weight:700">${fmt(l.total)} JD</td>
    </tr>`).join('')

  const html = `<!DOCTYPE html><html dir="${dir || 'ltr'}"><head><meta charset="UTF-8">
  <title>${tr('proposalPdf.title')} - ${projectName}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box }
    body { font-family: 'Inter', Arial, sans-serif; font-size: 12px; color: #1A1A1A; padding: 32px }
    h1 { font-size: 24px; font-weight: 800; margin-bottom: 4px }
    .sub { color: #888; font-size: 12px; margin-bottom: 24px }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px }
    th { background: #F7F4F0; padding: 8px 10px; text-align: start; font-size: 10px; color: #888; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em }
    td { padding: 8px 10px; border-bottom: 1px solid #F0EBE5; font-size: 12px }
    .section { font-size: 11px; font-weight: 700; color: #999; text-transform: uppercase; letter-spacing: 0.08em; margin: 20px 0 8px; padding-bottom: 6px; border-bottom: 2px solid #F0EBE5 }
    .total-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #F0EBE5 }
    .sub-row { display: flex; justify-content: space-between; padding: 2px 0 2px 12px; font-size: 10px; color: #999 }
    .grand { background: #FDF6EC; border-radius: 10px; padding: 16px 20px; margin-top: 12px; display: flex; justify-content: space-between; align-items: center; border: 2px solid #C8902A33 }
    .grand-label { font-size: 16px; font-weight: 800 }
    .grand-amount { font-size: 26px; font-weight: 800; color: #C8902A }
    .grand-usd { font-size: 12px; color: #888; margin-top: 2px }
    .customer { float: inline-end; text-align: end; font-size: 12px; line-height: 1.6 }
    .logo { color: #C8902A; font-weight: 800; font-size: 18px; margin-bottom: 2px }
    .logo-img { max-height: 64px; max-width: 220px; object-fit: contain; display: block; margin-bottom: 10px }
    @media print { body { padding: 16px } }
  </style></head><body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px">
    <div>
      ${logoUrl ? `<img class="logo-img" src="${logoUrl}" alt="" />` : `<div class="logo">${brandName || 'WoodCalc'}</div>`}
      <h1>${projectName}</h1>
      <div class="sub">${tr('proposalPdf.proposalDate', { date })}${countertopMat ? tr('proposalPdf.countertop', { brand: countertopMat.brand, name: countertopMat.name }) : ''}</div>
    </div>
    ${customer.name ? `<div class="customer"><strong>${customer.name}</strong><br>${customer.phone || ''}<br>${customer.address || ''}</div>` : ''}
  </div>

  <div class="section">${tr('proposalPdf.cabinets')}</div>
  <table>
    <thead><tr><th>${tr('proposalPdf.colNum')}</th><th>${tr('proposalPdf.colCabinet')}</th><th>${tr('proposalPdf.colDimensions')}</th><th>${tr('proposalPdf.colMaterial')}</th><th>${tr('proposalPdf.colDoorStyle')}</th><th style="text-align:end">${tr('proposalPdf.colPrice')}</th></tr></thead>
    <tbody>${cabRows}</tbody>
  </table>

  ${itemLines.length ? `<div class="section">${tr('proposalTab.placedItems')}</div>
  <table>
    <thead><tr><th colspan="4">${tr('proposalPdf.colDescription')}</th><th>${tr('proposalPdf.colQtyUnit')}</th><th style="text-align:end">${tr('proposalPdf.colTotal')}</th></tr></thead>
    <tbody>${itemRows}</tbody>
  </table>` : ''}

  <div class="section">${tr('proposalPdf.additionalItems')}</div>
  <table>
    <thead><tr><th colspan="4">${tr('proposalPdf.colDescription')}</th><th>${tr('proposalPdf.colQtyUnit')}</th><th style="text-align:end">${tr('proposalPdf.colTotal')}</th></tr></thead>
    <tbody>${extraRows}</tbody>
  </table>

  <div class="section">${tr('proposalPdf.summary')}</div>
  <div style="max-width:360px;margin-inline-start:auto">
    <div class="total-row"><span>${tr('proposalTab.cabinetsSubtotal')}</span><span>${fmt(cabinetsSubtotal)} JD</span></div>
    ${unallocatedCutting > 0 ? `<div class="total-row"><span>${tr('proposalTab.cuttingRow', { boards: cutting.boards })}</span><span>${fmt(unallocatedCutting)} JD</span></div>` : ''}
    ${countertopLm > 0 ? `<div class="total-row"><span>${tr('proposalTab.countertopRow', { m: fmt(countertopLm), rate: fmt(countertopCost / countertopLm) })}</span><span>${fmt(countertopCost)} JD</span></div>` : ''}
    ${backsplashCost > 0 ? `<div class="total-row"><span>${tr('proposalTab.backsplashRow', { m: fmt(backsplashLm) })}</span><span>${fmt(backsplashCost)} JD</span></div>` : ''}
    ${skirtingCost > 0 ? `<div class="total-row"><span>${tr('proposalTab.skirtingRow', { m: fmt(skirtingLm) })}</span><span>${fmt(skirtingCost)} JD</span></div>` : ''}
    ${itemLines.length ? `<div class="total-row"><span>${tr('proposalTab.placedItemsRow')}</span><span>${fmt(itemsSubtotal)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.additionalItemsRow')}</span><span>${fmt(extrasSubtotal)} JD</span></div>
    <div class="total-row"><span>${tr('proposalPdf.costSubtotal')}</span><span>${fmt(costSubtotal)} JD</span></div>
    ${overheadPct > 0 ? `<div class="total-row"><span>${tr('proposalTab.overheadRow', { pct: overheadPct })}</span><span>${fmt(overheadAmount)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.marginPercent', { margin })}</span><span>${fmt(marginAmount)} JD</span></div>
    <div class="total-row"><span>${tr('proposalPdf.subtotalAfterMargin')}</span><span>${fmt(afterMargin)} JD</span></div>
    ${discountAmount > 0 ? `<div class="total-row"><span>${discountLabel}</span><span>-${fmt(discountAmount)} JD</span></div>
    <div class="total-row"><span>${tr('proposalTab.subtotalAfterDiscount')}</span><span>${fmt(afterDiscount)} JD</span></div>` : ''}
    <div class="total-row"><span>${tr('proposalPdf.vat16')}</span><span>${fmt(vatAmount)} JD</span></div>
    <div class="grand">
      <div class="grand-label">${tr('proposalPdf.grandTotal')}</div>
      <div style="text-align:end">
        <div class="grand-amount">${fmt(grandTotal)} JD</div>
        <div class="grand-usd">$${fmt(grandTotalUSD)} USD</div>
      </div>
    </div>
    ${customer.notes ? `<div style="margin-top:12px;padding:10px;background:#F7F4F0;border-radius:6px;font-style:italic;color:#666">${tr('proposalPdf.note', { notes: customer.notes })}</div>` : ''}
  </div>

  <script>window.onload = () => window.print()</script>
  </body></html>`

  const win = window.open('', '_blank')
  win.document.write(html)
  win.document.close()
}

// ─── Excel Export ──────────────────────────────────────────────────────────
function exportExcel(data) {
  const { projectName, customer, pricedCabinets, extras, itemLines = [], itemsSubtotal = 0,
    cabinetsSubtotal, extrasSubtotal, costSubtotal, margin, marginAmount,
    countertopLm, countertopCost, backsplashLm, backsplashCost, skirtingLm = 0, skirtingCost = 0, cutting, assembly, unallocatedCutting = 0, overheadPct, overheadAmount,
    afterMargin, discountAmount = 0, discountLabel, afterDiscount, vatAmount, grandTotal, grandTotalUSD, t, locale, brandName } = data

  const fmt = n => Number(n).toFixed(2)
  const tr = (key, vars) => t ? t(key, vars) : key
  const rows = []

  rows.push([`${brandName || 'WoodCalc'} — ${tr('proposalPdf.title')}`])
  rows.push([tr('proposalPdf.project'), projectName])
  rows.push([tr('proposalPdf.date'), new Date().toLocaleDateString(locale || 'en-GB')])
  if (customer.name)    rows.push([tr('proposalPdf.customer'), customer.name])
  if (customer.phone)   rows.push([tr('proposalPdf.phone'),    customer.phone])
  if (customer.address) rows.push([tr('proposalPdf.address'),  customer.address])
  rows.push([])
  rows.push([tr('proposalPdf.colNum'), tr('proposalPdf.colCabinet'), 'Width', 'Height', 'Depth', tr('proposalPdf.colMaterial'), tr('proposalPdf.colDoorStyle'), 'Material Cost (JD)', 'Hardware Cost (JD)', 'Cutting & Assembly (JD)', 'Total (JD)'])

  pricedCabinets.forEach((c) => {
    rows.push([
      c.num, c.label, c.width, c.height, c.depth, proposalMaterialName(c), c.doorStyle,
      fmt(c.pricing.materialCost), fmt(c.pricing.hardwareCost), fmt(c.pricing.productionCost || 0), fmt(c.pricing.total)
    ])
  })

  if (itemLines.length) {
    rows.push([])
    rows.push([tr('proposalTab.placedItems')])
    rows.push([tr('proposalPdf.colDescription'), 'Qty', 'Unit Price (JD)', 'Total (JD)'])
    itemLines.forEach(l => rows.push([[l.brand, l.name].filter(Boolean).join(' '), l.qty, fmt(l.unitPrice), fmt(l.total)]))
  }

  rows.push([])
  rows.push([tr('proposalPdf.additionalItems')])
  rows.push([tr('proposalPdf.colDescription'), 'Qty', 'Unit Price (JD)', 'Total (JD)'])
  extras.forEach(e => rows.push([e.label, e.qty, fmt(e.unitPrice), fmt(e.qty * e.unitPrice)]))

  rows.push([])
  rows.push([tr('proposalPdf.summary')])
  rows.push([`${tr('proposalTab.cabinetsSubtotal')} (JD)`,   fmt(cabinetsSubtotal)])
  if (unallocatedCutting > 0) {
    rows.push([`${tr('proposalTab.cuttingRow', { boards: cutting.boards })} (JD)`, fmt(unallocatedCutting)])
  }
  if (countertopLm > 0) rows.push([`${tr('proposalTab.countertopRow', { m: fmt(countertopLm), rate: fmt(countertopCost / countertopLm) })} (JD)`, fmt(countertopCost)])
  if (backsplashCost > 0) rows.push([`${tr('proposalTab.backsplashRow', { m: fmt(backsplashLm) })} (JD)`, fmt(backsplashCost)])
  if (skirtingCost > 0) rows.push([`${tr('proposalTab.skirtingRow', { m: fmt(skirtingLm) })} (JD)`, fmt(skirtingCost)])
  if (itemLines.length) rows.push([`${tr('proposalTab.placedItemsRow')} (JD)`, fmt(itemsSubtotal)])
  rows.push([`${tr('proposalPdf.additionalItemsRow')} (JD)`,    fmt(extrasSubtotal)])
  rows.push([`${tr('proposalPdf.costSubtotal')} (JD)`,         fmt(costSubtotal)])
  if (overheadPct > 0) rows.push([`${tr('proposalTab.overheadRow', { pct: overheadPct })} (JD)`, fmt(overheadAmount)])
  rows.push([`${tr('proposalPdf.marginPercent', { margin })} (JD)`, fmt(marginAmount)])
  rows.push([`${tr('proposalPdf.subtotalAfterMargin')} (JD)`, fmt(afterMargin)])
  if (discountAmount > 0) {
    rows.push([`${discountLabel} (JD)`, `-${fmt(discountAmount)}`])
    rows.push([`${tr('proposalTab.subtotalAfterDiscount')} (JD)`, fmt(afterDiscount)])
  }
  rows.push([`${tr('proposalPdf.vat16')} (JD)`,             fmt(vatAmount)])
  rows.push([`${tr('proposalPdf.grandTotal')} (JD)`,         fmt(grandTotal)])
  rows.push([`${tr('proposalPdf.grandTotal')} (USD)`,        fmt(grandTotalUSD)])
  if (customer.notes) rows.push([tr('proposalPdf.notesLabel'), customer.notes])

  const csv = rows.map(r => r.map(cell => {
    const s = String(cell ?? '')
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
  }).join(',')).join('\n')

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `${projectName.replace(/\s+/g, '_')}_Proposal.csv`
  a.click()
  URL.revokeObjectURL(url)
}
