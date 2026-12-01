import React from 'react'
import { widthChain, heightLevels } from './elevations'

// One wall (or island) elevation as an SVG in mm: x along the wall as seen facing
// it, y up from the floor (flipped for SVG). Data from elevations.js.

const INK = '#2b2b2b'
const DIM = '#7a7a7a'
const LIGHT = '#bdbdbd'
const GLASS = '#dceefa'
const FILL_PANEL = '#f3efe9'
const FILL_APPLIANCE = '#eceff2'
const WORKTOP = '#d9d4cc'

function HDim({ x0, x1, y, fs, label, ext0, ext1 }) {
  const tick = fs * 0.35
  const text = label ?? Math.round(x1 - x0)
  const narrow = Math.abs(x1 - x0) < fs * (String(text).length * 0.62 + 0.6)
  return (
    <g stroke={DIM} strokeWidth={fs * 0.05} fill="#555">
      {ext0 != null && <line x1={x0} y1={ext0} x2={x0} y2={y + tick} strokeDasharray={`${fs * 0.2} ${fs * 0.2}`} />}
      {ext1 != null && <line x1={x1} y1={ext1} x2={x1} y2={y + tick} strokeDasharray={`${fs * 0.2} ${fs * 0.2}`} />}
      <line x1={x0} y1={y} x2={x1} y2={y} />
      <line x1={x0 - tick} y1={y + tick} x2={x0 + tick} y2={y - tick} />
      <line x1={x1 - tick} y1={y + tick} x2={x1 + tick} y2={y - tick} />
      <text x={(x0 + x1) / 2} y={narrow ? y - fs * 1.05 : y - fs * 0.35} fontSize={narrow ? fs * 0.8 : fs} stroke="none" textAnchor="middle">{text}</text>
    </g>
  )
}

function VDim({ x, y0, y1, fs, label }) {
  const tick = fs * 0.35
  const my = (y0 + y1) / 2
  const text = label ?? Math.round(Math.abs(y1 - y0))
  return (
    <g stroke={DIM} strokeWidth={fs * 0.05} fill="#555">
      <line x1={x} y1={y0} x2={x} y2={y1} />
      <line x1={x - tick} y1={y0 + tick} x2={x + tick} y2={y0 - tick} />
      <line x1={x - tick} y1={y1 + tick} x2={x + tick} y2={y1 - tick} />
      <text x={x + fs * 0.45} y={my} fontSize={fs * 0.9} stroke="none" textAnchor="middle" transform={`rotate(-90 ${x + fs * 0.45} ${my})`} dy={fs * 0.3}>{text}</text>
    </g>
  )
}

function DoorSwing({ x, y, w, h, hinge, sw }) {
  const free = hinge === 'left' ? x + w : x
  const pivot = hinge === 'left' ? x : x + w
  return (
    <polyline points={`${free},${y} ${pivot},${y + h / 2} ${free},${y + h}`}
      fill="none" stroke={DIM} strokeWidth={sw * 0.7} strokeDasharray={`${sw * 6} ${sw * 4}`} />
  )
}

