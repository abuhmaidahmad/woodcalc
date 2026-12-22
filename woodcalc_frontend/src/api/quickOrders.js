import { authFetch } from './auth';

const BASE = (import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app') + '/api/crm/quick-orders/';

async function json(res) {
  if (res.ok) return res.status === 204 ? null : res.json();
  let detail = `HTTP ${res.status}`;
  try { const body = await res.json(); detail = body.detail || JSON.stringify(body); } catch { /* not JSON */ }
  throw new Error(detail);
}


export const listQuickOrders = (params = '') => getAll(BASE + params);
export const getQuickOrder = (id) => authFetch(`${BASE}${id}/`).then(json);
export const createQuickOrder = (data) => authFetch(BASE, { method: 'POST', body: JSON.stringify(data) }).then(json);
export const saveQuickOrder = (id, data) => authFetch(`${BASE}${id}/`, { method: 'PATCH', body: JSON.stringify(data) }).then(json);
export const deleteQuickOrder = (id) => authFetch(`${BASE}${id}/`, { method: 'DELETE' }).then(json);
export const duplicateQuickOrder = (id) => authFetch(`${BASE}${id}/duplicate/`, { method: 'POST' }).then(json);

// Sends a draft to the factory with the totals the user saw; the server prices
// it again and refuses (409) if they differ, or (400, issues) if it is incomplete.
export async function sendQuickOrder(id, totals) {
  const res = await authFetch(`${BASE}${id}/send/`, { method: 'POST', body: JSON.stringify(totals) })
  if (res.ok) return res.json()
  let body = {}
  try { body = await res.json() } catch { /* not JSON */ }
  const err = new Error(body.detail || `HTTP ${res.status}`)
  err.status = res.status
  err.issues = body.issues || null
  err.code = body.code || null
  err.materials = body.materials || null
  throw err
}

// Every page of a paginated list.
async function getAll(url) {
  const rows = []
  for (let next = url; next;) {
    const data = await authFetch(next).then(json)
    if (Array.isArray(data)) return data
    rows.push(...(data?.results || []))
    next = data?.next || null
  }
  return rows
}

const API = (import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app') + '/api'

// What the editor prices from: the same inputs the server prices from on send
// (materials, drawer systems, accessories and the company's engine settings).
export const loadEngineInputs = () => authFetch(`${BASE}engine-inputs/`).then(json)
export const loadClients = () => getAll(`${API}/crm/clients/`)

// Factory edits to a Quick Order work order's cut list.
const WO = `${API}/manufacturing/work-orders/`
export const editWorkOrderBom = (woId, edit) => authFetch(`${WO}${woId}/bom-edit/`, { method: 'POST', body: JSON.stringify(edit) }).then(json)
export const workOrderBomEdits = (woId) => authFetch(`${WO}${woId}/bom-edits/`).then(json)
