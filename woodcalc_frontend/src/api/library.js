import { authFetch } from './auth'

const BASE_URL = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
const ROOT = `${BASE_URL}/api/library/models/`

async function json(res) {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(firstError(body) || `Request failed (${res.status})`)
    err.fields = body
    throw err
  }
  return body
}

export function firstError(body) {
  if (!body || typeof body !== 'object') return ''
  if (typeof body.detail === 'string') return body.detail
  for (const v of Object.values(body)) {
    if (Array.isArray(v) && v.length) return String(v[0])
    if (typeof v === 'string') return v
  }
  return ''
}

export function listModels({ search = '', category = '', favorites = false } = {}) {
  const q = new URLSearchParams()
  if (search) q.set('search', search)
  if (category) q.set('category', category)
  if (favorites) q.set('favorites', '1')
  return authFetch(`${ROOT}?${q}`).then(json).then((d) => (Array.isArray(d) ? d : d.results || []))
}

export function createModel(formData) {
  return authFetch(ROOT, { method: 'POST', body: formData }).then(json)
}

export function updateModel(id, patch) {
  return authFetch(`${ROOT}${id}/`, { method: 'PATCH', body: JSON.stringify(patch) }).then(json)
}

export function replaceModelFile(id, formData) {
  return authFetch(`${ROOT}${id}/`, { method: 'PATCH', body: formData }).then(json)
}

export function deleteModel(id) {
  return authFetch(`${ROOT}${id}/`, { method: 'DELETE' }).then((res) => {
    if (!res.ok) throw new Error(`Request failed (${res.status})`)
  })
}

export function setFavorite(id, on) {
  return authFetch(`${ROOT}${id}/favorite/`, { method: on ? 'POST' : 'DELETE' }).then(json)
}
