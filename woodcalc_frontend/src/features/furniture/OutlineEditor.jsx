import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import {
  addHole, baseBox, contourTarget, getLoop, holeCenter, holeTarget, insertVertex, loopVertices, moveHole, moveVertex,
  segmentShape, setSagitta,
} from './editorOps'
import { snapPoint, snapTargets } from './snapping'
import { fitView, loopPath, outlinePath, segmentPath, toModel, toScreen, zoomAt } from './svgOutline'
import { useOutlineEditor } from './useOutlineEditor'
import OutlinePanel from './OutlinePanel'

export const HANDLE_HIT_PX = 22
const HANDLE_DOT_PX = 9
const MID_DOT_PX = 7
const SNAP_PX = 14
const STRAIGHTEN_PX = 10
const DOUBLE_TAP_MS = 350
const ACCENT = '#C8902A'
const ERROR = '#c0392b'

const sameTarget = (a, b) => a && b && a.kind === b.kind && a.index === b.index
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]

function chordOffset(p0, p1, p) {
  const d = sub(p1, p0)
  const n = Math.hypot(d[0], d[1]) || 1
  return (-(d[1]) * (p[0] - p0[0]) + d[0] * (p[1] - p0[1])) / n
}

function svgPoint(svg, e) {
  const r = svg.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}

