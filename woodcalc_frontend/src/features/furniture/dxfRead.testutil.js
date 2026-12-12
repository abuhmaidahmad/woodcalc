export function parseDxf(text) {
  const lines = text.split('\n')
  const pairs = []
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]])
  const start = pairs.findIndex(([c, v]) => c === 2 && v === 'ENTITIES')
  const header = {}
  pairs.slice(0, start).forEach(([c, v], i, all) => {
    if (c === 9) header[v] = all.slice(i + 1, i + 4).filter(([k]) => [10, 20, 30].includes(k)).map(([, n]) => Number(n))
  })
  const layers = pairs.slice(0, start).filter(([c], i, all) => c === 2 && all[i - 1][1] === 'LAYER').map(([, v]) => v)
  const ents = []
  for (const [c, v] of pairs.slice(start + 1)) {
    if (c === 0) { if (v === 'ENDSEC') break; ents.push({ type: v, g: [] }); continue }
    ents[ents.length - 1].g.push([c, c === 8 ? v : Number(v)])
  }
  const val = (e, code) => e.g.find(([c]) => c === code)?.[1]
  return { header, layers, ents: ents.map((e) => ({ type: e.type, layer: val(e, 8), val: (code) => val(e, code), g: e.g })) }
}

const rad = (d) => (d * Math.PI) / 180
export const near = (a, b, tol = 0.002) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol

export function endpoints(e) {
  if (e.type === 'LINE') return [[e.val(10), e.val(20)], [e.val(11), e.val(21)]]
  const c = [e.val(10), e.val(20)]
  const r = e.val(40)
  const at = (deg) => [c[0] + r * Math.cos(rad(deg)), c[1] + r * Math.sin(rad(deg))]
  return [at(e.val(50)), at(e.val(51))]
}

export function polylines(ents) {
  const out = []
  ents.forEach((e) => {
    if (e.type === 'POLYLINE') out.push({ layer: e.layer, closed: e.val(70), v: [] })
    else if (e.type === 'VERTEX') out[out.length - 1].v.push({ p: [e.val(10), e.val(20)], bulge: e.val(42) || 0 })
  })
  return out
}

export function polylineArea({ v }) {
  let area = 0
  v.forEach(({ p, bulge }, i) => {
    const q = v[(i + 1) % v.length].p
    area += (p[0] * q[1] - q[0] * p[1]) / 2
    if (bulge) {
      const theta = 4 * Math.atan(bulge)
      const chord = Math.hypot(q[0] - p[0], q[1] - p[1])
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2))
      area += Math.sign(theta) * (r * r / 2) * (Math.abs(theta) - Math.sin(Math.abs(theta)))
    }
  })
  return area
}
