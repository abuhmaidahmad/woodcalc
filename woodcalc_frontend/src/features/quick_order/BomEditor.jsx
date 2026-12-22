import React, { useEffect, useState } from 'react'
import { errorText } from './issueMessages'
import { canSeeCosts, getRole, hasPermission, isReadOnly } from '../../api/auth'
import { editWorkOrderBom, loadEngineInputs, workOrderBomEdits } from '../../api/quickOrders'
import { useTranslation } from '../../i18n/LanguageContext'
import BomChangedBadge from './BomChangedBadge'

const DARK = '#1A1A1A'
const money = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const EDITABLE_STATUSES = ['NEW', 'IN_PROGRESS']

export function canEditBom(workOrder) {
  const role = getRole()
  return !isReadOnly() && EDITABLE_STATUSES.includes(workOrder?.status)
    && (role === 'owner' || role === 'admin' || hasPermission('production.edit_bom'))
}

// The factory's view of a Quick Order work order's frozen cut list: change a
// piece's size or material, add or remove pieces. The server re-costs every
// edit (manufacturing/bom_edit.py) and never touches the locked price; cost
// figures show only to users who can see costs.
export default function BomEditor({ workOrder, onChange }) {
  const { t } = useTranslation()
  const qo = workOrder.quick_order || {}
  const editable = canEditBom(workOrder)
  const showCosts = canSeeCosts()
  const [materials, setMaterials] = useState([])
  const [history, setHistory] = useState([])
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    workOrderBomEdits(workOrder.id).then(rows => alive && setHistory(rows)).catch(() => {})
    if (editable) {
      loadEngineInputs()
        .then(inp => alive && setMaterials((inp.materials || []).filter(m => m.sku && m.material_type !== 'worktop' && m.price_unit !== 'lm')))
        .catch(() => {})
    }
    return () => { alive = false }
  }, [workOrder.id, workOrder.quick_order?.bom_edits, editable])

  const apply = async (edit) => {
    setBusy(true); setError(null)
    try {
      onChange(await editWorkOrderBom(workOrder.id, edit))
      setEditing(null); setAdding(null)
    } catch (e) {
      setError(errorText(e, t))
    }
    setBusy(false)
  }

  const saveEditing = () => {
    const p = (workOrder.bom_pieces || []).find(x => x.id === editing.id)
    const changes = {}
    for (const k of ['length', 'width', 'thickness']) if (Number(editing[k]) !== Number(p[k])) changes[k] = Number(editing[k])
    if ((editing.sku || '') !== (p.sku || '')) changes.sku = editing.sku
    if (!Object.keys(changes).length) { setEditing(null); return }
    apply({ action: 'change', ids: [p.id], changes })
  }

  const remove = (p) => {
    if (window.confirm(t('quickOrder.confirmRemovePiece'))) apply({ action: 'remove', ids: [p.id] })
  }

  const pieces = workOrder.bom_pieces || []
  const net = Number(qo.net_price) || 0
  const current = Number(qo.current_cost) || 0
  const original = Number(qo.original_cost) || 0
  const margin = net - current
  const num = (v, onSet, w = 64) => (
    <input type="number" min="1" value={v} onChange={e => onSet(e.target.value)} style={{ ...input, width: w }} />
  )

  return (
    <div data-bom-editor style={{ background: '#fff', borderRadius: 14, padding: 18, marginBottom: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{t('quickOrder.bomEditor')}</div>
        {qo.reference && <span style={{ fontSize: 12, color: '#777' }}>{qo.reference}</span>}
        {qo.bom_edits > 0 && <BomChangedBadge t={t} />}
        <button type="button" style={{ ...btn, marginInlineStart: 'auto' }} onClick={() => setOpen(o => !o)}>
          {open ? '▾' : '▸'} {pieces.length} {t('pieceCutList.pieces')}
        </button>
      </div>
      {showCosts && qo.original_cost != null && (
        <div data-bom-costs style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 12, fontSize: 12 }}>
          <Figure label={t('quickOrder.lockedPrice')} value={money(qo.price_locked)} />
          <Figure label={t('quickOrder.originalCost')} value={money(original)} />
          <Figure label={t('quickOrder.currentCost')} value={money(current)} />
          <Figure label={t('quickOrder.costDifference')} value={`${current - original > 0 ? '+' : ''}${money(current - original)}`}
            tone={current > original ? '#c33' : current < original ? '#2a8a4a' : undefined} />
          <Figure label={t('quickOrder.margin')} value={`${money(margin)} · ${t('quickOrder.marginOfPrice', { pct: net > 0 ? Math.round((margin / net) * 1000) / 10 : 0 })}`} />
        </div>
      )}
      {editable && <div style={{ fontSize: 11, color: '#888', marginTop: 8 }}>{t('quickOrder.bomEditorHint')}</div>}
      {error && <div role="alert" style={{ marginTop: 8, padding: 8, background: '#fdecea', color: '#a33', borderRadius: 6, fontSize: 12 }}>{error}</div>}

      {open && (
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ background: '#FAFAFA', color: '#888', textAlign: 'start' }}>
              {['ID', t('quickOrder.piece'), `${t('quickOrder.length')} × ${t('quickOrder.width')} × ${t('quickOrder.thickness')}`, t('quickOrder.material'), ''].map((h, i) => (
                <th key={i} style={{ ...cell, fontWeight: 600, fontSize: 11 }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {pieces.map(p => {
                const e = editing?.id === p.id ? editing : null
                return (
                  <tr key={p.id} style={{ borderTop: '1px solid #F0EBE5', background: p.edited ? '#fff8ec' : undefined }}>
                    <td style={{ ...cell, fontFamily: 'monospace', fontSize: 11, color: '#777' }}>{p.id}</td>
                    <td style={cell}>
                      {p.name} <span style={{ color: '#999' }}>{p.cabinet}</span>
                      {p.note && <div data-piece-note style={{ fontSize: 11, color: '#8a6200', fontWeight: 600 }}>{p.note}</div>}
                      {p.edited && <span style={{ marginInlineStart: 6, fontSize: 10, color: '#8a4b00' }}>{t('quickOrder.edited')}</span>}
                    </td>
                    {e ? (
                      // Editing: sizes, material and the buttons wrap in one cell, so
                      // the row fits a narrow screen.
                      <td colSpan={3} style={cell}>
                        <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                          {num(e.length, v => setEditing({ ...e, length: v }))}
                          {num(e.width, v => setEditing({ ...e, width: v }))}
                          {num(e.thickness, v => setEditing({ ...e, thickness: v }), 48)}
                          <select value={e.sku || ''} onChange={ev => setEditing({ ...e, sku: ev.target.value })} style={{ ...input, maxWidth: 200 }}>
                            {!materials.some(m => m.sku === e.sku) && <option value={e.sku || ''}>{p.materialName || e.sku}</option>}
                            {materials.map(m => <option key={m.id} value={m.sku}>{m.sku} · {m.name}</option>)}
                          </select>
                          <button type="button" disabled={busy} style={{ ...btn, background: DARK, color: '#fff' }} onClick={saveEditing}>{t('quickOrder.apply')}</button>
                          <button type="button" disabled={busy} style={btn} onClick={() => setEditing(null)}>{t('quickOrder.cancel')}</button>
                        </span>
                      </td>
                    ) : (<>
                      <td style={{ ...cell, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{p.length} × {p.width} × {p.thickness}</td>
                      <td style={cell}>{p.sku || p.materialName}</td>
                      <td style={{ ...cell, whiteSpace: 'nowrap', textAlign: 'end' }}>
                        {editable && (<>
                          <button type="button" disabled={busy || !!editing} style={btn} onClick={() => setEditing({ id: p.id, length: p.length, width: p.width, thickness: p.thickness, sku: p.sku || '' })}>✎</button>
                          <button type="button" disabled={busy || !!editing} style={btn} onClick={() => apply({ action: 'add', copy_of: p.id, count: 1 })}>{t('quickOrder.duplicatePiece')}</button>
                          <button type="button" disabled={busy || !!editing} style={{ ...btn, color: '#c33' }} onClick={() => remove(p)}>{t('quickOrder.removePiece')}</button>
                        </>)}
                      </td>
                    </>)}
                  </tr>
                )
              })}
            </tbody>
          </table>

          {editable && (adding ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <input placeholder={t('quickOrder.pieceName')} value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} style={{ ...input, width: 160 }} />
              {num(adding.length, v => setAdding({ ...adding, length: v }))}
              {num(adding.width, v => setAdding({ ...adding, width: v }))}
              {num(adding.thickness, v => setAdding({ ...adding, thickness: v }), 48)}
              <select value={adding.sku} onChange={e => setAdding({ ...adding, sku: e.target.value })} style={input}>
                {materials.map(m => <option key={m.id} value={m.sku}>{m.sku} · {m.name}</option>)}
              </select>
              <button type="button" disabled={busy || !adding.name.trim()} style={{ ...btn, background: DARK, color: '#fff' }}
                onClick={() => apply({ action: 'add', piece: { ...adding, length: Number(adding.length), width: Number(adding.width), thickness: Number(adding.thickness) } })}>
                {t('quickOrder.apply')}
              </button>
              <button type="button" style={btn} onClick={() => setAdding(null)}>{t('quickOrder.cancel')}</button>
            </div>
          ) : (
            <button type="button" style={{ ...btn, marginTop: 10 }}
              onClick={() => setAdding({ name: '', length: 500, width: 500, thickness: 18, sku: materials[0]?.sku || '' })}>
              + {t('quickOrder.addPiece')}
            </button>
          ))}

          {history.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 12, color: DARK, marginBottom: 4 }}>{t('quickOrder.editHistory')}</div>
              {history.map(h => (
                <div key={h.id} style={{ fontSize: 11, color: '#666', padding: '3px 0', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span>{new Date(h.timestamp).toLocaleString()}</span>
                  <strong>{t(`quickOrder.action_${h.action}`)}</strong>
                  <span>{[...h.before, ...h.after].map(p => p.id).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</span>
                  <span>{h.user}</span>
                  {h.cost_delta != null && <span style={{ color: Number(h.cost_delta) > 0 ? '#c33' : '#2a8a4a' }}>{Number(h.cost_delta) > 0 ? '+' : ''}{money(h.cost_delta)}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Figure({ label, value, tone }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: '#888', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: tone || DARK }}>{value}</div>
    </div>
  )
}

const cell = { padding: '7px 10px', textAlign: 'start', color: DARK }
const input = { padding: '4px 6px', border: '1px solid #ddd', borderRadius: 5, fontSize: 12, boxSizing: 'border-box' }
const btn = { padding: '4px 10px', border: '1px solid #ddd', borderRadius: 5, background: '#fff', cursor: 'pointer', fontSize: 11, marginInlineStart: 4 }
