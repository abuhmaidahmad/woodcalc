// The Quick Order cabinet box: one search over every catalog group at once.
import { CATALOG_GROUPS } from './quickOrderAdapter'

// Each catalog template once (the base list repeats the corner list's blind
// corners), with the group it's listed under.
export function searchableTemplates(library) {
  const seen = new Set()
  const out = []
  CATALOG_GROUPS.forEach((group, groupIndex) => (library[group] || []).forEach((tpl, i) => {
    const key = `${tpl.category}|${tpl.label}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ ...tpl, group, order: groupIndex * 1000 + i })
  }))
  return out
}

// How often the company has used a template: Quick Order lines count by
// template id, planner rooms by category and label (they don't keep the id).
export function usageScore(tpl, usage) {
  if (!usage) return 0
  return (usage.templates?.[tpl.id] || 0) + (usage.labels?.[`${tpl.category}|${tpl.label}`] || 0)
}

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean)

// Whether every typed word starts a word of the template's label, subtype or
// group ("bl 10" finds "Blind 1000", "wall 6" finds "Wall 600").
function matches(tpl, query) {
  const typed = words(query)
  if (!typed.length) return true
  const have = [...words(tpl.label), ...words(tpl.subtype), ...words(tpl.group), ...words(tpl.category)]
  return typed.every(q => have.some(w => w.startsWith(q)))
}

// Matches, most used first, then catalog order. An empty query lists the
// most-used ones (or the catalog's first) up to `limit`.
export function searchTemplates(all, query, usage, limit = 12) {
  return all.filter(tpl => matches(tpl, query))
    .map(tpl => ({ tpl, score: usageScore(tpl, usage) }))
    .sort((a, b) => b.score - a.score || a.tpl.order - b.tpl.order)
    .slice(0, limit)
    .map(r => r.tpl)
}
