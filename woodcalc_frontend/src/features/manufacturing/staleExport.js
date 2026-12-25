// Downloads a cutting-job export. When the work order's Quick Order cut list
// was edited after the job was made, the server answers 409 cut_list_changed
// (manufacturing/views.py _refuse_stale): ask the user, and only then fetch the
// old job with confirm_stale=1. Resolves to the Response, or null if cancelled.
export async function fetchExport(url, { fetchFn = fetch, headers, confirm }) {
  let res = await fetchFn(url, { headers })
  if (res.status !== 409) return res
  const body = await res.json().catch(() => ({}))
  if (body.code !== 'cut_list_changed') throw new Error(body.detail || `HTTP ${res.status}`)
  if (!confirm()) return null
  res = await fetchFn(`${url}${url.includes('?') ? '&' : '?'}confirm_stale=1`, { headers })
  return res
}