export default function OutlineEditor({ value, onChange, partEdges = [], readOnly = false, height = 560 }) {
  const { t } = useTranslation()
  const svgRef = useRef(null)
  const wrapRef = useRef(null)
  const [size, setSize] = useState({ width: 800, height })
  const [view, setView] = useState(null)
  const userViewRef = useRef(false)
  const [selection, setSelection] = useState(null)
  const [snap, setSnap] = useState({ enabled: true, grid: 10 })
  const [snapMark, setSnapMark] = useState(null)
  const gestureRef = useRef(null)
  const pointersRef = useRef(new Map())
  const lastTapRef = useRef({ time: 0, key: null })

  const onShift = useCallback((shift) => {
    setView((v) => (v ? { ...v, ox: v.ox - shift[0] * v.scale, oy: v.oy + shift[1] * v.scale } : v))
  }, [])
  const editor = useOutlineEditor(value, { onChange, onShift })
  const { current, result } = editor

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([entry]) => setSize({ width: Math.max(200, entry.contentRect.width), height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [height])

  const fit = useCallback(() => {
    try {
      setView(fitView(baseBox(editor.source), size.width, size.height))
    } catch {
      setView({ scale: 0.5, ox: 60, oy: size.height - 60 })
    }
  }, [editor.source, size.width, size.height])

  useEffect(() => { if (!view) fit() }, [view, fit])

  const fitRef = useRef(fit)
  fitRef.current = fit
  useEffect(() => { if (!userViewRef.current) fitRef.current() }, [size.width, size.height])

  const refit = useCallback(() => {
    userViewRef.current = false
    fit()
  }, [fit])

  const v = useMemo(() => view || { scale: 0.5, ox: 60, oy: height - 60 }, [view, height])
  const mm = (px) => px / v.scale

  const shift = result.ok ? result.shift : [0, 0]
  const resolvedPath = useMemo(() => (result.ok ? outlinePath(result.outline) : ''), [result])
  const basePath = useMemo(() => loopPath(current.contour), [current.contour])

  const loops = useMemo(() => {
    const out = [{ target: contourTarget(), raw: current.contour }]
    ;(current.holes || []).forEach((h, k) => { if (h.type === 'free') out.push({ target: holeTarget(k), raw: h.contour }) })
    return out
  }, [current])

  const activeTarget = selection?.target || contourTarget()
  const editableLoops = loops.filter((l) => l.target.kind === 'contour' || sameTarget(l.target, activeTarget))

  const snapAt = (p, exclude) => {
    const g = gestureRef.current
    const targets = g?.targets || snapTargets(g?.base || current, { exclude, partEdges })
    if (g) g.targets = targets
    return snapPoint(p, targets, { radius: mm(SNAP_PX), grid: snap.grid, enabled: snap.enabled })
  }

  const beginDrag = (e, gesture) => {
    if (readOnly) return
    e.stopPropagation()
    svgRef.current?.setPointerCapture?.(e.pointerId)
    pointersRef.current.set(e.pointerId, svgPoint(svgRef.current, e))
    gestureRef.current = { ...gesture, base: editor.source, pointerId: e.pointerId, moved: false }
  }

  const onVertexDown = (e, target, vertex) => {
    setSelection({ kind: 'vertex', target, index: vertex })
    beginDrag(e, { type: 'vertex', target, vertex })
  }

  const onMidDown = (e, target, segment) => {
    setSelection({ kind: 'segment', target, index: segment })
    beginDrag(e, { type: 'mid', target, segment })
  }

  const onHoleDown = (e, k) => {
    const hole = current.holes[k]
    setSelection({ kind: 'hole', target: hole.type === 'free' ? holeTarget(k) : null, index: k })
    beginDrag(e, { type: 'hole', hole: k })
  }

  const onSegmentDown = (e, target, segment) => {
    e.stopPropagation()
    const now = Date.now()
    const key = `${target.kind}${target.index ?? ''}:${segment}`
    const point = toModel(v, svgPoint(svgRef.current, e))
    if (!readOnly && lastTapRef.current.key === key && now - lastTapRef.current.time < DOUBLE_TAP_MS) {
      lastTapRef.current = { time: 0, key: null }
      if (editor.commit(insertVertex(editor.source, target, segment, point))) setSelection({ kind: 'vertex', target, index: segment + 1 })
      return
    }
    lastTapRef.current = { time: now, key }
    setSelection({ kind: 'segment', target, index: segment })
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
    const model = toModel(v, p)
    if (g.type === 'vertex') {
      const s = snapAt(model, { target: g.target, vertex: g.vertex })
      setSnapMark(s.kind ? s : null)
      editor.preview(moveVertex(g.base, g.target, g.vertex, s.point))
    } else if (g.type === 'mid') {
      const loop = getLoop(g.base, g.target)
      const shape = segmentShape(loop, g.segment)
      const off = chordOffset(shape.p0, shape.p1, model)
      editor.preview(setSagitta(g.base, g.target, g.segment, Math.abs(off) < mm(STRAIGHTEN_PX) ? 0 : off))
      setSnapMark(null)
    } else if (g.type === 'hole') {
      const s = snapAt(model, { hole: g.hole })
      setSnapMark(s.kind ? s : null)
      editor.preview(moveHole(g.base, g.hole, s.point))
    }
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
    setSnapMark(null)
    if (g.type === 'pan') {
      if (!g.moved) setSelection(null)
      return
    }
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
    } else if (e.key === 'Escape') {
      setSelection(null)
    }
  }

  const addHoleAtCenter = (type) => {
    let center = [0, 0]
    try {
      const [x0, y0, x1, y1] = baseBox(editor.source)
      center = [(x0 + x1) / 2, (y0 + y1) / 2]
    } catch {
      center = toModel(v, [size.width / 2, size.height / 2])
    }
    const next = addHole(editor.source, type, center)
    if (editor.commit(next)) {
      const k = next.holes.length - 1
      setSelection({ kind: 'hole', target: type === 'free' ? holeTarget(k) : null, index: k })
    }
  }

  const gridLines = useMemo(() => {
    if (!snap.grid) return null
    let step = snap.grid
    while (step * v.scale < 8) step *= 10
    const [x0, y1] = toModel(v, [0, 0])
    const [x1, y0] = toModel(v, [size.width, size.height])
    const lines = []
    for (let x = Math.ceil(x0 / step) * step; x <= x1 && lines.length < 600; x += step) lines.push(['v', x, Math.round(x / step) % 10 === 0])
    for (let y = Math.ceil(y0 / step) * step; y <= y1 && lines.length < 1200; y += step) lines.push(['h', y, Math.round(y / step) % 10 === 0])
    return lines
  }, [snap.grid, v, size])

  const errorPoint = !result.ok && result.error?.detail?.point
  const errorHole = !result.ok ? result.error?.detail?.hole : undefined
  const dims = result.ok ? result.measure.bbox : null
  const sel = selection

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'stretch' }} onKeyDown={onKeyDown}>
      <div ref={wrapRef} style={{ flex: '1000 1 480px', minWidth: 280, position: 'relative' }}>
        <svg ref={svgRef} width="100%" height={height} tabIndex={0}
          style={{ display: 'block', background: '#fbfaf7', border: '1px solid #e6dfd4', borderRadius: 10, touchAction: 'none', userSelect: 'none', outline: 'none' }}
          onPointerDown={onBackgroundDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          data-testid="outline-editor">
          {gridLines && gridLines.map(([dir, at, major]) => {
            const s = dir === 'v' ? toScreen(v, [at, 0])[0] : toScreen(v, [0, at])[1]
            return dir === 'v'
              ? <line key={`v${at}`} x1={s} x2={s} y1={0} y2={size.height} stroke={major ? '#e7e0d4' : '#f1ece4'} strokeWidth={1} />
              : <line key={`h${at}`} y1={s} y2={s} x1={0} x2={size.width} stroke={major ? '#e7e0d4' : '#f1ece4'} strokeWidth={1} />
          })}
          <g transform={`translate(${v.ox} ${v.oy}) scale(${v.scale} ${-v.scale})`}>
            {result.ok && (
              <path d={resolvedPath} transform={`translate(${-shift[0]} ${-shift[1]})`} fill="#ead9bd" fillRule="evenodd"
                stroke="#5c4a33" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
            )}
            {(!result.ok || (current.corner_treatments || []).length > 0) && (
              <path d={basePath} fill="none" stroke={result.ok ? '#a8998a' : ERROR} strokeDasharray={result.ok ? '5 4' : undefined}
                strokeWidth={result.ok ? 1 : 2} vectorEffect="non-scaling-stroke" />
            )}
            {!result.ok && (current.holes || []).map((h, k) => (h.type === 'free' ? (
              <path key={`hp${k}`} d={loopPath(h.contour)} fill="none" stroke={errorHole === k ? ERROR : '#8a7a68'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            ) : null))}
          </g>
          {editableLoops.map(({ target, raw }) => raw.map((_, i) => {
            let shape
            try { shape = segmentShape(raw, i) } catch { return null }
            const d = segmentPath(shape)
            const isSel = sel?.kind === 'segment' && sameTarget(sel.target, target) && sel.index === i
            return (
              <g key={`s${target.kind}${target.index ?? ''}-${i}`} transform={`translate(${v.ox} ${v.oy}) scale(${v.scale} ${-v.scale})`}>
                {isSel && <path d={d} fill="none" stroke={ACCENT} strokeWidth={4} vectorEffect="non-scaling-stroke" />}
                <path d={d} fill="none" stroke="transparent" strokeWidth={HANDLE_HIT_PX * 2} vectorEffect="non-scaling-stroke"
                  style={{ cursor: 'pointer' }} onPointerDown={(e) => onSegmentDown(e, target, i)}
                  data-segment={i} />
              </g>
            )
          }))}
          {(current.holes || []).map((h, k) => {
            let c
            try { c = toScreen(v, holeCenter(h)) } catch { return null }
            const isSel = sel?.kind === 'hole' && sel.index === k
            return (
              <g key={`hc${k}`} onPointerDown={(e) => onHoleDown(e, k)} style={{ cursor: 'move' }} data-hole={k}>
                <circle cx={c[0]} cy={c[1]} r={HANDLE_HIT_PX} fill="transparent" />
                <path d={`M${c[0] - 8} ${c[1]}H${c[0] + 8}M${c[0]} ${c[1] - 8}V${c[1] + 8}`} stroke={isSel ? ACCENT : '#5c4a33'} strokeWidth={2} />
                <circle cx={c[0]} cy={c[1]} r={HANDLE_DOT_PX} fill="none" stroke={isSel ? ACCENT : '#5c4a33'} strokeWidth={1.5} />
              </g>
            )
          })}
          {editableLoops.map(({ target, raw }) => raw.map((_, i) => {
            let shape
            try { shape = segmentShape(raw, i) } catch { return null }
            const m = toScreen(v, shape.pointAt(shape.length / 2))
            const isArc = raw[i].type === 'arc'
            return (
              <g key={`m${target.kind}${target.index ?? ''}-${i}`} onPointerDown={(e) => onMidDown(e, target, i)} style={{ cursor: 'grab' }} data-mid={i}>
                <circle cx={m[0]} cy={m[1]} r={HANDLE_HIT_PX} fill="transparent" />
                <rect x={m[0] - MID_DOT_PX} y={m[1] - MID_DOT_PX} width={MID_DOT_PX * 2} height={MID_DOT_PX * 2} transform={`rotate(45 ${m[0]} ${m[1]})`}
                  fill={isArc ? ACCENT : '#fff'} stroke={ACCENT} strokeWidth={1.5} />
              </g>
            )
          }))}
          {editableLoops.map(({ target, raw }) => loopVertices(raw).map((p, i) => {
            const s = toScreen(v, p)
            const isSel = sel?.kind === 'vertex' && sameTarget(sel.target, target) && sel.index === i
            const treated = target.kind === 'contour' && (current.corner_treatments || []).some((c) => c.vertex === i)
            return (
              <g key={`v${target.kind}${target.index ?? ''}-${i}`} onPointerDown={(e) => onVertexDown(e, target, i)} style={{ cursor: 'move' }} data-vertex={i}>
                <circle cx={s[0]} cy={s[1]} r={HANDLE_HIT_PX} fill={isSel ? 'rgba(200,144,42,0.12)' : 'transparent'} />
                <circle cx={s[0]} cy={s[1]} r={HANDLE_DOT_PX} fill={isSel ? ACCENT : '#fff'} stroke={treated ? '#2f6f8f' : '#5c4a33'} strokeWidth={treated ? 3 : 2} />
              </g>
            )
          }))}
          {snapMark && (() => {
            const s = toScreen(v, snapMark.point)
            return (
              <g pointerEvents="none">
                <rect x={s[0] - 6} y={s[1] - 6} width={12} height={12} fill="none" stroke="#2f6f8f" strokeWidth={2} />
                <text x={s[0] + 10} y={s[1] - 10} fontSize={12} fill="#2f6f8f">{t(`furnitureEditor.snap.${snapMark.kind}`)}</text>
              </g>
            )
          })()}
          {errorPoint && (() => {
            const s = toScreen(v, [errorPoint[0] - shift[0], errorPoint[1] - shift[1]])
            return <circle cx={s[0]} cy={s[1]} r={12} fill="none" stroke={ERROR} strokeWidth={3} pointerEvents="none" />
          })()}
          {dims && (
            <text x={12} y={22} fontSize={14} fill="#3b3026" pointerEvents="none" data-testid="true-size">
              {t('furnitureEditor.trueSize', { width: dims.width, height: dims.height })}
            </text>
          )}
        </svg>
      </div>
      <OutlinePanel editor={editor} selection={sel} setSelection={setSelection} snap={snap} setSnap={setSnap}
        onFit={refit} onAddHole={addHoleAtCenter} readOnly={readOnly} />
    </div>
  )
}
