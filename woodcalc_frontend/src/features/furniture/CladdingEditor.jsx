import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { Segmented, TypedField } from './OutlinePanel'
import { DEFAULT_GAP_COLOR, otherCurveValue } from './cladding'
import { cutWidth, fmt } from './features'
import {
  formatWidths, groovePositions, parseWidths, setCurveBy, setCurved, setFlutes, setIn, setLayoutKind, setMode, setTrim,
} from './claddingOps'
import { useCladdingEditor } from './useCladdingEditor'
import { button, card, heading, inputStyle, labelStyle, row, TOUCH } from './ui'

const WOOD = '#d8cbb8'
const WOOD_EDGE = '#a8957a'
const TRIM_WOOD = '#c9b89d'
const WALL = '#f1ece4'
const FLUTE = '#8a6a46'
const DEFAULT_GROOVE = '#4a3520'
const MARGIN = 0.06

function errorText(t, language, error) {
  if (!error) return ''
  if (language === 'en') return error.message
  const key = `furnitureCladding.errors.${error.detail?.field || error.code}`
  const text = t(key)
  return text === key ? error.message : text
}

function OptionalField({ title, value, onCommit, disabled, testId }) {
  const shown = value == null ? '' : String(Math.round(value * 100) / 100)
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(shown); setBad(false) }, [shown])
  const commit = () => {
    if (text === shown) return
    if (text.trim() === '') { setBad(false); onCommit(null); return }
    const n = Number(text.replace(',', '.'))
    if (!Number.isFinite(n) || n < 0) { setBad(true); return }
    setBad(false)
    onCommit(n)
  }
  return (
    <label style={{ flex: '1 1 90px', minWidth: 90 }}>
      <span style={labelStyle}>{title}</span>
      <input type="text" inputMode="decimal" value={text} disabled={disabled} data-testid={testId}
        style={{ ...inputStyle, borderColor: bad ? '#c0392b' : '#ddd6cc' }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } else if (e.key === 'Escape') setText(shown) }} />
    </label>
  )
}

function TextInput({ title, value, onCommit, disabled, testId, parse = (v) => v, format = (v) => v || '' }) {
  const shown = format(value)
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(shown); setBad(false) }, [shown])
  const commit = () => {
    if (text === shown) return
    const v = parse(text)
    if (v === null) { setBad(true); return }
    setBad(false)
    onCommit(v)
  }
  return (
    <label style={{ flex: '1 1 160px', minWidth: 140 }}>
      <span style={labelStyle}>{title}</span>
      <input type="text" value={text} disabled={disabled} data-testid={testId}
        style={{ ...inputStyle, borderColor: bad ? '#c0392b' : '#ddd6cc' }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } else if (e.key === 'Escape') setText(shown) }} />
    </label>
  )
}

function Section({ title, children, testId }) {
  return (
    <div style={card} data-testid={testId}>
      <h4 style={heading}>{title}</h4>
      {children}
    </div>
  )
}

