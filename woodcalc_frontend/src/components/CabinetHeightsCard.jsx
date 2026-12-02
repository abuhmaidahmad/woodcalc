import React, { useState } from 'react'
import { getRole } from '../api/auth'
import { useTranslation } from '../i18n/LanguageContext'
import { useHeightStandards, saveHeightStandards } from '../api/companySettings'
import {
  MAX_HEIGHT_STANDARDS, derivedHeightFields, heightStandardError, wallElevationFor, wallTopFor,
} from '../features/kitchen_planner/heights'

// Settings → Cabinet Heights: the company's height standards (presets) that
// Project Setup offers and the planner stamps onto rooms. See
// docs/cabinet-height-standards-spec.md. Owner/admin edit; everyone else reads.

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const WORKTOP_MM = 30

const slug = (name, taken) => {
  const root = String(name || 'preset').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'preset'
  let id = root, n = 2
  while (taken.includes(id)) id = `${root}-${n++}`
  return id
}

function newPreset() {
  const heights = { base_height_mm: 720, skirting_height_mm: 150, tall_height_mm: 2220 }
  return {
    id: '', name: '', ...heights,
    wall_heights_mm: [360, 720, 1080], default_wall_height_mm: 720,
    wall_mount: 'top_line', ...derivedHeightFields(heights),
  }
}

const num = v => (v === '' || v === null || v === undefined ? '' : Number(v))

// Side view: skirting, base + worktop line, the default wall unit and a tall unit.
export function HeightSketch({ standard }) {
  const s = standard
  const skirting = Number(s.skirting_height_mm) || 0
  const base = Number(s.base_height_mm) || 0
  const tall = Number(s.tall_height_mm) || 0
  const wallH = Number(s.default_wall_height_mm) || 0
  const wallBottom = wallElevationFor(s, wallH)
  const top = Math.max(skirting + tall, wallBottom + wallH, 1) + 150
  const H = 200, scale = H / top
  const y = mm => H - mm * scale
  const label = { fontSize: 9, fill: '#666', fontFamily: 'Inter, sans-serif' }
  const box = { fill: '#F3EDE4', stroke: '#B9A88F', strokeWidth: 1 }
  return (
    <svg viewBox={`0 0 220 ${H + 14}`} width="100%" style={{ maxWidth: 260, display: 'block' }} role="img"
      aria-label={`Base ${base}, skirting ${skirting}, tall ${tall}, wall ${wallH} at ${wallBottom}`}>
      <line x1="0" x2="220" y1={y(0)} y2={y(0)} stroke="#999" />
      {/* tall unit */}
      <rect x="8" y={y(skirting + tall)} width="40" height={tall * scale} {...box} />
      <rect x="12" y={y(skirting)} width="32" height={skirting * scale} fill="#555" />
      <text x="28" y={y(skirting + tall / 2)} textAnchor="middle" style={label}>{tall}</text>
      {/* base unit + worktop */}
      <rect x="70" y={y(skirting + base)} width="70" height={base * scale} {...box} />
      <rect x="74" y={y(skirting)} width="62" height={skirting * scale} fill="#555" />
      <rect x="66" y={y(skirting + base + WORKTOP_MM)} width="78" height={WORKTOP_MM * scale} fill="#8A7A66" />
      <text x="105" y={y(skirting + base / 2)} textAnchor="middle" style={label}>{base}</text>
      <text x="150" y={y(skirting / 2) + 3} style={label}>{skirting}</text>
      {/* wall unit */}
      <rect x="70" y={y(wallBottom + wallH)} width="70" height={wallH * scale} {...box} />
      <text x="105" y={y(wallBottom + wallH / 2) + 3} textAnchor="middle" style={label}>{wallH}</text>
      <text x="150" y={y(wallBottom) + 3} style={label}>↑{wallBottom}</text>
      <text x="150" y={y(wallBottom + wallH) + 3} style={label}>{s.wall_mount === 'top_line' ? '━ ' : ''}{wallBottom + wallH}</text>
      <text x="150" y={y(skirting + base) + 3} style={label}>{skirting + base}</text>
    </svg>
  )
}

