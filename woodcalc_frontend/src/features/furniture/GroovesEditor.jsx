import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import { FACES, MAX_BIT_NAME, V_ANGLES, fmt, labelOf, referenceArcIndex } from './features'
import {
  addSegment, featureSummary, hasCurve, hasPath, newFeature, outlineBox, pathPoints, pathSegments, removeAt, removeSegment,
  replaceAt, segmentRadius, setField, setPathPoint, setSegmentArc, setSegmentKind,
} from './grooveOps'
import { parseOutline } from './outline'
import { fitView, outlinePath, segmentPath, toModel, toScreen, zoomAt } from './svgOutline'
import { useGroovesEditor } from './useGroovesEditor'
import { Segmented, TypedField } from './OutlinePanel'
import { ACCENT, TOUCH, button, card, danger, heading, inputStyle, labelStyle, row } from './ui'

const HIT_PX = 22
const DOT_PX = 9
const ERROR = '#c0392b'
const GROOVE = '#7a5a36'

function svgPoint(svg, e) {
  const r = svg.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}

const piecePath = (segs) => segs.map((s, i) => {
  const d = segmentPath(s)
  return i === 0 ? d : d.replace(/^M[^L]*/, '')
}).join('')

function errorText(t, language, error) {
  if (!error) return ''
  if (language === 'en') return error.message
  const key = `furnitureGrooves.errors.${error.code}`
  const text = t(key)
  return text === key ? error.message : text
}

function BitField({ title, value, onCommit, disabled }) {
  const [text, setText] = useState(value || '')
  useEffect(() => { setText(value || '') }, [value])
  const commit = () => { if (text.trim() !== (value || '')) onCommit(text.trim().slice(0, MAX_BIT_NAME)) }
  return (
    <label style={{ flex: '1 1 160px', minWidth: 140 }}>
      <span style={labelStyle}>{title}</span>
      <input type="text" value={text} disabled={disabled} maxLength={MAX_BIT_NAME} style={inputStyle} data-testid="groove-bit"
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } else if (e.key === 'Escape') setText(value || '') }} />
    </label>
  )
}

function Field({ title, children }) {
  return (
    <div style={{ marginTop: 8 }}>
      <span style={labelStyle}>{title}</span>
      {children}
    </div>
  )
}

