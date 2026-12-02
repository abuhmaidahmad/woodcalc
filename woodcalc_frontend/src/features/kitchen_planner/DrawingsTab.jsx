import React, { useMemo, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { elevationGroups } from './elevations'
import ElevationDrawing from './ElevationDrawing'
import FloorPlanDrawing from './FloorPlanDrawing'
import { floorPlanModel } from './floorPlan'
import { printDrawings, SHEETS } from './printDrawings'
import { useCompanyBranding } from '../../api/companySettings'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'

// Drawings tab: one elevation per wall with cabinets, plus island runs.
export default function DrawingsTab({ cabinets, walls, elements, room, countertopThickness, projectName, customer, revision }) {
  const { t, language } = useTranslation()
  const branding = useCompanyBranding()
  const [sheet, setSheet] = useState('A3')
  const [blocked, setBlocked] = useState(false)
  const groups = useMemo(() => elevationGroups({ cabinets, walls, elements, room }), [cabinets, walls, elements, room])
  const plan = useMemo(() => floorPlanModel({ cabinets, walls, elements, room }), [cabinets, walls, elements, room])
  const PLAN = 'plan'
  const [selectedKey, setSelectedKey] = useState(null)
  const [zoom, setZoom] = useState(1)
  const showPlan = selectedKey === PLAN || (!selectedKey && walls.length > 0)
  const selected = showPlan ? null : (groups.find(g => g.key === selectedKey) || groups[0])
  const nameOf = (g) => (g.kind === 'wall' ? t('drawings.wallName', { n: g.wallIndex + 1 }) : t('drawings.islandName', { n: g.islandIndex + 1 }))
  const title = showPlan ? t('drawings.floorPlan') : nameOf(selected)
  const labels = { window: t('drawings.window'), door: t('drawings.door'), sill: t('drawings.sill') }

  const onPrint = () => {
    const ok = printDrawings({
      plan, groups, countertopThickness, labels, nameOf, sheet, t,
      dir: language === 'ar' ? 'rtl' : 'ltr',
      meta: {
        projectName,
        customer: customer?.name || '',
        revision: revision ? `R${revision}` : '',
        date: new Date().toLocaleDateString(language === 'ar' ? 'ar' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        logoUrl: branding.logoUrl,
        brandName: branding.profile?.name || '',
      },
    })
    setBlocked(!ok)
  }

  if (!cabinets.length || !groups.length) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', color: '#999', padding: 40 }}>
        <div style={{ fontSize: 48, marginBottom: 12 }}>📐</div>
        <div style={{ fontWeight: 600, color: DARK }}>{t('drawings.empty')}</div>
      </div>
    )
  }

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0, background: '#F5F2EE' }}>
      <div style={{ width: 210, flexShrink: 0, overflowY: 'auto', padding: 12, borderRight: '1px solid #E8E2DA', background: '#fff' }}>
        {walls.length > 0 && (
          <div onClick={() => setSelectedKey(PLAN)}
            style={{ marginBottom: 14, borderRadius: 8, border: `2px solid ${showPlan ? ACCENT : '#E8E2DA'}`, cursor: 'pointer', overflow: 'hidden', background: '#fff' }}>
            <div style={{ padding: 4 }}><FloorPlanDrawing model={plan} thumbnail /></div>
            <div style={{ padding: '5px 8px', fontSize: 12, fontWeight: 700, color: showPlan ? ACCENT : DARK, borderTop: '1px solid #F0EBE5' }}>{t('drawings.floorPlan')}</div>
          </div>
        )}
        <div style={{ fontSize: 10, fontWeight: 700, color: '#999', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{t('drawings.elevations')}</div>
        {groups.map(g => {
          const on = !showPlan && g.key === selected.key
          return (
            <div key={g.key} onClick={() => setSelectedKey(g.key)}
              style={{ marginBottom: 10, borderRadius: 8, border: `2px solid ${on ? ACCENT : '#E8E2DA'}`, cursor: 'pointer', overflow: 'hidden', background: '#fff' }}>
              <div style={{ padding: 4 }}>
                <ElevationDrawing group={g} countertopThickness={countertopThickness} thumbnail />
              </div>
              <div style={{ padding: '5px 8px', fontSize: 12, fontWeight: 700, color: on ? ACCENT : DARK, borderTop: '1px solid #F0EBE5' }}>
                {nameOf(g)}
                <span style={{ fontWeight: 400, color: '#999' }}> · {g.items.length} {t('drawings.units')}</span>
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid #E8E2DA', background: '#fff' }}>
          <div style={{ fontWeight: 700, color: DARK, fontSize: 14 }}>{title}</div>
          <div style={{ fontSize: 11, color: '#999' }}>{t('drawings.mm')}</div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
            {blocked && <span style={{ fontSize: 11, color: '#E74C3C' }}>{t('drawings.popupBlocked')}</span>}
            <select value={sheet} onChange={e => setSheet(e.target.value)} title={t('drawings.paperSize')}
              style={{ padding: '4px 6px', border: '1.5px solid #E0DAD4', borderRadius: 6, background: '#fff', fontSize: 12, fontWeight: 700, color: '#555' }}>
              {Object.keys(SHEETS).map(k => <option key={k} value={k}>{t('drawings.sheetSize', { size: k })}</option>)}
            </select>
            <button onClick={onPrint}
              style={{ padding: '4px 12px', border: 'none', borderRadius: 6, background: ACCENT, cursor: 'pointer', fontSize: 12, fontWeight: 700, color: '#fff', marginInlineEnd: 8 }}>
              {t('drawings.print')}
            </button>
            {[['−', () => setZoom(z => Math.max(0.5, z - 0.25))], ['100%', () => setZoom(1)], ['+', () => setZoom(z => Math.min(4, z + 0.25))]].map(([label, fn]) => (
              <button key={label} onClick={fn}
                style={{ padding: '4px 10px', border: '1.5px solid #E0DAD4', borderRadius: 6, background: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: '#555' }}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 20 }}>
          <div style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? 1200 : 'none', margin: '0 auto', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
            {showPlan
              ? <FloorPlanDrawing model={plan} title={title} />
              : <ElevationDrawing group={selected} countertopThickness={countertopThickness} title={title} labels={labels} />}
          </div>
        </div>
      </div>
    </div>
  )
}
