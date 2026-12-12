import { parseLoop, parseOutline, tessellateLoop } from './outline'

const f = (v) => Math.round(v * 100) / 100

export function pointsPath(points) {
  if (!points.length) return ''
  return `M${points.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z`
}

export function outlinePath(outline) {
  const { contour, holes } = parseOutline(outline)
  return [contour, ...holes].map((loop) => pointsPath(tessellateLoop(loop))).join('')
}

export function loopPath(raw) {
  try {
    return pointsPath(tessellateLoop(parseLoop(raw, 'Outline')))
  } catch {
    return ''
  }
}

export function segmentPath(segment) {
  const pts = tessellateLoop([segment])
  pts.push(segment.p1)
  return `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}`
}

export function fitView(box, width, height, margin = 60) {
  const [x0, y0, x1, y1] = box
  const w = Math.max(x1 - x0, 1)
  const h = Math.max(y1 - y0, 1)
  const scale = Math.max(0.01, Math.min((width - 2 * margin) / w, (height - 2 * margin) / h))
  return { scale, ox: width / 2 - (x0 + w / 2) * scale, oy: height / 2 + (y0 + h / 2) * scale }
}

export function toScreen(view, p) {
  return [view.ox + p[0] * view.scale, view.oy - p[1] * view.scale]
}

export function toModel(view, s) {
  return [(s[0] - view.ox) / view.scale, (view.oy - s[1]) / view.scale]
}

export function zoomAt(view, screenPoint, factor, { min = 0.01, max = 50 } = {}) {
  const scale = Math.min(max, Math.max(min, view.scale * factor))
  const k = scale / view.scale
  return { scale, ox: screenPoint[0] - (screenPoint[0] - view.ox) * k, oy: screenPoint[1] - (screenPoint[1] - view.oy) * k }
}