function FeatureForm({ feature, index, summary, curved, readOnly, onChange, selectedPoint, setSelectedPoint }) {
  const { t } = useTranslation()
  const set = (key, value) => onChange(setField(feature, key, value))
  const isArray = feature.type === 'flute_array'
  const profiles = feature.type === 'groove' ? ['flat', 'round'] : ['v', 'flat', 'round']
  const fill = feature.count == null
  return (
    <div data-testid="groove-form">
      {feature.type !== 'flute_array' && (
        <Field title={t('furnitureGrooves.kind')}>
          <Segmented disabled={readOnly} value={feature.type} onChange={(v) => set('type', v)}
            options={[['v_groove', t('furnitureGrooves.types.v_groove')], ['groove', t('furnitureGrooves.types.groove')]]} />
        </Field>
      )}
      {feature.type !== 'v_groove' && (
        <Field title={t('furnitureGrooves.profile')}>
          <Segmented disabled={readOnly} value={feature.profile} onChange={(v) => set('profile', v)}
            options={profiles.map((p) => [p, t(`furnitureGrooves.profiles.${p}`)])} />
        </Field>
      )}
      {feature.profile === 'v' && (
        <Field title={t('furnitureGrooves.vAngle')}>
          <Segmented disabled={readOnly} value={feature.angle} onChange={(v) => set('angle', v)}
            options={V_ANGLES.map((a) => [a, `${a}°`])} />
        </Field>
      )}
      <div style={{ ...row, marginTop: 8 }}>
        <TypedField title={t('furnitureGrooves.depth')} value={feature.depth} min={0.01} disabled={readOnly} testId="groove-depth"
          onCommit={(v) => set('depth', v)} />
        {feature.profile !== 'v' && (
          <TypedField title={t(feature.profile === 'round' ? 'furnitureGrooves.bitDiameter' : 'furnitureGrooves.width')} value={feature.width}
            min={0.01} disabled={readOnly} testId="groove-width" onCommit={(v) => set('width', v)} />
        )}
      </div>
      <div style={{ ...row, marginTop: 8 }}>
        <BitField title={t('furnitureGrooves.bit')} value={feature.bit} disabled={readOnly} onCommit={(v) => set('bit', v)} />
      </div>
      <Field title={t('furnitureGrooves.face')}>
        <Segmented disabled={readOnly} value={feature.face} onChange={(v) => set('face', v)}
          options={FACES.map((f) => [f, t(`furnitureGrooves.faces.${f}`)])} />
      </Field>
      {isArray && (
        <>
          <div style={{ ...row, marginTop: 8 }}>
            <TypedField title={t('furnitureGrooves.spacing')} value={feature.spacing} min={0.01} disabled={readOnly} testId="groove-spacing"
              onCommit={(v) => set('spacing', v)} />
          </div>
          <Field title={t('furnitureGrooves.layout')}>
            <Segmented disabled={readOnly} value={fill ? 'fill' : 'count'}
              onChange={(v) => set('count', v === 'fill' ? null : Math.max(1, summary?.count || 1))}
              options={[['fill', t('furnitureGrooves.fill')], ['count', t('furnitureGrooves.count')]]} />
          </Field>
          {!fill && (
            <div style={{ ...row, marginTop: 8 }}>
              <TypedField title={t('furnitureGrooves.count')} value={feature.count} min={1} disabled={readOnly} testId="groove-count"
                onCommit={(v) => (Number.isInteger(v) ? set('count', v) : false)} />
            </div>
          )}
          <Field title={t('furnitureGrooves.direction')}>
            <Segmented disabled={readOnly} value={feature.direction} onChange={(v) => set('direction', v)}
              options={['vertical', 'horizontal', 'angle'].map((d) => [d, t(`furnitureGrooves.directions.${d}`)])} />
          </Field>
          {feature.direction === 'angle' && (
            <div style={{ ...row, marginTop: 8 }}>
              <TypedField title={t('furnitureGrooves.directionAngle')} value={feature.direction_angle} disabled={readOnly} testId="groove-direction-angle"
                onCommit={(v) => set('direction_angle', v)} />
            </div>
          )}
          <Field title={t('furnitureGrooves.spacingAlong')}>
            <Segmented disabled={readOnly} value={feature.spacing_along} onChange={(v) => set('spacing_along', v)}
              options={[['straight', t('furnitureGrooves.along.straight')], ['arc', t('furnitureGrooves.along.arc')]]} />
          </Field>
          {feature.spacing_along === 'arc' && !curved && (
            <div style={{ fontSize: 12, color: ERROR, marginTop: 4 }}>{t('furnitureGrooves.needsCurve')}</div>
          )}
          <div style={{ ...row, marginTop: 8 }}>
            <TypedField title={t('furnitureGrooves.offset')} value={feature.offset} min={0} disabled={readOnly} testId="groove-offset"
              onCommit={(v) => set('offset', v)} />
            <button type="button" style={button} disabled={readOnly || feature.offset == null} onClick={() => set('offset', null)}>
              {t('furnitureGrooves.centre')}
            </button>
          </div>
        </>
      )}
      {hasPath(feature) && (
        <PathFields feature={feature} readOnly={readOnly} onChange={onChange} selectedPoint={selectedPoint} setSelectedPoint={setSelectedPoint} />
      )}
      {summary && (
        <div style={{ marginTop: 10, fontSize: 13, color: '#3b3026' }} data-testid="groove-summary">
          {t('furnitureGrooves.summary', { count: summary.count, length: fmt(summary.length), width: fmt(summary.cutWidth) })}
        </div>
      )}
      <div style={{ fontSize: 11, color: '#9a8d7e', marginTop: 4 }}>{labelOf(feature, index)} · {feature.id}</div>
    </div>
  )
}

