import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n/LanguageContext'
import {
  acceptActualSize, cornerOf, getLoop, holeTarget, insertVertex, loopVertices, moveVertex, removeHole, removeVertex,
  sagittaOf, segmentShape, setAllCorners, setCorner, setRadius, setSagitta, setSegmentKind, setSegmentLength, sizeReport,
  stretch, updateHole, HOLE_DEFAULTS,
} from './editorOps'

const ACCENT = '#C8902A'
const TOUCH = 44
const card = { background: '#fff', border: '1px solid #ece5da', borderRadius: 10, padding: '10px 12px', marginBottom: 10, minWidth: 0 }
const heading = { fontSize: 12, fontWeight: 700, color: '#5c4a33', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: 0.4 }
const labelStyle = { fontSize: 12, color: '#7a6d5f', display: 'block', marginBottom: 3 }
const inputStyle = { width: '100%', boxSizing: 'border-box', minHeight: TOUCH, padding: '8px 10px', border: '1px solid #ddd6cc', borderRadius: 8, fontSize: 16, background: '#fff' }
const button = { minHeight: TOUCH, padding: '8px 12px', border: '1px solid #ddd6cc', borderRadius: 8, background: '#fff', fontSize: 14, cursor: 'pointer' }
const primary = { ...button, background: ACCENT, borderColor: ACCENT, color: '#fff', fontWeight: 700 }
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }
const r2 = (v) => Math.round(v * 100) / 100

export function TypedField({ title, value, onCommit, disabled, min, testId }) {
  const shown = value == null || Number.isNaN(value) ? '' : String(r2(value))
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(shown); setBad(false) }, [shown])
  const commit = () => {
    if (text === shown) return
    const n = Number(String(text).replace(',', '.'))
    if (text === '' || !Number.isFinite(n) || (min != null && n < min) || onCommit(n) === false) {
      setBad(true)
      return
    }
    setBad(false)
  }
  return (
    <label style={{ flex: '1 1 90px', minWidth: 90 }}>
      <span style={labelStyle}>{title}</span>
      <input type="text" inputMode="decimal" value={text} disabled={disabled} data-testid={testId}
        style={{ ...inputStyle, borderColor: bad ? '#c0392b' : '#ddd6cc', background: disabled ? '#f5f2ed' : '#fff' }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } else if (e.key === 'Escape') setText(shown) }} />
    </label>
  )
}

function Segmented({ options, value, onChange, disabled }) {
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
      {options.map(([key, label]) => (
        <button key={key} type="button" disabled={disabled} onClick={() => onChange(key)}
          style={{ ...button, flex: 1, background: value === key ? ACCENT : '#fff', color: value === key ? '#fff' : '#3b3026', borderColor: value === key ? ACCENT : '#ddd6cc' }}>
          {label}
        </button>
      ))}
    </div>
  )
}

function errorText(t, language, error) {
  if (!error) return ''
  if (language === 'en') return error.message
  const key = `furnitureEditor.errors.${error.code}`
  const text = t(key)
  return text === key ? error.message : text
}

function VertexCard({ editor, selection, setSelection, readOnly }) {
  const { t } = useTranslation()
  const [lastSize, setLastSize] = useState(20)
  const { source } = editor
  const loop = getLoop(source, selection.target)
  if (!loop || selection.index >= loop.length) return <p style={labelStyle}>{t('furnitureEditor.selectHint')}</p>
  const p = loopVertices(loop)[selection.index]
  const isContour = selection.target.kind === 'contour'
  const corner = isContour ? cornerOf(source, selection.index) : null
  const cornerType = corner?.type || 'none'
  const cornerSize = corner?.size ?? lastSize
  const put = (next) => editor.commit(next)
  const putSize = (size) => { setLastSize(size); return put(setCorner(source, selection.index, cornerType, size)) }
  return (
    <>
      <p style={{ ...labelStyle, fontWeight: 700 }}>{t('furnitureEditor.vertexN', { n: selection.index + 1 })}</p>
      <div style={row}>
        <TypedField title="X" value={p[0]} disabled={readOnly} testId="vertex-x" onCommit={(x) => put(moveVertex(source, selection.target, selection.index, [x, p[1]]))} />
        <TypedField title="Y" value={p[1]} disabled={readOnly} testId="vertex-y" onCommit={(y) => put(moveVertex(source, selection.target, selection.index, [p[0], y]))} />
      </div>
      {isContour && (
        <div style={{ marginTop: 10 }}>
          <span style={labelStyle}>{t('furnitureEditor.corner')}</span>
          <Segmented disabled={readOnly} value={cornerType}
            options={[['none', t('furnitureEditor.cornerNone')], ['round', t('furnitureEditor.cornerRound')], ['chamfer', t('furnitureEditor.cornerChamfer')]]}
            onChange={(type) => put(setCorner(source, selection.index, type === 'none' ? null : type, cornerSize))} />
          {cornerType !== 'none' && (
            <div style={{ ...row, marginTop: 8 }}>
              <TypedField title={cornerType === 'round' ? t('furnitureEditor.radius') : t('furnitureEditor.chamferSize')} value={cornerSize} min={0.1}
                disabled={readOnly} testId="corner-size" onCommit={putSize} />
              <button type="button" style={button} disabled={readOnly} onClick={() => put(setAllCorners(source, cornerType, cornerSize))}>
                {t('furnitureEditor.applyAllCorners')}
              </button>
            </div>
          )}
        </div>
      )}
      <div style={{ ...row, marginTop: 10 }}>
        <button type="button" style={button} disabled={readOnly || loop.length <= 3}
          onClick={() => { if (put(removeVertex(source, selection.target, selection.index))) setSelection(null) }}>
          {t('furnitureEditor.deleteVertex')}
        </button>
      </div>
    </>
  )
}