export function CladdingElevation({ result, params }) {
  const { t } = useTranslation()
  if (!result) return null
  const { geometry: g, parts } = result
  const total = g.developed
  const height = params.height
  const returns = parts.filter((p) => p.kind === 'left_return' || p.kind === 'right_return')
  const side = returns.length ? g.thickness : 0
  const pad = Math.max(total, height) * MARGIN
  const vx = -side - pad
  const vw = total + 2 * side + 2 * pad
  const vh = height + 2 * pad
  const y = (v) => height - v
  const gapColor = params.gap_color || null
  const sheet = parts.find((p) => p.kind === 'sheet')
  const hair = Math.max(total, height) / 500
  return (
    <svg viewBox={`${vx} ${-pad} ${vw} ${vh}`} style={{ width: '100%', maxHeight: '52vh', display: 'block', background: WALL, borderRadius: 8 }}
      role="img" aria-label={t('furnitureCladding.previewLabel')} data-testid="cladding-elevation">
      {result.extras.filter((e) => e.kind === 'backing').map((e, i) => (
        <rect key={`b${i}`} x={0} y={y(g.body_y + g.body_height)} width={total} height={g.body_height} fill={gapColor || DEFAULT_GROOVE} data-gap="backing" />
      ))}
      {result.strips.map((s, i) => (
        <rect key={`s${i}`} x={s.x} y={y(g.body_y + g.body_height)} width={s.width} height={g.body_height}
          fill={WOOD} stroke={WOOD_EDGE} strokeWidth={hair} data-strip={i + 1} />
      ))}
      {params.mode === 'strips' && params.gap?.treatment === 'insert' && result.strips.slice(0, -1).map((s, i) => (
        <rect key={`i${i}`} x={s.x + s.width} y={y(g.body_y + g.body_height)} width={params.gap.width} height={g.body_height}
          fill={gapColor || DEFAULT_GROOVE} data-gap="insert" />
      ))}
      {sheet && (
        <g data-testid="cladding-sheet">
          <rect x={0} y={y(g.body_y + g.body_height)} width={total} height={g.body_height} fill={WOOD} stroke={WOOD_EDGE} strokeWidth={hair} />
          {sheet.features.map((f) => {
            const w = Math.max(cutWidth(f), hair)
            const color = f.profile === 'v' ? (gapColor || DEFAULT_GROOVE) : FLUTE
            return groovePositions(f).map((x, k) => (
              <line key={`${f.id}-${k}`} x1={x} x2={x} y1={y(g.body_y)} y2={y(g.body_y + g.body_height)}
                stroke={color} strokeWidth={w} strokeOpacity={f.profile === 'v' ? 0.9 : 0.55} data-groove={f.profile} />
            ))
          })}
        </g>
      )}
      {parts.filter((p) => p.kind === 'strip').map((p, i) => p.features.map((f) => groovePositions(f).map((x, k) => (
        <line key={`f${i}-${f.id}-${k}`} x1={result.strips[i].x + x} x2={result.strips[i].x + x} y1={y(g.body_y)} y2={y(g.body_y + g.body_height)}
          stroke={FLUTE} strokeWidth={Math.max(cutWidth(f), hair)} strokeOpacity={0.55} data-groove="round" />
      ))))}
      {parts.filter((p) => p.kind === 'bottom_rail' || p.kind === 'top_rail').map((p) => (
        <rect key={p.kind} x={0} y={y(p.position.y + p.height)} width={total} height={p.height} fill={TRIM_WOOD} stroke={WOOD_EDGE} strokeWidth={hair} data-trim={p.kind} />
      ))}
      {returns.map((p) => (
        <rect key={p.kind} x={p.kind === 'left_return' ? -side : total} y={0} width={side} height={height} fill={WOOD_EDGE} data-trim={p.kind} />
      ))}
    </svg>
  )
}

export function CladdingPlan({ result }) {
  const { t } = useTranslation()
  if (!result || result.geometry.radius == null) return null
  const g = result.geometry
  const R = g.radius
  const half = (g.angle * Math.PI) / 360
  const convex = g.side === 'convex'
  const pad = Math.max(g.chord, g.depth) * 0.1
  const n = 48
  const pts = Array.from({ length: n + 1 }, (_, k) => {
    const phi = -half + (2 * half * k) / n
    const x = g.chord / 2 + R * Math.sin(phi)
    const z = R * Math.cos(phi) - R * Math.cos(half)
    return [x, convex ? -z : z]
  })
  const minY = convex ? -g.depth : 0
  const hair = g.chord / 300
  return (
    <svg viewBox={`${-pad} ${minY - pad} ${g.chord + 2 * pad} ${g.depth + 2 * pad}`} style={{ width: '100%', maxHeight: 180, display: 'block', marginTop: 8, background: WALL, borderRadius: 8 }}
      role="img" aria-label={t('furnitureCladding.planLabel')} data-testid="cladding-plan">
      <line x1={0} y1={0} x2={g.chord} y2={0} stroke="#9a8f82" strokeWidth={hair} strokeDasharray={`${hair * 6} ${hair * 4}`} />
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#7a5a36" strokeWidth={hair * 3} />
      <line x1={g.chord / 2} y1={0} x2={g.chord / 2} y2={convex ? -g.depth : g.depth} stroke="#c0612b" strokeWidth={hair} />
    </svg>
  )
}