function PathFields({ feature, readOnly, onChange, selectedPoint, setSelectedPoint }) {
  const { t } = useTranslation()
  const pts = pathPoints(feature)
  return (
    <div style={{ marginTop: 10 }} data-testid="groove-path">
      <span style={labelStyle}>{t('furnitureGrooves.path')}</span>
      {pts.map((p, k) => {
        const seg = k > 0 ? feature.path.segments[k - 1] : null
        const sel = selectedPoint === k
        return (
          <div key={k} style={{ border: `1px solid ${sel ? ACCENT : '#ece5da'}`, borderRadius: 8, padding: 6, marginTop: 6 }}
            onFocus={() => setSelectedPoint(k)}>
            <div style={{ fontSize: 12, color: '#7a6d5f' }}>{k === 0 ? t('furnitureGrooves.start') : t('furnitureGrooves.point', { n: k })}</div>
            <div style={row}>
              <TypedField title="X" value={p[0]} disabled={readOnly} testId={`groove-point-${k}-x`} onCommit={(v) => onChange(setPathPoint(feature, k, [v, p[1]]))} />
              <TypedField title="Y" value={p[1]} disabled={readOnly} testId={`groove-point-${k}-y`} onCommit={(v) => onChange(setPathPoint(feature, k, [p[0], v]))} />
            </div>
            {seg && (
              <div style={{ ...row, marginTop: 6 }}>
                <div style={{ flex: '1 1 160px' }}>
                  <Segmented disabled={readOnly} value={seg.type} onChange={(v) => onChange(setSegmentKind(feature, k - 1, v))}
                    options={[['line', t('furnitureGrooves.line')], ['arc', t('furnitureGrooves.arc')]]} />
                </div>
                {seg.type === 'arc' && (
                  <>
                    <TypedField title={t('furnitureGrooves.radius')} value={segmentRadius(feature, k - 1)} min={0.01} disabled={readOnly}
                      onCommit={(v) => onChange(setSegmentArc(feature, k - 1, { radius: v }))} />
                    <button type="button" style={button} disabled={readOnly}
                      onClick={() => onChange(setSegmentArc(feature, k - 1, { clockwise: !seg.clockwise }))}>
                      {t('furnitureGrooves.flip')}
                    </button>
                  </>
                )}
                {feature.path.segments.length > 1 && (
                  <button type="button" style={danger} disabled={readOnly} onClick={() => onChange(removeSegment(feature, k - 1))}>
                    {t('furnitureGrooves.removePoint')}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      <button type="button" style={{ ...button, marginTop: 6 }} disabled={readOnly} onClick={() => onChange(addSegment(feature))}>
        {t('furnitureGrooves.addPoint')}
      </button>
    </div>
  )
}

export default function GroovesEditor({ part, onChange, readOnly = false, height = 560 }) {
  const { t, language } = useTranslation()
  const svgRef = useRef(null)
  const wrapRef = useRef(null)
  const [size, setSize] = useState({ width: 800, height })
  const [view, setView] = useState(null)
  const userViewRef = useRef(false)
  const [selected, setSelected] = useState(0)
  const [selectedPoint, setSelectedPoint] = useState(null)
  const gestureRef = useRef(null)
  const pointersRef = useRef(new Map())
  const outline = part.outline
  const thickness = Number(part.thickness)
  const editor = useGroovesEditor(part.features, { outline, thickness, onChange })
  const { current, result } = editor
  const lastGoodRef = useRef(null)
  if (result.resolved) lastGoodRef.current = result.resolved
  const resolved = result.resolved || lastGoodRef.current || []
  const feature = current[selected] || null
  const curved = useMemo(() => hasCurve(outline), [outline])

  useEffect(() => { if (selected >= current.length && current.length) setSelected(current.length - 1) }, [selected, current.length])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([entry]) => setSize({ width: Math.max(200, entry.contentRect.width), height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [height])

  const fit = useCallback(() => setView(fitView(outlineBox(outline), size.width, size.height)), [outline, size.width, size.height])
  useEffect(() => { if (!userViewRef.current) fit() }, [fit])
  const refit = () => { userViewRef.current = false; fit() }

  const v = useMemo(() => view || { scale: 0.5, ox: 60, oy: height - 60 }, [view, height])
  const shape = useMemo(() => { try { return outlinePath(outline) } catch { return '' } }, [outline])
  const arcEdge = useMemo(() => {
    if (!feature || feature.type !== 'flute_array' || feature.spacing_along !== 'arc') return null
    const k = referenceArcIndex(outline, feature)
    if (k < 0) return null
    try { return segmentPath(parseOutline(outline).contour[k]) } catch { return null }
  }, [outline, feature])

  const commitFeature = (next) => editor.commit(replaceAt(current, selected, next))
  const add = (type) => {
    const f = newFeature(type, current, outline)
    if (editor.commit([...current, f])) { setSelected(current.length); setSelectedPoint(null) }
  }
  const remove = () => {
    if (!feature) return
    editor.commit(removeAt(current, selected))
    setSelected((s) => Math.max(0, s - 1))
    setSelectedPoint(null)
  }

  const onBackgroundDown = (e) => {
    const p = svgPoint(svgRef.current, e)
    svgRef.current?.setPointerCapture?.(e.pointerId)
    pointersRef.current.set(e.pointerId, p)
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()]
      gestureRef.current = { type: 'pinch', dist: Math.hypot(a[0] - b[0], a[1] - b[1]), view: v, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
      return
    }
    gestureRef.current = { type: 'pan', start: p, view: v, moved: false }
  }

  const onPointDown = (e, k) => {
    e.stopPropagation()
    setSelectedPoint(k)
    if (readOnly) return
    svgRef.current?.setPointerCapture?.(e.pointerId)
    pointersRef.current.set(e.pointerId, svgPoint(svgRef.current, e))
    gestureRef.current = { type: 'point', k, base: current, feature, moved: false }
  }

  const onGrooveDown = (e, i) => {
    e.stopPropagation()
    setSelected(i)
    setSelectedPoint(null)
  }

  const onPointerMove = (e) => {
    const g = gestureRef.current
    if (!g || !svgRef.current) return
    const p = svgPoint(svgRef.current, e)
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, p)
    if (g.type === 'pinch') {
      if (pointersRef.current.size < 2) return
      const [a, b] = [...pointersRef.current.values()]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1])
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const z = zoomAt(g.view, g.mid, d / (g.dist || 1))
      userViewRef.current = true
      setView({ ...z, ox: z.ox + mid[0] - g.mid[0], oy: z.oy + mid[1] - g.mid[1] })
      return
    }
    if (g.type === 'pan') {
      g.moved = g.moved || Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) > 4
      if (g.moved) userViewRef.current = true
      setView({ ...g.view, ox: g.view.ox + p[0] - g.start[0], oy: g.view.oy + p[1] - g.start[1] })
      return
    }
    g.moved = true
    const m = toModel(v, p)
    const step = 1
    editor.preview(replaceAt(g.base, selected, setPathPoint(g.feature, g.k, [Math.round(m[0] / step) * step, Math.round(m[1] / step) * step])))
  }

  const onPointerUp = (e) => {
    pointersRef.current.delete(e.pointerId)
    const g = gestureRef.current
    if (!g) return
    if (g.type === 'pinch') {
      if (pointersRef.current.size === 0) gestureRef.current = null
      return
    }
    gestureRef.current = null
    if (g.type === 'pan') return
    if (g.moved && editor.draft) editor.commit(editor.draft)
    else editor.cancel()
  }

  const onWheel = useCallback((e) => {
    e.preventDefault()
    const svg = svgRef.current
    if (!svg) return
    userViewRef.current = true
    setView((cur) => zoomAt(cur || v, svgPoint(svg, e), Math.exp(-e.deltaY * 0.0015)))
  }, [v])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return undefined
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [onWheel])

  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) editor.redo()
      else editor.undo()
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      editor.redo()
    }
  }

  const error = result.error
  const errorIndex = error?.detail?.feature
  const errorPoint = error?.detail?.point
  const summaries = result.resolved ? result.resolved.map(featureSummary) : []
  const totals = summaries.reduce((s, x) => ({ count: s.count + x.count, length: s.length + x.length }), { count: 0, length: 0 })
  const errorFeature = errorIndex != null ? current[errorIndex] : null

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'stretch' }} onKeyDown={onKeyDown}>
      <div ref={wrapRef} style={{ flex: '1000 1 480px', minWidth: 280, position: 'sticky', top: 8, alignSelf: 'flex-start' }}>
        <svg ref={svgRef} width="100%" height={height} tabIndex={0}
          style={{ display: 'block', background: '#fbfaf7', border: '1px solid #e6dfd4', borderRadius: 10, touchAction: 'none', userSelect: 'none', outline: 'none' }}
          onPointerDown={onBackgroundDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          data-testid="grooves-editor">
          <g transform={`translate(${v.ox} ${v.oy}) scale(${v.scale} ${-v.scale})`}>
            <path d={shape} fill="#ead9bd" fillRule="evenodd" stroke="#5c4a33" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
            {arcEdge && <path d={arcEdge} fill="none" stroke="#2f6f8f" strokeWidth={4} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
            {resolved.map((r) => {
              const isSel = r.index === selected
              const stale = !result.resolved
              const back = r.feature.face === 'back'
              const color = isSel ? ACCENT : GROOVE
              return (
                <g key={`f${r.index}`} opacity={stale ? 0.35 : 1} data-groove-feature={r.index}>
                  {r.grooves.map((gr, gi) => gr.pieces.map((segs, pi) => {
                    const d = piecePath(segs)
                    return (
                      <g key={`${gi}-${pi}`}>
                        <path d={d} fill="none" stroke={color} strokeOpacity={back ? 0.25 : 0.45} strokeWidth={Math.round(r.cutWidth * 100) / 100} strokeLinecap="butt" />
                        <path d={d} fill="none" stroke={color} strokeWidth={1} strokeDasharray={back ? '4 3' : undefined} vectorEffect="non-scaling-stroke" />
                        <path d={d} fill="none" stroke="transparent" strokeWidth={HIT_PX} vectorEffect="non-scaling-stroke"
                          style={{ cursor: 'pointer' }} onPointerDown={(e) => onGrooveDown(e, r.index)} />
                      </g>
                    )
                  }))}
                </g>
              )
            })}
            {errorFeature && hasPath(errorFeature) && (
              <path d={piecePath(pathSegments(errorFeature))} fill="none" stroke={ERROR} strokeWidth={2} vectorEffect="non-scaling-stroke" />
            )}
          </g>
          {feature && hasPath(feature) && pathPoints(feature).map((p, k) => {
            const s = toScreen(v, p)
            const isSel = selectedPoint === k
            return (
              <g key={`p${k}`} onPointerDown={(e) => onPointDown(e, k)} style={{ cursor: 'move' }} data-groove-point={k}>
                <circle cx={s[0]} cy={s[1]} r={HIT_PX} fill={isSel ? 'rgba(200,144,42,0.12)' : 'transparent'} />
                <circle cx={s[0]} cy={s[1]} r={DOT_PX} fill={isSel ? ACCENT : '#fff'} stroke="#5c4a33" strokeWidth={2} />
              </g>
            )
          })}
          {errorPoint && (() => {
            const s = toScreen(v, errorPoint)
            return <circle cx={s[0]} cy={s[1]} r={12} fill="none" stroke={ERROR} strokeWidth={3} pointerEvents="none" />
          })()}
          <text x={12} y={22} fontSize={14} fill="#3b3026" pointerEvents="none" data-testid="groove-totals">
            {t('furnitureGrooves.totals', { count: totals.count, length: fmt(totals.length) })}
          </text>
        </svg>
      </div>
      <div style={{ flex: '1 1 300px', minWidth: 260, maxWidth: '100%' }} data-testid="grooves-panel">
        <div style={card}>
          <h4 style={heading}>{t('furnitureGrooves.title')}</h4>
          {error && (
            <div role="alert" style={{ color: ERROR, fontSize: 13, marginBottom: 8 }} data-testid="groove-error">
              {errorText(t, language, error)}
              {language !== 'en' && <div style={{ fontSize: 11, color: '#9a8d7e' }} dir="ltr">{error.message}</div>}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" style={button} disabled={readOnly || !editor.canUndo} onClick={editor.undo}>{t('furnitureEditor.undo')}</button>
            <button type="button" style={button} disabled={readOnly || !editor.canRedo} onClick={editor.redo}>{t('furnitureEditor.redo')}</button>
            <button type="button" style={button} onClick={refit}>{t('furnitureGrooves.fit')}</button>
          </div>
          {!readOnly && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              <button type="button" style={button} onClick={() => add('flute_array')} data-testid="add-groove-array">{t('furnitureGrooves.addArray')}</button>
              <button type="button" style={button} onClick={() => add('v_groove')} data-testid="add-v-groove">{t('furnitureGrooves.addVGroove')}</button>
              <button type="button" style={button} onClick={() => add('groove')} data-testid="add-groove">{t('furnitureGrooves.addGroove')}</button>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
            {current.map((f, i) => (
              <button key={f.id || i} type="button" onClick={() => { setSelected(i); setSelectedPoint(null) }}
                style={{ ...button, minHeight: TOUCH, textAlign: 'start', borderColor: i === selected ? ACCENT : i === errorIndex ? ERROR : '#ddd6cc', fontWeight: i === selected ? 700 : 400 }}
                data-testid={`groove-item-${i}`}>
                {t(`furnitureGrooves.types.${f.type}`)} {i + 1}
                {summaries[i] ? ` · ${t('furnitureGrooves.itemSummary', { count: summaries[i].count, length: fmt(summaries[i].length) })}` : ''}
              </button>
            ))}
            {!current.length && <div style={{ fontSize: 13, color: '#7a6d5f' }}>{t('furnitureGrooves.empty')}</div>}
          </div>
        </div>
        {feature && (
          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h4 style={{ ...heading, margin: 0 }}>{t(`furnitureGrooves.types.${feature.type}`)} {selected + 1}</h4>
              {!readOnly && <button type="button" style={danger} onClick={remove} data-testid="remove-groove">{t('furnitureGrooves.remove')}</button>}
            </div>
            <FeatureForm key={selected} feature={feature} index={selected} summary={summaries[selected]} curved={curved} readOnly={readOnly}
              onChange={commitFeature} selectedPoint={selectedPoint} setSelectedPoint={setSelectedPoint} />
          </div>
        )}
      </div>
    </div>
  )
}