function NumberField({ label, value, onChange, disabled, hint }) {
  return (
    <label style={{ display: 'block', flex: 1, minWidth: 110 }}>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{label}</div>
      <input type="number" step="1" value={value} disabled={disabled}
        onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, boxSizing: 'border-box', color: DARK }} />
      {hint && <div style={{ fontSize: 10, color: '#999', marginTop: 2 }}>{hint}</div>}
    </label>
  )
}

function PresetEditor({ initial, takenIds, onCancel, onDone }) {
  const { t } = useTranslation()
  const [p, setP] = useState(initial)
  // Derived fields follow the heights until edited by hand.
  const [touched, setTouched] = useState(() => (initial.id ? { wall_top_mm: true, drawer_small_mm: true, drawer_big_mm: true } : {}))
  const [newWall, setNewWall] = useState('')

  const setHeight = (key, v) => setP(prev => {
    const next = { ...prev, [key]: v }
    const derived = derivedHeightFields(next)
    for (const k of Object.keys(derived)) if (!touched[k]) next[k] = derived[k]
    return next
  })
  const setDerived = (key, v) => { setTouched(x => ({ ...x, [key]: true })); setP(prev => ({ ...prev, [key]: v })) }
  const addWall = () => {
    const h = Math.round(Number(newWall))
    if (!h) return
    setP(prev => ({ ...prev, wall_heights_mm: [...new Set([...prev.wall_heights_mm, h])].sort((a, b) => a - b) }))
    setNewWall('')
  }
  const removeWall = h => setP(prev => {
    const walls = prev.wall_heights_mm.filter(w => w !== h)
    return { ...prev, wall_heights_mm: walls, default_wall_height_mm: prev.default_wall_height_mm === h ? walls[0] : prev.default_wall_height_mm }
  })

  const setMount = mount => setP(prev => {
    const next = { ...prev, wall_mount: mount }
    if (mount === 'top_line' && next.wall_top_mm == null) next.wall_top_mm = wallTopFor(next)
    if (mount === 'fixed_bottom' && next.wall_elevation_mm == null) next.wall_elevation_mm = wallElevationFor(prev, prev.default_wall_height_mm)
    return next
  })

  const error = heightStandardError(p)
  const done = () => {
    if (error) return
    const clean = { ...p, name: p.name.trim(), id: p.id || slug(p.name, takenIds) }
    if (clean.wall_mount === 'top_line') delete clean.wall_elevation_mm
    else delete clean.wall_top_mm
    onDone(clean)
  }
  const chip = active => ({ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 12, border: `1px solid ${active ? ACCENT : '#E0DAD4'}`, background: active ? ACCENT + '15' : '#fff', fontSize: 12, color: DARK })
  const btn = (primary, disabled) => ({ padding: '8px 14px', background: primary ? (disabled ? '#E0DAD4' : ACCENT) : '#fff', color: primary ? '#fff' : DARK, border: primary ? 'none' : '1.5px solid #E0DAD4', borderRadius: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: 700 })

  return (
    <div style={{ border: `1.5px solid ${ACCENT}`, borderRadius: 10, padding: 16, marginBottom: 12 }}>
      <label style={{ display: 'block', marginBottom: 10 }}>
        <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('settings.heightsName')}</div>
        <input value={p.name} maxLength={60} onChange={e => { const v = e.target.value; setP(prev => ({ ...prev, name: v })) }}
          placeholder={t('settings.heightsNamePlaceholder')}
          style={{ width: '100%', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 7, fontSize: 13, boxSizing: 'border-box', color: DARK }} />
      </label>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <NumberField label={t('settings.heightsBase')} value={num(p.base_height_mm)} onChange={v => setHeight('base_height_mm', v)} />
            <NumberField label={t('settings.heightsSkirting')} value={num(p.skirting_height_mm)} onChange={v => setHeight('skirting_height_mm', v)} />
            <NumberField label={t('settings.heightsTall')} value={num(p.tall_height_mm)} onChange={v => setHeight('tall_height_mm', v)} />
          </div>

          <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('settings.heightsWallHeights')}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            {p.wall_heights_mm.map(h => (
              <span key={h} style={chip(h === p.default_wall_height_mm)}>
                <button type="button" title={t('settings.heightsStarDefault')} onClick={() => setP(prev => ({ ...prev, default_wall_height_mm: h }))}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: h === p.default_wall_height_mm ? ACCENT : '#bbb', fontSize: 13 }}>★</button>
                {h}
                <button type="button" aria-label={t('settings.heightsRemoveWall', { mm: h })} onClick={() => removeWall(h)}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: '#999', fontSize: 13 }}>×</button>
              </span>
            ))}
            <span style={{ display: 'inline-flex', gap: 4 }}>
              <input type="number" value={newWall} onChange={e => setNewWall(e.target.value)} placeholder="mm"
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addWall() } }}
                style={{ width: 70, padding: '3px 8px', border: '1px solid #E0DAD4', borderRadius: 12, fontSize: 12 }} />
              <button type="button" onClick={addWall} style={{ ...chip(false), cursor: 'pointer' }}>+ {t('settings.heightsAddWall')}</button>
            </span>
          </div>
          <div style={{ fontSize: 10, color: '#999', marginBottom: 10 }}>{t('settings.heightsWallHint')}</div>

          <div style={{ fontSize: 11, color: '#666', marginBottom: 4, fontWeight: 500 }}>{t('settings.heightsWallMount')}</div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            {['top_line', 'fixed_bottom'].map(m => (
              <button key={m} type="button" onClick={() => setMount(m)} style={{ ...chip(p.wall_mount === m), cursor: 'pointer', padding: '5px 10px' }}>
                {t(m === 'top_line' ? 'settings.heightsMountTopLine' : 'settings.heightsMountFixedBottom')}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {p.wall_mount === 'top_line'
              ? <NumberField label={t('settings.heightsWallTop')} value={num(p.wall_top_mm)} onChange={v => setDerived('wall_top_mm', v)} hint={t('settings.heightsWallTopHint')} />
              : <NumberField label={t('settings.heightsWallElevation')} value={num(p.wall_elevation_mm)} onChange={v => setP(prev => ({ ...prev, wall_elevation_mm: v }))} />}
            <NumberField label={t('settings.heightsDrawerSmall')} value={num(p.drawer_small_mm)} onChange={v => setDerived('drawer_small_mm', v)} />
            <NumberField label={t('settings.heightsDrawerBig')} value={num(p.drawer_big_mm)} onChange={v => setDerived('drawer_big_mm', v)} />
          </div>
        </div>
        <div style={{ flex: '0 1 220px' }}>
          <HeightSketch standard={p} />
        </div>
      </div>
      {error && <div style={{ fontSize: 12, color: '#c33', margin: '4px 0 10px' }}>{t(`settings.heightsError_${error}`)}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={done} disabled={!!error} style={btn(true, !!error)}>{t('settings.heightsDone')}</button>
        <button type="button" onClick={onCancel} style={btn(false, false)}>{t('common.cancel')}</button>
      </div>
    </div>
  )
}

export default function CabinetHeightsCard() {
  const { t } = useTranslation()
  const canEdit = ['owner', 'admin'].includes(getRole())
  const { standards, defaultId, loaded } = useHeightStandards()
  const [editing, setEditing] = useState(null) // { index, preset } -- index -1 = new
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })

  const save = async (nextList, nextDefault) => {
    setSaving(true); setMessage({ text: '', error: false })
    try {
      await saveHeightStandards(nextList, nextDefault)
      setMessage({ text: t('settings.heightsSaved'), error: false })
      setEditing(null)
    } catch (err) {
      setMessage({ text: `${t('settings.heightsSaveError')}: ${err.message}`, error: true })
    }
    setSaving(false)
  }

  const onDone = preset => {
    const list = editing.index < 0 ? [...standards, preset] : standards.map((s, i) => (i === editing.index ? preset : s))
    save(list, defaultId)
  }
  const remove = id => {
    if (!window.confirm(t('settings.heightsDeleteConfirm'))) return
    const list = standards.filter(s => s.id !== id)
    save(list, defaultId === id ? list[0].id : defaultId)
  }

  const small = { padding: '4px 10px', background: '#fff', border: '1.5px solid #E0DAD4', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600, color: DARK }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', marginTop: 20 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: DARK }}>{t('settings.heightsTitle')}</h2>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 16 }}>{t('settings.heightsDesc')}</div>
      {!loaded ? (
        <div style={{ color: '#bbb', fontSize: 13 }}>{t('common.loading')}</div>
      ) : (
        <>
          {standards.map((s, i) => (editing && editing.index === i ? (
            <PresetEditor key={s.id} initial={editing.preset} takenIds={standards.map(x => x.id)} onCancel={() => setEditing(null)} onDone={onDone} />
          ) : (
            <div key={s.id} style={{ border: `1.5px solid ${s.id === defaultId ? ACCENT : '#E0DAD4'}`, borderRadius: 10, padding: 14, marginBottom: 10, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ flex: '1 1 220px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{s.name}</span>
                  {s.id === defaultId && <span style={{ fontSize: 10, fontWeight: 700, color: ACCENT, background: ACCENT + '15', padding: '2px 6px', borderRadius: 4 }}>{t('settings.heightsDefault')}</span>}
                </div>
                <div style={{ fontSize: 12, color: '#555', lineHeight: 1.6 }}>
                  {t('settings.heightsSummary', { base: s.base_height_mm, skirting: s.skirting_height_mm, tall: s.tall_height_mm })}<br />
                  {t('settings.heightsWallSummary', { walls: s.wall_heights_mm.map(h => (h === s.default_wall_height_mm ? `${h}★` : h)).join(' · ') })}<br />
                  {s.wall_mount === 'top_line'
                    ? t('settings.heightsTopLineSummary', { mm: wallTopFor(s) })
                    : t('settings.heightsFixedBottomSummary', { mm: s.wall_elevation_mm })}
                  {' · '}{t('settings.heightsDrawerSummary', { small: s.drawer_small_mm, big: s.drawer_big_mm })}
                </div>
                {canEdit && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    <button type="button" style={small} disabled={saving} onClick={() => setEditing({ index: i, preset: { ...s } })}>{t('settings.heightsEdit')}</button>
                    {s.id !== defaultId && <button type="button" style={small} disabled={saving} onClick={() => save(standards, s.id)}>{t('settings.heightsSetDefault')}</button>}
                    {standards.length > 1 && <button type="button" style={{ ...small, color: '#c33' }} disabled={saving} onClick={() => remove(s.id)}>{t('settings.heightsDelete')}</button>}
                  </div>
                )}
              </div>
              <div style={{ flex: '0 0 160px' }}><HeightSketch standard={s} /></div>
            </div>
          )))}
          {editing && editing.index < 0 && (
            <PresetEditor initial={editing.preset} takenIds={standards.map(x => x.id)} onCancel={() => setEditing(null)} onDone={onDone} />
          )}
          {message.text && <div style={{ fontSize: 12, color: message.error ? '#c33' : '#3a3', margin: '4px 0 10px' }}>{message.text}</div>}
          {canEdit ? (
            !editing && standards.length < MAX_HEIGHT_STANDARDS && (
              <button type="button" onClick={() => setEditing({ index: -1, preset: newPreset() })} disabled={saving}
                style={{ padding: '8px 14px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                + {t('settings.heightsAdd')}
              </button>
            )
          ) : (
            <div style={{ fontSize: 11, color: '#999' }}>{t('settings.heightsAdminOnly')}</div>
          )}
        </>
      )}
    </div>
  )
}
