import { authFetch } from './auth'

const BASE = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

export async function postImport2020(roomId, payload) {
  const res = await authFetch(`${BASE}/api/crm/rooms/${roomId}/import-2020/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail || body.error || `Import failed (${res.status})`)
  }
  return res.json()
}