export function CladdingBom({ bom, sheet, title }) {
  const { t } = useTranslation()
  return (
    <div style={card} data-testid="cladding-bom">
      <h4 style={heading}>{title || t('furnitureCladding.bom')}</h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <tbody>
          <tr><td>{t(sheet ? 'furnitureCladding.bomSheet' : 'furnitureCladding.bomStrips', { count: bom.pieces })}</td><td style={{ textAlign: 'end', fontFamily: 'monospace' }}>{fmt(bom.area_m2)} m²</td></tr>
          {bom.grooves.map((r) => (
            <tr key={`${r.bit}-${r.depth}`} data-bom-bit={r.bit}>
              <td>{t('furnitureCladding.bomGrooves', { bit: r.bit, depth: fmt(r.depth), count: r.count })}</td>
              <td style={{ textAlign: 'end', fontFamily: 'monospace' }}>{fmt(r.length_m)} m</td>
            </tr>
          ))}
          {bom.trim.map((r) => (
            <tr key={r.label}><td>{r.label}</td><td style={{ textAlign: 'end', fontFamily: 'monospace' }}>{fmt(r.length_m)} m</td></tr>
          ))}
          {bom.trim.length > 0 && <tr><td style={{ fontWeight: 700 }}>{t('furnitureCladding.bomTrimTotal')}</td><td style={{ textAlign: 'end', fontFamily: 'monospace', fontWeight: 700 }}>{fmt(bom.trim_m)} m</td></tr>}
          {bom.insert_m > 0 && <tr><td>{t('furnitureCladding.bomInserts')}</td><td style={{ textAlign: 'end', fontFamily: 'monospace' }}>{fmt(bom.insert_m)} m</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export default function CladdingEditor({ design, materials = [], minStrip, readOnly = false, onSave }) {
  const { t, language } = useTranslation()
  const editor = useCladdingEditor(design.parameters, { materials, minStrip, onSave })
  const { params, result, shown } = editor
  const set = (path, value) => editor.commit(setIn(params, path, value))
  const curve = params.curve
  const other = otherCurveValue(params.width, curve)
  const sheet = params.mode === 'sheet'
  const flutes = params.flutes
  const trim = params.trim || {}
  const g = shown?.result?.geometry
  const bom = shown?.result?.bom
  const disabled = readOnly

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }} data-testid="cladding-editor">
      <section style={{ flex: '2 1 420px', minWidth: 0, position: 'sticky', top: 8 }}>
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <h4 style={{ ...heading, margin: 0 }}>{g?.radius != null ? t('furnitureCladding.previewUnrolled') : t('furnitureCladding.preview')}</h4>
            {!readOnly && (
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" style={{ ...button, minWidth: TOUCH }} disabled={!editor.canUndo} onClick={editor.undo} data-testid="cladding-undo">{t('furnitureCladding.undo')}</button>
                <button type="button" style={{ ...button, minWidth: TOUCH }} disabled={!editor.canRedo} onClick={editor.redo} data-testid="cladding-redo">{t('furnitureCladding.redo')}</button>
              </div>
            )}
          </div>
          <CladdingElevation result={shown?.result} params={shown?.spec || params} />
          <CladdingPlan result={shown?.result} />
          {g && (
            <div style={{ fontSize: 13, color: '#5c4a33', marginTop: 8, lineHeight: 1.6 }} data-testid="cladding-summary">
              {t('furnitureCladding.summarySize', { width: fmt(g.chord), height: fmt(params.height), thickness: fmt(g.thickness) })}
              {g.radius != null && <> · {t('furnitureCladding.summaryCurve', { depth: fmt(g.depth), radius: fmt(g.radius), developed: fmt(g.developed), angle: fmt(g.angle) })}</>}
            </div>
          )}
          {result.error && (
            <div role="alert" style={{ marginTop: 8, fontSize: 13, color: '#c0392b' }} data-testid="cladding-error">{errorText(t, language, result.error)}</div>
          )}
          {!result.error && result.result.warnings.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingInlineStart: 18, fontSize: 13, color: '#8a5a12' }} data-testid="cladding-warnings">
              {result.result.warnings.map((w, i) => <li key={i} data-warning={w.code}>{w.message}</li>)}
            </ul>
          )}
        </div>
        {bom && <CladdingBom bom={bom} sheet={sheet} />}
      </section>

      <section style={{ flex: '1 1 320px', minWidth: 0 }}>
        <Section title={t('furnitureCladding.size')}>
          <div style={row}>
            <TypedField title={t('furnitureCladding.width')} value={params.width} min={1} disabled={disabled} testId="cladding-width" onCommit={(v) => set(['width'], v)} />
            <TypedField title={t('furnitureCladding.height')} value={params.height} min={1} disabled={disabled} testId="cladding-height" onCommit={(v) => set(['height'], v)} />
          </div>
          <div style={{ ...row, marginTop: 8 }}>
            <label style={{ flex: '1 1 200px', minWidth: 160 }}>
              <span style={labelStyle}>{t('furnitureBuilder.material')}</span>
              <select value={params.material ?? ''} disabled={disabled} style={inputStyle} data-testid="cladding-material"
                onChange={(e) => set(['material'], e.target.value ? Number(e.target.value) : null)}>
                <option value="">{t('furnitureBuilder.noMaterial')}</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.name}{m.board_thickness ? ` · ${m.board_thickness} mm` : ''}</option>)}
              </select>
            </label>
            <OptionalField title={t('furnitureCladding.thickness')} value={params.thickness} disabled={disabled} testId="cladding-thickness" onCommit={(v) => set(['thickness'], v || null)} />
          </div>
        </Section>

        <Section title={t('furnitureCladding.build')}>
          <Segmented value={params.mode} disabled={disabled} onChange={(m) => editor.commit(setMode(params, m))}
            options={[['strips', t('furnitureCladding.modeStrips')], ['sheet', t('furnitureCladding.modeSheet')]]} />
          <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 6 }}>{t(sheet ? 'furnitureCladding.modeSheetHint' : 'furnitureCladding.modeStripsHint')}</div>
        </Section>

        <Section title={t('furnitureCladding.layout')}>
          <Segmented value={params.layout?.count != null ? 'count' : 'widths'} disabled={disabled} onChange={(k) => editor.commit(setLayoutKind(params, k))}
            options={[['widths', t('furnitureCladding.layoutWidths')], ['count', t('furnitureCladding.layoutCount')]]} />
          <div style={{ ...row, marginTop: 8 }}>
            {params.layout?.count != null ? (
              <TypedField title={t('furnitureCladding.count')} value={params.layout.count} min={1} disabled={disabled} testId="cladding-count"
                onCommit={(v) => (Number.isInteger(v) ? set(['layout'], { count: v }) : false)} />
            ) : (
              <TextInput title={t('furnitureCladding.widths')} value={params.layout?.widths} disabled={disabled} testId="cladding-widths"
                parse={parseWidths} format={formatWidths} onCommit={(v) => set(['layout'], { widths: v })} />
            )}
          </div>
          <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 6 }}>{t('furnitureCladding.widthsHint')}</div>
        </Section>

        {sheet ? (
          <Section title={t('furnitureCladding.vgroove')}>
            <Segmented value={params.vgroove?.angle ?? 90} disabled={disabled} onChange={(a) => set(['vgroove', 'angle'], a)}
              options={[60, 90, 120].map((a) => [a, `${a}°`])} />
            <div style={{ ...row, marginTop: 8 }}>
              <TypedField title={t('furnitureCladding.depth')} value={params.vgroove?.depth} min={0} disabled={disabled} testId="cladding-vdepth" onCommit={(v) => set(['vgroove', 'depth'], v)} />
              <TextInput title={t('furnitureCladding.bit')} value={params.vgroove?.bit} disabled={disabled} testId="cladding-vbit" onCommit={(v) => set(['vgroove', 'bit'], v.trim().slice(0, 60))} />
            </div>
          </Section>
        ) : (
          <Section title={t('furnitureCladding.gap')}>
            <Segmented value={params.gap?.treatment || 'open'} disabled={disabled} onChange={(k) => set(['gap', 'treatment'], k)}
              options={[['open', t('furnitureCladding.gapOpen')], ['insert', t('furnitureCladding.gapInsert')]]} />
            <div style={{ ...row, marginTop: 8 }}>
              <TypedField title={t('furnitureCladding.gapWidth')} value={params.gap?.width ?? 0} min={0} disabled={disabled} testId="cladding-gap" onCommit={(v) => set(['gap', 'width'], v)} />
            </div>
          </Section>
        )}

        <Section title={t('furnitureCladding.curve')} testId="cladding-curve">
          <Segmented value={curve ? 'curved' : 'flat'} disabled={disabled} onChange={(k) => editor.commit(setCurved(params, k === 'curved'))}
            options={[['flat', t('furnitureCladding.flat')], ['curved', t('furnitureCladding.curved')]]} />
          {curve && (
            <>
              <div style={{ marginTop: 8 }}>
                <Segmented value={curve.side || 'convex'} disabled={disabled} onChange={(k) => set(['curve', 'side'], k)}
                  options={[['convex', t('furnitureCladding.convex')], ['concave', t('furnitureCladding.concave')]]} />
              </div>
              <div style={{ marginTop: 8 }}>
                <Segmented value={curve.by} disabled={disabled} onChange={(k) => editor.commit(setCurveBy(params, k))}
                  options={[['depth', t('furnitureCladding.byDepth')], ['radius', t('furnitureCladding.byRadius')]]} />
              </div>
              <div style={{ ...row, marginTop: 8 }}>
                <TypedField title={t(curve.by === 'depth' ? 'furnitureCladding.arcDepth' : 'furnitureCladding.radius')} value={curve[curve.by]} min={0}
                  disabled={disabled} testId="cladding-curve-value" onCommit={(v) => set(['curve', curve.by], v)} />
                <div style={{ flex: '1 1 90px', minWidth: 90 }}>
                  <span style={labelStyle}>{t(curve.by === 'depth' ? 'furnitureCladding.radius' : 'furnitureCladding.arcDepth')}</span>
                  <div style={{ ...inputStyle, background: '#f5f2ed', display: 'flex', alignItems: 'center' }} data-testid="cladding-curve-other">
                    {other == null ? '—' : `${fmt(other)} mm`}
                  </div>
                </div>
              </div>
              {g?.radius != null && <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 6 }}>{t('furnitureCladding.curveHint', { developed: fmt(g.developed) })}</div>}
            </>
          )}
        </Section>

        <Section title={t('furnitureCladding.flutes')} testId="cladding-flutes">
          <Segmented value={flutes ? 'on' : 'off'} disabled={disabled} onChange={(k) => editor.commit(setFlutes(params, k === 'on'))}
            options={[['off', t('furnitureCladding.none')], ['on', t('furnitureCladding.flutesOn')]]} />
          {flutes && (
            <>
              <div style={{ ...row, marginTop: 8 }}>
                <TypedField title={t('furnitureCladding.pitch')} value={flutes.pitch} min={0} disabled={disabled} testId="cladding-flute-pitch" onCommit={(v) => set(['flutes', 'pitch'], v)} />
                <TypedField title={t('furnitureCladding.fluteWidth')} value={flutes.width} min={0} disabled={disabled} testId="cladding-flute-width" onCommit={(v) => set(['flutes', 'width'], v)} />
                <TypedField title={t('furnitureCladding.depth')} value={flutes.depth} min={0} disabled={disabled} testId="cladding-flute-depth" onCommit={(v) => set(['flutes', 'depth'], v)} />
              </div>
              <div style={{ ...row, marginTop: 8 }}>
                <OptionalField title={t('furnitureCladding.bandStart')} value={flutes.start} disabled={disabled} onCommit={(v) => set(['flutes', 'start'], v || 0)} />
                <OptionalField title={t('furnitureCladding.bandEnd')} value={flutes.end} disabled={disabled} onCommit={(v) => set(['flutes', 'end'], v)} />
                <TextInput title={t('furnitureCladding.bit')} value={flutes.bit} disabled={disabled} onCommit={(v) => set(['flutes', 'bit'], v.trim().slice(0, 60))} />
              </div>
              <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 6 }}>{t('furnitureCladding.flutesHint')}</div>
            </>
          )}
        </Section>

        <Section title={t('furnitureCladding.trim')}>
          <div style={row}>
            <OptionalField title={t('furnitureCladding.topRail')} value={trim.top} disabled={disabled} testId="cladding-top-rail" onCommit={(v) => editor.commit(setTrim(params, 'top', v))} />
            <OptionalField title={t('furnitureCladding.bottomRail')} value={trim.bottom} disabled={disabled} testId="cladding-bottom-rail" onCommit={(v) => editor.commit(setTrim(params, 'bottom', v))} />
            <OptionalField title={t('furnitureCladding.returns')} value={trim.returns} disabled={disabled} testId="cladding-returns" onCommit={(v) => editor.commit(setTrim(params, 'returns', v))} />
          </div>
          <div style={{ fontSize: 12, color: '#7a6d5f', marginTop: 6 }}>{t('furnitureCladding.trimHint')}</div>
        </Section>

        <Section title={t('furnitureCladding.look')}>
          <Segmented value={params.gap_color ? 'dark' : 'wall'} disabled={disabled} onChange={(k) => set(['gap_color'], k === 'dark' ? DEFAULT_GAP_COLOR : null)}
            options={[['wall', t('furnitureCladding.gapsWall')], ['dark', t('furnitureCladding.gapsDark')]]} />
          {params.gap_color && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <input type="color" value={params.gap_color} disabled={disabled} data-testid="cladding-gap-color"
                style={{ width: TOUCH, height: TOUCH, padding: 0, border: '1px solid #ddd6cc', borderRadius: 8, background: '#fff' }}
                onChange={(e) => set(['gap_color'], e.target.value)} />
              <span style={{ fontSize: 13, color: '#5c4a33' }}>{t('furnitureCladding.gapColor')}</span>
            </label>
          )}
        </Section>
      </section>
    </div>
  )
}