function Front({ item, x0, sy, handle, handlePos, fs, sw }) {
  const x = x0 + item.x
  const yTop = sy(item.y + item.h)
  const h = item.h
  const w = item.w
  const bar = (cy) => (
    <line x1={x + w * 0.3} y1={cy} x2={x + w * 0.7} y2={cy} stroke={INK} strokeWidth={sw * 2.2} strokeLinecap="round" />
  )
  switch (item.kind) {
    case 'door': return (
      <g>
        <rect x={x} y={yTop} width={w} height={h} fill={item.glass ? GLASS : '#fff'} stroke={INK} strokeWidth={sw} />
        {item.glass && <line x1={x + w * 0.15} y1={yTop + h * 0.85} x2={x + w * 0.45} y2={yTop + h * 0.55} stroke="#9cc6e6" strokeWidth={sw} />}
        <DoorSwing x={x} y={yTop} w={w} h={h} hinge={item.hinge} sw={sw} />
        {handle === 'Handle' && bar(handlePos === 'top' ? yTop + 65 : yTop + h - 65)}
      </g>
    )
    case 'drawer': return (
      <g>
        <rect x={x} y={yTop} width={w} height={h} fill="#fff" stroke={INK} strokeWidth={sw} />
        {handle === 'Handle' && bar(yTop + Math.min(h / 2, 60))}
      </g>
    )
    case 'lift': return (
      <g>
        <rect x={x} y={yTop} width={w} height={h} fill="#fff" stroke={INK} strokeWidth={sw} />
        <path d={`M ${x + w / 2} ${yTop + h * 0.25} L ${x + w / 2} ${yTop + h * 0.7} M ${x + w / 2 - fs * 0.6} ${yTop + h * 0.25 + fs * 0.7} L ${x + w / 2} ${yTop + h * 0.25} L ${x + w / 2 + fs * 0.6} ${yTop + h * 0.25 + fs * 0.7}`}
          fill="none" stroke={DIM} strokeWidth={sw} />
        {item.pull && handle === 'Handle' && bar(yTop + h - 60)}
      </g>
    )
    case 'fixed': return <rect x={x} y={yTop} width={w} height={h} fill={FILL_PANEL} stroke={INK} strokeWidth={sw} />
    case 'blind': return <rect x={x} y={yTop} width={w} height={h} fill="none" stroke={DIM} strokeWidth={sw} strokeDasharray={`${sw * 8} ${sw * 5}`} />
    case 'shelf': return <line x1={x + 18} y1={sy(item.y)} x2={x + item.w - 18} y2={sy(item.y)} stroke={DIM} strokeWidth={sw} strokeDasharray={`${sw * 6} ${sw * 4}`} />
    case 'appliance': return (
      <g>
        <rect x={x} y={yTop} width={w} height={h} fill={FILL_APPLIANCE} stroke={INK} strokeWidth={sw} />
        <text x={x + w / 2} y={yTop + h / 2} fontSize={fs * 0.8} textAnchor="middle" fill="#555">{item.label}</text>
      </g>
    )
    case 'panel': return <rect x={x} y={yTop} width={w} height={h} fill={FILL_PANEL} stroke={INK} strokeWidth={sw} />
    default: return null
  }
}

function Cabinet({ it, sy, fs, sw, countertopThickness, showBadges }) {
  const boxTop = sy(it.top)
  const boxH = it.top - it.bottom
  return (
    <g>
      {it.leg > 0 && (
        <rect x={it.x + 40} y={sy(it.bottom)} width={Math.max(0, it.w - 80)} height={it.leg} fill="#e6e3df" stroke={LIGHT} strokeWidth={sw} />
      )}
      <rect x={it.x} y={boxTop} width={it.w} height={boxH} fill="#fff" stroke={INK} strokeWidth={sw * 1.3} />
      {it.items.map((item, k) => (
        <Front key={k} item={item} x0={it.x} sy={(v) => sy(it.bottom + v)} handle={it.handle} handlePos={it.handlePos} fs={fs} sw={sw} />
      ))}
      {it.golaTop && <rect x={it.x} y={boxTop} width={it.w} height={27} fill="#3a3a3a" />}
      {it.countertop && (
        <rect x={it.x - it.countertop.left} y={sy(it.top + countertopThickness)} width={it.w + it.countertop.left + it.countertop.right}
          height={countertopThickness} fill={WORKTOP} stroke={INK} strokeWidth={sw} />
      )}
      {showBadges && it.badge != null && (
        <g>
          <circle cx={it.x + it.w / 2} cy={boxTop + boxH - fs * 1.1} r={fs * 0.7} fill="#C8902A" />
          <text x={it.x + it.w / 2} y={boxTop + boxH - fs * 1.1} dy={fs * 0.32} fontSize={fs * 0.85} fontWeight={700} textAnchor="middle" fill="#fff">{it.badge}</text>
        </g>
      )}
    </g>
  )
}

