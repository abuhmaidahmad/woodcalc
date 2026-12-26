import React, { useState, useEffect, useMemo } from 'react'
import Logo from '../components/Logo'
import { useNavigate } from 'react-router-dom'
import { authFetch, isReadOnly } from '../api/auth'
import { useTranslation } from '../i18n/LanguageContext'
import { useCompanyStandards } from '../api/companySettings'
import { loadDrawerSystems } from '../api/drawerSystems'
import { roomPieces, hasFrozenBom } from '../features/rooms/roomPieces'
import PieceCutList from '../features/manufacturing/PieceCutList'
import CncExportButton from '../features/manufacturing/CncExportButton'
import BomEditor from '../features/quick_order/BomEditor'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const API = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app'

const STATUS_COLORS = {
  NEW: '#888', IN_PROGRESS: '#2A7AC8', COMPLETED: '#2AC87A', CANCELLED: '#E74C3C',
}
const STATUS_KEYS = {
  NEW: 'common.woStatusNew', IN_PROGRESS: 'common.woStatusInProgress',
  COMPLETED: 'common.woStatusCompleted', CANCELLED: 'common.woStatusCancelled',
}

export default function ProductionBoard() {
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const readOnly = isReadOnly()
  const [orders, setOrders] = useState([])
  const [stations, setStations] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [items, setItems] = useState([])
  const [logs, setLogs] = useState([])
  // The work order's room (when it has one): its pieces make the cut list.
  const [room, setRoom] = useState(null)
  const standards = useCompanyStandards()
  const [drawerSystems, setDrawerSystems] = useState([])
  useEffect(() => { loadDrawerSystems().then(setDrawerSystems) }, [])

  // Search matches the work order number, its pre-renumbering number (e.g.
  // WO-1731420000000), the product or the customer, on the server.
  const [search, setSearch] = useState('')
  const searchRef = React.useRef('')
  const fetchOrders = async (q = searchRef.current) => {
    setLoading(true)
    try {
      const query = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : ''
      const res = await authFetch(API + `/api/manufacturing/work-orders/${query}`)
      if (q !== searchRef.current) return // a newer search has been typed
      const data = await res.json()
      setOrders(Array.isArray(data) ? data : (data.results || []))
    } catch {}
    if (q === searchRef.current) setLoading(false)
  }

  const fetchStations = async () => {
    try {
      const res = await authFetch(API + '/api/manufacturing/stations/')
      const data = await res.json()
      const list = Array.isArray(data) ? data : (data.results || [])
      setStations(list.sort((a, b) => a.id - b.id))
    } catch {}
  }

  useEffect(() => { fetchStations() }, [])
  // Loads the list on open (no search, no wait), then again shortly after typing stops.
  useEffect(() => {
    searchRef.current = search
    const id = setTimeout(() => fetchOrders(search), search ? 300 : 0)
    return () => clearTimeout(id)
  }, [search])

  const openOrder = async (order) => {
    setSelected(order)
    setRoom(null)
    if (hasFrozenBom(order)) {
      setRoom({ workOrderId: order.id })
    } else if (order.room_id_ref) {
      authFetch(API + `/api/crm/rooms/${order.room_id_ref}/`)
        .then(r => (r.ok ? r.json() : null))
        .then(data => setRoom(data ? { ...data, workOrderId: order.id } : null))
        .catch(() => {})
    }
    try {
      const [itemsRes, logsRes] = await Promise.all([
        authFetch(API + `/api/manufacturing/work-order-items/?work_order=${order.id}`),
        authFetch(API + `/api/manufacturing/station-logs/?work_order=${order.id}`),
      ])
      const itemsData = await itemsRes.json()
      const logsData = await logsRes.json()
      setItems(Array.isArray(itemsData) ? itemsData : (itemsData.results || []))
      setLogs(Array.isArray(logsData) ? logsData : (logsData.results || []))
    } catch {}
  }

  const updateStatus = async (orderId, status) => {
    try {
      await authFetch(API + `/api/manufacturing/work-orders/${orderId}/`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      fetchOrders()
      if (selected?.id === orderId) setSelected(s => ({ ...s, status }))
    } catch {}
  }

  const startStation = async (stationId) => {
    if (!selected) return
    try {
      await authFetch(API + '/api/manufacturing/station-logs/', {
        method: 'POST',
        body: JSON.stringify({ work_order: selected.id, station: stationId, started_at: new Date().toISOString() }),
      })
      openOrder(selected)
      if (selected.status === 'NEW') updateStatus(selected.id, 'IN_PROGRESS')
    } catch {}
  }

  const endStation = async (logId) => {
    try {
      await authFetch(API + `/api/manufacturing/station-logs/${logId}/`, {
        method: 'PATCH',
        body: JSON.stringify({ ended_at: new Date().toISOString() }),
      })
      openOrder(selected)
    } catch {}
  }

  // The selected work order's room, already loaded or fetched now.
  const loadRoom = async () => {
    if (room && room.workOrderId === selected?.id) return room
    if (hasFrozenBom(selected)) return { workOrderId: selected.id }
    const res = await authFetch(API + `/api/crm/rooms/${selected.room_id_ref}/`)
    return res.ok ? res.json() : null
  }

  const pieces = useMemo(() => {
    if (!selected || !room || room.workOrderId !== selected.id) return null
    try { return roomPieces(selected, room, { drawerSystems }) } catch { return null }
  }, [selected, room, standards, drawerSystems])

  const getStationStatus = (stationId) => {
    const log = logs.find(l => l.station === stationId)
    if (!log) return 'pending'
    if (log.started_at && !log.ended_at) return 'active'
    if (log.ended_at) return 'done'
    return 'pending'
  }

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{t('productionBoard.title')}</span>
        </div>
        <button onClick={() => navigate('/dashboard')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {language === 'ar' ? '→' : '←'} {t('common.navDashboard')}
        </button>
      </div>

      <div className="m-split" style={{ display: 'flex', height: 'calc(100vh - 56px)' }}>
        {/* Orders list */}
        <div className="m-split-side" style={{ width: 360, borderInlineEnd: '1px solid #E0DAD4', overflow: 'auto', padding: 16 }}>
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('productionBoard.searchOrders')}
            aria-label={t('productionBoard.searchOrders')} data-wo-search
            style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1.5px solid #E0DAD4', borderRadius: 8, fontSize: 12, marginBottom: 10, background: '#fff' }} />
          <div style={{ fontSize: 13, fontWeight: 700, color: DARK, marginBottom: 12 }}>{orders.length} {t('productionBoard.workOrders')}</div>
          {loading ? (
            <div style={{ textAlign: 'center', padding: 40, color: '#bbb' }}>{t('common.loading')}</div>
          ) : orders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 40, color: '#bbb' }}>{t('productionBoard.emptyOrders')}</div>
          ) : (
            orders.map(o => (
              <div key={o.id} onClick={() => openOrder(o)}
                style={{ background: '#fff', borderRadius: 10, padding: 14, marginBottom: 10, cursor: 'pointer', border: selected?.id === o.id ? `2px solid ${ACCENT}` : '1.5px solid #E0DAD4' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>
                    {o.order_number}
                    {o.legacy_number && <span style={{ fontWeight: 400, fontSize: 10.5, color: '#999', marginInlineStart: 6 }}>{t('productionBoard.formerly', { number: o.legacy_number })}</span>}
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 700, color: STATUS_COLORS[o.status], background: STATUS_COLORS[o.status] + '18', padding: '2px 8px', borderRadius: 4 }}>
                    {STATUS_KEYS[o.status] ? t(STATUS_KEYS[o.status]) : o.status}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#666' }}>{o.product_name}</div>
                <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>{o.customer_name} · {o.quantity} {t('productionBoard.cabinets')}</div>
                {o.revision_changed_after_start && (
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#C62828', marginTop: 6 }}>{t('productionBoard.revisionChangedFlag')}</div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Order detail */}
        <div style={{ flex: 1, overflow: 'auto', padding: 24 }}>
          {!selected ? (
            <div style={{ textAlign: 'center', padding: 80, color: '#bbb' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>🏭</div>
              <div>{t('productionBoard.selectOrder')}</div>
            </div>
          ) : (
            <div style={{ maxWidth: 900 }}>
              <div style={{ background: '#fff', borderRadius: 14, padding: 24, marginBottom: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: DARK }}>{selected.order_number}</div>
                    {selected.legacy_number && <div style={{ fontSize: 11, color: '#999' }}>{t('productionBoard.formerly', { number: selected.legacy_number })}</div>}
                    <div style={{ fontSize: 13, color: '#888', marginTop: 4 }}>{selected.product_name}</div>
                    <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{t('productionBoard.customer')} <strong style={{ color: DARK }}>{selected.customer_name}</strong></div>
                    {selected.revision_changed_after_start && (
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#C62828', background: '#FDECEA', padding: '6px 10px', borderRadius: 6, marginTop: 8 }}>{t('productionBoard.revisionChangedFlag')}</div>
                    )}
                    {selected.status_reason && (
                      <div style={{ fontSize: 11, color: '#888', marginTop: 6 }}>{selected.status_reason}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                    <select value={selected.status} onChange={e => updateStatus(selected.id, e.target.value)} disabled={readOnly}
                      style={{ padding: '6px 12px', border: `2px solid ${STATUS_COLORS[selected.status]}`, borderRadius: 6, fontSize: 11, fontWeight: 700, color: STATUS_COLORS[selected.status], background: STATUS_COLORS[selected.status] + '15', outline: 'none', cursor: 'pointer' }}>
                      {['NEW', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].map(s => <option key={s} value={s}>{t(STATUS_KEYS[s])}</option>)}
                    </select>
                    <button onClick={() => navigate(`/cutting-optimizer?work_order=${selected.id}`)}
                      style={{ padding: '6px 12px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                      {t('productionBoard.cuttingOptimizer')}
                    </button>
                    <CncExportButton workOrder={selected} loadRoom={loadRoom} />
                  </div>
                </div>
              </div>

              {/* Station tracker */}
              <div style={{ background: '#fff', borderRadius: 14, padding: 24, marginBottom: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: DARK, marginBottom: 16 }}>{t('productionBoard.stationProgress')}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {stations.map(st => {
                    const status = getStationStatus(st.id)
                    const log = logs.find(l => l.station === st.id)
                    return (
                      <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 8, background: status === 'active' ? ACCENT + '12' : status === 'done' ? '#2AC87A12' : '#FAFAFA', border: `1.5px solid ${status === 'active' ? ACCENT : status === 'done' ? '#2AC87A' : '#E0DAD4'}` }}>
                        <span style={{ fontSize: 18 }}>{status === 'done' ? '✅' : status === 'active' ? '🔧' : '⬜'}</span>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: DARK }}>{st.name}</div>
                          {log?.started_at && <div style={{ fontSize: 10, color: '#888' }}>{t('productionBoard.started')} {new Date(log.started_at).toLocaleString('en-GB')}{log.ended_at ? ` ${t('productionBoard.ended')} ${new Date(log.ended_at).toLocaleString('en-GB')}` : ''}</div>}
                        </div>
                        {status === 'pending' && !readOnly && (
                          <button onClick={() => startStation(st.id)}
                            style={{ padding: '6px 14px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                            {t('productionBoard.start')}
                          </button>
                        )}
                        {status === 'active' && !readOnly && (
                          <button onClick={() => endStation(log.id)}
                            style={{ padding: '6px 14px', background: '#2AC87A', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>
                            {t('productionBoard.complete')}
                          </button>
                        )}
                        {status === 'done' && (
                          <span style={{ fontSize: 11, fontWeight: 700, color: '#2AC87A' }}>{t('productionBoard.done')}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* A Quick Order's frozen cut list: the factory edits it here, and
                  the cut list, optimizer, labels and CNC files all follow it. */}
              {hasFrozenBom(selected) && (
                <BomEditor workOrder={selected} onChange={wo => { setSelected(wo); setRoom({ workOrderId: wo.id }); fetchOrders() }} />
              )}

              {/* Cut list: the room's pieces grouped for the saw, each group opening
                  to its piece IDs; a work order with no room keeps its saved lines. */}
              <div style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                {pieces ? (<>
                  <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, color: DARK }}>{t('productionBoard.cutList')} ({pieces.length} {t('pieceCutList.pieces')})</div>
                  <PieceCutList pieces={pieces} />
                </>) : (<>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid #F0EBE5', fontWeight: 700, fontSize: 13, color: DARK }}>{t('productionBoard.cutList')} ({items.length} {t('productionBoard.items')})</div>
                {items.length === 0 ? (
                  <div style={{ padding: 30, textAlign: 'center', color: '#bbb', fontSize: 12 }}>{t('productionBoard.noItems')}</div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr style={{ background: '#FAFAFA' }}>
                      {[t('productionBoard.colDescription'), t('productionBoard.colQty'), t('productionBoard.colUnit')].map((h, i) => (
                        <th key={i} style={{ padding: '10px 16px', textAlign: 'start', fontSize: 11, fontWeight: 600, color: '#888' }}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {items.map(it => (
                        <tr key={it.id} style={{ borderBottom: '1px solid #F7F4F0' }}>
                          <td style={{ padding: '10px 16px', fontSize: 12, color: DARK }}>{it.description}</td>
                          <td style={{ padding: '10px 16px', fontSize: 12, fontWeight: 700, color: ACCENT }}>{it.quantity}</td>
                          <td style={{ padding: '10px 16px', fontSize: 12, color: '#888' }}>{it.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                </>)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
