import { authFetch } from './auth'

const BASE_URL = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
const ROOT = `${BASE_URL}/api/library/models/`
const GLOBAL_ROOT = `${BASE_URL}/api/library/global-models/`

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

const rows = (d) => (Array.isArray(d) ? d : d.results || [])

export function modelQuery({ search = '', category = '', favorites = false, recent = false, scope = '' } = {}) {
  const q = new URLSearchParams()
  if (search) q.set('search', search)
  if (category) q.set('category', category)
  if (favorites) q.set('favorites', '1')
  if (recent) q.set('recent', '1')
  if (scope) q.set('scope', scope)
  return q.toString()
}

function crud(root) {
  return {
    list: (opts) => authFetch(`${root}?${modelQuery(opts)}`).then(json).then(rows),
    create: (formData) => authFetch(root, { method: 'POST', body: formData }).then(json),
    update: (id, patch) => authFetch(`${root}${id}/`, { method: 'PATCH', body: JSON.stringify(patch) }).then(json),
    replaceFile: (id, formData) => authFetch(`${root}${id}/`, { method: 'PATCH', body: formData }).then(json),
    remove: (id) => authFetch(`${root}${id}/`, { method: 'DELETE' }).then((res) => {
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
    }),
  }
}

export const companyModels = crud(ROOT)
export const globalModels = crud(GLOBAL_ROOT)

export const listModels = companyModels.list
export const createModel = companyModels.create
export const updateModel = companyModels.update
export const replaceModelFile = companyModels.replaceFile
export const deleteModel = companyModels.remove

export function setFavorite(id, on) {
  return authFetch(`${ROOT}${id}/favorite/`, { method: on ? 'POST' : 'DELETE' }).then(json)
}

export function markUsed(id) {
  return authFetch(`${ROOT}${id}/used/`, { method: 'POST' }).then(json)
}

export function copyToCompany(id) {
  return authFetch(`${ROOT}${id}/copy/`, { method: 'POST' }).then(json)
}
