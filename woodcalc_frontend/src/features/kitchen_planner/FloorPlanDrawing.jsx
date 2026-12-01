import React from 'react'

// Print-style floor plan SVG in mm (plan y down, as in the Room view). Data
// from floorPlan.js.

const INK = '#2b2b2b'
const DIM = '#7a7a7a'
const WALL = '#4a4a4a'
const UNIT = '#ffffff'
const WALL_UNIT = '#f6f2ec'
const APPLIANCE = '#eceff2'

const poly = (pts) => pts.map(p => `${p.x},${p.y}`).join(' ')

function AlignedDim({ d, fs, sw }) {
  let { a, b } = d
  const n = d.n
  const off = (p, k) => ({ x: p.x + n.x * k, y: p.y + n.y * k })
  const A = off(a, d.offset), B = off(b, d.offset)
  let angle = (Math.atan2(B.y - A.y, B.x - A.x) * 180) / Math.PI
  if (angle > 90 || angle <= -90) angle += 180
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }
  const length = Math.hypot(B.x - A.x, B.y - A.y)
  // Text sits on the outer side of the line (away from what it measures).
  const textAt = off(mid, fs * 0.45)
  const tick = fs * 0.35
  const ux = (B.x - A.x) / (length || 1), uy = (B.y - A.y) / (length || 1)
  const slash = (P) => (
    <line x1={P.x - (ux + n.x) * tick} y1={P.y - (uy + n.y) * tick} x2={P.x + (ux + n.x) * tick} y2={P.y + (uy + n.y) * tick} />
  )
  const small = length < fs * (String(d.label).length * 0.62 + 0.5)
  return (
    <g stroke={DIM} strokeWidth={sw} fill="#555">
      <line x1={off(a, d.extFrom + fs * 0.25).x} y1={off(a, d.extFrom + fs * 0.25).y} x2={off(a, d.offset + tick).x} y2={off(a, d.offset + tick).y} strokeWidth={sw * 0.7} />
      <line x1={off(b, d.extFrom + fs * 0.25).x} y1={off(b, d.extFrom + fs * 0.25).y} x2={off(b, d.offset + tick).x} y2={off(b, d.offset + tick).y} strokeWidth={sw * 0.7} />
      <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} />
      {slash(A)}
      {slash(B)}
      <text x={textAt.x} y={textAt.y} fontSize={small ? fs * 0.75 : fs} stroke="none" textAnchor="middle" dominantBaseline="middle"
        transform={`rotate(${angle} ${textAt.x} ${textAt.y})`}>{d.label}</text>
    </g>
  )
}

export default function FloorPlanDrawing({ model, title, thumbnail = false }) {
  const { bbox } = model
  const span = Math.max(bbox.x1 - bbox.x0, bbox.y1 - bbox.y0, 1000)
  const fs = span / 70
  const sw = span / 1600
  const pad = thumbnail ? fs * 2 : 1500
  const vb = `${bbox.x0 - pad} ${bbox.y0 - pad - (title && !thumbnail ? fs * 2 : 0)} ${bbox.x1 - bbox.x0 + pad * 2} ${bbox.y1 - bbox.y0 + pad * 2 + (title && !thumbnail ? fs * 2 : 0)}`
  return (
    <svg viewBox={vb} width="100%" style={{ display: 'block', background: '#fff' }} xmlns="http://www.w3.org/2000/svg" fontFamily="Helvetica, Arial, sans-serif">
      {title && !thumbnail && <text x={bbox.x0 - pad + fs} y={bbox.y0 - pad} fontSize={fs * 1.3} fontWeight={700} fill={INK}>{title}</text>}

      {model.walls.map(w => <polygon key={w.index} points={poly(w.pts)} fill={WALL} stroke={WALL} strokeWidth={sw} />)}

      {model.openings.map(o => (
        <g key={o.id}>
          <polygon points={poly(o.rect)} fill="#fff" stroke={INK} strokeWidth={sw} />
          {o.type === 'window' ? (
            <>
              {[0.4, 0.6].map(k => {
                // Glass: two lines along the wall, across its middle.
                const s = { x: o.rect[0].x + (o.rect[3].x - o.rect[0].x) * k, y: o.rect[0].y + (o.rect[3].y - o.rect[0].y) * k }
                const e = { x: o.rect[1].x + (o.rect[2].x - o.rect[1].x) * k, y: o.rect[1].y + (o.rect[2].y - o.rect[1].y) * k }
                return <line key={k} x1={s.x} y1={s.y} x2={e.x} y2={e.y} stroke={INK} strokeWidth={sw} />
              })}
            </>
          ) : (
            <>
              <line x1={o.hinge.x} y1={o.hinge.y} x2={o.openEnd.x} y2={o.openEnd.y} stroke={INK} strokeWidth={sw * 1.4} />
              <path d={`M ${o.closedEnd.x} ${o.closedEnd.y} A ${Math.hypot(o.closedEnd.x - o.hinge.x, o.closedEnd.y - o.hinge.y)} ${Math.hypot(o.closedEnd.x - o.hinge.x, o.closedEnd.y - o.hinge.y)} 0 0 ${o.sweep} ${o.openEnd.x} ${o.openEnd.y}`}
                fill="none" stroke={DIM} strokeWidth={sw} strokeDasharray={`${sw * 6} ${sw * 4}`} />
            </>
          )}
        </g>
      ))}

      {model.units.filter(u => !u.wall).map(u => (
        <polygon key={u.id} points={poly(u.pts)} fill={u.appliance ? APPLIANCE : UNIT} stroke={INK} strokeWidth={sw * 1.2} />
      ))}
      {model.countertop.map(([p, q], k) => (
        <line key={k} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#334155" strokeWidth={sw} strokeDasharray={`${sw * 8} ${sw * 5}`} />
      ))}
      {model.units.filter(u => u.wall).map(u => (
        <polygon key={u.id} points={poly(u.pts)} fill={WALL_UNIT} fillOpacity={0.6} stroke={INK} strokeWidth={sw} strokeDasharray={`${sw * 10} ${sw * 6}`} />
      ))}
      {!thumbnail && model.units.map(u => u.badge != null && (
        <g key={`b${u.id}`}>
          <circle cx={u.center.x} cy={u.center.y} r={fs * 0.75} fill={u.wall ? '#888' : '#C8902A'} />
          <text x={u.center.x} y={u.center.y} dy={fs * 0.32} fontSize={fs * 0.85} fontWeight={700} textAnchor="middle" fill="#fff">{u.badge}</text>
        </g>
      ))}

      {!thumbnail && model.dims.map((d, k) => <AlignedDim key={k} d={d} fs={fs} sw={sw} />)}
    </svg>
  )
}
