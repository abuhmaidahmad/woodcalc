import { authFetch } from './auth';

const BASE = (import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app') + '/api/crm/quick-orders/';

async function json(res) {
  if (res.ok) return res.status === 204 ? null : res.json();
  let detail = `HTTP ${res.status}`;
  try { const body = await res.json(); detail = body.detail || JSON.stringify(body); } catch { /* not JSON */ }
  throw new Error(detail);
}

const list = (data) => (Array.isArray(data) ? data : data?.results || []);

export const listQuickOrders = (params = '') => authFetch(BASE + params).then(json).then(list);
export const getQuickOrder = (id) => authFetch(`${BASE}${id}/`).then(json);
export const createQuickOrder = (data) => authFetch(BASE, { method: 'POST', body: JSON.stringify(data) }).then(json);
export const saveQuickOrder = (id, data) => authFetch(`${BASE}${id}/`, { method: 'PATCH', body: JSON.stringify(data) }).then(json);
export const deleteQuickOrder = (id) => authFetch(`${BASE}${id}/`, { method: 'DELETE' }).then(json);
export const duplicateQuickOrder = (id) => authFetch(`${BASE}${id}/duplicate/`, { method: 'POST' }).then(json);

// The catalogs an order picks from (all tenant-scoped on the server).
const API = (import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app') + '/api';
const get = (path) => authFetch(API + path).then(json).then(list);
export const loadQuickOrderCatalogs = () => Promise.all([
  get('/crm/clients/'), get('/inventory/materials/'), get('/inventory/accessories/'),
]).then(([clients, materials, accessories]) => ({ clients, materials, accessories }));
