// What the customer sees of a Quick Order, in its proposal and its contract:
// prices only, never a cost, margin or rate. A draft shows the live quote, a
// confirmed or sent order the prices that were locked.
const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100
const lineKey = (line) => line.id ?? line.uid

// quote: quoteOrder()'s result (drafts); label(line) → the cabinet's name.
export function saleDocument(order, { quote = null, materialsById = {}, label = () => '' } = {}) {
  const draft = order.status === 'draft'
  const total = round2(draft ? quote?.price : order.price_locked ?? order.price_total)
  const vat = round2(draft ? quote?.vat : order.vat_amount)
  const name = (id) => materialsById[id]?.name || ''
  const lines = (order.lines || []).map((line, i) => ({
    key: lineKey(line),
    no: i + 1,
    label: label(line),
    size: [line.width, line.height, line.depth].map(v => Number(v) || 0).join('×'),
    qty: Number(line.qty) || 1,
    carcass: line.item_type === 'cabinet' || line.item_type === 'custom' ? name(line.carcass_material || order.carcass_material) : '',
    front: name(line.front_material || order.front_material),
    accessories: (line.accessories || []).map(a => `${a.accessory_name || a.spec?.name || ''}${a.qty > 1 ? ` × ${a.qty}` : ''}`).filter(Boolean),
    notes: line.notes || '',
    price: round2(draft ? quote?.lines?.[lineKey(line)]?.price : line.line_price),
  }))
  const items = []
  if (Number(order.countertop_meters) > 0) items.push({ kind: 'countertop', label: name(order.countertop_material), meters: Number(order.countertop_meters) })
  if (Number(order.skirting_meters) > 0) items.push({ kind: 'skirting', label: '', meters: Number(order.skirting_meters) })
  for (const x of order.extras || []) if (x.label) items.push({ kind: 'extra', label: x.label, qty: Number(x.qty) || 1 })
  // Everything not on a line (countertop, skirting, extras, shared cutting and
  // rounding), so the rows always add up to the total.
  const itemsPrice = round2(total - lines.reduce((n, l) => n + l.price, 0))
  return { lines, items, itemsPrice, net: round2(total - vat), vat, total }
}
