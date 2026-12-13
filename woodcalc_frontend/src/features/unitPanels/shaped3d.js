import { createContext } from 'react'
import { hasOverrides } from './panelOverrides'
import { kitchenUnitPanels } from './kitchenPanels'
import { unitOverrideState } from './sync'

export const ORIENT = {
  sideLeft: { U: [0, 0, 1], V: [0, 1, 0] },
  sideRight: { U: [0, 0, -1], V: [0, 1, 0] },
  front: { U: [1, 0, 0], V: [0, 1, 0] },
  up: { U: [1, 0, 0], V: [0, 0, -1] },
  down: { U: [-1, 0, 0], V: [0, 0, -1] },
}

export const KITCHEN_ORIENT = { 'side-left': 'sideLeft', 'side-right': 'sideRight', bottom: 'up', top: 'down', panel: 'sideRight' }

export function kitchenOrient(role) {
  return KITCHEN_ORIENT[role] || (/^(door|drawer-front)-\d+$/.test(role) ? 'front' : null)
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]].map((c) => c || 0)
const axisOf = (v) => v.findIndex((c) => c !== 0)

export function normalOf(orient) {
  const o = ORIENT[orient]
  return cross(o.U, o.V)
}

export function shapedMatrix(orient, size, thickness, box, position) {
  const o = ORIENT[orient]
  const N = cross(o.U, o.V)
  const len = (v) => box[axisOf(v)]
  const [lu, lv, ln] = [len(o.U), len(o.V), len(N)]
  const cu = o.U.map((c) => (c * lu) / size.width)
  const cv = o.V.map((c) => (c * lv) / size.height)
  const cn = N.map((c) => (c * ln) / thickness)
  const t = [0, 1, 2].map((i) => position[i] - (o.U[i] * lu + o.V[i] * lv + N[i] * ln) / 2)
  return [cu[0], cu[1], cu[2], 0, cv[0], cv[1], cv[2], 0, cn[0], cn[1], cn[2], 0, t[0], t[1], t[2], 1]
}

export function applyMatrix(m, [x, y, z]) {
  return [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i])
}

export function kitchenShapes(cab) {
  if (!hasOverrides(cab)) return null
  const applied = unitOverrideState(cab, kitchenUnitPanels(cab)).applied
  return Object.keys(applied).length ? applied : null
}

export const ShapedPanelsContext = createContext(null)

const SIZE_TOL = 40

function faceDims(g, orient) {
  if (orient === 'front') return { width: g.w, height: g.h }
  if (orient === 'up') return { width: g.w, height: g.d }
  return { width: g.d, height: g.h }
}

const fits = (g, orient, panel) => {
  const f = faceDims(g, orient)
  return Math.abs(f.width - panel.size.width) <= SIZE_TOL && Math.abs(f.height - panel.size.height) <= SIZE_TOL
}

const isUpright = (g) => g.kind === 'carcass' && g.w < g.h && g.w < g.d
const isFlat = (g) => g.kind === 'carcass' && g.h < g.w && g.h < g.d

function pairUp(geometry, panels, pickGeometry, names, orient, applied, out) {
  const items = geometry.map((g, i) => ({ g, i })).filter(({ g }) => pickGeometry(g))
  const list = panels.filter((p) => names.includes(p.name))
  if (!items.length || items.length !== list.length) return
  items.forEach(({ g, i }, k) => {
    const panel = list[k]
    const override = applied[panel.role]
    if (override && fits(g, orient, panel)) out.set(i, { override, orient, role: panel.role })
  })
}

export function closetShapes(unit, panels, geometry) {
  if (!hasOverrides(unit) || !Array.isArray(geometry)) return null
  const applied = unitOverrideState(unit, panels).applied
  if (!Object.keys(applied).length) return null
  const out = new Map()
  pairUp(geometry, panels, (g) => g.kind === 'door', ['Door'], 'front', applied, out)
  pairUp(geometry, panels, (g) => g.kind === 'drawerFront', ['Drawer front'], 'front', applied, out)
  pairUp(geometry, panels, isUpright, ['Side'], 'sideRight', applied, out)
  const flats = geometry.map((g, i) => ({ g, i })).filter(({ g }) => isFlat(g))
  const lids = panels.filter((p) => p.name === 'Top' || p.name === 'Bottom')
  if (flats.length && flats.length === lids.length && lids.every((p, k) => p.name === (k % 2 ? 'Bottom' : 'Top'))) {
    for (let k = 0; k + 1 < flats.length; k += 2) {
      const pair = [flats[k], flats[k + 1]].sort((a, b) => b.g.y - a.g.y)
      pair.forEach(({ g, i }, j) => {
        const panel = lids[k + j]
        const override = applied[panel.role]
        if (override && fits(g, 'up', panel)) out.set(i, { override, orient: 'up', role: panel.role })
      })
    }
  }
  return out.size ? out : null
}