export default function ElevationDrawing({ group, countertopThickness = 30, title, labels = {}, thumbnail = false }) {
  const L = Math.max(group.length, 1)
  const C = group.ceiling
  const fs = Math.max(L, C) / 60
  const sw = Math.max(L, C) / 1400
  const sy = (v) => C - v
  const showDims = !thumbnail
  const floorItems = group.items.filter(it => it.category !== 'wall')
  const wallItems = group.items.filter(it => it.category === 'wall')
  const bounds = group.kind === 'wall' ? { from: 0, to: L } : null
  const baseChain = widthChain(floorItems, bounds)
  const wallChain = widthChain(wallItems, bounds)
  const levels = heightLevels(group, countertopThickness)
  const openingChain = widthChain(group.openings.map(o => ({ x: o.x, w: o.w })))

  const padTop = showDims ? fs * 12 : fs
  const padBottom = showDims ? fs * 9 : fs
  const padSide = showDims ? fs * 6 : fs
  const vb = `${-padSide} ${-padTop} ${L + padSide * 2} ${C + padTop + padBottom}`

  return (
    <svg viewBox={vb} width="100%" style={{ display: 'block', background: '#fff' }} xmlns="http://www.w3.org/2000/svg"
      fontFamily="Helvetica, Arial, sans-serif">
      {title && showDims && <text x={0} y={-padTop + fs * 1.6} fontSize={fs * 1.3} fontWeight={700} fill={INK}>{title}</text>}

      {group.kind === 'wall' && (
        <rect x={0} y={0} width={L} height={C} fill="#fafafa" stroke={LIGHT} strokeWidth={sw} />
      )}
      <line x1={-padSide * 0.4} y1={sy(0)} x2={L + padSide * 0.4} y2={sy(0)} stroke={INK} strokeWidth={sw * 2} />

      {group.openings.map(o => (
        <g key={o.id}>
          <rect x={o.x} y={sy(o.top)} width={o.w} height={o.top - o.bottom} fill={o.type === 'window' ? GLASS : '#f1ece4'} stroke={INK} strokeWidth={sw} />
          {o.type === 'window' && <line x1={o.x + o.w / 2} y1={sy(o.top)} x2={o.x + o.w / 2} y2={sy(o.bottom)} stroke={INK} strokeWidth={sw * 0.7} />}
          {showDims && (
            <text x={o.x + o.w / 2} y={sy(o.top) + fs * 1.4} fontSize={fs * 0.75} textAnchor="middle" fill="#555">
              <tspan x={o.x + o.w / 2}>{o.type === 'window' ? labels.window : labels.door} {Math.round(o.w)}×{Math.round(o.top - o.bottom)}</tspan>
              {o.type === 'window' && <tspan x={o.x + o.w / 2} dy={fs * 1.05}>{labels.sill} {Math.round(o.bottom)}</tspan>}
            </text>
          )}
        </g>
      ))}

      {[...floorItems, ...wallItems].map(it => (
        <Cabinet key={it.id} it={it} sy={sy} fs={fs} sw={sw} countertopThickness={countertopThickness} showBadges={showDims} />
      ))}

      {showDims && (
        <>
          {baseChain.segments.map((s, k) => (
            <HDim key={`b${k}`} x0={s.x0} x1={s.x1} y={sy(0) + fs * 2.6} fs={fs} ext0={sy(0) + fs * 0.4} ext1={sy(0) + fs * 0.4} />
          ))}
          {baseChain.overall && baseChain.segments.length > 1 && (
            <HDim x0={baseChain.overall.x0} x1={baseChain.overall.x1} y={sy(0) + fs * 5.4} fs={fs} />
          )}
          {wallChain.segments.map((s, k) => (
            <HDim key={`w${k}`} x0={s.x0} x1={s.x1} y={-fs * 2.4} fs={fs} />
          ))}
          {openingChain.segments.length > 0 && (() => {
            const marks = [0, ...openingChain.segments.flatMap(s => [s.x0, s.x1]), L]
            const uniq = [...new Set(marks.map(v => Math.round(v)))].sort((a, b) => a - b)
            return uniq.slice(1).map((v, k) => (
              <HDim key={`o${k}`} x0={uniq[k]} x1={v} y={-fs * 5.2} fs={fs} />
            ))
          })()}
          {group.kind === 'wall' && <HDim x0={0} x1={L} y={-fs * 8} fs={fs} />}
          {levels.slice(1).map((v, k) => (
            <VDim key={`v${k}`} x={L + fs * 2.4} y0={sy(levels[k])} y1={sy(v)} fs={fs} />
          ))}
          {levels.length > 2 && <VDim x={L + fs * 4.6} y0={sy(0)} y1={sy(levels[levels.length - 1])} fs={fs} />}
        </>
      )}
    </svg>
  )
}
