import React, { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import OutlineEditor from '../furniture/OutlineEditor'
import GroovesEditor from '../furniture/GroovesEditor'
import { ACCENT, TOUCH, button, card, danger, heading, primary } from '../furniture/ui'
import { applyFollow, canFollow, editPanel, followers, panelLabel, panelSource, plainOutline, refreshFollowers, setPanelOverride } from './editing'
import { hasOverrides } from './panelOverrides'
import PresetList from './PresetList'
import { applyPreset } from './presets'

const badge = { display: 'inline-block', padding: '2px 8px', borderRadius: 10, background: '#fbefd9', color: '#8a5a12', fontSize: 11, fontWeight: 700 }
const warn = { fontSize: 12, color: '#8a4b0f', background: '#fff4e5', border: '1px solid #f3d2a2', borderRadius: 8, padding: '6px 8px', marginBottom: 6 }
const errorBox = { ...warn, color: '#c0392b', background: '#fdecea', borderColor: '#f3b8b2' }
const overlay = { position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(30,24,16,0.45)', display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: 12 }
const sheet = { background: '#faf7f2', borderRadius: 12, width: '100%', maxWidth: 1200, display: 'flex', flexDirection: 'column', overflow: 'auto', padding: 12 }

export function CustomizedBadge({ unit }) {
  const { t } = useTranslation()
  if (!hasOverrides(unit)) return null
  return <span style={badge} data-customized="1">{t('unitPanels.customized')}</span>
}

function issueText(t, issue, panels) {
  const panel = panels.find((p) => p.role === issue.role)
  const name = panel ? panelLabel(t, panel) : issue.role
  if (issue.code === 'missing') return t('unitPanels.issueMissing', { name })
  return t('unitPanels.issueNoFit', { name, width: issue.drawn?.width ?? '', height: issue.drawn?.height ?? '' })
}

function PanelEditor({ unitTitle, panel, panels, overrides, onChange, onClose, readOnly }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState('outline')
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const override = overrides?.[panel.role] || null
  const overridesRef = useRef(overrides)
  overridesRef.current = overrides

  const save = useCallback((patch) => {
    const current = overridesRef.current
    const r = editPanel(panel, current?.[panel.role], patch)
    if (r.error) { setError(r.error.message); return }
    setError(null)
    let next = setPanelOverride(current, panel.role, r.override)
    next = refreshFollowers(panels, next, panel.role)
    overridesRef.current = next
    onChange(next)
  }, [panel, panels, onChange])

  const onOutline = useCallback((kept, result) => {
    if (!result?.ok) return
    save({ source: kept })
  }, [save])

  const onFeatures = useCallback((features) => save({ features }), [save])

  const part = useMemo(() => ({
    id: panel.role,
    outline: override?.outline || plainOutline(panel),
    features: override?.features || [],
    thickness: panel.thickness,
  }), [override, panel])

  const follow = () => {
    const r = applyFollow(panels, overridesRef.current, panel.role)
    if (r.errors.length) setError(r.errors.map((e) => e.message).join(' '))
    if (r.roles.length) {
      overridesRef.current = r.overrides
      onChange(r.overrides)
      setNotice(t('unitPanels.followDone', { names: (r.roles || []).map((role) => panelLabel(t, panels.find((p) => p.role === role))).join(', ') }))
    }
  }

  const resetPanel = () => {
    const next = setPanelOverride(overridesRef.current, panel.role, null)
    overridesRef.current = next
    setError(null)
    onChange(next)
    onClose()
  }

  const tabBtn = (key, label) => (
    <button type="button" key={key} onClick={() => setTab(key)} data-tab={key}
      style={{ ...button, background: tab === key ? ACCENT : '#fff', color: tab === key ? '#fff' : '#3b2f22', borderColor: tab === key ? ACCENT : '#ddd6cc' }}>
      {label}
    </button>
  )

  const follows = followers(overrides, panel.role)
  return (
    <div style={overlay} role="dialog" aria-modal="true" data-unit-panel-editor={panel.role}>
      <div style={sheet}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 12, color: '#7a6d5f' }}>{unitTitle}</div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              {panelLabel(t, panel)} <span style={{ fontWeight: 400, color: '#7a6d5f', fontSize: 13 }}>{panel.size.width} x {panel.size.height} x {panel.thickness} mm</span>
            </div>
          </div>
          {tabBtn('outline', t('unitPanels.tabOutline'))}
          {tabBtn('grooves', t('unitPanels.tabGrooves'))}
          {!readOnly && override && <button type="button" style={danger} onClick={resetPanel} data-reset-panel="1">{t('unitPanels.resetPanel')}</button>}
          <button type="button" style={primary} onClick={onClose} data-close-editor="1">{t('unitPanels.done')}</button>
        </div>
        {override?.stale && <div style={warn} data-stale="1">{t('unitPanels.issueNoFit', { name: panelLabel(t, panel), width: override.size.width, height: override.size.height })} {t('unitPanels.staleHint')}</div>}
        {error && <div style={errorBox} data-edit-error="1">{error}</div>}
        {notice && <div style={warn}>{notice}</div>}
        {!readOnly && canFollow(panels, overrides, panel.role) && (
          <div style={{ ...card, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, fontSize: 13 }}>{follows.length ? t('unitPanels.followActive') : t('unitPanels.followOffer')}</span>
            <button type="button" style={button} onClick={follow} data-follow="1">{t('unitPanels.followButton')}</button>
          </div>
        )}
        {override?.follows && <div style={{ fontSize: 12, color: '#7a6d5f', marginBottom: 6 }}>{t('unitPanels.followsNote', { name: panelLabel(t, panels.find((p) => p.role === override.follows) || { role: override.follows }) })}</div>}
        {tab === 'outline' ? (
          <OutlineEditor key={`o-${panel.role}`} value={panelSource(panel, override)} onChange={onOutline} readOnly={readOnly} height={520} />
        ) : (
          <GroovesEditor key={`g-${panel.role}-${override?.outline ? 'e' : 'p'}`} part={part} onChange={onFeatures} readOnly={readOnly} height={520} />
        )}
      </div>
    </div>
  )
}

