import { asciiIdPart } from '../kitchen_planner/machining/pieces'
import { grooveToolRows, partsCsv, toolsCsv } from '../kitchen_planner/machining/cncExport'
import { makeZip } from '../kitchen_planner/machining/zip'
import { pieceOutlineDxf } from './outlineDxf'

export const pieceFileId = (p) => `${asciiIdPart(p.cabinet, 'Design')}-${p.badge}-${p.code}`

export function pieceDxfFile(piece, { mode } = {}) {
  const id = pieceFileId(piece)
  return { name: `${id}.dxf`, data: pieceOutlineDxf(piece, { mode, id }) }
}

export function designDxfFiles(pieces, { mode } = {}) {
  const files = pieces.map((p) => pieceDxfFile(p, { mode }))
  const rows = pieces.map((p) => ({ ...p, id: pieceFileId(p) }))
  const out = [...files, { name: 'parts.csv', data: partsCsv(rows) }]
  const tools = grooveToolRows(rows)
  if (tools.length) out.push({ name: 'tools.csv', data: toolsCsv(tools) })
  return out
}

export function designZip(pieces, { mode, date } = {}) {
  const name = `${asciiIdPart(pieces[0]?.cabinet, 'Design')}-${pieces[0]?.badge || 'F'}_DXF.zip`
  return { name, bytes: makeZip(designDxfFiles(pieces, { mode }), date) }
}

export function downloadFile(data, name, type) {
  const url = window.URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.URL.revokeObjectURL(url)
}
