import { authFetch } from './auth';

const BASE = (import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app') + '/api/crm/quick-orders/';

// A failed request throws an Error carrying the status and the parsed body
// (the editor turns both into translated messages; the body is never shown).
async function json(res) {
  if (res.ok) return res.status === 204 ? null : res.json();
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  const err = new Error(`HTTP ${res.status}`);
  err.status = res.status;
  err.body = body;
  err.code = body?.code || null;
  throw err;
}


export const listQuickOrders = (params = '') => getAll(BASE + params);
export const getQuickOrder = (id) => authFetch(`${BASE}${id}/`).then(json);
export const createQuickOrder = (data) => authFetch(BASE, { method: 'POST', body: JSON.stringify(data) }).then(json);
export const saveQuickOrder = (id, data) => authFetch(`${BASE}${id}/`, { method: 'PATCH', body: JSON.stringify(data) }).then(json);
export const deleteQuickOrder = (id) => authFetch(`${BASE}${id}/`, { method: 'DELETE' }).then(json);
export const duplicateQuickOrder = (id) => authFetch(`${BASE}${id}/duplicate/`, { method: 'POST' }).then(json);

// The customer accepted the proposal and signed the contract: locks the price
// the user saw. The server prices the order again and refuses (409) if the totals
// differ, or (400, issues) if it is incomplete.
export const confirmQuickOrder = (id, totals) => orderAction(id, 'confirm', totals)
// Sends a confirmed order to the factory.
export const sendQuickOrder = (id, body) => orderAction(id, 'send', body)
// Back to draft, before the factory has it (owner or admin).
export const reopenQuickOrder = (id) => orderAction(id, 'reopen', {})

async function orderAction(id, action, data) {
  const res = await authFetch(`${BASE}${id}/${action}/`, { method: 'POST', body: JSON.stringify(data) })
  if (res.ok) return res.json()
  let body = {}
  try { body = await res.json() } catch { /* not JSON */ }
  const err = new Error(`HTTP ${res.status}`)
  err.status = res.status
  err.body = body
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
// A customer's projects (the client list doesn't carry them; its detail does).
export const loadClientProjects = (clientId) => authFetch(`${API}/crm/clients/${clientId}/`).then(json).then(c => c.projects || [])
// How often the company uses each catalog cabinet (most used first in the editor).
export const loadCabinetUsage = () => authFetch(`${BASE}cabinet-usage/`).then(json)
// A new customer from the order editor: { name, phone, email?, address? }.
export const createClient = (data) => authFetch(`${API}/crm/clients/`, { method: 'POST', body: JSON.stringify(data) }).then(json)

// Factory edits to a Quick Order work order's cut list.
const WO = `${API}/manufacturing/work-orders/`
export const editWorkOrderBom = (woId, edit) => authFetch(`${WO}${woId}/bom-edit/`, { method: 'POST', body: JSON.stringify(edit) }).then(json)
export const workOrderBomEdits = (woId) => authFetch(`${WO}${woId}/bom-edits/`).then(json)