export default function CustomizePanel({ unitTitle, panels: allPanels = [], overrides, issues = [], onChange, readOnly = false, presets = [], unit = null, onUnitChange = null }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState(null)
  const panels = useMemo(() => allPanels.filter((p) => p && typeof p.role === 'string' && p.size), [allPanels])
  const panel = role ? panels.find((p) => p.role === role) : null
  const count = Object.keys(overrides || {}).length
  const runPreset = (id, params) => {
    const r = applyPreset(id, { cab: unit, panels, overrides, params })
    if (r.error) return r
    if (r.cab) onUnitChange?.(r.cab)
    else onChange(r.overrides)
    return r
  }

  if (!panels.length) return null
  return (
    <div style={card} data-customize-panel="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ ...heading, margin: 0, flex: 1 }}>{t('unitPanels.customizeTitle')}</div>
        {count > 0 && <span style={badge} data-customized="1">{t('unitPanels.customizedCount', { count })}</span>}
        <button type="button" style={button} onClick={() => setOpen((v) => !v)} data-customize="1" aria-expanded={open}>
          {open ? t('unitPanels.hidePanels') : t('unitPanels.customize')}
        </button>
      </div>
      {(issues || []).map((issue) => (
        <div key={`${issue.role}-${issue.code}`} style={{ ...warn, marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-override-issue={issue.code}>
          <span style={{ flex: 1 }}>{issueText(t, issue, panels)}</span>
          {!readOnly && issue.code === 'missing' && (
            <button type="button" style={danger} onClick={() => onChange(setPanelOverride(overrides, issue.role, null))}>{t('unitPanels.removeEdit')}</button>
          )}
        </div>
      ))}
      {open && (
        <div style={{ marginTop: 8 }}>
          <PresetList presets={presets.filter((id) => id !== 'floatingVanity' || onUnitChange)} panels={panels} onApply={runPreset} readOnly={readOnly} />
          <div style={{ fontSize: 12, color: '#7a6d5f', margin: '8px 0 6px' }}>{t('unitPanels.customizeHint')}</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {panels.map((p) => {
              const edited = !!overrides?.[p.role]
              return (
                <button type="button" key={p.role} onClick={() => setRole(p.role)} data-panel-role={p.role}
                  style={{ ...button, minHeight: TOUCH, display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'start', borderColor: edited ? ACCENT : '#ddd6cc' }}>
                  <span>{panelLabel(t, p)}</span>
                  <span style={{ fontSize: 12, color: '#7a6d5f' }}>
                    {edited ? <span style={badge}>{overrides[p.role].stale ? t('unitPanels.notApplied') : t('unitPanels.edited')}</span> : `${p.size.width} x ${p.size.height}`}
                  </span>
                </button>
              )
            })}
          </div>
          {!readOnly && count > 0 && (
            <button type="button" style={{ ...danger, marginTop: 8, width: '100%' }} data-reset-unit="1"
              onClick={() => { if (window.confirm(t('unitPanels.resetUnitConfirm'))) onChange(null) }}>
              {t('unitPanels.resetUnit')}
            </button>
          )}
        </div>
      )}
      {panel && (
        <PanelEditor unitTitle={unitTitle} panel={panel} panels={panels} overrides={overrides} onChange={onChange}
          onClose={() => setRole(null)} readOnly={readOnly} />
      )}
    </div>
  )
}
