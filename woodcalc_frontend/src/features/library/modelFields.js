export function slotsFromNames(names, existing = []) {
  const byName = new Map((existing || []).map((s) => [s.name, s]))
  return (names || []).map((name) => byName.get(name) || { name, label: name, preset: '', color: '' })
}

export function formToFields(form) {
  return {
    name: form.name.trim(), brand: form.brand.trim(), category: form.category, kind: form.kind,
    width_mm: Number(form.width_mm), height_mm: Number(form.height_mm), depth_mm: Number(form.depth_mm),
    mount_type: form.mount_type, mount_height_mm: form.mount_type === 'wall' && form.mount_height_mm !== '' ? Number(form.mount_height_mm) : null,
    drop_mm: form.mount_type === 'ceiling' && form.drop_mm !== '' && form.drop_mm != null ? Number(form.drop_mm) : null,
    material_slots: (form.material_slots || []).filter((s) => s.enabled !== false).map(({ name, label, preset, color }) => ({ name, label: (label || name).trim(), preset: preset || '', color: color || '' })),
    unit_price: String(form.unit_price === '' ? 0 : form.unit_price), in_proposal: !!form.in_proposal,
    licence: form.licence.trim(), source: form.source.trim(),
  }
}

export function fieldsToFormData(fields) {
  const data = new FormData()
  Object.entries(fields).forEach(([k, v]) => {
    if (v === null) return
    if (k === 'material_slots') data.append(k, JSON.stringify(v))
    else data.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : v)
  })
  return data
}

export function formProblems(form) {
  const out = []
  if (!form.name.trim()) out.push('name')
  ;['width_mm', 'height_mm', 'depth_mm'].forEach((k) => { if (!(Number(form[k]) >= 1)) out.push(k) })
  if (!(Number(form.unit_price) >= 0)) out.push('unit_price')
  if (form.mount_type === 'ceiling' && form.drop_mm !== '' && form.drop_mm != null && !(Number(form.drop_mm) >= 0)) out.push('drop_mm')
  return out
}