function SegmentCard({ editor, selection, setSelection, readOnly }) {
  const { t } = useTranslation()
  const { source } = editor
  const loop = getLoop(source, selection.target)
  if (!loop || selection.index >= loop.length) return <p style={labelStyle}>{t('furnitureEditor.selectHint')}</p>
  const shape = segmentShape(loop, selection.index)
  const isArc = loop[selection.index].type === 'arc'
  const chord = Math.hypot(shape.p1[0] - shape.p0[0], shape.p1[1] - shape.p0[1])
  const put = (next) => editor.commit(next)
  const { target, index } = selection
  return (
    <>
      <p style={{ ...labelStyle, fontWeight: 700 }}>{t('furnitureEditor.segmentN', { n: index + 1 })}</p>
      <Segmented disabled={readOnly} value={isArc ? 'arc' : 'line'}
        options={[['line', t('furnitureEditor.line')], ['arc', t('furnitureEditor.arc')]]}
        onChange={(kind) => put(setSegmentKind(source, target, index, kind))} />
      <div style={{ ...row, marginTop: 8 }}>
        {isArc ? (
          <>
            <TypedField title={t('furnitureEditor.radius')} value={shape.r} min={chord / 2} disabled={readOnly} testId="arc-radius"
              onCommit={(r) => put(setRadius(source, target, index, r))} />
            <TypedField title={t('furnitureEditor.bulge')} value={sagittaOf(loop, index)} disabled={readOnly} testId="arc-bulge"
              onCommit={(s) => put(setSagitta(source, target, index, s))} />
          </>
        ) : (
          <TypedField title={t('furnitureEditor.length')} value={shape.length} min={0.1} disabled={readOnly} testId="segment-length"
            onCommit={(L) => put(setSegmentLength(source, target, index, L))} />
        )}
      </div>
      <p style={{ ...labelStyle, marginTop: 6 }}>
        {isArc ? t('furnitureEditor.arcInfo', { chord: r2(chord), length: r2(shape.length) }) : t('furnitureEditor.lineHint')}
      </p>
      <button type="button" style={button} disabled={readOnly}
        onClick={() => { if (put(insertVertex(source, target, index))) setSelection({ kind: 'vertex', target, index: index + 1 }) }}>
        {t('furnitureEditor.addVertex')}
      </button>
    </>
  )
}

const HOLE_FIELDS = {
  rect: [['width', 0.1], ['height', 0.1], ['corner_radius', 0], ['angle', null]],
  slot: [['length', 0.1], ['width', 0.1], ['angle', null]],
  circle: [['diameter', 0.1]],
  free: [],
}

function HoleCard({ editor, selection, setSelection, readOnly }) {
  const { t } = useTranslation()
  const { source } = editor
  const hole = source.holes?.[selection.index]
  if (!hole) return <p style={labelStyle}>{t('furnitureEditor.selectHint')}</p>
  const put = (next) => editor.commit(next)
  const k = selection.index
  return (
    <>
      <p style={{ ...labelStyle, fontWeight: 700 }}>{t('furnitureEditor.holeN', { n: k + 1, type: t(`furnitureEditor.holeTypes.${hole.type}`) })}</p>
      {hole.type !== 'free' && (
        <div style={row}>
          <TypedField title={t('furnitureEditor.centerX')} value={hole.cx} disabled={readOnly} testId="hole-cx" onCommit={(cx) => put(updateHole(source, k, { cx }))} />
          <TypedField title={t('furnitureEditor.centerY')} value={hole.cy} disabled={readOnly} testId="hole-cy" onCommit={(cy) => put(updateHole(source, k, { cy }))} />
          {HOLE_FIELDS[hole.type].map(([field, min]) => (
            <TypedField key={field} title={t(`furnitureEditor.holeFields.${field}`)} value={hole[field] ?? HOLE_DEFAULTS[hole.type][field] ?? 0}
              min={min ?? undefined} disabled={readOnly} testId={`hole-${field}`} onCommit={(n) => put(updateHole(source, k, { [field]: n }))} />
          ))}
        </div>
      )}
      {hole.type === 'free' && <p style={labelStyle}>{t('furnitureEditor.freeHoleHint')}</p>}
      <div style={{ ...row, marginTop: 10 }}>
        {hole.type === 'free' && (
          <button type="button" style={button} onClick={() => setSelection({ kind: 'segment', target: holeTarget(k), index: 0 })}>
            {t('furnitureEditor.editHoleShape')}
          </button>
        )}
        <button type="button" style={button} disabled={readOnly} onClick={() => { if (put(removeHole(source, k))) setSelection(null) }}>
          {t('furnitureEditor.deleteHole')}
        </button>
      </div>
    </>
  )
}

