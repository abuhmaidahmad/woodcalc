import React from 'react'
import { itemSize, mountOf } from './placement'

const ACCENT = '#C8902A'
const upsideDown = (deg) => { const d = (((Number(deg) || 0) % 360) + 360) % 360; return d > 90 && d < 270 }
const STROKE = { floor: '#4a5568', wall: '#2b6cb0', surface: '#2f855a', ceiling: '#805ad5', fitted: '#b7791f' }
const DASH = { wall: '5,3', ceiling: '2,3' }

export default function PlacedModels2D({ items, scale, selectedId, onMouseDown }) {
  return (
    <g data-placed-layer>
      {items.map((it) => {
        const { w, d } = itemSize(it)
        const sel = selectedId === it.id
        const mount = it.fitted ? 'fitted' : mountOf(it)
        const color = STROKE[mount] || STROKE.floor
        return (
          <g key={it.id} transform={`translate(${it.x * scale},${it.y * scale}) rotate(${it.rotation || 0})`}
            onMouseDown={(e) => onMouseDown(e, it.id)} style={{ cursor: 'move' }} data-placed-model={it.id}>
            <rect x={(-w / 2) * scale} y={(-d / 2) * scale} width={w * scale} height={d * scale} rx={2}
              fill={color + '22'} stroke={sel ? ACCENT : color} strokeWidth={sel ? 2.5 : 1.2}
              strokeDasharray={DASH[mount]} />
            <line x1={(-w / 2) * scale} y1={(d / 2) * scale} x2={(w / 2) * scale} y2={(d / 2) * scale} stroke={sel ? ACCENT : color} strokeWidth={2.5} />
            <text x={0} y={3} textAnchor="middle" transform={upsideDown(it.rotation) ? 'rotate(180)' : undefined} fontSize={9} fill={color} fontFamily="Inter,sans-serif" fontWeight={700}
              style={{ userSelect: 'none', pointerEvents: 'none' }}>{it.locked ? '🔒 ' : ''}{it.snapshot?.name || ''}</text>
          </g>
        )
      })}
    </g>
  )
}
