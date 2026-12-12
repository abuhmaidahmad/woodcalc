import { authFetch } from '../../api/auth'

const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'
const BASE = API + '/api/furniture'

export const PART_ROLES = ['panel', 'shelf', 'drawer_front', 'back', 'stringer', 'tread', 'door', 'decor', 'trim']
export const GRAIN_DIRECTIONS = ['height', 'width', 'none']

export function errorMessage(data, fallback) {
  if (!data || typeof data !== 'object') return fallback
  if (typeof data.detail === 'string') return data.detail
  for (const [key, value] of Object.entries(data)) {
    if (key.endsWith('_error')) continue
    if (Array.isArray(value) && value.length) return typeof value[0] === 'string' ? value[0] : errorMessage(value[0], fallback)
    if (typeof value === 'string') return value
    if (value && typeof value === 'object') return errorMessage(value, fallback)
  }
  return fallback
}

async function send(url, method, body) {
  const res = await authFetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) {
    const error = new Error(errorMessage(data, String(res.status)))
    error.status = res.status
    error.data = data
    throw error
  }
  return data
}

async function fetchAll(url, acc = []) {
  const data = await send(url, 'GET')
  const list = acc.concat(Array.isArray(data) ? data : data?.results || [])
  return data?.next ? fetchAll(data.next.replace(/^https?:/, new URL(API).protocol), list) : list
}

export const designApi = {
  listDesigns: (roomId) => fetchAll(`${BASE}/designs/?room=${encodeURIComponent(roomId)}`),
  createDesign: (body) => send(`${BASE}/designs/`, 'POST', body),
  updateDesign: (id, body) => send(`${BASE}/designs/${id}/`, 'PATCH', body),
  deleteDesign: (id) => send(`${BASE}/designs/${id}/`, 'DELETE'),
  createPart: (body) => send(`${BASE}/parts/`, 'POST', body),
  updatePart: (id, body) => send(`${BASE}/parts/${id}/`, 'PATCH', body),
  deletePart: (id) => send(`${BASE}/parts/${id}/`, 'DELETE'),
}

export function boardMaterials(materials) {
  const boards = materials.filter((m) => m.material_type && m.material_type !== 'glass_door' && m.material_type !== 'glass')
  return boards.length ? boards : materials
}
