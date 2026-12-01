import React, { useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import {
  cabinetAccessories, cabinetAccessoryKind, checkAccessoryFit, withAccessoryAdded,
  withAccessoryRemoved, withAccessoryQty, withAccessoryOptions, liftIsBiFold, liftSplit, biFoldHeights,
  pickLiftMechanism, liftFrontWeightKg, liftCeilingClash, accessoryHand, blindDoorOpening,
  pullOutTiers, pullOutMount,
} from './accessories'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const WARN = '#D9822B'

export function fitReasonText(t, reason) {
  return t(`accessories.fit_${reason.key}`, reason.params)
}

export default function AccessoryPanel({ cab, catalog, onChange, sectionStyle, labelStyle, materialsMap = {}, ceilingHeight = 0 }) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  const current = cabinetAccessories(cab)
  const kind = cabinetAccessoryKind(cab)
  const options = (catalog || [])
    .filter(a => !(a.compatible_cabinet_types || []).length || a.compatible_cabinet_types.includes(kind))
    .map(a => ({ acc: a, fit: checkAccessoryFit(cab, a) }))
  const replacesShelves = current.some(a => a.spec.replaces_shelves)
  const replacesHinges = current.some(a => a.spec.replaces_hinges)

  return (
    <>
      <div style={sectionStyle}>{t('accessories.section')}</div>

      {current.map(entry => {
        const fit = checkAccessoryFit(cab, entry.spec)
        const multi = ['waste_bin', 'cutlery_insert', 'other'].includes(entry.spec.category)
        return (
          <div key={entry.uid}
            style={{ marginBottom: 8, padding: '8px 10px', borderRadius: 6, background: fit.ok ? '#F5F0E8' : '#FFF4E8',
              border: `1.5px solid ${fit.ok ? 'transparent' : WARN}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: DARK }}>{entry.spec.name}</div>
                <div style={{ fontSize: 10, color: '#888', marginTop: 1 }}>
                  {[entry.spec.brand, entry.spec.sku].filter(Boolean).join(' · ')}
                  {entry.spec.price != null && entry.spec.price !== ''
                    ? ` · ${parseFloat(entry.spec.price).toFixed(2)} JD`
                    : ` · ${t('accessories.noPrice')}`}
                </div>
              </div>
              {multi && (
                <input type="number" min={1} value={entry.qty || 1}
                  onChange={e => onChange(withAccessoryQty(cab, entry.uid, e.target.value))}
                  title={t('accessories.qty')}
                  style={{ width: 44, padding: '4px 6px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 12 }} />
              )}
              <button onClick={() => onChange(withAccessoryRemoved(cab, entry.uid))}
                title={t('accessories.remove')}
                style={{ padding: '3px 8px', background: '#FEF2F2', color: '#E74C3C', border: '1.5px solid #FECACA', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                ✕
              </button>
            </div>
            {!fit.ok && (
              <div style={{ fontSize: 10.5, color: WARN, marginTop: 6, fontWeight: 600 }}>
                ⚠ {t('accessories.noLongerFits')} {fit.reasons.map(r => fitReasonText(t, r)).join(' · ')}
              </div>
            )}
            {['pull_out_basket', 'bottle_pull_out'].includes(entry.spec.category) && (
              <PullOutDetails cab={cab} entry={entry} onChange={onChange} t={t} />
            )}
            {entry.spec.category === 'corner' && cab.subtype === 'Blind' && (
              <HandPicker cab={cab} entry={entry} onChange={onChange} t={t} />
            )}
            {entry.spec.category === 'lift_up' && cab.category === 'wall' && (
              <LiftDetails cab={cab} entry={entry} onChange={onChange} materialsMap={materialsMap} ceilingHeight={ceilingHeight} t={t} />
            )}
          </div>
        )
      })}

      {(replacesShelves || replacesHinges) && (
        <div style={{ fontSize: 10.5, color: '#888', marginBottom: 8 }}>
          {[replacesShelves && t('accessories.shelvesReplaced'), replacesHinges && t('accessories.hingesReplaced')].filter(Boolean).join(' ')}
        </div>
      )}

      {!picking ? (
        <button onClick={() => setPicking(true)} disabled={!options.length}
          style={{ width: '100%', padding: '7px', marginBottom: 10, background: options.length ? '#fff' : '#F7F4F0',
            border: `1.5px dashed ${options.length ? ACCENT : '#E0DAD4'}`, borderRadius: 6,
            color: options.length ? ACCENT : '#aaa', cursor: options.length ? 'pointer' : 'default', fontSize: 12, fontWeight: 700 }}>
          {options.length ? `+ ${t('accessories.add')}` : t('accessories.noneForCabinet')}
        </button>
      ) : (
        <div style={{ marginBottom: 10 }}>
          <div style={{ ...labelStyle, display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('accessories.pick')}</span>
            <span onClick={() => setPicking(false)} style={{ cursor: 'pointer', color: ACCENT, fontWeight: 700 }}>{t('accessories.close')}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {options.map(({ acc, fit }) => (
              <div key={acc.id}
                onClick={() => { if (fit.ok) { onChange(withAccessoryAdded(cab, acc)); setPicking(false) } }}
                style={{ padding: '7px 9px', borderRadius: 6, border: '1.5px solid #E0DAD4',
                  background: fit.ok ? '#FAFAFA' : '#F4F2EF', opacity: fit.ok ? 1 : 0.65,
                  cursor: fit.ok ? 'pointer' : 'not-allowed' }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: fit.ok ? DARK : '#888' }}>{acc.name}</div>
                <div style={{ fontSize: 10, color: '#999', marginTop: 1 }}>
                  {fit.ok
                    ? [acc.brand, t(`accessories.category_${acc.category}`)].filter(Boolean).join(' · ')
                    : fit.reasons.map(r => fitReasonText(t, r)).join(' · ')}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 10, color: '#aaa', marginTop: 6 }}>{t('accessories.manageHint')}</div>
        </div>
      )}
    </>
  )
}

function LiftDetails({ cab, entry, onChange, materialsMap, ceilingHeight, t }) {
  const weight = liftFrontWeightKg(cab, materialsMap)
  const pick = pickLiftMechanism(cab, entry, materialsMap)
  const clash = liftCeilingClash(cab, ceilingHeight)
  const biFold = liftIsBiFold(entry)
  const split = Math.round(liftSplit(entry) * 100)
  const frontH = (Number(cab.height) || 0) - 3
  const heights = biFold ? biFoldHeights(frontH, split / 100) : null
  const line = { fontSize: 10.5, color: '#666', marginTop: 5 }
  return (
    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #E8E0D4' }}>
      <div style={line}>{t('accessories.liftWeight', { kg: weight })}</div>
      {pick?.row && <div style={line}>{t('accessories.liftMechanism', { name: [pick.row.name, pick.row.sku].filter(Boolean).join(' · ') })}</div>}
      {pick?.none && (
        <div style={{ ...line, color: WARN, fontWeight: 600 }}>⚠ {t('accessories.liftNoMechanism', { h: cab.height, kg: weight })}</div>
      )}
      {biFold && (
        <div style={{ ...line, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>{t('accessories.biFoldLower')}</span>
          <input type="number" min={20} max={80} step={5} value={split}
            onChange={e => onChange(withAccessoryOptions(cab, entry.uid, { splitPct: Number(e.target.value) }))}
            style={{ width: 52, padding: '3px 6px', border: '1.5px solid #E0DAD4', borderRadius: 6, fontSize: 11 }} />
          <span>% · {t('accessories.biFoldSizes', { upper: heights.upper, lower: heights.lower })}</span>
        </div>
      )}
      {clash && (
        <div style={{ ...line, color: WARN, fontWeight: 600 }}>⚠ {t('accessories.liftCeiling', { reach: clash.reachMm, ceiling: clash.ceilingMm })}</div>
      )}
      <div style={{ ...line, color: '#aaa' }}>{t('accessories.liftPreviewHint')}</div>
    </div>
  )
}

function HandPicker({ cab, entry, onChange, t }) {
  const hand = accessoryHand(cab, entry)
  const auto = !entry.options?.hand
  const chip = (on) => ({ flex: 1, padding: '5px 4px', borderRadius: 6, textAlign: 'center', cursor: 'pointer', fontSize: 11, fontWeight: 700,
    border: `1.5px solid ${on ? ACCENT : '#E0DAD4'}`, background: on ? ACCENT + '15' : '#fff', color: on ? ACCENT : '#666' })
  return (
    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #E8E0D4' }}>
      <div style={{ fontSize: 10.5, color: '#666', marginBottom: 4 }}>
        {t('accessories.hand')}{auto ? ` · ${t('accessories.handAuto')}` : ''}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {['left', 'right'].map(h => (
          <div key={h} style={chip(hand === h)}
            onClick={() => onChange(withAccessoryOptions(cab, entry.uid, { hand: h === (cab.blindSide === 'right' ? 'right' : 'left') ? undefined : h }))}>
            {t(`accessories.hand_${h}`)}
          </div>
        ))}
      </div>
      <div style={{ fontSize: 10.5, color: '#666', marginTop: 5 }}>{t('accessories.doorOpening', { mm: blindDoorOpening(cab) })}</div>
    </div>
  )
}

function PullOutDetails({ cab, entry, onChange, t }) {
  const tiers = pullOutTiers(entry)
  const mount = pullOutMount(entry)
  const set = (patch) => onChange(withAccessoryOptions(cab, entry.uid, patch))
  const chip = (on) => ({ flex: 1, padding: '5px 4px', borderRadius: 6, textAlign: 'center', cursor: 'pointer', fontSize: 11, fontWeight: 700,
    border: `1.5px solid ${on ? ACCENT : '#E0DAD4'}`, background: on ? ACCENT + '15' : '#fff', color: on ? ACCENT : '#666' })
  return (
    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #E8E0D4' }}>
      <div style={{ fontSize: 10.5, color: '#666', marginBottom: 4 }}>{t('accessories.pullTiers')}</div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
        {[1, 2, 3].map(n => <div key={n} style={chip(tiers === n)} onClick={() => set({ tiers: n })}>{n}</div>)}
      </div>
      <div style={{ fontSize: 10.5, color: '#666', marginBottom: 4 }}>{t('accessories.pullMount')}</div>
      <div style={{ display: 'flex', gap: 4 }}>
        {['door', 'front'].map(m => (
          <div key={m} style={chip(mount === m)} onClick={() => set({ mount: m })}>{t(`accessories.pullMount_${m}`)}</div>
        ))}
      </div>
      {mount === 'front' && <div style={{ fontSize: 10.5, color: '#888', marginTop: 5 }}>{t('accessories.pullFrontHint')}</div>}
    </div>
  )
}