const REASON_KEYS = { corners: 'furnitureEditor.reasonCorners', arcs: 'furnitureEditor.reasonArcs', edited: 'furnitureEditor.reasonEdited' }

export default function OutlinePanel({ editor, selection, setSelection, snap, setSnap, onFit, onAddHole, readOnly }) {
  const { t, language } = useTranslation()
  const { result, source } = editor
  const report = sizeReport(source, editor.draft ? undefined : result)
  const put = (next) => editor.commit(next)
  const cardFor = () => {
    const props = { editor, selection, setSelection, readOnly }
    if (selection?.kind === 'vertex') return <VertexCard key={`v${selection.index}`} {...props} />
    if (selection?.kind === 'segment') return <SegmentCard {...props} />
    if (selection?.kind === 'hole') return <HoleCard {...props} />
    return <p style={labelStyle} data-testid="select-hint">{t('furnitureEditor.selectHint')}</p>
  }
  return (
    <div style={{ flex: '1 1 300px', minWidth: 260, maxWidth: '100%', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', columnGap: 10, alignContent: 'start', fontFamily: 'inherit' }} data-testid="outline-panel">
      <div style={card} data-testid="selection-card">
        <p style={heading}>{t('furnitureEditor.selection')}</p>
        {cardFor()}
      </div>

      <div style={card}>
        <p style={heading}>{t('furnitureEditor.size')}</p>
        <div style={{ fontSize: 18, fontWeight: 700, color: '#3b3026', marginBottom: 8 }} data-testid="panel-true-size">
          {report.actual ? `${report.actual.width} × ${report.actual.height} mm` : '—'}
        </div>
        <div style={row}>
          <TypedField title={t('furnitureEditor.typedWidth')} value={report.nominal.width} min={1} disabled={readOnly} testId="typed-width"
            onCommit={(w) => put(stretch(source, 'width', w))} />
          <TypedField title={t('furnitureEditor.typedHeight')} value={report.nominal.height} min={1} disabled={readOnly} testId="typed-height"
            onCommit={(h) => put(stretch(source, 'height', h))} />
        </div>
        {report.warnings.length > 0 && (
          <div role="status" data-testid="size-warning" style={{ marginTop: 10, padding: '8px 10px', background: '#fff5e0', border: '1px solid #f0d49b', borderRadius: 8, fontSize: 13, color: '#6b4b12' }}>
            {report.warnings.map((w) => (
              <p key={w.axis} style={{ margin: '0 0 6px' }}>
                {t('furnitureEditor.sizeWarning', { axis: t(`furnitureEditor.${w.axis}`), actual: w.actual, typed: w.typed })}{' '}
                {w.reasons.map((r) => t(REASON_KEYS[r])).join(' ')}
              </p>
            ))}
            <button type="button" style={button} disabled={readOnly} onClick={() => put(acceptActualSize(source))}>
              {t('furnitureEditor.keepTrueSize')}
            </button>
          </div>
        )}
      </div>

      {!result.ok && (
        <div role="alert" style={{ ...card, borderColor: '#e3a59d', background: '#fdf0ee', color: '#8a2a1f', fontSize: 13 }} data-testid="outline-error">
          {errorText(t, language, result.error)}
        </div>
      )}

      <div style={card}>
        <p style={heading}>{t('furnitureEditor.holes')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {['rect', 'slot', 'circle', 'free'].map((type) => (
            <button key={type} type="button" style={button} disabled={readOnly} onClick={() => onAddHole(type)}>
              + {t(`furnitureEditor.holeTypes.${type}`)}
            </button>
          ))}
        </div>
      </div>

      <div style={card}>
        <div style={{ ...row, marginBottom: 8 }}>
          <button type="button" style={button} disabled={readOnly || !editor.canUndo} onClick={editor.undo}>{t('furnitureEditor.undo')}</button>
          <button type="button" style={button} disabled={readOnly || !editor.canRedo} onClick={editor.redo}>{t('furnitureEditor.redo')}</button>
          <button type="button" style={button} onClick={onFit}>{t('furnitureEditor.fit')}</button>
        </div>
        <div style={row}>
          <button type="button" style={snap.enabled ? primary : button} onClick={() => setSnap((s) => ({ ...s, enabled: !s.enabled }))}>
            {snap.enabled ? t('furnitureEditor.snapOn') : t('furnitureEditor.snapOff')}
          </button>
          <TypedField title={t('furnitureEditor.grid')} value={snap.grid} min={0} testId="grid-size"
            onCommit={(g) => setSnap((s) => ({ ...s, grid: g }))} />
        </div>
        <p style={{ ...labelStyle, marginTop: 8 }}>{t('furnitureEditor.gestureHint')}</p>
      </div>
    </div>
  )
}
