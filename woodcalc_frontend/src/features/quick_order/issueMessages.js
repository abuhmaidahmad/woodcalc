// Quick Order validation messages: every check, the browser's and the
// server's, shown as a sentence in the user's language, never as raw JSON.
// An issue is { code, line?, field?, params? } (line = the line's key).

const lineKey = (line) => line.id ?? line.uid

// The full sentence: "Enter the width in mm."
export function issueText(issue, t) {
  const params = { ...(issue.params || {}) }
  if (params.dim) params.dim = t(`quickOrder.dim_${params.dim}`)
  return t(`quickOrder.issue_${issue.code}`, params)
}

// The few words under the field itself: "Required", "100–1500 mm".
export function issueShort(issue, t) {
  const key = `quickOrder.issueShort_${issue.code}`
  const text = t(key, issue.params || {})
  return text === key ? issueText(issue, t) : text
}

// The summary line: "Line 2 (Blind 1200): Enter the width in mm."
export function issueSummary(issue, lines, lineLabel, t) {
  if (issue.line == null) return issueText(issue, t)
  const at = lines.findIndex(l => lineKey(l) === issue.line)
  if (at < 0) return issueText(issue, t)
  const label = lineLabel(lines[at])
  return `${t('quickOrder.lineN', { n: at + 1 })}${label ? ` (${label})` : ''}: ${issueText(issue, t)}`
}

// Field errors from the server's answer, in the same shape as the browser's.
// DRF gives { field: [msg] } and { lines: [{}, { width: [msg] }] }; the send
// gives { code: 'issues', issues: [...] }. Messages are never shown as sent:
// each field gets the message for what it is.
const LINE_FIELD_CODES = {
  width: { code: 'size_required', field: 'width', params: { dim: 'width' } },
  height: { code: 'size_required', field: 'height', params: { dim: 'height' } },
  depth: { code: 'size_required', field: 'depth', params: { dim: 'depth' } },
  qty: { code: 'qty_range', field: 'qty', params: { min: 1, max: 500 } },
  carcass_material: { code: 'unknown_material', field: 'carcass' },
  front_material: { code: 'unknown_material', field: 'front' },
  drawer_system: { code: 'unknown_material', field: 'front' },
  accessories: { code: 'server_accessory', field: 'accessories' },
}
const ORDER_FIELD_CODES = {
  client: { code: 'no_client', field: 'client' },
  project: { code: 'project_mismatch', field: 'project' },
  carcass_material: { code: 'no_carcass', field: 'carcass_material' },
  front_material: { code: 'no_front', field: 'front_material' },
  countertop_material: { code: 'no_countertop', field: 'countertop_material' },
  drawer_system: { code: 'unknown_drawer_system', field: 'drawer_system' },
  margin_pct: { code: 'margin_range', field: 'margin_pct' },
  lines: { code: 'too_many_lines' },
}

export function serverIssues(body, lines = []) {
  if (!body || typeof body !== 'object') return []
  if (Array.isArray(body.issues)) return body.issues
  const issues = []
  for (const [field, value] of Object.entries(body)) {
    if (field === 'lines' && Array.isArray(value)) {
      value.forEach((errs, i) => {
        if (!errs || typeof errs !== 'object') return
        const key = lines[i] ? lineKey(lines[i]) : null
        for (const f of Object.keys(errs)) {
          issues.push({ ...(LINE_FIELD_CODES[f] || { code: 'server_line', field: f }), line: key })
        }
      })
    } else if (ORDER_FIELD_CODES[field]) {
      issues.push(ORDER_FIELD_CODES[field])
    }
  }
  return issues
}

// A sentence for an error that isn't about one field (network, permission,
// a server failure), in the user's language.
export function errorText(err, t) {
  if (!err) return null
  if (err.code && t(`quickOrder.err_${err.code}`) !== `quickOrder.err_${err.code}`) return t(`quickOrder.err_${err.code}`)
  if (err.status === 401 || err.status === 403) return t('quickOrder.err_forbidden')
  if (err.status === 404) return t('quickOrder.err_not_found')
  if (err.status >= 500) return t('quickOrder.err_server')
  if (err.status === 400) return t('quickOrder.err_invalid')
  if (!err.status) return t('quickOrder.err_network')
  return t('quickOrder.err_server')
}
