import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authFetch, refreshCurrentUserOnce, resetCurrentUserRefresh, updateCachedCompany, getUser } from './auth'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

const jsonResponse = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})

let events

beforeEach(() => {
  const target = new EventTarget()
  events = []
  target.addEventListener('woodcalc:access-denied', (e) => events.push(e))
  vi.stubGlobal('window', target)
  vi.stubGlobal('localStorage', memoryStorage())
  localStorage.setItem('access_token', 'tok')
})

afterEach(() => {
  vi.unstubAllGlobals()
  resetCurrentUserRefresh()
})

describe('authFetch 403 handling', () => {
  it('dispatches access-denied with the body for company_inactive', async () => {
    const body = {
      detail: 'No active company subscription.', code: 'company_inactive',
      company: { status: 'past_due', trial_ends_at: null, subscription_ends_at: '2026-11-01T00:00:00Z', grace_ends_at: '2026-11-15T00:00:00Z' },
    }
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(403, body)))
    const res = await authFetch('/api/crm/clients/')
    expect(res.status).toBe(403)
    expect(events).toHaveLength(1)
    expect(events[0].detail).toEqual(body)
    // The caller can still read the body.
    expect((await res.json()).code).toBe('company_inactive')
  })

  it('dispatches access-denied for no_company', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(403, { detail: 'No active company subscription.', code: 'no_company' })))
    await authFetch('/api/crm/clients/')
    expect(events).toHaveLength(1)
    expect(events[0].detail.code).toBe('no_company')
  })

  it.each([
    'Only owner or admin can do this.',
    'Only the owner or an admin can change the delivery method.',
    'Only the owner or an admin can change the sliding door settings.',
    'You do not have permission to perform this action.',
    'Missing permission: hr.view_salary',
    'Read-only access: auditors can view but not change data.',
    // Even the old company message without a code no longer raises the banner.
    'No active company subscription.',
  ])('does not dispatch for a 403 without a company code: %s', async (detail) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(403, { detail })))
    await authFetch('/api/x/')
    expect(events).toHaveLength(0)
  })

  it('does not dispatch for an unknown code, a non-JSON 403, or other statuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(403, { detail: 'x', code: 'something_else' })))
    await authFetch('/api/x/')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Forbidden</html>', { status: 403 })))
    await authFetch('/api/x/')
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(404, { code: 'company_inactive' })))
    await authFetch('/api/x/')
    expect(events).toHaveLength(0)
  })
})

describe('refreshCurrentUserOnce', () => {
  it('stores the fresh user, announces it, and only fetches once', async () => {
    const fresh = { id: 1, company: { status: 'past_due', grace_ends_at: '2026-12-30T00:00:00Z' } }
    const fetchMock = vi.fn(async () => jsonResponse(200, fresh))
    vi.stubGlobal('fetch', fetchMock)
    const updates = []
    window.addEventListener('woodcalc:user-updated', (e) => updates.push(e.detail))
    await refreshCurrentUserOnce()
    await refreshCurrentUserOnce()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getUser()).toEqual(fresh)
    expect(updates).toEqual([fresh])
  })
})

describe('updateCachedCompany', () => {
  it('merges the server status into the cached company and clears it for no company', () => {
    localStorage.setItem('user', JSON.stringify({ id: 1, company: { slug: 'a', role: 'owner', status: 'active' } }))
    updateCachedCompany({ status: 'suspended', grace_ends_at: null })
    expect(getUser().company).toEqual({ slug: 'a', role: 'owner', status: 'suspended', grace_ends_at: null })
    updateCachedCompany(null)
    expect(getUser().company).toBeNull()
  })
})
