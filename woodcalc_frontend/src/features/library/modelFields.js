export function formToFields(form) {
  return {
    name: form.name.trim(), brand: form.brand.trim(), category: form.category, kind: form.kind,
    width_mm: Number(form.width_mm), height_mm: Number(form.height_mm), depth_mm: Number(form.depth_mm),
    mount_type: form.mount_type, mount_height_mm: form.mount_type === 'wall' && form.mount_height_mm !== '' ? Number(form.mount_height_mm) : null,
    unit_price: String(form.unit_price === '' ? 0 : form.unit_price), in_proposal: !!form.in_proposal,
    licence: form.licence.trim(), source: form.source.trim(),
  }
}

export function formProblems(form) {
  const out = []
  if (!form.name.trim()) out.push('name')
  ;['width_mm', 'height_mm', 'depth_mm'].forEach((k) => { if (!(Number(form[k]) >= 1)) out.push(k) })
  if (!(Number(form.unit_price) >= 0)) out.push('unit_price')
  return out
}
