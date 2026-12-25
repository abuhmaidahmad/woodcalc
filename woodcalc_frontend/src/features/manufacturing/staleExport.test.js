import { describe, it, expect, vi } from 'vitest'
import { fetchExport } from './staleExport'

const response = (status, body = {}) => ({ status, ok: status < 400, json: async () => body })

describe('exporting a cutting job whose cut list changed', () => {
  it('exports a current job straight away, without asking', async () => {
    const fetchFn = vi.fn(async () => response(200))
    const confirm = vi.fn()
    const res = await fetchExport('/x/7/export-csv/', { fetchFn, confirm })
    expect(res.status).toBe(200)
    expect(confirm).not.toHaveBeenCalled()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('asks, then exports the old job with confirm_stale=1', async () => {
    const fetchFn = vi.fn(async (url) => (url.includes('confirm_stale=1') ? response(200) : response(409, { code: 'cut_list_changed' })))
    const res = await fetchExport('/x/export-labels/?ids=3,4', { fetchFn, confirm: () => true })
    expect(res.status).toBe(200)
    expect(fetchFn.mock.calls.map(c => c[0])).toEqual(['/x/export-labels/?ids=3,4', '/x/export-labels/?ids=3,4&confirm_stale=1'])
    await fetchExport('/x/7/export-pdf/', { fetchFn, confirm: () => true })
    expect(fetchFn.mock.calls.at(-1)[0]).toBe('/x/7/export-pdf/?confirm_stale=1')
  })

  it('exports nothing when the user cancels', async () => {
    const fetchFn = vi.fn(async () => response(409, { code: 'cut_list_changed' }))
    expect(await fetchExport('/x/7/export-csv/', { fetchFn, confirm: () => false })).toBeNull()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('reports any other conflict as an error', async () => {
    const fetchFn = vi.fn(async () => response(409, { detail: 'Something else' }))
    await expect(fetchExport('/x/7/export-csv/', { fetchFn, confirm: () => true })).rejects.toThrow('Something else')
  })
})
