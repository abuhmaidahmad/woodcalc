import React, { useEffect, useState } from 'react'
import { errorText } from './issueMessages'
import { useNavigate } from 'react-router-dom'
import Logo from '../../components/Logo'
import { canSeeCosts, isReadOnly } from '../../api/auth'
import { createQuickOrder, listQuickOrders, loadClients } from '../../api/quickOrders'
import BomChangedBadge from './BomChangedBadge'
import { useTranslation } from '../../i18n/LanguageContext'

const ACCENT = '#C8902A'
const DARK = '#1A1A1A'
const STATUS_COLORS = { draft: '#999', confirmed: '#C8902A', sent_to_factory: '#2A6ACC', in_production: '#8A2AC8', completed: '#2AC87A', cancelled: '#c33' }
const money = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function QuickOrderList() {
  const navigate = useNavigate()
  const { t, language } = useTranslation()
  const showCosts = canSeeCosts()
  const [orders, setOrders] = useState([])
  const [clients, setClients] = useState([])
  const [newClient, setNewClient] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    Promise.all([listQuickOrders(), loadClients()])
      .then(([rows, cl]) => { setOrders(rows); setClients(cl) })
      .catch(e => setError(errorText(e, t)))
      .finally(() => setLoading(false))
  }, [])

  const create = async () => {
    if (!newClient) return
    try {
      const order = await createQuickOrder({ client: Number(newClient), lines: [] })
      navigate(`/quick-order/${order.id}`)
    } catch (e) {
      setError(errorText(e, t))
    }
  }

  const q = search.trim().toLowerCase()
  const shown = orders.filter(o => !q || o.reference.toLowerCase().includes(q) || (o.client_name || '').toLowerCase().includes(q))

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ minHeight: '100vh', background: '#F7F4F0', fontFamily: "'Inter', sans-serif" }}>
      <div className="app-topbar" style={{ height: 56, background: DARK, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Logo forDarkBg onClick={() => navigate('/dashboard')} height={22} />
          <span style={{ color: '#666', fontSize: 12 }}>|</span>
          <span style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{t('quickOrder.title')}</span>
        </div>
        <button onClick={() => navigate('/dashboard')}
          style={{ padding: '6px 14px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#ccc', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {t('common.dashboard')}
        </button>
      </div>

      <div className="app-content" style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <input placeholder={t('quickOrder.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 200, padding: '9px 12px', border: '1px solid #ddd', borderRadius: 8, fontSize: 13 }} />
          {!isReadOnly() && (
            <>
              <select value={newClient} onChange={e => setNewClient(e.target.value)} style={{ padding: '9px 12px', border: '1px solid #ddd', borderRadius: 8, fontSize: 13, minWidth: 180 }}>
                <option value="">{t('quickOrder.pickClient')}</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button onClick={create} disabled={!newClient}
                style={{ padding: '9px 16px', background: newClient ? ACCENT : '#ccc', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: newClient ? 'pointer' : 'default' }}>
                {t('quickOrder.newOrder')}
              </button>
            </>
          )}
        </div>

        {error && <div style={{ padding: 10, background: '#fdecea', color: '#a33', borderRadius: 8, fontSize: 13, marginBottom: 12 }}>{error}</div>}
        {loading && <div style={{ color: '#888', fontSize: 13 }}>{t('common.loading')}</div>}
        {!loading && shown.length === 0 && <div style={{ color: '#888', fontSize: 13, padding: 24, textAlign: 'center' }}>{t('quickOrder.empty')}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.map(o => (
            <button key={o.id} onClick={() => navigate(`/quick-order/${o.id}`)}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', textAlign: 'start', background: '#fff', border: 'none', borderRadius: 10, padding: '14px 16px', cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
              <div style={{ minWidth: 160 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: DARK }}>{o.reference}</div>
                <div style={{ fontSize: 12, color: '#777' }}>{o.client_name}{o.project_name ? ` · ${o.project_name}` : ''}</div>
              </div>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: STATUS_COLORS[o.status] }}>{t(`quickOrder.status_${o.status}`)}</span>
                {o.bom_changed && <BomChangedBadge t={t} />}
              </span>
              <span style={{ fontSize: 12, color: '#777' }}>{t('quickOrder.itemCount', { count: o.line_count })}</span>
              <div style={{ textAlign: 'end', minWidth: 110 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{money(o.price_total)}</div>
                {showCosts && (o.current_cost ?? o.cost_total) != null && <div style={{ fontSize: 11, color: '#999' }}>{t('quickOrder.costShort')} {money(o.current_cost ?? o.cost_total)}</div>}
              </div>
              <span style={{ fontSize: 11, color: '#aaa' }}>{new Date(o.updated_at).toLocaleDateString()}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
