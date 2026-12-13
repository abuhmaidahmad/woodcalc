const round2 = (n) => Math.round(n * 100) / 100

export function placedItemLines(items, { proposalOnly = false } = {}) {
  const lines = new Map()
  for (const it of items || []) {
    const s = it.snapshot || {}
    const unitPrice = Number(s.unit_price) || 0
    if (proposalOnly && (!it.inProposal || unitPrice <= 0)) continue
    const key = `${it.modelId ?? s.file}|${s.name}|${unitPrice}|${proposalOnly ? '' : it.inProposal ? 1 : 0}`
    if (!lines.has(key)) {
      lines.set(key, {
        key, modelId: it.modelId ?? null, name: s.name || '', brand: s.brand || '', category: s.category || '', kind: s.kind || '',
        size: `${s.width_mm}×${s.height_mm}×${s.depth_mm}`, unitPrice, qty: 0, total: 0, inProposal: !!it.inProposal,
      })
    }
    const line = lines.get(key)
    line.qty += 1
    line.total = round2(line.qty * unitPrice)
  }
  return [...lines.values()]
}

export function proposalItemLines(items) {
  return placedItemLines(items, { proposalOnly: true })
}

export function itemsSubtotal(lines) {
  return round2(lines.reduce((s, l) => s + l.total, 0))
}
